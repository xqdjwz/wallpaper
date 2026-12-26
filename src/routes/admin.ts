import type { Hono } from 'hono';
import type { Album, Env, Photo } from '../types';
import { getSettings, saveSettings, type SiteSettings } from '../settings';
import {
  clearSession,
  createSession,
  hashPassword,
  recordAttempt,
  tooManyAttempts,
  verifyPassword,
} from '../auth';
import { deleteObjects, mimeFromKey, putObject } from '../r2';
import { downloadHeaders, imageSize, remoteImageSize } from '../image';
import { deletePhotos, loadPhotos, makeKey, reconcileStorage } from '../photos';
import { tgCall, tgSendMediaGroup, tgUpload } from '../telegram';
import { APP_VERSION, GITHUB_REPO, GITHUB_RAW } from '../version';
import { newTradeNo, nowSec, randomHex, sha256Hex, slugify } from '../util';
import { normalizeTags } from '../view';

const MAX_UPLOAD = 25 * 1024 * 1024;
const MAX_VIDEO = 100 * 1024 * 1024;
const TG_DOWNLOAD_LIMIT = 20 * 1024 * 1024;

function hammingHex(a: string, b: string): number {
  if (!a || !b || a.length !== b.length) return 999;
  let n = 0;
  for (let i = 0; i < a.length; i++) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (x) {
      n += x & 1;
      x >>= 1;
    }
  }
  return n;
}

function cmpVersion(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((x) => Number(x) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((x) => Number(x) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

function num(v: unknown, def = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : def;
}

function videoMimeFromUrl(raw: string): string {
  try {
    const path = new URL(raw).pathname.toLowerCase();
    if (path.endsWith('.mp4')) return 'video/mp4';
    if (path.endsWith('.webm')) return 'video/webm';
    if (path.endsWith('.mov')) return 'video/quicktime';
    if (path.endsWith('.m4v')) return 'video/x-m4v';
  } catch {
    /* invalid or relative URL */
  }
  return '';
}

function isSupportedVideoMime(mime: string): boolean {
  return /^video\/(?:mp4|webm|quicktime|x-m4v)(?:;|$)/i.test(mime);
}

/** 壁纸方向：优先用传入的，其次按宽高判断，最后退到类目 */
function pickOrientation(raw: unknown, w: number, h: number, fallback: string): string {
  const v = String(raw || '');
  if (v === 'mobile' || v === 'desktop') return v;
  if (w > 0 && h > 0) return h > w ? 'mobile' : 'desktop';
  return fallback === 'desktop' ? 'desktop' : 'mobile';
}

async function fileBytes(f: unknown): Promise<{ bytes: ArrayBuffer; mime: string; size: number } | null> {
  const anyF = f as any;
  if (!anyF || typeof anyF.arrayBuffer !== 'function') return null;
  const bytes = (await anyF.arrayBuffer()) as ArrayBuffer;
  return { bytes, mime: anyF.type || 'image/jpeg', size: anyF.size ?? bytes.byteLength };
}

async function buildBackup(env: Env) {
  const [settings, albums, photos, orders] = await Promise.all([
    getSettings(env),
    env.DB.prepare('SELECT * FROM albums ORDER BY id').all(),
    env.DB.prepare(
      'SELECT id, album_id, hash, sig, w, h, size, mime, media, duration, orientation, tags, downloads, views, source, ext_url, tg_chat, tg_msg, tg_file, sort, seq, visible, created_at FROM photos ORDER BY id',
    ).all(),
    env.DB.prepare('SELECT * FROM orders ORDER BY id').all(),
  ]);
  return {
    app: 'wallpaper',
    version: '1',
    exportedAt: nowSec(),
    settings,
    albums: albums.results ?? [],
    photos: photos.results ?? [],
    orders: orders.results ?? [],
  };
}

export function registerAdminApi(app: Hono<{ Bindings: Env }>) {
  /* ------------------------------- 登录 / 账号 ------------------------------- */
  app.post('/api/admin/login', async (c) => {
    const ip = c.req.header('cf-connecting-ip') || 'local';
    if (tooManyAttempts(ip)) return c.json({ error: '尝试次数过多，稍后再试' }, 429);
    const body = await c.req.json().catch(() => ({}));
    const username = String(body.username || '').trim();
    const password = String(body.password || '');
    const row = await c.env.DB.prepare('SELECT * FROM admins WHERE username = ?')
      .bind(username)
      .first<{ username: string; pass_hash: string; salt: string }>();
    const ok = row ? await verifyPassword(password, row.salt, row.pass_hash) : false;
    recordAttempt(ip, ok);
    if (!ok) return c.json({ error: '用户名或密码错误' }, 401);
    await createSession(c, c.env, row!.username);
    return c.json({ ok: true, user: row!.username });
  });

  app.post('/api/admin/logout', (c) => {
    clearSession(c);
    return c.json({ ok: true });
  });

  app.get('/api/admin/me', async (c) => {
    const s = await c.get('admin' as never);
    return c.json({ user: s });
  });

  app.post('/api/admin/password', async (c) => {
    const user = (await c.get('admin' as never)) as unknown as string;
    const body = await c.req.json().catch(() => ({}));
    const oldPw = String(body.old || '');
    const newPw = String(body.new || '');
    if (newPw.length < 6) return c.json({ error: '新密码至少 6 位' }, 400);
    const row = await c.env.DB.prepare('SELECT * FROM admins WHERE username = ?')
      .bind(user)
      .first<{ pass_hash: string; salt: string }>();
    if (!row || !(await verifyPassword(oldPw, row.salt, row.pass_hash))) {
      return c.json({ error: '原密码错误' }, 400);
    }
    const { salt, hash } = await hashPassword(newPw);
    await c.env.DB.prepare('UPDATE admins SET pass_hash = ?, salt = ? WHERE username = ?')
      .bind(hash, salt, user)
      .run();
    return c.json({ ok: true });
  });

  /* ---------------------------------- 概览 --------------------------------- */
  app.get('/api/admin/stats', async (c) => {
    const [albums, photos, images, videos, views, orders, pending, today] = await Promise.all([
      c.env.DB.prepare('SELECT COUNT(*) AS n FROM albums').first<{ n: number }>(),
      c.env.DB.prepare('SELECT COUNT(*) AS n FROM photos').first<{ n: number }>(),
      c.env.DB.prepare("SELECT COUNT(*) AS n FROM photos WHERE media = 'image'").first<{ n: number }>(),
      c.env.DB.prepare("SELECT COUNT(*) AS n FROM photos WHERE media = 'video'").first<{ n: number }>(),
      c.env.DB.prepare('SELECT COALESCE(SUM(views),0) AS n FROM albums').first<{ n: number }>(),
      c.env.DB.prepare('SELECT COUNT(*) AS n FROM orders').first<{ n: number }>(),
      c.env.DB.prepare("SELECT COUNT(*) AS n FROM orders WHERE status = 'pending'").first<{ n: number }>(),
      c.env.DB.prepare('SELECT COALESCE(SUM(count),0) AS n FROM views_daily WHERE day = ?')
        .bind(new Date().toISOString().slice(0, 10))
        .first<{ n: number }>(),
    ]);
    return c.json({
      albums: albums?.n ?? 0,
      photos: photos?.n ?? 0,
      images: images?.n ?? 0,
      videos: videos?.n ?? 0,
      views: views?.n ?? 0,
      orders: orders?.n ?? 0,
      pendingOrders: pending?.n ?? 0,
      todayViews: today?.n ?? 0,
    });
  });

  /* --------------------------------- 相册 --------------------------------- */
  app.get('/api/admin/albums', async (c) => {
    const { results } = await c.env.DB.prepare(
      `SELECT a.*,
        (SELECT COUNT(*) FROM photos p WHERE p.album_id = a.id) AS photo_count,
        COALESCE(a.cover_photo_id,
          (SELECT p.id FROM photos p WHERE p.album_id = a.id ORDER BY p.sort, p.id LIMIT 1)) AS cover_id,
        (SELECT p.media FROM photos p WHERE p.id = COALESCE(a.cover_photo_id,
          (SELECT candidate.id FROM photos candidate WHERE candidate.album_id = a.id ORDER BY candidate.sort, candidate.id LIMIT 1))) AS cover_media
       FROM albums a ORDER BY a.sort, a.id DESC`,
    ).all<any>();
    return c.json({ items: results ?? [] });
  });

  app.post('/api/admin/albums', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const title = String(body.title || '').trim();
    if (!title) return c.json({ error: '标题不能为空' }, 400);
    let slug = String(body.slug || '').trim() || slugify(title);
    const dup = await c.env.DB.prepare('SELECT id FROM albums WHERE slug = ?').bind(slug).first();
    if (dup) slug = slug + '-' + randomHex(2);
    const res = await c.env.DB.prepare(
      `INSERT INTO albums (slug, title, description, kind, category, tags, cover_photo_id, price, views, sort, visible, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
    )
      .bind(
        slug,
        title,
        String(body.description || ''),
        ['image', 'video', 'mixed', 'mobile', 'desktop'].includes(String(body.kind)) ? String(body.kind) : 'image',
        body.category === 'desktop' ? 'desktop' : 'mobile',
        normalizeTags(body.tags),
        body.coverPhotoId ? num(body.coverPhotoId) : null,
        num(body.price),
        num(body.sort),
        body.visible === false ? 0 : 1,
        nowSec(),
      )
      .run();
    return c.json({ ok: true, id: res.meta?.last_row_id, slug });
  });

  app.patch('/api/admin/albums/:id', async (c) => {
    const id = num(c.req.param('id'));
    const body = await c.req.json().catch(() => ({}));
    const sets: string[] = [];
    const vals: any[] = [];
    const push = (k: string, v: any) => {
      sets.push(`${k} = ?`);
      vals.push(v);
    };
    if (body.title !== undefined) push('title', String(body.title));
    if (body.slug !== undefined) push('slug', String(body.slug) || slugify(String(body.title || 'album')));
    if (body.description !== undefined) push('description', String(body.description));
    if (body.price !== undefined) push('price', Math.max(0, num(body.price)));
    if (body.sort !== undefined) push('sort', num(body.sort));
    if (body.visible !== undefined) push('visible', body.visible ? 1 : 0);
    if (body.coverPhotoId !== undefined) push('cover_photo_id', body.coverPhotoId ? num(body.coverPhotoId) : null);
    if (body.kind !== undefined && ['image', 'video', 'mixed', 'mobile', 'desktop'].includes(String(body.kind))) {
      push('kind', String(body.kind));
    }
    if (body.category !== undefined) push('category', body.category === 'desktop' ? 'desktop' : 'mobile');
    if (body.tags !== undefined) push('tags', normalizeTags(body.tags));
    if (!sets.length) return c.json({ error: '没有要更新的字段' }, 400);
    vals.push(id);
    await c.env.DB.prepare(`UPDATE albums SET ${sets.join(', ')} WHERE id = ?`)
      .bind(...vals)
      .run();
    return c.json({ ok: true });
  });

  app.delete('/api/admin/albums/:id', async (c) => {
    const id = num(c.req.param('id'));
    const settings = await getSettings(c.env);
    const { results } = await c.env.DB.prepare('SELECT * FROM photos WHERE album_id = ?').bind(id).all<Photo>();
    await deletePhotos(c.env, settings, results ?? []);
    await c.env.DB.prepare('DELETE FROM albums WHERE id = ?').bind(id).run();
    return c.json({ ok: true });
  });

  /* --------------------------------- 照片 --------------------------------- */
  app.get('/api/admin/photos', async (c) => {
    const albumId = num(c.req.query('albumId'));
    const page = Math.max(1, num(c.req.query('page'), 1));
    const limit = Math.min(100, Math.max(12, num(c.req.query('limit'), 48)));
    const offset = (page - 1) * limit;
    const where = albumId > 0 ? 'WHERE album_id = ?' : '';
    const args = albumId > 0 ? [albumId] : [];
    const total = await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM photos ${where}`)
      .bind(...args)
      .first<{ n: number }>();
    const { results } = await c.env.DB.prepare(
      `SELECT * FROM photos ${where} ORDER BY sort, id DESC LIMIT ? OFFSET ?`,
    )
      .bind(...args, limit, offset)
      .all<Photo>();
    return c.json({ items: results ?? [], total: total?.n ?? 0, page, limit });
  });

  /* 上传：原图 + 浏览器端压缩 / 打水印后的展示图 */
  app.post('/api/admin/upload', async (c) => {
    const settings = await getSettings(c.env);
    const form = await c.req.formData();
    const albumId = num(form.get('albumId'));
    if (!albumId) return c.json({ error: '请先选择相册' }, 400);
    const album = await c.env.DB.prepare('SELECT id, title FROM albums WHERE id = ?')
      .bind(albumId)
      .first<{ id: number; title: string }>();
    if (!album) return c.json({ error: '相册不存在' }, 404);

    const seqRow = await c.env.DB.prepare('SELECT COALESCE(MAX(seq), 0) + 1 AS n FROM photos WHERE album_id = ?')
      .bind(albumId)
      .first<{ n: number }>();
    const seq = seqRow?.n ?? 1;
    const name = `${album.title}${String(seq).padStart(2, '0')}`;

    const orig = await fileBytes(form.get('original'));
    if (!orig) return c.json({ error: '缺少文件' }, 400);

    const isVideo = /^video\//.test(orig.mime);
    const mediaKind = isVideo ? 'video' : 'image';
    const limit = isVideo ? MAX_VIDEO : MAX_UPLOAD;
    if (orig.size > limit) {
      return c.json(
        { error: `${isVideo ? '动态壁纸' : '图片'}不能超过 ${Math.round(limit / 1024 / 1024)}MB` },
        413,
      );
    }

    // 动态壁纸（视频）默认直接存 R2：网站用 <video> 播放，不依赖 Telegram；
    // 只有勾选了「同时备份到频道」或显式选了 tg 才额外发一份到频道。
    const storeMode = String(form.get('store') || '');
    const toR2 = isVideo ? true : storeMode !== 'tg';
    const toTg = isVideo
      ? storeMode === 'tg' || settings.tg.backupOnUpload
      : settings.tg.backupOnUpload;

    const hash = await sha256Hex(orig.bytes);
    const sig = String(form.get('sig') || '').trim().toLowerCase().replace(/[^0-9a-f]/g, '').slice(0, 64);
    const dup = await c.env.DB.prepare('SELECT id, album_id FROM photos WHERE hash = ?')
      .bind(hash)
      .first<{ id: number; album_id: number }>();
    if (dup) return c.json({ skipped: true, id: dup.id, albumId: dup.album_id, reason: 'duplicate' });
    if (sig) {
      const { results: sigRows } = await c.env.DB.prepare(
        "SELECT id, album_id, sig FROM photos WHERE sig <> ''",
      ).all<{ id: number; album_id: number; sig: string }>();
      for (const row of sigRows ?? []) {
        if (hammingHex(sig, row.sig) <= 10) {
          return c.json({ skipped: true, id: row.id, albumId: row.album_id, reason: 'duplicate' });
        }
      }
    }

    const disp = await fileBytes(form.get('display'));
    const poster = await fileBytes(form.get('poster'));
    const title = String(form.get('title') || '').trim().slice(0, 120);
    const tags = normalizeTags(form.get('tags'));
    const width = num(form.get('w'));
    const height = num(form.get('h'));
    const keepOrig = settings.compress.keepOriginals;

    let origKey: string | null = null;
    let dispKey: string | null = null;

    if (toR2 && (keepOrig || !disp)) {
      origKey = makeKey(albumId, hash, orig.mime, 'o');
      await putObject(c.env, origKey, orig.bytes, orig.mime);
    }
    if (toR2 && disp) {
      dispKey = makeKey(albumId, hash + randomHex(3), disp.mime, 'd');
      await putObject(c.env, dispKey, disp.bytes, disp.mime);
    }
    let posterKey = '';
    if (poster) {
      posterKey = makeKey(albumId, hash + randomHex(2), 'image/jpeg', 'p');
      await putObject(c.env, posterKey, poster.bytes, 'image/jpeg');
    }

    let w = num(form.get('w'));
    let h = num(form.get('h'));
    if (!w || !h) {
      const dim = imageSize(new Uint8Array(orig.bytes)) ?? (disp ? imageSize(new Uint8Array(disp.bytes)) : null);
      if (dim) {
        w = dim.w;
        h = dim.h;
      }
    }

    // 壁纸方向：显式 > 宽高判断 > 类目默认
    let orientation = String(form.get('orientation') || '');
    if (orientation !== 'mobile' && orientation !== 'desktop') {
      if (w > 0 && h > 0) orientation = h > w ? 'mobile' : 'desktop';
      else {
        const catRow = await c.env.DB.prepare('SELECT category FROM albums WHERE id = ?').bind(albumId).first<{ category: string }>();
        orientation = catRow?.category === 'desktop' ? 'desktop' : 'mobile';
      }
    }

    const res = await c.env.DB.prepare(
      `INSERT INTO photos (album_id, hash, sig, w, h, size, orig_key, disp_key, poster_key, title, mime, media, duration, orientation, tags, source, views, sort, seq, visible, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'upload', 0, ?, ?, 1, ?)`,
    )
      .bind(
        albumId,
        hash,
        sig,
        w,
        h,
        disp?.size ?? orig.size,
        origKey,
        dispKey,
        posterKey,
        title,
        disp?.mime || orig.mime,
        mediaKind,
        num(form.get('duration')),
        orientation,
        tags,
        num(form.get('sort')),
        seq,
        nowSec(),
      )
      .run();
    const id = res.meta?.last_row_id as number;

    const wantTg = toTg || String(form.get('toTelegram') || '') === '1';
    if (wantTg && settings.tg.token && settings.tg.chatId) {
      const doUpload = async () => {
        const bytes = disp?.bytes ?? orig.bytes;
        const mime = disp?.mime || orig.mime;
        const ext = (mime.split('/')[1] || 'jpg').split(';')[0].replace('+xml', '');
        const caption = title || name;
        const up = await tgUpload(settings, bytes, `${caption}.${ext}`, mime, caption, {
          duration: num(form.get('duration')),
          width,
          height,
          thumb: poster?.bytes,
        }).catch(() => null);
        if (up) {
          await c.env.DB.prepare('UPDATE photos SET tg_chat = ?, tg_msg = ?, tg_file = ? WHERE id = ?')
            .bind(up.chat, up.msg, up.file, id)
            .run();
        }
        return up;
      };
      if (isVideo && storeMode === 'tg') {
        // 显式要求存频道时，必须确认 Telegram 返回了可播放的视频消息（需 MP4）
        if (!/^video\/mp4(?:;|$)/.test(orig.mime)) {
          return c.json({ error: 'Telegram 频道原生播放需要 MP4；动态壁纸存 R2 不需要转码，请改选存到 R2' }, 415);
        }
        const up = await doUpload();
        if (!up) {
          await c.env.DB.prepare('DELETE FROM photos WHERE id = ?').bind(id).run();
          await deleteObjects(c.env, [origKey, dispKey, posterKey]);
          return c.json({ error: '视频发送到频道失败，请改存 R2' }, 502);
        }
      } else {
        c.executionCtx.waitUntil(doUpload());
      }
    }

    return c.json({ ok: true, id, skipped: false });
  });

  /* 重新生成某张图的展示图（改了水印 / 压缩设置后批量重做） */
  app.post('/api/admin/photos/:id/display', async (c) => {
    const id = num(c.req.param('id'));
    const p = await c.env.DB.prepare('SELECT * FROM photos WHERE id = ?').bind(id).first<Photo>();
    if (!p) return c.json({ error: '照片不存在' }, 404);
    const form = await c.req.formData();
    const disp = await fileBytes(form.get('display'));
    if (!disp) return c.json({ error: '缺少文件' }, 400);
    const key = makeKey(p.album_id, (p.hash || randomHex(8)) + randomHex(3), disp.mime, 'd');
    await putObject(c.env, key, disp.bytes, disp.mime);
    const old = p.disp_key;
    await c.env.DB.prepare('UPDATE photos SET disp_key = ?, mime = ?, size = ? WHERE id = ?')
      .bind(key, disp.mime, disp.size, id)
      .run();
    if (old) await deleteObjects(c.env, [old]);
    return c.json({ ok: true, key });
  });

  /* 取原图（后台重新处理 / 下载用） */
  app.get('/api/admin/photos/:id/original', async (c) => {
    const id = num(c.req.param('id'));
    const p = await c.env.DB.prepare('SELECT * FROM photos WHERE id = ?').bind(id).first<Photo>();
    if (!p) return c.notFound();
    if (!p.orig_key) {
      if (p.ext_url) return c.redirect(p.ext_url);
      if (p.disp_key) {
        const obj = await c.env.BUCKET.get(p.disp_key);
        if (!obj) return c.notFound();
        return new Response(obj.body, { headers: { 'content-type': p.mime || mimeFromKey(p.disp_key) } });
      }
      return c.notFound();
    }
    const obj = await c.env.BUCKET.get(p.orig_key);
    if (!obj) return c.notFound();
    return new Response(obj.body, {
      headers: { 'content-type': p.mime || mimeFromKey(p.orig_key), 'cache-control': 'no-store' },
    });
  });

  app.patch('/api/admin/photos/:id', async (c) => {
    const id = num(c.req.param('id'));
    const body = await c.req.json().catch(() => ({}));
    const sets: string[] = [];
    const vals: any[] = [];
    if (body.visible !== undefined) {
      sets.push('visible = ?');
      vals.push(body.visible ? 1 : 0);
    }
    if (body.sort !== undefined) {
      sets.push('sort = ?');
      vals.push(num(body.sort));
    }
    if (body.albumId !== undefined) {
      sets.push('album_id = ?');
      vals.push(num(body.albumId));
    }
    if (body.title !== undefined) {
      sets.push('title = ?');
      vals.push(String(body.title).trim().slice(0, 120));
    }
    if (body.orientation !== undefined && ['mobile', 'desktop'].includes(String(body.orientation))) {
      sets.push('orientation = ?');
      vals.push(String(body.orientation));
    }
    if (body.tags !== undefined) {
      sets.push('tags = ?');
      vals.push(normalizeTags(body.tags));
    }
    if (!sets.length) return c.json({ error: '没有要更新的字段' }, 400);
    vals.push(id);
    await c.env.DB.prepare(`UPDATE photos SET ${sets.join(', ')} WHERE id = ?`)
      .bind(...vals)
      .run();
    return c.json({ ok: true });
  });

  app.post('/api/admin/photos/delete', async (c) => {
    const settings = await getSettings(c.env);
    const body = await c.req.json().catch(() => ({}));
    const ids = (body.ids ?? []).map((n: any) => num(n)).filter(Boolean);
    if (!ids.length) return c.json({ error: '没有选中照片' }, 400);
    const photos = await loadPhotos(c.env, ids);
    const r = await deletePhotos(c.env, settings, photos);
    return c.json({ ok: true, ...r });
  });

  /* 清空一个相册的全部照片（R2 + Telegram 一起删） */
  app.post('/api/admin/photos/clear', async (c) => {
    const settings = await getSettings(c.env);
    const body = await c.req.json().catch(() => ({}));
    const albumId = num(body.albumId, num(c.req.query('albumId')));
    if (!albumId) return c.json({ error: '参数错误' }, 400);
    const { results } = await c.env.DB.prepare('SELECT * FROM photos WHERE album_id = ?')
      .bind(albumId)
      .all<Photo>();
    const r = await deletePhotos(c.env, settings, results ?? []);
    await c.env.DB.prepare('UPDATE albums SET cover_photo_id = NULL WHERE id = ?').bind(albumId).run();
    return c.json({ ok: true, ...r });
  });

  app.post('/api/admin/photos/move', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const ids = (body.ids ?? []).map((n: any) => num(n)).filter(Boolean);
    const albumId = num(body.albumId);
    if (!ids.length || !albumId) return c.json({ error: '参数错误' }, 400);
    await c.env.DB.prepare(
      `UPDATE photos SET album_id = ? WHERE id IN (${ids.map(() => '?').join(',')})`,
    )
      .bind(albumId, ...ids)
      .run();
    return c.json({ ok: true });
  });

  app.post('/api/admin/photos/cover', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const id = num(body.id);
    const p = await c.env.DB.prepare('SELECT * FROM photos WHERE id = ?').bind(id).first<Photo>();
    if (!p) return c.json({ error: '照片不存在' }, 404);
    await c.env.DB.prepare('UPDATE albums SET cover_photo_id = ? WHERE id = ?').bind(id, p.album_id).run();
    return c.json({ ok: true });
  });

  /* 外链照片（浏览器侧可带上宽高，方便按比例全屏显示） */
  app.post('/api/admin/photos/link', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const albumId = num(body.albumId);
    const list: { url: string; w?: number; h?: number; orientation?: string }[] = Array.isArray(body.items)
      ? body.items
      : Array.isArray(body.urls)
        ? body.urls.map((u: any) => ({ url: String(u || '') }))
        : [];
    if (!albumId || !list.length) return c.json({ error: '参数错误' }, 400);
    let added = 0;
    let skipped = 0;
    for (const item of list.slice(0, 200)) {
      const url = String(item?.url || '').trim();
      if (!/^https?:\/\//i.test(url)) {
        skipped++;
        continue;
      }
      const dup = await c.env.DB.prepare('SELECT id FROM photos WHERE ext_url = ?').bind(url).first();
      if (dup) {
        skipped++;
        continue;
      }
      let w = num(item?.w);
      let h = num(item?.h);
      if (!w || !h) {
        const dim = await remoteImageSize(url);
        if (dim) {
          w = dim.w;
          h = dim.h;
        }
      }
      const seqRow = await c.env.DB.prepare('SELECT COALESCE(MAX(seq), 0) + 1 AS n FROM photos WHERE album_id = ?')
        .bind(albumId)
        .first<{ n: number }>();
      const catRow = await c.env.DB.prepare('SELECT category FROM albums WHERE id = ?')
        .bind(albumId)
        .first<{ category: string }>();
      const orientation = pickOrientation(item?.orientation, w, h, catRow?.category || 'mobile');
      await c.env.DB.prepare(
        `INSERT INTO photos (album_id, hash, w, h, size, orig_key, disp_key, mime, orientation, source, ext_url, views, sort, seq, visible, created_at)
         VALUES (?, NULL, ?, ?, 0, NULL, NULL, 'image/jpeg', ?, 'link', ?, 0, 0, ?, 1, ?)`,
      )
        .bind(albumId, w, h, orientation, url, seqRow?.n ?? 1, nowSec())
        .run();
      added++;
    }
    return c.json({ ok: true, added, skipped });
  });

  /**
   * 采集后「只发到频道群组」：图片不进 R2，直接以文件形式进频道，
   * 网站这边只记一条指向该消息的记录（看图时从 Telegram 取）。
   */
  app.post('/api/admin/tg/send-urls', async (c) => {
    const settings = await getSettings(c.env);
    if (!settings.tg.token || !settings.tg.chatId) {
      return c.json({ error: '请先在「Telegram」里配置 Bot Token 与频道 ID' }, 400);
    }
    const body = await c.req.json().catch(() => ({}));
    const albumId = num(body.albumId);
    const urls: string[] = (Array.isArray(body.urls) ? body.urls : []).map((u: any) => String(u || '')).filter(Boolean);
    if (!albumId || !urls.length) return c.json({ error: '参数错误' }, 400);

    const album = await c.env.DB.prepare('SELECT id, title FROM albums WHERE id = ?')
      .bind(albumId)
      .first<{ id: number; title: string }>();
    if (!album) return c.json({ error: '相册不存在' }, 404);

    let sent = 0;
    let failed = 0;
    let duplicated = 0;
    const batch: { bytes: ArrayBuffer; mime: string; hash: string; seq: number; name: string; w: number; h: number }[] = [];

    const seqBase = await c.env.DB.prepare(
      'SELECT COALESCE(MAX(seq), 0) + 1 AS n FROM photos WHERE album_id = ?',
    )
      .bind(albumId)
      .first<{ n: number }>();
    let nextSeq = seqBase?.n ?? 1;

    for (const url of urls.slice(0, 100)) {
      try {
        const res = await fetch(url, { headers: downloadHeaders(url) });
        if (!res.ok) {
          failed++;
          continue;
        }
        const bytes = await res.arrayBuffer();
        if (bytes.byteLength > MAX_UPLOAD) {
          failed++;
          continue;
        }
        const mime = (res.headers.get('content-type') || 'image/jpeg').split(';')[0];
        if (!mime.startsWith('image/')) {
          failed++;
          continue;
        }
        const hash = await sha256Hex(bytes);
        const dup = await c.env.DB.prepare('SELECT id FROM photos WHERE hash = ?').bind(hash).first<{ id: number }>();
        if (dup) {
          duplicated++;
          continue;
        }
        const dim = imageSize(new Uint8Array(bytes));
        const seq = nextSeq++;
        batch.push({
          bytes,
          mime,
          hash,
          seq,
          name: `${album.title}${String(seq).padStart(2, '0')}`,
          w: dim?.w ?? 0,
          h: dim?.h ?? 0,
        });
      } catch {
        failed++;
      }
    }

    // 每 10 张作为一组发出去，频道里就是一个相册块
    for (let i = 0; i < batch.length; i += 10) {
      const chunk = batch.slice(i, i + 10);
      const msgs = await tgSendMediaGroup(
        settings,
        chunk.map((it, k) => ({
          bytes: it.bytes,
          name: `${it.name}-${String(i + k + 1).padStart(2, '0')}.${(it.mime.split('/')[1] || 'jpg').replace('+xml', '')}`,
          mime: it.mime,
          caption: i === 0 && k === 0 ? album.title : '',
          w: it.w,
          h: it.h,
        })),
      );
      if (!msgs.length) {
        failed += chunk.length;
        continue;
      }
      for (let k = 0; k < chunk.length; k++) {
        const it = chunk[k];
        const msg = msgs[k];
        if (!msg) {
          failed++;
          continue;
        }
        await c.env.DB.prepare(
          `INSERT INTO photos (album_id, hash, w, h, size, orig_key, disp_key, mime, orientation, source, ext_url, tg_chat, tg_msg, tg_file, views, sort, seq, visible, created_at)
           VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, ?, 'telegram', NULL, ?, ?, ?, 0, 0, ?, 1, ?)`,
        )
          .bind(
            albumId,
            it.hash,
            it.w,
            it.h,
            it.bytes.byteLength,
            it.mime,
            it.h > it.w ? 'mobile' : 'desktop',
            settings.tg.chatId,
            msg.msg,
            msg.file,
            it.seq,
            nowSec(),
          )
          .run();
        sent++;
      }
    }

    return c.json({ ok: true, sent, failed, duplicated });
  });

  /* 把已有照片补发到 Telegram 频道 / 群 */
  app.post('/api/admin/photos/tg-send', async (c) => {
    const settings = await getSettings(c.env);
    if (!settings.tg.token || !settings.tg.chatId) return c.json({ error: '请先在「Telegram」里配置 Bot Token 与频道 ID' }, 400);
    const body = await c.req.json().catch(() => ({}));
    const ids: number[] = Array.isArray(body.ids) ? body.ids.map((n: any) => num(n)).filter(Boolean) : [];
    const albumId = num(body.albumId);
    const where = ids.length
      ? `id IN (${ids.map(() => '?').join(',')})`
      : albumId
        ? 'album_id = ?'
        : '1 = 1';
    const args = ids.length ? ids : albumId ? [albumId] : [];
    const { results } = await c.env.DB.prepare(`SELECT * FROM photos WHERE ${where} ORDER BY album_id, seq, id LIMIT 100`)
      .bind(...args)
      .all<Photo>();

    let sent = 0;
    let failed = 0;
    const titles = new Map<number, string>();
    const pending: { photo: Photo; bytes: ArrayBuffer; mime: string; name: string }[] = [];

    for (const p of results ?? []) {
      if (p.tg_msg) continue;
      try {
        let title = titles.get(p.album_id);
        if (!title) {
          const row = await c.env.DB.prepare('SELECT title FROM albums WHERE id = ?').bind(p.album_id).first<{ title: string }>();
          title = row?.title ?? '壁纸';
          titles.set(p.album_id, title);
        }
        const name = `${title}${String(p.seq || 1).padStart(2, '0')}`;

        let bytes: ArrayBuffer | null = null;
        let mime = p.mime || 'image/jpeg';
        const key = p.disp_key || p.orig_key;
        if (key) {
          const obj = await c.env.BUCKET.get(key);
          if (obj) {
            bytes = await obj.arrayBuffer();
            const objectMime = obj.httpMetadata?.contentType || '';
            mime = /^application\/octet-stream(?:;|$)/i.test(objectMime) ? p.mime || mimeFromKey(key) : objectMime || p.mime || mimeFromKey(key);
          }
        } else if (p.ext_url) {
          const res = await fetch(p.ext_url, { headers: downloadHeaders(p.ext_url) });
          if (res.ok) {
            bytes = await res.arrayBuffer();
            mime = (res.headers.get('content-type') || mime).split(';')[0];
          }
        }
        if (!bytes) {
          failed++;
          continue;
        }

        if (p.media === 'video') {
          const poster = p.poster_key ? await c.env.BUCKET.get(p.poster_key) : null;
          const thumb = poster ? await poster.arrayBuffer() : undefined;
          const ext = (mime.split('/')[1] || 'mp4').split(';')[0];
          const caption = p.title || name;
          const uploaded = await tgUpload(settings, bytes, `${name}.${ext}`, mime, caption, {
            duration: p.duration,
            width: p.w,
            height: p.h,
            thumb,
          });
          if (!uploaded) {
            failed++;
            continue;
          }
          await c.env.DB.prepare('UPDATE photos SET tg_chat = ?, tg_msg = ?, tg_file = ? WHERE id = ?')
            .bind(uploaded.chat, uploaded.msg, uploaded.file, p.id)
            .run();
          sent++;
          continue;
        }

        pending.push({ photo: p, bytes, mime, name });
      } catch {
        failed++;
      }
    }

    // 一个分类的照片放在一起发：先按分类分组，组内每 10 张（Telegram 单条相册上限）一批发
    const byAlbum = new Map<number, typeof pending>();
    for (const it of pending) {
      const list = byAlbum.get(it.photo.album_id) ?? [];
      list.push(it);
      byAlbum.set(it.photo.album_id, list);
    }
    for (const [albumId, group] of byAlbum) {
      const caption = titles.get(albumId) || '壁纸';
      for (let i = 0; i < group.length; i += 10) {
        const chunk = group.slice(i, i + 10);
        const msgs = await tgSendMediaGroup(
          settings,
          chunk.map((it, k) => ({
            bytes: it.bytes,
            name: `${it.name}.${(it.mime.split('/')[1] || 'jpg').split(';')[0].replace('+xml', '')}`,
            mime: it.mime,
            caption: i === 0 && k === 0 ? caption : '',
            w: it.photo.w,
            h: it.photo.h,
          })),
        );
        if (!msgs.length) {
          failed += chunk.length;
          continue;
        }
        for (let k = 0; k < chunk.length; k++) {
          const msg = msgs[k];
          if (!msg) {
            failed++;
            continue;
          }
          await c.env.DB.prepare('UPDATE photos SET tg_chat = ?, tg_msg = ?, tg_file = ? WHERE id = ?')
            .bind(settings.tg.chatId, msg.msg, msg.file, chunk[k].photo.id)
            .run();
          sent++;
        }
      }
    }
    return c.json({ ok: true, sent, failed });
  });

  /* 把外链照片下载进 R2（修复源站防盗链导致的裂图），可选推送到 Telegram */
  app.post('/api/admin/photos/offline', async (c) => {
    const settings = await getSettings(c.env);
    const body = await c.req.json().catch(() => ({}));
    const ids: number[] = Array.isArray(body.ids) ? body.ids.map((n: any) => num(n)).filter(Boolean) : [];
    const where = ids.length ? `AND id IN (${ids.map(() => '?').join(',')})` : '';
    const { results } = await c.env.DB.prepare(
      `SELECT * FROM photos WHERE ext_url IS NOT NULL AND ext_url <> '' ${where} LIMIT 200`,
    )
      .bind(...ids)
      .all<Photo>();

    let moved = 0;
    let failed = 0;
    let duplicated = 0;

    for (const p of results ?? []) {
      try {
        const res = await fetch(p.ext_url as string, { headers: downloadHeaders(p.ext_url as string) });
        if (!res.ok) {
          failed++;
          continue;
        }
        const bytes = await res.arrayBuffer();
        if (bytes.byteLength > MAX_UPLOAD) {
          failed++;
          continue;
        }
        const mime = (res.headers.get('content-type') || 'image/jpeg').split(';')[0];
        if (!mime.startsWith('image/')) {
          failed++;
          continue;
        }
        const hash = await sha256Hex(bytes);
        const dup = await c.env.DB.prepare('SELECT id FROM photos WHERE hash = ? AND id <> ?')
          .bind(hash, p.id)
          .first<{ id: number }>();
        if (dup) {
          await deletePhotos(c.env, settings, [p]);
          duplicated++;
          continue;
        }
        const key = makeKey(p.album_id, hash, mime, 'o');
        await putObject(c.env, key, bytes, mime);
        const dim = imageSize(new Uint8Array(bytes));
        await c.env.DB.prepare(
          'UPDATE photos SET orig_key = ?, hash = ?, mime = ?, size = ?, ext_url = NULL, w = ?, h = ? WHERE id = ?',
        )
          .bind(key, hash, mime, bytes.byteLength, dim?.w ?? p.w, dim?.h ?? p.h, p.id)
          .run();
        moved++;
      } catch {
        failed++;
      }
    }
    return c.json({ ok: true, moved, failed, duplicated });
  });

  /* -------------------------------- 图片 / 视频采集 -------------------------------- */
  app.post('/api/admin/scrape', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const url = String(body.url || '').trim();
    if (!/^https?:\/\//i.test(url)) return c.json({ error: '请输入完整的 http(s) 地址' }, 400);

    const res = await fetch(url, {
      headers: {
        'user-agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
        accept: 'text/html,application/xhtml+xml,image/*,video/*,*/*',
      },
    }).catch(() => null);
    if (!res) return c.json({ error: '抓取失败，检查网络或该站点是否允许访问' }, 400);

    const type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const directVideoMime = isSupportedVideoMime(type) ? type : videoMimeFromUrl(res.url || url);
    if (type.startsWith('image/')) {
      return c.json({ images: [{ url: res.url || url, width: 0, height: 0 }], videos: [], direct: true });
    }
    if (directVideoMime) {
      return c.json({ images: [], videos: [{ url: res.url || url, mime: directVideoMime }], direct: true });
    }
    if (!type.includes('html')) return c.json({ error: '该地址不是网页或支持的视频文件：' + type }, 400);

    const html = await res.text();
    const base = res.url || url;
    const found = new Map<string, { url: string; width: number; height: number }>();
    const videos = new Map<string, { url: string; mime: string }>();

    const push = (raw: string, w = 0, h = 0) => {
      const u = String(raw || '').trim().replace(/&amp;/gi, '&');
      if (!u || u.startsWith('data:') || u.startsWith('blob:')) return;
      if (/\.svg(\?|$)/i.test(u)) return;
      let abs: string;
      try {
        abs = new URL(u, base).toString();
      } catch {
        return;
      }
      if (!/^https?:/i.test(abs)) return;
      if (!found.has(abs)) found.set(abs, { url: abs, width: w, height: h });
    };

    const pushVideo = (raw: string, declaredMime = '') => {
      const u = String(raw || '').trim().replace(/&amp;/gi, '&');
      if (!u || u.startsWith('data:') || u.startsWith('blob:')) return;
      let abs: string;
      try {
        abs = new URL(u, base).toString();
      } catch {
        return;
      }
      if (!/^https?:/i.test(abs)) return;
      const mime = isSupportedVideoMime(declaredMime) ? declaredMime.split(';')[0] : videoMimeFromUrl(abs);
      if (mime && !videos.has(abs)) videos.set(abs, { url: abs, mime });
    };

    const og = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i);
    if (og) push(og[1]);

    const imgRe = /<img\b[^>]*>/gi;
    let m: RegExpExecArray | null;
    while ((m = imgRe.exec(html))) {
      const tag = m[0];
      const src =
        tag.match(/\bdata-original=["']([^"']+)["']/i)?.[1] ||
        tag.match(/\bdata-src=["']([^"']+)["']/i)?.[1] ||
        tag.match(/\bsrc=["']([^"']+)["']/i)?.[1];
      if (!src) continue;
      const w = Number(tag.match(/\bwidth=["']?(\d+)/i)?.[1] || 0);
      const h = Number(tag.match(/\bheight=["']?(\d+)/i)?.[1] || 0);
      push(src, w, h);
      if (found.size >= 200) break;
    }

    const mediaRe = /<(?:video|source)\b[^>]*>/gi;
    while ((m = mediaRe.exec(html))) {
      const tag = m[0];
      const src =
        tag.match(/\b(?:src|data-src|data-original)=["']([^"']+)["']/i)?.[1] ||
        tag.match(/\bdata-video=["']([^"']+)["']/i)?.[1];
      if (!src) continue;
      const mime = tag.match(/\btype=["']([^"']+)["']/i)?.[1] || '';
      pushVideo(src, mime);
    }

    const metaRe = /<meta\b[^>]*>/gi;
    while ((m = metaRe.exec(html))) {
      const tag = m[0];
      if (!/\b(?:property|name)=["']og:video(?::(?:url|secure_url))?["']/i.test(tag)) continue;
      const content = tag.match(/\bcontent=["']([^"']+)["']/i)?.[1];
      if (content) pushVideo(content);
    }

    const videoUrlRe = /(?:https?:)?\/\/[^"'\\\s<>]+?\.(?:mp4|webm|mov|m4v)(?:\?[^"'\\\s<>]*)?/gi;
    while ((m = videoUrlRe.exec(html))) pushVideo(m[0]);

    return c.json({ images: [...found.values()].slice(0, 120), videos: [...videos.values()].slice(0, 60) });
  });

  /* 采集时由浏览器经此代理拉取图片或视频，限制文件大小并绕开跨域限制 */
  app.get('/api/admin/proxy', async (c) => {
    const url = c.req.query('url') || '';
    if (!/^https?:\/\//i.test(url)) return c.text('bad url', 400);
    const res = await fetch(url, {
      headers: {
        'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/126.0 Safari/537.36',
        referer: new URL(url).origin + '/',
      },
    }).catch(() => null);
    if (!res || !res.ok) return c.text('fetch failed', 400);

    const upstreamType = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const inferredVideoMime = videoMimeFromUrl(url);
    const mime = upstreamType === 'application/octet-stream' && inferredVideoMime
      ? inferredVideoMime
      : upstreamType || inferredVideoMime || 'image/jpeg';
    const isVideo = isSupportedVideoMime(mime);
    const limit = isVideo ? MAX_VIDEO : MAX_UPLOAD;
    const len = Number(res.headers.get('content-length') || 0);
    if (len > limit) return c.text('文件超过大小限制', 413);

    const headers = new Headers();
    headers.set('content-type', mime);
    headers.set('cache-control', 'no-store');
    if (!res.body) return new Response(null, { headers });

    let received = 0;
    const limitedBody = res.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          received += chunk.byteLength;
          if (received > limit) throw new Error('文件超过大小限制');
          controller.enqueue(chunk);
        },
      }),
    );
    return new Response(limitedBody, { headers });
  });

  /* --------------------------------- 设置 --------------------------------- */
  app.get('/api/admin/settings', async (c) => c.json(await getSettings(c.env)));

  app.post('/api/admin/settings', async (c) => {
    const patch = await c.req.json().catch(() => ({}));
    const next = await saveSettings(c.env, patch as Partial<SiteSettings>);
    return c.json({ ok: true, settings: next });
  });

  /* ------------------------------- 版本 / 更新 ------------------------------ */
  app.get('/api/admin/version', async (c) => {
    const out: Record<string, unknown> = { version: APP_VERSION, github: GITHUB_REPO, checked: false };
    try {
      const res = await fetch(`${GITHUB_RAW}/package.json?t=${Date.now()}`, {
        headers: { accept: 'application/json', 'user-agent': 'wallpaper-update-check' },
      });
      if (!res.ok) {
        return c.json({
          ...out,
          error:
            res.status === 404
              ? 'GitHub 仓库里还没有 package.json（仓库可能还没推送）'
              : '检查更新失败：HTTP ' + res.status,
        });
      }
      const pkg = (await res.json().catch(() => null)) as any;
      const latest = String(pkg?.version || '');
      out.checked = true;
      out.latest = latest;
      out.updateAvailable = !!latest && cmpVersion(latest, APP_VERSION) > 0;
      return c.json(out);
    } catch (e: any) {
      return c.json({ ...out, error: '无法连接 GitHub：' + (e?.message ?? e) });
    }
  });

  /* -------------------------------- Telegram ------------------------------- */
  app.post('/api/admin/tg/test', async (c) => {
    const s = await getSettings(c.env);
    if (!s.tg.token) return c.json({ error: '请先填写 Bot Token' }, 400);
    const me = await tgCall(s.tg.token, 'getMe');
    if (!me.ok) return c.json({ error: 'Bot Token 无效：' + (me.description || '') }, 400);
    let chat: any = null;
    if (s.tg.chatId) {
      const r = await tgCall(s.tg.token, 'getChat', { chat_id: s.tg.chatId });
      chat = r.ok ? r.result : { error: r.description };
    }
    return c.json({ ok: true, bot: me.result?.username, chat });
  });

  app.post('/api/admin/tg/webhook', async (c) => {
    const s = await getSettings(c.env);
    if (!s.tg.token) return c.json({ error: '请先填写 Bot Token' }, 400);
    if (!s.tg.secret) {
      s.tg.secret = randomHex(16);
      await saveSettings(c.env, { tg: s.tg });
    }
    const origin = new URL(c.req.url).origin;
    const url = `${origin}/api/tg/${s.tg.secret}`;
    const r = await tgCall(s.tg.token, 'setWebhook', {
      url,
      allowed_updates: ['channel_post', 'message', 'edited_channel_post'],
    });
    if (!r.ok) return c.json({ error: r.description || 'setWebhook 失败' }, 400);
    return c.json({ ok: true, url });
  });

  app.get('/api/admin/tg/info', async (c) => {
    const s = await getSettings(c.env);
    if (!s.tg.token) return c.json({ ok: false });
    const r = await tgCall(s.tg.token, 'getWebhookInfo');
    return c.json({ ok: r.ok, info: r.result, secret: s.tg.secret });
  });

  app.post('/api/admin/tg/sync', async (c) => {
    const s = await getSettings(c.env);
    const r = await reconcileStorage(c.env, s);
    return c.json({ ok: true, ...r });
  });

  /* 支付联调：0.01 元试下单，把平台返回的原文回给后台 */
  app.post('/api/admin/pay/test', async (c) => {
    const settings = await getSettings(c.env);
    const body = await c.req.json().catch(() => ({}));
    const raw = String(body.channel || 'alipay:qr');
    const [base, sub] = raw.split(':');
    const origin = new URL(c.req.url).origin;
    const no = newTradeNo('TEST');
    const out: Record<string, unknown> = { channel: raw, outTradeNo: no, origin };

    try {
      if (base === 'alipay') {
        const { alipayEnabled, alipayPrecreate, alipayRedirect } = await import('../pay/alipay');
        if (!alipayEnabled(settings)) return c.json({ ...out, error: '支付宝未启用或缺少配置' });
        if (sub === 'page' || sub === 'wap') {
          const r = await alipayRedirect(settings.pay.alipay, sub, {
            outTradeNo: no,
            amountFen: 1,
            subject: '测试订单',
            notifyUrl: `${origin}/pay/notify/alipay`,
            returnUrl: `${origin}/pay/return/${no}`,
          });
          return c.json({ ...out, ok: r.ok, url: r.url?.slice(0, 400), error: r.error });
        }
        const r = await alipayPrecreate(settings.pay.alipay, {
          outTradeNo: no,
          amountFen: 1,
          subject: '测试订单',
          notifyUrl: `${origin}/pay/notify/alipay`,
        });
        return c.json({ ...out, ok: r.ok, qr: r.qrCode, error: r.error });
      }

      if (base === 'epay') {
        const { epayEnabled, epaySubmitUrl } = await import('../pay/epay');
        if (!epayEnabled(settings)) return c.json({ ...out, error: '易支付未启用或缺少配置' });
        const url = epaySubmitUrl(settings.pay.epay, {
          outTradeNo: no,
          amountFen: 1,
          subject: '测试订单',
          notifyUrl: `${origin}/pay/notify/epay`,
          returnUrl: `${origin}/pay/return/${no}`,
          siteName: settings.siteName,
          payType: sub || 'alipay',
        });
        return c.json({ ...out, ok: true, url });
      }

      if (base === 'hashpay') {
        const { hashpayCreate, hashpayEnabled } = await import('../pay/hashpay');
        if (!hashpayEnabled(settings)) return c.json({ ...out, error: 'HashPay 未启用或缺少配置' });
        const r = await hashpayCreate(settings.pay.hashpay, {
          outTradeNo: no,
          amountFen: 1,
          subject: '测试订单',
          returnUrl: `${origin}/pay/return/${no}`,
        });
        return c.json({ ...out, ok: r.ok, url: r.checkoutUrl, error: r.error, raw: r.raw });
      }

      return c.json({ ...out, error: '未知通道' });
    } catch (e: any) {
      return c.json({ ...out, error: String(e?.message ?? e) });
    }
  });

  /* --------------------------------- 备份 --------------------------------- */

  app.get('/api/admin/backup', async (c) => {
    const payload = await buildBackup(c.env);
    const body = JSON.stringify(payload, null, 2);
    if (c.req.query('download') === '1') {
      const day = new Date().toISOString().slice(0, 10);
      return c.body(body, 200, {
        'content-type': 'application/json; charset=utf-8',
        'content-disposition': `attachment; filename="wallpaper-backup-${day}.json"`,
      });
    }
    return c.json(payload);
  });

  /* 把备份 JSON 存进 R2（backups/ 前缀，不进图片目录） */
  app.post('/api/admin/backup/r2', async (c) => {
    const payload = await buildBackup(c.env);
    const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 13);
    const key = `backups/wallpaper-${stamp}.json`;
    const body = JSON.stringify(payload, null, 2);
    await putObject(c.env, key, new TextEncoder().encode(body), 'application/json');
    return c.json({ ok: true, key, size: body.length });
  });

  /* R2 里的备份列表 */
  app.get('/api/admin/backup/list', async (c) => {
    const list = await c.env.BUCKET.list({ prefix: 'backups/', limit: 200 });
    const items = (list.objects ?? [])
      .map((o) => ({ key: o.key, size: o.size, uploaded: o.uploaded?.getTime?.() ? Math.floor(o.uploaded.getTime() / 1000) : 0 }))
      .sort((a, b) => (a.key < b.key ? 1 : -1));
    return c.json({ items });
  });

  /* 从 R2 取回某份备份 */
  app.get('/api/admin/backup/file', async (c) => {
    const key = String(c.req.query('key') || '');
    if (!key.startsWith('backups/')) return c.json({ error: '参数错误' }, 400);
    const obj = await c.env.BUCKET.get(key);
    if (!obj) return c.json({ error: '备份不存在' }, 404);
    if (c.req.query('download') === '1') {
      return new Response(obj.body, {
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'content-disposition': `attachment; filename="${key.split('/').pop()}"`,
        },
      });
    }
    return new Response(obj.body, { headers: { 'content-type': 'application/json; charset=utf-8' } });
  });

  app.delete('/api/admin/backup/file', async (c) => {
    const key = String(c.req.query('key') || '');
    if (!key.startsWith('backups/')) return c.json({ error: '参数错误' }, 400);
    await deleteObjects(c.env, [key]);
    return c.json({ ok: true });
  });

  /* 恢复：合并导入（不删现有数据，按 slug / 订单号 / 哈希去重） */
  app.post('/api/admin/restore', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const data = body.data ?? body;
    if (!data || typeof data !== 'object') return c.json({ error: '备份文件格式不对' }, 400);

    let albumsAdded = 0;
    let photosAdded = 0;
    let ordersAdded = 0;

    if (data.settings && typeof data.settings === 'object') {
      await saveSettings(c.env, data.settings);
    }

    const albumMap = new Map<number, number>();
    for (const a of Array.isArray(data.albums) ? data.albums : []) {
      const slug = String(a.slug || '').trim();
      if (!slug) continue;
      const exist = await c.env.DB.prepare('SELECT id FROM albums WHERE slug = ?').bind(slug).first<{ id: number }>();
      if (exist) {
        albumMap.set(Number(a.id), exist.id);
        continue;
      }
      const res = await c.env.DB.prepare(
        `INSERT INTO albums (slug, title, description, kind, category, tags, cover_photo_id, price, views, sort, visible, created_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)`,
      )
        .bind(
          slug,
          String(a.title || slug),
          String(a.description || ''),
          ['image', 'video', 'mixed', 'mobile', 'desktop'].includes(String(a.kind)) ? String(a.kind) : 'image',
          a.category === 'desktop' ? 'desktop' : 'mobile',
          normalizeTags(a.tags),
          num(a.price),
          num(a.views),
          num(a.sort),
          a.visible === 0 ? 0 : 1,
          num(a.created_at, nowSec()),
        )
        .run();
      const newId = res.meta?.last_row_id as number;
      if (newId) albumMap.set(Number(a.id), newId);
      albumsAdded++;
    }

    for (const p of Array.isArray(data.photos) ? data.photos : []) {
      const albumId = albumMap.get(Number(p.album_id));
      if (!albumId) continue;
      const hash = String(p.hash || '');
      if (hash) {
        const dup = await c.env.DB.prepare('SELECT id FROM photos WHERE hash = ?').bind(hash).first();
        if (dup) continue;
      }
      // 只恢复有真实文件的记录（R2 key 还在的）
      if (!p.orig_key && !p.disp_key && !p.tg_file && !p.ext_url) continue;
      await c.env.DB.prepare(
        `INSERT INTO photos (album_id, hash, sig, w, h, size, orig_key, disp_key, mime, media, duration, orientation, tags, source, ext_url, tg_chat, tg_msg, tg_file, views, sort, seq, visible, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          albumId,
          hash,
          String(p.sig || ''),
          num(p.w),
          num(p.h),
          num(p.size),
          p.orig_key ?? null,
          p.disp_key ?? null,
          String(p.mime || 'image/jpeg'),
          String(p.media || 'image'),
          num(p.duration),
          pickOrientation(p.orientation, num(p.w), num(p.h), 'mobile'),
          normalizeTags(p.tags),
          String(p.source || 'upload'),
          p.ext_url ?? null,
          p.tg_chat ?? null,
          p.tg_msg ?? null,
          p.tg_file ?? null,
          num(p.views),
          num(p.sort),
          num(p.seq),
          p.visible === 0 ? 0 : 1,
          num(p.created_at, nowSec()),
        )
        .run();
      photosAdded++;
    }

    for (const o of Array.isArray(data.orders) ? data.orders : []) {
      const no = String(o.out_trade_no || '');
      if (!no) continue;
      const dup = await c.env.DB.prepare('SELECT id FROM orders WHERE out_trade_no = ?').bind(no).first();
      if (dup) continue;
      await c.env.DB.prepare(
        `INSERT INTO orders (out_trade_no, album_id, channel, subject, amount, currency, status, buyer, txn_id, ip, created_at, paid_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          no,
          o.album_id ? num(o.album_id) : null,
          String(o.channel || 'unknown'),
          String(o.subject || ''),
          num(o.amount),
          String(o.currency || 'CNY'),
          String(o.status || 'pending'),
          o.buyer ?? null,
          o.txn_id ?? null,
          o.ip ?? null,
          num(o.created_at, nowSec()),
          o.paid_at ?? null,
        )
        .run();
      ordersAdded++;
    }

    return c.json({ ok: true, albumsAdded, photosAdded, ordersAdded });
  });

  /* --------------------------------- 订单 --------------------------------- */
  app.get('/api/admin/orders', async (c) => {
    const status = c.req.query('status') || '';
    const page = Math.max(1, num(c.req.query('page'), 1));
    const limit = 30;
    const where = status ? 'WHERE status = ?' : '';
    const args = status ? [status] : [];
    const total = await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM orders ${where}`)
      .bind(...args)
      .first<{ n: number }>();
    const { results } = await c.env.DB.prepare(
      `SELECT o.*, a.title AS album_title, a.slug AS album_slug
       FROM orders o LEFT JOIN albums a ON a.id = o.album_id
       ${where ? where.replace('WHERE ', 'WHERE o.') : ''}
       ORDER BY o.id DESC LIMIT ? OFFSET ?`,
    )
      .bind(...args, limit, (page - 1) * limit)
      .all();
    return c.json({ items: results ?? [], total: total?.n ?? 0, page, limit });
  });

  app.post('/api/admin/orders/:id/paid', async (c) => {
    const id = num(c.req.param('id'));
    await c.env.DB.prepare("UPDATE orders SET status = 'paid', paid_at = ? WHERE id = ? AND status <> 'paid'")
      .bind(nowSec(), id)
      .run();
    return c.json({ ok: true });
  });

  app.post('/api/admin/orders/clear', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const status = String(body.status || '');
    const res = status
      ? await c.env.DB.prepare('DELETE FROM orders WHERE status = ?').bind(status).run()
      : await c.env.DB.prepare('DELETE FROM orders').run();
    return c.json({ ok: true, removed: res.meta?.changes ?? 0 });
  });

  app.delete('/api/admin/orders/:id', async (c) => {
    await c.env.DB.prepare('DELETE FROM orders WHERE id = ?').bind(num(c.req.param('id'))).run();
    return c.json({ ok: true });
  });

  /* 手动补一条订单号（调试 / 对账用） */
  app.post('/api/admin/orders/test', async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const albumId = num(body.albumId);
    const album = await c.env.DB.prepare('SELECT * FROM albums WHERE id = ?').bind(albumId).first<Album>();
    if (!album) return c.json({ error: '相册不存在' }, 404);
    const no = newTradeNo('TEST');
    const ip = (c.req.header('cf-connecting-ip') || (c.req.header('x-forwarded-for') || '').split(',')[0] || '').trim();
    await c.env.DB.prepare(
      `INSERT INTO orders (out_trade_no, album_id, channel, subject, amount, currency, status, ip, created_at)
       VALUES (?, ?, 'test', ?, ?, 'CNY', 'pending', ?, ?)`,
    )
      .bind(no, album.id, album.title, album.price || 1, ip, nowSec())
      .run();
    return c.json({ ok: true, outTradeNo: no });
  });
}

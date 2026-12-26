import type { Hono } from 'hono';
import type { Album, Env, Photo } from '../types';
import { getSettings } from '../settings';
import { makeKey } from '../photos';
import { putObject } from '../r2';
import {
  pickUpdateFile,
  tgDownload,
  updateCaption,
  updateChatId,
  updateMessageId,
  tgFileExists,
} from '../telegram';
import { nowSec, sha256Hex } from '../util';
import { imageSize } from '../image';

/** 根据 caption 里的 #slug 找到目标相册，否则用默认相册 */
async function resolveAlbum(env: Env, caption: string, defaultAlbumId: number): Promise<Album | null> {
  const tag = caption.match(/#([a-zA-Z0-9\u4e00-\u9fa5_-]{1,40})/);
  if (tag) {
    const bySlug = await env.DB.prepare('SELECT * FROM albums WHERE slug = ?').bind(tag[1]).first<Album>();
    if (bySlug) return bySlug;
    const byTitle = await env.DB.prepare('SELECT * FROM albums WHERE title = ?').bind(tag[1]).first<Album>();
    if (byTitle) return byTitle;
  }
  if (defaultAlbumId > 0) {
    const byId = await env.DB.prepare('SELECT * FROM albums WHERE id = ?').bind(defaultAlbumId).first<Album>();
    if (byId) return byId;
  }
  return env.DB.prepare('SELECT * FROM albums WHERE visible = 1 ORDER BY sort, id LIMIT 1').first<Album>();
}

export function registerTgRoutes(app: Hono<{ Bindings: Env }>) {
  /**
   * Telegram webhook：把频道 / 群里新发的照片自动导入到相册（批量上传来源之一）。
   * 路径里带 secret，后台「设置 - Telegram」里点一下就会自动注册。
   */
  app.post('/api/tg/:secret', async (c) => {
    const settings = await getSettings(c.env);
    const secret = c.req.param('secret');
    if (!settings.tg.secret || secret !== settings.tg.secret) return c.json({ ok: false }, 403);
    if (!settings.tg.token) return c.json({ ok: false }, 400);

    const update = await c.req.json().catch(() => null);
    if (!update) return c.json({ ok: true });

    const file = pickUpdateFile(update);
    if (!file) return c.json({ ok: true });

    const caption = updateCaption(update);
    const msgId = updateMessageId(update);
    const chatId = updateChatId(update) ?? settings.tg.chatId;

    // 手动加 <code>#ignore</code> 标签可跳过导入
    if (/#ignore\b/i.test(caption)) return c.json({ ok: true });

    const album = await resolveAlbum(c.env, caption, settings.tg.defaultAlbumId);
    if (!album) return c.json({ ok: true });

    if (chatId && msgId) {
      const exists = await c.env.DB.prepare('SELECT id FROM photos WHERE tg_msg = ? AND tg_chat = ?')
        .bind(msgId, chatId)
        .first<{ id: number }>();
      if (exists) return c.json({ ok: true });
    }

    const dl = await tgDownload(settings, file.fileId);
    if (!dl) return c.json({ ok: true, skipped: 'download-failed' });

    const bytes = dl.bytes;
    const hash = await sha256Hex(bytes);
    const dup = await c.env.DB.prepare('SELECT id FROM photos WHERE hash = ?').bind(hash).first<{ id: number }>();
    if (dup) return c.json({ ok: true, skipped: 'duplicate' });

    const mime = file.mime || dl.mime || 'image/jpeg';
    const key = makeKey(album.id, hash, mime, 'o');
    await putObject(c.env, key, bytes, mime);
    const dim = imageSize(new Uint8Array(bytes));
    const seqRow = await c.env.DB.prepare(
      'SELECT COALESCE(MAX(seq), 0) + 1 AS n FROM photos WHERE album_id = ?',
    )
      .bind(album.id)
      .first<{ n: number }>();

    await c.env.DB.prepare(
      `INSERT INTO photos (album_id, hash, w, h, size, orig_key, disp_key, mime, source, ext_url, tg_chat, tg_msg, tg_file, views, sort, seq, visible, created_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, ?, 'telegram', NULL, ?, ?, ?, 0, 0, ?, 1, ?)`,
    )
      .bind(
        album.id,
        hash,
        dim?.w ?? 0,
        dim?.h ?? 0,
        bytes.byteLength,
        key,
        mime,
        chatId ? String(chatId) : null,
        msgId,
        file.fileId,
        seqRow?.n ?? 1,
        nowSec(),
      )
      .run();

    return c.json({ ok: true, imported: true });
  });

  /* 手动检查某张照片在 Telegram 是否还在（后台同步按钮用） */
  app.get('/api/admin/tg/check/:id', async (c) => {
    const settings = await getSettings(c.env);
    const id = Number(c.req.param('id'));
    const p = await c.env.DB.prepare('SELECT * FROM photos WHERE id = ?').bind(id).first<Photo>();
    if (!p?.tg_file) return c.json({ exists: null });
    return c.json({ exists: await tgFileExists(settings, p.tg_file) });
  });
}

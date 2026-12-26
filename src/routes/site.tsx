import type { Hono } from 'hono';
import type { Album, Env, Photo } from '../types';
import { getSettings, type SiteSettings } from '../settings';
import { getBuyerToken } from '../auth';
import { HomePage, SearchPage, type CatAlbum, type WallCard } from '../pages/home';
import { AlbumPage, PaywallPage } from '../pages/album';
import { AboutPage } from '../pages/about';
import { alipayEnabled } from '../pay/alipay';
import { EPAY_TYPES, epayEnabled, epayTypes } from '../pay/epay';
import { hashpayEnabled } from '../pay/hashpay';
import { mimeFromKey } from '../r2';
import { downloadHeaders, imageSize } from '../image';
import { tgDownload } from '../telegram';
import { doc } from '../pages/layout';
import { cleanQuery, guessOrientation } from '../view';

const BROKEN_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="9" viewBox="0 0 16 9">' +
  '<rect width="16" height="9" fill="#17171a"/>' +
  '<text x="8" y="5.2" fill="#6b6864" font-size="0.8" font-family="sans-serif" text-anchor="middle">图片已失效</text></svg>';

/** 每张壁纸的下载地址（/w/:id/:token，带 Content-Disposition 附件头） */
export function wallDownloadPath(p: Photo): string {
  const key = p.disp_key || p.orig_key || '';
  const token = key ? key.replace(/[^a-zA-Z0-9]/g, '').slice(-12) : String(p.created_at);
  return `/w/${p.id}/${token}`;
}

export function payChannels(s: SiteSettings) {
  const list: { key: string; name: string }[] = [];
  if (alipayEnabled(s)) {
    const a = s.pay.alipay;
    if (a.qr?.enabled !== false) list.push({ key: 'alipay:qr', name: a.qr?.label || '支付宝扫码（当面付）' });
    if (a.page?.enabled) list.push({ key: 'alipay:page', name: a.page.label || '支付宝（电脑）' });
    if (a.wap?.enabled) list.push({ key: 'alipay:wap', name: a.wap.label || '支付宝（手机）' });
  }
  if (epayEnabled(s)) {
    for (const t of epayTypes(s)) {
      const label = s.pay.epay.labels?.[t] || EPAY_TYPES.find((x) => x.key === t)?.name || t;
      list.push({ key: 'epay:' + t, name: label });
    }
  }
  if (hashpayEnabled(s)) list.push({ key: 'hashpay', name: s.pay.hashpay.label || '加密货币（HashPay）' });
  return list;
}

export async function albumCovers(
  env: Env,
  keyword = '',
): Promise<
  (Album & {
    cover_id: number | null;
    cover_media: string | null;
    cover_created_at: number | null;
    total_views: number;
    photo_count: number;
  })[]
> {
  const where = keyword ? 'AND (a.title LIKE ? OR a.description LIKE ? OR a.slug LIKE ?)' : '';
  const args = keyword ? [`%${keyword}%`, `%${keyword}%`, `%${keyword}%`] : [];
  const { results } = await env.DB.prepare(
    `SELECT a.*,
       cover.id AS cover_id,
       cover.media AS cover_media,
       cover.created_at AS cover_created_at,
       a.views AS total_views,
       (SELECT COUNT(*) FROM photos p WHERE p.album_id = a.id) AS photo_count
     FROM albums a
     LEFT JOIN photos cover ON cover.id = COALESCE(a.cover_photo_id,
       (SELECT p.id FROM photos p WHERE p.album_id = a.id AND p.visible = 1 ORDER BY p.sort, p.id LIMIT 1)
     )
     WHERE a.visible = 1 ${where}
     ORDER BY a.sort, a.id DESC`,
  )
    .bind(...args)
    .all<
      Album & {
        cover_id: number | null;
        cover_media: string | null;
        cover_created_at: number | null;
        total_views: number;
        photo_count: number;
      }
    >();
  return results ?? [];
}

export async function albumUnlocked(env: Env, albumId: number, buyer: string | null): Promise<boolean> {
  if (!buyer) return false;
  const row = await env.DB.prepare(
    "SELECT 1 AS ok FROM orders WHERE album_id = ? AND buyer = ? AND status = 'paid' LIMIT 1",
  )
    .bind(albumId, buyer)
    .first<{ ok: number }>();
  return !!row;
}

function filenameFor(p: Photo, mime: string): string {
  const ext = (mime.split('/')[1] || 'jpg').split(';')[0].replace('+xml', '').replace('jpeg', 'jpg');
  return `wallpaper-${p.id}.${ext}`;
}

export function registerSiteRoutes(app: Hono<{ Bindings: Env }>) {
  /** 按关键词拆词，每个词都要命中：标题 / 标签 / 自动名称（类目名+序号）/ 类目名 / 类目标签 */
  function searchClause(terms: string[]): { sql: string; args: string[] } {
    const args: string[] = [];
    let sql = '';
    for (const t of terms) {
      const like = `%${t}%`;
      sql += ' AND (p.title LIKE ? OR p.tags LIKE ? OR (a.title || printf(\'%02d\', p.seq)) LIKE ? OR a.title LIKE ? OR a.tags LIKE ?)';
      args.push(like, like, like, like, like);
    }
    return { sql, args };
  }

  /** 某个类目下全部可见壁纸（首页网格用），按 album.category 匹配；付费未解锁只给免费试看张数 */
  async function categoryWalls(
    env: Env,
    cat: 'mobile' | 'desktop',
    q: string,
    page: number,
    pageSize: number,
    freeCount: number,
  ): Promise<{ album: CatAlbum | null; walls: WallCard[]; total: number }> {
    const album = await env.DB.prepare(
      `SELECT a.*,
         (SELECT p.id FROM photos p WHERE p.album_id = a.id AND p.visible = 1 ORDER BY p.sort, p.id LIMIT 1) AS cover_id,
         (SELECT p.media FROM photos p WHERE p.album_id = a.id AND p.visible = 1 ORDER BY p.sort, p.id LIMIT 1) AS cover_media,
         (SELECT p.created_at FROM photos p WHERE p.album_id = a.id AND p.visible = 1 ORDER BY p.sort, p.id LIMIT 1) AS cover_created_at,
         a.views AS total_views,
         (SELECT COUNT(*) FROM photos p WHERE p.album_id = a.id AND p.visible = 1) AS photo_count
       FROM albums a
       WHERE a.visible = 1 AND a.category = ?
       ORDER BY a.sort, a.id LIMIT 1`,
    )
      .bind(cat)
      .first<CatAlbum>();
    if (!album) return { album: null, walls: [], total: 0 };

    const locked = album.price > 0; // 首页只展示预览，解锁状态由详情页判断
    const terms = q.split(' ').filter(Boolean).slice(0, 8);
    const clause = searchClause(terms);

    const totalRow = await env.DB.prepare(
      `SELECT COUNT(*) AS n FROM photos p JOIN albums a ON a.id = p.album_id
       WHERE p.album_id = ? AND p.visible = 1 ${clause.sql}`,
    )
      .bind(album.id, ...clause.args)
      .first<{ n: number }>();
    const total = totalRow?.n ?? 0;
    const limit = locked ? Math.min(total, Math.max(0, freeCount)) : pageSize;
    const offset = locked ? 0 : (page - 1) * pageSize;
    const { results } = await env.DB.prepare(
      `SELECT p.*, a.slug AS album_slug, a.title AS album_title, a.price AS album_price, a.category AS album_category
       FROM photos p JOIN albums a ON a.id = p.album_id
       WHERE p.album_id = ? AND p.visible = 1 ${clause.sql}
       ORDER BY p.sort, p.id LIMIT ? OFFSET ?`,
    )
      .bind(album.id, ...clause.args, limit, offset)
      .all<WallCard>();
    return { album, walls: results ?? [], total };
  }

  async function renderCategory(c: any, cat: 'mobile' | 'desktop') {
    const settings = await getSettings(c.env);
    const q = cleanQuery(c.req.query('q'));
    const page = Math.max(1, Number(c.req.query('page') || 1) || 1);
    const size = settings.paging.photoPageSize > 0 ? settings.paging.photoPageSize : 24;
    const freeCount = Math.max(0, settings.pay.freeCount || 0);
    const { album, walls, total } = await categoryWalls(c.env, cat, q, page, size, freeCount);
    const totalPages = Math.max(1, Math.ceil(total / size));
    const current = Math.min(page, totalPages);
    return c.html(
      doc(
        HomePage({
          settings,
          cat,
          album,
          walls,
          q,
          page: current,
          totalPages,
          total,
        }),
      ),
      200,
      { 'cache-control': q ? 'no-store' : 'public, max-age=30' },
    );
  }

  /* 首页 = 手机壁纸；电脑壁纸在 /desktop；置顶菜单栏切换，不再上下堆两个类目 */
  app.get('/', (c) => renderCategory(c, 'mobile'));
  app.get('/desktop', (c) => renderCategory(c, 'desktop'));

  /* 全站搜索：名称 / 标题 / 标签（支持空格分词，多个词同时命中） */
  app.get('/search', async (c) => {
    const settings = await getSettings(c.env);
    const q = cleanQuery(c.req.query('q'));
    const terms = q.split(' ').filter(Boolean).slice(0, 8);
    let walls: WallCard[] = [];
    let total = 0;
    if (terms.length) {
      const clause = searchClause(terms);
      const buyer = getBuyerToken(c) || '';
      const freeCount = Math.max(0, settings.pay.freeCount || 0);
      const paidGate = `AND (a.price = 0
         OR EXISTS(SELECT 1 FROM orders o WHERE o.album_id = a.id AND o.buyer = ? AND o.status = 'paid')
         OR (SELECT COUNT(*) FROM photos p2 WHERE p2.album_id = a.id AND p2.visible = 1
              AND (p2.sort < p.sort OR (p2.sort = p.sort AND p2.id <= p.id))) <= ?)`;
      const countRow = await c.env.DB.prepare(
        `SELECT COUNT(*) AS n FROM photos p JOIN albums a ON a.id = p.album_id
         WHERE p.visible = 1 AND a.visible = 1 ${clause.sql} ${paidGate}`,
      )
        .bind(...clause.args, buyer, freeCount)
        .first<{ n: number }>();
      total = countRow?.n ?? 0;
      const { results } = await c.env.DB.prepare(
        `SELECT p.*, a.slug AS album_slug, a.title AS album_title, a.price AS album_price, a.category AS album_category
         FROM photos p JOIN albums a ON a.id = p.album_id
         WHERE p.visible = 1 AND a.visible = 1 ${clause.sql} ${paidGate}
         ORDER BY p.views DESC, p.id DESC LIMIT 60`,
      )
        .bind(...clause.args, buyer, freeCount)
        .all<WallCard>();
      walls = results ?? [];
    }
    return c.html(
      doc(SearchPage({ settings, q, walls, total })),
      200,
      { 'cache-control': 'no-store' },
    );
  });

  /* 壁纸详情页：/a/:slug?w=<photoId>（仿截图布局） */
  app.get('/a/:slug', async (c) => {
    const slug = c.req.param('slug');
    const settings = await getSettings(c.env);
    const album = await c.env.DB.prepare('SELECT * FROM albums WHERE slug = ? AND visible = 1')
      .bind(slug)
      .first<Album & { cover_photo_id: number | null }>();
    if (!album) return c.notFound();

    const { results: allPhotos } = await c.env.DB.prepare(
      'SELECT * FROM photos WHERE album_id = ? AND visible = 1 ORDER BY sort, id',
    )
      .bind(album.id)
      .all<Photo>();
    const all = allPhotos ?? [];
    const totalPhotos = all.length;

    let locked = false;
    let accessible = all;

    if (album.price > 0) {
      const unlocked = await albumUnlocked(c.env, album.id, getBuyerToken(c));
      if (!unlocked) {
        const freeCount = Math.max(0, settings.pay.freeCount || 0);
        if (freeCount <= 0) {
          return c.html(
            doc(
              PaywallPage({
                settings,
                album,
                coverId: album.cover_photo_id ?? all[0]?.id ?? null,
                coverMedia: 'image',
                coverCreatedAt: all[0]?.created_at ?? null,
                channels: payChannels(settings),
                totalPhotos,
              }),
            ),
            200,
            { 'cache-control': 'no-store' },
          );
        }
        locked = true;
        accessible = all.slice(0, freeCount);
      }
    }

    // 当前壁纸：?w=id，没带就取第一张
    const wantId = Number(c.req.query('w') || 0) || 0;
    const activeIdx = Math.max(0, accessible.findIndex((p) => p.id === wantId));
    const active = accessible[activeIdx] ?? null;
    const prevWall = activeIdx > 0 ? accessible[activeIdx - 1] : null;
    const nextWall = activeIdx >= 0 && activeIdx < accessible.length - 1 ? accessible[activeIdx + 1] : null;

    // 浏览量：打开某张壁纸的详情就 +1
    if (active) {
      await c.env.DB.prepare('UPDATE photos SET views = views + 1 WHERE id = ?').bind(active.id).run();
      active.views = (active.views || 0) + 1;
    }

    // 分页：如果 ?w= 指向的壁纸不在当前页，就自动切到它所在的页
    const pageSize = locked ? 0 : settings.paging.photoPageSize || 0;
    let photos = accessible;
    let currentPage = 1;
    let totalPages = 1;
    if (pageSize > 0) {
      totalPages = Math.max(1, Math.ceil(accessible.length / pageSize));
      const reqPage = Math.max(1, Number(c.req.query('page') || 1) || 1);
      currentPage = Math.min(wantId ? Math.floor(activeIdx / pageSize) + 1 : reqPage, totalPages);
      photos = accessible.slice((currentPage - 1) * pageSize, currentPage * pageSize);
    }

    return c.html(
      doc(
        AlbumPage({
          settings,
          album,
          photos,
          prevWall,
          nextWall,
          totalPhotos,
          page: currentPage,
          totalPages,
          locked,
          channels: payChannels(settings),
          activeId: active?.id ?? null,
        }),
      ),
      200,
      { 'cache-control': 'no-cache' },
    );
  });

  /* 下载计数：点下载按钮时上报，返回最新下载量 */
  app.post('/api/d/:id', async (c) => {
    const id = Number(c.req.param('id'));
    if (!Number.isFinite(id)) return c.json({ ok: false }, 400);
    await c.env.DB.prepare('UPDATE photos SET downloads = downloads + 1 WHERE id = ?').bind(id).run();
    const row = await c.env.DB.prepare('SELECT downloads FROM photos WHERE id = ?').bind(id).first<{ downloads: number }>();
    return c.json({ ok: true, downloads: row?.downloads ?? 0 });
  });

  /* 浏览量上报（首页卡片显示的就是它） */
  app.post('/api/v/:slug', async (c) => {
    const slug = c.req.param('slug');
    const album = await c.env.DB.prepare('SELECT id FROM albums WHERE slug = ?').bind(slug).first<{ id: number }>();
    if (!album) return c.body(null, 204);
    const day = new Date().toISOString().slice(0, 10);
    await c.env.DB.batch([
      c.env.DB.prepare('UPDATE albums SET views = views + 1 WHERE id = ?').bind(album.id),
      c.env.DB.prepare(
        'INSERT INTO views_daily (day, album_id, count) VALUES (?, ?, 1) ON CONFLICT(day, album_id) DO UPDATE SET count = count + 1',
      ).bind(day, album.id),
    ]);
    return c.body(null, 204);
  });

  /* 壁纸输出：R2 / 外链 / Telegram 三种来源统一从这里走，可选附件下载 */
  async function serveImage(c: any, id: number, token: string | undefined, download: boolean) {
    if (!Number.isFinite(id)) return c.notFound();
    const env: Env = c.env;
    const settings = await getSettings(env);
    const p = await env.DB.prepare('SELECT * FROM photos WHERE id = ?').bind(id).first<Photo>();
    if (!p || !p.visible) return c.notFound();

    // 付费类目：未解锁时只放行前 freeCount 张试看，其余壁纸即使是直链也不给（封面 c* 除外）
    const isCoverToken = !!token && token.charAt(0) === 'c';
    const album = await env.DB.prepare('SELECT id, price FROM albums WHERE id = ?')
      .bind(p.album_id)
      .first<{ id: number; price: number }>();
    if (album && album.price > 0 && !isCoverToken) {
      const unlocked = await albumUnlocked(env, album.id, getBuyerToken(c));
      if (!unlocked) {
        const freeCount = Math.max(0, settings.pay.freeCount || 0);
        const rank = await env.DB.prepare(
          'SELECT COUNT(*) AS n FROM photos WHERE album_id = ? AND visible = 1 AND (sort < ? OR (sort = ? AND id <= ?))',
        )
          .bind(p.album_id, p.sort, p.sort, p.id)
          .first<{ n: number }>();
        if ((rank?.n ?? 0) > freeCount) return c.notFound();
      }
    }

    const referer = c.req.header('referer');
    if (settings.antiCopy.enabled && settings.antiCopy.refererCheck && referer) {
      try {
        const refHost = new URL(referer).host;
        const selfHost = new URL(c.req.url).host;
        if (refHost !== selfHost) return c.text('forbidden', 403);
      } catch {
        /* ignore */
      }
    }

    const cacheControl = token ? 'public, max-age=31536000, immutable' : 'public, max-age=300';

    const outHeaders = (mime: string, etag?: string): Headers => {
      const headers = new Headers();
      headers.set('content-type', mime);
      headers.set('cache-control', cacheControl);
      headers.set('x-content-type-options', 'nosniff');
      headers.set('content-disposition', download ? `attachment; filename="${filenameFor(p, mime)}"` : 'inline');
      headers.set('accept-ranges', 'bytes');
      if (etag) headers.set('etag', etag);
      return headers;
    };

    if (p.ext_url && !p.disp_key && !p.orig_key) {
      const res = await fetch(p.ext_url, {
        cf: { cacheEverything: true, cacheTtl: 86400 },
        headers: downloadHeaders(p.ext_url),
      } as RequestInit);
      if (!res.ok) {
        return c.body(BROKEN_SVG, 200, {
          'content-type': 'image/svg+xml; charset=utf-8',
          'cache-control': 'no-store',
        });
      }
      const mime = res.headers.get('content-type') || 'image/jpeg';
      return new Response(res.body, { headers: outHeaders(mime) });
    }

    const key = p.disp_key || p.orig_key;
    if (!key) {
      if (!p.tg_file) return c.notFound();
      const dl = await tgDownload(settings, p.tg_file).catch(() => null);
      if (!dl) {
        return c.body(BROKEN_SVG, 200, {
          'content-type': 'image/svg+xml; charset=utf-8',
          'cache-control': 'no-store',
        });
      }
      const responseMime = /^application\/octet-stream(?:;|$)/i.test(dl.mime) ? p.mime : dl.mime;
      return new Response(dl.bytes, { headers: outHeaders(responseMime || p.mime || 'image/jpeg') });
    }

    // 视频 / 动态壁纸需要 Range 才能拖动进度与在 iOS 上播放
    const range = c.req.header('range');
    const obj = await env.BUCKET.get(key, range ? { range: c.req.raw.headers } : undefined);
    if (!obj) return c.notFound();
    const objMime = obj.httpMetadata?.contentType || '';
    const mime = /^application\/octet-stream(?:;|$)/i.test(objMime)
      ? p.mime || mimeFromKey(key)
      : objMime || p.mime || mimeFromKey(key);
    const headers = outHeaders(mime, obj.httpEtag);
    const r = obj as R2ObjectBody & { range?: { offset?: number; length?: number } };
    if (r.range && typeof r.range.offset === 'number') {
      const start = r.range.offset;
      const len = r.range.length ?? 0;
      const total = (obj as any).size ?? 0;
      if (total) {
        headers.set('content-range', `bytes ${start}-${start + len - 1}/${total}`);
        headers.set('content-length', String(len));
        return new Response(r.body, { status: 206, headers });
      }
    }
    return new Response(obj.body, { headers });
  }

  /* 动态壁纸封面帧：/p/:id/:token */
  app.get('/p/:id/:token?', async (c) => {
    const id = Number(c.req.param('id'));
    if (!Number.isFinite(id)) return c.notFound();
    const p = await c.env.DB.prepare('SELECT poster_key, media FROM photos WHERE id = ?')
      .bind(id)
      .first<{ poster_key: string | null; media: string }>();
    if (!p || p.media !== 'video') return c.notFound();
    const headers = new Headers({
      'cache-control': 'public, max-age=31536000, immutable',
      'x-content-type-options': 'nosniff',
    });
    const obj = p.poster_key ? await c.env.BUCKET.get(p.poster_key) : null;
    if (!obj) {
      headers.set('content-type', 'image/svg+xml; charset=utf-8');
      return new Response(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360"><rect width="640" height="360" fill="#101218"/><circle cx="320" cy="180" r="42" fill="#6ea8ff"/><path d="M308 157v46l40-23z" fill="#08090c"/></svg>',
        { headers },
      );
    }
    obj.writeHttpMetadata(headers);
    headers.set('content-type', 'image/jpeg');
    return new Response(obj.body, { headers });
  });

  /* 页面里显示的壁纸：/i/:id/:token */
  app.get('/i/:id/:token?', (c) => serveImage(c, Number(c.req.param('id')), c.req.param('token'), false));

  /* 下载壁纸：/w/:id/:token（永远带附件头，浏览器直接存文件） */
  app.get('/w/:id/:token?', (c) => serveImage(c, Number(c.req.param('id')), c.req.param('token'), true));

  /* 旧记录缺宽高时补读一次，按真实比例显示 */
  app.get('/api/wall/size/:id', async (c) => {
    const id = Number(c.req.param('id'));
    if (!Number.isFinite(id)) return c.json({ error: 'bad id' }, 400);
    const p = await c.env.DB.prepare('SELECT * FROM photos WHERE id = ?').bind(id).first<Photo>();
    if (!p) return c.notFound();
    if (p.w && p.h) return c.json({ w: p.w, h: p.h, orientation: p.orientation || guessOrientation(p.w, p.h) });
    let bytes: ArrayBuffer | null = null;
    if (p.disp_key || p.orig_key) {
      const obj = await c.env.BUCKET.get((p.disp_key || p.orig_key) as string);
      if (obj) bytes = await obj.arrayBuffer();
    } else if (p.ext_url) {
      const res = await fetch(p.ext_url, { headers: downloadHeaders(p.ext_url) }).catch(() => null);
      if (res?.ok) bytes = await res.arrayBuffer();
    }
    if (!bytes) return c.json({ error: 'no source' }, 404);
    const dim = imageSize(new Uint8Array(bytes));
    if (!dim) return c.json({ error: 'cannot parse' }, 400);
    const orientation = guessOrientation(dim.w, dim.h);
    await c.env.DB.prepare('UPDATE photos SET w = ?, h = ?, orientation = ? WHERE id = ?')
      .bind(dim.w, dim.h, orientation, id)
      .run();
    return c.json({ w: dim.w, h: dim.h, orientation });
  });

  app.get('/about', async (c) => {
    const settings = await getSettings(c.env);
    return c.html(doc(AboutPage({ settings })), 200, { 'cache-control': 'public, max-age=60' });
  });

  app.get('/robots.txt', (c) =>
    c.text(['User-agent: *', 'Allow: /', 'Disallow: /admin', 'Disallow: /api/', 'Disallow: /i/', `Sitemap: ${new URL(c.req.url).origin}/sitemap.xml`].join('\n')),
  );

  app.get('/sitemap.xml', async (c) => {
    const origin = new URL(c.req.url).origin;
    const albums = await albumCovers(c.env);
    const urls = [
      `<url><loc>${origin}/</loc><changefreq>daily</changefreq></url>`,
      `<url><loc>${origin}/desktop</loc><changefreq>daily</changefreq></url>`,
      ...albums.map((a) => `<url><loc>${origin}/a/${a.slug}</loc><changefreq>weekly</changefreq></url>`),
    ];
    return c.body(
      `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('')}</urlset>`,
      200,
      { 'content-type': 'application/xml; charset=utf-8' },
    );
  });
}

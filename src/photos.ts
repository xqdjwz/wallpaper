import type { Env, Photo } from './types';
import type { SiteSettings } from './settings';
import { deleteObjects, extFromMime } from './r2';
import { tgDelete, tgFileExists } from './telegram';

export function makeKey(albumId: number, hash: string, mime: string, variant: 'o' | 'd' | 'p') {
  const d = new Date();
  const ym = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  return `photos/${albumId}/${ym}/${hash.slice(0, 16)}_${variant}.${extFromMime(mime)}`;
}

/**
 * 删除照片：本地 R2 对象 + Telegram 消息 + 数据库记录一并清除。
 * Telegram 失败不阻塞本地删除（返回失败数量用于提示）。
 */
export async function deletePhotos(
  env: Env,
  settings: SiteSettings,
  photos: Photo[],
): Promise<{ removed: number; tgFailed: number }> {
  if (!photos.length) return { removed: 0, tgFailed: 0 };
  const keys: string[] = [];
  let tgFailed = 0;

  for (const p of photos) {
    if (p.orig_key) keys.push(p.orig_key);
    if (p.disp_key) keys.push(p.disp_key);
  }
  await deleteObjects(env, keys);

  await Promise.all(
    photos
      .filter((p) => p.tg_msg && p.tg_chat)
      .map(async (p) => {
        const ok = await tgDelete(settings, p.tg_chat as string, p.tg_msg as number).catch(() => false);
        if (!ok) tgFailed++;
      }),
  );

  const ids = photos.map((p) => p.id);
  await env.DB.prepare(`DELETE FROM photos WHERE id IN (${ids.map(() => '?').join(',')})`)
    .bind(...ids)
    .run();

  return { removed: ids.length, tgFailed };
}

export async function loadPhotos(env: Env, ids: number[]): Promise<Photo[]> {
  if (!ids.length) return [];
  const { results } = await env.DB.prepare(
    `SELECT * FROM photos WHERE id IN (${ids.map(() => '?').join(',')})`,
  )
    .bind(...ids)
    .all<Photo>();
  return results ?? [];
}

/**
 * 反向同步：R2 对象或 Telegram 里的文件被手动删掉时，网站上对应的照片也删掉。
 * 说明：Bot API 不会推送「消息被删除」事件，因此用定时核对实现（cron 每 6 小时一次，后台也可手动触发）。
 * 判定规则：这张照片在 R2 的对象全部不存在，或 Telegram 里的文件已失效，就认为源已删除。
 */
export async function reconcileStorage(
  env: Env,
  settings: SiteSettings,
): Promise<{ checked: number; deleted: number }> {
  const { results } = await env.DB.prepare('SELECT * FROM photos ORDER BY id DESC LIMIT 500').all<Photo>();
  const rows = results ?? [];
  const gone: Photo[] = [];

  for (const p of rows) {
    const keys = [p.orig_key, p.disp_key].filter((k): k is string => !!k);
    let alive = false;

    for (const key of keys) {
      const head = await env.BUCKET.head(key).catch(() => null);
      if (head) {
        alive = true;
        break;
      }
    }
    // 只有外链的照片没有 R2 对象，交给外链自己管理
    if (!keys.length && p.ext_url) alive = true;

    if (alive && p.tg_file && settings.tg.token) {
      alive = await tgFileExists(settings, p.tg_file).catch(() => true);
    }

    if (!alive) gone.push(p);
  }

  if (gone.length) await deletePhotos(env, settings, gone);
  return { checked: rows.length, deleted: gone.length };
}

import type { Album, Photo } from './types';
import type { SiteSettings } from './settings';

/** 动态壁纸封面帧：/p/:id/:token */
export function posterPath(p: Pick<Photo, 'id' | 'created_at'>): string {
  return `/p/${p.id}/${p.created_at}`;
}

export function imgPath(p: Pick<Photo, 'id' | 'disp_key' | 'orig_key' | 'created_at'>): string {
  const k = p.disp_key || p.orig_key || '';
  const token = k ? k.replace(/[^a-zA-Z0-9]/g, '').slice(-12) : String(p.created_at);
  return `/i/${p.id}/${token}`;
}

/** 下载地址：/w/:id/:token，响应带附件头，浏览器直接存文件 */
export function downloadPath(p: Pick<Photo, 'id' | 'disp_key' | 'orig_key' | 'created_at'>): string {
  const k = p.disp_key || p.orig_key || '';
  const token = k ? k.replace(/[^a-zA-Z0-9]/g, '').slice(-12) : String(p.created_at);
  return `/w/${p.id}/${token}`;
}

export function coverPath(
  albumId: number,
  coverPhotoId: number | null | undefined,
  coverMedia?: string | null,
  createdAt?: number | null,
): string | null {
  if (!coverPhotoId) return null;
  if (coverMedia === 'video') return createdAt ? `/p/${coverPhotoId}/${createdAt}` : `/p/${coverPhotoId}`;
  return `/i/${coverPhotoId}/c${albumId}`;
}

export function fmtViews(n: number): string {
  if (!n) return '0';
  if (n >= 100000000) return (n / 100000000).toFixed(1).replace(/\.0$/, '') + '亿';
  if (n >= 10000) return (n / 10000).toFixed(1).replace(/\.0$/, '') + '万';
  return String(n);
}

export function money(fen: number): string {
  return '¥' + (fen / 100).toFixed(2);
}

/** 2025.12.22 */
export function fmtDate(ts: number | null | undefined): string {
  if (!ts) return '';
  const d = new Date(ts * 1000);
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
}

/** 2025.12.22 18:20 */
export function fmtDateTime(ts: number | null | undefined): string {
  if (!ts) return '';
  const d = new Date(ts * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${fmtDate(ts)} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 防盗水印覆盖层：用内联 SVG 做平铺文字 */
export function overlayStyle(settings: SiteSettings): string {
  const wm = settings.watermark;
  const text = (wm.text || settings.siteName || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const color = wm.color || '#ffffff';
  const opacity = Math.min(1, Math.max(0.05, wm.opacity || 0.3)) * 0.55;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="240"><text x="180" y="120" fill="${color}" fill-opacity="${opacity.toFixed(
    2,
  )}" font-size="15" font-family="system-ui,sans-serif" text-anchor="middle" transform="rotate(-24 180 120)">${text}</text></svg>`;
  return `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}")`;
}

export function albumCoverId(a: Album & { cover_id?: number | null }): number | null {
  return (a as any).cover_id ?? null;
}

/** 壁纸方向：mobile 手机竖屏 / desktop 电脑横屏。优先看照片自身，其次看类目 */
export type Orientation = 'mobile' | 'desktop';

export function orientationOf(src: { orientation?: string | null; kind?: string | null; category?: string | null }): Orientation {
  if (src.orientation === 'mobile' || src.orientation === 'desktop') return src.orientation;
  if (src.kind === 'mobile' || src.kind === 'desktop') return src.kind;
  if (src.category === 'desktop') return 'desktop';
  return 'mobile';
}

/** 类目中文名 */
export function categoryLabel(orientation: string | null | undefined): string {
  return orientation === 'desktop' ? '电脑壁纸' : '手机壁纸';
}

/** 壁纸名：类目名 + 两位编号，例如 手机壁纸01、电脑壁纸02 */
export function photoName(albumTitle: string, seq: number, fallback = 1): string {
  const n = seq > 0 ? seq : fallback;
  return `${albumTitle}${String(n).padStart(2, '0')}`;
}

/** 按画面方向推断（照片没有显式标记时） */
export function guessOrientation(w: number, h: number): Orientation {
  return h > w ? 'mobile' : 'desktop';
}

/** 标签拆分：逗号 / 顿号 / 空格分隔，去掉开头的 #，最多 12 个 */
export function splitTags(input: string | null | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of String(input || '').split(/[,，、\s]+/)) {
    const t = raw.trim().replace(/^#+/, '');
    if (!t || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t.slice(0, 20));
    if (out.length >= 12) break;
  }
  return out;
}

/** 标签规范化成存库用的逗号分隔串 */
export function normalizeTags(input: unknown): string {
  return splitTags(String(input ?? '')).join(',');
}

/** 搜索框提交到 /search 的关键词清洗 */
export function cleanQuery(q: string | null | undefined): string {
  return String(q || '').replace(/\s+/g, ' ').trim().slice(0, 60);
}

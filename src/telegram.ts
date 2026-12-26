import type { SiteSettings } from './settings';

const API = 'https://api.telegram.org';

export interface TgResult {
  ok: boolean;
  result?: any;
  description?: string;
  error_code?: number;
}

export function tgReady(s: SiteSettings): boolean {
  return !!(s.tg.enabled && s.tg.token && s.tg.chatId);
}

export async function tgCall(token: string, method: string, params: Record<string, any> = {}): Promise<TgResult> {
  if (!token) return { ok: false, description: 'no token' };
  const res = await fetch(`${API}/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({ ok: false, description: 'bad json' }))) as TgResult;
  return data;
}

/** 上传图片到频道 / 群组：小图按照片发，大图按文件发 */
export async function tgUpload(
  s: SiteSettings,
  bytes: ArrayBuffer | Uint8Array,
  filename: string,
  mime: string,
  caption: string,
): Promise<{ chat: string; msg: number; file: string } | null> {
  if (!tgReady(s)) return null;
  const size = (bytes as any).byteLength ?? 0;
  const canPhoto = size <= 9.5 * 1024 * 1024;

  const send = async (method: 'sendPhoto' | 'sendDocument', field: 'photo' | 'document') => {
    const form = new FormData();
    form.append('chat_id', s.tg.chatId);
    if (caption) {
      form.append('caption', caption.slice(0, 900));
      form.append('parse_mode', 'HTML');
    }
    form.append('disable_notification', 'true');
    form.append(field, new Blob([bytes as any], { type: mime || 'application/octet-stream' }), filename);
    const res = await fetch(`${API}/bot${s.tg.token}/${method}`, { method: 'POST', body: form });
    return (await res.json().catch(() => ({ ok: false }))) as TgResult;
  };

  let data = canPhoto ? await send('sendPhoto', 'photo') : await send('sendDocument', 'document');
  if (!data.ok && canPhoto) data = await send('sendDocument', 'document');
  if (!data.ok) {
    console.error('telegram upload failed', data.description);
    return null;
  }
  const media = data.result?.document ?? data.result?.photo?.at?.(-1);
  return { chat: String(data.result?.chat?.id ?? s.tg.chatId), msg: data.result.message_id, file: media?.file_id ?? '' };
}

export async function tgDelete(s: SiteSettings, chat: string, messageId: number): Promise<boolean> {
  if (!s.tg.token) return false;
  const r = await tgCall(s.tg.token, 'deleteMessage', { chat_id: chat, message_id: messageId });
  return r.ok;
}

/** 文件是否仍然存在（用于反向同步：Telegram 侧删了，网站也删） */
export async function tgFileExists(s: SiteSettings, fileId: string): Promise<boolean> {
  if (!s.tg.token || !fileId) return true;
  const r = await tgCall(s.tg.token, 'getFile', { file_id: fileId });
  return r.ok;
}

export async function tgDownload(s: SiteSettings, fileId: string): Promise<{ bytes: ArrayBuffer; mime: string } | null> {
  const r = await tgCall(s.tg.token, 'getFile', { file_id: fileId });
  if (!r.ok || !r.result?.file_path) return null;
  const res = await fetch(`${API}/file/bot${s.tg.token}/${r.result.file_path}`);
  if (!res.ok) return null;
  const mime = res.headers.get('content-type') || 'image/jpeg';
  return { bytes: await res.arrayBuffer(), mime };
}

/** 拿频道里某条消息的文件（webhook 导入时用） */
export function pickUpdateFile(update: any): { fileId: string; mime: string; name: string } | null {
  const msg = update?.channel_post ?? update?.message ?? update?.edited_channel_post;
  if (!msg) return null;
  if (msg.document && String(msg.document.mime_type ?? '').startsWith('image/')) {
    return {
      fileId: msg.document.file_id,
      mime: msg.document.mime_type || 'image/jpeg',
      name: msg.document.file_name || 'photo.jpg',
    };
  }
  if (Array.isArray(msg.photo) && msg.photo.length) {
    const largest = msg.photo[msg.photo.length - 1];
    return { fileId: largest.file_id, mime: 'image/jpeg', name: 'photo.jpg' };
  }
  return null;
}

export function updateCaption(update: any): string {
  const msg = update?.channel_post ?? update?.message ?? update?.edited_channel_post;
  return [msg?.caption, msg?.text].filter(Boolean).join(' ').trim();
}

export function updateMessageId(update: any): number | null {
  const msg = update?.channel_post ?? update?.message ?? update?.edited_channel_post;
  return msg?.message_id ?? null;
}

export function updateChatId(update: any): string | null {
  const msg = update?.channel_post ?? update?.message ?? update?.edited_channel_post;
  return msg?.chat?.id != null ? String(msg.chat.id) : null;
}

/**
 * 一批图片作为「相册」发出去（最多 10 张一组），在频道里会聚成一块照片网格。
 * 能按图片发（type=photo）就按图片发；太大或比例太离谱的退回文件（document）。
 */
export async function tgSendMediaGroup(
  s: SiteSettings,
  items: {
    bytes: ArrayBuffer | Uint8Array;
    name: string;
    mime: string;
    caption: string;
    w?: number;
    h?: number;
  }[],
): Promise<{ msg: number; file: string }[]> {
  if (!tgReady(s) || !items.length) return [];
  const form = new FormData();
  form.append('chat_id', s.tg.chatId);
  const media = items.slice(0, 10).map((it, i) => {
    form.append('file' + i, new Blob([it.bytes as any], { type: it.mime || 'image/jpeg' }), it.name);
    const size = (it.bytes as any).byteLength ?? 0;
    const w = Number(it.w || 0);
    const h = Number(it.h || 0);
    const ratioOk = !w || !h || (w + h <= 10000 && Math.max(w, h) / Math.min(w, h) <= 20);
    const item: Record<string, unknown> = {
      type: size <= 9.5 * 1024 * 1024 && ratioOk ? 'photo' : 'document',
      media: 'attach://file' + i,
    };
    if (it.caption) {
      item.caption = it.caption.slice(0, 900);
      item.parse_mode = 'HTML';
    }
    return item;
  });
  form.append('media', JSON.stringify(media));

  const res = await fetch(`${API}/bot${s.tg.token}/sendMediaGroup`, { method: 'POST', body: form });
  const data = (await res.json().catch(() => ({ ok: false }))) as TgResult;
  if (!data.ok) {
    console.error('sendMediaGroup failed', data.description);
    return [];
  }
  return (data.result ?? []).map((m: any) => ({
    msg: m.message_id,
    file: m.document?.file_id ?? m.photo?.at?.(-1)?.file_id ?? '',
  }));
}

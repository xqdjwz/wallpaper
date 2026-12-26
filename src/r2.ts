import type { Env } from './types';

export async function putObject(
  env: Env,
  key: string,
  body: ArrayBuffer | Uint8Array | ReadableStream,
  contentType?: string,
) {
  return env.BUCKET.put(key, body as any, {
    httpMetadata: contentType ? { contentType } : undefined,
  });
}

export async function getObject(env: Env, key: string) {
  return env.BUCKET.get(key);
}

export async function deleteObjects(env: Env, keys: (string | null | undefined)[]) {
  const list = keys.filter((k): k is string => !!k);
  if (!list.length) return;
  await env.BUCKET.delete(list);
}

export function extFromMime(mime: string): string {
  const m = mime.toLowerCase();
  if (m.startsWith('video/mp4')) return 'mp4';
  if (m.startsWith('video/webm')) return 'webm';
  if (m.startsWith('video/quicktime')) return 'mov';
  if (m.startsWith('video/x-m4v')) return 'm4v';
  if (m.includes('png')) return 'png';
  if (m.includes('webp')) return 'webp';
  if (m.includes('avif')) return 'avif';
  if (m.includes('gif')) return 'gif';
  if (m.includes('heic')) return 'heic';
  return 'jpg';
}

export function mimeFromKey(key: string): string {
  const ext = key.split('.').pop()?.toLowerCase() ?? 'jpg';
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'avif') return 'image/avif';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'mp4' || ext === 'm4v') return 'video/mp4';
  if (ext === 'webm') return 'video/webm';
  if (ext === 'mov') return 'video/quicktime';
  return 'image/jpeg';
}

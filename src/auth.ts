import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { Env } from './types';
import { getSecret, getSettingValue } from './settings';
import { b64FromBytes, bytesFromB64, bytesToHex, hmacSha256, randomHex, sha256Hex } from './util';

const SESSION_COOKIE = 'pb_session';
const SESSION_TTL = 60 * 60 * 24 * 14;

/* --------------------------------- 密码 ---------------------------------- */

const PBKDF2_ITERATIONS = 100_000;

export async function hashPassword(password: string, saltHex?: string) {
  const salt = saltHex ? bytesFromB64(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const base = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password) as unknown as BufferSource,
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as unknown as BufferSource, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    base,
    256,
  );
  return { salt: b64FromBytes(salt), hash: bytesToHex(new Uint8Array(bits)) };
}

export async function verifyPassword(password: string, saltB64: string, expectedHash: string) {
  const { hash } = await hashPassword(password, saltB64);
  if (hash.length !== expectedHash.length) return false;
  let diff = 0;
  for (let i = 0; i < hash.length; i++) diff |= hash.charCodeAt(i) ^ expectedHash.charCodeAt(i);
  return diff === 0;
}

/** 首次运行：没有管理员时用 env.ADMIN_PASSWORD（默认 admin123）建一个 */
export async function ensureAdminSeeded(env: Env): Promise<void> {
  const c = await env.DB.prepare('SELECT COUNT(*) AS n FROM admins').first<{ n: number }>();
  if ((c?.n ?? 0) > 0) return;
  const pw = env.ADMIN_PASSWORD || 'admin123';
  const { salt, hash } = await hashPassword(pw);
  await env.DB.prepare(
    'INSERT INTO admins (username, pass_hash, salt, created_at) VALUES (?, ?, ?, ?)',
  )
    .bind('admin', hash, salt, Math.floor(Date.now() / 1000))
    .run();
}

/* --------------------------------- 会话 ---------------------------------- */

async function sign(value: string, secret: string) {
  return b64FromBytes(await hmacSha256(secret, value));
}

export async function createSession(c: Context, env: Env, username: string) {
  const payload = b64FromBytes(
    new TextEncoder().encode(
      JSON.stringify({ u: username, exp: Math.floor(Date.now() / 1000) + SESSION_TTL }),
    ),
  );
  const sig = await sign(payload, await getSecret(env));
  setCookie(c, SESSION_COOKIE, payload + '.' + sig, {
    path: '/',
    httpOnly: true,
    sameSite: 'Lax',
    maxAge: SESSION_TTL,
    secure: new URL(c.req.url).protocol === 'https:',
  });
}

export function clearSession(c: Context) {
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
}

export async function getSessionUser(c: Context, env: Env): Promise<string | null> {
  const raw = getCookie(c, SESSION_COOKIE);
  if (!raw) return null;
  const idx = raw.lastIndexOf('.');
  if (idx < 0) return null;
  const payload = raw.slice(0, idx);
  const sig = raw.slice(idx + 1);
  const expect = await sign(payload, await getSecret(env));
  if (expect !== sig) return null;
  try {
    const data = JSON.parse(new TextDecoder().decode(bytesFromB64(payload)));
    if (!data.exp || data.exp < Math.floor(Date.now() / 1000)) return null;
    return data.u as string;
  } catch {
    return null;
  }
}

/* 简易登录限流（单 isolate 内存） */
const attempts = new Map<string, { n: number; ts: number }>();

export function tooManyAttempts(ip: string): boolean {
  const rec = attempts.get(ip);
  if (!rec) return false;
  if (Date.now() - rec.ts > 5 * 60 * 1000) {
    attempts.delete(ip);
    return false;
  }
  return rec.n >= 8;
}

export function recordAttempt(ip: string, ok: boolean) {
  if (ok) {
    attempts.delete(ip);
    return;
  }
  const rec = attempts.get(ip);
  if (!rec || Date.now() - rec.ts > 5 * 60 * 1000) attempts.set(ip, { n: 1, ts: Date.now() });
  else rec.n++;
}

export const requireAdmin: MiddlewareHandler<{ Bindings: Env }> = async (c, next) => {
  const user = await getSessionUser(c, c.env);
  if (!user) {
    if (c.req.path.startsWith('/api/')) return c.json({ error: 'unauthorized' }, 401);
    return c.redirect('/admin/login');
  }
  c.set('admin' as never, user as never);
  await next();
};

/* ------------------------------ 访客解锁令牌 ------------------------------ */

export const BUYER_COOKIE = 'pb_buyer';

export function getBuyerToken(c: Context): string | null {
  return getCookie(c, BUYER_COOKIE) ?? null;
}

export function ensureBuyerToken(c: Context): string {
  const existing = getBuyerToken(c);
  if (existing && /^[0-9a-f]{32,64}$/.test(existing)) return existing;
  const token = randomHex(16);
  setCookie(c, BUYER_COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'Lax',
    maxAge: 60 * 60 * 24 * 180,
    secure: new URL(c.req.url).protocol === 'https:',
  });
  return token;
}

/** 站内绝对地址 */
export function siteOrigin(c: Context, env?: Env): string {
  const url = new URL(c.req.url);
  const host = c.req.header('x-forwarded-host') || url.host;
  return `${url.protocol}//${host}`;
}

/** Telegram webhook 的路径密钥 */
export async function tgWebhookSecret(env: Env, token: string): Promise<string> {
  void (await getSettingValue(env, 'tg_secret'));
  return (await sha256Hex(token + '|wallpaper')).slice(0, 24);
}

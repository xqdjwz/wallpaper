/* 纯 WebCrypto 工具集：哈希、HMAC、MD5、RSA 签名 / 验签、Base64、DER */

const TE = new TextEncoder();

export const nowSec = () => Math.floor(Date.now() / 1000);

export function bytesFromB64(input: string): Uint8Array {
  const bin = atob(input.replace(/\s+/g, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function b64FromBytes(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export function bytesToHex(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += b.toString(16).padStart(2, '0');
  return s;
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/[^0-9a-fA-F]/g, '');
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export async function sha256Hex(data: ArrayBuffer | Uint8Array | string): Promise<string> {
  const buf =
    typeof data === 'string'
      ? TE.encode(data)
      : data instanceof Uint8Array
        ? data
        : new Uint8Array(data);
  const digest = await crypto.subtle.digest('SHA-256', buf as unknown as BufferSource);
  return bytesToHex(new Uint8Array(digest));
}

export async function hmacSha256(key: string | Uint8Array, msg: string): Promise<Uint8Array> {
  const keyBytes = typeof key === 'string' ? TE.encode(key) : key;
  const ck = await crypto.subtle.importKey(
    'raw',
    keyBytes as unknown as BufferSource,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', ck, TE.encode(msg) as unknown as BufferSource);
  return new Uint8Array(sig);
}

export function randomHex(bytes = 16): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return bytesToHex(arr);
}

/** 随机订单号 / 短 id */
export function newTradeNo(prefix = 'PB'): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    prefix +
    d.getFullYear() +
    pad(d.getMonth() + 1) +
    pad(d.getDate()) +
    pad(d.getHours()) +
    pad(d.getMinutes()) +
    pad(d.getSeconds()) +
    randomHex(3)
  );
}

export function slugify(input: string): string {
  const s = input
    .trim()
    .toLowerCase()
    .replace(/['"`]/g, '')
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return s || 'album-' + randomHex(2);
}

/* ---------------------------------- MD5 ---------------------------------- */

const MD5_S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9,
  14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];

function md5Bytes(msg: Uint8Array): Uint8Array {
  const K = new Uint32Array(64);
  for (let i = 0; i < 64; i++) K[i] = (Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0;

  let a0 = 0x67452301,
    b0 = 0xefcdab89,
    c0 = 0x98badcfe,
    d0 = 0x10325476;

  const len = msg.length;
  const total = (((len + 8) >> 6) + 1) << 6;
  const buf = new Uint8Array(total);
  buf.set(msg);
  buf[len] = 0x80;
  const dv = new DataView(buf.buffer);
  const bits = len * 8;
  dv.setUint32(total - 8, bits >>> 0, true);
  dv.setUint32(total - 4, Math.floor(bits / 0x100000000), true);

  const M = new Uint32Array(16);
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) M[i] = dv.getUint32(off + i * 4, true);
    let A = a0,
      B = b0,
      C = c0,
      D = d0;
    for (let i = 0; i < 64; i++) {
      let F: number;
      let g: number;
      if (i < 16) {
        F = (B & C) | (~B & D);
        g = i;
      } else if (i < 32) {
        F = (D & B) | (~D & C);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        F = B ^ C ^ D;
        g = (3 * i + 5) % 16;
      } else {
        F = C ^ (B | ~D);
        g = (7 * i) % 16;
      }
      F = (F + A + K[i] + M[g]) >>> 0;
      A = D;
      D = C;
      C = B;
      const s = MD5_S[i];
      B = (B + ((F << s) | (F >>> (32 - s)))) >>> 0;
    }
    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }

  const out = new Uint8Array(16);
  const odv = new DataView(out.buffer);
  odv.setUint32(0, a0, true);
  odv.setUint32(4, b0, true);
  odv.setUint32(8, c0, true);
  odv.setUint32(12, d0, true);
  return out;
}

export function md5Hex(input: string | Uint8Array): string {
  const bytes = typeof input === 'string' ? TE.encode(input) : input;
  return bytesToHex(md5Bytes(bytes));
}

/* ---------------------------------- RSA ---------------------------------- */

/** 从 PEM / 裸 Base64 里取出 DER 字节 */
export function pemToDer(pem: string): Uint8Array {
  const body = String(pem || '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(/\\r/g, '')
    .replace(/\\n/g, '\n')
    .replace(/-----BEGIN [^-]+-----/g, '')
    .replace(/-----END [^-]+-----/g, '')
    .replace(/\s+/g, '')
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  return bytesFromB64(body);
}

function derLen(len: number): number[] {
  if (len < 0x80) return [len];
  if (len < 0x100) return [0x81, len];
  if (len < 0x10000) return [0x82, len >> 8, len & 0xff];
  return [0x83, (len >> 16) & 0xff, (len >> 8) & 0xff, len & 0xff];
}

/** 读 DER 的长度字段，返回长度与内容起点 */
function derReadLen(der: Uint8Array, off: number): { len: number; next: number } {
  const b = der[off];
  if (b === undefined) return { len: 0, next: off };
  if (b < 0x80) return { len: b, next: off + 1 };
  const n = b & 0x7f;
  let len = 0;
  for (let i = 0; i < n; i++) len = len * 256 + (der[off + 1 + i] ?? 0);
  return { len, next: off + 1 + n };
}

/** PKCS#1 RSAPrivateKey -> PKCS#8 PrivateKeyInfo */
export function pkcs1ToPkcs8(pkcs1: Uint8Array): Uint8Array {
  const version = [0x02, 0x01, 0x00];
  const algId = [
    0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00,
  ];
  const octet = [0x04, ...derLen(pkcs1.length), ...pkcs1];
  const inner = [...version, ...algId, ...octet];
  const out = [0x30, ...derLen(inner.length), ...inner];
  return new Uint8Array(out);
}

/** PKCS#1 RSAPublicKey -> SPKI SubjectPublicKeyInfo */
function pkcs1PubToSpki(pkcs1: Uint8Array): Uint8Array {
  const algId = [
    0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00,
  ];
  const bit = [0x03, ...derLen(pkcs1.length + 1), 0x00, ...pkcs1];
  const inner = [...algId, ...bit];
  return new Uint8Array([0x30, ...derLen(inner.length), ...inner]);
}

/** 跳过 SEQUENCE 头，看里面第一个元素是什么 */
function seqFirstElement(der: Uint8Array): { tag: number; off: number } | null {
  if (!der.length || der[0] !== 0x30) return null;
  const seq = derReadLen(der, 1);
  const off = seq.next;
  if (!seq.len || off >= der.length) return null;
  return { tag: der[off], off };
}

/**
 * 判断私钥 DER 是 PKCS#8 还是 PKCS#1。
 * 两者都以 INTEGER 0（version）开头，区别在第二个元素：
 * PKCS#8 是 AlgorithmIdentifier（SEQUENCE 0x30），PKCS#1 是 INTEGER（modulus 0x02）。
 * （之前按 der[3] === 0x02 判断，2048 位密钥长度用长格式编码 der[3] 是长度字节，会误判成 PKCS#1 再包一层，就报 Invalid PKCS8 input）
 */
function looksLikePkcs8(der: Uint8Array): boolean {
  const first = seqFirstElement(der);
  if (!first || first.tag !== 0x02) return false; // 第一个元素要是 version INTEGER
  const ver = derReadLen(der, first.off + 1);
  const afterVersion = ver.next + ver.len;
  return der[afterVersion] === 0x30;
}

/** 私钥转成可直接 importKey('pkcs8') 的 DER */
function privateKeyDer(pem: string): Uint8Array {
  const text = String(pem || '');
  const der = pemToDer(text);
  if (!der.length) throw new Error('私钥为空');
  // PEM 头最可靠：BEGIN RSA PRIVATE KEY = PKCS#1，BEGIN PRIVATE KEY = PKCS#8
  if (/BEGIN RSA PRIVATE KEY/i.test(text)) return looksLikePkcs8(der) ? der : pkcs1ToPkcs8(der);
  if (looksLikePkcs8(der)) return der;
  return pkcs1ToPkcs8(der);
}

const RSA_SIGN_ALG = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' } as const;

function rsaKeyError(e: unknown, pem: string): Error {
  const msg = String((e as any)?.message ?? e);
  const hint = /pkcs8|asn1|decod/i.test(msg)
    ? '（请贴完整的应用私钥，PKCS#8 与 PKCS#1 都支持；PEM 头可有可无）'
    : '';
  return new Error(msg + hint);
}

export async function importRsaPrivate(pem: string): Promise<CryptoKey> {
  const der = privateKeyDer(pem);
  try {
    return await crypto.subtle.importKey('pkcs8', der, RSA_SIGN_ALG, false, ['sign']);
  } catch (e) {
    // 有些平台导出的键格式特殊，最后再按 PKCS#1 包一次试试
    try {
      const raw = pemToDer(pem);
      const wrapped = looksLikePkcs8(raw) ? raw : pkcs1ToPkcs8(raw);
      return await crypto.subtle.importKey('pkcs8', wrapped, RSA_SIGN_ALG, false, ['sign']);
    } catch {
      throw rsaKeyError(e, pem);
    }
  }
}

export async function importRsaPrivateForDecrypt(pem: string): Promise<CryptoKey> {
  const der = privateKeyDer(pem);
  try {
    return await crypto.subtle.importKey(
      'pkcs8',
      der,
      { name: 'RSA-OAEP', hash: 'SHA-256' },
      false,
      ['decrypt'],
    );
  } catch (e) {
    throw rsaKeyError(e, pem);
  }
}

export async function importRsaPublic(pem: string): Promise<CryptoKey> {
  let der = pemToDer(pem);
  const first = seqFirstElement(der);
  // PUBLIC KEY 是 SPKI（第二个元素是 AlgorithmIdentifier SEQUENCE）；
  // RSA PUBLIC KEY 是 PKCS#1（第二个元素是 INTEGER modulus）
  if (first && first.tag === 0x02) der = pkcs1PubToSpki(der);
  return await crypto.subtle.importKey('spki', der, RSA_SIGN_ALG, false, ['verify']);
}

export async function rsaSignB64(pem: string, message: string): Promise<string> {
  const key = await importRsaPrivate(pem);
  const sig = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key,
    TE.encode(message) as unknown as BufferSource,
  );
  return b64FromBytes(new Uint8Array(sig));
}

export async function rsaVerifyB64(
  publicKeyPem: string,
  message: string,
  signatureB64: string,
): Promise<boolean> {
  try {
    const key = await importRsaPublic(publicKeyPem);
    return await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      key,
      bytesFromB64(signatureB64) as unknown as BufferSource,
      TE.encode(message) as unknown as BufferSource,
    );
  } catch {
    return false;
  }
}

/** 按参数名排序拼接，去掉空值与指定字段，用于支付宝 / 易支付签名 */
export function sortedQuery(params: Record<string, string | number | undefined>, skip: string[] = []) {
  return Object.keys(params)
    .filter((k) => !skip.includes(k) && params[k] !== undefined && params[k] !== '')
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join('&');
}

export function fmtBytes(n: number): string {
  if (!n) return '0 B';
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1024 / 1024).toFixed(2) + ' MB';
}

/** 1866 x 2800 竖版比例 */
export const PHOTO_RATIO_W = 1866;
export const PHOTO_RATIO_H = 2800;

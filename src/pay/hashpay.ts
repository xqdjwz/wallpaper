import {
  b64FromBytes,
  bytesFromB64,
  importRsaPrivateForDecrypt,
  rsaSignB64,
} from '../util';
import type { SiteSettings } from '../settings';

export interface HashPayConfig {
  baseUrl: string;
  merchantId: string;
  privateKey: string;
  currency: string;
}

function ts(): string {
  return String(Math.floor(Date.now() / 1000));
}

async function signedFetch(
  cfg: HashPayConfig,
  method: string,
  path: string,
  body?: any,
): Promise<any> {
  const timestamp = ts();
  const rawBody = body === undefined ? '' : JSON.stringify(body);
  const message = [method, path, timestamp, rawBody].join('\n');
  const signature = await rsaSignB64(cfg.privateKey, message);
  const base = cfg.baseUrl.replace(/\/+$/, '');
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      'X-Merchant-Id': cfg.merchantId,
      'X-Timestamp': timestamp,
      'X-Signature': signature,
    },
    body: method === 'GET' ? undefined : rawBody || undefined,
  });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return { error: { key: 'errors.bad_response', detail: text.slice(0, 200) } };
  }
}

/** 创建 HashPay 订单，返回收银台地址 */
export async function hashpayCreate(
  cfg: HashPayConfig,
  opts: { outTradeNo: string; amountFen: number; subject: string; returnUrl: string },
): Promise<{ ok: boolean; checkoutUrl?: string; error?: string; raw?: any }> {
  const body: any = {
    merchantNo: opts.outTradeNo,
    amount: Number((opts.amountFen / 100).toFixed(2)),
    currency: cfg.currency || 'CNY',
    description: opts.subject.slice(0, 200),
    return_url: opts.returnUrl,
  };
  try {
    const data = await signedFetch(cfg, 'POST', '/api/merchant/new', body);
    if (data?.error) {
      return { ok: false, error: `${data.error.key}: ${JSON.stringify(data.error.params ?? {})}`, raw: data };
    }
    if (!data?.checkoutUrl) return { ok: false, error: '未返回 checkoutUrl', raw: data };
    return { ok: true, checkoutUrl: data.checkoutUrl, raw: data };
  } catch (e: any) {
    return { ok: false, error: 'HashPay 请求失败：' + (e?.message ?? e) };
  }
}

export async function hashpayQuery(cfg: HashPayConfig, orderId: string): Promise<any> {
  return signedFetch(cfg, 'GET', `/api/order/${encodeURIComponent(orderId)}`);
}

/**
 * 回调解密：RSA-OAEP-256 解出 AES 密钥，再用 AES-256-GCM 解 data。
 * 明文结构：{ timestamp, payload: { orderId, merchantNo, amount, currency, status, payment } }
 */
export async function hashpayDecryptCallback(
  cfg: HashPayConfig,
  envelope: { alg?: string; key: string; iv: string; data: string },
): Promise<{ timestamp: number; payload: any } | null> {
  try {
    const priv = await importRsaPrivateForDecrypt(cfg.privateKey);
    const aesRaw = await crypto.subtle.decrypt(
      { name: 'RSA-OAEP' },
      priv,
      bytesFromB64(envelope.key) as unknown as BufferSource,
    );
    const aesKey = await crypto.subtle.importKey('raw', aesRaw, 'AES-GCM', false, ['decrypt']);
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: bytesFromB64(envelope.iv) as unknown as BufferSource },
      aesKey,
      bytesFromB64(envelope.data) as unknown as BufferSource,
    );
    return JSON.parse(new TextDecoder().decode(plain));
  } catch (e) {
    console.error('hashpay decrypt failed', e);
    return null;
  }
}

export function hashpayEnabled(s: SiteSettings): boolean {
  const h = s.pay.hashpay;
  return !!(s.pay.enabled && h.enabled && h.baseUrl && h.merchantId && h.privateKey);
}

export function b64(bytes: Uint8Array): string {
  return b64FromBytes(bytes);
}

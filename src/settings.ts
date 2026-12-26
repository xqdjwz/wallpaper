import type { Env } from './types';
import { randomHex } from './util';

export interface SiteSettings {
  siteName: string;
  siteDesc: string;
  logoUrl: string;
  footer: string;
  seoKeywords: string;
  ratio: { w: number; h: number };
  watermark: {
    enabled: boolean;
    text: string;
    position: 'top-left' | 'top-center' | 'top-right' | 'middle-left' | 'center' | 'middle-right' | 'bottom-left' | 'bottom-center' | 'bottom-right';
    opacity: number;
    size: number;
    color: string;
    shadow: boolean;
  };
  compress: {
    enabled: boolean;
    quality: number;
    format: 'webp' | 'jpeg' | 'avif';
    maxWidth: number;
    keepOriginals: boolean;
  };
  antiCopy: {
    enabled: boolean;
    noContextMenu: boolean;
    noDrag: boolean;
    overlay: boolean;
    refererCheck: boolean;
  };
  lazy: boolean;
  tip: {
    enabled: boolean;
    qrUrl: string;
    note: string;
  };
  paging: {
    photoPageSize: number;
    albumPageSize: number;
  };
  tg: {
    enabled: boolean;
    token: string;
    chatId: string;
    autoImport: boolean;
    defaultAlbumId: number;
    backupOnUpload: boolean;
    secret: string;
  };
  pay: {
    enabled: boolean;
    currency: string;
    alipay: {
      enabled: boolean;
      appId: string;
      privateKey: string;
      publicKey: string;
      gateway: string;
      qr: { enabled: boolean; label: string };
      page: { enabled: boolean; label: string };
      wap: { enabled: boolean; label: string };
    };
    epay: {
      enabled: boolean;
      url: string;
      pid: string;
      key: string;
      type: string;
      types: string[];
      labels: Record<string, string>;
    };
    hashpay: {
      enabled: boolean;
      baseUrl: string;
      merchantId: string;
      privateKey: string;
      currency: string;
      label: string;
    };
  };
}

export const DEFAULT_SETTINGS: SiteSettings = {
  siteName: '星河壁纸',
  siteDesc: '手机壁纸 · 电脑壁纸 每日更新',
  logoUrl: '',
  footer: '',
  seoKeywords: '壁纸,手机壁纸,电脑壁纸,高清壁纸',
  ratio: { w: 1866, h: 2800 },
  watermark: {
    enabled: false,
    text: '© 星河壁纸',
    position: 'bottom-right',
    opacity: 0.55,
    size: 3.2,
    color: '#ffffff',
    shadow: true,
  },
  compress: {
    enabled: true,
    quality: 82,
    format: 'webp',
    maxWidth: 1866,
    keepOriginals: true,
  },
  antiCopy: {
    enabled: false,
    noContextMenu: true,
    noDrag: true,
    overlay: true,
    refererCheck: false,
  },
  lazy: true,
  tip: {
    enabled: false,
    qrUrl: '',
    note: '感谢你的支持！',
  },
  paging: {
    photoPageSize: 0,
    albumPageSize: 0,
  },
  tg: {
    enabled: false,
    token: '',
    chatId: '',
    autoImport: false,
    defaultAlbumId: 0,
    backupOnUpload: false,
    secret: '',
  },
  pay: {
    enabled: true,
    currency: 'CNY',
    alipay: {
      enabled: false,
      appId: '',
      privateKey: '',
      publicKey: '',
      gateway: 'https://openapi.alipay.com/gateway.do',
      qr: { enabled: true, label: '支付宝扫码（当面付）' },
      page: { enabled: false, label: '支付宝（电脑）' },
      wap: { enabled: false, label: '支付宝（手机）' },
    },
    epay: {
      enabled: false,
      url: '',
      pid: '',
      key: '',
      type: 'alipay',
      types: ['alipay'],
      labels: { alipay: '支付宝（易支付）', wxpay: '微信支付', qqpay: 'QQ 钱包' },
    },
    hashpay: {
      enabled: false,
      baseUrl: '',
      merchantId: '',
      privateKey: '',
      currency: 'CNY',
      label: '加密货币（HashPay）',
    },
  },
};

function merge<T>(base: T, patch: any): T {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return (patch === undefined ? base : patch) as T;
  const out: any = Array.isArray(base) ? [...base] : { ...base };
  for (const key of Object.keys(patch)) {
    const b = (base as any)?.[key];
    const p = patch[key];
    if (p && typeof p === 'object' && !Array.isArray(p) && b && typeof b === 'object' && !Array.isArray(b)) {
      out[key] = merge(b, p);
    } else {
      out[key] = p;
    }
  }
  return out as T;
}

export async function getSettings(env: Env): Promise<SiteSettings> {
  const row = await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind('site').first<{ value: string }>();
  if (!row?.value) return structuredClone(DEFAULT_SETTINGS);
  try {
    return merge(structuredClone(DEFAULT_SETTINGS), JSON.parse(row.value));
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

export async function saveSettings(env: Env, patch: Partial<SiteSettings>): Promise<SiteSettings> {
  const next = merge(await getSettings(env), patch);
  await env.DB.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  )
    .bind('site', JSON.stringify(next))
    .run();
  return next;
}

export async function getSettingValue(env: Env, key: string): Promise<string | null> {
  const row = await env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first<{ value: string }>();
  return row?.value ?? null;
}

export async function setSettingValue(env: Env, key: string, value: string): Promise<void> {
  await env.DB.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  )
    .bind(key, value)
    .run();
}

/** 会话 / 支付签名用的稳定密钥：优先环境变量，否则自动生成并存库 */
export async function getSecret(env: Env): Promise<string> {
  if (env.SESSION_SECRET) return env.SESSION_SECRET;
  let secret = await getSettingValue(env, 'app_secret');
  if (!secret) {
    secret = randomHex(32);
    await setSettingValue(env, 'app_secret', secret);
  }
  return secret;
}

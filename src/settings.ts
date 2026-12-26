import type { Env } from './types';
import { randomHex } from './util';

export interface SiteSettings {
  siteName: string;
  siteDesc: string;
  logoUrl: string;
  footer: string;
  seoKeywords: string;
  contact: {
    email: string;
    wechat: string;
  };
  /** 单页纯文本内容（后台「站点设置」里编辑，换行即分段） */
  pages: {
    about: string;
    contact: string;
    disclaimer: string;
    terms: string;
    privacy: string;
    apps: string;
  };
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
  contact: {
    email: '',
    wechat: '',
  },
  pages: {
    about:
      '这里收录手机壁纸与电脑壁纸两大类高清图片，顶部菜单栏一键切换两个类目。\n每张壁纸都有详情页：大图预览、分类 / 分辨率 / 大小 / 发布时间 / 下载量、标签一目了然，点「下载」即可保存原图。\n手机壁纸适配竖屏全屏，电脑壁纸为横屏大图。免费类目直接浏览和下载；付费类目可先看全部预览，解锁后永久下载。',
    contact:
      '如对壁纸版权、下载或合作有任何疑问，欢迎通过下面的方式联系我们。\n工作日一般在 24 小时内回复，周末可能稍晚，请耐心等待。',
    disclaimer:
      '本站所有壁纸图片均收集整理自网络或由作者投稿，仅供个人学习、欣赏与交流使用，版权归原作者所有。\n如本站内容侵犯了您的合法权益，请通过「联系我们」页面告知，我们会在核实后第一时间处理或删除。\n本站不对第三方网站的内容及下载资源承担责任，亦不对因使用本站资源造成的任何损失负责。',
    terms:
      '使用本站前请阅读本协议。访问或下载本站资源即视为您已同意本协议。\n本站壁纸仅限个人欣赏使用，未经授权不得用于商业用途、二次售卖、分发或上传到其他素材站、网盘群、公众号等渠道。\n付费套集为虚拟商品，购买后不支持退款，请在下单前确认分辨率与设备是否匹配。',
    privacy:
      '本站只在必要范围内收集信息：登录后台使用 Cookie 维持会话；付费订单会记录订单号、支付渠道、金额与下单时间，用于查询和核对。\n本站不会向第三方出售或出租您的个人信息，支付过程由对应的支付平台完成，本站不保存您的银行卡或支付账户密码。\n如您对本政策有疑问，可通过「联系我们」页面与我们沟通。',
    apps:
      '应用软件栏目用于发布站长推荐的壁纸相关工具与客户端，下载前请确认系统版本与设备是否匹配。\n软件版权归各自开发者所有，本站仅提供介绍与下载指引，使用过程中如遇问题请联系开发者或通过「联系我们」反馈。',
  },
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

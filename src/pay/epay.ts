import { md5Hex, sortedQuery } from '../util';
import type { SiteSettings } from '../settings';

export interface EpayConfig {
  url: string;
  pid: string;
  key: string;
  type: string;
}

/**
 * 彩虹易支付「老接口」：GET/POST 到 submit.php，参数签名 MD5。
 * 签名原文：按参数名排序后 a=b&c=d（去掉 sign / sign_type，空值不参与），末尾直接拼商户密钥。
 */
export function epaySign(params: Record<string, string>, key: string): string {
  return md5Hex(sortedQuery(params, ['sign', 'sign_type']) + key);
}

export function epaySubmitUrl(
  cfg: EpayConfig,
  opts: {
    outTradeNo: string;
    amountFen: number;
    subject: string;
    notifyUrl: string;
    returnUrl: string;
    siteName?: string;
    payType?: string;
  },
): string {
  const params: Record<string, string> = {
    pid: cfg.pid,
    type: opts.payType || cfg.type || 'alipay',
    out_trade_no: opts.outTradeNo,
    notify_url: opts.notifyUrl,
    return_url: opts.returnUrl,
    name: opts.subject.slice(0, 120),
    money: (opts.amountFen / 100).toFixed(2),
    sitename: opts.siteName ?? '',
  };
  for (const k of Object.keys(params)) if (params[k] === '') delete params[k];
  params.sign = epaySign(params, cfg.key);
  params.sign_type = 'MD5';

  const base = cfg.url.replace(/\/+$/, '');
  const qs = new URLSearchParams(params).toString();
  if (/submit\.php$/.test(base)) return `${base}?${qs}`;
  return `${base}/submit.php?${qs}`;
}

export function epayVerify(publicKeyIgnored: null, params: Record<string, string>, key: string): boolean {
  void publicKeyIgnored;
  const sign = params.sign;
  if (!sign) return false;
  const expect = epaySign(params, key);
  return expect.toLowerCase() === sign.toLowerCase();
}

export function epayEnabled(s: SiteSettings): boolean {
  const e = s.pay.epay;
  return !!(s.pay.enabled && e.enabled && e.url && e.pid && e.key);
}

/** 易支付可选的付款方式 */
export const EPAY_TYPES: { key: string; name: string }[] = [
  { key: 'alipay', name: '支付宝' },
  { key: 'wxpay', name: '微信支付' },
  { key: 'qqpay', name: 'QQ 钱包' },
];

/** 已启用的易支付通道（默认回落到 type 字段） */
export function epayTypes(s: SiteSettings): string[] {
  const e = s.pay.epay;
  const list = (e.types || []).filter(Boolean);
  return list.length ? list : [e.type || 'alipay'];
}

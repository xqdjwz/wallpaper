import { rsaSignB64, rsaVerifyB64, sortedQuery } from '../util';
import type { SiteSettings } from '../settings';

export interface AlipayConfig {
  appId: string;
  privateKey: string;
  publicKey: string;
  gateway: string;
}

function beijingTimestamp(): string {
  const d = new Date(Date.now() + 8 * 3600 * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(
    d.getUTCMinutes(),
  )}:${p(d.getUTCSeconds())}`;
}

/**
 * 支付宝「当面付」扫码下单（alipay.trade.precreate）
 * 返回二维码内容字符串，前端用它渲染二维码。
 */
export async function alipayPrecreate(
  cfg: AlipayConfig,
  opts: { outTradeNo: string; amountFen: number; subject: string; notifyUrl: string },
): Promise<{ ok: boolean; qrCode?: string; error?: string }> {
  const params: Record<string, string> = {
    app_id: cfg.appId,
    method: 'alipay.trade.precreate',
    format: 'JSON',
    charset: 'utf-8',
    sign_type: 'RSA2',
    timestamp: beijingTimestamp(),
    version: '1.0',
    notify_url: opts.notifyUrl,
    biz_content: JSON.stringify({
      out_trade_no: opts.outTradeNo,
      total_amount: (opts.amountFen / 100).toFixed(2),
      subject: opts.subject.slice(0, 120),
      timeout_express: '30m',
    }),
  };

  try {
    params.sign = await rsaSignB64(cfg.privateKey, sortedQuery(params, ['sign']));
  } catch (e: any) {
    return { ok: false, error: '私钥格式错误：' + (e?.message ?? e) };
  }

  const body = new URLSearchParams(params).toString();
  const res = await fetch(cfg.gateway, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded;charset=utf-8' },
    body,
  });
  const text = await res.text();
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: '网关返回非 JSON：' + text.slice(0, 200) };
  }
  const resp = data.alipay_trade_precreate_response;
  if (!resp) return { ok: false, error: '网关返回缺少响应体：' + text.slice(0, 200) };
  if (resp.code !== '10000') {
    return { ok: false, error: `${resp.sub_code ?? resp.code}: ${resp.sub_msg ?? resp.msg}` };
  }
  return { ok: true, qrCode: resp.qr_code };
}

/** 主动查单：异步通知没到或被墙时用它兜底确认支付结果（未扫码时支付宝返回 ACQ.TRADE_NOT_EXIST，按未支付处理） */
export async function alipayQuery(
  cfg: AlipayConfig,
  outTradeNo: string,
): Promise<{ ok: boolean; paid?: boolean; tradeNo?: string | null; error?: string }> {
  const params: Record<string, string> = {
    app_id: cfg.appId,
    method: 'alipay.trade.query',
    format: 'JSON',
    charset: 'utf-8',
    sign_type: 'RSA2',
    timestamp: beijingTimestamp(),
    version: '1.0',
    biz_content: JSON.stringify({ out_trade_no: outTradeNo }),
  };
  try {
    params.sign = await rsaSignB64(cfg.privateKey, sortedQuery(params, ['sign']));
  } catch (e: any) {
    return { ok: false, error: '私钥格式错误：' + (e?.message ?? e) };
  }
  const res = await fetch(cfg.gateway, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded;charset=utf-8' },
    body: new URLSearchParams(params).toString(),
  });
  const text = await res.text();
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: '网关返回非 JSON：' + text.slice(0, 200) };
  }
  const resp = data.alipay_trade_query_response;
  if (!resp) return { ok: false, error: '网关返回缺少响应体：' + text.slice(0, 200) };
  if (resp.code !== '10000') {
    if (resp.sub_code === 'ACQ.TRADE_NOT_EXIST') return { ok: true, paid: false };
    return { ok: false, error: `${resp.sub_code ?? resp.code}: ${resp.sub_msg ?? resp.msg}` };
  }
  const st = String(resp.trade_status || '');
  return { ok: true, paid: st === 'TRADE_SUCCESS' || st === 'TRADE_FINISHED', tradeNo: resp.trade_no ?? null };
}

/** 验证异步通知签名（RSA2） */
export async function alipayVerifyNotify(
  publicKey: string,
  params: Record<string, string>,
): Promise<boolean> {
  const sign = params.sign;
  if (!sign) return false;
  const message = sortedQuery(params, ['sign', 'sign_type']);
  return rsaVerifyB64(publicKey, message, sign);
}

export function alipayEnabled(s: SiteSettings): boolean {
  const a = s.pay.alipay;
  return !!(a.enabled && a.appId && a.privateKey && a.publicKey);
}

/** 电脑网站支付 / 手机网站支付：签名后拼成跳转地址，直接 302 过去 */
export async function alipayRedirect(
  cfg: AlipayConfig,
  mode: 'page' | 'wap',
  opts: { outTradeNo: string; amountFen: number; subject: string; notifyUrl: string; returnUrl: string },
): Promise<{ ok: boolean; url?: string; error?: string }> {
  const params: Record<string, string> = {
    app_id: cfg.appId,
    method: mode === 'page' ? 'alipay.trade.page.pay' : 'alipay.trade.wap.pay',
    format: 'JSON',
    charset: 'utf-8',
    sign_type: 'RSA2',
    timestamp: beijingTimestamp(),
    version: '1.0',
    notify_url: opts.notifyUrl,
    return_url: opts.returnUrl,
    biz_content: JSON.stringify({
      out_trade_no: opts.outTradeNo,
      total_amount: (opts.amountFen / 100).toFixed(2),
      subject: opts.subject.slice(0, 120),
      product_code: mode === 'page' ? 'FAST_INSTANT_TRADE_PAY' : 'QUICK_WAP_WAY',
      timeout_express: '30m',
    }),
  };
  try {
    params.sign = await rsaSignB64(cfg.privateKey, sortedQuery(params, ['sign']));
  } catch (e: any) {
    return { ok: false, error: '私钥格式错误：' + (e?.message ?? e) };
  }
  const base = cfg.gateway || 'https://openapi.alipay.com/gateway.do';
  return { ok: true, url: `${base}?${new URLSearchParams(params).toString()}` };
}

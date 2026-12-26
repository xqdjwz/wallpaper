import type { Hono } from 'hono';
import type { Album, Env, Order } from '../types';
import { getSettings } from '../settings';
import { ensureBuyerToken, getBuyerToken } from '../auth';
import { money, money as moneyFmt } from '../view';
import { alipayEnabled, alipayPrecreate, alipayQuery, alipayRedirect, alipayVerifyNotify } from '../pay/alipay';
import { epayEnabled, epaySubmitUrl, epayTypes, epayVerify } from '../pay/epay';
import { hashpayCreate, hashpayDecryptCallback, hashpayEnabled } from '../pay/hashpay';
import { newTradeNo, nowSec } from '../util';

async function markPaid(env: Env, outTradeNo: string, txnId: string | null, raw: unknown) {
  const res = await env.DB.prepare(
    "UPDATE orders SET status = 'paid', paid_at = ?, txn_id = ?, raw = ? WHERE out_trade_no = ? AND status <> 'paid'",
  )
    .bind(nowSec(), txnId, JSON.stringify(raw ?? {}).slice(0, 4000), outTradeNo)
    .run();
  return (res.meta?.changes ?? 0) > 0;
}

async function getOrder(env: Env, outTradeNo: string) {
  return env.DB.prepare('SELECT * FROM orders WHERE out_trade_no = ?').bind(outTradeNo).first<Order>();
}

export function registerPayRoutes(app: Hono<{ Bindings: Env }>) {
  /* 创建订单 */
  app.post('/api/pay/create', async (c) => {
    const settings = await getSettings(c.env);
    const body = await c.req.json().catch(() => ({}));
    const albumId = Number(body.albumId);
    const rawChannel = String(body.channel || '');
    const [baseChannel, subChannel] = rawChannel.split(':');
    const channel = rawChannel;
    if (!Number.isFinite(albumId)) return c.json({ error: '参数错误' }, 400);

    const tipFen = Math.min(Math.max(Math.round(Number(body.tip) || 0), 0), 100000);
    const isTip = tipFen > 0;

    const album = await c.env.DB.prepare('SELECT * FROM albums WHERE id = ? AND visible = 1')
      .bind(albumId)
      .first<Album>();
    if (!album) return c.json({ error: '类目不存在' }, 404);
    if (!isTip && album.price <= 0) return c.json({ error: '该类目无需购买' }, 400);

    const amount = isTip ? tipFen : album.price;
    const buyer = ensureBuyerToken(c);
    const ip = (c.req.header('cf-connecting-ip') || (c.req.header('x-forwarded-for') || '').split(',')[0] || '').trim();
    const outTradeNo = newTradeNo('WP');
    const origin = new URL(c.req.url).origin;
    const subject = isTip ? `${settings.siteName} - 打赏支持` : `${settings.siteName} - ${album.title}`;

    await c.env.DB.prepare(
      `INSERT INTO orders (out_trade_no, album_id, channel, subject, amount, currency, status, buyer, ip, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`,
    )
      .bind(outTradeNo, album.id, channel, subject, amount, settings.pay.currency || 'CNY', buyer, ip, nowSec())
      .run();

    try {
      if (baseChannel === 'alipay' && alipayEnabled(settings) && subChannel !== 'page' && subChannel !== 'wap') {
        const r = await alipayPrecreate(settings.pay.alipay, {
          outTradeNo,
          amountFen: amount,
          subject,
          notifyUrl: `${origin}/pay/notify/alipay`,
        });
        if (!r.ok) {
          await c.env.DB.prepare("UPDATE orders SET status = 'failed', raw = ? WHERE out_trade_no = ?")
            .bind(String(r.error).slice(0, 500), outTradeNo)
            .run();
          return c.json({ error: r.error || '支付宝下单失败' }, 400);
        }
        return c.json({ mode: 'qr', qr: r.qrCode, outTradeNo, amount: moneyFmt(amount) });
      }

      if (baseChannel === 'alipay' && alipayEnabled(settings) && (subChannel === 'page' || subChannel === 'wap')) {
        const r = await alipayRedirect(settings.pay.alipay, subChannel, {
          outTradeNo,
          amountFen: amount,
          subject,
          notifyUrl: `${origin}/pay/notify/alipay`,
          returnUrl: `${origin}/pay/return/${outTradeNo}`,
        });
        if (!r.ok || !r.url) {
          await c.env.DB.prepare("UPDATE orders SET status = 'failed', raw = ? WHERE out_trade_no = ?")
            .bind(String(r.error).slice(0, 500), outTradeNo)
            .run();
          return c.json({ error: r.error || '支付宝下单失败' }, 400);
        }
        return c.json({ mode: 'redirect', url: r.url, outTradeNo });
      }

      if (baseChannel === 'epay' && epayEnabled(settings)) {
        const url = epaySubmitUrl(settings.pay.epay, {
          outTradeNo,
          amountFen: amount,
          subject,
          notifyUrl: `${origin}/pay/notify/epay`,
          returnUrl: `${origin}/pay/return/${outTradeNo}`,
          siteName: settings.siteName,
          payType: subChannel || epayTypes(settings)[0],
        });
        return c.json({ mode: 'redirect', url, outTradeNo });
      }

      if (baseChannel === 'hashpay' && hashpayEnabled(settings)) {
        const r = await hashpayCreate(settings.pay.hashpay, {
          outTradeNo,
          amountFen: amount,
          subject,
          returnUrl: `${origin}/pay/return/${outTradeNo}`,
        });
        if (!r.ok) {
          await c.env.DB.prepare("UPDATE orders SET status = 'failed', raw = ? WHERE out_trade_no = ?")
            .bind(String(r.error).slice(0, 500), outTradeNo)
            .run();
          return c.json({ error: r.error || 'HashPay 下单失败' }, 400);
        }
        return c.json({ mode: 'redirect', url: r.checkoutUrl, outTradeNo });
      }

      return c.json({ error: '该支付通道未开启' }, 400);
    } catch (e: any) {
      await c.env.DB.prepare("UPDATE orders SET status = 'failed', raw = ? WHERE out_trade_no = ?")
        .bind(String(e?.message ?? e).slice(0, 500), outTradeNo)
        .run();
      return c.json({ error: '下单异常：' + (e?.message ?? e) }, 500);
    }
  });

  /* 前端轮询支付状态：异步通知没到（被墙 / 回调失败）时主动向支付宝查单兜底 */
  app.get('/api/pay/status', async (c) => {
    const no = c.req.query('no') || '';
    const order = await getOrder(c.env, no);
    if (!order) return c.json({ paid: false });
    const buyer = getBuyerToken(c);
    const mine = !order.buyer || order.buyer === buyer;
    if (order.status !== 'paid' && order.channel.startsWith('alipay')) {
      const settings = await getSettings(c.env);
      if (alipayEnabled(settings)) {
        const q = await alipayQuery(settings.pay.alipay, no).catch(() => null);
        if (q?.ok && q.paid) {
          await markPaid(c.env, no, q.tradeNo ?? null, { source: 'query', ...q });
          order.status = 'paid';
        }
      }
    }
    return c.json({ paid: order.status === 'paid' && mine, status: order.status, amount: money(order.amount) });
  });

  /* 支付完成返回页：跳回类目前先主动查一次单，避免异步通知延迟导致没解锁 */
  app.get('/pay/return/:no', async (c) => {
    const no = c.req.param('no');
    const order = await getOrder(c.env, no);
    if (!order) return c.redirect('/');
    if (order.status !== 'paid' && order.channel.startsWith('alipay')) {
      const settings = await getSettings(c.env);
      if (alipayEnabled(settings)) {
        const q = await alipayQuery(settings.pay.alipay, no).catch(() => null);
        if (q?.ok && q.paid) await markPaid(c.env, no, q.tradeNo ?? null, { source: 'query', ...q });
      }
    }
    const album = order.album_id
      ? await c.env.DB.prepare('SELECT slug FROM albums WHERE id = ?').bind(order.album_id).first<{ slug: string }>()
      : null;
    const target = album ? `/a/${album.slug}?no=${encodeURIComponent(no)}` : '/';
    return c.redirect(target);
  });

  /* ------------------------------ 支付宝异步通知 ----------------------------- */
  app.post('/pay/notify/alipay', async (c) => {
    const settings = await getSettings(c.env);
    const form = await c.req.parseBody();
    const params: Record<string, string> = {};
    for (const [k, v] of Object.entries(form)) params[k] = typeof v === 'string' ? v : '';
    if (!params.out_trade_no) return c.text('fail', 400);
    if (!(await alipayVerifyNotify(settings.pay.alipay.publicKey, params))) {
      console.error('alipay notify sign invalid');
      return c.text('fail', 400);
    }
    if (params.app_id && settings.pay.alipay.appId && params.app_id !== settings.pay.alipay.appId) {
      return c.text('fail', 400);
    }
    const order = await getOrder(c.env, params.out_trade_no);
    if (!order) return c.text('fail', 404);
    const tradeOk = params.trade_status === 'TRADE_SUCCESS' || params.trade_status === 'TRADE_FINISHED';
    if (tradeOk) {
      const paidFen = Math.round(parseFloat(params.total_amount || '0') * 100);
      if (paidFen + 1 < order.amount) return c.text('fail', 400);
      await markPaid(c.env, params.out_trade_no, params.trade_no ?? null, params);
    }
    return c.text('success');
  });

  /* ------------------------------ 易支付异步通知 ----------------------------- */
  const epayNotify = async (c: any) => {
    const settings = await getSettings(c.env);
    const params: Record<string, string> = {};
    const qs = new URL(c.req.url).searchParams;
    for (const [k, v] of qs.entries()) params[k] = v;
    if (c.req.method === 'POST') {
      const form = await c.req.parseBody();
      for (const [k, v] of Object.entries(form)) params[k] = typeof v === 'string' ? v : '';
    }
    if (!params.out_trade_no) return c.text('fail', 400);
    if (!epayVerify(null, params, settings.pay.epay.key)) return c.text('fail', 400);
    if (params.pid && settings.pay.epay.pid && params.pid !== settings.pay.epay.pid) return c.text('fail', 400);

    const order = await getOrder(c.env, params.out_trade_no);
    if (!order) return c.text('fail', 404);
    const ok = params.trade_status === 'TRADE_SUCCESS' || params.trade_status === 'SUCCESS' || params.status === '1';
    if (ok) {
      const paidFen = Math.round(parseFloat(params.money || '0') * 100);
      if (paidFen + 1 < order.amount) return c.text('fail', 400);
      await markPaid(c.env, params.out_trade_no, params.trade_no ?? null, params);
    }
    return c.text('success');
  };
  app.get('/pay/notify/epay', epayNotify);
  app.post('/pay/notify/epay', epayNotify);

  /* ------------------------------ HashPay 回调 ------------------------------ */
  app.post('/pay/notify/hashpay', async (c) => {
    const settings = await getSettings(c.env);
    const envelope = await c.req.json().catch(() => null);
    if (!envelope?.key || !envelope?.iv || !envelope?.data) return c.json({ ok: false }, 400);
    const decoded = await hashpayDecryptCallback(settings.pay.hashpay, envelope);
    if (!decoded?.payload) return c.json({ ok: false, error: 'decrypt failed' }, 400);
    const p = decoded.payload;
    if (Math.abs(nowSec() - Number(decoded.timestamp || 0)) > 3600) {
      return c.json({ ok: false, error: 'stale' }, 400);
    }
    const order = await getOrder(c.env, p.merchantNo);
    if (!order) return c.json({ ok: false, error: 'order not found' }, 404);
    if (String(p.status).toLowerCase() === 'paid' || String(p.status).toLowerCase() === 'success') {
      await markPaid(c.env, p.merchantNo, p.orderId ?? null, p);
    }
    return c.json({ ok: true });
  });
}

import { Hono } from 'hono';
import type { Env } from './types';
import { ensureAdminSeeded, getSessionUser, createSession, clearSession, verifyPassword } from './auth';
import { getSettings } from './settings';
import { registerSiteRoutes } from './routes/site';
import { registerPayRoutes } from './routes/pay';
import { registerAdminApi } from './routes/admin';
import { registerTgRoutes } from './routes/tg';
import { reconcileStorage } from './photos';
import { doc } from './pages/layout';
import { AdminShell, LoginPage } from './pages/admin';

const app = new Hono<{ Bindings: Env }>();

let seeded = false;
app.use('*', async (c, next) => {
  if (!seeded) {
    try {
      await ensureAdminSeeded(c.env);
      seeded = true;
    } catch (e) {
      console.error('seed admin failed', e);
    }
  }
  await next();
});

/* 后台访问控制 */
async function adminGuard(c: any, next: any) {
  const user = await getSessionUser(c, c.env);
  if (!user) {
    if (c.req.path.startsWith('/api/')) return c.json({ error: 'unauthorized' }, 401);
    return c.redirect('/admin/login');
  }
  c.set('admin', user);
  await next();
}

for (const path of ['/admin', '/admin/*', '/api/admin', '/api/admin/*']) {
  app.use(path, async (c, next) => {
    if (c.req.path === '/admin/login' || c.req.path === '/api/admin/login') return next();
    return adminGuard(c, next);
  });
}

registerSiteRoutes(app);
registerPayRoutes(app);
registerAdminApi(app);
registerTgRoutes(app);

/* ------------------------------- 后台页面 ------------------------------- */

app.get('/admin/login', async (c) => {
  const user = await getSessionUser(c, c.env);
  if (user) return c.redirect('/admin');
  const settings = await getSettings(c.env);
  return c.html(doc(LoginPage({ settings })));
});

app.post('/admin/login', async (c) => {
  const settings = await getSettings(c.env);
  const body = await c.req.parseBody();
  const username = String(body.username || '').trim();
  const password = String(body.password || '');
  const row = await c.env.DB.prepare('SELECT * FROM admins WHERE username = ?')
    .bind(username)
    .first<{ username: string; pass_hash: string; salt: string }>();
  const ok = row ? await verifyPassword(password, row.salt, row.pass_hash) : false;
  if (!ok) {
    return c.html(doc(LoginPage({ settings, error: '用户名或密码错误' })), 401);
  }
  await createSession(c, c.env, row!.username);
  return c.redirect('/admin');
});

app.get('/admin', async (c) => {
  const user = (await getSessionUser(c, c.env)) ?? 'admin';
  const settings = await getSettings(c.env);
  return c.html(doc(AdminShell({ settings, user })));
});

app.get('/admin/*', async (c) => {
  const user = (await getSessionUser(c, c.env)) ?? 'admin';
  const settings = await getSettings(c.env);
  return c.html(doc(AdminShell({ settings, user })));
});

app.post('/admin/logout', (c) => {
  clearSession(c);
  return c.redirect('/admin/login');
});

/* --------------------------------- 兜底 --------------------------------- */

app.notFound((c) => {
  if (c.req.path.startsWith('/api/')) return c.json({ error: 'not found' }, 404);
  return c.html(
    `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>404</title><link rel="stylesheet" href="/styles.css"></head><body style="display:flex;align-items:center;justify-content:center;min-height:100vh"><div class="empty"><h1 style="letter-spacing:.2em">404</h1><p>页面不存在</p><a class="btn ghost" href="/">回到首页</a></div></body></html>`,
    404,
  );
});

/* -------------------------------- 定时任务 ------------------------------- */

async function scheduled(env: Env) {
  const settings = await getSettings(env);
  await reconcileStorage(env, settings).catch((e) => console.error('storage reconcile', e));
}

export default {
  fetch: app.fetch,
  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(scheduled(env));
  },
};

import type { SiteSettings } from '../settings';
import { SiteHead, ASSET_V } from './layout';
import { APP_VERSION, GITHUB_REPO } from '../version';

export function LoginPage(props: { settings: SiteSettings; error?: string }) {
  const { settings, error } = props;
  return (
    <html lang="zh-CN">
      <SiteHead settings={settings} meta={{ title: '后台登录', noindex: true, css: `/admin.css?v=${ASSET_V}` }} />
      <body class="page-login">
        <form class="login-box" method="post" action="/admin/login">
          <h1 class="login-title">后台登录</h1>
          <p class="login-sub">{settings.siteName}</p>
          {error ? <p class="login-err">{error}</p> : null}
          <label class="field">
            <span>用户名</span>
            <input type="text" name="username" value="admin" autocomplete="username" required />
          </label>
          <label class="field">
            <span>密码</span>
            <input name="password" type="password" autocomplete="current-password" required autofocus />
          </label>
          <button class="btn primary" type="submit">
            登录
          </button>
          <p class="login-tip">登录后请在「站点设置」里定期更换密码；忘记密码的恢复方法见 README「重置后台密码」。</p>
        </form>
      </body>
    </html>
  );
}

const TABS: { key: string; label: string }[] = [
  { key: 'dash', label: '概览' },
  { key: 'albums', label: '壁纸分类' },
  { key: 'photos', label: '壁纸管理' },
  { key: 'upload', label: '上传壁纸' },
  { key: 'scrape', label: '壁纸采集' },
  { key: 'orders', label: '订单' },
  { key: 'pay', label: '支付配置' },
  { key: 'telegram', label: 'Telegram' },
  { key: 'backup', label: '备份' },
  { key: 'settings', label: '站点设置' },
];

export function AdminShell(props: { settings: SiteSettings; user: string }) {
  const { settings, user } = props;
  return (
    <html lang="zh-CN">
      <SiteHead settings={settings} meta={{ title: '管理后台', noindex: true, css: `/admin.css?v=${ASSET_V}` }} />
      <body class="page-admin">
        <aside class="side">
          <button
            class="side-brand"
            type="button"
            data-act="app-info"
            data-version={APP_VERSION}
            data-github={GITHUB_REPO}
            title="点击查看系统版本与 GitHub 仓库"
          >
            <span class="side-dot"></span>
            <span class="side-name">{settings.siteName}</span>
          </button>
          <nav class="side-nav">
            {TABS.map((t) => (
              <a href={`#/${t.key}`} data-tab={t.key}>
                {t.label}
              </a>
            ))}
          </nav>
          <div class="side-foot">
            <a href="/" target="_blank" rel="noreferrer">
              查看网站 ↗
            </a>
            <span class="side-user">{user}</span>
            <button class="link-btn" data-action="admin-theme" title="墨黑 / 蓝色 / 纸白 三套配色循环切换">
              切换主题
            </button>
            <button class="link-btn" data-action="logout">
              退出
            </button>
          </div>
        </aside>
        <main class="main">
          <div id="view" class="view">
            <p class="loading">加载中…</p>
          </div>
        </main>
        <script src={`/admin.js?v=${ASSET_V}`}></script>
      </body>
    </html>
  );
}

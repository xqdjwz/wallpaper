import type { SiteSettings } from '../settings';
import type { Orientation } from '../view';

export interface Meta {
  title: string;
  description?: string;
  noindex?: boolean;
  bodyClass?: string;
  css?: string;
  head?: string;
  cat?: Orientation | 'apps';
}

export const ASSET_V = '13';

export function doc(node: unknown): string {
  return '<!DOCTYPE html>' + String(node);
}

export function Mark(props: { settings: SiteSettings; size?: number }) {
  const { logoUrl, siteName } = props.settings;
  if (logoUrl) {
    return <img class="brand-img" src={logoUrl} alt={siteName} width={props.size ?? 30} height={props.size ?? 30} />;
  }
  return (
    <svg class="brand-mark" viewBox="0 0 32 32" width={props.size ?? 28} height={props.size ?? 28} aria-hidden="true">
      <rect x="4.2" y="8" width="14.5" height="16" rx="2.6" fill="none" stroke="currentColor" stroke-width="1.7" />
      <rect x="20.4" y="12" width="7.6" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-opacity=".8" />
      <path d="M8.2 15.2l2.6 3 2.2-2.6 2.4 3.4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
      <circle cx="13.6" cy="12" r="1.2" fill="currentColor" />
    </svg>
  );
}

export function SiteHead(props: { settings: SiteSettings; meta: Meta }) {
  const { settings, meta } = props;
  const title = meta.title.includes(settings.siteName) ? meta.title : `${meta.title} · ${settings.siteName}`;
  return (
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
      <title>{title}</title>
      {meta.description ? <meta name="description" content={meta.description} /> : null}
      {settings.seoKeywords ? <meta name="keywords" content={settings.seoKeywords} /> : null}
      {meta.noindex ? <meta name="robots" content="noindex,nofollow,noarchive" /> : null}
      <meta name="theme-color" content="#0b0b0c" />
      <meta name="format-detection" content="telephone=no" />
      <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
      {meta.css ? (
        <link rel="stylesheet" href={meta.css} />
      ) : (
        <link rel="stylesheet" href={`/styles.css?v=${ASSET_V}`} />
      )}
      <script
        dangerouslySetInnerHTML={{
          __html: `try{var t=localStorage.getItem('pb-theme');if(t==='light')document.documentElement.classList.add('theme-light');}catch(e){}`,
        }}
      />
    </head>
  );
}

/** 置顶菜单栏：手机壁纸 / 电脑壁纸 两个类目入口（当前类目高亮）+ 搜索 */
export function SiteHeader(props: { settings: SiteSettings; cat?: Orientation | 'apps' }) {
  const { settings, cat } = props;
  return (
    <header class="site-head">
      <a class="brand" href="/" aria-label={settings.siteName}>
        <Mark settings={settings} />
        <span class="brand-name">{settings.siteName}</span>
      </a>

      <nav class="cat-nav" aria-label="壁纸类目">
        <a class={`cat-nav-link${cat === 'mobile' ? ' on' : ''}`} href="/" aria-current={cat === 'mobile' ? 'page' : undefined}>
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
            <rect x="7.5" y="2.8" width="9" height="18.4" rx="2.4" fill="none" stroke="currentColor" stroke-width="1.6" />
            <path d="M10.6 5.4h2.8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
          </svg>
          手机壁纸
        </a>
        <a class={`cat-nav-link${cat === 'desktop' ? ' on' : ''}`} href="/desktop" aria-current={cat === 'desktop' ? 'page' : undefined}>
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
            <rect x="2.6" y="4.6" width="18.8" height="12" rx="1.8" fill="none" stroke="currentColor" stroke-width="1.6" />
            <path d="M8.6 20h6.8M12 16.6V20" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
          </svg>
          电脑壁纸
        </a>
        <a class={`cat-nav-link${cat === 'apps' ? ' on' : ''}`} href="/apps">
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
            <rect x="3.6" y="3.6" width="7.4" height="7.4" rx="1.8" fill="none" stroke="currentColor" stroke-width="1.6" />
            <rect x="13" y="3.6" width="7.4" height="7.4" rx="1.8" fill="none" stroke="currentColor" stroke-width="1.6" />
            <rect x="3.6" y="13" width="7.4" height="7.4" rx="1.8" fill="none" stroke="currentColor" stroke-width="1.6" />
            <rect x="13" y="13" width="7.4" height="7.4" rx="1.8" fill="none" stroke="currentColor" stroke-width="1.6" />
          </svg>
          应用软件
        </a>
      </nav>

      <nav class="site-nav">
        <form class="head-search" method="get" action="/search" role="search">
          <input
            class="head-search-input"
            type="search"
            name="q"
            placeholder="搜索壁纸"
            aria-label="搜索壁纸"
            autocomplete="off"
          />
        </form>
      </nav>
    </header>
  );
}

export function SiteFooter(props: { settings: SiteSettings }) {
  const { settings } = props;
  const text = settings.footer || `© ${new Date().getFullYear()} ${settings.siteName}`;
  const email = settings.contact?.email || '';
  const wechat = settings.contact?.wechat || '';
  return (
    <footer class="site-foot">
      <div class="foot-grid">
        <div class="foot-brand">
          <a class="brand" href="/" aria-label={settings.siteName}>
            <Mark settings={settings} size={36} />
            <span class="brand-name">{settings.siteName}</span>
          </a>
          <p class="foot-desc">{settings.siteDesc || '高清壁纸 · 每日更新'}</p>
        </div>

        <div class="foot-col">
          <h3 class="foot-title">浏览</h3>
          <ul class="foot-list">
            <li>
              <a href="/">手机壁纸</a>
            </li>
            <li>
              <a href="/desktop">电脑壁纸</a>
            </li>
            <li>
              <a href="/apps">应用软件</a>
            </li>
            <li>
              <a href="/sitemap">站点地图</a>
            </li>
          </ul>
        </div>

        <div class="foot-col">
          <h3 class="foot-title">联系我们</h3>
          <ul class="foot-list">
            {email ? (
              <li>
                邮箱：<a href={`mailto:${email}`}>{email}</a>
              </li>
            ) : null}
            {wechat ? <li>微信：{wechat}</li> : null}
            <li>
              <a href="/contact">联系站长</a>
            </li>
          </ul>
        </div>

        <div class="foot-col">
          <h3 class="foot-title">协议与条款</h3>
          <ul class="foot-list">
            <li>
              <a href="/about">关于我们</a>
            </li>
            <li>
              <a href="/terms">用户协议</a>
            </li>
            <li>
              <a href="/privacy">隐私政策</a>
            </li>
            <li>
              <a href="/disclaimer">免责声明</a>
            </li>
          </ul>
        </div>
      </div>
      <div class="foot-bottom">
        <span class="foot-line"></span>
        <span>{text}</span>
      </div>
    </footer>
  );
}

export function Shell(props: { settings: SiteSettings; meta: Meta; children?: unknown }) {
  return (
    <html lang="zh-CN">
      <SiteHead settings={props.settings} meta={props.meta} />
      <body class={props.meta.bodyClass ?? ''}>
        <SiteHeader settings={props.settings} cat={props.meta.cat} />
        {props.children}
        <SiteFooter settings={props.settings} />
      </body>
    </html>
  );
}

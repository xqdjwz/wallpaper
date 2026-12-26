import type { SiteSettings } from '../settings';
import type { Orientation } from '../view';

export interface Meta {
  title: string;
  description?: string;
  noindex?: boolean;
  bodyClass?: string;
  css?: string;
  head?: string;
  cat?: Orientation;
}

export const ASSET_V = '4';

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
export function SiteHeader(props: { settings: SiteSettings; cat?: Orientation }) {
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
        <a href="/about">关于我们</a>
      </nav>
    </header>
  );
}

export function SiteFooter(props: { settings: SiteSettings }) {
  const text =
    props.settings.footer || `© ${new Date().getFullYear()} ${props.settings.siteName}`;
  return (
    <footer class="site-foot">
      <span class="foot-line"></span>
      <span>{text}</span>
    </footer>
  );
}

/** 右侧悬浮工具：日夜模式 + 置顶 + 置底 */
export function SideDock() {
  return (
    <div class="side-dock">
      <button class="dock-btn" type="button" data-dock="theme" aria-label="日夜模式" title="日夜模式">
        <svg class="ico-sun" viewBox="0 0 24 24" width="17" height="17" aria-hidden="true">
          <circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" stroke-width="1.5" />
          <path
            d="M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M5.4 5.4l1.6 1.6M17 17l1.6 1.6M18.6 5.4L17 7M7 17l-1.6 1.6"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
          />
        </svg>
        <svg class="ico-moon" viewBox="0 0 24 24" width="17" height="17" aria-hidden="true">
          <path
            d="M20 14.5A8.5 8.5 0 019.5 4a8.5 8.5 0 1010.5 10.5z"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linejoin="round"
          />
        </svg>
      </button>
      <button class="dock-btn" type="button" data-dock="top" aria-label="置顶" title="置顶">
        <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true">
          <path d="M12 19V6M6.5 11.5L12 6l5.5 5.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
      <button class="dock-btn" type="button" data-dock="bottom" aria-label="置底" title="置底">
        <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true">
          <path d="M12 5v13M6.5 12.5L12 18l5.5-5.5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
    </div>
  );
}

export const dockScript = `<script>(function(){
  function applyTheme(t){document.documentElement.classList.toggle('theme-light',t==='light');try{localStorage.setItem('pb-theme',t)}catch(e){}}
  document.addEventListener('click',function(e){
    var b=e.target.closest?e.target.closest('[data-dock]'):null;
    if(!b)return;
    var k=b.getAttribute('data-dock');
    if(k==='theme')applyTheme(document.documentElement.classList.contains('theme-light')?'dark':'light');
    else if(k==='top')window.scrollTo({top:0,behavior:'smooth'});
    else if(k==='bottom')window.scrollTo({top:document.documentElement.scrollHeight,behavior:'smooth'});
  });
})();</script>`;

export function Shell(props: { settings: SiteSettings; meta: Meta; children?: unknown; dock?: boolean }) {
  return (
    <html lang="zh-CN">
      <SiteHead settings={props.settings} meta={props.meta} />
      <body class={props.meta.bodyClass ?? ''}>
        <SiteHeader settings={props.settings} cat={props.meta.cat} />
        {props.children}
        <SiteFooter settings={props.settings} />
        {props.dock === false ? null : <SideDock />}
        <div dangerouslySetInnerHTML={{ __html: dockScript }} />
      </body>
    </html>
  );
}

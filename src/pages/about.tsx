import type { SiteSettings } from '../settings';
import { Shell, Mark } from './layout';

/** 纯文本按换行拆段 */
function paragraphs(text: string): string[] {
  return String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

/** 单页纯文本（后台「站点设置 → 页面内容」里编辑） */
export function TextPage(props: {
  settings: SiteSettings;
  title: string;
  kicker?: string;
  text: string;
  mark?: boolean;
  extra?: unknown;
  cat?: 'apps';
}) {
  const { settings, title, text, kicker, mark, extra, cat } = props;
  return (
    <Shell
      settings={settings}
      meta={{ title, description: settings.siteDesc, bodyClass: 'page-about', cat }}
    >
      <main class="about">
        <section class="about-hero">
          {mark ? (
            <span class="about-mark">
              <Mark settings={settings} size={54} />
            </span>
          ) : null}
          <h1 class="about-title">{title}</h1>
          {kicker ? <p class="about-desc">{kicker}</p> : null}
        </section>

        <section class="about-card">
          {paragraphs(text).map((line) => (
            <p>{line}</p>
          ))}
          {extra}
          <p class="about-note">{settings.footer || `© ${new Date().getFullYear()} ${settings.siteName}`}</p>
        </section>

        <div class="about-actions">
          <a class="btn ghost" href="/">
            手机壁纸
          </a>
          <a class="btn ghost" href="/desktop" style="margin-left:10px">
            电脑壁纸
          </a>
        </div>
      </main>
    </Shell>
  );
}

/** 关于我们 */
export function AboutPage(props: { settings: SiteSettings }) {
  const { settings } = props;
  return (
    <TextPage
      settings={settings}
      title="关于我们"
      kicker={settings.siteDesc || '高清壁纸 · 每日更新'}
      mark
      text={settings.pages.about}
    />
  );
}

/** 联系我们：正文 + 邮箱 / 微信 */
export function ContactPage(props: { settings: SiteSettings }) {
  const { settings } = props;
  const email = settings.contact?.email || '';
  const wechat = settings.contact?.wechat || '';
  const extra =
    email || wechat ? (
      <div class="contact-info">
        {email ? (
          <p>
            <b>邮箱</b>
            <a href={`mailto:${email}`}>{email}</a>
          </p>
        ) : null}
        {wechat ? (
          <p>
            <b>微信</b>
            <span>{wechat}</span>
          </p>
        ) : null}
      </div>
    ) : null;
  return (
    <TextPage
      settings={settings}
      title="联系我们"
      kicker={settings.siteName}
      text={settings.pages.contact}
      extra={extra}
    />
  );
}

/** 站点地图（HTML）：类目 + 全部套集 + 站点页面 */
export function SitemapPage(props: {
  settings: SiteSettings;
  albums: { title: string; slug: string; category: string }[];
}) {
  const { settings, albums } = props;
  const links = [
    ['手机壁纸', '/'],
    ['电脑壁纸', '/desktop'],
    ['应用软件', '/apps'],
    ['关于我们', '/about'],
    ['联系我们', '/contact'],
    ['免责声明', '/disclaimer'],
    ['用户协议', '/terms'],
    ['隐私政策', '/privacy'],
  ];
  return (
    <Shell
      settings={settings}
      meta={{ title: '站点地图', description: `${settings.siteName} 站点地图`, bodyClass: 'page-about' }}
    >
      <main class="about sitemap">
        <section class="about-hero">
          <h1 class="about-title">站点地图</h1>
          <p class="about-desc">{settings.siteName}</p>
        </section>

        <section class="about-card">
          <h2 class="about-sub">站点页面</h2>
          <ul class="map-list">
            {links.map(([label, href]) => (
              <li>
                <a href={href}>{label}</a>
              </li>
            ))}
          </ul>

          <h2 class="about-sub">壁纸套集</h2>
          {albums.length ? (
            <ul class="map-list">
              {albums.map((a) => (
                <li>
                  <a href={`/a/${encodeURIComponent(a.slug)}`}>{a.title}</a>
                  <span class="map-tag">{a.category === 'desktop' ? '电脑壁纸' : '手机壁纸'}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p>还没有壁纸套集。</p>
          )}

          <p class="about-note">
            另外提供 XML 站点地图：<a href="/sitemap.xml">/sitemap.xml</a>
          </p>
        </section>
      </main>
    </Shell>
  );
}

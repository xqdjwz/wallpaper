import type { SiteSettings } from '../settings';
import { Shell, Mark } from './layout';

/** 关于我们 */
export function AboutPage(props: { settings: SiteSettings }) {
  const { settings } = props;
  return (
    <Shell
      settings={settings}
      meta={{ title: '关于我们', description: settings.siteDesc, bodyClass: 'page-about' }}
    >
      <main class="about">
        <section class="about-hero">
          <span class="about-mark">
            <Mark settings={settings} size={54} />
          </span>
          <h1 class="about-title">{settings.siteName}</h1>
          <p class="about-desc">{settings.siteDesc || '高清壁纸 · 每日更新'}</p>
        </section>

        <section class="about-card">
          <h2 class="about-sub">关于本站</h2>
          <p>
            这里收录手机壁纸与电脑壁纸两大类高清图片，全部按原比例完整显示，不会裁切，也不会在上下留黑边。
            点每张壁纸右下角的下载按钮即可保存原图。
          </p>
          <h2 class="about-sub">浏览与下载</h2>
          <p>
            手机壁纸适配竖屏全屏，电脑壁纸为横屏大图。免费类目直接浏览和下载；
            付费类目可先看免费张数，解锁后永久查看。
          </p>
          <p class="about-note">{settings.footer || `© ${new Date().getFullYear()} ${settings.siteName}`}</p>
        </section>

        <div class="about-actions">
          <a class="btn ghost" href="/">
            浏览壁纸
          </a>
        </div>
      </main>
    </Shell>
  );
}

import type { Album, Photo } from '../types';
import type { SiteSettings } from '../settings';
import { Shell, SideDock, dockScript, ASSET_V } from './layout';
import { downloadPath, fmtDate, fmtViews, imgPath, money, overlayStyle, orientationOf, photoName } from '../view';

export interface AlbumCard extends Album {
  cover_id: number | null;
  cover_media: string | null;
  cover_created_at: number | null;
  total_views: number;
}

export interface PayChannel {
  key: string;
  name: string;
}

/** 支付按钮 + 二维码弹层（类目页与付费页共用） */
export function PayUI(props: { albumId: number; channels: PayChannel[] }) {
  return (
    <div class="pay-ui">
      <div class="pay-channels">
        {props.channels.map((ch) => (
          <button class="btn pay-btn" type="button" data-channel={ch.key}>
            {ch.name}
          </button>
        ))}
      </div>
      <div class="modal" id="pay-modal" hidden>
        <div class="modal-box">
          <button class="modal-close" type="button" aria-label="关闭" data-close>
            ×
          </button>
          <p class="modal-title" id="pay-title">请扫码支付</p>
          <div class="qr-wrap" id="pay-qr"></div>
          <p class="modal-sub" id="pay-status">等待支付…</p>
        </div>
      </div>
      <script
        type="application/json"
        id="pay-cfg"
        dangerouslySetInnerHTML={{ __html: JSON.stringify({ albumId: props.albumId }) }}
      />
      <script src="/vendor/qrcode.js" />
      <script src="/pay.js" />
    </div>
  );
}

/** 类目详情：壁纸按真实比例铺满宽度，上下不留黑边，自然滚动；每张可一键下载 */
export function AlbumPage(props: {
  settings: SiteSettings;
  album: Album;
  photos: Photo[];
  prev: AlbumCard | null;
  next: AlbumCard | null;
  totalPhotos: number;
  page: number;
  totalPages: number;
  locked: boolean;
  channels: PayChannel[];
}) {
  const { settings, album, photos, prev, next, totalPhotos, page, totalPages, locked, channels } = props;
  const dir = orientationOf(album);
  const dirText = dir === 'desktop' ? '电脑壁纸' : '手机壁纸';
  const overlay =
    settings.watermark.enabled && settings.antiCopy.enabled && settings.antiCopy.overlay && !!settings.watermark.text;
  const wmBg = overlayStyle(settings);

  const headScript =
    `<script>(function(){` +
    `try{navigator.sendBeacon(${JSON.stringify('/api/v/' + album.slug)});}catch(e){}` +
    `var bar=document.getElementById('prog'),h=document.querySelector('.site-head'),last=0;` +
    `function onScroll(){var st=window.scrollY||document.documentElement.scrollTop;` +
    `var max=document.documentElement.scrollHeight-window.innerHeight;` +
    `if(bar)bar.style.transform='scaleX('+(max>0?Math.min(1,st/max):0)+')';` +
    `if(h){if(st>last&&st>160)h.classList.add('hidden');else h.classList.remove('hidden');last=st;}}` +
    `addEventListener('scroll',onScroll,{passive:true});onScroll();` +
    `})();</script>`;

  const antiCopyScript =
    `<script>(function(){` +
    (settings.antiCopy.noContextMenu
      ? `document.addEventListener('contextmenu',function(e){e.preventDefault();});`
      : '') +
    `document.addEventListener('dragstart',function(e){if(e.target&&e.target.tagName==='IMG')e.preventDefault();});` +
    `document.addEventListener('copy',function(e){var s=String(window.getSelection&&window.getSelection());if(s&&s.length>60)e.preventDefault();});` +
    `})();</script>`;

  const pageHref = (p: number) => (p <= 1 ? `/a/${album.slug}` : `/a/${album.slug}?page=${p}`);

  // 动态壁纸：滑到跟前才播放，离开就暂停，省流量也不会同时解码一堆视频
  const videoScript =
    `<script>(function(){` +
    `var vs=[].slice.call(document.querySelectorAll('video[data-live]'));if(!vs.length)return;` +
    `if(!('IntersectionObserver' in window)){vs.forEach(function(v){v.play().catch(function(){});});return;}` +
    `var io=new IntersectionObserver(function(entries){entries.forEach(function(en){` +
    `var v=en.target;if(en.isIntersecting){var p=v.play();if(p&&p.catch)p.catch(function(){});}else{v.pause();}` +
    `});},{rootMargin:'200px 0px',threshold:0.15});` +
    `vs.forEach(function(v){io.observe(v);});` +
    `})();</script>`;

  return (
    <html lang="zh-CN">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <title>{`${album.title} · ${settings.siteName}`}</title>
        <meta name="description" content={album.description || `${album.title} 高清${dirText}`} />
        <meta name="theme-color" content="#0b0b0c" />
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="stylesheet" href={`/styles.css?v=${ASSET_V}`} />
        {prev ? <link rel="prev" href={`/a/${prev.slug}`} /> : null}
        {next ? <link rel="next" href={`/a/${next.slug}`} /> : null}
      </head>
      <body class={`page-album wall-page wall-${dir} ${settings.antiCopy.enabled ? 'anti-copy' : ''}`}>
        <div class="prog-rail">
          <div class="prog-bar" id="prog"></div>
        </div>

        <header class="site-head">
          <a class="brand" href="/" aria-label="返回首页">
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path
                d="M15 4l-8 8 8 8"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
            <span class="brand-name">{album.title}</span>
          </a>
          <div class="head-tools">
            <span class="album-views">
              <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
                <path
                  d="M8 3C4.5 3 1.7 5.3 1 8c.7 2.7 3.5 5 7 5s6.3-2.3 7-5c-.7-2.7-3.5-5-7-5zm0 8a3 3 0 110-6 3 3 0 010 6z"
                  fill="currentColor"
                />
              </svg>
              {fmtViews(album.views)} 浏览
            </span>
          </div>
        </header>

        <main class="shots">
          <section class="album-intro">
            <h1 class="album-intro-title">{album.title}</h1>
            <p class="album-intro-desc">
              {album.description || `${dirText}，共 ${totalPhotos} 张，全部按原比例完整显示。`}
            </p>
            <p class="album-intro-meta">
              {dirText}
              <span class="dot">·</span>
              {totalPhotos} 张
              <span class="dot">·</span>
              {fmtDate(album.created_at)}
              <span class="dot">·</span>
              {fmtViews(album.views)} 浏览
            </p>
          </section>

          {photos.length === 0 ? (
            <div class="empty empty-full">
              <p>这个类目还没有壁纸。</p>
              <a class="btn" href="/">
                返回首页
              </a>
            </div>
          ) : (
            photos.map((p, i) => {
              const w = p.w || (dir === 'desktop' ? 3840 : 1170);
              const h = p.h || (dir === 'desktop' ? 2160 : 2532);
              const src = imgPath(p);
              const name = photoName(album.title, p.seq, i + 1);
              const isVideo = p.media === 'video';
              return (
                <figure class="shot" id={`p${p.id}`}>
                  <div class="shot-photo" style={`--ar:${(w / h).toFixed(4)}`}>
                    {isVideo ? (
                      <video
                        class="shot-video"
                        src={src}
                        poster={`/p/${p.id}/${p.created_at}`}
                        autoplay
                        loop
                        muted={false}
                        playsinline
                        controls
                        preload={i === 0 ? 'auto' : 'metadata'}
                        controlslist="nodownload"
                        disablepictureinpicture
                        title={name}
                        data-live="1"
                      ></video>
                    ) : (
                      <img
                        class="shot-img"
                        src={src}
                        alt={name}
                        title={name}
                        width={w}
                        height={h}
                        loading={i === 0 || !settings.lazy ? 'eager' : 'lazy'}
                        decoding="async"
                        fetchpriority={i === 0 ? 'high' : 'auto'}
                        draggable="false"
                      />
                    )}
                    {isVideo ? <span class="shot-badge">动态壁纸</span> : null}
                    <a class="shot-dl" href={downloadPath(p)} download title="下载壁纸" aria-label="下载壁纸">
                      <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true">
                        <path
                          d="M12 4.5v10M7.6 10.6L12 15l4.4-4.4M5 19h14"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="1.7"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                        />
                      </svg>
                    </a>
                    {overlay ? (
                      <span class="wm-layer" style={`background-image:${wmBg}`} aria-hidden="true"></span>
                    ) : null}
                  </div>
                  {p.title ? <figcaption class="shot-caption">{p.title}</figcaption> : null}
                  {isVideo ? (
                    <div class="shot-tip">
                      <span>动态壁纸 · 可长按或点右上角按钮保存视频</span>
                      <a class="shot-tip-link" href={downloadPath(p)} download>
                        下载视频
                      </a>
                    </div>
                  ) : null}
                </figure>
              );
            })
          )}

          {locked ? (
            <section class="pay-tail">
              <p class="pay-tail-kicker">免费试看 {photos.length} 张</p>
              <h2 class="pay-tail-title">解锁《{album.title}》全部 {totalPhotos} 张</h2>
              <p class="pay-tail-price">
                <span class="price-num">{money(album.price)}</span>
                <span class="price-note">一次购买 · 永久查看</span>
              </p>
              {channels.length ? (
                <PayUI albumId={album.id} channels={channels} />
              ) : (
                <p class="pay-tail-note">站长还没有开启支付通道，请联系站长。</p>
              )}
              <p class="pay-tail-note">支付完成后自动解锁，无需等待。</p>
            </section>
          ) : null}

          {!locked && totalPages > 1 ? (
            <nav class="page-nav">
              {page > 1 ? (
                <a class="btn ghost" href={pageHref(page - 1)}>
                  ← 上一页
                </a>
              ) : (
                <span class="btn ghost disabled">← 上一页</span>
              )}
              <span class="page-nav-info">
                第 {page} / {totalPages} 页 · 每页 {settings.paging.photoPageSize} 张
              </span>
              {page < totalPages ? (
                <a class="btn ghost" href={pageHref(page + 1)}>
                  下一页 →
                </a>
              ) : (
                <span class="btn ghost disabled">下一页 →</span>
              )}
            </nav>
          ) : null}

          <nav class="pager">
            {prev ? (
              <a class="pager-card pager-prev" href={`/a/${prev.slug}`}>
                <span class="pager-text">
                  <span class="pager-label">← 上一组</span>
                  <span class="pager-title">{prev.title}</span>
                  <span class="pager-views">{fmtViews(prev.total_views)} 浏览</span>
                </span>
              </a>
            ) : (
              <span class="pager-card pager-empty">
                <span class="pager-text">
                  <span class="pager-label">← 上一组</span>
                  <span class="pager-title">已是第一组</span>
                </span>
              </span>
            )}

            {next ? (
              <a class="pager-card pager-next" href={`/a/${next.slug}`}>
                <span class="pager-text">
                  <span class="pager-label">下一组 →</span>
                  <span class="pager-title">{next.title}</span>
                  <span class="pager-views">{fmtViews(next.total_views)} 浏览</span>
                </span>
              </a>
            ) : (
              <span class="pager-card pager-empty pager-next">
                <span class="pager-text">
                  <span class="pager-label">下一组 →</span>
                  <span class="pager-title">已是最后一组</span>
                </span>
              </span>
            )}
          </nav>

          <footer class="album-foot">
            <span class="foot-note">{settings.footer || `© ${new Date().getFullYear()} ${settings.siteName}`}</span>
          </footer>
        </main>

        <SideDock />

        <div
          dangerouslySetInnerHTML={{
            __html: headScript + dockScript + videoScript + (settings.antiCopy.enabled ? antiCopyScript : ''),
          }}
        />
      </body>
    </html>
  );
}

/** 免费张数为 0 的付费类目：一张都不给看 */
export function PaywallPage(props: {
  settings: SiteSettings;
  album: Album;
  coverId: number | null;
  coverMedia: string | null;
  coverCreatedAt: number | null;
  channels: PayChannel[];
  totalPhotos: number;
}) {
  const { settings, album, coverId, channels, totalPhotos } = props;
  const cover = coverId ? `/i/${coverId}/c${album.id}` : '';
  const dir = orientationOf(album);
  const dirText = dir === 'desktop' ? '电脑壁纸' : '手机壁纸';

  return (
    <Shell settings={settings} meta={{ title: album.title, noindex: true, bodyClass: 'page-paywall' }}>
      <main class="paywall">
        {cover ? <img class="paywall-cover" src={cover} alt="" aria-hidden="true" /> : null}
        <div class="paywall-box">
          <p class="paywall-kicker">付费类目</p>
          <h1 class="paywall-title">{album.title}</h1>
          {album.description ? <p class="paywall-desc">{album.description}</p> : null}
          <p class="paywall-note small">
            {dirText} · 共 {totalPhotos} 张
          </p>
          <p class="paywall-price">
            <span class="price-num">{money(album.price)}</span>
            <span class="price-note">一次购买 · 永久查看</span>
          </p>

          {channels.length === 0 ? (
            <p class="paywall-note">站长还没有开启支付通道，请联系站长。</p>
          ) : (
            <PayUI albumId={album.id} channels={channels} />
          )}
          <p class="paywall-note small">支付完成后自动解锁，无需等待。</p>
        </div>
      </main>
    </Shell>
  );
}

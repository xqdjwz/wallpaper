import type { Album, Photo } from '../types';
import type { SiteSettings } from '../settings';
import { SideDock, dockScript, ASSET_V, SiteFooter } from './layout';
import { downloadPath, fmtViews, imgPath, money, overlayStyle, orientationOf, photoName } from '../view';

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

/** 支付按钮 + 二维码弹层（壁纸详情页与付费页共用） */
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

/** 屏幕图标（用来显示分辨率那一行的「电脑」小图标） */
function DeviceIcon(props: { desktop: boolean }) {
  return props.desktop ? (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <rect x="2.6" y="4.6" width="18.8" height="12" rx="1.8" fill="none" stroke="currentColor" stroke-width="1.6" />
      <path d="M8.6 20h6.8M12 16.6V20" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <rect x="7.5" y="2.8" width="9" height="18.4" rx="2.4" fill="none" stroke="currentColor" stroke-width="1.6" />
      <path d="M10.6 5.4h2.8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
    </svg>
  );
}

/**
 * 壁纸详情页：仿截图布局——左侧大图预览（手机壁纸显示手机框，电脑壁纸显示笔记本框），
 * 右侧信息卡（分类 / 分辨率 / 大小 / 发布时间 / 下载量 / 收藏量）+ 作者条 + 底部操作条（下载 / 收藏 / 评论入口 / 相关推荐）。
 * 不带色系、评论内容、自编辑等。
 */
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
  activeId?: number | null;
  faved?: boolean;
}) {
  const { settings, album, photos, prev, next, totalPhotos, locked, channels, activeId, faved } = props;
  const dir = orientationOf(album);
  const dirText = dir === 'desktop' ? '电脑壁纸' : '手机壁纸';
  const desktop = dir === 'desktop';
  const overlay =
    settings.watermark.enabled && settings.antiCopy.enabled && settings.antiCopy.overlay && !!settings.watermark.text;
  const wmBg = overlayStyle(settings);

  const active = photos.find((p) => p.id === activeId) ?? photos[0] ?? null;
  const activeW = active?.w || (desktop ? 3840 : 1170);
  const activeH = active?.h || (desktop ? 2160 : 2532);
  const activeName = active ? photoName(album.title, active.seq, 1) : album.title;
  const activeIsVideo = active?.media === 'video';
  const activeSrc = active ? imgPath(active) : '';
  const activeSizeMB = active ? Math.max(0.01, active.size / 1024 / 1024).toFixed(2) : '—';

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
    `})();</script>`;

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

  // 下载 / 收藏 / 切图：不刷新页面
  const actionScript =
    `<script>(function(){` +
    `var root=document.querySelector('[data-shot]');if(!root)return;` +
    `var id=root.getAttribute('data-shot');` +
    `function toast(m){var el=document.querySelector('.toast');if(!el){el=document.createElement('div');el.className='toast';document.body.appendChild(el);}el.textContent=m;el.className='toast on';clearTimeout(el._t);el._t=setTimeout(function(){el.className='toast';},2000);}` +
    `document.addEventListener('click',function(e){` +
    `function fmt(n){return String(n||0).replace(/\\B(?=(\\d{3})+(?!\\d))/g,',');}` +
    `var dl=e.target.closest?e.target.closest('[data-dl]'):null;if(dl){` +
    `e.preventDefault();var href=dl.getAttribute('href');` +
    `var t=document.querySelector('[data-dl-count]');` +
    `try{fetch('/api/d/'+id,{method:'POST',keepalive:true}).then(function(r){return r.json();}).then(function(d){` +
    `if(t&&d&&typeof d.downloads==='number')t.textContent=fmt(d.downloads);}).catch(function(){});}catch(x){}` +
    `setTimeout(function(){var a=document.createElement('a');a.href=href;a.setAttribute('download','');a.style.display='none';document.body.appendChild(a);a.click();setTimeout(function(){a.remove();},400);},80);` +
    `return;}` +
    `var fv=e.target.closest?e.target.closest('[data-fav]'):null;if(!fv)return;e.preventDefault();` +
    `fetch('/api/fav/'+id,{method:'POST',credentials:'same-origin'}).then(function(r){return r.json();}).then(function(d){` +
    `if(!d||d.error){toast('收藏失败');return;}` +
    `fv.classList.toggle('on',!!d.faved);` +
    `var c=fv.querySelector('[data-fav-count]');if(c)c.textContent=d.favs>0?d.favs:'';` +
    `var tot=document.querySelector('[data-fav-total]');if(tot)tot.textContent=fmt(d.favs);` +
    `toast(d.faved?'已收藏':'已取消收藏');}).catch(function(){toast('收藏失败');});` +
    `});` +
    `})();</script>`;

  const pageHref = (p: number) => (p <= 1 ? `/a/${album.slug}` : `/a/${album.slug}?page=${p}`);

  return (
    <html lang="zh-CN">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <title>{`${activeName} · ${dirText} · ${settings.siteName}`}</title>
        <meta name="description" content={album.description || `${activeName} ${activeW}×${activeH} 高清${dirText}`} />
        <meta name="theme-color" content="#0b0b0c" />
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="stylesheet" href={`/styles.css?v=${ASSET_V}`} />
        {prev ? <link rel="prev" href={`/a/${prev.slug}`} /> : null}
        {next ? <link rel="next" href={`/a/${next.slug}`} /> : null}
      </head>
      <body class={`page-album page-wall wall-${dir} ${settings.antiCopy.enabled ? 'anti-copy' : ''}`}>
        <div class="prog-rail">
          <div class="prog-bar" id="prog"></div>
        </div>

        <header class="site-head">
          <a class="brand" href="/" aria-label="返回首页">
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
              <path d="M15 4l-8 8 8 8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
            <span class="brand-name">{settings.siteName}</span>
          </a>
          <nav class="cat-nav cat-nav-inline" aria-label="壁纸类目">
            <a class={`cat-nav-link${dir === 'mobile' ? ' on' : ''}`} href="/">
              手机壁纸
            </a>
            <a class={`cat-nav-link${dir === 'desktop' ? ' on' : ''}`} href="/desktop">
              电脑壁纸
            </a>
          </nav>
          <span class="head-spacer"></span>
        </header>

        <main class="wall-main">
          {photos.length === 0 || !active ? (
            <div class="empty empty-full">
              <p>这个类目还没有壁纸。</p>
              <a class="btn" href="/">
                返回首页
              </a>
            </div>
          ) : (
            <div class={`wall-detail${locked ? ' is-locked' : ''}`} data-shot={active.id}>
              {/* 左：预览区 */}
              <section class="wall-stage">
                <div class={`wall-frame wall-frame-${dir}`}>
                  {activeIsVideo ? (
                    <video
                      class="wall-media"
                      src={activeSrc}
                      poster={`/p/${active.id}/${active.created_at}`}
                      autoplay
                      loop
                      muted
                      playsinline
                      controls
                      preload="auto"
                      controlslist="nodownload"
                      disablepictureinpicture
                      title={activeName}
                      data-live="1"
                    ></video>
                  ) : (
                    <img
                      class="wall-media"
                      src={activeSrc}
                      alt={activeName}
                      title={activeName}
                      width={activeW}
                      height={activeH}
                      loading="eager"
                      decoding="async"
                      fetchpriority="high"
                      draggable="false"
                    />
                  )}
                  {activeIsVideo ? <span class="shot-badge">动态壁纸</span> : null}
                  {overlay ? (
                    <span class="wm-layer" style={`background-image:${wmBg}`} aria-hidden="true"></span>
                  ) : null}
                </div>

                <div class="wall-thumbs" aria-label="更多壁纸">
                  {photos.map((p, i) => {
                    const nm = photoName(album.title, p.seq, i + 1);
                    const on = p.id === active.id;
                    return (
                      <a
                        class={`wall-thumb${dir === 'mobile' ? ' wall-thumb-mobile' : ''}${on ? ' on' : ''}`}
                        href={`/a/${encodeURIComponent(album.slug)}?w=${p.id}`}
                        title={nm}
                        aria-current={on ? 'true' : undefined}
                      >
                        <img
                          src={p.media === 'video' ? `/p/${p.id}/${p.created_at}` : imgPath(p)}
                          alt={nm}
                          loading="lazy"
                          decoding="async"
                        />
                      </a>
                    );
                  })}
                </div>
              </section>

              {/* 右：信息区 */}
              <aside class="wall-side">
                <div class="wall-info-card">
                  <div class="wall-tags">
                    <span class="wall-tag">#{album.title}</span>
                    {activeIsVideo ? <span class="wall-tag live">动态</span> : null}
                  </div>

                  <dl class="wall-facts">
                    <div class="wall-fact">
                      <dt>
                        <DeviceIcon desktop={desktop} />
                        分类
                      </dt>
                      <dd>{dirText}</dd>
                    </div>
                    <div class="wall-fact">
                      <dt>
                        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                          <rect x="3.2" y="4.6" width="17.6" height="12" rx="1.8" fill="none" stroke="currentColor" stroke-width="1.6" />
                          <path d="M8.6 20h6.8M12 16.6V20" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
                        </svg>
                        分辨率
                      </dt>
                      <dd>{activeW}×{activeH}</dd>
                    </div>
                    <div class="wall-fact">
                      <dt>
                        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                          <rect x="4" y="4" width="16" height="16" rx="2.4" fill="none" stroke="currentColor" stroke-width="1.6" />
                          <path d="M8 9h8M8 13h8M8 17h5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
                        </svg>
                        大小
                      </dt>
                      <dd>{activeSizeMB} MB</dd>
                    </div>
                    <div class="wall-fact">
                      <dt>
                        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                          <circle cx="12" cy="12" r="8.4" fill="none" stroke="currentColor" stroke-width="1.6" />
                          <path d="M12 7.4V12l3 2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
                        </svg>
                        发布时间
                      </dt>
                      <dd>{fmtDate2(active.created_at)}</dd>
                    </div>
                    <div class="wall-fact">
                      <dt>
                        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                          <path d="M12 4.5v10M7.6 10.6L12 15l4.4-4.4M5 19h14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
                        </svg>
                        下载量
                      </dt>
                      <dd data-dl-count>{fmtCount(active.downloads ?? 0)}</dd>
                    </div>
                    <div class="wall-fact">
                      <dt>
                        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                          <path d="M12 4.2l2.4 4.9 5.4.8-3.9 3.8.9 5.4-4.8-2.5-4.8 2.5.9-5.4L4.2 9.9l5.4-.8z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" />
                        </svg>
                        收藏量
                      </dt>
                      <dd data-fav-total>{fmtCount(active.favs ?? 0)}</dd>
                    </div>
                  </dl>

                  <p class="wall-desc">{album.description || `${activeName} · ${activeW}×${activeH} 高清${dirText}`}</p>
                </div>

                {/* 作者条 */}
                <div class="wall-author">
                  <span class="wall-avatar" aria-hidden="true">
                    <svg viewBox="0 0 32 32" width="28" height="28">
                      <path d="M16 26c-5-4-10-7-10-12a6 6 0 0110-4 6 6 0 0110 4c0 5-5 8-10 12z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" />
                      <circle cx="16" cy="14" r="2.6" fill="currentColor" />
                    </svg>
                  </span>
                  <div class="wall-author-text">
                    <b class="wall-author-name">{settings.siteName}</b>
                    <span class="wall-author-sign">签名：做 个 梦 给 你 ~</span>
                  </div>
                </div>

                {/* 底部操作条：下载 / 收藏 / 更多（评论入口） / 相关推荐 */}
                <div class="wall-actions">
                  <a
                    class="wall-act wall-act-download"
                    href={downloadPath(active)}
                    download
                    data-dl="1"
                    aria-label="下载"
                  >
                    <span>下载</span>
                    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                      <path d="M12 4.5v10M7.6 10.6L12 15l4.4-4.4M5 19h14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
                    </svg>
                  </a>
                  <button
                    class={`wall-act wall-act-icon${faved ? ' on' : ''}`}
                    type="button"
                    data-fav="1"
                    aria-label="收藏"
                    title="收藏"
                  >
                    <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true">
                      <path d="M12 4.2l2.4 4.9 5.4.8-3.9 3.8.9 5.4-4.8-2.5-4.8 2.5.9-5.4L4.2 9.9l5.4-.8z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" />
                    </svg>
                    <span class="wall-act-count" data-fav-count>
                      {(active.favs ?? 0) > 0 ? active.favs : ''}
                    </span>
                  </button>
                  <a class="wall-act wall-act-icon" href={photos.length > 1 ? '#wall-more' : `/${dir === 'desktop' ? 'desktop' : ''}`} aria-label="更多" title="更多">
                    <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true">
                      <path d="M20 12c0 4.4-3.6 8-8 8-1.4 0-2.7-.4-3.9-1L4 20l1-4.1A8 8 0 1120 12z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" />
                      <path d="M8.6 12h.01M12 12h.01M15.4 12h.01" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
                    </svg>
                    <span class="wall-act-count">{photos.length}</span>
                  </a>
                  <a class="wall-act wall-act-pill" href={photos.length > 1 ? '#wall-more' : `/${dir === 'desktop' ? 'desktop' : ''}`}>
                    <span>相关推荐</span>
                  </a>
                </div>

                {locked ? (
                  <section class="wall-pay">
                    <p class="wall-pay-kicker">免费试看 {photos.length} 张</p>
                    <h2 class="wall-pay-title">解锁《{album.title}》全部 {totalPhotos} 张</h2>
                    <p class="wall-pay-price">
                      <span class="price-num">{money(album.price)}</span>
                      <span class="price-note">一次购买 · 永久查看</span>
                    </p>
                    {channels.length ? (
                      <PayUI albumId={album.id} channels={channels} />
                    ) : (
                      <p class="wall-pay-note">站长还没有开启支付通道，请联系站长。</p>
                    )}
                    <p class="wall-pay-note">支付完成后自动解锁，无需等待。</p>
                  </section>
                ) : null}
              </aside>
            </div>
          )}

          {/* 相关推荐：同类的其它壁纸 */}
          {photos.length > 1 && !locked ? (
            <section class="wall-more" id="wall-more">
              <h2 class="wall-more-title">
                相关推荐
                <span class="cat-count">{totalPhotos} 张</span>
              </h2>
              <div class={`wall-grid wall-${dir}`}>
                {photos
                  .filter((p) => p.id !== active?.id)
                  .map((p, i) => {
                    const nm = photoName(album.title, p.seq, i + 1);
                    return (
                      <a class={`wall-item wall-${dir}`} href={`/a/${encodeURIComponent(album.slug)}?w=${p.id}`} title={nm}>
                        {p.media === 'video' ? (
                          <>
                            <img src={`/p/${p.id}/${p.created_at}`} alt={nm} loading="lazy" decoding="async" />
                            <span class="wall-live">动态</span>
                          </>
                        ) : (
                          <img src={imgPath(p)} alt={nm} loading="lazy" decoding="async" />
                        )}
                        <span class="wall-info">
                          <span class="wall-name">{nm}</span>
                          <span class="wall-meta">{p.w && p.h ? `${p.w}×${p.h}` : ''}</span>
                        </span>
                      </a>
                    );
                  })}
              </div>
            </section>
          ) : null}

          {!locked && props.totalPages > 1 ? (
            <nav class="page-nav">
              {props.page > 1 ? (
                <a class="btn ghost" href={pageHref(props.page - 1)}>
                  ← 上一页
                </a>
              ) : (
                <span class="btn ghost disabled">← 上一页</span>
              )}
              <span class="page-nav-info">
                第 {props.page} / {props.totalPages} 页 · 每页 {settings.paging.photoPageSize} 张
              </span>
              {props.page < props.totalPages ? (
                <a class="btn ghost" href={pageHref(props.page + 1)}>
                  下一页 →
                </a>
              ) : (
                <span class="btn ghost disabled">下一页 →</span>
              )}
            </nav>
          ) : null}

          <SiteFooter settings={settings} />
        </main>

        <SideDock />

        <div
          dangerouslySetInnerHTML={{
            __html: headScript + dockScript + videoScript + actionScript + (settings.antiCopy.enabled ? antiCopyScript : ''),
          }}
        />
      </body>
    </html>
  );
}

/** 2025-10-27 */
function fmtDate2(ts: number | null | undefined): string {
  if (!ts) return '—';
  const d = new Date(ts * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** 123456 -> 123,456 */
function fmtCount(n: number): string {
  return String(n || 0).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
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
    <html lang="zh-CN">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <title>{`${album.title} · ${settings.siteName}`}</title>
        <meta name="robots" content="noindex,nofollow,noarchive" />
        <meta name="theme-color" content="#0b0b0c" />
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="stylesheet" href={`/styles.css?v=${ASSET_V}`} />
      </head>
      <body class="page-paywall">
        <header class="site-head">
          <a class="brand" href="/" aria-label={settings.siteName}>
            <span class="brand-name">{settings.siteName}</span>
          </a>
          <nav class="site-nav">
            <a href="/">手机壁纸</a>
            <a href="/desktop">电脑壁纸</a>
          </nav>
        </header>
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
        <SideDock />
        <div dangerouslySetInnerHTML={{ __html: dockScript }} />
      </body>
    </html>
  );
}

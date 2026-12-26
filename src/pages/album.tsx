import type { Album, Photo } from '../types';
import type { SiteSettings } from '../settings';
import { SideDock, dockScript, ASSET_V, SiteFooter } from './layout';
import { downloadPath, imgPath, money, overlayStyle, orientationOf, photoName, splitTags } from '../view';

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

/** 设备预览预设（仿截图底部设备条）：key、名称、画面比例；auto 由脚本取当前窗口比例 */
interface DevicePreset {
  key: string;
  label: string;
  ar: string;
  default?: boolean;
}

const DESKTOP_DEVICES: DevicePreset[] = [
  { key: 'auto', label: '本机屏幕', ar: '' },
  { key: 'laptop', label: '笔记本', ar: '16 / 10', default: true },
  { key: 'tablet', label: '平板', ar: '4 / 3' },
  { key: 'duo', label: '双折叠 Duo', ar: '21 / 10' },
  { key: 'tri', label: '三折叠', ar: '26 / 10' },
  { key: 'wide', label: '带鱼屏', ar: '32 / 9' },
];

const MOBILE_DEVICES: DevicePreset[] = [
  { key: 'auto', label: '本机屏幕', ar: '' },
  { key: 'phone', label: '手机', ar: '9 / 19.5', default: true },
  { key: 'tablet', label: '平板', ar: '3 / 4' },
  { key: 'duo', label: '双折叠 Duo', ar: '9 / 10' },
  { key: 'tri', label: '三折叠', ar: '7 / 10' },
];

/** 屏幕图标（信息卡「分类」那一行） */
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
 * 壁纸详情页：仿截图布局——左侧设备框大图预览（可切换 笔记本 / 平板 / 双折叠 / 三折叠 / 带鱼屏 等预览效果），
 * 右侧信息卡（分类 / 分辨率 / 大小 / 发布时间 / 下载量 / 浏览量 + 标签）、作者条、
 * 底部「下载 / 预览」操作条、使用提示、付费解锁、上一篇 / 下一篇。
 */
export function AlbumPage(props: {
  settings: SiteSettings;
  album: Album;
  photos: Photo[];
  prevWall: Photo | null;
  nextWall: Photo | null;
  totalPhotos: number;
  page: number;
  totalPages: number;
  locked: boolean;
  channels: PayChannel[];
  activeId?: number | null;
}) {
  const { settings, album, photos, prevWall, nextWall, totalPhotos, locked, channels, activeId } = props;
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
  const tags = active ? splitTags(active.tags) : [];
  const devices = desktop ? DESKTOP_DEVICES : MOBILE_DEVICES;
  const defaultDevice = devices.find((d) => d.default) ?? devices[1] ?? devices[0];
  const prevName = prevWall ? photoName(album.title, prevWall.seq, 1) : '';
  const nextName = nextWall ? photoName(album.title, nextWall.seq, 1) : '';
  const wallHref = (p: Photo) => `/a/${encodeURIComponent(album.slug)}?w=${p.id}`;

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

  // 下载计数 + 设备预览切换 + 全屏预览 + 分享
  const actionScript =
    `<script>(function(){` +
    `var root=document.querySelector('[data-shot]');if(!root)return;` +
    `var id=root.getAttribute('data-shot');` +
    `function toast(m){var el=document.querySelector('.toast');if(!el){el=document.createElement('div');el.className='toast';document.body.appendChild(el);}el.textContent=m;el.className='toast on';clearTimeout(el._t);el._t=setTimeout(function(){el.className='toast';},2200);}` +
    `function fmt(n){return String(n||0).replace(/\\B(?=(\\d{3})+(?!\\d))/g,',');}` +

    /* 下载：不离开页面，下载量 +1 */
    `document.addEventListener('click',function(e){` +
    `var dl=e.target.closest?e.target.closest('[data-dl]'):null;if(!dl)return;` +
    `e.preventDefault();var href=dl.getAttribute('href');` +
    `var t=document.querySelector('[data-dl-count]');` +
    `try{fetch('/api/d/'+id,{method:'POST',keepalive:true}).then(function(r){return r.json();}).then(function(d){` +
    `if(t&&d&&typeof d.downloads==='number')t.textContent=fmt(d.downloads);}).catch(function(){});}catch(x){}` +
    `setTimeout(function(){var a=document.createElement('a');a.href=href;a.setAttribute('download','');a.style.display='none';document.body.appendChild(a);a.click();setTimeout(function(){a.remove();},400);},80);` +
    `});` +

    /* 设备预览切换（笔记本 / 平板 / 双折叠 / 三折叠 / 带鱼屏 / 本机屏幕） */
    `var frame=document.querySelector('[data-frame]');` +
    `var chips=[].slice.call(document.querySelectorAll('[data-device-chip]'));` +
    `function viewportAr(){return (window.innerWidth/Math.max(1,window.innerHeight)).toFixed(4);}` +
    `function setDevice(key,ar){if(!frame)return;` +
    `frame.setAttribute('data-device',key);` +
    `frame.style.setProperty('--ar',key==='auto'?viewportAr():(ar||'16 / 10'));` +
    `chips.forEach(function(c){var on=c.getAttribute('data-device-chip')===key;c.classList.toggle('on',on);c.setAttribute('aria-pressed',on?'true':'false');});}` +
    `document.addEventListener('click',function(e){var chip=e.target.closest?e.target.closest('[data-device-chip]'):null;if(!chip)return;` +
    `setDevice(chip.getAttribute('data-device-chip'),chip.getAttribute('data-ar')||'');});` +
    `window.addEventListener('resize',function(){if(frame&&frame.getAttribute('data-device')==='auto')frame.style.setProperty('--ar',viewportAr());});` +

    /* 全屏预览：壁纸铺满整个屏幕，右侧显示分享 */
    `var layer=document.getElementById('preview-layer');` +
    `var pv=layer?layer.querySelector('video'):null;` +
    `function closePreview(){if(!layer)return;` +
    `if(document.fullscreenElement){try{document.fullscreenElement===layer&&document.exitFullscreen();}catch(x){}}` +
    `layer.hidden=true;document.documentElement.classList.remove('preview-open');if(pv){try{pv.pause();}catch(x){}}}` +
    `function openPreview(){if(!layer)return;layer.hidden=false;document.documentElement.classList.add('preview-open');` +
    `if(pv){try{pv.currentTime=0;var pr2=pv.play();if(pr2&&pr2.catch)pr2.catch(function(){});}catch(x){}}` +
    `try{var pr=layer.requestFullscreen&&layer.requestFullscreen();if(pr&&pr.catch)pr.catch(function(){});}catch(x){}}` +
    `document.addEventListener('click',function(e){` +
    `if(e.target.closest&&e.target.closest('[data-preview]')){openPreview();return;}` +
    `if(e.target.closest&&e.target.closest('[data-preview-close]')){closePreview();return;}});` +
    `document.addEventListener('fullscreenchange',function(){if(!document.fullscreenElement&&layer&&!layer.hidden){layer.hidden=true;document.documentElement.classList.remove('preview-open');if(pv){try{pv.pause();}catch(x){}}}});` +
    `document.addEventListener('keydown',function(e){if(e.key==='Escape'&&layer&&!layer.hidden)closePreview();});` +

    /* 分享：优先系统分享，系统分享不可用 / 被拒绝时自动退回复制链接 */
    `function copyShare(url){` +
    `if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(url).then(function(){toast('链接已复制，去分享给朋友吧');}).catch(function(){toast('复制失败，请手动复制地址栏链接');});return;}` +
    `toast('请复制地址栏链接分享');}` +
    `document.addEventListener('click',function(e){` +
    `var sh=e.target.closest?e.target.closest('[data-share]'):null;if(!sh)return;` +
    `var url=location.href;var title=document.title;` +
    `if(navigator.share){try{navigator.share({title:title,url:url}).catch(function(err){if(err&&err.name==='AbortError')return;copyShare(url);});return;}catch(x){}}` +
    `copyShare(url);});` +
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
              {/* 左：设备预览区 */}
              <section class="wall-stage">
                <div
                  class={`wall-frame wall-frame-${dir}`}
                  data-frame
                  data-device={defaultDevice.key}
                  style={`--ar:${defaultDevice.ar || (desktop ? '16 / 10' : '9 / 19.5')}`}
                >
                  <div class="wall-screen">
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
                    {overlay ? (
                      <span class="wm-layer" style={`background-image:${wmBg}`} aria-hidden="true"></span>
                    ) : null}
                  </div>
                  {activeIsVideo ? <span class="shot-badge">动态壁纸</span> : null}
                </div>

                {/* 设备预览切换条：笔记本 / 平板 / 双折叠 Duo / 三折叠 / 带鱼屏 … */}
                <div class="device-bar" role="group" aria-label="切换预览设备">
                  {devices.map((d) => (
                    <button
                      class={`device-chip${d.key === defaultDevice.key ? ' on' : ''}`}
                      type="button"
                      data-device-chip={d.key}
                      data-ar={d.ar}
                      aria-pressed={d.key === defaultDevice.key ? 'true' : 'false'}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>

                {photos.length > 1 ? (
                  <div class="wall-thumbs" aria-label="更多壁纸">
                    {photos.map((p, i) => {
                      const nm = photoName(album.title, p.seq, i + 1);
                      const on = p.id === active.id;
                      return (
                        <a
                          class={`wall-thumb${dir === 'mobile' ? ' wall-thumb-mobile' : ''}${on ? ' on' : ''}`}
                          href={wallHref(p)}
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
                ) : null}
              </section>

              {/* 右：信息与操作 */}
              <aside class="wall-side">
                <div class="wall-info-card">
                  <div class="wall-tags">
                    <span class="wall-tag">#{album.title}</span>
                    {activeIsVideo ? <span class="wall-tag live">动态</span> : null}
                    {tags.map((t) => (
                      <a class="wall-tag tag" href={`/search?q=${encodeURIComponent(t)}`}>
                        #{t}
                      </a>
                    ))}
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
                      <dd>
                        {activeW}×{activeH}
                      </dd>
                    </div>
                    <div class="wall-fact">
                      <dt>
                        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                          <rect x="4" y="4" width="16" height="16" rx="2.4" fill="none" stroke="currentColor" stroke-width="1.6" />
                          <path d="M8 9h8M8 13h8M8 17h5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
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
                          <path d="M2.4 12S6 5.6 12 5.6 21.6 12 21.6 12 18 18.4 12 18.4 2.4 12 2.4 12z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" />
                          <circle cx="12" cy="12" r="2.7" fill="none" stroke="currentColor" stroke-width="1.5" />
                        </svg>
                        浏览量
                      </dt>
                      <dd>{fmtCount(active.views ?? 0)}</dd>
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

                {/* 底部操作条：下载 / 预览 */}
                <div class="wall-actions">
                  <a class="wall-act wall-act-download" href={downloadPath(active)} download data-dl="1" aria-label="下载">
                    <span>下载</span>
                    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                      <path d="M12 4.5v10M7.6 10.6L12 15l4.4-4.4M5 19h14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
                    </svg>
                  </a>
                  <button class="wall-act wall-act-preview" type="button" data-preview aria-label="预览" title="全屏预览">
                    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                      <path d="M2.4 12S6 5.6 12 5.6 21.6 12 21.6 12 18 18.4 12 18.4 2.4 12 2.4 12z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" />
                      <circle cx="12" cy="12" r="2.8" fill="none" stroke="currentColor" stroke-width="1.7" />
                    </svg>
                    <span>预览</span>
                  </button>
                </div>

                {/* 下载按钮下面的使用提示 */}
                <div class="wall-notes">
                  <h3 class="wall-notes-title">使用提示</h3>
                  <ol class="wall-notes-list">
                    <li>购买后资源仅限个人欣赏使用，禁止二次售卖、分发商用。</li>
                    <li>未经授权不得用于广告、印刷、产品包装等任何商业用途。</li>
                    <li>请勿将壁纸上传到其他素材站、网盘群、公众号等渠道二次传播。</li>
                    <li>资源为虚拟商品，购买后不支持退款，下载前请确认分辨率与设备是否匹配。</li>
                    <li>如壁纸失效或涉及版权问题，请通过「关于我们」联系站长处理。</li>
                  </ol>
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

          {/* 上一篇 / 下一篇（取代相关推荐） */}
          {photos.length > 0 && active ? (
            <nav class="wall-pager" aria-label="上一篇 / 下一篇">
              {prevWall ? (
                <a class="pager-card pager-prev" href={wallHref(prevWall)}>
                  <span class="pager-thumb">
                    <img
                      src={prevWall.media === 'video' ? `/p/${prevWall.id}/${prevWall.created_at}` : imgPath(prevWall)}
                      alt={prevName}
                      loading="lazy"
                    />
                  </span>
                  <span class="pager-text">
                    <span class="pager-label">← 上一篇</span>
                    <span class="pager-title">{prevName}</span>
                    <span class="pager-views">
                      {prevWall.w && prevWall.h ? `${prevWall.w}×${prevWall.h}` : dirText}
                    </span>
                  </span>
                </a>
              ) : (
                <span class="pager-card pager-empty pager-prev">
                  <span class="pager-text">
                    <span class="pager-label">← 上一篇</span>
                    <span class="pager-title">已是第一篇</span>
                  </span>
                </span>
              )}

              {nextWall ? (
                <a class="pager-card pager-next" href={wallHref(nextWall)}>
                  <span class="pager-text">
                    <span class="pager-label">下一篇 →</span>
                    <span class="pager-title">{nextName}</span>
                    <span class="pager-views">
                      {nextWall.w && nextWall.h ? `${nextWall.w}×${nextWall.h}` : dirText}
                    </span>
                  </span>
                  <span class="pager-thumb">
                    <img
                      src={nextWall.media === 'video' ? `/p/${nextWall.id}/${nextWall.created_at}` : imgPath(nextWall)}
                      alt={nextName}
                      loading="lazy"
                    />
                  </span>
                </a>
              ) : (
                <span class="pager-card pager-empty pager-next">
                  <span class="pager-text">
                    <span class="pager-label">下一篇 →</span>
                    <span class="pager-title">已是最后一篇</span>
                  </span>
                </span>
              )}
            </nav>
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

        {/* 全屏预览层：壁纸铺满整个屏幕，右侧是分享 */}
        {active ? (
          <div class="preview-layer" id="preview-layer" hidden role="dialog" aria-modal="true" aria-label="全屏预览">
            <div class="preview-stage">
              {activeIsVideo ? (
                <video
                  class="preview-media"
                  src={activeSrc}
                  poster={`/p/${active.id}/${active.created_at}`}
                  autoplay
                  loop
                  playsinline
                  controls
                  controlslist="nodownload"
                  disablepictureinpicture
                ></video>
              ) : (
                <img class="preview-media" src={activeSrc} alt={activeName} draggable="false" />
              )}
            </div>
            <div class="preview-top">
              <button class="preview-close" type="button" data-preview-close>
                ✕ 退出预览
              </button>
              <span class="preview-name">{activeName}</span>
            </div>
            <button class="preview-share" type="button" data-share aria-label="分享" title="分享">
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                <circle cx="18" cy="5.5" r="2.6" fill="none" stroke="currentColor" stroke-width="1.7" />
                <circle cx="6" cy="12" r="2.6" fill="none" stroke="currentColor" stroke-width="1.7" />
                <circle cx="18" cy="18.5" r="2.6" fill="none" stroke="currentColor" stroke-width="1.7" />
                <path d="M8.4 10.8l7.2-4M8.4 13.2l7.2 4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" />
              </svg>
              <span>分享</span>
            </button>
            <p class="preview-tip">已铺满全屏预览 · 实际效果以设备屏幕为准</p>
          </div>
        ) : null}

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

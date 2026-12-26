import type { Album, Photo } from '../types';
import type { SiteSettings } from '../settings';
import { ASSET_V, SiteFooter } from './layout';
import { downloadPath, imgPath, money, overlayStyle, orientationOf, photoName, splitTags } from '../view';

export interface PayChannel {
  key: string;
  name: string;
}

/** 支付通道按钮（解锁面板用） */
export function PayChannels(props: { channels: PayChannel[] }) {
  return (
    <div class="pay-channels">
      {props.channels.map((ch) => (
        <button class="btn pay-btn" type="button" data-channel={ch.key}>
          {ch.name}
        </button>
      ))}
    </div>
  );
}

/** 二维码弹层 + 支付脚本（每个页面只渲染一次） */
export function PayModal(props: { albumId: number }) {
  return (
    <>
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
    </>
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
  { key: 'pm', label: '竖屏显示器', ar: '9 / 16' },
  { key: 'duo', label: '双折叠 Duo', ar: '9 / 10' },
  { key: 'avatar', label: '头像', ar: '1 / 1' },
];

/** 裁剪快捷比例（下载前的可编辑面板用） */
const RATIOS: { label: string; value: number }[] = [
  { label: '3:2', value: 3 / 2 },
  { label: '4:3', value: 4 / 3 },
  { label: '5:4', value: 5 / 4 },
  { label: '7:3', value: 7 / 3 },
  { label: '7:5', value: 7 / 5 },
  { label: '8:5', value: 8 / 5 },
  { label: '16:9', value: 16 / 9 },
  { label: '9:16', value: 9 / 16 },
  { label: '1:1', value: 1 },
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
 * 壁纸详情页：仿截图布局——左侧设备框大图预览（本机屏幕 / 手机 / 平板 / 竖屏显示器 / 双折叠 Duo / 头像 等，
 * 仅双折叠 Duo 播放折叠演示），设备条下方是标签与使用提示；
 * 右侧信息卡（分类 / 分辨率 / 大小 / 发布时间 / 下载量 / 浏览量）、「下载 / 打赏 / 分享」操作条与按需显示的付费解锁。
 */
export function AlbumPage(props: {
  settings: SiteSettings;
  album: Album;
  photos: Photo[];
  totalPhotos: number;
  page: number;
  totalPages: number;
  locked: boolean;
  channels: PayChannel[];
  activeId?: number | null;
}) {
  const { settings, album, photos, totalPhotos, locked, channels, activeId } = props;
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
  const activeSrc = active ? imgPath(active) : '';
  const activeSizeMB = active ? Math.max(0.01, active.size / 1024 / 1024).toFixed(2) : '—';
  const tags = active ? splitTags(`${album.tags || ''},${active.tags || ''}`) : [];
  const devices = desktop ? DESKTOP_DEVICES : MOBILE_DEVICES;
  const defaultDevice = devices.find((d) => d.default) ?? devices[1] ?? devices[0];

  const headScript =
    `<script>(function(){` +
    `try{navigator.sendBeacon(${JSON.stringify('/api/v/' + album.slug)});}catch(e){}` +
    `var h=document.querySelector('.site-head'),last=0;` +
    `function onScroll(){var st=window.scrollY||document.documentElement.scrollTop;` +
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

  // 下载授权提示、计数 + 设备切换 + 分享
  const actionScript =
    `<script>(function(){` +
    `var root=document.querySelector('[data-shot]');if(!root)return;` +
    `var id=root.getAttribute('data-shot');` +
    `function toast(m){var el=document.querySelector('.toast');if(!el){el=document.createElement('div');el.className='toast';document.body.appendChild(el);}el.textContent=m;el.className='toast on';clearTimeout(el._t);el._t=setTimeout(function(){el.className='toast';},2200);}` +
    `function fmt(n){return String(n||0).replace(/\\B(?=(\\d{3})+(?!\\d))/g,',');}` +
    `function showPay(){var pay=document.querySelector('[data-pay-panel]');if(pay){pay.hidden=false;pay.scrollIntoView({behavior:'smooth',block:'center'});}}` +
    `function openModal(id){var m=document.getElementById(id);if(m)m.hidden=false;}` +
    `document.addEventListener('click',function(e){` +
    `var payBtn=e.target.closest?e.target.closest('[data-pay-open]'):null;if(payBtn){showPay();return;}` +
    `var tipBtn=e.target.closest?e.target.closest('[data-tip-open]'):null;if(tipBtn){var tm=document.getElementById('tip-modal');if(tm){tm.hidden=false;}else{toast('站长还没有设置赞赏码');}return;}` +
    `var mClose=e.target.closest?e.target.closest('[data-close]'):null;if(mClose){var mm=mClose.closest('.modal');if(mm)mm.hidden=true;return;}` +
    `if(e.target&&e.target.classList&&e.target.classList.contains('modal')){e.target.hidden=true;return;}` +
    `var dl=e.target.closest?e.target.closest('[data-dl]'):null;if(!dl)return;` +
    `if(dl.hasAttribute('data-paywall')){e.preventDefault();showPay();return;}` +
    `if(window.wpOpenEditor){e.preventDefault();window.wpOpenEditor();return;}` +
    `e.preventDefault();var href=dl.getAttribute('href');var t=document.querySelector('[data-dl-count]');` +
    `try{fetch('/api/d/'+id,{method:'POST',keepalive:true}).then(function(r){return r.json();}).then(function(d){if(t&&d&&typeof d.downloads==='number')t.textContent=fmt(d.downloads);}).catch(function(){});}catch(x){}` +
    `setTimeout(function(){var a=document.createElement('a');a.href=href;a.setAttribute('download','');a.style.display='none';document.body.appendChild(a);a.click();setTimeout(function(){a.remove();},400);},80);` +
    `});` +
    `var frame=document.querySelector('[data-frame]');var chips=[].slice.call(document.querySelectorAll('[data-device-chip]'));` +
    `var replay=document.querySelector('[data-fold-replay]');` +
    `function isFold(key){return key==='duo'||key==='tri';}` +
    `var swapTimer=0;` +
    `function playSwap(){if(!frame)return;frame.classList.remove('is-swap');void frame.offsetWidth;frame.classList.add('is-swap');clearTimeout(swapTimer);swapTimer=setTimeout(function(){frame.classList.remove('is-swap');},520);}` +
    `function startFold(){if(!frame)return;frame.classList.remove('is-fold');if(!isFold(frame.getAttribute('data-device')))return;void frame.offsetWidth;frame.classList.add('is-fold');}` +
    `function viewportAr(){return (window.innerWidth/Math.max(1,window.innerHeight)).toFixed(4);}` +
    `function setDevice(key,ar){if(!frame)return;frame.setAttribute('data-device',key);frame.style.setProperty('--ar',key==='auto'?viewportAr():(key==='avatar'?'1 / 1':(ar||'16 / 10')));` +
    `chips.forEach(function(c){var on=c.getAttribute('data-device-chip')===key;c.classList.toggle('on',on);c.setAttribute('aria-pressed',on?'true':'false');});` +
    `if(replay)replay.hidden=!isFold(key);startFold();playSwap();}` +
    `document.addEventListener('click',function(e){` +
    `var chip=e.target.closest?e.target.closest('[data-device-chip]'):null;if(chip){setDevice(chip.getAttribute('data-device-chip'),chip.getAttribute('data-ar')||'');return;}` +
    `if(e.target.closest?e.target.closest('[data-fold-replay]'):null){startFold();return;}});` +
    `window.addEventListener('resize',function(){if(frame&&frame.getAttribute('data-device')==='auto')frame.style.setProperty('--ar',viewportAr());});` +
    `if(frame&&replay)replay.hidden=!isFold(frame.getAttribute('data-device'));` +
    `function copyShare(url){if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(url).then(function(){toast('链接已复制，去分享给朋友吧');}).catch(function(){toast('复制失败，请手动复制地址栏链接');});return;}toast('请复制地址栏链接分享');}` +
    `document.addEventListener('click',function(e){var sh=e.target.closest?e.target.closest('[data-share]'):null;if(!sh)return;var url=location.href;var title=document.title;` +
    `if(navigator.share){try{navigator.share({title:title,url:url}).catch(function(err){if(err&&err.name==='AbortError')return;copyShare(url);});return;}catch(x){}}copyShare(url);});` +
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
            <a class="cat-nav-link" href="/apps">
              应用软件
            </a>
          </nav>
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
                <div class="wall-device">
                  <div
                    class={`wall-frame wall-frame-${dir}`}
                    data-frame
                    data-device={defaultDevice.key}
                    style={`--ar:${defaultDevice.ar || (desktop ? '16 / 10' : '9 / 19.5')}`}
                  >
                    <div class="wall-screen">
                      <img class="wall-media-blur" src={activeSrc} alt="" aria-hidden="true" draggable="false" />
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
                      {/* 折叠屏演示：双折叠两片 / 三折叠三片，沿铰链开合 */}
                      <div class="wall-fold" aria-hidden="true">
                        <span class="wall-fold-half one">
                          <img src={activeSrc} alt="" />
                        </span>
                        <span class="wall-fold-half two">
                          <img src={activeSrc} alt="" />
                        </span>
                        <span class="wall-fold-crease"></span>
                      </div>
                      <div class="wall-tri" aria-hidden="true">
                        <span class="wall-tri-panel one">
                          <img src={activeSrc} alt="" />
                        </span>
                        <span class="wall-tri-panel two">
                          <img src={activeSrc} alt="" />
                        </span>
                        <span class="wall-tri-panel three">
                          <img src={activeSrc} alt="" />
                        </span>
                      </div>
                      {overlay ? (
                        <span class="wm-layer" style={`background-image:${wmBg}`} aria-hidden="true"></span>
                      ) : null}
                    </div>
                    {/* 折叠屏重播（仅双折叠 Duo 显示） */}
                    <button class="fold-replay" type="button" data-fold-replay hidden>
                      <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true">
                        <path d="M20 12a8 8 0 10-2.6 5.9M20 6v5h-5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" />
                      </svg>
                      重播
                    </button>
                  </div>
                  {/* 显示器支架（本机屏幕 / 带鱼屏 / 竖屏显示器） */}
                  <div class="wall-stand" aria-hidden="true">
                    <span class="wall-stand-neck"></span>
                    <span class="wall-stand-base"></span>
                  </div>
                </div>

                {/* 设备预览切换条：本机屏幕 / 手机 / 平板 / 竖屏显示器 / 双折叠 Duo / 头像 … */}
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

                {/* 标签：显示在设备切换条下面 */}
                {tags.length ? (
                  <div class="wall-tags">
                    {tags.map((t) => (
                      <a class="wall-tag tag" href={`/search?q=${encodeURIComponent(t)}`}>
                        #{t}
                      </a>
                    ))}
                  </div>
                ) : null}

                {/* 使用提示：放在标签下面 */}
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
              </section>

              {/* 右：信息与操作 */}
              <aside class="wall-side">
                <div class="wall-info-card">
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

                {/* 底部操作条：下载 / 分享 */}
                <div class="wall-actions">
                  <a
                    class="wall-act wall-act-download"
                    href={downloadPath(active)}
                    download
                    data-dl="1"
                    data-paywall={locked ? '1' : undefined}
                    aria-label="下载"
                  >
                    <span>下载</span>
                    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                      <path d="M12 4.5v10M7.6 10.6L12 15l4.4-4.4M5 19h14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
                    </svg>
                  </a>
                  <button class="wall-act wall-act-tip" type="button" data-tip-open aria-controls="wall-tip-panel" aria-label="打赏">
                    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                      <path d="M12 20.5c-4.4-3.6-8-6.2-8-10a4.7 4.7 0 018-3.2 4.7 4.7 0 018 3.2c0 3.8-3.6 6.4-8 10z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" />
                    </svg>
                    <span>打赏</span>
                  </button>
                  <button class="wall-act wall-act-share" type="button" data-share aria-label="分享" title="分享">
                    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                      <circle cx="18" cy="5.5" r="2.6" fill="none" stroke="currentColor" stroke-width="1.7" />
                      <circle cx="6" cy="12" r="2.6" fill="none" stroke="currentColor" stroke-width="1.7" />
                      <circle cx="18" cy="18.5" r="2.6" fill="none" stroke="currentColor" stroke-width="1.7" />
                      <path d="M8.4 10.8l7.2-4M8.4 13.2l7.2 4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" />
                    </svg>
                    <span>分享</span>
                  </button>
                </div>

                {locked ? (
                  <section class="wall-pay" id="wall-pay-panel" data-pay-panel hidden>
                    <h2 class="wall-pay-title">购买《{album.title}》下载权限</h2>
                    <p class="wall-pay-price">
                      <span class="price-num">{money(album.price)}</span>
                      <span class="price-note">一次购买 · 可下载全部 {totalPhotos} 张</span>
                    </p>
                    {channels.length ? (
                      <PayChannels channels={channels} />
                    ) : (
                      <p class="wall-pay-note">站长还没有开启支付通道，请联系站长。</p>
                    )}
                    <p class="wall-pay-note">支付完成后自动解锁，无需等待。</p>
                  </section>
                ) : null}
              </aside>
            </div>
          )}

          {/* 赞赏码弹层：后台「支付配置 → 打赏」上传后，点打赏直接显示 */}
          {settings.tip.enabled && settings.tip.qrUrl ? (
            <div class="modal" id="tip-modal" hidden>
              <div class="modal-box">
                <button class="modal-close" type="button" aria-label="关闭" data-close>
                  ×
                </button>
                <p class="modal-title">打赏支持</p>
                <div class="tip-qr">
                  <img src={settings.tip.qrUrl} alt="赞赏码" loading="lazy" />
                </div>
                <p class="modal-sub">{settings.tip.note || '感谢你的支持！'}</p>
              </div>
            </div>
          ) : null}

          {/* 下载前的人机验证 */}
          {active ? (
            <div class="modal" id="verify-modal" hidden>
              <div class="modal-box verify-box">
                <button class="modal-close" type="button" aria-label="关闭" data-close>
                  ×
                </button>
                <p class="modal-title">安全验证</p>
                <p class="modal-sub">按住滑块拖到最右边，通过后即可编辑和下载</p>
                <div class="verify-track" data-verify-track>
                  <span class="verify-bar" data-verify-bar></span>
                  <span class="verify-text" data-verify-text>向右拖动滑块</span>
                  <span class="verify-handle" data-verify-handle aria-hidden="true">→</span>
                </div>
              </div>
            </div>
          ) : null}

          {/* 通过验证后的可编辑裁剪面板 */}
          {active ? (
            <div class="modal" id="editor-modal" hidden>
              <div class="modal-box ed-box">
                <button class="modal-close" type="button" aria-label="关闭" data-close>
                  ×
                </button>
                <div class="ed-head">
                  <p class="modal-title">编辑与下载</p>
                  <span class="ed-size" data-ed-size></span>
                </div>
                <div class="ed-body">
                  <div class="ed-stage-wrap">
                    <div class="ed-stage" data-ed-stage>
                      <img class="ed-img" data-ed-img src={activeSrc} alt={activeName} draggable="false" />
                      <div class="ed-crop" data-ed-crop>
                        <span class="ed-grid" aria-hidden="true"></span>
                        <span class="ed-handle nw" data-ed-handle="nw"></span>
                        <span class="ed-handle ne" data-ed-handle="ne"></span>
                        <span class="ed-handle sw" data-ed-handle="sw"></span>
                        <span class="ed-handle se" data-ed-handle="se"></span>
                      </div>
                    </div>
                    <p class="ed-hint">拖动选框可移动，拖四角可缩放</p>
                  </div>
                  <aside class="ed-panel">
                    <div class="ed-block">
                      <span class="ed-label">快捷比例</span>
                      <div class="ed-ratios" data-ed-ratios>
                        {RATIOS.map((r) => (
                          <button class="ed-ratio" type="button" data-ed-ratio={String(r.value)}>
                            {r.label}
                          </button>
                        ))}
                        <button class="ed-ratio on" type="button" data-ed-ratio="0">
                          自由
                        </button>
                      </div>
                      <button class="ed-btn" type="button" data-ed-screen>
                        获取设备分辨率
                      </button>
                    </div>
                    <div class="ed-block">
                      <span class="ed-label">裁剪预览</span>
                      <div class="ed-prev">
                        <canvas data-ed-prev></canvas>
                      </div>
                    </div>
                    <div class="ed-actions">
                      <button class="btn ghost" type="button" data-ed-reset>
                        重新开始
                      </button>
                      <button class="btn primary" type="button" data-ed-export>
                        导出裁剪图
                      </button>
                    </div>
                    <a class="ed-origin" href={downloadPath(active)} data-origin-dl download>
                      直接下载原图
                    </a>
                  </aside>
                </div>
              </div>
            </div>
          ) : null}

          {active ? (
            <>
              <div
                id="dl-ctx"
                data-id={active.id}
                data-src={activeSrc}
                data-origin={downloadPath(active)}
                hidden
              ></div>
              <script src="/editor.js" />
            </>
          ) : null}

          {props.totalPages > 1 ? (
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

          {channels.length ? <PayModal albumId={album.id} /> : null}

          <SiteFooter settings={settings} />
        </main>

        <div
          dangerouslySetInnerHTML={{
            __html: headScript + actionScript + (settings.antiCopy.enabled ? antiCopyScript : ''),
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

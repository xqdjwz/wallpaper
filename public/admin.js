/* ============================ 壁纸站 · 后台逻辑 ============================ */
(function () {
  'use strict';

  var view = document.getElementById('view');
  var state = {
    settings: null,
    albums: [],
    tab: 'dash',
    photoAlbum: 0,
    photoPage: 1,
    photoItems: [],
    photoTotal: 0,
    selected: new Set(),
    editingAlbum: 0,
    scrape: [],
    orderFilter: '',
    queue: []
  };

  /* -------------------------------- 基础工具 -------------------------------- */

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function money(fen) { return '¥' + (Number(fen || 0) / 100).toFixed(2); }
  function yuanToFen(v) { return Math.max(0, Math.round(parseFloat(v || '0') * 100)) || 0; }
  function fmtViews(n) {
    n = Number(n || 0);
    if (n >= 10000) return (n / 10000).toFixed(1).replace(/\.0$/, '') + '万';
    return String(n);
  }
  function fmtTime(ts) {
    if (!ts) return '-';
    var d = new Date(ts * 1000);
    var p = function (x) { return String(x).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function fmtSize(n) {
    n = Number(n || 0);
    if (n < 1024) return n + 'B';
    if (n < 1048576) return (n / 1024).toFixed(0) + 'KB';
    return (n / 1048576).toFixed(1) + 'MB';
  }

  function toast(msg, isErr) {
    var el = document.querySelector('.toast');
    if (!el) {
      el = document.createElement('div');
      el.className = 'toast';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.className = 'toast on' + (isErr ? ' err' : '');
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.className = 'toast'; }, 2600);
  }

  async function api(path, opts) {
    opts = opts || {};
    if (opts.body && typeof opts.body !== 'string' && !(opts.body instanceof FormData)) {
      opts.headers = Object.assign({ 'content-type': 'application/json' }, opts.headers || {});
      opts.body = JSON.stringify(opts.body);
    }
    var res = await fetch(path, Object.assign({ credentials: 'same-origin' }, opts));
    if (res.status === 401) { location.href = '/admin/login'; throw new Error('unauthorized'); }
    var data = null;
    try { data = await res.json(); } catch (e) { data = {}; }
    if (!res.ok) throw new Error(data.error || '请求失败 ' + res.status);
    return data;
  }

  /* --------------------------------- 图片处理 -------------------------------- */

  async function decode(blob) {
    if ('createImageBitmap' in window) {
      try { return await createImageBitmap(blob); } catch (e) { /* fallthrough */ }
    }
    return await new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = reject;
      img.src = URL.createObjectURL(blob);
    });
  }

  /** 读图片实际宽高（上传前按方向归类用） */
  async function imageSizeOf(file) {
    try {
      var img = await decode(file);
      return { w: img.width || img.naturalWidth || 0, h: img.height || img.naturalHeight || 0 };
    } catch (e) {
      return null;
    }
  }

  function mimeFor(format) {
    if (format === 'jpeg') return 'image/jpeg';
    if (format === 'avif') return 'image/avif';
    if (format === 'webp') return 'image/webp';
    return 'image/jpeg';
  }

  function extFor(mime) {
    if (mime === 'image/webp') return 'webp';
    if (mime === 'image/avif') return 'avif';
    if (mime === 'image/png') return 'png';
    return 'jpg';
  }

  /* 按目标格式编码；浏览器不支持该格式时（toBlob 会静默回退成 PNG）依次退到 WebP、JPEG */
  async function encode(canvas, type, q) {
    var chain = [type, 'image/webp', 'image/jpeg'];
    for (var i = 0; i < chain.length; i++) {
      var blob = await new Promise(function (resolve) { canvas.toBlob(resolve, chain[i], q); });
      if (blob && blob.type === chain[i]) return blob;
    }
    return await new Promise(function (resolve) { canvas.toBlob(resolve, 'image/jpeg', q); });
  }

  function drawWatermark(ctx, w, h, wm) {
    if (!wm || !wm.text) return;
    var size = Math.max(11, Math.round((h * (wm.size || 3)) / 100));
    var pad = Math.round(w * 0.036);
    ctx.save();
    ctx.font = '600 ' + size + 'px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillStyle = wm.color || '#ffffff';
    ctx.globalAlpha = wm.opacity == null ? 0.55 : wm.opacity;
    if (wm.shadow) {
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = Math.round(size * 0.4);
    }
    var tw = ctx.measureText(wm.text).width;
    var pos = wm.position || 'bottom-right';
    var x, y;
    if (pos.indexOf('left') > -1) x = pad;
    else if (pos.indexOf('right') > -1) x = w - tw - pad;
    else x = (w - tw) / 2;
    if (pos.indexOf('top') === 0) y = pad + size;
    else if (pos.indexOf('bottom') === 0) y = h - pad;
    else y = h / 2 + size / 3;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(wm.text, x, y);
    ctx.restore();
  }

  function procOptions() {
    var s = state.settings;
    return {
      crop: state.cropPct || 0,
      compress: !!s.compress.enabled,
      format: s.compress.format || 'webp',
      quality: s.compress.quality || 82,
      maxWidth: s.compress.maxWidth || 1866,
      watermark: !!(s.watermark.enabled && s.watermark.text),
      wm: s.watermark
    };
  }

  async function imageSig(blob) {
    try {
      var img = await decode(blob);
      var c = document.createElement('canvas');
      c.width = 16;
      c.height = 16;
      var g = c.getContext('2d');
      g.drawImage(img, 0, 0, 16, 16);
      var d = g.getImageData(0, 0, 16, 16).data;
      var vals = [], sum = 0;
      for (var i = 0; i < 256; i++) {
        var v = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
        vals.push(v);
        sum += v;
      }
      var avg = sum / 256;
      var hex = '';
      for (var k = 0; k < 256; k += 4) {
        var nib = 0;
        for (var j = 0; j < 4; j++) nib = (nib << 1) | (vals[k + j] > avg ? 1 : 0);
        hex += nib.toString(16);
      }
      return hex;
    } catch (e) {
      return '';
    }
  }

  async function processImage(blob, opt) {
    var img = await decode(blob);
    var srcW = img.width || img.naturalWidth;
    var srcH = img.height || img.naturalHeight;

    // 动图（GIF / 动画 WebP）走 canvas 会变成静态图，所以原样直传，保证还是动的
    if (/^image\/(gif|webp)$/i.test(blob.type || '') && Number(blob.size) > 0) {
      var keepAnim = await (function () {
        if (!/^image\/webp$/i.test(blob.type || '')) return false;
        // WebP 只有带 ANIM 块才是动图
        return blob.slice(12, 16).arrayBuffer().then(function (b) {
          var tag = String.fromCharCode.apply(null, new Uint8Array(b));
          return tag === 'VP8X' ? blob.slice(20, 21).arrayBuffer().then(function (f) {
            return (new Uint8Array(f)[0] & 0x02) !== 0;
          }) : false;
        });
      })();
      if (/^image\/gif$/i.test(blob.type || '') || keepAnim) {
        return { blob: blob, w: srcW, h: srcH, mime: blob.type, raw: true };
      }
    }

    // 裁边：按百分比从四边各切掉一点，用来去掉贴在边缘的水印
    var crop = Math.max(0, Math.min(30, Number(opt.crop) || 0));
    var sx = 0, sy = 0, sw = srcW, sh = srcH;
    if (crop > 0) {
      sx = Math.round((srcW * crop) / 100);
      sy = Math.round((srcH * crop) / 100);
      sw = Math.max(1, srcW - sx * 2);
      sh = Math.max(1, srcH - sy * 2);
    }

    var maxW = opt.maxWidth || 1866;
    var targetW = sw;
    var targetH = sh;
    if (sw > maxW) {
      var k = maxW / sw;
      targetW = Math.round(sw * k);
      targetH = Math.round(sh * k);
    }
    var needWork = opt.compress || opt.watermark || targetW !== srcW || crop > 0;
    if (!needWork) return { blob: blob, w: srcW, h: srcH, mime: blob.type || 'image/jpeg', raw: true };

    var canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    var ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetW, targetH);
    if (opt.watermark) drawWatermark(ctx, targetW, targetH, opt.wm);

    var mime = opt.compress ? mimeFor(opt.format) : 'image/jpeg';
    var q = opt.compress ? (opt.quality || 82) / 100 : 0.94;
    var out = await encode(canvas, mime, q);
    return { blob: out, w: targetW, h: targetH, mime: out.type || mime, raw: false };
  }

  function stripExt(name) {
    return String(name || '').replace(/\.[^.]+$/, '').slice(0, 80);
  }

  function videoMeta(file) {
    return new Promise(function (resolve) {
      var url = URL.createObjectURL(file);
      var v = document.createElement('video');
      var done = false;
      var finish = function (d) {
        if (done) return;
        done = true;
        try { URL.revokeObjectURL(url); } catch (e) {}
        resolve(d);
      };
      v.preload = 'metadata';
      v.onloadedmetadata = function () {
        finish({ w: v.videoWidth || 0, h: v.videoHeight || 0, d: Math.round(v.duration || 0) });
      };
      v.onerror = function () { finish({ w: 0, h: 0, d: 0 }); };
      setTimeout(function () {
        finish({ w: v.videoWidth || 0, h: v.videoHeight || 0, d: Math.round(v.duration || 0) });
      }, 4000);
      v.src = url;
    });
  }

  /* 从视频里抽一帧当封面（Telegram 有了这个才会显示画面） */
  function videoPoster(file, at) {
    return new Promise(function (resolve) {
      var url = URL.createObjectURL(file);
      var v = document.createElement('video');
      var done = false;
      var finish = function (b) {
        if (done) return;
        done = true;
        try { URL.revokeObjectURL(url); } catch (e) {}
        resolve(b);
      };
      var grab = function () {
        try {
          var w = v.videoWidth || 640;
          var h = v.videoHeight || 360;
          var scale = Math.min(1, 320 / Math.max(w, h));
          var c = document.createElement('canvas');
          c.width = Math.round(w * scale);
          c.height = Math.round(h * scale);
          c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
          c.toBlob(function (b) {
            if (!b || b.size <= 190 * 1024) return finish(b);
            c.toBlob(function (smaller) { finish(smaller && smaller.size < 200 * 1024 ? smaller : null); }, 'image/jpeg', 0.45);
          }, 'image/jpeg', 0.72);
        } catch (e) {
          finish(null);
        }
      };
      v.muted = true;
      v.playsInline = true;
      v.preload = 'auto';
      v.onloadedmetadata = function () {
        var t = Math.min(at || 2, Math.max(0.2, (v.duration || 4) * 0.1));
        v.currentTime = t;
      };
      v.onseeked = grab;
      v.onerror = function () { finish(null); };
      setTimeout(function () { finish(null); }, 8000);
      v.src = url;
    });
  }

  /* 浏览器端视频压缩；音轨经 AudioContext 静音输出到录制流，支持时优先输出 MP4 */
  async function compressVideo(file, targetH, onProgress, requireMp4) {
    var mp4Types = [
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      'video/mp4;codecs=avc1.42E01E',
      'video/mp4'
    ];
    var mp4Mime = typeof MediaRecorder !== 'undefined'
      ? mp4Types.filter(function (type) { return MediaRecorder.isTypeSupported(type); })[0]
      : '';
    if (requireMp4 && !mp4Mime) {
      if (/^video\/mp4(?:;|$)/.test(file.type || '')) {
        onProgress && onProgress(-1);
        return file;
      }
      throw new Error('Telegram 频道原生播放需要 MP4；当前浏览器无法转码，请选择 MP4 原片或改存 R2');
    }
    if (!('captureStream' in HTMLMediaElement.prototype) || typeof MediaRecorder === 'undefined') throw new Error('当前浏览器不支持视频压缩，请选「原片上传」');
    var AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) throw new Error('当前浏览器无法静音压缩并保留音轨，请选「原片上传」');

    var audioContext = new AudioContextClass();
    var url = '';
    var v = document.createElement('video');
    var audioSource = null;
    var audioDestination = null;
    var stream = null;
    var rec = null;
    var stopped = null;
    var raf = 0;
    try {
      await audioContext.resume();
      url = URL.createObjectURL(file);
      v.playsInline = true;
      v.src = url;
      await new Promise(function (res, rej) {
        v.onloadedmetadata = res;
        v.onerror = function () { rej(new Error('视频解码失败')); };
      });

      audioSource = audioContext.createMediaElementSource(v);
      audioDestination = audioContext.createMediaStreamDestination();
      audioSource.connect(audioDestination);

      var scale = Math.min(1, targetH / (v.videoHeight || targetH));
      var w = Math.round((v.videoWidth || 640) * scale);
      var h = Math.round((v.videoHeight || 360) * scale);
      w -= w % 2;
      h -= h % 2;

      var canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      var ctx = canvas.getContext('2d');

      stream = canvas.captureStream(30);
      audioDestination.stream.getAudioTracks().forEach(function (t) { stream.addTrack(t); });
      // 不连接 audioContext.destination，因此不会从扬声器播放，但录制流仍包含音轨。
      v.muted = false;

      var types = (mp4Mime ? [mp4Mime] : []).concat([
        'video/webm;codecs=vp9',
        'video/webm;codecs=vp8',
        'video/webm'
      ]);
      var mime = types.filter(function (type) { return MediaRecorder.isTypeSupported(type); })[0];
      if (!mime) throw new Error('当前浏览器不支持视频压缩，请选「原片上传」');
      var baseMime = mime.split(';')[0];
      var ext = baseMime === 'video/mp4' ? '.mp4' : '.webm';
      var bitrate = Math.min(4_000_000, Math.round(w * h * 30 * 0.12));
      rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: bitrate, audioBitsPerSecond: 128000 });
      var chunks = [];
      rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };

      stopped = new Promise(function (res) { rec.onstop = res; });
      rec.start(1000);

      var draw = function () {
        if (v.paused || v.ended) return;
        ctx.drawImage(v, 0, 0, w, h);
        if (onProgress && v.duration) onProgress(Math.min(1, v.currentTime / v.duration));
        raf = requestAnimationFrame(draw);
      };

      await v.play();
      draw();
      await new Promise(function (res) {
        v.onended = function () {
          cancelAnimationFrame(raf);
          setTimeout(res, 300);
        };
      });
      rec.stop();
      await stopped;

      var out = new Blob(chunks, { type: mime });
      return new File([out], (file.name || 'video').replace(/\.[^.]+$/, '') + ext, { type: baseMime });
    } finally {
      cancelAnimationFrame(raf);
      if (rec && rec.state !== 'inactive') {
        var stopWait = stopped || new Promise(function (res) { rec.addEventListener('stop', res, { once: true }); });
        try { rec.stop(); } catch (e) {}
        try { await stopWait; } catch (e) {}
      }
      [stream, audioDestination && audioDestination.stream].forEach(function (mediaStream) {
        if (mediaStream) mediaStream.getTracks().forEach(function (track) { track.stop(); });
      });
      if (audioSource) {
        try { audioSource.disconnect(); } catch (e) {}
      }
      if (audioContext.state !== 'closed') {
        try { await audioContext.close(); } catch (e) {}
      }
      if (url) {
        try { URL.revokeObjectURL(url); } catch (e) {}
      }
    }
  }

  async function uploadBlob(file, albumId, onState, opts) {
    opts = opts || {};
    var fd = new FormData();
    fd.append('albumId', String(albumId));
    var isVideo = /^video\//.test(file.type || '');

    if (isVideo) {
      var src = file;
      if (opts.videoHeight) {
        onState && onState('压缩中 0%');
        src = await compressVideo(file, opts.videoHeight, function (p) {
          onState && onState(p < 0 ? '浏览器不支持 MP4 编码，直接使用原片' : '压缩中 ' + Math.round(p * 100) + '%');
        }, opts.store !== 'r2');
      }
      if (opts.store !== 'r2' && !/^video\/mp4(?:;|$)/.test(src.type || '')) {
        throw new Error('Telegram 频道原生播放需要 MP4；请上传 MP4 视频或改选存到 R2');
      }
      onState && onState('读取时长…');
      var meta = await videoMeta(src);
      var poster = await videoPoster(src, 2);
      fd.append('original', src, src.name || 'video.mp4');
      if (poster) fd.append('poster', poster, 'poster.jpg');
      fd.append('title', opts.title || stripExt(file.name));
      fd.append('w', String(meta.w || 0));
      fd.append('h', String(meta.h || 0));
      fd.append('duration', String(meta.d || 0));
      if (opts.store === 'r2') fd.append('store', 'r2');
      if (opts.tags) fd.append('tags', opts.tags);
    } else {
      onState && onState('处理中…');
      var opt = procOptions();
      var proc = await processImage(file, opt);
      fd.append('original', file, file.name || 'photo.jpg');
      if (!proc.raw) fd.append('display', proc.blob, 'display.' + extFor(proc.mime));
      fd.append('w', String(proc.w));
      fd.append('h', String(proc.h));
      var sig = await imageSig(file);
      if (sig) fd.append('sig', sig);
      if (opts.title) fd.append('title', opts.title);
      if (opts.store === 'tg') fd.append('store', 'tg');
      if (opts.tags) fd.append('tags', opts.tags);
      if (proc.w && proc.h) fd.append('orientation', proc.h > proc.w ? 'mobile' : 'desktop');
    }
    if (opts.toTelegram) fd.append('toTelegram', '1');

    onState && onState('上传中…');
    var res = await fetch('/api/admin/upload', { method: 'POST', body: fd, credentials: 'same-origin' });
    if (res.status === 401) { location.href = '/admin/login'; throw new Error('unauthorized'); }
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error(data.error || '上传失败');
    return data;
  }

  /* ---------------------------------- 路由 --------------------------------- */

  var TABS = ['dash', 'albums', 'photos', 'upload', 'scrape', 'orders', 'pay', 'telegram', 'backup', 'settings'];

  function currentTab() {
    var h = (location.hash || '').replace(/^#\/?/, '');
    return TABS.indexOf(h) > -1 ? h : 'dash';
  }

  function markNav() {
    var tab = currentTab();
    document.querySelectorAll('.side-nav a').forEach(function (a) {
      a.classList.toggle('on', a.getAttribute('data-tab') === tab);
    });
  }

  async function boot() {
    try {
      var [s, albums] = await Promise.all([api('/api/admin/settings'), api('/api/admin/albums')]);
      state.settings = s;
      state.albums = albums.items || [];
      await route();
    } catch (e) {
      view.innerHTML = '<p class="loading">加载失败：' + esc(e.message) + '</p>';
    }
  }

  async function route() {
    state.tab = currentTab();
    markNav();
    var tab = state.tab;
    try {
      if (tab === 'dash') await renderDash();
      else if (tab === 'albums') await renderAlbums();
      else if (tab === 'photos') await renderPhotos();
      else if (tab === 'upload') await renderUpload();
      else if (tab === 'scrape') await renderScrape();
      else if (tab === 'orders') await renderOrders();
      else if (tab === 'pay') await renderPay();
      else if (tab === 'telegram') await renderTelegram();
      else if (tab === 'backup') await renderBackup();
      else if (tab === 'settings') await renderSettings();
    } catch (e) {
      view.innerHTML = '<p class="loading">出错了：' + esc(e.message) + '</p>';
    }
  }

  window.addEventListener('hashchange', route);

  async function reloadAlbums() {
    var d = await api('/api/admin/albums');
    state.albums = d.items || [];
    return state.albums;
  }

  function albumOptions(selected, includeAll) {
    var out = includeAll ? '<option value="0">全部类目</option>' : '';
    state.albums.forEach(function (a) {
      out += '<option value="' + a.id + '"' + (Number(selected) === a.id ? ' selected' : '') + '>' + esc(a.title) + '</option>';
    });
    return out;
  }

  /* ---------------------------------- 概览 --------------------------------- */

  async function renderDash() {
    var d = await api('/api/admin/stats');
    view.innerHTML =
      '<h2 class="pg">概览</h2><p class="pg-sub">' + esc(state.settings.siteName) + ' 的运行情况</p>' +
      '<div class="stat-grid">' +
      '<div class="stat"><b>' + fmtViews(d.views) + '</b><span>总浏览量</span></div>' +
      '<div class="stat"><b>' + d.todayViews + '</b><span>今日浏览</span></div>' +
      '<div class="stat"><b>' + d.albums + '</b><span>壁纸类目</span></div>' +
      '<div class="stat"><b>' + d.images + '</b><span>壁纸总数</span></div>' +
      '<div class="stat"><b>' + d.videos + '</b><span>视频总数</span></div>' +
      '<div class="stat"><b>' + d.pendingOrders + '</b><span>待支付订单</span></div>' +
      '</div>' +
      '<div class="card"><h3>快速开始</h3><ul class="bullets">' +
      '<li>先到「壁纸分类」建两个类目（手机壁纸 / 电脑壁纸），再到「批量上传」拖入壁纸，前台首页立刻就能看到。</li>' +
      '<li>壁纸方向按图片宽高自动判断（竖图进手机类目、横图进电脑类目），也可以在「壁纸管理」里手动改。</li>' +
      '<li>水印、压缩、防复制都在「站点设置」里，随时开或关；改完可在「壁纸管理」里一键重做展示图。</li>' +
      '<li>「图片 / 视频采集」填网页地址即可解析可访问的媒体直链；视频可导入 Telegram 或 R2。</li>' +
      '<li>Telegram：把机器人拉进频道并给管理员权限，然后在「Telegram」里点注册 webhook，往频道发图即自动入库。</li>' +
      '</ul></div>';
  }

  /* -------------------------------- 壁纸分类 -------------------------------- */

  function catLabel(v) { return v === 'desktop' ? '电脑壁纸' : '手机壁纸'; }

  async function renderAlbums() {
    await reloadAlbums();
    var editing = state.editingAlbum ? state.albums.filter(function (a) { return a.id === state.editingAlbum; })[0] : null;

    var rows = state.albums.map(function (a) {
      var cat = a.category === 'desktop' ? 'desktop' : 'mobile';
      var cover = a.cover_id
        ? '<img src="/i/' + a.cover_id + '/a' + a.id + '" style="' + (cat === 'desktop' ? 'width:64px;height:36px;' : 'width:28px;height:50px;') + 'object-fit:cover;border-radius:3px" alt="">'
        : '<span class="muted">—</span>';
      return '<tr data-id="' + a.id + '">' +
        '<td>' + cover + '</td>' +
        '<td><b>' + esc(a.title) + '</b>' + (a.visible ? '' : ' <span class="tag off">隐藏</span>') +
        '<div class="muted" style="font-size:11px;max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(a.description || '（无描述）') + '</div></td>' +
        '<td><span class="tag ' + (cat === 'desktop' ? 'on' : 'off') + '">' + catLabel(cat) + '</span></td>' +
        '<td class="num">' + a.photo_count + '</td>' +
        '<td class="num">' + fmtViews(a.views) + '</td>' +
        '<td class="num">' + (a.price ? money(a.price) : '<span class="muted">免费</span>') + '</td>' +
        '<td><span class="tag ' + (a.visible ? 'on' : 'off') + '">' + (a.visible ? '显示' : '隐藏') + '</span></td>' +
        '<td class="num muted">' + a.sort + '</td>' +
        '<td><a class="btn sm" href="#/photos" data-act="goto-photos" data-id="' + a.id + '">壁纸</a> ' +
        '<button class="btn sm" data-act="edit-album" data-id="' + a.id + '">编辑</button> ' +
        '<a class="btn sm" href="/a/' + encodeURIComponent(a.slug) + '" target="_blank" rel="noreferrer">预览</a> ' +
        '<button class="btn sm danger" data-act="del-album" data-id="' + a.id + '">删除</button></td></tr>';
    }).join('');

    var formTitle = editing ? ('编辑《' + esc(editing.title) + '》') : '新建壁纸类目';
    var form =
      '<div class="card"><h3>' + formTitle + '</h3><div class="row">' +
      '<label class="field" style="flex:2"><span>标题（壁纸名会用它做前缀：手机壁纸 → 手机壁纸01）</span>' +
      '<input type="text" id="ab-title" value="' + esc(editing ? editing.title : '') + '" placeholder="例如：手机壁纸"></label>' +
      '<label class="field"><span>别名（可留空自动生成）</span><input type="text" id="ab-slug" value="' + esc(editing ? editing.slug : '') + '" placeholder="mobile"></label>' +
      '</div>' +
      '<label class="field"><span>描述（打开类目时显示在标题下面）</span>' +
      '<textarea id="ab-desc" placeholder="这个类目的简介，例如：星空、二次元、风景。">' + esc(editing ? editing.description : '') + '</textarea></label>' +
      '<label class="field"><span>类目标签（逗号或空格分隔，前台搜索可命中整个类目）</span>' +
      '<input type="text" id="ab-tags" value="' + esc(editing ? (editing.tags || '') : '') + '" placeholder="例如：风景, 星空, 二次元"></label>' +
      '<div class="row">' +
      '<label class="field" style="max-width:150px"><span>价格（元，0 = 免费）</span><input type="number" id="ab-price" step="0.01" min="0" value="' + (editing ? (editing.price / 100).toFixed(2) : '0') + '"></label>' +
      '<label class="field" style="max-width:130px"><span>排序（越小越前）</span><input type="number" id="ab-sort" value="' + (editing ? editing.sort : 0) + '"></label>' +
      '<div class="row" style="margin-bottom:4px">' +
      '<label class="field" style="max-width:210px"><span>类目方向（决定首页归到手机还是电脑）</span><select id="ab-category">' +
      '<option value="mobile"' + ((editing ? editing.category : 'mobile') === 'mobile' ? ' selected' : '') + '>手机壁纸（竖屏）</option>' +
      '<option value="desktop"' + (editing && editing.category === 'desktop' ? ' selected' : '') + '>电脑壁纸（横屏）</option>' +
      '</select></label>' +
      '<label class="check" style="margin-bottom:14px"><input type="checkbox" id="ab-visible"' + (!editing || editing.visible ? ' checked' : '') + '> 首页显示</label>' +
      '</div>' +
      '<button class="btn primary" data-act="' + (editing ? 'save-album' : 'add-album') + '">' + (editing ? '保存修改' : '创建类目') + '</button>' +
      (editing ? ' <button class="btn" data-act="cancel-album">取消</button>' : '') +
      '</div>' +
      '<p class="muted">首页固定为「手机壁纸」「电脑壁纸」两个类目，类目方向决定归到哪一边。价格大于 0 就是付费类目。</p>' +
      '</div>';

    view.innerHTML =
      '<h2 class="pg">壁纸分类</h2><p class="pg-sub">首页按「手机壁纸 / 电脑壁纸」两大类目展示，点进去是该类目下的全部壁纸</p>' +
      form +
      '<div class="card"><h3>全部类目（' + state.albums.length + '）</h3>' +
      '<table><thead><tr><th>封面</th><th>标题 / 描述</th><th>类目</th><th>壁纸</th><th>浏览</th><th>价格</th><th>状态</th><th>排序</th><th>操作</th></tr></thead>' +
      '<tbody>' + (rows || '<tr><td colspan="9" class="muted">还没有类目</td></tr>') + '</tbody></table></div>';
  }

  /* -------------------------------- 照片管理 -------------------------------- */

  async function renderPhotos() {
    var albums = await reloadAlbums();
    if (!state.photoAlbum && albums.length) state.photoAlbum = albums[0].id;
    var d = await api('/api/admin/photos?albumId=' + state.photoAlbum + '&page=' + state.photoPage + '&limit=48');
    state.photoItems = d.items || [];
    state.photoTotal = d.total || 0;

    var albumTitle = (albums.filter(function (a) { return a.id === state.photoAlbum; })[0] || {}).title || '';
    var cells = state.photoItems.map(function (p) {
      var sel = state.selected.has(p.id);
      var nm = p.title || (albumTitle ? albumTitle + String(p.seq || 0).padStart(2, '0') : '#' + p.id);
      return '<div class="photo-cell' + (sel ? ' sel' : '') + (p.visible ? '' : ' hidden-photo') + '" data-act="pick" data-id="' + p.id + '" title="' + esc(nm) + '">' +
        '<span class="thumb">' + (p.media === 'video'
          ? '<video src="/i/' + p.id + '/t' + p.id + '" poster="/p/' + p.id + '/' + p.created_at + '" preload="metadata" muted playsinline style="width:100%;height:100%;object-fit:cover"></video>'
          : '<img src="/i/' + p.id + '/t' + p.id + '" loading="lazy" alt="' + esc(nm) + '">') + '</span>' +
        '<span class="pick"></span>' +
        '<span class="meta"><span>' + esc(nm) + '</span><span>' + (p.tags ? esc(p.tags) : ((p.media === 'video' ? '▶ ' : '') + (p.ext_url ? '外链' : fmtSize(p.size)))) + '</span></span>' +
        '</div>';
    }).join('');

    var pages = Math.max(1, Math.ceil(state.photoTotal / 48));

    view.innerHTML =
      '<h2 class="pg">壁纸管理</h2><p class="pg-sub">共 ' + state.photoTotal + ' 张 · 点缩略图多选，再批量操作</p>' +
      '<div class="toolbar">' +
      '<select id="photo-album" style="width:200px">' + albumOptions(state.photoAlbum, true) + '</select>' +
      '<button class="btn sm" data-act="pick-all">全选本页</button>' +
      '<button class="btn sm" data-act="pick-none">清空选择</button>' +
      '<span class="spacer"></span>' +
      '<span class="muted" id="sel-count">已选 ' + state.selected.size + ' 张</span>' +
      '<button class="btn sm" data-act="set-cover">设为封面</button>' +
      '<button class="btn sm" data-act="toggle-visible">显示/隐藏</button>' +
      '<button class="btn sm" data-act="reprocess">重做水印/压缩</button>' +
      '<button class="btn sm" data-act="offline-links">外链转存 R2</button>' +
      '<button class="btn sm" data-act="set-title">改名</button>' +
      '<button class="btn sm" data-act="set-orientation">改方向</button>' +
      '<button class="btn sm" data-act="set-tags">改标签</button>' +
      '<button class="btn sm" data-act="tg-send">发送到频道</button>' +
      '<button class="btn sm danger" data-act="del-photos">删除选中</button>' +
      '</div>' +
      (state.photoItems.length
        ? '<div class="photo-grid">' + cells + '</div>'
        : '<div class="card muted">这个类目还没有壁纸，去「批量上传」加一些吧。</div>') +
      '<div class="toolbar" style="margin-top:18px">' +
      '<button class="btn sm" data-act="prev-page"' + (state.photoPage <= 1 ? ' disabled' : '') + '>上一页</button>' +
      '<span class="muted">第 ' + state.photoPage + ' / ' + pages + ' 页</span>' +
      '<button class="btn sm" data-act="next-page"' + (state.photoPage >= pages ? ' disabled' : '') + '>下一页</button>' +
      '</div>';
  }

  function updateSelCount() {
    var el = document.getElementById('sel-count');
    if (el) el.textContent = '已选 ' + state.selected.size + ' 张';
  }

  /* --------------------------------- 上传 --------------------------------- */

  async function renderUpload() {
    var albums = await reloadAlbums();
    if (!albums.length) {
      view.innerHTML = '<h2 class="pg">批量上传</h2><div class="card">请先到「壁纸分类」新建一个类目（手机壁纸 / 电脑壁纸）。</div>';
      return;
    }
    var sel = state.photoAlbum || albums[0].id;
    var s = state.settings;

    view.innerHTML =
      '<h2 class="pg">上传壁纸</h2><p class="pg-sub">静态壁纸（jpg / png / webp / avif）和动态壁纸（mp4 / webm / mov）都可以上传</p>' +
      '<div class="card"><div class="row" style="margin-bottom:14px">' +
      '<label class="field" style="max-width:240px"><span>上传到类目</span><select id="up-album">' + albumOptions(sel, false) + '</select></label>' +
      '<label class="field" style="max-width:240px"><span>按壁纸方向自动归类</span><select id="up-auto">' +
      '<option value="1" selected>是：竖屏存手机类目、横屏存电脑类目</option>' +
      '<option value="0">否：全部存到上面选的类目</option>' +
      '</select></label>' +
      '<label class="check"><input type="checkbox" id="up-compress"' + (s.compress.enabled ? ' checked' : '') + '> 图片压缩（' + esc(s.compress.format) + ' / q' + s.compress.quality + '）</label>' +
      '<label class="check"><input type="checkbox" id="up-watermark"' + (s.watermark.enabled ? ' checked' : '') + '> 图片水印「' + esc(s.watermark.text) + '」</label>' +
      '</div>' +
      '<div class="row" style="margin-bottom:12px">' +
      '<label class="field" style="max-width:420px"><span>标签（可选，逗号或空格分隔，这批壁纸都会带上，前台可按标签搜索）</span>' +
      '<input type="text" id="up-tags" placeholder="例如：星空, 二次元, 4K, 风景"></label>' +
      '</div>' +
      '<div class="row" style="margin-bottom:12px">' +
      '<label class="field" style="max-width:300px"><span>动态壁纸压缩</span><select id="up-video-h">' +
      '<option value="0" selected>原片上传（最清晰，推荐）</option>' +
      '<option value="1080">压到 1080p</option>' +
      '<option value="720">压到 720p</option>' +
      '</select></label>' +
      '<label class="check"><input type="checkbox" id="up-tg-backup"' + (s.tg.backupOnUpload && s.tg.token ? ' checked' : '') + '> 上传后同时备份到 Telegram 频道（可选）</label>' +
      '</div>' +
      '<div class="drop" id="dropzone"><b>把壁纸拖到这里，或点击选择文件</b><br>静态图 jpg / png / webp / avif ≤ 25MB；动态壁纸 mp4 / webm / mov ≤ 100MB</div>' +
      '<input type="file" id="file-input" accept="image/*,video/mp4,video/webm,video/quicktime,video/x-m4v" multiple hidden>' +
      '<div class="queue" id="queue"></div>' +
      '<p class="bullets" style="margin-top:14px">' +
      '<li>静态壁纸按内容哈希去重，重复的会标「重复」跳过；动态壁纸按原文件哈希去重。</li>' +
      '<li>竖屏（高 > 宽）自动进「手机壁纸」，横屏自动进「电脑壁纸」；类目不存在时会自动创建。</li>' +
      '<li>动态壁纸直接存 R2（网站用视频播放，支持拖动进度、静音/有声），上传时自动截一帧做封面。</li>' +
      '<li>动态壁纸不加水印、不做压缩（除非你在上面选了压缩）；想保原画质就保持「原片上传」。</li>' +
      '<li>动态壁纸超过 100MB 会被拒绝，可用剪辑软件压小一点再传。</li></p>' +
      '</div>';

    var dz = document.getElementById('dropzone');
    var input = document.getElementById('file-input');
    dz.addEventListener('click', function () { input.click(); });
    input.addEventListener('change', function () {
      if (input.files && input.files.length) handleFiles(Array.prototype.slice.call(input.files));
      input.value = '';
    });
    ['dragenter', 'dragover'].forEach(function (ev) {
      dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.add('hot'); });
    });
    ['dragleave', 'drop'].forEach(function (ev) {
      dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.remove('hot'); });
    });
    dz.addEventListener('drop', function (e) {
      var files = Array.prototype.slice.call(e.dataTransfer.files).filter(function (f) {
        return /^image\//.test(f.type) || /^video\//.test(f.type);
      });
      if (files.length) handleFiles(files);
    });
  }

  /** 保证「手机壁纸」「电脑壁纸」两类存在，返回 { mobile, desktop } 的 id */
  async function ensureCategories() {
    var want = { mobile: '手机壁纸', desktop: '电脑壁纸' };
    var out = {};
    for (var key in want) {
      var found = state.albums.filter(function (a) { return a.category === key; })[0]
        || state.albums.filter(function (a) { return a.title === want[key]; })[0];
      if (found) {
        out[key] = found.id;
        continue;
      }
      var r = await api('/api/admin/albums', {
        method: 'POST',
        body: { title: want[key], slug: key, category: key, description: key === 'mobile' ? '竖屏手机壁纸' : '横屏电脑壁纸' }
      });
      state.albums.push({ id: r.id, title: want[key], slug: r.slug, category: key, visible: 1, price: 0, photo_count: 0, sort: 0, views: 0 });
      out[key] = r.id;
    }
    return out;
  }

  async function handleFiles(files) {
    var albumId = Number(document.getElementById('up-album').value);
    var storeEl = document.getElementById('up-store');
    var storeMode = storeEl ? storeEl.value : 'auto';
    var autoEl = document.getElementById('up-auto');
    var autoRoute = !autoEl || autoEl.value === '1';
    var cats = null;
    if (autoRoute) {
      toast('准备类目…');
      cats = await ensureCategories();
      await reloadAlbums();
    }
    var overlay = state.settings;
    var savedCompress = overlay.compress.enabled;
    var savedWm = overlay.watermark.enabled;
    overlay.compress.enabled = document.getElementById('up-compress').checked;
    overlay.watermark.enabled = document.getElementById('up-watermark').checked;
    var vhEl = document.getElementById('up-video-h');
    var videoHeight = vhEl ? Number(vhEl.value) || 0 : 0;
    var tgBackupEl = document.getElementById('up-tg-backup');
    var tgBackup = !!(tgBackupEl && tgBackupEl.checked);
    var upTagsEl = document.getElementById('up-tags');
    var upTags = upTagsEl ? upTagsEl.value.trim() : '';

    var queue = document.getElementById('queue');
    var list = files.map(function (f) {
      var el = document.createElement('div');
      el.className = 'qitem';
      el.innerHTML = '<span class="qname">' + esc(f.name) + '</span><span class="qbar"><i></i></span><span class="qstate">等待</span>';
      queue.appendChild(el);
      return { file: f, el: el, bar: el.querySelector('i'), stateEl: el.querySelector('.qstate') };
    });

    var ok = 0, dup = 0, fail = 0;
    var ids = [];
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      item.bar.style.width = '15%';
      try {
        var isVid = /^video\//.test(item.file.type || '');
        var targetAlbum = albumId;
        if (autoRoute && cats) {
          var dims = isVid ? await videoMeta(item.file) : await imageSizeOf(item.file);
          targetAlbum = dims && dims.w > dims.h ? cats.desktop : cats.mobile;
        }
        var r = await uploadBlob(
          item.file,
          targetAlbum,
          function (t) { item.stateEl.textContent = t; },
          { videoHeight: isVid ? videoHeight : 0, toTelegram: tgBackup, tags: upTags }
        );
        if (r.skipped) {
          dup++;
          item.bar.style.width = '100%';
          item.el.classList.add('ok');
          item.stateEl.textContent = '重复跳过';
        } else {
          ok++;
          if (r.id) ids.push(r.id);
          item.bar.style.width = '100%';
          item.el.classList.add('ok');
          item.stateEl.textContent = '完成';
        }
      } catch (e) {
        fail++;
        item.el.classList.add('err');
        item.stateEl.textContent = '失败';
        item.bar.style.width = '100%';
      }
    }

    overlay.compress.enabled = savedCompress;
    overlay.watermark.enabled = savedWm;

    // 这一批上传完后，按分类合成一个频道相册发出去（不再是每张散开）
    if (ids.length && state.settings.tg.backupOnUpload && state.settings.tg.token && state.settings.tg.chatId) {
      toast('正在发送到频道…');
      try {
        var sd = await api('/api/admin/photos/tg-send', { method: 'POST', body: { ids: ids, albumId: albumId } });
        if (sd.sent) toast('上传完成：成功 ' + ok + '，已发频道 ' + sd.sent + (dup ? '，重复 ' + dup : '') + (fail ? '，失败 ' + fail : ''));
        else toast('上传完成：成功 ' + ok + '，重复 ' + dup + (fail ? '，失败 ' + fail : '') + '（频道发送失败）');
        state.photoAlbum = albumId;
        state.photoPage = 1;
        return;
      } catch (e) { /* 频道发送失败不影响上传结果 */ }
    }

    toast('上传完成：成功 ' + ok + ' 张，重复 ' + dup + (fail ? '，失败 ' + fail : ''));
    state.photoAlbum = albumId;
    state.photoPage = 1;
  }

  /* --------------------------------- 采集 --------------------------------- */

  async function renderScrape() {
    var albums = await reloadAlbums();
    var tgOk = !!(state.settings.tg.enabled && state.settings.tg.token && state.settings.tg.chatId);
    var sel = state.photoAlbum || (albums[0] && albums[0].id) || 0;
    view.innerHTML =
      '<h2 class="pg">图片 / 视频采集</h2><p class="pg-sub">粘贴图集或视频网页地址，解析其中可直接访问的图片及视频链接，再批量入库</p>' +
      '<div class="card"><div class="row">' +
      '<label class="field" style="flex:2"><span>页面地址</span><input type="url" id="scrape-url" placeholder="https://example.com/gallery/123"></label>' +
      '<label class="field" style="max-width:220px"><span>存入类目</span><select id="scrape-album">' + albumOptions(sel, false) + '</select></label>' +
      '<button class="btn primary" data-act="scrape-parse">解析媒体</button>' +
      '</div>' +
      '<div class="toolbar" style="margin-top:6px">' +
      '<label class="check"><input type="radio" name="scrape-mode" value="tg"' + (tgOk ? ' checked' : '') + '> 默认频道群组（视频超过 20MB 同存 R2）</label>' +
      '<label class="check"><input type="radio" name="scrape-mode" value="r2"' + (tgOk ? '' : ' checked') + '> 存到 R2</label>' +
      '<label class="check"><input type="radio" name="scrape-mode" value="link"> 仅存外链（仅图片）</label>' +
      '<label class="field" style="max-width:170px;margin:0 0 0 6px"><span>裁掉图片边缘 %</span>' +
      '<input type="number" id="scrape-crop" min="0" max="30" step="0.5" value="0"></label>' +
      '</div>' +
      '<p class="muted">支持网页中的 MP4、WebM、MOV、M4V 直链；视频最大 50MB。频道原生播放需要 MP4，超过 20MB 会额外缓存到 R2 供网站播放。' +
      (tgOk ? '' : ' 尚未配置 Telegram，视频请选择存到 R2。') + '</p>' +
      '</div>' +
      '<div class="card"><h3 id="scrape-head">解析结果</h3><div id="scrape-result" class="muted">还没有解析。</div></div>';
  }

  async function doScrape() {
    var url = (document.getElementById('scrape-url') || {}).value || '';
    var box = document.getElementById('scrape-result');
    if (!url) { toast('请填写页面地址', true); return; }
    box.innerHTML = '<p class="loading">解析中…</p>';
    try {
      var d = await api('/api/admin/scrape', { method: 'POST', body: { url: url } });
      var images = (d.images || []).map(function (x) {
        return { url: x.url, width: x.width, height: x.height, media: 'image', sel: true };
      });
      var videos = (d.videos || []).map(function (x) {
        return { url: x.url, mime: x.mime, media: 'video', sel: true };
      });
      state.scrape = images.concat(videos);
      renderScrapeList();
    } catch (e) {
      box.innerHTML = '<p class="loading">' + esc(e.message) + '</p>';
    }
  }

  function renderScrapeList() {
    var box = document.getElementById('scrape-result');
    var head = document.getElementById('scrape-head');
    if (!state.scrape.length) {
      box.innerHTML = '<p class="muted">没有找到可采集的图片或视频直链。部分网站使用加密流或需要登录，无法直接采集。</p>';
      return;
    }
    var videoCount = state.scrape.filter(function (x) { return x.media === 'video'; }).length;
    var imageCount = state.scrape.length - videoCount;
    head.textContent = '解析结果（图片 ' + imageCount + ' · 视频 ' + videoCount + '）';
    var cells = state.scrape.map(function (item, i) {
      var name = (item.url.split('/').pop() || (item.media === 'video' ? '视频' : '图片')).split(/[?#]/)[0];
      try { name = decodeURIComponent(name); } catch (e) {}
      return '<div class="photo-cell' + (item.sel ? ' sel' : '') + '" data-act="scrape-pick" data-idx="' + i + '" title="' + esc(name) + '">' +
        (item.media === 'video'
          ? '<span class="thumb" style="display:grid;place-items:center;background:#171719;color:#fff;font-size:12px">▶ 视频</span>'
          : '<span class="thumb"><img src="' + esc(item.url) + '" loading="lazy" referrerpolicy="no-referrer" alt=""></span>') +
        '<span class="pick"></span><span class="meta"><span>' + esc(name) + '</span><span>' + (item.media === 'video' ? '视频' : '图片') + '</span></span></div>';
    }).join('');
    box.innerHTML =
      '<div class="toolbar"><button class="btn sm" data-act="scrape-all">全选</button>' +
      '<button class="btn sm" data-act="scrape-none">清空</button>' +
      '<button class="btn primary sm" data-act="scrape-import">导入选中</button>' +
      '<span class="spacer"></span><span class="muted" id="scrape-count">已选 ' + state.scrape.filter(function (x) { return x.sel; }).length + ' / ' + state.scrape.length + '</span></div>' +
      '<div class="photo-grid">' + cells + '</div>' +
      '<div class="queue" id="scrape-queue"></div>';
  }

  async function doScrapeImport() {
    var sel = state.scrape.filter(function (x) { return x.sel; });
    if (!sel.length) { toast('请先选择图片或视频', true); return; }
    var albumId = Number(document.getElementById('scrape-album').value);
    var mode = (document.querySelector('input[name="scrape-mode"]:checked') || {}).value || 'r2';
    var queue = document.getElementById('scrape-queue');
    if (mode === 'link' && sel.some(function (x) { return x.media === 'video'; })) {
      toast('视频不能使用外链模式，请选择频道群组或 R2', true);
      return;
    }

    var tgSent = 0, tgDup = 0, tgFailed = 0;
    if (mode === 'tg') {
      var imageItems = sel.filter(function (x) { return x.media !== 'video'; });
      sel = sel.filter(function (x) { return x.media === 'video'; });
      if (imageItems.length) {
        var imageRow = document.createElement('div');
        imageRow.className = 'qitem';
        imageRow.innerHTML = '<span class="qname">发送 ' + imageItems.length + ' 张图片到频道…</span><span class="qbar"><i></i></span><span class="qstate">处理中</span>';
        queue.appendChild(imageRow);
        try {
          var imageResult = await api('/api/admin/tg/send-urls', {
            method: 'POST',
            body: { albumId: albumId, urls: imageItems.map(function (x) { return x.url; }) }
          });
          tgSent = imageResult.sent || 0;
          tgDup = imageResult.duplicated || 0;
          tgFailed = imageResult.failed || 0;
          imageRow.classList.add(tgFailed ? 'err' : 'ok');
          imageRow.querySelector('.qbar i').style.width = '100%';
          imageRow.querySelector('.qstate').textContent = tgFailed ? '部分失败' : '完成';
        } catch (e) {
          tgFailed = imageItems.length;
          imageRow.classList.add('err');
          imageRow.querySelector('.qbar i').style.width = '100%';
          imageRow.querySelector('.qstate').textContent = '失败';
        }
      }
      if (!sel.length) {
        toast('图片已发送 ' + tgSent + ' 张，重复 ' + tgDup + (tgFailed ? '，失败 ' + tgFailed : ''));
        return;
      }
    }

    if (mode === 'link') {
      queue.innerHTML = '';
      var items = [];
      for (var i = 0; i < sel.length; i++) {
        var el = document.createElement('div');
        el.className = 'qitem';
        el.innerHTML = '<span class="qname">' + esc(sel[i].url.split('/').pop().slice(0, 24)) + '</span><span class="qbar"><i></i></span><span class="qstate">取尺寸</span>';
        queue.appendChild(el);
        var dims = { w: 0, h: 0 };
        try {
          var rr = await fetch('/api/admin/proxy?url=' + encodeURIComponent(sel[i].url), { credentials: 'same-origin' });
          if (!rr.ok) throw new Error('下载失败');
          var bb = await rr.blob();
          var bmp = await createImageBitmap(bb);
          dims = { w: bmp.width, h: bmp.height };
          el.classList.add('ok');
          el.querySelector('.qstate').textContent = dims.w + '×' + dims.h;
        } catch (e) {
          el.classList.add('err');
          el.querySelector('.qstate').textContent = '跳过尺寸';
        }
        el.querySelector('.qbar i').style.width = '100%';
        items.push({ url: sel[i].url, w: dims.w, h: dims.h });
      }
      var d = await api('/api/admin/photos/link', { method: 'POST', body: { albumId: albumId, items: items } });
      toast('已添加 ' + d.added + ' 张外链，跳过 ' + d.skipped);
      return;
    }

    queue.innerHTML = mode === 'tg' ? queue.innerHTML : '';
    var ok = 0, dup = 0, fail = 0;
    var newIds = [];
    for (var i = 0; i < sel.length; i++) {
      var item = sel[i];
      var url = item.url;
      var name = (url.split('/').pop() || (item.media === 'video' ? 'video' : 'photo')).split(/[?#]/)[0].slice(0, 60);
      try { name = decodeURIComponent(name); } catch (e) {}
      var el = document.createElement('div');
      el.className = 'qitem';
      el.innerHTML = '<span class="qname">' + esc(name) + '</span><span class="qbar"><i></i></span><span class="qstate">下载中</span>';
      queue.appendChild(el);
      var bar = el.querySelector('i');
      try {
        var res = await fetch('/api/admin/proxy?url=' + encodeURIComponent(url), { credentials: 'same-origin' });
        if (!res.ok) throw new Error(res.status === 413 ? '文件超过大小限制' : '下载失败');
        var blob = await res.blob();
        var file;
        if (item.media === 'video') {
          var mime = /^video\//i.test(blob.type || '') ? blob.type : item.mime || '';
          var path = url.split(/[?#]/)[0].toLowerCase();
          if (!/^video\//i.test(mime)) {
            mime = /\.mp4$/.test(path) ? 'video/mp4' : /\.webm$/.test(path) ? 'video/webm' : /\.mov$/.test(path) ? 'video/quicktime' : /\.m4v$/.test(path) ? 'video/x-m4v' : '';
          }
          if (!/^video\/(mp4|webm|quicktime|x-m4v)(;|$)/i.test(mime)) throw new Error('无法识别或不支持的视频格式');
          var ext = mime.indexOf('webm') > -1 ? '.webm' : mime.indexOf('quicktime') > -1 ? '.mov' : mime.indexOf('x-m4v') > -1 ? '.m4v' : '.mp4';
          if (!/\.(mp4|webm|mov|m4v)$/i.test(name)) name += ext;
          file = new File([blob], name, { type: mime });
        } else {
          if (!/^image\//.test(blob.type)) throw new Error('不是图片');
          if (!/\.(jpe?g|png|webp|gif|avif)$/i.test(name)) name += '.jpg';
          file = new File([blob], name, { type: blob.type });
        }
        var cropEl = document.getElementById('scrape-crop');
        state.cropPct = cropEl ? Number(cropEl.value) || 0 : 0;
        bar.style.width = '50%';
        var uploadOptions = item.media === 'video' ? { store: mode === 'r2' ? 'r2' : '', videoHeight: 0 } : {};
        var r = await uploadBlob(file, albumId, function (t) { el.querySelector('.qstate').textContent = t; }, uploadOptions);
        bar.style.width = '100%';
        el.classList.add('ok');
        if (r.skipped) { dup++; el.querySelector('.qstate').textContent = '重复跳过'; }
        else {
          ok++;
          if (r.id && item.media !== 'video') newIds.push(r.id);
          el.querySelector('.qstate').textContent = '完成';
        }
      } catch (e) {
        fail++;
        el.classList.add('err');
        el.querySelector('.qstate').textContent = '失败';
        bar.style.width = '100%';
      }
    }
    if (newIds.length && state.settings.tg.backupOnUpload && state.settings.tg.token && state.settings.tg.chatId) {
      try {
        var sd = await api('/api/admin/photos/tg-send', { method: 'POST', body: { ids: newIds, albumId: albumId } });
        if (sd.sent) {
          toast('导入完成：成功 ' + ok + '，已发频道 ' + sd.sent + (dup ? '，重复 ' + dup : '') + (fail ? '，失败 ' + fail : ''));
          return;
        }
      } catch (e) { /* ignore */ }
    }
    var summary = (mode === 'tg' ? '视频上传完成：成功 ' : '导入完成：成功 ') + ok;
    if (mode === 'tg' && (tgSent || tgDup || tgFailed)) summary += '，图片发频道 ' + tgSent + ' 张';
    if (dup || (mode === 'tg' && tgDup)) summary += '，重复 ' + (dup + (mode === 'tg' ? tgDup : 0));
    if (fail || (mode === 'tg' && tgFailed)) summary += '，失败 ' + (fail + (mode === 'tg' ? tgFailed : 0));
    toast(summary);
  }

  /* --------------------------------- 订单 --------------------------------- */

  async function renderOrders() {
    var d = await api('/api/admin/orders?status=' + encodeURIComponent(state.orderFilter));
    var rows = (d.items || []).map(function (o) {
      return '<tr>' +
        '<td class="mono">' + esc(o.out_trade_no) + '</td>' +
        '<td>' + esc(o.album_title || '-') + '</td>' +
        '<td>' + esc(o.channel) + '</td>' +
        '<td class="num">' + money(o.amount) + '</td>' +
        '<td><span class="tag ' + esc(o.status) + '">' + esc(o.status) + '</span></td>' +
        '<td class="muted">' + fmtTime(o.created_at) + '</td>' +
        '<td class="muted">' + (o.paid_at ? fmtTime(o.paid_at) : '-') + '</td>' +
        '<td class="mono muted">' + esc(o.ip || '-') + '</td>' +
        '<td>' + (o.status === 'paid' ? '' : '<button class="btn sm" data-act="mark-paid" data-id="' + o.id + '">标记已付</button> ') +
        '<button class="btn sm danger" data-act="del-order" data-id="' + o.id + '">删除</button></td>' +
        '</tr>';
    }).join('');

    view.innerHTML =
      '<h2 class="pg">订单管理</h2><p class="pg-sub">支付宝当面付 / 彩虹易支付 / HashPay 的订单都会汇总到这里</p>' +
      '<div class="toolbar">' +
      ['', 'pending', 'paid', 'failed'].map(function (s) {
        return '<button class="btn sm' + (state.orderFilter === s ? ' primary' : '') + '" data-act="order-filter" data-id="' + s + '">' + (s || '全部') + '</button>';
      }).join('') +
      '<span class="spacer"></span><span class="muted">共 ' + d.total + ' 条</span>' +
      '<select id="order-clear-scope" style="width:130px"><option value="">全部订单</option>' +
      '<option value="pending">仅待支付</option><option value="failed">仅失败</option><option value="paid">仅已支付</option></select>' +
      '<button class="btn sm danger" data-act="orders-clear">一键清理</button></div>' +
      '<div class="card"><table><thead><tr><th>订单号</th><th>商品</th><th>通道</th><th>金额</th><th>状态</th><th>创建</th><th>支付</th><th>IP</th><th>操作</th></tr></thead>' +
      '<tbody>' + (rows || '<tr><td colspan="9" class="muted">暂无订单</td></tr>') + '</tbody></table></div>';
  }

  /* --------------------------------- 支付配置 -------------------------------- */

  async function renderPay() {
    var p = state.settings.pay;
    var a = p.alipay;
    var e = p.epay;
    var h = p.hashpay;
    var ALI = [['qr', '当面付扫码'], ['page', '电脑网站支付'], ['wap', '手机网站支付']];
    var EP = [['alipay', '支付宝'], ['wxpay', '微信支付'], ['qqpay', 'QQ 钱包']];

    var aliModes = ALI.map(function (m) {
      var k = m[0];
      var cfg = a[k] || { enabled: k === 'qr', label: m[1] };
      return '<div class="row" style="align-items:center">' +
        '<label class="check" style="min-width:160px"><input type="checkbox" data-set="pay.alipay.' + k + '.enabled"' + (cfg.enabled ? ' checked' : '') + '> ' + m[1] + '</label>' +
        '<label class="field" style="margin-bottom:0"><span>按钮上显示的名字</span><input type="text" data-set="pay.alipay.' + k + '.label" value="' + esc(cfg.label || m[1]) + '"></label>' +
        '</div>';
    }).join('');

    var epTypes = (e.types && e.types.length ? e.types : [e.type || 'alipay']);
    var epRows = EP.map(function (m) {
      var k = m[0];
      var on = epTypes.indexOf(k) > -1;
      var lb = (e.labels && e.labels[k]) || m[1];
      return '<div class="row" style="align-items:center">' +
        '<label class="check" style="min-width:160px"><input type="checkbox" data-ep="' + k + '"' + (on ? ' checked' : '') + '> ' + m[1] + '</label>' +
        '<label class="field" style="margin-bottom:0"><span>按钮上显示的名字</span><input type="text" data-epl="' + k + '" value="' + esc(lb) + '"></label>' +
        '</div>';
    }).join('');

    view.innerHTML =
      '<h2 class="pg">支付配置</h2><p class="pg-sub">这里设置付费内容的免费试看范围与收款方式</p>' +

      '<div class="card"><h3>付费设置</h3>' +
      '<p class="muted">下面的支付宝 / 易支付 / HashPay 只要勾选「启用」并填好参数就会出现在前台付款按钮里，无需另外开总开关；类目价格在「壁纸分类」里改。</p>' +
      '<div class="row" style="margin-top:12px">' +
      '<label class="field" style="max-width:240px"><span>免费试看内容数（图片按张、视频按条）</span><input type="number" min="0" data-set="pay.freeCount" value="' + (p.freeCount || 0) + '"></label>' +
      '<label class="field" style="max-width:240px"><span>每条付费视频免费试看（分钟）</span><input type="number" min="0" step="0.5" data-set="pay.videoFreeSeconds" value="' + (Number(p.videoFreeSeconds || 0) / 60) + '"></label>' +
      '<label class="field" style="max-width:160px"><span>币种</span><input type="text" data-set="pay.currency" value="' + esc(p.currency || 'CNY') + '"></label>' +
      '</div>' +
      '<p class="muted">类目价格在「壁纸分类」里设置，大于 0 即付费。免费内容数控制免费展示的图片/视频条数，视频时长单独按分钟控制；免费内容数填 0 表示不展示试看内容。</p></div>' +

      '<div class="card"><h3>支付宝（当面付 / 电脑 / 手机）</h3>' +
      '<label class="check"><input type="checkbox" data-set="pay.alipay.enabled"' + (a.enabled ? ' checked' : '') + '> 启用支付宝</label>' +
      '<div class="row" style="margin-top:12px">' +
      '<label class="field"><span>App ID</span><input type="text" data-set="pay.alipay.appId" value="' + esc(a.appId) + '"></label>' +
      '<label class="field" style="flex:2"><span>网关</span><input type="text" data-set="pay.alipay.gateway" value="' + esc(a.gateway) + '"></label>' +
      '</div>' +
      '<label class="field"><span>应用私钥（PKCS#8 / PKCS#1 均可）</span><textarea data-set="pay.alipay.privateKey">' + esc(a.privateKey) + '</textarea></label>' +
      '<label class="field"><span>支付宝公钥</span><textarea data-set="pay.alipay.publicKey">' + esc(a.publicKey) + '</textarea></label>' +
      '<div class="hr"></div><p class="muted" style="margin:0 0 10px">要显示哪几种付款按钮（名字可自己改）：</p>' +
      aliModes + '</div>' +

      '<div class="card"><h3>彩虹易支付</h3>' +
      '<label class="check"><input type="checkbox" data-set="pay.epay.enabled"' + (e.enabled ? ' checked' : '') + '> 启用易支付</label>' +
      '<div class="row" style="margin-top:12px">' +
      '<label class="field" style="flex:2"><span>接口地址</span><input type="text" data-set="pay.epay.url" value="' + esc(e.url) + '" placeholder="https://pay.example.com"></label>' +
      '<label class="field"><span>商户 ID (pid)</span><input type="text" data-set="pay.epay.pid" value="' + esc(e.pid) + '"></label>' +
      '<label class="field"><span>商户密钥</span><input type="text" data-set="pay.epay.key" value="' + esc(e.key) + '"></label>' +
      '</div>' +
      '<div class="hr"></div><p class="muted" style="margin:0 0 10px">要显示哪几种付款按钮（名字可自己改）：</p>' +
      epRows + '</div>' +

      '<div class="card"><h3>HashPay（加密货币）</h3>' +
      '<label class="check"><input type="checkbox" data-set="pay.hashpay.enabled"' + (h.enabled ? ' checked' : '') + '> 启用</label>' +
      '<label class="field" style="max-width:260px;margin-top:12px"><span>按钮上显示的名字</span><input type="text" data-set="pay.hashpay.label" value="' + esc(h.label || '加密货币（HashPay）') + '"></label>' +
      '<div class="row">' +
      '<label class="field" style="flex:2"><span>站点地址</span><input type="text" data-set="pay.hashpay.baseUrl" value="' + esc(h.baseUrl) + '"></label>' +
      '<label class="field"><span>商户 ID</span><input type="text" data-set="pay.hashpay.merchantId" value="' + esc(h.merchantId) + '"></label>' +
      '<label class="field" style="max-width:120px"><span>币种</span><input type="text" data-set="pay.hashpay.currency" value="' + esc(h.currency) + '"></label>' +
      '</div>' +
      '<label class="field"><span>商户私钥</span><textarea data-set="pay.hashpay.privateKey">' + esc(h.privateKey) + '</textarea></label>' +
      '</div>' +

      '<div class="card"><h3>测试下单</h3><p class="muted">按当前配置生成一笔 0.01 元的订单，把支付平台返回的原始结果打出来，方便看是哪一步出错。</p>' +
      '<div class="row">' + ['alipay:qr', 'alipay:page', 'alipay:wap', 'epay:alipay', 'epay:wxpay', 'hashpay'].map(function (c) {
        return '<button class="btn sm" data-act="pay-test" data-id="' + c + '">测试 ' + c + '</button>';
      }).join('') + '</div>' +
      '<pre id="pay-test-out" class="mono" style="white-space:pre-wrap;color:var(--ink-2);font-size:11.5px"></pre></div>' +

      '<div class="toolbar"><button class="btn primary" data-act="save-settings">保存支付配置</button></div>';
  }

  /* -------------------------------- Telegram ------------------------------- */

  async function renderTelegram() {
    var s = state.settings;
    var info = { ok: false };
    try { info = await api('/api/admin/tg/info'); } catch (e) { /* ignore */ }

    view.innerHTML =
      '<h2 class="pg">Telegram</h2><p class="pg-sub">把频道当上传来源与备份：频道里发图自动入库，网站删图频道同步删图</p>' +
      '<div class="card"><h3>机器人</h3>' +
      '<div class="row">' +
      '<label class="field" style="flex:2"><span>Bot Token</span><input type="text" data-set="tg.token" value="' + esc(s.tg.token) + '" placeholder="123456:ABC-DEF..."></label>' +
      '<label class="field"><span>频道 / 群 ID</span><input type="text" data-set="tg.chatId" value="' + esc(s.tg.chatId) + '" placeholder="-1001234567890 或 @channel"></label>' +
      '</div>' +
      '<div class="row">' +
      '<label class="check"><input type="checkbox" data-set="tg.enabled"' + (s.tg.enabled ? ' checked' : '') + '> 启用</label>' +
      '<label class="check"><input type="checkbox" data-set="tg.autoImport"' + (s.tg.autoImport ? ' checked' : '') + '> 频道新图自动导入</label>' +
      '<label class="check"><input type="checkbox" data-set="tg.backupOnUpload"' + (s.tg.backupOnUpload ? ' checked' : '') + '> 上传时备份到频道</label>' +
      '<label class="field" style="max-width:220px"><span>自动导入到（未带 #标签 时）</span><select data-set="tg.defaultAlbumId">' + albumOptions(s.tg.defaultAlbumId, true) + '</select></label>' +
      '</div>' +
      '<div class="toolbar">' +
      '<button class="btn" data-act="tg-save">保存</button>' +
      '<button class="btn" data-act="tg-test">测试 Token / 频道</button>' +
      '<button class="btn primary" data-act="tg-webhook">注册 webhook（可选）</button>' +
      '<button class="btn" data-act="tg-sync">核对并同步删除</button>' +
      '</div>' +
      (info.ok
        ? '<p class="muted mono">webhook: ' + esc(info.info && info.info.url ? info.info.url : '未设置') + '</p>'
        : '<p class="muted">还没有配置 Bot Token。</p>') +
      '</div>' +
      '<div class="card"><h3>怎么用</h3><ul class="bullets">' +
      '<li>在 @BotFather 建机器人拿到 Token，把机器人拉进你的频道，设为管理员（需要删消息权限）。</li>' +
      '<li>频道 ID 一般形如 <span class="mono">-1001234567890</span>，也可以直接填 <span class="mono">@频道名</span>。</li>' +
      '<li>只有想「往频道里直接发图就自动入库」（频道新图自动导入）时才需要点「注册 webhook」；配图说明里写 <span class="mono">#类目别名</span> 可指定分类，写 <span class="mono">#ignore</span> 则跳过。</li>' +
      '<li>只用网站采集 / 上传 / 壁纸管理把图发到频道、以及网站删图同步删频道，都不需要 webhook。</li>' +
      '<li>网站删除照片会调用 deleteMessage 同步删掉频道里的消息；反向（频道删了）由每 6 小时的定时核对 + 手动「核对并同步删除」兜底 —— Telegram Bot API 不推送删除事件，这是它的限制。</li>' +
      '</ul></div>';
  }

  /* --------------------------------- 备份 --------------------------------- */

  async function renderBackup() {
    var d = await api('/api/admin/stats');
    var list = { items: [] };
    try { list = await api('/api/admin/backup/list'); } catch (e) { list = { items: [] }; }

    var rows = (list.items || []).map(function (b) {
      var name = b.key.replace('backups/', '');
      return '<tr>' +
        '<td class="mono">' + esc(name) + '</td>' +
        '<td class="num">' + fmtSize(b.size) + '</td>' +
        '<td class="muted">' + (b.uploaded ? fmtTime(b.uploaded) : '-') + '</td>' +
        '<td><a class="btn sm" href="/api/admin/backup/file?download=1&key=' + encodeURIComponent(b.key) + '">下载</a> ' +
        '<button class="btn sm" data-act="restore-r2" data-id="' + esc(b.key) + '">恢复</button> ' +
        '<button class="btn sm danger" data-act="del-backup" data-id="' + esc(b.key) + '">删除</button></td></tr>';
    }).join('');

    view.innerHTML =
      '<h2 class="pg">备份与恢复</h2><p class="pg-sub">备份文件存在你自己的 R2 桶里（backups/ 目录），不占图片目录</p>' +
      '<div class="card"><h3>当前数据</h3><div class="stat-grid">' +
      '<div class="stat"><b>' + d.albums + '</b><span>分类</span></div>' +
      '<div class="stat"><b>' + d.photos + '</b><span>壁纸记录</span></div>' +
      '<div class="stat"><b>' + d.orders + '</b><span>订单</span></div>' +
      '<div class="stat"><b>' + d.videos + '</b><span>视频总数</span></div>' +
      '</div>' +
      '<p class="muted">备份包含类目、壁纸信息、订单与全部设置；图片文件本身本来就在 R2，不会因为备份/恢复而丢。</p></div>' +

      '<div class="card"><h3>新建备份</h3><div class="toolbar">' +
      '<button class="btn primary" data-act="backup-r2">备份到 R2</button>' +
      '<a class="btn" href="/api/admin/backup?download=1">下载到电脑</a>' +
      '</div>' +
      '<p class="muted">建议每周点一次，几秒就好，文件只有几 KB。</p></div>' +

      '<div class="card"><h3>R2 里的备份（' + (list.items || []).length + '）</h3>' +
      '<table><thead><tr><th>文件</th><th>大小</th><th>时间</th><th>操作</th></tr></thead>' +
      '<tbody>' + (rows || '<tr><td colspan="4" class="muted">还没有备份</td></tr>') + '</tbody></table></div>' +

      '<div class="card"><h3>从本机文件恢复</h3>' +
      '<p class="muted">选一个之前下载的 JSON，会补回缺的类目、壁纸记录和订单；不覆盖、不删除现有数据。</p>' +
      '<input type="file" id="restore-file" accept="application/json,.json">' +
      '<div class="toolbar" style="margin-top:12px"><button class="btn" data-act="restore">开始恢复</button></div>' +
      '<pre id="restore-out" class="mono" style="white-space:pre-wrap;color:var(--ink-2);font-size:11.5px"></pre>' +
      '</div>';
  }

  /* --------------------------------- 设置 --------------------------------- */

  async function renderSettings() {
    var s = state.settings;
    var wm = s.watermark;
    var c = s.compress;
    var ac = s.antiCopy;
    var p = s.pay;
    var pg = s.paging || { photoPageSize: 0, albumPageSize: 0 };

    view.innerHTML =
      '<h2 class="pg">站点设置</h2><p class="pg-sub">改完记得点最下面的保存</p>' +
      '<div class="card"><h3>站点信息</h3>' +
      '<div class="row">' +
      '<label class="field"><span>站点名称</span><input type="text" data-set="siteName" value="' + esc(s.siteName) + '"></label>' +
      '<label class="field"><span>Logo 图片地址（留空用内置图标）</span><input type="url" data-set="logoUrl" value="' + esc(s.logoUrl) + '" placeholder="https://.../logo.png"></label>' +
      '</div>' +
      '<div class="row">' +
      '<label class="field"><span>一句简介</span><input type="text" data-set="siteDesc" value="' + esc(s.siteDesc) + '"></label>' +
      '<label class="field"><span>页脚文字</span><input type="text" data-set="footer" value="' + esc(s.footer) + '"></label>' +
      '</div>' +
      '<label class="field"><span>SEO 关键词</span><input type="text" data-set="seoKeywords" value="' + esc(s.seoKeywords) + '"></label>' +
      '<p class="muted">壁纸按图片自身比例完整显示：手机壁纸竖屏、电脑壁纸横屏，首页和类目页都不裁切、上下不留黑边。</p>' +
      '</div>' +

      '<div class="card"><h3>水印</h3>' +
      '<div class="row">' +
      '<label class="check"><input type="checkbox" data-set="watermark.enabled"' + (wm.enabled ? ' checked' : '') + '> 开启水印</label>' +
      '<label class="field" style="flex:2"><span>水印文字</span><input type="text" data-set="watermark.text" value="' + esc(wm.text) + '"></label>' +
      '<label class="field" style="max-width:170px"><span>位置</span><select data-set="watermark.position">' +
      [['top-left', '左上'], ['top-center', '上中'], ['top-right', '右上'], ['middle-left', '左中'], ['center', '正中'], ['middle-right', '右中'], ['bottom-left', '左下'], ['bottom-center', '下中'], ['bottom-right', '右下']]
        .map(function (o) { return '<option value="' + o[0] + '"' + (wm.position === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') +
      '</select></label>' +
      '</div>' +
      '<div class="row">' +
      '<label class="field"><span>透明度 ' + wm.opacity + '</span><input type="range" min="0.05" max="1" step="0.05" data-set="watermark.opacity" value="' + wm.opacity + '"></label>' +
      '<label class="field"><span>字号（占高度 %）</span><input type="number" step="0.2" data-set="watermark.size" value="' + wm.size + '"></label>' +
      '<label class="field"><span>颜色</span><input type="text" data-set="watermark.color" value="' + esc(wm.color) + '"></label>' +
      '<label class="check"><input type="checkbox" data-set="watermark.shadow"' + (wm.shadow ? ' checked' : '') + '> 加阴影（更清晰）</label>' +
      '</div></div>' +

      '<div class="card"><h3>压缩</h3>' +
      '<div class="row">' +
      '<label class="check"><input type="checkbox" data-set="compress.enabled"' + (c.enabled ? ' checked' : '') + '> 开启压缩</label>' +
      '<label class="field" style="max-width:160px"><span>格式</span><select data-set="compress.format">' +
      [['webp', 'WebP（推荐）'], ['jpeg', 'JPEG'], ['avif', 'AVIF（体积最小）']]
        .map(function (o) { return '<option value="' + o[0] + '"' + (c.format === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') +
      '</select></label>' +
      '<label class="field" style="max-width:160px"><span>质量</span><input type="number" min="40" max="100" data-set="compress.quality" value="' + c.quality + '"></label>' +
      '<label class="field" style="max-width:160px"><span>最大宽度 px（电脑壁纸建议 2560）</span><input type="number" data-set="compress.maxWidth" value="' + c.maxWidth + '"></label>' +
      '<label class="check"><input type="checkbox" data-set="compress.keepOriginals"' + (c.keepOriginals ? ' checked' : '') + '> 保留原图（可重做水印）</label>' +
      '</div>' +
      '<p class="muted">压缩和水印都在浏览器端完成后再上传，不占 Worker CPU；开关随时可改，已上传的壁纸可在「壁纸管理」里重做。</p></div>' +

      '<div class="card"><h3>防复制 / 体验</h3>' +
      '<div class="row">' +
      '<label class="check"><input type="checkbox" data-set="antiCopy.enabled"' + (ac.enabled ? ' checked' : '') + '> 防复制总开关</label>' +
      '<label class="check"><input type="checkbox" data-set="antiCopy.noContextMenu"' + (ac.noContextMenu ? ' checked' : '') + '> 屏蔽右键</label>' +
      '<label class="check"><input type="checkbox" data-set="antiCopy.noDrag"' + (ac.noDrag ? ' checked' : '') + '> 禁止拖拽保存</label>' +
      '<label class="check"><input type="checkbox" data-set="antiCopy.overlay"' + (ac.overlay ? ' checked' : '') + '> 页面叠水印</label>' +
      '<label class="check"><input type="checkbox" data-set="antiCopy.refererCheck"' + (ac.refererCheck ? ' checked' : '') + '> 站外引用图片直接拒绝</label>' +
      '<label class="check"><input type="checkbox" data-set="lazy"' + (s.lazy ? ' checked' : '') + '> 图片懒加载</label>' +
      '</div>' +
      '<p class="muted">图片一律走 /i/ 代理输出，R2 桶不要开公共访问，源站地址不会暴露。页面上的叠层水印只覆盖壁纸本身，不会出现在页面其他位置。</p></div>' +

      '<div class="card"><h3>分页</h3>' +
      '<div class="row">' +
      '<label class="field" style="max-width:200px"><span>类目每页显示多少张</span><input type="number" min="0" data-set="paging.photoPageSize" value="' + (pg.photoPageSize || 0) + '"></label>' +
      '<label class="field" style="max-width:200px"><span>首页每页显示多少个类目</span><input type="number" min="0" data-set="paging.albumPageSize" value="' + (pg.albumPageSize || 0) + '"></label>' +
      '</div>' +
      '<p class="muted">填 0 表示不分页（类目页一次滚动看完所有壁纸，首页显示全部类目）。</p></div>' +

      '<div class="card"><h3>修改密码</h3><div class="row">' +
      '<label class="field"><span>原密码</span><input type="password" id="pw-old"></label>' +
      '<label class="field"><span>新密码（≥6 位）</span><input type="password" id="pw-new"></label>' +
      '<button class="btn" data-act="change-pw">修改</button>' +
      '</div></div>' +

      '<div class="toolbar"><button class="btn primary" data-act="save-settings">保存全部设置</button></div>';
  }

  function collectSettings() {
    var patch = {};
    var epTypes = [];
    var epLabels = {};
    view.querySelectorAll('[data-ep]').forEach(function (el) {
      var k = el.getAttribute('data-ep');
      if (el.checked) epTypes.push(k);
    });
    view.querySelectorAll('[data-epl]').forEach(function (el) {
      epLabels[el.getAttribute('data-epl')] = el.value;
    });
    if (view.querySelector('[data-ep]')) {
      patch.pay = patch.pay || {};
      patch.pay.epay = patch.pay.epay || {};
      patch.pay.epay.types = epTypes.length ? epTypes : ['alipay'];
      patch.pay.epay.labels = epLabels;
    }
    view.querySelectorAll('[data-set]').forEach(function (el) {
      var path = el.getAttribute('data-set').split('.');
      var val;
      if (el.type === 'checkbox') val = el.checked;
      else if (el.type === 'number' || el.type === 'range') {
        val = Number(el.value);
        if (el.getAttribute('data-set') === 'pay.videoFreeSeconds') val = Math.max(0, Math.round(val * 60));
      } else val = el.value;
      var o = patch;
      for (var i = 0; i < path.length - 1; i++) {
        o[path[i]] = o[path[i]] || {};
        o = o[path[i]];
      }
      o[path[path.length - 1]] = val;
    });
    return patch;
  }

  async function saveSettings() {
    var patch = collectSettings();
    var d = await api('/api/admin/settings', { method: 'POST', body: patch });
    state.settings = d.settings;
    toast('设置已保存');
  }

  /* ------------------------------- 版本信息 -------------------------------- */

  function showAppInfo(el) {
    var ver = el.getAttribute('data-version') || state.settings.appVersion || '-';
    var repo = el.getAttribute('data-github') || '';
    var old = document.getElementById('app-modal');
    if (old) old.remove();
    var m = document.createElement('div');
    m.id = 'app-modal';
    m.className = 'amodal';
    m.innerHTML =
      '<div class="amodal-box" role="dialog" aria-modal="true">' +
      '<button class="amodal-close" type="button" data-act="app-close" aria-label="关闭">×</button>' +
      '<div class="amodal-badge">壁纸系统</div>' +
      '<h3 class="amodal-title">' + esc(state.settings.siteName || '壁纸站') + '</h3>' +
      '<p class="amodal-row"><span>系统版本</span><b class="mono">v' + esc(ver) + '</b></p>' +
      '<p class="amodal-row"><span>GitHub 仓库</span>' +
        (repo ? '<a class="amodal-link" href="' + esc(repo) + '" target="_blank" rel="noreferrer">' + esc(repo.replace(/^https?:\/\//, '')) + ' ↗</a>' : '<span class="muted">未配置</span>') +
      '</p>' +
      '<div class="toolbar" style="margin:16px 0 0">' +
      '<button class="btn primary" type="button" data-act="check-update">检查更新</button>' +
      '<button class="btn" type="button" data-act="app-close">关闭</button>' +
      '</div>' +
      '<p class="amodal-out" id="app-update-out"></p>' +
      '</div>';
    document.body.appendChild(m);
    m.addEventListener('click', function (e) { if (e.target === m) m.remove(); });
  }

  async function checkUpdate() {
    var out = document.getElementById('app-update-out');
    if (out) out.textContent = '正在检查…';
    try {
      var d = await api('/api/admin/version');
      if (!out) return;
      if (d.error) {
        out.className = 'amodal-out err';
        out.textContent = '当前版本 v' + (d.version || '-') + ' · ' + d.error;
        return;
      }
      if (d.updateAvailable) {
        out.className = 'amodal-out ok';
        out.textContent = '发现新版本 v' + d.latest + '（当前 v' + d.version + '）';
      } else {
        out.className = 'amodal-out';
        out.textContent = '已是最新版本 v' + (d.latest || d.version);
      }
    } catch (e) {
      if (out) { out.className = 'amodal-out err'; out.textContent = '检查失败：' + e.message; }
    }
  }

  /* ------------------------------- 事件委托 -------------------------------- */

  document.addEventListener('click', async function (e) {
    var t = e.target;
    var actEl = t.closest ? t.closest('[data-act]') : null;

    if (t.closest && t.closest('[data-action="admin-theme"]')) {
      // 三套配色循环：墨黑 → 蓝色 → 纸白
      var de = document.documentElement;
      var cur = de.classList.contains('admin-blue') ? 'blue' : de.classList.contains('admin-light') ? 'light' : 'dark';
      var next = cur === 'dark' ? 'blue' : cur === 'blue' ? 'light' : 'dark';
      de.classList.remove('admin-blue', 'admin-light');
      if (next !== 'dark') de.classList.add('admin-' + next);
      try { localStorage.setItem('pb-admin-theme', next); } catch (e) {}
      var btn = t.closest('[data-action="admin-theme"]');
      toast(next === 'dark' ? '墨黑主题' : next === 'blue' ? '蓝色主题' : '纸白主题');
      return;
    }
    if (t.closest && t.closest('[data-action="logout"]')) {
      await api('/api/admin/logout', { method: 'POST' });
      location.href = '/admin/login';
      return;
    }

    if (!actEl) return;
    var act = actEl.getAttribute('data-act');
    var id = Number(actEl.getAttribute('data-id') || 0);

    try {
      /* 版本信息 */
      if (act === 'app-info') { showAppInfo(actEl); return; }
      if (act === 'app-close') {
        var am = document.getElementById('app-modal');
        if (am) am.remove();
        return;
      }
      if (act === 'check-update') { checkUpdate(); return; }

      /* 相册 */
      if (act === 'add-album') {
        var title = document.getElementById('ab-title').value.trim();
        if (!title) return toast('请填写标题', true);
        await api('/api/admin/albums', {
          method: 'POST',
          body: {
            title: title,
            slug: document.getElementById('ab-slug').value.trim(),
            description: document.getElementById('ab-desc').value.trim(),
            category: document.getElementById('ab-category').value,
            tags: document.getElementById('ab-tags') ? document.getElementById('ab-tags').value.trim() : '',
            price: yuanToFen(document.getElementById('ab-price').value),
            sort: Number(document.getElementById('ab-sort').value) || 0,
            visible: document.getElementById('ab-visible').checked
          }
        });
        toast('已创建');
        renderAlbums();
        return;
      }
      if (act === 'edit-album') {
        state.editingAlbum = id;
        renderAlbums();
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      if (act === 'cancel-album') { state.editingAlbum = 0; renderAlbums(); return; }
      if (act === 'save-album') {
        var editingId = state.editingAlbum;
        await api('/api/admin/albums/' + editingId, {
          method: 'PATCH',
          body: {
            title: document.getElementById('ab-title').value.trim(),
            slug: document.getElementById('ab-slug').value.trim(),
            description: document.getElementById('ab-desc').value,
            category: document.getElementById('ab-category').value,
            tags: document.getElementById('ab-tags') ? document.getElementById('ab-tags').value.trim() : '',
            price: yuanToFen(document.getElementById('ab-price').value),
            sort: Number(document.getElementById('ab-sort').value) || 0,
            visible: document.getElementById('ab-visible').checked
          }
        });
        state.editingAlbum = 0;
        toast('已保存');
        renderAlbums();
        return;
      }
      if (act === 'del-album') {
        if (!confirm('删除这个类目？里面的壁纸会一并从 R2 和 Telegram 删除，不可恢复。')) return;
        await api('/api/admin/albums/' + id, { method: 'DELETE' });
        toast('已删除');
        renderAlbums();
        return;
      }
      if (act === 'goto-photos') { state.photoAlbum = id; state.photoPage = 1; state.selected.clear(); location.hash = '#/photos'; return; }

      /* 照片 */
      if (act === 'pick') {
        var cell = actEl;
        if (state.selected.has(id)) { state.selected.delete(id); cell.classList.remove('sel'); }
        else { state.selected.add(id); cell.classList.add('sel'); }
        updateSelCount();
        return;
      }
      if (act === 'pick-all') {
        state.photoItems.forEach(function (p) { state.selected.add(p.id); });
        renderPhotos();
        return;
      }
      if (act === 'pick-none') { state.selected.clear(); renderPhotos(); return; }
      if (act === 'del-photos') {
        if (!state.selected.size) return toast('先选壁纸', true);
        if (!confirm('删除选中的 ' + state.selected.size + ' 张壁纸？R2 与 Telegram 里的文件会同步删除。')) return;
        var r = await api('/api/admin/photos/delete', { method: 'POST', body: { ids: Array.from(state.selected) } });
        state.selected.clear();
        toast('已删除 ' + r.removed + ' 张' + (r.tgFailed ? '（Telegram 有 ' + r.tgFailed + ' 条未删成功）' : ''));
        renderPhotos();
        return;
      }
      if (act === 'set-cover') {
        if (!state.selected.size) return toast('先选壁纸', true);
        var coverId = Array.from(state.selected)[0];
        await api('/api/admin/photos/cover', { method: 'POST', body: { id: coverId } });
        toast('已设为封面');
        return;
      }
      if (act === 'toggle-visible') {
        if (!state.selected.size) return toast('先选壁纸', true);
        var ids = Array.from(state.selected);
        var head = state.photoItems.find(function (p) { return p.id === ids[0]; });
        var target = !(head && head.visible);
        for (var j = 0; j < ids.length; j++) {
          await api('/api/admin/photos/' + ids[j], { method: 'PATCH', body: { visible: target } });
        }
        toast(target ? '已显示' : '已隐藏');
        renderPhotos();
        return;
      }
      if (act === 'reprocess') {
        if (!state.selected.size) return toast('先选壁纸', true);
        var pids = Array.from(state.selected);
        toast('开始重做 ' + pids.length + ' 张…');
        var done = 0, failed = 0;
        for (var k = 0; k < pids.length; k++) {
          try {
            var res = await fetch('/api/admin/photos/' + pids[k] + '/original', { credentials: 'same-origin' });
            if (!res.ok) throw new Error('取原图失败');
            var blob = await res.blob();
            var file = new File([blob], 'r.jpg', { type: blob.type || 'image/jpeg' });
            var proc = await processImage(file, procOptions());
            var fd = new FormData();
            fd.append('display', proc.blob, 'd.' + extFor(proc.mime));
            var rr = await fetch('/api/admin/photos/' + pids[k] + '/display', { method: 'POST', body: fd, credentials: 'same-origin' });
            if (!rr.ok) throw new Error('保存失败');
            done++;
          } catch (err) { failed++; }
        }
        toast('重做完成 ' + done + (failed ? '，失败 ' + failed : ''));
        renderPhotos();
        return;
      }
      if (act === 'set-title') {
        var tid = Array.from(state.selected)[0];
        if (!tid) return toast('先选中一张（或一个视频）', true);
        var cur = (state.photoItems.filter(function (p) { return p.id === tid; })[0] || {}).title || '';
        var nv = prompt('输入新的名称（会用于前台显示和 Telegram 说明）', cur);
        if (nv === null) return;
        await api('/api/admin/photos/' + tid, { method: 'PATCH', body: { title: nv.trim() } });
        toast('已改名');
        renderPhotos();
        return;
      }
      if (act === 'set-tags') {
        if (!state.selected.size) return toast('先选壁纸', true);
        var gids = Array.from(state.selected);
        var head0 = state.photoItems.filter(function (p) { return p.id === gids[0]; })[0] || {};
        var ntags = prompt('输入标签（逗号或空格分隔，会覆盖选中壁纸原来的标签；留空 = 清空标签）', head0.tags || '');
        if (ntags === null) return;
        for (var gi = 0; gi < gids.length; gi++) {
          await api('/api/admin/photos/' + gids[gi], { method: 'PATCH', body: { tags: ntags } });
        }
        toast(ntags.trim() ? '标签已更新' : '标签已清空');
        renderPhotos();
        return;
      }
      if (act === 'set-orientation') {
        if (!state.selected.size) return toast('先选壁纸', true);
        var oids = Array.from(state.selected);
        var want = prompt('改成哪一类：填 mobile = 手机壁纸（竖屏），desktop = 电脑壁纸（横屏）', 'mobile');
        if (want === null) return;
        var ov = String(want).trim().toLowerCase() === 'desktop' ? 'desktop' : 'mobile';
        for (var oi = 0; oi < oids.length; oi++) {
          await api('/api/admin/photos/' + oids[oi], { method: 'PATCH', body: { orientation: ov } });
        }
        toast('已改为' + (ov === 'desktop' ? '电脑壁纸' : '手机壁纸'));
        renderPhotos();
        return;
      }
      if (act === 'tg-send') {
        var tgIds = state.selected.size ? Array.from(state.selected) : [];
        if (!confirm(tgIds.length ? '把选中的 ' + tgIds.length + ' 张发送到 Telegram？' : '把本类目未发送过的壁纸发到 Telegram？')) return;
        toast('发送中…');
        var sd = await api('/api/admin/photos/tg-send', { method: 'POST', body: { ids: tgIds, albumId: state.photoAlbum } });
        toast('已发送 ' + sd.sent + ' 张' + (sd.failed ? '，失败 ' + sd.failed : ''));
        return;
      }
      if (act === 'offline-links') {
        var onlySel = state.selected.size ? Array.from(state.selected) : [];
        if (!confirm(onlySel.length ? '把选中的外链照片下载进 R2？' : '把本类目所有外链壁纸下载进 R2？')) return;
        toast('开始转存…');
        var off = await api('/api/admin/photos/offline', { method: 'POST', body: { ids: onlySel } });
        toast('转存完成：成功 ' + off.moved + '，重复删除 ' + off.duplicated + (off.failed ? '，失败 ' + off.failed : ''));
        state.selected.clear();
        renderPhotos();
        return;
      }
      if (act === 'prev-page') { state.photoPage = Math.max(1, state.photoPage - 1); renderPhotos(); return; }
      if (act === 'next-page') { state.photoPage = state.photoPage + 1; renderPhotos(); return; }

      /* 采集 */
      if (act === 'scrape-parse') { doScrape(); return; }
      if (act === 'scrape-pick') {
        var idx = Number(actEl.getAttribute('data-idx'));
        if (state.scrape[idx]) {
          state.scrape[idx].sel = !state.scrape[idx].sel;
          actEl.classList.toggle('sel', state.scrape[idx].sel);
          var cnt = document.getElementById('scrape-count');
          if (cnt) cnt.textContent = '已选 ' + state.scrape.filter(function (x) { return x.sel; }).length + ' / ' + state.scrape.length;
        }
        return;
      }
      if (act === 'scrape-all') {
        state.scrape.forEach(function (x) { x.sel = true; });
        renderScrapeList();
        return;
      }
      if (act === 'scrape-none') {
        state.scrape.forEach(function (x) { x.sel = false; });
        renderScrapeList();
        return;
      }
      if (act === 'scrape-import') { doScrapeImport(); return; }

      /* 订单 */
      if (act === 'order-filter') { state.orderFilter = actEl.getAttribute('data-id'); renderOrders(); return; }
      if (act === 'orders-clear') {
        var scope = (document.getElementById('order-clear-scope') || {}).value || '';
        var label = scope === 'pending' ? '待支付订单' : scope === 'failed' ? '失败订单' : scope === 'paid' ? '已支付订单' : '全部订单';
        if (!confirm('确定清空' + label + '？订单记录删除后不可恢复（已购类目的解锁记录也会一起删掉）。')) return;
        var cd = await api('/api/admin/orders/clear', { method: 'POST', body: { status: scope } });
        toast('已清理 ' + cd.removed + ' 条订单');
        renderOrders();
        return;
      }
      if (act === 'backup-r2') {
        var bd = await api('/api/admin/backup/r2', { method: 'POST' });
        toast('已备份到 R2：' + bd.key.split('/').pop() + '（' + fmtSize(bd.size) + '）');
        renderBackup();
        return;
      }
      if (act === 'restore-r2') {
        if (!confirm('用这份 R2 备份合并恢复？不会删除现有数据。')) return;
        var key = actEl.getAttribute('data-id');
        var fdata = await api('/api/admin/backup/file?key=' + encodeURIComponent(key));
        var rd2 = await api('/api/admin/restore', { method: 'POST', body: { data: fdata } });
        toast('恢复完成：类目 +' + rd2.albumsAdded + '，壁纸记录 +' + rd2.photosAdded + '，订单 +' + rd2.ordersAdded);
        return;
      }
      if (act === 'del-backup') {
        if (!confirm('删除这份备份文件？')) return;
        await api('/api/admin/backup/file?key=' + encodeURIComponent(actEl.getAttribute('data-id')), { method: 'DELETE' });
        toast('已删除');
        renderBackup();
        return;
      }
      if (act === 'restore') {
        var f = document.getElementById('restore-file');
        var out2 = document.getElementById('restore-out');
        if (!f || !f.files || !f.files[0]) { toast('先选一个备份文件', true); return; }
        if (!confirm('从备份合并导入？不会删除现有数据。')) return;
        var txt = await f.files[0].text();
        var data;
        try { data = JSON.parse(txt); } catch (e) { toast('不是合法的 JSON', true); return; }
        var rd = await api('/api/admin/restore', { method: 'POST', body: { data: data } });
        if (out2) out2.textContent = '完成：新增类目 ' + rd.albumsAdded + '，壁纸记录 ' + rd.photosAdded + '，订单 ' + rd.ordersAdded;
        toast('恢复完成');
        return;
      }
      if (act === 'mark-paid') { await api('/api/admin/orders/' + id + '/paid', { method: 'POST' }); toast('已标记支付'); renderOrders(); return; }
      if (act === 'del-order') { if (!confirm('删除这条订单记录？')) return; await api('/api/admin/orders/' + id, { method: 'DELETE' }); renderOrders(); return; }

      /* Telegram */
      if (act === 'tg-save') { await saveSettings(); return; }
      if (act === 'tg-test') {
        await saveSettings();
        var d = await api('/api/admin/tg/test', { method: 'POST' });
        toast('机器人 @' + d.bot + (d.chat && d.chat.title ? ' / 频道 ' + d.chat.title : ''));
        return;
      }
      if (act === 'tg-webhook') {
        await saveSettings();
        var w = await api('/api/admin/tg/webhook', { method: 'POST' });
        alert('webhook 已注册：\n' + w.url);
        return;
      }
      if (act === 'tg-sync') {
        var sync = await api('/api/admin/tg/sync', { method: 'POST' });
        toast('核对 ' + sync.checked + ' 张，删除 ' + sync.deleted + ' 张');
        return;
      }

      /* 设置 */
      if (act === 'save-settings') { await saveSettings(); return; }
      if (act === 'pay-test') {
        await saveSettings();
        var out = document.getElementById('pay-test-out');
        if (out) out.textContent = '请求中…';
        try {
          var d2 = await api('/api/admin/pay/test', { method: 'POST', body: { channel: actEl.getAttribute('data-id') } });
          if (out) out.textContent = JSON.stringify(d2, null, 2);
        } catch (err2) {
          if (out) out.textContent = '失败：' + err2.message;
        }
        return;
      }
      if (act === 'change-pw') {
        await api('/api/admin/password', {
          method: 'POST',
          body: { old: document.getElementById('pw-old').value, new: document.getElementById('pw-new').value }
        });
        toast('密码已修改');
        document.getElementById('pw-old').value = '';
        document.getElementById('pw-new').value = '';
        return;
      }
    } catch (err) {
      toast(err.message || '操作失败', true);
    }
  });

  /* 视频清晰度选「自定义」时露出输入框 */
  function syncVideoCustom() {
    var hEl = document.getElementById('up-video-h');
    var wrap = document.getElementById('up-video-custom-wrap');
    if (wrap && hEl) wrap.style.display = hEl.value === 'custom' ? '' : 'none';
  }
  document.addEventListener('change', function (e) {
    if (e.target && e.target.id === 'up-video-h') syncVideoCustom();
  });

  /* 切类目 / 滑块数值联动 */
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t.id === 'photo-album') {
      state.photoAlbum = Number(t.value);
      state.photoPage = 1;
      state.selected.clear();
      renderPhotos();
    }
    if (t.type === 'range' && t.getAttribute('data-set')) {
      var span = t.parentElement.querySelector('span');
      if (span) span.textContent = span.textContent.replace(/[\d.]+$/, t.value);
    }
  });

  try {
    var th = localStorage.getItem('pb-admin-theme');
    if (th === 'light' || th === 'blue') document.documentElement.classList.add('admin-' + th);
  } catch (e) {}

  boot();
})();

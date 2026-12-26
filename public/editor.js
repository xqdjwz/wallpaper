(function () {
  var ctxEl = document.getElementById('dl-ctx');
  if (!ctxEl) return;
  var photoId = ctxEl.getAttribute('data-id') || '';
  var originUrl = ctxEl.getAttribute('data-origin') || '';
  var verifyModal = document.getElementById('verify-modal');
  var editorModal = document.getElementById('editor-modal');
  var track = document.querySelector('[data-verify-track]');
  var handle = document.querySelector('[data-verify-handle]');
  var bar = document.querySelector('[data-verify-bar]');
  var vtext = document.querySelector('[data-verify-text]');
  var img = document.querySelector('[data-ed-img]');
  var cropEl = document.querySelector('[data-ed-crop]');
  var sizeEl = document.querySelector('[data-ed-size]');
  var prevCanvas = document.querySelector('[data-ed-prev]');
  var ratioBtns = [].slice.call(document.querySelectorAll('[data-ed-ratio]'));
  var verified = false;

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function fmt(n) { return String(n || 0).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }

  function countDownload() {
    var t = document.querySelector('[data-dl-count]');
    try {
      fetch('/api/d/' + photoId, { method: 'POST', keepalive: true })
        .then(function (r) { return r.json(); })
        .then(function (d) { if (t && d && typeof d.downloads === 'number') t.textContent = fmt(d.downloads); })
        .catch(function () {});
    } catch (e) {}
  }

  function directDownload() {
    if (!originUrl) return;
    var a = document.createElement('a');
    a.href = originUrl;
    a.setAttribute('download', '');
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { a.remove(); }, 400);
  }

  /* ------------------------------ 人机验证滑块 ------------------------------ */
  var drag = null;
  var cur = 0;

  function maxX() { return Math.max(1, track.clientWidth - handle.offsetWidth); }

  function setPos(x) {
    cur = clamp(x, 0, maxX());
    handle.style.transform = 'translateX(' + cur + 'px)';
    if (bar) bar.style.width = (handle.offsetWidth + cur) + 'px';
  }

  function resetVerify() {
    if (!track || !handle) return;
    track.classList.remove('ok');
    if (vtext) vtext.textContent = '向右拖动滑块';
    handle.textContent = '→';
    handle.style.transition = 'transform .22s ease';
    setPos(0);
    setTimeout(function () { handle.style.transition = ''; }, 240);
  }

  function passVerify() {
    verified = true;
    track.classList.add('ok');
    if (vtext) vtext.textContent = '验证通过';
    handle.textContent = '✓';
    countDownload();
    setTimeout(function () {
      if (verifyModal) verifyModal.hidden = true;
      openEditor();
    }, 420);
  }

  if (track && handle) {
    handle.addEventListener('pointerdown', function (e) {
      if (track.classList.contains('ok')) return;
      e.preventDefault();
      drag = { x: e.clientX, base: cur };
      try { handle.setPointerCapture(e.pointerId); } catch (err) {}
    });
    handle.addEventListener('pointermove', function (e) {
      if (!drag) return;
      setPos(drag.base + (e.clientX - drag.x));
    });
    var endDrag = function () {
      if (!drag) return;
      drag = null;
      if (cur >= maxX() * 0.9) passVerify();
      else resetVerify();
    };
    handle.addEventListener('pointerup', endDrag);
    handle.addEventListener('pointercancel', endDrag);
  }

  /* ------------------------------ 裁剪编辑 ------------------------------ */
  var W = 0;
  var H = 0;
  var nW = 0;
  var nH = 0;
  var crop = { x: 0, y: 0, w: 0, h: 0 };
  var ratio = 0;

  function markRatio(val) {
    ratioBtns.forEach(function (b) {
      var on = Number(b.getAttribute('data-ed-ratio')) === val;
      b.classList.toggle('on', on);
    });
  }

  function drawPreview() {
    if (!prevCanvas || !nW) return;
    var k = Math.min(260 / crop.w, 180 / crop.h);
    var cw = Math.max(1, Math.round(crop.w * k));
    var ch = Math.max(1, Math.round(crop.h * k));
    prevCanvas.width = cw;
    prevCanvas.height = ch;
    try {
      prevCanvas.getContext('2d').drawImage(
        img,
        (crop.x / W) * nW, (crop.y / H) * nH, (crop.w / W) * nW, (crop.h / H) * nH,
        0, 0, cw, ch,
      );
    } catch (e) {}
  }

  function paint() {
    if (!cropEl) return;
    cropEl.style.left = crop.x + 'px';
    cropEl.style.top = crop.y + 'px';
    cropEl.style.width = crop.w + 'px';
    cropEl.style.height = crop.h + 'px';
    drawPreview();
    if (sizeEl) {
      var sx = Math.round((crop.w / W) * nW);
      var sy = Math.round((crop.h / H) * nH);
      sizeEl.textContent = '导出尺寸：' + sx + ' × ' + sy;
    }
  }

  function applyRatio() {
    if (!ratio || !W || !H) return;
    var w = W;
    var h = w / ratio;
    if (h > H) { h = H; w = h * ratio; }
    crop = { x: (W - w) / 2, y: (H - h) / 2, w: w, h: h };
    paint();
  }

  function initEditor() {
    nW = img.naturalWidth || 0;
    nH = img.naturalHeight || 0;
    W = img.clientWidth || 0;
    H = img.clientHeight || 0;
    if (!W || !H || !nW) return;
    ratio = 0;
    markRatio(0);
    crop = { x: 0, y: 0, w: W, h: H };
    paint();
  }

  function openEditor() {
    if (!editorModal) { directDownload(); return; }
    editorModal.hidden = false;
    requestAnimationFrame(function () {
      if (img && img.complete && img.naturalWidth) initEditor();
      else if (img) img.onload = initEditor;
    });
  }

  window.wpOpenEditor = function () {
    if (!verifyModal || !editorModal) { countDownload(); directDownload(); return; }
    if (verified) { openEditor(); return; }
    verifyModal.hidden = false;
    resetVerify();
  };

  if (cropEl && img) {
    cropEl.addEventListener('pointerdown', function (e) {
      var hEl = e.target.closest ? e.target.closest('[data-ed-handle]') : null;
      if (!W) return;
      e.preventDefault();
      var start = { x: e.clientX, y: e.clientY };
      var startCrop = { x: crop.x, y: crop.y, w: crop.w, h: crop.h };
      var mode = hEl ? hEl.getAttribute('data-ed-handle') : 'move';
      var onMove = function (ev) {
        var dx = ev.clientX - start.x;
        var dy = ev.clientY - start.y;
        if (mode === 'move') {
          crop.x = clamp(startCrop.x + dx, 0, W - crop.w);
          crop.y = clamp(startCrop.y + dy, 0, H - crop.h);
        } else {
          var sx = mode.indexOf('e') > -1 ? 1 : -1;
          var sy = mode.indexOf('s') > -1 ? 1 : -1;
          var ax = sx > 0 ? startCrop.x : startCrop.x + startCrop.w;
          var ay = sy > 0 ? startCrop.y : startCrop.y + startCrop.h;
          var px = (sx > 0 ? startCrop.x + startCrop.w : startCrop.x) + dx;
          var py = (sy > 0 ? startCrop.y + startCrop.h : startCrop.y) + dy;
          var w = Math.max(30, sx * (px - ax));
          var h = Math.max(30, sy * (py - ay));
          if (ratio) { w = Math.max(w, h * ratio); h = w / ratio; }
          var maxW = sx > 0 ? W - ax : ax;
          var maxH = sy > 0 ? H - ay : ay;
          if (ratio) {
            var k = Math.min(1, maxW / w, maxH / h);
            w = w * k;
            h = w / ratio;
          } else {
            w = Math.min(w, maxW);
            h = Math.min(h, maxH);
          }
          crop = { x: sx > 0 ? ax : ax - w, y: sy > 0 ? ay : ay - h, w: w, h: h };
        }
        paint();
      };
      var onUp = function () {
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
        document.removeEventListener('pointercancel', onUp);
      };
      document.addEventListener('pointermove', onMove);
      document.addEventListener('pointerup', onUp);
      document.addEventListener('pointercancel', onUp);
    });
  }

  ratioBtns.forEach(function (b) {
    b.addEventListener('click', function () {
      ratio = Number(b.getAttribute('data-ed-ratio')) || 0;
      markRatio(ratio);
      if (ratio) applyRatio();
    });
  });

  var screenBtn = document.querySelector('[data-ed-screen]');
  if (screenBtn) {
    screenBtn.addEventListener('click', function () {
      var w = screen.width || window.innerWidth;
      var h = screen.height || window.innerHeight;
      if (!w || !h) return;
      ratio = w / h;
      markRatio(-1);
      applyRatio();
    });
  }

  var resetBtn = document.querySelector('[data-ed-reset]');
  if (resetBtn) {
    resetBtn.addEventListener('click', function () {
      ratio = 0;
      markRatio(0);
      crop = { x: 0, y: 0, w: W, h: H };
      paint();
    });
  }

  var exportBtn = document.querySelector('[data-ed-export]');
  if (exportBtn) {
    exportBtn.addEventListener('click', function () {
      if (!nW || !W) return;
      var sx = Math.round((crop.x / W) * nW);
      var sy = Math.round((crop.y / H) * nH);
      var sw = Math.max(1, Math.round((crop.w / W) * nW));
      var sh = Math.max(1, Math.round((crop.h / H) * nH));
      var cv = document.createElement('canvas');
      cv.width = sw;
      cv.height = sh;
      var c2 = cv.getContext('2d');
      c2.fillStyle = '#000';
      c2.fillRect(0, 0, sw, sh);
      try {
        c2.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
      } catch (e) { return; }
      cv.toBlob(function (blob) {
        if (!blob) return;
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = 'wallpaper-' + photoId + '-' + sw + 'x' + sh + '.jpg';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
      }, 'image/jpeg', 0.92);
    });
  }
})();

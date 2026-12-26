(function () {
  var cfgEl = document.getElementById('pay-cfg');
  if (!cfgEl) return;
  var cfg = {};
  try { cfg = JSON.parse(cfgEl.textContent || '{}'); } catch (e) { return; }

  var modal = document.getElementById('pay-modal');
  var qrEl = document.getElementById('pay-qr');
  var statusEl = document.getElementById('pay-status');
  var titleEl = document.getElementById('pay-title');
  var timer = null;
  var tradeNo = null;

  function stop() {
    if (timer) { clearInterval(timer); timer = null; }
  }

  function close() {
    stop();
    if (modal) modal.hidden = true;
  }

  function poll() {
    stop();
    timer = setInterval(function () {
      fetch('/api/pay/status?no=' + encodeURIComponent(tradeNo), { credentials: 'same-origin' })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          if (d && d.paid) {
            stop();
            if (statusEl) statusEl.textContent = tip > 0 ? '支付成功，感谢支持！' : '支付成功，正在解锁…';
            setTimeout(function () { location.reload(); }, 900);
          }
        })
        .catch(function () {});
    }, 2500);
  }

  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;

    if (t.closest('[data-close]')) { close(); return; }

    var btn = t.closest('[data-channel]');
    if (!btn) return;

    var channel = btn.getAttribute('data-channel');
    var tipSel = btn.closest('[data-tip-panel]') ? document.querySelector('[data-tip-panel] [data-tip-amount].on') : null;
    var tip = tipSel ? Number(tipSel.getAttribute('data-tip-amount')) || 0 : 0;
    btn.disabled = true;
    fetch('/api/pay/create', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ albumId: cfg.albumId, channel: channel, tip: tip })
    })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        btn.disabled = false;
        if (!d || d.error) { alert((d && d.error) || '下单失败'); return; }
        if (d.mode === 'redirect') { location.href = d.url; return; }
        tradeNo = d.outTradeNo;
        if (titleEl) titleEl.textContent = '扫码支付 ' + d.amount;
        if (qrEl) {
          qrEl.innerHTML = '';
          try {
            var q = qrcode(0, 'M');
            q.addData(d.qr);
            q.make();
            qrEl.innerHTML = q.createSvgTag({ cellSize: 5, margin: 2 });
          } catch (err) {
            qrEl.textContent = d.qr;
          }
        }
        if (statusEl) statusEl.textContent = '等待支付…';
        if (modal) modal.hidden = false;
        poll();
      })
      .catch(function () {
        btn.disabled = false;
        alert('下单失败，请稍后再试');
      });
  });
})();

/* ============================================================
   CORE TECH — pagine legali: caricano i testi dal Worker
   ============================================================ */
(function () {
  'use strict';
  var CFG = window.CT_WHEEL_CONFIG || {};
  var API = (CFG.API_BASE || '').replace(/\/$/, '');

  function $(s) { return document.querySelector(s); }
  function esc(v) { return String(v == null ? '' : v); }

  function fmt(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    return isNaN(d) ? '—' : d.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }
  function euro(cents) {
    return (Number(cents || 0) / 100).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
  }

  fetch(API + '/api/public/config', { cache: 'no-store' })
    .then(function (r) { if (!r.ok) throw new Error('config'); return r.json(); })
    .then(function (d) {
      var e = d.event || {};
      var rules = $('#docRules');
      if (rules && e.rulesText) rules.textContent = e.rulesText;
      var privacy = $('#docPrivacy');
      if (privacy && e.privacyText) privacy.textContent = e.privacyText;

      var min = $('#metaMin'); if (min) min.textContent = euro(e.minSpend);
      var minInline = $('#metaMinInline'); if (minInline) minInline.textContent = euro(e.minSpend);
      var period = $('#metaPeriod'); if (period) period.textContent = fmt(e.startsAt) + ' → ' + fmt(e.endsAt);
      var version = $('#metaVersion'); if (version) version.textContent = 'v' + (e.rulesVersion || 1);
      var limit = $('#metaLimit'); if (limit) limit.textContent = (e.maxParticipations || 1) + ' per persona';
      var redeem = $('#metaRedeem'); if (redeem) redeem.textContent = (e.redeemValidDays || 30) + ' giorni';
      var name = $('#eventName'); if (name && e.name) name.textContent = e.name;
      document.querySelectorAll('[data-loading]').forEach(function (el) { el.remove(); });
    })
    .catch(function () {
      document.querySelectorAll('.loading').forEach(function (el) { el.textContent = 'Testo non disponibile in questo momento: il regolamento è comunque consultabile in negozio.'; });
    });

  var form = $('#gdprForm');
  if (form) {
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var msg = $('#gdprMsg');
      var btn = $('#gdprBtn');
      msg.className = 'form-msg';
      msg.textContent = '';
      btn.disabled = true;
      fetch(API + '/api/public/data-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: $('#gdprPhone').value.trim(),
          type: $('#gdprType').value,
          note: $('#gdprNote').value.trim()
        })
      }).then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
        .then(function (res) {
          if (!res.ok || res.d.ok === false) throw new Error(res.d.message || 'Richiesta non inviata.');
          msg.className = 'form-msg ok';
          msg.textContent = res.d.message || 'Richiesta registrata. Il negozio risponderà entro 30 giorni.';
          form.reset();
        })
        .catch(function (e) {
          msg.className = 'form-msg err';
          msg.textContent = e.message || 'Invio non riuscito. Riprova o contatta il negozio.';
        })
        .then(function () { btn.disabled = false; });
    });
  }
})();

/* ============================================================
   CORE TECH — ingressi promozionali in home page
   Banner + modale di Natale + voce di navigazione "Vinci Premi".
   Tutto viene mostrato solo se il backend dichiara l'attività aperta
   (entriesEnabled) e se PROMO_ENABLED non è disattivato.
   ============================================================ */
(function () {
  'use strict';

  var CFG = window.CT_WHEEL_CONFIG || {};
  var host = location.hostname;
  var isLocal = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(host) || /^(192\.168\.|10\.)/.test(host);
  var API = (CFG.API_BASE || (isLocal ? 'http://127.0.0.1:8787' : 'https://coretech-ruota.workers.dev')).replace(/\/$/, '');
  var SESSION_KEY = 'ctw.promo.modal.seen.v1';

  if (CFG.PROMO_ENABLED === false) return;

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function euro(cents) {
    var v = Number(cents || 0) / 100;
    return (v % 1 === 0 ? v.toFixed(0) : v.toFixed(2).replace('.', ',')) + ' €';
  }
  function dateIt(iso) {
    var d = new Date(iso);
    return isNaN(d) ? '' : d.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }
  function ensureCss() {
    if (document.querySelector('link[data-ctp-css]')) return;
    var l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = '/ruota/promo.css';
    l.setAttribute('data-ctp-css', '1');
    document.head.appendChild(l);
  }

  var ARROW = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17 17 7M7 7h10v10"/></svg>';
  var WHEEL = '<div class="ctp-wheel-ico" aria-hidden="true"><b>GIRA</b></div>';

  function addNavLink() {
    var nav = document.getElementById('primary-navigation');
    if (nav && !nav.querySelector('.ctp-nav-link')) {
      var a = document.createElement('a');
      a.className = 'ctp-nav-link';
      a.href = '/ruota';
      a.textContent = 'Vinci Premi';
      a.setAttribute('data-ctp', 'nav');
      nav.appendChild(a);
      return;
    }
    // Home "3D" del sito: non ha la navigazione completa, quindi la voce
    // viene aggiunta nella barra in alto accanto al cambio vista.
    var topbar = document.querySelector('.topbar');
    if (topbar && !topbar.querySelector('.ctp-top-link')) {
      var t = document.createElement('a');
      t.className = 'ctp-top-link';
      t.href = '/ruota';
      t.textContent = 'Vinci Premi';
      t.setAttribute('data-ctp', 'nav');
      var sw = topbar.querySelector('.switch');
      if (sw) topbar.insertBefore(t, sw);
      else topbar.appendChild(t);
    }
  }

  function addBanner(ev, promo, minTxt) {
    var hero = document.querySelector('.hero') || document.querySelector('main .section-wrap');
    if (!hero || document.querySelector('[data-ctp="banner"]')) return;
    var wrap = document.createElement('div');
    wrap.className = 'ctp-banner-wrap';
    wrap.setAttribute('data-ctp', 'banner');
    wrap.innerHTML =
      '<div class="ctp-banner">' +
        WHEEL +
        '<div class="ctp-banner-copy">' +
          '<span class="ctp-eyebrow"><i></i>Grande Inaugurazione · Natale</span>' +
          '<h3>' + esc(promo.headline || 'GRANDE INAUGURAZIONE') + ' — <em>' + esc(promo.sub || 'RUOTA DELLA FORTUNA DI NATALE') + '</em></h3>' +
          '<p>' + esc(promo.line || ('Con una spesa minima di ' + minTxt + ', gira la ruota e vinci fantastici premi!')) + '</p>' +
          '<div class="ctp-banner-meta">' +
            '<span><b>' + esc(promo.badge || '100% VINCENTE!') + '</b></span>' +
            '<span>Spesa minima <b>' + esc(minTxt) + '</b></span>' +
            '<span>' + esc(promo.note || 'Una sola partecipazione per persona.') + '</span>' +
          '</div>' +
        '</div>' +
        '<a class="ctp-cta" href="/ruota">' + esc(promo.cta || 'GIRA E VINCI') + ' ' + ARROW + '</a>' +
      '</div>';
    if (hero.nextSibling) hero.parentNode.insertBefore(wrap, hero.nextSibling);
    else hero.parentNode.appendChild(wrap);
  }

  function addModal(ev, promo, minTxt) {
    if (promo.modal === false) return;
    try { if (sessionStorage.getItem(SESSION_KEY)) return; } catch (e) {}

    var ends = dateIt(ev.endsAt);
    var modal = document.createElement('div');
    modal.className = 'ctp-modal';
    modal.setAttribute('data-ctp', 'modal');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'ctpModalTitle');
    modal.innerHTML =
      '<div class="ctp-dialog">' +
        '<button type="button" class="ctp-close" aria-label="Chiudi la promozione">×</button>' +
        '<div class="ctp-modal-wheel" aria-hidden="true"><b>GIRA</b></div>' +
        '<div class="ctp-modal-kicker">Natale 2026 · CORE TECH Brescia</div>' +
        '<h2 id="ctpModalTitle">' + esc(promo.headline || 'GRANDE INAUGURAZIONE') + '<em>' + esc(promo.sub || 'RUOTA DELLA FORTUNA DI NATALE') + '</em></h2>' +
        '<p class="ctp-line">' + esc(promo.line || ('Con una spesa minima di ' + minTxt + ', gira la ruota e vinci fantastici premi!')) + '</p>' +
        '<div class="ctp-badges">' +
          '<span class="ctp-badge hot">' + esc(promo.badge || '100% VINCENTE!') + '</span>' +
          '<span class="ctp-badge">Spesa minima ' + esc(minTxt) + '</span>' +
        '</div>' +
        '<a class="ctp-modal-cta" href="/ruota">' + esc(promo.cta || 'GIRA E VINCI') + ' ' + ARROW + '</a>' +
        '<p class="ctp-small">' + esc(promo.note || 'Una sola partecipazione per persona.') +
          (ends ? ' · Fino al ' + esc(ends) : '') +
          ' · <a href="/ruota-regole">Regolamento</a> · <a href="/ruota-privacy">Privacy</a></p>' +
      '</div>';
    document.body.appendChild(modal);

    var dialog = modal.querySelector('.ctp-dialog');
    var closeBtn = modal.querySelector('.ctp-close');
    var lastFocus = document.activeElement;
    var scrollY = window.scrollY;

    function close() {
      try { sessionStorage.setItem(SESSION_KEY, '1'); } catch (e) {}
      modal.classList.remove('is-open');
      document.documentElement.style.overflow = '';
      document.body.style.overflow = '';
      window.removeEventListener('keydown', onKey);
      setTimeout(function () {
        if (modal.parentNode) modal.parentNode.removeChild(modal);
        if (lastFocus && lastFocus.focus) { try { lastFocus.focus(); } catch (e) {} }
        else window.scrollTo(0, scrollY);
      }, 300);
    }
    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      if (e.key === 'Tab') {
        var f = dialog.querySelectorAll('button, a[href]');
        if (!f.length) return;
        var first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    }

    closeBtn.addEventListener('click', close);
    modal.addEventListener('click', function (e) { if (e.target === modal) close(); });
    modal.querySelector('.ctp-modal-cta').addEventListener('click', function () {
      try { sessionStorage.setItem(SESSION_KEY, '1'); } catch (e) {}
    });
    window.addEventListener('keydown', onKey);

    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    setTimeout(function () {
      modal.classList.add('is-open');
      closeBtn.focus();
    }, 650);
  }

  fetch(API + '/api/public/config', { cache: 'no-store' })
    .then(function (r) { if (!r.ok) throw new Error('config'); return r.json(); })
    .then(function (d) {
      var ev = (d && d.event) || {};
      if (!ev.entriesEnabled) return;
      if (ev.state === 'closed') return;
      if (ev.endsAt && new Date(ev.endsAt).getTime() < Date.now()) return;

      var promo = ev.promo || {};
      var minTxt = euro(ev.minSpend || 1500);
      ensureCss();
      addNavLink();
      if (promo.banner !== false) addBanner(ev, promo, minTxt);
      addModal(ev, promo, minTxt);
    })
    .catch(function () { /* la home resta esattamente com'era */ });
})();

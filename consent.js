/* CORE TECH — consenso cookie + Google Consent Mode v2
   GTM/GA4 non vengono caricati finché il visitatore non accetta esplicitamente:
   in questo modo prima del consenso non parte nessuna richiesta a Google.
   Va caricato (sync) nell'<head> di ogni pagina. */
(function () {
  var KEY = 'ct_consent';
  var GTM_ID = 'GTM-MWT7698L';
  var dl = (window.dataLayer = window.dataLayer || []);
  function gtag() { dl.push(arguments); }

  var choice = null;
  try { choice = localStorage.getItem(KEY); } catch (e) {}
  var granted = choice === 'granted';

  /* stato di consenso: tutto negato finché non c'è un "sì" */
  gtag('consent', 'default', {
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
    analytics_storage: granted ? 'granted' : 'denied',
    functionality_storage: 'granted',
    security_storage: 'granted'
  });
  gtag('set', 'ads_data_redaction', true);
  gtag('set', 'url_passthrough', true);

  var loaded = false;
  function loadGTM() {
    if (loaded) return;
    loaded = true;
    /* stesso evento che spinge lo snippet ufficiale: senza `gtm.js` i trigger
       "Page View / All Pages" del contenitore non partono */
    dl.push({ 'gtm.start': new Date().getTime(), event: 'gtm.js' });
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtm.js?id=' + GTM_ID;
    document.head.appendChild(s);
  }

  function dropAnalyticsCookies() {
    var host = location.hostname.replace(/^www\./, '');
    var domains = ['', '; domain=' + host, '; domain=.' + host];
    var names = document.cookie.split(';').map(function (c) { return c.split('=')[0].trim(); })
      .filter(function (n) { return /^_(ga|gid|gat)/.test(n); });
    names.forEach(function (n) {
      domains.forEach(function (d) {
        document.cookie = n + '=; Max-Age=0; path=/' + d;
      });
    });
  }

  function decide(ok) {
    try {
      localStorage.setItem(KEY, ok ? 'granted' : 'denied');
      localStorage.setItem(KEY + '_at', String(Date.now()));
    } catch (e) {}
    gtag('consent', 'update', {
      ad_storage: ok ? 'granted' : 'denied',
      ad_user_data: ok ? 'granted' : 'denied',
      ad_personalization: ok ? 'granted' : 'denied',
      analytics_storage: ok ? 'granted' : 'denied'
    });
    dl.push({ event: ok ? 'ct_consent_granted' : 'ct_consent_denied' });
    if (ok) {
      granted = true;
      loadGTM();          /* da qui GTM parte e invia la page_view */
    } else {
      granted = false;
      dropAnalyticsCookies();
    }
    close();
  }

  var box = null;
  function close() {
    if (box && box.parentNode) box.parentNode.removeChild(box);
    box = null;
    document.documentElement.classList.remove('ct-consent-open');
  }

  function open() {
    if (box) return;
    if (!document.body) { document.addEventListener('DOMContentLoaded', open); return; }

    if (!document.getElementById('ct-consent-style')) {
      var st = document.createElement('style');
      st.id = 'ct-consent-style';
      st.textContent = [
        '.ct-consent{position:fixed;left:0;right:0;bottom:0;z-index:2147483000;padding:14px 14px calc(14px + env(safe-area-inset-bottom));',
        'display:flex;justify-content:center;pointer-events:none;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}',
        '.ct-consent__card{pointer-events:auto;width:100%;max-width:760px;box-sizing:border-box;',
        'background:linear-gradient(135deg,rgba(16,38,72,.97),rgba(8,22,46,.98));border:1px solid rgba(126,182,255,.38);',
        'border-radius:16px;padding:18px 20px;color:#e7eefc;box-shadow:0 18px 48px rgba(2,10,26,.55);backdrop-filter:blur(6px)}',
        '.ct-consent__title{margin:0 0 6px;font-size:15px;font-weight:700;letter-spacing:.2px;color:#fff}',
        '.ct-consent__txt{margin:0;font-size:13.5px;line-height:1.55;color:#b9c9e6}',
        '.ct-consent__txt a{color:#9dc4ff;text-decoration:underline}',
        '.ct-consent__row{display:flex;flex-wrap:wrap;gap:10px;margin-top:14px;align-items:center}',
        '.ct-consent__btn{appearance:none;border:1px solid transparent;border-radius:999px;padding:10px 20px;font-size:13.5px;font-weight:600;cursor:pointer;',
        'font-family:inherit;transition:transform .12s ease,filter .12s ease}',
        '.ct-consent__btn:active{transform:scale(.98)}',
        '.ct-consent__btn--ok{background:linear-gradient(135deg,#2f7dfb,#1b5fd0);color:#fff;box-shadow:0 8px 20px rgba(31,96,214,.38)}',
        '.ct-consent__btn--ok:hover{filter:brightness(1.08)}',
        '.ct-consent__btn--no{background:transparent;border-color:rgba(150,180,220,.42);color:#d5e2f7}',
        '.ct-consent__btn--no:hover{background:rgba(126,182,255,.12)}',
        '.ct-consent__more{margin-left:auto;font-size:12.5px;color:#9dc4ff}',
        'html.ct-consent-open .stage-note{display:none!important}',
        'html.ct-consent-open .zoom-reset{bottom:190px!important}',
        '@media(max-width:520px){.ct-consent__card{padding:15px 15px}.ct-consent__row{gap:8px}.ct-consent__btn{padding:10px 16px;flex:1 1 auto}.ct-consent__more{margin:2px 0 0}}'
      ].join('');
      document.head.appendChild(st);
    }

    box = document.createElement('div');
    box.className = 'ct-consent';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Preferenze cookie');
    box.innerHTML =
      '<div class="ct-consent__card">' +
        '<p class="ct-consent__title">Cookie e statistiche</p>' +
        '<p class="ct-consent__txt">I cookie tecnici sono sempre attivi. Con il tuo consenso carichiamo ' +
        '<strong>Google Analytics</strong> per capire quali pagine funzionano meglio: senza consenso non partono ' +
        'richieste a Google e non viene salvato nulla. Dettagli nella <a href="/cookie/">cookie policy</a>.</p>' +
        '<div class="ct-consent__row">' +
          '<button type="button" class="ct-consent__btn ct-consent__btn--ok" data-ct="yes">Accetta tutti</button>' +
          '<button type="button" class="ct-consent__btn ct-consent__btn--no" data-ct="no">Solo necessari</button>' +
          '<a class="ct-consent__more" href="/cookie/">Preferenze</a>' +
        '</div>' +
      '</div>';
    document.body.appendChild(box);
    document.documentElement.classList.add('ct-consent-open');

    box.addEventListener('click', function (e) {
      var b = e.target.closest('[data-ct]');
      if (!b) return;
      e.preventDefault();
      decide(b.getAttribute('data-ct') === 'yes');
    });
  }

  /* riapri il banner (link "gestisci le tue preferenze" nella cookie policy) */
  window.ctOpenConsent = function () {
    try { localStorage.removeItem(KEY); } catch (e) {}
    close();
    open();
  };
  window.ctConsent = function () {
    var v = null; try { v = localStorage.getItem(KEY); } catch (e) {}
    return v || 'unset';
  };

  if (granted) loadGTM();

  if (!choice) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', open);
    else open();
  }
})();

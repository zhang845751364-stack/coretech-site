/* ============================================================
   Configurazione del front-end Ruota
   - API_BASE: indirizzo del Worker (backend di sorteggio)
   - Prima della messa online sostituire PROD_API_BASE con
     l'indirizzo del Worker pubblicato su Cloudflare.
   ============================================================ */
(function () {
  var host = location.hostname;
  var isProd = /(^|\.)coretechbrescia\.it$/i.test(host) || /(^|\.)coretechbrescia\.it$/i.test(location.host);
  var isLocal = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(host) || /^(192\.168\.|10\.)/.test(host);
  // Anteprima da telefono tramite tunnel (Cloudflare / Serveo) o Worker di anteprima:
  // front-end e API sulla stessa origine.
  var isTunnel = /\.(trycloudflare\.com|serveousercontent\.com|pinggy\.link|pinggy\.io)$/i.test(host)
    || /^coretech-ruota-preview\./i.test(host);
  var apiBase = isTunnel ? location.origin
    : (isProd ? 'https://coretech-ruota.coretech-brescia-2026.workers.dev'
      : (isLocal ? 'http://127.0.0.1:8787' : 'https://coretech-ruota.coretech-brescia-2026.workers.dev'));

  window.CT_WHEEL_CONFIG = {
    // Worker API di produzione (account Cloudflare coretech-brescia-2026)
    PROD_API_BASE: 'https://coretech-ruota.coretech-brescia-2026.workers.dev',
    LOCAL_API_BASE: 'http://127.0.0.1:8787',
    API_BASE: apiBase,
    SITE_BASE: isTunnel ? location.origin : 'https://coretechbrescia.it',
    // interruttore di emergenza per gli ingressi in home page (banner + modale)
    PROMO_ENABLED: true,
    VOUCHER_PREFIX: 'CT'
  };
})();

/* ============================================================
   CORE TECH — Backoffice Ruota della Fortuna
   Tutta la logica gira sul Worker: qui solo interfaccia e
   chiamate autenticate. Nessun calcolo delle probabilità.
   ============================================================ */
(function () {
  'use strict';

  var CFG = window.CT_WHEEL_CONFIG || {};
  var API = (CFG.API_BASE || '').replace(/\/$/, '');
  var TOKEN_KEY = 'ctw.admin.token';
  var token = sessionStorage.getItem(TOKEN_KEY) || '';
  var admin = null;
  var view = 'dashboard';
  var pendingPrefill = null;

  var state = {
    prizes: [],
    settings: null,
    codesPage: 0,
    codesQuery: { status: 'all', q: '' },
    winsPage: 0,
    winsQuery: { status: 'all', q: '' },
    testCode: '',
    lastScan: '',
    wheelPrizes: []
  };

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function euro(cents) {
    var n = Number(cents || 0) / 100;
    return n.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
  }
  function pct(bp) { return (Number(bp || 0) / 100).toLocaleString('it-IT', { maximumFractionDigits: 2 }) + '%'; }
  function dt(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d)) return '—';
    return d.toLocaleString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  function dshort(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    return isNaN(d) ? '—' : d.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' });
  }
  function toLocalInput(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d)) return '';
    var p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function fromLocalInput(v) {
    if (!v) return null;
    var d = new Date(v);
    return isNaN(d) ? null : d.toISOString();
  }
  function todayIso() { return new Date().toISOString().slice(0, 10); }

  /* ---------------- rete ---------------- */
  function authHeaders(extra) {
    var h = extra || {};
    if (token) h.Authorization = 'Bearer ' + token;
    return h;
  }

  function api(path, opts) {
    opts = opts || {};
    var init = { method: opts.method || 'GET', headers: authHeaders({}), cache: 'no-store' };
    if (opts.body !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(opts.body);
    }
    if (opts.form) {
      init.headers = authHeaders({});
      init.body = opts.form;
    }
    return fetch(API + path, init).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : {}; } catch (e) { data = { ok: false, message: text || 'Risposta non valida.' }; }
        if (res.status === 401) {
          clearSession();
          showLogin();
          throw makeErr({ code: 'unauthorized', message: 'Sessione scaduta: accedi di nuovo.' });
        }
        if (!res.ok || data.ok === false) throw makeErr(data);
        return data;
      });
    });
  }
  function makeErr(data) {
    var e = new Error(data.message || data.error || 'Operazione non riuscita.');
    e.code = data.code || 'error';
    e.data = data;
    return e;
  }
  function apiBlob(path) {
    return fetch(API + path, { headers: authHeaders({}), cache: 'no-store' }).then(function (res) {
      if (!res.ok) {
        return res.text().then(function (t) {
          var d = null; try { d = JSON.parse(t); } catch (e) {}
          throw makeErr(d || { message: 'Download non riuscito.' });
        });
      }
      return res.blob();
    });
  }

  function toast(msg, kind) {
    var root = $('#toastRoot');
    var el = document.createElement('div');
    el.className = 'toast ' + (kind || 'ok');
    el.textContent = msg;
    root.appendChild(el);
    setTimeout(function () {
      el.classList.add('is-out');
      setTimeout(function () { el.remove(); }, 260);
    }, 3600);
  }

  /* ---------------- sessione ---------------- */
  function clearSession() {
    token = '';
    admin = null;
    sessionStorage.removeItem(TOKEN_KEY);
  }
  function showLogin() {
    $('#appView').hidden = true;
    $('#loginView').hidden = false;
    var err = $('#loginError');
    err.hidden = true;
    setTimeout(function () { $('#loginEmail').focus(); }, 50);
  }
  function showApp() {
    $('#loginView').hidden = true;
    $('#appView').hidden = false;
    $('#sideAdmin').textContent = admin ? admin.email + ' · ' + admin.role : '';
    setTab(view === 'dashboard' ? 'dashboard' : view, true);
    if (pendingPrefill) applyPrefill(pendingPrefill);
    else {
      try {
        if (window.parent !== window) window.parent.postMessage({ type: 'coretech-ruota-ready' }, '*');
      } catch (e) {}
    }
  }

  $('#loginForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var btn = $('#loginBtn');
    var err = $('#loginError');
    err.hidden = true;
    btn.disabled = true;
    btn.textContent = 'Verifica…';
    api('/api/admin/login', {
      method: 'POST',
      body: { email: $('#loginEmail').value.trim(), password: $('#loginPassword').value }
    }).then(function (data) {
      token = data.token;
      admin = data.admin;
      sessionStorage.setItem(TOKEN_KEY, token);
      $('#loginPassword').value = '';
      showApp();
      toast('Accesso effettuato.', 'ok');
    }).catch(function (e) {
      err.textContent = e.message;
      err.hidden = false;
    }).then(function () {
      btn.disabled = false;
      btn.textContent = 'Entra nel backoffice';
    });
  });

  $('#logoutBtn').addEventListener('click', function () {
    api('/api/admin/logout', { method: 'POST' }).catch(function () {}).then(function () {
      clearSession();
      showLogin();
    });
  });

  /* ---------------- navigazione ---------------- */
  var TITLES = {
    dashboard: ['Dashboard', 'Panoramica dell’attività'],
    codici: ['Codici', 'Genera e controlla i codici monouso'],
    premi: ['Premi', 'Catalogo, probabilità e magazzino'],
    riscatto: ['Riscatto', 'Verifica e consegna dei premi'],
    partecipanti: ['Partecipanti', 'Registro delle partecipazioni'],
    impostazioni: ['Impostazioni', 'Regole, ingressi e configurazione'],
    test: ['Modalità test', 'Collaudo isolato dai dati reali'],
    registro: ['Registro', 'Audit delle operazioni e richieste GDPR']
  };

  function setTab(tab, silent) {
    if (!TITLES[tab]) tab = 'dashboard';
    view = tab;
    $$('.nav-item').forEach(function (b) { b.classList.toggle('is-active', b.dataset.tab === tab); });
    $$('.view').forEach(function (v) { v.classList.toggle('is-active', v.dataset.view === tab); });
    $('#pageTitle').textContent = TITLES[tab][0];
    $('#pageSub').textContent = TITLES[tab][1];
    $('#sideNav').classList.remove('is-open');
    if (location.hash !== '#/' + tab) history.replaceState(null, '', '#/' + tab);
    if (silent) { loadFor(tab, true); return; }
    loadFor(tab);
  }

  $$('.nav-item').forEach(function (b) {
    b.addEventListener('click', function () { setTab(b.dataset.tab); });
  });
  $('#sideToggle').addEventListener('click', function () { $('#sideNav').classList.toggle('is-open'); });
  $('#refreshBtn').addEventListener('click', function () { loadFor(view); toast('Dati aggiornati.', 'ok'); });

  function loadFor(tab, silent) {
    if (tab === 'dashboard') loadDashboard();
    if (tab === 'codici') loadCodes(true);
    if (tab === 'premi') loadPrizes();
    if (tab === 'riscatto') loadPending();
    if (tab === 'partecipanti') loadWins(true);
    if (tab === 'impostazioni') loadSettings();
    if (tab === 'test') loadTest();
    if (tab === 'registro') { loadLogs(); loadDataRequests(); }
    if (!silent) refreshHeader();
  }

  function refreshHeader() {
    api('/api/admin/me').then(function (d) {
      admin = d.admin;
      var s = d.settings;
      $('#testChip').hidden = !s.testMode;
      var chip = $('#statusChip');
      var map = { draft: ['BOZZA', 'is-draft'], live: ['ATTIVA', 'is-live'], closed: ['CHIUSA', 'is-closed'] };
      var m = map[s.status] || ['—', ''];
      chip.textContent = m[0];
      chip.className = 'chip ' + m[1];
      $('#sideStatus').className = 'side-status ' + m[1];
      $('#sideStatusText').textContent = m[0] + (s.rulesLocked ? ' · REGOLE BLOCCATE' : ' · REGOLE APERTE');
      $('#sideAdmin').textContent = admin.email + ' · ' + admin.role;
    }).catch(function () {});
  }

  /* ---------------- modal ---------------- */
  function openModal(opts) {
    closeModal();
    var back = document.createElement('div');
    back.className = 'modal-back';
    back.innerHTML =
      '<div class="modal-card" role="dialog" aria-modal="true" aria-label="' + esc(opts.title) + '">' +
        '<div class="modal-head"><h2>' + esc(opts.title) + '</h2><button class="modal-close" type="button" aria-label="Chiudi">×</button></div>' +
        '<div class="modal-body">' + opts.body + '</div>' +
        (opts.foot ? '<div class="modal-foot">' + opts.foot + '</div>' : '') +
      '</div>';
    $('#modalRoot').appendChild(back);
    back.addEventListener('click', function (ev) { if (ev.target === back) closeModal(); });
    $('.modal-close', back).addEventListener('click', closeModal);
    if (opts.onOpen) opts.onOpen(back);
    return back;
  }
  function closeModal() {
    var root = $('#modalRoot');
    if (root.firstChild) root.innerHTML = '';
  }

  /* ---------------- QR ---------------- */
  function qrSvg(text, cell) {
    var qr = window.qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    return qr.createSvgTag({ cellSize: cell || 5, margin: 2, scalable: true });
  }
  function publicBase() {
    var h = location.hostname;
    if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(h)) return location.origin;
    return (CFG.SITE_BASE || 'https://coretechbrescia.it').replace(/\/$/, '');
  }
  function wheelUrl(code) { return publicBase() + '/ruota?c=' + encodeURIComponent(code); }

  /* ============================================================
     DASHBOARD
     ============================================================ */
  function loadDashboard() {
    api('/api/admin/dashboard').then(renderDashboard).catch(function (e) { toast(e.message, 'err'); });
  }

  function renderDashboard(d) {
    var s = d.stats;
    var warnings = d.warnings || [];
    $('#dashWarnings').innerHTML = warnings.map(function (w) {
      return '<div class="notice notice-' + (w.level === 'error' ? 'error' : w.level === 'warn' ? 'warn' : 'info') + '">' + esc(w.text) + '</div>';
    }).join('');

    var cards = [
      ['Partecipanti oggi', s.participantsToday, 'sorteggi registrati oggi'],
      ['Partecipanti totali', s.participantsTotal, 'dall’inizio dell’attività'],
      ['Spesa oggi', euro(s.spendToday), 'scontrini collegati'],
      ['Spesa totale', euro(s.spendTotal), 'cumulato attività'],
      ['Codici emessi', s.codesTotal, s.codesToday + ' oggi'],
      ['Codici non usati', s.codesUnused, s.codesUsed + ' usati · ' + s.codesRevoked + ' annullati'],
      ['Premi assegnati', s.prizesAwarded, s.testWins + ' prove di test escluse'],
      ['Premi riscattati', s.redeemed, s.unredeemed + ' ancora da ritirare'],
      ['Scorte disponibili', s.stockRemaining, 'pezzi fisici + buoni'],
      ['Costo premi assegnati', euro(s.awardedCost), 'solo premi fisici'],
      ['Costo scorte residue', euro(s.stockCost), 'valore a magazzino'],
      ['Capienza stimata', s.capacity, 'sorteggi sostenibili']
    ];
    $('#dashKpis').innerHTML = cards.map(function (c, i) {
      var cls = i === 9 ? ' is-gold' : (i === 7 ? ' is-green' : '');
      return '<div class="kpi' + cls + '"><div class="kpi-label">' + esc(c[0]) + '</div><div class="kpi-value">' + esc(c[1]) + '</div><div class="kpi-sub">' + esc(c[2]) + '</div></div>';
    }).join('');

    var usedPct = Math.max(0, Math.min(100, s.budgetUsedPct || 0));
    $('#dashBudgetBar').style.width = usedPct + '%';
    $('#dashBudgetLabel').textContent = euro(s.budgetUsed) + ' / ' + euro(s.budget);
    $('#dashBudgetLegend').innerHTML =
      '<span>Premi fisici <b>' + euro(s.awardedCost) + '</b></span>' +
      '<span>Buoni emessi <b>' + euro(s.couponLiability) + '</b></span>' +
      '<span>Scorte residue <b>' + euro(s.stockCost) + '</b></span>' +
      '<span>Utilizzo budget <b>' + usedPct.toLocaleString('it-IT') + '%</b></span>';

    // grafico 14 giorni
    var days = [];
    var dailyMap = {};
    (d.daily || []).forEach(function (r) { dailyMap[r.d] = r; });
    for (var i = 13; i >= 0; i--) {
      var dt0 = new Date(Date.now() - i * 86400000);
      var key = dt0.toISOString().slice(0, 10);
      days.push({ key: key, label: dt0.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' }), n: dailyMap[key] ? dailyMap[key].n : 0 });
    }
    var max = Math.max.apply(null, [1].concat(days.map(function (x) { return x.n; })));
    $('#dashChart').innerHTML = days.map(function (x) {
      var h = Math.round((x.n / max) * 100);
      return '<div class="bar-col" title="' + esc(x.label + ': ' + x.n + ' partecipazioni') + '">' +
        '<div class="bar' + (x.n ? '' : ' is-empty') + '" style="height:' + Math.max(4, h) + '%"></div>' +
        '<span class="bar-label">' + esc(x.label.slice(0, 5)) + '</span></div>';
    }).join('');

    var prizes = d.prizes || [];
    $('#dashPrizeBody').innerHTML = prizes.map(function (p) {
      var low = p.lowStock ? ' <span class="badge warn">scorte basse</span>' : '';
      return '<tr>' +
        '<td><strong>' + esc(p.name || p.code) + '</strong>' + (p.isSuper ? ' <span class="badge warn">super</span>' : '') + '</td>' +
        '<td>' + p.weight / 100 + '%</td>' +
        '<td>' + p.won + '</td>' +
        '<td>' + (p.actualShare || 0) + '%</td>' +
        '<td>' + p.redeemed + '</td>' +
        '<td>' + p.stockRemaining + ' / ' + p.stockInitial + low + '</td>' +
        '<td>' + euro(p.stockRemaining * p.costCents) + '</td>' +
      '</tr>';
    }).join('') || '<tr><td colspan="7" class="empty">Nessun premio configurato.</td></tr>';

    $('#dashMeta').textContent = d.event.rulesLocked ? 'Regole bloccate · ' + (d.event.testMode ? 'test attivo' : 'test spento') : 'Regole non ancora bloccate';
    refreshHeader();
  }

  /* ============================================================
     CODICI
     ============================================================ */
  var otpState = { id: '', waUrl: '', phoneRaw: '' };

  function setBusy(btn, busy, busyText, normalText) {
    if (!btn) return;
    btn.disabled = busy;
    btn.textContent = busy ? busyText : normalText;
  }

  function hideOtpPanel() {
    otpState = { id: '', waUrl: '', phoneRaw: '' };
    $('#otpBox').hidden = true;
    $('#codeSubmit').hidden = false;
    $('#otpCode').value = '';
    $('#otpError').hidden = true;
    $('#otpMeta').textContent = '';
    $('#otpWaHint').innerHTML = '';
  }

  function applyPrefill(data) {
    if (!admin || !data) return;
    var p = data;
    pendingPrefill = null;
    setTab('codici');
    hideOtpPanel();
    if (p.spend != null && p.spend !== '') $('#codeSpend').value = p.spend;
    if (p.ticketNo) $('#codeTicket').value = p.ticketNo;
    if (p.customerName) $('#codeName').value = p.customerName;
    $('#codePhone').value = '';
    $('#codeNote').value = '';
    setTimeout(function () { $('#codePhone').focus(); }, 120);
  }

  window.addEventListener('message', function (ev) {
    if (ev.source !== window.parent) return;
    var d = ev.data || {};
    if (d.type !== 'coretech-ruota-prefill') return;
    pendingPrefill = {
      spend: d.spend == null ? '' : d.spend,
      ticketNo: d.ticketNo == null ? '' : String(d.ticketNo),
      customerName: d.customerName == null ? '' : String(d.customerName)
    };
    if (admin) applyPrefill(pendingPrefill);
  });

  function sendOtpCode() {
    var err = $('#codeError');
    err.hidden = true;
    $('#otpError').hidden = true;
    var spend = $('#codeSpend').value;
    var ticket = $('#codeTicket').value.trim();
    var name = $('#codeName').value.trim();
    var phone = $('#codePhone').value.trim();
    if (!spend || !ticket || !name || !phone) {
      err.textContent = 'Compila importo, scontrino, nome e telefono WhatsApp del cliente.';
      err.hidden = false;
      return;
    }
    var btn = $('#codeSubmit');
    setBusy(btn, true, 'Invio in corso…', 'Invia codice WhatsApp');
    api('/api/admin/otp/send', {
      method: 'POST',
      body: {
        spend: spend,
        ticketNo: ticket,
        name: name,
        phone: phone,
        note: $('#codeNote').value.trim()
      }
    }).then(function (d) {
      otpState = { id: d.otpId, waUrl: d.waUrl, phoneRaw: phone };
      $('#otpBox').hidden = false;
      $('#codeSubmit').hidden = true;
      $('#otpMeta').textContent = 'Codice inviato a ' + (d.phone || phone) + ' · scade ' + dt(d.expiresAt) + '. Chiedi al cliente il codice ricevuto e inseriscilo qui sotto.';
      $('#otpWaHint').innerHTML = '<a href="' + esc(d.waUrl) + '" target="_blank" rel="noopener">Apri WhatsApp e invia il codice</a> — se WhatsApp non si è aperto automaticamente, tocca questo link.';
      $('#otpCode').value = '';
      $('#otpCode').focus();
      try { window.open(d.waUrl, '_blank'); } catch (e) {}
      toast('Codice di verifica pronto: invialo su WhatsApp.', 'ok');
    }).catch(function (e) {
      err.textContent = e.message;
      err.hidden = false;
    }).then(function () {
      setBusy(btn, false, 'Invio in corso…', 'Invia codice WhatsApp');
    });
  }

  $('#codeForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    if (otpState.id) {
      $('#otpVerify').click();
      return;
    }
    sendOtpCode();
  });
  $('#otpCode').addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      $('#otpVerify').click();
    }
  });

  $('#otpResend').addEventListener('click', function () {
    sendOtpCode();
  });

  $('#otpVerify').addEventListener('click', function () {
    var err = $('#otpError');
    err.hidden = true;
    var code = $('#otpCode').value.replace(/\D/g, '');
    if (!otpState.id) {
      err.textContent = 'Invia prima il codice su WhatsApp.';
      err.hidden = false;
      return;
    }
    if (code.length !== 6) {
      err.textContent = 'Inserisci le 6 cifre del codice ricevuto su WhatsApp.';
      err.hidden = false;
      return;
    }
    var btn = $('#otpVerify');
    setBusy(btn, true, 'Verifica…', 'Verifica e genera coupon');
    api('/api/admin/otp/verify', {
      method: 'POST',
      body: { otpId: otpState.id, code: code }
    }).then(function (d) {
      showCodeResult(d.code, otpState.phoneRaw);
      hideOtpPanel();
      $('#codeForm').reset();
      loadCodes(true);
      toast('Numero verificato. Coupon generato: ' + d.code.code, 'ok');
    }).catch(function (e) {
      var msg = e.message;
      if (e.data && e.data.attemptsRemaining != null) msg += ' Tentativi rimasti: ' + e.data.attemptsRemaining + '.';
      err.textContent = msg;
      err.hidden = false;
    }).then(function () {
      setBusy(btn, false, 'Verifica…', 'Verifica e genera coupon');
    });
  });

  var lastCode = null;
  var lastCodePhone = '';
  function showCodeResult(c, phone) {
    lastCode = c;
    lastCodePhone = phone || '';
    $('#codeResult').hidden = false;
    $('#codeResultMeta').textContent = 'Scontrino ' + (c.ticketNo || '—') + ' · ' + euro(c.spendCents) + ' · scade ' + dt(c.expiresAt) + (c.customerName ? ' · ' + c.customerName : '') + (c.phone ? ' · ' + c.phone : '');
    $('#codeQr').innerHTML = qrSvg(wheelUrl(c.code), 6);
    $('#codeValue').textContent = c.code;
    if (window.innerWidth < 900) $('#codeResult').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  $('#codeResultClose').addEventListener('click', function () { $('#codeResult').hidden = true; });
  $('#codeNew').addEventListener('click', function () {
    $('#codeResult').hidden = true;
    hideOtpPanel();
    $('#codeForm').reset();
    $('#codeSpend').focus();
  });
  $('#codePrint').addEventListener('click', function () { if (lastCode) printVoucher(lastCode); });
  var codeWaBtn = $('#codeWa');
  if (codeWaBtn) codeWaBtn.addEventListener('click', function () {
    if (!lastCode) return;
    if (!lastCodePhone) toast('Numero non inserito: scegli il contatto dentro WhatsApp.', 'warn');
    openWhatsApp(codeWaText(lastCode), lastCodePhone);
  });
  $('#codeFull').addEventListener('click', function () {
    if (!lastCode) return;
    openModal({
      title: 'Tagliando ' + lastCode.code,
      body: '<div class="modal-qr">' + qrSvg(wheelUrl(lastCode.code), 9) + '<div class="code-big">' + esc(lastCode.code) + '</div>' +
        '<p class="muted" style="text-align:center">Scontrino ' + esc(lastCode.ticketNo || '—') + ' · ' + euro(lastCode.spendCents) + '</p></div>',
      foot: '<button class="btn btn-primary" id="mPrint" type="button">Stampa</button><button class="btn btn-ghost" type="button" onclick="document.getElementById(\'modalRoot\').innerHTML=\'\'">Chiudi</button>',
      onOpen: function (back) {
        $('#mPrint', back).addEventListener('click', function () { printVoucher(lastCode); });
      }
    });
  });

  function printVoucher(c) {
    var w = window.open('', '_blank', 'width=440,height=900');
    if (!w) { toast('Consenti l’apertura delle finestre per stampare.', 'warn'); return; }
    w.document.write('<!doctype html><html lang="it"><head><meta charset="utf-8"><title>Tagliando ' + esc(c.code) + '</title>' +
      '<style>' +
      '@page{size:80mm auto;margin:4mm}' +
      'html,body{margin:0;padding:0;background:#fff;color:#000}' +
      'body{width:72mm;margin:0 auto;font-family:Arial,Helvetica,sans-serif;text-align:center;font-size:8.5pt;line-height:1.35}' +
      '.brand{font-size:7.5pt;letter-spacing:2px;font-weight:700;margin-top:2mm}' +
      '.title{font-size:13pt;font-weight:700;margin:2mm 0 1mm}' +
      '.sub{font-size:8pt;margin-bottom:2.5mm}' +
      '.qr{width:52mm;margin:0 auto 2mm}.qr svg{display:block;width:52mm;height:52mm;background:#fff}' +
      '.code{font-family:Consolas,monospace;font-size:15pt;font-weight:700;letter-spacing:1px;margin:2mm 0}' +
      '.meta{font-size:8.5pt;line-height:1.4;margin:1mm 0}' +
      '.rule{border-top:1px dashed #000;margin:2mm 0}' +
      '.h2{font-size:9pt;font-weight:700;letter-spacing:1px;margin:2mm 0 1mm}' +
      '.foot{font-size:7pt;line-height:1.35;margin-top:2mm}' +
      '.url{font-size:7.5pt;word-break:break-all}' +
      '</style></head><body>' +
      '<div class="brand">CORE TECH · BRESCIA</div>' +
      '<div class="title">Ruota della Fortuna di Natale</div>' +
      '<div class="sub">Tagliando di partecipazione</div>' +
      '<div class="qr">' + qrSvg(wheelUrl(c.code), 5) + '</div>' +
      '<div class="code">' + esc(c.code) + '</div>' +
      '<div class="meta">Scontrino ' + esc(c.ticketNo || '—') + ' · spesa ' + euro(c.spendCents) + '<br>' +
      (c.customerName ? 'Cliente: ' + esc(c.customerName) + '<br>' : '') +
      'Valido fino al ' + esc(dt(c.expiresAt)) + '</div>' +
      '<div class="rule"></div>' +
      '<div class="h2">COME PARTECIPARE</div>' +
      '<div class="meta">Inquadra il QR con la fotocamera<br>del telefono e inserisci il codice.<br>Il codice vale una sola volta.</div>' +
      '<div class="foot">CORE TECH — Via Luigi Apollonio 15, 25128 Brescia (BS)<br>Tel. 327 273 4276 · P.IVA 01939010334<br>Documento non fiscale.</div>' +
      '</body></html>');
    w.document.close();
    setTimeout(function () { try { w.focus(); w.print(); } catch (e) {} }, 350);
  }

  function printPrizeVoucher80(x) {
    var w = window.open('', '_blank', 'width=440,height=900');
    if (!w) { toast('Consenti l’apertura delle finestre per stampare.', 'warn'); return; }
    w.document.write('<!doctype html><html lang="it"><head><meta charset="utf-8"><title>Buono ' + esc(x.redeemCode) + '</title>' +
      '<style>' +
      '@page{size:80mm auto;margin:4mm}' +
      'html,body{margin:0;padding:0;background:#fff;color:#000}' +
      'body{width:72mm;margin:0 auto;font-family:Arial,Helvetica,sans-serif;text-align:center;font-size:8.5pt;line-height:1.35}' +
      '.brand{font-size:7.5pt;letter-spacing:2px;font-weight:700;margin-top:2mm}' +
      '.title{font-size:13pt;font-weight:700;margin:2mm 0 1mm}' +
      '.prize{font-size:11pt;font-weight:700;margin:1mm 0 2mm}' +
      '.qr{width:50mm;margin:0 auto 2mm}.qr svg{display:block;width:50mm;height:50mm;background:#fff}' +
      '.code{font-family:Consolas,monospace;font-size:14pt;font-weight:700;letter-spacing:1px;margin:2mm 0}' +
      '.meta{font-size:8pt;line-height:1.4;margin:1mm 0}' +
      '.rule{border-top:1px dashed #000;margin:2mm 0}' +
      '.foot{font-size:7pt;line-height:1.35;margin-top:2mm}' +
      '</style></head><body>' +
      '<div class="brand">CORE TECH · BRESCIA</div>' +
      '<div class="title">Buono premio</div>' +
      '<div class="prize">' + esc(x.prize.name) + (x.prize.isSuper ? ' · SUPER PREMIO' : '') + '</div>' +
      '<div class="qr">' + qrSvg(x.redeemCode, 5) + '</div>' +
      '<div class="code">' + esc(x.redeemCode) + '</div>' +
      '<div class="meta">Valido fino al ' + esc(dt(x.redeemExpiresAt)) + '</div>' +
      '<div class="meta">Ritiro presso CORE TECH<br>Via Luigi Apollonio 15, Brescia</div>' +
      '<div class="rule"></div>' +
      '<div class="meta">Mostra questo talloncino in cassa.<br>Il premio può essere ritirato una sola volta.</div>' +
      '<div class="foot">Documento non fiscale.</div>' +
      '</body></html>');
    w.document.close();
    setTimeout(function () { try { w.focus(); w.print(); } catch (e) {} }, 350);
  }

  function waNumber(raw) {
    var s = String(raw || '').trim();
    if (!s || /[•*]/.test(s)) return '';
    var d = s.replace(/[^\d]/g, '');
    if (d.indexOf('00') === 0) d = d.slice(2);
    if (d.length === 10 && d.charAt(0) === '3') d = '39' + d;
    return d.length >= 8 ? d : '';
  }

  function openWhatsApp(text, phone) {
    var n = waNumber(phone);
    window.open('https://wa.me/' + (n || '') + '?text=' + encodeURIComponent(text), '_blank');
  }

  function codeWaText(c) {
    return 'Ciao' + (c.customerName ? ' ' + c.customerName : '') + '! Ecco il tuo codice per la Ruota della Fortuna di Natale CORE TECH:\n\n' +
      'Codice: ' + c.code + '\n' +
      'Partecipa qui: ' + wheelUrl(c.code) + '\n' +
      'Spesa minima 15 €. Codice monouso, valido fino al ' + dt(c.expiresAt) + '.\n\n' +
      'CORE TECH — Via Luigi Apollonio 15, Brescia';
  }

  function prizeWaText(x) {
    return 'Ciao! Hai vinto: ' + x.prize.name + '.\n\n' +
      'Codice di ritiro: ' + x.redeemCode + '\n' +
      'Valido fino al: ' + dt(x.redeemExpiresAt) + '\n' +
      'Ritiro presso CORE TECH, Via Luigi Apollonio 15 — Brescia.\n\n' +
      'Mostra questo messaggio o il QR del premio in negozio.';
  }


  function loadCodes(reset) {
    if (reset) { state.codesPage = 0; $('#codesBody').innerHTML = ''; }
    var q = '?status=' + encodeURIComponent(state.codesQuery.status) + '&q=' + encodeURIComponent(state.codesQuery.q) + '&limit=60&page=' + state.codesPage;
    api('/api/admin/codes' + q).then(function (d) {
      var rows = d.rows || [];
      var html = rows.map(function (c) {
        var badge = c.status === 'used' ? '<span class="badge ok">usato</span>' :
          c.status === 'revoked' ? '<span class="badge err">annullato</span>' :
          c.status === 'expired' ? '<span class="badge warn">scaduto</span>' : '<span class="badge neutral">valido</span>';
        var win = c.win ? '<div class="muted">' + esc(c.win.prizeName) + '</div>' : '';
        return '<tr data-id="' + c.id + '">' +
          '<td class="code-cell">' + esc(c.code) + win + '</td>' +
          '<td>' + esc(c.customerName || '—') + '</td>' +
          '<td>' + dt(c.createdAt) + '</td>' +
          '<td>' + esc(c.ticketNo || '—') + '</td>' +
          '<td>' + euro(c.spendCents) + '</td>' +
          '<td>' + esc(c.phone || '—') + '</td>' +
          '<td>' + dt(c.expiresAt) + '</td>' +
          '<td>' + badge + '</td>' +
          '<td class="actions">' +
            '<button class="btn btn-ghost btn-sm" data-act="qr" data-id="' + c.id + '" type="button">QR</button> ' +
            (c.status === 'unused' ? '<button class="btn btn-danger btn-sm" data-act="revoke" data-id="' + c.id + '" type="button">Annulla</button>' : '') +
          '</td></tr>';
      }).join('');
      $('#codesBody').innerHTML += html || (state.codesPage === 0 ? '<tr><td colspan="9" class="empty">Nessun codice trovato.</td></tr>' : '');
      $('#codesMore').hidden = rows.length < 60;
    }).catch(function (e) { toast(e.message, 'err'); });
  }
  $('#codeFilterBtn').addEventListener('click', function () {
    state.codesQuery.status = $('#codeStatus').value;
    state.codesQuery.q = $('#codeSearch').value.trim();
    loadCodes(true);
  });
  $('#codeSearch').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('#codeFilterBtn').click(); });
  $('#codesMore').addEventListener('click', function () { state.codesPage += 1; loadCodes(false); });
  $('#codesBody').addEventListener('click', function (ev) {
    var btn = ev.target.closest('button');
    if (!btn) return;
    var id = btn.dataset.id;
    if (btn.dataset.act === 'qr') {
      api('/api/admin/codes/' + id).then(function (d) {
        var c = d.code;
        openModal({
          title: 'Codice ' + c.code,
          body: '<div class="modal-qr">' + qrSvg(wheelUrl(c.code), 9) + '<div class="code-big">' + esc(c.code) + '</div>' +
            '<p class="muted" style="text-align:center">Scontrino ' + esc(c.ticket_no || '—') + ' · ' + euro(c.spend_cents) + ' · scade ' + dt(c.expires_at) + (c.customer_name ? '<br>' + esc(c.customer_name) : '') + '</p>' +
            (d.win ? '<p class="muted" style="text-align:center">Premio: ' + esc(d.win.prize.name) + ' · ' + esc(d.win.redeemCode) + '</p>' : '') + '</div>',
          foot: '<button class="btn btn-primary" id="modalPrintCode" type="button">Stampa</button><button class="btn btn-ghost" type="button" onclick="document.getElementById(\'modalRoot\').innerHTML=\'\'">Chiudi</button>',
          onOpen: function (back) {
            $('#modalPrintCode', back).addEventListener('click', function () {
              printVoucher({ code: c.code, ticketNo: c.ticket_no, spendCents: c.spend_cents, expiresAt: c.expires_at, customerName: c.customer_name });
            });
          }
        });
      }).catch(function (e) { toast(e.message, 'err'); });
    }
    if (btn.dataset.act === 'revoke') {
      openModal({
        title: 'Annullare il codice?',
        body: '<p>Il codice verrà invalidato e non potrà più essere usato. L’operazione è registrata nel log.</p>' +
          '<label class="field"><span>Motivo (facoltativo)</span><input id="revokeReason" type="text" maxlength="100" placeholder="es. errore di digitazione"></label>',
        foot: '<button class="btn btn-danger" id="revokeOk" type="button">Annulla codice</button><button class="btn btn-ghost" type="button" onclick="document.getElementById(\'modalRoot\').innerHTML=\'\'">Indietro</button>',
        onOpen: function (back) {
          $('#revokeOk', back).addEventListener('click', function () {
            api('/api/admin/codes/' + id + '/revoke', { method: 'POST', body: { reason: $('#revokeReason', back).value } })
              .then(function () { closeModal(); toast('Codice annullato.', 'ok'); loadCodes(true); })
              .catch(function (e) { toast(e.message, 'err'); });
          });
        }
      });
    }
  });

  /* ============================================================
     PREMI
     ============================================================ */
  function loadPrizes() {
    api('/api/admin/prizes').then(function (d) {
      state.prizes = d.prizes || [];
      state.settings = d.settings || state.settings;
      renderPrizes();
    }).catch(function (e) { toast(e.message, 'err'); });
  }

  function renderPrizes() {
    var sum = state.prizes.filter(function (p) { return p.active; }).reduce(function (a, p) { return a + Number(p.weight || 0); }, 0);
    var chip = $('#weightChip');
    chip.textContent = 'Somma probabilità: ' + pct(sum);
    chip.className = 'chip ' + (sum === 10000 ? 'is-live' : 'chip-danger');
    var locked = state.settings && state.settings.rulesLocked;
    $('#prizeWarnings').innerHTML = [
      sum !== 10000 ? '<div class="notice notice-error">La somma delle probabilità dei premi attivi è ' + pct(sum) + ': deve essere esattamente 100% per poter avviare l’attività.</div>' : '',
      locked ? '<div class="notice notice-warn">Regolamento bloccato: i premi non sono modificabili. Sblocca il regolamento dalle impostazioni per apportare modifiche (l’operazione viene registrata).</div>' : ''
    ].join('');

    $('#prizeGrid').innerHTML = state.prizes.map(function (p) {
      var img = p.imageUrl || '';
      var media = img
        ? '<img src="' + esc(img) + '" alt="' + esc(p.name) + '" onerror="this.style.display=\'none\'">'
        : '<span class="muted">Nessuna immagine</span>';
      var typeLabel = p.type === 'coupon' ? 'Buono' : 'Premio fisico';
      return '<article class="prize-card' + (p.isSuper ? ' is-super' : '') + (p.active ? '' : ' is-off') + '">' +
        (p.isSuper ? '<span class="super-flag">SUPER PREMIO</span>' : '') +
        '<div class="prize-media">' + media + '</div>' +
        '<div class="prize-body">' +
          '<div class="prize-name">' + esc(p.name) + '</div>' +
          '<div class="prize-tags"><span class="badge neutral">' + typeLabel + '</span>' +
            (p.active ? '<span class="badge ok">attivo</span>' : '<span class="badge err">disattivato</span>') +
            (p.stockRemaining <= 0 ? '<span class="badge warn">esaurito</span>' : '') + '</div>' +
          '<div class="prize-meta">' +
            '<span>Probabilità <b>' + pct(p.weight) + '</b></span>' +
            '<span>Scorte <b>' + p.stockRemaining + '/' + p.stockInitial + '</b></span>' +
            '<span>Costo <b>' + euro(p.costCents) + '</b></span>' +
            '<span>' + (p.type === 'coupon' ? 'Valore <b>' + euro(p.couponValueCents) + '</b>' : 'Ordine <b>' + p.sortOrder + '</b>') + '</span>' +
          '</div>' +
          '<div class="prize-actions">' +
            '<button class="btn btn-ghost btn-sm" data-edit="' + p.id + '" type="button">Modifica</button>' +
            '<button class="btn btn-ghost btn-sm" data-toggle="' + p.id + '" type="button">' + (p.active ? 'Disattiva' : 'Attiva') + '</button>' +
          '</div>' +
        '</div></article>';
    }).join('') || '<p class="muted">Nessun premio configurato.</p>';
  }

  $('#prizeNew').addEventListener('click', function () { openPrizeEditor(null); });
  $('#prizeGrid').addEventListener('click', function (ev) {
    var b = ev.target.closest('button');
    if (!b) return;
    if (b.dataset.edit) {
      var p = state.prizes.filter(function (x) { return String(x.id) === b.dataset.edit; })[0];
      openPrizeEditor(p);
    }
    if (b.dataset.toggle) {
      var pr = state.prizes.filter(function (x) { return String(x.id) === b.dataset.toggle; })[0];
      api('/api/admin/prizes', { method: 'PUT', body: { id: pr.id, active: !pr.active } })
        .then(function (d) { state.prizes = d.prizes; state.settings = d.settings; renderPrizes(); toast('Premio aggiornato.', 'ok'); })
        .catch(function (e) { toast(e.message, 'err'); });
    }
  });

  function openPrizeEditor(p) {
    var isNew = !p;
    var v = p || { name: '', code: '', type: 'physical', icon: 'gift', color: '#164a80', imageUrl: '', weight: 0, stockInitial: 0, costCents: 0, couponValueCents: 0, couponValidDays: 30, couponTerms: '', isSuper: false, sortOrder: state.prizes.length, active: true, lowStockThreshold: 3 };
    var iconOpts = ['gift', 'star', 'shield', 'film', 'plug', 'ticket', 'percent'].map(function (k) {
      return '<option value="' + k + '"' + (v.icon === k ? ' selected' : '') + '>' + k + '</option>';
    }).join('');
    var body =
      '<div class="form-grid cols-2">' +
        '<label class="field wide"><span>Nome (italiano)</span><input id="pfName" type="text" maxlength="120" value="' + esc(v.name) + '" required></label>' +
        (isNew ? '<label class="field"><span>Codice interno</span><input id="pfCode" type="text" maxlength="24" value="' + esc(v.code) + '" placeholder="es. buono-15"></label>' : '') +
        '<label class="field"><span>Tipo</span><select id="pfType"><option value="physical"' + (v.type === 'physical' ? ' selected' : '') + '>Premio fisico</option><option value="coupon"' + (v.type === 'coupon' ? ' selected' : '') + '>Buono sconto</option></select></label>' +
        '<label class="field"><span>Icona sulla ruota</span><select id="pfIcon">' + iconOpts + '</select></label>' +
        '<label class="field"><span>Colore settore</span><input id="pfColor" type="color" value="' + esc(v.color || '#164a80') + '"></label>' +
        '<label class="field"><span>Probabilità (%)</span><input id="pfWeight" type="number" min="0" max="100" step="0.01" value="' + (Number(v.weight || 0) / 100) + '"></label>' +
        '<label class="field"><span>Scorte iniziali</span><input id="pfStock" type="number" min="0" step="1" value="' + Number(v.stockInitial || 0) + '"></label>' +
        '<label class="field"><span>Costo unitario (€)</span><input id="pfCost" type="number" min="0" step="0.01" value="' + (Number(v.costCents || 0) / 100).toFixed(2) + '"></label>' +
        '<label class="field"><span>Valore buono (€)</span><input id="pfCouponValue" type="number" min="0" step="0.01" value="' + (Number(v.couponValueCents || 0) / 100).toFixed(2) + '"></label>' +
        '<label class="field"><span>Validità buono (giorni)</span><input id="pfCouponDays" type="number" min="0" step="1" value="' + Number(v.couponValidDays || 30) + '"></label>' +
        '<label class="field"><span>Ordine di visualizzazione</span><input id="pfSort" type="number" min="0" step="1" value="' + Number(v.sortOrder || 0) + '"></label>' +
        '<label class="field"><span>Soglia scorte basse</span><input id="pfLow" type="number" min="0" step="1" value="' + Number(v.lowStockThreshold == null ? 3 : v.lowStockThreshold) + '"></label>' +
        '<label class="field wide"><span>Descrizione pubblica</span><textarea id="pfDesc" rows="3" maxlength="1200">' + esc(v.description || '') + '</textarea></label>' +
        '<label class="field wide"><span>Condizioni del buono</span><textarea id="pfTerms" rows="2" maxlength="400">' + esc(v.couponTerms || '') + '</textarea></label>' +
        '<label class="field wide"><span>Immagine (URL pubblico)</span><input id="pfImage" type="text" maxlength="300" value="' + esc(v.imageUrl || '') + '" placeholder="/ruota/img/maxi-cesto.svg oppure https://…"></label>' +
        '<div class="field wide"><span>Oppure carica un file (max 3 MB)</span><div class="btn-row"><input id="pfFile" type="file" accept="image/jpeg,image/png,image/webp,image/svg+xml" style="max-width:240px"><button class="btn btn-ghost btn-sm" id="pfUpload" type="button">Carica immagine</button></div><small>Richiede il bucket R2 configurato. Senza R2 incolla un URL pubblico o svuota il campo per rimuovere l’immagine.</small></div>' +
        '<div class="form-grid cols-2 wide" style="gap:14px">' +
          '<label class="switch"><input id="pfSuper" type="checkbox"' + (v.isSuper ? ' checked' : '') + '><span>Super Premio (cornice dorata e animazione speciale)</span></label>' +
          '<label class="switch"><input id="pfActive" type="checkbox"' + (v.active ? ' checked' : '') + '><span>Premio attivo nel sorteggio</span></label>' +
        '</div>' +
      '</div>' +
      (isNew ? '<p class="hint">Dopo aver salvato il premio potrai caricare un’immagine dal backoffice (richiede il bucket R2).</p>' : '<p class="hint">Le scorte si riferiscono ai pezzi disponibili: aumentarle aggiunge magazzino, ridurle lo scala.</p>') +
      '<p class="form-error" id="pfError" hidden></p>';

    openModal({
      title: isNew ? 'Nuovo premio' : 'Modifica premio',
      body: body,
      foot: '<button class="btn btn-primary" id="pfSave" type="button">Salva premio</button><button class="btn btn-ghost" type="button" onclick="document.getElementById(\'modalRoot\').innerHTML=\'\'">Annulla</button>',
      onOpen: function (back) {
        $('#pfSave', back).addEventListener('click', function () {
          var err = $('#pfError', back);
          err.hidden = true;
          var payload = {
            name: $('#pfName', back).value.trim(),
            type: $('#pfType', back).value,
            icon: $('#pfIcon', back).value,
            color: $('#pfColor', back).value,
            weight: Math.round(Number($('#pfWeight', back).value || 0) * 100),
            stockInitial: Number($('#pfStock', back).value || 0),
            costCents: Math.round(Number($('#pfCost', back).value || 0) * 100),
            couponValueCents: Math.round(Number($('#pfCouponValue', back).value || 0) * 100),
            couponValidDays: Number($('#pfCouponDays', back).value || 0),
            couponTerms: $('#pfTerms', back).value.trim(),
            description: $('#pfDesc', back).value.trim(),
            imageUrl: $('#pfImage', back).value.trim(),
            sortOrder: Number($('#pfSort', back).value || 0),
            lowStockThreshold: Number($('#pfLow', back).value || 0),
            isSuper: $('#pfSuper', back).checked,
            active: $('#pfActive', back).checked
          };
          if (isNew) payload.code = $('#pfCode', back).value.trim();
          else payload.id = p.id;
          api('/api/admin/prizes', { method: isNew ? 'POST' : 'PUT', body: payload })
            .then(function (d) {
              state.prizes = d.prizes;
              state.settings = d.settings;
              closeModal();
              renderPrizes();
              buildWheelPrizes();
              toast('Premio salvato.', 'ok');
            })
            .catch(function (e) { err.textContent = e.message; err.hidden = false; });
        });

        $('#pfUpload', back).addEventListener('click', function () {
          var file = $('#pfFile', back).files && $('#pfFile', back).files[0];
          var err = $('#pfError', back);
          err.hidden = true;
          if (isNew) { err.textContent = 'Salva prima il premio, poi carica l’immagine.'; err.hidden = false; return; }
          if (!file) { err.textContent = 'Scegli un file da caricare.'; err.hidden = false; return; }
          var fd = new FormData();
          fd.append('file', file);
          api('/api/admin/prizes/' + p.id + '/image', { method: 'POST', form: fd })
            .then(function (d) { $('#pfImage', back).value = d.url; toast('Immagine caricata.', 'ok'); })
            .catch(function (e) { err.textContent = e.message; err.hidden = false; });
        });
      }
    });
  }

  /* ============================================================
     RISCATTO
     ============================================================ */
  var currentWin = null;
  $('#redeemForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var err = $('#redeemError');
    err.hidden = true;
    var code = $('#redeemCode').value.trim();
    if (!code) return;
    lookupWin(code, 'manual');
  });

  function lookupWin(code, method) {
    api('/api/admin/wins/lookup?code=' + encodeURIComponent(code)).then(function (d) {
      currentWin = d.win;
      var w = d.win;
      var expired = w.status === 'expired';
      var redeemed = w.status === 'redeemed';
      var badge = redeemed ? '<span class="badge ok">già riscattato</span>' : expired ? '<span class="badge warn">scaduto</span>' : '<span class="badge neutral">da riscattare</span>';
      $('#redeemResult').hidden = false;
      $('#redeemResult').innerHTML =
        '<div class="redeem-head">' +
          (w.prize.image ? '<img src="' + esc(w.prize.image) + '" alt="">' : '') +
          '<div><h3>' + esc(w.prize.name) + (w.prize.isSuper ? ' · SUPER PREMIO' : '') + '</h3>' +
          '<div class="muted">' + esc(w.redeemCode) + ' · ' + badge + '</div></div>' +
        '</div>' +
        '<div class="redeem-kv">' +
          '<div><span>Vinto il</span><b>' + dt(w.wonAt) + '</b></div>' +
          '<div><span>Scadenza</span><b>' + dt(w.redeemExpiresAt) + '</b></div>' +
          '<div><span>Cliente</span><b>' + esc(w.customerName || '—') + '</b></div>' +
          '<div><span>WhatsApp</span><b><span id="redeemPhone">' + esc(w.phone || '—') + '</span>' +
            (w.phone ? ' <button class="btn btn-ghost btn-sm" id="revealPhone" type="button">Mostra numero</button>' : '') +
          '</b></div>' +
          '<div><span>Scontrino</span><b>' + esc(w.ticketNo || '—') + '</b></div>' +
          (w.prize.couponValue ? '<div><span>Valore buono</span><b>' + euro(w.prize.couponValue) + '</b></div>' : '') +
          (w.prize.terms ? '<div><span>Condizioni</span><b style="font-family:inherit;font-weight:400">' + esc(w.prize.terms) + '</b></div>' : '') +
          (w.redeemedAt ? '<div><span>Riscattato il</span><b>' + dt(w.redeemedAt) + '</b></div>' : '') +
        '</div>' +
        (redeemed ? '<div class="notice notice-ok">Premio già consegnato: non è possibile riscattarlo di nuovo.</div>' :
          expired ? '<div class="notice notice-warn">Premio scaduto. Il ritiro può essere autorizzato solo dal titolare.</div>' :
          '<div class="btn-row"><button class="btn btn-primary" id="redeemConfirm" type="button">Conferma consegna</button></div>') +
        (expired && admin && admin.role === 'owner' && !redeemed ? '<div class="btn-row"><button class="btn btn-danger" id="redeemForce" type="button">Autorizza ritiro fuori termine (titolare)</button></div>' : '') +
        ((!redeemed && !expired) ? '<div class="btn-row"><button class="btn btn-ghost" id="redeemWa" type="button">Invia WhatsApp</button><button class="btn btn-ghost" id="redeemPrint" type="button">Stampa 80mm</button></div>' : '');
      var btn = $('#redeemConfirm');
      if (btn) btn.addEventListener('click', function () { doRedeem(w, method, false); });
      var waBtn = $('#redeemWa');
      if (waBtn) waBtn.addEventListener('click', function () {
        var target = w.phoneFull || '';
        if (!waNumber(target)) {
          toast('Prima premi «Mostra numero»: serve il numero completo per aprire WhatsApp.', 'warn');
          var rv0 = $('#revealPhone');
          if (rv0) { rv0.focus(); rv0.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
          return;
        }
        openWhatsApp(prizeWaText(w), target);
      });
      var revealBtn = $('#revealPhone');
      if (revealBtn) revealBtn.addEventListener('click', function () {
        revealBtn.disabled = true;
        api('/api/admin/wins/' + encodeURIComponent(w.id) + '/reveal-phone', { method: 'POST', body: {} })
          .then(function (r) {
            w.phoneFull = r.phone;
            var cell = $('#redeemPhone');
            if (cell) cell.textContent = r.phone;
            if (revealBtn.parentNode) revealBtn.parentNode.removeChild(revealBtn);
            var note = document.createElement('div');
            note.className = 'muted';
            note.style.marginTop = '4px';
            note.textContent = 'Accesso al numero registrato nel Registro.';
            var holder = $('#redeemPhone');
            if (holder && holder.parentNode) holder.parentNode.appendChild(note);
            toast('Numero visibile: ora «Invia WhatsApp» apre la chat giusta.', 'ok');
          })
          .catch(function (e) { revealBtn.disabled = false; toast(e.message, 'err'); });
      });
      var printBtn = $('#redeemPrint');
      if (printBtn) printBtn.addEventListener('click', function () { printPrizeVoucher80(w); });
      var force = $('#redeemForce');
      if (force) force.addEventListener('click', function () {
        if (confirm('Autorizzare il ritiro di un premio scaduto? L’operazione sarà registrata come eccezione del titolare.')) doRedeem(w, method, true);
      });
    }).catch(function (e) {
      currentWin = null;
      $('#redeemResult').hidden = true;
      var err = $('#redeemError');
      err.textContent = e.message;
      err.hidden = false;
    });
  }

  function doRedeem(w, method, force) {
    api('/api/admin/wins/' + encodeURIComponent(w.id) + '/redeem', { method: 'POST', body: { method: method || 'manual', force: !!force } })
      .then(function () {
        toast('Premio consegnato: ' + w.prize.name, 'ok');
        lookupWin(w.redeemCode, method);
        loadPending();
      })
      .catch(function (e) { toast(e.message, 'err'); });
  }

  function loadPending() {
    api('/api/admin/wins?status=won&limit=25').then(function (d) {
      var rows = d.rows || [];
      $('#pendingLabel').textContent = rows.length + ' in attesa';
      $('#pendingBody').innerHTML = rows.map(function (w) {
        return '<tr>' +
          '<td><strong>' + esc(w.prize.name) + '</strong>' + (w.prize.isSuper ? ' <span class="badge warn">super</span>' : '') + '</td>' +
          '<td class="code-cell">' + esc(w.redeemCode) + '</td>' +
          '<td>' + dshort(w.wonAt) + '</td>' +
          '<td>' + dshort(w.redeemExpiresAt) + '</td>' +
          '<td class="actions"><button class="btn btn-ghost btn-sm" data-code="' + esc(w.redeemCode) + '" type="button">Apri</button></td></tr>';
      }).join('') || '<tr><td colspan="5" class="empty">Nessun premio da riscattare.</td></tr>';
    }).catch(function (e) { toast(e.message, 'err'); });
  }
  $('#pendingBody').addEventListener('click', function (ev) {
    var b = ev.target.closest('button[data-code]');
    if (!b) return;
    $('#redeemCode').value = b.dataset.code;
    $('#redeemError').hidden = true;
    lookupWin(b.dataset.code, 'manual');
    $('#redeemResult').scrollIntoView({ behavior: 'smooth', block: 'center' });
  });

  /* scanner QR */
  var stream = null, scanning = false;
  function stopScan() {
    scanning = false;
    if (stream) { stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; }
    $('#scanWrap').hidden = true;
  }
  $('#scanBtn').addEventListener('click', function () {
    if (!('BarcodeDetector' in window)) {
      $('#scanHint').textContent = 'Questo browser non supporta la scansione automatica: usa il campo di testo o il lettore USB.';
      $('#redeemCode').focus();
      return;
    }
    if (scanning) { stopScan(); return; }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
      .then(function (s) {
        stream = s;
        scanning = true;
        $('#scanWrap').hidden = false;
        var video = $('#scanVideo');
        video.srcObject = s;
        video.play();
        var detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        var tick = function () {
          if (!scanning) return;
          detector.detect(video).then(function (codes) {
            if (codes && codes.length) {
              var raw = codes[0].rawValue || '';
              var m = raw.match(/[?&]c=([A-Za-z0-9-]+)/);
              var code = m ? m[1] : raw;
              if (code) {
                $('#redeemCode').value = code.replace(/^.*?([A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}).*$/i, '$1');
                stopScan();
                lookupWin($('#redeemCode').value, 'scan');
                return;
              }
            }
            setTimeout(tick, 260);
          }).catch(function () { setTimeout(tick, 400); });
        };
        tick();
      })
      .catch(function () {
        $('#scanHint').textContent = 'Impossibile accedere alla fotocamera: usa il campo di testo.';
        $('#scanWrap').hidden = false;
      });
  });
  $('#scanStop').addEventListener('click', stopScan);

  /* ============================================================
     PARTECIPANTI
     ============================================================ */
  function loadWins(reset) {
    if (reset) { state.winsPage = 0; $('#winsBody').innerHTML = ''; }
    var q = '?status=' + encodeURIComponent(state.winsQuery.status) + '&q=' + encodeURIComponent(state.winsQuery.q) + '&limit=60&page=' + state.winsPage;
    api('/api/admin/wins' + q).then(function (d) {
      var rows = d.rows || [];
      $('#winsBody').innerHTML += rows.map(function (w) {
        var badge = w.status === 'redeemed' ? '<span class="badge ok">riscattato</span>' :
          w.status === 'expired' ? '<span class="badge warn">scaduto</span>' : '<span class="badge neutral">da riscattare</span>';
        return '<tr>' +
          '<td>' + dt(w.wonAt) + '</td>' +
          '<td>' + esc(w.customerName || '—') + '</td>' +
          '<td class="code-cell">' + esc(w.phone || w.maskedPhone || '—') + '</td>' +
          '<td>' + esc(w.ticketNo || '—') + '</td>' +
          '<td>' + euro(w.spendCents) + '</td>' +
          '<td>' + esc(w.prize.name) + '</td>' +
          '<td class="code-cell">' + esc(w.redeemCode) + '</td>' +
          '<td>' + badge + '</td>' +
          '<td>' + dt(w.redeemedAt) + '</td></tr>';
      }).join('') || (state.winsPage === 0 ? '<tr><td colspan="9" class="empty">Nessuna partecipazione trovata.</td></tr>' : '');
      $('#winsMore').hidden = rows.length < 60;
    }).catch(function (e) { toast(e.message, 'err'); });
  }
  $('#winFilterBtn').addEventListener('click', function () {
    state.winsQuery.status = $('#winStatus').value;
    state.winsQuery.q = $('#winSearch').value.trim();
    loadWins(true);
  });
  $('#winSearch').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('#winFilterBtn').click(); });
  $('#winsMore').addEventListener('click', function () { state.winsPage += 1; loadWins(false); });
  $('#csvBtn').addEventListener('click', function () {
    apiBlob('/api/admin/participants.csv').then(function (blob) {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'coretech-ruota-partecipanti-' + todayIso() + '.csv';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 200);
    }).catch(function (e) { toast(e.message, 'err'); });
  });

  /* ============================================================
     IMPOSTAZIONI
     ============================================================ */
  function loadSettings() {
    Promise.all([api('/api/admin/settings'), api('/api/admin/prizes')]).then(function (r) {
      state.settings = r[0].settings;
      state.prizes = r[1].prizes || [];
      fillSettings(r[0].settings, state.prizes);
    }).catch(function (e) { toast(e.message, 'err'); });
  }

  function fillFormSetting(id, value) {
    var el = document.getElementById(id);
    if (!el) return;
    if (el.type === 'checkbox') el.checked = !!value;
    else el.value = value == null ? '' : value;
  }

  function fillSettings(s, prizes) {
    var locked = !!s.rules_locked;
    fillFormSetting('setStatus', s.status);
    fillFormSetting('setStartsAt', toLocalInput(s.starts_at));
    fillFormSetting('setEndsAt', toLocalInput(s.ends_at));
    fillFormSetting('setEventName', s.event_name);
    fillFormSetting('setMinSpend', (Number(s.min_spend_cents || 0) / 100).toFixed(2));
    fillFormSetting('setMaxPart', s.max_participations);
    fillFormSetting('setCodeHours', s.code_valid_hours);
    fillFormSetting('setRedeemDays', s.redeem_valid_days);
    fillFormSetting('setBudget', (Number(s.total_budget_cents || 0) / 100).toFixed(2));
    fillFormSetting('setLowStock', s.low_stock_threshold);
    fillFormSetting('setStockPolicy', s.stock_policy);
    fillFormSetting('setRetain', s.retain_months);
    fillFormSetting('setRules', s.rules_text);
    fillFormSetting('setPrivacy', s.privacy_text);
    fillFormSetting('setTerms', s.voucher_terms);
    fillFormSetting('setEntries', s.entries_enabled);
    fillFormSetting('setModal', s.promo_modal);
    fillFormSetting('setBanner', s.promo_banner);
    fillFormSetting('setTheme', s.christmas_theme);
    fillFormSetting('setTestMode', s.test_mode);
    fillFormSetting('setPromoHeadline', s.promo_headline);
    fillFormSetting('setPromoSub', s.promo_sub);
    fillFormSetting('setPromoLine', s.promo_line);
    fillFormSetting('setPromoBadge', s.promo_badge);
    fillFormSetting('setPromoNote', s.promo_note);
    fillFormSetting('setPromoCta', s.promo_cta);
    fillFormSetting('setClosedTitle', s.closed_title);
    fillFormSetting('setClosedText', s.closed_text);
    fillFormSetting('setTurnstileSite', s.turnstile_site_key);

    var fallback = $('#setFallback');
    fallback.innerHTML = '<option value="0">— nessuno —</option>' + (prizes || []).filter(function (p) { return p.active; }).map(function (p) {
      return '<option value="' + p.id + '">' + esc(p.name) + '</option>';
    }).join('');
    fallback.value = String(s.fallback_prize_id || 0);

    var chip = $('#lockChip');
    chip.textContent = locked ? 'REGOLE BLOCCATE' : 'REGOLE APERTE';
    chip.className = 'chip ' + (locked ? 'is-live' : 'is-draft');
    $('#lockBtn').disabled = locked;
    $('#unlockBtn').disabled = !locked;
    $('#lockHint').textContent = locked
      ? 'Bloccato il ' + dt(s.rules_locked_at) + '. Per modificare regolamento, spesa minima, date e limite partecipazioni devi prima sbloccare (motivo registrato).'
      : 'Prima dell’avvio blocca il regolamento: salva una fotografia di regole, premi, probabilità e scorte. Da quel momento i parametri pubblici non sono più modificabili.';

    ['setRules', 'setPrivacy', 'setMinSpend', 'setStartsAt', 'setEndsAt', 'setMaxPart'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.disabled = locked;
    });
    $('#settingsNotice').innerHTML = locked
      ? '<div class="notice notice-ok">Regolamento bloccato: i parametri pubblici sono coerenti con quanto dichiarato ai clienti.</div>'
      : '<div class="notice notice-warn">Regolamento non bloccato: l’attività non può essere messa “Attiva” finché non blocchi regole e premi.</div>';
  }

  $('#settingsForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var err = $('#settingsError');
    err.hidden = true;
    var btn = $('#settingsSave');
    btn.disabled = true;
    var s = state.settings || {};
    var locked = !!s.rules_locked;
    var payload = {
      status: $('#setStatus').value,
      event_name: $('#setEventName').value.trim(),
      code_valid_hours: Number($('#setCodeHours').value || 24),
      redeem_valid_days: Number($('#setRedeemDays').value || 30),
      total_budget_cents: Math.round(Number($('#setBudget').value || 0) * 100),
      low_stock_threshold: Number($('#setLowStock').value || 0),
      stock_policy: $('#setStockPolicy').value,
      fallback_prize_id: Number($('#setFallback').value || 0),
      retain_months: Number($('#setRetain').value || 24),
      voucher_terms: $('#setTerms').value.trim(),
      entries_enabled: $('#setEntries').checked,
      promo_modal: $('#setModal').checked,
      promo_banner: $('#setBanner').checked,
      christmas_theme: $('#setTheme').checked,
      test_mode: $('#setTestMode').checked,
      promo_headline: $('#setPromoHeadline').value.trim(),
      promo_sub: $('#setPromoSub').value.trim(),
      promo_line: $('#setPromoLine').value.trim(),
      promo_badge: $('#setPromoBadge').value.trim(),
      promo_note: $('#setPromoNote').value.trim(),
      promo_cta: $('#setPromoCta').value.trim(),
      closed_title: $('#setClosedTitle').value.trim(),
      closed_text: $('#setClosedText').value.trim(),
      turnstile_site_key: $('#setTurnstileSite').value.trim()
    };
    if (!locked) {
      payload.starts_at = fromLocalInput($('#setStartsAt').value);
      payload.ends_at = fromLocalInput($('#setEndsAt').value);
      payload.min_spend_cents = Math.round(Number($('#setMinSpend').value || 0) * 100);
      payload.max_participations = Number($('#setMaxPart').value || 1);
      payload.rules_text = $('#setRules').value;
      payload.privacy_text = $('#setPrivacy').value;
    }

    api('/api/admin/settings', { method: 'PUT', body: payload }).then(function (d) {
      state.settings = d.settings;
      return api('/api/admin/prizes').then(function (pd) {
        state.prizes = pd.prizes || [];
        fillSettings(d.settings, state.prizes);
        toast('Impostazioni salvate.', 'ok');
        refreshHeader();
      });
    }).catch(function (e) {
      err.textContent = e.message;
      err.hidden = false;
    }).then(function () { btn.disabled = false; });
  });

  $('#lockBtn').addEventListener('click', function () {
    openModal({
      title: 'Bloccare il regolamento?',
      body: '<p>Verrà salvata una fotografia di regole, premi, probabilità e scorte. Fino allo sblocco non potrai più modificare i parametri pubblici dell’attività.</p>' +
        '<p class="hint">Prima di procedere verifica che la somma delle probabilità sia 100% e che le scorte siano sufficienti: il sistema rifiuta il blocco se i dati non sono coerenti.</p>',
      foot: '<button class="btn btn-primary" id="lockOk" type="button">Blocca regolamento</button><button class="btn btn-ghost" type="button" onclick="document.getElementById(\'modalRoot\').innerHTML=\'\'">Annulla</button>',
      onOpen: function (back) {
        $('#lockOk', back).addEventListener('click', function () {
          api('/api/admin/settings/lock', { method: 'POST', body: {} }).then(function (d) {
            closeModal();
            toast('Regolamento bloccato. Capienza stimata: ' + d.capacity + ' sorteggi.', 'ok');
            loadSettings();
            refreshHeader();
            loadPrizes();
          }).catch(function (e) { toast(e.message, 'err'); });
        });
      }
    });
  });

  $('#unlockBtn').addEventListener('click', function () {
    openModal({
      title: 'Sbloccare il regolamento?',
      body: '<p>Lo sblocco è un’operazione sensibile: indica il motivo, che verrà registrato nel log insieme al tuo account.</p>' +
        '<label class="field"><span>Motivo (minimo 8 caratteri)</span><textarea id="unlockReason" rows="3" maxlength="300"></textarea></label>' +
        '<p class="hint">Dopo lo sblocco ricorda di bloccare di nuovo prima di riattivare l’attività.</p>',
      foot: '<button class="btn btn-danger" id="unlockOk" type="button">Sblocca</button><button class="btn btn-ghost" type="button" onclick="document.getElementById(\'modalRoot\').innerHTML=\'\'">Annulla</button>',
      onOpen: function (back) {
        $('#unlockOk', back).addEventListener('click', function () {
          api('/api/admin/settings/unlock', { method: 'POST', body: { reason: $('#unlockReason', back).value.trim() } })
            .then(function () { closeModal(); toast('Regolamento sbloccato: le modifiche saranno registrate.', 'warn'); loadSettings(); refreshHeader(); loadPrizes(); })
            .catch(function (e) { toast(e.message, 'err'); });
        });
      }
    });
  });

  /* ============================================================
     MODALITÀ TEST
     ============================================================ */
  function loadTest() {
    api('/api/admin/prizes').then(function (d) {
      state.prizes = d.prizes || [];
      state.settings = d.settings || state.settings;
      buildWheelPrizes();
      renderSimOptions();
      renderTestStock();
      refreshHeader();
    }).catch(function (e) { toast(e.message, 'err'); });
  }

  function buildWheelPrizes() {
    state.wheelPrizes = state.prizes.filter(function (p) { return p.active; }).map(function (p) {
      return { name: p.name, color: p.color, icon: p.icon, isSuper: p.isSuper };
    });
    if (state.wheelPrizes.length && window.CTWheel) {
      try { window.CTWheel.mount($('#wheelStage'), $('#wheelSvg'), state.wheelPrizes); } catch (e) { console.warn(e); }
    }
  }

  function renderSimOptions() {
    $('#simPrize').innerHTML = state.wheelPrizes.map(function (p, i) {
      return '<option value="' + esc(p.name) + '">' + esc(p.name) + (p.isSuper ? ' — SUPER PREMIO' : '') + '</option>';
    }).join('');
  }

  function renderTestStock() {
    $('#testStockBody').innerHTML = state.prizes.map(function (p) {
      return '<tr><td>' + esc(p.name) + '<div class="muted">reale: ' + p.stockRemaining + '</div></td>' +
        '<td><input class="test-stock-input" type="number" min="0" step="1" placeholder="999" data-prize="' + p.id + '"></td>' +
        '<td><button class="btn btn-ghost btn-sm" data-setstock="' + p.id + '" type="button">Imposta</button></td></tr>';
    }).join('');
  }

  function playWin(win, target) {
    var isSuper = !!(win.prize && win.prize.isSuper);
    var idx = state.wheelPrizes.findIndex(function (p) { return p.name === win.prize.name; });
    if (idx < 0) idx = 0;
    window.CTSound.setEnabled(true);
    window.CTWheel.spinTo(idx, { duration: 6200 }).then(function () {
      if (isSuper) { window.CTSound.superWin(); window.CTWheel.celebrate(true); }
      else { window.CTSound.win(); window.CTWheel.celebrate(false); }
      if (!target) return;
      var box = $(target);
      if (!box) return;
      box.innerHTML = '<strong style="color:var(--gold)">' + esc(win.prize.name) + '</strong>' +
        (isSuper ? ' · animazione Super Premio' : '') +
        '<div class="muted">Codice di ritiro di prova: ' + esc(win.redeemCode || '—') + ' · scadenza ' + dt(win.redeemExpiresAt) + '</div>' +
        '<div class="muted">Dati di test: non influenzano scorte, statistiche e budget reali.</div>';
    });
  }

  $('#simBtn').addEventListener('click', function () {
    if (!state.wheelPrizes.length) { toast('Nessun premio attivo da provare.', 'warn'); return; }
    var name = $('#simPrize').value;
    var prize = state.prizes.filter(function (p) { return p.name === name; })[0];
    if (!prize) return;
    api('/api/admin/test/simulate', { method: 'POST', body: { prizeCode: prize.code } })
      .then(function (d) { playWin(d.win, '#simResult'); })
      .catch(function (e) { toast(e.message, 'err'); });
  });
  $('#simSound').addEventListener('click', function () {
    window.CTSound.setEnabled(true);
    window.CTSound.win();
    setTimeout(function () { window.CTSound.superWin(); }, 900);
    toast('Suoni di prova riprodotti.', 'ok');
  });

  $('#testCodeBtn').addEventListener('click', function () {
    api('/api/admin/test/code', { method: 'POST', body: {} }).then(function (d) {
      state.testCode = d.code;
      $('#testCodeValue').textContent = d.code;
      $('#testDrawCode').value = d.code;
      toast('Codice di test creato.', 'ok');
    }).catch(function (e) { toast(e.message, 'err'); });
  });

  $('#testDrawForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var err = $('#testDrawError');
    err.hidden = true;
    api('/api/admin/test/draw', {
      method: 'POST',
      body: { code: $('#testDrawCode').value.trim(), phone: $('#testDrawPhone').value.trim() }
    }).then(function (d) {
      $('#testResult').hidden = false;
      $('#testResult').innerHTML = '<h3 style="color:var(--gold)">' + esc(d.win.prize.name) + '</h3>' +
        '<div class="test-result"><div class="muted">Codice di ritiro: <b>' + esc(d.win.redeemCode) + '</b> · scadenza ' + dt(d.win.redeemExpiresAt) + '</div>' +
        '<div class="muted">Sorteggio registrato come test: nessuna scorta reale consumata.</div></div>';
      playWin(d.win);
    }).catch(function (e) { err.textContent = e.message; err.hidden = false; });
  });

  $('#testStockBody').addEventListener('click', function (ev) {
    var b = ev.target.closest('button[data-setstock]');
    if (!b) return;
    var input = b.closest('tr').querySelector('input');
    api('/api/admin/test/set-stock', { method: 'POST', body: { id: Number(b.dataset.setstock), stock: Number(input.value || 0) } })
      .then(function () { toast('Scorte di test aggiornate.', 'ok'); })
      .catch(function (e) { toast(e.message, 'err'); });
  });

  $('#testExpireCodeBtn').addEventListener('click', function () {
    api('/api/admin/test/expire-code', { method: 'POST', body: { code: $('#testExpireCode').value.trim() } })
      .then(function () { toast('Codice reso scaduto.', 'ok'); }).catch(function (e) { toast(e.message, 'err'); });
  });
  $('#testExpireWinBtn').addEventListener('click', function () {
    var code = $('#testExpireWin').value.trim();
    api('/api/admin/wins/lookup?code=' + encodeURIComponent(code)).then(function (d) {
      return api('/api/admin/test/expire-win', { method: 'POST', body: { id: d.win.id } });
    }).then(function () { toast('Premio reso scaduto.', 'ok'); }).catch(function (e) { toast(e.message, 'err'); });
  });
  $('#testResetLimits').addEventListener('click', function () {
    api('/api/admin/test/reset-limits', { method: 'POST', body: {} })
      .then(function () { toast('Limiti di frequenza azzerati.', 'ok'); }).catch(function (e) { toast(e.message, 'err'); });
  });

  /* ============================================================
     REGISTRO / GDPR
     ============================================================ */
  function loadLogs() {
    var a = $('#logAction').value;
    api('/api/admin/logs?limit=120' + (a ? '&action=' + encodeURIComponent(a) : '')).then(function (d) {
      $('#logBody').innerHTML = (d.rows || []).map(function (l) {
        var detail = l.detail ? (typeof l.detail === 'string' ? l.detail : JSON.stringify(l.detail)) : '';
        return '<tr>' +
          '<td>' + dt(l.created_at) + '</td>' +
          '<td>' + esc(l.admin_email || ('#' + (l.admin_id || '—'))) + '</td>' +
          '<td class="log-action">' + esc(l.action) + '</td>' +
          '<td>' + esc(l.entity || '—') + ' ' + esc(l.entity_id || '') + '</td>' +
          '<td class="log-detail" title="' + esc(detail) + '">' + esc(detail) + '</td>' +
          '<td class="log-detail">' + esc((l.ip_hash || '').slice(0, 12)) + '…</td></tr>';
      }).join('') || '<tr><td colspan="6" class="empty">Nessuna voce di log.</td></tr>';
    }).catch(function (e) { toast(e.message, 'err'); });
  }
  $('#logFilterBtn').addEventListener('click', loadLogs);

  function loadDataRequests() {
    api('/api/admin/data-requests').then(function (d) {
      $('#dataReqBody').innerHTML = (d.rows || []).map(function (r) {
        var st = r.status === 'pending' ? '<span class="badge warn">in attesa</span>' : r.status === 'rejected' ? '<span class="badge err">rifiutata</span>' : '<span class="badge ok">elaborata</span>';
        return '<tr>' +
          '<td>' + dt(r.created_at) + '</td>' +
          '<td class="code-cell">' + esc(r.phone_norm || '—') + '</td>' +
          '<td>' + esc(r.request_type || r.type || '—') + '</td>' +
          '<td>' + st + '</td>' +
          '<td>' + dt(r.processed_at) + '</td>' +
          '<td class="actions">' + (r.status === 'pending' ? '<button class="btn btn-ghost btn-sm" data-dr="' + r.id + '" data-action="done" type="button">Segna elaborata</button> <button class="btn btn-ghost btn-sm" data-dr="' + r.id + '" data-action="reject" type="button">Rifiuta</button>' : '') + '</td></tr>';
      }).join('') || '<tr><td colspan="6" class="empty">Nessuna richiesta ricevuta.</td></tr>';
    }).catch(function (e) { toast(e.message, 'err'); });
  }
  $('#dataReqBody').addEventListener('click', function (ev) {
    var b = ev.target.closest('button[data-dr]');
    if (!b) return;
    api('/api/admin/data-requests/' + b.dataset.dr, { method: 'POST', body: { action: b.dataset.action } })
      .then(function () { toast('Richiesta aggiornata.', 'ok'); loadDataRequests(); })
      .catch(function (e) { toast(e.message, 'err'); });
  });

  /* ============================================================
     AVVIO
     ============================================================ */
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') { closeModal(); stopScan(); }
  });

  function boot() {
    try {
      if (window.CTSound) window.CTSound.setEnabled(false);
      if (!token) { showLogin(); return; }
      api('/api/admin/me').then(function (d) {
        admin = d.admin;
        showApp();
      }).catch(function () {
        clearSession();
        showLogin();
      });
    } catch (e) {
      console.error(e);
      showLogin();
    }
  }

  boot();
})();

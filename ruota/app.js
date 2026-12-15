/* ============================================================
   Logica del cliente: verifica codice, sorteggio, risultato.
   Il risultato è SEMPRE deciso dal server prima dell'animazione.
   ============================================================ */
(function () {
  'use strict';

  var CFG = window.CT_WHEEL_CONFIG || {};
  var API = (CFG.API_BASE || '').replace(/\/+$/, '');
  var STORE_KEY = 'ctw.v1.customer';
  var SOUND_KEY = 'ctw.v1.sound';

  var S = {
    event: null,
    prizes: [],
    code: '',
    phone: '',
    validated: false,
    win: null,
    busy: false,
    turnstileToken: '',
    turnstileWidget: null
  };

  function $(id) { return document.getElementById(id); }
  function setState(name) { document.body.dataset.state = name; }
  function show(el, yes) { if (el) el.hidden = !yes; }

  var toastTimer = null;
  function toast(msg) {
    var el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 5200);
  }

  function money(cents) {
    return (Number(cents || 0) / 100).toFixed(2).replace('.', ',') + ' €';
  }

  function fmtDate(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    if (isNaN(d)) return '—';
    try {
      return d.toLocaleDateString('it-IT', { day: '2-digit', month: 'long', year: 'numeric' });
    } catch (e) { return d.toISOString().slice(0, 10); }
  }

  function normCode(v) {
    return String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  }
  function prettyCode(v) {
    var n = normCode(v);
    if (n.length === 12) return n.slice(0, 4) + '-' + n.slice(4, 8) + '-' + n.slice(8, 12);
    return n;
  }
  function normPhone(v) {
    var d = String(v || '').replace(/\D/g, '');
    if (d.startsWith('0039')) d = d.slice(4);
    if (d.startsWith('39') && d.length > 11) d = d.slice(2);
    return d;
  }

  /* ---------------- rete ---------------- */
  function api(path, body, method) {
    var opt = {
      method: method || (body ? 'POST' : 'GET'),
      headers: { 'Accept': 'application/json' },
      mode: 'cors'
    };
    if (body) {
      opt.headers['Content-Type'] = 'application/json';
      opt.body = JSON.stringify(body);
    }
    return fetch(API + path, opt).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        data.__status = res.status;
        return data;
      });
    });
  }

  /* ---------------- avvio ---------------- */
  function boot() {
    if (window.CTWheel) window.CTWheel.startSnow();
    bindUI();
    restoreSound();

    var params = new URLSearchParams(location.search);
    var pre = params.get('c') || params.get('code') || '';
    if (pre) {
      S.code = normCode(pre);
      if ($('codeInput')) $('codeInput').value = prettyCode(S.code);
    }

    loadConfig().then(function (data) {
      applyConfig(data);
      restoreSession();
    }).catch(function () {
      setState('entry');
      var err = $('formError');
      if (err) {
        err.hidden = false;
        err.textContent = 'Servizio momentaneamente non raggiungibile. Riprova tra poco o chiedi al personale in negozio.';
      }
      renderPrizes([]);
      toast('Connessione al servizio non riuscita.');
    });
  }

  function loadConfig(attempt) {
    attempt = attempt || 0;
    var cacheBust = '?t=' + Date.now();
    return api('/api/public/config' + cacheBust).then(function (d) {
      if (!d || !d.ok) throw new Error('config');
      return d;
    }).catch(function (err) {
      // Su alcuni tunnel di anteprima la prima richiesta può essere intercettata
      // da una pagina di avviso: riproviamo prima di dichiarare il servizio offline.
      if (attempt < 2) {
        return new Promise(function (resolve) { setTimeout(resolve, 1400); })
          .then(function () { return loadConfig(attempt + 1); });
      }
      throw err;
    });
  }

  function applyConfig(data) {
    S.event = data.event || {};
    S.prizes = data.prizes || [];

    if (window.CTWheel) {
      window.CTWheel.mount($('wheelStage'), $('wheelSvg'), S.prizes);
      $('wheelStage').classList.add('is-idle');
    }

    var min = money(S.event.minSpend);
    ['minSpend', 'minSpend2'].forEach(function (id) { if ($(id)) $(id).textContent = min; });

    var p = S.event.promo || {};
    if (p.headline && $('promoHeadline')) $('promoHeadline').textContent = p.headline;
    if (p.sub && $('promoSub')) $('promoSub').textContent = p.sub;
    if (p.line && $('promoLine')) $('promoLine').textContent = p.line;
    if (p.badge && $('promoBadge')) $('promoBadge').textContent = p.badge;
    if (p.note && $('promoNote')) $('promoNote').textContent = p.note;
    document.title = (S.event.name || 'Ruota della Fortuna') + ' — CORE TECH Brescia';

    renderPrizes(S.prizes);

    if (S.event.turnstileSiteKey) setupTurnstile(S.event.turnstileSiteKey);

    var st = S.event.state;
    if (st === 'ended' || st === 'closed' || S.event.entriesEnabled === false) {
      setState('closed');
      if ($('closedTitle')) $('closedTitle').textContent = S.event.closedTitle || 'Attività conclusa';
      if ($('closedText')) $('closedText').textContent = S.event.closedText || 'La Ruota della Fortuna di Natale è terminata. I buoni già vinti restano validi.';
      show($('closedPanel'), true);
      show($('entryPanel'), false);
      return;
    }
    if (st === 'draft' || st === 'not_started') {
      setState('entry');
      if ($('formError')) {
        $('formError').hidden = false;
        $('formError').textContent = 'L’attività non è ancora iniziata. Puoi partecipare a partire dal ' +
          fmtDate(S.event.startsAt) + '.';
      }
      if ($('verifyBtn')) $('verifyBtn').disabled = true;
      if ($('spinHint')) $('spinHint').textContent = 'La ruota si attiverà all’apertura dell’attività (' + fmtDate(S.event.startsAt) + ').';
      return;
    }
    setState('entry');
  }

  function renderPrizes(list) {
    var grid = $('prizeGrid');
    if (!grid) return;
    if (!list || !list.length) {
      grid.innerHTML = '<p class="prize-note">L’elenco dei premi non è disponibile in questo momento.</p>';
      return;
    }
    var placeholder = false;
    grid.innerHTML = list.map(function (p) {
      var img = p.image || '';
      if (/\.svg(\?|$)/i.test(img)) placeholder = true;
      var badge = p.isSuper ? '' : (p.type === 'coupon' && p.couponValue ? '<span class="p-share">' + money(p.couponValue) + '</span>' : '');
      var desc = p.description || (p.type === 'coupon'
        ? 'Buono sconto utilizzabile in negozio entro ' + (p.couponValidDays || 30) + ' giorni.'
        : 'Premio fisico da ritirare in negozio, fino a esaurimento.');
      return '<article class="prize-card' + (p.isSuper ? ' is-super' : '') + '">' +
        badge +
        '<img src="' + escapeAttr(img) + '" alt="' + escapeAttr(p.name) + '" loading="lazy" width="480" height="360">' +
        '<h3>' + escapeHtml(p.name) + '</h3>' +
        '<p>' + escapeHtml(desc) + '</p>' +
        '</article>';
    }).join('');

    var note = $('prizeNote');
    if (note) {
      note.textContent = placeholder
        ? 'Le immagini attuali sono illustrazioni segnaposto in stile CORE TECH, non fotografie dei premi reali.'
        : 'Fotografie dei premi disponibili in negozio.';
    }
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function escapeAttr(s) { return escapeHtml(s).replace(/`/g, '&#96;'); }

  /* ---------------- turnstile (opzionale) ---------------- */
  function setupTurnstile(siteKey) {
    if (window.turnstile || document.querySelector('script[data-ctw-turnstile]')) {
      if (window.turnstile && $('turnstileSlot') && !S.turnstileWidget) {
        S.turnstileWidget = window.turnstile.render('#turnstileSlot', {
          sitekey: siteKey,
          theme: 'dark',
          callback: function (t) { S.turnstileToken = t; }
        });
      }
      return;
    }
    var sc = document.createElement('script');
    sc.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    sc.async = true;
    sc.defer = true;
    sc.setAttribute('data-ctw-turnstile', '1');
    sc.onload = function () {
      if (!window.turnstile || !$('turnstileSlot')) return;
      S.turnstileWidget = window.turnstile.render('#turnstileSlot', {
        sitekey: siteKey,
        theme: 'dark',
        callback: function (t) { S.turnstileToken = t; }
      });
    };
    document.head.appendChild(sc);
  }

  /* ---------------- recupero sessione ---------------- */
  function readStore() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); } catch (e) { return null; }
  }
  function writeStore(v) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(v)); } catch (e) {}
  }

  function restoreSession() {
    var saved = readStore();
    if (!saved || !saved.code || !saved.phone) return;
    // se il cliente arriva con un codice nuovo, il buono precedente non deve comparire
    if (S.code && normCode(saved.code) !== normCode(S.code)) {
      try { localStorage.removeItem(STORE_KEY); } catch (e) {}
      return;
    }
    S.code = normCode(saved.code);
    S.phone = normPhone(saved.phone);
    api('/api/public/result', { code: S.code, phone: S.phone }).then(function (d) {
      if (d && d.ok && d.win) {
        showResult(d.win, false);
      } else if (d && d.ok && !d.win) {
        // codice salvato ma mai usato: manteniamo i dati per il prossimo tentativo
        if ($('codeInput') && !$('codeInput').value) $('codeInput').value = prettyCode(S.code);
        if ($('phoneInput') && !$('phoneInput').value) $('phoneInput').value = S.phone;
      }
    }).catch(function () {});
  }

  /* ---------------- UI ---------------- */
  function bindUI() {
    var form = $('entryForm');
    if (form) form.addEventListener('submit', onSubmit);
    if ($('lookupForm')) $('lookupForm').addEventListener('submit', onLookup);
    if ($('spinBtn')) $('spinBtn').addEventListener('click', onSpin);
    if ($('soundToggle')) $('soundToggle').addEventListener('click', toggleSound);
    if ($('saveBtn')) $('saveBtn').addEventListener('click', saveVoucher);
    if ($('showQrBtn')) $('showQrBtn').addEventListener('click', function () { openQrModal(); });
    if ($('qrModalClose')) $('qrModalClose').addEventListener('click', function () { show($('qrModal'), false); });
    if ($('qrModal')) $('qrModal').addEventListener('click', function (e) {
      if (e.target === $('qrModal')) show($('qrModal'), false);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && $('qrModal') && !$('qrModal').hidden) show($('qrModal'), false);
    });

    var code = $('codeInput');
    if (code) code.addEventListener('blur', function () {
      if (code.value) code.value = prettyCode(code.value);
    });
    if (code) code.addEventListener('input', function () {
      code.setAttribute('aria-invalid', 'false');
      var err = $('formError');
      if (err) err.hidden = true;
    });
  }

  function toggleSound() {
    var on = !(document.body.dataset.sound === 'on');
    document.body.dataset.sound = on ? 'on' : 'off';
    $('soundToggle').setAttribute('aria-pressed', on ? 'true' : 'false');
    $('soundToggle').setAttribute('aria-label', on ? 'Disattiva l’audio' : 'Attiva l’audio');
    if (window.CTSound) window.CTSound.setEnabled(on);
    try { localStorage.setItem(SOUND_KEY, on ? '1' : '0'); } catch (e) {}
    if (on && window.CTSound) window.CTSound.tick(1);
  }

  function restoreSound() {
    var saved = null;
    try { saved = localStorage.getItem(SOUND_KEY); } catch (e) {}
    var on = saved === '1';
    document.body.dataset.sound = on ? 'on' : 'off';
    if ($('soundToggle')) {
      $('soundToggle').setAttribute('aria-pressed', on ? 'true' : 'false');
      $('soundToggle').setAttribute('aria-label', on ? 'Disattiva l’audio' : 'Attiva l’audio');
    }
  }

  function errBox(msg) {
    var el = $('formError');
    if (!el) { toast(msg); return; }
    el.textContent = msg;
    el.hidden = false;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  /* ---------------- verifica codice ---------------- */
  function onSubmit(e) {
    e.preventDefault();
    if (S.busy) return;
    var err = $('formError');
    if (err) err.hidden = true;

    var rawCode = $('codeInput') ? $('codeInput').value : '';
    var rawPhone = $('phoneInput') ? $('phoneInput').value : '';
    var code = normCode(rawCode);
    var phone = normPhone(rawPhone);

    if (code.length < 8) return errBox('Inserisci il codice di partecipazione completo (12 caratteri).');
    if (phone.length < 8) return errBox('Inserisci un numero di telefono valido.');

    var rules = $('rulesCheck');
    var marketing = $('marketingCheck');
    if (!rules || !rules.checked) return errBox('Devi accettare il regolamento e l’informativa privacy per partecipare.');

    S.busy = true;
    var btn = $('verifyBtn');
    if (btn) { btn.disabled = true; }

    api('/api/public/validate', { code: code, phone: phone }).then(function (d) {
      if (d && d.ok) {
        S.code = code;
        S.phone = phone;
        if (d.already && d.win) {
          showResult(d.win, false);
          return;
        }
        S.validated = true;
        S.prizes = d.prizes || S.prizes;
        markReady(d.maskedPhone || ('+' + phone));
        setState('ready');
        toast('Codice valido: la ruota è attiva.');
        return;
      }
      handleError(d);
    }).catch(function () {
      errBox('Connessione assente. Controlla la rete e riprova: il codice non è stato utilizzato.');
    }).then(function () {
      S.busy = false;
      if (btn && !S.validated) btn.disabled = false;
    });
  }

  function onLookup(e) {
    e.preventDefault();
    var out = $('lookupOut');
    if (!out) return;
    var code = normCode($('lookupCode') ? $('lookupCode').value : '');
    var phone = normPhone($('lookupPhone') ? $('lookupPhone').value : '');
    out.hidden = false;
    out.className = 'lookup-out';
    if (code.length < 8 || phone.length < 8) {
      out.className = 'lookup-out err';
      out.textContent = 'Inserisci il codice di ritiro completo e il numero di telefono usato per partecipare.';
      return;
    }
    var btn = $('lookupBtn');
    if (btn) btn.disabled = true;
    api('/api/public/lookup', { redeemCode: code, phone: phone }).then(function (d) {
      if (!d || !d.ok || !d.win) throw new Error((d && d.message) || 'Nessun premio trovato con questi dati.');
      var w = d.win;
      var label = { won: 'Da ritirare in negozio', redeemed: 'Già ritirato', expired: 'Scaduto' }[w.status] || w.status;
      var exp = w.redeemExpiresAt ? fmtDate(w.redeemExpiresAt) : '—';
      out.className = 'lookup-out';
      out.innerHTML =
        '<strong>' + escapeHtml(w.prize && w.prize.name ? w.prize.name : 'Premio') + '</strong><br>' +
        'Codice di ritiro: <b>' + escapeHtml(w.redeemCode || code) + '</b><br>' +
        'Stato: ' + escapeHtml(label) + ' · valido fino al ' + escapeHtml(exp) +
        (w.prize && w.prize.terms ? '<br><span style="color:#9fb4d2">' + escapeHtml(w.prize.terms) + '</span>' : '');
    }).catch(function (err) {
      out.className = 'lookup-out err';
      out.textContent = err.message || 'Ricerca non riuscita. Controlla i dati o chiedi in negozio.';
    }).then(function () { if (btn) btn.disabled = false; });
  }

  function markReady(masked) {
    var form = $('entryForm');
    if (form) form.hidden = true;
    var head = document.querySelector('#entryPanel .panel-head');
    if (head) head.hidden = true;
    show($('readyPanel'), true);
    if ($('readyPhone')) $('readyPhone').textContent = masked;
    if ($('spinBtn')) $('spinBtn').disabled = false;
    if ($('spinHint')) $('spinHint').textContent = 'Tutto pronto: premi GIRA al centro della ruota.';
    var panel = $('entryPanel');
    if (panel) panel.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function handleError(d) {
    var code = d && d.code;
    var map = {
      code_format: 'Il codice non è completo. Controlla il tagliando.',
      phone_invalid: 'Numero di telefono non valido.',
      code_not_found: 'Codice non riconosciuto. Controlla con il personale.',
      code_used: 'Questo codice è già stato utilizzato.',
      code_revoked: 'Questo codice è stato annullato dal negozio.',
      code_expired: 'Questo codice è scaduto: chiedi al personale un nuovo tagliando.',
      spend_too_low: 'Questo codice non raggiunge la spesa minima richiesta.',
      phone_limit: 'Questo numero risulta già partecipante: si può partecipare una sola volta.',
      event_not_started: 'L’attività non è ancora iniziata.',
      event_closed: 'L’attività è conclusa.',
      rate_limited: 'Troppi tentativi. Attendi qualche minuto e riprova.',
      out_of_stock: 'I premi disponibili sono terminati.'
    };
    var msg = (d && d.message) || map[code] || 'Verifica non riuscita. Riprova o chiedi al personale.';
    if (code === 'out_of_stock') {
      setState('closed');
      if ($('closedTitle')) $('closedTitle').textContent = 'Premi esauriti';
      if ($('closedText')) $('closedText').textContent = 'Tutti i premi in palio sono stati distribuiti. Grazie per aver partecipato!';
      show($('closedPanel'), true);
      show($('entryPanel'), false);
    }
    if (window.CTSound) window.CTSound.error();
    errBox(msg);
  }

  /* ---------------- sorteggio ---------------- */
  function onSpin() {
    if (S.busy) return;
    if (!S.validated) {
      toast('Inserisci prima il codice di partecipazione.');
      if ($('codeInput')) $('codeInput').focus();
      return;
    }
    if (window.CTWheel && window.CTWheel.spinning) return;

    S.busy = true;
    if ($('spinBtn')) $('spinBtn').disabled = true;
    show($('spinOverlay'), false);

    api('/api/public/draw', {
      code: S.code,
      phone: S.phone,
      acceptRules: true,
      marketing: !!($('marketingCheck') && $('marketingCheck').checked),
      turnstileToken: S.turnstileToken || undefined
    }).then(function (d) {
      if (!d || !d.ok) {
        handleError(d);
        S.busy = false;
        if ($('spinBtn')) $('spinBtn').disabled = false;
        return;
      }
      var win = d.win;
      var idx = indexOfPrize(win);
      show($('spinOverlay'), true);
      setState('spinning');
      var duration = win && win.prize && win.prize.isSuper ? 6800 : 6100;
      var p = window.CTWheel
        ? window.CTWheel.spinTo(idx, { duration: duration, turns: 6 + Math.floor(Math.random() * 2) })
        : Promise.resolve(true);

      p.then(function () {
        show($('spinOverlay'), false);
        S.win = win;
        if (d.recovered) toast('Avevi già girato la ruota: questo è il tuo premio.');
        showResult(win, true);
        S.busy = false;
      });
    }).catch(function () {
      show($('spinOverlay'), false);
      setState(S.validated ? 'ready' : 'entry');
      if ($('spinBtn')) $('spinBtn').disabled = false;
      S.busy = false;
      toast('Connessione interrotta: il risultato non è stato registrato. Riprova.');
    });
  }

  function indexOfPrize(win) {
    if (!win || !win.prize) return 0;
    var name = win.prize.name;
    for (var i = 0; i < S.prizes.length; i++) {
      if (S.prizes[i].name === name) return i;
    }
    // il premio potrebbe non essere più attivo: si usa il primo spicchio
    return 0;
  }

  /* ---------------- risultato ---------------- */
  function showResult(win, animate) {
    if (!win) return;
    S.win = win;
    S.validated = false;
    setState('result');
    show($('entryPanel'), false);
    show($('closedPanel'), false);
    show($('resultPanel'), true);
    if ($('spinBtn')) $('spinBtn').disabled = true;
    if ($('spinHint')) $('spinHint').textContent = 'Premio assegnato: mostralo al personale.';

    var prize = win.prize || {};
    var isSuper = !!prize.isSuper;

    // ripristino dopo refresh: la ruota mostra subito il premio già assegnato
    if (!animate && window.CTWheel && S.prizes.length) {
      window.CTWheel.setRotation(-indexOfPrize(win) * (360 / S.prizes.length));
    }

    if ($('resultKicker')) $('resultKicker').textContent = isSuper ? 'CONGRATULAZIONI!' : 'COMPLIMENTI!';
    if ($('resultTitle')) $('resultTitle').textContent = isSuper ? 'HAI VINTO IL SUPER PREMIO!' : 'HAI VINTO!';
    if ($('resultSub')) $('resultSub').textContent = isSuper
      ? 'Un premio speciale, preparato per la grande inaugurazione.'
      : 'Il tuo premio è riservato in negozio: mostralo per ritirarlo.';

    if ($('resultImage')) {
      $('resultImage').src = prize.image || '/ruota/img/mini-box.svg';
      $('resultImage').alt = prize.name || 'Premio vinto';
    }
    show($('superFlag'), isSuper);
    if ($('resultPrize')) $('resultPrize').textContent = prize.name || 'Premio';
    if ($('resultDesc')) {
      var localPrize = null;
      for (var i = 0; i < S.prizes.length; i++) {
        if (S.prizes[i].name === prize.name) { localPrize = S.prizes[i]; break; }
      }
      $('resultDesc').textContent = (localPrize && localPrize.description) || prizeDescription(prize);
    }
    if ($('resultCode')) $('resultCode').textContent = win.redeemCode || '—';
    if ($('resultExpiry')) $('resultExpiry').textContent = fmtDate(win.redeemExpiresAt);

    var terms = $('resultTerms');
    if (terms) {
      var lines = [];
      if (prize.type === 'coupon') {
        if (prize.couponValue) lines.push('Valore del buono: ' + money(prize.couponValue) + '.');
        lines.push('Utilizzabile una sola volta, non cumulabile con altre promozioni.');
      } else {
        lines.push('Ritiro in negozio entro la data indicata, presentando il codice di ritiro.');
      }
      if (prize.terms) lines.push(String(prize.terms));
      if (win.status === 'redeemed') lines.push('Premio già riscattato in negozio.');
      if (win.status === 'expired') lines.push('Buono scaduto.');
      terms.textContent = lines.join(' ');
    }

    renderQR('qrcode', win.redeemCode || '');
    if (win.redeemCode) {
      writeStore({ code: S.code || '', phone: S.phone || '', redeemCode: win.redeemCode, at: Date.now() });
    }

    if (animate) {
      setState('result');
      if (window.CTWheel) window.CTWheel.celebrate(isSuper);
      if (window.CTSound) {
        if (document.body.dataset.sound === 'on') {
          if (isSuper) window.CTSound.superWin(); else window.CTSound.win();
        }
      }
    }

    setTimeout(function () {
      var panel = $('resultPanel');
      if (panel) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, animate ? 60 : 0);
  }

  function prizeDescription(prize) {
    if (prize.type === 'coupon') {
      var d = prize.couponValidDays || (S.event && S.event.redeemValidDays) || 30;
      return 'Buono sconto valido ' + d + ' giorni dalla vincita, utilizzabile in negozio alle condizioni indicate.';
    }
    return 'Premio fisico da ritirare in negozio. Presenta il codice di ritiro o il QR al personale.';
  }

  /* ---------------- QR ---------------- */
  function makeQr(text) {
    if (!text || typeof qrcode !== 'function') return null;
    try {
      var q = qrcode(0, 'M');
      q.addData(text);
      q.make();
      return q;
    } catch (e) { return null; }
  }

  function renderQR(containerId, text) {
    var box = $(containerId);
    if (!box) return;
    var q = makeQr(text);
    if (!q) { box.textContent = text || ''; return; }
    box.innerHTML = q.createSvgTag({ cellSize: 6, margin: 0, scalable: true });
    var svg = box.querySelector('svg');
    if (svg) {
      svg.removeAttribute('width');
      svg.removeAttribute('height');
      svg.setAttribute('role', 'img');
      svg.setAttribute('aria-label', 'Codice QR ' + text);
    }
  }

  function openQrModal() {
    if (!S.win) return;
    renderQR('qrModalCanvas', S.win.redeemCode || '');
    if ($('qrModalTitle')) $('qrModalTitle').textContent = (S.win.prize && S.win.prize.name) || 'Premio';
    if ($('qrModalCode')) $('qrModalCode').textContent = S.win.redeemCode || '';
    show($('qrModal'), true);
  }

  /* ---------------- buono scaricabile ---------------- */
  function saveVoucher() {
    if (!S.win) return;
    try {
      var w = 1000, h = 1420;
      var cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      var ctx = cv.getContext('2d');
      var g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, '#06172e');
      g.addColorStop(0.55, '#040f22');
      g.addColorStop(1, '#071f3d');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);

      ctx.strokeStyle = 'rgba(233,195,124,.85)';
      ctx.lineWidth = 3;
      ctx.strokeRect(28, 28, w - 56, h - 56);
      ctx.strokeStyle = 'rgba(233,195,124,.28)';
      ctx.lineWidth = 1;
      ctx.strokeRect(46, 46, w - 92, h - 92);

      ctx.textAlign = 'center';
      ctx.fillStyle = '#e9c37c';
      ctx.font = '600 24px "Space Grotesk", Arial, sans-serif';
      ctx.fillText('C O R E   T E C H   ·   B R E S C I A', w / 2, 116);

      ctx.fillStyle = '#ffffff';
      ctx.font = '700 46px "Space Grotesk", Arial, sans-serif';
      ctx.fillText(S.win.prize && S.win.prize.isSuper ? 'SUPER PREMIO' : 'BUONO PREMIO', w / 2, 186);

      ctx.fillStyle = '#9db2ce';
      ctx.font = '400 20px "DM Sans", Arial, sans-serif';
      ctx.fillText('Ruota della Fortuna di Natale — Grande Inaugurazione', w / 2, 226);

      var name = (S.win.prize && S.win.prize.name) || 'Premio';
      ctx.fillStyle = '#ffe9b0';
      ctx.font = '700 ' + (name.length > 26 ? 34 : 42) + 'px "Space Grotesk", Arial, sans-serif';
      wrapText(ctx, name, w / 2, 316, 800, 46);

      var qSize = 320;
      var qx = (w - qSize) / 2, qy = 372;
      ctx.fillStyle = '#ffffff';
      roundRect(ctx, qx - 14, qy - 14, qSize + 28, qSize + 28, 18);
      ctx.fill();
      var q = makeQr(S.win.redeemCode || '');
      if (q) drawQrMatrix(ctx, q, qx, qy, qSize);

      ctx.fillStyle = '#9db2ce';
      ctx.font = '400 18px "DM Sans", Arial, sans-serif';
      ctx.fillText('CODICE DI RITIRO', w / 2, 782);
      ctx.fillStyle = '#ffe9b0';
      ctx.font = '700 36px "Space Grotesk", Arial, sans-serif';
      ctx.fillText(S.win.redeemCode || '', w / 2, 828);

      ctx.fillStyle = '#ffffff';
      ctx.font = '600 21px "Space Grotesk", Arial, sans-serif';
      ctx.fillText('Valido fino al ' + fmtDate(S.win.redeemExpiresAt), w / 2, 892);

      ctx.fillStyle = '#c9d9ee';
      ctx.font = '400 19px "DM Sans", Arial, sans-serif';
      wrapText(ctx, (S.win.prize && S.win.prize.type === 'coupon'
        ? 'Buono non cumulabile con altre promozioni. Utilizzabile una sola volta in negozio.'
        : 'Premio da ritirare in negozio presentando questo buono.'), w / 2, 944, 760, 30);

      ctx.fillStyle = '#9db2ce';
      ctx.font = '400 18px "DM Sans", Arial, sans-serif';
      ctx.fillText('CORE TECH — Via Luigi Apollonio 15, 25128 Brescia (BS)', w / 2, 1050);
      ctx.fillText('Tel. 327 273 4276 · P.IVA 01939010334', w / 2, 1084);

      ctx.fillStyle = 'rgba(233,195,124,.75)';
      ctx.font = '400 16px "DM Sans", Arial, sans-serif';
      wrapText(ctx, 'Mostra questo buono al personale: il premio può essere riscattato una sola volta.', w / 2, 1160, 720, 24);

      ctx.fillStyle = 'rgba(157,178,206,.7)';
      ctx.font = '400 14px "DM Sans", Arial, sans-serif';
      ctx.fillText('Documento non fiscale. Conservalo fino al ritiro del premio.', w / 2, 1330);

      cv.toBlob(function (blob) {
        if (!blob) { toast('Salvataggio non riuscito: usa lo screenshot del buono.'); return; }
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'CoreTech-Buono-' + String(S.win.redeemCode || 'premio').replace(/[^A-Za-z0-9-]/g, '') + '.png';
        document.body.appendChild(a);
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1200);
        toast('Buono salvato. Puoi mostrarlo anche in negozio dal telefono.');
      }, 'image/png');
    } catch (e) {
      toast('Salvataggio non riuscito: usa lo screenshot del buono.');
    }
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function wrapText(ctx, text, cx, y, maxWidth, lineHeight) {
    var words = String(text || '').split(' ');
    var line = '';
    var lines = [];
    words.forEach(function (word) {
      var test = line ? line + ' ' + word : word;
      if (ctx.measureText(test).width > maxWidth && line) {
        lines.push(line); line = word;
      } else line = test;
    });
    if (line) lines.push(line);
    lines.forEach(function (l, i) { ctx.fillText(l, cx, y + i * lineHeight); });
  }

  function drawQrMatrix(ctx, q, x, y, size) {
    var n = q.getModuleCount();
    var cell = size / n;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x, y, size, size);
    ctx.fillStyle = '#04101f';
    for (var r = 0; r < n; r++) {
      for (var c = 0; c < n; c++) {
        if (q.isDark(r, c)) {
          ctx.fillRect(x + c * cell, y + r * cell, Math.ceil(cell), Math.ceil(cell));
        }
      }
    }
  }

  /* ---------------- avvio ---------------- */
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();

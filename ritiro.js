/* CORE TECH · Ritiro e riconsegna a domicilio
   Logica del preventivo (indirizzo → distanza stradale → costo) e del modulo in 3 passaggi.
   Nessuna chiave API: geocodifica e percorso usano servizi OpenStreetMap pubblici.
   Tutte le regole di prezzo vengono ricalcolate anche lato server (Supabase RPC). */
(function (root) {
  'use strict';

  /* ------------------------------------------------------------------
     Configurazione
     ------------------------------------------------------------------ */
  var SUPABASE_URL = 'https://gnnjsfaxppqewvndvzkh.supabase.co';
  var SUPABASE_KEY = 'sb_publishable_QJOQrUpUERsmxrdQ72y7_Q_hq-5SGzc';

  var SHOP = { lat: 45.5465394, lng: 10.2237099, address: 'Via Luigi Apollonio 15, 25128 Brescia' };

  var DEFAULTS = {
    active: true,
    base_fee: 2,
    per_km_fee: 1,
    min_fee: 5,
    max_km: 10,
    free_tiers: [{ min_repair: 100, max_km: 3 }, { min_repair: 150, max_km: 5 }],
    slots: {
      '1': ['09:30-11:00', '11:00-12:30', '14:30-16:00', '16:00-17:30', '17:30-19:00'],
      '2': ['09:30-11:00', '11:00-12:30', '14:30-16:00', '16:00-17:30', '17:30-19:00'],
      '3': ['09:30-11:00', '11:00-12:30', '14:30-16:00', '16:00-17:30', '17:30-19:00'],
      '4': ['09:30-11:00', '11:00-12:30', '14:30-16:00', '16:00-17:30', '17:30-19:00'],
      '5': ['09:30-11:00', '11:00-12:30', '14:30-16:00', '16:00-17:30', '17:30-19:00'],
      '6': ['09:30-11:00', '11:00-12:30', '14:30-16:00'],
      '7': []
    },
    closed_dates: [],
    lead_days: 1,
    horizon_days: 45,
    whatsapp: '393272734276',
    shop_address: SHOP.address,
    note_public: ''
  };

  var CACHE_KEY = 'ct_ritiro_cache_v1';
  var CACHE_TTL = 30 * 24 * 3600 * 1000;

  /* Endpoint sovrascrivibili solo per i test automatici (window.CT_RITIRO_ENDPOINTS). */
  var EP = {
    geo: 'https://nominatim.openstreetmap.org/search',
    route: 'https://router.project-osrm.org/route/v1/driving'
  };

  var cfg = clone(DEFAULTS);

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function merge(base, extra) {
    var out = clone(base);
    if (!extra || typeof extra !== 'object') return out;
    Object.keys(extra).forEach(function (k) {
      if (extra[k] === undefined || extra[k] === null) return;
      if (typeof extra[k] === 'object' && !Array.isArray(extra[k]) && typeof out[k] === 'object' && out[k] && !Array.isArray(out[k])) {
        out[k] = merge(out[k], extra[k]);
      } else {
        out[k] = extra[k];
      }
    });
    return out;
  }

  /* ------------------------------------------------------------------
     Funzioni pure (testabili)
     ------------------------------------------------------------------ */
  function ceilKm(km) {
    var n = Number(km);
    if (!isFinite(n) || n <= 0) return 0;
    return Math.ceil(n - 1e-9);
  }

  function calcFee(distanceKm, c) {
    c = c || cfg;
    var km = Number(distanceKm);
    if (!isFinite(km) || km <= 0) return null;
    var raw = Number(c.base_fee) + Number(c.per_km_fee) * ceilKm(km);
    var fee = Math.max(Number(c.min_fee), raw);
    return Math.round(fee * 100) / 100;
  }

  function freeTierFor(repairAmount, distanceKm, tiers) {
    var list = tiers || cfg.free_tiers || [];
    var amount = Number(repairAmount);
    var km = Number(distanceKm);
    if (!isFinite(amount) || !isFinite(km)) return null;
    for (var i = 0; i < list.length; i++) {
      var t = list[i];
      if (amount >= Number(t.min_repair) && km <= Number(t.max_km)) return t;
    }
    return null;
  }

  function money(n) {
    var v = Number(n);
    if (!isFinite(v)) return '—';
    var s = (Math.round(v * 100) / 100).toFixed(2).replace('.', ',');
    return s.replace(/,00$/, '') + ' €';
  }

  function parseISODate(iso) {
    if (!iso || typeof iso !== 'string') return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
    if (!m) return null;
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (d.getFullYear() !== Number(m[1]) || d.getMonth() !== Number(m[2]) - 1 || d.getDate() !== Number(m[3])) return null;
    return d;
  }

  function isoOf(d) {
    var y = d.getFullYear();
    var m = ('0' + (d.getMonth() + 1)).slice(-2);
    var day = ('0' + d.getDate()).slice(-2);
    return y + '-' + m + '-' + day;
  }

  function addDays(d, n) {
    var x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    x.setDate(x.getDate() + n);
    return x;
  }

  function isoDow(iso) {
    var d = parseISODate(iso);
    if (!d) return 0;
    var w = d.getDay(); // 0 = domenica
    return w === 0 ? 7 : w;
  }

  function slotsForDate(iso, c) {
    c = c || cfg;
    var key = String(isoDow(iso));
    var list = (c.slots && c.slots[key]) || [];
    return Array.isArray(list) ? list.slice() : [];
  }

  function todayISO(now) {
    return isoOf(now || new Date());
  }

  function dateUnavailableReason(iso, c, now) {
    c = c || cfg;
    var today = todayISO(now);
    var d = parseISODate(iso);
    if (!d) return 'Scegli una data valida.';
    var minIso = isoOf(addDays(parseISODate(today), Math.max(Number(c.lead_days) || 0, 0)));
    var maxIso = isoOf(addDays(parseISODate(today), Math.max(Number(c.horizon_days) || 1, 1)));
    if (iso < minIso) return 'Questa data è troppo vicina: il primo giorno utile è il ' + itDate(minIso) + '.';
    if (iso > maxIso) return 'Si può prenotare al massimo fino al ' + itDate(maxIso) + '.';
    if (isoDow(iso) === 7) return 'La domenica non effettuiamo ritiri.';
    if ((c.closed_dates || []).indexOf(iso) !== -1) return 'In questa data il negozio è chiuso: scegli un altro giorno.';
    if (!slotsForDate(iso, c).length) return 'In questa data non ci sono fasce disponibili: scegli un altro giorno.';
    return '';
  }

  var WD = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
  var WD_SHORT = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'];

  function itDate(iso) {
    var d = parseISODate(iso);
    if (!d) return iso || '';
    return d.getDate() + '/' + (d.getMonth() + 1) + '/' + d.getFullYear();
  }

  function itDateLong(iso) {
    var d = parseISODate(iso);
    if (!d) return iso || '';
    return WD[d.getDay()] + ' ' + d.getDate() + '/' + (d.getMonth() + 1);
  }

  function normalizePhone(v) {
    var s = String(v || '').replace(/[^\d+]/g, '').replace(/(?!^)\+/g, '');
    if (s.indexOf('+') === 0) return s;
    if (s.indexOf('00') === 0) return '+' + s.slice(2);
    if (s.indexOf('39') === 0 && s.length >= 11) return '+' + s;      // già con prefisso Italia
    if (s.indexOf('0') === 0) return '+39' + s;                        // fisso italiano
    if (s.indexOf('3') === 0 && s.length >= 9) return '+39' + s;       // cellulare italiano
    return s ? '+' + s : '';
  }

  function waNumber(v) {
    return normalizePhone(v).replace(/\D/g, '');
  }

  function deviceLabel(t) {
    var map = {
      smartphone: 'Smartphone', tablet: 'Tablet', portatile: 'Computer portatile',
      fisso: 'Computer fisso', console: 'Console di gioco', smartwatch: 'Smartwatch', altro: 'Altro'
    };
    return map[t] || (t || '');
  }

  function validateRequest(p, c, now) {
    c = c || cfg;
    var errors = [];
    var name = String(p.name || '').trim();
    var phone = normalizePhone(p.phone);
    var address = String(p.address || '').trim();

    if (name.length < 2 || name.length > 90) errors.push('Inserisci nome e cognome.');
    if (phone.replace(/\D/g, '').length < 6) errors.push('Inserisci un numero di telefono valido.');
    if (address.length < 5) errors.push('Inserisci l\'indirizzo completo.');
    if (!p.device_type || ['smartphone', 'tablet', 'portatile', 'fisso', 'console', 'smartwatch', 'altro'].indexOf(p.device_type) === -1) {
      errors.push('Scegli il tipo di dispositivo.');
    }
    if (String(p.problem || '').trim().length < 4) errors.push('Descrivi brevemente il problema.');
    if (!p.distance_km || Number(p.distance_km) <= 0) errors.push('Verifica l\'indirizzo: manca la distanza calcolata.');
    var dr = p.preferred_date ? dateUnavailableReason(p.preferred_date, c, now) : 'Scegli la data preferita per il ritiro.';
    if (dr) errors.push(dr);
    if (!p.preferred_slot || slotsForDate(p.preferred_date, c).indexOf(p.preferred_slot) === -1) {
      errors.push('Scegli una fascia oraria disponibile.');
    }
    if (!p.consent_ok) errors.push('Serve il consenso al trattamento dei dati per inviare la richiesta.');
    return errors;
  }

  function buildWhatsAppMessage(p, c, ref) {
    c = c || cfg;
    var lines = [];
    lines.push('Buongiorno CORE TECH, vorrei prenotare il servizio di ritiro e riconsegna a domicilio.');
    lines.push('');
    lines.push('Nome: ' + String(p.name || '').trim());
    lines.push('Telefono: ' + String(p.phone || '').trim());
    lines.push('Indirizzo: ' + String(p.address || '').trim() +
      (p.cap ? ', ' + p.cap : '') + (p.comune ? ' ' + p.comune : ''));
    if (p.citofono) lines.push('Citofono: ' + p.citofono);
    if (p.piano) lines.push('Piano: ' + p.piano);
    var dev = deviceLabel(p.device_type) +
      (p.brand ? ' · ' + p.brand : '') +
      (p.model ? ' ' + p.model : '');
    lines.push('Dispositivo: ' + dev.trim());
    lines.push('Problema: ' + String(p.problem || '').trim());
    if (p.distance_km) lines.push('Distanza: ' + (Math.round(Number(p.distance_km) * 10) / 10) + ' km');
    if (p.out_of_range) {
      lines.push('Costo stimato del servizio: fuori zona (' + Number(c.max_km) + ' km), chiedo un preventivo');
    } else if (p.fee !== null && p.fee !== undefined) {
      lines.push('Costo stimato del servizio: ' + money(p.fee));
    }
    if (p.preferred_date) lines.push('Data preferita: ' + itDate(p.preferred_date));
    if (p.preferred_slot) lines.push('Fascia oraria: ' + p.preferred_slot);
    if (p.notes) lines.push('Note: ' + p.notes);
    if (ref) lines.push('Rif. richiesta: ' + ref);
    lines.push('');
    lines.push('Resto in attesa della conferma dell\'appuntamento. Grazie!');
    return lines.join('\n');
  }

  function waLink(text, c) {
    c = c || cfg;
    return 'https://wa.me/' + waNumber(c.whatsapp) + '?text=' + encodeURIComponent(text);
  }

  /* ------------------------------------------------------------------
     Rete
     ------------------------------------------------------------------ */
  function cacheRead() {
    try { return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function cacheWrite(obj) {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(obj)); } catch (e) {}
  }
  function cacheGet(kind, key) {
    var all = cacheRead();
    var hit = all[kind + ':' + key];
    if (!hit || (Date.now() - hit.t) > CACHE_TTL) return null;
    return hit.v;
  }
  function cacheSet(kind, key, value) {
    var all = cacheRead();
    all[kind + ':' + key] = { v: value, t: Date.now() };
    var keys = Object.keys(all);
    if (keys.length > 120) { keys.slice(0, keys.length - 120).forEach(function (k) { delete all[k]; }); }
    cacheWrite(all);
  }

  function fetchJSON(url, opts, ms) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, ms || 14000);
    var o = Object.assign({ method: 'GET', headers: { 'Accept': 'application/json' } }, opts || {});
    if (ctrl) o.signal = ctrl.signal;
    return fetch(url, o).then(function (r) {
      return r.text().then(function (t) {
        if (!r.ok) {
          var msg = 'Errore ' + r.status;
          try { var j = JSON.parse(t); msg = j.message || j.error_description || j.hint || msg; } catch (e) {}
          var err = new Error(msg); err.status = r.status; throw err;
        }
        try { return t ? JSON.parse(t) : null; } catch (e) { return null; }
      });
    }).then(function (v) { clearTimeout(timer); return v; }, function (e) {
      clearTimeout(timer);
      if (e && e.name === 'AbortError') throw new Error('Il servizio mappe non ha risposto in tempo.');
      throw e;
    });
  }

  function geocode(street, cap, city) {
    var key = [street, cap, city].join('|').toLowerCase().replace(/\s+/g, ' ').trim();
    var hit = cacheGet('geo', key);
    if (hit) return Promise.resolve(hit);

    function q(params) {
      var qs = Object.keys(params).map(function (k) { return k + '=' + encodeURIComponent(params[k]); }).join('&');
      return fetchJSON(EP.geo + '?' + qs, { headers: { 'Accept': 'application/json', 'Accept-Language': 'it' } })
        .then(function (rows) {
          if (!Array.isArray(rows) || !rows.length) return null;
          var r = rows[0];
          return { lat: Number(r.lat), lng: Number(r.lon), label: r.display_name || '', raw: r };
        });
    }

    /* "Via Triumplina 120" → street="Via Triumplina" + housenumber="120":
       Nominatim riconosce il civico solo se è un campo separato. */
    var mNum = String(street).match(/^(.*?)[,\s]+(\d{1,4}\s?[a-zA-Z]?)$/);
    var streetName = mNum ? mNum[1].trim() : street;
    var houseNum = mNum ? mNum[2].replace(/\s+/g, '') : '';

    var structured = {
      street: streetName,
      postalcode: cap || '',
      city: city || '',
      country: 'Italia',
      format: 'jsonv2',
      addressdetails: 1,
      limit: 1,
      countrycodes: 'it',
      'accept-language': 'it',
      // bias intorno a Brescia (circa 30 km)
      viewbox: (SHOP.lng - 0.45) + ',' + (SHOP.lat + 0.3) + ',' + (SHOP.lng + 0.45) + ',' + (SHOP.lat - 0.3),
      bounded: 0
    };
    if (houseNum) structured.housenumber = houseNum;
    var clean = {};
    Object.keys(structured).forEach(function (k) { if (structured[k] !== '' && structured[k] !== null) clean[k] = structured[k]; });

    return q(clean).then(function (res) {
      if (res) return res;
      var free = [street, cap, city, 'Italia'].filter(Boolean).join(', ');
      return q({ q: free, format: 'jsonv2', addressdetails: 1, limit: 1, countrycodes: 'it', 'accept-language': 'it' });
    }).then(function (res) {
      if (!res) throw new Error('Indirizzo non riconosciuto. Controlla via, numero civico e CAP.');
      /* avvisa se il civico non è stato trovato: la distanza resta quella della via */
      res.number_missing = !!houseNum && !new RegExp('(^|[^0-9])' + houseNum + '([^0-9]|$)').test(String(res.label || ''));
      cacheSet('geo', key, res);
      return res;
    });
  }

  function roadKm(from, to) {
    var key = [from.lat.toFixed(4), from.lng.toFixed(4), to.lat.toFixed(4), to.lng.toFixed(4)].join(',');
    var hit = cacheGet('km', key);
    if (hit) return Promise.resolve(hit);
    var url = EP.route + '/' + from.lng + ',' + from.lat + ';' + to.lng + ',' + to.lat + '?overview=false&alternatives=false&steps=false';
    return fetchJSON(url).then(function (j) {
      var r = j && j.routes && j.routes[0];
      if (!r || !isFinite(r.distance)) throw new Error('Percorso non disponibile.');
      var km = Math.round((r.distance / 1000) * 10) / 10;
      if (km <= 0) throw new Error('Percorso non disponibile.');
      cacheSet('km', key, km);
      return km;
    });
  }

  /* ------------------------------------------------------------------
     Preventivo
     ------------------------------------------------------------------ */
  function quoteAddress(street, cap, city) {
    if (!String(street || '').trim()) return Promise.reject(new Error('Inserisci l\'indirizzo (via e numero civico).'));
    if (cap && !/^\d{5}$/.test(String(cap))) return Promise.reject(new Error('Il CAP deve avere 5 cifre.'));
    var geo;
    return geocode(String(street).trim(), String(cap || '').trim(), String(city || 'Brescia').trim())
      .then(function (g) { geo = g; return roadKm(SHOP, g); })
      .then(function (km) {
        var out = km > Number(cfg.max_km);
        return {
          lat: geo.lat, lng: geo.lng, label: geo.label,
          number_missing: !!geo.number_missing,
          km: km, kmCeil: ceilKm(km),
          fee: out ? null : calcFee(km, cfg),
          out_of_range: out,
          max_km: Number(cfg.max_km)
        };
      });
  }

  /* ------------------------------------------------------------------
     UI
     ------------------------------------------------------------------ */
  var isBrowser = typeof document !== 'undefined' && typeof document.getElementById === 'function';
  var state = { step: 1, quote: null, submitting: false, cfgLoaded: false };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function renderRules() {
    var body = $('fee-body');
    if (body) {
      var rows = '';
      var max = Math.max(1, Math.round(Number(cfg.max_km)));
      for (var km = 1; km <= max; km++) {
        rows += '<tr><td>' + km + ' km</td><td>' + money(calcFee(km, cfg)) + '</td></tr>';
      }
      rows += '<tr><td>oltre ' + max + ' km</td><td>preventivo su WhatsApp</td></tr>';
      body.innerHTML = rows;
    }
    var rules = $('price-rules');
    if (rules) {
      rules.innerHTML =
        '<div class="pr-item"><span>Base</span><b>' + money(cfg.base_fee) + '</b></div>' +
        '<div class="pr-item"><span>Al chilometro</span><b>' + money(cfg.per_km_fee) + '/km</b></div>' +
        '<div class="pr-item"><span>Minimo</span><b>' + money(cfg.min_fee) + '</b></div>' +
        '<div class="pr-item"><span>Zona standard</span><b>fino a ' + Number(cfg.max_km) + ' km</b></div>';
    }
    var free = $('free-list');
    if (free && Array.isArray(cfg.free_tiers) && cfg.free_tiers.length) {
      free.innerHTML = cfg.free_tiers.map(function (t) {
        return '<li>Riparazione confermata da <b>' + money(t.min_repair) + '</b> e indirizzo entro <b>' +
          Number(t.max_km) + ' km</b> dal negozio: ritiro e riconsegna gratuiti.</li>';
      }).join('') +
        '<li>La gratuità si calcola sull\'importo finale della riparazione deciso dal negozio, non su quanto scritto dal cliente.</li>' +
        '<li>Se dopo la diagnosi decidi di non riparare, il costo del ritiro e della riconsegna resta dovuto.</li>' +
        '<li>La diagnosi è sempre gratuita e il preventivo arriva prima di iniziare.</li>';
    }
  }

  function loadConfig() {
    return fetchJSON(SUPABASE_URL + '/rest/v1/rpc/pickup_config', {
      method: 'POST',
      headers: {
        'apikey': SUPABASE_KEY,
        'Authorization': 'Bearer ' + SUPABASE_KEY,
        'Content-Type': 'application/json'
      },
      body: '{}'
    }, 9000).then(function (j) {
      if (j && typeof j === 'object') {
        cfg = merge(DEFAULTS, j);
        state.cfgLoaded = true;
        renderRules();
      }
      return cfg;
    }).catch(function () { return cfg; }); // offline / non configurato: restano i valori di listino
  }

  function resultHTML(q, opts) {
    opts = opts || {};
    var cls = q.out_of_range ? ' is-warn' : '';
    var price = q.out_of_range ? 'Fuori zona' : money(q.fee);
    var html = '<div class="res-card' + cls + '">' +
      '<div class="res-top"><span>Ritiro + riconsegna</span><b>' + esc(price) + '</b></div>' +
      '<p class="res-addr"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7Zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5Z"/></svg><span>' +
        '<b>Indirizzo riconosciuto</b><br>' + esc(q.label || '') + '</span></p>' +
      '<div class="res-grid">' +
        '<div><span>Distanza (andata)</span><strong>' + (Math.round(q.km * 10) / 10) + ' km</strong></div>' +
        '<div><span>Km fatturati</span><strong>' + q.kmCeil + ' km</strong></div>' +
        '<div><span>Zona</span><strong>' + (q.out_of_range ? 'oltre ' + q.max_km + ' km' : 'standard') + '</strong></div>' +
      '</div>';

    if (q.out_of_range) {
      html += '<p class="res-free">Siamo oltre i ' + q.max_km + ' km: il costo non è automatico. Scrivici su WhatsApp con l\'indirizzo e ti mandiamo un preventivo su misura.</p>' +
        '<a class="btn wa res-wa" target="_blank" rel="noopener" href="' + esc(waLink('Ciao CORE TECH, abito in ' + (q.label || '') + ' (circa ' + (Math.round(q.km * 10) / 10) + ' km dal negozio). Vorrei un preventivo per il ritiro a domicilio.')) + '">Chiedi il preventivo su WhatsApp</a>';
    } else {
      html += '<p class="res-free">' + freeText(q) + '</p>';
    }
    html += '<p class="res-note">Il prezzo comprende ritiro e riconsegna (non si paga due volte). La distanza è quella stradale reale, arrotondata al km superiore.</p>';
    if (q.number_missing) {
      html += '<p class="res-note res-approx">Numero civico non trovato sulla mappa: la distanza è calcolata sulla via. L\'indirizzo esatto lo confermiamo noi prima del ritiro.</p>';
    }
    html += '</div>';
    return html;
  }

  function freeText(q) {
    var tiers = (cfg.free_tiers || []).slice().sort(function (a, b) { return Number(a.min_repair) - Number(b.min_repair); });
    if (!tiers.length) return 'Diagnosi gratuita e preventivo prima della riparazione.';
    return 'Gratuito se la riparazione confermata arriva a <b>' + money(tiers[0].min_repair) +
      '</b> (entro ' + Number(tiers[0].max_km) + ' km)' +
      (tiers[1] ? ' o a <b>' + money(tiers[1].min_repair) + '</b> (entro ' + Number(tiers[1].max_km) + ' km)' : '') +
      '. Altrimenti restano ' + money(q.fee) + '.';
  }

  function setBusy(btn, busy, label) {
    if (!btn) return;
    if (busy) {
      btn.dataset.label = btn.textContent;
      btn.disabled = true;
      btn.textContent = label || 'Calcolo…';
    } else {
      btn.disabled = false;
      btn.textContent = btn.dataset.label || btn.textContent;
    }
  }

  function errBox(host, msg, waText) {
    host.innerHTML = '<div class="res-card is-err">' +
      '<div class="res-top"><span>Non riusciamo a calcolare</span></div>' +
      '<p class="res-addr"><span>' + esc(msg) + '</span></p>' +
      '<p class="res-note">Nessun problema: scrivici su WhatsApp con l\'indirizzo, ti rispondiamo con il costo esatto del ritiro. Non inventiamo distanze o prezzi.</p>' +
      '<a class="btn wa res-wa" target="_blank" rel="noopener" href="' + esc(waLink(waText || 'Ciao CORE TECH, vorrei un preventivo per il ritiro a domicilio. Il mio indirizzo è: ')) + '">Chiedi il preventivo su WhatsApp</a>' +
      '</div>';
  }

  function acceptQuote(q) {
    state.quote = q;
    state.quotedAddr = {
      street: $('r-street').value.trim(),
      cap: $('r-cap').value.trim(),
      city: $('r-city').value.trim()
    };
    refreshStep1();
  }

  /* --- calcolatore libero --- */
  function initCalculator() {
    var btn = $('calc-btn'), out = $('calc-out');
    if (!btn || !out) return;
    btn.addEventListener('click', function () {
      var street = $('calc-street').value.trim();
      var cap = $('calc-cap').value.trim();
      var city = $('calc-city').value.trim() || 'Brescia';
      out.innerHTML = '';
      setBusy(btn, true, 'Calcolo…');
      quoteAddress(street, cap, city).then(function (q) {
        out.innerHTML = resultHTML(q);
        // riporta l'indirizzo nel modulo di prenotazione
        $('r-street').value = street;
        $('r-cap').value = cap;
        $('r-city').value = city;
        acceptQuote(q);
      }).catch(function (e) {
        errBox(out, e.message || 'Servizio mappe non disponibile in questo momento.', 'Ciao CORE TECH, non riesco a calcolare la distanza dal sito. Il mio indirizzo è: ' + street + ' ' + cap + ' ' + city + '. Vorrei un preventivo per il ritiro.');
      }).then(function () { setBusy(btn, false); });
    });
  }

  /* --- wizard --- */
  function goStep(n) {
    state.step = n;
    [1, 2, 3].forEach(function (i) {
      var el = $('wstep-' + i);
      if (el) el.classList.toggle('is-on', i === n);
      var bar = document.querySelector('.wiz-bar li[data-step="' + i + '"]');
      if (bar) {
        bar.classList.toggle('is-on', i === n);
        bar.classList.toggle('is-done', i < n);
      }
    });
    var host = $('wiz');
    if (host && host.getBoundingClientRect().top < 0) host.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (n === 3) renderSummary();
    var firstInput = document.querySelector('#wstep-' + n + ' input:not(.hp), #wstep-' + n + ' select');
    if (firstInput && n !== 3) firstInput.focus({ preventScroll: true });
  }

  function refreshStep1() {
    var next = $('w-next1');
    if (!next) return;
    next.disabled = !(state.quote && state.quote.km > 0);
  }

  function refreshStep2() {
    var next = $('w-next2');
    if (!next) return;
    var ok = !!$('r-type').value && $('r-problem').value.trim().length >= 4;
    next.disabled = !ok;
  }

  function fillSlots() {
    var dateEl = $('r-date'), slotEl = $('r-slot');
    var iso = dateEl.value;
    var reason = iso ? dateUnavailableReason(iso, cfg) : '';
    var slots = iso && !reason ? slotsForDate(iso, cfg) : [];
    slotEl.innerHTML = slots.length
      ? '<option value="">Scegli la fascia…</option>' + slots.map(function (s) { return '<option value="' + esc(s) + '">' + esc(s.replace('-', ' – ')) + '</option>'; }).join('')
      : '<option value="">' + (iso ? 'Nessuna fascia: cambia giorno' : 'Scegli la data…') + '</option>';
    var err = $('date-err');
    if (reason) {
      if (!err) {
        err = document.createElement('p');
        err.id = 'date-err';
        err.className = 'err-line';
        dateEl.parentNode.appendChild(err);
      }
      err.textContent = reason;
      dateEl.setAttribute('aria-invalid', 'true');
    } else {
      if (err) err.remove();
      dateEl.removeAttribute('aria-invalid');
    }
    renderSummary();
  }

  function availableDates(count, from) {
    var out = [];
    var start = parseISODate(todayISO()) || new Date();
    for (var i = 0; i <= 90 && out.length < count; i++) {
      var iso = isoOf(addDays(start, i));
      if (!dateUnavailableReason(iso, cfg)) out.push(iso);
    }
    return out;
  }

  var chipsBound = false;

  function renderChips() {
    var host = $('date-chips');
    if (!host) return;
    var list = availableDates(4);
    host.innerHTML = list.map(function (iso) {
      return '<button type="button" data-iso="' + iso + '">' + itDateLong(iso) + '</button>';
    }).join('');
    if (chipsBound) return;
    chipsBound = true;
    host.addEventListener('click', function (ev) {
      var b = ev.target.closest('button[data-iso]');
      if (!b) return;
      host.querySelectorAll('button').forEach(function (x) { x.classList.remove('is-on'); });
      b.classList.add('is-on');
      $('r-date').value = b.dataset.iso;
      fillSlots();
    });
  }

  function payload() {
    var q = state.quote || {};
    var name = $('r-name').value.trim();
    return {
      customer_name: name,
      phone: $('r-phone').value.trim(),
      address: $('r-street').value.trim(),
      cap: $('r-cap').value.trim(),
      comune: $('r-city').value.trim(),
      citofono: $('r-citofono').value.trim(),
      piano: $('r-piano').value.trim(),
      device_type: $('r-type').value,
      brand: $('r-brand').value.trim(),
      model: $('r-model').value.trim(),
      problem: $('r-problem').value.trim(),
      preferred_date: $('r-date').value,
      preferred_slot: $('r-slot').value,
      notes: $('r-notes').value.trim(),
      distance_km: q.km || null,
      lat: q.lat || null,
      lng: q.lng || null,
      out_of_range: !!q.out_of_range,
      fee: q.out_of_range ? null : (q.fee == null ? null : q.fee),
      consent_ok: $('r-consent').checked,
      // campi per il messaggio
      name: name,
      hpHit: $('r-hp').value !== ''
    };
  }

  function renderSummary() {
    var host = $('sum-box');
    if (!host) return;
    var p = payload();
    var q = state.quote;
    if (!q) {
      host.innerHTML = '<div class="sum-card"><h4>Completa prima l\'indirizzo</h4><p class="hint-sm">Torna al passaggio 1 per calcolare distanza e costo.</p></div>';
      return;
    }
    var device = deviceLabel(p.device_type) + (p.brand ? ' · ' + p.brand : '') + (p.model ? ' ' + p.model : '');
    host.innerHTML = '<div class="sum-card"><h4>Riepilogo della richiesta</h4><div class="sum-list">' +
      '<div><span>Indirizzo</span><b>' + esc([p.address, p.cap, p.comune].filter(Boolean).join(', ')) + '</b></div>' +
      '<div><span>Distanza</span><b>' + (Math.round(q.km * 10) / 10) + ' km</b></div>' +
      '<div><span>Dispositivo</span><b>' + esc(device.trim()) + '</b></div>' +
      '<div><span>Ritiro</span><b>' + esc((p.preferred_date ? itDateLong(p.preferred_date) : 'da scegliere') + (p.preferred_slot ? ' · ' + p.preferred_slot : '')) + '</b></div>' +
      '</div><div class="sum-total"><span>Costo ritiro + riconsegna</span><b>' + (q.out_of_range ? 'da quotare' : money(q.fee)) + '</b></div>' +
      '<p class="hint-sm">Stima calcolata sulla distanza stradale. Se la riparazione supera le soglie di gratuità, il costo del ritiro viene azzerato in fase di conferma.</p></div>';
  }

  function initWizard() {
    if (!$('wiz')) return;

    $('r-calc').addEventListener('click', function () {
      var btn = $('r-calc'), out = $('w1-out');
      out.innerHTML = '';
      setBusy(btn, true, 'Verifico…');
      quoteAddress($('r-street').value.trim(), $('r-cap').value.trim(), $('r-city').value.trim() || 'Brescia')
        .then(function (q) {
          out.innerHTML = resultHTML(q);
          acceptQuote(q);
        })
        .catch(function (e) {
          state.quote = null;
          refreshStep1();
          errBox(out, e.message || 'Servizio mappe non disponibile in questo momento.');
        })
        .then(function () { setBusy(btn, false); });
    });

    $('w-next1').addEventListener('click', function () { if (state.quote) goStep(2); });
    $('w-prev2').addEventListener('click', function () { goStep(1); });
    $('w-next2').addEventListener('click', function () { goStep(3); });
    $('w-prev3').addEventListener('click', function () { goStep(2); });

    ['r-type', 'r-problem'].forEach(function (id) {
      $(id).addEventListener('input', refreshStep2);
      $(id).addEventListener('change', refreshStep2);
    });

    $('r-date').addEventListener('change', fillSlots);
    ['r-name', 'r-phone', 'r-street', 'r-cap', 'r-city', 'r-slot', 'r-citofono', 'r-piano', 'r-notes', 'r-brand', 'r-model'].forEach(function (id) {
      var el = $(id);
      if (el) el.addEventListener('input', renderSummary);
      if (el) el.addEventListener('change', renderSummary);
    });

    $('r-consent').addEventListener('change', renderSummary);

    // se l'indirizzo cambia dopo il calcolo, la distanza non vale più: si ricalcola
    ['r-street', 'r-cap', 'r-city'].forEach(function (id) {
      var el = $(id);
      if (!el) return;
      el.addEventListener('input', function () {
        if (!state.quote || !state.quotedAddr) return;
        var now = { street: $('r-street').value.trim(), cap: $('r-cap').value.trim(), city: $('r-city').value.trim() };
        var changed = now.street !== state.quotedAddr.street || now.cap !== state.quotedAddr.cap || now.city !== state.quotedAddr.city;
        if (changed) {
          state.quote = null;
          state.quotedAddr = null;
          refreshStep1();
          var out1 = $('w1-out');
          if (out1) out1.innerHTML = '<p class="hint-sm"><b>Indirizzo modificato:</b> tocca “Verifica indirizzo e costo” per aggiornare distanza e prezzo.</p>';
          renderSummary();
        }
      });
    });

    $('w-submit').addEventListener('click', onSubmit);

    // limiti data
    var today = parseISODate(todayISO());
    $('r-date').min = isoOf(addDays(today, Math.max(Number(cfg.lead_days) || 0, 0)));
    $('r-date').max = isoOf(addDays(today, Math.max(Number(cfg.horizon_days) || 45, 1)));

    // vista iniziale
    renderChips();
    fillSlots();
    renderSummary();
    refreshStep2();
  }

  function onSubmit() {
    if (state.submitting) return;
    var p = payload();
    var out = $('w3-out');
    var errors = validateRequest(p, cfg);

    if (p.hpHit) errors.push('Richiesta non valida.');
    if (errors.length) {
      out.innerHTML = '<div class="res-card is-err"><div class="res-top"><span>Controlla questi punti</span></div><ul class="sym">' +
        errors.map(function (e) { return '<li>' + esc(e) + '</li>'; }).join('') + '</ul></div>';
      out.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }

    state.submitting = true;
    setBusy($('w-submit'), true, 'Invio…');

    var win = null;
    try { win = window.open('', '_blank'); } catch (e) { win = null; }

    var body = JSON.stringify({
      customer_name: p.customer_name,
      phone: p.phone,
      address: p.address,
      cap: p.cap,
      comune: p.comune,
      citofono: p.citofono,
      piano: p.piano,
      device_type: p.device_type,
      brand: p.brand,
      model: p.model,
      problem: p.problem,
      preferred_date: p.preferred_date,
      preferred_slot: p.preferred_slot,
      notes: p.notes,
      distance_km: p.distance_km,
      lat: p.lat,
      lng: p.lng,
      consent_ok: true,
      hp: ''
    });

    fetchJSON(SUPABASE_URL + '/rest/v1/rpc/pickup_create_request', {
      method: 'POST',
      headers: {
        'apikey': SUPABASE_KEY,
        'Authorization': 'Bearer ' + SUPABASE_KEY,
        'Content-Type': 'application/json'
      },
      body: body
    }, 15000).then(function (r) {
      var ref = r && r.ref ? r.ref : null;
      var fee = r && r.fee != null ? r.fee : p.fee;
      var text = buildWhatsAppMessage(p, cfg, ref);
      openWa(text, win, ref, fee);
    }).catch(function (e) {
      // Il sistema non ha registrato la richiesta: lo diciamo chiaramente e si prosegue su WhatsApp.
      var text = buildWhatsAppMessage(p, cfg, null);
      openWa(text, win, null, p.fee, e && e.message ? e.message : '');
    }).then(function () {
      state.submitting = false;
      setBusy($('w-submit'), false);
    });
  }

  function openWa(text, win, ref, fee, problem) {
    var link = waLink(text, cfg);
    var out = $('w3-out');
    out.innerHTML = '<div class="res-card' + (problem ? ' is-warn' : '') + '">' +
      '<div class="res-top"><span>' + (ref ? 'Richiesta registrata' : 'Ultimo passaggio') + '</span><b>' +
      (ref ? esc(ref) : 'WhatsApp') + '</b></div>' +
      '<p class="res-addr"><span>' +
      (ref
        ? 'Abbiamo salvato la richiesta <b>' + esc(ref) + '</b>. Ora invia il messaggio già pronto su WhatsApp: senza invio non ci arriva nulla.'
        : 'Non siamo riusciti a salvare la richiesta nel sistema (' + esc(problem || 'rete non disponibile') + '). Puoi comunque inviarla su WhatsApp: la gestiamo da lì.') +
      '</span></p>' +
      '<p class="res-note">L\'appuntamento <b>non è confermato</b>: ti rispondiamo noi con giorno, ora e costo definitivo.</p>' +
      '<a class="btn wa res-wa" target="_blank" rel="noopener" href="' + esc(link) + '">Apri WhatsApp con il messaggio pronto</a>' +
      '</div>';
    out.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

    if (win) {
      try { win.location.href = link; return; } catch (e) {}
    }
    // se il browser ha bloccato la finestra, l'utente ha il bottone sopra
  }

  /* ------------------------------------------------------------------
     Avvio
     ------------------------------------------------------------------ */
  function boot() {
    if (root && root.CT_RITIRO_ENDPOINTS) {
      if (root.CT_RITIRO_ENDPOINTS.geo) EP.geo = root.CT_RITIRO_ENDPOINTS.geo;
      if (root.CT_RITIRO_ENDPOINTS.route) EP.route = root.CT_RITIRO_ENDPOINTS.route;
    }
    if (root && root.CT_RITIRO_CONFIG) cfg = merge(DEFAULTS, root.CT_RITIRO_CONFIG);

    if (!isBrowser) return;
    renderRules();
    initCalculator();
    initWizard();
    loadConfig().then(function () {
      renderChips();
      fillSlots();
      var d = $('r-date');
      if (d) {
        var today = parseISSODateSafe(todayISO());
        d.min = isoOf(addDays(today, Math.max(Number(cfg.lead_days) || 0, 0)));
        d.max = isoOf(addDays(today, Math.max(Number(cfg.horizon_days) || 45, 1)));
      }
      renderSummary();
    });
  }

  function parseISSODateSafe(iso) { return parseISODate(iso) || new Date(); }

  /* API per i test */
  root.CTRitiro = {
    cfg: function () { return cfg; },
    setCfg: function (c) { cfg = merge(DEFAULTS, c); return cfg; },
    ceilKm: ceilKm,
    calcFee: calcFee,
    freeTierFor: freeTierFor,
    money: money,
    slotsForDate: slotsForDate,
    dateUnavailableReason: dateUnavailableReason,
    validateRequest: validateRequest,
    buildWhatsAppMessage: buildWhatsAppMessage,
    waLink: waLink,
    normalizePhone: normalizePhone,
    quoteAddress: quoteAddress,
    itDate: itDate,
    itDateLong: itDateLong,
    isoOf: isoOf,
    addDays: addDays,
    parseISODate: parseISODate,
    DEFAULTS: DEFAULTS
  };

  if (isBrowser) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }
})(typeof window !== 'undefined' ? window : globalThis);

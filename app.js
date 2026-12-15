const menu = document.querySelector('.menu-toggle');
const nav = document.querySelector('.nav');
const header = document.querySelector('#site-header');
const mobileNavigation = window.matchMedia('(max-width: 760px)');
let lastFocusedBeforeMenu = null;

function setMenuOpen(isOpen, restoreFocus = false) {
  if (!menu || !nav) return;
  if (isOpen && !nav.classList.contains('open')) {
    lastFocusedBeforeMenu = document.activeElement;
  }
  nav.classList.toggle('open', isOpen);
  nav.setAttribute('aria-hidden', String(!isOpen && mobileNavigation.matches));
  menu.setAttribute('aria-expanded', String(isOpen));
  menu.setAttribute('aria-label', isOpen ? 'Chiudi menu' : 'Apri menu');
  if (isOpen) nav.querySelector('a')?.focus({ preventScroll: true });
  else if (restoreFocus) (lastFocusedBeforeMenu || menu).focus({ preventScroll: true });
}

menu?.addEventListener('click', () => setMenuOpen(menu.getAttribute('aria-expanded') !== 'true'));
nav?.querySelectorAll('a').forEach((link) => link.addEventListener('click', () => setMenuOpen(false)));
document.addEventListener('click', (event) => {
  if (!nav?.classList.contains('open') || nav.contains(event.target) || menu?.contains(event.target)) return;
  setMenuOpen(false);
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && nav?.classList.contains('open')) setMenuOpen(false, true);
});

// Focus trap inside the open mobile menu
nav?.addEventListener('keydown', (event) => {
  if (!nav.classList.contains('open') || event.key !== 'Tab') return;
  const focusable = [...nav.querySelectorAll('a[href], button, input')];
  if (!focusable.length) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
});

const onBreakpointChange = (event) => {
  if (!event.matches) setMenuOpen(false);
  else nav?.setAttribute('aria-hidden', String(menu?.getAttribute('aria-expanded') !== 'true'));
};
if (mobileNavigation.addEventListener) mobileNavigation.addEventListener('change', onBreakpointChange);
else mobileNavigation.addListener?.(onBreakpointChange);
nav?.setAttribute('aria-hidden', String(mobileNavigation.matches));

const progressBar = document.querySelector('.scroll-progress span');
const updateScrollProgress = () => {
  if (!progressBar) return;
  const max = document.documentElement.scrollHeight - window.innerHeight;
  progressBar.style.width = `${max > 0 ? (window.scrollY / max) * 100 : 0}%`;
  header?.classList.toggle('is-scrolled', window.scrollY > 12);
};
window.addEventListener('scroll', updateScrollProgress, { passive: true });
window.addEventListener('resize', updateScrollProgress);
updateScrollProgress();

const revealItems = document.querySelectorAll('.reveal');
const motionTargets = document.querySelectorAll('.hero-art, .service-grid, .why-visual');
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

if (!reduceMotion && 'IntersectionObserver' in window) {
  document.documentElement.classList.add('motion-ready');
  const revealObserver = new IntersectionObserver((entries, observer) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add('is-visible');
      observer.unobserve(entry.target);
    });
  }, { threshold: 0.08 });
  revealItems.forEach((item) => revealObserver.observe(item));

  const motionObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => entry.target.classList.toggle('motion-in-view', entry.isIntersecting));
  }, { rootMargin: '80px', threshold: 0.01 });
  motionTargets.forEach((item) => motionObserver.observe(item));
} else {
  revealItems.forEach((item) => item.classList.add('is-visible'));
  motionTargets.forEach((item) => item.classList.add('motion-in-view'));
}

// Rete di sicurezza: se l'IntersectionObserver non consegna il primo callback
// (alcuni browser in anteprima/iframe non lo fanno), i blocchi già nello schermo
// vengono comunque mostrati. Non tocca le animazioni allo scroll più in basso.
let revealFallbackDone = false;
function revealFallback() {
  if (revealFallbackDone) return;
  revealFallbackDone = true;
  const limit = window.innerHeight * 1.15;
  revealItems.forEach((item) => {
    if (!item.classList.contains('is-visible') && item.getBoundingClientRect().top < limit) {
      item.classList.add('is-visible');
    }
  });
  motionTargets.forEach((item) => {
    if (!item.classList.contains('motion-in-view') && item.getBoundingClientRect().top < limit) {
      item.classList.add('motion-in-view');
    }
  });
}
window.addEventListener('load', () => setTimeout(revealFallback, 500));
setTimeout(revealFallback, 2000);

const heroArt = document.querySelector('.hero-art');
const heroPhone = document.querySelector('.phone');
if (heroArt && heroPhone && !reduceMotion && window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
  let pointerFrame = 0;
  heroArt.addEventListener('pointermove', (event) => {
    cancelAnimationFrame(pointerFrame);
    pointerFrame = requestAnimationFrame(() => {
      const bounds = heroArt.getBoundingClientRect();
      const x = ((event.clientX - bounds.left) / bounds.width - 0.5) * 5;
      const y = ((event.clientY - bounds.top) / bounds.height - 0.5) * -5;
      heroPhone.style.setProperty('--pointer-x', `${x.toFixed(2)}deg`);
      heroPhone.style.setProperty('--pointer-y', `${y.toFixed(2)}deg`);
    });
  });
  heroArt.addEventListener('pointerleave', () => {
    heroPhone.style.setProperty('--pointer-x', '0deg');
    heroPhone.style.setProperty('--pointer-y', '0deg');
  });
}

const serviceGrid = document.querySelector('.service-grid');
if (serviceGrid && !reduceMotion && window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
  serviceGrid.querySelectorAll('.service-card').forEach((card) => {
    card.addEventListener('pointermove', (event) => {
      const bounds = card.getBoundingClientRect();
      const x = (event.clientX - bounds.left) / bounds.width - 0.5;
      const y = (event.clientY - bounds.top) / bounds.height - 0.5;
      card.style.setProperty('--card-tilt-x', `${(x * 1.4).toFixed(2)}deg`);
      card.style.setProperty('--card-tilt-y', `${(y * -1.2).toFixed(2)}deg`);
    });
    card.addEventListener('pointerleave', () => {
      card.style.removeProperty('--card-tilt-x');
      card.style.removeProperty('--card-tilt-y');
    });
  });
}

/* ---------- Repair status tracking (numero ricevuta oppure telefono) ---------- */
const trackingForm = document.querySelector('#repair-tracking-form');
const trackingInput = document.querySelector('#repair-number');
const trackingResult = document.querySelector('#tracking-result');
const trackingApi = 'https://gnnjsfaxppqewvndvzkh.supabase.co/rest/v1/rpc/lookup_repair_status';
const trackingPhoneApi = 'https://gnnjsfaxppqewvndvzkh.supabase.co/rest/v1/rpc/lookup_repairs_by_phone';
const trackingDetailApi = 'https://gnnjsfaxppqewvndvzkh.supabase.co/rest/v1/rpc/lookup_repair_detail';
const trackingKey = 'sb_publishable_QJOQrUpUERsmxrdQ72y7_Q_hq-5SGzc';
const REQUEST_TIMEOUT_MS = 10000;
const REFRESH_INTERVAL_MS = 30000;
const TRACK_STAGES = ['Ricevuto', 'Diagnosi', 'Lavorazione', 'Pronto', 'Consegnato'];
// Sulle schede strette (elenco per telefono) le etichette lunghe andrebbero a capo
const TRACK_STAGES_SHORT = ['Ricevuto', 'Diagnosi', 'Lavoraz.', 'Pronto', 'Consegn.'];
let trackingTimer;
let trackingAbort;
let lastQuery = null;

// Status dictionary: backend (internal repair software) may return Chinese or English
// keys; the customer-facing label is always translated to Italian.
const publicStatus = (value) => ({
  '已收机': 'Dispositivo ricevuto', '检测中': 'In diagnosi', '待客户确认': 'In attesa di conferma',
  '等待配件': 'In attesa di ricambio', '维修中': 'In riparazione', '待取机': 'Pronto per il ritiro', '已完成': 'Completato',
  received: 'Dispositivo ricevuto', diagnosing: 'In diagnosi', 'waiting confirmation': 'In attesa di conferma',
  'waiting parts': 'In attesa di ricambio', 'in repair': 'In riparazione', repairing: 'In riparazione',
  'ready for pickup': 'Pronto per il ritiro', completed: 'Completato'
}[value] || value || 'Stato in aggiornamento');

// Cinque tappe comprensibili al cliente.
// Il gestionale manda gli stati in cinese: vanno mappati PRIMA di tradurli,
// altrimenti ogni riparazione resterebbe ferma a "Ricevuto / 0%".
const CN_STAGE = { '已收机': 0, '检测中': 1, '待客户确认': 2, '等待配件': 2, '维修中': 2, '待取机': 3, '已完成': 4 };
function trackingStage(value) {
  const raw = String(value || '').trim();
  if (raw in CN_STAGE) return CN_STAGE[raw];
  const s = String(publicStatus(raw) || '').toLowerCase();
  if (/completat|consegnat|ritirat|chiuso|completed/.test(s)) return 4;
  if (/pronto|ritiro|ready/.test(s)) return 3;
  if (/riparaz|in corso|lavoraz|attesa|conferma|ricambio|ordinat|repair/.test(s)) return 2;
  if (/diagnos|diagnosi|verific|controll/.test(s)) return 1;
  return 0;
}

function trackingProgress(value, status, compact = false) {
  const step = trackingStage(value);
  const percent = Math.round((step / (TRACK_STAGES.length - 1)) * 100);
  const labels = compact ? TRACK_STAGES_SHORT : TRACK_STAGES;
  const steps = labels.map((label, index) => {
    const cls = index < step ? 'done' : index === step ? 'on' : '';
    return `<li class="${cls}">${label}</li>`;
  }).join('');
  return `<div class="tk-prog"><div class="tk-prog-head"><span>Avanzamento</span><b>${percent}%</b></div><div class="tk-bar"><i style="width:${Math.max(4, percent)}%"></i></div><ol class="tk-steps">${steps}</ol></div>`;
}

function showTracking(html, kind = '') {
  trackingResult.hidden = false;
  trackingResult.className = `tracking-result ${kind}`;
  trackingResult.innerHTML = html;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

function formatTrackingDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

// WX2607250002 (o R…) → riparazione singola; solo cifre (almeno 6) → tutte le riparazioni di quel telefono
function parseTrackingQuery(raw) {
  const value = String(raw || '').trim();
  const digits = value.replace(/\D/g, '');
  if (/^[a-z]/i.test(value) || digits.length < 6) {
    return { type: 'record', value: value.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 40) };
  }
  return { type: 'phone', value: digits.slice(-15) };
}

async function rpcCall(url, payload) {
  trackingAbort?.abort();
  trackingAbort = new AbortController();
  const timeout = setTimeout(() => trackingAbort?.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { apikey: trackingKey, Authorization: `Bearer ${trackingKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      cache: 'no-store',
      signal: trackingAbort.signal
    });
    if (response.status === 404) {
      const error = new Error('La ricerca per numero di telefono non è ancora attiva. Usa il numero della ricevuta.');
      error.permanent = true;
      throw error;
    }
    if (!response.ok) throw new Error('Servizio momentaneamente non disponibile. Riprova tra poco.');
    return await response.json();
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('La richiesta ha impiegato troppo tempo. Controlla la connessione e riprova.');
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

async function lookupRepair(number) {
  // 版本优先：lookup_repair_detail 比旧函数多返回 device（品牌/型号）
  let data;
  try {
    data = await rpcCall(trackingDetailApi, { p_record_no: number });
  } catch (error) {
    if (!error.permanent) throw error;
    data = await rpcCall(trackingApi, { p_record_no: number });
  }
  const rows = Array.isArray(data) ? data : (data ? [data] : []);
  if (!rows.length) throw new Error('Numero di riparazione non trovato. Controlla la ricevuta e riprova.');
  return rows[0];
}

async function lookupPhone(phone) {
  const rows = await rpcCall(trackingPhoneApi, { p_phone: phone });
  return Array.isArray(rows) ? rows : [];
}

function resetTimer() {
  clearInterval(trackingTimer);
  trackingTimer = null;
}

function trackingHero(repair, compact) {
  const safeRecordNo = escapeHtml(repair.record_no);
  const safeStatus = escapeHtml(publicStatus(repair.status));
  if (compact) {
    return `<div class="tk-item-top"><span class="tk-item-no">${safeRecordNo}</span><span class="tracking-status">${safeStatus}</span></div>`
      + (repair.device ? `<p class="tk-item-dev">${escapeHtml(repair.device)}</p>` : '')
      + trackingProgress(repair.status, safeStatus, true);
  }
  return `<div class="tracking-result-head"><div class="tracking-record"><small>Riparazione</small><strong>${safeRecordNo}</strong>${repair.device ? `<small>${escapeHtml(repair.device)}</small>` : ''}</div><div class="tracking-status">${safeStatus}</div></div>`
    + trackingProgress(repair.status, safeStatus)
    + `<div class="tracking-meta"><div><span>Ricevuto</span><strong>${escapeHtml(formatTrackingDate(repair.received_date))}</strong></div><div><span>Ultimo aggiornamento</span><strong>${escapeHtml(formatTrackingDate(repair.updated_at))}</strong></div></div>`;
}

async function refreshQuery(query) {
  try {
    if (query.type === 'phone') {
      const rows = await lookupPhone(query.value);
      if (!rows.length) {
        resetTimer();
        showTracking('<div class="tracking-error"><strong>Nessuna riparazione trovata con questo numero di telefono.</strong><button type="button" class="tracking-retry">Riprova</button></div>', 'error');
        return false;
      }
      const list = rows.map((repair) => `<article class="tk-item">${trackingHero(repair, true)}</article>`).join('');
      showTracking(`<p class="tk-list-head">${rows.length === 1 ? '1 riparazione' : rows.length + ' riparazioni'} per questo numero</p><div class="tk-list">${list}</div>`);
      return true;
    }
    const repair = await lookupRepair(query.value);
    showTracking(trackingHero(repair, false));
    return true;
  } catch (error) {
    resetTimer();
    showTracking(`<div class="tracking-error"><strong>${escapeHtml(error.message)}</strong><button type="button" class="tracking-retry">Riprova</button></div>`, 'error');
    return false;
  }
}

function setSubmitting(isSubmitting, label) {
  const submitButton = trackingForm?.querySelector('button[type="submit"]');
  const submitLabel = submitButton?.querySelector('.tracking-submit-label');
  const submitIcon = submitButton?.querySelector('.tracking-submit-icon use');
  trackingForm?.setAttribute('aria-busy', String(isSubmitting));
  if (submitButton) submitButton.disabled = isSubmitting;
  if (submitLabel) submitLabel.textContent = label;
  if (submitIcon) submitIcon.setAttribute('href', isSubmitting ? '#icon-refresh' : '#icon-arrow-up-right');
  submitButton?.classList.toggle('is-loading', isSubmitting);
}

async function runLookup(query) {
  lastQuery = query;
  setSubmitting(true, 'Cerco…');
  showTracking('Controllo lo stato della riparazione…', 'loading');
  const found = await refreshQuery(query);
  setSubmitting(false, 'Cerca');
  if (found) trackingTimer = setInterval(() => {
    if (document.visibilityState === 'visible') refreshQuery(lastQuery);
  }, REFRESH_INTERVAL_MS);
}

trackingForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const query = parseTrackingQuery(trackingInput.value);
  if (!query.value || (query.type === 'record' && query.value.length < 4)) {
    showTracking('<strong>Inserisci il numero della ricevuta (es. R36834147) oppure il tuo numero di telefono.</strong>', 'error');
    trackingInput.focus();
    return;
  }
  resetTimer();
  runLookup(query);
});

// Retry button inside error state
trackingResult?.addEventListener('click', (event) => {
  const retry = event.target.closest('.tracking-retry');
  if (!retry || !lastQuery) return;
  runLookup(lastQuery);
});

// Pause polling when the tab is hidden, resume when visible again
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && lastQuery && !trackingTimer) {
    trackingTimer = setInterval(() => refreshQuery(lastQuery), REFRESH_INTERVAL_MS);
  }
});

/* ---------- Lead message form ---------- */
const leadForm = document.getElementById('lead-form');
const leadResult = document.getElementById('lead-form-result');
const LEAD_API = 'https://gnnjsfaxppqewvndvzkh.supabase.co/rest/v1/rpc/submit_contact_message';
const LEAD_PHONE = '393272734276';
const LEAD_TIMEOUT_MS = 10000;

const DEVICE_LABELS = {
  smartphone: 'Smartphone', tablet: 'Tablet', computer: 'Computer / PC', altro: 'Altro'
};

function showLeadResult(html, kind) {
  if (!leadResult) return;
  leadResult.hidden = false;
  leadResult.className = `lead-form-result ${kind}`;
  leadResult.innerHTML = html;
}

function leadWhatsAppUrl(name, contact, device, message) {
  const lines = [
    `Ciao, sono ${name}.`,
    `Dispositivo: ${DEVICE_LABELS[device] || device}`,
    `Recapito: ${contact}`,
    `Descrizione: ${message}`
  ];
  return `https://wa.me/${LEAD_PHONE}?text=${encodeURIComponent(lines.join('\n'))}`;
}

leadForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  const name = leadForm.querySelector('#lead-name').value.trim();
  const contact = leadForm.querySelector('#lead-contact').value.trim();
  const device = leadForm.querySelector('#lead-device').value;
  const message = leadForm.querySelector('#lead-message').value.trim();

  if (!name || !contact || !message) {
    showLeadResult('<strong>Compila nome, recapito e descrizione del problema.</strong>', 'error');
    return;
  }

  const submitBtn = leadForm.querySelector('button[type="submit"]');
  const submitLabel = submitBtn?.querySelector('.lead-submit-label');
  submitBtn?.setAttribute('disabled', '');
  if (submitLabel) submitLabel.textContent = 'Invio in corso…';

  const payload = { name, contact, device, message, received_at: new Date().toISOString() };

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), LEAD_TIMEOUT_MS);
    const response = await fetch(LEAD_API, {
      method: 'POST',
      headers: { apikey: trackingKey, Authorization: `Bearer ${trackingKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_name: name, p_contact: contact, p_device: device, p_message: message }),
      cache: 'no-store',
      signal: controller.signal
    });
    clearTimeout(timeout);
    if (!response.ok) throw new Error('Submit rejected');

    leadForm.reset();
    showLeadResult('<strong>Grazie, messaggio inviato!</strong> Ti ricontattiamo il prima possibile. Preferisci chiamare? 327 273 4276.', 'success');
  } catch (error) {
    // Fallback: se il backend non risponde, apri WhatsApp con il messaggio già scritto.
    window.open(leadWhatsAppUrl(name, contact, device, message), '_blank', 'noopener');
    showLeadResult('<strong>Invio al sistema non riuscito.</strong> Abbiamo aperto WhatsApp con il messaggio precompilato: invialo per contattarci.', 'error');
  } finally {
    submitBtn?.removeAttribute('disabled');
    if (submitLabel) submitLabel.textContent = 'Invia messaggio';
  }
  // eslint-disable-next-line no-console
  console.log('Lead payload:', payload);
});

window.__ctAppReady = 1;

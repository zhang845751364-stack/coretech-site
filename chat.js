/* ==========================================================================
   CORE TECH · Assistenza in chat
   --------------------------------------------------------------------------
   Un piccolo motore di conversazione in italiano che:
     · risponde alle domande frequenti (orari, indirizzo, servizi, tempi, dati);
     · legge lo stato di riparazione dal database (stessa funzione del sito);
     · raccoglie nome, recapito e problema e li salva come richiesta di contatto;
     · passa la mano a telefono/WhatsApp quando serve una persona.
   Ogni messaggio viene archiviato su Supabase (tabelle chat_conversations /
   chat_messages, accessibili solo tramite le funzioni RPC pubbliche).
   ========================================================================== */
(() => {
  'use strict';

  /* ---------- configurazione ---------- */
  const SUPABASE_URL = 'https://gnnjsfaxppqewvndvzkh.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_QJOQrUpUERsmxrdQ72y7_Q_hq-5SGzc';
  const RPC = {
    start: `${SUPABASE_URL}/rest/v1/rpc/chat_start`,
    log: `${SUPABASE_URL}/rest/v1/rpc/chat_log`,
    lead: `${SUPABASE_URL}/rest/v1/rpc/chat_lead`,
    fetch: `${SUPABASE_URL}/rest/v1/rpc/chat_fetch`,
    status: `${SUPABASE_URL}/rest/v1/rpc/lookup_repair_status`
  };
  const STORAGE_KEY = 'coretech.chat.v2';
  const NUDGE_KEY = 'coretech.chat.nudge';
  const REQUEST_TIMEOUT = 12000;

  const SHOP = {
    phoneLabel: '327 273 4276',
    phoneHref: 'tel:+393272734276',
    whatsapp:
      'https://wa.me/393272734276?text=' +
      encodeURIComponent('Ciao CORE TECH, vi scrivo dal sito: avrei bisogno di assistenza.'),
    address: 'Via Luigi Apollonio 15, 25128 Brescia (BS)',
    maps: 'https://www.google.com/maps/search/?api=1&query=CORE+TECH+Via+Luigi+Apollonio+15%2C+25128+Brescia',
    email: null
  };

  /* ---------- modello linguistico per le frasi che le regole non coprono ----------
     Resta spento finché endpoint non è configurato: in quel caso il bot usa solo le regole. */
  const LLM = {
    enabled: true,
    endpoint: 'https://gnnjsfaxppqewvndvzkh.supabase.co/functions/v1/chat-llm',
    publicKey: 'sb_publishable_QJOQrUpUERsmxrdQ72y7_Q_hq-5SGzc',
    maxHistory: 8,
    timeout: 15000
  };

  /* ---------- elementi ---------- */
  const widget = document.querySelector('[data-chat-widget]');
  if (!widget) return;
  const panel = widget.querySelector('#chat-panel');
  const launcher = widget.querySelector('#chat-launcher');
  const closeBtn = widget.querySelector('#chat-close');
  const badge = widget.querySelector('#chat-badge');
  const log = widget.querySelector('#chat-log');
  const quickBox = widget.querySelector('#chat-quick');
  const form = widget.querySelector('#chat-form');
  const input = widget.querySelector('#chat-input');
  const sendBtn = widget.querySelector('#chat-send');
  const statusLabel = widget.querySelector('#chat-status-text');
  const nudge = widget.querySelector('#chat-nudge');
  const nudgeClose = widget.querySelector('#chat-nudge-close');

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- stato ---------- */
  const state = {
    conversationId: null,
    token: null,
    messages: [],
    flow: { step: null, data: {} },
    lead: {},
    unread: 0,
    pending: [],
    misses: 0,
    lastActivity: 0,
    starting: null,
    lastShopId: 0,
    live: 'bot'
  };

  /* ---------- utilidades ---------- */
  const pad = (n) => String(n).padStart(2, '0');
  const nowTime = () => {
    const d = new Date();
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  const uid = () => {
    try {
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    } catch (error) {
      return `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
    }
  };
  const escapeHtml = (value) =>
    String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const normalise = (value) =>
    String(value || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[’‘`´]/g, "'")
      .replace(/\s+/g, ' ')
      .trim();

  /* ---------- orari negozio ---------- */
  const HOURS = {
    1: [['09:30', '12:30'], ['14:00', '19:00']],
    2: [['09:30', '12:30'], ['14:00', '19:00']],
    3: [['09:30', '12:30'], ['14:00', '19:00']],
    4: [['09:30', '12:30'], ['14:00', '19:00']],
    5: [['09:30', '12:30'], ['14:00', '19:00']],
    6: [['09:30', '12:30'], ['14:00', '19:00']],
    0: []
  };
  const DAYS = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];

  function shopClock() {
    // Ora locale di Brescia, indipendente dal fuso del visitatore.
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Rome',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).formatToParts(new Date());
    const get = (type) => (parts.find((part) => part.type === type) || {}).value;
    const map = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    return { day: map[get('weekday')] ?? new Date().getDay(), hm: `${get('hour')}:${get('minute')}` };
  }

  function openState() {
    const { day, hm } = shopClock();
    const slots = HOURS[day] || [];
    const isOpen = slots.some(([from, to]) => hm >= from && hm < to);
    if (isOpen) return { open: true, text: 'Aperto ora' };
    const later = slots.find(([from]) => hm < from);
    if (later) return { open: false, text: `Riapre oggi alle ${later[0].replace(':', '.')}` };
    return { open: false, text: 'Ora chiuso' };
  }

  /* ---------- persistenza locale ---------- */
  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (!saved || typeof saved !== 'object') return;
      state.conversationId = saved.conversationId || null;
      state.token = saved.token || null;
      state.messages = Array.isArray(saved.messages) ? saved.messages.slice(-60) : [];
      state.flow = saved.flow && typeof saved.flow === 'object' ? saved.flow : { step: null, data: {} };
      state.lead = saved.lead && typeof saved.lead === 'object' ? saved.lead : {};
      state.pending = Array.isArray(saved.pending) ? saved.pending : [];
      if (typeof saved.lastActivity === 'number') state.lastActivity = saved.lastActivity;
      if (typeof saved.lastShopId === 'number') state.lastShopId = saved.lastShopId;
      if (saved.live === 'umano') state.live = 'umano';
    } catch (error) {
      /* storage non disponibile: la chat funziona comunque */
    }
  }

  function saveState() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          conversationId: state.conversationId,
          token: state.token,
          messages: state.messages.slice(-60),
          flow: state.flow,
          lead: state.lead,
          pending: state.pending.slice(-40),
          lastActivity: state.lastActivity,
          lastShopId: state.lastShopId,
          live: state.live
        })
      );
    } catch (error) {
      /* quota piena o storage bloccato */
    }
  }

  /* ---------- Supabase ---------- */
  async function rpc(url, payload) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${SUPABASE_KEY}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload),
        cache: 'no-store',
        signal: controller.signal
      });
      if (!response.ok) {
        let detail = '';
        try {
          detail = await response.text();
        } catch (readError) {
          /* corpo non leggibile */
        }
        const failure = new Error(`rpc ${response.status}`);
        failure.status = response.status;
        failure.detail = detail;
        throw failure;
      }
      const text = await response.text();
      return text ? JSON.parse(text) : null;
    } finally {
      clearTimeout(timer);
    }
  }

  async function ensureConversation() {
    if (state.conversationId && state.token) return true;
    if (state.starting) return state.starting;
    state.starting = (async () => {
      state.token = uid();
      try {
        const id = await rpc(RPC.start, {
          p_token: state.token,
          p_page: location.pathname + location.hash,
          p_user_agent: navigator.userAgent.slice(0, 300),
          p_locale: navigator.language || 'it-IT'
        });
        if (typeof id === 'string' && id.length > 10) {
          state.conversationId = id;
          saveState();
          flushQueue();
          return true;
        }
      } catch (error) {
        /* riproveremo al prossimo messaggio */
      }
      return false;
    })();
    try {
      return await state.starting;
    } finally {
      state.starting = null;
    }
  }

  /* Se il browser conserva l'id di una conversazione che non esiste più
     (per esempio archiviata in negozio), riapriamo una conversazione nuova
     invece di perdere i messaggi. */
  function isStaleConversation(error) {
    return Boolean(
      error &&
      error.status === 400 &&
      /conversazione non trovat|does not exist|violates foreign key/i.test(error.detail || '')
    );
  }

  async function restartConversation() {
    // Il token resta: il server ha già ricondotto i messaggi a una conversazione
    // valida per questo visitatore, qui recuperiamo solo l'id aggiornato.
    state.conversationId = null;
    saveState();
    return ensureConversation();
  }

  async function flushQueue() {
    if (!state.conversationId || !state.pending.length) return;
    let healed = false;
    while (state.pending.length) {
      const item = state.pending[0];
      try {
        await rpc(RPC.log, {
          p_conversation_id: state.conversationId,
          p_token: state.token,
          p_role: item.role,
          p_content: item.content,
          p_intent: item.intent || null
        });
        state.pending.shift();
      } catch (error) {
        if (!healed && isStaleConversation(error)) {
          healed = true;
          if (await restartConversation()) continue;
        }
        break;
      }
    }
    saveState();
  }

  /* ---------- messaggi scritti dal negozio (presa in carico) ---------- */
  function paintLive() {
    if (!statusLabel) return;
    if (state.live === 'umano') {
      statusLabel.textContent = 'Un operatore CORE TECH ti sta rispondendo';
      statusLabel.parentElement?.classList.add('is-human');
      return;
    }
    statusLabel.parentElement?.classList.remove('is-human');
    paintStatus();
  }

  async function pollLive() {
    if (!state.conversationId || !state.token) return;
    try {
      const data = await rpc(RPC.fetch, {
        p_conversation_id: state.conversationId,
        p_token: state.token,
        p_after: state.lastShopId || 0
      });
      if (!data) return;

      if (data.stale) {
        await restartConversation();
        return;
      }

      if (data.mode === 'umano' && state.live !== 'umano') {
        state.live = 'umano';
        saveState();
        paintLive();
        addMessage('system', 'Un operatore del negozio è entrato in chat: da ora ti risponde lui.');
      } else if (data.mode !== 'umano' && state.live === 'umano') {
        state.live = 'bot';
        saveState();
        paintLive();
        addMessage('system', 'La chat è tornata all’assistente automatico.');
      }

      let received = false;
      (data.messages || []).forEach((message) => {
        const id = Number(message.id) || 0;
        if (!id || id <= (state.lastShopId || 0)) return;
        state.lastShopId = id;
        addMessage('shop', message.content);
        received = true;
        if (!isOpen()) bumpBadge();
      });
      if (received) saveState();
    } catch (error) {
      /* rete momentaneamente assente */
    }
  }

  let liveTimer = null;
  let liveTick = 0;
  function startLive() {
    if (liveTimer) return;
    liveTimer = window.setInterval(() => {
      if (document.hidden) return;
      liveTick += 1;
      const humanWait = state.live === 'umano' && liveTick % 4 === 0;
      if (!isOpen() && !humanWait) return;
      pollLive();
    }, 6000);
    pollLive();
  }

  function persistMessage(role, content, intent) {
    state.pending.push({ role, content, intent: intent || null });
    saveState();
    if (!state.conversationId) {
      ensureConversation();
      return;
    }
    flushQueue();
  }

  /* ---------- rendering ---------- */
  function formatRich(text) {
    const escaped = escapeHtml(text);
    const linked = escaped.replace(/\[([^\]]+)\]\(((?:https?:\/\/|tel:|mailto:)[^\s)]+)\)/g, (match, label, url) => {
      const external = /^https?:/i.test(url) ? ' target="_blank" rel="noopener"' : '';
      return `<a href="${url}"${external}>${label}</a>`;
    });
    const lines = linked.split('\n');
    let html = '';
    let list = [];
    const flushList = () => {
      if (!list.length) return;
      html += `<ul>${list.map((item) => `<li>${item}</li>`).join('')}</ul>`;
      list = [];
    };
    lines.forEach((line) => {
      const trimmed = line.trim();
      if (trimmed.startsWith('- ')) {
        list.push(trimmed.slice(2));
        return;
      }
      flushList();
      if (trimmed) html += `<div>${trimmed}</div>`;
    });
    flushList();
    return html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  }

  function scrollToEnd() {
    log.scrollTo({ top: log.scrollHeight, behavior: reduceMotion ? 'auto' : 'smooth' });
  }

  function addMessage(role, content, options = {}) {
    const wrap = document.createElement('div');
    wrap.className = `chat-msg ${role}`;
    if (!options.silent) wrap.classList.add('enter');
    const bubble = document.createElement('div');
    bubble.className = 'chat-bubble';
    bubble.innerHTML = options.html ? options.html : formatRich(content);
    wrap.appendChild(bubble);
    if (options.card) {
      const card = document.createElement('div');
      card.className = 'chat-card';
      card.innerHTML = options.card;
      bubble.appendChild(card);
    }
    const time = document.createElement('time');
    time.textContent = options.time || nowTime();
    wrap.appendChild(time);
    log.appendChild(wrap);
    if (!options.restore) {
      state.messages.push({ role, content, time: options.time || nowTime() });
      if (state.messages.length > 80) state.messages = state.messages.slice(-80);
      saveState();
      if (role === 'bot' && !isOpen()) bumpBadge();
    }
    scrollToEnd();
  }

  function showTyping() {
    const wrap = document.createElement('div');
    wrap.className = 'chat-msg bot';
    wrap.id = 'chat-typing';
    wrap.innerHTML = '<div class="chat-bubble chat-typing"><i></i><i></i><i></i></div>';
    log.appendChild(wrap);
    scrollToEnd();
  }
  function hideTyping() {
    document.getElementById('chat-typing')?.remove();
  }

  function setChips(chips) {
    quickBox.innerHTML = '';
    (chips || []).forEach((chip) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'chat-chip';
      button.textContent = chip.label || chip;
      button.addEventListener('click', () => {
        handleUserInput(chip.value || chip.label || chip);
      });
      quickBox.appendChild(button);
    });
  }

  function statusCard(repair) {
    const date = (value) => {
      if (!value) return '—';
      const d = new Date(value);
      return Number.isNaN(d.getTime())
        ? String(value)
        : d.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric' });
    };
    const label = publicStatus(repair.status);
    return `<div class="chat-card-head"><b>Riparazione ${escapeHtml(repair.record_no || '')}</b><span class="chat-card-pill">${escapeHtml(label)}</span></div>
      <div class="chat-card-row"><span>Ricevuto</span><b>${escapeHtml(date(repair.received_date))}</b></div>
      <div class="chat-card-row"><span>Ultimo aggiornamento</span><b>${escapeHtml(date(repair.updated_at))}</b></div>`;
  }

  const STATUS_LABELS = {
    '已收机': 'Dispositivo ricevuto',
    '检测中': 'In diagnosi',
    '待客户确认': 'In attesa di conferma',
    '等待配件': 'In attesa di ricambio',
    '维修中': 'In riparazione',
    '待取机': 'Pronto per il ritiro',
    '已完成': 'Completato',
    received: 'Dispositivo ricevuto',
    diagnosing: 'In diagnosi',
    'waiting confirmation': 'In attesa di conferma',
    'waiting parts': 'In attesa di ricambio',
    'in repair': 'In riparazione',
    repairing: 'In riparazione',
    'ready for pickup': 'Pronto per il ritiro',
    completed: 'Completato'
  };
  const publicStatus = (value) => STATUS_LABELS[value] || value || 'Stato in aggiornamento';

  /* ---------- risposte del bot ---------- */
  function botSay(text, options = {}) {
    const chips = options.chips || null;
    const delay = reduceMotion ? 120 : Math.min(1100, 420 + text.length * 8);
    showTyping();
    return new Promise((resolve) => {
      setTimeout(() => {
        hideTyping();
        addMessage('bot', text, options);
        setChips(chips);
        persistMessage('bot', text, options.intent);
        state.lastActivity = Date.now();
        saveState();
        resolve();
      }, delay);
    });
  }

  const CHIPS_MAIN = [
    { label: 'Stato riparazione', value: 'stato della riparazione' },
    { label: 'Preventivo', value: 'quanto costa un preventivo' },
    { label: 'Orari e indirizzo', value: 'orari' },
    { label: 'Parla con noi', value: 'vorrei parlare con una persona' }
  ];

  const HOURS_TEXT = `Siamo in **Via Luigi Apollonio 15, 25128 Brescia**.

- **Lunedì – Sabato:** 09.30–12.30 e 14.00–19.00
- **Domenica:** chiuso

${openState().open ? 'In questo momento siamo **aperti**: puoi passare.' : 'In questo momento siamo chiusi, ma puoi lasciarmi il tuo numero e ti richiamiamo.'}`;

  /* ---------- intents ---------- */
  const INTENTS = [
    {
      id: 'status',
      words: ['stato', 'riparazione', 'tracking', 'ricevuta', 'ritiro', 'pronta', 'pronto', 'e pronta', 'quando e pronta', 'numero pratica', 'segui'],
      reply: () =>
        botSay(
          'Scrivi il **numero di riparazione** che trovi sulla ricevuta (per esempio R12345678): controllo subito lo stato nel sistema.',
          { chips: [{ label: 'Non ho la ricevuta', value: 'non ho la ricevuta' }], intent: 'status' }
        ).then(() => {
          state.flow = { step: 'repair_no', data: {} };
          saveState();
        })
    },
    {
      id: 'hours',
      words: ['orari', 'orario', 'aperto', 'chiuso', 'apertura', 'chiusura', 'domenica', 'sabato', 'quando siete'],
      reply: () => botSay(HOURS_TEXT, { chips: [{ label: 'Come arrivo', value: 'come arrivo da voi' }, { label: 'Chiamare', value: 'telefono' }], intent: 'hours' })
    },
    {
      id: 'location',
      words: ['dove', 'indirizzo', 'arrivare', 'arrivo', 'mappa', 'posizione', 'parcheggio', 'zona', 'brescia'],
      reply: () =>
        botSay(
          `Ci trovi in **Via Luigi Apollonio 15, 25128 Brescia**. Apri la posizione qui: [indicazioni su Google Maps](${SHOP.maps}).\n\nSe vuoi essere sicuro di trovarci liberi, lasciami nome e recapito e ti richiamo.`,
          {
            chips: [{ label: 'Lascio i miei dati', value: 'vorrei essere ricontattato' }, { label: 'Orari', value: 'orari' }],
            intent: 'location'
          }
        )
    },
    {
      id: 'phone',
      words: ['telefono', 'numero di telefono', 'chiamare', 'chiamata', 'whatsapp', 'contatto', 'email', 'mail'],
      reply: () =>
        botSay(
          `Puoi chiamarci o scriverci su WhatsApp: **${SHOP.phoneLabel}**.\n\n- [Chiama ora](${SHOP.phoneHref})\n- [Apri WhatsApp](${SHOP.whatsapp})\n\nOppure lasciami qui nome e recapito: ti richiamiamo noi.`,
          { chips: [{ label: 'Lascio i miei dati', value: 'vorrei essere ricontattato' }], intent: 'phone' }
        )
    },
    {
      id: 'price',
      words: ['prezzo', 'prezzi', 'costo', 'costa', 'quanto', 'preventivo', 'tariffa', 'spesa', 'pagare'],
      reply: () =>
        botSay(
          'La **diagnosi e il preventivo sono gratuiti**. Il costo di una riparazione dipende dal modello e dal ricambio, quindi non voglio darti un numero a caso.\n\nDimmi che problema hai: ti spiego come procediamo e, se vuoi, ti richiamiamo con il prezzo esatto prima di toccare il dispositivo.',
          {
            chips: [
              { label: 'Display rotto', value: 'ho rotto il display' },
              { label: 'Batteria', value: 'la batteria dura poco' },
              { label: 'Non si accende', value: 'il telefono non si accende' },
              { label: 'Essere ricontattato', value: 'vorrei essere ricontattato' }
            ],
            intent: 'price'
          }
        )
    },
    {
      id: 'display',
      words: ['display', 'schermo', 'vetro', 'touch', 'lcd', 'crepa', 'crepato', 'rotto'],
      reply: () =>
        botSay(
          'Display rotto: è una delle riparazioni che facciamo più spesso.\n\n- Porta il dispositivo in negozio anche senza appuntamento: guardiamo il modello e ti diamo subito il preventivo.\n- Se il touch risponde, nel frattempo fai un backup: è sempre meglio averlo.\n\nVuoi che ti ricontattiamo per confermare disponibilità e prezzo?',
          {
            chips: [
              { label: 'Sì, ricontattatemi', value: 'vorrei essere ricontattato' },
              { label: 'Orari', value: 'orari' }
            ],
            intent: 'display'
          }
        )
    },
    {
      id: 'battery',
      words: ['batteria', 'si scarica', 'dura poco', 'non carica', 'ricarica', 'carica', 'surriscalda', 'caldo'],
      reply: () =>
        botSay(
          'Con la batteria guardiamo due cose: la salute della cella e il connettore di ricarica. Spesso basta sostituire la batteria.\n\nSe il dispositivo si scalda molto o si spegne da solo, meglio non rimandare: passa quando vuoi, la diagnosi è gratuita.',
          {
            chips: [
              { label: 'Ricontattatemi', value: 'vorrei essere ricontattato' },
              { label: 'Orari', value: 'orari' }
            ],
            intent: 'battery'
          }
        )
    },
    {
      id: 'water',
      words: ['acqua', 'bagnato', 'liquido', 'doccia', 'piscina', 'allagato', 'umido'],
      reply: () =>
        botSay(
          'Dispositivo bagnato: **spegnilo subito e non metterlo in carica**, non usare il riso e non scaldarlo.\n\nPortalo il prima possibile: prima si interviene, più possibilità ci sono di salvare scheda e dati. Se vuoi ti richiamiamo per dirti come procedere.',
          {
            chips: [
              { label: 'Ricontattatemi', value: 'vorrei essere ricontattato' },
              { label: 'Indirizzo', value: 'indirizzo' }
            ],
            intent: 'water'
          }
        )
    },
    {
      id: 'data',
      words: ['dati', 'backup', 'foto', 'persi', 'cancellati', 'recuperare', 'rubrica'],
      reply: () =>
        botSay(
          'I dati, di norma, restano sul dispositivo. Se l’intervento può metterli a rischio te lo diciamo **prima** di iniziare, così decidi tu.\n\nSe il telefono non si accende più, possiamo valutare il recupero: portalo in negozio e vediamo insieme cosa è possibile fare.',
          { chips: [{ label: 'Ricontattatemi', value: 'vorrei essere ricontattato' }], intent: 'data' }
        )
    },
    {
      id: 'warranty',
      words: ['garanzia', 'garantito', 'difetto', 'gratis', 'reso', 'rimborso'],
      reply: () =>
        botSay(
          'Ogni riparazione è coperta da garanzia sulle parti che sostituiamo. Le condizioni esatte dipendono dal tipo di intervento: te le scriviamo in ricevuta e te le spieghiamo volentieri in negozio.\n\nSe hai già fatto riparare qualcosa da noi e hai un problema, dimmi quando sei passato e ti ricontattiamo.',
          { chips: [{ label: 'Ricontattatemi', value: 'vorrei essere ricontattato' }], intent: 'warranty' }
        )
    },
    {
      id: 'timing',
      words: ['quanto tempo', 'tempi', 'quando pronto', 'quanto ci vuole', 'oggi', 'subito', 'stesso giorno', 'giorni'],
      reply: () =>
        botSay(
          'I tempi dipendono dal tipo di riparazione e dalla disponibilità del ricambio. In negozio, dopo la diagnosi, ti diciamo una data precisa: se il pezzo è disponibile spesso si risolve in giornata, altrimenti va ordinato.\n\nVuoi che verifichiamo prima la disponibilità per il tuo modello? Lasciami nome e recapito.',
          {
            chips: [
              { label: 'Sì, ricontattatemi', value: 'vorrei essere ricontattato' },
              { label: 'Orari', value: 'orari' }
            ],
            intent: 'timing'
          }
        )
    },
    {
      id: 'booking',
      words: ['appuntamento', 'prenotare', 'prenotazione', 'prenoto', 'passare', 'venire', 'fissare'],
      reply: () =>
        botSay(
          'Non serve appuntamento: puoi passare negli orari di apertura (lun–sab 09.30–12.30 e 14.00–19.00).\n\nSe preferisci essere sicuro di trovarci liberi, lasciami nome e recapito: ti ricontattiamo e fissiamo insieme.',
          {
            chips: [
              { label: 'Lascio i miei dati', value: 'vorrei essere ricontattato' },
              { label: 'Indirizzo', value: 'indirizzo' }
            ],
            intent: 'booking'
          }
        )
    },
    {
      id: 'accessories',
      words: ['accessori', 'cover', 'custodia', 'pellicola', 'vetro temperato', 'caricatore', 'cavo', 'auricolari'],
      reply: () =>
        botSay(
          'In negozio trovi accessori scelti per durare: cover, pellicole, cavi e caricatori. Se cerchi qualcosa di preciso per il tuo modello, scrivimelo qui e verifichiamo la disponibilità.',
          { chips: [{ label: 'Ricontattatemi', value: 'vorrei essere ricontattato' }, { label: 'Orari', value: 'orari' }], intent: 'accessories' }
        )
    },
    {
      id: 'computer',
      words: ['computer', 'pc', 'portatile', 'laptop', 'tablet', 'ipad', 'macbook', 'tastiera', 'windows'],
      reply: () =>
        botSay(
          'Ci occupiamo anche di **tablet e computer**: diagnosi, sostituzione di componenti e pulizia. Per questi dispositivi la prima cosa è capire il sintomo.\n\nRaccontami cosa succede (non si accende, è lento, scalda, tastiera…) oppure lascia i tuoi dati e ti richiamiamo.',
          {
            chips: [
              { label: 'Non si accende', value: 'il computer non si accende' },
              { label: 'Ricontattatemi', value: 'vorrei essere ricontattato' }
            ],
            intent: 'computer'
          }
        )
    },
    {
      id: 'tradein',
      words: ['permuta', 'usato', 'valutazione', 'compro', 'vendere', 'cambio telefono'],
      reply: () =>
        botSay(
          'Valutiamo caso per caso: portaci il dispositivo e ti diciamo quanto vale come permuta. Non promettiamo cifre al telefono, perché conta lo stato reale.',
          { chips: [{ label: 'Ricontattatemi', value: 'vorrei essere ricontattato' }], intent: 'tradein' }
        )
    },
    {
      id: 'services',
      words: ['servizi', 'cosa fate', 'riparate', 'assistenza', 'che lavori', 'aggiustate'],
      reply: () =>
        botSay(
          'Ci occupiamo di tre cose:\n\n- **Smartphone** — display, batteria, connettori, fotocamere\n- **Tablet e computer** — diagnosi e riparazioni\n- **Accessori** — cover, pellicole, cavi e caricatori\n\nDimmi che dispositivo hai e cosa non funziona: ti dico come procediamo.',
          {
            chips: [
              { label: 'Smartphone', value: 'ho un problema allo smartphone' },
              { label: 'Tablet o computer', value: 'ho un problema al computer' }
            ],
            intent: 'services'
          }
        )
    },
    {
      id: 'human',
      words: ['persona', 'operatore', 'umano', 'parlare con qualcuno', 'parlare con voi', 'telefonare', 'richiamare', 'ricontattare', 'richiamatemi'],
      reply: () =>
        botSay(
          `Certo. Puoi chiamarci subito al **${SHOP.phoneLabel}** ([chiama ora](${SHOP.phoneHref})) oppure scriverci su [WhatsApp](${SHOP.whatsapp}).\n\nSe preferisci, lasciami nome e recapito: ti richiamiamo noi appena possibile.`,
          {
            chips: [
              { label: 'Lascio nome e numero', value: 'vorrei essere ricontattato' },
              { label: 'Scrivimi su WhatsApp', value: 'whatsapp' }
            ],
            intent: 'human'
          }
        )
    },
    {
      id: 'greeting',
      words: ['ciao', 'salve', 'buongiorno', 'buonasera', 'hey', 'ehi'],
      reply: () =>
        botSay(
          'Ciao! Sono l’assistente di CORE TECH. Posso dirti lo stato della tua riparazione, gli orari, il preventivo o farti ricontattare dal negozio. Cosa ti serve?',
          { chips: CHIPS_MAIN, intent: 'greeting' }
        )
    },
    {
      id: 'thanks',
      words: ['grazie', 'perfetto', 'ok grazie', 'gentile', 'ottimo'],
      reply: () =>
        botSay('Grazie a te! Se ti serve altro sono qui. Buona giornata.', {
          chips: [{ label: 'Stato riparazione', value: 'stato della riparazione' }, { label: 'Orari', value: 'orari' }],
          intent: 'thanks'
        })
    },
    {
      id: 'bye',
      words: ['arrivederci', 'a dopo', 'ciao ciao', 'buona giornata', 'chiudo'],
      reply: () => botSay('A presto! Passa quando vuoi in Via Luigi Apollonio 15.', { chips: [], intent: 'bye' })
    }
  ];

  const NON_LATIN = /[\u0400-\u04ff\u0590-\u05ff\u0600-\u06ff\u0e00-\u0e7f\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;

  function detectIntent(text) {
    const norm = normalise(text);
    let best = null;
    let bestScore = 0;
    INTENTS.forEach((intent) => {
      let score = 0;
      intent.words.forEach((word) => {
        if (norm === word) score += word.length + 6;
        else if (norm.includes(word)) score += word.length;
      });
      if (score > bestScore) {
        bestScore = score;
        best = intent;
      }
    });
    return bestScore >= 4 ? best : null;
  }

  /* ---------- flusso di richiesta contatto ---------- */
  const LEAD_STEPS = ['name', 'contact', 'problem'];

  async function startLead(reason) {
    state.flow = { step: 'lead_name', data: { device: reason || 'altro' } };
    saveState();
    await botSay(
      `Volentieri. Ti richiamiamo noi appena possibile: come ti chiami?\n\nSe preferisci scrivere tu, siamo su WhatsApp: [${SHOP.phoneLabel}](${SHOP.whatsapp}).`,
      { chips: [], intent: 'lead' }
    );
  }

  function validPhone(value) {
    const digits = value.replace(/[^\d+]/g, '');
    return digits.replace(/\D/g, '').length >= 6 || /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(value);
  }

  const NOT_A_NAME = new RegExp(
    '^(' + [
      'whats ?app','telegram','instagram','facebook','e-?mail','mail','telefono','numero','cellulare','sms','chat',
      'ok','okay','va bene','si','sì','no','non lo so','boh',
      'ciao','salve','buongiorno','buonasera','buon pomeriggio','grazie','prego','scusa','scusi',
      'brescia','milano','bergamo','verona','como','mantova','monza','cremona','parma','modena','trento','venezia','torino','roma','italia','italy','lombardia',
      'via','piazza','corso','viale','provincia','centro','negozio'
    ].join('|') + ')$','i');
  const NAME_QUESTION = /(come ti chiami|chi sei|sei un bot|sei una persona|sei un robot|cosa sei|parlo con|siete aperti|che ore)/i;
  const QUESTION_WORD = /(^|\s)(come|chi|cosa|che|quando|dove|perché|perche|quanto|quale|quali|posso|vorrei|serve|avete|fate|prezzo|costo|orari)(\s|$)/i;

  // "mi chiamo Marco", "sono Marco Rossi", "nome: Marco" -> "Marco"
  function extractName(raw) {
    let s = String(raw || '').replace(/\s+/g, ' ').trim();
    s = s.replace(/^[\s"'«»]+/, '').replace(/[\s"'«».!?]+$/, '');
    const m = s.match(/(?:mi chiamo|il mio nome (?:è|e)|nome(?:\s*(?:è|e))?\s*:?|sono)\s+(.{2,60})$/i);
    if (m) s = m[1].replace(/[\s"'«».!?]+$/, '').trim();
    return s;
  }

  function looksLikeName(s) {
    if (!s || s.length < 2 || s.length > 40) return false;
    if (/\d/.test(s)) return false;
    if (/\?/.test(s)) return false;
    if (QUESTION_WORD.test(s)) return false;
    if (!/^[A-Za-zÀ-ÖØ-öø-ÿ'’\-. ]+$/.test(s)) return false;
    return s.split(' ').filter(Boolean).length <= 4;
  }

  async function handleLeadStep(step, text) {
    if (step === 'lead_name') {
      if (NAME_QUESTION.test(String(text))) {
        await botSay(
          'Sono l’assistente automatico di CORE TECH 🙂 Posso farti ricontattare dal negozio: come ti chiami?',
          { intent: 'lead' }
        );
        return;
      }
      const name = extractName(text);
      if (!looksLikeName(name) || NOT_A_NAME.test(name)) {
        await botSay(
          'Scusa, qui mi serve solo il tuo nome (per esempio Marco, o Marco Rossi). Come ti chiami?',
          { intent: 'lead' }
        );
        return;
      }
      const first = name.split(' ')[0];
      const pretty = first.charAt(0).toUpperCase() + first.slice(1);
      state.lead.name = name.slice(0, 120);
      state.flow = { step: 'lead_contact', data: state.flow.data };
      saveState();
      await botSay(`Piacere ${pretty}! Lasciami un **numero di telefono** o un’email su cui richiamarti.`, {
        intent: 'lead'
      });
      return;
    }

    if (step === 'lead_contact') {
      if (!validPhone(text)) {
        await botSay('Non mi sembra un recapito valido. Scrivimi un numero di telefono o un’email, così possiamo ricontattarti.', {
          intent: 'lead'
        });
        return;
      }
      state.lead.contact = text.slice(0, 120);
      state.flow = { step: 'lead_problem', data: state.flow.data };
      saveState();
      await botSay('Perfetto. Raccontami in due righe che dispositivo è e cosa non funziona.', {
        chips: [
          { label: 'Display rotto', value: 'display rotto' },
          { label: 'Batteria', value: 'batteria da sostituire' },
          { label: 'Non si accende', value: 'il dispositivo non si accende' }
        ],
        intent: 'lead'
      });
      return;
    }

    if (step === 'lead_problem') {
      if (text.length < 3) {
        await botSay('Scrivimi anche solo una frase: che dispositivo è e cosa succede?', { intent: 'lead' });
        return;
      }
      state.lead.problem = text.slice(0, 1000);
      await submitLead();
    }
  }

  function inferDevice(text) {
    const value = normalise(text);
    if (/tablet|ipad/.test(value)) return 'tablet';
    if (/computer|portatile|laptop|macbook|windows|\bpc\b/.test(value)) return 'computer';
    if (/smartphone|telefono|iphone|galaxy|xiaomi|huawei|display|schermo|batteria/.test(value)) return 'smartphone';
    return 'altro';
  }

  async function submitLead() {
    const { name, contact, problem, device } = state.lead;
    state.flow = { step: null, data: {} };
    saveState();
    showTyping();
    let saved = false;
    try {
      await ensureConversation();
      if (state.conversationId) {
        try {
          await rpc(RPC.lead, {
            p_conversation_id: state.conversationId,
            p_token: state.token,
            p_name: name,
            p_contact: contact,
            p_device: inferDevice(`${problem} ${device || ''}`),
            p_message: problem || 'Richiesta inviata dalla chat'
          });
        } catch (firstError) {
          if (!isStaleConversation(firstError) || !(await restartConversation())) throw firstError;
          await rpc(RPC.lead, {
            p_conversation_id: state.conversationId,
            p_token: state.token,
            p_name: name,
            p_contact: contact,
            p_device: inferDevice(`${problem} ${device || ''}`),
            p_message: problem || 'Richiesta inviata dalla chat'
          });
        }
        saved = true;
      }
    } catch (error) {
      saved = false;
    }
    hideTyping();
    state.lead = {};
    saveState();

    if (saved) {
      await botSay(
        `Fatto, **${name.split(' ')[0]}**: la richiesta è arrivata in negozio. Ti ricontattiamo al più presto negli orari di apertura (lun–sab 09.30–12.30 e 14.00–19.00).\n\nSe preferisci fare prima, puoi chiamarci al ${SHOP.phoneLabel}: [chiama ora](${SHOP.phoneHref}).`,
        {
          chips: [{ label: 'Stato riparazione', value: 'stato della riparazione' }, { label: 'Orari', value: 'orari' }],
          intent: 'lead_done'
        }
      );
    } else {
      await botSay(
        `Non riesco a salvare la richiesta in questo momento. Puoi scriverci direttamente su [WhatsApp](${SHOP.whatsapp}) o chiamare il ${SHOP.phoneLabel}: ci pensiamo subito.`,
        { chips: [{ label: 'Apri WhatsApp', value: 'whatsapp' }], intent: 'lead_error' }
      );
    }
  }

  /* ---------- stato riparazione ---------- */
  async function handleRepairNumber(text) {
    const clean = text.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 40);
    if (clean.length < 4) {
      await botSay('Il numero di riparazione è quello stampato sulla ricevuta, per esempio **R12345678**. Prova a scriverlo di nuovo.', {
        intent: 'status'
      });
      return;
    }
    state.flow = { step: null, data: {} };
    showTyping();
    let repair = null;
    let failure = null;
    try {
      const rows = await rpc(RPC.status, { p_record_no: clean });
      if (Array.isArray(rows) && rows.length) repair = rows[0];
      else failure = 'notfound';
    } catch (error) {
      failure = 'error';
    }
    hideTyping();

    if (repair) {
      await botSay('Ecco cosa risulta nel sistema:', {
        card: statusCard(repair),
        chips: [
          { label: 'Aggiorna', value: clean },
          { label: 'Parla con noi', value: 'vorrei parlare con una persona' }
        ],
        intent: 'status_found'
      });
      return;
    }
    if (failure === 'notfound') {
      await botSay(
        'Con questo numero non trovo riparazioni. Controlla la ricevuta (a volte c’è uno zero in più) oppure lascia i tuoi dati: verifichiamo noi a mano.',
        { chips: [{ label: 'Ricontattatemi', value: 'vorrei essere ricontattato' }], intent: 'status_missing' }
      );
      return;
    }
    await botSay('Il sistema di consultazione non risponde in questo momento. Riprova tra poco oppure chiamaci al ' + SHOP.phoneLabel + '.', {
      chips: [{ label: 'Riprova', value: clean }],
      intent: 'status_error'
    });
  }

  /* ---------- ponte verso il modello ---------- */
  async function askLLM() {
    const history = state.messages
      .slice(-LLM.maxHistory)
      .filter((m) => m && m.content)
      .map((m) => ({ role: m.role === 'bot' ? 'assistant' : 'user', content: String(m.content).slice(0, 800) }));
    if (!history.length) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), LLM.timeout);
    try {
      const res = await fetch(LLM.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: LLM.publicKey, Authorization: 'Bearer ' + LLM.publicKey },
        body: JSON.stringify({ messages: history }),
        signal: controller.signal
      });
      clearTimeout(timer);
      if (!res.ok) return null;
      const data = await res.json();
      const reply = String((data && (data.reply || data.text)) || '').trim();
      return reply ? reply.slice(0, 1200) : null;
    } catch (error) {
      clearTimeout(timer);
      return null;
    }
  }

  /* ---------- gestione input ---------- */
  async function handleUserInput(raw) {
    const text = String(raw || '').trim().slice(0, 800);
    if (!text) return;
    setChips([]);
    addMessage('user', text);
    persistMessage('user', text, state.flow.step || null);
    state.lastActivity = Date.now();
    saveState();

    // Il negozio ha preso in carico la chat: risponde una persona, non il bot.
    if (state.live === 'umano') return;

    if (state.flow.step) {
      const step = state.flow.step;
      if (/^(annulla|stop|menu|esci)$/i.test(text)) {
        state.flow = { step: null, data: {} };
        saveState();
        await botSay('Va bene, annullato. Come posso aiutarti?', { chips: CHIPS_MAIN, intent: 'cancel' });
        return;
      }
      // Il cliente scrive in un'altra lingua o fa una domanda: esco dal flusso e rispondo davvero.
      const asksQuestion = /[?？]\s*$/.test(text) || QUESTION_WORD.test(normalise(text));
      if (NON_LATIN.test(text) || (step === 'lead_name' && asksQuestion)) {
        state.flow = { step: null, data: {} };
        saveState();
      } else if (step === 'repair_no') {
        const compact = text.replace(/\s/g, '');
        // Tratto il messaggio come numero di pratica solo se ci somiglia davvero.
        // Altrimenti esco dal flusso e rispondo alla domanda vera del cliente.
        const looksLikeNumber = /^[a-z]{0,3}-?\d{3,10}$/i.test(compact);
        if (looksLikeNumber) {
          await handleRepairNumber(text);
          return;
        }
        state.flow = { step: null, data: {} };
        saveState();
      } else if (step.startsWith('lead_')) {
        await handleLeadStep(step, text);
        return;
      }
    }

    // Un numero di riparazione scritto direttamente (es. R12345678)
    if (/^[a-z]{1,3}-?\d{4,8}$/i.test(text.replace(/\s/g, ''))) {
      await handleRepairNumber(text);
      return;
    }

    if (/vorrei essere ricontattato|lascio i miei dati|lascio nome e numero|richiamatemi/i.test(normalise(text))) {
      await startLead('altro');
      return;
    }
    if (/non ho la ricevuta|non trovo la ricevuta/i.test(normalise(text))) {
      await botSay(
        'Nessun problema: possiamo cercarla con il tuo nome e il modello del dispositivo. Lasciami il tuo recapito e ti diciamo noi com’è la situazione.',
        { chips: [{ label: 'Lascio i miei dati', value: 'vorrei essere ricontattato' }], intent: 'status_noreceipt' }
      );
      return;
    }

    // Testo in alfabeti non latini (cinese, arabo, cirillico...): le regole italiane non servono, passo al modello.
    const intent = NON_LATIN.test(text) ? null : detectIntent(text);
    if (intent) {
      state.misses = 0;
      await intent.reply();
      return;
    }

    // Nessuna regola ha riconosciuto la frase: se il modello è attivo, chiedo a lui.
    if (LLM.enabled && LLM.endpoint) {
      const answer = await askLLM();
      if (answer) {
        state.misses = 0;
        await botSay(answer, {
          chips: [
            { label: 'Ricontattatemi', value: 'vorrei essere ricontattato' },
            { label: 'Orari', value: 'orari' }
          ],
          intent: 'llm'
        });
        return;
      }
    }

    state.misses += 1;
    if (state.misses >= 2) {
      await botSay(
        'Su questo non so risponderti bene come una persona. Posso farti ricontattare dal negozio: mi lasci nome e recapito? Oppure scrivici su WhatsApp.',
        {
          chips: [
            { label: 'Sì, ricontattatemi', value: 'vorrei essere ricontattato' },
            { label: 'Apri WhatsApp', value: 'whatsapp' },
            { label: 'Orari', value: 'orari' }
          ],
          intent: 'fallback_lead'
        }
      );
      return;
    }
    await botSay(
      'Non sono sicuro di aver capito. Posso aiutarti con:\n\n- stato di una riparazione\n- preventivo e tempi\n- orari e indirizzo\n\nOppure lasciami i tuoi dati e ti richiama il negozio.',
      { chips: CHIPS_MAIN, intent: 'fallback' }
    );
  }

  /* ---------- apertura / chiusura ---------- */
  const isOpen = () => widget.classList.contains('is-open');

  function bumpBadge() {
    state.unread += 1;
    if (!badge) return;
    badge.hidden = false;
    badge.textContent = state.unread > 9 ? '9+' : String(state.unread);
  }
  function clearBadge() {
    state.unread = 0;
    if (badge) badge.hidden = true;
  }

  let returnFocus = null;

  function openPanel(options = {}) {
    if (isOpen()) return;
    returnFocus = document.activeElement;
    widget.classList.add('is-open');
    panel.hidden = false;
    launcher.setAttribute('aria-expanded', 'true');
    launcher.setAttribute('aria-label', 'Chiudi la chat di assistenza');
    clearBadge();
    hideNudge();
    if (!options.silent) {
      setTimeout(() => input.focus({ preventScroll: true }), 120);
    }
    scrollToEnd();
    if (!state.messages.length) {
      bootConversation();
    }
  }

  function closePanel() {
    if (!isOpen()) return;
    widget.classList.remove('is-open');
    panel.hidden = true;
    launcher.setAttribute('aria-expanded', 'false');
    launcher.setAttribute('aria-label', 'Apri la chat di assistenza');
    if (returnFocus && typeof returnFocus.focus === 'function') returnFocus.focus({ preventScroll: true });
  }

  function hideNudge() {
    if (!nudge) return;
    nudge.hidden = true;
    try {
      sessionStorage.setItem(NUDGE_KEY, 'seen');
    } catch (error) {
      /* ignora */
    }
  }

  /* ---------- avvio conversazione ---------- */
  let booted = false;

  async function bootConversation() {
    if (booted) return;
    booted = true;

    // riprende una conversazione già iniziata nella stessa sessione del browser
    if (state.messages.length) {
      setChips(CHIPS_MAIN);
      return;
    }

    await botSay(
      `Ciao, sono l’assistente di **CORE TECH**. ${openState().open ? 'In questo momento siamo aperti.' : 'Ora il negozio è chiuso, ma posso raccogliere la tua richiesta.'}\n\nPosso dirti lo stato di una riparazione, il preventivo, gli orari o farti ricontattare.`,
      { chips: CHIPS_MAIN, intent: 'welcome' }
    );
  }

  /* ---------- eventi ---------- */
  launcher?.addEventListener('click', () => (isOpen() ? closePanel() : openPanel()));
  closeBtn?.addEventListener('click', () => closePanel());
  nudgeClose?.addEventListener('click', (event) => {
    event.stopPropagation();
    hideNudge();
  });
  nudge?.addEventListener('click', () => openPanel());

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && isOpen()) closePanel();
  });

  form?.addEventListener('submit', (event) => {
    event.preventDefault();
    const value = input.value.trim();
    if (!value) return;
    input.value = '';
    autoGrow();
    handleUserInput(value);
  });

  input?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit', { cancelable: true }));
    }
  });

  function autoGrow() {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
  }
  input?.addEventListener('input', autoGrow);

  // Qualsiasi elemento della pagina con [data-chat-open] apre la chat
  document.querySelectorAll('[data-chat-open]').forEach((trigger) => {
    trigger.addEventListener('click', (event) => {
      event.preventDefault();
      openPanel();
    });
  });

  /* ---------- stato "aperto/chiuso" nell'intestazione ---------- */
  function paintStatus() {
    if (!statusLabel) return;
    if (state.live === 'umano') {
      statusLabel.textContent = 'Un operatore CORE TECH ti sta rispondendo';
      statusLabel.parentElement?.classList.add('is-human');
      return;
    }
    statusLabel.parentElement?.classList.remove('is-human');
    const info = openState();
    statusLabel.textContent = `${info.text} · Lun–Sab 09.30–19.00`;
    statusLabel.parentElement?.classList.toggle('is-closed', !info.open);
  }
  paintStatus();
  setInterval(paintStatus, 60000);

  /* ---------- nudge discreto ---------- */
  function scheduleNudge() {
    if (!nudge) return;
    let seen = false;
    try {
      seen = sessionStorage.getItem(NUDGE_KEY) === 'seen';
    } catch (error) {
      seen = false;
    }
    if (seen) return;
    setTimeout(() => {
      if (isOpen() || state.messages.length) return;
      nudge.hidden = false;
    }, 22000);
  }

  /* ---------- init ---------- */
  loadState();
  paintStatus();
  scheduleNudge();

  if (state.messages.length) {
    // ripristina solo i messaggi, senza richiamare il benvenuto
    log.setAttribute('aria-live', 'off');
    [...state.messages].forEach((message) =>
      addMessage(message.role, message.content, { silent: true, restore: true, time: message.time })
    );
    log.setAttribute('aria-live', 'polite');
    setChips(CHIPS_MAIN);
    booted = true;
  }
  clearBadge();
  flushQueue();
  startLive();

  if (location.hash === '#chat' || new URLSearchParams(location.search).get('chat') === '1') {
    setTimeout(() => openPanel(), 400);
  }

  window.CoreTechChat = { open: openPanel, close: closePanel, reset: () => {
    try { localStorage.removeItem(STORAGE_KEY); } catch (error) { /* ignora */ }
    location.reload();
  } };
})();
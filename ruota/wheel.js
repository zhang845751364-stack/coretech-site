/* ============================================================
   Costruzione e animazione della ruota (SVG + canvas)
   - disegno: 8 spicchi, LED, puntatore, corona per il Super Premio
   - animazione: rotazione calcolata sull'indice restituito dal server
   ============================================================ */
(function () {
  'use strict';

  var CX = 500, CY = 500, R_OUT = 452, R_IN = 120;
  var SEGMENTS = 9;
  var currentRotation = 0;
  var spinning = false;

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
  }); }

  function shade(hex, amount) {
    var h = String(hex || '#1b3a63').replace('#', '');
    if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join('');
    var r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    r = Math.min(255, Math.max(0, Math.round(r + 255 * amount)));
    g = Math.min(255, Math.max(0, Math.round(g + 255 * amount)));
    b = Math.min(255, Math.max(0, Math.round(b + 255 * amount)));
    return '#' + [r, g, b].map(function (v) { return v.toString(16).padStart(2, '0'); }).join('');
  }

  // etichette corte per la ruota (i nomi completi restano nel pannello premi)
  var SHORT = {
    'mini-box': ['Mini Box', 'di Natale'],
    'maxi-cesto': ['Maxi Cesto', 'Natalizio'],
    'cover': ['Cover', 'in omaggio'],
    'pellicola': ['Pellicola', 'in omaggio'],
    'kit-caricabatterie': ['Kit', 'caricabatterie'],
    'buono-20': ['Buono', 'riparazione 20€'],
    'buono-10': ['Buono', 'riparazione 10€'],
    'sconto-50': ['Sconto 50%', 'accessori'],
    'panettone': ['Panettone', 'artigianale']
  };

  function iconMarkup(name, color) {
    var gold = '#f3d79b';
    var soft = 'rgba(243,215,155,.16)';
    switch (name) {
      case 'star':
        return '<path d="M0,-30 L8,-9 31,-9 13,5 20,27 0,14 -20,27 -13,5 -31,-9 -8,-9 Z" fill="' + gold + '" stroke="rgba(90,60,10,.5)" stroke-width="1.5"/>';
      case 'shield':
        return '<path d="M0,-30 C12,-22 24,-20 28,-18 C28,6 18,24 0,32 C-18,24 -28,6 -28,-18 C-24,-20 -12,-22 0,-30 Z" fill="' + soft + '" stroke="' + gold + '" stroke-width="3"/>' +
               '<path d="M-11,0 L-3,9 L12,-9" stroke="' + gold + '" stroke-width="3.5" fill="none"/>';
      case 'film':
        return '<circle r="27" fill="' + soft + '" stroke="' + gold + '" stroke-width="3"/>' +
               '<path d="M-9,-6 h18 v12 h-18 z" fill="' + gold + '"/>' +
               '<path d="M2,-6 h4 v4 h-4 z M2,2 h4 v4 h-4 z" fill="#0b2038"/>';
      case 'plug':
        return '<rect x="-18" y="-8" width="30" height="30" rx="5" fill="' + soft + '" stroke="' + gold + '" stroke-width="3"/>' +
               '<path d="M-10,-8 v-14 M0,-8 v-14" stroke="' + gold + '" stroke-width="3.5"/>' +
               '<path d="M12,22 q0,10 10,10" stroke="' + gold + '" stroke-width="3" fill="none"/>';
      case 'ticket':
        return '<path d="M-28,-14 h56 v11 a7,7 0 0 0 0,14 v11 h-56 v-11 a7,7 0 0 0 0,-14 z" fill="' + soft + '" stroke="' + gold + '" stroke-width="3"/>' +
               '<path d="M-18,-8 h6 M-18,0 h6 M-6,-8 h6 M-6,0 h6 M6,-8 h6 M6,0 h6 M-18,8 h6 M-6,8 h6 M6,8 h6" stroke="' + gold + '" stroke-width="1.6"/>';
      case 'percent':
        return '<circle cx="-12" cy="-12" r="9" fill="none" stroke="' + gold + '" stroke-width="3"/>' +
               '<circle cx="12" cy="12" r="9" fill="none" stroke="' + gold + '" stroke-width="3"/>' +
               '<path d="M14,-18 L-14,18" stroke="' + gold + '" stroke-width="3.5"/>';
      case 'panettone':
        return '<path d="M-30,18 C-30,-8 -22,-30 0,-36 C22,-30 30,-8 30,18 Z" fill="' + soft + '" stroke="' + gold + '" stroke-width="3"/>' +
               '<path d="M-22,18 v8 h44 v-8" fill="none" stroke="' + gold + '" stroke-width="2"/>' +
               '<path d="M-30,-2 h60" stroke="' + gold + '" stroke-width="3"/>' +
               '<path d="M0,-36 v54" stroke="' + gold + '" stroke-width="2.5"/>' +
               '<path d="M0,-38 c-9,-10 -20,-6 -12,1 c5,4 9,3 12,0 M0,-38 c9,-10 20,-6 12,1 c-5,4 -9,3 -12,0" fill="none" stroke="' + gold + '" stroke-width="2.5"/>';
      case 'gift':
      default:
        return '<rect x="-26" y="-12" width="52" height="42" rx="4" fill="' + soft + '" stroke="' + gold + '" stroke-width="3"/>' +
               '<path d="M0,-12 v42" stroke="' + gold + '" stroke-width="3"/>' +
               '<path d="M-26,0 h52" stroke="' + gold + '" stroke-width="2"/>' +
               '<path d="M-6,-12 c-14,0 -14,-16 0,-16 c8,0 6,10 6,16 M6,-12 c14,0 14,-16 0,-16 c-8,0 -6,10 -6,16" fill="none" stroke="' + gold + '" stroke-width="3"/>';
    }
  }

  function buildSvg(el, prizes) {
    var list = (prizes || []).slice(0, SEGMENTS);
    while (list.length < SEGMENTS) list.push({ code: 'p' + list.length, name: 'Premio', color: '#173a63', icon: 'gift', isSuper: false });

    var angle = 360 / SEGMENTS;
    var parts = [];

    parts.push('<defs>');
    parts.push('<linearGradient id="rimGold" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0" stop-color="#fff4d6"/><stop offset=".25" stop-color="#e6c07a"/>' +
      '<stop offset=".55" stop-color="#b5873e"/><stop offset=".8" stop-color="#f0d59b"/>' +
      '<stop offset="1" stop-color="#8a6321"/></linearGradient>');
    parts.push('<radialGradient id="hub" cx=".5" cy=".35" r=".75">' +
      '<stop offset="0" stop-color="#16355c"/><stop offset=".7" stop-color="#0a1f3a"/><stop offset="1" stop-color="#061226"/></radialGradient>');
    parts.push('<radialGradient id="shine" cx=".32" cy=".12" r=".85">' +
      '<stop offset="0" stop-color="#ffffff" stop-opacity=".16"/><stop offset=".45" stop-color="#ffffff" stop-opacity=".03"/>' +
      '<stop offset="1" stop-color="#000000" stop-opacity=".16"/></radialGradient>');
    parts.push('<filter id="softGlow"><feGaussianBlur stdDeviation="9" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>');

    list.forEach(function (p, i) {
      var base = p.color || '#173a63';
      parts.push('<linearGradient id="seg' + i + '" x1="0" y1="0" x2="0" y2="1">' +
        '<stop offset="0" stop-color="' + shade(base, 0.16) + '"/>' +
        '<stop offset=".55" stop-color="' + base + '"/>' +
        '<stop offset="1" stop-color="' + shade(base, -0.06) + '"/></linearGradient>');
    });
    parts.push('</defs>');

    // disco di fondo + bordino metallico
    parts.push('<circle cx="500" cy="500" r="492" fill="#061226"/>');
    parts.push('<circle cx="500" cy="500" r="470" fill="none" stroke="url(#rimGold)" stroke-width="26"/>');
    parts.push('<circle cx="500" cy="500" r="456" fill="none" stroke="rgba(255,255,255,.22)" stroke-width="2"/>');
    parts.push('<circle cx="500" cy="500" r="452" fill="none" stroke="rgba(6,18,38,.55)" stroke-width="2"/>');

    // spicchi
    list.forEach(function (p, i) {
      var a1 = (i * angle - angle / 2) * Math.PI / 180;
      var a2 = (i * angle + angle / 2) * Math.PI / 180;
      var pt = function (a, r) { return [CX + r * Math.sin(a), CY - r * Math.cos(a)]; };
      var o1 = pt(a1, R_OUT), o2 = pt(a2, R_OUT), i1 = pt(a1, R_IN), i2 = pt(a2, R_IN);
      var superSector = p.isSuper;
      parts.push(
        '<path d="M' + i1[0].toFixed(2) + ',' + i1[1].toFixed(2) +
        ' L' + o1[0].toFixed(2) + ',' + o1[1].toFixed(2) +
        ' A' + R_OUT + ',' + R_OUT + ' 0 0 1 ' + o2[0].toFixed(2) + ',' + o2[1].toFixed(2) +
        ' L' + i2[0].toFixed(2) + ',' + i2[1].toFixed(2) +
        ' A' + R_IN + ',' + R_IN + ' 0 0 0 ' + i1[0].toFixed(2) + ',' + i1[1].toFixed(2) + ' Z" ' +
        'fill="url(#seg' + i + ')" stroke="' + (superSector ? 'rgba(243,215,155,.75)' : 'rgba(255,255,255,.10)') + '" stroke-width="' + (superSector ? 4 : 1.5) + '"/>'
      );

      var mid = i * angle;
      var labels = SHORT[p.code] || splitName(p.name);
      var ty = CY - 348;
      var inner = '<g transform="rotate(' + mid + ',500,500)">';
      inner += '<g transform="translate(500 ' + (CY - 238) + ')">' + iconMarkup(p.icon, p.color) + '</g>';

      inner += '<g class="lbl">';
      inner += '<text x="500" y="' + ty + '" text-anchor="middle" font-family="Space Grotesk, DM Sans, sans-serif" ' +
        'font-size="' + (labels[1] && labels[1].length > 14 ? 21 : 23) + '" font-weight="700" letter-spacing="0.5" ' +
        'fill="#fff6e3" style="paint-order:stroke" stroke="rgba(3,10,22,.55)" stroke-width="4">' + esc(labels[0]) + '</text>';
      if (labels[1]) {
        inner += '<text x="500" y="' + (ty + 27) + '"' +
          ' text-anchor="middle" font-family="Space Grotesk, DM Sans, sans-serif" font-size="18" font-weight="500" ' +
          'fill="#f2e6cb" style="paint-order:stroke" stroke="rgba(3,10,22,.5)" stroke-width="3.5">' + esc(labels[1]) + '</text>';
      }
      if (superSector) {
        inner += '<text x="500" y="' + (CY - 398) + '"' +
          ' text-anchor="middle" font-family="Space Grotesk, sans-serif" font-size="15" letter-spacing="3" font-weight="700" fill="#ffe9b0">SUPER PREMIO</text>';
      }
      inner += '</g>';
      inner += '</g>';
      parts.push(inner);
    });

    // pioli sui confini degli spicchi
    for (var k = 0; k < SEGMENTS; k++) {
      var a = (k * angle + angle / 2) * Math.PI / 180;
      var x = CX + (R_OUT - 6) * Math.sin(a), y = CY - (R_OUT - 6) * Math.cos(a);
      parts.push('<circle cx="' + x.toFixed(2) + '" cy="' + y.toFixed(2) + '" r="6" fill="#ffeec4" stroke="#8a6321" stroke-width="1.5"/>');
    }

    // mozzo centrale (sotto al pulsante HTML)
    parts.push('<circle cx="500" cy="500" r="132" fill="#061226" stroke="url(#rimGold)" stroke-width="8"/>');
    parts.push('<circle cx="500" cy="500" r="120" fill="url(#hub)"/>');

    // riflesso
    parts.push('<circle cx="500" cy="500" r="452" fill="url(#shine)" pointer-events="none"/>');

    el.innerHTML = parts.join('');
  }

  function splitName(name) {
    var words = String(name || 'Premio').split(' ');
    if (words.length < 2) return [name, ''];
    var a = [], b = [];
    words.forEach(function (w) {
      if ((a.join(' ') + ' ' + w).trim().length <= 12 && !b.length) a.push(w); else b.push(w);
    });
    return [a.join(' ') || name, b.join(' ')];
  }

  function mount(stageEl, svgEl, prizes) {
    buildSvg(svgEl, prizes);

    // LED lungo il bordo
    var leds = document.getElementById('leds');
    if (leds) {
      var n = 44, html = [];
      for (var i = 0; i < n; i++) {
        var a = (i / n) * 360;
        html.push('<i style="transform:rotate(' + a + 'deg) translateY(-47.2%) rotate(' + (-a) + 'deg);animation-delay:' + (-(i * 0.11).toFixed(2)) + 's"></i>');
      }
      leds.innerHTML = html.join('');
    }
  }

  function setRotation(deg) {
    var rotor = document.getElementById('rotor');
    if (!rotor) return;
    rotor.style.transform = 'rotate(' + deg + 'deg)';
    currentRotation = deg;
  }

  function spinTo(index, options) {
    return new Promise(function (resolve) {
      if (spinning) { resolve(false); return; }
      spinning = true;
      var rotor = document.getElementById('rotor');
      var stage = document.getElementById('wheelStage');
      if (stage) stage.classList.remove('is-idle');
      var opts = options || {};
      var duration = opts.duration || 6200;
      var turns = opts.turns == null ? 7 : opts.turns;

      var anglePer = 360 / SEGMENTS;
      var targetMod = ((-index * anglePer) % 360 + 360) % 360;
      var currentMod = ((currentRotation % 360) + 360) % 360;
      var delta = ((targetMod - currentMod) % 360 + 360) % 360;
      var total = delta + 360 * turns;
      var from = currentRotation;
      var start = performance.now();
      var lastSector = null;
      var startSector = sectorAt(from);

      if (window.CTSound) window.CTSound.whoosh(duration / 1000);

      var done = false;
      function finish() {
        if (done) return;
        done = true;
        clearTimeout(watchdog);
        setRotation(from + total);
        spinning = false;
        if (stage) stage.classList.add('is-idle');
        resolve(true);
      }
      // se la scheda va in background o i frame si bloccano, l'animazione si conclude comunque
      var watchdog = setTimeout(finish, duration + 600);

      function frame(now) {
        if (done) return;
        var t = Math.min(1, (now - start) / duration);
        // partenza rapida, frenata lunga e morbida
        var eased = 1 - Math.pow(1 - t, 4.4);
        var deg = from + total * eased;
        setRotation(deg);

        var sector = sectorAt(deg);
        if (sector !== lastSector) {
          lastSector = sector;
          if (window.CTSound) window.CTSound.tick(1 + (1 - t) * 1.6);
        }
        if (t < 1) {
          requestAnimationFrame(frame);
        } else {
          finish();
        }
      }
      requestAnimationFrame(frame);
    });
  }

  function sectorAt(rotation) {
    var anglePer = 360 / SEGMENTS;
    var idx = Math.round(((-rotation / anglePer) % SEGMENTS + SEGMENTS) % SEGMENTS) % SEGMENTS;
    return idx;
  }

  /* ---------------- neve ---------------- */
  var snowStarted = false;
  function startSnow() {
    if (snowStarted) return;
    var canvas = document.getElementById('snow');
    if (!canvas) return;
    var ctx = canvas.getContext('2d');
    var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) return;
    snowStarted = true;
    var flakes = [];
    var w, h, dpr;

    function resize() {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = window.innerWidth; h = window.innerHeight;
      canvas.width = Math.floor(w * dpr); canvas.height = Math.floor(h * dpr);
      canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var count = w < 600 ? 38 : 64;
      flakes = [];
      for (var i = 0; i < count; i++) {
        flakes.push({
          x: Math.random() * w, y: Math.random() * h,
          r: 0.9 + Math.random() * 2.4,
          vy: 0.25 + Math.random() * 0.9,
          vx: -0.25 + Math.random() * 0.5,
          o: 0.25 + Math.random() * 0.55,
          ph: Math.random() * Math.PI * 2
        });
      }
    }
    resize();
    window.addEventListener('resize', resize, { passive: true });

    var last = 0;
    function loop(now) {
      if (now - last < 42) { requestAnimationFrame(loop); return; }
      last = now;
      ctx.clearRect(0, 0, w, h);
      for (var i = 0; i < flakes.length; i++) {
        var f = flakes[i];
        f.y += f.vy; f.ph += 0.01;
        f.x += f.vx + Math.sin(f.ph) * 0.6;
        if (f.y > h + 5) { f.y = -6; f.x = Math.random() * w; }
        if (f.x < -6) f.x = w + 6; else if (f.x > w + 6) f.x = -6;
        ctx.beginPath();
        ctx.fillStyle = 'rgba(233,243,255,' + f.o + ')';
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
      requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);
  }

  /* ---------------- coriandoli ---------------- */
  function celebrate(superPrize) {
    var canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2';
    document.body.appendChild(canvas);
    var ctx = canvas.getContext('2d');
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var w = window.innerWidth, h = window.innerHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    var colors = superPrize
      ? ['#ffe9b0', '#e9c37c', '#c62d47', '#70a7ff', '#ffffff']
      : ['#e9c37c', '#70a7ff', '#c62d47', '#ffffff'];
    var n = superPrize ? 190 : 110;
    var parts = [];
    for (var i = 0; i < n; i++) {
      parts.push({
        x: w / 2 + (Math.random() - 0.5) * w * 0.55,
        y: h * (superPrize ? 0.38 : 0.45) + (Math.random() - 0.5) * 60,
        vx: (Math.random() - 0.5) * (superPrize ? 14 : 11),
        vy: -6 - Math.random() * (superPrize ? 14 : 10),
        g: 0.24 + Math.random() * 0.16,
        size: 4 + Math.random() * (superPrize ? 9 : 6),
        rot: Math.random() * 360,
        vr: (Math.random() - 0.5) * 12,
        color: colors[Math.floor(Math.random() * colors.length)],
        life: 0
      });
    }

    var t0 = performance.now();
    function frame(now) {
      var elapsed = now - t0;
      ctx.clearRect(0, 0, w, h);
      for (var i = 0; i < parts.length; i++) {
        var p = parts[i];
        p.vy += p.g;
        p.vx *= 0.985;
        p.x += p.vx; p.y += p.vy; p.rot += p.vr;
        var alpha = Math.max(0, 1 - elapsed / (superPrize ? 3400 : 2400));
        if (alpha <= 0) continue;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot * Math.PI / 180);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
        ctx.restore();
      }
      if (elapsed < (superPrize ? 3400 : 2400)) requestAnimationFrame(frame);
      else canvas.remove();
    }
    requestAnimationFrame(frame);
  }

  window.CTWheel = {
    mount: mount,
    spinTo: spinTo,
    setRotation: setRotation,
    startSnow: startSnow,
    celebrate: celebrate,
    get spinning() { return spinning; }
  };
})();

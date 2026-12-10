/* Tessera socio CORE TECH — disegnata nel browser, 1011x638 px (85.6x54 mm @300dpi) */
(function (global) {
  'use strict';
  var C128 = ['11011001100','11001101100','11001100110','10010011000','10010001100','10001001100','10011001000','10011000100','10001100100','11001001000','11001000100','11000100100','10110011100','10011011100','10011001110','10111001100','10011101100','10011100110','11001110010','11001011100','11001001110','11011100100','11001110100','11101101110','11101001100','11100101100','11100100110','11101100100','11100110100','11100110010','11011011000','11011000110','11000110110','10100011000','10001011000','10001000110','10110001000','10001101000','10001100010','11010001000','11000101000','11000100010','10110111000','10110001110','10001101110','10111011000','10111000110','10001110110','11101110110','11010001110','11000101110','11011101000','11011100010','11011101110','11101011000','11101000110','11100010110','11101101000','11101100010','11100011010','11101111010','11001000010','11110001010','10100110000','10100001100','10010110000','10010000110','10000101100','10000100110','10110010000','10110000100','10011010000','10011000010','10000110100','10000110010','11000010010','11001010000','11110111010','11000010100','10001111010','10100111100','10010111100','10010011110','10111100100','10011110100','10011110010','11110100100','11110010100','11110010010','11011011110','11011110110','11110110110','10101111000','10100011110','10001011110','10111101000','10111100010','11110101000','11110100010','10111011110','10111101110','11101011110','11110101110','11010000100','11010010000','11010011100','11000111010'];
  var STOPBITS = C128[106] + '11';

  function code128Modules(text) {
    var vals = [104], i, sum = 0, bits = '';
    for (i = 0; i < text.length; i++) vals.push(text.charCodeAt(i) - 32);
    for (i = 1; i < vals.length; i++) sum += i * vals[i];
    vals.push((104 + sum) % 103);
    for (i = 0; i < vals.length; i++) bits += C128[vals[i]];
    return bits + STOPBITS;
  }

  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) { ctx.roundRect(x, y, w, h, r); return; }
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  function tracked(ctx, x, y, text, spacing) {
    for (var i = 0; i < text.length; i++) {
      ctx.fillText(text[i], x, y);
      x += ctx.measureText(text[i]).width + spacing;
    }
    return x;
  }

  function logo(ctx, x, y, s) {
    ctx.save();
    ctx.translate(x + s / 2, y + s / 2);
    ctx.rotate(-8 * Math.PI / 180);
    ctx.fillStyle = '#1b2836';
    rr(ctx, -s / 2, -s / 2, s, s, s * 0.28); ctx.fill();
    ctx.fillStyle = '#7fb2ff';
    ctx.font = '700 ' + Math.round(s * 0.56) + 'px "Segoe UI","DM Sans",sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('C', 0, s * 0.02);
    ctx.restore();
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  }

  function qr(ctx, url, x, y, size) {
    var q = global.qrcode(0, 'M');
    q.addData(url); q.make();
    var n = q.getModuleCount(), m = size / n, i, j;
    ctx.fillStyle = '#fff'; ctx.fillRect(x, y, size, size);
    ctx.fillStyle = '#000';
    for (i = 0; i < n; i++) for (j = 0; j < n; j++) {
      if (q.isDark(i, j)) ctx.fillRect(Math.floor(x + j * m), Math.floor(y + i * m), Math.ceil(m), Math.ceil(m));
    }
  }

  function barcode(ctx, text, x, y, w, h) {
    var bits = code128Modules(text), mw = w / bits.length, i;
    ctx.fillStyle = '#fff'; ctx.fillRect(x - 8, y - 6, w + 16, h + 12);
    ctx.fillStyle = '#0b0f14';
    for (i = 0; i < bits.length; i++) {
      if (bits[i] === '1') ctx.fillRect(Math.round(x + i * mw), y, Math.ceil(mw), h);
    }
  }

  function front(cv, m) {
    var W = 1011, H = 638, ctx = cv.getContext('2d');
    cv.width = W; cv.height = H;
    ctx.fillStyle = '#0c1016'; ctx.fillRect(0, 0, W, H);
    var g = ctx.createRadialGradient(W - 120, -60, 20, W - 120, -60, 460);
    g.addColorStop(0, 'rgba(58,106,176,.42)'); g.addColorStop(1, 'rgba(58,106,176,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

    ctx.textBaseline = 'top'; ctx.textAlign = 'left';
    logo(ctx, 56, 52, 46);
    ctx.font = '700 30px "Segoe UI","DM Sans",sans-serif';
    ctx.fillStyle = '#fff'; ctx.fillText('CORE', 114, 58);
    ctx.fillStyle = '#96a5b9'; ctx.fillText('TECH', 114 + ctx.measureText('CORE').width + 6, 58);

    ctx.font = '700 15px "Segoe UI",sans-serif'; ctx.fillStyle = '#7a91ac';
    tracked(ctx, 58, 128, 'TESSERA SOCIO', 4.2);

    var nm = (m.name || 'Socio').trim();
    nm = nm.charAt(0).toUpperCase() + nm.slice(1);
    if (nm.length > 18) nm = nm.slice(0, 17) + '…';
    ctx.font = '700 66px "Segoe UI","DM Sans",sans-serif'; ctx.fillStyle = '#fff';
    ctx.fillText(nm, 54, 158);

    ctx.font = '400 20px "Segoe UI",sans-serif'; ctx.fillStyle = '#8fa2b8';
    ctx.fillText('Punti, saldo e storico interventi online', 58, 250);
    ctx.font = '600 20px "Segoe UI",sans-serif'; ctx.fillStyle = '#5b9dff';
    ctx.fillText('coretechbrescia.it/area-cliente', 58, 282);

    ctx.fillStyle = '#fff'; rr(ctx, 56, 396, 650, 174, 16); ctx.fill();
    barcode(ctx, m.memberNo, 56 + (650 - 560) / 2, 412, 560, 80);
    ctx.textAlign = 'center'; ctx.fillStyle = '#181e26';
    ctx.font = '700 25px "Segoe UI",sans-serif';
    ctx.fillText(m.memberNo, 56 + 325, 502);
    ctx.font = '400 12px "Segoe UI",sans-serif'; ctx.fillStyle = '#969ea8';
    ctx.fillText('Tessera socio', 56 + 325, 540);
    ctx.textAlign = 'left';

    ctx.fillStyle = '#fff'; rr(ctx, 729, 396, 226, 226, 16); ctx.fill();
    qr(ctx, 'https://coretechbrescia.it/area-cliente/', 742, 409, 200);

    ctx.font = '600 15px "Segoe UI",sans-serif'; ctx.fillStyle = '#7889a0';
    ctx.fillText('327 273 4276 · Via Luigi Apollonio 15, Brescia', 58, 592);
  }

  function back(cv, m) {
    var W = 1011, H = 638, ctx = cv.getContext('2d');
    cv.width = W; cv.height = H;
    ctx.fillStyle = '#f7f7f4'; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#dcddd6'; ctx.lineWidth = 2;
    rr(ctx, 10, 10, W - 20, H - 20, 22); ctx.stroke();

    ctx.textBaseline = 'top'; ctx.textAlign = 'left';
    logo(ctx, 48, 44, 36);
    ctx.font = '700 22px "Segoe UI",sans-serif'; ctx.fillStyle = '#14181e';
    ctx.fillText('CORE TECH', 94, 48);
    ctx.font = '400 12px "Segoe UI",sans-serif'; ctx.fillStyle = '#787c76';
    ctx.fillText('Assistenza smartphone e computer · Brescia', 94, 74);

    ctx.font = '700 26px "Segoe UI",sans-serif'; ctx.fillStyle = '#14181e';
    ctx.fillText('La tua area cliente', 50, 128);

    ctx.fillStyle = '#fff'; rr(ctx, 50, 178, 280, 280, 18); ctx.fill();
    qr(ctx, 'https://coretechbrescia.it/area-cliente/#c=' + m.code, 64, 192, 252);

    ctx.font = '600 13px "Segoe UI",sans-serif'; ctx.fillStyle = '#787c76';
    ctx.fillText('Inquadra con il telefono', 50, 474);

    var x = 372;
    ctx.font = '700 12px "Segoe UI",sans-serif'; ctx.fillStyle = '#969992';
    tracked(ctx, x, 182, 'CODICE SOCIO', 1.6);
    ctx.font = '700 38px "Segoe UI",sans-serif'; ctx.fillStyle = '#14181e';
    ctx.fillText(m.code, x - 2, 202);
    ctx.font = '400 15px "Segoe UI",sans-serif'; ctx.fillStyle = '#5a5e58';
    ctx.fillText("Serve per entrare nell'area cliente.", x, 252);
    ctx.fillText('Non è stampato sulle ricevute: tienilo per te.', x, 274);

    ctx.strokeStyle = '#e0e1da'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, 312); ctx.lineTo(W - 50, 312); ctx.stroke();

    ctx.font = '700 12px "Segoe UI",sans-serif'; ctx.fillStyle = '#969992';
    ctx.fillText('IN NEGOZIO', x, 330);
    ctx.font = '400 15px "Segoe UI",sans-serif'; ctx.fillStyle = '#5a5e58';
    ctx.fillText('Consegna questa tessera in cassa:', x, 350);
    ctx.fillText('il codice a barre sul fronte ci dice', x, 372);
    ctx.fillText('subito chi sei, senza cercare il nome.', x, 394);

    ctx.font = '600 13px "Segoe UI",sans-serif'; ctx.fillStyle = '#6e726c';
    ctx.fillText('coretechbrescia.it', 50, 560);
    ctx.font = '400 12px "Segoe UI",sans-serif'; ctx.fillStyle = '#8c8f89';
    ctx.fillText('P.IVA 01939010334 · Via Luigi Apollonio 15, 25128 Brescia', 50, 582);
    ctx.font = '600 13px "Segoe UI",sans-serif'; ctx.fillStyle = '#6e726c';
    ctx.fillText('327 273 4276', W - 50 - ctx.measureText('327 273 4276').width, 560);
  }

  global.drawTessera = function (frontCv, backCv, m) { front(frontCv, m); back(backCv, m); };
})(window);
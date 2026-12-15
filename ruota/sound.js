/* ============================================================
   Audio sintetizzato (WebAudio): nessun file da scaricare.
   Suoni: tick della ruota, sibilo di rotazione, premio, super premio.
   ============================================================ */
(function () {
  'use strict';

  var ctx = null;
  var master = null;
  var enabled = false;
  var noiseBuffer = null;

  function ensure() {
    if (ctx) return ctx;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.0;
    master.connect(ctx.destination);
    return ctx;
  }

  function noise() {
    if (!ctx) return null;
    if (!noiseBuffer) {
      var len = Math.floor(ctx.sampleRate * 1.2);
      noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
      var data = noiseBuffer.getChannelData(0);
      for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    var src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    return src;
  }

  function tone(freq, when, dur, type, gain) {
    if (!ctx) return;
    var osc = ctx.createOscillator();
    var g = ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, ctx.currentTime + when);
    g.gain.exponentialRampToValueAtTime(gain || 0.5, ctx.currentTime + when + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + when + dur);
    osc.connect(g);
    g.connect(master);
    osc.start(ctx.currentTime + when);
    osc.stop(ctx.currentTime + when + dur + 0.02);
  }

  var api = {
    get enabled() { return enabled; },

    setEnabled: function (on) {
      enabled = !!on;
      if (enabled) {
        ensure();
        if (ctx && ctx.state === 'suspended') ctx.resume();
        if (master) {
          master.gain.cancelScheduledValues(ctx.currentTime);
          master.gain.setTargetAtTime(0.85, ctx.currentTime, 0.15);
        }
      } else if (master && ctx) {
        master.gain.setTargetAtTime(0.0, ctx.currentTime, 0.1);
      }
      return enabled;
    },

    tick: function (speed) {
      if (!enabled || !ctx) return;
      var g = (speed || 1) > 1.4 ? 0.16 : 0.22;
      tone(660 + Math.random() * 90, 0, 0.045, 'square', g * 0.5);
    },

    whoosh: function (duration) {
      if (!enabled || !ctx) return;
      var src = noise();
      if (!src) return;
      var lp = ctx.createBiquadFilter();
      lp.type = 'bandpass';
      lp.frequency.value = 520;
      lp.Q.value = 0.7;
      var g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.22, ctx.currentTime + 0.4);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + (duration || 6));
      src.connect(lp); lp.connect(g); g.connect(master);
      src.start();
      src.stop(ctx.currentTime + (duration || 6));
    },

    win: function () {
      if (!enabled) return;
      ensure();
      var notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach(function (f, i) { tone(f, i * 0.11, 0.5, 'triangle', 0.5); });
      tone(1318.5, 0.55, 0.7, 'sine', 0.35);
      setTimeout(function () { tone(1568, 0, 0.8, 'sine', 0.22); }, 620);
    },

    superWin: function () {
      if (!enabled) return;
      ensure();
      // fanfara: accordi discendenti + scintillii
      var seq = [[392, 494, 587], [523, 659, 784], [659, 831, 988], [784, 988, 1175]];
      seq.forEach(function (chord, i) {
        chord.forEach(function (f) { tone(f, i * 0.32, 0.6, 'sawtooth', 0.12); tone(f, i * 0.32, 0.6, 'triangle', 0.3); });
      });
      for (var k = 0; k < 12; k++) {
        tone(1300 + Math.random() * 900, 1.4 + k * 0.09, 0.14, 'sine', 0.2);
      }
    },

    error: function () {
      if (!enabled) return;
      tone(220, 0, 0.18, 'sine', 0.25);
      tone(180, 0.16, 0.22, 'sine', 0.2);
    }
  };

  window.CTSound = api;
})();

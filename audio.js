/* Sound for the bench: starts the engine voice (voice.js), runs the engine channel through the
 * impulse response matched to the truck recordings (ir.js), mixes in the turbo and road channel.
 * Browsers only allow sound after a click, so nothing starts until BenchAudio.start() is called
 * from the Sound button. */
(function () {
  'use strict';
  const A = { on: false, mode: 'off', ctx: null, post: null, master: null, analyser: null, volume: 0.9, error: '',
    position: 'cabin', air: 0.5, conv: null, buffers: {}, eng: null, idle: null, tyres: null };
  const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  // Where you sit. Each position has its own impulse response and its own balance of the parts.
  // Engine bay and exhaust are matched to the microphone that was there. The cabin has no recording
  // behind it: it is the engine-bay sound through a bulkhead, with far less air rush, more wind and
  // tyre noise, and more of the transfer-box whine.
  //   rushBase and windBase are multiplied by the "Air rush and wind" slider (A.air): with the slider
  //   at 100 % the engine bay and exhaust carry as much air rush as the recordings do.
  const POSITIONS = {
    // levels at idle (I) and in a full-load pull (P), fitted band by band to each microphone;
    // steady is set from how deeply the clatter band pulses on that recording
    bay: { exhI: 0.1632, exhP: 2.7, knockI: 0.545, knockP: 1.7415, mechI: 0, mechP: 0, lowI: 0.049, lowP: 0.81,
      gTurbo: 1, gBpf: 1, steady: 0.5, rushBase: 1, windBase: 0.6, gGear: 1, hiss50: 0.6 },
    exhaust: { exhI: 0.1957, exhP: 2.0251, knockI: 0.3979, knockP: 0.7369, mechI: 0, mechP: 0, lowI: 0.1076, lowP: 1.1138,
      // Andrew found this position's hiss "terribly harsh" and out of reach of the sliders (2026-11-29):
      // it now follows the Air slider, and sits well below the recording at the slider's default
      gTurbo: 0.25, gBpf: 0, steady: 0.95, rushBase: 0.6, windBase: 0.45, gGear: 0.3, hiss50: 0.2 },
    cabin: { exhI: 0.26, exhP: 1.9, knockI: 0.8, knockP: 1.74, mechI: 0, mechP: 0, lowI: 0.06, lowP: 0.6,
      // turbo, air rush and wind set by ear by Andrew (his "about right": Turbo 40 %, Air rush and
      // wind 10 % on the first cabin version), folded in here so the sliders can sit at their defaults
      gTurbo: 0.12, gBpf: 0, steady: 0.5, rushBase: 0.1, windBase: 0.4, gGear: 3, hiss50: 1 },
  };
  // How loud the tyres are from each seat, and how much of their top end gets through (Hz).
  const TYRE_SEAT = { cabin: [0.5, 2600], bay: [0.7, 7000], exhaust: [1, 9500] };
  // What each kind of ground sounds like under a tyre: crunch (grit), hiss, and a low rumble or squelch.
  const TYRE_GROUND = {
    tarmac: [0, 0, 0], gravel: [1, 0.25, 0.5], dirt: [0.45, 0.3, 0.6], grass: [0.12, 0.35, 0.4],
    sand: [0.06, 0.9, 0.3], mud: [0.04, 0.2, 1], rock: [0.5, 0.15, 0.5],
  };
  /** The tyre sounds, built from noise: a screech for rubber sliding on tarmac, a crunch of many small
   *  bursts for grit, a hiss for sand and wet roads, a low rumble for soft ground, a splash for water.
   *  Nothing here is recorded or matched to a recording: the levels are set by measurement against the
   *  engine's own level so the tyres sit under it, and by ear they are untested. */
  function buildTyres(ctx, dest) {
    const sr = ctx.sampleRate, nb = ctx.createBuffer(1, sr * 2, sr), nd = nb.getChannelData(0);
    let seed = 20261129; const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    for (let i = 0; i < nd.length; i++) nd[i] = rnd() * 2 - 1;
    const cb = ctx.createBuffer(1, sr * 3, sr), cd = cb.getChannelData(0);
    for (let g = 0; g < 1600; g++) {                          // grit: 1600 bursts of 2 to 10 ms, a few of them big
      const len = Math.floor(sr * (0.002 + 0.008 * rnd())), at = Math.floor(rnd() * (cd.length - len - 1));
      const amp = Math.pow(rnd(), 3) * 0.9 + 0.05, k = 0.25 + 0.6 * rnd();
      let lp = 0;
      for (let i = 0; i < len; i++) { lp += k * ((rnd() * 2 - 1) - lp); cd[at + i] += amp * lp * Math.exp(-5 * i / len); }
    }
    const src = (buf) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(); return s; };
    const filt = (type, f, q) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; if (q) b.Q.value = q; return b; };
    const gain = (v) => { const g = ctx.createGain(); g.gain.value = v; return g; };
    const noise = src(nb), grit = src(cb), out = filt('lowpass', 9500), level = gain(1);
    out.connect(level); level.connect(dest);
    // screech: a rough tone and noise through two narrow bands, the way a sliding tyre sings
    const saw = ctx.createOscillator(); saw.type = 'sawtooth'; saw.frequency.value = 420; saw.start();
    const sawG = gain(0.05), bp1 = filt('bandpass', 840, 11), bp2 = filt('bandpass', 1760, 8), bp2G = gain(0.55), scr = gain(0);
    saw.connect(sawG); sawG.connect(bp1); sawG.connect(bp2); noise.connect(bp1); noise.connect(bp2);
    bp1.connect(scr); bp2.connect(bp2G); bp2G.connect(scr); scr.connect(out);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 8.5; lfo.start();      // axle tramp chops it into chirps
    const lfoG = gain(0); lfo.connect(lfoG); lfoG.connect(scr.gain);
    const hissF = filt('highpass', 2600), hiss = gain(0); noise.connect(hissF); hissF.connect(hiss); hiss.connect(out);
    const gritF = filt('highpass', 650), crunch = gain(0); grit.connect(gritF); gritF.connect(crunch); crunch.connect(out);
    const lowF = filt('lowpass', 210), low = gain(0); noise.connect(lowF); lowF.connect(low); low.connect(out);
    const splF = filt('bandpass', 1700, 0.6), splash = gain(0); noise.connect(splF); splF.connect(splash); splash.connect(out);
    return { out, level, saw, bp1, bp2, scr, lfoG, hiss, crunch, grit, low, splash, wob: 0 };
  }
  /** Sets the tyre sounds. p: {on, kmh, kind, wet, screech, scrub, roll, splash, hop} as the drive view
   *  gives them: screech, scrub and roll are shares of the truck's weight that slide on tarmac, churn
   *  loose ground, or roll over it. */
  function setTyres(T, p, t, seat) {
    const set = (prm, v, tc) => prm.setTargetAtTime(v, t, tc || 0.04);
    const on = p.on ? 1 : 0, g = TYRE_GROUND[p.kind] || TYRE_GROUND.tarmac, wet = p.wet ? 1 : 0, v = Math.min(1.4, (p.kmh || 0) / 90);
    const sc = Math.min(1.3, (p.screech || 0) * (wet ? 0.4 : 1)), hop = Math.min(1, p.hop || 0);
    const sLvl = on * 1.8 * Math.pow(sc, 0.7);
    T.wob += (Math.random() - 0.5) * 0.02 - T.wob * 0.1;      // the note wanders a little, as a real squeal does
    const f1 = (760 + 300 * Math.min(1, sc)) * (1 + T.wob);
    set(T.bp1.frequency, f1, 0.03); set(T.bp2.frequency, f1 * 2.1, 0.03); set(T.saw.frequency, f1 / 2, 0.03);
    set(T.scr.gain, sLvl * (1 - 0.45 * hop)); set(T.lfoG.gain, sLvl * 0.45 * hop);
    const scrub = Math.min(1.4, p.scrub || 0), roll = Math.min(1.3, p.roll || 0);
    set(T.crunch.gain, on * g[0] * (0.5 * roll + 0.75 * scrub), 0.06);
    set(T.grit.playbackRate, 0.75 + 0.5 * roll + 0.35 * scrub, 0.1);
    set(T.hiss.gain, on * (g[1] * (0.045 * roll + 0.1 * scrub) + wet * (0.035 * v + 0.12 * (p.screech || 0))), 0.06);
    set(T.low.gain, on * g[2] * (0.5 * roll + 0.7 * scrub), 0.08);
    set(T.splash.gain, on * 0.22 * Math.min(1.2, p.splash || 0), 0.05);
    set(T.out.frequency, seat[1], 0.1); set(T.level.gain, seat[0], 0.1);
  }

  function settings() {
    const p = POSITIONS[A.position], a = A.air;
    // the steady hiss: none with the slider at 0, the position's own default (hiss50) at 50 %,
    // and as loud as on the recording from 100 % up
    const hiss = a <= 0.5 ? p.hiss50 * a / 0.5 : Math.min(1, p.hiss50 + (1 - p.hiss50) * (a - 0.5) / 0.5);
    return Object.assign({}, p, { rush: p.rushBase * a, wind: p.windBase * a, hiss: hiss });
  }

  /** The Air slider's hiss setting also trims the top of the recorded idle (0 dB = as recorded). */
  function idleTone() {
    if (!A.idle) return;
    for (const pos in A.idle.shelf) {
      const p = POSITIONS[pos], a = A.air;
      const hiss = a <= 0.5 ? p.hiss50 * a / 0.5 : Math.min(1, p.hiss50 + (1 - p.hiss50) * (a - 0.5) / 0.5);
      A.idle.shelf[pos].gain.value = 20 * Math.log10(Math.max(0.18, hiss));    // at most 15 dB off the top
    }
  }

  function impulseBuffer(ctx, pos) {
    const all = window.DIESEL_IR, ir = all[pos];
    const bin = atob(ir.b64), n = bin.length >> 1;
    const buf = ctx.createBuffer(1, n, all.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) {
      let v = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8);
      if (v > 32767) v -= 65536;
      d[i] = (v / 32767) * ir.scale;
    }
    return buf;
  }

  async function build(ctx) {
    let node;
    try {
      // the same address as the script tag, so a stamped local copy is never a stale cached one
      const tag = document.querySelector('script[src^="voice.js"]');
      await ctx.audioWorklet.addModule(tag ? tag.getAttribute('src') : 'voice.js');
      node = new AudioWorkletNode(ctx, 'diesel-voice', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
      A.post = (p) => node.port.postMessage(p);
      A.mode = 'worklet';
    } catch (e) {
      // no worklet here (older browser or a locked-down frame): run the same voice on the main thread
      const voice = new window.DieselVoice(ctx.sampleRate);
      node = ctx.createScriptProcessor(1024, 0, 2);
      node.onaudioprocess = (ev) => voice.render(ev.outputBuffer.getChannelData(0), ev.outputBuffer.getChannelData(1), 1024);
      A.post = (p) => voice.set(p);
      A.mode = 'script';
    }
    const split = ctx.createChannelSplitter(2);
    const conv = ctx.createConvolver(); conv.normalize = false;
    Object.keys(POSITIONS).forEach((p) => { A.buffers[p] = impulseBuffer(ctx, p); });
    A.conv = conv; conv.buffer = A.buffers[A.position]; A.post(settings());
    const comp = ctx.createDynamicsCompressor();      // idle is 24 dB below a pull on the recordings: tame that for speakers
    comp.threshold.value = -28; comp.knee.value = 14; comp.ratio.value = 3; comp.attack.value = 0.012; comp.release.value = 0.3;
    A.master = ctx.createGain(); A.master.gain.value = 0;
    A.analyser = ctx.createAnalyser(); A.analyser.fftSize = 2048;
    node.connect(split);
    // the engine channel has its own gain so the model can make way for the recorded idle
    A.eng = ctx.createGain();
    split.connect(conv, 0); conv.connect(A.eng); A.eng.connect(comp);
    split.connect(comp, 1);
    // The truck's own idle (idle.js). At tick-over with the pedal up you hear the loop from the
    // microphone at your listening position; the model fades in as the revs or the load come up.
    const I = window.DIESEL_IDLE;
    if (I) {
      A.idle = { rpm: I.rpm, gain: {}, level: {}, shelf: {}, src: [] };
      ['bay', 'exhaust', 'cabin'].forEach((pos) => {
        const d = I[pos]; if (!d) return;
        const bin = atob(d.b64), n = bin.length >> 1, buf = ctx.createBuffer(1, n, I.sampleRate), ch = buf.getChannelData(0);
        for (let i = 0; i < n; i++) {
          let v = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8);
          if (v > 32767) v -= 65536;
          ch[i] = (v / 32767) * d.scale;
        }
        const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
        const shelf = ctx.createBiquadFilter(); shelf.type = 'highshelf'; shelf.frequency.value = 2500;
        const g = ctx.createGain(); g.gain.value = 0;
        src.connect(shelf); shelf.connect(g); g.connect(comp); src.start();
        A.idle.src.push(src); A.idle.gain[pos] = g; A.idle.level[pos] = d.gain; A.idle.shelf[pos] = shelf;
      });
      idleTone();
    }
    A.tyres = buildTyres(ctx, comp);
    comp.connect(A.master); A.master.connect(ctx.destination); A.master.connect(A.analyser);
  }
  A.buildTyres = buildTyres; A.setTyres = setTyres; A.TYRE_SEAT = TYRE_SEAT;    // also used by the offline level check
  /** The tyres on the ground (see setTyres). */
  A.surface = function (p) {
    if (A.on && A.tyres) setTyres(A.tyres, p, A.ctx.currentTime, TYRE_SEAT[A.position] || TYRE_SEAT.cabin);
  };

  A.start = async function () {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC || !window.DieselVoice || !window.DIESEL_IR) { A.error = 'This browser has no Web Audio.'; return false; }
    try {
      if (!A.ctx) { A.ctx = new AC({ latencyHint: 'interactive' }); await build(A.ctx); }
      await A.ctx.resume();
      A.master.gain.setTargetAtTime(A.volume, A.ctx.currentTime, 0.05);
      A.on = true; A.error = '';
      return true;
    } catch (e) { A.error = 'Sound could not start: ' + e.message; A.on = false; return false; }
  };
  A.stop = function () {
    if (!A.ctx) return;
    A.on = false;
    A.master.gain.setTargetAtTime(0, A.ctx.currentTime, 0.05);
    const ctx = A.ctx; setTimeout(() => { if (!A.on) ctx.suspend(); }, 400);
  };
  A.setPosition = function (pos) {
    if (!POSITIONS[pos]) return;
    A.position = pos;
    if (A.conv) { A.conv.buffer = A.buffers[pos]; A.post(settings()); }
  };
  /** Air rush and wind, 0..1.5 (1 = as much air rush as the engine-bay and exhaust recordings have). */
  A.setAir = function (v) { A.air = v; if (A.conv) A.post(settings()); idleTone(); };
  A.setVolume = function (v) { A.volume = v; if (A.on) A.master.gain.setTargetAtTime(v, A.ctx.currentTime, 0.05); };
  /** p: {rpm, load, turbo, air, kmh, vnt, turboMix, on} */
  A.set = function (p) {
    if (!(A.on && A.post)) return;
    A.post(p);
    if (A.idle && p.rpm !== undefined) {
      // how much of the engine sound is the recording: all of it at tick-over, none by 1300 rpm or half pedal
      const w = (1 - sstep(900, 1300, p.rpm)) * (1 - sstep(0.3, 0.7, p.load || 0)) * (p.on ? 1 : 0), t = A.ctx.currentTime;
      for (const pos in A.idle.gain) {
        A.idle.gain[pos].gain.setTargetAtTime(pos === A.position ? Math.sqrt(w) * A.idle.level[pos] : 0, t, 0.05);
      }
      A.eng.gain.setTargetAtTime(Math.sqrt(1 - w), t, 0.05);
      const rate = Math.min(1.7, Math.max(0.85, p.rpm / A.idle.rpm));    // the loop follows the idle speed
      A.idle.src.forEach((s) => s.playbackRate.setTargetAtTime(rate, t, 0.08));
      A.idleShare = w;
    }
  };
  /** Output level right now, 0..1 (used by the little meter and by tests). */
  A.level = function () {
    if (!A.on || !A.analyser) return 0;
    const d = new Float32Array(A.analyser.fftSize); A.analyser.getFloatTimeDomainData(d);
    let s = 0; for (let i = 0; i < d.length; i++) s += d[i] * d[i];
    return Math.sqrt(s / d.length);
  };
  window.BenchAudio = A;
})();

/* Diesel engine, exhaust and turbo voice for the bench: sample-by-sample synthesis.
 *
 * Method after Ange Yaghi's open-source Engine Simulator (MIT, github.com/ange-yaghi/engine-sim):
 * each cylinder contributes an exhaust pressure pulse with its own strength and timing, the pulse
 * train also modulates low-passed noise, and the result is convolved with an impulse response for
 * the tone. Added here for a diesel: a combustion knock burst at every firing, an exhaust pipe that
 * rings at its own tones, a silencer, and a turbo (shaft whine, blade-pass tone, air hiss).
 * The balance between the parts and the impulse responses are matched to Andrew's own recordings
 * of the truck (two DJI microphones, March 2026), including how steady or pulsing each band is.
 *
 * Output channel 0 is the engine source, meant to go through the impulse response.
 * Output channel 1 is the turbo, road and gear noise, which bypasses it.
 * The same file runs as an AudioWorklet module, as a plain script (fallback) and in Node (tests).
 */
(function (root) {
  'use strict';
  const TAU = Math.PI * 2;

  function DieselVoice(sampleRate) {
    this.sr = sampleRate;
    // targets set from the simulation; s holds the smoothed values actually used
    this.t = {
      rpm: 750, load: 0, turbo: 0, air: 0, kmh: 0, egt: 200, turboMix: 1, vnt: 1, on: 0,
      // Level of each part at idle (I) and in a full-load pull (P) for the listening position,
      // fitted to the recordings. steady = how much of the clatter band is a continuous hiss
      // instead of a burst at each firing.
      exhI: 0.05, exhP: 1.2, knockI: 0.25, knockP: 0.6, mechI: 0.01, mechP: 0.15, lowI: 0.03, lowP: 0.5,
      gTurbo: 1, gBpf: 1, steady: 0.4,
      // rush scales the steady air noise that grows with engine airflow (induction, turbo, gas flow);
      // wind scales the wind and tyre noise that grows with road speed; gGear the transfer-box whine
      rush: 1, wind: 0.4, gGear: 1,
      // hiss scales the steady part of the clatter band. Near the exhaust that band is almost all a
      // constant hiss (the microphone sat in the gas stream and the wind), which is harsh at full level
      hiss: 1,
      // exhaust system: pipe length (m), how strongly the pipe rings (0..0.9), silencer cut-off (Hz),
      // level, and how raspy the gas noise is
      pipeLen: 3.1, pipeR: 0.62, mufFc: 450, exhLvl: 1, rasp: 1,
    };
    this.s = { rpm: 750, load: 0, air: 0, kmh: 0, egt: 200, turboMix: 1, on: 0 };
    this.cyc = 0; this.fired = 0; this.nextAt = 0.02; this.wander = 0;
    // one cylinder is never quite like the next: this is what gives the half-order "lumpiness"
    this.cylGain = [1.0, 0.92, 1.06, 0.95];
    this.cylKnock = [1.0, 1.14, 0.9, 1.06];
    this.cylLag = [0, 0.002, -0.0015, 0.003];      // fraction of a cycle
    this.e1 = 0; this.e2 = 0; this.ePrev = 0; this.dc = 0; this.h1 = 0; this.h2 = 0; this.h3 = 0;
    this.pb = new Float32Array(8192); this.pw = 0; this.pLp = 0; this.m1 = 0; this.m2 = 0;
    this.kEnv = 0; this.km = 0; this.airLp = 0; this.rb1 = 0; this.rb2 = 0;
    this.tN = 0; this.ph1 = 0; this.ph6 = 0; this.fm = 0;
    this.bp1 = 0; this.bp2 = 0; this.hs1 = 0; this.hs2 = 0;   // band-pass and low-pass for the air hiss
    this.brown = 0; this.roadLp = 0; this.phG = 0; this.w1 = 0; this.w2 = 0;
    this.seed = 987654321;
  }
  DieselVoice.prototype.set = function (p) { for (const k in p) if (k in this.t) this.t[k] = +p[k]; };
  DieselVoice.prototype.rnd = function () {           // uniform -1..1, repeatable
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 2147483648 - 1;
  };

  /** Fills n samples of the two output channels. */
  DieselVoice.prototype.render = function (o0, o1, n) {
    const sr = this.sr, t = this.t, s = this.s;
    n = n || o0.length;
    const kSlow = 1 - Math.exp(-1 / (sr * 0.05)), kFast = 1 - Math.exp(-1 / (sr * 0.02));
    const kDc = 1 - Math.exp(-TAU * 12 / sr), kAir = 1 - Math.exp(-TAU * 2000 / sr);
    const kHp = 1 - Math.exp(-TAU * 62 / sr);        // the small microphones heard little below about 60 Hz
    const kRb = 1 - Math.exp(-TAU * 260 / sr), kRoad = 1 - Math.exp(-TAU * 300 / sr);
    const kW1 = 1 - Math.exp(-TAU * 2500 / sr), kW2 = 1 - Math.exp(-TAU * 300 / sr);
    const TK = 0.0018, kKnock = Math.exp(-1 / (sr * TK)), kKm = 1 - Math.exp(-1 / (sr * 0.25));
    const kHiss = 1 - Math.exp(-TAU * 8000 / sr), kWander = 1 - Math.exp(-TAU * 2.5 / sr);
    const kUp = 1 - Math.exp(-1 / (sr * 0.22)), kDown = 1 - Math.exp(-1 / (sr * 1.5));
    const kPipe = 1 - Math.exp(-TAU * 700 / sr), kMuf = 1 - Math.exp(-TAU * t.mufFc / sr);
    const pipeR = Math.min(0.9, Math.max(0, t.pipeR)), pipeNorm = Math.sqrt(1 - pipeR * pipeR) * t.exhLvl;
    const mask = this.pb.length - 1;
    for (let i = 0; i < n; i++) {
      s.rpm += (t.rpm - s.rpm) * kFast; s.load += (t.load - s.load) * kFast;
      s.air += (t.air - s.air) * kSlow; s.kmh += (t.kmh - s.kmh) * kSlow; s.egt += (t.egt - s.egt) * kSlow;
      s.turboMix += (t.turboMix - s.turboMix) * kSlow; s.on += (t.on - s.on) * kSlow;
      const rpm = s.rpm < 300 ? 300 : s.rpm, load = s.load < 0 ? 0 : s.load;
      const rn = rpm / 4000;
      // how hard the engine is working, 0 at idle and 1 in a full-load pull: every part's level
      // slides between its fitted idle and full-load values along this
      const x0 = Math.min(1.25, Math.max(0, 0.75 * (load - 0.07) / 0.93) + Math.max(0, 0.25 * (rn - 0.195) / 0.55));
      const x = x0 * (0.6 + 0.4 * x0);
      const aExh = t.exhI + (t.exhP - t.exhI) * x, aKnock = t.knockI + (t.knockP - t.knockI) * x;
      const aMech = t.mechI + (t.mechP - t.mechI) * x, aLow = t.lowI + (t.lowP - t.lowI) * x;
      // Most of what the clatter band gains under load is not combustion clatter but air rush
      // (induction, turbo, gas flow). Clatter itself grows only modestly; the rest is "rush",
      // a steady noise with its own level control.
      const aClat = Math.min(aKnock, t.knockI * (1 + 0.6 * x));
      const sMix = (1 - t.steady) * (1 - t.steady) + t.steady * t.steady;
      const aRush = Math.sqrt(Math.max(0, aKnock * aKnock - aClat * aClat) * sMix);

      // ---- crank and firing events (four per 720-degree cycle) ----
      // a real engine never holds its speed exactly: it hunts by a fraction of a percent
      this.wander += (this.rnd() - this.wander) * kWander;
      this.cyc += rpm * (1 + 1.5 * this.wander * (1.4 - rn)) / 120 / sr;
      let imp = 0;
      if (this.cyc >= this.nextAt) {
        const c = this.fired & 3;
        // each puff a little different from the last, more so under load; too much of this at
        // tick-over and the exhaust sounds rude
        imp = this.cylGain[c] * aExh * (1 + (0.12 + 0.28 * Math.min(1, load)) * this.rnd());
        this.kEnv += this.cylKnock[c] * aClat * (1 + 0.35 * this.rnd());
        this.fired++;
        const k = this.fired & 3;
        // random timing scatter, larger at idle where a diesel is least even
        this.nextAt = (this.fired >> 2) + k * 0.25 + this.cylLag[k] + 0.007 * (1 - 0.5 * rn) * this.rnd();
      }

      // ---- exhaust pulse: fast rise, slower decay, length tied to the firing interval ----
      const tau = Math.min(0.008, Math.max(0.001, 0.16 * 30 / rpm));
      const a = 1 - Math.exp(-1 / (sr * tau));
      this.e1 += imp - this.e1 * a;
      this.e2 += (this.e1 - this.e2) * a;
      const flow = this.e2;
      this.dc += (flow - this.dc) * kDc;
      const f = flow - this.dc;
      const dFlow = (flow - this.ePrev) / a; this.ePrev = flow;
      this.airLp += (this.rnd() - this.airLp) * kAir;
      // gas noise riding on each pulse: a lot under load, very little with the pedal up
      const airNoise = Math.min(0.9, (0.06 + 0.54 * Math.min(1, load)) * t.rasp);
      const exh = 0.9 * f * ((1 - airNoise) + airNoise * 3.2 * this.airLp) + 0.1 * dFlow;

      // ---- exhaust pipe: closed at the turbine and open at the tail, so it rings at odd
      //      quarter-wave tones. Hot gas carries sound faster, so the tones climb as it heats up ----
      const cGas = 20.05 * Math.sqrt(313 + 0.55 * s.egt);          // m/s, gas cooled along the pipe
      const back = Math.min(mask - 2, (2 * t.pipeLen / cGas) * sr); // round trip, in samples
      const rp = this.pw - back, i0 = Math.floor(rp), fr = rp - i0;
      const d0 = this.pb[i0 & mask], d1 = this.pb[(i0 + 1) & mask];
      this.pLp += (d0 + (d1 - d0) * fr - this.pLp) * kPipe;         // the pipe loses its upper tones
      const inPipe = exh - pipeR * this.pLp;
      this.pb[this.pw & mask] = inPipe; this.pw++;
      // ---- silencer: what leaves the tailpipe has lost its top end ----
      this.m1 += (inPipe - this.m1) * kMuf; this.m2 += (this.m1 - this.m2) * kMuf;
      const tail = this.m2 * pipeNorm;

      // ---- combustion clatter: a noise burst at each firing, plus the steadier hiss of gas and
      //      machinery in the same band (near the exhaust it is almost all steady) ----
      this.kEnv *= kKnock;
      this.km += (this.kEnv - this.km) * kKm;
      const even = Math.sqrt(30 / rpm / (2 * TK));                 // keeps the power equal either way
      const knock = (1 - t.steady) * this.kEnv * this.rnd() + t.steady * t.hiss * even * this.km * this.rnd()
        + this.rnd() * aRush / (2 * even) * t.rush;

      // ---- steady mechanical and induction noise, and the low rumble that sits between the
      //      harmonics on the recordings (fan, belts, gas flow) ----
      const mech = this.rnd() * aMech;
      this.rb1 += (this.rnd() - this.rb1) * kRb; this.rb2 += (this.rb1 - this.rb2) * kRb;
      const rumble = this.rb2 * aLow * (0.3 + 0.7 * t.rush);

      // two-stage high-pass, then the engine source leaves for the impulse response
      const raw = tail + knock + mech + rumble;
      this.h1 += (raw - this.h1) * kHp; const p1 = raw - this.h1;
      this.h2 += (p1 - this.h2) * kHp;
      o0[i] = (p1 - this.h2) * 0.42 * s.on;

      // ---- turbo: the rotor spins up quickly and coasts down slowly ----
      this.tN += (t.turbo - this.tN) * (t.turbo > this.tN ? kUp : kDown);
      const N = this.tN;
      this.fm += (this.rnd() - this.fm) * 0.002;
      const f1 = 2650 * N * (1 + 0.012 * this.fm);        // shaft speed: about 159 000 rpm at N = 1
      this.ph1 += TAU * f1 / sr; if (this.ph1 > TAU) this.ph1 -= TAU;
      let turbo = Math.sin(this.ph1) * N * N * N * (0.55 + 0.45 * load) * 0.06 * (0.6 + 0.4 * t.vnt);
      const f6 = 6 * f1;                                   // blade-pass tone: 15.5 to 16.6 kHz in the recordings
      if (f6 < 0.46 * sr) {
        this.ph6 += TAU * f6 / sr; if (this.ph6 > TAU) this.ph6 -= TAU;
        turbo += Math.sin(this.ph6) * N * N * N * N * 0.0015 * t.gBpf;
      }
      const fc = 1700 + 3600 * N, g = 2 * Math.sin(Math.PI * Math.min(fc, sr * 0.2) / sr);
      const hp = this.rnd() - this.bp2 - 1.1 * this.bp1;   // state-variable filter, band-pass output
      this.bp1 += g * hp; this.bp2 += g * this.bp1;
      this.hs1 += (this.bp1 - this.hs1) * kHiss; this.hs2 += (this.hs1 - this.hs2) * kHiss;
      turbo += this.hs2 * Math.pow(s.air, 1.5) * 0.11 * t.rush;

      // ---- wind and tyres: these follow road speed, not the engine. A low rumble plus a
      //      mid-band hiss, both growing with the square of speed ----
      this.brown += (this.rnd() - this.brown * 0.02) * 0.02;
      this.roadLp += (this.brown - this.roadLp) * kRoad;
      this.h3 += (this.roadLp - this.h3) * kHp;
      this.w1 += (this.rnd() - this.w1) * kW1; this.w2 += (this.w1 - this.w2) * kW2;
      const v = s.kmh / 100;
      const wind = ((this.roadLp - this.h3) * 0.9 + (this.w1 - this.w2) * 0.55) * v * v * t.wind;
      // ---- a trace of transfer-box whine ----
      this.phG += TAU * 11.4 * s.kmh / sr; if (this.phG > TAU) this.phG -= TAU;
      const whine = Math.sin(this.phG) * v * (0.3 + 0.7 * load) * 0.007 * t.gGear;

      o1[i] = (turbo * s.turboMix * t.gTurbo + wind + whine) * 0.42 * s.on;
    }
  };

  /** Turbo speed, 0..1.1, from the pressure ratio the compressor is making (1 at about 1.2 bar of boost). */
  DieselVoice.turboSpeed = function (pressureRatio, rpm) {
    const head = Math.max(0, Math.pow(pressureRatio, 0.286) - 1) / 0.253;
    return Math.min(1.12, Math.sqrt(head) * (0.94 + 0.06 * rpm / 4000));
  };

  root.DieselVoice = DieselVoice;
  if (typeof module !== 'undefined' && module.exports) module.exports = DieselVoice;

  // inside an AudioWorklet this file registers itself as a processor
  if (typeof registerProcessor === 'function' && typeof AudioWorkletProcessor !== 'undefined') {
    registerProcessor('diesel-voice', class extends AudioWorkletProcessor {
      constructor() {
        super();
        this.voice = new DieselVoice(sampleRate);
        this.port.onmessage = (e) => this.voice.set(e.data);
      }
      process(inputs, outputs) {
        const o = outputs[0];
        if (o && o[0]) this.voice.render(o[0], o[1] || new Float32Array(o[0].length), o[0].length);
        return true;
      }
    });
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);

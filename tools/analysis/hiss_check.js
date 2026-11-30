// How much steady high-band noise the exhaust position makes before and after the hiss control.
const V = require('../../voice.js');
const sr = 48000;
const base = { exhI: 0.1957, exhP: 2.0251, knockI: 0.3979, knockP: 0.7369, mechI: 0, mechP: 0, lowI: 0.1076, lowP: 1.1138,
  gTurbo: 0.25, gBpf: 0, steady: 0.95, gGear: 0.3, pipeR: 0.62, mufFc: 450, exhLvl: 1, rasp: 1, vnt: 1, turboMix: 1, on: 1 };
const cases = {
  'idle': { rpm: 740, load: 0.08, air: 0.05, turbo: 0.1, kmh: 0, egt: 180 },
  'cruise 100 km/h': { rpm: 2650, load: 0.4, air: 0.45, turbo: 0.7, kmh: 100, egt: 420 },
  'full-load pull': { rpm: 3000, load: 1.0, air: 1.0, turbo: 1.05, kmh: 80, egt: 600 },
};
const sets = {
  'before (slider 50 %)': { hiss: 1, rush: 1 * 0.5, wind: 0.8 * 0.5 },
  'after  (slider 50 %)': { hiss: 0.2, rush: 0.6 * 0.5, wind: 0.45 * 0.5 },
  'after  (slider 0 %)': { hiss: 0, rush: 0, wind: 0 },
  'after  (slider 100 %)': { hiss: 1, rush: 0.6, wind: 0.45 },
};
const db = (x) => (20 * Math.log10(x + 1e-12)).toFixed(1);
for (const c in cases) {
  console.log('--', c);
  for (const k in sets) {
    const v = new V(sr); v.set(Object.assign({}, base, cases[c], sets[k]));
    const n = sr * 3, a = new Float32Array(n), b = new Float32Array(n);
    v.render(a, b, n);
    // split the engine channel at about 1.5 kHz with a one-pole filter; skip the first second
    let lp = 0, hi = 0, lo = 0, side = 0, m = 0; const kf = 1 - Math.exp(-2 * Math.PI * 1500 / sr);
    for (let i = 0; i < n; i++) { lp += (a[i] - lp) * kf; if (i > sr) { hi += (a[i] - lp) ** 2; lo += lp * lp; side += b[i] * b[i]; m++; } }
    console.log('  ' + k.padEnd(24), 'engine below 1.5 kHz', db(Math.sqrt(lo / m)), 'dB   above', db(Math.sqrt(hi / m)), 'dB   turbo+wind channel', db(Math.sqrt(side / m)), 'dB');
  }
}

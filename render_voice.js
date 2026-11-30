// Renders the engine voice offline so it can be checked against the real recordings.
// Run: node render_voice.js <outdir> [prefix] [json settings]
//   -> <prefix>idle.f32, <prefix>mid.f32, <prefix>pull.f32 (two interleaved float channels, 48 kHz)
// Settings are any of the voice's balance and exhaust values, e.g.
//   {"gExh":1,"gKnock":1,"gMech":1,"gLow":1,"gTurbo":1,"gBpf":1,"steady":0.4,"pipeR":0.62,"mufFc":450}
const fs = require('fs');
const path = require('path');
const DieselVoice = require('./voice.js');

const out = process.argv[2] || '.';
const prefix = process.argv[3] || '';
const gains = process.argv[4] ? JSON.parse(process.argv[4]) : {};
const sr = 48000;

function render(name, seconds, at) {
  const v = new DieselVoice(sr);
  const n = Math.round(seconds * sr), block = 128;
  const a = new Float32Array(block), b = new Float32Array(block), all = new Float32Array(n * 2);
  v.set(Object.assign({ on: 1, turboMix: 1, vnt: 1 }, gains, at(0)));
  v.s.rpm = v.t.rpm; v.s.load = v.t.load; v.s.egt = v.t.egt; v.s.on = 1;
  for (let i = 0; i < n; i += block) {
    v.set(at(i / sr));
    v.render(a, b, block);
    for (let k = 0; k < block && i + k < n; k++) { all[2 * (i + k)] = a[k]; all[2 * (i + k) + 1] = b[k]; }
  }
  fs.writeFileSync(path.join(out, prefix + name + '.f32'), Buffer.from(all.buffer));
}

// idle: 780 rpm, no load, no boost
render('idle', 9, () => ({ rpm: 780, load: 0.07, turbo: 0.05, air: 0.06, kmh: 0, egt: 150 }));
// steady light load at about 1450 rpm, like 107-114 s of the recording
render('mid', 7, () => ({ rpm: 1450, load: 0.16, turbo: 0.15, air: 0.12, kmh: 0, egt: 250 }));
// pull through three gears at full load, like 145-159 s of the recording: 2400 -> 3600 rpm sawtooth
render('pull', 14, (t) => {
  const g = t % 4.7, rpm = 2400 + (1200 * g) / 4.7;
  const boost = Math.min(1.25, 0.8 + 0.25 * g);
  return { rpm, load: 1, turbo: DieselVoice.turboSpeed(1 + boost, rpm), air: (rpm / 4000) * (1 + boost) / 2.2, kmh: 40 + 12 * t / 4.7, egt: 600 };
});

// Renders the engine model's idle (engine channel, before the impulse response) for each listening
// position, as recorded (hiss at 1), so the recorded loops can be played at the same level.
const fs = require('fs');
const V = require('../../voice.js');
const sr = 48000;
const POS = {
  bay: { exhI: 0.1632, exhP: 2.7, knockI: 0.545, knockP: 1.7415, mechI: 0, mechP: 0, lowI: 0.049, lowP: 0.81, steady: 0.5 },
  exhaust: { exhI: 0.1957, exhP: 2.0251, knockI: 0.3979, knockP: 0.7369, mechI: 0, mechP: 0, lowI: 0.1076, lowP: 1.1138, steady: 0.95 },
  cabin: { exhI: 0.26, exhP: 1.9, knockI: 0.8, knockP: 1.74, mechI: 0, mechP: 0, lowI: 0.06, lowP: 0.6, steady: 0.5 },
};
for (const k in POS) {
  const v = new V(sr);
  v.set(Object.assign({ rpm: 760, load: 0.1, air: 0.05, turbo: 0.08, kmh: 0, egt: 180, on: 1, hiss: 1, rush: 1, wind: 0,
    pipeR: 0.62, mufFc: 450, exhLvl: 1, rasp: 1, turboMix: 1, vnt: 1 }, POS[k]));
  const n = sr * 6, a = new Float32Array(n), b = new Float32Array(n);
  v.render(a, b, n);
  fs.writeFileSync(__dirname + '/idle_synth_' + k + '.f32', Buffer.from(a.buffer));
}
console.log('rendered');

// Checks the model against published 300Tdi figures and prints each scenario's outcome.
// Run: node validate.js
const S = require('./sim.js');
const f = (x, d = 1) => x.toFixed(d).padStart(7);

const preset = process.argv[2] || 'tuned';
const turbo = process.argv[3] || 't25';      // the factory figures belong to the stock T25
const exhaust = process.argv[4] || 'stock';  // and to the factory exhaust
const w = new S.World(); w.setMechPreset(preset); w.setTurbo(turbo); w.cfg.engine.exhaust = exhaust;
console.log('mechanical preset:', preset, ' turbo:', turbo, ' exhaust:', exhaust);
// The factory pump against Bosch's test-specification sheet for 0 460 414 098 (sheet "Rover",
// edition 02.94). The sheet gives pump speeds and hPa on the compensator; engine speed is twice the
// pump's. Quantities are what a test bench collects, mm3 per stroke, at full lever.
{
  const m = Object.assign({}, S.MECH_PRESETS.stock);
  const sheet = [[1000, 0, 36, 37], [1600, 0.30, 51, 52], [1800, 1.0, 61.6, 66.6], [2800, 1.0, 66.5, 67.5],
    [4000, 1.0, 64, 68], [4200, 1.0, 55, 59], [4800, 1.0, 7, 17], [5200, 1.0, 0, 3]];
  console.log('\n== Factory pump on the bench, against Bosch\'s sheet ==');
  console.log('    rpm   boost   model   sheet');
  let bad = 0;
  for (const [rpm, bar, lo, hi] of sheet) {
    const q = S.benchDelivery(m, rpm, bar), ok = q >= lo && q <= hi;
    if (!ok) bad++;
    console.log(f(rpm, 0), f(bar, 2), f(q), `   ${lo} to ${hi}`, ok ? '' : '  OUTSIDE');
  }
  console.log(`pin travel ${S.hwStroke(m).toFixed(1)} mm (sheet: 7.0), ${bad ? bad + ' point(s) outside the sheet' : 'every point inside the sheet'}`);
}

const rpms = [1000, 1200, 1400, 1600, 1800, 2000, 2400, 2800, 3200, 3600, 4000, 4300];
for (const kind of ['mech', 'digi']) {
  console.log(`\n== Full-load dyno sweep: ${kind} ==`);
  console.log('    rpm  torque   power   boost     mm3  lambda     EGT   smoke%   bsfc  inj at  half burned  cyl bar');
  for (const r of S.dynoSweep(w, kind, rpms)) {
    console.log(f(r.rpm, 0), f(r.torque), f(r.powerKw), f(r.boost, 2), f(r.q), f(r.lambda, 2), f(r.egt, 0), f(r.opacity), f(r.bsfc, 0), f(r.soi), '     ', f(r.ca50), ' ', f(r.pmax, 0));
  }
}

// idle check
{
  const w2 = new S.World(); w2.setTurbo(turbo); w2.cfg.engine.exhaust = exhaust; const r = w2.rigs.mech; r.reset(0, 0);
  let o; for (let i = 0; i < 4000; i++) o = r.step(0, 0.005);
  console.log(`\nIdle: ${o.rpm.toFixed(0)} rpm, ${o.q.toFixed(1)} mm3, EGT ${o.egt.toFixed(0)} C, lambda ${o.lambda.toFixed(1)}`);
}

// 0-100 km/h through the gears, shifting at 4000 rpm with a 0.6 s lift
for (const kind of ['mech', 'digi']) {
  const w3 = new S.World(); w3.setMechPreset(preset); w3.setTurbo(turbo); w3.cfg.engine.exhaust = exhaust; const r = w3.rigs[kind]; r.reset(1, 0.5);
  let t = 0, shiftT = 0, t100 = null, vmax = 0;
  while (t < 200) {
    let pedal = 1;
    if (shiftT > 0) { pedal = 0; shiftT -= 0.005; }
    else if (r.rpm > 4000 && r.gear < 5) { r.gear++; r.rpm = r.rpmFromSpeed(); shiftT = 0.6; }
    r.step(pedal, 0.005); t += 0.005;
    if (t100 === null && r.v * 3.6 >= 100) t100 = t;
    vmax = Math.max(vmax, r.v * 3.6);
  }
  console.log(`${kind}: 0-100 km/h ${t100 ? t100.toFixed(1) : 'n/a'} s, top speed ${vmax.toFixed(0)} km/h`);
}

// scenarios
for (const name of Object.keys(S.SCENARIOS)) {
  if (name === 'free') continue;
  const ws = new S.World(); ws.setMechPreset(preset); ws.setTurbo(turbo); ws.cfg.engine.exhaust = exhaust; ws.load(name);
  const peak = { mech: { op: 0, egt: 0, boost: 0, tq: 0 }, digi: { op: 0, egt: 0, boost: 0, tq: 0 } };
  const t90 = { mech: null, digi: null };
  while (!ws.done) {
    ws.step();
    for (const k of ['mech', 'digi']) {
      const o = ws.rigs[k].out, p = peak[k];
      p.op = Math.max(p.op, o.opacity); p.egt = Math.max(p.egt, o.egt);
      p.boost = Math.max(p.boost, o.boost); p.tq = Math.max(p.tq, o.torque);
      if (t90[k] === null && o.boost >= 0.9 * ws.cfg.engine.boostLimit) t90[k] = ws.t;
    }
  }
  console.log(`\n-- ${S.SCENARIOS[name].label} --`);
  for (const k of ['mech', 'digi']) {
    const r = ws.rigs[k], p = peak[k];
    console.log(`${k}: end ${r.out.speedKmh.toFixed(1)} km/h ${r.out.rpm.toFixed(0)} rpm, dist ${r.dist.toFixed(0)} m, peak smoke ${p.op.toFixed(0)} %, smoke dose ${r.smokeDose.toFixed(0)}, peak EGT ${p.egt.toFixed(0)} C, peak boost ${p.boost.toFixed(2)}, peak torque ${p.tq.toFixed(0)}, 90% boost at ${t90[k] ? t90[k].toFixed(1) : '-'} s, fuel ${(r.fuelUsedMg / 835).toFixed(1)} mL, goal ${r.goalT ? r.goalT.toFixed(2) + ' s' : '-'}`);
  }
}

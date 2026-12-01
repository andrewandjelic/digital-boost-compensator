// What the bench's timing sketch says, in numbers. Run: node tools/analysis/timing_check.js [preset] [turbo]
//   preset: stock | tuned (default tuned)     turbo: t25 | vnt (default vnt)
// 1. the factory pump's timing through the speed range at full load
// 2. what moving the static timing does (torque, exhaust temperature, cylinder pressure)
// 3. what a nozzle with smaller or larger holes does
// 4. the digital head with timing under the controller, against the same head without
const S = require('../../sim.js');
const preset = process.argv[2] || 'tuned', turbo = process.argv[3] || 'vnt';
const f = (v, d = 1) => (v === undefined || isNaN(v) ? '      -' : v.toFixed(d).padStart(7));
const RPMS = [1000, 1400, 1800, 2400, 2800, 3200, 3600, 4000];

function world(mod) {
  const w = new S.World(); w.setMechPreset(preset); w.setTurbo(turbo);
  w.cfg.engine.exhaust = turbo === 't25' ? 'stock' : 'delete';
  if (mod) mod(w);
  return w;
}
const sweep = (mod, kind) => S.dynoSweep(world(mod), kind || 'mech', RPMS);

console.log(`preset ${preset}, turbo ${turbo}. Angles in crank degrees; "inj starts" is before TDC, "half burned" after.`);
console.log('\n== 1. Factory timing and nozzles, full load ==');
console.log('    rpm  torque     mm3  device  inj starts  lasts  half burned  cyl bar     EGT');
const base = sweep();
for (const r of base) {
  console.log(f(r.rpm, 0), f(r.torque), f(r.q), f(S.TIMING.devDeg * S.deviceTravel(r.rpm)), '   ', f(r.soi), f(r.injDeg), '     ', f(r.ca50), '  ', f(r.pmax, 0), f(r.egt, 0));
}

function compare(title, rows) {
  console.log(`\n== ${title} ==`);
  console.log('change against factory:  torque %   EGT C   cyl bar   smoke pts     at rpm ' + [1400, 2800, 4000].join(' / '));
  for (const [label, got] of rows) {
    const pick = (k, fn) => [1400, 2800, 4000].map((n) => { const i = RPMS.indexOf(n); return fn(got[i], base[i]); });
    const tq = pick('torque', (a, b) => (a.torque / b.torque - 1) * 100), eg = pick('egt', (a, b) => a.egt - b.egt);
    const pm = pick('pmax', (a, b) => a.pmax - b.pmax), sm = pick('opacity', (a, b) => a.opacity - b.opacity);
    const row = (v, d) => v.map((x) => (x >= 0 ? '+' : '') + x.toFixed(d)).join(' / ');
    console.log(label.padEnd(22), row(tq, 1).padEnd(22), row(eg, 0).padEnd(18), row(pm, 0).padEnd(18), row(sm, 1));
  }
}

compare('2. Static timing (plunger lift at TDC; 1.54 mm is Bosch\'s setting)',
  [-0.30, -0.20, -0.10, 0.10, 0.20, 0.30].map((d) => [
    `${(1.54 + d).toFixed(2)} mm (${d > 0 ? '+' : ''}${(d * S.TIMING.liftDeg).toFixed(1)} deg)`, sweep((w) => { w.cfg.engine.lift = 1.54 + d; })]));

compare('3. Nozzle hole area against the factory nozzle',
  [0.68, 0.85, 1.15, 1.30].map((a) => [`${(a * 100).toFixed(0)} %`, sweep((w) => { w.cfg.engine.nozFlow = a; })]));

console.log('\n== 4. Digital head: timing under the controller ==');
console.log('    rpm   torque: plain   +timing     EGT: plain  +timing    cyl bar: plain  +timing   advance used');
const plain = sweep(null, 'digi');
for (const [trim, lim] of [[4, 150], [8, 150], [8, 165]]) {
  console.log(`-- up to ${trim} deg earlier, cylinder pressure held to ${lim} bar --`);
  const got = S.dynoSweep(world((w) => { Object.assign(w.cfg.digi, { tOn: true, tTrim: trim, pLimit: lim }); }), 'digi', RPMS);
  got.forEach((g, i) => {
    const p = plain[i];
    console.log(f(g.rpm, 0), '       ', f(p.torque), f(g.torque), '     ', f(p.egt, 0), f(g.egt, 0), '        ', f(p.pmax, 0), f(g.pmax, 0), '     ', f(g.soi - p.soi));
  });
}

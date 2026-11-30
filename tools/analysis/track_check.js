const path = require('path');
const T = require('../../track.js');
const t0 = Date.now();
const tr = T.build();
console.log('build ms', Date.now() - t0, 'N', tr.N, 'ds', tr.ds.toFixed(3), 'L', tr.L.toFixed(0), 'grid', tr.gw, tr.gh, tr.gw * tr.gh);
console.log('summit', tr.summit.toFixed(1), 'closing grade %', tr.closingGrade.toFixed(2), 'marks', JSON.stringify(tr.marks));
let gmax = -9, gmin = 9, kmax = 0;
const prof = [];
for (let i = 0; i < tr.N; i++) {
  const j = (i + 1) % tr.N, g = (tr.E[j] - tr.E[i]) / tr.ds * 100;
  if (g > gmax) gmax = g; if (g < gmin) gmin = g;
  if (Math.abs(tr.K[i]) > kmax) kmax = Math.abs(tr.K[i]);
  prof.push(g);
}
console.log('grade max', gmax.toFixed(2), 'min', gmin.toFixed(2), 'min radius', (1 / kmax).toFixed(1));
const at = (s) => { const i = Math.round(s / tr.ds) % tr.N; return 'x ' + tr.X[i].toFixed(0) + ' z ' + tr.Z[i].toFixed(0) + ' E ' + tr.E[i].toFixed(1) + ' g ' + prof[i].toFixed(2) + ' hw ' + tr.HW[i].toFixed(1); };
for (const s of [0, 140, 1000, 4000, 4400, 5000, tr.marks.ramp, tr.marks.ramp + 800, tr.marks.ramp + 1690, tr.marks.pass, tr.marks.pass + 600, 12000, 14000, 15200]) console.log(s.toFixed(0).padStart(6), at(s));
// flat check on highway for the launch run
let fmax = 0; for (let s = 140; s < 140 + 2500; s += 8) fmax = Math.max(fmax, Math.abs(prof[Math.round(s / tr.ds)]));
console.log('highway 140..2640 max |grade| %', fmax.toFixed(3));
let rmin = 9, rmax = 0; for (let s = tr.marks.ramp + 60; s < tr.marks.ramp + 1640; s += 8) { const g = prof[Math.round(s / tr.ds)]; rmin = Math.min(rmin, g); rmax = Math.max(rmax, g); }
console.log('ramp grade range', rmin.toFixed(2), rmax.toFixed(2));
// terrain vs road: does the land ever stand above the road surface on the road itself?
let worst = -9, q = {};
for (let i = 0; i < tr.N; i++) {
  const psi = tr.PSI[i];
  for (const off of [-1, -0.5, 0, 0.5, 1]) {
    const x = tr.X[i] - Math.cos(psi) * off * tr.HW[i], z = tr.Z[i] + Math.sin(psi) * off * tr.HW[i];
    const over = tr.heightAt(x, z) - tr.E[i];
    if (over > worst) worst = over;
  }
}
console.log('land above road surface (max, m)', worst.toFixed(3));
let hmax = -1e9, hmin = 1e9; for (let i = 0; i < tr.H.length; i++) { hmax = Math.max(hmax, tr.H[i]); hmin = Math.min(hmin, tr.H[i]); }
console.log('land range', hmin.toFixed(1), hmax.toFixed(1), 'buildings', tr.city.buildings.length, 'blocks', tr.city.blocks.length, 'slab', JSON.stringify(tr.city.slab));
// timing of ground()
const t1 = Date.now(); let acc = 0; for (let i = 0; i < 200000; i++) acc += tr.ground(-2000 + (i % 4000), 1800 + (i % 7) - 3); console.log('ground() us', ((Date.now() - t1) / 200000 * 1000).toFixed(2));
require('fs').writeFileSync('track_dump.json', JSON.stringify({ X: Array.from(tr.X), Z: Array.from(tr.Z), E: Array.from(tr.E), gw: tr.gw, gh: tr.gh, B: tr.B, H: Array.from(tr.H).map((v) => +v.toFixed(1)), slab: tr.city.slab, buildings: tr.city.buildings }));

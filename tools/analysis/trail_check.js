// Prints the off-road trail's profile: where each stretch starts, its grade, surface and relief, and
// how far the trail's own ground stands above the land mesh beside it. Run: node tools/analysis/trail_check.js
const T = require('../../track.js');
const t0 = Date.now(), tr = T.build(), tl = tr.trail;
console.log('build ms', Date.now() - t0, ' trail points', tl.N, 'every', tl.ds.toFixed(3), 'm, length', tl.L.toFixed(0), 'm, grid', tl.N * tl.nu);
const grade = (i, span) => { const a = Math.max(0, i - span), b = Math.min(tl.N - 1, i + span); return (tl.E[b] - tl.E[a]) / ((b - a) * tl.ds) * 100; };
console.log('corner   at m       x      z   height  kind');
tl.sV.forEach((s, k) => { const i = Math.min(tl.N - 1, Math.round(s / tl.ds)); console.log(String(k).padStart(4), s.toFixed(0).padStart(8), tl.X[i].toFixed(0).padStart(7), tl.Z[i].toFixed(0).padStart(6), tl.E[i].toFixed(1).padStart(8), ' ', tr.KINDS[tl.KIND[Math.min(tl.N - 1, i + 12)]]); });
console.log('\n   at m  height  grade%  (over 20 m)   steepest 8 m   half   kind');
for (let s = 0; s < tl.L; s += 50) {
  const i = Math.round(s / tl.ds); let gmax = -99;
  for (let j = i; j < Math.min(tl.N, i + Math.round(50 / tl.ds)); j++) gmax = Math.max(gmax, grade(j, 5));
  console.log(s.toFixed(0).padStart(7), tl.E[i].toFixed(1).padStart(7), grade(i, 12).toFixed(1).padStart(7), ' '.repeat(14), gmax.toFixed(1).padStart(6), tl.HALF[i].toFixed(1).padStart(12), '  ', tr.KINDS[tl.KIND[i]]);
}
// the trail's own ground against the land mesh under and beside it
let under = 9, over = -9, worstS = 0, overS = 0;
for (let i = 0; i < tl.N; i += 2) {
  for (let j = 0; j < tl.nu; j++) {
    const q = tl.qAt(tl.U[j], tl.HALF[i]), x = tl.X[i] + Math.cos(tl.PSI[i]) * q, z = tl.Z[i] - Math.sin(tl.PSI[i]) * q;
    const gap = tl.H[i * tl.nu + j] - tr.heightAt(x, z);
    if (gap < under) { under = gap; worstS = i * tl.ds; } if (gap > over) { over = gap; overS = i * tl.ds; }
  }
}
console.log('\ntrail ground above the land mesh: least', under.toFixed(2), 'm (at', worstS.toFixed(0), 'm), most', over.toFixed(2), 'm (at', overS.toFixed(0), 'm)');
// ground() along the centre line and a wheel track: continuity
let jump = 0, jumpS = 0, prev = null;
for (let i = 5; i < tl.N - 5; i++) {
  const x = tl.X[i] + Math.cos(tl.PSI[i]) * 0.745, z = tl.Z[i] - Math.sin(tl.PSI[i]) * 0.745, y = tr.ground(x, z);
  if (prev !== null && Math.abs(y - prev) > jump) { jump = Math.abs(y - prev); jumpS = i * tl.ds; }
  prev = y;
}
console.log('biggest step in ground() along the left wheel track:', jump.toFixed(3), 'm per', tl.ds.toFixed(2), 'm, at', jumpS.toFixed(0), 'm');
const t1 = Date.now(); let acc = 0; for (let i = 0; i < 200000; i++) acc += tr.ground(-400 + (i % 900), 1100 + (i % 13)); console.log('ground() near the trail, us', ((Date.now() - t1) / 200000 * 1000).toFixed(2));
// water and surface kinds along the path
const kinds = {}; let wet = 0;
for (let i = 0; i < tl.N; i++) { tr.ground(tl.X[i], tl.Z[i]); kinds[tr.KINDS[tr.ground.surface]] = (kinds[tr.KINDS[tr.ground.surface]] || 0) + tl.ds; if (tr.ground.depth > 0.02) wet += tl.ds; }
console.log('metres of each surface:', JSON.stringify(Object.fromEntries(Object.entries(kinds).map(([k, v]) => [k, Math.round(v)]))), ' under water:', wet.toFixed(0), 'm');
require('fs').writeFileSync('track_dump.json', JSON.stringify({ X: Array.from(tr.X), Z: Array.from(tr.Z), E: Array.from(tr.E), gw: tr.gw, gh: tr.gh, B: tr.B, H: Array.from(tr.H).map((v) => +v.toFixed(1)), slab: tr.city.slab, buildings: tr.city.buildings, TX: Array.from(tl.X), TZ: Array.from(tl.Z), TE: Array.from(tl.E), water: tr.WATER }));

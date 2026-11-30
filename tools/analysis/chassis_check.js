// Drives the powertrain model (sim.js) and the chassis model (chassis.js) together on plain test
// grounds and prints what the truck does. Run: node tools/analysis/chassis_check.js [case ...]
const S = require('../../sim.js');
const C = require('../../chassis.js');
const f = (x, d = 1, w = 7) => (+x).toFixed(d).padStart(w);
const deg = (r) => r * 180 / Math.PI;

/** A world in Free drive with one chassis under the digital truck, on ground(x, z) -> {h, kind, depth}. */
function rig(opts) {
  const o = Object.assign({ kind: 'tarmac', grade: 0, bank: 0, wet: 0, trim: 'dressed', lock: false, low: false, kindAt: null }, opts);
  const w = new S.World(); w.setTrim(o.trim); w.load('free');
  w.cfg.env.wet = o.wet; w.manual.lock = o.lock; w.manual.low = o.low; w.manual.auto = true; w.manual.pedal = 0;
  const ch = new C.Chassis();
  // a plane: grade % rising toward +z (the truck starts pointing +z), bank % rising toward +x (its left)
  const sample = (x, z, out) => { out.h = z * o.grade / 100 + x * o.bank / 100; out.kind = o.kindAt ? o.kindAt(x, z) : o.kind; out.depth = 0; };
  ch.place(0, 0, 0);
  const r = w.rigs.digi;
  const st = { w, ch, r, t: 0, delta: 0, brake: 0, sample };
  st.step = (n) => {
    for (let i = 0; i < (n || 1); i++) {
      w.brake = st.brake > 0.05 ? 1 : 0;
      w.step(); ch.couple(w, r, w.dt, st.delta, st.brake, sample); st.t += w.dt;
    }
  };
  st.run = (secs, each) => { const n = Math.round(secs / w.dt); for (let i = 0; i < n; i++) { st.step(); if (each) each(st); } };
  st.setSpeed = (kmh, gear) => {
    w.manual.auto = false; w.manual.gear = gear; w.rigs.mech.gear = r.gear = gear;
    ['mech', 'digi'].forEach((k) => { w.rigs[k].v = w.rigs[k].vw = kmh / 3.6; });
    w.manual.pedal = 0.3; st.run(0.05);
  };
  return st;
}
const beta = (st) => deg(Math.atan2(st.ch.vlat, Math.max(Math.abs(st.r.v), 0.5)));

const CASES = {
  /** Wheel hard over, revs up with the clutch down, then let it go. */
  dump(kind, lock, wet) {
    const st = rig({ kind, lock, wet });
    const w = st.w; w.manual.auto = false; w.manual.gear = 1; w.manual.clutch = 1; w.manual.pedal = 1; st.delta = st.ch.T.maxSteer;
    st.run(1.5);
    const rpm0 = st.r.rpm; w.manual.clutch = 0;
    let spinT = 0, slipPk = 0, betaPk = 0, yawPk = 0, lastSpin = 0;
    st.run(6, () => {
      const sv = Math.abs(st.r.vw - st.r.v);
      if (sv > 0.3) { spinT += w.dt; lastSpin = st.t - 1.5; }
      slipPk = Math.max(slipPk, sv); betaPk = Math.max(betaPk, Math.abs(beta(st))); yawPk = Math.max(yawPk, Math.abs(st.ch.r));
    });
    const R = st.r.v / Math.max(st.ch.r, 1e-3);
    console.log(`dump ${kind.padEnd(7)} ${lock ? 'locked' : 'open  '} ${wet ? 'wet' : 'dry'}: revs ${f(rpm0, 0, 5)}, wheelspin ${f(spinT, 2, 5)} s (last at ${f(lastSpin, 2, 5)} s), peak slip ${f(slipPk * 3.6, 0, 4)} km/h, peak side-slip ${f(betaPk, 1, 5)} deg, after 6 s: ${f(st.r.v * 3.6, 1, 5)} km/h, side-slip ${f(beta(st), 1, 5)} deg, yaw ${f(deg(st.ch.r), 0, 4)} deg/s, circle radius ${f(R, 1, 5)} m`);
  },
  /** Floored in first with the wheel hard over, from rest, for ten seconds: does it circle or spin? */
  donut(kind, lock, wet, low) {
    const st = rig({ kind, lock, wet, low });
    const w = st.w; w.manual.auto = false; w.manual.gear = 1; w.manual.pedal = 1; st.delta = st.ch.T.maxSteer;
    let turns = 0, spinT = 0, bSum = 0, n = 0;
    st.run(10, () => { turns += st.ch.r * w.dt; if (Math.abs(st.r.vw - st.r.v) > 0.3) spinT += w.dt; if (st.t > 5) { bSum += beta(st); n++; } });
    const kinem = st.r.v * Math.tan(st.delta) / 2.36;
    console.log(`donut ${kind.padEnd(7)} ${lock ? 'locked' : 'open  '} ${wet ? 'wet' : 'dry'}${low ? ' low' : ''}: ${f(turns / (2 * Math.PI), 2, 5)} turns in 10 s, wheelspin ${f(spinT, 1, 4)} s, speed ${f(st.r.v * 3.6, 1, 5)} km/h, wheels ${f(st.r.vw * 3.6, 1, 5)} km/h, mean side-slip ${f(bSum / n, 1, 6)} deg, yaw ${f(deg(st.ch.r), 0, 4)} deg/s (rolling without slip would be ${f(deg(kinem), 0, 4)})`);
  },
  /** Brake from a speed in a straight line. g = what the pedal asks for. */
  stop(kind, kmh, g, wet) {
    const st = rig({ kind, wet });
    st.setSpeed(kmh, 4); st.w.manual.pedal = 0;
    const x0 = st.ch.x, z0 = st.ch.z, t0 = st.t;
    let locked = 0, n = 0;
    while (Math.abs(st.r.v) > 0.05 && st.t - t0 < 30) {     // the pedal goes down over a fifth of a second, as in the drive view
      st.brake = Math.min(g, st.brake + 5 * g * st.w.dt / Math.max(g, 1) * 1); st.step(); locked += st.ch.wheel.filter((q) => q.lock).length; n++;
    }
    const d = Math.hypot(st.ch.x - x0, st.ch.z - z0);
    console.log(`stop ${kind.padEnd(7)} ${wet ? 'wet' : 'dry'} from ${kmh} km/h, pedal ${g.toFixed(2)} g: ${f(d, 1, 6)} m in ${f(st.t - t0, 2, 5)} s (mean ${f(kmh / 3.6 * kmh / 3.6 / (2 * d) / 9.81, 2, 4)} g), wheels locked ${f(locked / n, 1, 3)} of 4 on average, nose turned ${f(deg(st.ch.psi), 1, 6)} deg (+ = left), moved sideways ${f(st.ch.x, 2, 6)} m (+ = right)`);
  },
  /** Hold a steer angle at a speed: lateral g and how far it runs wide of the no-slip circle. */
  corner(kind, kmh, gWant, wet) {
    const st = rig({ kind, wet });
    st.setSpeed(kmh, kmh > 70 ? 4 : 3);
    const v = kmh / 3.6, want = Math.atan(2.36 * gWant * 9.81 / (v * v));
    const hold = (s) => { st.w.manual.pedal = clamp01(0.4 + 0.3 * (v - s.r.v)); };
    let d = 0; st.run(1, hold);
    st.run(8, (s) => { d = Math.min(want, d + 0.5 * s.w.dt); s.delta = d; hold(s); });
    const g = st.r.v * st.ch.r / 9.81;
    console.log(`corner ${kind.padEnd(7)} ${wet ? 'wet' : 'dry'} ${kmh} km/h, steer for ${gWant.toFixed(2)} g: gets ${f(g, 2, 5)} g at ${f(st.r.v * 3.6, 0, 4)} km/h, side-slip ${f(beta(st), 1, 5)} deg, front tyres sliding ${f(Math.max(st.ch.wheel[0].slip, st.ch.wheel[1].slip), 1, 4)} m/s, rear ${f(Math.max(st.ch.wheel[2].slip, st.ch.wheel[3].slip), 1, 4)} m/s`);
  },
  /** A quick left-right at speed: does it settle? */
  swerve(kind, kmh, wet) {
    const st = rig({ kind, wet });
    st.setSpeed(kmh, 5); st.w.manual.pedal = 0.5;
    const v = kmh / 3.6, amp = Math.atan(2.36 * 0.45 * 9.81 / (v * v));
    let bPk = 0; const t0 = st.t;
    st.run(6, (s) => { const t = s.t - t0; s.delta = t < 1 ? amp * Math.sin(2 * Math.PI * t) : 0; bPk = Math.max(bPk, Math.abs(beta(s))); });
    console.log(`swerve ${kind.padEnd(7)} ${wet ? 'wet' : 'dry'} ${kmh} km/h: peak side-slip ${f(bPk, 1, 5)} deg, 5 s later yaw ${f(deg(st.ch.r), 2, 6)} deg/s, side-slip ${f(beta(st), 2, 6)} deg, heading ${f(deg(st.ch.psi), 1, 6)} deg, moved ${f(-st.ch.x, 1, 5)} m left`);
  },
  /** Straight up a slope from a rolling start, pedal down, for 20 s. */
  climb(kind, grade, low, lock, gear, wet) {
    const st = rig({ kind, grade, low, lock, wet });
    const w = st.w; w.manual.auto = false; w.manual.gear = gear; w.rigs.mech.gear = st.r.gear = gear; w.manual.pedal = 1;
    ['mech', 'digi'].forEach((k) => { w.rigs[k].v = w.rigs[k].vw = 2.0; });
    let spinT = 0, vmin = 99;
    st.run(20, () => { if (Math.abs(st.r.vw - st.r.v) > 0.3) spinT += w.dt; if (st.t > 3) vmin = Math.min(vmin, st.r.v); });
    console.log(`climb ${kind.padEnd(7)} ${String(grade).padStart(2)} % ${low ? 'low ' : 'high'} ${gear} ${lock ? 'locked' : 'open  '}${wet ? ' wet' : ''}: after 20 s ${f(st.r.v * 3.6, 1, 5)} km/h at ${f(st.r.rpm, 0, 5)} rpm, slowest ${f(vmin * 3.6, 1, 5)} km/h, wheelspin ${f(spinT, 1, 4)} s, height gained ${f(st.ch.z * grade / 100, 1, 5)} m, weight front / rear ${f((st.ch.wheel[0].N + st.ch.wheel[1].N) / 9.81, 0, 4)} / ${f((st.ch.wheel[2].N + st.ch.wheel[3].N) / 9.81, 0, 4)} kg`);
  },
  /** Left standing across a slope with nothing pressed (the hand brake holds it lengthwise). */
  parkAcross(kind, bank, wet) {
    const st = rig({ kind, bank, wet });
    st.brake = 0.5; st.w.manual.pedal = 0;
    st.run(10);
    console.log(`parked across a ${bank} % slope on ${kind}${wet ? ' (wet)' : ''}: slid ${f(Math.hypot(st.ch.x, st.ch.z), 2, 6)} m in 10 s`);
  },
  /** Tick-over crawl: first gear, clutch up, pedal up. */
  crawl(low, grade) {
    const st = rig({ kind: 'dirt', grade, low });
    const w = st.w; w.manual.auto = false; w.manual.gear = 1; w.rigs.mech.gear = st.r.gear = 1; w.manual.pedal = 0.1;
    st.run(0.3); w.manual.pedal = 0; st.run(15);
    console.log(`crawl ${low ? 'low ' : 'high'} first, pedal up, ${grade} % dirt: ${f(st.r.v * 3.6, 2, 5)} km/h at ${f(st.r.rpm, 0, 4)} rpm, fuel ${f(st.r.out.q, 1, 4)} mm3`);
  },
  /** Roll down a slope in gear with the pedal up: what speed does the engine hold it to? */
  descend(grade, low, gear) {
    const st = rig({ kind: 'dirt', grade: -grade, low });
    const w = st.w; w.manual.auto = false; w.manual.gear = gear; w.rigs.mech.gear = st.r.gear = gear; w.manual.pedal = 0;
    ['mech', 'digi'].forEach((k) => { w.rigs[k].v = w.rigs[k].vw = 1.5; });
    let over = 0; st.run(40, () => { if (st.r.out.overRev) over += w.dt; });
    console.log(`descend ${grade} % ${low ? 'low ' : 'high'} ${gear}, pedal up: settles at ${f(st.r.v * 3.6, 1, 5)} km/h, ${f(st.r.rpm, 0, 5)} rpm, over-rev flag for ${f(over, 1, 4)} s`);
  },
  /** Flat out on the level in fifth until it stops gaining. */
  top(trim, grade) {
    const st = rig({ trim, grade: grade || 0 });
    for (const k of ['mech', 'digi']) {
      const st2 = rig({ trim, grade: grade || 0 }); const r = st2.w.rigs[k];
      st2.r = r; st2.step = (n) => { for (let i = 0; i < (n || 1); i++) { st2.w.step(); st2.ch.couple(st2.w, r, st2.w.dt, 0, 0, st2.sample); st2.t += st2.w.dt; } };
      st2.w.manual.auto = true; st2.w.manual.pedal = 1;
      let v130 = null, a130 = null;
      st2.run(150, () => { if (v130 === null && r.v * 3.6 >= 130) { v130 = st2.t; a130 = r.accel; } });
      const v1 = r.v; st2.run(10);
      console.log(`top speed ${trim.padEnd(8)} ${k}${grade ? ' on ' + grade + ' %' : ''}: ${f(r.v * 3.6, 1, 6)} km/h at ${f(r.rpm, 0, 5)} rpm in gear ${r.gear} (still gaining ${f((r.v - v1) * 0.36, 2, 5)} km/h per s), ${f(r.out.powerKw, 0, 4)} kW; ${v130 ? 'passes 130 at ' + v130.toFixed(0) + ' s gaining ' + (a130 * 3.6).toFixed(2) + ' km/h per s' : 'never reaches 130'}`);
    }
  },
};
const clamp01 = (x) => Math.max(0, Math.min(1, x));

const SETS = {
  launch: () => { CASES.dump('tarmac', false, 0); CASES.dump('tarmac', true, 0); CASES.dump('tarmac', false, 1); CASES.dump('gravel', false, 0); CASES.dump('gravel', true, 0); CASES.dump('sand', true, 0); CASES.dump('mud', true, 0); },
  donut: () => { CASES.donut('tarmac', false, 0); CASES.donut('tarmac', false, 1); CASES.donut('gravel', false, 0); CASES.donut('gravel', true, 0); CASES.donut('sand', false, 0); CASES.donut('sand', true, 0); CASES.donut('mud', true, 0); CASES.donut('grass', true, 1); },
  stop: () => { CASES.stop('tarmac', 100, 0.68, 0); CASES.stop('tarmac', 100, 1.25, 0); CASES.stop('tarmac', 60, 1.25, 0); CASES.stop('tarmac', 100, 0.68, 1); CASES.stop('tarmac', 100, 1.25, 1); CASES.stop('gravel', 60, 0.68, 0); CASES.stop('gravel', 60, 1.25, 0); CASES.stop('sand', 40, 0.68, 0); },
  corner: () => { CASES.corner('tarmac', 60, 0.3, 0); CASES.corner('tarmac', 60, 0.6, 0); CASES.corner('tarmac', 100, 0.6, 0); CASES.corner('tarmac', 60, 0.6, 1); CASES.corner('gravel', 50, 0.6, 0); CASES.corner('sand', 40, 0.6, 0); },
  swerve: () => { CASES.swerve('tarmac', 110, 0); CASES.swerve('tarmac', 110, 1); CASES.swerve('gravel', 70, 0); },
  climb: () => { CASES.climb('dirt', 35, false, false, 1); CASES.climb('dirt', 35, true, false, 1); CASES.climb('dirt', 35, true, true, 2); CASES.climb('dirt', 45, true, true, 1); CASES.climb('dirt', 55, true, true, 1); CASES.climb('mud', 10, true, true, 2); CASES.climb('mud', 18, true, true, 2); CASES.climb('mud', 25, true, true, 2); CASES.climb('rock', 40, true, true, 1); CASES.climb('grass', 30, true, true, 1, 1); },
  park: () => { CASES.parkAcross('grass', 20, 0); CASES.parkAcross('grass', 45, 1); CASES.parkAcross('tarmac', 30, 0); },
  crawl: () => { CASES.crawl(false, 0); CASES.crawl(true, 0); CASES.crawl(true, 25); CASES.descend(30, true, 1); CASES.descend(30, true, 3); CASES.descend(9, false, 5); CASES.descend(9, false, 2); },
  top: () => { CASES.top('factory'); CASES.top('dressed'); CASES.top('dressed', -9); },
};
const want = process.argv.slice(2);
(want.length ? want : Object.keys(SETS)).forEach((k) => { if (SETS[k]) { console.log('== ' + k + ' =='); SETS[k](); } });

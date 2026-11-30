/* Chassis and tyres for the drive view. Pure arithmetic, no three.js, so it also runs in Node.
 *
 * The powertrain model (sim.js) owns the truck's speed along its own nose and the speed of its
 * wheels. This file owns the rest: where the truck is, its sideways speed and its rate of turn, how
 * much weight each wheel carries, and what each tyre can do with it on the surface it stands on.
 * Each step it tells the powertrain how much drive the tyres can take before they break loose
 * (out.cap), what they give while they slip (out.slide), what the wheel brakes are doing
 * (out.brake) and the pull of cornering along the nose (out.fx).
 *
 * Axes of the truck: x forward, y to the left, z up. Yaw is positive turning left, like psi in
 * track.js (forward = (sin psi, cos psi) on the map). Wheels: 0 front left, 1 front right,
 * 2 rear left, 3 rear right.
 *
 * What is modelled, and how far:
 *  - Weight on each wheel: the static split, shifted by braking, drive and cornering forces acting
 *    at the height of the centre of gravity, by the slope and bank of the ground (the same forces),
 *    and by ground that is twisted under the two axles (springs on live axles, then the bump stops).
 *  - Tyres: grip in proportion to weight; a sideways force that grows with slip angle to a peak and
 *    then eases to the sliding value; drive and braking use the grip first and cornering gets what
 *    is left. A wheel that spins or is locked slides: its force points against the way its tread
 *    moves over the ground, so it steers nothing and holds no line.
 *  - Three open differentials, as on the Defender. Each axle gives both wheels the same torque, so
 *    an axle can push no harder than twice what its lighter wheel can hold, and the centre one does
 *    the same between the axles unless it is locked.
 *  - No roll-over, no tyre sidewall or suspension dynamics. All tyre figures are ASSUMED typical
 *    values for all-terrain tyres, not measurements of Andrew's.
 */
(function (root) {
  'use strict';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const G = 9.81;

  // mu: grip at its best, dry. wet: the same in the rain. kin: the share left once the tyre slides.
  // peak: slip angle at the peak, degrees (loose ground lets the tyre run at a bigger angle).
  // crr: rolling resistance on top of the tyre's own (crrWet in the rain). loose: throws dirt, no screech.
  const SURFACES = {
    tarmac: { label: 'Tarmac', mu: 1.00, wet: 0.62, kin: 0.76, peak: 9, crr: 0, crrWet: 0.002, loose: 0 },
    gravel: { label: 'Gravel', mu: 0.60, wet: 0.52, kin: 0.88, peak: 14, crr: 0.018, crrWet: 0.02, loose: 1 },
    dirt: { label: 'Dirt', mu: 0.62, wet: 0.42, kin: 0.86, peak: 13, crr: 0.022, crrWet: 0.04, loose: 0.8 },
    grass: { label: 'Grass', mu: 0.55, wet: 0.36, kin: 0.85, peak: 13, crr: 0.035, crrWet: 0.045, loose: 0.5 },
    sand: { label: 'Sand', mu: 0.45, wet: 0.50, kin: 0.95, peak: 20, crr: 0.14, crrWet: 0.09, loose: 1 },
    mud: { label: 'Mud', mu: 0.32, wet: 0.27, kin: 0.92, peak: 18, crr: 0.11, crrWet: 0.14, loose: 0.7 },
    rock: { label: 'Rock', mu: 0.78, wet: 0.50, kin: 0.82, peak: 10, crr: 0.02, crrWet: 0.02, loose: 0.1 },
  };

  // Defender 90. ASSUMED where not a published dimension.
  const TRUCK = {
    a: 1.18, b: 1.18,        // centre of gravity to front and rear axle, m (2.36 m wheelbase, even split)
    track: 1.486,            // m
    h: 0.78,                 // height of the centre of gravity, m (ASSUMED)
    izK: 0.92,               // yaw inertia = mass x a x b x this (ASSUMED)
    yCg: 0.02,               // the driver sits on the left: the centre of gravity is this far left, m
    springK: 32000,          // N/m per corner (ASSUMED, standard coil rates are 30 to 40)
    springBase: 0.98,        // distance between the two springs of an axle, m
    warpFree: 0.6,           // how much twist between the axles the springs take before the stops, m
    frontGrip: 0.97,         // the front tyres give up a little first: the truck pushes wide, it does not spin
    frontPeak: 1.12,         // and they need a little more slip angle (steering and bush compliance)
    latGrip: 0.82,           // tall all-terrain tyres hold less sideways than they do under braking
    loadSens: 0.15,          // a tyre's grip per kg falls as it is loaded: 15 % less at twice its share of the weight
    rollFront: 0.58,         // share of the body's lean carried by the front axle, so the outside front tyre works hardest
    brakeFront: 0.74,        // share of the braking done by the front wheels
    diffBias: 0.10,          // friction in an open differential: the wheel with grip gets this much extra
    maxSteer: 0.44,          // rad at the wheels (12.3 m turning circle)
  };

  /** Sideways force as a share of what is available, against slip angle over the peak angle. */
  function curve(x, kin) {
    if (x <= 1) return x * (3 - x * x) / 2;
    return 1 - (1 - kin) * smooth(1, 3.5, x);
  }

  function Chassis(opts) {
    const T = this.T = Object.assign({}, TRUCK, opts || {});
    this.x = 0; this.z = 0; this.psi = 0;      // place on the map and heading
    this.vlat = 0; this.r = 0;                 // sideways speed (left positive) and rate of turn
    this.fxF = 0; this.fyF = 0;                // tyre forces along and across the truck, smoothed, for the weight shift
    this.pitch = 0; this.bank = 0; this.warp = 0; this.gradePct = 0; this.crrAdd = 0; this.depth = 0;
    this.latAcc = 0; this.parked = true; this.surface = 'tarmac'; this.slipMax = 0;
    const hw = T.track / 2;
    this.wheel = [[T.a, hw], [T.a, -hw], [-T.b, hw], [-T.b, -hw]].map((p, i) => ({
      i, x: p[0], y: p[1], front: i < 2, wx: 0, wz: 0, h: 0, depth: 0, kind: 'tarmac', s: SURFACES.tarmac,
      mu: 1, kin: 0.8, peak: 0.16, N: 0, lift: false, lock: false,
      fl: 0, ft: 0,          // tyre force along and across the wheel, N
      vl: 0, vt: 0,          // speed of the wheel's contact point along and across the wheel, m/s
      slip: 0,               // how fast the tread slides over the ground, m/s (0 when it rolls and grips)
      spin: 0,               // tread speed minus ground speed along the wheel, m/s (+ spinning, - locked or dragging)
    }));
    this.out = { cap: 1e9, slide: 1e9, brake: 0, fx: 0 };
    this.smp = { h: 0, kind: 'tarmac', depth: 0 };
  }

  Chassis.prototype.place = function (x, z, psi) {
    this.x = x; this.z = z; this.psi = psi; this.vlat = 0; this.r = 0; this.fxF = 0; this.fyF = 0;
    this.wheel.forEach((w) => { w.lock = false; w.slip = 0; w.spin = 0; w.fl = 0; w.ft = 0; });
    this.out.cap = 1e9; this.out.slide = 1e9; this.out.brake = 0; this.out.fx = 0;
  };

  /**
   * One step. inp: u (speed along the nose, from the powertrain), spin (its wheel speed minus u),
   * fTyre (the drive it put through the tyres last step, signed), delta (steer angle, left positive),
   * brake (what the brake pedal asks for, in g: about 0.7 is firm, above 1 is a stamp), mass, lock
   * (centre differential locked), wet (0 or 1), sample(x, z, out) which fills out.h (ground height),
   * out.kind (a SURFACES key) and out.depth (water over the ground, m).
   */
  Chassis.prototype.step = function (dt, inp) {
    const T = this.T, W = this.wheel, m = inp.mass, u = inp.u, L = T.a + T.b;
    const sp = Math.sin(this.psi), cp = Math.cos(this.psi), wet = inp.wet ? 1 : 0;
    const sd = Math.sin(inp.delta), cd = Math.cos(inp.delta);

    // ----- the ground under each wheel -----
    let crr = 0, depth = 0;
    for (let i = 0; i < 4; i++) {
      const w = W[i], o = this.smp;
      w.wx = this.x + sp * w.x + cp * w.y; w.wz = this.z + cp * w.x - sp * w.y;
      inp.sample(w.wx, w.wz, o);
      const s = SURFACES[o.kind] || SURFACES.grass;
      w.h = o.h; w.depth = o.depth || 0; w.kind = o.kind; w.s = s;
      const wading = smooth(0.05, 0.4, w.depth);
      w.mu = lerp(s.mu, s.wet, wet) * (1 - 0.15 * wading) * (w.front ? T.frontGrip : 1);
      w.kin = s.kin; w.peak = Math.tan(s.peak * Math.PI / 180) * (w.front ? T.frontPeak : 1);
      crr += (wet ? s.crrWet : s.crr) + 0.28 * smooth(0.1, 1.1, w.depth); depth = Math.max(depth, w.depth);
    }
    this.crrAdd = crr / 4; this.depth = depth;
    const hF = (W[0].h + W[1].h) / 2, hR = (W[2].h + W[3].h) / 2, hL = (W[0].h + W[2].h) / 2, hRt = (W[1].h + W[3].h) / 2;
    const pitch = Math.atan2(hF - hR, L), bank = Math.atan2(hL - hRt, T.track);      // nose up, left side up
    const warp = (W[0].h - W[1].h) - (W[2].h - W[3].h);
    this.pitch = pitch; this.bank = bank; this.warp = warp;
    this.gradePct += (clamp(Math.tan(pitch) * 100, -80, 80) - this.gradePct) * Math.min(1, dt / 0.06);

    // ----- weight on each wheel -----
    const Ntot = m * G * Math.cos(pitch) * Math.cos(bank);
    const Nf = clamp(Ntot * T.b / L - this.fxF * T.h / L, 0, Ntot), Nr = Ntot - Nf;
    const lean = this.fyF * T.h / T.track;                          // off the left wheels and on to the right, front and rear together
    const sideF = lean * T.rollFront, sideR = lean - sideF;
    const kw = T.springK * T.springBase * T.springBase / (4 * T.track * T.track);
    const aw = Math.abs(warp), dW = kw * Math.sign(warp) * (aw <= T.warpFree ? aw : T.warpFree + 12 * (aw - T.warpFree));
    const off = T.yCg / T.track;
    const raw = [
      Nf * (0.5 + off) - sideF + dW, Nf * (0.5 - off) + sideF - dW,
      Nr * (0.5 + off) - sideR - dW, Nr * (0.5 - off) + sideR + dW,
    ];
    let sum = 0;
    for (let i = 0; i < 4; i++) { raw[i] = Math.max(0, raw[i]); sum += raw[i]; }
    for (let i = 0; i < 4; i++) {
      const w = W[i];
      w.N = sum > 1 ? raw[i] * Ntot / sum : Ntot / 4; w.lift = w.N < 0.03 * Ntot / 4;
      w.mu *= 1 - T.loadSens * clamp(w.N / (Ntot / 4) - 1, -0.6, 1.5);     // a heavily loaded tyre grips less for its weight
    }

    // ----- how each contact point moves -----
    for (let i = 0; i < 4; i++) {
      const w = W[i], ux = u - this.r * w.y, vy = this.vlat + this.r * w.x;
      if (w.front) { w.vl = cd * ux + sd * vy; w.vt = -sd * ux + cd * vy; } else { w.vl = ux; w.vt = vy; }
    }
    const speed = Math.hypot(u, this.vlat);

    // ----- brakes: each wheel has its own, and locks when asked for more than its tyre can hold -----
    const bTot = Math.max(0, inp.brake) * m * G;
    let brakeOut = 0;
    for (let i = 0; i < 4; i++) {
      const w = W[i], want = bTot * (w.front ? T.brakeFront : 1 - T.brakeFront) / 2, c = w.mu * w.N;
      // it takes a moment of too much pedal to stop a wheel, so a quick jab does not lock it
      w.lockT = !w.lock && want > c && Math.abs(w.vl) > 0.4 ? (w.lockT || 0) + dt : 0;
      if (w.lockT > 0.07) w.lock = true;
      else if (w.lock && (want < 0.85 * w.kin * c || speed < 0.25)) w.lock = false;
      w.bf = w.lock ? 0 : Math.min(want, c);                       // rolling brake force, against the roll
    }

    // ----- drive: shared out by the differentials -----
    const c = [0, 0, 0, 0];
    for (let i = 0; i < 4; i++) c[i] = W[i].lift || W[i].lock ? 0 : W[i].mu * W[i].N;
    const axle = (iL, iR) => {
      const lo = c[iL] <= c[iR] ? iL : iR, hi = lo === iL ? iR : iL;
      // Both wheels spin together when they carry about the same; otherwise only the lighter one. On
      // loose ground the wheel with grip has to slip a good deal to pass its torque on, so there the
      // pair spin together over a much wider spread of weight.
      const loose = W[lo].s.loose;
      const share = c[hi] > 1 ? smooth(0.72 - 0.45 * loose, 0.92 - 0.35 * loose, c[lo] / c[hi]) : 1;
      return { lo, hi, share, limit: Math.min(c[hi], c[lo] * (1 + T.diffBias)) + c[lo] };
    };
    const AF = axle(0, 1), AR = axle(2, 3);
    const cap = inp.lock ? AF.limit + AR.limit : 2 * Math.min(AF.limit, AR.limit);
    const e = Math.abs(inp.spin), slipping = e > 0.06;
    const dirn = slipping ? Math.sign(inp.spin) : (inp.fTyre >= 0 ? 1 : -1);
    const eUse = Math.max(e, 0.4);                                   // what the tyres would give if they let go now
    // force along the wheel from a wheel whose tread slides at excess speed ex
    const slideF = (w, ex) => w.kin * w.mu * w.N * ex / Math.hypot(ex, w.vt);
    const axleSlide = (A, ex) => {
      const lo = W[A.lo], hi = W[A.hi];
      const eLo = 2 * ex / (1 + A.share), eHi = 2 * ex * A.share / (1 + A.share);
      const fLo = lo.lift || lo.lock ? 0 : slideF(lo, eLo);
      const fHiGrip = Math.min(c[A.hi], fLo * (1 + T.diffBias)), fHiSlide = hi.lift || hi.lock ? 0 : slideF(hi, Math.max(eHi, 1e-3));
      return { fLo, fHi: lerp(fHiGrip, fHiSlide, A.share), eLo, eHi };
    };
    let slide;
    const SF = axleSlide(AF, inp.lock ? eUse : 2 * eUse), SR = axleSlide(AR, inp.lock ? eUse : 2 * eUse);
    const weakFront = AF.limit <= AR.limit;
    if (inp.lock) slide = SF.fLo + SF.fHi + SR.fLo + SR.fHi;
    else slide = 2 * (weakFront ? SF.fLo + SF.fHi : SR.fLo + SR.fHi);
    slide = Math.min(slide, 0.98 * Math.max(cap, 1));

    // drive force and tread slip on each wheel
    for (let i = 0; i < 4; i++) { W[i].fd = 0; W[i].spin = 0; }
    if (slipping) {
      const put = (A, S, on) => {
        const lo = W[A.lo], hi = W[A.hi];
        if (on) {
          lo.fd = dirn * S.fLo; hi.fd = dirn * S.fHi; lo.spin = dirn * S.eLo; hi.spin = dirn * S.eHi * A.share;
        } else {                                                    // the other axle, behind an open centre differential
          const each = Math.min((weakFront ? SF.fLo + SF.fHi : SR.fLo + SR.fHi) / 2, c[A.lo]);
          lo.fd = hi.fd = dirn * each;
        }
      };
      put(AF, SF, inp.lock || weakFront); put(AR, SR, inp.lock || !weakFront);
    } else {
      const F = clamp(inp.fTyre, -cap, cap);
      const fFront = inp.lock ? F * AF.limit / Math.max(1, AF.limit + AR.limit) : F / 2, fRear = F - fFront;
      const give = (A, f) => { const lo = Math.sign(f) * Math.min(Math.abs(f) / 2, c[A.lo]); W[A.lo].fd = lo; W[A.hi].fd = f - lo; };
      give(AF, fFront); give(AR, fRear);
    }

    // ----- each tyre: force along the wheel (fl), and the sideways force as a stiffness on its side-slip -----
    let m11 = m / dt, m12 = m * u, m21 = 0, m22 = m * T.a * T.b * T.izK / dt;
    let r1 = m * this.vlat / dt - m * G * Math.sin(bank) * Math.cos(pitch), r2 = m * T.a * T.b * T.izK * this.r / dt;
    let fxSum = 0, fySum = 0, capLat = 0, slipMax = 0;
    for (let i = 0; i < 4; i++) {
      const w = W[i], cap1 = w.mu * w.N, s = w.front ? sd : 0, co = w.front ? cd : 1;
      let k = 0;                                                    // sideways force = -k x side-slip speed
      w.slip = 0;
      if (w.lift) { w.fl = 0; }
      else if (w.lock) {
        const mag = Math.hypot(w.vl, w.vt), F = w.kin * cap1 * Math.min(1, mag / 0.4);
        w.fl = mag > 1e-4 ? -F * w.vl / mag : 0; k = mag > 1e-4 ? F / mag : 0;
        w.slip = mag; w.spin = -w.vl; brakeOut += Math.abs(w.fl) * co;
      } else if (Math.abs(w.spin) > 0.05) {
        const mag = Math.hypot(w.spin, w.vt);
        w.fl = w.fd; k = w.kin * cap1 / mag; w.slip = mag;
      } else {
        const roll = w.bf * Math.tanh(w.vl / 0.25);                 // the brake works against the roll
        w.fl = w.fd - roll; brakeOut += w.bf * co;
        const left = T.latGrip * Math.sqrt(Math.max(0, cap1 * cap1 - Math.min(cap1, Math.abs(w.fl)) * Math.min(cap1, Math.abs(w.fl))));
        const vref = Math.max(Math.abs(w.vl), 1.2), x = Math.abs(w.vt) / (vref * w.peak);
        k = left * curve(x, w.kin) / Math.max(Math.abs(w.vt), 1e-3);
        if (x > 1) w.slip = Math.abs(w.vt) * smooth(1, 2.2, x);
        capLat += left;
      }
      w.k = k;
      const A = -s * u, C = co * w.x + s * w.y;                     // side-slip = A + co x vlat + C x r
      m11 += k * co * co; m12 += k * co * C; m21 += k * C * co; m22 += k * C * C;
      // only the drive and locked-wheel forces go in here; a rolling brake is taken as acting straight
      // along the truck, where the powertrain applies it
      const fx = w.lock || Math.abs(w.spin) > 0.05 ? w.fl : w.fd;
      r1 += -k * co * A + fx * s; r2 += -k * C * A + fx * (w.x * s - w.y * co);
      if (!w.lock) r2 += w.bf * Math.tanh(w.vl / 0.25) * w.y;       // braked harder on one side, the truck pulls that way
      if (w.slip > slipMax) slipMax = w.slip;
    }
    this.slipMax = slipMax;

    // ----- sideways speed and turn rate, solved for the end of the step so it stays steady at a crawl -----
    const needY = Math.abs(m * G * Math.sin(bank));
    const still = Math.abs(u) < 0.2 && Math.abs(this.vlat) < 0.2 && Math.abs(this.r) < 0.2 && !slipping;
    this.parked = still && needY < 0.9 * (capLat + 1);
    if (this.parked) { this.vlat = 0; this.r = 0; }
    else {
      const det = m11 * m22 - m12 * m21;
      const vl2 = (r1 * m22 - m12 * r2) / det, rr2 = (m11 * r2 - m21 * r1) / det;
      this.vlat = clamp(vl2, -60, 60); this.r = clamp(rr2, -6, 6);
    }
    // the forces that went with that, for the weight shift, the body's lean and the powertrain
    let fxCorner = 0;
    for (let i = 0; i < 4; i++) {
      const w = W[i], s = w.front ? sd : 0, co = w.front ? cd : 1;
      const ux = u - this.r * w.y, vy = this.vlat + this.r * w.x, vt = -s * ux + co * vy;
      w.ft = -w.k * vt;
      const along = w.lock || Math.abs(w.spin) > 0.05 ? w.fl : w.fd - w.bf * Math.tanh(w.vl / 0.25);
      fxSum += along * co - w.ft * s; fySum += w.ft * co + along * s;
      fxCorner += w.fd * (co - 1) - w.ft * s;
    }
    const kf = Math.min(1, dt / 0.05);
    this.fxF += (fxSum - this.fxF) * kf; this.fyF += (fySum - this.fyF) * kf;
    this.latAcc = fySum / m;

    // ----- move -----
    this.psi += this.r * dt;
    if (this.psi > Math.PI) this.psi -= 2 * Math.PI; else if (this.psi < -Math.PI) this.psi += 2 * Math.PI;
    this.x += (u * sp + this.vlat * cp) * dt; this.z += (u * cp - this.vlat * sp) * dt;

    // ----- what the powertrain needs for its next step -----
    const o = this.out;
    o.cap = cap; o.slide = slide; o.brake = brakeOut; o.fx = m * this.r * this.vlat + fxCorner;
    // the surface under most of the weight, for the read-out and the sound
    let best = -1, kind = W[0].kind;
    for (let i = 0; i < 4; i++) { let n = 0; for (let j = 0; j < 4; j++) if (W[j].kind === W[i].kind) n += W[j].N + 1; if (n > best) { best = n; kind = W[i].kind; } }
    this.surface = kind;
  };

  /** One step alongside the bench's powertrain model: reads the rig, moves the truck, and leaves in
   *  world.cfg.env what the powertrain needs for its next step. */
  Chassis.prototype.couple = function (world, rig, dt, delta, brakeG, sample) {
    const env = world.cfg.env, veh = world.cfg.vehicle;
    this.step(dt, {
      u: rig.v, spin: rig.vw - rig.v, fTyre: rig.fTyre || 0, delta: delta, brake: brakeG,
      mass: veh.massKg + env.trailerKg, lock: !!world.manual.lock, wet: env.wet, sample: sample,
    });
    env.trac = this.out; env.grade = this.gradePct; env.crrAdd = this.crrAdd;
  };

  const api = { Chassis, SURFACES, TRUCK, curve };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.ChassisModel = api;
})(typeof window !== 'undefined' ? window : globalThis);

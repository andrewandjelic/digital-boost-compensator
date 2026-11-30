/* VE pump digital fuel-limit simulator: physics model.
 *
 * Mean-value model of a Land Rover 300Tdi with a Bosch VE pump, run twice side by side:
 *   'mech'  the stock boost compensator (LDA): diaphragm + spring + cone pin
 *   'digi'  the same cone pin driven by a stepper from a controller that reads sensors
 *
 * Everything here is an engineering estimate tuned to published 300Tdi figures
 * (83 kW at 4000 rpm, 265 Nm at 1800 rpm). Numbers marked ASSUMED are waiting on
 * caliper and pump-bench measurements.
 *
 * Works as a plain browser script (window.VESim) and in Node (module.exports).
 */
(function (root) {
  'use strict';

  // ---------- helpers ----------
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  function interp(xs, ys, x) {
    if (x <= xs[0]) return ys[0];
    const n = xs.length - 1;
    if (x >= xs[n]) return ys[n];
    let i = 1;
    while (xs[i] < x) i++;
    const f = (x - xs[i - 1]) / (xs[i] - xs[i - 1]);
    return ys[i - 1] + f * (ys[i] - ys[i - 1]);
  }

  // ---------- constants ----------
  const K = {
    cyl: 4,
    Vcyl: 0.62375e-3,      // m3 per cylinder (2495 cc)
    rhoFuel: 0.835,        // mg per mm3 of diesel
    LHV: 42.8e6,           // J/kg
    AFRst: 14.5,           // stoichiometric air/fuel for diesel
    R: 287,                // J/kg/K
    cpExh: 1150,           // J/kg/K
  };
  K.Vd = K.cyl * K.Vcyl;

  // ---------- engine maps (ASSUMED shapes, scaled to the factory figures) ----------
  const VE_N = [600, 1000, 1500, 2000, 2500, 3000, 3500, 4000, 4600];
  const VE_V = [0.80, 0.84, 0.88, 0.90, 0.90, 0.885, 0.86, 0.825, 0.77];
  const ETA_N = [600, 1000, 1800, 2500, 3500, 4000, 4600];
  const ETA_V = [0.41, 0.435, 0.455, 0.45, 0.44, 0.43, 0.415];
  // How the delivered quantity at a fixed collar stop changes with speed (pump characteristic)
  const QN_N = [600, 1000, 1400, 1800, 2400, 3000, 3600, 4000, 4600];
  const QN_V = [0.90, 0.95, 0.99, 1.00, 0.98, 0.95, 0.91, 0.875, 0.84];

  const volEff = (rpm) => interp(VE_N, VE_V, rpm);
  const etaInd = (rpm) => interp(ETA_N, ETA_V, rpm);
  const pumpSpeedFactor = (rpm) => interp(QN_N, QN_V, rpm);

  /** Fraction of the injected fuel that burns usefully, falling off when short of air. */
  function combustionEff(lambda) {
    const s = clamp((1.45 - lambda) / 0.45, 0, 1.6);
    return clamp(1 - 0.22 * s * s, 0.35, 1);
  }
  /** Friction + pumping + accessories as a mean effective pressure, Pa. */
  function fmep(rpm) {
    const n = rpm / 1000;
    return (0.85 + 0.30 * n + 0.02 * n * n) * 1e5;
  }
  /** Filter smoke number estimate from lambda (0 clean .. 5+ black). */
  function smokeFSN(lambda, rpm) {
    // mixing is poorer at low speed, so the same lambda smokes more when lugging
    const lam = lambda - 0.10 * clamp((1500 - rpm) / 700, 0, 1);
    return clamp(5 * Math.exp(-(lam - 1.0) / 0.14), 0, 8);
  }
  const opacityFromFSN = (fsn) => 100 * (1 - Math.exp(-0.115 * Math.pow(fsn, 1.6)));

  /** Ambient pressure (bar) and temperature (K) at an altitude in metres. */
  function atmosphere(altM, seaLevelC) {
    const p = 1.01325 * Math.pow(1 - 2.25577e-5 * altM, 5.25588);
    const T = 273.15 + seaLevelC - 0.0065 * altM;
    return { p, T };
  }

  // ---------- pump hardware (shared geometry, ASSUMED until measured) ----------
  const PUMP = {
    gain: 10.0,        // mm3/stroke of full-load quantity per mm of follower travel (ASSUMED,
                       // sized from a sibling pump's test plan: about 19 mm3 between no boost and full boost)
    stroke: 10.0,      // mm of pin travel over the cone (measured on a 300Tdi pin by I. Petersen)
    coneDepth: 2.0,    // mm of follower travel over the stroke: the cone runs 9 mm to 5 mm diameter.
                       // Petersen's chart shows 4 mm; a Peugeot pin measured 2.0 mm. UNRESOLVED, measure it.
    eccShift: 0.5,     // mm the follower moves, at every boost level, when the off-centre cone is turned
                       // half a turn (a quarter of the cone travel, the ratio in Petersen's Fig. 5)
    diaArea: 19.6e-4,  // m2, effective diaphragm area (50 mm effective diameter, 70 mm diaphragm)
    springRate: 11e3,  // N/m (ASSUMED: pin fully down at about three quarters of full boost)
    springPreload: 39, // N at zero star-wheel offset (ASSUMED: pin starts to move at 0.2 bar)
    starPitch: 1.0e-3, // m of preload travel per star-wheel turn (M17 x 1.0 thread)
  };
  /** Follower gain from turning the stock pin: 0 deg is the maximum-fuel position, 180 deg the minimum. */
  const rotationShift = (rotDeg) => PUMP.eccShift * (1 + Math.cos((rotDeg * Math.PI) / 180)) / 2;
  /** Depth of the ramp the follower rides: the stock cone, or a purpose-made pin. */
  const hwDepth = (hw) => (hw.depth !== undefined ? hw.depth : PUMP.coneDepth);
  const hwStroke = (hw) => hw.stroke || PUMP.stroke;
  /** Follower travel inward (mm) for a pin position z (mm down from rest). */
  function followerTravel(z, hw) {
    const turned = hw.pinRot !== undefined ? rotationShift(hw.pinRot) : 0;
    return hwDepth(hw) * clamp(z / hwStroke(hw), 0, 1) + turned;
  }
  /** Full-load stop quantity at 1800 rpm (mm3/stroke) for pin position z. */
  function stopQuantity(z, hw) {
    return hw.qBase + PUMP.gain * followerTravel(z, hw);
  }
  /** Pin position that gives a wanted stop quantity (inverse of stopQuantity). */
  function pinForQuantity(q, hw) {
    const span = PUMP.gain * hwDepth(hw);
    return clamp(((q - hw.qBase) / span) * hwStroke(hw), 0, hwStroke(hw));
  }

  /** Stock compensator: where the diaphragm and spring put the pin for a gauge boost (bar). */
  function mechPinPosition(boostBar, m) {
    const preload = Math.max(0, PUMP.springPreload - m.starTurns * PUMP.starPitch * PUMP.springRate);
    const force = boostBar * 1e5 * PUMP.diaArea;
    const z = ((force - preload) / PUMP.springRate) * 1000; // mm
    return clamp(z, m.restStop, PUMP.stroke);
  }

  /** Min-max governor (the 300Tdi's "two-speed" type): it holds the idle speed and cuts fuel at
   *  the top end; in between the pedal sets the quantity directly. Returns mm3/stroke before the stop. */
  function governorDemand(pedal, rpm, type) {
    const idle = 90 * clamp((733 - rpm) / 250, 0, 1);       // idle spring: 720 rpm with no load
    if (type === 'allspeed') {
      // the variable-speed type Petersen's guide describes: the pedal sets a speed, and the
      // governor gives whatever fuel it takes to reach it, so part pedal runs onto the stop
      const n0 = 733 + pedal * (4650 - 733), band = 250 + pedal * 250;
      return Math.max(idle, 90 * clamp((n0 - rpm) / band, 0, 1));
    }
    const topCut = clamp((4650 - rpm) / 500, 0, 1);         // fuel fades from 4150, gone by 4650
    return Math.max(idle, pedal * 78 * topCut);
  }

  // ---------- default set-ups ----------
  const DEFAULTS = {
    // crrAdd (extra rolling resistance off the tarmac) and altAdd (height climbed) come from the drive view
    env: { altitude: 0, seaLevelC: 20, grade: 0, trailerKg: 0, headwind: 0, crrAdd: 0, altAdd: 0 },
    vehicle: {
      massKg: 1850, cdA: 1.85, crr: 0.017, wheelR: 0.385, driveEff: 0.87,
      gears: [3.321, 2.132, 1.397, 1.0, 0.77], transfer: 1.411, axle: 3.54,
    },
    engine: {
      intercoolerEff: 0.72,   // Allisport full-width core
      compEff: 0.68,
      turbo: 'vnt',           // the truck has Allisport's Turbo Technics VGT; 't25' is the factory unit
      boostLimit: 1.25,       // bar gauge, held by the wastegate or the VNT vanes
      governor: 'minmax',     // 'minmax' (workshop manual) or 'allspeed' (Petersen's description)
      exhaust: 'delete',      // the truck has no centre silencer: straight through to the rear box
      exhFrac: 0.355,         // share of fuel energy leaving in the exhaust
    },
    mech: { preset: 'tuned', qBase: 36.4, pinRot: 0, starTurns: 1.5, restStop: 1.5 },
    digi: {
      // max-fuel screw backed out so the pin has authority downward as well as upward,
      // and a purpose-made concentric pin with a longer, deeper ramp than the stock cone
      qBase: 27, depth: 4.0, stroke: 10,
      mode: 'road',
      lambdaMin: 1.32, qMax: 60, egtLimit: 700, lowRpmMargin: 0.10,
      stepperSpeed: 30,       // mm/s
      stepSize: 0.01,         // mm per step
      lambdaTrim: true,
      pumpError: 0,           // % the real pump over-delivers vs the controller's table
      fault: 'none',          // 'none' | 'map' | 'power'
      pedalMap: false, pedalExp: 1.5,                      // limit shaped by pedal position
      spool: false, spoolLambda: 1.18, spoolTime: 1.5,     // short richer burst on a fast stab
    },
  };
  // Exhaust systems. bp is the back-pressure after the turbine at rated flow, in bar: ASSUMED values.
  // The rest is for the sound: how strongly the pipe rings, where the silencers cut off, level, rasp.
  const EXHAUSTS = {
    stock: { label: 'Factory, two silencers', bp: 0.18, pipeR: 0.35, mufFc: 260, exhLvl: 0.7, rasp: 0.8 },
    delete: { label: 'No centre silencer', bp: 0.12, pipeR: 0.62, mufFc: 450, exhLvl: 1.0, rasp: 1.0 },
    straight: { label: 'Straight pipe', bp: 0.06, pipeR: 0.8, mufFc: 1100, exhLvl: 1.5, rasp: 1.35 },
  };
  // C: turbo work per mg of fuel. flowHalf: rpm x pressure ratio where the turbine is half effective.
  const TURBOS = {
    t25: { label: 'Stock T25', C: 0.00888, flowHalf: 2300, limit: 1.0, lag: 1.0 },
    // Allisport ASE04, a Turbo Technics variable-vane unit (Andrew gives it as TT10709).
    // Published: the vanes are moved by a boost-pressure actuator, pre-set to 1.25 bar, and one
    // owner saw peaks above 1.5 bar at low revs. ASSUMED: how early it spools (C, flowHalf, lag)
    // and the size of the overshoot (the vanes stay shut until boost nears the setting, then the
    // actuator takes actLag seconds to catch it, up to overshoot x the setting).
    vnt: { label: 'Turbo Technics VNT', C: 0.0128, flowHalf: 2050, limit: 1.25, lag: 0.7, overshoot: 1.22, actLag: 0.3 },
  };
  const MECH_PRESETS = {
    // Factory: the pin about 100 deg from maximum, as Petersen found his untouched 300Tdi pump.
    stock: { label: 'Factory', qBase: 34.9, pinRot: 100, starTurns: 0, restStop: 0 },
    // Hand-tuned by his recipe: pin turned to maximum, stop screw 1.5 turns in, softer star wheel,
    // and the max-fuel screw up a touch.
    tuned: { label: 'Hand-tuned', qBase: 36.4, pinRot: 0, starTurns: 1.5, restStop: 1.5 },
  };
  const MODES = {
    clean: { label: 'Clean', lambdaMin: 1.50, qMax: 54, egtLimit: 650 },
    road:  { label: 'Road',  lambdaMin: 1.32, qMax: 60, egtLimit: 700 },
    tow:   { label: 'Tow',   lambdaMin: 1.40, qMax: 58, egtLimit: 660 },
    sport: { label: 'Sport', lambdaMin: 1.20, qMax: 66, egtLimit: 720 },
  };

  // ---------- digital controller (what the microcontroller would run) ----------
  class Controller {
    constructor(cfg, hw) {
      this.cfg = cfg; this.hw = hw;
      this.derate = 0; this.trim = 1; this.zCmd = 0; this.qLimit = hw.qBase;
      this.airEst = 0; this.limiter = 'boost'; this.prevMap = 1; this.mapRate = 0;
      this.pedalSlow = 0; this.spoolT = 0; this.assist = 0;
    }
    /** s: {map bar abs, baro, boostLimit, iatK, rpm, egtC, lambda, pedal}. Returns the commanded pin position. */
    update(s, dt) {
      const c = this.cfg;
      this.mapRate += ((s.map - this.prevMap) / dt - this.mapRate) * Math.min(1, dt / 0.2);
      this.prevMap = s.map;
      if (c.fault === 'map') {            // sensor lost: fall back to the off-boost quantity
        this.limiter = 'limp'; this.qLimit = this.hw.qBase; this.zCmd = 0; return 0;
      }
      // 1. air trapped per stroke from speed-density
      const air = volEff(s.rpm) * K.Vcyl * (s.map * 1e5) / (K.R * s.iatK) * 1e6; // mg
      this.airEst = air;
      // 2. smoke limit: never go richer than lambdaMin (more margin when lugging)
      let lamMin = c.lambdaMin + c.lowRpmMargin * clamp((1500 - s.rpm) / 700, 0, 1);
      // 2a. spool assist: a fast stab on the pedal while the turbo is still asleep buys a short,
      //     richer burst to get exhaust energy into the turbine, then the clean floor returns
      this.pedalSlow += (s.pedal - this.pedalSlow) * Math.min(1, dt / 0.35);
      const boostNow = s.map - s.baro;
      if (c.spool && this.spoolT <= 0 && s.pedal > 0.85 && s.pedal - this.pedalSlow > 0.3
          && boostNow < 0.5 * s.boostLimit) this.spoolT = c.spoolTime;
      if (this.spoolT > 0) {
        this.spoolT -= dt;
        if (!c.spool || s.pedal < 0.7 || boostNow > 0.8 * s.boostLimit) this.spoolT = Math.min(this.spoolT, 0.25);
      }
      this.assist = clamp(this.spoolT / 0.25, 0, 1);       // fades out over the last quarter second
      if (this.assist > 0) lamMin += (Math.min(lamMin, c.spoolLambda) - lamMin) * this.assist;
      const qSmoke = air / (K.AFRst * lamMin) / K.rhoFuel;
      // 3. torque limit
      let q = Math.min(qSmoke, c.qMax);
      this.limiter = qSmoke < c.qMax ? (this.assist > 0 ? 'spool' : 'smoke') : 'torque';
      // 3a. pedal map: the limit rises with pedal position, from the pin-up quantity to the ceiling
      if (c.pedalMap) {
        const qWish = this.hw.qBase + (c.qMax - this.hw.qBase) * Math.pow(clamp(s.pedal, 0, 1), c.pedalExp);
        if (qWish < q) { q = qWish; this.limiter = 'pedal'; }
      }
      // 4. EGT protection: back off in proportion over the last 25 C before the limit, and
      //    integrate any excess so it settles on the limit; bleed the integral off when cool again
      if (s.egtC > c.egtLimit) this.derate += 0.10 * (s.egtC - c.egtLimit) * dt;
      else this.derate -= 0.5 * dt;
      this.derate = clamp(this.derate, 0, 30);
      const egtCut = this.derate + 0.22 * Math.max(0, s.egtC - (c.egtLimit - 25));
      if (egtCut > 0.3) { q -= egtCut; this.limiter = 'egt'; }
      this.qLimit = Math.max(q, 0);
      // 5. lambda trim: learn how far the real pump is from the table, only when on the stop
      const onStop = s.pedal > 0.9 && s.rpm < 3900 && s.rpm > 1100 && Math.abs(this.mapRate) < 0.08;
      if (c.lambdaTrim && onStop && this.limiter !== 'egt' && s.lambda < 4) {
        const lamPred = air / (K.AFRst * this.qLimit * K.rhoFuel);
        this.trim = clamp(this.trim + 0.25 * dt * (lamPred / s.lambda - 1), 0.8, 1.25);
      }
      // 6. quantity -> pin position through the calibration table
      const qStop = this.qLimit / this.trim / pumpSpeedFactor(s.rpm);
      this.zCmd = pinForQuantity(qStop, this.hw);
      return this.zCmd;
    }
  }

  // ---------- one complete truck (engine + turbo + pump + vehicle) ----------
  class Rig {
    constructor(kind, world) {
      this.kind = kind; this.world = world;
      this.hw = kind === 'mech' ? world.cfg.mech : world.cfg.digi;
      this.ctrl = kind === 'digi' ? new Controller(world.cfg.digi, this.hw) : null;
      this.reset(0, 0);
    }
    reset(gear, speedMs) {
      const atm = atmosphere(this.world.cfg.env.altitude, this.world.cfg.env.seaLevelC);
      this.gear = gear; this.v = speedMs; this.rpm = 760; this.dist = 0;
      this.boost = 0; this.z = 0; this.zStepAcc = 0; this.vaneCap = 9; this.shiftT = 0; this.nextGear = 0; this.slipRpm = 720;
      this.egtGas = 180; this.egtProbe = 180;
      this.lamSens = 6; this.lamDelay = [];
      this.fuelUsedMg = 0; this.smokeDose = 0; this.egtPeak = 0;
      this.driverI = 0;
      this.out = {};
      if (this.ctrl) {
        const c = this.ctrl;
        c.derate = 0; c.zCmd = 0; c.prevMap = atm.p; c.mapRate = 0; c.pedalSlow = 0; c.spoolT = 0; c.assist = 0;
      }
      if (gear > 0) this.rpm = Math.max(760, this.rpmFromSpeed());
    }
    ratio() {
      const v = this.world.cfg.vehicle;
      return this.gear > 0 ? v.gears[this.gear - 1] * v.transfer * v.axle : 0;
    }
    rpmFromSpeed() {
      return (this.v / this.world.cfg.vehicle.wheelR) * this.ratio() * 60 / (2 * Math.PI);
    }

    step(pedal, dt, fixedRpm) {
      const cfg = this.world.cfg, e = cfg.engine, veh = cfg.vehicle, env = cfg.env;
      const atm = atmosphere(env.altitude + (fixedRpm ? 0 : env.altAdd || 0), env.seaLevelC);
      const rpm = fixedRpm || this.rpm;
      const map = atm.p + this.boost;                 // bar abs
      const PR = map / atm.p;

      // charge air temperature after the intercooler
      const tComp = atm.T * (1 + (Math.pow(PR, 0.286) - 1) / e.compEff);
      const tCharge = atm.T + (1 - e.intercoolerEff) * (tComp - atm.T) + 8;
      const airMg = volEff(rpm) * K.Vcyl * (map * 1e5) / (K.R * tCharge) * 1e6;

      // ---- pin position ----
      if (this.kind === 'mech') {
        this.z = mechPinPosition(this.boost, cfg.mech);
      } else {
        const d = cfg.digi;
        const zCmd = this.ctrl.update({
          map: map, baro: atm.p, boostLimit: e.boostLimit, iatK: tCharge, rpm: rpm,
          egtC: this.egtProbe, lambda: this.lamSens, pedal: pedal,
        }, dt);
        if (d.fault !== 'power') {                    // a dead stepper simply stays where it is
          const maxMove = d.stepperSpeed * dt;
          const target = Math.round(zCmd / d.stepSize) * d.stepSize;
          this.z += clamp(target - this.z, -maxMove, maxMove);
        }
      }

      // ---- injected quantity: governor demand capped by the full-load stop ----
      const errFactor = this.kind === 'digi' ? 1 + cfg.digi.pumpError / 100 : 1;
      const qStop = stopQuantity(this.z, this.hw) * pumpSpeedFactor(rpm) * errFactor;
      const qGov = governorDemand(pedal, rpm, e.governor);
      const q = Math.min(qGov, qStop);                // mm3 per stroke
      const onStop = qGov >= qStop;
      const fuelMg = q * K.rhoFuel;
      const lambda = fuelMg > 0.05 ? clamp(airMg / (fuelMg * K.AFRst), 0.4, 12) : 12;

      // ---- torque ----
      const ce = combustionEff(lambda);
      const imep = etaInd(rpm) * ce * fuelMg * 1e-6 * K.LHV / K.Vcyl;
      // a freer exhaust means less pumping work against the turbine, counted against the factory system
      const ex = EXHAUSTS[e.exhaust] || EXHAUSTS.stock, freer = EXHAUSTS.stock.bp - ex.bp;
      const flowN = rpm * PR / 8000;
      const bmep = imep - fmep(rpm) + 2 * freer * flowN * flowN * 1e5;
      const torque = bmep * K.Vd / (4 * Math.PI);     // N m
      const powerKw = torque * rpm * Math.PI / 30 / 1000;

      // ---- turbo: boost follows exhaust energy with a lag ----
      const tb = TURBOS[e.turbo] || TURBOS.t25;
      const flow = rpm * PR;
      const turbEff = 1 / (1 + Math.pow(tb.flowHalf / flow, 4));
      const X = tb.C * (1 + 0.5 * freer) * turbEff * fuelMg * ce;   // and a little more turbine work
      let lo = 1, hi = 3.5;
      for (let i = 0; i < 22; i++) {
        const mid = 0.5 * (lo + hi);
        if (mid * (Math.pow(mid, 0.286) - 1) < X) lo = mid; else hi = mid;
      }
      let cap = e.boostLimit;
      if (tb.overshoot) {
        const want = this.boost > 0.92 * e.boostLimit ? e.boostLimit : e.boostLimit * tb.overshoot;
        this.vaneCap += (want - this.vaneCap) * Math.min(1, dt / tb.actLag);
        cap = Math.max(e.boostLimit, this.vaneCap);
      }
      const boostSS = Math.min((lo - 1) * atm.p, cap);
      const drive = fuelMg * (rpm / 30) * turbEff;     // mg/s of fuel doing useful turbine work
      const tau = boostSS > this.boost ? (0.25 + 900 / (drive + 250)) * tb.lag : 0.45;
      this.boost += (boostSS - this.boost) * Math.min(1, dt / tau);
      if (this.boost < 0) this.boost = 0;

      // ---- exhaust gas temperature before the turbo ----
      const exhFrac = e.exhFrac + 0.02 * (rpm / 4000) + 0.10 * (1 - ce);
      const dT = fuelMg > 0.05 ? exhFrac * K.LHV / (K.cpExh * (lambda * K.AFRst + 1)) : 0;
      // on the overrun the manifold only sees warm compressed air
      const egtSS = tCharge + Math.max(dT, 95) - 273.15;
      const tauGas = clamp(9000 / (rpm * PR), 1.2, 9);
      this.egtGas += (egtSS - this.egtGas) * Math.min(1, dt / tauGas);
      this.egtProbe += (this.egtGas - this.egtProbe) * Math.min(1, dt / 1.5);

      // ---- wideband sensor: transport delay then a first-order lag ----
      this.lamDelay.push(lambda);
      const delaySteps = Math.round(0.2 / dt);
      const lamArrived = this.lamDelay.length > delaySteps ? this.lamDelay.shift() : this.lamDelay[0];
      this.lamSens += (lamArrived - this.lamSens) * Math.min(1, dt / 0.15);

      // ---- smoke ----
      const fsn = q > 1 ? smokeFSN(lambda, rpm) : 0;
      const opacity = opacityFromFSN(fsn);

      // ---- vehicle ----
      if (!fixedRpm) {
        if (this.gear > 0) {
          const ratio = this.ratio();
          const mass = veh.massKg + env.trailerKg;
          const fDrive = torque * ratio * veh.driveEff / veh.wheelR;
          const air = this.v + env.headwind;
          const rho = 1.2 * (atm.p / 1.01325) * (293 / atm.T);
          const slope = Math.atan(env.grade / 100);
          const fRes = mass * 9.81 * ((veh.crr + (env.crrAdd || 0)) * Math.cos(slope) + Math.sin(slope))
            + 0.5 * rho * veh.cdA * air * Math.abs(air);
          const inertia = 1 + 0.04 + 0.0010 * ratio * ratio * (1850 / mass);
          const brake = this.world.brake * mass * 6;
          let a = (fDrive - fRes - brake) / (mass * inertia);
          this.v = Math.max(0, this.v + a * dt);
          this.accel = a;
          // Pulling away in first, the driver slips the clutch and holds the revs up with the pedal;
          // in the other gears the clutch only slips enough to stop a stall.
          const slipTo = this.gear === 1 ? 720 + 1100 * pedal : 720;
          this.slipRpm += clamp(slipTo - this.slipRpm, -4000 * dt, 3000 * dt);
          this.rpm = Math.max(this.rpmFromSpeed(), this.slipRpm);
        } else {
          this.rpm = clamp(this.rpm + (torque / 0.28) * dt * 30 / Math.PI, 300, 5200);
          const mass = veh.massKg + env.trailerKg;
          this.v = Math.max(0, this.v - (veh.crr * 9.81 + 0.5 * 1.2 * veh.cdA * this.v * this.v / mass) * dt);
          this.accel = 0;
        }
        this.dist += this.v * dt;
      }

      // ---- running totals ----
      const fuelRate = fuelMg * rpm / 30;              // mg/s
      this.fuelUsedMg += fuelRate * dt;
      this.smokeDose += Math.max(0, opacity - 15) * dt; // visible-smoke seconds x opacity
      if (this.egtProbe > this.egtPeak) this.egtPeak = this.egtProbe;

      const o = this.out;
      o.rpm = rpm; o.speedKmh = this.v * 3.6; o.gear = this.gear; o.pedal = pedal;
      o.boost = this.boost; o.map = map; o.iatC = tCharge - 273.15;
      o.q = q; o.qStop = qStop; o.qGov = qGov; o.onStop = onStop; o.z = this.z;
      o.follower = followerTravel(this.z, this.hw);
      o.lambda = lambda; o.lambdaSens = this.lamSens; o.airMg = airMg;
      o.torque = torque; o.powerKw = powerKw;
      o.egt = this.egtProbe; o.egtGas = this.egtGas;
      o.fsn = fsn; o.opacity = opacity;
      o.fuelLph = fuelRate * 3.6 / K.rhoFuel / 1000;
      o.bsfc = powerKw > 1 ? (fuelRate * 3.6) / powerKw : 0;  // g/kWh
      o.accel = this.accel || 0; o.pr = PR; o.assist = 0;
      if (this.ctrl) {
        o.zCmd = this.ctrl.zCmd; o.qLimit = this.ctrl.qLimit; o.limiter = this.ctrl.limiter;
        o.trim = this.ctrl.trim; o.derate = this.ctrl.derate; o.airEst = this.ctrl.airEst; o.assist = this.ctrl.assist;
      } else {
        o.zCmd = this.z; o.qLimit = qStop; o.limiter = 'boost'; o.trim = 1; o.derate = 0; o.airEst = airMg;
      }
      return o;
    }
  }

  // ---------- scenarios ----------
  // Each returns {pedal, gear?} for a rig at time t. hold(v) is a driver holding a road speed.
  /** A driver working the lever in Free drive: up when the revs are high for the pedal, down when
   *  they sag, a kick-down for a floored pedal, and half a second off the pedal for every change. */
  function autoShift(w, rig, dt, pedal) {
    const p = pedal === undefined ? w.manual.pedal : pedal, g = w.cfg.vehicle.gears;
    if (rig.gear === 0) return { pedal: p, gear: 1 };
    if (rig.shiftT > 0) {
      rig.shiftT -= dt;
      if (rig.shiftT <= 0.25 && rig.nextGear) { const to = rig.nextGear; rig.nextGear = 0; return { pedal: 0, gear: to }; }
      return { pedal: 0, gear: rig.gear };
    }
    const rpmIn = (to) => rig.rpm * g[to - 1] / g[rig.gear - 1];
    const up = 2000 + 1700 * p, down = 1150 + 250 * p;
    // On a climb the driver reads the load as well as the revs: no change up while the truck has stopped
    // gaining speed with the pedal down, and with the pedal on the floor the lowest gear that stays
    // under 3300 rpm (so 5th is dropped below about 96 km/h, 4th below about 68).
    const a = rig.accel || 0, hold = p > 0.6 && a < 0.12 && rig.rpm < 4150;
    let want = 0;
    if (rig.rpm > up && rig.gear < 5 && rpmIn(rig.gear + 1) > 1100 && !hold) want = rig.gear + 1;
    else if (rig.gear > 1 && (rig.rpm < down || (p > 0.9 && rpmIn(rig.gear - 1) < 3300))) want = rig.gear - 1;
    if (want) { rig.shiftT = 0.5; rig.nextGear = want; return { pedal: 0, gear: rig.gear }; }
    return { pedal: p, gear: rig.gear };
  }
  function holdSpeed(rig, targetMs, dt) {
    const err = targetMs - rig.v;
    rig.driverI = clamp(rig.driverI + err * 0.08 * dt, 0, 1);
    return clamp(0.25 * err + rig.driverI, 0, 1);
  }
  const speedAt = (cfg, gear, rpm) => {
    const v = cfg.vehicle;
    return rpm * 2 * Math.PI / 60 / (v.gears[gear - 1] * v.transfer * v.axle) * v.wheelR;
  };
  const SCENARIOS = {
    pull3: {
      label: 'Third-gear pull', duration: 22, floorAt: 3, goal: { rpm: 4000, text: '1300 to 4000 rpm' },
      blurb: 'Cruise at 1300 rpm in 3rd, floor it at 3 s and hold to 4000 rpm.',
      setup: (w) => ({ gear: 3, v: speedAt(w.cfg, 3, 1300) }),
      drive: (w, rig, t, dt) => {
        if (t < 3) return { pedal: holdSpeed(rig, speedAt(w.cfg, 3, 1300), dt) };
        return { pedal: rig.rpm < 4000 && !rig.lifted ? 1 : (rig.lifted = true, 0) };
      },
    },
    launch: {
      label: 'Standing start to top speed', duration: 75, floorAt: 2, goal: { kmh: 100, text: '0 to 100 km/h' },
      blurb: 'From a dead stop: pedal to the floor at 2 s, then up through all five gears to top speed.',
      setup: () => ({ gear: 1, v: 0 }),
      drive: (w, rig, t, dt) => {
        w.brake = t < 2 ? 1 : 0;
        return t < 2 ? { pedal: 0, gear: 1 } : autoShift(w, rig, dt, 1);
      },
    },
    lug4: {
      label: 'Lugging stab (smoke test)', duration: 20, floorAt: 3, goal: { rpm: 2500, text: '1150 to 2500 rpm' },
      blurb: '4th gear at 1150 rpm, pedal to the floor at 3 s. The classic black-puff case.',
      setup: (w) => ({ gear: 4, v: speedAt(w.cfg, 4, 1150) }),
      drive: (w, rig, t, dt) => ({ pedal: t < 3 ? holdSpeed(rig, speedAt(w.cfg, 4, 1150), dt) : 1 }),
    },
    half: {
      label: 'Half pedal in 3rd', duration: 20, floorAt: 3, goal: { rpm: 2400, text: '1300 to 2400 rpm' },
      blurb: 'Cruise at 1300 rpm in 3rd, then hold half pedal. Try it with the all-speed governor and the pedal map.',
      setup: (w) => ({ gear: 3, v: speedAt(w.cfg, 3, 1300) }),
      drive: (w, rig, t, dt) => ({ pedal: t < 3 ? holdSpeed(rig, speedAt(w.cfg, 3, 1300), dt) : 0.5 }),
    },
    overtake: {
      label: 'Overtake in 5th', duration: 30, floorAt: 4, goal: { kmh: 110, text: '80 to 110 km/h' },
      blurb: 'Hold 80 km/h in 5th, floor it at 4 s.',
      setup: () => ({ gear: 5, v: 80 / 3.6 }),
      drive: (w, rig, t, dt) => ({ pedal: t < 4 ? holdSpeed(rig, 80 / 3.6, dt) : 1 }),
    },
    tow: {
      label: 'Towing up a hot mountain grade', duration: 90, floorAt: 0,
      blurb: '1500 kg trailer, 7 % grade at 1800 m on a 35 °C day, 3rd gear, pedal down for 90 s. Watch the EGT.',
      env: { grade: 7, trailerKg: 1500, altitude: 1800, seaLevelC: 35 },
      setup: (w) => ({ gear: 3, v: speedAt(w.cfg, 3, 2800) }),
      drive: () => ({ pedal: 1 }),
    },
    pass: {
      label: 'Third-gear pull at 3000 m', duration: 24, floorAt: 3, goal: { rpm: 4000, text: '1300 to 4000 rpm' },
      blurb: 'The same pull on a mountain pass. Thin air, same off-boost fuel on the stock pump.',
      env: { altitude: 3000, seaLevelC: 20 },
      setup: (w) => ({ gear: 3, v: speedAt(w.cfg, 3, 1300) }),
      drive: (w, rig, t, dt) => {
        if (t < 3) return { pedal: holdSpeed(rig, speedAt(w.cfg, 3, 1300), dt) };
        return { pedal: rig.rpm < 4000 && !rig.lifted ? 1 : (rig.lifted = true, 0) };
      },
    },
    free: {
      label: 'Free drive', duration: Infinity,
      blurb: 'You have the pedal, the gear lever and the road. Click the drive view and use W A S D, or let the autopilot keep to the loop.',
      setup: () => ({ gear: 1, v: 0 }),
      // manual.cut is the autopilot lifting off for a bend (0 to 1)
      drive: (w, rig, t, dt) => {
        const p = w.manual.pedal * (1 - (w.manual.cut || 0));
        return w.manual.auto ? autoShift(w, rig, dt, p) : { pedal: p, gear: w.manual.gear };
      },
    },
  };

  // ---------- world: both rigs, one clock ----------
  class World {
    constructor() {
      this.cfg = JSON.parse(JSON.stringify(DEFAULTS));
      this.manual = { pedal: 0.3, gear: 3, auto: true, cut: 0 };
      this.brake = 0;
      this.dt = 0.005;
      this.rigs = { mech: new Rig('mech', this), digi: new Rig('digi', this) };
      this.load('pull3');
    }
    setMechPreset(name) {
      const p = MECH_PRESETS[name]; if (!p) return;
      Object.assign(this.cfg.mech, { preset: name, qBase: p.qBase, pinRot: p.pinRot, starTurns: p.starTurns, restStop: p.restStop });
    }
    setTurbo(name) {
      if (!TURBOS[name]) return;
      this.cfg.engine.turbo = name; this.cfg.engine.boostLimit = TURBOS[name].limit;
    }
    setMode(name) {
      const m = MODES[name]; if (!m) return;
      const d = this.cfg.digi;
      d.mode = name; d.lambdaMin = m.lambdaMin; d.qMax = m.qMax; d.egtLimit = m.egtLimit;
    }
    load(name) {
      const sc = SCENARIOS[name];
      this.scenarioName = name; this.scenario = sc; this.t = 0; this.done = false; this.brake = 0; this.manual.cut = 0;
      const base = DEFAULTS.env;
      const keep = name === 'free' ? this.cfg.env : base;
      Object.assign(this.cfg.env, base, keep, sc.env || {});
      const s = sc.setup(this);
      for (const k of ['mech', 'digi']) {
        const r = this.rigs[k];
        r.lifted = false; r.goalT = null; r.reset(s.gear, s.v);
        if (name === 'free') { this.manual.gear = s.gear; }
        // settle the turbo and exhaust at the starting cruise so the run begins in steady state
        for (let i = 0; i < 1200; i++) {
          const p = holdSpeed(r, s.v, this.dt);
          r.step(p, this.dt); r.v = s.v; r.rpm = Math.max(760, r.rpmFromSpeed());
        }
        r.fuelUsedMg = 0; r.smokeDose = 0; r.dist = 0; r.egtPeak = r.egtProbe;
      }
    }
    step() {
      if (this.done) return;
      for (const k of ['mech', 'digi']) {
        const r = this.rigs[k];
        const cmd = this.scenario.drive(this, r, this.t, this.dt);
        if (cmd.gear !== undefined && cmd.gear !== r.gear) {
          r.gear = cmd.gear;
          if (r.gear > 0) r.rpm = Math.max(720, r.rpmFromSpeed());
        }
        r.step(cmd.pedal, this.dt);
        const g = this.scenario.goal;
        if (g && r.goalT === null && ((g.rpm && r.rpm >= g.rpm) || (g.kmh && r.v * 3.6 >= g.kmh))) {
          r.goalT = this.t - this.scenario.floorAt;
        }
      }
      this.t += this.dt;
      if (this.t >= this.scenario.duration) this.done = true;
    }
  }

  /** Steady full-load sweep on a dyno: holds each speed until boost and EGT settle. */
  function dynoSweep(world, kind, rpms, steps, dt) {
    steps = steps || 6000; dt = dt || 0.01;
    const rig = new Rig(kind, world);
    const rows = [];
    for (const rpm of rpms) {
      rig.gear = 0; rig.boost = 0.3; rig.egtGas = 500; rig.egtProbe = 500; rig.lamDelay = [];
      if (rig.ctrl) { rig.ctrl.derate = 0; rig.ctrl.trim = 1; }
      let o;
      for (let i = 0; i < steps; i++) o = rig.step(1, dt, rpm);
      rows.push({
        rpm, torque: o.torque, powerKw: o.powerKw, boost: o.boost, q: o.q,
        lambda: o.lambda, egt: o.egtGas, opacity: o.opacity, bsfc: o.bsfc,
      });
    }
    return rows;
  }

  const api = {
    K, PUMP, DEFAULTS, MODES, MECH_PRESETS, TURBOS, EXHAUSTS, SCENARIOS, World, Rig, Controller, dynoSweep,
    volEff, pumpSpeedFactor, combustionEff, smokeFSN, opacityFromFSN, atmosphere,
    rotationShift, hwDepth, hwStroke, followerTravel, stopQuantity, pinForQuantity, mechPinPosition, governorDemand,
    interp, clamp,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.VESim = api;
})(typeof window !== 'undefined' ? window : globalThis);

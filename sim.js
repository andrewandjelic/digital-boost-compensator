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
  // How the delivered quantity at a fixed collar stop changes with speed, as a test bench measures it.
  // MEASURED from Bosch's test-specification sheet for this pump (0 460 414 098, VE4/11F2000R509,
  // sheet "Rover", edition 02.94), full load with 1000 hPa on the compensator: 61.6 to 66.6 at
  // 1800 engine rpm, 66.5 to 67.5 at 2800, 64 to 68 at 4000 (the sheet gives pump speeds, half of
  // these). Below 1800 the sheet has no full-load figure: ASSUMED.
  const QN_N = [600, 1000, 1400, 1800, 2400, 2800, 3400, 4000, 4600];
  const QN_V = [0.90, 0.95, 0.985, 1.00, 1.03, 1.045, 1.04, 1.03, 1.02];
  // Share of the bench quantity that does useful work in the engine as speed rises. ASSUMED, fitted
  // so the factory set-up still gives the published torque curve (265 N m at 1800, 83 kW at 4000):
  // with the bench quantities taken whole the engine would need 320 g/kWh at rated power and an
  // exhaust far hotter than a stock engine shows. Whether the missing fuel is not delivered through
  // real injectors at speed or burns too late to count is not known; the model treats it as not
  // delivered. A logged full-throttle pull (lambda, boost, EGT) would settle it.
  const EN_N = [1800, 2000, 2400, 2800, 3200, 3600, 4000, 4600];
  const EN_V = [1.00, 0.975, 0.937, 0.90, 0.875, 0.848, 0.816, 0.79];

  const volEff = (rpm) => interp(VE_N, VE_V, rpm);
  const etaInd = (rpm) => interp(ETA_N, ETA_V, rpm);
  const benchSpeedFactor = (rpm) => interp(QN_N, QN_V, rpm);
  const engineShare = (rpm) => interp(EN_N, EN_V, rpm);
  /** Delivered quantity in the engine at a fixed stop, relative to the bench figure at 1800 rpm. */
  const pumpSpeedFactor = (rpm) => benchSpeedFactor(rpm) * engineShare(rpm);

  /** Fraction of the injected fuel that burns at all, falling off when short of air. */
  function combustionEff(lambda) {
    const s = clamp((1.45 - lambda) / 0.45, 0, 1.6);
    return clamp(1 - 0.22 * s * s, 0.35, 1);
  }
  /** How much of its work the burned fuel still gives as the quantity rises: a long injection burns
   *  later in the stroke. ASSUMED shape, sized so Bosch's full-load quantity at 1800 rpm (64 mm3)
   *  gives the factory 265 N m. It leaves a part-load cruise (about 33 mm3) alone, and it keeps
   *  falling past the factory quantity, so more fuel gives less and less. */
  function loadEff(q) {
    return 1 - 0.11 * clamp((q - 34) / 30, 0, 1.6);
  }
  /** Friction + pumping + accessories as a mean effective pressure, Pa. */
  function fmep(rpm) {
    const n = rpm / 1000;
    // Past the governed speed (only gravity or a wrong gear can drive it there) the losses climb
    // steeply: valves starting to float, the pump and the fan. ASSUMED shape; it has no effect below 4800.
    const over = rpm > 4800 ? 3.0 * Math.pow((rpm - 4800) / 700, 2) : 0;
    return (0.85 + 0.30 * n + 0.02 * n * n + over) * 1e5;
  }
  /** How much richer a mixture acts, for smoke, when the engine turns slowly. */
  function lugPenalty(rpm, k) {
    const deep = clamp((1200 - rpm) / 500, 0, 1);
    return k * (clamp((1500 - rpm) / 700, 0, 1) + 3.2 * deep * deep);
  }
  /** Filter smoke number estimate from lambda (0 clean .. 5+ black). */
  function smokeFSN(lambda, rpm) {
    // Mixing is poorer at low speed, so the same lambda smokes more when lugging. Below about 1200 rpm
    // it gets much worse: the pump's injection pressure falls with its speed and the spray goes coarse.
    // (ASSUMED shape, set from Andrew's account: lug it hard at low revs and it pours smoke.)
    const lam = lambda - lugPenalty(rpm, 0.10);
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
    stroke: 7.0,       // mm the pin travels between its stops. MEASURED: "LDA stroke 7.0 mm" on Bosch's
                       // test sheet for this pump. The nylon spacer under the diaphragm is chosen to
                       // give it (Bosch repair instructions: spacer height = gap measured - stroke).
    coneLen: 10.0,     // mm of pin the cone runs over (measured on a 300Tdi pin by I. Petersen)
    coneDepth: 2.0,    // mm of follower travel over the whole cone: it runs 9 mm to 5 mm diameter.
                       // Petersen's chart shows 4 mm; a Peugeot pin measured 2.0 mm. UNRESOLVED, measure it.
    gain: 18.4,        // mm3/stroke of full-load quantity per mm of follower travel. Only the product
                       // with the cone's slope is MEASURED: the sheet gives 36 to 37 with no boost and
                       // 66.5 to 67.5 with full boost, which is 25.7 mm3 over the 7 mm stroke at one
                       // speed. If the cone is really 4 mm deep the gain is half this.
    eccShift: 0.5,     // mm the follower moves, at every boost level, when the off-centre cone is turned
                       // half a turn (a quarter of the cone travel, the ratio in Petersen's Fig. 5)
    diaArea: 19.6e-4,  // m2, effective diaphragm area (50 mm effective diameter, 70 mm diaphragm)
    springRate: 10.7e3, // N/m and
    springPreload: 19.6, // N at zero star-wheel offset. One point is MEASURED (the sheet's setting
                       // point: 51 to 52 mm3 at 300 hPa, so the pin is about half way down there);
                       // that the pin starts to move at 0.1 bar is ASSUMED. Full travel at 0.48 bar.
    starPitch: 1.0e-3, // m of preload travel per star-wheel turn (M17 x 1.0 thread)
  };
  // The min-max governor's top end, MEASURED from the same sheet (full lever, 1000 hPa): 64 to 68
  // at 4000 engine rpm, 55 to 59 at 4200, 7 to 17 at 4800, 0 to 3 at 5200. The flyweights start to
  // pull the collar back at about 4080 rpm and take off about 0.075 mm3 for every rpm past it.
  const GOV = { breakRpm: 4080, slope: 0.075, pedalQ: 90 };
  /** mm3 the governor takes off the delivery past its break-away speed. */
  const governorCut = (rpm) => GOV.slope * Math.max(0, rpm - GOV.breakRpm);
  /** Follower gain from turning the stock pin: 0 deg is the maximum-fuel position, 180 deg the minimum. */
  const rotationShift = (rotDeg) => PUMP.eccShift * (1 + Math.cos((rotDeg * Math.PI) / 180)) / 2;
  /** Travel between the pin's stops: the stock 7 mm (less spacer means more, up to the cone's end),
   *  or a purpose-made pin's own. */
  const hwStroke = (hw) => (hw.depth !== undefined ? hw.stroke || 10 : Math.min(hw.stroke || PUMP.stroke, PUMP.coneLen));
  /** mm the follower moves per mm of pin: the stock cone, or a purpose-made ramp. */
  const hwSlope = (hw) => (hw.depth !== undefined ? hw.depth / hwStroke(hw) : PUMP.coneDepth / PUMP.coneLen);
  /** Follower travel over the whole stroke. */
  const hwDepth = (hw) => hwSlope(hw) * hwStroke(hw);
  /** Follower travel inward (mm) for a pin position z (mm down from rest). */
  function followerTravel(z, hw) {
    const turned = hw.pinRot !== undefined ? rotationShift(hw.pinRot) : 0;
    return hwSlope(hw) * clamp(z, 0, hwStroke(hw)) + turned;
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
    return clamp(z, Math.min(m.restStop, hwStroke(m)), hwStroke(m));
  }

  /** Min-max governor (the 300Tdi's "two-speed" type): it holds the idle speed and cuts fuel at
   *  the top end; in between the pedal sets the quantity directly. Returns mm3/stroke before the
   *  stop and before the top-end cut (governorCut), which comes off both. */
  function governorDemand(pedal, rpm, type) {
    const idle = 90 * clamp((733 - rpm) / 250, 0, 1);       // idle spring: 720 rpm with no load
    if (type === 'allspeed') {
      // the variable-speed type Petersen's guide describes: the pedal sets a speed, and the
      // governor gives whatever fuel it takes to reach it, so part pedal runs onto the stop
      const n0 = 733 + pedal * (4650 - 733), band = 250 + pedal * 250;
      return Math.max(idle, 90 * clamp((n0 - rpm) / band, 0, 1));
    }
    return Math.max(idle, pedal * GOV.pedalQ);
  }
  /** What a test bench would collect (mm3/stroke) from a mechanical set-up at full lever: the check
   *  against Bosch's sheet. boostBar is the pressure on the compensator. */
  function benchDelivery(m, rpm, boostBar) {
    return Math.max(0, stopQuantity(mechPinPosition(boostBar, m), m) * benchSpeedFactor(rpm) - governorCut(rpm));
  }

  // ---------- default set-ups ----------
  const DEFAULTS = {
    // crrAdd (extra rolling resistance off the tarmac) and altAdd (height climbed) come from the drive view.
    // So does trac: what the tyres can take right now (chassis.js). Without it the tyres never slip.
    env: { altitude: 0, seaLevelC: 20, grade: 0, trailerKg: 0, headwind: 0, crrAdd: 0, altAdd: 0, wet: 0, trac: null },
    vehicle: {
      trim: 'factory', massKg: 1850, cdA: 1.85, crr: 0.017, crrV: 0, wheelR: 0.385, driveEff: 0.87,
      // Defender R380 five-speed (the diesel box: 3.692 first; 3.321 is the V8 / Discovery first gear),
      // LT230 transfer box (1.410 high, 3.320 low) and 3.54 axles
      gears: [3.692, 2.132, 1.397, 1.0, 0.77], reverse: 3.429, transfer: 1.410, transferLow: 3.320, axle: 3.54,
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
    // stroke: travel between the pin's stops, set by the nylon spacer (7.0 as Bosch builds it; a
    // thinner spacer, or none, lets the pin go further down the cone)
    mech: { preset: 'tuned', qBase: 36.1, pinRot: 0, starTurns: 1.5, restStop: 1.5, stroke: 7.0 },
    digi: {
      // max-fuel screw backed out so the pin has authority downward as well as upward,
      // and a purpose-made concentric pin with a longer, deeper ramp than the stock cone
      // (27 mm3 with the pin up, about 86 with it down, at 1800 rpm on the bench)
      qBase: 27, depth: 3.2, stroke: 10,
      mode: 'road',
      lambdaMin: 1.32, qMax: 68, egtLimit: 700, lowRpmMargin: 0.10,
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
  // The truck's body and tyres. Factory is what the published figures belong to. Dressed is Andrew's:
  // his wind-tunnel study (corrected for blockage) gave Cd 0.66 bare and 0.75 with the snorkel, A-bar,
  // light bar and roof gear, on 2.8 m2. ASSUMED: 80 kg of fittings, and all-terrain tyres that roll
  // harder, more so with speed (crr x (1 + crrV x (v / 36 m/s)^2)).
  const TRIMS = {
    factory: { label: 'Factory', massKg: 1850, cdA: 1.85, crr: 0.017, crrV: 0 },
    dressed: { label: 'As driven', massKg: 1930, cdA: 2.10, crr: 0.020, crrV: 0.35 },
  };
  // N m the clutch passes while it slips after being dumped (ASSUMED: about 1.5 x the engine's best).
  // Enough to break the tyres loose in first gear, not in second: there the truck lurches and bogs.
  const CLUTCH_T = 440;
  // Everything that turns with the crankshaft, kg m2. ASSUMED from the parts: a 14.5 kg flywheel (0.23),
  // the clutch cover (0.08), crankshaft and damper (0.06), and the alternator, fan and pumps through
  // their belts (0.03). It was 0.28 until Andrew found the engine revved too quickly (2026-11-29).
  const ENGINE_I = 0.40;
  const MECH_PRESETS = {
    // Factory: the pin about 100 deg from maximum, as Petersen found his untouched 300Tdi pump, and
    // the max-fuel screw where Bosch's sheet puts it (36.5 mm3 with no boost at 1000 rpm, 67 with
    // full boost at 2800, on the bench).
    stock: { label: 'Factory', qBase: 34.6, pinRot: 100, starTurns: 0, restStop: 0, stroke: 7.0 },
    // Hand-tuned by his recipe: pin turned to maximum, stop screw 1.5 turns in, softer star wheel,
    // and the max-fuel screw up a touch. The spacer is left alone.
    tuned: { label: 'Hand-tuned', qBase: 36.1, pinRot: 0, starTurns: 1.5, restStop: 1.5, stroke: 7.0 },
  };
  // The ceilings are quantities in the engine. Road sits where the hand-tuned pump peaks.
  const MODES = {
    clean: { label: 'Clean', lambdaMin: 1.50, qMax: 61, egtLimit: 650 },
    road:  { label: 'Road',  lambdaMin: 1.32, qMax: 68, egtLimit: 700 },
    tow:   { label: 'Tow',   lambdaMin: 1.40, qMax: 65, egtLimit: 660 },
    sport: { label: 'Sport', lambdaMin: 1.20, qMax: 74, egtLimit: 720 },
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
      let lamMin = c.lambdaMin + lugPenalty(s.rpm, c.lowRpmMargin);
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
      // wheel speed at the tyre tread (differs from v only while the tyres spin or drag), and the clutch
      this.vw = speedMs; this.spin = false; this.spinDir = 0; this.fTyre = 0;
      this.dump = false; this.dumpT = 0; this.wasKey = false; this.declutch = false; this.baulk = 0; this.upT = 0;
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
    /** Engine turns per wheel turn: gear (-1 is reverse) x transfer box (high or low range) x axle. */
    ratio() {
      const v = this.world.cfg.vehicle, g = this.gear;
      if (!g) return 0;
      return (g < 0 ? v.reverse : v.gears[g - 1]) * (this.world.manual.low ? v.transferLow : v.transfer) * v.axle;
    }
    rpmFromSpeed() {
      return (Math.abs(this.vw) / this.world.cfg.vehicle.wheelR) * this.ratio() * 60 / (2 * Math.PI);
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
      // The stop and the pedal both give bench quantities; past its break-away speed the governor
      // takes the same amount off either, and the engine gets its share of what is left.
      const errFactor = this.kind === 'digi' ? 1 + cfg.digi.pumpError / 100 : 1;
      const cut = e.governor === 'allspeed' ? 0 : governorCut(rpm), share = engineShare(rpm);
      const qStop = Math.max(0, stopQuantity(this.z, this.hw) * benchSpeedFactor(rpm) * errFactor - cut) * share;
      const qGov = Math.max(0, governorDemand(pedal, rpm, e.governor) - cut) * share;
      const q = Math.min(qGov, qStop);                // mm3 per stroke
      const onStop = qGov >= qStop;
      const fuelMg = q * K.rhoFuel;
      const lambda = fuelMg > 0.05 ? clamp(airMg / (fuelMg * K.AFRst), 0.4, 12) : 12;

      // ---- torque ----
      // ce: the fuel that burns and gives its work (combustion completeness x how late it burns)
      const ce = combustionEff(lambda) * loadEff(q);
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
      const exhFrac = e.exhFrac + 0.02 * (rpm / 4000) + 0.10 * (1 - combustionEff(lambda));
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
      if (!fixedRpm && env.trac) this.stepTraction(pedal, torque, dt, atm, env.trac);
      else if (!fixedRpm) {
        if (this.gear > 0) {
          const ratio = this.ratio();
          const mass = veh.massKg + env.trailerKg;
          // on the overrun the wheels turn the engine, so the driveline's losses add to the braking
          const fDrive = torque >= 0 ? torque * ratio * veh.driveEff / veh.wheelR : torque * ratio / (veh.driveEff * veh.wheelR);
          const air = this.v + env.headwind;
          const rho = 1.2 * (atm.p / 1.01325) * (293 / atm.T);
          const slope = Math.atan(env.grade / 100);
          const crr = (veh.crr + (env.crrAdd || 0)) * (1 + (veh.crrV || 0) * Math.pow(this.v / 36, 2));
          const fRes = mass * 9.81 * (crr * Math.cos(slope) + Math.sin(slope))
            + 0.5 * rho * veh.cdA * air * Math.abs(air);
          const inertia = 1 + 0.04 + ENGINE_I * ratio * ratio / (veh.wheelR * veh.wheelR * mass);
          const brake = this.world.brake * mass * 6;
          let a = (fDrive - fRes - brake) / (mass * inertia);
          this.v = Math.max(0, this.v + a * dt);
          this.accel = a;
          // Pulling away in first, the driver slips the clutch and holds the revs up with the pedal;
          // in the other gears the clutch only slips enough to stop a stall.
          const slipTo = this.gear === 1 ? 720 + 1100 * pedal : 720;
          this.slipRpm += clamp(slipTo - this.slipRpm, -4000 * dt, 3000 * dt);
          this.vw = this.v;
          this.rpm = Math.max(this.rpmFromSpeed(), this.slipRpm);
        } else {
          this.rpm = clamp(this.rpm + (torque / ENGINE_I) * dt * 30 / Math.PI, 300, 5200);
          const mass = veh.massKg + env.trailerKg;
          this.v = Math.max(0, this.v - (veh.crr * 9.81 + 0.5 * 1.2 * veh.cdA * this.v * this.v / mass) * dt);
          this.vw = this.v;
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
      o.wheelKmh = this.vw * 3.6; o.overRev = rpm > 4750; o.low = !!this.world.manual.low;
      if (this.ctrl) {
        o.zCmd = this.ctrl.zCmd; o.qLimit = this.ctrl.qLimit; o.limiter = this.ctrl.limiter;
        o.trim = this.ctrl.trim; o.derate = this.ctrl.derate; o.airEst = this.ctrl.airEst; o.assist = this.ctrl.assist;
      } else {
        o.zCmd = this.z; o.qLimit = qStop; o.limiter = 'boost'; o.trim = 1; o.derate = 0; o.airEst = airMg;
      }
      return o;
    }

    /** Free drive on the drive view's land. Speed is signed (reverse is gear -1), there is a clutch, and
     *  the tyres can spin or drag. The chassis model (chassis.js) says each step what they can take:
     *  tr.cap before they break loose, tr.slide while they slip, tr.brake from the wheel brakes (always
     *  against the motion) and tr.fx from cornering. Engine speed follows the wheels, not the road. */
    stepTraction(pedal, torque, dt, atm, tr) {
      const w = this.world, veh = w.cfg.vehicle, env = w.cfg.env, man = w.manual;
      const ratio = this.ratio(), dir = this.gear < 0 ? -1 : 1, R = veh.wheelR;
      const mass = veh.massKg + env.trailerKg;
      const rho = 1.2 * (atm.p / 1.01325) * (293 / atm.T), air = this.v + env.headwind;
      const slope = Math.atan(env.grade / 100);
      const crr = (veh.crr + (env.crrAdd || 0)) * (1 + (veh.crrV || 0) * Math.pow(this.v / 36, 2));
      const fFree = -mass * 9.81 * Math.sin(slope) - 0.5 * rho * veh.cdA * air * Math.abs(air) + (tr.fx || 0);
      const fDrag = mass * 9.81 * crr * Math.cos(slope) + (tr.brake || 0);
      const mW = 0.04 * mass;                                              // wheels and shafts, as mass at the tread
      const kin = Math.max(0, dir * this.vw) * ratio * 30 / (Math.PI * R); // the engine speed the wheels ask for
      // Braking with the pedal up, the driver puts the clutch down as the revs come near idle, as anyone
      // does. Without that the idle governor fights the brakes, and in low first it wins: the engine
      // pushes the truck on through its own brakes. The clutch comes up again with the pedal.
      if (w.brake > 0.3 && pedal < 0.03 && (kin < 850 || Math.abs(this.v) < 0.6)) this.declutch = true;
      else if (pedal > 0.03) this.declutch = false;
      const key = man.clutch > 0.5 && this.gear !== 0;
      let fD = 0, mE = 0;                                                  // drive at the tread, and the engine's inertia there
      if (this.gear === 0 || key || this.declutch) {
        this.rpm = clamp(this.rpm + (torque / ENGINE_I) * dt * 30 / Math.PI, 300, 5200);
        this.slipRpm = this.rpm; this.wasKey = key; this.dump = false;
      } else {
        if (this.wasKey) { this.wasKey = false; this.dump = Math.abs(this.rpm - kin) > 150; this.dumpT = 0; }
        if (this.dump) {
          // The clutch pedal came up with the engine and the wheels at different speeds: the clutch drags
          // them together with all the torque it can carry, and the flywheel pays for it.
          this.dumpT += dt;
          const d0 = this.rpm - kin, Tc = CLUTCH_T * Math.min(1, this.dumpT / 0.05) * Math.sign(d0);
          this.rpm = clamp(this.rpm + ((torque - Tc) / ENGINE_I) * dt * 30 / Math.PI, 300, 5200);
          fD = dir * Tc * ratio * veh.driveEff / R;
          this.slipRpm = this.rpm;
          if ((this.rpm - kin) * d0 <= 0 || Math.abs(this.rpm - kin) < 40) this.dump = false;
        } else {
          // Engaged. Below 660 rpm the clutch slips rather than stall; between there and 733 the idle
          // spring adds fuel as the revs sag, so the truck pulls away and crawls with the pedal up.
          // (The launch revs only come up past a tenth of the pedal. Below that the engine is left to
          // sag on to its idle spring, so a little pedal never gives less pull than none: it crawls.)
          const slipTo = Math.abs(this.gear) === 1 ? 660 + 1160 * clamp((pedal - 0.1) / 0.9, 0, 1) : 660;
          this.slipRpm += clamp(slipTo - this.slipRpm, -4000 * dt, 3000 * dt);
          this.rpm = Math.max(kin, this.slipRpm);
          fD = dir * (torque >= 0 ? torque * ratio * veh.driveEff / R : torque * ratio / (veh.driveEff * R));
          mE = ENGINE_I * ratio * ratio / (R * R);
        }
      }
      const mRot = mW + mE, v0 = this.v;
      let Ft, vNew;
      if (!this.spin) {
        const a = (fD + fFree) / (mass + mRot);
        Ft = fD - mRot * a;                                                // what the tyres must carry to keep rolling
        if (Math.abs(Ft) > tr.cap) { this.spin = true; this.spinDir = Math.sign(Ft); }
      }
      if (this.spin) {
        const rel = this.vw - v0, sd = Math.abs(rel) > 0.03 ? Math.sign(rel) : this.spinDir;
        Ft = sd * tr.slide;
        this.vw += (fD - Ft) / mRot * dt;
        vNew = v0 + (Ft + fFree) / mass * dt;
        const dv = fDrag / mass * dt;
        vNew = Math.abs(vNew) <= dv ? 0 : vNew - Math.sign(vNew) * dv;
        if ((this.vw - vNew) * sd <= 0) { this.vw = vNew; this.spin = false; }   // the tread has met the road again
      } else {
        vNew = v0 + (fD + fFree) / (mass + mRot) * dt;
        const dv = fDrag / (mass + mRot) * dt;
        vNew = Math.abs(vNew) <= dv ? 0 : vNew - Math.sign(vNew) * dv;
        this.vw = vNew;
      }
      this.accel = (vNew - v0) / dt; this.v = vNew; this.fTyre = Ft;
      this.dist += this.v * dt;
      if (this.baulk > 0) this.baulk -= dt;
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
    if (rig.upT > 0) rig.upT -= dt;
    const up = 2000 + 1700 * p, down = 1150 + 250 * p;
    // On a climb the driver reads the load as well as the revs: no change up while the truck has stopped
    // gaining speed with the pedal down, and with the pedal on the floor the lowest gear that stays
    // under 3300 rpm (so 5th is dropped below about 96 km/h, 4th below about 68).
    const a = rig.accel || 0, hold = p > 0.6 && a < 0.12 && rig.rpm < 4150;
    // nor while the wheels are spinning (the revs are theirs, not the road's), and first is only
    // taken again when second has nearly stalled or the pedal is down
    const spinning = Math.abs(rig.vw - rig.v) > 1, low1 = rig.gear === 2 ? 800 + 400 * p : down;
    const tied = !rig.dump && rig.rpm - rig.rpmFromSpeed() < 200;      // not while the clutch is still slipping
    let want = 0;
    if (rig.rpm > up && rig.gear < 5 && rpmIn(rig.gear + 1) > 1100 && !hold && !spinning && tied) want = rig.gear + 1;
    // (no kick-down straight after a change up: the speed lost in the change itself would send it
    // back down, and then up again, for ever; first to second is a big step and low range loses a lot)
    else if (rig.gear > 1 && (rig.rpm < low1 || (p > 0.9 && !(rig.upT > 0) && rpmIn(rig.gear - 1) < 3300))) want = rig.gear - 1;
    if (want) { rig.shiftT = 0.5; rig.nextGear = want; if (want > rig.gear) rig.upT = 3; return { pedal: 0, gear: rig.gear }; }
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
        if (w.manual.reverse) { rig.shiftT = 0; rig.nextGear = 0; return { pedal: p, gear: -1 }; }
        if (rig.gear < 0) return { pedal: p, gear: w.manual.auto ? 1 : w.manual.gear };
        if (w.manual.auto && w.manual.clutch > 0.5 && rig.gear > 0) return { pedal: p, gear: rig.gear };   // revving with the clutch down
        return w.manual.auto ? autoShift(w, rig, dt, p) : { pedal: p, gear: w.manual.gear };
      },
    },
  };

  // ---------- world: both rigs, one clock ----------
  class World {
    constructor() {
      this.cfg = JSON.parse(JSON.stringify(DEFAULTS));
      // low: LT230 low range. lock: its centre differential locked. clutch: the pedal held down (drive view)
      this.manual = { pedal: 0.3, gear: 3, auto: true, cut: 0, low: false, lock: false, clutch: 0, reverse: false };
      this.brake = 0;
      this.dt = 0.005;
      this.rigs = { mech: new Rig('mech', this), digi: new Rig('digi', this) };
      this.load('pull3');
    }
    setMechPreset(name) {
      const p = MECH_PRESETS[name]; if (!p) return;
      Object.assign(this.cfg.mech, { preset: name, qBase: p.qBase, pinRot: p.pinRot, starTurns: p.starTurns, restStop: p.restStop, stroke: p.stroke });
    }
    setTrim(name) {
      const t = TRIMS[name]; if (!t) return;
      Object.assign(this.cfg.vehicle, { trim: name, massKg: t.massKg, cdA: t.cdA, crr: t.crr, crrV: t.crrV });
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
      Object.assign(this.manual, { low: false, lock: false, clutch: 0, reverse: false });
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
          r.step(p, this.dt); r.v = r.vw = s.v; r.rpm = Math.max(760, r.rpmFromSpeed());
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
          const was = r.gear;
          r.gear = cmd.gear;
          if (this.cfg.env.trac && r.gear !== 0 && r.rpmFromSpeed() > 5200) {
            // the lever will not go in: that gear at this speed would spin the engine past 5200 rpm
            r.gear = was; r.baulk = 1.5;
            if (!this.manual.auto && was > 0) this.manual.gear = was;
          } else if (r.gear > 0 && !this.cfg.env.trac) r.rpm = Math.max(720, r.rpmFromSpeed());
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
    K, PUMP, GOV, DEFAULTS, MODES, MECH_PRESETS, TURBOS, EXHAUSTS, TRIMS, SCENARIOS, World, Rig, Controller, dynoSweep,
    volEff, pumpSpeedFactor, benchSpeedFactor, engineShare, combustionEff, loadEff, smokeFSN, opacityFromFSN, atmosphere,
    rotationShift, hwDepth, hwStroke, hwSlope, followerTravel, stopQuantity, pinForQuantity, mechPinPosition,
    governorDemand, governorCut, benchDelivery,
    interp, clamp,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.VESim = api;
})(typeof window !== 'undefined' ? window : globalThis);

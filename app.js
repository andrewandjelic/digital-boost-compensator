/* Bench UI: runs the two simulated trucks, draws the log charts and the dyno, drives the 3D view. */
(function () {
  'use strict';
  const S = window.VESim;
  const $ = (id) => document.getElementById(id);
  const world = new S.World();
  const RIGS = ['mech', 'digi'];
  const NAMES = { mech: 'Stock pump', digi: 'Digital' };

  // ---------- colours from the page tokens ----------
  let COLORS = {};
  function readColors() {
    const cs = getComputedStyle(document.documentElement);
    const g = (n) => cs.getPropertyValue(n).trim();
    COLORS = { mech: g('--mech'), digi: g('--digi'), grid: g('--grid'), axis: g('--ink-3'), ink: g('--ink-2'), warn: g('--warn'), cursor: g('--ink-1') };
  }
  readColors();
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { readColors(); dirty = true; });
  new MutationObserver(() => { readColors(); dirty = true; }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  // ---------- generic two-series line chart ----------
  function niceStep(span, target) {
    const raw = span / target, p = Math.pow(10, Math.floor(Math.log10(raw))), m = raw / p;
    return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
  }
  function Chart(host, o) {
    this.o = o; this.cursor = null;
    const card = document.createElement('div'); card.className = 'chart';
    card.innerHTML = '<div class="chart-head"><span class="chart-title"></span><span class="chart-unit"></span>'
      + '<span class="chart-vals"><i class="sw sw-mech"></i><b></b><i class="sw sw-digi"></i><b></b></span></div><canvas></canvas>';
    card.querySelector('.chart-title').textContent = o.title;
    card.querySelector('.chart-unit').textContent = o.unit || '';
    const b = card.querySelectorAll('b'); this.val = { mech: b[0], digi: b[1] };
    this.canvas = card.querySelector('canvas'); this.ctx = this.canvas.getContext('2d');
    this.canvas.setAttribute('role', 'img');
    this.canvas.setAttribute('aria-label', o.title + ' for the stock pump and the digital head');
    host.appendChild(card);
    const move = (e) => {
      const r = this.canvas.getBoundingClientRect();
      const f = (e.clientX - r.left - this.mL) / (r.width - this.mL - this.mR);
      o.onHover(f >= 0 && f <= 1 ? this.x0 + f * (this.x1 - this.x0) : null);
    };
    this.canvas.addEventListener('pointermove', move);
    this.canvas.addEventListener('pointerdown', move);
    this.canvas.addEventListener('pointerleave', () => o.onHover(null));
    this.mL = 34; this.mR = 8;
  }
  Chart.prototype.draw = function (xs, ys, x0, x1, cursor) {
    const c = this.canvas, o = this.o, ctx = this.ctx;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = c.clientWidth, H = c.clientHeight;
    if (!W || !H) return;
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    const mL = this.mL, mR = this.mR, mT = 6, mB = 17, pw = W - mL - mR, ph = H - mT - mB;
    this.x0 = x0; this.x1 = x1;
    const X = (x) => mL + ((x - x0) / (x1 - x0)) * pw;
    const Y = (y) => mT + (1 - (Math.min(Math.max(y, o.min), o.max) - o.min) / (o.max - o.min)) * ph;
    ctx.font = '10px ' + getComputedStyle(document.body).getPropertyValue('--font-data');
    ctx.lineWidth = 1; ctx.textBaseline = 'middle';
    // y grid and labels
    const ys_ = niceStep(o.max - o.min, 4);
    ctx.textAlign = 'right';
    for (let v = Math.ceil(o.min / ys_) * ys_; v <= o.max + 1e-9; v += ys_) {
      const y = Math.round(Y(v)) + 0.5;
      ctx.strokeStyle = COLORS.grid; ctx.beginPath(); ctx.moveTo(mL, y); ctx.lineTo(W - mR, y); ctx.stroke();
      ctx.fillStyle = COLORS.axis; ctx.fillText(+v.toFixed(2) + '', mL - 5, y);
    }
    // x labels
    const xs_ = niceStep(x1 - x0, Math.max(2, Math.floor(pw / 70)));
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    for (let v = Math.ceil(x0 / xs_) * xs_; v <= x1 + 1e-9; v += xs_) {
      ctx.fillStyle = COLORS.axis; ctx.fillText(o.xFmt ? o.xFmt(v) : v.toFixed(0), X(v), H - mB + 4);
    }
    // threshold
    if (o.threshold && (!o.threshold.when || o.threshold.when())) {
      const tv = typeof o.threshold.value === 'function' ? o.threshold.value() : o.threshold.value;
      const y = Math.round(Y(tv)) + 0.5;
      ctx.setLineDash([4, 3]); ctx.strokeStyle = COLORS.warn; ctx.beginPath(); ctx.moveTo(mL, y); ctx.lineTo(W - mR, y); ctx.stroke();
      ctx.setLineDash([]); ctx.fillStyle = COLORS.ink; ctx.textAlign = 'right';
      ctx.textBaseline = o.threshold.below ? 'top' : 'bottom';
      ctx.fillText(o.threshold.label, W - mR - 2, y + (o.threshold.below ? 3 : -3));
    }
    // series
    ctx.save(); ctx.beginPath(); ctx.rect(mL, mT - 2, pw, ph + 4); ctx.clip();
    ctx.lineWidth = 2; ctx.lineJoin = 'round';
    RIGS.forEach((k) => {
      const a = ys[k]; if (!a || !a.length) return;
      ctx.strokeStyle = COLORS[k]; ctx.beginPath();
      let started = false;
      for (let i = 0; i < a.length; i++) {
        if (xs[i] < x0) continue;
        const px = X(xs[i]), py = Y(a[i]);
        if (started) ctx.lineTo(px, py); else { ctx.moveTo(px, py); started = true; }
      }
      ctx.stroke();
    });
    // cursor: a hairline with a ringed dot on each series
    let at = xs.length - 1;
    if (cursor !== null && xs.length) {
      at = 0; let best = Infinity;
      for (let i = 0; i < xs.length; i++) { const d = Math.abs(xs[i] - cursor); if (d < best) { best = d; at = i; } }
      const px = Math.round(X(xs[at])) + 0.5;
      ctx.lineWidth = 1; ctx.strokeStyle = COLORS.cursor; ctx.globalAlpha = 0.45;
      ctx.beginPath(); ctx.moveTo(px, mT); ctx.lineTo(px, mT + ph); ctx.stroke(); ctx.globalAlpha = 1;
    }
    if (xs.length) {
      RIGS.forEach((k) => {
        const a = ys[k]; if (!a || !a.length) return;
        ctx.fillStyle = COLORS[k]; ctx.beginPath(); ctx.arc(X(xs[at]), Y(a[at]), 3.5, 0, Math.PI * 2); ctx.fill();
      });
    }
    ctx.restore();
    RIGS.forEach((k) => { this.val[k].textContent = ys[k] && ys[k].length ? o.fmt(ys[k][at]) : '-'; });
    return at;
  };

  // ---------- data log ----------
  const CHANNELS = ['rpm', 'speedKmh', 'pedal', 'boost', 'q', 'qStop', 'z', 'lambda', 'egt', 'opacity', 'torque', 'powerKw', 'fuelLph', 'soi', 'ca50', 'pmax'];
  let log, sampleCount = 0;
  function resetLog() {
    log = { t: [], mech: {}, digi: {} };
    RIGS.forEach((k) => CHANNELS.forEach((c) => { log[k][c] = []; }));
    sampleCount = 0;
  }
  function record() {
    log.t.push(world.t);
    RIGS.forEach((k) => { const o = world.rigs[k].out; CHANNELS.forEach((c) => log[k][c].push(o[c])); });
    if (world.scenarioName === 'free' && log.t.length > 1300) {
      log.t.splice(0, 100); RIGS.forEach((k) => CHANNELS.forEach((c) => log[k][c].splice(0, 100)));
    }
  }

  // ---------- strip charts ----------
  let hoverT = null, hoverRpm = null, dirty = true;
  const f0 = (v) => v.toFixed(0), f1 = (v) => v.toFixed(1), f2 = (v) => v.toFixed(2);
  const fLam = (v) => (v > 9.9 ? '>10' : v.toFixed(2));
  const STRIPS = [
    { key: 'boost', title: 'Boost', unit: 'bar', min: 0, max: 1.6, fmt: f2 },
    { key: 'q', title: 'Fuel per stroke', unit: 'mm³', min: 0, max: 90, fmt: f1 },
    { key: 'lambda', title: 'Lambda', unit: 'air excess', min: 1, max: 3, fmt: fLam, threshold: { value: 1.3, label: 'smoke starts below', below: true } },
    { key: 'opacity', title: 'Smoke', unit: '%, estimated from lambda', min: 0, max: 100, fmt: f0, threshold: { value: 15, label: 'visible above' } },
    { key: 'egt', title: 'EGT before turbo (500 °C is 932 °F)', unit: '°C', min: 100, max: 900, fmt: f0, threshold: { value: () => world.cfg.digi.egtLimit, label: 'digital limit' } },
    { key: 'torque', title: 'Torque', unit: 'N m', min: 0, max: 350, fmt: f0 },
    { key: 'rpm', title: 'Engine speed', unit: 'rpm', min: 500, max: 4500, fmt: f0 },
    { key: 'speedKmh', title: 'Road speed', unit: 'km/h', min: 0, max: 160, fmt: f0 },
    { key: 'z', title: 'Pin position', unit: 'mm down', min: 0, max: 10, fmt: f2 },
    { key: 'soi', title: 'Injection starts', unit: '° before TDC', min: -5, max: 25, fmt: f1 },
    { key: 'pmax', title: 'Peak cylinder pressure', unit: 'bar, estimated', min: 40, max: 180, fmt: f0,
      threshold: { value: () => world.cfg.digi.pLimit, label: 'timing control limit', when: () => world.cfg.digi.tOn } },
  ];
  const stripCharts = STRIPS.map((s) => new Chart($('strips'), Object.assign({
    xFmt: (v) => v.toFixed(0) + ' s', onHover: (x) => { hoverT = x; dirty = true; },
  }, s)));
  function drawStrips() {
    const free = world.scenarioName === 'free';
    const x1 = free ? Math.max(40, world.t) : world.scenario.duration;
    const x0 = free ? x1 - 40 : 0;
    stripCharts.forEach((ch) => ch.draw(log.t, { mech: log.mech[ch.o.key], digi: log.digi[ch.o.key] }, x0, x1, hoverT));
    $('strip-when').textContent = hoverT !== null && log.t.length ? 'Values at ' + hoverT.toFixed(1) + ' s' : 'Latest values';
  }

  // ---------- dyno ----------
  const DYNO_RPM = []; for (let r = 1000; r <= 4300; r += 150) DYNO_RPM.push(r);
  const DYNO = [
    { key: 'torque', title: 'Torque', unit: 'N m', min: 100, max: 350, fmt: f0 },
    { key: 'powerKw', title: 'Power', unit: 'kW', min: 0, max: 120, fmt: f0 },
    { key: 'lambda', title: 'Lambda at full load', unit: '', min: 1, max: 2, fmt: f2, threshold: { value: 1.3, label: 'smoke starts below', below: true } },
    { key: 'egt', title: 'EGT at full load', unit: '°C', min: 400, max: 900, fmt: f0, threshold: { value: () => world.cfg.digi.egtLimit, label: 'digital limit' } },
    { key: 'ca50', title: 'Half the fuel burned', unit: '° after TDC', min: 0, max: 30, fmt: f1 },
    { key: 'pmax', title: 'Peak cylinder pressure', unit: 'bar, estimated', min: 60, max: 180, fmt: f0,
      threshold: { value: () => world.cfg.digi.pLimit, label: 'timing control limit', when: () => world.cfg.digi.tOn } },
  ];
  const dynoCharts = DYNO.map((s) => new Chart($('dyno'), Object.assign({
    xFmt: (v) => v.toFixed(0), onHover: (x) => { hoverRpm = x; dirty = true; },
  }, s)));
  let dynoData = null, dynoTimer = null;
  function computeDyno() {
    const d = { rpm: DYNO_RPM, mech: {}, digi: {} };
    RIGS.forEach((k) => {
      const rows = S.dynoSweep(world, k, DYNO_RPM, 2500, 0.02);
      DYNO.forEach((c) => { d[k][c.key] = rows.map((r) => r[c.key]); });
      d[k].rows = rows;
    });
    dynoData = d; dirty = true;
    const peak = (k, key) => { let bi = 0; d[k][key].forEach((v, i) => { if (v > d[k][key][bi]) bi = i; }); return { v: d[k][key][bi], rpm: DYNO_RPM[bi] }; };
    RIGS.forEach((k) => {
      const tq = peak(k, 'torque'), pw = peak(k, 'powerKw');
      $('dyno-' + k).textContent = tq.v.toFixed(0) + ' N m at ' + tq.rpm + ' rpm, ' + pw.v.toFixed(0) + ' kW (' + (pw.v * 1.341).toFixed(0) + ' bhp) at ' + pw.rpm + ' rpm';
    });
    const tb = $('dyno-table').tBodies[0]; tb.innerHTML = '';
    DYNO_RPM.forEach((rpm, i) => {
      if (i % 2) return;
      const m = d.mech.rows[i], g = d.digi.rows[i], tr = document.createElement('tr');
      [rpm, f0(m.torque), f0(g.torque), f0(m.powerKw), f0(g.powerKw), f1(m.q), f1(g.q), f2(m.lambda), f2(g.lambda), f0(m.egt), f0(g.egt)]
        .forEach((v) => { const td = document.createElement('td'); td.textContent = v; tr.appendChild(td); });
      tb.appendChild(tr);
    });
  }
  function queueDyno() { clearTimeout(dynoTimer); dynoTimer = setTimeout(computeDyno, 180); }
  function drawDyno() {
    if (!dynoData) return;
    dynoCharts.forEach((ch) => ch.draw(dynoData.rpm, { mech: dynoData.mech[ch.o.key], digi: dynoData.digi[ch.o.key] }, 1000, 4300, hoverRpm));
  }

  // ---------- fuel limit against boost ----------
  const mapChart = new Chart($('limit-map'), {
    title: 'Full-load limit', unit: 'mm³ at 2000 rpm, against boost in bar', min: 20, max: 90, fmt: f1,
    xFmt: (v) => v.toFixed(1), onHover: (x) => { hoverBoost = x; dirty = true; },
  });
  let hoverBoost = null;
  function drawMap() {
    const xs = [], ym = [], yd = [], rpm = 2000, c = world.cfg;
    const atm = S.atmosphere(c.env.altitude, c.env.seaLevelC), sf = S.pumpSpeedFactor(rpm);
    for (let b = 0; b <= 1.6001; b += 0.02) {
      xs.push(b);
      ym.push(S.stopQuantity(S.mechPinPosition(b, c.mech), c.mech) * sf);
      const map = atm.p + b, PR = map / atm.p;
      const tC = atm.T + (1 - c.engine.intercoolerEff) * (atm.T * (1 + (Math.pow(PR, 0.286) - 1) / c.engine.compEff) - atm.T) + 8;
      const air = S.volEff(rpm) * S.K.Vcyl * map * 1e5 / (S.K.R * tC) * 1e6;
      const want = Math.min(air / (S.K.AFRst * c.digi.lambdaMin) / S.K.rhoFuel, c.digi.qMax);
      yd.push(S.stopQuantity(S.pinForQuantity(want / sf, c.digi), c.digi) * sf);
    }
    mapChart.draw(xs, { mech: ym, digi: yd }, 0, 1.6, hoverBoost);
  }

  // ---------- 3D view ----------
  let view = null, viewHead = 'digi';
  if (window.PumpView) {
    try { view = new window.PumpView($('stage'), $('labels')); } catch (e) { view = null; }
  }
  if (!view) $('stage-fallback').hidden = false;

  // ---------- drive view: the two trucks on the road ----------
  let drive = null;
  if (window.DriveView) {
    try {
      drive = new window.DriveView($('drive-wrap'), {
        world: world,
        onTakeWheel: () => takeWheel(null),
        onWake: () => { if (!running) setRunning(true); },
        onGear: () => { syncFree(); syncDrive(); dirty = true; },
        onCamera: (v) => setListen(v),
        onExpand: (on) => { $('drive-expand').textContent = on ? 'Shrink' : 'Expand'; },
      });
    } catch (e) { drive = null; window.__driveError = String(e && e.stack || e); }
  }
  if (!drive) $('drive-fallback').hidden = false;
  function setListen(v) {
    if (audio) audio.setPosition(v);
    if (drive) drive.setCamera(v);
    syncSeg('listen', v); dirty = true;
  }
  /** The drive view's own buttons: range, centre differential, weather. */
  function syncDrive() {
    $('drive-low').setAttribute('aria-pressed', !!world.manual.low);
    $('drive-lock').setAttribute('aria-pressed', !!world.manual.lock);
    syncSeg('weather', drive && drive.wet ? 'wet' : 'dry');
  }
  /** Free drive from one of the named places (or from where the truck is), with the keys live. */
  function takeWheel(place) {
    if (!drive) return;
    if (place || world.scenarioName !== 'free') { $('scenario').value = 'free'; loadScenario('free'); }
    if (place) drive.teleport(place);
    setRunning(true); drive.focusView();
  }
  function pushHardware() {
    if (!view) return;
    view.setHardware({
      mech: { depth: S.hwDepth(world.cfg.mech), ecc: S.PUMP.eccShift / 2, stroke: S.hwStroke(world.cfg.mech), pinRot: world.cfg.mech.pinRot },
      digi: { depth: world.cfg.digi.depth, stroke: world.cfg.digi.stroke },
    });
  }
  function setHead(h) {
    viewHead = h; if (view) view.setHead(h);
    if (drive) drive.setFocus(h);
    document.querySelectorAll('[data-head]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.head === h));
    $('stage-note').textContent = h === 'mech'
      ? 'Stock compensator, cut in half. Boost pushes the diaphragm and cone pin down against the spring; the follower slides in and the stop lever lets the governor give more fuel.'
      : 'Digital head, cut in half. A stepper and lead screw place a ramp pin wherever the controller asks; the boost hose now feeds a pressure sensor instead of a diaphragm.';
    dirty = true;
  }

  // ---------- readouts ----------
  const READ = [
    ['Engine speed', 'rpm', (o) => f0(o.rpm)], ['Gear', '', (o) => (o.gear < 0 ? 'R' : o.gear ? (o.low ? 'L' : '') + o.gear : 'N')],
    ['Road speed', 'km/h', (o) => f1(o.speedKmh)],
    ['Pedal', '%', (o) => f0(o.pedal * 100)], ['Boost', 'bar', (o) => f2(o.boost)],
    ['Fuel injected', 'mm³', (o) => f1(o.q)], ['Full-load limit', 'mm³', (o) => f1(o.qStop)],
    ['Pin position', 'mm', (o) => f2(o.z)], ['Lambda', '', (o) => (o.lambda > 9.9 ? '>10' : f2(o.lambda))],
    // both scales: the bench works in Celsius, the truck's VDO gauge reads Fahrenheit
    ['EGT', '°C (°F)', (o) => f0(o.egt) + ' (' + f0(o.egt * 1.8 + 32) + ')'], ['Smoke', '%', (o) => f0(o.opacity)],
    ['Torque', 'N m', (o) => f0(o.torque)], ['Power', 'kW', (o) => f0(Math.max(0, o.powerKw))],
    ['Fuel flow', 'L/h', (o) => f1(o.fuelLph)],
    ['Injection starts', '° before TDC', (o) => f1(o.soi)], ['Half burned', '° after TDC', (o) => f1(o.ca50)],
    ['Cylinder pressure', 'bar peak', (o) => f0(o.pmax)],
  ];
  const readCells = [];
  (function buildReadouts() {
    const tb = $('readout').tBodies[0];
    READ.forEach((r) => {
      const tr = document.createElement('tr');
      const th = document.createElement('th'); th.scope = 'row'; th.textContent = r[0];
      const u = document.createElement('span'); u.className = 'unit'; u.textContent = r[1]; th.appendChild(u);
      const a = document.createElement('td'), b = document.createElement('td');
      tr.append(th, a, b); tb.appendChild(tr); readCells.push({ mech: a, digi: b, fn: r[2] });
    });
  })();
  const LIMITER_TEXT = {
    boost: 'Boost on the diaphragm', smoke: 'Smoke limit (air mass)', torque: 'Torque limit',
    egt: 'EGT protection', limp: 'Limp home: boost sensor lost',
    pedal: 'Pedal map', spool: 'Spool assist: richer burst',
  };
  function updateReadouts() {
    const m = world.rigs.mech.out, d = world.rigs.digi.out;
    if (m.rpm === undefined) return;
    readCells.forEach((c) => { c.mech.textContent = c.fn(m); c.digi.textContent = c.fn(d); });
    $('clock').textContent = world.t.toFixed(1) + ' s';
    const lim = $('limiter');
    const stuck = world.cfg.digi.fault === 'power';
    lim.textContent = stuck ? 'Stepper unpowered: pin holds position' : LIMITER_TEXT[d.limiter] + (d.onStop ? '' : ' (pedal below the limit)');
    lim.dataset.state = stuck || d.limiter === 'limp' ? 'fault' : d.limiter === 'egt' || d.limiter === 'spool' ? 'warn' : 'ok';
    $('trim').textContent = ((d.trim - 1) * 100 >= 0 ? '+' : '') + ((d.trim - 1) * 100).toFixed(1) + ' %';
    const smoky = (o) => (o.opacity > 40 ? 'heavy' : o.opacity > 15 ? 'visible' : 'clear');
    $('pipe-mech').dataset.smoke = smoky(m); $('pipe-digi').dataset.smoke = smoky(d);
    $('pipe-mech').style.setProperty('--puff', Math.min(1, m.opacity / 60).toFixed(2));
    $('pipe-digi').style.setProperty('--puff', Math.min(1, d.opacity / 60).toFixed(2));
  }

  // ---------- run summary ----------
  const stats = { mech: {}, digi: {} };
  function resetStats() { RIGS.forEach((k) => { stats[k] = { smoke: 0, egt: 0, torque: 0 }; }); }
  function trackStats() {
    RIGS.forEach((k) => {
      const o = world.rigs[k].out, s = stats[k];
      if (o.opacity > s.smoke) s.smoke = o.opacity;
      if (o.egt > s.egt) s.egt = o.egt;
      if (o.torque > s.torque) s.torque = o.torque;
    });
  }
  function updateSummary() {
    const sc = world.scenario, tb = $('summary').tBodies[0]; tb.innerHTML = '';
    const rows = [];
    if (sc.goal) rows.push([sc.goal.text, (k) => (world.rigs[k].goalT ? world.rigs[k].goalT.toFixed(1) + ' s' : 'not yet')]);
    rows.push(['Peak smoke', (k) => f0(stats[k].smoke) + ' %'], ['Peak EGT', (k) => f0(stats[k].egt) + ' °C (' + f0(stats[k].egt * 1.8 + 32) + ' °F)'],
      ['Peak torque', (k) => f0(stats[k].torque) + ' N m'], ['Distance', (k) => f0(world.rigs[k].dist) + ' m'],
      ['Fuel used', (k) => (world.rigs[k].fuelUsedMg / 835).toFixed(0) + ' mL']);
    rows.forEach((r) => {
      const tr = document.createElement('tr');
      const th = document.createElement('th'); th.scope = 'row'; th.textContent = r[0]; tr.appendChild(th);
      RIGS.forEach((k) => { const td = document.createElement('td'); td.textContent = r[1](k); tr.appendChild(td); });
      tb.appendChild(tr);
    });
  }

  // The bench opens with the truck as Andrew drives it (see TRIMS in sim.js); Factory is one click away.
  world.setTrim('dressed');

  // ---------- transport ----------
  let running = false, speed = 1, acc = 0, stepN = 0;
  function setRunning(on) {
    running = on && !world.done;
    $('btn-run').textContent = running ? 'Pause' : world.done ? 'Run again' : 'Run';
  }
  function loadScenario(name) {
    world.load(name); resetLog(); resetStats(); acc = 0; stepN = 0; hoverT = null;
    if (drive) { drive.onLoad(); $('e-grade').disabled = true; }   // in Free drive the road sets the grade
    RIGS.forEach((k) => world.rigs[k].step(0, 1e-6));   // fill the outputs for the first frame
    record();
    $('scenario-blurb').textContent = world.scenario.blurb;
    $('free-controls').hidden = name !== 'free';
    if (name === 'free') { $('pedal').value = Math.round(world.manual.pedal * 100); syncFree(); }
    if (drive) syncDrive();
    syncEnv(); queueDyno(); updateSummary(); dirty = true;
  }
  function advance(n) {
    for (let i = 0; i < n && !world.done; i++) {
      world.step(); stepN++; trackStats();
      if (drive) drive.tick(world.dt);
      if (stepN % 10 === 0) record();
    }
    if (world.done) { record(); setRunning(false); }
    dirty = true;
  }
  function finish() {
    if (world.scenarioName === 'free') return;
    if (world.done) loadScenario(world.scenarioName);
    advance(1e7); updateSummary();
  }

  // ---------- controls ----------
  function bindRange(id, get, set, fmt, after) {
    const el = $(id), out = $(id + '-out');
    const show = () => { out.textContent = fmt(get()); };
    el.value = get(); show();
    el.addEventListener('input', () => { set(parseFloat(el.value)); show(); if (after) after(); dirty = true; });
    return () => { el.value = get(); show(); };
  }
  const refreshers = [];
  const cm = world.cfg.mech, cd = world.cfg.digi, ce = world.cfg.env;
  // the off-boost figure beside the max-fuel screw depends on every mechanical setting, so refresh it too
  const customMech = () => { cm.preset = 'custom'; syncSeg('mech-preset', 'custom'); pushHardware(); queueDyno(); refreshers[0](); };
  const customMode = () => { cd.mode = 'custom'; syncSeg('digi-mode', 'custom'); queueDyno(); };
  refreshers.push(
    bindRange('m-qbase', () => cm.qBase, (v) => { cm.qBase = v; }, () => S.stopQuantity(cm.restStop, cm).toFixed(0) + ' mm³ off boost', customMech),
    bindRange('m-rot', () => cm.pinRot, (v) => { cm.pinRot = v; }, (v) => v.toFixed(0) + '° from maximum, follower +' + S.rotationShift(v).toFixed(2) + ' mm', customMech),
    bindRange('m-star', () => cm.starTurns, (v) => { cm.starTurns = v; }, (v) => (v > 0 ? '+' : '') + v.toFixed(2) + ' turns softer', customMech),
    bindRange('m-smoke', () => cm.restStop, (v) => { cm.restStop = v; }, (v) => v.toFixed(1) + ' mm pre-travel', customMech),
    bindRange('m-stroke', () => cm.stroke, (v) => { cm.stroke = v; },
      (v) => v.toFixed(1) + ' mm of pin travel' + (v < 7.05 ? ', as Bosch sets it' : v > 9.95 ? ', no spacer' : ', spacer ' + (v - 7).toFixed(1) + ' mm thinner'), customMech),
    bindRange('d-lambda', () => cd.lambdaMin, (v) => { cd.lambdaMin = v; }, (v) => v.toFixed(2), customMode),
    bindRange('d-qmax', () => cd.qMax, (v) => { cd.qMax = v; }, (v) => v.toFixed(0) + ' mm³', customMode),
    bindRange('d-egt', () => cd.egtLimit, (v) => { cd.egtLimit = v; }, (v) => v.toFixed(0) + ' °C (' + (v * 1.8 + 32).toFixed(0) + ' °F)', customMode),
    bindRange('d-speed', () => cd.stepperSpeed, (v) => { cd.stepperSpeed = v; }, (v) => v.toFixed(0) + ' mm/s'),
    bindRange('d-err', () => cd.pumpError, (v) => { cd.pumpError = v; }, (v) => (v > 0 ? '+' : '') + v.toFixed(0) + ' %'),
    bindRange('d-pexp', () => cd.pedalExp, (v) => { cd.pedalExp = v; }, (v) => (v < 0.95 ? 'eager, ' : v > 1.05 ? 'gentle, ' : 'linear, ') + v.toFixed(1)),
    bindRange('d-slam', () => cd.spoolLambda, (v) => { cd.spoolLambda = v; }, (v) => 'lambda ' + v.toFixed(2)),
    bindRange('d-stime', () => cd.spoolTime, (v) => { cd.spoolTime = v; }, (v) => 'up to ' + v.toFixed(1) + ' s'),
  );
  const cg = world.cfg.engine;
  const syncBoost = bindRange('x-boost', () => cg.boostLimit, (v) => { cg.boostLimit = v; }, (v) => v.toFixed(2) + ' bar', queueDyno);
  // injection: pump timing and nozzles for both trucks, and timing under the controller for the digital one
  bindRange('x-lift', () => cg.lift, (v) => { cg.lift = v; }, (v) => {
    const d = (v - S.TIMING.lift) * S.TIMING.liftDeg;
    return v.toFixed(2) + ' mm' + (Math.abs(d) < 0.05 ? ", Bosch's setting" : ', about ' + Math.abs(d).toFixed(1) + '° ' + (d > 0 ? 'earlier' : 'later'));
  }, queueDyno);
  bindRange('x-noz', () => Math.round(cg.nozFlow * 100), (v) => { cg.nozFlow = v / 100; }, (v) => {
    const near = Object.keys(S.NOZZLES).find((k) => Math.abs(S.NOZZLES[k].flow * 100 - v) < 0.5);
    return v.toFixed(0) + ' %' + (near ? ', ' + S.NOZZLES[near].label : '');
  }, queueDyno);
  bindRange('d-ttrim', () => cd.tTrim, (v) => { cd.tTrim = v; }, (v) => v.toFixed(1) + '° earlier', queueDyno);
  bindRange('d-plim', () => cd.pLimit, (v) => { cd.pLimit = v; }, (v) => v.toFixed(0) + ' bar', queueDyno);
  $('d-ton').addEventListener('change', (e) => { cd.tOn = e.target.checked; queueDyno(); dirty = true; });
  $('d-pmap').addEventListener('change', (e) => { cd.pedalMap = e.target.checked; dirty = true; });
  $('d-spool').addEventListener('change', (e) => { cd.spool = e.target.checked; dirty = true; });
  const syncEnv = (function () {
    const r = [
      bindRange('e-grade', () => ce.grade, (v) => { ce.grade = v; }, (v) => (drive ? v.toFixed(1) + ' %, from the road' : v.toFixed(0) + ' %')),
      bindRange('e-alt', () => ce.altitude, (v) => { ce.altitude = v; }, (v) => v.toFixed(0) + ' m', queueDyno),
      bindRange('e-trailer', () => ce.trailerKg, (v) => { ce.trailerKg = v; }, (v) => v.toFixed(0) + ' kg'),
    ];
    return () => r.forEach((f) => f());
  })();
  // In the drive view a pedal set here stays put (a hand throttle) until W, S or Space is touched
  const syncPedal = bindRange('pedal', () => Math.round(world.manual.pedal * 100), (v) => { world.manual.pedal = v / 100; if (drive) drive.holdPedal(v / 100); }, (v) => v.toFixed(0) + ' %');
  function syncSeg(group, value) {
    document.querySelectorAll('[data-seg="' + group + '"]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.value === value));
  }
  function syncFree() { syncSeg('gear', world.manual.auto ? 'auto' : String(world.manual.gear)); }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-seg]'); if (!b) return;
    const g = b.dataset.seg, v = b.dataset.value;
    if (g === 'mech-preset') { if (v === 'custom') return; world.setMechPreset(v); refreshers.forEach((f) => f()); pushHardware(); queueDyno(); }
    if (g === 'digi-mode') { if (v === 'custom') return; world.setMode(v); refreshers.forEach((f) => f()); queueDyno(); }
    if (g === 'fault') cd.fault = v;
    if (g === 'gear') {
      world.manual.auto = v === 'auto';
      // leaving Auto keeps whatever gear the truck on screen is in
      world.manual.gear = v === 'auto' ? (world.rigs[viewHead].gear || 1) : parseInt(v, 10);
    }
    if (g === 'exhaust') { cg.exhaust = v; queueDyno(); }
    if (g === 'speed') speed = parseFloat(v);
    if (g === 'turbo') { world.setTurbo(v); syncBoost(); queueDyno(); }
    if (g === 'governor') cg.governor = v;
    if (g === 'trim') world.setTrim(v);
    if (g === 'weather' && drive) drive.setWet(v === 'wet');
    if (g === 'listen') { if (audio) audio.setPosition(v); if (drive) drive.setCamera(v); }
    syncSeg(g, v); dirty = true;
  });
  document.querySelectorAll('[data-head]').forEach((b) => b.addEventListener('click', () => setHead(b.dataset.head)));
  $('d-trim-on').addEventListener('change', (e) => { cd.lambdaTrim = e.target.checked; });
  $('scenario').addEventListener('change', (e) => { loadScenario(e.target.value); setRunning(e.target.value === 'free'); });
  $('btn-run').addEventListener('click', () => {
    if (world.done) loadScenario(world.scenarioName);
    setRunning(!running);
  });
  $('btn-restart').addEventListener('click', () => { loadScenario(world.scenarioName); setRunning(false); });
  $('btn-finish').addEventListener('click', () => { finish(); setRunning(false); });
  document.querySelectorAll('[data-place]').forEach((b) => b.addEventListener('click', () => takeWheel(b.dataset.place)));
  $('drive-expand').addEventListener('click', () => { if (drive) { drive.setExpanded(!drive.expanded); drive.focusView(); } });
  $('dv-close').addEventListener('click', () => { if (drive) drive.setExpanded(false); });
  // The buttons under the drive view must not take the keyboard away from the truck: a press on one
  // leaves the focus where it was, so a truck being driven stays driven.
  const driveBar = document.querySelector('.drive .stage-bar');
  if (driveBar) driveBar.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
  // range and centre differential: Free drive only, so the first press takes the wheel
  const driveToggle = (id, f) => $(id).addEventListener('click', () => {
    if (!drive) return;
    if (world.scenarioName !== 'free') takeWheel(null);
    f(); syncDrive(); drive.focusView();
  });
  driveToggle('drive-low', () => drive.setLow(!world.manual.low));
  driveToggle('drive-lock', () => drive.setLock(!world.manual.lock));
  $('labels-on').addEventListener('change', (e) => { if (view) view.showLabels = e.target.checked; dirty = true; });
  $('zoom-in').addEventListener('click', () => { if (view) view.zoom(0.85); dirty = true; });
  $('zoom-out').addEventListener('click', () => { if (view) view.zoom(1.18); dirty = true; });
  $('view-reset').addEventListener('click', () => { if (view) view.resetCamera(); dirty = true; });
  $('stage').addEventListener('pointermove', () => { dirty = true; });
  $('stage').addEventListener('wheel', () => { dirty = true; });
  window.addEventListener('resize', () => { dirty = true; });

  // copy the log as CSV (downloads are blocked inside a published page, the clipboard is not)
  $('btn-csv').addEventListener('click', () => {
    const head = ['t_s']; RIGS.forEach((k) => CHANNELS.forEach((c) => head.push(k + '_' + c)));
    const lines = [head.join(',')];
    for (let i = 0; i < log.t.length; i++) {
      const row = [log.t[i].toFixed(2)];
      RIGS.forEach((k) => CHANNELS.forEach((c) => row.push((+log[k][c][i]).toFixed(3))));
      lines.push(row.join(','));
    }
    const text = lines.join('\n'), note = $('csv-note');
    const fallback = () => {
      const ta = $('csv-box'); ta.hidden = false; ta.value = text; ta.focus(); ta.select();
      note.textContent = 'Copy blocked here. The log is selected below: press Ctrl+C.';
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => { note.textContent = 'Copied ' + log.t.length + ' rows at 20 Hz.'; }, fallback);
    } else fallback();
  });

  // ---------- sound: you hear the truck shown in the 3D view ----------
  const audio = window.BenchAudio;
  let turboMix = 1, lastSound = 0;
  if (audio) {
    $('btn-sound').addEventListener('click', async () => {
      const btn = $('btn-sound');
      if (audio.on) audio.stop(); else await audio.start();
      btn.setAttribute('aria-pressed', audio.on); btn.textContent = audio.on ? 'Sound on' : 'Sound off';
      $('sound-note').textContent = audio.error || (audio.on
        ? 'Playing while the bench runs. You hear the truck shown in the 3D view.'
        : 'Engine, exhaust and turbo. Engine bay and Exhaust are matched to your two microphones.');
    });
    bindRange('a-vol', () => Math.round(audio.volume * 100), (v) => audio.setVolume(v / 100), (v) => v.toFixed(0) + ' %');
    bindRange('a-turbo', () => Math.round(turboMix * 100), (v) => { turboMix = v / 100; }, (v) => v.toFixed(0) + ' %');
    bindRange('a-air', () => Math.round(audio.air * 100), (v) => audio.setAir(v / 100), (v) => v.toFixed(0) + ' %');
  } else $('btn-sound').disabled = true;
  function feedSound(now) {
    if (!audio || !audio.on || now - lastSound < 30) return;
    lastSound = now;
    const o = world.rigs[viewHead].out, ex = S.EXHAUSTS[cg.exhaust] || S.EXHAUSTS.stock;
    audio.set({
      egt: o.egtGas || 150, pipeR: ex.pipeR, mufFc: ex.mufFc, exhLvl: ex.exhLvl, rasp: ex.rasp,
      rpm: o.rpm || 720, load: Math.min(1.15, (o.q || 0) / 62), air: Math.min(1.2, ((o.airMg || 0) * (o.rpm || 0)) / 4.8e6),
      turbo: window.DieselVoice.turboSpeed(o.pr || 1, o.rpm || 720), kmh: o.speedKmh || 0,
      vnt: cg.turbo === 'vnt' ? 1 : 0, turboMix: turboMix, on: running ? 1 : 0,
    });
    // the tyres: only the drive view knows what they stand on, and only in Free drive do they slip
    const free = drive && world.scenarioName === 'free', sn = free ? drive.snd : null;
    audio.surface({
      on: running && free ? 1 : 0, kmh: Math.abs(o.speedKmh || 0), kind: sn ? sn.kind : 'tarmac', wet: sn ? sn.wet : 0,
      screech: sn ? sn.screech : 0, scrub: sn ? sn.scrub : 0, roll: sn ? sn.roll : 0, splash: sn ? sn.splash : 0, hop: sn ? sn.hop : 0,
    });
  }

  // ---------- frame loop ----------
  let last = performance.now(), lastRead = 0, lastSum = 0, lastEnv = 0;
  function frame(now) {
    const dtReal = Math.min(0.25, (now - last) / 1000); last = now;
    let simDt = 0;
    if (running) {
      acc += dtReal * speed;
      const n = Math.min(600, Math.floor(acc / world.dt)); acc -= n * world.dt;
      if (n > 0) { advance(n); simDt = n * world.dt; }
      if (world.done) updateSummary();
    }
    feedSound(now);
    if (view && !$('view-bench').hidden) {
      // drawn every frame: a WebGL canvas that is only redrawn on demand goes blank after a resize
      const o = world.rigs[viewHead].out;
      view.update({ z: o.z || 0, follower: o.follower || 0, boost: o.boost || 0, pedal: o.pedal || 0,
        starTurns: cm.starTurns, restStop: cm.restStop });
      view.render();
    }
    if (drive && !$('view-bench').hidden) {
      // drawn after the pump view so the full-window mode can copy that picture into its corner
      drive.render(now, dtReal, simDt, running, view ? view.renderer.domElement : null);
      if (world.scenarioName === 'free') {
        if (drive.active) syncPedal();
        if (now - lastEnv > 150) { syncEnv(); lastEnv = now; }
      }
    }
    if (dirty || running) {
      drawStrips(); drawDyno(); drawMap();
      if (dirty || now - lastRead > 90) { updateReadouts(); lastRead = now; }
      if (running && now - lastSum > 400) { updateSummary(); lastSum = now; }
      dirty = false;
    }
    requestAnimationFrame(frame);
  }

  // ---------- views (hash routed) ----------
  const VIEWS = ['bench', 'concept', 'sensors', 'build'];
  function showView() {
    const want = (location.hash || '').replace('#', '');
    const v = VIEWS.indexOf(want) >= 0 ? want : 'bench';
    VIEWS.forEach((n) => { $('view-' + n).hidden = n !== v; });
    document.querySelectorAll('.tabs a').forEach((a) => a.setAttribute('aria-current', a.getAttribute('href') === '#' + v ? 'page' : 'false'));
    if (view) view.resize();
    dirty = true;
  }
  window.addEventListener('hashchange', showView);

  // ---------- start: load the default run finished, so the page opens with data on it ----------
  resetLog(); resetStats();
  pushHardware(); setHead('digi');
  syncSeg('mech-preset', cm.preset); syncSeg('digi-mode', cd.mode); syncSeg('fault', cd.fault); syncSeg('speed', '1');
  syncSeg('turbo', cg.turbo); syncSeg('governor', cg.governor); syncSeg('listen', audio ? audio.position : 'cabin'); syncSeg('exhaust', cg.exhaust);
  syncSeg('trim', world.cfg.vehicle.trim);
  loadScenario('pull3'); finish(); setRunning(false);
  computeDyno(); showView();
  requestAnimationFrame(frame);
  window.__bench = { world: world, log: () => log, view: view, audio: audio, drive: drive };
})();

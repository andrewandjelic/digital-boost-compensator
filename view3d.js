/* Cutaway 3D view of the VE pump's boost compensator and the proposed digital head.
 * Needs three.js r128 loaded first (global THREE). All sizes in mm, Y is up, the section plane is z = 0.
 * Dimensions come from published measurements of 300Tdi and sibling VE pumps (70 mm diaphragm,
 * 10 mm pin with a 9 to 5 mm cone over 10 mm of travel, M17 star wheel, 4 cover screws on about
 * 68 x 40 mm) and from photo estimates. They stand in until the real pump is measured.
 * The drive end of the pump is +x, the distributor head is -x.
 */
(function (root) {
  'use strict';
  const T = root.THREE;
  if (!T) { root.PumpView = null; return; }
  const TAU = Math.PI * 2;

  // Geometry of the compensator (mm). y = 0 is the joint face where the diaphragm is clamped.
  const G = {
    flangeR: 39, bodyR: 31, chamberR: 29, chamberFloorY: -30, bushR: 8.5, bushTopY: -14,
    boreR: 5.3, pinR: 5, coneR: 4.5, baseY: -34, followerY: -44, followerR: 1.9, followerLen: 24,
    plateR: 20, diaR: 35, blockX0: -40, blockX1: 60, blockY0: -100, blockDepth: 48,
    cavX0: 24, cavX1: 50, screwX: 34, screwZ: 20,
  };
  const COL = {
    alu: 0xa9b1ba, aluCut: 0x5f6b7a, body: 0x596270, steel: 0x7b8794, steelCut: 0x3f4853,
    rubber: 0x1c1f23, spring: 0xa9b2bc, mech: 0xe0692f, digi: 0x2f7fd8, brass: 0xc7a252,
    pcb: 0x2f8f5b, motor: 0x23272e, plastic: 0x30363f, hose: 0x15171a, magnet: 0xd23b3b, nylon: 0xe9e6dc,
  };
  const mat = (color, o) => new T.MeshStandardMaterial(Object.assign(
    { color: color, metalness: 0.25, roughness: 0.62, side: T.DoubleSide }, o || {}));

  /** Back half (z < 0) of a solid of revolution, with the two section faces filled in. */
  function halfLathe(profile, material, capMaterial) {
    const pts = profile.map((p) => new T.Vector2(p[0], p[1]));
    pts.push(pts[0].clone());
    const g = new T.Group();
    g.add(new T.Mesh(new T.LatheGeometry(pts, 44, Math.PI / 2, Math.PI), material));
    const cap = new T.ShapeGeometry(new T.Shape(profile.map((p) => new T.Vector2(p[0], p[1]))));
    const c1 = new T.Mesh(cap, capMaterial);
    const c2 = new T.Mesh(cap, capMaterial); c2.scale.x = -1;
    g.add(c1, c2);
    return g;
  }
  /** Round bar built from rings {y, r, cx?, clampX?}: cx offsets a ring (eccentric cone), clampX cuts a flat. */
  function loft(rings, seg) {
    seg = seg || 48;
    const pos = [], idx = [];
    rings.forEach((r) => {
      for (let j = 0; j < seg; j++) {
        const a = (j / seg) * TAU;
        let x = (r.cx || 0) + r.r * Math.cos(a);
        if (r.clampX !== undefined && x > r.clampX) x = r.clampX;
        pos.push(x, r.y, r.r * Math.sin(a));
      }
    });
    for (let i = 0; i < rings.length - 1; i++) {
      for (let j = 0; j < seg; j++) {
        const a = i * seg + j, b = i * seg + ((j + 1) % seg), c = a + seg, d = b + seg;
        idx.push(a, b, c, b, d, c);
      }
    }
    const first = rings[0], last = rings[rings.length - 1], o = (rings.length - 1) * seg;
    const top = pos.length / 3; pos.push(first.cx || 0, first.y, 0);
    for (let j = 0; j < seg; j++) idx.push(top, (j + 1) % seg, j);
    const bot = pos.length / 3; pos.push(last.cx || 0, last.y, 0);
    for (let j = 0; j < seg; j++) idx.push(bot, o + j, o + ((j + 1) % seg));
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }
  class Helix extends T.Curve {
    constructor(radius, turns, height) { super(); this.radius = radius; this.turns = turns; this.height = height; }
    getPoint(t, target) {
      const p = target || new T.Vector3();
      const a = t * this.turns * TAU;
      return p.set(this.radius * Math.cos(a), t * this.height, this.radius * Math.sin(a));
    }
  }
  /** Coil built at its free height; set scale.y = length / height to compress it. */
  function coil(radius, turns, wire, height, material) {
    const m = new T.Mesh(new T.TubeGeometry(new Helix(radius, turns, height), Math.round(turns * 28), wire, 8, false), material);
    m.userData.height = height;
    return m;
  }
  function cyl(r, len, material, axis) {
    const m = new T.Mesh(new T.CylinderGeometry(r, r, len, 28), material);
    if (axis === 'x') m.rotation.z = Math.PI / 2;
    if (axis === 'z') m.rotation.x = Math.PI / 2;
    return m;
  }
  const box = (w, h, d, material) => new T.Mesh(new T.BoxGeometry(w, h, d), material);
  function at(obj, x, y, z) { obj.position.set(x, y, z); return obj; }
  function gear(rOuter, rRoot, rHole, teeth, thick, material) {
    const s = new T.Shape();
    for (let i = 0; i < teeth; i++) {
      const a0 = (i / teeth) * TAU, step = TAU / teeth;
      const pts = [[rRoot, a0], [rOuter, a0 + step * 0.18], [rOuter, a0 + step * 0.5], [rRoot, a0 + step * 0.68]];
      pts.forEach((p, k) => {
        const x = p[0] * Math.cos(p[1]), y = p[0] * Math.sin(p[1]);
        if (i === 0 && k === 0) s.moveTo(x, y); else s.lineTo(x, y);
      });
    }
    const hole = new T.Path(); hole.absarc(0, 0, rHole, 0, TAU, true); s.holes.push(hole);
    const m = new T.Mesh(new T.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false, curveSegments: 20 }), material);
    m.rotation.x = -Math.PI / 2;   // lay it flat: extrusion along +y
    return m;
  }

  function PumpView(stage, labelLayer) {
    this.stage = stage; this.labelLayer = labelLayer;
    this.renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(root.devicePixelRatio || 1, 2));
    this.renderer.outputEncoding = T.sRGBEncoding;
    stage.appendChild(this.renderer.domElement);
    this.scene = new T.Scene();
    this.camera = new T.PerspectiveCamera(30, 1, 10, 4000);
    this.orbit = { theta: 0.5, phi: 0.25, radius: 400, target: new T.Vector3(6, -8, 0) };
    this.home = Object.assign({}, this.orbit, { target: this.orbit.target.clone() });
    this.head = 'digi'; this.showLabels = true; this.callouts = [];
    this.hw = { mech: { depth: 2, ecc: 0.25, stroke: 10, pinRot: 0 }, digi: { depth: 4, stroke: 10 } };
    this.state = { z: 0, follower: 0, boost: 0, pedal: 0, starTurns: 0, restStop: 0 };

    this.scene.add(new T.HemisphereLight(0xffffff, 0x39414c, 0.62));
    const key = new T.DirectionalLight(0xffffff, 0.58); key.position.set(160, 260, 300); this.scene.add(key);
    const fill = new T.DirectionalLight(0xdfe8ff, 0.2); fill.position.set(-260, 120, 120); this.scene.add(fill);

    this.M = {
      alu: mat(COL.alu), aluCut: mat(COL.aluCut, { roughness: 0.85, metalness: 0.05 }),
      body: mat(COL.body, { roughness: 0.8, metalness: 0.1 }), steel: mat(COL.steel, { metalness: 0.45, roughness: 0.45 }),
      steelCut: mat(COL.steelCut, { roughness: 0.85, metalness: 0.05 }), rubber: mat(COL.rubber, { roughness: 0.95, metalness: 0 }),
      spring: mat(COL.spring, { metalness: 0.5, roughness: 0.4 }), brass: mat(COL.brass, { metalness: 0.5, roughness: 0.4 }),
      mech: mat(COL.mech, { metalness: 0.3, roughness: 0.5, flatShading: true }),
      digi: mat(COL.digi, { metalness: 0.3, roughness: 0.5, flatShading: true }),
      pcb: mat(COL.pcb, { roughness: 0.7, metalness: 0 }), motor: mat(COL.motor, { roughness: 0.5 }),
      plastic: mat(COL.plastic, { roughness: 0.75, metalness: 0 }), hose: mat(COL.hose, { roughness: 0.9, metalness: 0 }),
      magnet: mat(COL.magnet, { roughness: 0.5 }), nylon: mat(COL.nylon, { roughness: 0.8, metalness: 0 }),
    };
    this._buildPumpBody();
    this._buildCommon();
    this._buildMechHead();
    this._buildDigiHead();
    this.setHardware(this.hw);
    this.setHead('digi');
    this._bindOrbit();
    const ro = new ResizeObserver(() => this.resize()); ro.observe(stage);
    this.resize();
  }

  // ---------- the rest of the pump, simplified, for context ----------
  PumpView.prototype._buildPumpBody = function () {
    const M = this.M, g = new T.Group(); this.scene.add(g);
    const yTop = G.blockY0, cy = yTop - 52;
    g.add(at(box(175, 96, 112, M.body), 20, yTop - 48, 0));                  // main housing
    g.add(at(box(52, G.baseY - yTop, 96, M.body), 86, (G.baseY + yTop) / 2, 0)); // governor cover, uncut part
    g.add(at(cyl(36, 46, M.body, 'x'), -90, cy, 0));                         // distributor head
    [[-17, -17], [17, -17], [-17, 17], [17, 17]].forEach((p) => {            // delivery valve holders
      g.add(at(cyl(8, 26, M.steel, 'x'), -126, cy + p[0], p[1]));
      g.add(at(cyl(3.2, 22, M.steelCut, 'x'), -148, cy + p[0], p[1]));
    });
    g.add(at(cyl(10, 44, M.steel), -92, yTop + 4, 26));                      // stop solenoid
    this._callout(g, [-92, yTop + 26, 26], 'Stop solenoid', 'L', 'both');
    g.add(at(cyl(20, 34, M.body, 'x'), 125, cy, 0));                         // drive end
    g.add(at(cyl(46, 9, M.steel, 'x'), 146, cy, 0));                         // drive flange
    g.add(at(cyl(11, 14, M.steelCut, 'x'), 156, cy, 0));
    g.add(at(cyl(19, 132, M.body, 'z'), 10, yTop - 104, 0));                 // timing advance piston housing
    // full-load (max-fuel) screw in the governor cover, head end
    const screw = new T.Group();
    screw.add(cyl(3.2, 30, M.steel, 'x'));
    screw.add(at(cyl(6.2, 5, M.steelCut, 'x'), 6, 0, 0));
    this.fuelScrew = at(screw, G.blockX0 - 13, -74, -26); g.add(this.fuelScrew);
    this._callout(this.fuelScrew, [-10, 0, 0], 'Max-fuel screw', 'L', 'both');
    // throttle lever on the governor cover
    const lev = new T.Group();
    lev.add(cyl(5, 14, M.steel));
    lev.add(at(box(58, 4, 10, M.steel), 26, 6, 0));
    lev.add(at(cyl(3, 8, M.brass), 52, 10, 0));
    this.throttle = at(lev, 84, G.baseY + 7, 14); g.add(this.throttle);
    this._callout(this.throttle, [40, 10, 0], 'Throttle lever', 'R', 'both');
  };

  // ---------- parts both heads share: lower housing, sectioned cover block, follower, stop lever ----------
  PumpView.prototype._buildCommon = function () {
    const M = this.M, g = new T.Group(); this.scene.add(g);
    g.add(halfLathe([[G.boreR, G.baseY], [G.bodyR, G.baseY], [G.bodyR, -6], [G.flangeR, -6], [G.flangeR, 0],
      [G.chamberR, 0], [G.chamberR, G.chamberFloorY], [G.bushR, G.chamberFloorY], [G.bushR, G.bushTopY], [G.boreR, G.bushTopY]],
      M.alu, M.aluCut));
    // screw ears and the two cover screws behind the section (4 screws on about 68 x 40 mm)
    [-1, 1].forEach((sx) => {
      g.add(at(cyl(7, 11, M.alu), sx * G.screwX, -0.5, -G.screwZ));
      g.add(at(cyl(4.6, 3, M.steel), sx * G.screwX, 6.5, -G.screwZ));
    });
    // sectioned block under the housing: bores for the pin and follower, cavity for the stop lever
    const fy = G.followerY, fr = G.followerR + 0.25, b = G.boreR;
    const s = new T.Shape();
    [[G.blockX0, G.baseY], [-b, G.baseY], [-b, fy - 18], [b, fy - 18], [b, fy - fr], [G.cavX0, fy - fr], [G.cavX0, -92],
      [G.cavX1, -92], [G.cavX1, -38], [G.cavX0, -38], [G.cavX0, fy + fr], [b, fy + fr], [b, G.baseY], [G.blockX1, G.baseY],
      [G.blockX1, G.blockY0], [G.blockX0, G.blockY0]].forEach((p, i) => (i ? s.lineTo(p[0], p[1]) : s.moveTo(p[0], p[1])));
    const face = new T.Mesh(new T.ExtrudeGeometry(s, { depth: 7, bevelEnabled: false }), M.aluCut);
    face.position.z = -7; g.add(face);
    const w = G.blockX1 - G.blockX0, h = G.baseY - G.blockY0;
    g.add(at(box(w, h, G.blockDepth - 7, M.alu), (G.blockX0 + G.blockX1) / 2, (G.baseY + G.blockY0) / 2, -7 - (G.blockDepth - 7) / 2));

    // follower (Bosch: guide pin), on the drive-end side of the cone
    const f = new T.Group(), L = G.followerLen, r = G.followerR;
    f.add(at(cyl(r, L - r, M.steel, 'x'), r + (L - r) / 2, 0, 0));
    f.add(at(new T.Mesh(new T.SphereGeometry(r, 20, 14), M.steel), r, 0, 0));
    this.follower = at(f, G.coneR, fy, 0); g.add(this.follower);
    this._callout(this.follower, [12, 0, 2], 'Follower pin', 'R', 'both');
    // reverse lever: top end rests on the follower, bottom end is the full-load stop for the governor lever
    const lever = new T.Group();
    lever.add(box(4.5, 40, 6, M.steel));
    lever.add(cyl(2.6, 8, M.brass, 'z'));
    this.lever = at(lever, G.coneR + L + 2.3, fy - 16, -3); g.add(this.lever);
    this._callout(this.lever, [0, -18, 3], 'Stop lever to governor', 'R', 'both');
  };

  // ---------- stock compensator: cover, diaphragm, spring, star wheel, eccentric cone pin ----------
  PumpView.prototype._buildMechHead = function () {
    const M = this.M, g = new T.Group(); this.mech = g; this.scene.add(g);
    g.add(halfLathe([[G.flangeR, 0.6], [G.flangeR, 5], [35, 5], [35, 10], [24, 20], [10, 20], [10, 27], [4.2, 27], [4.2, 15],
      [22, 15], [31, 8], [31, 0.6]], M.alu, M.aluCut));
    // stop screw in the cover ("smoke screw"): the diaphragm's rest position
    const sc = new T.Group();
    sc.add(at(cyl(4, 30, M.steel), 0, 19, 0));
    sc.add(at(new T.Mesh(new T.CylinderGeometry(7.5, 7.5, 5, 6), M.steelCut), 0, 29.5, 0));
    this.smokeScrew = sc; g.add(sc);
    this._callout(sc, [0, 33, 0], 'Smoke screw (rest stop)', 'R', 'mech');
    // boost connection: banjo on the side of the cover
    const port = new T.Group();
    port.add(at(cyl(6, 12, M.steel, 'x'), -36, 13, -10));
    port.add(at(cyl(4.2, 60, M.hose, 'x'), -70, 13, -10));
    g.add(port);
    this._callout(port, [-58, 13, -10], 'Boost from the manifold', 'L', 'mech');
    // pressure tint above the diaphragm
    this.boostGlow = new T.Mesh(new T.CylinderGeometry(30, 30, 12, 32, 1, false, Math.PI / 2, Math.PI),
      new T.MeshBasicMaterial({ color: COL.mech, transparent: true, opacity: 0, depthWrite: false, side: T.DoubleSide }));
    this.boostGlow.position.y = 8; g.add(this.boostGlow);
    // spacer that sets the stroke (the white plastic washer in the well)
    g.add(halfLathe([[5.7, G.bushTopY], [G.bushR, G.bushTopY], [G.bushR, G.bushTopY + 2.5], [5.7, G.bushTopY + 2.5]], M.nylon, M.nylon));
    this._callout(g, [-7.5, G.bushTopY + 1.2, 0], 'Stroke spacer', 'L', 'mech');
    // diaphragm (rebuilt as it flexes), spring and star wheel
    this.diaphragm = new T.Mesh(new T.BufferGeometry(), M.rubber); g.add(this.diaphragm);
    this._callout(g, [-32, 0.5, 0], 'Diaphragm', 'L', 'mech');
    this.mechSpring = coil(11.7, 3.5, 1.3, 24.5, M.spring); g.add(this.mechSpring);
    this._callout(g, [-11.7, -17, 0], 'Spring', 'L', 'mech');
    this.starWheel = gear(16, 14.2, G.bushR + 0.3, 40, 4, M.brass); g.add(this.starWheel);
    this._callout(this.starWheel, [-15, 0, 2], 'Star wheel (spring preload)', 'L', 'mech');
    // pin + diaphragm plates
    this.mechPin = new T.Group(); g.add(this.mechPin);
    this.mechPinBody = new T.Mesh(new T.BufferGeometry(), M.mech); this.mechPin.add(this.mechPinBody);
    this.mechPin.add(cyl(G.plateR, 3, M.steel));
    this.mechPin.add(at(cyl(6, 2.2, M.steelCut), 0, 2.6, 0));
    this._callout(this.mechPin, [-2, G.followerY + 5, 4], 'Eccentric cone pin', 'L', 'mech');
  };

  // ---------- digital head: adapter, linear stepper, lead screw, position sensor, MAP sensor, ramp pin ----------
  PumpView.prototype._buildDigiHead = function () {
    const M = this.M, g = new T.Group(); this.digi = g; this.scene.add(g);
    g.add(halfLathe([[G.flangeR, 0.6], [G.flangeR, 6], [22, 6], [22, 38], [19, 38], [19, 4], [5.9, 4], [5.9, 0.6]], M.alu, M.aluCut));
    this._callout(g, [-31, 3.5, 0], 'Adapter on the four cover screws', 'L', 'digi');
    g.add(at(box(42, 4, 42, M.alu), 0, 40, 0));                              // motor mounting plate
    const motor = new T.Group();
    motor.add(at(box(28.2, 32, 28.2, M.motor), 0, 16, 0));
    motor.add(at(box(28.2, 3, 28.2, M.steel), 0, 33.5, 0));
    motor.add(at(box(9, 6, 5, M.plastic), 0, 27, -16.5));
    this.motor = at(motor, 0, 42, 0); g.add(motor);
    this._callout(motor, [-14.1, 18, 8], 'Linear stepper', 'L', 'digi');
    // lead screw: turns in the motor's nut, moves the pin
    const screw = new T.Group();
    screw.add(at(cyl(2.3, 58, M.steel), 0, 55, 0));
    const thread = coil(2.5, 29, 0.42, 58, M.spring); thread.position.y = 26; screw.add(thread);
    this.leadScrew = screw; g.add(screw);
    this._callout(screw, [2.6, 80, 0], 'Lead screw', 'R', 'digi');
    // carriage on the pin: keeps it from turning, carries the sensor magnet
    this.digiPin = new T.Group(); g.add(this.digiPin);
    this.digiPinBody = new T.Mesh(new T.BufferGeometry(), M.digi); this.digiPin.add(this.digiPinBody);
    this.digiPin.add(at(box(15, 7, 9, M.steelCut), 2.5, 22, 0));
    this.digiPin.add(at(box(2.5, 4, 4, M.magnet), 11, 22, 0));
    this._callout(this.digiPin, [-2, G.followerY + 5, 4], 'Ramp pin (replaces the cone)', 'L', 'digi');
    g.add(at(box(1.6, 26, 9, M.pcb), 17.6, 20, -1));                         // hall sensor board on the tower wall
    g.add(at(box(2.2, 4, 4, M.plastic), 16, 17, -1));
    this._callout(g, [17.6, 30, 0], 'Position sensor', 'R', 'digi');
    this.digiSpring = coil(10, 4, 0.8, 14.3, M.spring); g.add(this.digiSpring);
    this._callout(g, [-10, 9, 0], 'Anti-backlash spring', 'L', 'digi');
    // MAP sensor takes the boost hose that used to feed the diaphragm
    const map = new T.Group();
    map.add(box(18, 24, 14, M.plastic));
    map.add(at(cyl(3.2, 12, M.plastic, 'x'), -15, -4, 0));
    map.add(at(cyl(4.2, 46, M.hose, 'x'), -42, -4, 0));
    map.add(at(box(8, 7, 10, M.pcb), 0, 15.5, 0));
    this.mapSensor = at(map, -32, 24, -12); g.add(map);
    this._callout(map, [-9, 6, 7], 'Boost pressure sensor', 'L', 'digi');
  };

  // ---------- geometry that depends on the pin set-up ----------
  PumpView.prototype.setHardware = function (hw) {
    this.hw = hw;
    const R = G.pinR, C = G.coneR, fy = G.followerY;
    // stock pin: 10 mm guide shaft, then a cone that is thin at the top and 9 mm at the bottom,
    // sitting off-centre on the shaft so that turning the pin moves the follower in or out
    const m = hw.mech, top = fy + m.stroke;
    const cone = (u) => ({ r: C - m.depth * u, cx: -m.ecc });
    let rings = [{ y: -1.5, r: R }, { y: top + 2.5, r: R }];
    rings.push(Object.assign({ y: top + 0.6 }, cone(1)), Object.assign({ y: top }, cone(1)));
    for (let i = 1; i <= 8; i++) rings.push(Object.assign({ y: top - (m.stroke * i) / 8 }, cone(1 - i / 8)));
    rings.push({ y: fy - 0.5, r: R }, { y: fy - 4, r: R });
    this.mechPinBody.geometry.dispose(); this.mechPinBody.geometry = loft(rings);
    this.mechPin.rotation.y = -(m.pinRot || 0) * Math.PI / 180;
    // digital pin: same shaft, a flat ramp on the follower side, held from turning by the carriage
    const d = hw.digi, dtop = fy + d.stroke;
    rings = [{ y: 28, r: 3.2 }, { y: 16, r: 3.2 }, { y: 16, r: R }, { y: dtop + 3, r: R }];
    rings.push({ y: dtop + 1.2, r: R, clampX: C - d.depth }, { y: dtop, r: R, clampX: C - d.depth });
    for (let i = 1; i <= 8; i++) rings.push({ y: dtop - (d.stroke * i) / 8, r: R, clampX: C - d.depth * (1 - i / 8) });
    rings.push({ y: fy - 0.5, r: R }, { y: fy - 4, r: R });
    this.digiPinBody.geometry.dispose(); this.digiPinBody.geometry = loft(rings);
    this._lastZ = null;
  };

  PumpView.prototype.setHead = function (head) {
    this.head = head;
    this.mech.visible = head === 'mech';
    this.digi.visible = head === 'digi';
    this._lastZ = null;
  };

  /** s: {z, follower, boost, pedal, starTurns, restStop} for the head being shown. */
  PumpView.prototype.update = function (s) {
    Object.assign(this.state, s);
    const z = this.state.z;
    const rest = this.head === 'mech' ? G.coneR + this.hw.mech.ecc : G.coneR;
    this.follower.position.x = rest - this.state.follower;
    this.lever.rotation.z = Math.atan2(this.state.follower, 16);
    this.throttle.rotation.y = 0.35 + this.state.pedal * 0.75;
    if (this.head === 'mech') {
      this.mechPin.position.y = -z;
      this.smokeScrew.position.y = -this.state.restStop;
      const seatY = -26 - this.state.starTurns * 1.0;       // softer preload = seat wound down the M17 thread
      this.starWheel.position.y = seatY - 4;
      this.starWheel.rotation.z = this.state.starTurns * TAU;
      this.mechSpring.position.y = seatY;
      this.mechSpring.scale.y = Math.max(3, -z - 1.5 - seatY) / this.mechSpring.userData.height;
      this.boostGlow.material.opacity = Math.min(0.6, this.state.boost * 0.55);
      if (this._lastZ === null || Math.abs(z - this._lastZ) > 0.03) {
        const pts = [[G.plateR, -z], [24, -z - 2.6], [28, -z * 0.5 - 3], [32, 0.3], [G.diaR, 0.3]]
          .map((p) => new T.Vector2(p[0], p[1]));
        this.diaphragm.geometry.dispose();
        this.diaphragm.geometry = new T.LatheGeometry(pts, 44, Math.PI / 2, Math.PI);
        this._lastZ = z;
      }
    } else {
      this.digiPin.position.y = -z;
      this.leadScrew.position.y = -z;
      this.leadScrew.rotation.y = (z / 2) * TAU;          // 2 mm lead
      this.digiSpring.position.y = 4.2;
      this.digiSpring.scale.y = Math.max(3, 18.5 - z - 4.2) / this.digiSpring.userData.height;
    }
  };

  // ---------- callout labels: HTML over the canvas, leaders drawn in an SVG ----------
  PumpView.prototype._callout = function (parent, local, text, side, head) {
    const anchor = new T.Object3D(); anchor.position.set(local[0], local[1], local[2]); parent.add(anchor);
    const el = document.createElement('div'); el.className = 'callout'; el.textContent = text;
    this.callouts.push({ anchor: anchor, el: el, side: side, head: head });
  };
  PumpView.prototype._layoutCallouts = function () {
    const layer = this.labelLayer; if (!layer) return;
    if (!this._svg) {
      this._svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      this._svg.setAttribute('class', 'callout-lines'); layer.appendChild(this._svg);
      this.callouts.forEach((c) => {
        layer.appendChild(c.el);
        c.line = document.createElementNS('http://www.w3.org/2000/svg', 'path'); this._svg.appendChild(c.line);
        c.dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle'); c.dot.setAttribute('r', '2.5');
        this._svg.appendChild(c.dot);
      });
    }
    const W = this.stage.clientWidth, H = this.stage.clientHeight, v = new T.Vector3();
    const narrow = W < 520;
    const active = [];
    this.callouts.forEach((c) => {
      const on = this.showLabels && (c.head === 'both' || c.head === this.head);
      c.el.hidden = !on; c.line.style.display = c.dot.style.display = on ? '' : 'none';
      if (!on) return;
      c.anchor.getWorldPosition(v); v.project(this.camera);
      c.sx = (v.x * 0.5 + 0.5) * W; c.sy = (-v.y * 0.5 + 0.5) * H;
      active.push(c);
    });
    ['L', 'R'].forEach((side) => {
      const col = active.filter((c) => c.side === side).sort((a, b) => a.sy - b.sy);
      const gap = narrow ? 20 : 26;
      let y = 10;
      col.forEach((c) => { c.ly = Math.max(y, Math.min(H - 24, c.sy - 10)); y = c.ly + gap; });
      // if the column ran off the bottom, push it back up
      let over = col.length ? col[col.length - 1].ly + 22 - H : 0;
      for (let i = col.length - 1; i >= 0 && over > 0; i--) {
        col[i].ly -= over; over = i > 0 ? Math.max(0, col[i - 1].ly + gap - col[i].ly) : 0;
      }
      col.forEach((c) => {
        const w = c.el.offsetWidth, x = side === 'L' ? 8 : W - 8 - w;
        c.el.style.transform = 'translate(' + x.toFixed(1) + 'px,' + c.ly.toFixed(1) + 'px)';
        const ex = side === 'L' ? x + w + 4 : x - 4, ey = c.ly + 10;
        const kx = side === 'L' ? Math.min(ex + 14, c.sx) : Math.max(ex - 14, c.sx);
        c.line.setAttribute('d', 'M' + ex.toFixed(1) + ' ' + ey.toFixed(1) + ' L' + kx.toFixed(1) + ' ' + ey.toFixed(1)
          + ' L' + c.sx.toFixed(1) + ' ' + c.sy.toFixed(1));
        c.dot.setAttribute('cx', c.sx.toFixed(1)); c.dot.setAttribute('cy', c.sy.toFixed(1));
      });
    });
  };

  // ---------- camera ----------
  PumpView.prototype._applyCamera = function () {
    const o = this.orbit;
    const ce = Math.cos(o.phi);
    this.camera.position.set(o.target.x + o.radius * ce * Math.sin(o.theta), o.target.y + o.radius * Math.sin(o.phi),
      o.target.z + o.radius * ce * Math.cos(o.theta));
    this.camera.lookAt(o.target);
  };
  PumpView.prototype.resetCamera = function () {
    Object.assign(this.orbit, this.home, { target: this.home.target.clone() });
  };
  PumpView.prototype.zoom = function (factor) {
    this.orbit.radius = Math.max(110, Math.min(900, this.orbit.radius * factor));
  };
  PumpView.prototype._bindOrbit = function () {
    const el = this.renderer.domElement, o = this.orbit;
    let drag = null;
    el.addEventListener('pointerdown', (e) => {
      drag = { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey };
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
      if (drag.pan) {
        const k = o.radius / 700;
        const right = new T.Vector3().setFromMatrixColumn(this.camera.matrix, 0);
        const up = new T.Vector3().setFromMatrixColumn(this.camera.matrix, 1);
        o.target.addScaledVector(right, -dx * k).addScaledVector(up, dy * k);
      } else {
        o.theta -= dx * 0.008;
        o.phi = Math.max(-0.5, Math.min(1.35, o.phi + dy * 0.006));
      }
    });
    const end = () => { drag = null; };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('wheel', (e) => {
      if (!e.ctrlKey && !drag) return;          // plain scrolling still scrolls the page
      e.preventDefault(); this.zoom(e.deltaY > 0 ? 1.1 : 0.9);
    }, { passive: false });
  };
  PumpView.prototype.resize = function () {
    const w = this.stage.clientWidth, h = this.stage.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // keep the whole head in frame on narrow stages
    this.camera.fov = w / h < 0.9 ? 44 : 30;
    this.camera.updateProjectionMatrix();
  };
  PumpView.prototype.render = function () {
    this._applyCamera();
    this.renderer.render(this.scene, this.camera);
    this._layoutCallouts();
  };

  PumpView.G = G;
  root.PumpView = PumpView;
})(typeof window !== 'undefined' ? window : globalThis);

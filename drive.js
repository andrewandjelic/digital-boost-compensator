/* Drive view: a low-poly world that shows what the bench's two trucks are doing.
 * Needs three.js r128 (global THREE), track.js (global Track) and chassis.js (global ChassisModel).
 * x east, z south, y up, metres.
 *
 * Scripted runs are played on the loop road (flat runs on the highway, the towing run on the 7 % ramp,
 * the altitude pull on the pass). In Free drive the truck in focus is driven here (W A S D, or an
 * autopilot that keeps to the loop). The chassis model moves it: each wheel stands on its own patch of
 * ground with its own grip, so the truck can spin its wheels, slide, lock its brakes and lift a wheel.
 * The land under it sets the grade and the rolling resistance the engine model sees.
 * The other truck gets the same pedal, gear and road, and is drawn at the distance it has gained or lost.
 */
(function (root) {
  'use strict';
  const T = root.THREE, TK = root.Track, CM = root.ChassisModel;
  if (!T || !TK || !CM) { root.DriveView = null; return; }
  const clamp = TK.clamp, lerp = TK.lerp, smooth = TK.smooth;
  const WB = 2.36, TRACK_W = 1.49, WHEEL_R = 0.41;     // Defender 90 wheelbase, track and tyre radius, m
  const UNDER = 0.0034;                                // rad of extra lock per m/s2 of cornering: how much the truck understeers
  // what each kind of ground throws up behind a wheel: colour, how thick, how long it hangs
  const DUST = {
    gravel: [0.66, 0.62, 0.52, 0.22, 1.5], dirt: [0.55, 0.45, 0.33, 0.24, 1.6], grass: [0.52, 0.50, 0.36, 0.14, 1.2],
    sand: [0.66, 0.59, 0.42, 0.34, 1.8], mud: [0.31, 0.24, 0.17, 0.5, 0.75], rock: [0.6, 0.58, 0.55, 0.12, 1.0],
  };
  const GROUND = { gravel: [0.53, 0.51, 0.46], dirt: [0.47, 0.37, 0.26], mud: [0.29, 0.22, 0.16], sand: [0.72, 0.66, 0.47], rock: [0.50, 0.49, 0.47] };
  const BODY = { mech: 0xcf6a2e, digi: 0x2f7bd6 };    // the other truck wears its pump's chart colour
  const HERO = 0x2f5b3f;                               // the truck you sit in: Defender green, like Andrew's
  const NAME = { mech: 'Stock pump', digi: 'Digital head' };
  const CAMS = ['cabin', 'bay', 'exhaust'];
  const HAZE = [0.80, 0.87, 0.93], ZENITH = [0.36, 0.58, 0.86];
  const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const wrapPi = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

  // ---------- flat-shaded triangle soup with a colour per face ----------
  function Soup() { this.p = []; this.c = []; }
  Soup.prototype.tri = function (a, b, c, col) {
    this.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    for (let i = 0; i < 3; i++) this.c.push(col[0], col[1], col[2]);
  };
  Soup.prototype.quad = function (a, b, c, d, col) { this.tri(a, b, c, col); this.tri(a, c, d, col); };
  Soup.prototype.box = function (x0, x1, y0, y1, z0, z1, side, top) {
    this.quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], top || side);
    this.quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], side);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], side);
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], side);
    this.quad([x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0], side);
  };
  Soup.prototype.geometry = function () {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute('color', new T.BufferAttribute(new Float32Array(this.c), 3));
    g.computeVertexNormals();
    return g;
  };
  function mergeFlat(parts) {
    const s = new Soup();
    parts.forEach((pt) => {
      const g = pt.g.index ? pt.g.toNonIndexed() : pt.g, a = g.attributes.position.array;
      for (let i = 0; i < a.length; i += 9) {
        s.tri([a[i], a[i + 1], a[i + 2]], [a[i + 3], a[i + 4], a[i + 5]], [a[i + 6], a[i + 7], a[i + 8]], pt.col);
      }
    });
    return s.geometry();
  }
  const lambertVC = () => new T.MeshLambertMaterial({ vertexColors: true });

  // ---------- the land ----------
  function buildTerrain(tr) {
    const gw = tr.gw, gh = tr.gh, c = tr.B.cell, n = gw * gh, H = tr.H;
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
    const C = {
      sand: [0.74, 0.68, 0.49], bed: [0.36, 0.47, 0.44], g1: [0.42, 0.60, 0.30], g2: [0.55, 0.66, 0.34],
      forest: [0.29, 0.46, 0.27], rock: [0.53, 0.51, 0.48], snow: [0.95, 0.96, 0.98], verge: [0.56, 0.62, 0.36],
      mud: [0.36, 0.31, 0.23],
    };
    const rnd = TK.mulberry(7);
    for (let j = 0; j < gh; j++) {
      for (let i = 0; i < gw; i++) {
        const k = j * gw + i, x = tr.B.x0 + i * c, z = tr.B.z0 + j * c, y = H[k];
        const hx = H[j * gw + Math.min(gw - 1, i + 1)] - H[j * gw + Math.max(0, i - 1)];
        const hz = H[Math.min(gh - 1, j + 1) * gw + i] - H[Math.max(0, j - 1) * gw + i];
        const slope = Math.hypot(hx, hz) / (2 * c), nz = TK.fbm(x / 300, z / 300, 2);
        const kind = tr.landKind(x, z, y);
        let cl;
        if (y < tr.WATER - 0.1) cl = C.bed;
        else if (kind === tr.SURF.MUD) cl = C.mud;
        else if (kind === tr.SURF.SAND) cl = C.sand;
        else {
          cl = mix3(C.g1, C.g2, clamp(nz + 0.5, 0, 1));
          cl = mix3(cl, C.forest, 0.65 * smooth(50, 240, y));
          cl = mix3(cl, C.verge, 0.6 * (1 - smooth(20, 60, tr.D[k])));
          cl = mix3(cl, C.rock, Math.max(smooth(0.42, 0.8, slope), smooth(360, 500, y + 50 * nz)));
          cl = mix3(cl, C.snow, smooth(540, 640, y + 60 * nz) * (1 - 0.5 * smooth(0.9, 1.5, slope)));
        }
        const jit = 0.94 + 0.12 * rnd();
        pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
        col[k * 3] = cl[0] * jit; col[k * 3 + 1] = cl[1] * jit; col[k * 3 + 2] = cl[2] * jit;
      }
    }
    const idx = new Uint32Array((gw - 1) * (gh - 1) * 6);
    let t = 0;
    for (let j = 0; j < gh - 1; j++) {
      for (let i = 0; i < gw - 1; i++) {
        const a = j * gw + i, b = a + 1, cc = a + gw, d = cc + 1;
        if ((i + j) & 1) { idx[t++] = a; idx[t++] = cc; idx[t++] = d; idx[t++] = a; idx[t++] = d; idx[t++] = b; }
        else { idx[t++] = a; idx[t++] = cc; idx[t++] = b; idx[t++] = b; idx[t++] = cc; idx[t++] = d; }
      }
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setAttribute('color', new T.BufferAttribute(col, 3));
    g.setIndex(new T.BufferAttribute(idx, 1));
    return new T.Mesh(g, new T.MeshPhongMaterial({ vertexColors: true, flatShading: true, shininess: 0, specular: 0x000000 }));
  }

  // ---------- the road and its paint ----------
  function buildRoad(tr) {
    const s = new Soup(), paint = new Soup(), N = tr.N, sk = tr.ROAD.skirt;
    const asphalt = [0.235, 0.245, 0.265], gravel = [0.47, 0.46, 0.41], white = [0.92, 0.92, 0.88], yellow = [0.88, 0.72, 0.22];
    const at = (i, left, dy) => {
      const k = ((i % N) + N) % N, psi = tr.PSI[k];
      return [tr.X[k] + Math.cos(psi) * left, tr.E[k] + dy, tr.Z[k] - Math.sin(psi) * left];
    };
    const mid = (i, t, left, dy) => { const a = at(i, left, dy), b = at(i + 1, left, dy); return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; };
    const stripe = (i, t0, t1, left, w, col) => {
      paint.quad(mid(i, t0, left + w / 2, 0.03), mid(i, t0, left - w / 2, 0.03), mid(i, t1, left - w / 2, 0.03), mid(i, t1, left + w / 2, 0.03), col);
    };
    for (let i = 0; i < N; i++) {
      const h0 = tr.HW[i], h1 = tr.HW[(i + 1) % N], shade = 0.95 + 0.1 * ((i * 7919) % 13) / 13;
      const col = [asphalt[0] * shade, asphalt[1] * shade, asphalt[2] * shade];
      s.quad(at(i, h0, 0), at(i, -h0, 0), at(i + 1, -h1, 0), at(i + 1, h1, 0), col);
      s.quad(at(i, h0 + sk, -1.4), at(i, h0, 0), at(i + 1, h1, 0), at(i + 1, h1 + sk, -1.4), gravel);
      s.quad(at(i, -h0, 0), at(i, -h0 - sk, -1.4), at(i + 1, -h1 - sk, -1.4), at(i + 1, -h1, 0), gravel);
      stripe(i, 0, 1, h0 - 0.3, 0.14, white); stripe(i, 0, 1, -h0 + 0.3, 0.14, white);
      if (h0 > 5.6) {
        stripe(i, 0, 1, 0.16, 0.12, yellow); stripe(i, 0, 1, -0.16, 0.12, yellow);
        if (i % 2 === 0) { stripe(i, 0, 0.6, h0 / 2, 0.13, white); stripe(i, 0, 0.6, -h0 / 2, 0.13, white); }
      } else if (i % 2 === 0) stripe(i, 0, 0.6, 0, 0.13, yellow);
    }
    // a line across the highway where the scripted runs start
    const i0 = Math.round((tr.marks.highway + 2.2) / tr.ds);
    paint.quad(at(i0, tr.HW[i0], 0.03), at(i0, 0, 0.03), mid(i0, 0.07, 0, 0.03), mid(i0, 0.07, tr.HW[i0], 0.03), white);
    paint.quad(at(i0, 0, 0.03), at(i0, -tr.HW[i0], 0.03), mid(i0, 0.07, -tr.HW[i0], 0.03), mid(i0, 0.07, 0, 0.03), white);
    const road = new T.Mesh(s.geometry(), lambertVC());
    const lines = new T.Mesh(paint.geometry(), new T.MeshBasicMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
    return [road, lines];
  }

  // ---------- the off-road trail: its own fine grid of ground, drawn exactly as the tyres feel it ----------
  function buildTrail(tr) {
    const tl = tr.trail, n = tl.N, nu = tl.nu, cols = nu + 2, pos = new Float32Array(n * cols * 3), col = new Float32Array(n * cols * 3);
    const verge = [0.50, 0.55, 0.33], rnd = TK.mulberry(31);
    for (let i = 0; i < n; i++) {
      const c = Math.cos(tl.PSI[i]), s = Math.sin(tl.PSI[i]), half = tl.HALF[i], g = GROUND[tr.KINDS[tl.KIND[i]]] || GROUND.dirt;
      const shade = 0.9 + 0.2 * rnd();
      for (let j = 0; j < cols; j++) {
        const k = (i * cols + j) * 3, skirt = j === 0 || j === cols - 1, u = skirt ? (j === 0 ? -2 : 2) : tl.U[j - 1];
        const q = tl.qAt(u, half) + (skirt ? Math.sign(u) * 2.2 : 0);          // metres to the left of the trail
        const y = skirt ? tl.H[i * nu + (j === 0 ? 0 : nu - 1)] - 1.9 : tl.H[i * nu + j - 1];
        pos[k] = tl.X[i] + c * q; pos[k + 1] = y; pos[k + 2] = tl.Z[i] - s * q;
        // hollows are drawn darker and humps lighter, so ruts, steps and moguls read from a distance
        const w = Math.abs(u) <= 1 ? 0 : Math.abs(u) >= 2 ? 1 : 0.6, jit = shade * (0.95 + 0.1 * rnd()) * clamp(1 + 2.2 * (y - tl.E[i]), 0.62, 1.3);
        for (let m = 0; m < 3; m++) col[k + m] = lerp(g[m], verge[m], w) * jit;
      }
    }
    const idx = new Uint32Array((n - 1) * (cols - 1) * 6);
    let t = 0;
    for (let i = 0; i < n - 1; i++) {
      for (let j = 0; j < cols - 1; j++) {
        const a = i * cols + j, b = a + 1, cc = a + cols, d = cc + 1;      // j runs right to left, i runs along the trail
        idx[t++] = a; idx[t++] = cc; idx[t++] = b; idx[t++] = b; idx[t++] = cc; idx[t++] = d;
      }
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setAttribute('color', new T.BufferAttribute(col, 3));
    g.setIndex(new T.BufferAttribute(idx, 1));
    return new T.Mesh(g, new T.MeshPhongMaterial({ vertexColors: true, flatShading: true, shininess: 0, specular: 0x000000, side: T.DoubleSide }));
  }

  // ---------- the city ----------
  function buildCity(tr) {
    const s = new Soup(), c = tr.city, rnd = TK.mulberry(21);
    const tones = [[0.78, 0.74, 0.66], [0.62, 0.67, 0.73], [0.70, 0.52, 0.42], [0.82, 0.82, 0.80], [0.47, 0.53, 0.60], [0.76, 0.69, 0.50]];
    const street = [0.27, 0.28, 0.30], walk = [0.63, 0.63, 0.61], park = [0.40, 0.58, 0.32], glass = [0.17, 0.23, 0.30];
    s.box(c.slab.x0, c.slab.x1, -1.4, -0.03, c.slab.z0, c.slab.z1, street);
    c.blocks.forEach((b) => s.box(b.x0, b.x1, -0.03, 0.14, b.z0, b.z1, b.park ? park : walk));
    c.buildings.forEach((b) => {
      const v = 0.9 + 0.2 * rnd(), w = tones[b.tone].map((x) => x * v);
      s.box(b.x0, b.x1, 0.14, b.h, b.z0, b.z1, w, [0.36, 0.37, 0.39]);
      for (let y = 3.2; y + 1.6 < b.h; y += 3.7) s.box(b.x0 - 0.06, b.x1 + 0.06, y, y + 1.5, b.z0 - 0.06, b.z1 + 0.06, glass);
    });
    return new T.Mesh(s.geometry(), lambertVC());
  }

  // ---------- trees and marker posts ----------
  function buildScatter(tr, scene) {
    const B = tr.B, rnd = TK.mulberry(98), q = {}, conifer = [], broad = [];
    const tq = {};
    const tryTree = (x, z, forceBroad) => {
      if (x < B.x0 + 30 || x > B.x1 - 30 || z < B.z0 + 30 || z > B.z1 - 30) return;
      if (!forceBroad && tr.cityDist(x, z) < 14) return;
      tr.nearest(x, z, 24, q);
      if (q.d < q.hw + 6.5) return;
      if (tr.trail.near(x, z, 16, tq, true).d < 13) return;
      const y = forceBroad ? 0.14 : tr.heightAt(x, z);
      if (y < tr.WATER + 0.8 || y > 470) return;
      if (!forceBroad && tr.landKind(x, z, y) !== tr.SURF.GRASS) return;
      if (Math.abs(tr.heightAt(x + 6, z) - tr.heightAt(x - 6, z)) + Math.abs(tr.heightAt(x, z + 6) - tr.heightAt(x, z - 6)) > 9) return;
      (!forceBroad && (y > 110 || rnd() < 0.3) ? conifer : broad).push([x, y, z, 0.7 + rnd() * 0.9, rnd()]);
    };
    for (let i = 0; i < 6500; i++) {
      const x = lerp(B.x0, B.x1, rnd()), z = lerp(B.z0, B.z1, rnd());
      if (TK.fbm(x / 380 + 9, z / 380 - 4, 2) < -0.1 + 0.3 * rnd()) continue;
      tryTree(x, z);
    }
    for (let i = 0; i < tr.N; i += 2) {                 // a loose line of trees along the road: they give the speed away
      if (rnd() < 0.45) continue;
      const side = rnd() < 0.5 ? -1 : 1, off = (tr.HW[i] + 8 + rnd() * 30) * side, psi = tr.PSI[i];
      tryTree(tr.X[i] + Math.cos(psi) * off, tr.Z[i] - Math.sin(psi) * off);
    }
    tr.city.blocks.forEach((b) => {
      if (!b.park) return;
      for (let i = 0; i < 9; i++) tryTree(lerp(b.x0 + 6, b.x1 - 6, rnd()), lerp(b.z0 + 6, b.z1 - 6, rnd()), true);
    });
    const trunk = [0.36, 0.27, 0.20];
    const cone = new T.ConeGeometry(2.0, 7, 6); cone.translate(0, 5.0, 0);
    const cone2 = new T.ConeGeometry(1.4, 4.2, 6); cone2.translate(0, 7.6, 0);
    const st1 = new T.CylinderGeometry(0.28, 0.34, 1.7, 5); st1.translate(0, 0.85, 0);
    const ball = new T.IcosahedronGeometry(2.5, 0); ball.translate(0, 4.6, 0);
    const st2 = new T.CylinderGeometry(0.3, 0.38, 2.6, 5); st2.translate(0, 1.3, 0);
    const kinds = [
      [conifer, mergeFlat([{ g: cone, col: [0.24, 0.42, 0.26] }, { g: cone2, col: [0.27, 0.46, 0.28] }, { g: st1, col: trunk }])],
      [broad, mergeFlat([{ g: ball, col: [0.38, 0.58, 0.28] }, { g: st2, col: trunk }])],
    ];
    const m = new T.Matrix4(), qt = new T.Quaternion(), up = new T.Vector3(0, 1, 0), p = new T.Vector3(), sc = new T.Vector3(), tint = new T.Color();
    kinds.forEach((kd) => {
      const list = kd[0], mesh = new T.InstancedMesh(kd[1], lambertVC(), list.length);
      list.forEach((t, i) => {
        qt.setFromAxisAngle(up, t[4] * 6.283); p.set(t[0], t[1] - 0.2, t[2]); sc.set(t[3], t[3] * (0.85 + 0.4 * t[4]), t[3]);
        mesh.setMatrixAt(i, m.compose(p, qt, sc));
        mesh.setColorAt(i, tint.setRGB(0.82 + 0.3 * t[4], 0.86 + 0.24 * ((t[4] * 7) % 1), 0.8 + 0.3 * ((t[4] * 13) % 1)));
      });
      mesh.frustumCulled = false; scene.add(mesh);
    });
    // white marker posts every 48 m on both sides
    const posts = [];
    for (let i = 0; i < tr.N; i += 6) {
      const psi = tr.PSI[i], off = tr.HW[i] + 0.9;
      [-1, 1].forEach((sd) => posts.push([tr.X[i] + Math.cos(psi) * off * sd, tr.E[i] - 0.3, tr.Z[i] - Math.sin(psi) * off * sd]));
    }
    const pg = new T.BoxGeometry(0.12, 1.25, 0.12); pg.translate(0, 0.62, 0);
    const pm = new T.InstancedMesh(pg, new T.MeshLambertMaterial({ color: 0xf0efe8 }), posts.length);
    posts.forEach((t, i) => { m.makeTranslation(t[0], t[1], t[2]); pm.setMatrixAt(i, m); });
    pm.frustumCulled = false; scene.add(pm);
    return conifer.length + broad.length;
  }

  // ---------- a low-poly Defender 90 station wagon (forward is +z, left is +x) ----------
  // Shaped from Andrew's photos of his truck, the side view above all: 3.72 m of body on a 2.36 m
  // wheelbase with short overhangs, waist at 1.30 m, gutter at 1.86 m, roof top at 2.03 m, a screen
  // raked back 24 degrees, cab sides leaning in above the waist, wing tops flat and level with only the
  // bonnet sloping, a deep white roof with sloped
  // shoulders (the alpine windows sit in them) and a front that falls to the screen, and 0.82 m tyres.
  // Fitted out like his: black alloys, arch flares, chequer plate on the wing tops, A-bar, snorkel up
  // the right-hand pillar, and a light bar over the screen with four spot lamps hung under it.
  function makeTruck() {
    const L = (c, o) => new T.MeshLambertMaterial(Object.assign({ color: c }, o || {}));
    const M = {
      body: L(HERO, { side: T.DoubleSide }), roof: L(0xefeeea, { side: T.DoubleSide }), glass: L(0x16202a),
      black: L(0x1b1e22, { side: T.DoubleSide }), tyre: L(0x15171a), rim: L(0x25282c), spoke: L(0x41464d),
      lamp: new T.MeshBasicMaterial({ color: 0xfff4cc }), amber: L(0xd98a1e), tail: L(0x7a1c16), alu: L(0xaeb4ba),
      cabin: L(0x2d3137, { side: T.DoubleSide }), seat: L(0x3b4047), trailer: L(0xb9bec4), badge: L(0xefeeea),
    };
    const group = new T.Group(), slope = new T.Group(), tilt = new T.Group(), upper = new T.Group(), interior = new T.Group();
    group.add(slope); slope.add(tilt); tilt.add(upper, interior); interior.visible = false;
    // The two live axles sit in the ground's own frame, not the body's: each follows the ground under
    // its own pair of wheels while the body rides above on the springs.
    const axles = [new T.Group(), new T.Group()];
    axles[0].position.set(0, WHEEL_R, 1.18); axles[1].position.set(0, WHEEL_R, -1.18); slope.add(axles[0], axles[1]);
    const flat = (p, m, parent) => {
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(p), 3));
      g.computeVertexNormals();
      const mesh = new T.Mesh(g, m); parent.add(mesh); return mesh;
    };
    const box = (parent, w, h, l, x, y, z, m) => { const b = new T.Mesh(new T.BoxGeometry(w, h, l), m); b.position.set(x, y, z); parent.add(b); return b; };
    const disc = (parent, r, depth, sides, x, y, z, m) => {            // a round part facing along the truck
      const g = new T.CylinderGeometry(r, r, depth, sides); g.rotateX(Math.PI / 2);
      const d = new T.Mesh(g, m); d.position.set(x, y, z); parent.add(d); return d;
    };
    // A solid with a four-cornered bottom and a four-cornered top, so faces can lean and taper.
    // Corners go rear-left, front-left, front-right, rear-right (left is +x).
    const solid = (parent, b, t, m) => {
      const p = [], tri = (a, c, d) => p.push(a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2]);
      const quad = (a, c, d, e) => { tri(a, c, d); tri(a, d, e); };
      quad(b[0], b[1], b[2], b[3]); quad(t[0], t[3], t[2], t[1]);
      for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; quad(b[j], b[i], t[i], t[j]); }
      return flat(p, m, parent);
    };
    // a level rectangle: from zRear to zFront, half-width w, at height y (yFront if the front is lower or higher)
    const ring = (z0, z1, w, y, yFront, wFront) => {
      const y1 = yFront === undefined ? y : yFront, w1 = wFront === undefined ? w : wFront;
      return [[w, y, z0], [w1, y1, z1], [-w1, y1, z1], [-w, y, z0]];
    };
    // one face of a solid as seen from outside: bottom-left, bottom-right, top-right, top-left
    const face = (b, t, side) => (side === 'front' ? [b[2], b[1], t[1], t[2]] : side === 'left' ? [b[1], b[0], t[0], t[1]]
      : side === 'right' ? [b[3], b[2], t[2], t[3]] : side === 'rear' ? [b[0], b[3], t[3], t[0]] : [t[0], t[3], t[2], t[1]]);
    // a flat four-cornered panel just proud of a surface: corners bottom-left, bottom-right, top-right, top-left from outside
    const lay = (parent, q, m) => {
      const e1 = [0, 1, 2].map((k) => q[1][k] - q[0][k]), e2 = [0, 1, 2].map((k) => q[3][k] - q[0][k]);
      const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const l = Math.hypot(n[0], n[1], n[2]) / 0.012, p = [];
      [0, 1, 2, 0, 2, 3].forEach((i) => p.push(q[i][0] + n[0] / l, q[i][1] + n[1] / l, q[i][2] + n[2] / l));
      return flat(p, m, parent);
    };
    // a panel stretched over part of a face: u runs left to right and v bottom to top, both 0 to 1
    const patch = (parent, f, u0, u1, v0, v1, m) => {
      const at = (u, v) => [0, 1, 2].map((k) => (f[0][k] * (1 - u) + f[1][k] * u) * (1 - v) + (f[3][k] * (1 - u) + f[2][k] * u) * v);
      return lay(parent, [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)], m);
    };
    // a shape drawn in side view (z, y) and given a thickness across the truck from x0 to x1
    const slice = (parent, zy, x0, x1, m) => solid(parent, zy.map((q) => [x0, q[1], q[0]]), zy.map((q) => [x1, q[1], q[0]]), m);
    const both = (f) => { f(1); f(-1); };
    const yW = 1.30, yG = 1.86, yR = 2.03;                             // waist, gutter, top of the roof
    const zT = -1.88, zB = 0.52, zN = 1.78;                            // tail, bulkhead, nose

    // ----- below the waist -----
    box(tilt, 1.0, 0.16, 3.5, 0, 0.5, -0.03, M.black);                 // chassis
    solid(tilt, ring(zT, zB, 0.83, 0.58), ring(zT, zB, 0.83, yW), M.body);                     // tub and doors
    const nb = ring(zB, zN, 0.83, 0.62), nt = ring(zB, zN, 0.83, 1.2);                  // wings and engine bay,
    solid(tilt, nb, nt, M.body);                                                               // their tops flat and level, a step below the waist
    patch(tilt, face(nb, nt, 'top'), 0, 0.14, 0.04, 0.97, M.black);    // chequer plate on the wing tops
    patch(tilt, face(nb, nt, 'top'), 0.86, 1, 0.04, 0.97, M.black);
    patch(tilt, face(nb, nt, 'front'), 0.03, 0.97, 0.17, 0.83, M.black);                       // grille and lamp surrounds
    // the bonnet is the part that slopes: level with the waist at the screen, falling 8 cm to the nose
    solid(tilt, ring(zB + 0.03, zN, 0.6, 1.2), ring(zB + 0.03, zN - 0.01, 0.6, 1.31, 1.225, 0.58), M.body);   // bonnet
    solid(tilt, ring(0.62, 1.7, 0.36, 1.305, 1.23, 0.33), ring(0.64, 1.68, 0.34, 1.334, 1.261, 0.31), M.body);          // its raised centre
    box(tilt, 0.3, 0.035, 0.012, 0, 1.135, zN + 0.014, M.alu);         // the DEFENDER badge
    box(tilt, 1.72, 0.14, 0.14, 0, 0.63, 1.85, M.black);               // bumper
    box(tilt, 1.78, 0.06, 0.06, 0, 0.96, 2.0, M.black);                // A-bar: the rail across the lamps,
    box(tilt, 0.78, 0.06, 0.06, 0, 1.2, 2.0, M.black);                 // and the hoop over the grille
    const skid = box(tilt, 0.9, 0.03, 0.5, 0, 0.47, 1.62, M.alu); skid.rotation.x = -0.35;     // steering guard
    box(tilt, 1.66, 0.14, 0.08, 0, 0.57, zT - 0.02, M.black);          // rear cross-member
    box(tilt, 0.1, 0.1, 0.14, 0, 0.48, zT - 0.09, M.black);            // tow hitch
    both((s) => {
      disc(tilt, 0.09, 0.04, 10, 0.6 * s, 0.95, zN + 0.03, M.lamp);    // headlamp
      disc(tilt, 0.035, 0.04, 6, 0.76 * s, 1.03, zN + 0.03, M.lamp);   // side lamp
      disc(tilt, 0.035, 0.04, 6, 0.76 * s, 0.87, zN + 0.03, M.amber);  // indicator
      box(tilt, 0.06, 0.5, 0.06, 0.36 * s, 0.95, 2.0, M.black);        // A-bar uprights
      box(tilt, 0.06, 0.06, 0.22, 0.86 * s, 0.96, 1.9, M.black);       // and its ends back to the wings
      box(tilt, 0.03, 0.08, 1.16, 0.84 * s, 0.56, 0, M.black);         // sill
      box(tilt, 0.3, 0.36, 0.02, 0.72 * s, 0.42, -1.68, M.black);      // mudflaps
      box(tilt, 0.26, 0.26, 0.02, 0.72 * s, 0.47, 0.62, M.black);
      disc(tilt, 0.045, 0.03, 6, 0.74 * s, 0.98, zT - 0.015, M.tail);  // stop and tail lamp
      disc(tilt, 0.04, 0.03, 6, 0.74 * s, 1.12, zT - 0.015, M.amber);  // rear indicator
      box(tilt, 0.012, 0.68, 0.02, 0.833 * s, 0.96, 0.49, M.black);    // door shut lines
      box(tilt, 0.012, 0.68, 0.02, 0.833 * s, 0.96, -0.42, M.black);
      box(tilt, 0.02, 0.04, 0.11, 0.84 * s, 1.16, -0.3, M.black);      // door handle
      box(tilt, 0.012, 0.022, 2.38, 0.832 * s, yW - 0.012, -0.68, M.black);   // the seam under the waist capping
      box(tilt, 0.04, 0.22, 0.13, 0.97 * s, 1.44, 0.46, M.black);      // mirror on its arm
      box(tilt, 0.14, 0.03, 0.03, 0.9 * s, 1.44, 0.46, M.black);
      [1.18, -1.18].forEach((z) => {                                   // wheel arch: a dark well and a squared black flare
        const x0 = 0.826 * s, x1 = 0.834 * s, f0 = 0.83 * s, f1 = 0.905 * s;
        slice(tilt, [[z - 0.57, 0.58], [z + 0.57, 0.58], [z + 0.4, 0.99], [z - 0.4, 0.99]], x0, x1, M.black);
        slice(tilt, [[z - 0.42, 0.97], [z + 0.42, 0.97], [z + 0.42, 1.04], [z - 0.42, 1.04]], f0, f1, M.black);
        slice(tilt, [[z + 0.36, 0.97], [z + 0.42, 1.04], [z + 0.64, 0.6], [z + 0.56, 0.6]], f0, f1, M.black);
        slice(tilt, [[z - 0.36, 0.97], [z - 0.42, 1.04], [z - 0.64, 0.6], [z - 0.56, 0.6]], f0, f1, M.black);
      });
    });
    box(tilt, 0.012, 0.1, 0.1, -0.835, 0.9, -0.72, M.black);           // fuel filler, right-hand side
    disc(tilt, 0.4, 0.26, 12, -0.26, 1.06, zT - 0.15, M.tyre);         // spare wheel on the back door
    disc(tilt, 0.22, 0.02, 10, -0.26, 1.06, zT - 0.29, M.badge);       // its centre shows which pump this truck has
    const pipeG = new T.CylinderGeometry(0.035, 0.035, 0.3, 6); pipeG.rotateZ(Math.PI / 2);
    const pipe = new T.Mesh(pipeG, M.black); pipe.position.set(0.8, 0.45, -1.74); tilt.add(pipe);   // tailpipe, out to the left
    // snorkel: along the right-hand wing, up the pillar at the screen's rake, to the intake head
    box(tilt, 0.08, 0.1, 0.34, -0.86, 1.22, 0.74, M.black);
    solid(tilt, [[-0.82, 1.26, 0.56], [-0.82, 1.26, 0.66], [-0.9, 1.26, 0.66], [-0.9, 1.26, 0.56]],
      [[-0.76, 1.93, 0.3], [-0.76, 1.93, 0.4], [-0.84, 1.93, 0.4], [-0.84, 1.93, 0.3]], M.black);
    box(tilt, 0.11, 0.15, 0.17, -0.8, 2.0, 0.36, M.black);
    box(tilt, 0.2, 0.07, 0.3, -0.72, 1.235, 0.72, M.black);            // air intake on the wing top

    // ----- above the waist (hidden on your own truck in the cabin view, so you can see out) -----
    const cb = ring(zT, zB, 0.8, yW), ct = ring(zT + 0.02, 0.27, 0.73, yG);
    solid(upper, cb, ct, M.body);                                      // cab: raked screen, sides leaning in
    patch(upper, face(cb, ct, 'front'), 0.06, 0.94, 0.14, 0.93, M.glass);        // windscreen
    patch(upper, face(cb, ct, 'front'), 0.08, 0.46, 0.02, 0.1, M.black);         // bulkhead vent flaps
    patch(upper, face(cb, ct, 'front'), 0.54, 0.92, 0.02, 0.1, M.black);
    // Side and back glass is placed by its own corners, not stretched over the leaning faces: only the
    // front edge of the door glass follows the screen's rake. The B-pillar and every other edge is upright.
    const lean = (y, a, b, y0, y1) => a + (b - a) * (y - y0) / (y1 - y0);
    const cabSide = (s, z, y) => [s * lean(y, 0.8, 0.73, yW, yG), y, z];
    const pillar = (y) => lean(y, zB, 0.27, yW, yG);                   // where the screen pillar is at height y
    const sideGlass = (s, zf0, zf1, zr, y0, y1, at) => {               // front edge zf0 (bottom) to zf1 (top), upright rear edge zr
      const fb = at(s, zf0, y0), rbm = at(s, zr, y0), rtp = at(s, zr, y1), ft = at(s, zf1, y1);
      lay(upper, s > 0 ? [fb, rbm, rtp, ft] : [rbm, fb, ft, rtp], M.glass);
    };
    both((s) => {
      sideGlass(s, pillar(1.37) - 0.075, pillar(1.79) - 0.075, -0.36, 1.37, 1.79, cabSide);   // door glass
      sideGlass(s, -0.63, -0.63, -1.7, 1.39, 1.77, cabSide);                                     // rear side window
    });
    const back = (x, y) => [x, y, lean(y, zT, zT + 0.02, yW, yG)];
    lay(upper, [back(0.45, 1.39), back(-0.45, 1.39), back(-0.45, 1.77), back(0.45, 1.77)], M.glass);   // back door glass
    const rb = ring(zT - 0.03, 0.05, 0.77, yG), rt = ring(zT + 0.04, 0.05, 0.68, yR);
    solid(upper, rb, rt, M.roof);                                      // roof: deep, with sloped shoulders,
    solid(upper, ring(0.05, 0.33, 0.77, yG), ring(0.05, 0.31, 0.68, yR, 1.92, 0.7), M.roof);   // and a front edge that falls to the screen
    const roofSide = (s, z, y) => [s * lean(y, 0.77, 0.68, yG, yR), y, z];
    both((s) => sideGlass(s, -0.72, -0.72, -1.62, 1.9, 1.995, roofSide));        // alpine windows, over the rear side windows
    box(upper, 1.34, 0.045, 0.045, 0, 2.02, 0.4, M.black);             // light bar over the screen
    both((s) => {
      box(upper, 0.045, 0.2, 0.045, 0.66 * s, 1.93, 0.37, M.black);    // its legs
      [0.15, 0.45].forEach((x) => {                                    // spot lamps hung under the bar
        disc(upper, 0.088, 0.07, 8, x * s, 1.925, 0.44, M.black); disc(upper, 0.072, 0.02, 8, x * s, 1.925, 0.48, M.lamp);
      });
    });

    // ----- what the driver sees from the left-hand seat (cabin view only) -----
    box(interior, 1.5, 0.14, 0.26, 0, 1.25, 0.36, M.cabin);            // dash
    box(interior, 1.56, 0.02, 2.36, 0, 1.31, -0.68, M.cabin);          // trim at the waist, over the tub
    box(interior, 1.42, 0.02, 2.1, 0, 1.85, -0.8, M.cabin);            // headlining
    box(interior, 1.44, 0.06, 0.06, 0, 1.83, 0.26, M.cabin);           // screen rail
    box(interior, 1.44, 0.06, 0.05, 0, 1.83, -1.82, M.cabin);          // rear rail
    both((s) => {
      [[0.5, 0.25], [-0.45, -0.45], [-1.84, -1.82]].forEach((z) => {   // pillars, leaning in like the cab sides
        const a = 0.78 * s, b = 0.715 * s;
        solid(interior, [[a + 0.03, yW, z[0] - 0.035], [a + 0.03, yW, z[0] + 0.035], [a - 0.03, yW, z[0] + 0.035], [a - 0.03, yW, z[0] - 0.035]],
          [[b + 0.03, yG, z[1] - 0.035], [b + 0.03, yG, z[1] + 0.035], [b - 0.03, yG, z[1] + 0.035], [b - 0.03, yG, z[1] - 0.035]], M.body);
      });
      box(interior, 0.05, 0.05, 2.1, 0.715 * s, 1.83, -0.8, M.cabin);  // cant rail
    });
    box(interior, 0.46, 0.6, 0.12, -0.38, 1.1, -0.45, M.seat);         // passenger seat back
    box(interior, 0.24, 0.16, 0.1, -0.38, 1.5, -0.46, M.seat);         // and its head rest
    const sw = new T.Group(); sw.position.set(0.38, 1.27, 0.12); sw.rotation.x = 0.5; interior.add(sw);
    sw.add(new T.Mesh(new T.TorusGeometry(0.185, 0.022, 5, 14), M.black));
    box(sw, 0.34, 0.035, 0.02, 0, 0, 0, M.black);

    // ----- wheels: black alloys on tall all-terrain tyres, with grey spokes so the turning shows -----
    const tyreG = new T.CylinderGeometry(WHEEL_R, WHEEL_R, 0.27, 14); tyreG.rotateZ(Math.PI / 2);
    const rimG = new T.CylinderGeometry(0.25, 0.25, 0.28, 10); rimG.rotateZ(Math.PI / 2);
    const s1 = new T.BoxGeometry(0.29, 0.06, 0.44), s2 = new T.BoxGeometry(0.29, 0.44, 0.06), capG = new T.BoxGeometry(0.3, 0.09, 0.09);
    const wheels = [], pivots = [];
    axles.forEach((ax, k) => {
      box(ax, 1.34, 0.11, 0.11, 0, 0, 0, M.black);                     // axle tube
      box(ax, 0.3, 0.27, 0.28, -0.2, 0, 0, M.black);                   // differential, off to the right as on a Land Rover
      both((sd) => box(ax, 0.05, 0.06, 0.8, 0.42 * sd, 0.03, k ? 0.42 : -0.42, M.black));   // radius arms back to the chassis
    });
    [[0.745, 0], [-0.745, 0], [0.745, 1], [-0.745, 1]].forEach((w, i) => {
      const pv = new T.Group(); pv.position.set(w[0], 0, 0); axles[w[1]].add(pv);
      const wh = new T.Group(); pv.add(wh);
      wh.add(new T.Mesh(tyreG, M.tyre), new T.Mesh(rimG, M.rim), new T.Mesh(s1, M.spoke), new T.Mesh(s2, M.spoke), new T.Mesh(capG, M.alu));
      wheels.push(wh); if (i < 2) pivots.push(pv);
    });
    // a low trailer, shown when the bench has one hitched
    const trailer = new T.Group(); trailer.visible = false; group.add(trailer);
    box(trailer, 1.66, 0.62, 2.7, 0, 0.86, -4.3, M.trailer);           // low sides, so the truck shows over it
    box(trailer, 0.08, 0.08, 1.2, 0, 0.5, -2.5, M.black);
    const tw = new T.CylinderGeometry(0.34, 0.34, 0.22, 10); tw.rotateZ(Math.PI / 2);
    [-0.96, 0.96].forEach((x) => { const m = new T.Mesh(tw, M.tyre); m.position.set(x, 0.34, -4.5); trailer.add(m); });
    // a soft shadow so the truck sits on the ground
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const cx = cv.getContext('2d'), gr = cx.createRadialGradient(32, 32, 6, 32, 32, 32);
    gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    cx.fillStyle = gr; cx.fillRect(0, 0, 64, 64);
    const shadow = new T.Mesh(new T.PlaneGeometry(3.0, 5.6), new T.MeshBasicMaterial({
      map: new T.CanvasTexture(cv), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }));
    shadow.rotation.x = -Math.PI / 2; shadow.position.set(0, 0.04, -0.02); slope.add(shadow);
    return {
      group, slope, tilt, upper, interior, sw, wheels, pivots, axles, trailer, M, tailMat: M.tail, pitch: 0, roll: 0, emit: 0, dust: 0,
      wspin: [0, 0, 0, 0], wd: [0, 0, 0, 0], hw: [0, 0, 0, 0], mk: [null, null, null, null], tramp: 0, kind: 0,
      // the body on its springs: height, pitch and bank, each with its rate, chasing the ground under the wheels
      by: 0, byV: 0, bp: 0, bpV: 0, bb: 0, bbV: 0, fresh: true,
    };
  }

  // ---------- smoke and dust: round puffs drawn as points ----------
  function Puffs(scene, n) {
    this.n = n; this.next = 0;
    this.pos = new Float32Array(n * 3); this.vel = new Float32Array(n * 3);
    this.age = new Float32Array(n).fill(1e9); this.life = new Float32Array(n).fill(1);
    this.a0 = new Float32Array(n); this.s0 = new Float32Array(n); this.grow = new Float32Array(n);
    this.col = new Float32Array(n * 4); this.size = new Float32Array(n);
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(this.pos, 3));
    g.setAttribute('aColor', new T.BufferAttribute(this.col, 4));
    g.setAttribute('aSize', new T.BufferAttribute(this.size, 1));
    this.mat = new T.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uScale: { value: 500 } },
      vertexShader: 'attribute float aSize; attribute vec4 aColor; varying vec4 vColor; uniform float uScale;'
        + 'void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0);'
        + ' vColor = vec4(aColor.rgb, aColor.a * smoothstep(1.0, 5.0, -mv.z));'      // thin out right at the lens
        + ' gl_PointSize = min(700.0, aSize * uScale / max(0.3, -mv.z)); gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'varying vec4 vColor; void main(){ float r = length(gl_PointCoord - 0.5) * 2.0; if (r > 1.0) discard;'
        + ' gl_FragColor = vec4(vColor.rgb, vColor.a * (1.0 - smoothstep(0.45, 1.0, r))); }',
    });
    this.points = new T.Points(g, this.mat); this.points.frustumCulled = false; this.points.renderOrder = 5;
    scene.add(this.points);
  }
  Puffs.prototype.add = function (x, y, z, vx, vy, vz, a0, s0, grow, life, r, g, b) {
    const i = this.next; this.next = (i + 1) % this.n;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.age[i] = 0; this.life[i] = life; this.a0[i] = a0; this.s0[i] = s0; this.grow[i] = grow;
    this.col[i * 4] = r; this.col[i * 4 + 1] = g; this.col[i * 4 + 2] = b; this.col[i * 4 + 3] = 0;
  };
  Puffs.prototype.update = function (dt) {
    if (dt <= 0) return;
    const drag = Math.exp(-2.0 * dt);
    for (let i = 0; i < this.n; i++) {
      if (this.age[i] > this.life[i]) { if (this.size[i] !== 0) { this.size[i] = 0; this.col[i * 4 + 3] = 0; } continue; }
      this.age[i] += dt;
      const k = i * 3, f = this.age[i] / this.life[i];
      this.vel[k] *= drag; this.vel[k + 2] *= drag; this.vel[k + 1] = this.vel[k + 1] * drag + 0.9 * dt;
      this.pos[k] += this.vel[k] * dt; this.pos[k + 1] += this.vel[k + 1] * dt; this.pos[k + 2] += this.vel[k + 2] * dt;
      this.size[i] = this.s0[i] + this.grow[i] * Math.sqrt(this.age[i]);
      this.col[i * 4 + 3] = f >= 1 ? 0 : this.a0[i] * Math.pow(1 - f, 1.3) * Math.min(1, this.age[i] / 0.06);
    }
    const a = this.points.geometry.attributes;
    a.position.needsUpdate = true; a.aColor.needsUpdate = true; a.aSize.needsUpdate = true;
  };

  // ---------- tyre marks on the tarmac: a ring of flat quads, the oldest overwritten ----------
  function Marks(scene, n) {
    this.n = n; this.next = 0; this.pos = new Float32Array(n * 12);
    const idx = new Uint32Array(n * 6);
    for (let i = 0; i < n; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(this.pos, 3)); g.setIndex(new T.BufferAttribute(idx, 1));
    this.mesh = new T.Mesh(g, new T.MeshBasicMaterial({ color: 0x0c0d0f, transparent: true, opacity: 0.5, depthWrite: false,
      side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -5 }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 2; scene.add(this.mesh);
  }
  /** A strip from a to b ({x, y, z}), w metres wide. */
  Marks.prototype.add = function (a, b, w) {
    const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz); if (l < 1e-3) return;
    const nx = dz / l * w / 2, nz = -dx / l * w / 2, k = this.next * 12, p = this.pos;
    p[k] = a.x + nx; p[k + 1] = a.y; p[k + 2] = a.z + nz; p[k + 3] = a.x - nx; p[k + 4] = a.y; p[k + 5] = a.z - nz;
    p[k + 6] = b.x - nx; p[k + 7] = b.y; p[k + 8] = b.z - nz; p[k + 9] = b.x + nx; p[k + 10] = b.y; p[k + 11] = b.z + nz;
    this.next = (this.next + 1) % this.n; this.mesh.geometry.attributes.position.needsUpdate = true;
  };

  // ---------- rain: short streaks falling round the camera ----------
  function Rain(scene, n) {
    this.n = n; this.pos = new Float32Array(n * 6); this.seed = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i++) this.seed[i] = Math.random();
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(this.pos, 3));
    this.lines = new T.LineSegments(g, new T.LineBasicMaterial({ color: 0xdfe8f0, transparent: true, opacity: 0.38, depthWrite: false }));
    this.lines.frustumCulled = false; this.lines.visible = false; this.lines.renderOrder = 6; scene.add(this.lines); this.t = 0;
  }
  Rain.prototype.update = function (cam, dt, vx, vz) {
    this.t += dt;
    const p = this.pos, sd = this.seed, R = 26, Hh = 16;
    for (let i = 0; i < this.n; i++) {
      // each drop keeps its place in a box that travels with the camera, and falls through it again and again
      const x = cam.x + (((sd[i * 3] * 2 * R - cam.x) % (2 * R)) + 2 * R) % (2 * R) - R;
      const z = cam.z + (((sd[i * 3 + 2] * 2 * R - cam.z) % (2 * R)) + 2 * R) % (2 * R) - R;
      const y = cam.y + Hh / 2 - ((sd[i * 3 + 1] * Hh + this.t * 15) % Hh), k = i * 6;
      p[k] = x; p[k + 1] = y; p[k + 2] = z;
      p[k + 3] = x - vx * 0.03; p[k + 4] = y + 0.55; p[k + 5] = z - vz * 0.03;      // the streak leans back with your speed
    }
    this.lines.geometry.attributes.position.needsUpdate = true;
  };

  // ---------- the view ----------
  function DriveView(wrap, opts) {
    const $ = (id) => document.getElementById(id);
    this.wrap = wrap; this.stage = $('drive-stage'); this.o = opts; this.world = opts.world;
    const tr = this.tr = TK.build();
    this.renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(root.devicePixelRatio || 1, 1.5));
    this.stage.appendChild(this.renderer.domElement);
    const scene = this.scene = new T.Scene();
    scene.background = new T.Color(HAZE[0], HAZE[1], HAZE[2]);
    scene.fog = new T.Fog(scene.background.getHex(), 350, 4600);
    this.camera = new T.PerspectiveCamera(62, 16 / 9, 0.25, 12000);
    const hemi = new T.HemisphereLight(0xe8f1ff, 0x77805f, 0.82); scene.add(hemi);
    const sun = new T.DirectionalLight(0xfff1d8, 0.72); sun.position.set(-0.45, 0.8, 0.4); scene.add(sun);
    this.lights = { hemi, sun };
    const fill = new T.DirectionalLight(0xdfe8ff, 0.24); fill.position.set(0.5, 0.3, -0.45); scene.add(fill);   // lifts the shaded sides

    // sky: a dome that follows the camera, haze at the horizon and blue overhead
    const dome = new T.SphereGeometry(9000, 24, 12), dp = dome.attributes.position, dc = new Float32Array(dp.count * 3);
    for (let i = 0; i < dp.count; i++) {
      const c = mix3(HAZE, ZENITH, smooth(0.02, 0.55, dp.getY(i) / 9000));
      dc[i * 3] = c[0]; dc[i * 3 + 1] = c[1]; dc[i * 3 + 2] = c[2];
    }
    dome.setAttribute('color', new T.BufferAttribute(dc, 3));
    this.sky = new T.Mesh(dome, new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide, fog: false, depthWrite: false }));
    this.sky.renderOrder = -1; this.sky.frustumCulled = false; scene.add(this.sky);

    scene.add(buildTerrain(tr));
    const roadParts = buildRoad(tr); roadParts.forEach((m) => scene.add(m));
    this.roadMat = roadParts[0].material;
    scene.add(buildTrail(tr));
    scene.add(buildCity(tr));
    this.treeCount = buildScatter(tr, scene);
    const water = new T.Mesh(new T.PlaneGeometry(40000, 40000), new T.MeshLambertMaterial({ color: 0x4f8db5 }));
    water.rotation.x = -Math.PI / 2; water.position.y = tr.WATER; scene.add(water);

    this.trucks = { mech: makeTruck(), digi: makeTruck() };
    scene.add(this.trucks.mech.group, this.trucks.digi.group);
    this.puffs = new Puffs(scene, 1700);
    this.marks = new Marks(scene, 1400);
    this.rain = new Rain(scene, 1100);
    // the truck you drive: where it is, how it slides, what each wheel stands on
    this.ch = new CM.Chassis();
    const gs = {};
    this.sample = (x, z, out) => { out.h = tr.ground(x, z); out.kind = tr.KINDS[tr.ground.surface]; out.depth = tr.ground.depth; };

    // state
    this.focus = 'digi'; this.cam = 'cabin'; this.active = false; this.expanded = false; this.visible = true;
    this.keys = {}; this.p = { x: 0, z: 0, psi: 0, y: 0 }; this.delta = 0; this.brake = 0; this.grade = 0;
    this.latAcc = 0; this.ap = { delta: 0, brake: 0, cut: 0, lost: false }; this.apT = 0;
    this.revT = 0; this.hold = false; this.holdT = 0; this.dumped = false; this.wet = false; this.note = ''; this.noteT = 0;
    this.handP = null;      // a pedal position set with + and - (or the page's slider): it stays until W, S or Space is touched
    this.wasActive = false; this.cruiseP = 0.3; this.apNew = true; this.apOff = 0;
    // what the sound needs to know about the tyres (see BenchAudio.surface)
    this.snd = { screech: 0, scrub: 0, roll: 0, splash: 0, kind: 'tarmac', wet: 0, hop: 0 };
    this.trail = []; this.trailD = 0; this.gapRef = 0; this.ghostOn = false; this.gp = { x: 0, z: 0, psi: 0 };
    this.q = {}; this.tmp = {}; this.snap = true; this.camPos = new T.Vector3(); this.hudT = 0; this.sizeW = 0; this.sizeH = 0;
    this.v1 = new T.Vector3(); this.v2 = new T.Vector3(); this.qt = new T.Quaternion();
    this.gl = { fwd: 0, left: 3.3, psi: 0 }; this.ghostSnap = true; this.dragging = false;
    this.orb = { cabin: { yaw: 0, pitch: 0, zoom: 1 }, bay: { yaw: 0, pitch: 0, zoom: 1 }, exhaust: { yaw: 0, pitch: 0, zoom: 1 } };
    this.paint();
    tr.posAt(tr.marks.highway, -4.9, this.tmp); Object.assign(this.p, { x: this.tmp.x, z: this.tmp.z, psi: this.tmp.psi });
    this.ch.place(this.p.x, this.p.z, this.p.psi);

    // read-outs
    this.el = {};
    ['who', 'sw', 'gap', 'speed', 'mph', 'rpm', 'rpmbar', 'gear', 'gearmode', 'drive', 'grade', 'elev', 'flag', 'msg', 'map', 'pip']
      .forEach((k) => { this.el[k] = $('dv-' + k); });
    this.mapBase = this.drawMapBase();

    // keys: only while the view has the focus
    wrap.addEventListener('keydown', (e) => this.onKey(e, true));
    wrap.addEventListener('keyup', (e) => this.onKey(e, false));
    wrap.addEventListener('blur', () => { this.keys = {}; });
    root.addEventListener('blur', () => { this.keys = {}; });        // a key held while the window loses focus never comes up
    // drag to look around (cabin, hood) or to swing the chase camera round the truck; the wheel zooms
    // once the view has been clicked (before that it still scrolls the page); double-click resets
    let drag = null;
    const onButton = (e) => e.target && e.target.closest && e.target.closest('button');
    wrap.addEventListener('pointerdown', (e) => {
      if (onButton(e)) return;
      wrap.focus({ preventScroll: true });
      if (e.button !== 0) return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY }; this.dragging = true;
      try { wrap.setPointerCapture(e.pointerId); } catch (err) { /* not supported: the drag still works inside the view */ }
    });
    wrap.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const ob = this.orb[this.cam], chase = this.cam === 'exhaust', k = chase ? 0.007 : 0.005 / ob.zoom;
      ob.yaw = wrapPi(ob.yaw - (e.clientX - drag.x) * k);
      ob.pitch = clamp(ob.pitch + (e.clientY - drag.y) * k * 0.8, chase ? -0.18 : -1.1, chase ? 1.25 : 1.1);
      drag.x = e.clientX; drag.y = e.clientY;
    });
    const drop = (e) => { if (drag && e.pointerId === drag.id) { drag = null; this.dragging = false; } };
    wrap.addEventListener('pointerup', drop); wrap.addEventListener('pointercancel', drop);
    wrap.addEventListener('dblclick', (e) => { if (!onButton(e)) Object.assign(this.orb[this.cam], { yaw: 0, pitch: 0, zoom: 1 }); });
    wrap.addEventListener('wheel', (e) => {
      if (!(document.activeElement === wrap || this.expanded)) return;
      e.preventDefault();
      const ob = this.orb[this.cam], chase = this.cam === 'exhaust';
      ob.zoom = clamp(ob.zoom * Math.exp(-e.deltaY * 0.0012), chase ? 0.3 : 0.7, chase ? 3 : 4);
    }, { passive: false });
    if (root.IntersectionObserver) {
      new IntersectionObserver((es) => { this.visible = es[es.length - 1].isIntersecting; }).observe(wrap);
    }
  }

  DriveView.prototype.focusView = function () { this.wrap.focus({ preventScroll: true }); };
  DriveView.prototype.setCamera = function (name) { if (CAMS.indexOf(name) >= 0) { this.cam = name; this.snap = true; } };
  DriveView.prototype.setExpanded = function (on) {
    this.expanded = on; this.wrap.classList.toggle('expanded', on);
    document.documentElement.style.overflow = on ? 'hidden' : '';
    this.el.pip.hidden = !on;
    if (this.o.onExpand) this.o.onExpand(on);
  };
  /** Your truck is green with its pump's colour on the spare wheel; the other one is all in its pump's colour. */
  DriveView.prototype.paint = function () {
    ['mech', 'digi'].forEach((k) => {
      const tk = this.trucks[k], hero = k === this.focus;
      tk.M.body.color.setHex(hero ? HERO : BODY[k]); tk.M.badge.color.setHex(hero ? BODY[k] : 0xe9e6dc);
    });
  };
  /** Which truck you sit in. In Free drive the seat moves to where that truck is. */
  DriveView.prototype.setFocus = function (kind) {
    if (kind === this.focus) return;
    if (this.world.scenarioName === 'free' && this.ghostOn) { Object.assign(this.p, this.gp); this.ch.place(this.p.x, this.p.z, this.p.psi); }
    this.focus = kind; this.trail.length = 0; this.trailD = this.world.rigs[kind].dist; this.snap = true;
    this.ghostSnap = true; this.paint();
  };
  DriveView.prototype.onLoad = function () {
    this.trail.length = 0; this.trailD = 0; this.gapRef = 0; this.delta = 0; this.brake = 0; this.snap = true;
    this.ghostSnap = true; this.revT = 0; this.hold = false; this.dumped = false; this.handP = null;
    this.apNew = true; this.ap.none = false;
    this.world.manual.cut = 0;
    this.ch.place(this.p.x, this.p.z, this.p.psi);
    // a truck at rest starts on its hand brake with the clutch down, so it does not creep off at tick-over
    const w = this.world;
    if (w.scenarioName === 'free' && Math.abs(w.rigs[this.focus].v) < 0.3) { this.hold = true; this.holdT = 0; w.rigs.mech.declutch = w.rigs.digi.declutch = true; }
    this.trucks.mech.fresh = this.trucks.digi.fresh = true;
    this.trucks.mech.mk.fill(null); this.trucks.digi.mk.fill(null);
  };
  /** Rain: less grip on every surface (most of all on tarmac and grass), a grey sky, spray. */
  DriveView.prototype.setWet = function (on) {
    this.wet = !!on;
    const sky = on ? [0.60, 0.64, 0.69] : [1, 1, 1], haze = on ? [0.62, 0.66, 0.70] : HAZE;
    this.sky.material.color.setRGB(sky[0], sky[1], sky[2]);
    this.scene.background.setRGB(haze[0], haze[1], haze[2]); this.scene.fog.color.copy(this.scene.background);
    this.scene.fog.near = on ? 120 : 350; this.scene.fog.far = on ? 2300 : 4600;
    this.lights.hemi.intensity = on ? 0.74 : 0.82; this.lights.sun.intensity = on ? 0.3 : 0.72;
    this.roadMat.color.setScalar(on ? 0.62 : 1);
    this.rain.lines.visible = this.wet;
  };
  DriveView.prototype.say = function (text) { this.note = text; this.noteT = 2.6; };
  /** The page's Pedal slider was moved: hold that much pedal (a hand throttle) until a pedal key is touched. */
  DriveView.prototype.holdPedal = function (p) { this.handP = p > 0.005 ? p : null; };
  /** The + and - keys: step the held pedal up or down, 1 % at a time up to 20 % (for crawling), then 5 %. */
  DriveView.prototype.nudgePedal = function (dir) {
    const w = this.world;
    if (w.scenarioName !== 'free' || w.manual.reverse) return;
    const cur = this.handP !== null ? this.handP : 0, step = (dir > 0 ? cur < 0.199 : cur <= 0.201) ? 0.01 : 0.05;
    const p = clamp(Math.round((cur + dir * step) * 100) / 100, 0, 1);
    this.handP = p > 0.005 ? p : null;
    this.say(this.handP === null ? 'Pedal let go.' : 'Pedal held at ' + Math.round(p * 100) + ' %. W, S or Space lets it go.');
  };
  /** Low range can only be picked at a walking pace, as on the real lever. */
  DriveView.prototype.setLow = function (on) {
    const w = this.world, rig = w.rigs[this.focus];
    if (w.scenarioName !== 'free' || on === w.manual.low) return;
    if (Math.abs(rig.v) > 2.3) { this.say('Slow to a walking pace to change range.'); return; }
    w.manual.low = on; this.say(on ? 'Low range: 3.32 to 1.' : 'High range: 1.41 to 1.'); this.o.onGear();
  };
  DriveView.prototype.setLock = function (on) {
    const w = this.world;
    if (w.scenarioName !== 'free' || on === w.manual.lock) return;
    w.manual.lock = on; this.say(on ? 'Centre differential locked: for loose ground.' : 'Centre differential open.'); this.o.onGear();
  };
  DriveView.prototype.teleport = function (name) {
    const pl = this.tr.places[name]; if (!pl) return;
    if (pl.s !== undefined) {
      this.tr.posAt(pl.s, 0, this.tmp);
      const right = lerp(2.0, 4.9, clamp((this.tmp.hw - 4) / 2.5, 0, 1));
      this.p.x = this.tmp.x - Math.cos(this.tmp.psi) * right; this.p.z = this.tmp.z + Math.sin(this.tmp.psi) * right; this.p.psi = this.tmp.psi;
    } else { this.p.x = pl.x; this.p.z = pl.z; this.p.psi = pl.psi; }
    const w = this.world;
    ['mech', 'digi'].forEach((k) => { w.rigs[k].v = w.rigs[k].vw = 0; w.rigs[k].spin = false; });
    this.onLoad();
  };
  DriveView.prototype.backToRoad = function () {
    const tr = this.tr, p = this.p, q = tr.nearest(p.x, p.z, 5000, this.q), w = this.world;
    if (!(q.d < Infinity)) return;
    const dir = Math.cos(p.psi - q.psi) >= 0 ? 1 : -1, lane = lerp(2.0, 4.9, clamp((q.hw - 4) / 2.5, 0, 1));
    tr.posAt(q.s, lane * dir, this.tmp);
    p.x = this.tmp.x; p.z = this.tmp.z; p.psi = wrapPi(this.tmp.psi + (dir < 0 ? Math.PI : 0));
    ['mech', 'digi'].forEach((k) => { w.rigs[k].v = w.rigs[k].vw = 0; w.rigs[k].spin = false; });
    w.manual.reverse = false;
    this.trail.length = 0; this.delta = 0; this.snap = true; this.ghostSnap = true; this.ch.place(p.x, p.z, p.psi);
    this.apNew = true; this.ap.none = false;
  };
  DriveView.prototype.lineUp = function () {
    const w = this.world, a = w.rigs[this.focus], b = w.rigs[this.focus === 'mech' ? 'digi' : 'mech'];
    b.v = a.v; b.vw = a.vw; b.gear = a.gear; this.gapRef = w.rigs.digi.dist - w.rigs.mech.dist;
  };
  DriveView.prototype.gap = function () {            // metres the other truck is ahead of the one in focus
    const w = this.world, d = w.rigs.digi.dist - w.rigs.mech.dist - (w.scenarioName === 'free' ? this.gapRef : 0);
    return this.focus === 'mech' ? d : -d;
  };

  DriveView.prototype.onKey = function (e, down) {
    const code = e.code, wasd = code === 'KeyW' || code === 'KeyA' || code === 'KeyS' || code === 'KeyD';
    const arrows = code === 'ArrowUp' || code === 'ArrowDown', held = code === 'Space' || code === 'ShiftLeft' || code === 'ShiftRight';
    const trim = code === 'Equal' || code === 'NumpadAdd' ? 1 : code === 'Minus' || code === 'NumpadSubtract' ? -1 : 0;
    if (!(wasd || arrows || held || trim || ['KeyQ', 'KeyC', 'KeyR', 'KeyG', 'KeyF', 'KeyL', 'KeyX', 'Escape'].indexOf(code) >= 0)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    if (trim) { if (down) this.nudgePedal(trim); return; }           // holding the key keeps stepping
    if (wasd) this.keys[code] = down;
    if (code === 'Space') this.keys.Space = down;                    // stamp on the brakes
    if (held && code !== 'Space') this.keys.Shift = down;            // the clutch pedal
    if (!down || e.repeat) return;
    const w = this.world;
    if (code === 'Escape') { if (this.expanded) this.setExpanded(false); else this.wrap.blur(); return; }
    if (code === 'KeyF') { this.setExpanded(!this.expanded); return; }
    if (code === 'KeyC') { this.o.onCamera(CAMS[(CAMS.indexOf(this.cam) + 1) % CAMS.length]); return; }
    if (w.scenarioName !== 'free') { if (wasd || arrows) this.o.onTakeWheel(); return; }
    if (code === 'KeyW') this.o.onWake();
    if (arrows) {
      const cur = w.manual.auto ? (w.rigs[this.focus].gear || 1) : w.manual.gear;
      w.manual.auto = false; w.manual.gear = clamp(cur + (code === 'ArrowUp' ? 1 : -1), 1, 5); this.o.onGear();
    }
    if (code === 'KeyQ') { w.manual.auto = !w.manual.auto; if (!w.manual.auto) w.manual.gear = w.rigs[this.focus].gear || 1; this.o.onGear(); }
    if (code === 'KeyR') this.backToRoad();
    if (code === 'KeyG') this.lineUp();
    if (code === 'KeyL') this.setLow(!w.manual.low);
    if (code === 'KeyX') this.setLock(!w.manual.lock);
  };

  /** Hands-off steering: keeps to the right-hand lane of the loop road and slows for the bends.
   *  When it takes over from you it only does so if the truck is on the road and pointing along it,
   *  and then it eases across to its lane over a few seconds. Anywhere else nobody is driving: it
   *  straightens the wheel, lifts off and brakes gently to a stop. */
  DriveView.prototype.autopilot = function (v) {
    const tr = this.tr, p = this.p, ap = this.ap, tmp = this.tmp, q = tr.nearest(p.x, p.z, 64, this.q);
    ap.lost = !(q.d < 60);
    const dir = !ap.lost && Math.cos(p.psi - q.psi) < 0 ? -1 : 1;
    const lane = ap.lost ? 0 : lerp(2.0, 4.9, clamp((q.hw - 4) / 2.5, 0, 1)), Ld = clamp(5 + 0.6 * v, 7, 45);
    if (this.apNew && !ap.lost) {
      this.apNew = false;
      const head = Math.abs(wrapPi(p.psi - q.psi - (dir < 0 ? Math.PI : 0)));
      ap.none = !(q.d < q.hw + 3 && head < 0.5);
      this.apOff = ap.none ? 0 : -q.lat * dir - lane;            // how far to the right of its lane the truck is now
    }
    if (ap.lost || ap.none) { ap.delta = 0; ap.brake = Math.abs(v) > 0.3 ? 0.35 : 0; ap.cut = 1; return; }
    this.apOff *= Math.exp(-0.05 / 2.5);
    tr.posAt(q.s + dir * Ld, (lane + this.apOff) * dir, tmp);
    const dx = tmp.x - p.x, dz = tmp.z - p.z, s = Math.sin(p.psi), c = Math.cos(p.psi);
    const fwd = dx * s + dz * c, left = dx * c - dz * s;
    // the lock that would roll the truck round to that point, and more of it with speed, since it runs wide
    ap.delta = clamp(Math.atan(2 * WB * Math.sin(Math.atan2(left, fwd)) / Math.max(Math.hypot(fwd, left), 3)) * (1 + (this.wet ? 0.0062 : 0.0040) * v * v / WB), -0.44, 0.44);
    let allow = Infinity;
    for (let d = 0, reach = v * v / 5 + 30; d <= reach; d += 12) {
      tr.posAt(q.s + dir * d, 0, tmp);
      const vc2 = (this.wet ? 2.3 : 3.4) / Math.max(Math.abs(tmp.k), 1e-4), a = Math.sqrt(vc2 + 2 * (this.wet ? 1.8 : 2.5) * d);
      if (a < allow) allow = a;
    }
    ap.cut = clamp((v - (allow - 2)) / 1.5, 0, 1); ap.brake = clamp((v - allow) / 3, 0, 1);
  };

  /** One physics step of Free drive: work the controls, let the chassis model move the truck in focus,
   *  and leave the engine model the grade, the rolling resistance and the tyre limits of its ground. */
  DriveView.prototype.tick = function (dt) {
    const w = this.world;
    if (w.scenarioName !== 'free') return;
    const tr = this.tr, p = this.p, k = this.keys, man = w.manual, ch = this.ch, env = w.cfg.env;
    const rig = w.rigs[this.focus], other = w.rigs[this.focus === 'mech' ? 'digi' : 'mech'], v = rig.v, speed = Math.abs(v);
    const slipV = Math.abs(rig.vw - v);
    let deltaT, brakeT, cut = 0, rate, goKey = false;
    if (this.active !== this.wasActive) {
      if (this.active) { if (this.handP === null) this.cruiseP = man.pedal; this.ap.none = false; }   // you take the wheel
      else {                                                           // you let go: the pedal goes back to where the autopilot had it
        man.pedal = this.handP !== null ? this.handP : this.cruiseP; this.apT = 0; this.apNew = true;
      }
      this.wasActive = this.active;
    }
    if (this.active) {
      // The wheel winds on at a rate that reaches 0.5 g of cornering in about a third of a second,
      // whatever the speed (the truck runs wide of its wheels' own circle as speed rises, UNDER rad of
      // extra lock for every m/s2, and the rate allows for that). Keep holding and it keeps winding,
      // past what the front tyres can use: about 12 degrees more than the corner needs at their limit.
      // That is understeer: more lock, more squeal, and the truck runs wider. Letting go unwinds fast.
      const v2 = Math.max(v * v, 1), wind = clamp(4.9 * (WB / v2 + UNDER) / 0.3, 0.05, ch.T.maxSteer / 0.3);
      const dir = (k.KeyA ? 1 : 0) - (k.KeyD ? 1 : 0);
      deltaT = dir * Math.min(ch.T.maxSteer, 7 * WB / v2 + 0.2);
      rate = dir === 0 || dir * this.delta < 0 ? Math.max(wind, Math.abs(this.delta) / 0.2, 0.25) : wind;
      // backing up: hold S at a stop. Then S is the pedal and W the brake, until W at a stop goes forward again.
      if (!man.reverse) {
        this.revT = k.KeyS && !k.KeyW && speed < 0.4 ? this.revT + dt : 0;
        if (this.revT > 0.5) { man.reverse = true; this.hold = false; }
      } else if (k.KeyW && !k.KeyS && speed < 0.4) { man.reverse = false; this.revT = 0; }
      const go = man.reverse ? k.KeyS : k.KeyW, stop = man.reverse ? k.KeyW : k.KeyS;
      if (k.KeyW || k.KeyS || k.Space || man.reverse) this.handP = null;    // any pedal key takes the pedal back
      man.clutch = k.Shift ? 1 : 0;
      if (k.Shift && go) this.dumped = true; else if (!go) this.dumped = false;
      goKey = !!go || this.handP !== null;
      let want = go ? (man.reverse ? (speed < 3 ? 0.45 : 0) : 1) : this.handP !== null ? this.handP : 0;   // backing up is done gently, to about 11 km/h
      // On a climb a driver eases off when the wheels start to spin, or the truck digs in and stops.
      // Letting the clutch up with the revs high (hold Shift, then let go) is taken as meaning it.
      const up = ch.gradePct * (man.reverse ? -1 : 1);
      if (go && !this.dumped && up > 8) want *= clamp(1 - (slipV - 0.7 - 0.15 * speed) / 1.6, 0.15, 1);
      man.pedal += clamp(want - man.pedal, -4 * dt, 2.5 * dt);
      brakeT = k.Space ? 1.25 : stop ? 0.68 : 0;               // in g: S is firm braking, Space is a stamp
    } else {
      this.revT = 0; man.reverse = false; man.clutch = 0; this.dumped = false; this.apT -= dt;
      if (this.apT <= 0) { this.apT = 0.05; this.autopilot(v); }
      // (in the rain it brakes more gently: firm braking locks the front wheels on wet tarmac, and then it cannot steer)
      deltaT = this.ap.delta; brakeT = this.ap.brake * (this.wet ? 0.4 : 0.68); cut = this.ap.cut;
      // it turns the wheel no faster than a driver would at that speed, so taking over never jerks the truck
      rate = this.ap.none || this.ap.lost ? 0.5 : clamp(3 * 4.9 * (WB / Math.max(v * v, 1) + UNDER) / 0.3, 0.2, 2.4);
    }
    this.delta += clamp(deltaT - this.delta, -rate * dt, rate * dt);
    this.brake += clamp(brakeT - this.brake, -8 * dt, (brakeT > 1 ? 9 : 3.4) * dt);
    // hand brake: once stopped on the brake the truck stays put until the pedal has taken up the drive
    const pedalOn = this.active ? goKey : man.pedal * (1 - cut) > 0.05;
    if (speed < 0.3 && this.brake > 0.3 && brakeT > 0 && !pedalOn) { this.hold = true; this.holdT = 0; }
    else if (this.hold && pedalOn) {
      this.holdT += dt;
      const need = (w.cfg.vehicle.massKg + env.trailerKg) * 9.81 * Math.sin(Math.atan(Math.abs(ch.gradePct) / 100));
      if (this.holdT > 0.6 || (rig.fTyre || 0) * (man.reverse ? -1 : 1) > need) this.hold = false;
    }
    const brakeUse = Math.max(this.brake, this.hold ? 0.5 : 0);
    w.brake = brakeUse > 0.05 ? 1 : 0; man.cut = cut; env.wet = this.wet ? 1 : 0;

    ch.couple(w, rig, dt, this.delta, brakeUse, this.sample);

    // the edge of the map and the buildings stop the truck
    const B = tr.B, m = 1.3;
    const halt = (lim) => {
      [rig, other].forEach((r) => { r.v = clamp(r.v, -lim, lim); r.vw = r.v; r.spin = false; });
      ch.vlat = 0; ch.r *= 0.5;
    };
    if (ch.x < B.x0 + 40 || ch.x > B.x1 - 40 || ch.z < B.z0 + 40 || ch.z > B.z1 - 40) {
      ch.x = clamp(ch.x, B.x0 + 40, B.x1 - 40); ch.z = clamp(ch.z, B.z0 + 40, B.z1 - 40); halt(0.5);
    }
    const blk = tr.blockAt(ch.x, ch.z);
    if (blk) {
      for (let i = 0; i < blk.list.length; i++) {
        const b = blk.list[i];
        if (ch.x > b.x0 - m && ch.x < b.x1 + m && ch.z > b.z0 - m && ch.z < b.z1 + m) {
          const dl = ch.x - (b.x0 - m), dr = b.x1 + m - ch.x, dn = ch.z - (b.z0 - m), dd = b.z1 + m - ch.z, mn = Math.min(dl, dr, dn, dd);
          if (mn === dl) ch.x = b.x0 - m; else if (mn === dr) ch.x = b.x1 + m; else if (mn === dn) ch.z = b.z0 - m; else ch.z = b.z1 + m;
          halt(0.6);
          break;
        }
      }
    }
    p.x = ch.x; p.z = ch.z; p.psi = ch.psi;
    this.grade = ch.gradePct; this.latAcc = ch.latAcc;
    const W4 = ch.wheel;
    env.altAdd = Math.max(0, (W4[0].h + W4[1].h + W4[2].h + W4[3].h) / 4);

    // what the tyres are doing, for the sound: shares of the truck's weight that are screeching on
    // tarmac, churning loose ground or just rolling over it
    let scr = 0, scb = 0, roll = 0, tot = 1, splash = 0;
    for (let i = 0; i < 4; i++) {
      const q = W4[i]; tot += q.N;
      if (q.kind === 'tarmac') scr += q.N * clamp((q.slip - 0.4) / 5, 0, 1.3);
      else { scb += q.N * clamp(q.slip / 5, 0, 1.4); roll += q.N * q.s.loose * clamp(Math.abs(q.vl) / 14, 0, 1.3); }
      splash += 0.25 * clamp(q.depth / 0.3, 0, 1) * clamp(Math.abs(q.vl) / 6, 0, 1.2);
    }
    const sn = this.snd, kf = Math.min(1, dt / 0.04), tk = this.trucks[this.focus];
    sn.screech += (scr / tot - sn.screech) * kf; sn.scrub += (scb / tot - sn.scrub) * kf; sn.roll += (roll / tot - sn.roll) * kf;
    sn.splash += (splash - sn.splash) * kf; sn.kind = ch.surface; sn.wet = this.wet ? 1 : 0;
    // driven wheels breaking loose hard on a grippy surface make the back axle tramp: a few hops
    // while the wheels are far faster than the road, gone as soon as they have nearly caught up
    const hop = scr / tot > 0.05 && slipV > 5 && speed < 7;
    tk.tramp += ((hop ? 1 : 0) - tk.tramp) * Math.min(1, dt / (hop ? 0.04 : 0.12)); sn.hop = tk.tramp;

    if (Math.abs(rig.dist - this.trailD) >= 2) {
      this.trailD = rig.dist; this.trail.push({ x: p.x, z: p.z, psi: p.psi, d: rig.dist });
      if (this.trail.length > 420) this.trail.shift();
    }
  };

  /** Where to draw the other truck in Free drive: along the way already driven if it is behind, up the
   *  road if it is ahead. The spot is worked out in the driven truck's own frame and eased toward, so a
   *  change of method (leaving the road, the gap changing sign) glides instead of jumping. */
  DriveView.prototype.ghost = function (out, simDt) {
    const gap = this.gap(), p = this.p, tr = this.tr, t = this.trail, g = this.gl;
    if (Math.abs(gap) > 420) { this.ghostSnap = true; return false; }
    let tx = p.x, tz = p.z, tpsi = p.psi;
    const here = this.world.rigs[this.focus].dist, want = here + gap;
    if (gap < 0 && t.length && t[0].d <= want) {
      // behind: between two crumbs of the trail, the newest crumb being the truck itself
      let i = t.length - 1;
      while (i > 0 && t[i].d > want) i--;
      const a = t[i], last = i === t.length - 1, b = last ? null : t[i + 1];
      const bx = last ? p.x : b.x, bz = last ? p.z : b.z, bpsi = last ? p.psi : b.psi, bd = last ? here : b.d;
      const f = bd > a.d ? clamp((want - a.d) / (bd - a.d), 0, 1) : 1;
      tx = lerp(a.x, bx, f); tz = lerp(a.z, bz, f); tpsi = a.psi + wrapPi(bpsi - a.psi) * f;
    } else if (gap !== 0) {
      const q = tr.nearest(p.x, p.z, 40, this.q);
      if (q.d < 30) {
        const dir = Math.cos(p.psi - q.psi) >= 0 ? 1 : -1;
        tr.posAt(q.s + dir * gap, -q.lat, this.tmp);
        tx = this.tmp.x; tz = this.tmp.z; tpsi = wrapPi(this.tmp.psi + (dir < 0 ? Math.PI : 0));
      } else { tx = p.x + Math.sin(p.psi) * gap; tz = p.z + Math.cos(p.psi) * gap; }
    }
    tx += Math.cos(tpsi) * 3.3; tz -= Math.sin(tpsi) * 3.3;              // one lane to the left
    const s = Math.sin(p.psi), c = Math.cos(p.psi), dx = tx - p.x, dz = tz - p.z;
    const fwd = dx * s + dz * c, left = dx * c - dz * s, dpsi = wrapPi(tpsi - p.psi);
    if (this.ghostSnap || Math.abs(fwd - g.fwd) > 40) { g.fwd = fwd; g.left = left; g.psi = dpsi; this.ghostSnap = false; }
    else {
      const k = simDt > 0 ? 1 - Math.exp(-simDt * 7) : 0;
      g.fwd += (fwd - g.fwd) * k; g.left += (left - g.left) * k; g.psi += wrapPi(dpsi - g.psi) * k;
    }
    out.x = p.x + s * g.fwd + c * g.left; out.z = p.z + c * g.fwd - s * g.left; out.psi = wrapPi(p.psi + g.psi);
    return true;
  };

  DriveView.prototype.stageStart = function (name) {
    const m = this.tr.marks;
    return name === 'tow' ? m.ramp + 30 : name === 'pass' ? m.pass : m.highway;
  };

  /** Puts a truck on the ground at (x, z) pointing along psi. The two axles follow the ground under
   *  their own wheels, the body rides on them on its springs, and each wheel turns at its own speed.
   *  wh is the chassis model's wheels for the truck you drive, null for the other one. */
  DriveView.prototype.pose = function (tk, rig, x, z, psi, delta, latAcc, simDt, now, wh) {
    const tr = this.tr, s = Math.sin(psi), c = Math.cos(psi), o = rig.out, h = tk.hw;
    for (let i = 0; i < 4; i++) {
      if (wh) h[i] = wh[i].h;
      else { const lx = i < 2 ? 1.18 : -1.18, ly = i % 2 ? -0.745 : 0.745; h[i] = tr.ground(x + s * lx + c * ly, z + c * lx - s * ly); }
    }
    tr.ground(x, z); tk.kind = tr.ground.surface;
    const yF = (h[0] + h[1]) / 2, yB = (h[2] + h[3]) / 2, y0 = (yF + yB) / 2;
    const pitch = Math.atan2(yF - yB, WB), bank = Math.atan2((h[0] + h[2] - h[1] - h[3]) / 2, TRACK_W);
    tk.group.position.set(x, y0, z); tk.group.rotation.y = psi;
    tk.slope.rotation.x = -pitch; tk.slope.rotation.z = bank;
    // each axle leans to the ground under its own two wheels, as far as the springs let it
    tk.axles[0].rotation.z = clamp(Math.atan2(h[0] - h[1], TRACK_W) - bank, -0.2, 0.2);
    tk.axles[1].rotation.z = clamp(Math.atan2(h[2] - h[3], TRACK_W) - bank, -0.2, 0.2);
    tk.axles[1].position.y = WHEEL_R + 0.03 * tk.tramp * Math.sin(now * 0.001 * 2 * Math.PI * 8.5);
    // The body on its springs chases the ground under the wheels: 1.4 Hz, lightly damped, so it floats
    // over bumps the axles follow and nods when the ground changes under it.
    if (tk.fresh || Math.abs(tk.by - y0) > 1.5 || simDt <= 0) {
      if (tk.fresh || Math.abs(tk.by - y0) > 1.5) { tk.by = y0; tk.bp = pitch; tk.bb = bank; tk.byV = tk.bpV = tk.bbV = 0; }
      tk.fresh = false;
    } else {
      const n = Math.min(12, Math.ceil(simDt / 0.008)), dts = simDt / n, w0 = 9.0, w2 = w0 * w0, z2 = 2 * 0.4 * w0;
      const ry = (y0 - tk.py) / simDt, rp = (pitch - tk.pp) / simDt, rb = (bank - tk.pb) / simDt;
      for (let i = 1; i <= n; i++) {
        const f = i / n - 1;                                        // the ground moves evenly through the frame
        tk.byV += (w2 * (y0 + ry * simDt * f - tk.by) + z2 * (ry - tk.byV)) * dts; tk.by += tk.byV * dts;
        tk.bpV += (w2 * (pitch + rp * simDt * f - tk.bp) + z2 * (rp - tk.bpV)) * dts; tk.bp += tk.bpV * dts;
        tk.bbV += (w2 * (bank + rb * simDt * f - tk.bb) + z2 * (rb - tk.bbV)) * dts; tk.bb += tk.bbV * dts;
      }
    }
    tk.py = y0; tk.pp = pitch; tk.pb = bank;
    const dy = clamp(tk.by - y0, -0.13, 0.13), dp = clamp(tk.bp - pitch, -0.09, 0.09), db = clamp(tk.bb - bank, -0.1, 0.1);
    const kq = simDt > 0 ? Math.min(1, simDt / 0.18) : 0;
    tk.pitch += (clamp((o.accel || 0) * 0.006, -0.05, 0.03) - tk.pitch) * kq;
    tk.roll += (clamp(latAcc * 0.015, -0.12, 0.12) - tk.roll) * kq;     // about 6 degrees of lean at the cornering limit
    // the engine rocks on its mounts at idle and shudders when it is lugged
    const rpm = o.rpm || 720, lug = clamp((1300 - rpm) / 450, 0, 1) * clamp(((o.pedal || 0) - 0.3) / 0.5, 0, 1) * (rig.gear > 1 ? 1 : 0.3);
    const ph = now * 0.001 * rpm / 60 * Math.PI * 2 * 2;             // second order: two firing pulses a turn
    const shake = (0.0016 * clamp((1100 - rpm) / 400, 0.15, 1) + 0.008 * lug) * Math.sin(ph) + 0.004 * tk.tramp * Math.sin(now * 0.0534);
    // open grass and sand have no relief of their own in the land's mesh: a little wobble stands in for it
    const soft = tk.kind === tr.SURF.GRASS || tk.kind === tr.SURF.SAND;
    const bump = soft ? 0.02 * Math.sin(rig.dist * 1.9) * clamp(Math.abs(rig.v) / 4, 0, 1) : 0;
    tk.tilt.rotation.x = -tk.pitch - dp + bump * 0.6; tk.tilt.rotation.z = tk.roll + db + shake * 1.5;
    tk.tilt.position.y = shake * 2 + bump + dy;
    for (let i = 0; i < 4; i++) {
      tk.wspin[i] += (wh ? wh[i].vl + wh[i].spin : rig.vw) * simDt / WHEEL_R;
      tk.wheels[i].rotation.x = tk.wspin[i];
    }
    tk.pivots.forEach((pv) => { pv.rotation.y = delta; });
    tk.sw.rotation.z = -delta * 9;
    tk.tailMat.emissive.setHex(this.world.brake > 0.05 ? 0xff2a14 : 0x000000);
    tk.trailer.visible = this.world.cfg.env.trailerKg > 0;
    tk.group.updateMatrixWorld(true);
    tk.lug = lug;
    return y0;
  };

  DriveView.prototype.smoke = function (tk, rig, psi, simDt, wh) {
    if (simDt <= 0) return;
    const o = rig.out, op = o.opacity || 0, s = Math.sin(psi), c = Math.cos(psi), pf = this.puffs;
    // Darker and denser than the opacity figure alone would give, so a puff reads against grey tarmac.
    // The puffs keep half the truck's speed at first: the plume then stays in the chase camera's view.
    const a0 = 0.9 * Math.pow(clamp((op - 2) / 30, 0, 1), 0.7);
    if (a0 > 0.01) {
      tk.emit += (14 + (o.rpm || 700) / 80 + rig.v * 2) * simDt;
      const sh = lerp(0.2, 0.03, clamp(op / 35, 0, 1)), e = this.v1.set(0.97, 0.45, -1.74);
      tk.tilt.localToWorld(e);
      while (tk.emit >= 1) {
        tk.emit -= 1;
        const j = () => Math.random() - 0.5;
        pf.add(e.x + j() * 0.12, e.y + j() * 0.12, e.z + j() * 0.12,
          c * 1.8 - s * 0.7 + s * rig.v * 0.5 + j() * 0.7, 0.6 + Math.random() * 0.6, -s * 1.8 - c * 0.7 + c * rig.v * 0.5 + j() * 0.7,
          a0, 0.45, 1.6 + 1.2 * a0, 2.0 + 1.8 * a0, sh, sh, sh * 1.05);
      }
    } else tk.emit = 0;
    // What the tyres throw up. On loose ground: dust in the dry, clods in the wet and in mud, and far
    // more of it from a wheel that is slipping. On tarmac: smoke from a tyre that slides, spray in the rain.
    const wet = this.wet, jit = () => Math.random() - 0.5;
    for (let i = 0; i < 4; i++) {
      const q = wh ? wh[i] : null;
      if (q && q.lift) continue;
      const kind = q ? q.kind : this.tr.KINDS[tk.kind], vl = q ? Math.abs(q.vl) : Math.abs(rig.v), slip = q ? q.slip : 0, d = DUST[kind];
      let rate = 0, c0 = 0, c1 = 0, c2 = 0, a0 = 0, life = 1, lift = 0.6, size = 0.6;
      if (d) {
        rate = (wh || i > 1 ? 1 : 0) * (Math.min(14, vl) * (wet ? 0.08 : 0.3) + slip * 2.4);
        c0 = d[0]; c1 = d[1]; c2 = d[2]; a0 = d[3] * (wet && kind !== 'mud' ? 0.6 : 1); life = d[4];
        if (kind === 'mud' || wet) { lift = 2.2; size = 0.35; }
      } else if (slip > 2.2 && !wet) { rate = Math.min(26, slip * 2); c0 = 0.88; c1 = 0.89; c2 = 0.92; a0 = 0.13; life = 1.7; size = 0.5; }
      else if (wet && vl > 5) { rate = Math.min(16, vl * 0.45); c0 = 0.86; c1 = 0.9; c2 = 0.94; a0 = 0.1; life = 0.8; size = 0.5; }
      if (q && q.depth > 0.04 && vl > 0.8) { rate += 10 * clamp(vl / 5, 0, 1.5); c0 = 0.9; c1 = 0.94; c2 = 0.97; a0 = 0.3; life = 0.6; lift = 2.4; size = 0.4; }
      if (rate <= 0) { tk.wd[i] = 0; continue; }
      tk.wd[i] += rate * simDt;
      if (tk.wd[i] < 1) continue;
      const e = this.v1.set(i % 2 ? -0.745 : 0.745, 0.12, (i < 2 ? 1.18 : -1.18) - 0.32); tk.slope.localToWorld(e);
      const along = rig.v * 0.3 - (q ? clamp(q.spin, -9, 9) * 0.35 : 0);       // a spinning wheel throws it backwards
      while (tk.wd[i] >= 1) {
        tk.wd[i] -= 1;
        pf.add(e.x + jit() * 0.2, e.y, e.z + jit() * 0.2, s * along + jit() * 0.6, lift * (0.5 + Math.random()), c * along + jit() * 0.6,
          a0, size, 1.6, life, c0, c1, c2);
      }
    }
  };

  DriveView.prototype.resize = function () {
    const w = this.stage.clientWidth, h = this.stage.clientHeight;
    if (!w || !h || (w === this.sizeW && h === this.sizeH)) return;
    this.sizeW = w; this.sizeH = h;
    this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  };

  DriveView.prototype.drawMapBase = function () {
    const tr = this.tr, cv = document.createElement('canvas'), W = 300, Hh = 190;
    cv.width = W; cv.height = Hh;
    const k = Math.min(W / (tr.B.x1 - tr.B.x0), Hh / (tr.B.z1 - tr.B.z0));
    this.mapXY = (x, z) => [W / 2 + x * k, Hh / 2 + (z - (tr.B.z0 + tr.B.z1) / 2) * k];
    const g = cv.getContext('2d'), sl = tr.city.slab, a = this.mapXY(sl.x0, sl.z0), b = this.mapXY(sl.x1, sl.z1);
    g.fillStyle = 'rgba(255,255,255,0.28)'; g.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
    const lk = this.mapXY(tr.LAKE.x, tr.LAKE.z);
    g.fillStyle = 'rgba(96,160,214,0.75)'; g.beginPath(); g.arc(lk[0], lk[1], tr.LAKE.r * k, 0, 6.283); g.fill();
    g.strokeStyle = '#e8b25a'; g.lineWidth = 1.6; g.setLineDash([4, 3]); g.beginPath();        // the off-road trail
    for (let i = 0; i < tr.trail.N; i += 25) { const q = this.mapXY(tr.trail.X[i], tr.trail.Z[i]); if (i) g.lineTo(q[0], q[1]); else g.moveTo(q[0], q[1]); }
    g.stroke(); g.setLineDash([]);
    g.strokeStyle = '#f2f5f8'; g.lineWidth = 2.2; g.lineJoin = 'round'; g.beginPath();
    for (let i = 0; i <= tr.N; i += 3) { const p = this.mapXY(tr.X[i % tr.N], tr.Z[i % tr.N]); if (i) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); }
    g.closePath(); g.stroke();
    return cv;
  };

  /** Draws one frame. simDt is the bench time that passed since the last frame (0 while paused). */
  DriveView.prototype.render = function (now, dtReal, simDt, running, pumpCanvas) {
    this.active = document.activeElement === this.wrap;           // you are driving while the view has the focus
    if (!this.visible && !this.expanded) return;
    this.resize();
    if (!this.sizeW) return;
    const w = this.world, tr = this.tr, free = w.scenarioName === 'free';
    const fk = this.focus, ok = fk === 'mech' ? 'digi' : 'mech';
    const rigF = w.rigs[fk], rigO = w.rigs[ok], tF = this.trucks[fk], tO = this.trucks[ok], p = this.p, tmp = this.tmp;
    let y;
    if (free) {
      y = this.pose(tF, rigF, p.x, p.z, p.psi, this.delta, this.latAcc, simDt, now, this.ch.wheel);
      this.ghostOn = this.ghost(this.gp, simDt);
      tO.group.visible = this.ghostOn;
      if (this.ghostOn) this.pose(tO, rigO, this.gp.x, this.gp.z, this.gp.psi, this.delta, this.latAcc, simDt, now, null);
      // black lines on the tarmac from a tyre that slides
      for (let i = 0; i < 4; i++) {
        const q = this.ch.wheel[i], on = simDt > 0 && q.kind === 'tarmac' && q.slip > 1.3 && !q.lift && !this.wet, last = tF.mk[i];
        if (!on) { tF.mk[i] = null; continue; }
        const pt = { x: q.wx, y: q.h + 0.04, z: q.wz };
        if (!last) tF.mk[i] = pt;
        else if (Math.hypot(pt.x - last.x, pt.z - last.z) > 0.3) { this.marks.add(last, pt, 0.24); tF.mk[i] = pt; }
      }
    } else {
      const s0 = this.stageStart(w.scenarioName);
      [ok, fk].forEach((kind) => {
        const rig = w.rigs[kind];
        tr.posAt(s0 + rig.dist, 0, tmp);
        const f = clamp((tmp.hw - 4) / 2.5, 0, 1), right = kind === 'mech' ? lerp(-2.0, 1.7, f) : lerp(2.0, 4.9, f);
        const x = tmp.x - Math.cos(tmp.psi) * right, z = tmp.z + Math.sin(tmp.psi) * right, d = Math.atan(WB * tmp.k);
        this.trucks[kind].group.visible = true;
        y = this.pose(this.trucks[kind], rig, x, z, tmp.psi, d, rig.v * rig.v * tmp.k, simDt, now, null);
        if (kind === fk) { p.x = x; p.z = z; p.psi = tmp.psi; this.grade = (tr.E[(Math.round((s0 + rig.dist) / tr.ds) + 1) % tr.N] - tr.E[Math.round((s0 + rig.dist) / tr.ds) % tr.N]) / tr.ds * 100; }
      });
      this.ghostOn = true; this.delta = 0;
    }
    p.y = y;
    this.smoke(tF, rigF, tF.group.rotation.y, simDt, free ? this.ch.wheel : null);
    if (tO.group.visible) this.smoke(tO, rigO, tO.group.rotation.y, simDt, null);
    if (this.noteT > 0) this.noteT -= dtReal;
    this.puffs.update(simDt);

    // camera: cabin, bonnet, or behind the tailpipe. Each keeps its own drag (look or orbit) and zoom.
    const cam = this.camera, s = Math.sin(p.psi), c = Math.cos(p.psi), inside = this.cam === 'cabin', ob = this.orb[this.cam];
    tF.upper.visible = !inside; tF.interior.visible = inside; tO.upper.visible = true; tO.interior.visible = false;
    let fov;
    if (this.cam === 'exhaust') {
      // by default behind and a little to the right: the tailpipe is on the left, so its plume streams past in view
      const dist = (tF.trailer.visible ? 12 : 8.9) / ob.zoom;
      const az = p.psi + 0.15 + ob.yaw, el = clamp(0.2 + ob.pitch, 0.02, 1.45);
      const tx = p.x + s * 0.6, ty = y + 1.1, tz = p.z + c * 0.6;
      const wx = tx - Math.sin(az) * dist * Math.cos(el), wz = tz - Math.cos(az) * dist * Math.cos(el), wy = ty + dist * Math.sin(el);
      const cp = this.camPos, far = cp.distanceToSquared(this.v1.set(wx, wy, wz)) > 3600;
      const k = this.snap || far ? 1 : 1 - Math.exp(-dtReal * (this.dragging ? 16 : 5));
      cp.x += (wx - cp.x) * k; cp.y += (wy - cp.y) * k; cp.z += (wz - cp.z) * k;
      cp.y = Math.max(cp.y, tr.ground(cp.x, cp.z) + 0.6);
      cam.up.set(0, 1, 0); cam.position.copy(cp); cam.lookAt(tx, ty, tz);
      fov = 55;
    } else {
      // the look direction in the truck's own frame: forward is +z, left is +x
      const yaw = -ob.yaw + this.delta * 0.3, pt = clamp((inside ? -0.012 : -0.023) + ob.pitch, -1.1, 1.1);
      if (inside) this.v1.set(0.38, 1.6, -0.22); else this.v1.set(0, 1.52, 0.78);
      this.v2.set(this.v1.x + Math.sin(yaw) * Math.cos(pt) * 10, this.v1.y + Math.sin(pt) * 10, this.v1.z + Math.cos(yaw) * Math.cos(pt) * 10);
      tF.tilt.localToWorld(this.v1); tF.tilt.localToWorld(this.v2);
      cam.up.set(0, 1, 0).applyQuaternion(tF.tilt.getWorldQuaternion(this.qt));
      cam.position.copy(this.v1); cam.lookAt(this.v2);
      fov = (inside ? 66 : 62) / ob.zoom;
    }
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
    this.snap = false;
    this.sky.position.copy(cam.position);
    if (this.wet) this.rain.update(cam.position, running ? dtReal : 0, Math.sin(p.psi) * rigF.v, Math.cos(p.psi) * rigF.v);
    this.puffs.mat.uniforms.uScale.value = this.renderer.domElement.height / (2 * Math.tan(cam.fov * Math.PI / 360));
    this.renderer.render(this.scene, cam);

    if (now - this.hudT > 90) { this.hudT = now; this.hud(running, free, rigF, tF); }
    if (this.expanded && pumpCanvas && pumpCanvas.width) {
      const pc = this.el.pip, g = pc.getContext('2d');
      g.clearRect(0, 0, pc.width, pc.height);
      try { g.drawImage(pumpCanvas, 0, 0, pc.width, pc.height); } catch (e) { /* a lost context: skip this frame */ }
    }
  };

  DriveView.prototype.hud = function (running, free, rig, tk) {
    const el = this.el, o = rig.out, w = this.world, kmh = o.speedKmh || 0, other = this.focus === 'mech' ? 'digi' : 'mech';
    el.who.textContent = NAME[this.focus]; el.sw.className = 'sw sw-' + this.focus;
    const gap = this.gap();
    el.gap.textContent = Math.abs(gap) < 1 ? NAME[other] + ' alongside' : NAME[other] + ' ' + Math.abs(gap).toFixed(0) + ' m ' + (gap > 0 ? 'ahead' : 'behind');
    el.speed.textContent = Math.abs(kmh).toFixed(0); el.mph.textContent = Math.abs(kmh * 0.6214).toFixed(0) + ' mph';
    el.rpm.textContent = (Math.round((o.rpm || 0) / 10) * 10).toFixed(0);
    el.rpmbar.style.width = clamp(((o.rpm || 0) - 500) / 3900 * 100, 0, 100).toFixed(1) + '%';
    el.rpmbar.style.background = o.rpm > 4000 ? '#f0766c' : o.rpm < 1250 && (o.pedal || 0) > 0.5 ? '#e0a23a' : '#f2f5f8';
    el.gear.textContent = rig.gear < 0 ? 'R' : rig.gear ? (w.manual.low ? 'L' : '') + rig.gear : 'N';
    el.gearmode.textContent = free ? (w.manual.auto ? 'auto' : 'manual') : 'gear';
    el.drive.textContent = free ? (w.manual.low ? 'low range' : 'high range') + (w.manual.lock ? ', diff locked' : '') + (this.hold ? ', hand brake' : '')
      + (this.handP !== null ? ', pedal held at ' + Math.round(this.handP * 100) + ' %' : '') : '';
    el.grade.textContent = (this.grade >= 0.05 ? '+' : '') + this.grade.toFixed(Math.abs(this.grade) < 9.95 ? 1 : 0);
    const ch = this.ch, ground = free ? CM.SURFACES[ch.surface].label + (this.wet ? ', wet' : '') : '';
    el.elev.textContent = (ground ? ground + ' · ' : '') + Math.max(0, this.p.y || 0).toFixed(0) + ' m up';
    const slipV = Math.abs(rig.vw - rig.v), locked = free ? ch.wheel.filter((q) => q.lock).length : 0, loose = free && CM.SURFACES[ch.surface].loose > 0.3;
    let flag = '', note = false;
    if (o.overRev) flag = 'OVER-REV: brake, or a higher gear';
    else if (free && rig.baulk > 0) flag = 'TOO FAST FOR THAT GEAR';
    else if (tk.lug > 0.35) flag = 'LUGGING: change down';
    else if (locked >= 2 && Math.abs(rig.v) > 1) flag = 'WHEELS LOCKED';
    else if (free && slipV > 1.5) flag = loose && !w.manual.lock ? 'WHEELSPIN: X locks the centre diff' : 'WHEELSPIN';
    else if (free && ch.slipMax > 2.5 && Math.abs(rig.v) > 3) {
      const fr = Math.max(ch.wheel[0].slip, ch.wheel[1].slip), re = Math.max(ch.wheel[2].slip, ch.wheel[3].slip);
      flag = fr > re + 0.8 ? 'UNDERSTEER: front tyres sliding' : re > fr + 0.8 ? 'TAIL OUT' : 'SLIDING';
    }
    else if ((o.opacity || 0) > 15) flag = 'SMOKE ' + o.opacity.toFixed(0) + ' %';
    else if (free && ch.depth > 0.05) { flag = 'WADING ' + (ch.depth * 100).toFixed(0) + ' cm'; note = true; }
    el.flag.hidden = !flag; el.flag.textContent = flag;
    el.flag.dataset.kind = note ? 'note' : 'warn';
    let msg = '';
    if (this.noteT > 0) msg = this.note;
    else if (!free) msg = this.active ? 'Scripted run. Press W to take the wheel here.' : running ? '' : 'Runs play here. Click, then W to take the wheel.';
    else if (!running) msg = 'Paused. Press W, or Run.';
    else if (!this.active) msg = this.ap.lost || this.ap.none ? 'No one is driving here (the autopilot only knows the loop road), so the truck is stopping. Click the view to drive.' : 'Autopilot is steering. Click to drive: W A S D.';
    el.msg.textContent = msg;
    // map
    const g = el.map.getContext('2d');
    g.clearRect(0, 0, 300, 190); g.drawImage(this.mapBase, 0, 0);
    const dot = (x, z, col, r) => { const q = this.mapXY(x, z); g.fillStyle = col; g.beginPath(); g.arc(q[0], q[1], r, 0, 6.283); g.fill(); };
    if (this.ghostOn) { const t = this.trucks[other].group.position; dot(t.x, t.z, other === 'mech' ? '#e0692f' : '#3987e5', 5); }
    dot(this.p.x, this.p.z, '#0b0e12', 7.5); dot(this.p.x, this.p.z, '#5fb078', 5.5);
  };

  root.DriveView = DriveView;
})(typeof window !== 'undefined' ? window : globalThis);

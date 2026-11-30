/* The road and the land for the drive view. Pure data and look-ups, no three.js, so it also runs in Node.
 *
 * One 15 km loop: a flat 4.5 km highway straight, a 1.7 km ramp at a steady 7 %, three switchback legs
 * at 7 to 9 % to a pass about 325 m up, then a long 7 to 9 % descent. A city grid sits north of the
 * highway. x is east, z is south, y is up, metres. The road is straights joined by round corners, so
 * the highway is exactly straight and each hairpin has the radius written here.
 *
 * East of the town there is a lake with a flat of sand on its far shore, and an off-road trail: a
 * gravel straight out of town, the lake's muddy north shore with a ford, then up the hill behind in
 * pitches of 20 to 38 %, with ruts, rock steps and a stretch that twists the axles. The trail has its
 * own fine grid of heights (trail.H), which both the picture and the tyres use.
 */
(function (root) {
  'use strict';
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

  // ---------- seeded random and value noise ----------
  function mulberry(seed) {
    return function () {
      seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hash2(ix, iz) {
    let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function vnoise(x, z) {
    const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
    const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
    const a = hash2(ix, iz), b = hash2(ix + 1, iz), c = hash2(ix, iz + 1), d = hash2(ix + 1, iz + 1);
    return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
  }
  function fbm(x, z, oct) {
    let s = 0, a = 0.5, f = 1;
    for (let i = 0; i < oct; i++) { s += a * vnoise(x * f, z * f); a *= 0.5; f *= 2.03; }
    return s;                                        // about -1..1
  }

  // ---------- the plan ----------
  const B = { x0: -3500, x1: 3500, z0: -2100, z1: 2300, cell: 14 };
  const WATER = -2.2;
  const VERT = [                 // x, z, corner radius
    [-2900, 1800, 250],          // 0  south-west corner, on to the highway
    [2500, 1800, 400],           // 1  east end of the highway
    [2950, 1250, 350],           // 2  on to the ramp
    [1900, -450, 140],           // 3  top of the ramp
    [900, -728, 30],             // 4  hairpin
    [1400, -867, 30],            // 5  hairpin
    [300, -1173, 220],           // 6  on to the pass
    [-450, -1210, 260],          // 7  start of the descent
    [-2150, -800, 300],          // 8
    [-2900, -250, 300],          // 9
    [-3000, 850, 500],           // 10
  ];
  // Height: [straight after corner n, how far along it 0..1, then either a height or a grade in % from the key before]
  const KEYS = [
    [0, 0.00, { E: 0 }],
    [0, 0.92, { E: 0 }],          // the highway is dead flat for 4.2 km
    [1, 1.00, { g: 0.8 }],
    [2, 0.00, { g: 3 }],
    [2, 1.00, { g: 7 }],          // the ramp: a steady 7 %
    [3, 1.00, { g: 8 }],
    [4, 0.00, { g: 5 }],          // hairpins ease off
    [4, 1.00, { g: 9 }],
    [5, 0.00, { g: 5 }],
    [5, 1.00, { g: 7 }],
    [6, 0.00, { g: 3 }],
    [6, 1.00, { g: 0 }],          // the pass: flat for 690 m
    [7, 0.00, { g: -2 }],
    [7, 1.00, { g: -7 }],
    [8, 1.00, { g: -8 }],
    [9, 1.00, { g: -9 }],         // what is left runs out at about 3 % to close the loop
  ];
  const ROAD = { narrow: 4.0, wide: 6.5, flat: 30, blend: 130, skirt: 2.8 };
  const CITY = { x0: -2500, z0: 660, pitch: 120, street: 18, nx: 10, nz: 9 };

  // ---------- the lake, the sand and the trail ----------
  // What the tyres stand on, by number (ground.surface). KINDS gives each one's name in chassis.js.
  const SURF = { ROAD: 0, STREET: 1, GRASS: 2, GRAVEL: 3, DIRT: 4, MUD: 5, SAND: 6, ROCK: 7 };
  const KINDS = ['tarmac', 'tarmac', 'grass', 'gravel', 'dirt', 'mud', 'sand', 'rock'];
  const LAKE = { x: -350, z: 1330, r: 230, depth: 5.5 };
  const PAN = { x: 20, z: 1330, rx: 150, rz: 190 };          // a flat of sand on the lake's east shore
  const SHORE = WATER + 0.3;                                  // the mud flats sit this high
  const TRAIL = { ds: 0.8, verge: 3.6, lip: 0.5, flat: 22, blend: 64, drop: 0.85 };
  // Across the trail: -1..1 is the track itself (times its half-width), beyond that the verge
  const TU = [-2, -1.5, -1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1, 1.5, 2];
  // x, z, corner radius, height (null = the land's own, 'same' = level with the point before), then
  // the stretch that starts here: surface, relief, its size in metres, camber (how much lower the left
  // side is, per metre across), half-width, and for a hairpin how far either side of it the height
  // runs straight through instead of following the land (so the bend is no steeper than the legs)
  const TVERT = [
    [-1291, 1260, 0, 0, 'gravel', 'smooth', 0, 0, 4.4],         // 0  out of town: 380 m of wide, flat gravel
    [-905, 1260, 150, 0, 'dirt', 'rough', 0.05, 0, 2.6],        // 1  down to the lake
    [-590, 1243, 150, SHORE, 'mud', 'ruts', 0.24, 0, 2.6],      // 2  the mud flats, round the north shore
    [-496, 1121, 200, SHORE, 'mud', 'ruts', 0.30, 0, 2.6],      // 3
    [-350, 1075, 200, SHORE, 'mud', 'ruts', 0.30, 0, 2.6],      // 4  the ford is here
    [-204, 1121, 120, SHORE, 'sand', 'whoops', 0.07, 0, 2.8],   // 5  across the sand
    [40, 1110, 60, null, 'dirt', 'whoops', 0.06, 0, 2.6],       // 6  north, toward the hill
    [130, 700, 80, null, 'dirt', 'ruts', 0.12, 0, 2.6],         // 7  the first pitch, about 20 %
    [130, 430, 60, null, 'rock', 'steps', 0.20, 0, 2.6],        // 8  rock steps, about 30 %
    [122, 240, 28, null, 'dirt', 'twist', 0.15, 0, 2.6],        // 9  across the slope: the axle twister,
    [-68, 163, 0, null, 'dirt', 'rough', 0.07, 0.10, 2.6],      // 10 then an off-camber traverse
    [-420, 20, 26, null, 'dirt', 'steps', 0.14, 0, 2.6, 75],    // 11 hairpin, and up at about 23 %
    [100, -130, 40, null, 'rock', 'steps', 0.15, 0, 2.6],       // 12 the last pitch, the steepest
    [124, -193, 30, null, 'gravel', 'smooth', 0, 0, 8],         // 13 the lookout, level, along the hillside
    [200, -217, 0, 'same', 'gravel', 'smooth', 0, 0, 8],        // 14
  ];
  const FORD = { at: 4, half: 14, ramp: 12, depth: 0.38 };      // how far under the water the ford's stony bed is

  function build() {
    // ----- corners -----
    const n = VERT.length, fil = [];
    for (let i = 0; i < n; i++) {
      const a = VERT[(i + n - 1) % n], b = VERT[i], c = VERT[(i + 1) % n];
      let u1x = b[0] - a[0], u1z = b[1] - a[1]; const l1 = Math.hypot(u1x, u1z); u1x /= l1; u1z /= l1;
      let u2x = c[0] - b[0], u2z = c[1] - b[1]; const l2 = Math.hypot(u2x, u2z); u2x /= l2; u2z /= l2;
      const cross = u1x * u2z - u1z * u2x, dot = u1x * u2x + u1z * u2z;
      const phi = Math.atan2(Math.abs(cross), dot), t = b[2] * Math.tan(phi / 2), sgn = cross > 0 ? 1 : -1;
      const t1x = b[0] - u1x * t, t1z = b[1] - u1z * t;
      fil.push({
        t1x, t1z, t2x: b[0] + u2x * t, t2z: b[1] + u2z * t,
        cx: t1x - u1z * sgn * b[2], cz: t1z + u1x * sgn * b[2], phi, sgn, r: b[2], t,
      });
    }
    // ----- a dense path (1 m), starting where the highway straight begins -----
    const dx = [], dz = [], sStart = [], sEnd = [];
    let run = 0;
    const push = (x, z) => {
      if (dx.length) run += Math.hypot(x - dx[dx.length - 1], z - dz[dz.length - 1]);
      dx.push(x); dz.push(z);
    };
    for (let i = 0; i < n; i++) {
      const f = fil[i], g = fil[(i + 1) % n];
      const len = Math.hypot(g.t1x - f.t2x, g.t1z - f.t2z), m = Math.max(1, Math.round(len));
      if (i === 0) push(f.t2x, f.t2z);
      sStart[i] = run;
      for (let k = 1; k <= m; k++) push(lerp(f.t2x, g.t1x, k / m), lerp(f.t2z, g.t1z, k / m));
      sEnd[i] = run;
      const a0 = Math.atan2(g.t1z - g.cz, g.t1x - g.cx), ma = Math.max(2, Math.round(g.r * g.phi));
      for (let k = 1; k <= ma; k++) {
        const a = a0 + g.sgn * g.phi * k / ma;
        push(g.cx + g.r * Math.cos(a), g.cz + g.r * Math.sin(a));
      }
    }
    const L = run, dS = [0];
    for (let i = 1; i < dx.length; i++) dS[i] = dS[i - 1] + Math.hypot(dx[i] - dx[i - 1], dz[i] - dz[i - 1]);

    // ----- resample at an even spacing -----
    const N = Math.round(L / 8), ds = L / N;
    const X = new Float32Array(N), Z = new Float32Array(N), E = new Float32Array(N), HW = new Float32Array(N);
    const PSI = new Float32Array(N), K = new Float32Array(N);
    let j = 0;
    for (let i = 0; i < N; i++) {
      const s = i * ds;
      while (j < dS.length - 2 && dS[j + 1] < s) j++;
      const t = (s - dS[j]) / Math.max(1e-6, dS[j + 1] - dS[j]);
      X[i] = lerp(dx[j], dx[j + 1], t); Z[i] = lerp(dz[j], dz[j + 1], t);
    }
    const station = (after, frac) => sStart[after] + frac * (sEnd[after] - sStart[after]);

    // ----- height along the road -----
    const ks = [], ke = [];
    KEYS.forEach((k) => {
      const s = station(k[0], k[1]);
      const e = k[2].E !== undefined ? k[2].E : ke[ke.length - 1] + (k[2].g / 100) * (s - ks[ks.length - 1]);
      ks.push(s); ke.push(e);
    });
    ks.push(L); ke.push(ke[0]);
    const raw = new Float32Array(N);
    for (let i = 0, k = 0; i < N; i++) {
      const s = i * ds;
      while (k < ks.length - 2 && ks[k + 1] < s) k++;
      raw[i] = lerp(ke[k], ke[k + 1], clamp((s - ks[k]) / (ks[k + 1] - ks[k]), 0, 1));
    }
    const box = (src) => {                          // round the crests and dips: a 72 m moving average
      const out = new Float32Array(N), half = 4;
      for (let i = 0; i < N; i++) {
        let sum = 0;
        for (let d = -half; d <= half; d++) sum += src[(i + d + N) % N];
        out[i] = sum / (2 * half + 1);
      }
      return out;
    };
    E.set(box(box(raw)));
    const closing = (ke[ke.length - 1] - ke[ke.length - 2]) / (ks[ks.length - 1] - ks[ks.length - 2]) * 100;

    // ----- width, heading, curvature -----
    const hwA = station(0, 0) + 30, hwB = station(0, 1) - 30;
    for (let i = 0; i < N; i++) {
      const s = i * ds;
      const f = smooth(hwA, hwA + 160, s) * (1 - smooth(hwB - 160, hwB, s));
      HW[i] = lerp(ROAD.narrow, ROAD.wide, f);
      const a = (i + N - 1) % N, b = (i + 1) % N;
      PSI[i] = Math.atan2(X[b] - X[a], Z[b] - Z[a]);          // forward = (sin psi, cos psi)
    }
    for (let i = 0; i < N; i++) {
      let d = PSI[(i + 1) % N] - PSI[(i + N - 1) % N];
      while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      K[i] = d / (2 * ds);                                     // positive = left-hand bend
    }

    // ----- nearest point on the road -----
    const HC = 32, hw_ = Math.ceil((B.x1 - B.x0) / HC), hh_ = Math.ceil((B.z1 - B.z0) / HC);
    const cellCount = new Int32Array(hw_ * hh_ + 1), cellOf = new Int32Array(N);
    for (let i = 0; i < N; i++) {
      const c = clamp(Math.floor((Z[i] - B.z0) / HC), 0, hh_ - 1) * hw_ + clamp(Math.floor((X[i] - B.x0) / HC), 0, hw_ - 1);
      cellOf[i] = c; cellCount[c + 1]++;
    }
    for (let c = 0; c < hw_ * hh_; c++) cellCount[c + 1] += cellCount[c];
    const cellItems = new Int32Array(N), fill = cellCount.slice(0, hw_ * hh_);
    for (let i = 0; i < N; i++) cellItems[fill[cellOf[i]]++] = i;

    /** Fills out {d, i, t, s, E, hw, psi, lat}: lat is metres to the LEFT of the road's own direction. */
    function nearest(x, z, maxR, out) {
      const gx = Math.floor((x - B.x0) / HC), gz = Math.floor((z - B.z0) / HC), R = Math.ceil(maxR / HC);
      let best = Infinity, bi = -1;
      for (let cz = Math.max(0, gz - R); cz <= Math.min(hh_ - 1, gz + R); cz++) {
        for (let cx = Math.max(0, gx - R); cx <= Math.min(hw_ - 1, gx + R); cx++) {
          const c = cz * hw_ + cx;
          for (let k = cellCount[c]; k < cellCount[c + 1]; k++) {
            const i = cellItems[k], ex = X[i] - x, ez = Z[i] - z, d2 = ex * ex + ez * ez;
            if (d2 < best) { best = d2; bi = i; }
          }
        }
      }
      if (bi < 0 || best > maxR * maxR * 1.2) { out.d = Infinity; return out; }
      let bd = Infinity;
      for (let side = 0; side < 2; side++) {
        const a = side === 0 ? (bi + N - 1) % N : bi, b = (a + 1) % N;
        const sx = X[b] - X[a], sz = Z[b] - Z[a];
        const t = clamp(((x - X[a]) * sx + (z - Z[a]) * sz) / (sx * sx + sz * sz), 0, 1);
        const px = X[a] + sx * t, pz = Z[a] + sz * t, d = Math.hypot(x - px, z - pz);
        if (d < bd) {
          bd = d; out.i = a; out.t = t; out.d = d;
          const l = Math.hypot(sx, sz);
          out.lat = ((x - px) * sz - (z - pz) * sx) / l;       // left normal of (sx, sz) is (sz, -sx)
          out.psi = Math.atan2(sx, sz);
        }
      }
      const a = out.i, b = (a + 1) % N;
      out.s = (a + out.t) * ds; out.E = lerp(E[a], E[b], out.t); out.hw = lerp(HW[a], HW[b], out.t);
      return out;
    }
    /** Point on the road at distance s, moved `right` metres to the right of the road's own direction. */
    function posAt(s, right, out) {
      s = ((s % L) + L) % L;
      const f = s / ds, a = Math.floor(f) % N, b = (a + 1) % N, t = f - Math.floor(f);
      let dpsi = PSI[b] - PSI[a];
      while (dpsi > Math.PI) dpsi -= 2 * Math.PI; while (dpsi < -Math.PI) dpsi += 2 * Math.PI;
      const psi = PSI[a] + dpsi * t;
      out.x = lerp(X[a], X[b], t) - Math.cos(psi) * right;
      out.z = lerp(Z[a], Z[b], t) + Math.sin(psi) * right;
      out.y = lerp(E[a], E[b], t); out.psi = psi; out.hw = lerp(HW[a], HW[b], t); out.k = lerp(K[a], K[b], t);
      return out;
    }

    // ----- city -----
    const rnd = mulberry(4419);
    const C = CITY, cx1 = C.x0 + C.nx * C.pitch, cz1 = C.z0 + C.nz * C.pitch;
    const slab = { x0: C.x0 - C.street / 2, x1: cx1 + C.street / 2, z0: C.z0 - C.street / 2, z1: 1800 - ROAD.wide + 0.5 };
    const blocks = [], buildings = [], blockIndex = [];
    const midX = (C.x0 + cx1) / 2, midZ = (C.z0 + cz1) / 2;
    for (let bj = 0; bj < C.nz; bj++) {
      for (let bi = 0; bi < C.nx; bi++) {
        const x0 = C.x0 + bi * C.pitch + C.street / 2, x1 = x0 + C.pitch - C.street;
        const z0 = C.z0 + bj * C.pitch + C.street / 2, z1 = z0 + C.pitch - C.street;
        const centre = clamp(1 - Math.hypot((x0 + x1) / 2 - midX, (z0 + z1) / 2 - midZ) / 620, 0, 1);
        const park = rnd() < 0.09;
        const blk = { x0, x1, z0, z1, park, list: [] };
        blocks.push(blk); blockIndex.push(blk);
        if (park) continue;
        const cut = rnd(), in_ = 5, gap = 5;
        const xs = cut < 0.45 ? [[x0 + in_, (x0 + x1 - gap) / 2], [(x0 + x1 + gap) / 2, x1 - in_]] : [[x0 + in_, x1 - in_]];
        const zs = cut > 0.25 && cut < 0.8 ? [[z0 + in_, (z0 + z1 - gap) / 2], [(z0 + z1 + gap) / 2, z1 - in_]] : [[z0 + in_, z1 - in_]];
        xs.forEach((xr) => zs.forEach((zr) => {
          if (rnd() < 0.07) return;                            // an empty lot
          const sx = rnd() * 6, sz = rnd() * 6;
          const b = {
            x0: xr[0] + sx * rnd(), x1: xr[1] - sx * rnd(), z0: zr[0] + sz * rnd(), z1: zr[1] - sz * rnd(),
            h: 7 + rnd() * 11 + centre * centre * rnd() * 95, tone: Math.floor(rnd() * 6),
          };
          buildings.push(b); blk.list.push(b);
        }));
      }
    }
    const blockAt = (x, z) => {
      const bi = Math.floor((x - C.x0) / C.pitch), bj = Math.floor((z - C.z0) / C.pitch);
      return bi >= 0 && bi < C.nx && bj >= 0 && bj < C.nz ? blockIndex[bj * C.nx + bi] : null;
    };
    const cityDist = (x, z) => Math.hypot(Math.max(slab.x0 - x, 0, x - slab.x1), Math.max(slab.z0 - z, 0, z - slab.z1));

    // ----- the land: follows the road nearby, a smooth blend of road heights plus hills further out -----
    const anchors = [];
    for (let i = 0; i < N; i += 5) anchors.push(X[i], Z[i], E[i]);
    for (let x = slab.x0; x <= slab.x1; x += 110) for (let z = slab.z0; z <= slab.z1; z += 110) anchors.push(x, z, 0);
    const CC = 56, cw = Math.ceil((B.x1 - B.x0) / CC) + 1, ch = Math.ceil((B.z1 - B.z0) / CC) + 1;
    const coarse = new Float32Array(cw * ch), coarseD = new Float32Array(cw * ch);
    for (let gz = 0; gz < ch; gz++) {
      for (let gx = 0; gx < cw; gx++) {
        const x = B.x0 + gx * CC, z = B.z0 + gz * CC;
        let sw = 0, se = 0, near = Infinity;
        for (let k = 0; k < anchors.length; k += 3) {
          const ex = anchors[k] - x, ez = anchors[k + 1] - z, q = ex * ex + ez * ez + 900, w = 1 / (q * q);
          sw += w; se += w * anchors[k + 2];
          if (q < near) near = q;
        }
        coarse[gz * cw + gx] = se / sw; coarseD[gz * cw + gx] = Math.sqrt(near - 900);
      }
    }
    const sampleCoarse = (grid, x, z) => {
      const fx = clamp((x - B.x0) / CC, 0, cw - 1.001), fz = clamp((z - B.z0) / CC, 0, ch - 1.001);
      const ix = Math.floor(fx), iz = Math.floor(fz), u = fx - ix, v = fz - iz, k = iz * cw + ix;
      return lerp(lerp(grid[k], grid[k + 1], u), lerp(grid[k + cw], grid[k + cw + 1], u), v);
    };
    const blendHeight = (x, z) => sampleCoarse(coarse, x, z);
    const hills = (x, z, d) => {
      const north = smooth(700, -1300, z);                     // 0 in the south, 1 in the mountains
      const n1 = fbm(x / 820 + 3.1, z / 820 - 1.7, 4), n2 = fbm(x / 210 - 7.3, z / 210 + 2.9, 3);
      const ridge = Math.max(0, 1 - Math.abs(fbm(x / 1500 + 11.3, z / 1500 + 5.1, 3)) * 1.6);
      let y = (5 + 34 * north) * n1 + (1.5 + 9 * north) * n2;
      y += north * north * (150 + 330 * ridge) * smooth(80, 800, d);
      y += smooth(2850, 3450, Math.abs(x)) * (60 + 60 * n1);
      y -= 15 * smooth(1930, 2250, z);                         // down to the water in the south
      return y;
    };
    // the lake and its shores, cut into the basin: a bowl under the water, then a beach rising at 2 %
    const lakeDist = (x, z) => Math.hypot(x - LAKE.x, z - LAKE.z);
    const panDist = (x, z) => Math.hypot((x - PAN.x) / PAN.rx, (z - PAN.z) / PAN.rz);     // under 1 inside the sand flat
    const shores = (x, z, y) => {
      const dl = lakeDist(x, z);
      if (dl > LAKE.r + 420) return y;
      const bowl = dl <= LAKE.r ? WATER - LAKE.depth * (1 - (dl / LAKE.r) * (dl / LAKE.r)) : WATER + 0.02 * (dl - LAKE.r);
      y = lerp(bowl, y, smooth(LAKE.r + 30, LAKE.r + 170, dl));
      const flat = WATER + 0.55 + 1.1 * smooth(0, 220, dl - LAKE.r);
      return lerp(y, flat, (1 - smooth(0.75, 1.2, panDist(x, z))) * smooth(LAKE.r - 5, LAKE.r + 25, dl));
    };
    const q = {};
    /** The land before the trail is cut into it. Leaves landAt.d, the distance to the road or the town. */
    function landAt(x, z) {
      nearest(x, z, ROAD.blend, q);
      // past the blend distance only a rough distance to the road is needed (how fast the mountains rise)
      let d = q.d < Infinity ? q.d : Math.max(ROAD.blend, sampleCoarse(coarseD, x, z));
      let e = q.d < Infinity ? q.E : 0;
      const dc = cityDist(x, z);
      if (dc < d) { d = dc; e = 0; }
      const w = smooth(ROAD.flat, ROAD.blend, d);
      landAt.d = d;
      return Math.max(-9, (e - 0.35) * (1 - w) + shores(x, z, blendHeight(x, z) + hills(x, z, d)) * w);
    }

    // ----- the trail: a path, its heights, and a fine grid of the ground along it -----
    const trail = (function () {
      const V = TVERT, nv = V.length, px = [], pz = [], vAt = [];
      const add = (x, z) => { px.push(x); pz.push(z); };
      const line = (x0, z0, x1, z1) => {
        const m = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0)));
        for (let k = 1; k <= m; k++) add(lerp(x0, x1, k / m), lerp(z0, z1, k / m));
      };
      let cx = V[0][0], cz = V[0][1];
      add(cx, cz); vAt[0] = 0;
      for (let i = 1; i < nv; i++) {
        const b = V[i];
        if (i === nv - 1) { line(cx, cz, b[0], b[1]); vAt[i] = px.length - 1; break; }
        const a = V[i - 1], c = V[i + 1];
        let u1x = b[0] - a[0], u1z = b[1] - a[1]; const l1 = Math.hypot(u1x, u1z); u1x /= l1; u1z /= l1;
        let u2x = c[0] - b[0], u2z = c[1] - b[1]; const l2 = Math.hypot(u2x, u2z); u2x /= l2; u2z /= l2;
        const cross = u1x * u2z - u1z * u2x, phi = Math.atan2(Math.abs(cross), u1x * u2x + u1z * u2z);
        const t = b[2] * Math.tan(phi / 2), sgn = cross > 0 ? 1 : -1;
        if (t < 0.5) { line(cx, cz, b[0], b[1]); vAt[i] = px.length - 1; cx = b[0]; cz = b[1]; continue; }
        const t1x = b[0] - u1x * t, t1z = b[1] - u1z * t, ox = t1x - u1z * sgn * b[2], oz = t1z + u1x * sgn * b[2];
        line(cx, cz, t1x, t1z);
        const a0 = Math.atan2(t1z - oz, t1x - ox), ma = Math.max(2, Math.round(b[2] * phi));
        for (let k = 1; k <= ma; k++) {
          const an = a0 + sgn * phi * k / ma;
          add(ox + b[2] * Math.cos(an), oz + b[2] * Math.sin(an));
          if (k === Math.round(ma / 2)) vAt[i] = px.length - 1;
        }
        cx = b[0] + u2x * t; cz = b[1] + u2z * t;
      }
      const dS = [0];
      for (let i = 1; i < px.length; i++) dS[i] = dS[i - 1] + Math.hypot(px[i] - px[i - 1], pz[i] - pz[i - 1]);
      const TL = dS[dS.length - 1], n = Math.round(TL / TRAIL.ds) + 1, ds = TL / (n - 1);
      const X = new Float32Array(n), Z = new Float32Array(n), E = new Float32Array(n), PSI = new Float32Array(n);
      const HALF = new Float32Array(n), KIND = new Uint8Array(n), nu = TU.length, TH = new Float32Array(n * nu);
      for (let i = 0, j = 0; i < n; i++) {
        const st = Math.min(TL, i * ds);
        while (j < dS.length - 2 && dS[j + 1] < st) j++;
        const t = (st - dS[j]) / Math.max(1e-6, dS[j + 1] - dS[j]);
        X[i] = lerp(px[j], px[j + 1], t); Z[i] = lerp(pz[j], pz[j + 1], t);
      }
      for (let i = 0; i < n; i++) { const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1); PSI[i] = Math.atan2(X[b] - X[a], Z[b] - Z[a]); }
      const sV = vAt.map((k) => dS[k]);                       // how far along each corner is
      // heights: the land's own every 25 m, the written heights where they are given
      const ks = [], ke = [], hV = [];
      const natural = (st) => { const i = Math.min(n - 1, Math.round(st / ds)); return landAt(X[i], Z[i]); };
      const eased = (st) => V.some((v, k) => v[9] && Math.abs(st - sV[k]) < v[9]);
      for (let i = 0; i < nv; i++) {
        const h = V[i][3];
        hV[i] = h === 'same' ? hV[i - 1] : h === null ? natural(sV[i]) : h;
        if (!V[i][9]) { ks.push(sV[i]); ke.push(hV[i]); }
        if (i < nv - 1 && V[i + 1][3] !== 'same' && (h === null || V[i + 1][3] === null)) {
          for (let st = sV[i] + 25; st < sV[i + 1] - 12; st += 25) if (!eased(st)) { ks.push(st); ke.push(natural(st)); }
        }
      }
      const raw = new Float32Array(n);
      for (let i = 0, k = 0; i < n; i++) {
        const st = i * ds;
        while (k < ks.length - 2 && ks[k + 1] < st) k++;
        raw[i] = lerp(ke[k], ke[k + 1], clamp((st - ks[k]) / (ks[k + 1] - ks[k]), 0, 1));
      }
      const box = (src, half) => {
        const out = new Float32Array(n);
        for (let i = 0; i < n; i++) {
          let sum = 0;
          for (let d = -half; d <= half; d++) sum += src[clamp(i + d, 0, n - 1)];
          out[i] = sum / (2 * half + 1);
        }
        return out;
      };
      E.set(box(box(raw, 9), 9));
      const sFord = sV[FORD.at], bed = WATER - FORD.depth;     // the ford: the track dips under the water
      for (let i = 0; i < n; i++) {
        const w = 1 - smooth(FORD.half, FORD.half + FORD.ramp, Math.abs(i * ds - sFord));
        if (w > 0) E[i] = lerp(E[i], Math.min(E[i], bed), w);
      }
      // the stretch each point belongs to, and how far into it
      const relief = (kind, size, st, ql) => {
        switch (kind) {
          case 'ruts': {                                       // two wheel tracks worn in, wandering a little
            const c = 0.15 * Math.sin(st / 23), a = Math.abs(ql - c) - 0.745;
            return -size * Math.exp(-a * a / 0.11) * (0.75 + 0.25 * Math.sin(st / 6.1 + 1.3 * Math.sign(ql - c))) + 0.3 * size * vnoise(st / 3.1, ql / 2.2);
          }
          case 'whoops': return size * Math.sin(st * 2 * Math.PI / 5.2) + 0.4 * size * vnoise(st / 2.3, ql / 1.7);
          case 'twist': return size * Math.sin(st * Math.PI / 2.36) * Math.tanh(ql / 0.55);   // one side up as the other goes down, a wheelbase apart
          case 'steps': { const p = (((st + 0.35 * ql) % 7) + 7) % 7; return size * (smooth(0, 1.1, p) - p / 7) + 0.25 * size * vnoise(st / 1.9, ql / 1.4); }
          case 'rough': return size * (vnoise(st / 2.4, ql / 1.8) + 0.5 * vnoise(st / 0.9 + 7, ql / 0.9));
          default: return 0;
        }
      };
      const qAt = (u, half) => (Math.abs(u) <= 1 ? u * half : Math.sign(u) * (half + (Math.abs(u) - 1) * TRAIL.verge));
      for (let i = 0, k = 0; i < n; i++) {
        const st = i * ds;
        while (k < nv - 2 && sV[k + 1] <= st) k++;
        const v = V[k], into = st - sV[k], left = sV[k + 1] - st;
        const prev = V[Math.max(0, k - 1)], next = V[Math.min(nv - 2, k + 1)];
        // widths ease from one stretch to the next; relief fades out at both ends of its stretch
        HALF[i] = into < 8 ? lerp((prev[8] + v[8]) / 2, v[8], into / 8) : left < 8 ? lerp((next[8] + v[8]) / 2, v[8], left / 8) : v[8];
        KIND[i] = Math.abs(st - sFord) < FORD.half + FORD.ramp ? SURF.GRAVEL : SURF[v[4].toUpperCase()];   // the ford has a stony bed
        const fade = smooth(0, 6, into) * smooth(0, 6, left), half = HALF[i];
        for (let j = 0; j < nu; j++) {
          const u = TU[j], ql = qAt(u, half), au = Math.abs(u);
          let y = E[i];
          if (au <= 1) { const edge = 1 - smooth(half - 0.7, half, Math.abs(ql)); y += fade * edge * (relief(v[5], v[6], st, ql) - v[7] * ql); }
          else y -= TRAIL.lip * smooth(1, 2, au);
          y -= TRAIL.lip * (1 - smooth(0, 5, TL - st));          // the far end eases down to the land
          TH[i * nu + j] = y;
        }
      }
      // look-up: the nearest point of the trail
      const HC = 16, bx0 = Math.min.apply(null, px) - 40, bz0 = Math.min.apply(null, pz) - 40;
      const bw = Math.ceil((Math.max.apply(null, px) + 40 - bx0) / HC), bh = Math.ceil((Math.max.apply(null, pz) + 40 - bz0) / HC);
      const count = new Int32Array(bw * bh + 1), cellOf = new Int32Array(n);
      for (let i = 0; i < n; i++) { const c = Math.floor((Z[i] - bz0) / HC) * bw + Math.floor((X[i] - bx0) / HC); cellOf[i] = c; count[c + 1]++; }
      for (let c = 0; c < bw * bh; c++) count[c + 1] += count[c];
      const items = new Int32Array(n), fill = count.slice(0, bw * bh);
      for (let i = 0; i < n; i++) items[fill[cellOf[i]]++] = i;
      /** Fills out {d, i, t, s, lat (metres left of the trail's direction), psi, E, half}; d is Infinity when
       *  nothing is within maxR or the point is past either end (unless ends is set: the land is cut for
       *  the trail a little way past its ends too). */
      function near(x, z, maxR, out, ends) {
        out.d = Infinity;
        const gx = Math.floor((x - bx0) / HC), gz = Math.floor((z - bz0) / HC), R = Math.ceil(maxR / HC);
        if (gx < -R || gz < -R || gx >= bw + R || gz >= bh + R) return out;
        let best = maxR * maxR * 1.3, bi = -1;
        for (let cz2 = Math.max(0, gz - R); cz2 <= Math.min(bh - 1, gz + R); cz2++) {
          for (let cx2 = Math.max(0, gx - R); cx2 <= Math.min(bw - 1, gx + R); cx2++) {
            const c = cz2 * bw + cx2;
            for (let k = count[c]; k < count[c + 1]; k++) {
              const i = items[k], ex = X[i] - x, ez = Z[i] - z, d2 = ex * ex + ez * ez;
              if (d2 < best) { best = d2; bi = i; }
            }
          }
        }
        if (bi < 0) return out;
        let bd = Infinity;
        for (let side = 0; side < 2; side++) {
          const a = side === 0 ? bi - 1 : bi, b = a + 1;
          if (a < 0 || b > n - 1) continue;
          const sx = X[b] - X[a], sz = Z[b] - Z[a], tt = ((x - X[a]) * sx + (z - Z[a]) * sz) / (sx * sx + sz * sz);
          if (!ends && ((a === 0 && tt < 0) || (b === n - 1 && tt > 1))) continue;   // past an end of the trail
          const t = clamp(tt, 0, 1), qx = X[a] + sx * t, qz = Z[a] + sz * t, d = Math.hypot(x - qx, z - qz);
          if (d < bd) { bd = d; out.i = a; out.t = t; out.d = d; out.lat = ((x - qx) * sz - (z - qz) * sx) / Math.hypot(sx, sz); out.psi = Math.atan2(sx, sz); }
        }
        if (bd > maxR) { out.d = Infinity; return out; }
        const a = out.i;
        out.s = (a + out.t) * ds; out.E = lerp(E[a], E[a + 1], out.t); out.half = lerp(HALF[a], HALF[a + 1], out.t);
        return out;
      }
      /** Height of the trail's own ground at a point found by near(), anywhere across the track and its verges. */
      function height(o) {
        const al = Math.abs(o.lat), u = al <= o.half ? o.lat / o.half : Math.sign(o.lat) * Math.min(2, 1 + (al - o.half) / TRAIL.verge);
        const f = Math.abs(u) <= 1 ? 6 + u * 4 : 6 + Math.sign(u) * (4 + (Math.abs(u) - 1) * 2);
        const j = Math.min(nu - 2, Math.floor(f)), g = f - j, r0 = o.i * nu + j, r1 = r0 + nu;
        return lerp(lerp(TH[r0], TH[r0 + 1], g), lerp(TH[r1], TH[r1 + 1], g), o.t);
      }
      return { N: n, ds, L: TL, X, Z, E, PSI, HALF, KIND, H: TH, U: TU, nu, qAt, sV, near, height, verge: TRAIL.verge };
    })();

    const gw = Math.floor((B.x1 - B.x0) / B.cell) + 1, gh = Math.floor((B.z1 - B.z0) / B.cell) + 1;
    const H = new Float32Array(gw * gh), D = new Float32Array(gw * gh);
    const tq0 = {};
    for (let gz = 0; gz < gh; gz++) {
      for (let gx = 0; gx < gw; gx++) {
        const x = B.x0 + gx * B.cell, z = B.z0 + gz * B.cell;
        let y = landAt(x, z);
        D[gz * gw + gx] = landAt.d;
        // the land makes way for the trail: a shelf just under it, easing back to the hillside
        trail.near(x, z, TRAIL.blend, tq0, true);
        if (tq0.d < TRAIL.blend) y = lerp(tq0.E - TRAIL.drop, y, Math.max(smooth(TRAIL.flat, TRAIL.blend, tq0.d), 1 - smooth(0, 30, cityDist(x, z))));
        H[gz * gw + gx] = y;
      }
    }
    /** Height of the land mesh, on the same triangles the view draws (the diagonal flips cell by cell). */
    function heightAt(x, z) {
      const fx = clamp((x - B.x0) / B.cell, 0, gw - 1.0001), fz = clamp((z - B.z0) / B.cell, 0, gh - 1.0001);
      const ix = Math.floor(fx), iz = Math.floor(fz), u = fx - ix, v = fz - iz, k = iz * gw + ix;
      const a = H[k], b = H[k + 1], c = H[k + gw], dd = H[k + gw + 1];
      if ((ix + iz) & 1) return u > v ? a + (b - a) * u + (dd - b) * v : a + (dd - c) * u + (c - a) * v;
      return u + v < 1 ? a + (b - a) * u + (c - a) * v : dd + (c - dd) * (1 - u) + (b - dd) * (1 - v);
    }
    /** What open land is made of at a height: mud at the water's edge, sand round the lake and the sea, else grass. */
    function landKind(x, z, y) {
      if (y < SHORE) return SURF.MUD;
      if (y < WATER + 2.4 && (z > 1900 || lakeDist(x, z) < LAKE.r + 190 || panDist(x, z) < 1.2)) return SURF.SAND;
      return SURF.GRASS;
    }
    /** What the tyres stand on. Returns the height and leaves ground.surface (a SURF number: see KINDS)
     *  and ground.depth (metres of water over the ground). */
    const gq = {}, tq = {};
    function ground(x, z) {
      ground.depth = 0;
      nearest(x, z, 16, gq);
      if (gq.d <= gq.hw) { ground.surface = SURF.ROAD; return gq.E; }
      if (x > slab.x0 && x < slab.x1 && z > slab.z0 && z < slab.z1) { ground.surface = SURF.STREET; return 0; }
      let y = heightAt(x, z);
      trail.near(x, z, 12, tq);
      if (tq.d < Infinity) {
        const out = Math.abs(tq.lat) - tq.half - TRAIL.verge;                 // metres past the verge's outer edge
        if (out < 1.5) {
          const ty = trail.height(tq);
          y = out <= 0 ? ty : lerp(ty, y, out / 1.5);
          if (Math.abs(tq.lat) <= tq.half + 0.4) { ground.surface = trail.KIND[tq.i]; ground.depth = Math.max(0, WATER - y); return y; }
        }
      }
      if (gq.d < gq.hw + ROAD.skirt) { const f = (gq.d - gq.hw) / ROAD.skirt; ground.surface = SURF.GRAVEL; return gq.E * (1 - f) + y * f; }
      const dc = cityDist(x, z);
      if (dc < 2) y *= dc / 2;
      ground.surface = landKind(x, z, y); ground.depth = Math.max(0, WATER - y);
      return y;
    }

    return {
      B, WATER, ROAD, CITY, N, ds, L, X, Z, E, HW, PSI, K, gw, gh, H, D,
      nearest, posAt, heightAt, ground, blockAt, cityDist, landKind, SURF, KINDS, trail, LAKE,
      city: { slab, blocks, buildings },
      closingGrade: closing, summit: Math.max.apply(null, ke),
      marks: { highway: 140, ramp: station(2, 0), pass: station(6, 0) + 20, highwayEnd: station(0, 1) },
      places: {
        highway: { s: 140 },
        pass: { s: station(2, 0) - 120 },
        city: { x: C.x0 + 5 * C.pitch + 4.5, z: 1776, psi: Math.PI },
        trail: { x: TVERT[0][0] + 14, z: TVERT[0][1], psi: Math.PI / 2 },          // on the gravel, facing east
        sand: { x: PAN.x, z: PAN.z - 40, psi: Math.PI / 2 },
      },
    };
  }

  const api = { build, fbm, mulberry, clamp, lerp, smooth, SURF, KINDS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Track = api;
})(typeof window !== 'undefined' ? window : globalThis);

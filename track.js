/* The road and the land for the drive view. Pure data and look-ups, no three.js, so it also runs in Node.
 *
 * One 15 km loop: a flat 4.5 km highway straight, a 1.7 km ramp at a steady 7 %, three switchback legs
 * at 7 to 9 % to a pass about 325 m up, then a long 7 to 9 % descent. A city grid sits north of the
 * highway. x is east, z is south, y is up, metres. The road is straights joined by round corners, so
 * the highway is exactly straight and each hairpin has the radius written here.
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
    const gw = Math.floor((B.x1 - B.x0) / B.cell) + 1, gh = Math.floor((B.z1 - B.z0) / B.cell) + 1;
    const H = new Float32Array(gw * gh), D = new Float32Array(gw * gh);
    const q = {};
    for (let gz = 0; gz < gh; gz++) {
      for (let gx = 0; gx < gw; gx++) {
        const x = B.x0 + gx * B.cell, z = B.z0 + gz * B.cell;
        nearest(x, z, ROAD.blend, q);
        // past the blend distance only a rough distance to the road is needed (how fast the mountains rise)
        let d = q.d < Infinity ? q.d : Math.max(ROAD.blend, sampleCoarse(coarseD, x, z));
        let e = q.d < Infinity ? q.E : 0;
        const dc = cityDist(x, z);
        if (dc < d) { d = dc; e = 0; }
        const w = smooth(ROAD.flat, ROAD.blend, d);
        const far = d;
        const land = blendHeight(x, z) + hills(x, z, far);
        H[gz * gw + gx] = Math.max(-9, (e - 0.35) * (1 - w) + land * w);
        D[gz * gw + gx] = far;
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
    /** What the tyres stand on. Returns y and leaves ground.surface: 0 road, 1 city streets, 2 off road. */
    const gq = {};
    function ground(x, z) {
      nearest(x, z, 16, gq);
      if (gq.d <= gq.hw) { ground.surface = 0; return gq.E; }
      if (x > slab.x0 && x < slab.x1 && z > slab.z0 && z < slab.z1) { ground.surface = 1; return 0; }
      ground.surface = 2;
      const y = heightAt(x, z);
      if (gq.d < gq.hw + ROAD.skirt) { const f = (gq.d - gq.hw) / ROAD.skirt; return gq.E * (1 - f) + y * f; }
      const dc = cityDist(x, z);
      return dc < 2 ? y * (dc / 2) : y;
    }

    return {
      B, WATER, ROAD, CITY, N, ds, L, X, Z, E, HW, PSI, K, gw, gh, H, D,
      nearest, posAt, heightAt, ground, blockAt, cityDist,
      city: { slab, blocks, buildings },
      closingGrade: closing, summit: Math.max.apply(null, ke),
      marks: { highway: 140, ramp: station(2, 0), pass: station(6, 0) + 20, highwayEnd: station(0, 1) },
      places: {
        highway: { s: 140 },
        pass: { s: station(2, 0) - 120 },
        city: { x: C.x0 + 5 * C.pitch + 4.5, z: 1776, psi: Math.PI },
      },
    };
  }

  const api = { build, fbm, mulberry, clamp, lerp, smooth };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Track = api;
})(typeof window !== 'undefined' ? window : globalThis);

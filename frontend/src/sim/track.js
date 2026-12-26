import { fbm, noise2, smooth, clamp, lerp, rng } from './rng.js';

export const SIZE = 1200, GRID = 401, CELL = SIZE / (GRID - 1), HALF = SIZE / 2;
const STEP = 2;

function curve(p, per = 40) {
  const out = [], n = p.length;
  for (let i = 0; i < n; i++) {
    const a = p[(i + n - 1) % n], b = p[i], c = p[(i + 1) % n], d = p[(i + 2) % n];
    for (let k = 0; k < per; k++) {
      const t = k / per, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map((q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t2 + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t3)));
    }
  }
  return out;
}
function blur(a, w, times = 2) {
  const n = a.length;
  for (let t = 0; t < times; t++) {
    const src = a.slice(); let s = 0;
    for (let i = -w; i <= w; i++) s += src[(i + n) % n];
    for (let i = 0; i < n; i++) { a[i] = s / (2 * w + 1); s += src[(i + w + 1) % n] - src[(i - w + n) % n]; }
  }
  return a;
}

/** Builds the whole drivable world for a stage. Pure and deterministic, so every client gets the same one. */
export function buildWorld(id, map) {
  const raw = curve(map.pts), m = raw.length;
  const cum = [0];
  for (let i = 0; i < m; i++) { const a = raw[i], b = raw[(i + 1) % m]; cum.push(cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
  const n = Math.round(cum[m] / STEP), ds = cum[m] / n, length = cum[m];
  const x = new Float32Array(n), z = new Float32Array(n), y = new Float32Array(n), tx = new Float32Array(n), tz = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++) {
    const s = i * ds; while (cum[j + 1] < s) j++;
    const t = (s - cum[j]) / (cum[j + 1] - cum[j]), a = raw[j], b = raw[(j + 1) % m];
    x[i] = lerp(a[0], b[0], t); z[i] = lerp(a[1], b[1], t);
  }
  for (let i = 0; i < n; i++) {
    const a = (i + n - 1) % n, b = (i + 1) % n, dx = x[b] - x[a], dz = z[b] - z[a], l = Math.hypot(dx, dz);
    tx[i] = dx / l; tz[i] = dz / l;
  }
  const k = new Float32Array(n); // signed curvature, + = left
  for (let i = 0; i < n; i++) { const a = (i + n - 1) % n, b = (i + 1) % n; k[i] = (tz[a] * tx[b] - tx[a] * tz[b]) / (2 * ds); }
  blur(k, 3);

  const { amp, scale, ridge } = map.hills;
  const wild = (px, pz) => {
    const u = px / scale, v = pz / scale;
    let h = fbm(u, v, map.seed, 4) - 0.5;
    if (ridge) h = lerp(h, 0.42 - Math.abs(fbm(u * 0.8 + 9, v * 0.8, map.seed + 5, 3) - 0.5) * 3, ridge);
    const e = Math.max(Math.abs(px), Math.abs(pz));
    h *= amp; if (map.lake !== undefined) h = Math.max(h, map.lake); // frozen water is dead flat
    return h + smooth(430, 600, e) * (28 + 46 * noise2(px / 90, pz / 90, map.seed + 3));
  };
  for (let i = 0; i < n; i++) y[i] = wild(x[i], z[i]);
  blur(y, 22, 3);
  const jumps = [];
  for (const [f, h] of map.jumps) {
    // slide each jump to the straightest approach and landing nearby
    let c = 0, bestK = Infinity;
    for (let o = -60; o <= 60; o += 4) {
      const at = (Math.round(f * n) + o + n) % n; let sum = 0;
      for (let q = -30; q <= 30; q++) sum += Math.abs(k[(at + q + n) % n]) ** 1.5;
      if (sum < bestK) { bestK = sum; c = at; }
    }
    jumps.push(c * ds);
    for (let q = -16; q <= 14; q++) { const d = q * ds; y[(c + q + n) % n] += h * (d < 0 ? smooth(-30, 0, d) ** 1.4 : 1 - smooth(0, 24, d)); }
  }

  // stamp the road into the height grid
  const H = new Float32Array(GRID * GRID), D = new Float32Array(GRID * GRID).fill(1e3), I = new Int16Array(GRID * GRID).fill(-1);
  const R = 46, rc = Math.ceil(R / CELL);
  for (let i = 0; i < n; i++) {
    const cx = Math.round((x[i] + HALF) / CELL), cz = Math.round((z[i] + HALF) / CELL);
    for (let gz = Math.max(0, cz - rc); gz <= Math.min(GRID - 1, cz + rc); gz++) for (let gx = Math.max(0, cx - rc); gx <= Math.min(GRID - 1, cx + rc); gx++) {
      const d = Math.hypot(gx * CELL - HALF - x[i], gz * CELL - HALF - z[i]), g = gz * GRID + gx;
      if (d < D[g]) { D[g] = d; I[g] = i; }
    }
  }
  const flat = map.half + 3.5;
  for (let gz = 0; gz < GRID; gz++) for (let gx = 0; gx < GRID; gx++) {
    const g = gz * GRID + gx, px = gx * CELL - HALF, pz = gz * CELL - HALF;
    const w = wild(px, pz);
    if (D[g] > R - 1) { H[g] = w; continue; }
    const i = I[g], j = (i + 1) % n, q = (i + n - 1) % n;
    const along = (px - x[i]) * tx[i] + (pz - z[i]) * tz[i];
    const ry = along > 0 ? lerp(y[i], y[j], Math.min(1, along / ds)) : lerp(y[i], y[q], Math.min(1, -along / ds));
    H[g] = lerp(ry, w + (noise2(px / 7, pz / 7, map.seed) - 0.5) * 0.9, smooth(flat, R - 4, D[g]));
  }
  let minRoad = Infinity; for (const v of y) minRoad = Math.min(minRoad, v);

  const height = (px, pz) => {
    const fx = clamp((px + HALF) / CELL, 0, GRID - 1.001), fz = clamp((pz + HALF) / CELL, 0, GRID - 1.001);
    const ix = fx | 0, iz = fz | 0, u = fx - ix, v = fz - iz, g = iz * GRID + ix;
    const a = H[g], b = H[g + 1], c = H[g + GRID], d = H[g + GRID + 1];
    return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
  };
  const world = { id, map, n, ds, length, x, y, z, tx, tz, k, H, D, I, height, water: map.water ? minRoad - 1.6 : -1e3, jumps };

  world.corners = findCorners(world);
  world.fence = [new Float32Array(n), new Float32Array(n)]; // offset from centre line, [left, right]; 0 = none
  if (map.fences) for (const c of world.corners) {
    const side = c.dir > 0 ? 1 : 0, len = Math.round((c.end - c.start) / ds) + 26;
    for (let q = -13; q < len - 13; q++) world.fence[side][(Math.round(c.start / ds) + q + n) % n] = map.half + 2.4;
  }
  world.props = scatter(world);
  return world;
}

function findCorners(w) {
  const { k, n, ds } = w, out = []; let cur = null;
  for (let i = 0; i < n; i++) {
    const v = k[i], on = Math.abs(v) > 1 / 95;
    if (on && cur && Math.sign(v) === cur.dir && i * ds - cur.end < 14) { cur.end = i * ds; cur.max = Math.max(cur.max, Math.abs(v)); }
    else if (on) { if (cur) out.push(cur); cur = { start: i * ds, end: i * ds, dir: Math.sign(v), max: Math.abs(v) }; }
  }
  if (cur) out.push(cur);
  return out.filter((c) => c.end - c.start > 12).map((c) => ({ ...c, grade: clamp(Math.round(1 / c.max / 13), 1, 6) })); // 1 = hairpin, 6 = flat out
}

const DENSITY = { dustbone: 520, greenmoor: 150, rainwood: 1500, pinefall: 1300, whitepass: 1000 };
function scatter(w) {
  const r = rng(w.map.seed * 991), P = { trees: [], rocks: [], signs: [], crowd: [], solid: new Map() }, half = w.map.half;
  const at = (px, pz) => { const g = Math.round((pz + HALF) / CELL) * GRID + Math.round((px + HALF) / CELL); return w.D[g]; };
  const solid = (px, pz, rad) => { const key = ((px + HALF) >> 4) * 1000 + ((pz + HALF) >> 4); (P.solid.get(key) || P.solid.set(key, []).get(key)).push([px, pz, rad]); };
  let tries = 0;
  while (P.trees.length < (w.map.density ?? DENSITY[w.id]) && tries++ < 20000) {
    // half hug the road so corridors feel dense, the rest fill the hills
    let px, pz;
    if (r() < 0.62) { const i = (r() * w.n) | 0, s = r() < 0.5 ? 1 : -1, d = s * (half + 4.2 + r() * r() * 40); px = w.x[i] + w.tz[i] * d; pz = w.z[i] - w.tx[i] * d; }
    else { px = (r() - 0.5) * 1080; pz = (r() - 0.5) * 1080; }
    if (Math.abs(px) > 570 || Math.abs(pz) > 570 || at(px, pz) < half + 3.6) continue;
    if (fbm(px / 60, pz / 60, w.map.seed + 40, 2) < 0.42 && r() < 0.8) continue;
    const py = w.height(px, pz); if (py < w.water + 0.3 || (w.map.lake !== undefined && py < w.map.lake + 0.5)) continue;
    const s = 0.75 + r() * 0.6; P.trees.push([px, py - 0.15, pz, s, r() * 6.283, (r() * 4) | 0]); solid(px, pz, 0.32 * s + 0.12);
  }
  for (let q = 0; q < 260; q++) {
    const px = (r() - 0.5) * 1000, pz = (r() - 0.5) * 1000; if (at(px, pz) < half + 4) continue;
    const s = 0.3 + r() ** 3 * 2.2; P.rocks.push([px, w.height(px, pz) - s * 0.25, pz, s, r() * 6.283, r()]); if (s > 0.6) solid(px, pz, s * 0.8);
  }
  for (const c of w.corners) if (c.grade <= 4) for (let q = 0; q < (c.grade <= 2 ? 3 : 2); q++) {
    const i = Math.round((c.start + 4 + q * 11) / w.ds) % w.n, d = -c.dir * (half + 3.4);
    const px = w.x[i] + w.tz[i] * d, pz = w.z[i] - w.tx[i] * d;
    if (at(px, pz) < half + 1.5) continue;
    P.signs.push([px, w.height(px, pz), pz, Math.atan2(-w.tx[i], -w.tz[i]), c.dir]);
  }
  const spots = w.id === 'whitepass' || w.map.crowd ? [0, ...w.corners.filter((c) => c.grade <= 3).map((c) => c.start)] : [0];
  for (const s of spots) for (let q = 0; q < (s ? 16 : 26); q++) {
    const i = Math.round((s + r() * 30) / w.ds) % w.n, side = s ? 1 : r() < 0.5 ? 1 : -1, d = side * (half + 4.6 + r() * 2.6);
    const px = w.x[i] + w.tz[i] * d, pz = w.z[i] - w.tx[i] * d; if (at(px, pz) < half + 3.8) continue;
    P.crowd.push([px, w.height(px, pz), pz, Math.atan2(w.x[i] - px, w.z[i] - pz), r()]);
  }
  return P;
}

/** Nearest centre-line sample. Pass a hint to search only nearby, which also stops corner cutting from counting. */
export function locate(w, px, pz, hint = -1, span = 24) {
  let best = 0, bd = Infinity;
  const lo = hint < 0 ? 0 : hint - span, hi = hint < 0 ? w.n : hint + span + 1;
  for (let q = lo; q < hi; q++) { const i = (q + w.n) % w.n, d = (w.x[i] - px) ** 2 + (w.z[i] - pz) ** 2; if (d < bd) { bd = d; best = i; } }
  const dx = px - w.x[best], dz = pz - w.z[best];
  return { i: best, lat: dx * w.tz[best] - dz * w.tx[best], along: clamp(dx * w.tx[best] + dz * w.tz[best], -w.ds, w.ds), dist: Math.sqrt(bd) };
}
/** Pose on the road. s in metres from the start line, lat + = left. */
export function poseAt(w, s, lat = 0) {
  const i = ((Math.round(s / w.ds) % w.n) + w.n) % w.n, px = w.x[i] + w.tz[i] * lat, pz = w.z[i] - w.tx[i] * lat;
  return { x: px, y: w.height(px, pz), z: pz, yaw: Math.atan2(w.tx[i], w.tz[i]) };
}
export const gridPose = (w, slot) => poseAt(w, -8 - Math.floor(slot / 2) * 8 - (slot % 2) * 4, slot % 2 ? -2.3 : 2.3);

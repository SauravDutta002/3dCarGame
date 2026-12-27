import { wrapAngle } from './rng.js';
// A lap is stored as whole numbers, five per sample, ten samples a second: x, y, z (5 cm), yaw (mrad), metres into the lap.
const N = 5, STEP = 100, MAX = 4000;
export class Recorder {
  constructor() { this.d = []; }
  add(ms, c, along) { const k = Math.floor(ms / STEP); while (this.d.length / N <= k && this.d.length < MAX * N) this.d.push(Math.round(c.x * 20), Math.round(c.y * 20), Math.round(c.z * 20), Math.round(c.yaw * 1000), Math.round(along)); }
}
const okay = (d) => Array.isArray(d) && d.length >= N * 2 && d.length % N === 0 && d.every(Number.isFinite);
export class Ghost {
  constructor(d) { if (!okay(d)) throw new Error('bad ghost'); this.d = d; this.n = d.length / N; this.at = 0; }
  pose(ms) {
    const f = Math.max(0, Math.min(this.n - 1.001, ms / STEP)), i = Math.floor(f), k = f - i, a = i * N, b = a + N, d = this.d, L = (j) => (d[a + j] + (d[b + j] - d[a + j]) * k) / 20;
    if (Math.hypot(d[b] - d[a], d[b + 2] - d[a + 2]) > 400) return { x: d[a] / 20, y: d[a + 1] / 20, z: d[a + 2] / 20, yaw: d[a + 3] / 1000, vf: 0 }; // put back on the road mid-lap
    return { x: L(0), y: L(1), z: L(2), yaw: d[a + 3] / 1000 + wrapAngle((d[b + 3] - d[a + 3]) / 1000) * k, vf: Math.hypot(d[b] - d[a], d[b + 2] - d[a + 2]) / 20 / (STEP / 1000) };
  }
  /** How long the ghost took to get this far, in ms. */
  timeAt(along) {
    let lo = 0, hi = this.n - 1; const p = (i) => this.d[i * N + 4]; while (lo < hi) { const m = (lo + hi) >> 1; if (p(m) < along) lo = m + 1; else hi = m; }
    if (!lo) return 0; const a = p(lo - 1), b = p(lo); return (lo - 1 + (b > a ? Math.min(1, (along - a) / (b - a)) : 0)) * STEP;
  }
}

import { clamp, wrapAngle } from './rng.js';
import { LATERAL, turnLimit } from './physics.js';

/** Follows the centre line with a personal line offset. skill ~0.8 (easy) to 1 (quick). */
export function botInput(c, w, skill = 0.9, line = 0) {
  const v = Math.max(4, Math.hypot(c.vx, c.vz)), ahead = 7 + v * 0.42, j = (c.idx + Math.round(ahead / w.ds)) % w.n;
  const cut = clamp(w.k[j] * 60, -1, 1) * w.map.half * 0.42 + line * 0.6;
  const txx = w.x[j] + w.tz[j] * cut - c.x, tzz = w.z[j] - w.tx[j] * cut - c.z;
  const err = wrapAngle(Math.atan2(txx, tzz) - c.yaw);
  const grip = LATERAL * w.map.surface.road * c.spec.grip * 0.86 * skill * skill;
  let limit = 99;
  for (let d = 0; d < 90; d += 6) {
    const kk = Math.abs(w.k[(c.idx + Math.round(d / w.ds)) % w.n]);
    limit = Math.min(limit, Math.sqrt(grip / Math.max(kk, 0.002) + 2 * 8 * w.map.surface.road * d));
  }
  const over = v - limit;
  c.stuck = Math.abs(c.vf) < 1.2 ? (c.stuck || 0) + 1 : c.stuck > 0 ? c.stuck - 1 : 0;
  // pure pursuit: ask for exactly the yaw rate that arcs through the aim point
  const yaw = (2 * v * Math.sin(err)) / Math.max(4, Math.hypot(txx, tzz)) + err * 0.6;
  return { boost: c.boost > 0.6 || (c.boosting && over < -4) ? over < -6 && Math.abs(err) < 0.08 : false, steer: clamp(yaw / Math.max(0.15, turnLimit(c, w)), -1, 1), throttle: over < 0 ? clamp(-over * 0.6, 0.15, 1) * (0.86 + 0.14 * skill) : 0, brake: over > 1 ? clamp(over * 0.25, 0, 1) : 0, hand: false };
}

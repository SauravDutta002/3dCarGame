import { clamp, wrapAngle } from './rng.js';
import { locate, HALF } from './track.js';

const G = 14.5;
export const LATERAL = 22.5; // m/s² of cornering on a perfect surface

/** Fastest yaw rate the front tyres can ask for. Steering input scales this directly, so half lock means half the turn at any speed. */
export function turnLimit(c, w, brake = 0, throttle = 1) {
  const S = c.spec, speed = Math.abs(c.vf), grip = gripOf(c, w), kin = (speed * Math.tan(0.8 / (1 + speed * 0.014))) / S.wb;
  const load = 1.14 + (speed > 7 ? 0.26 * brake + 0.1 * (1 - throttle) : 0); // weight moves forward off the gas and on the brakes, so the nose bites
  const cap = (load * LATERAL * grip * (0.55 + 0.45 * S.turn)) / Math.max(speed, 4);
  return (kin * cap) / Math.cbrt(kin ** 3 + cap ** 3 + 1e-6); // smooth minimum of geometry and grip
}
const gripOf = (c, w) => { const s = w.map.surface; return (c.off ? s.off * Math.min(1.25, c.spec.off) : s.road) * c.spec.grip; };
/** Gear and revs for sound and the dashboard. */
export function gearing(vf, top) { const r = Math.min(1.05, Math.abs(vf) / top) * 5, g = Math.min(4, Math.floor(r)); return { gear: vf < -0.5 ? 'R' : g + 1, rpm: 0.3 + (g ? 0.27 : 0) + (r - g) * (g ? 0.43 : 0.7) }; }
export function createCar(spec, pose) {
  return { spec, ...pose, vx: 0, vy: 0, vz: 0, yawRate: 0, pitch: 0, roll: 0, steer: 0, vf: 0, vl: 0, ground: true, air: 0, idx: -1, prog: 0, lat: 0, dist: 0, slip: 0, hit: 0, land: 0, off: false, thr: 0, brk: 0, hand: 0, wet: false, boost: 0.35, boosting: false, draft: 0, dmg: [0, 0, 0, 0] }; // dmg: front, rear, left, right, each 0..1
}
export function placeCar(c, w, pose, prog) {
  Object.assign(c, pose, { vx: 0, vy: 0, vz: 0, yawRate: 0, pitch: 0, roll: 0, steer: 0, vf: 0, vl: 0, ground: true, air: 0 });
  const l = locate(w, c.x, c.z); c.idx = l.i; c.lat = l.lat; c.dist = l.dist;
  if (prog !== undefined) c.prog = prog; else c.prog = l.i * w.ds;
  return c;
}

/** How a car rests on the ground at a spot. Everyone has the same terrain, so this also places cars seen over the network. */
export function restPose(w, x, z, yaw, S) {
  const fx = Math.sin(yaw), fz = Math.cos(yaw), a = S.wb / 2, b = S.track, hF = w.height(x + fx * a, z + fz * a), hR = w.height(x - fx * a, z - fz * a), hL = w.height(x + fz * b, z - fx * b), hD = w.height(x - fz * b, z + fx * b);
  return { y: Math.max((hF + hR) / 2, w.height(x, z) - 0.12), pitch: Math.atan2(hF - hR, 2 * a), roll: Math.atan2(hL - hD, 2 * b) };
}
/** Marks the panel that took a knock. (nx, nz) points from the obstacle to the car, v is the closing speed in m/s. */
export function hurt(c, nx, nz, v) {
  if (!c.dmg || v < 2.5) return; const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), f = -(nx * fx + nz * fz), l = -(nx * fz - nz * fx), k = Math.min(0.55, (v - 2) * 0.045) / Math.sqrt(c.spec.mass);
  for (const [i, d] of [f, -f, l, -l].entries()) if (d > 0.35) c.dmg[i] = Math.min(1, c.dmg[i] + k * d);
}

/** One fixed step. input: { throttle 0..1, brake 0..1, steer -1..1 (+ = left), hand bool } */
export function stepCar(c, input, dt, w, others) {
  const S = c.spec, surf = w.map.surface;
  c.hit = 0; c.land = 0;
  // keys are on or off, so ease the wheel in, but let it snap back to centre and through a countersteer
  const easing = input.steer * c.steer < 0 || Math.abs(input.steer) < Math.abs(c.steer) ? 14 : 10 - 3 * clamp(Math.abs(c.vf) / 45, 0, 1);
  c.steer += clamp(input.steer - c.steer, -dt * easing, dt * easing);
  c.boosting = !!input.boost && c.boost > 0 && c.vf > 3; if (c.boosting) c.boost = Math.max(0, c.boost - dt * (S.jets ? 0.42 : 0.36));
  c.draft = slipstream(c, others);
  c.thr = input.throttle; c.brk = input.brake; c.hand = input.hand ? 1 : 0;

  c.off = Math.abs(c.lat) > w.map.half + 0.6 || c.dist > w.map.half + 3;
  const offAbility = c.off ? Math.min(1.25, S.off) : 1;
  const grip = gripOf(c, w);
  const top = S.top * (c.off ? 1 - surf.offDrag / offAbility ** 1.5 : 1) * (c.wet ? 0.35 : 1) * (1 + 0.05 * c.draft + (c.boosting ? (S.jets ? 0.24 : 0.16) : 0)) * (1 - 0.07 * c.dmg[0] - 0.03 * Math.max(c.dmg[1], c.dmg[2], c.dmg[3])); // a bent car is a little slower, never undriveable
  let fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
  let vf = c.vx * fx + c.vz * fz, vl = c.vx * fz - c.vz * fx; // left = (fz, -fx)

  if (c.ground || c.air < 0.1) {
    const e = 1.2, slopeF = (w.height(c.x + fx * e, c.z + fz * e) - w.height(c.x - fx * e, c.z - fz * e)) / (2 * e);
    const traction = Math.min(1, 0.35 + grip * 0.75);
    if (input.throttle > 0) { if (vf < top) vf += input.throttle * S.accel * traction * (1 - Math.max(0, vf / top) ** 2) * dt; }
    if (c.boosting) vf += vf < top ? (S.jets ? 12 : 8.5) * dt : 0; else if (c.draft && input.throttle && vf < top) vf += 1.6 * c.draft * dt;
    if (vf > top) vf -= (vf - top) * 1.6 * dt; // bleeding speed off-road rather than hitting a wall
    if (input.brake > 0) { if (vf > 0.6) vf = Math.max(0, vf - input.brake * 22 * grip * dt); else if (!input.throttle) vf = Math.max(-9, vf - input.brake * 7 * dt); }
    if (input.hand) vf -= Math.sign(vf) * Math.min(Math.abs(vf), 5.5 * grip * dt);
    const coast = input.throttle ? 0.25 : 1.6; vf -= Math.sign(vf) * Math.min(Math.abs(vf), coast * dt);
    if (Math.abs(vf) > 1 || Math.abs(slopeF) > 0.12) vf -= clamp(slopeF, -0.5, 0.5) * 7 * dt;

    if (Math.abs(vf) < 0.8 && !input.throttle && input.hand) vf = 0; // parked

    const speed = Math.abs(vf), maxLat = LATERAL * grip;
    const sliding = input.throttle * clamp((Math.abs(Math.atan2(vl, Math.max(speed, 1))) - 0.1) * 5, 0, 1) * Math.min(1.2, 0.6 + 0.55 * S.tail);
    let want = Math.sign(vf) * c.steer * turnLimit(c, w, input.brake, input.throttle) * (input.hand ? 1.55 : 1 + 0.45 * sliding);
    if (input.hand && speed > 6) want += c.steer * 0.9 * S.tail;
    c.slip = Math.atan2(vl, Math.max(speed, 1));
    if (vf > 4) want += c.slip * (input.hand ? 0.7 : 1.7 * (1 - 0.7 * Math.min(1, sliding))); // self-aligning
    c.yawRate += (want - c.yawRate) * Math.min(1, dt * (input.hand ? 7.5 : 15) * (0.5 + 0.5 * S.turn));

    const power = 1 - 0.56 * sliding; // throttle holds a slide
    const bite = maxLat * (input.hand ? 0.42 / S.tail : power), dv = clamp(-vl, -bite * dt, bite * dt);
    if (Math.abs(c.slip) > 0.2 && vf > 7) c.boost = Math.min(1, c.boost + Math.min(0.7, Math.abs(c.slip)) * vf * 0.018 * dt); // drifting fills the boost
    vl += dv; if (vf > 8) vf += Math.abs(dv) * 0.2 * Math.min(1, Math.abs(c.slip) * 2);
  } else {
    c.yawRate *= 1 - dt * 0.6; c.slip = 0; if (S.jets && c.boosting && vf < top) vf += 9 * dt; // jets push in mid-air too
  }
  c.yaw = wrapAngle(c.yaw + c.yawRate * dt);
  // velocity stays put in the world while the nose turns: that difference is the slide
  c.vx = fx * vf + fz * vl; c.vz = fz * vf - fx * vl;
  c.x += c.vx * dt; c.z += c.vz * dt;

  collide(c, w, others, dt);
  const lim = HALF - 22;
  if (Math.abs(c.x) > lim) { c.x = clamp(c.x, -lim, lim); c.vx *= -0.3; }
  if (Math.abs(c.z) > lim) { c.z = clamp(c.z, -lim, lim); c.vz *= -0.3; }

  // vertical: ride the ground, or leave it over a crest
  fx = Math.sin(c.yaw); fz = Math.cos(c.yaw);
  const rest = restPose(w, c.x, c.z, c.yaw, S), gy = rest.y;
  const climb = c.gy === undefined || Math.abs(gy - c.gy) > 2 ? 0 : (gy - c.gy) / dt; c.gy = gy;
  c.vy -= G * dt; c.y += c.vy * dt;
  const stick = c.ground && c.y - gy < 0.06 && c.vy - climb < 0.4;
  if (c.y <= gy || stick) {
    if (!c.ground && c.air > 0.18) { c.land = clamp(-(c.vy - climb), 0, 12); }
    // vertical speed lags the road slightly, so a sharp enough crest throws the car
    c.vy = c.ground && c.vy > climb ? c.vy + (climb - c.vy) * Math.min(1, dt * 10) : clamp(climb, -14, 14);
    c.y = gy; c.ground = true; c.air = 0;
    const kk = Math.min(1, dt * 12);
    c.pitch += (rest.pitch - c.pitch) * kk; c.roll += (rest.roll - c.roll) * kk;
  } else {
    c.ground = false; c.air += dt; if (c.air > 0.2) c.boost = Math.min(1, c.boost + 0.22 * dt);
    const sp = Math.hypot(c.vx, c.vz); if (sp > 4) c.pitch += (Math.atan2(c.vy, sp) * 0.7 - c.pitch) * Math.min(1, dt * 1.6);
    c.roll *= 1 - dt * 0.8;
  }
  if (c.draft > 0.3) c.boost = Math.min(1, c.boost + c.draft * 0.09 * dt);
  c.wet = c.y < w.water - 0.35;
  c.vf = c.vx * fx + c.vz * fz; c.vl = c.vx * fz - c.vz * fx;

  // progress only follows the road locally, so cutting across the map earns nothing
  let l = locate(w, c.x, c.z, c.idx, 24);
  if (c.free && l.dist > 45) { l = locate(w, c.x, c.z); if (l.dist < 30) { c.idx = l.i; c.prog = l.i * w.ds; } } // cruising: rejoin the road anywhere
  if (l.dist < 45) { let d = l.i - c.idx; if (d > w.n / 2) d -= w.n; if (d < -w.n / 2) d += w.n; c.prog += d * w.ds; c.idx = l.i; }
  c.lat = l.lat; c.dist = l.dist;
}

/** 0..1: how well tucked in behind another car we are. */
function slipstream(c, others) {
  if (!others || c.vf < 18) return 0; const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw); let best = 0;
  for (const o of others) { if (o === c || o.drone) continue; const dx = o.x - c.x, dz = o.z - c.z, a = dx * fx + dz * fz, s = Math.abs(dx * fz - dz * fx); if (a > 3 && a < 20 && s < 2.4 && (o.vx || 0) * fx + (o.vz || 0) * fz > 14) best = Math.max(best, (1 - s / 2.4) * (1 - (a - 3) / 22)); }
  return best;
}
function bounce(c, nx, nz, depth, keep = 0.25) {
  c.x += nx * depth; c.z += nz * depth;
  const vn = c.vx * nx + c.vz * nz;
  if (vn < 0) { hurt(c, nx, nz, -vn * 0.8); c.vx -= nx * vn * (1 + keep); c.vz -= nz * vn * (1 + keep); c.hit = Math.max(c.hit, -vn); }
}
function collide(c, w, others) {
  const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), R = 0.92;
  const kx = (c.x + HALF) >> 4, kz = (c.z + HALF) >> 4;
  for (let ix = kx - 1; ix <= kx + 1; ix++) for (let iz = kz - 1; iz <= kz + 1; iz++) {
    const cell = w.props.solid.get(ix * 1000 + iz); if (!cell) continue;
    for (const [px, pz, r] of cell) for (const o of [1.15, -1.15]) {
      const dx = c.x + fx * o - px, dz = c.z + fz * o - pz, d = Math.hypot(dx, dz) || 1e-3, m = r + R;
      if (d < m) { bounce(c, dx / d, dz / d, m - d); c.yawRate += clamp((o * (fz * dx - fx * dz)) / d, -1, 1) * Math.min(1, c.hit * 0.12); }
    }
  }
  const i = c.idx; // fences are a sideways limit next to the road
  if (i >= 0 && c.dist < 20) {
    const lat = (c.x - w.x[i]) * w.tz[i] - (c.z - w.z[i]) * w.tx[i], s = lat > 0 ? 0 : 1, f = w.fence[s][i];
    if (f && Math.abs(lat) > f - 1 && Math.abs(lat) < f + 1.4 && c.y - w.height(c.x, c.z) < 1.1) {
      const sg = lat > 0 ? 1 : -1, inside = Math.abs(lat) < f + 0.3 ? -1 : 1, depth = inside < 0 ? Math.abs(lat) - f + 1 : f + 1.4 - Math.abs(lat);
      bounce(c, w.tz[i] * sg * inside, -w.tx[i] * sg * inside, Math.min(depth, 0.5), 0.1);
    }
  }
  if (others) for (const o of others) {
    if (o === c || o.drone || Math.abs(o.y - c.y) > 1.6) continue;
    const dx = c.x - o.x, dz = c.z - o.z, d = Math.hypot(dx, dz) || 1e-3;
    if (d < 2.5) {
      const nx = dx / d, nz = dz / d, rel = (c.vx - (o.vx || 0)) * nx + (c.vz - (o.vz || 0)) * nz, share = (o.spec?.mass || 1) / ((o.spec?.mass || 1) + c.spec.mass);
      c.x += nx * (2.5 - d) * 0.5; c.z += nz * (2.5 - d) * 0.5;
      if (rel < 0) { hurt(c, nx, nz, -rel * 1.3 * share + 1); hurt(o, -nx, -nz, -rel * 1.3 * (1 - share) + 1); c.vx -= nx * rel * 1.25 * share; c.vz -= nz * rel * 1.25 * share; c.hit = Math.max(c.hit, -rel); }
    }
  }
}

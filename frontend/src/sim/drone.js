import { clamp, smooth, wrapAngle } from './rng.js';
import { locate, HALF } from './track.js';

const G = 21, TILT = 1.0, CEILING = 130;
export const DRONE_SPEC = { wb: 0.5, r: 0.1, track: 0.3, top: 78, mass: 0.1 };
export const createDrone = (pose) => ({ drone: true, spec: DRONE_SPEC, ...pose, vx: 0, vy: 0, vz: 0, yawRate: 0, pitch: 0, roll: 0, steer: 0, thr: 0.4, vf: 0, idx: -1, prog: 0, dist: 0, lat: 0, hit: 0, slip: 0, alt: 0 });

/**
 * Self-levelling FPV quad. Sticks set the tilt, tilt makes the speed, exactly as on a real one.
 * input: pitch + = nose down (forward), roll + = left, yaw + = left, lift -1..1, boost
 */
export function stepDrone(c, input, dt, w) {
  c.hit = 0; const speed = Math.hypot(c.vx, c.vz), yawIn = clamp(input.yaw, -1, 1);
  c.yawRate += (yawIn * 2.5 - c.yawRate) * Math.min(1, dt * 7); c.yaw = wrapAngle(c.yaw + c.yawRate * dt);
  // bank into yaw at speed so turns carve instead of skidding sideways
  const bank = clamp(input.roll * 0.85 + yawIn * smooth(4, 26, speed) * 0.62, -1, 1);
  c.pitch += (-input.pitch * TILT - c.pitch) * Math.min(1, dt * 6.5); c.roll += (-bank * TILT - c.roll) * Math.min(1, dt * 7);
  const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), af = Math.tan(-c.pitch) * G * (input.boost && input.pitch > 0 ? 1.35 : 1), al = Math.tan(-c.roll) * G;
  const drag = 0.1 + speed * 0.0042, side = c.vx * fz - c.vz * fx;
  c.vx += (fx * af + fz * al - c.vx * drag - fz * side * 0.7) * dt; c.vz += (fz * af - fx * al - c.vz * drag + fx * side * 0.7) * dt;
  c.vy += (input.lift * 17 - c.vy) * Math.min(1, dt * 3.4);
  c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt; c.thr = clamp(0.35 + Math.abs(input.pitch) * 0.4 + Math.max(0, input.lift) * 0.4, 0, 1);

  const floor = Math.max(w.height(c.x, c.z), w.water) + 0.45; c.alt = c.y - floor;
  if (c.y < floor) { const vn = c.vy; c.y = floor; if (vn < -3) { c.hit = -vn; c.vy = -vn * 0.35; } else c.vy = Math.max(0, vn); }
  if (c.alt > CEILING) { c.y = floor + CEILING; c.vy = Math.min(0, c.vy); }
  const lim = HALF - 22; for (const [p, v] of [['x', 'vx'], ['z', 'vz']]) if (Math.abs(c[p]) > lim) { c[p] = clamp(c[p], -lim, lim); c[v] *= -0.4; }
  if (c.alt < 7) { // trunks and rocks only; canopies are soft
    const kx = (c.x + HALF) >> 4, kz = (c.z + HALF) >> 4;
    for (let ix = kx - 1; ix <= kx + 1; ix++) for (let iz = kz - 1; iz <= kz + 1; iz++) for (const [px, pz, r] of w.props.solid.get(ix * 1000 + iz) || []) {
      const dx = c.x - px, dz = c.z - pz, d = Math.hypot(dx, dz) || 1e-3, m = r + 0.35; if (d >= m) continue;
      const nx = dx / d, nz = dz / d, vn = c.vx * nx + c.vz * nz; c.x = px + nx * m; c.z = pz + nz * m; if (vn < 0) { c.vx -= nx * vn * 1.5; c.vz -= nz * vn * 1.5; c.hit = Math.max(c.hit, -vn); }
    }
  }
  c.vf = c.vx * fx + c.vz * fz; const l = locate(w, c.x, c.z, c.idx < 0 || c.dist > 50 ? -1 : c.idx, 30); c.idx = l.i; c.dist = l.dist; c.lat = l.lat; c.prog = l.i * w.ds;
}

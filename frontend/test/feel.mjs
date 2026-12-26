// Prints how each car steers. Run: node test/feel.mjs
import { MAPS } from '../src/sim/maps.js'; import { CARS } from '../src/sim/cars.js'; import { buildWorld } from '../src/sim/track.js'; import { createCar, placeCar, stepCar } from '../src/sim/physics.js';
const w = buildWorld('greenmoor', MAPS.greenmoor), DT = 1 / 120; w.height = () => 0; w.props.solid = new Map(); w.map = { ...w.map, half: 1e4 };
const run = (id, v, input, stop) => { const c = placeCar(createCar(CARS[id], {}), w, { x: 0, y: 0, z: 0, yaw: 0 }); c.vz = v; let t = 0, yaw = 0, slip = 0; while (t < 8 && !stop(c, yaw, t)) { stepCar(c, input(t, c), DT, w); yaw += c.yawRate * DT; slip = Math.max(slip, Math.abs(c.slip)); t += DT; } return { t, yaw, v: Math.hypot(c.vx, c.vz), slip, c }; };
for (const id of process.argv[2]?.split(',') || ['kestrel', 'badger', 'pip']) for (const v of [12, 22, 35]) {
  const on = (steer, brake = 0) => (t, c) => ({ steer, brake, throttle: brake ? 0 : Math.hypot(c.vx, c.vz) < v ? 1 : 0.2, hand: false }), q = (s, b) => run(id, v, on(s, b), (c, y) => y > Math.PI / 2);
  const f = q(1), h = q(0.4), b = q(1, 0.6), r = run(id, v, (t) => ({ steer: t < 1 ? 1 : 0, brake: 0, throttle: 0.5, hand: false }), (c, y, t) => t > 1 && Math.abs(c.yawRate) < 0.05);
  console.log(id.padEnd(8), `${(v * 3.6) | 0} km/h: 90deg full steer ${f.t.toFixed(2)}s, 40% steer ${h.t.toFixed(2)}s, braking ${b.t.toFixed(2)}s; radius ${(f.v * f.t / 1.57).toFixed(0)}m slip ${(f.slip * 57) | 0}deg; straightens in ${(r.t - 1).toFixed(2)}s`);
}

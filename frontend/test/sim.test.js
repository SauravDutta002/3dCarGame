import test from 'node:test';
import assert from 'node:assert/strict';
import { MAPS, MAP_IDS } from '../src/sim/maps.js';
import { CARS, CAR_IDS } from '../src/sim/cars.js';
import { buildWorld, gridPose, locate } from '../src/sim/track.js';
import { createCar, placeCar, stepCar, restPose } from '../src/sim/physics.js';
import { createDrone, stepDrone } from '../src/sim/drone.js';
import { botInput } from '../src/sim/bot.js';
import { Recorder, Ghost } from '../src/sim/ghost.js';
import { medalFor, nextMedal, targets } from '../src/sim/medals.js';

const DT = 1 / 120;
const only = process.env.MAP;
for (const id of only ? [only] : MAP_IDS) {
  const w = buildWorld(id, MAPS[id]);
  test(`${id}: road never runs into itself`, () => {
    let min = Infinity;
    for (let i = 0; i < w.n; i += 4) for (let j = i + 45; j < w.n - Math.max(0, 45 - i); j += 4) min = Math.min(min, Math.hypot(w.x[i] - w.x[j], w.z[i] - w.z[j]));
    let grade = 0; for (let i = 0; i < w.n; i++) grade = Math.max(grade, Math.abs(w.y[(i + 1) % w.n] - w.y[i]) / w.ds);
    console.log(id, 'length', w.length | 0, 'closest', min.toFixed(0), 'corners', w.corners.map((c) => (c.dir > 0 ? 'L' : 'R') + c.grade).join(' '), 'max grade', grade.toFixed(2), 'trees', w.props.trees.length);
    assert.ok(min > 34, `sections ${min.toFixed(0)} m apart`); assert.ok(grade < 0.4);
  });
  test(`${id}: identical on every client`, () => { const b = buildWorld(id, MAPS[id]); assert.deepEqual(b.H, w.H); assert.deepEqual(b.props.trees, w.props.trees); });
  test(`${id}: every car finishes a lap`, () => {
    const rows = []; let best = 0;
    for (const cid of CAR_IDS) {
      const c = placeCar(createCar(CARS[cid], {}), w, gridPose(w, 0)); c.prog -= w.length;
      let t = 0, off = 0, air = 0, vmax = 0, hits = 0;
      while (c.prog < w.length && t < 240) {
        stepCar(c, botInput(c, w, 0.95), DT, w); t += DT; if (c.off) off += DT; air = Math.max(air, c.air); best = Math.max(best, c.air); vmax = Math.max(vmax, c.vf); if (c.hit > 3) hits++;
        assert.ok(Number.isFinite(c.x + c.y + c.z + c.yaw), 'state stayed finite');
      }
      rows.push(`${cid} ${t.toFixed(1)}s off ${off.toFixed(1)} air ${air.toFixed(2)} vmax ${(vmax * 3.6) | 0} hits ${hits}`);
      assert.ok(t < 200, `${cid} did not finish: prog ${c.prog | 0}/${w.length | 0}`);
    }
    console.log(rows.join('\n'));
    assert.ok(best > 0.35, `jumps launch the car (best air ${best.toFixed(2)}s)`);
  });
}
test('driving across the map does not earn progress', () => {
  const w = buildWorld('greenmoor', MAPS.greenmoor), c = placeCar(createCar(CARS.badger, {}), w, gridPose(w, 0));
  const start = c.prog; Object.assign(c, { x: w.x[w.n >> 1], z: w.z[w.n >> 1] });
  stepCar(c, { throttle: 0, brake: 0, steer: 0, hand: false }, DT, w);
  assert.ok(Math.abs(c.prog - start) < 60); assert.equal(locate(w, c.x, c.z).i, w.n >> 1);
});
test('cruising: rejoining the road anywhere counts as road again', () => {
  const w = buildWorld('greenmoor', MAPS.greenmoor), c = placeCar(createCar(CARS.badger, {}), w, gridPose(w, 0)), m = w.n >> 1; c.free = true;
  Object.assign(c, { x: w.x[m], z: w.z[m], y: w.y[m] }); for (let i = 0; i < 3; i++) stepCar(c, { throttle: 0, brake: 0, steer: 0, hand: false }, DT, w);
  assert.ok(Math.abs(c.idx - m) < 3); assert.equal(c.off, false);
});
test('a handbrake flick starts a slide that throttle and countersteer can hold', () => {
  const w = buildWorld('greenmoor', MAPS.greenmoor); Object.assign(w, { height: () => 0 }); w.props.solid = new Map(); w.map = { ...w.map, half: 1e4 }; const rows = [];
  for (const id of CAR_IDS) {
    const c = placeCar(createCar(CARS[id], {}), w, { x: 0, y: 0, z: 0, yaw: 0 }); c.vz = 24; let hold = 0, peak = 0;
    for (let t = 0; t < 3; t += DT) {
      const flick = t < 0.45, want = 0.45, steer = flick ? 1 : Math.max(-1, Math.min(1, (want + c.slip) * 2.2));
      stepCar(c, { throttle: flick ? 0 : 1, brake: 0, steer, hand: flick }, DT, w); peak = Math.max(peak, Math.abs(c.slip)); if (!flick && Math.abs(c.slip) > 0.2) hold += DT;
    }
    rows.push(`${id} peak ${(peak * 57.3) | 0}deg held ${hold.toFixed(2)}s exit ${(Math.hypot(c.vx, c.vz) * 3.6) | 0}km/h`); assert.ok(peak < 1.4 && Math.hypot(c.vx, c.vz) > 9, rows.at(-1));
    assert.ok(hold > (CARS[id].tail < 0.9 ? 0.6 : 1), rows.at(-1)); // planted cars (Badger, Pip) are meant to grip up sooner
  }
  console.log(rows.join('\n'));
});
test('steering is proportional and boost has to be earned', () => {
  const w = buildWorld('greenmoor', MAPS.greenmoor); w.height = () => 0; w.props.solid = new Map(); w.map = { ...w.map, half: 1e4 };
  const turn = (steer) => { const c = placeCar(createCar(CARS.kestrel, {}), w, { x: 0, y: 0, z: 0, yaw: 0 }); c.vz = 25; for (let i = 0; i < 60; i++) stepCar(c, { throttle: 0.5, brake: 0, steer, hand: false }, DT, w); return c.yaw; };
  const half = turn(0.5), full = turn(1); assert.ok(half > full * 0.4 && half < full * 0.65, `half lock ${half.toFixed(2)}, full lock ${full.toFixed(2)}`); assert.ok(turn(-1) < 0);
  const c = placeCar(createCar(CARS.kestrel, {}), w, { x: 0, y: 0, z: 0, yaw: 0 }); let t = 0; for (; t < 20 && c.boost > 0; t += DT) stepCar(c, { throttle: 1, brake: 0, steer: 0, hand: false, boost: true }, DT, w);
  assert.ok(t < 1.5); for (let i = 0; i < 600; i++) stepCar(c, { throttle: 1, brake: 0, steer: 0, hand: false }, DT, w); assert.equal(c.boost, 0, 'driving straight earns nothing');
});
test('drone hovers, outruns every car, turns, and survives the ground', () => {
  const w = buildWorld('greenmoor', MAPS.greenmoor), idle = { pitch: 0, roll: 0, yaw: 0, lift: 0 }, run = (c, i, s) => { for (let t = 0; t < s; t += DT) stepDrone(c, { ...idle, ...i }, DT, w); return c; }, at = () => createDrone({ x: -300, y: w.height(-300, -300) + 70, z: -300, yaw: Math.PI / 4 });
  const h = at(), y = h.y; run(h, {}, 4); assert.ok(Math.abs(h.y - y) < 0.1 && Math.hypot(h.vx, h.vz) < 0.1, 'holds position');
  const f = run(at(), { pitch: 1 }, 7), v = Math.hypot(f.vx, f.vz), best = Math.max(...CAR_IDS.map((i) => CARS[i].top)); console.log('drone', (v * 3.6) | 0, 'km/h, fastest car', (best * 3.6) | 0); assert.ok(v > best);
  assert.ok(run(at(), { yaw: 1 }, 0.5).yaw > 1.2); const d = run(at(), { lift: -1, pitch: 0.4 }, 9); assert.ok(d.y >= w.height(d.x, d.z) + 0.4 && Number.isFinite(d.y));
});
test('a recorded lap plays back where the car was, and knows its splits', () => {
  const w = buildWorld('greenmoor', MAPS.greenmoor), c = placeCar(createCar(CARS.kestrel, {}), w, gridPose(w, 0)), r = new Recorder(), seen = []; c.prog -= w.length;
  for (let t = 0; t < 20; t += DT) { stepCar(c, botInput(c, w, 0.95), DT, w); r.add(t * 1000, c, c.prog); seen.push([t * 1000, c.x, c.z, c.prog]); }
  const g = new Ghost(JSON.parse(JSON.stringify(r.d))); let far = 0, late = 0; for (const [t, x, z, p] of seen.slice(600, -30)) { const q = g.pose(t); far = Math.max(far, Math.hypot(q.x - x, q.z - z)); late = Math.max(late, Math.abs(g.timeAt(p) - t)); }
  console.log('ghost error', far.toFixed(2), 'm', late.toFixed(0), 'ms'); assert.ok(far < 1.2 && late < 90); assert.throws(() => new Ghost([1, 2])); assert.throws(() => new Ghost(null));
});
test('medals: faster laps never earn a worse medal', () => {
  for (const id of MAP_IDS) { const [g, s, b] = targets(id); assert.ok(g < s && s < b); assert.equal(medalFor(id, g), 'gold'); assert.equal(medalFor(id, g + 1), 'silver'); assert.equal(medalFor(id, b), 'bronze'); assert.equal(medalFor(id, b + 1), null); assert.equal(medalFor(id, 0), null); assert.equal(nextMedal(id, 0).name, 'bronze'); assert.equal(nextMedal(id, b).name, 'silver'); assert.equal(nextMedal(id, s).name, 'gold'); assert.equal(nextMedal(id, g), null); }
});
test('a crash bends both cars where they touched, and a wreck still drives', () => {
  const w = buildWorld('greenmoor', MAPS.greenmoor); w.height = () => 0; w.props.solid = new Map(); w.map = { ...w.map, half: 1e4 }; const idle = { throttle: 0, brake: 0, steer: 0 }, car = (id, z, v, yaw = 0) => { const c = placeCar(createCar(CARS[id], {}), w, { x: 0, y: 0, z, yaw }); c.vx = Math.sin(yaw) * v; c.vz = Math.cos(yaw) * v; return c; };
  const crash = (a, b) => { for (let i = 0; i < 120; i++) { stepCar(a, idle, DT, w, [b]); stepCar(b, idle, DT, w, [a]); } }, a = car('kestrel', 0, 20), b = car('lynx', 8, 0); crash(a, b); assert.ok(a.dmg[0] > 0.2 && b.dmg[1] > 0.2 && a.dmg[1] === 0 && b.dmg[0] === 0, JSON.stringify([a.dmg, b.dmg]));
  const s = car('kestrel', 0, 20), t = car('lynx', 8, 0, Math.PI / 2); crash(s, t); assert.ok(t.dmg[2] > 0.2 && t.dmg[3] === 0, JSON.stringify(t.dmg)); // facing +x, its left side is toward -z, where the hit comes from
  const soft = car('kestrel', 0, 2.5), still = car('lynx', 4, 0); crash(soft, still); assert.ok(Math.max(...soft.dmg) < 0.05, 'a nudge leaves no mark');
  const top = (d) => { const c = car('kestrel', 0, 40); c.dmg = d; for (let i = 0; i < 2400; i++) { c.z = 0; stepCar(c, { throttle: 1, brake: 0, steer: 0 }, DT, w); } return c.vf; }, ratio = top([1, 1, 1, 1]) / top([0, 0, 0, 0]); assert.ok(ratio > 0.85 && ratio < 0.95, ratio);
});
test('a resting car sits where the ground says, everywhere on a hilly stage', () => {
  const w = buildWorld('pinefall', MAPS.pinefall), S = CARS.goliath; for (let i = 0; i < w.n; i += 5) { const y = Math.atan2(w.tx[i], w.tz[i]), r = restPose(w, w.x[i], w.z[i], y, S); assert.ok(r.y >= w.height(w.x[i], w.z[i]) - 0.121 && Math.abs(r.pitch) < 0.7 && Math.abs(r.roll) < 0.5); }
});

import * as THREE from 'three';
import { MAPS } from '../sim/maps.js';
import { CARS, CAR_IDS, PAINTS } from '../sim/cars.js';
import { buildWorld, gridPose, poseAt, HALF } from '../sim/track.js';
import { Recorder, Ghost } from '../sim/ghost.js';
import { createCar, placeCar, stepCar, restPose, gearing } from '../sim/physics.js';
import { botInput } from '../sim/bot.js';
import { clamp, lerp, wrapAngle } from '../sim/rng.js';
import { LOOKS, QUALITY } from './looks.js';
import { buildScenery } from './scenery.js';
import { createDrone, stepDrone } from '../sim/drone.js';
import { CarView, DroneView, loadCar, setNight, setEnv, setMood, setNeon, eye } from './carModel.js';
import { Dust, Skids, Scraps, PaintPass } from './effects.js';
import { Sound } from './sound.js';
import { Input } from './input.js';

const DT = 1 / 120, IDLE = { throttle: 0, brake: 1, steer: 0, hand: true };
const BOT_NAMES = ['Ilse', 'Tomas', 'Nadia', 'Rurik', 'Mae', 'Oskar', 'Juno'];

/**
 * Owns the canvas. Two modes: a garage showcase behind the menus, and a driving session.
 * hooks: { onAction, onHud, onLap, onFinish, onDrift, send }
 */
export class Game {
  constructor(canvas, settings, hooks) {
    this.hooks = hooks; this.settings = settings; this.canvas = canvas; this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(55, 1, 0.3, 1200);
    this.r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }); this.r.shadowMap.enabled = true; this.r.shadowMap.type = THREE.PCFShadowMap; this.r.info.autoReset = false;
    this.sound = new Sound(); this.input = new Input((a, d) => this.action(a, d)); this.dust = new Dust(this.scene); this.skids = new Skids(this.scene); this.smoke = new Dust(this.scene, 160); this.smoke.mat.uniforms.c.value.set('#4a4642'); this.scraps = new Scraps(this.scene);
    this.focus = new THREE.Vector3(); this.look = new THREE.Vector3(); this.mode = 'garage'; this.offset = 0; this.t = 0; this.auto = 1; this.slow = 0; this.fast = 0; this.showAngle = 0.7; this.ents = new Map(); this.bots = [];
    this.bindShowroom(); this.applySettings(settings, true); this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(canvas.parentElement);
    this.last = performance.now(); this.loop = this.loop.bind(this); this.r.setAnimationLoop(this.loop);
  }
  now() { return Date.now() + this.offset; }
  get q() { return QUALITY[this.settings.quality] || QUALITY.medium; }

  applySettings(s, first) {
    const changed = first || s.quality !== this.settings.quality; if (s.camera !== this.settings.camera) this.camPos = null; this.settings = s; setNeon(s.neon !== false); this.sound.volume(s.sfx);
    if (changed) { this.auto = 1; this.pass?.dispose(); this.pass = new PaintPass(this.r, this.q.msaa); if (this.scenery) this.setMap(this.world.id, true); }
    this.resize();
  }
  resize() {
    // small, dense phone screens need more than one pixel per CSS pixel
    const p = this.canvas.parentElement, w = p.clientWidth || 1, h = p.clientHeight || 1; this.r.setPixelRatio(1);
    const dpr = devicePixelRatio || 1, s = this.auto * Math.max(this.q.scale * Math.min(dpr, this.settings.quality === 'high' ? 1.5 : 1), Math.min(dpr, 1150 / Math.max(w, h)) * 0.95); this.rw = Math.max(2, Math.round(w * s)); this.rh = Math.max(2, Math.round(h * s));
    this.r.setSize(this.rw, this.rh, false); this.pass.size(this.rw, this.rh); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.dust.mat.uniforms.h.value = this.smoke.mat.uniforms.h.value = this.rh;
  }

  setMap(id, force) {
    if (this.world?.id === id && !force) return; const L = LOOKS[id]; this.scenery?.root.removeFromParent(); this.scenery?.dispose();
    if (this.world?.id !== id) this.world = buildWorld(id, MAPS[id]);
    this.scenery = buildScenery(this.world, this.q); this.scene.add(this.scenery.root); this.reflect(); setNight(!!L.night); setMood(L.night ? 1 : L.storm ? 0.7 : L.rain ? 0.6 : 0.25); this.scene.fog = this.scenery.fog; this.dust.mat.uniforms.c.value.set(L.dust); this.skids.mat.uniforms.c.value.set(L.rut).multiplyScalar(0.45); this.skids.clear();
  }

  /** Bakes the sky into a small reflection map for paint and glass. */
  reflect() {
    this.pmrem ||= new THREE.PMREMGenerator(this.r); const s = new THREE.Scene(), d = new THREE.Mesh(this.scenery.dome.geometry, this.scenery.dome.material); d.frustumCulled = false; s.add(d);
    this.env?.dispose(); this.env = this.pmrem.fromScene(s, 0.02, 0.1, 2000); setEnv(this.env.texture); if (this.show) this.show.paint.envMap = this.env.texture;
    if (!this.lamp) { this.lamp = new THREE.SpotLight('#ffe9b8', 0, 110, 0.6, 0.9, 1.1); this.scene.add(this.lamp, this.lamp.target); this.glow = new THREE.PointLight('#ff8a2a', 0, 13, 1.7); this.scene.add(this.glow); }
  }
  aimLamp(p, up = 1.35, ahead = 17, power = 105) { const on = LOOKS[this.world.id].night, s = Math.sin(p.yaw), c = Math.cos(p.yaw); this.lamp.intensity = on ? power : 0; this.lamp.position.set(p.x + s * 1.6, p.y + up, p.z + c * 1.6); this.lamp.target.position.set(p.x + s * ahead, p.y - 0.4 + Math.sin(p.pitch || 0) * ahead, p.z + c * ahead); }

  /** One moving light for the player's car: exhaust fire when boosting, neon at night. */
  aimGlow(p) {
    const s = Math.sin(p.yaw), c = Math.cos(p.yaw), S = this.car.spec, g = this.glow, night = LOOKS[this.world.id].night; if (this.fly || !S) { g.intensity = 0; return; }
    if (p.boosting) { const b = S.wb / 2 + (S.jets ? 2.2 : 1.6); g.color.set(S.jets ? '#ff9a4a' : '#ff8a2a'); g.position.set(p.x - s * b, p.y + (S.jets ? 1.7 : 0.8), p.z - c * b); g.intensity = this.isIn ? 0 : (night ? 11 : 30) * (S.jets ? 1.5 : 1) * (0.8 + 0.2 * Math.sin(this.t * 53)); }
    else { g.color.copy(this.view.neonMat?.color || g.color); g.position.set(p.x, p.y + 0.5, p.z); g.intensity = night && this.settings.neon !== false ? (this.isIn ? 0.7 : 5) : 0; }
  }
  /** Draws what is behind you into the cockpit mirror, a few times a second less than the main view to stay cheap. */
  reflectRear(m) {
    const cab = this.view.cabin; if (!cab || this.settings.quality === 'low' || this.auto < 0.7) { cab?.useMirror(null); return; } if (!this.mrt) { this.mrt = new THREE.WebGLRenderTarget(384, 104, { type: THREE.HalfFloatType }); this.mcam = new THREE.PerspectiveCamera(17, 384 / 104, 0.4, 420); this.mcam.rotation.order = 'YXZ'; const t = this.mrt.texture; t.wrapS = THREE.RepeatWrapping; t.repeat.x = -1; }
    cab.useMirror(this.mrt.texture); if ((this.mtick = (this.mtick || 0) + 1) % 3) return; const s = Math.sin(m.yaw), c = Math.cos(m.yaw), b = this.car.spec.wb / 2 + 0.7, cam = this.mcam, r = this.r, was = r.shadowMap.autoUpdate, seen = [this.view.root, this.dust.obj, this.scraps.obj];
    cam.position.set(m.x - s * b, m.y + this.view.fit.base + 0.45, m.z - c * b); cam.rotation.set(-0.045 - m.pitch * 0.6, m.yaw, 0); const on = seen.map((o) => o.visible); seen.forEach((o) => { o.visible = false; }); r.shadowMap.autoUpdate = false; r.setRenderTarget(this.mrt); r.render(this.scene, cam); r.setRenderTarget(null); r.shadowMap.autoUpdate = was; seen.forEach((o, i) => { o.visible = on[i]; });
  }

  // ---- garage
  showCar(p) {
    if (this.mode !== 'garage') return;
    if (!this.show || this.show.id !== p.car) { this.show?.dispose(); this.show = new CarView(CARS[p.car], p); this.scene.add(this.show.root); this.showDrop = 0.45; this.showSpin = 0.9; }
    else this.show.restyle(p);
    this.showPose = null;
  }
  bindShowroom() { // drag the car to turn it
    let x = null; const el = this.canvas; this.turn = 0; this.turnV = 0;
    el.addEventListener('pointerdown', (e) => { if (this.mode === 'garage') { x = e.clientX; el.setPointerCapture(e.pointerId); } });
    el.addEventListener('pointermove', (e) => { if (x === null) return; this.turnV = -(e.clientX - x) * 0.008; this.turn += this.turnV; x = e.clientX; });
    for (const n of ['pointerup', 'pointercancel']) el.addEventListener(n, () => { x = null; });
  }
  garage(map, p) { this.stop(); this.setMap(map); this.showCar(p); }

  // ---- driving
  /** opts: { kind: 'solo'|'net', mode, map, laps, slot, startAt, me, profile, bots, level, players } */
  async start(o) {
    this.stop(); const run = (this.run = {}); await Promise.all([...new Set([o.profile.car, ...(o.players || []).map((p) => p.car)])].map(loadCar)); if (this.run !== run) return;
    this.setMap(o.map); this.fly = o.role === 'drone'; this.show?.dispose(); this.show = null; this.mode = 'drive'; this.o = o; const w = this.world;
    if (this.fly) { const g = gridPose(w, o.slot + 4); this.car = createDrone({ ...g, y: g.y + 5 + (o.slot % 3) }); this.view = new DroneView(o.profile); this.dcam = 0; this.hop = 0; }
    else { this.car = createCar(CARS[o.profile.car], {}); placeCar(this.car, w, gridPose(w, o.slot)); this.car.prog -= w.length; this.car.free = o.mode === 'cruise'; this.view = new CarView(this.car.spec, o.profile); this.view.dirtColor.value.set(LOOKS[o.map].dust); }
    this.camera.rotation.order = 'YXZ';
    if (o.kind === 'solo' && this.fly) o.bots = 6; this.scene.add(this.view.root); this.prev = { ...this.car };
    this.ents = new Map(); this.bots = []; this.acc = 0; this.lapN = 0; this.lapStart = o.startAt; this.lapBest = 0; this.finished = 0; this.sent = 0; this.lost = 0; this.note = null; this.paused = false; this.count = 99;
    this.drift = { cur: 0, idle: 0, best: 0, total: 0 }; this.hudT = 0; this.camYaw = this.car.yaw; this.camPos = null; this.shake = 0;
    if (o.kind === 'solo' && (o.mode === 'race' || this.fly)) for (let i = 0; i < o.bots; i++) {
      const id = CAR_IDS[(CAR_IDS.indexOf(o.profile.car) + 1 + i * 3) % CAR_IDS.length], c = createCar(CARS[id], {}); placeCar(c, w, gridPose(w, i)); c.prog -= w.length;
      const skill = [0.8, 0.9, 0.985][o.level] + (i / Math.max(1, o.bots) - 0.5) * 0.07, name = BOT_NAMES[i], view = new CarView(c.spec, { car: id, color: CARS[id].color === o.profile.color ? PAINTS[(i * 5 + 5) % 12] : CARS[id].color, number: CARS[id].number, name });
      this.scene.add(view.root); this.bots.push({ id: `bot${i}`, name, c, view, skill, line: ((i % 3) - 1) * 1.2, prev: { ...c }, fin: 0, carId: id }); view.dirtColor.value.set(LOOKS[o.map].dust);
    }
    if (o.kind === 'net') this.setPlayers(o.players);
    this.feed = []; this.feedId = 0; this.gas = 0; this.held = false; this.launched = o.mode !== 'race'; this.sweep = o.startAt - this.now(); this.stunt = { air: 0, slide: 0, near: null, nearAt: -9, off: 0, hits: 0, tick: 0 }; this.ahead = null; this.passed = {};
    this.rec = o.mode === 'race' && !this.fly ? new Recorder() : null; this.ghost = null; this.ghostView = null; if (o.ghost && this.rec) this.haunt(o.ghost);
    this.input.active = true; this.sound.wake(); this.sound.drive(true);
  }
  stop() {
    this.run = null; this.input.active = false; this.input.clear(); this.sound.drive(false); if (this.mode !== 'drive') return;
    this.view?.dispose(); this.ghostView?.dispose(); this.ghostView = this.ghost = null; for (const b of this.bots) b.view.dispose(); for (const e of this.ents.values()) e.view.dispose(); this.view = null; this.bots = []; this.ents = new Map(); this.mode = 'garage'; this.skids.clear();
  }
  pause(on) { if (this.mode !== 'drive' || this.o.kind !== 'solo' || on === this.paused) return; this.paused = on; this.sound.drive(!on); if (on) this.pausedAt = Date.now(); else { const d = Date.now() - this.pausedAt; this.o.startAt += d; this.lapStart += d; } }

  /** Your best lap drives along as a ghost. g: { t, car, d } */
  haunt(g) {
    try { this.ghost = new Ghost(g.d); } catch { return; } const car = CARS[g.car] ? g.car : this.o.profile.car;
    this.ghostView?.dispose(); this.ghostView = new CarView(CARS[car], { car, color: '#8fdcff', number: 0 }).haunt(); this.ghostView.root.visible = false; this.scene.add(this.ghostView.root);
  }
  /** Pops a line on screen and pays out boost. */
  cheer(text, note, boost = 0) {
    this.feed = [...this.feed, { id: ++this.feedId, text, note: note || (boost ? `+${Math.round(boost * 100)}% boost` : ''), at: this.t }].slice(-3); this.car.boost = Math.min(1, this.car.boost + boost); this.sound.beep(700 + boost * 1200, 0.12, 0.1);
  }
  /** Watches the player's own driving for things worth cheering. Runs every step. */
  stunts(now) {
    const c = this.car, s = this.stunt, w = this.world, race = this.o.mode === 'race';
    if (!c.ground) s.air = c.air; else { if (s.air > 0.5 && c.hit < 3) this.cheer(s.air > 0.95 ? 'Huge air' : 'Big air', `${s.air.toFixed(1)} s, +${s.air > 0.95 ? 20 : 10}% boost`, s.air > 0.95 ? 0.2 : 0.1); s.air = 0; }
    if (c.off) s.off += DT; if (c.hit > 3) { s.hits++; s.near = null; s.slide = 0; }
    if (race) { if (c.ground && c.vf > 9 && Math.abs(c.slip) > 0.2) s.slide += DT; else if (Math.abs(c.slip) < 0.1) { if (s.slide > 1.3) this.cheer('Long slide', `${s.slide.toFixed(1)} s, +10% boost`, 0.1); s.slide = 0; } }
    if (s.near && this.t - s.near > 0.35) { s.near = null; s.nearAt = this.t; this.cheer('Near miss', '', 0.12); }
    if (++s.tick % 3 || c.vf < 24 || s.near || this.t - s.nearAt < 2.5) return;
    const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), kx = (c.x + HALF) >> 4, kz = (c.z + HALF) >> 4;
    for (let ix = kx - 1; ix <= kx + 1; ix++) for (let iz = kz - 1; iz <= kz + 1; iz++) for (const [px, pz, r] of w.props.solid.get(ix * 1000 + iz) || []) { const dx = px - c.x, dz = pz - c.z; if (Math.abs(dx * fx + dz * fz) < 1 && Math.abs(dx * fz - dz * fx) - r < 1.9) { s.near = this.t; return; } }
  }
  /** Calls out every place gained. */
  overtakes(rows) {
    const i = rows.findIndex((r) => r.me), front = new Set(rows.slice(0, i).map((r) => r.id)), me = rows[i]; if (this.now() - this.o.startAt < 3500 || this.finished) { this.ahead = front; return; }
    const past = []; for (const r of rows.slice(i + 1)) if (this.ahead?.has(r.id)) { if (me.prog - r.prog < 1.5) front.add(r.id); else if (!(this.t - this.passed[r.id] < 6)) { this.passed[r.id] = this.t; past.push(r.name); } }
    if (past.length) { const who = past.length > 1 ? `${past.length} cars` : past[0]; this.cheer(i ? `Passed ${who}` : 'Into the lead', i ? '' : `Past ${who}, +10% boost`, 0.1); }
    this.ahead = front;
  }

  setPlayers(list) {
    if (this.mode !== 'drive' || this.o.kind !== 'net') return; const keep = new Set();
    for (const p of list) if (p.id !== this.o.me && p.driving && p.online) { keep.add(p.id); const old = this.ents.get(p.id), drone = p.role === 'drone'; if (old && old.drone !== drone) { old.view.dispose(); this.ents.delete(p.id); }
      if (!this.ents.has(p.id)) { const view = drone ? new DroneView(p) : new CarView(CARS[p.car], p); view.root.visible = false; this.scene.add(view.root); this.ents.set(p.id, { id: p.id, name: p.name, drone, color: p.color, view, buf: [], spec: CARS[p.car], x: 0, y: -999, z: 0, vx: 0, vz: 0, prog: -1e9, vf: 0, lag: 60, delay: 130 }); } }
    for (const [id, e] of this.ents) if (!keep.has(id)) { e.view.dispose(); this.ents.delete(id); }
  }
  receive(states) { if (this.mode !== 'drive') return; for (const id in states) { const e = this.ents.get(id), s = states[id]; if (e && (!e.buf.length || s[0] > e.buf.at(-1)[0])) { e.buf.push(s); const late = clamp(this.now() - s[0], 0, 600); e.lag = lerp(e.lag, late, late > e.lag ? 0.3 : 0.03); if (e.buf.length > 30) e.buf.shift(); } } }
  /** Places a networked car. Playback runs just far enough behind to have two real positions to blend; when updates are late it drives on along its curve. */
  sample(e, now, dt) {
    const b = e.buf, w = this.world; if (!b.length) return; e.delay += (clamp(e.lag + 60, 100, 300) - e.delay) * Math.min(1, dt * 1.5); const t = now - e.delay;
    let i = b.length - 1; while (i > 0 && b[i][0] > t) i--; const a = b[i], c = b[i + 1], p = b[i - 1]; let x, y, z, yaw, k = 0;
    if (c && a[0] <= t && Math.hypot(c[1] - a[1], c[3] - a[3]) < 25) { k = (t - a[0]) / (c[0] - a[0]); x = lerp(a[1], c[1], k); y = lerp(a[2], c[2], k); z = lerp(a[3], c[3], k); yaw = a[4] + wrapAngle(c[4] - a[4]) * k; }
    else {
      const ex = clamp((t - a[0]) / 1000, 0, 0.5), gap = p ? (a[0] - p[0]) / 1000 : 0, near = gap > 0.02 && gap < 0.4, r = near ? clamp(wrapAngle(a[4] - p[4]) / gap, -2.5, 2.5) : 0, vy = near ? clamp((a[2] - p[2]) / gap, -16, 16) : 0, h = r * ex * 0.5, sh = Math.sin(h), ch = Math.cos(h);
      x = a[1] + (a[7] * ch + a[8] * sh) * ex; z = a[3] + (a[8] * ch - a[7] * sh) * ex; yaw = a[4] + r * ex; y = a[2] + vy * ex - (e.drone ? 0 : 7.2 * ex * ex);
    }
    const s = c || a, first = !e.view.root.visible && e.y < -900; let pitch = lerp(a[5], s[5], k), roll = lerp(a[6], s[6], k);
    if (!first && dt) { // ease out of any correction instead of jumping
      const dx = e.x + e.vx * dt - x, dz = e.z + e.vz * dt - z, m = Math.exp(-dt * 9); if (Math.hypot(dx, dz) < 9) { x += dx * m; z += dz * m; yaw += wrapAngle(e.yaw - yaw) * Math.exp(-dt * 14); }
    }
    const air = !!(s[10] & 8);
    if (e.drone) y = Math.max(y, w.height(x, z) + 0.3);
    else { // the ground decides the height, never the network: a late update on a hill used to bury the car
      const g = restPose(w, x, z, yaw, e.spec), up = air ? Math.max(0, y - g.y) : 0, q = Math.min(1, dt * 14); e.up = first ? up : lerp(e.up || 0, up, air ? 1 : q); y = g.y + e.up;
      if (!air) { pitch = first ? g.pitch : lerp(e.pitch, g.pitch, q); roll = first ? g.roll : lerp(e.roll, g.roll, q); }
      e.view.dirtColor.value.set(LOOKS[w.id].dust); const d = Math.floor(s[10] / 32); for (let n = 0; n < 4; n++) (e.dmg ||= [0, 0, 0, 0])[n] = ((d >> (n * 3)) & 7) / 7;
    }
    const yr = dt && !first ? wrapAngle(yaw - e.yaw) / dt : 0;
    Object.assign(e, { x, y, z, yaw, pitch, roll, vx: s[7], vz: s[8], steer: s[9], brk: s[10] & 2, thr: s[10] & 1, ground: !air, hand: s[10] & 4, boosting: !!(s[10] & 16), prog: s[11], lap: s[12], slip: s[13], yawRate: yr, land: 0 });
    e.vf = e.vx * Math.sin(yaw) + e.vz * Math.cos(yaw); e.view.root.visible = true; if (b[0][0] < t - 2000 && b.length > 2) b.shift();
  }

  action(a, down) {
    if (a === 'camera' && this.mode === 'drive' && this.fly) { this.dcam = 1 - this.dcam; return; }
    if (a === 'camera' && this.mode === 'drive') { this.settings.camera = (this.settings.camera + 1) % 4; this.camPos = null; }
    if (a === 'reset') this.respawn(); this.hooks.onAction(a, down);
  }
  /** Every car on the stage, nearest to the front first. */
  cars() { return [...this.bots.map((b) => ({ ...b.c, name: b.name })), ...[...this.ents.values()].filter((e) => !e.drone && e.buf.length)].sort((a, b) => b.prog - a.prog); }
  respawn() {
    if (this.mode === 'drive' && this.fly && !this.paused) { // hop to the next car, or back to the road when there are none
      const list = this.cars(), t = list[this.hop++ % Math.max(1, list.length)] || poseAt(this.world, this.car.idx * this.world.ds), s = Math.sin(t.yaw), q = Math.cos(t.yaw); Object.assign(this.car, { x: t.x - s * 11, z: t.z - q * 11, y: t.y + 4.5, yaw: t.yaw, vx: t.vx || 0, vz: t.vz || 0, vy: 0, yawRate: 0, idx: -1 }); this.prev = { ...this.car }; return;
    }
    if (this.mode !== 'drive' || this.paused || this.now() < this.o.startAt) return; const c = this.car, w = this.world, p = c.prog; placeCar(c, w, poseAt(w, c.idx * w.ds, 0), p); c.dmg.fill(0); c.gy = undefined; this.prev = { ...c }; this.lost = 0; this.camPos = null; this.camYaw = c.yaw; this.drift.cur = 0; }

  step() {
    const now = this.now(), o = this.o, go = o.mode === 'cruise' || now >= o.startAt, c = this.car, w = this.world, others = [...this.bots.map((b) => b.c), ...this.ents.values()];
    Object.assign(this.prev, { x: c.x, y: c.y, z: c.z, yaw: c.yaw, pitch: c.pitch, roll: c.roll });
    const inp = !go ? { ...this.inp, throttle: 0, brake: 1, hand: true, boost: false } : this.finished ? (o.mode === 'race' ? { ...botInput(c, w, 0.6), throttle: 0.25 } : IDLE) : this.inp;
    if (this.fly) { stepDrone(c, this.dinp, DT, w); if (c.hit > 3) { this.sound.thud(c.hit * 0.6); this.shake = Math.min(1, c.hit / 16); this.input.rumble(c.hit / 14); } } else stepCar(c, inp, DT, w, others); if (!go && !this.fly) c.thr = this.inp.throttle;
    if (c.hit > 2.5) { this.sound.thud(c.hit); if (c.hit > 5) this.sound.crash(c.hit); this.shake = Math.min(1, c.hit / 14); this.input.rumble(c.hit / 12); this.drift.cur = 0; } if (c.land > 1.5) { this.view.landing = c.land; this.sound.thud(c.land * 0.8); this.shake = Math.max(this.shake, c.land / 22); this.input.rumble(c.land / 14, 90); for (let i = 0; i < 8; i++) this.puff(c, 0.8, i % 2 ? 1 : -1); }
    for (const b of this.bots) { Object.assign(b.prev, { x: b.c.x, y: b.c.y, z: b.c.z, yaw: b.c.yaw, pitch: b.c.pitch, roll: b.c.roll }); stepCar(b.c, go ? botInput(b.c, w, b.fin ? b.skill * 0.6 : Math.min(0.99, b.skill + (this.fly || this.finished ? 0 : clamp((c.prog - b.c.prog) / 220, -1, 1) * 0.045)), b.line) : IDLE, DT, w, [c, ...this.bots.filter((q) => q !== b).map((q) => q.c)]); if (b.c.stuck > 260) { placeCar(b.c, w, poseAt(w, b.c.idx * w.ds, b.line), b.c.prog); b.c.gy = undefined; b.c.stuck = 0; } if (o.mode === 'race' && !b.fin && b.c.prog >= o.laps * w.length) b.fin = now - o.startAt; }
    if (!go || this.fly) return;
    if (!this.launched) { const d = this.gas ? this.gas - o.startAt : -1e9; if (this.held && d > -350 && d < 220) { this.launched = true; const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw); c.vx += fx * 6; c.vz += fz * 6; this.cheer('Perfect start', '', 0.3); } else if (now - o.startAt > 220) this.launched = true; }
    if (!this.finished) this.stunts(now);
    if (o.mode === 'race' && !this.finished) {
      this.rec?.add(now - this.lapStart, c, c.prog - this.lapN * w.length);
      if (c.prog >= (this.lapN + 1) * w.length) {
        const t = now - this.lapStart, clean = !this.stunt.hits && this.stunt.off < 0.4; this.stunt.hits = this.stunt.off = 0; this.lapN++; this.lapStart = now; this.lapBest = this.lapBest ? Math.min(this.lapBest, t) : t; this.hooks.onLap(this.lapN, t, this.rec && { t, car: o.profile.car, d: this.rec.d }); if (this.rec) this.rec = new Recorder(); if (clean) this.cheer('Clean lap', 'No crashes, +25% boost', 0.25);
        if (this.lapN >= o.laps) { this.finished = now - o.startAt; this.hooks.onFinish(this.finished); } else this.sound.beep(880, 0.25);
      }
    } else if (o.mode === 'cruise') {
      const d = this.drift; if (c.ground && c.vf > 7 && Math.abs(c.slip) > 0.2) { d.cur += Math.abs(c.slip) * c.vf * DT * 12; d.idle = 0; } else if ((d.idle += DT) > 0.9 && d.cur) { if (d.cur > 60) { d.last = Math.round(d.cur); d.lastAt = this.t; d.total += d.last; if (d.cur > d.best) { d.best = Math.round(d.cur); this.hooks.onDrift(d.best); } } d.cur = 0; }
    }
    if ((c.dist > 43 && o.mode === 'race') || c.wet) { if ((this.lost += DT) > 2.6) this.respawn(); } else this.lost = 0;
  }
  puff(s, k, side) {
    const L = LOOKS[this.world.id], fx = Math.sin(s.yaw), fz = Math.cos(s.yaw), S = s.spec, x = s.x - fx * S.wb * 0.5 + fz * S.track * side, z = s.z - fz * S.wb * 0.5 - fx * S.track * side, R = Math.random;
    this.dust.puff(x + (R() - 0.5) * 0.4, s.y + 0.15, z + (R() - 0.5) * 0.4, s.vx * 0.22 + (R() - 0.5) * 2, 0.7 + R() * 1.4, s.vz * 0.22 + (R() - 0.5) * 2, (L.rain ? 1.2 : 2) + R() * 2, 0.7 + R() * 0.8, k * (L.rain ? 0.4 : 0.62));
  }
  trails(key, s, dt) {
    const v = Math.abs(s.vf), sl = Math.abs(s.slip || 0), S = s.spec, w = this.world, far = Math.hypot(s.x - this.camera.position.x, s.z - this.camera.position.z) > 110; const a = s.ground && !far ? clamp((sl - 0.1) * 2.2 + (s.hand && v > 4 ? 0.5 : 0) + (s.brk && v > 12 ? 0.3 : 0), 0, 0.8) + (v > 3 ? 0.13 : 0) : 0;
    const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw); for (const e of [1, -1]) { const x = s.x - fx * S.wb * 0.5 + fz * S.track * e, z = s.z - fz * S.wb * 0.5 - fx * S.track * e; this.skids.mark(key + e, x, a ? w.height(x, z) + 0.035 : 0, z, fz, -fx, a); }
    if (s.ground && v > 5 && !far) { const rate = (v * 0.35 + sl * v * 2.4 + (s.hand ? 10 : 0)) * dt; let n = Math.floor(rate + Math.random()); while (n-- > 0) this.puff(s, clamp(0.35 + v / 50 + sl, 0, 1), Math.random() < 0.5 ? 1 : -1); }
  }

  loop() {
    const t = performance.now(), dt = Math.min(0.1, (t - this.last) / 1000); this.last = t; this.t += dt; if (!this.scenery) return;
    this.r.info.reset(); if (this.mode === 'drive') this.drive(dt); else this.idle(dt);
    this.dust.update(this.paused ? 0 : dt); this.smoke.update(this.paused ? 0 : dt); this.scraps.update(this.paused ? 0 : dt, this.world); this.skids.update(); this.scenery.update(this.t, this.camera, this.focus, this.rh / 900);
    const sp = this.mode === 'drive' && !this.paused ? Math.hypot(this.car.vx, this.car.vz) : 0; this.pass.render(this.scene, this.camera, this.settings.paint ? this.q.paint : 0, this.q.paint && this.settings.blur !== false ? clamp((sp - 16) / 50, 0, 1) * 0.85 + (this.car?.boosting ? 0.35 : 0) : 0); this.adapt(dt);
  }
  /** Trade sharpness for frame rate on slower machines, and claw it back when there is room. */
  adapt(dt) {
    if (document.hidden || dt >= 0.1) return; this.ft = lerp(this.ft ?? dt, dt, 0.05); this.slow = this.ft > 1 / 42 ? this.slow + dt : 0; this.fast = this.ft < 1 / 57 ? this.fast + dt : 0;
    if (this.slow > 1.5 && this.auto > 0.5) { this.auto = Math.max(0.5, this.auto - 0.12); this.slow = 0; this.ceil = this.auto + 0.06; this.resize(); }
    else if (this.fast > 12 && this.auto < Math.min(1, this.ceil ?? 1)) { this.auto = Math.min(1, this.auto + 0.06); this.fast = 0; this.resize(); }
  }
  idle(dt) {
    const w = this.world, v = this.show; if (!v) return; const p = this.showPose ||= poseAt(w, 34, 0); this.showAngle += dt * 0.12; this.showDrop = Math.max(0, (this.showDrop || 0) - dt * 1.6);
    const land = this.showDrop === 0 && this.wasDrop ? 5 : 0; if (land) for (let i = 0; i < 14; i++) this.puff({ ...p, vx: 0, vz: 0, spec: v.spec }, 0.7, i % 2 ? 1 : -1);
    this.showSpin = (this.showSpin || 0) * Math.exp(-dt * 4); this.turnV *= Math.exp(-dt * 4); this.turn += this.turnV * dt * 12; this.wasDrop = this.showDrop > 0; v.update({ ...p, y: p.y + this.showDrop, pitch: 0, roll: 0, vf: 0, steer: 0.35, brk: 0, land, yawRate: 0 }, dt, w); this.aimLamp({ ...p, pitch: 0 });
    this.glow.intensity = 0; eye.copy(this.camera.position);
    const wide = this.camera.aspect > 1.15, a = p.yaw + 0.7 + Math.sin(this.showAngle) * 0.35 + this.turn + this.showSpin, big = Math.max(0, v.spec.r - 0.42), d = (wide ? 8.2 : 14) + big * 6, cam = this.camera, rx = Math.cos(a), rz = -Math.sin(a), sh = wide ? 1.55 : 0;
    cam.position.set(p.x + Math.sin(a) * d, p.y + 2.1, p.z + Math.cos(a) * d); this.look.set(p.x - rx * sh, p.y + (wide ? 0.2 : -1.7) + big * 1.2, p.z - rz * sh); cam.lookAt(this.look); cam.fov = 42; cam.updateProjectionMatrix(); this.focus.set(p.x, p.y, p.z);
  }
  drive(dt) {
    const c = this.car, o = this.o, w = this.world, now = this.now(); if (this.fly) this.dinp = this.input.readDrone(); else { this.inp = this.input.read(); const on = this.inp.throttle > 0.3; if (on && !this.held) this.gas = now; this.held = on; }
    if (!this.paused) {
      if (o.mode === 'race') { const n = Math.ceil((o.startAt - now) / 1000); if (n !== this.count) { if (n >= 0 && n <= 3) this.sound.beep(n ? 440 : 880, n ? 0.18 : 0.5, 0.25); this.count = n; } }
      this.acc = Math.min(this.acc + dt, 0.1); while (this.acc >= DT) { this.step(); this.acc -= DT; }
      for (const e of this.ents.values()) this.sample(e, now, dt);
    }
    const f = this.acc / DT, mix = (p, s) => ({ x: lerp(p.x, s.x, f), y: lerp(p.y, s.y, f), z: lerp(p.z, s.z, f), yaw: p.yaw + wrapAngle(s.yaw - p.yaw) * f, pitch: s.pitch, roll: s.roll, vf: s.vf, steer: s.steer, brk: s.brk || s.hand, boosting: s.boosting, land: 0, ground: s.ground, yawRate: s.yawRate });
    const m = mix(this.prev, c), vdt = this.paused ? 0 : dt; m.land = this.view.landing || 0; this.view.landing = 0; this.view.update(m, vdt, w); this.view.root.visible = this.fly ? this.dcam === 1 : this.settings.camera !== 3;
    if (this.ghostView) { const on = !this.finished && now >= o.startAt, g = this.ghost.pose(now - this.lapStart), d = Math.hypot(g.x - c.x, g.z - c.z); this.ghostView.root.visible = on && d > 2.5; if (this.ghostView.root.visible) this.ghostView.update({ ...g, pitch: 0, roll: 0, steer: 0, brk: 0, land: 0, yawRate: 0 }, vdt, w); }
    for (const b of this.bots) b.view.update(mix(b.prev, b.c), vdt, w); for (const e of this.ents.values()) if (e.view.root.visible) e.view.update(e, vdt, w);
    if (!this.fly) this.wear(this.view, c, c.dmg, dt); for (const b of this.bots) this.wear(b.view, b.c, b.c.dmg, dt); for (const e of this.ents.values()) if (e.dmg) this.wear(e.view, e, e.dmg, dt);
    if (!this.paused) { if (!this.fly) this.trails('me', c, dt); for (const b of this.bots) this.trails(b.id, b.c, dt); for (const e of this.ents.values()) if (e.view.root.visible && !e.drone) this.trails(e.id, e, dt); }
    const still = this.paused || (this.finished && o.mode === 'race'), inside = !this.fly && !still && this.settings.camera === 2 && !(o.mode === 'race' && o.startAt - now > 700); if (!this.fly) this.view.inside(inside, m, vdt, w); const near = inside ? 0.07 : 0.3; if (this.camera.near !== near) { this.camera.near = near; this.camera.updateProjectionMatrix(); } this.isIn = inside;
    eye.copy(this.camera.position); if (still) { this.orbit(m, dt); this.view.root.visible = true; } else { this.orb = undefined; if (this.fly) this.pilot(m, c, dt); else this.chase(m, c, dt); } if (inside) { for (const b of this.bots) b.view.root.visible = true; } else this.clearView(m); this.aimLamp(m, this.fly ? 0 : 1.35, this.fly ? 30 : 17); this.aimGlow(m); if (inside) this.reflectRear(m);
    if (this.fly) this.focus.set(m.x + Math.sin(m.yaw) * 18, w.height(m.x, m.z), m.z + Math.cos(m.yaw) * 18); else this.focus.set(m.x, m.y, m.z);
    if (!this.paused) this.sound[this.fly ? 'fly' : 'update'](c, new Map([...this.bots.map((b) => [b.id, b.c]), ...this.ents]), this.camera.position, this.scenery.look);
    if (o.kind === 'net' && now - this.sent > 48) { this.sent = now; const r = (v, k = 100) => Math.round(v * k) / k; this.hooks.send([Math.round(now), r(c.x), r(c.y), r(c.z), r(c.yaw, 1e3), r(c.pitch, 1e3), r(c.roll, 1e3), r(c.vx), r(c.vz), r(c.steer), (c.thr > 0.1 ? 1 : 0) | (c.brk > 0.1 ? 2 : 0) | (c.hand ? 4 : 0) | (c.ground ? 0 : 8) | (c.boosting ? 16 : 0) | (c.dmg ? c.dmg.reduce((n, d, i) => n | (Math.round(d * 7) << (i * 3 + 5)), 0) : 0), r(c.prog, 10), this.lapN, r(c.slip)]); }
    if ((this.hudT += dt) > 0.08) { this.hudT = 0; this.hooks.onHud(this.hud(now)); }
  }
  /** Bends the bodywork to match the damage, throws parts when it gets worse, and lets a smashed front smoke. */
  wear(view, c, dmg, dt) {
    const s = Math.sin(c.yaw), q = Math.cos(c.yaw), at = (l, f) => [c.x + s * f + q * l, c.y + 0.6, c.z + q * f - s * l], zone = view.batter(dmg);
    if (zone >= 0) this.scraps.burst(...at(...[[0, 1.9], [0, -1.9], [0.9, 0.2], [-0.9, 0.2]][zone]), c.vx || 0, c.vz || 0, view.paint.color, 14);
    if (dmg[0] > 0.6 && !this.paused && Math.random() < dt * (dmg[0] > 0.85 ? 26 : 12)) { const R = Math.random, [x, y, z] = at((R() - 0.5) * 0.7, 1.4); this.smoke.puff(x, y + 0.3, z, (c.vx || 0) * 0.55 + R() - 0.5, 1.3 + R(), (c.vz || 0) * 0.55 + R() - 0.5, 1 + R(), 0.9 + R() * 0.6, view.isIn ? 0.13 : 0.42); }
  }
  pilot(m, c, dt) {
    const cam = this.camera, sp = Math.hypot(c.vx, c.vz); this.shake = Math.max(0, this.shake - dt * 2.6);
    if (this.dcam) { const s = Math.sin(m.yaw), q = Math.cos(m.yaw), x = m.x - s * 3.4, z = m.z - q * 3.4; cam.position.set(x, Math.max(m.y + 1.1, this.world.height(x, z) + 0.6), z); this.look.set(m.x + s * 3, m.y + 0.2, m.z + q * 3); cam.lookAt(this.look); }
    else { cam.position.set(m.x, m.y + 0.12, m.z); cam.rotation.order = 'YXZ'; cam.rotation.set(m.pitch * 0.42 + 0.05 + Math.sin(this.t * 77) * this.shake * 0.05, m.yaw + Math.PI, -m.roll * 0.85 + Math.sin(this.t * 61) * this.shake * 0.07); }
    cam.fov += ((this.dcam ? 62 : 84) + clamp(sp / 65, 0, 1) * 14 - cam.fov) * Math.min(1, dt * 5); cam.updateProjectionMatrix();
  }
  chase(m, c, dt) {
    const cam = this.camera, mode = this.settings.camera, sp = Math.hypot(c.vx, c.vz), dir = sp > 5 && c.vf > 0 ? Math.atan2(c.vx, c.vz) : m.yaw, w = this.world, tall = cam.aspect < 0.9, big = Math.max(0, c.spec.r - 0.42);
    this.camYaw += wrapAngle(m.yaw + wrapAngle(dir - m.yaw) * 0.55 - this.camYaw) * Math.min(1, dt * 5.5); this.shake = Math.max(0, this.shake - dt * 2.6);
    const [d, h, a, fov] = mode === 3 ? [0, 0, 0, 72] : mode === 2 ? [6.9, 2.9, 3.4, tall ? 74 : 60] : mode === 1 ? [10.5, 7.4, 3, 50] : [(tall ? 8.6 : 6.9) + big * 4.5, (tall ? 4 : 2.9) + big * 3, 3.4, 56], s = Math.sin(this.camYaw), q = Math.cos(this.camYaw);
    // glance into the corner, and let rough ground reach the camera
    this.peek = lerp(this.peek || 0, clamp(c.yawRate * 0.16 + c.steer * 0.05, -0.24, 0.24), Math.min(1, dt * 5)); const ls = Math.sin(this.camYaw + this.peek), lq = Math.cos(this.camYaw + this.peek);
    if (c.off && c.ground && !this.paused) this.shake = Math.max(this.shake, clamp(sp / 45, 0, 1) * 0.16);
    if (mode === 3) { cam.position.set(m.x + Math.sin(m.yaw) * 0.35, m.y + 1.42, m.z + Math.cos(m.yaw) * 0.35); this.look.set(m.x + Math.sin(m.yaw) * 12, m.y + 1.0 + Math.sin(m.pitch) * 11, m.z + Math.cos(m.yaw) * 12); }
    else {
      const x = m.x - s * d, z = m.z - q * d, y = Math.max(m.y + h, w.height(x, z) + 1.1); if (!this.camPos) this.camPos = new THREE.Vector3(x, y, z); this.camPos.x = x; this.camPos.z = z; this.camPos.y += (y - this.camPos.y) * Math.min(1, dt * 7); cam.position.copy(this.camPos); this.look.set(m.x + ls * a, m.y + 1, m.z + lq * a);
    }
    const left = this.o.mode === 'race' ? (this.o.startAt - this.now()) / 1000 : 0;
    if (left > 0.7) { // before the start the camera walks round from the front of the car
      const k = clamp((left - 0.7) / Math.max(1, Math.min(4, this.sweep / 1000) - 0.7), 0, 1), e = k * k * (3 - 2 * k), A = m.yaw + Math.PI - e * 2.75, D = lerp(6.9, 8.6, e), x = m.x + Math.sin(A) * D, z = m.z + Math.cos(A) * D;
      cam.position.set(x, Math.max(m.y + lerp(2.9, 4.2, e), w.height(x, z) + 0.5), z); this.look.set(m.x + Math.sin(m.yaw) * 3.4 * (1 - e), m.y + lerp(1, 0.75, e), m.z + Math.cos(m.yaw) * 3.4 * (1 - e)); this.view.root.visible = true;
    }
    if (this.isIn) { this.view.cabin.view(cam, this.view.body, dt, this.peek * 1.15, this.shake, this.t); cam.fov += (fov + clamp(sp / 48, 0, 1) * 6 + (c.boosting ? 6 : 0) - cam.fov) * Math.min(1, dt * (Math.abs(cam.fov - fov) > 16 ? 30 : 4)); cam.updateProjectionMatrix(); return; }
    if (this.shake) { const k = this.shake * 0.16; cam.position.x += Math.sin(this.t * 71) * k; cam.position.y += Math.sin(this.t * 83) * k; }
    cam.lookAt(this.look); cam.fov += (fov + clamp(sp / 48, 0, 1) * 13 + (c.boosting ? 9 : 0) - cam.fov) * Math.min(1, dt * 4); cam.updateProjectionMatrix();
  }

  /** The corner's real shape seen from above, entry pointing up, fitted to a 100 by 86 box. */
  bend(k) {
    const w = this.world, i0 = Math.round((k.start - 14) / w.ds), n = Math.max(4, Math.round((k.end - k.start + 30) / w.ds)), at = (i) => ((i % w.n) + w.n) % w.n, a = at(i0), tx = w.tx[a], tz = w.tz[a], p = [];
    for (let j = 0; j <= 22; j++) { const i = at(i0 + Math.round((j / 22) * n)), dx = w.x[i] - w.x[a], dz = w.z[i] - w.z[a]; p.push([-(dx * tz - dz * tx), -(dx * tx + dz * tz)]); }
    const X = p.map((q) => q[0]), Y = p.map((q) => q[1]), x0 = Math.min(...X), x1 = Math.max(...X), y0 = Math.min(...Y), y1 = Math.max(...Y), s = Math.min(100 / Math.max(1, x1 - x0), 86 / Math.max(1, y1 - y0));
    return p.map(([x, y]) => [(x - (x0 + x1) / 2) * s, (y - (y0 + y1) / 2) * s]);
  }
  /** Hides any car that sits between the camera and yours. */
  clearView(m) {
    const p = this.camera.position, dx = m.x - p.x, dz = m.z - p.z, L = Math.hypot(dx, dz) || 1, inWay = (q) => { const x = q.x - p.x, z = q.z - p.z, a = (x * dx + z * dz) / L, s = Math.abs(x * dz - z * dx) / L; return Math.hypot(x, z) < 2.6 || (a > -1 && a < L - 2.2 && s < 1.7); };
    for (const b of this.bots) b.view.root.visible = this.fly || !inWay(b.c); if (!this.fly) for (const e of this.ents.values()) if (!e.drone && e.buf.length && inWay(e)) e.view.root.visible = false;
  }
  /** Slow walk around the car while the game is paused. */
  orbit(m, dt) {
    const cam = this.camera; this.orb = (this.orb ?? m.yaw + 2.5) + dt * 0.16; const d = this.fly ? 2.8 : 6.2 + this.car.spec.r * 3, x = m.x + Math.sin(this.orb) * d, z = m.z + Math.cos(this.orb) * d, side = cam.aspect > 1.2 ? d * 0.24 : 0;
    cam.position.set(x, Math.max(m.y + (this.fly ? 0.6 : 1.5), this.world.height(x, z) + 0.5), z); this.look.set(m.x - Math.cos(this.orb) * side, m.y + (this.fly ? -0.3 : -0.35), m.z + Math.sin(this.orb) * side); cam.rotation.order = 'XYZ'; cam.lookAt(this.look); cam.fov = 48; cam.updateProjectionMatrix();
  }

  standings() {
    const L = this.world.length, rows = [...(this.fly ? [] : [{ id: 'me', name: this.o.profile.name || 'You', prog: this.car.prog, fin: this.finished, me: true, car: this.o.profile.car }]), ...this.bots.map((b) => ({ id: b.id, name: b.name, prog: b.c.prog, fin: b.fin, car: b.carId })), ...[...this.ents.values()].filter((e) => !e.drone).map((e) => ({ id: e.id, name: e.name, prog: e.prog, fin: e.prog >= this.o.laps * L ? 1e9 - e.prog : 0 }))];
    return rows.sort((a, b) => (a.fin && b.fin ? a.fin - b.fin : a.fin ? -1 : b.fin ? 1 : b.prog - a.prog));
  }
  hud(now) {
    const c = this.car, w = this.world, o = this.o, s = ((c.prog % w.length) + w.length) % w.length; let next = null;
    for (const k of w.corners) { let d = k.start - s; if (d < -(k.end - k.start) * 0.4) d += w.length; if (c.dist < 30 && d < 170 && (!next || d < next.d)) next = { d, dir: k.dir, grade: k.grade, id: k.start, line: (k.line ||= this.bend(k)) }; }
    if (this.fly) {
      let near = null; for (const t of this.cars()) { const d = Math.hypot(t.x - c.x, t.y - c.y, t.z - c.z); if (!near || d < near.d) near = { d, name: t.name }; }
      return { drone: true, mode: o.mode, kmh: Math.round(Math.hypot(c.vx, c.vy, c.vz) * 3.6), alt: Math.round(c.alt), near, tilt: c.pitch, roll: c.roll, fpv: !this.dcam, count: o.mode === 'race' ? Math.ceil((o.startAt - now) / 1000) : -9, time: o.mode === 'race' ? Math.max(0, now - o.startAt) : 0, order: o.mode === 'race' ? this.standings() : null, dots: [{ x: c.x, z: c.z, me: true }, ...this.cars().map((e) => ({ x: e.x, z: e.z }))] };
    }
    let jump = null; for (const j of w.jumps) { let d = j - s; if (d < 0) d += w.length; if (c.dist < 30 && d < 130) jump = d; }
    const back = c.vf > 5 && Math.sin(c.yaw) * w.tx[c.idx] + Math.cos(c.yaw) * w.tz[c.idx] < -0.5, race = o.mode === 'race', order = race ? this.standings() : null; let gap = null, split = null;
    if (race) {
      this.overtakes(order); const i = order.findIndex((r) => r.me), v = Math.max(12, Math.abs(c.vf)), G = (r) => r && !r.fin && r.prog > -1e8 ? { name: r.name, s: Math.abs(r.prog - c.prog) / v } : null; if (now > o.startAt + 2000 && !this.finished) gap = { front: G(order[i - 1]), back: G(order[i + 1]) };
      if (this.ghost && !this.finished && now - this.lapStart > 1500) split = (now - this.lapStart - this.ghost.timeAt(c.prog - this.lapN * w.length)) / 1000;
    }
    return { mode: o.mode, kmh: Math.round(Math.abs(c.vf) * 3.6), ...gearing(c.vf, c.spec.top), dmg: c.dmg.some((d) => d > 0.07) ? c.dmg.map((d) => Math.round(d * 7) / 7) : null, boost: c.boost, boosting: c.boosting, draft: c.draft > 0.3, count: race ? Math.ceil((o.startAt - now) / 1000) : -9, time: race ? Math.max(0, this.finished || now - o.startAt) : 0, lap: Math.min(this.lapN + 1, o.laps), laps: o.laps, best: this.lapBest, finished: this.finished, order, gap, split, feed: this.feed.filter((f) => this.t - f.at < 2.4), next, jump, back: back && race, off: c.dist > 26 && race, wet: c.wet,
      drift: race ? null : { cur: Math.round(this.drift.cur), best: this.drift.best, last: this.t - (this.drift.lastAt ?? -9) < 2 ? this.drift.last : 0 }, dots: [{ x: c.x, z: c.z, me: true }, ...this.bots.map((b) => ({ x: b.c.x, z: b.c.z })), ...[...this.ents.values()].filter((e) => e.buf.length).map((e) => ({ x: e.x, z: e.z }))] };
  }
  talking(map) { for (const e of this.ents.values()) e.view.setTalking(!!map[e.id]); this.sound.duck(this.settings.duck !== false && Object.keys(map).some((id) => id !== this.o?.me)); }
  dispose() { this.stop(); this.r.setAnimationLoop(null); this.ro.disconnect(); this.input.dispose(); this.show?.dispose(); this.scenery?.root.removeFromParent(); this.scenery?.dispose(); this.dust.dispose(); this.smoke.dispose(); this.scraps.dispose(); this.skids.dispose(); this.pass.dispose(); this.mrt?.dispose(); this.env?.dispose(); this.pmrem?.dispose(); this.r.dispose(); this.sound.ctx?.close(); }
}

import { randomBytes, randomInt } from 'node:crypto';

export const MAP_IDS = ['dustbone', 'greenmoor', 'rainwood', 'pinefall', 'whitepass', 'frostlake', 'northlight', 'stormgap'];
export const CAR_IDS = ['kestrel', 'otter', 'badger', 'pip', 'heron', 'lynx', 'mule', 'locust', 'vortex', 'condor', 'goliath', 'hornet', 'comet', 'scrapjaw', 'thunderjet'];
export const MAX_PLAYERS = 8;
const COUNTDOWN = 5500, FINISH_WINDOW = 60000, RESULTS_TIME = 15000, MIN_LAP = 45000;
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

const str = (v, max, fallback) => (typeof v === 'string' && v.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, max)) || fallback;
const int = (v, a, b, d) => (Number.isFinite(+v) && v !== null ? Math.min(b, Math.max(a, Math.round(+v))) : d);
const color = (v, d) => (/^#[0-9a-f]{6}$/i.test(v) ? v : d);

export const cleanProfile = (p = {}, old = {}) => ({
  name: str(p?.name, 16, old.name || 'Driver'),
  car: CAR_IDS.includes(p?.car) ? p.car : old.car || 'kestrel',
  color: color(p?.color, old.color || '#b3202a'),
  number: int(p?.number, 0, 99, old.number ?? 7),
});

export class Room {
  constructor(manager, code, opts = {}) {
    this.m = manager; this.code = code; this.players = new Map();
    this.name = str(opts.name, 28, 'Open road'); this.isPublic = opts.isPublic !== false;
    this.max = int(opts.max, 2, MAX_PLAYERS, MAX_PLAYERS);
    this.mode = opts.mode === 'cruise' ? 'cruise' : 'race';
    this.map = MAP_IDS.includes(opts.map) ? opts.map : 'dustbone';
    this.laps = int(opts.laps, 1, 5, 2);
    this.phase = 'lobby'; this.host = null; this.startAt = 0; this.timers = {}; this.results = [];
  }
  emit(ev, data) { this.m.io.to(this.code).emit(ev, data); }
  timer(name, ms, fn) { clearTimeout(this.timers[name]); this.timers[name] = setTimeout(() => { delete this.timers[name]; fn(); }, ms); }
  clear(...names) { for (const n of names.length ? names : Object.keys(this.timers)) { clearTimeout(this.timers[n]); delete this.timers[n]; } }

  view() {
    return {
      code: this.code, name: this.name, isPublic: this.isPublic, max: this.max, mode: this.mode, map: this.map, laps: this.laps,
      phase: this.phase, host: this.host, startAt: this.startAt, results: this.results,
      players: [...this.players.values()].map((p) => ({ id: p.id, name: p.name, car: p.car, color: p.color, number: p.number, ready: p.ready, driving: p.driving, role: p.role, slot: p.slot, online: p.online, mic: p.mic, drift: p.drift, lap: p.lap, finished: p.finish > 0 })),
    };
  }
  sync() { this.emit('room', this.view()); this.m.listChanged(); }

  add(socket, profile) {
    const p = { id: randomBytes(6).toString('hex'), token: randomBytes(16).toString('hex'), socket: socket.id, ...cleanProfile(profile), ready: false, driving: false, role: 'car', online: true, mic: false, slot: 0, drift: 0, lap: 0, lapAt: 0, finish: 0, best: 0, state: null };
    const used = new Set([...this.players.values()].map((q) => q.slot)); while (used.has(p.slot)) p.slot++;
    this.players.set(p.id, p); this.host ??= p.id; this.clear('empty');
    return p;
  }
  drop(id) { // connection lost: hold the seat briefly so a phone blip does not end the race
    const p = this.players.get(id); if (!p) return;
    p.online = false; p.state = null; p.mic = false;
    if (this.host === id) this.pickHost();
    this.timer(`gone:${id}`, 20000, () => this.remove(id)); this.sync(); this.checkEnd();
  }
  resume(id, socketId) { const p = this.players.get(id); p.online = true; p.socket = socketId; this.clear(`gone:${id}`); this.host ??= id; return p; }
  remove(id) {
    if (!this.players.delete(id)) return;
    this.clear(`gone:${id}`); if (this.host === id) this.pickHost();
    if (!this.players.size) { this.clear(); this.phase = 'lobby'; this.m.rooms.delete(this.code); this.m.listChanged(); return; }
    this.sync(); this.checkEnd();
  }
  pickHost() { this.host = [...this.players.values()].find((p) => p.online)?.id ?? null; }

  configure(id, o = {}) {
    if (id !== this.host || this.phase !== 'lobby') return 'Only the host can change this, and only in the lobby.';
    if (o.mode) this.mode = o.mode === 'cruise' ? 'cruise' : 'race';
    if (MAP_IDS.includes(o.map)) this.map = o.map;
    if (o.laps !== undefined) this.laps = int(o.laps, 1, 5, this.laps);
    if (o.isPublic !== undefined) this.isPublic = !!o.isPublic;
    for (const p of this.players.values()) p.ready = false;
    this.sync();
  }
  start(id) {
    if (id !== this.host) return 'Only the host can start.';
    if (this.phase !== 'lobby') return 'Already started.';
    const live = [...this.players.values()].filter((p) => p.online);
    if (this.mode === 'race') {
      const waiting = live.filter((p) => !p.ready && p.id !== this.host);
      if (waiting.length) return `Waiting for ${waiting.map((p) => p.name).join(', ')} to ready up.`;
    }
    if (this.mode === 'race' && !live.some((p) => p.role === 'car')) return 'Someone has to drive. Switch at least one player from drone to car.';
    this.results = [];
    const mixed = [...live].sort(() => Math.random() - 0.5); // cars take the grid, drones hover behind it
    [...mixed.filter((p) => p.role === 'car'), ...mixed.filter((p) => p.role !== 'car')].forEach((p, slot) => Object.assign(p, { slot, driving: true, lap: 0, finish: 0, best: 0, drift: 0, state: null }));
    if (this.mode === 'cruise') this.phase = 'cruise';
    else {
      this.phase = 'countdown'; this.startAt = Date.now() + COUNTDOWN;
      this.timer('go', COUNTDOWN, () => { this.phase = 'racing'; for (const p of this.players.values()) p.lapAt = this.startAt; this.sync(); });
    }
    this.sync();
  }
  drive(id) { // drop into a cruise that is already rolling
    const p = this.players.get(id); if (this.phase !== 'cruise' || !p) return 'Nothing to join yet.';
    p.driving = true; p.drift = 0; this.sync();
  }
  setRole(id, role) {
    const p = this.players.get(id); if (p.driving && this.phase !== 'cruise') return 'You can switch between car and drone once this race is over.';
    p.role = role === 'drone' ? 'drone' : 'car'; p.state = null; this.sync();
  }
  lap(id, n) {
    const p = this.players.get(id), now = Date.now();
    if (this.phase !== 'racing' || !p?.driving || p.role !== 'car' || p.finish || n !== p.lap + 1 || now - p.lapAt < this.m.minLap) return;
    const t = now - p.lapAt; p.lap = n; p.lapAt = now; p.best = p.best ? Math.min(p.best, t) : t;
    if (n >= this.laps) {
      p.finish = now - this.startAt; this.results.push({ id, name: p.name, car: p.car, color: p.color, number: p.number, time: p.finish, best: p.best });
      if (this.results.length === 1) { this.endsAt = now + FINISH_WINDOW; this.timer('end', FINISH_WINDOW, () => this.finish()); }
      this.emit('finish', { id, name: p.name, place: this.results.length, time: p.finish, endsAt: this.endsAt });
    }
    this.sync(); this.checkEnd();
  }
  checkEnd() {
    if (this.phase === 'racing' || this.phase === 'countdown') { 
      // someone offline still holds their seat until remove(), so a shared hiccup cannot end the race
      if (![...this.players.values()].some((p) => p.driving && p.role === 'car' && !p.finish)) this.finish();
    }
    else if (this.phase === 'cruise' && ![...this.players.values()].some((p) => p.driving)) this.toLobby();
  }
  finish() {
    if (this.phase !== 'racing' && this.phase !== 'countdown') return;
    this.clear('end', 'go'); this.phase = 'results';
    for (const p of this.players.values()) if (p.driving && p.role === 'car' && !p.finish) this.results.push({ id: p.id, name: p.name, car: p.car, color: p.color, number: p.number, time: 0, best: p.best });
    this.timer('lobby', RESULTS_TIME, () => this.toLobby()); this.sync();
  }
  toLobby() {
    this.clear('end', 'go', 'lobby'); this.phase = 'lobby'; this.startAt = 0;
    for (const p of this.players.values()) Object.assign(p, { ready: false, driving: false, state: null, lap: 0, finish: 0 });
    this.sync();
  }
  tick(now) {
    const out = {}; let any = false;
    for (const p of this.players.values()) if (p.driving && p.state) { out[p.id] = p.state; p.state = null; any = true; }
    if (any) this.m.io.to(this.code).volatile.emit('s', now, out);
  }
}

export class RoomManager {
  constructor(io, { minLap = MIN_LAP } = {}) { this.io = io; this.rooms = new Map(); this.minLap = minLap; this.dirty = false; }
  create(opts) {
    let code; do code = Array.from({ length: 5 }, () => LETTERS[randomInt(LETTERS.length)]).join(''); while (this.rooms.has(code));
    const r = new Room(this, code, opts); this.rooms.set(code, r); return r;
  }
  listChanged() { if (this.dirty) return; this.dirty = true; setTimeout(() => { this.dirty = false; this.io.to('browse').emit('rooms', this.list()); }, 300).unref?.(); }
  list() { return [...this.rooms.values()].filter((r) => r.isPublic && r.players.size).slice(0, 50).map((r) => ({ code: r.code, name: r.name, mode: r.mode, map: r.map, phase: r.phase, count: r.players.size, max: r.max })); }
  tick() { const now = Date.now(); for (const r of this.rooms.values()) if (r.phase !== 'lobby') r.tick(now); }
}

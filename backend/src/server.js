import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { RoomManager, cleanProfile } from './rooms.js';

const list = (v) => (v || '').split(',').map((s) => s.trim().replace(/\/$/, '')).filter(Boolean);

/** Exact origins, or a wildcard such as https://*.vercel.app for preview deployments. */
export function originAllowed(origin, allowed) {
  if (!allowed.length || !origin) return true;
  return allowed.some((a) => a === origin || (a.includes('*') && new RegExp(`^${a.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[a-z0-9-]+')}$`, 'i').test(origin)));
}
export function iceServers(env) {
  const out = [{ urls: list(env.STUN_URLS).length ? list(env.STUN_URLS) : ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
  if (env.TURN_URLS) out.push({ urls: list(env.TURN_URLS), username: env.TURN_USERNAME || '', credential: env.TURN_CREDENTIAL || '' });
  return out;
}
/** Token bucket: true while the caller is within `rate` per second. */
function limiter(rate, burst = rate * 2) {
  let t = Date.now(), n = burst;
  return () => { const now = Date.now(); n = Math.min(burst, n + ((now - t) / 1000) * rate); t = now; return n >= 1 && (n -= 1, true); };
}

export function start({ port = 0, env = process.env, minLap } = {}) {
  const allowed = list(env.CLIENT_ORIGIN);
  const http = createServer((req, res) => {
    const ok = req.url === '/' || req.url.startsWith('/health');
    res.writeHead(ok ? 200 : 404, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
    res.end(JSON.stringify(ok ? { ok: true, rooms: manager.rooms.size, uptime: Math.round(process.uptime()) } : { error: 'not found' }));
  });
  const io = new Server(http, {
    cors: { origin: (o, cb) => cb(null, originAllowed(o, allowed)) },
    allowRequest: (req, cb) => cb(null, originAllowed(req.headers.origin, allowed)),
    maxHttpBufferSize: 64 * 1024, pingInterval: 10000, pingTimeout: 12000,
  });
  const manager = new RoomManager(io, { minLap });

  io.on('connection', (socket) => {
    let room = null, me = null;
    const okState = limiter(32), okMisc = limiter(10, 30), okSignal = limiter(40, 300), okChat = limiter(1, 5);
    const on = (ev, limit, fn) => socket.on(ev, (...a) => {
      const ack = typeof a.at(-1) === 'function' ? a.pop() : () => {};
      if (!limit()) return ack({ error: 'Slow down a little.' });
      try { fn(a[0], ack); } catch (e) { console.error(ev, e); ack({ error: 'Something went wrong on the server.' }); }
    });
    const guard = (fn) => (d, ack) => { if (!room || !me) return ack({ error: 'You are not in a room.' }); const err = fn(d, ack); ack(err ? { error: err } : { ok: true }); };
    const enter = (r, p, ack) => {
      room = r; me = p; socket.leave('browse'); socket.join(r.code);
      ack({ ok: true, id: p.id, token: p.token, ice: iceServers(env), room: r.view() }); r.sync();
    };
    const exit = () => { if (!room) return; const r = room, id = me.id; socket.leave(r.code); room = me = null; r.remove(id); };

    on('clock', okMisc, (_, ack) => ack(Date.now()));
    on('browse', okMisc, (_, ack) => { socket.join('browse'); ack({ rooms: manager.list() }); });
    on('create', okMisc, (d, ack) => {
      if (manager.rooms.size >= 500) return ack({ error: 'The server is full right now. Try again in a minute.' });
      exit(); const r = manager.create(d?.room || {}); enter(r, r.add(socket, d?.profile), ack);
    });
    on('join', okMisc, (d, ack) => {
      const r = manager.rooms.get(String(d?.code || '').toUpperCase().trim());
      if (!r) return ack({ error: 'No room with that code. It may have closed.', gone: true });
      const back = d.token && [...r.players.values()].find((p) => p.token === d.token);
      if (back) {
        if (room && (room !== r || me !== back)) exit();
        const old = io.sockets.sockets.get(back.socket); r.resume(back.id, socket.id);
        if (old && old.id !== socket.id) { old.data.replaced = true; old.disconnect(true); }
        return enter(r, back, ack);
      }
      if (r.players.size >= r.max) return ack({ error: 'That room is full.' });
      exit(); enter(r, r.add(socket, d.profile), ack);
    });
    on('leave', okMisc, (_, ack) => { exit(); ack({ ok: true }); });
    on('profile', okMisc, guard((d) => { if (me.driving) return 'Change cars back in the lobby.'; Object.assign(me, cleanProfile(d, me)); room.sync(); }));
    on('ready', okMisc, guard((v) => { me.ready = !!v; room.sync(); }));
    on('role', okMisc, guard((r) => room.setRole(me.id, r)));
    on('mic', okMisc, guard((v) => { me.mic = !!v; room.sync(); }));
    on('configure', okMisc, guard((d) => room.configure(me.id, d || {})));
    on('start', okMisc, guard(() => room.start(me.id)));
    on('drive', okMisc, guard(() => room.drive(me.id)));
    on('lap', okMisc, guard((n) => { room.lap(me.id, n); }));
    on('drift', okMisc, guard((n) => { if (room.phase === 'cruise' && Number.isFinite(n) && n > me.drift && n < 1e6) { me.drift = Math.round(n); room.sync(); } }));
    on('lobby', okMisc, guard(() => { if (me.id !== room.host) return 'Only the host can bring everyone back.'; if (room.phase !== 'lobby') room.toLobby(); }));
    on('park', okMisc, guard(() => { me.driving = false; me.state = null; room.sync(); room.checkEnd(); }));
    on('kick', okMisc, guard((id) => {
      if (me.id !== room.host || id === me.id) return 'Only the host can remove players.';
      const p = room.players.get(id); if (!p) return; const s = io.sockets.sockets.get(p.socket);
      if (s) { s.emit('kicked'); s.data.kick?.(); } else room.remove(id);
    }));
    on('chat', okChat, guard((t) => { const text = typeof t === 'string' ? t.trim().slice(0, 160) : ''; if (text) room.emit('chat', { id: me.id, name: me.name, text, at: Date.now() }); }));
    on('s', okState, (d) => { if (me?.driving && Array.isArray(d) && d.length === 14 && d.every(Number.isFinite)) me.state = d; });
    on('signal', okSignal, (d) => { const p = room?.players.get(d?.to); if (p?.online && p !== me) io.to(p.socket).emit('signal', { from: me.id, data: d.data }); });
    socket.data.kick = exit;
    socket.on('disconnect', () => { if (room && !socket.data.replaced) room.drop(me.id); });
  });

  const loop = setInterval(() => manager.tick(), 50);
  return new Promise((ok) => http.listen(port, () => ok({ port: http.address().port, io, manager, close: () => { clearInterval(loop); for (const r of manager.rooms.values()) r.clear(); return io.close(); } })));
}

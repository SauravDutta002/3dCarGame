import test from 'node:test';
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';
import { start, originAllowed, iceServers } from '../src/server.js';

const srv = await start({ env: {}, minLap: 50 });
const socks = [];
const client = async () => { const s = io(`http://localhost:${srv.port}`, { transports: ['websocket'], forceNew: true, reconnection: false }); socks.push(s); s.on('room', (r) => (s.room = r)); await new Promise((r) => s.on('connect', r)); return s; };
const ask = (s, ev, d) => new Promise((r) => s.emit(ev, d, r));
const until = async (fn, ms = 8000) => { const t = Date.now(); while (!fn()) { if (Date.now() - t > ms) throw new Error('timed out: ' + fn); await new Promise((r) => setTimeout(r, 15)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
test.after(() => { socks.forEach((s) => s.close()); return srv.close(); });

test('rooms: create, browse, join, full, bad code', async () => {
  const [a, b, c, d] = await Promise.all([client(), client(), client(), client()]);
  await ask(c, 'browse', 0); let pushed; c.on('rooms', (r) => (pushed = r));
  const made = await ask(a, 'create', { room: { name: 'Crew <b>', max: 2, mode: 'race', map: 'rainwood', laps: 99 }, profile: { name: 'Ana', car: 'lynx' } });
  assert.match(made.room.code, /^[A-Z]{5}$/); assert.equal(made.room.laps, 5); assert.equal(made.room.name, 'Crew b');
  await until(() => pushed?.some((r) => r.code === made.room.code));
  assert.ok((await ask(b, 'join', { code: made.room.code.toLowerCase(), profile: { name: 'Bo', car: 'nope' } })).ok);
  await until(() => a.room.players.length === 2); assert.equal(a.room.players[1].car, 'kestrel');
  assert.match((await ask(d, 'join', { code: made.room.code })).error, /full/);
  assert.match((await ask(d, 'join', { code: 'ZZZZZ' })).error, /No room/);
  assert.match((await ask(b, 'configure', { laps: 1 })).error, /host/);
  assert.ok(!JSON.stringify(a.room).includes(made.token), 'resume tokens stay private');
  a.close(); await until(() => b.room.host === b.room.players.find((p) => p.name === 'Bo').id);
});

test('race: ready gate, countdown, relay, laps, results', async () => {
  const [a, b] = await Promise.all([client(), client()]);
  const A = await ask(a, 'create', { room: { mode: 'race', laps: 2, isPublic: false }, profile: { name: 'A' } });
  const B = await ask(b, 'join', { code: A.room.code, profile: { name: 'B' } });
  assert.match((await ask(a, 'start', 0)).error, /Waiting for B/);
  await ask(b, 'ready', true); assert.ok((await ask(a, 'start', 0)).ok);
  await until(() => a.room.phase === 'countdown'); const lead = a.room.startAt - Date.now(); assert.ok(lead > 4500 && lead < 5600);
  await ask(a, 'lap', 1);
  await until(() => a.room.phase === 'racing'); assert.ok(Math.abs(Date.now() - a.room.startAt) < 120);
  assert.equal(a.room.players[0].lap, 0, 'laps before the green light are ignored');
  let got; b.on('s', (t, m) => (got = m)); a.emit('s', Array(14).fill(1)); await until(() => got?.[A.id]); assert.equal(got[A.id].length, 14);
  a.emit('s', ['x']); a.emit('s', { evil: 1 });
  await sleep(60); await ask(a, 'lap', 2); await ask(a, 'lap', 1); await ask(a, 'lap', 2); assert.equal(a.room.players[0].lap, 1, 'skipped and too-fast laps are refused');
  await sleep(60); await ask(a, 'lap', 2); await until(() => a.room.results.length === 1); assert.equal(a.room.phase, 'racing');
  await ask(b, 'lap', 1); await sleep(60); await ask(b, 'lap', 2); await until(() => a.room.phase === 'results');
  assert.deepEqual(a.room.results.map((r) => r.id), [A.id, B.id]); assert.ok(a.room.results[0].time <= a.room.results[1].time);
  await ask(a, 'lobby', 0); await until(() => b.room.phase === 'lobby');
});

test('cruise: late drop-in, drift scores, voice signalling, chat, reconnect, kick', async () => {
  const [a, b, out] = await Promise.all([client(), client(), client()]);
  const A = await ask(a, 'create', { room: { mode: 'cruise' }, profile: { name: 'A' } }); await ask(a, 'start', 0);
  const B = await ask(b, 'join', { code: A.room.code, profile: { name: 'B' } }); assert.equal(B.room.phase, 'cruise');
  await ask(b, 'drive', 0); await until(() => a.room.players.every((p) => p.driving)); assert.notEqual(a.room.players[0].slot, a.room.players[1].slot);
  await ask(b, 'drift', 900); await ask(b, 'drift', 100); await until(() => a.room.players[1].drift === 900);
  let sig, leaked; b.on('signal', (s) => (sig = s)); out.on('signal', () => (leaked = true));
  a.emit('signal', { to: B.id, data: { sdp: 'x' } }); out.emit('signal', { to: B.id, data: 'spoof' }); await until(() => sig); await sleep(50);
  assert.deepEqual(sig, { from: A.id, data: { sdp: 'x' } }); assert.ok(!leaked);
  let msg; a.on('chat', (m) => (msg = m)); await ask(b, 'chat', ' hi '); await until(() => msg); assert.equal(msg.text, 'hi');
  b.close(); await until(() => a.room.players[1].online === false);
  const b2 = await client(), R = await ask(b2, 'join', { code: A.room.code, token: B.token }); assert.equal(R.id, B.id);
  await until(() => a.room.players.length === 2 && a.room.players[1].online);
  let kicked; b2.on('kicked', () => (kicked = true)); await ask(a, 'kick', B.id); await until(() => kicked && a.room.players.length === 1);
});

test('a race survives everyone dropping at once', async () => {
  const a = await client(), A = await ask(a, 'create', { room: { mode: 'race' }, profile: { name: 'A' } }); await ask(a, 'start', 0);
  a.close(); await until(() => srv.manager.rooms.get(A.room.code).players.get(A.id).online === false);
  const a2 = await client(), R = await ask(a2, 'join', { code: A.room.code, token: A.token });
  assert.equal(R.room.phase, 'countdown'); assert.equal(R.room.host, A.id); assert.ok(R.room.players[0].driving);
});

test('drone pilots fly along without racing', async () => {
  const [a, b] = await Promise.all([client(), client()]), A = await ask(a, 'create', { room: { mode: 'race', laps: 1, map: 'northlight' }, profile: { name: 'Car' } }), B = await ask(b, 'join', { code: A.room.code, profile: { name: 'Fly' } });
  assert.equal(A.room.map, 'northlight'); await ask(a, 'role', 'drone'); await ask(b, 'role', 'drone'); await ask(b, 'ready', true);
  assert.match((await ask(a, 'start', 0)).error, /has to drive/); await ask(a, 'role', 'car'); assert.ok((await ask(a, 'start', 0)).ok);
  await until(() => b.room.phase === 'racing'); const of = (id) => b.room.players.find((p) => p.id === id); assert.equal(of(A.id).slot, 0); assert.equal(of(B.id).role, 'drone');
  assert.match((await ask(b, 'role', 'car')).error, /once this race/); await sleep(60); await ask(b, 'lap', 1); assert.equal(b.room.results.length, 0);
  let seen; a.on('s', (t, m) => { if (m[B.id]) seen = m[B.id]; }); b.emit('s', Array(14).fill(2)); await until(() => seen);
  await ask(a, 'lap', 1); await until(() => b.room.phase === 'results'); assert.deepEqual(b.room.results.map((r) => r.name), ['Car']);
});

test('origins and ICE config', () => {
  assert.ok(originAllowed('https://x-git-1.vercel.app', ['https://*.vercel.app'])); assert.ok(!originAllowed('https://evil.com/.vercel.app', ['https://*.vercel.app']));
  assert.ok(!originAllowed('https://a.com', ['https://b.com'])); assert.equal(iceServers({ TURN_URLS: 'turn:a, turns:b', TURN_USERNAME: 'u' })[1].urls.length, 2);
});

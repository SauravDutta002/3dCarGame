import { io } from 'socket.io-client';
import { get, set, toast } from '../store.js';
import { Voice } from './voice.js';

const URL = (import.meta.env.VITE_SERVER_URL || (import.meta.env.DEV ? `http://${location.hostname}:3001` : '')).replace(/\/$/, '');
let sock = null, seat = null;
export const net = { game: null, offset: 0, configured: !!URL };

export const voice = new Voice((to, data) => sock?.emit('signal', { to, data }), (p) => { set((s) => ({ voice: { ...s.voice, ...p } })); if (p.talking) net.game?.talking(p.talking); if (p.error) { toast(p.error); sock?.emit('mic', false); } });

/** Free hosting sleeps when idle, so the first connection may take most of a minute. */
export function connect() {
  if (sock || !URL) return; set({ net: 'connecting' });
  sock = io(URL, { transports: ['websocket', 'polling'], reconnectionDelayMax: 4000, timeout: 20000 }); net.sock = sock;
  sock.on('connect', async () => {
    set({ net: 'online' }); syncClock(); const r = await ask('browse'); if (r.rooms) set({ rooms: r.rooms });
    if (seat) { const b = await ask('join', { code: seat.code, token: seat.token, profile: get().profile }); if (b.error) { left(); toast('The room closed while you were disconnected.'); } else enter(b); }
  });
  sock.on('disconnect', () => { set({ net: 'lost' }); voice.closeAll(); });
  sock.on('connect_error', () => { if (get().net !== 'lost') set({ net: 'connecting' }); });
  sock.on('rooms', (rooms) => set({ rooms }));
  sock.on('room', applyRoom);
  sock.on('s', (_, states) => net.game?.receive(states));
  sock.on('chat', (m) => set((s) => ({ chat: [...s.chat.slice(-39), m] })));
  sock.on('signal', ({ from, data }) => voice.handle(from, data));
  sock.on('finish', (f) => { if (f.id !== get().me) toast(`${f.name} finished P${f.place}`); });
  sock.on('kicked', () => { left(); toast('The host removed you from the room.'); });
  setInterval(() => sock.connected && syncClock(), 30000);
}
export const ask = (ev, d = 0, ms = 8000) => new Promise((r) => { if (!sock?.connected) return r({ error: 'Not connected to the game server yet.' }); sock.timeout(ms).emit(ev, d, (e, a) => r(e ? { error: 'The server did not answer. Try again.' } : a || {})); });
export const send = (s) => sock?.connected && sock.volatile.emit('s', s);
export async function tell(ev, d) { const r = await ask(ev, d); if (r.error) toast(r.error); return r; }

async function syncClock() {
  let best = Infinity; for (let i = 0; i < 4; i++) { const a = Date.now(), s = await ask('clock'), rtt = Date.now() - a; if (typeof s !== 'number') return; if (rtt < best) { best = rtt; net.offset = s + rtt / 2 - Date.now(); } }
}
function applyRoom(room) { if (!get().me || !room) return; set({ room }); voice.sync(room.players.filter((p) => p.online).map((p) => p.id)); }
function enter(r) {
  seat = { code: r.room.code, token: r.token }; const same = get().me === r.id; voice.setup(r.id, r.ice); set({ me: r.id, screen: same ? get().screen : 'room', ...(same ? {} : { chat: [] }) }); applyRoom(r.room);
  history.replaceState(null, '', `?room=${r.room.code}`); if (get().voice.on) sock.emit('mic', true);
}
function left() { seat = null; voice.closeAll(); voice.me = null; voice.mic(false); set((s) => ({ me: null, room: null, chat: [], screen: 'home', voice: { ...s.voice, on: false, talking: {}, link: {} } })); history.replaceState(null, '', location.pathname); ask('browse').then((r) => r.rooms && set({ rooms: r.rooms })); }

export async function createRoom(room) { const r = await ask('create', { room, profile: get().profile }); if (r.error) toast(r.error); else enter(r); }
export async function joinRoom(code) { const r = await ask('join', { code, profile: get().profile }); if (r.error) { toast(r.error); if (r.gone) history.replaceState(null, '', location.pathname); } else enter(r); return !r.error; }
export async function leaveRoom() { await ask('leave'); left(); }
export async function toggleMic(on = !get().voice.on) {
  if (get().voice.busy) return; set((s) => ({ voice: { ...s.voice, busy: true } }));
  try { await voice.mic(on); if (on && get().settings.ptt) voice.gate(false); set((s) => ({ voice: { ...s.voice, on, error: null } })); sock?.emit('mic', on); } catch (e) { toast(e.message, 5000); } finally { set((s) => ({ voice: { ...s.voice, busy: false } })); }
}
export const pushToTalk = (down) => { if (get().voice.on && get().settings.ptt) voice.gate(down); };

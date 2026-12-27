import { create } from 'zustand';
import { CARS, CAR_IDS } from './sim/cars.js';

const load = (k, d) => { try { return { ...d, ...JSON.parse(localStorage.getItem(k)) }; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };
const touch = matchMedia('(pointer: coarse)').matches;
const profile = load('dl.profile', { name: '', car: 'kestrel', color: CARS.kestrel.color, number: 1 + Math.floor(Math.random() * 99) });
if (!CAR_IDS.includes(profile.car)) profile.car = 'kestrel';

export const useStore = create((set) => ({
  profile,
  settings: load('dl.settings', { quality: touch ? 'low' : 'medium', paint: true, sfx: 0.6, voice: 1, ptt: false, camera: 0, full: true, blur: true, duck: true, neon: true }),
  touch,
  solo: load('dl.solo', { mode: 'race', map: 'dustbone', laps: 2, bots: 5, level: 1, role: 'car', ghost: true }),
  net: 'idle', // idle | connecting | online | lost
  me: null, room: null, rooms: null, chat: [], toast: null,
  voice: { on: false, busy: false, error: null, talking: {}, muted: {}, link: {} },
  screen: 'home', // home | room | drive
  loading: true, session: null, hud: null, result: null, paused: false, rot: false, settingsOpen: false,
  setProfile: (p) => set((s) => { const profile = { ...s.profile, ...p }; save('dl.profile', profile); return { profile }; }),
  setSettings: (p) => set((s) => { const settings = { ...s.settings, ...p }; save('dl.settings', settings); return { settings }; }),
  setSolo: (p) => set((s) => { const solo = { ...s.solo, ...p }; save('dl.solo', solo); return { solo }; }),
}));
export const get = useStore.getState, set = useStore.setState;
let timer;
export function toast(text, ms = 3200) { clearTimeout(timer); set({ toast: text }); timer = setTimeout(() => set({ toast: null }), ms); }
export const ghosts = {
  get: (map) => { try { return JSON.parse(localStorage.getItem('dl.ghost.' + map)); } catch { return null; } },
  /** Keeps the quickest recorded lap of each stage. */
  offer: (map, g) => { const old = ghosts.get(map); if (!old?.t || g.t < old.t) save('dl.ghost.' + map, g); },
};
export const bests = { get: (map) => load('dl.best', {})[map] || 0, set: (map, t) => save('dl.best', { ...load('dl.best', {}), [map]: t }) };

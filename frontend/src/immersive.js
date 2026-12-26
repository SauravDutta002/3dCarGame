import { useEffect, useState } from 'react';
import { get, set } from './store.js';

const doc = document, root = doc.documentElement;
export const isFull = () => !!(doc.fullscreenElement || doc.webkitFullscreenElement) || matchMedia('(display-mode: fullscreen)').matches;
/** Must run inside a tap or click. iPhones cannot do either call, so the app turns itself with CSS instead. */
export async function goFull() {
  if (isFull()) return lock(); const f = root.requestFullscreen || root.webkitRequestFullscreen; if (!f) return;
  try { await f.call(root, { navigationUI: 'hide' }); } catch { return; } lock();
}
const lock = () => { if (get().touch) screen.orientation?.lock?.('landscape').catch(() => {}); };
export const leaveFull = () => { if (doc.fullscreenElement) doc.exitFullscreen(); else doc.webkitExitFullscreen?.(); };

/** Tracks the layout shape, and whether the game has to be drawn sideways on an upright phone. */
export function useShape(driving) {
  const [v, setV] = useState(() => [innerWidth, innerHeight]);
  useEffect(() => {
    const size = () => setV([innerWidth, innerHeight]); addEventListener('resize', size);
    const click = (e) => { if (!get().settings.full || /INPUT|TEXTAREA/.test(e.target.tagName) || e.target.closest?.('[data-nofull]')) return; if (get().touch || e.target.closest?.('[data-full]')) goFull(); };
    const change = () => { size(); if (!isFull() && get().screen === 'drive' && !get().touch) set({ paused: true }); }; // Esc leaves full screen first
    addEventListener('click', click); doc.addEventListener('fullscreenchange', change); return () => { removeEventListener('resize', size); removeEventListener('click', click); doc.removeEventListener('fullscreenchange', change); };
  }, []);
  const rot = driving && get().touch && v[1] > v[0], [w, h] = rot ? [v[1], v[0]] : v; get().rot !== rot && queueMicrotask(() => set({ rot }));
  return `${rot ? 'rot ' : ''}${h > w && w <= 900 ? 'tall' : h <= 520 && w <= 1000 ? 'short' : ''}`;
}

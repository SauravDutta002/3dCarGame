import { MAPS, MAP_IDS } from '../sim/maps.js';
import { MEDALS, targets, medalFor } from '../sim/medals.js';
import { bests, useStore } from '../store.js';

export const fmt = (ms) => { if (!ms) return '–:––.––'; const s = ms / 1000, m = Math.floor(s / 60); return `${m}:${(s - m * 60).toFixed(2).padStart(5, '0')}`; };
export const ord = (n) => n + (['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || 'th');

const paths = {};
export function outline(id) {
  if (paths[id]) return paths[id]; const p = MAPS[id].pts, n = p.length, f = (v) => v.toFixed(0); let d = `M${-p[0][0]} ${-p[0][1]}`;
  for (let i = 0; i < n; i++) { const a = p[(i + n - 1) % n], b = p[i], c = p[(i + 1) % n], e = p[(i + 2) % n]; d += `C${f(-(b[0] + (c[0] - a[0]) / 6))} ${f(-(b[1] + (c[1] - a[1]) / 6))} ${f(-(c[0] - (e[0] - b[0]) / 6))} ${f(-(c[1] - (e[1] - b[1]) / 6))} ${-c[0]} ${-c[1]}`; }
  return (paths[id] = d + 'Z');
}
export const TrackMap = ({ id, children, w = 26, ...p }) => <svg viewBox="-470 -470 940 940" aria-hidden="true" {...p}><path d={outline(id)} fill="none" stroke="currentColor" strokeWidth={w} strokeLinejoin="round" />{children}</svg>;

export const Medal = ({ kind }) => <svg className={`medal ${kind || 'none'}`} viewBox="0 0 24 30" aria-hidden="true"><path d="M5 0h6l3 11H8zM19 0h-6l-3 11h6z" className="rib" /><circle cx="12" cy="19" r="9.5" /><path d="M12 13.2l1.8 3.7 4 .5-3 2.8.8 4-3.6-2-3.6 2 .8-4-3-2.8 4-.5z" className="star" /></svg>;
export function MedalBoard({ map, ms }) {
  const t = targets(map), won = medalFor(map, ms), at = won ? MEDALS.indexOf(won) : 9;
  return <div className="medals"><p>Best lap <b>{fmt(ms)}</b></p><ul>{MEDALS.map((m, i) => <li key={m} className={i >= at ? 'won' : ''}><Medal kind={i >= at ? m : null} /><span>{m[0].toUpperCase() + m.slice(1)}<b>{fmt(t[i])}</b></span></li>)}</ul></div>;
}

export const Segments = ({ label, value, options, onChange, disabled }) => (
  <fieldset className="seg" disabled={disabled}><legend>{label}</legend><div>{options.map(([v, t]) => <button type="button" key={v} aria-pressed={v === value} onClick={() => onChange(v)}>{t}</button>)}</div></fieldset>
);
export const StagePicker = ({ value, onChange, disabled }) => (
  <fieldset className="stages" disabled={disabled}><legend>Stage</legend>
    <div className="shot" style={{ backgroundImage: `url(/stages/${value}.webp)` }}><p><strong>{MAPS[value].name}</strong>{MAPS[value].blurb}</p><TrackMap id={value} w={30} /></div>
    <div className="thumbs">{MAP_IDS.map((id) => <button type="button" key={id} style={{ backgroundImage: `url(/stages/${id}.webp)` }} aria-pressed={id === value} aria-label={MAPS[id].name} onClick={() => onChange(id)}>{medalFor(id, bests.get(id)) && <Medal kind={medalFor(id, bests.get(id))} />}</button>)}</div>
  </fieldset>
);
export const CAMERAS = ['Chase', 'Far', 'Cockpit', 'Bonnet'];
/** Game and voice loudness, side by side. Voices go past 100% for quiet microphones. */
export function Volumes({ voices = true }) {
  const { settings: s, setSettings } = useStore(), row = (label, k, max) => <label className="slide"><span>{label}<b>{Math.round(s[k] * 100)}%</b></span><input type="range" min="0" max={max} step="0.05" value={s[k]} onChange={(e) => setSettings({ [k]: +e.target.value })} /></label>;
  return <>{row('Game sound', 'sfx', 1)}{voices && row('Friends’ voices', 'voice', 2)}</>;
}
/** Your car from above, each panel coloured by how bent it is. */
export const Damage = ({ d }) => { const c = (v) => (v > 0.7 ? '#ff4a32' : v > 0.35 ? '#ff9a2e' : v > 0 ? '#efd36a' : '#fffaf0'); return <svg className="damage" viewBox="0 0 44 74" role="img" aria-label="Car damage"><path d="M8 20Q9 3 22 3T36 20Z" fill={c(d[0])} /><path d="M8 56Q9 71 22 71T36 56Z" fill={c(d[1])} /><path d="M6 23h8v30H6z" fill={c(d[2])} /><path d="M30 23h8v30h-8z" fill={c(d[3])} /><path d="M17 23h10v30H17z" fill="#fffaf0" opacity=".45" /></svg>; };
export const Mic = ({ on }) => <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" fill={on ? 'currentColor' : 'none'} /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" />{!on && <path d="M4 3l16 18" />}</svg>;
export const Gear = () => <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M4 7h9M19 7h1M4 17h1M11 17h9" /><circle cx="16" cy="7" r="2.6" /><circle cx="8" cy="17" r="2.6" /></svg>;

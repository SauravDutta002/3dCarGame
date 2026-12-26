import { MAPS, MAP_IDS } from '../sim/maps.js';

export const fmt = (ms) => { if (!ms) return '–:––.––'; const s = ms / 1000, m = Math.floor(s / 60); return `${m}:${(s - m * 60).toFixed(2).padStart(5, '0')}`; };
export const ord = (n) => n + (['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || 'th');

const paths = {};
export function outline(id) {
  if (paths[id]) return paths[id]; const p = MAPS[id].pts, n = p.length, f = (v) => v.toFixed(0); let d = `M${-p[0][0]} ${-p[0][1]}`;
  for (let i = 0; i < n; i++) { const a = p[(i + n - 1) % n], b = p[i], c = p[(i + 1) % n], e = p[(i + 2) % n]; d += `C${f(-(b[0] + (c[0] - a[0]) / 6))} ${f(-(b[1] + (c[1] - a[1]) / 6))} ${f(-(c[0] - (e[0] - b[0]) / 6))} ${f(-(c[1] - (e[1] - b[1]) / 6))} ${-c[0]} ${-c[1]}`; }
  return (paths[id] = d + 'Z');
}
export const TrackMap = ({ id, children, w = 26, ...p }) => <svg viewBox="-470 -470 940 940" aria-hidden="true" {...p}><path d={outline(id)} fill="none" stroke="currentColor" strokeWidth={w} strokeLinejoin="round" />{children}</svg>;

export const Segments = ({ label, value, options, onChange, disabled }) => (
  <fieldset className="seg" disabled={disabled}><legend>{label}</legend><div>{options.map(([v, t]) => <button type="button" key={v} aria-pressed={v === value} onClick={() => onChange(v)}>{t}</button>)}</div></fieldset>
);
export const StagePicker = ({ value, onChange, disabled }) => (
  <fieldset className="stages" disabled={disabled}><legend>Stage</legend>
    <div className="shot" style={{ backgroundImage: `url(/stages/${value}.webp)` }}><p><strong>{MAPS[value].name}</strong>{MAPS[value].blurb}</p><TrackMap id={value} w={30} /></div>
    <div className="thumbs">{MAP_IDS.map((id) => <button type="button" key={id} style={{ backgroundImage: `url(/stages/${id}.webp)` }} aria-pressed={id === value} aria-label={MAPS[id].name} onClick={() => onChange(id)} />)}</div>
  </fieldset>
);
export const Mic = ({ on }) => <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" fill={on ? 'currentColor' : 'none'} /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" />{!on && <path d="M4 3l16 18" />}</svg>;
export const Gear = () => <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M4 7h9M19 7h1M4 17h1M11 17h9" /><circle cx="16" cy="7" r="2.6" /><circle cx="8" cy="17" r="2.6" /></svg>;

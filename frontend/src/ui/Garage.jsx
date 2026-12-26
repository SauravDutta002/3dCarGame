import { useStore } from '../store.js';
import { CARS, CAR_IDS, PAINTS } from '../sim/cars.js';
const span = (k) => { const v = CAR_IDS.map((c) => CARS[c][k]); return [Math.min(...v), Math.max(...v)]; };
const STATS = [['Speed', 'top'], ['Launch', 'accel'], ['Grip', 'grip'], ['Off-road', 'off']].map(([n, k]) => [n, k, span(k)]);

export default function Garage({ onChange }) {
  const p = useStore((s) => s.profile), S = CARS[p.car], i = CAR_IDS.indexOf(p.car);
  const pick = (d) => { const car = CAR_IDS[(i + d + CAR_IDS.length) % CAR_IDS.length]; onChange({ car, color: CARS[car].color, number: p.number }); };
  return (
    <section className="garage" aria-label="Your car">
      <button className="flip" onClick={() => pick(-1)} aria-label="Previous car">‹</button>
      <div className="gname"><h2>{S.name}</h2><p>{S.note}</p></div>
      <button className="flip" onClick={() => pick(1)} aria-label="Next car">›</button>
      <dl className="stats">{STATS.map(([n, k, [a, b]]) => <div key={k}><dt>{n}</dt><dd><i style={{ width: `${30 + ((S[k] - a) / (b - a)) * 70}%` }} /></dd></div>)}</dl>
      <div className="paints" role="group" aria-label="Paint">{PAINTS.map((c) => <button key={c} style={{ background: c }} aria-pressed={c === p.color} aria-label={`Paint ${c}`} onClick={() => onChange({ color: c })} />)}</div>
      <label className="num">No.<input inputMode="numeric" value={p.number} onChange={(e) => onChange({ number: Math.min(99, parseInt(e.target.value.replace(/\D/g, '').slice(-2) || '0', 10)) })} /></label>
    </section>
  );
}

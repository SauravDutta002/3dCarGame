import { useEffect, useRef } from 'react';
import { useStore } from '../store.js';
import { CARS, CAR_IDS, PAINTS } from '../sim/cars.js';
const span = (k) => { const v = CAR_IDS.map((c) => CARS[c][k]); return [Math.min(...v), Math.max(...v)]; };
const STATS = [['Speed', 'top'], ['Launch', 'accel'], ['Grip', 'grip'], ['Off-road', 'off']].map(([n, k]) => [n, k, span(k)]);

export default function Garage({ onChange }) {
  const p = useStore((s) => s.profile), S = CARS[p.car], row = useRef();
  useEffect(() => { row.current?.querySelector('[aria-checked=true]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); }, [p.car]);
  const pick = (car) => onChange({ car, color: CARS[car].color });
  const keys = (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!d) return; e.preventDefault(); const car = CAR_IDS[(CAR_IDS.indexOf(p.car) + d + CAR_IDS.length) % CAR_IDS.length]; pick(car); row.current.querySelector(`[data-car=${car}]`).focus(); };
  return (
    <section className="garage" aria-label="Your car">
      <div className="gname"><h2>{S.name}</h2><p>{S.note}</p></div>
      <dl className="stats">{STATS.map(([n, k, [a, b]]) => <div key={k}><dt>{n}</dt><dd><i style={{ transform: `scaleX(${0.3 + ((S[k] - a) / (b - a)) * 0.7})` }} /></dd></div>)}</dl>
      <div className="paints" role="group" aria-label="Paint">{PAINTS.map((c) => <button key={c} style={{ background: c }} aria-pressed={c === p.color} aria-label={`Paint ${c}`} onClick={() => onChange({ color: c })} />)}</div>
      <label className="num">Number<input inputMode="numeric" value={p.number} onChange={(e) => onChange({ number: Math.min(99, parseInt(e.target.value.replace(/\D/g, '').slice(-2) || '0', 10)) })} /></label>
      <div className="cars" role="radiogroup" aria-label="Choose a car" ref={row} onKeyDown={keys} onWheel={(e) => { if (!e.deltaX) row.current.scrollLeft += e.deltaY; }}>{CAR_IDS.map((id) => <button key={id} data-car={id} role="radio" aria-checked={id === p.car} tabIndex={id === p.car ? 0 : -1} onClick={() => pick(id)}><img src={`/cars/${id}.webp`} alt="" width="340" height="212" /><span>{CARS[id].name}</span></button>)}</div>
    </section>
  );
}

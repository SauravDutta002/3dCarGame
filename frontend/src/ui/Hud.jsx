import { useEffect, useRef, useState } from 'react';
import { useStore, bests } from '../store.js';
import { MAPS } from '../sim/maps.js';
import { tell, leaveRoom } from '../net/client.js';
import { TrackMap, Medal, Damage, Volumes, fmt, ord } from './bits.jsx';
import { nextMedal } from '../sim/medals.js';
import { Person, Chat, MicButton } from './Room.jsx';

const GRADE = { 1: 'Hairpin', 2: 'Tight', 3: 'Medium', 4: 'Open', 5: 'Fast', 6: 'Flat out' };
const HEAT = { 1: '#ff3b26', 2: '#ff6a1f', 3: '#ff9d1c', 4: '#f5c526', 5: '#e6e04a', 6: '#a6dc5a' };
const RAMP = [[-50, 30], [-24, 28], [2, 16], [22, -4], [36, -28]];
/** A floating arrow that follows the real line of the corner. */
function PaceNote({ next, jump }) {
  const air = jump && (!next || jump < next.d + 20), d = air ? jump : next?.d; if (d == null) return null;
  const line = air ? RAMP : next.line, e = line[line.length - 1], f = line[line.length - 3], turn = (Math.atan2(e[1] - f[1], e[0] - f[0]) * 180) / Math.PI, path = 'M' + line.map((p) => p.map((v) => v.toFixed(1)).join(' ')).join('L'), tip = `translate(${e[0].toFixed(1)} ${e[1].toFixed(1)}) rotate(${turn.toFixed(1)})`, HEAD = 'M-4-21L25 0L-4 21Z';
  return <div key={air ? 'jump' : next.id} className={`pace ${air ? 'air' : next.dir > 0 ? 'left' : 'right'} ${d < 35 ? 'now' : ''}`} style={{ '--c': air ? '#4fd0ff' : HEAT[next.grade] }} role={air ? 'status' : undefined}>
    <svg viewBox="-82 -76 164 152" aria-hidden="true"><path className="edge" d={path} /><path className="edge" d={HEAD} transform={tip} /><path className="body" d={path} /><path className="tip" d={HEAD} transform={tip} /><path className="flow" d={path} /></svg>
    <p>{!air && <strong>{next.grade}</strong>}<span><b>{air ? 'Jump' : next.dir > 0 ? 'Left' : 'Right'}</b><small>{air ? 'Keep it straight' : GRADE[next.grade]}</small></span></p>
    <i className="near"><i style={{ transform: `scaleX(${Math.max(0, Math.min(1, 1 - d / 150)).toFixed(2)})` }} /></i><em>{d > 8 ? `${Math.round(d / 10) * 10} m` : 'Now'}</em></div>;
}
/** Each side is one touch area: a finger just off a button still counts, and a thumb can slide between the arrows. */
function TouchPad({ input }) {
  useEffect(() => () => input.release(), [input]);
  const nearest = (e) => { let best, min = Infinity; for (const b of e.currentTarget.children) { const r = b.getBoundingClientRect(), d = Math.hypot(Math.max(r.left - e.clientX, 0, e.clientX - r.right), Math.max(r.top - e.clientY, 0, e.clientY - r.bottom)); if (d < min) { min = d; best = b.dataset.k; } } return best; };
  const light = (el) => { const on = new Set(input.fingers.values()); for (const b of el.children) b.toggleAttribute('data-on', on.has(b.dataset.k)); };
  const side = (slide) => {
    const up = (e) => { input.release(e.pointerId); light(e.currentTarget); };
    return {
      onPointerDown: (e) => { e.preventDefault(); input.press(e.pointerId, nearest(e)); light(e.currentTarget); try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* finger already gone */ } },
      onPointerMove: slide ? (e) => { if (input.fingers.has(e.pointerId)) { input.press(e.pointerId, nearest(e)); light(e.currentTarget); } } : undefined,
      onPointerUp: up, onPointerCancel: up, onContextMenu: (e) => e.preventDefault(),
    };
  };
  return <div className="pads"><div {...side(true)}><button data-k="left" aria-label="Steer left">‹</button><button data-k="right" aria-label="Steer right">›</button></div><div {...side(false)}><button data-k="boost" className="bo">Boost</button><button data-k="hand" className="hb">Slide</button><button data-k="down" className="br">Brake</button><button data-k="up" className="go">Gas</button></div></div>;
}
/** Two thumb sticks: left is climb and turn, right is tilt. */
function Sticks({ input }) {
  const rot = useStore((s) => s.rot), [at, setAt] = useState({});
  useEffect(() => { input.sticks = {}; return () => { input.sticks = {}; }; }, [input]);
  const bind = (side, x, y) => {
    const move = (e, o) => { let dx = e.clientX - o.x, dy = e.clientY - o.y; if (rot) [dx, dy] = [dy, -dx]; const l = Math.max(1, Math.hypot(dx, dy) / 52); dx /= l; dy /= l; input.sticks[x] = -dx / 52; input.sticks[y] = -dy / 52; setAt((a) => ({ ...a, [side]: [dx, dy] })); };
    return { onPointerDown: (e) => { e.currentTarget.setPointerCapture(e.pointerId); const r = e.currentTarget.getBoundingClientRect(); e.currentTarget.o = { x: r.x + r.width / 2, y: r.y + r.height / 2 }; move(e, e.currentTarget.o); }, onPointerMove: (e) => { if (e.currentTarget.o) move(e, e.currentTarget.o); }, onPointerUp: (e) => { e.currentTarget.o = null; input.sticks[x] = input.sticks[y] = 0; setAt((a) => ({ ...a, [side]: null })); }, onPointerCancel: (e) => { e.currentTarget.o = null; input.sticks[x] = input.sticks[y] = 0; }, onContextMenu: (e) => e.preventDefault() };
  };
  const knob = (k) => ({ transform: `translate(${at[k]?.[0] || 0}px, ${at[k]?.[1] || 0}px)` });
  return <div className="sticks"><div {...bind('l', 'yaw', 'lift')}><i style={knob('l')} /><span>Climb, turn</span></div><div {...bind('r', 'roll', 'pitch')}><i style={knob('r')} /><span>Fly</span></div></div>;
}
function Goggles({ h, touch, game }) {
  return <>{h.fpv && <><div className="lens" /><svg className="horizon" viewBox="-100 -60 200 120" aria-hidden="true"><g transform={`rotate(${(h.roll * -48).toFixed(1)}) translate(0 ${(h.tilt * -26).toFixed(1)})`}><path d="M-78 0H-26M26 0H78M-78 0v5M78 0v5" /></g><path d="M-9 0h18M0-5v10" /></svg></>}
    <dl className="osd"><div><dt>Speed</dt><dd>{h.kmh} km/h</dd></div><div><dt>Height</dt><dd>{h.alt} m</dd></div>{h.near && <div><dt>{h.near.name}</dt><dd>{Math.round(h.near.d)} m</dd></div>}</dl>
    <div className="hops">{h.near && <button onClick={() => game.action('reset', true)}>Next car{!touch && ' (R)'}</button>}<button onClick={() => game.action('camera', true)}>{h.fpv ? 'Outside view' : 'FPV view'}{!touch && ' (C)'}</button></div></>;
}
const Keys = ({ list }) => <ul className="caps">{list.map(([k, t]) => <li key={t}><span>{k.split(' ').map((c) => <kbd key={c}>{c}</kbd>)}</span>{t}</li>)}</ul>;
/** The pause screen: a slanted board over the live scene. */
function Pit({ h, session, fly, race, touch, isNet, room, me, game, onAgain, onExit, onResume }) {
  const set = useStore.setState, nav = useRef(), S = MAPS[session.map], pos = h.order ? h.order.findIndex((o) => o.me) + 1 : 0, record = bests.get(session.map);
  useEffect(() => { nav.current.querySelector('button').focus({ preventScroll: true }); }, []);
  const keys = (e) => {
    if (['Enter', ' ', 'ArrowUp', 'ArrowDown'].includes(e.key)) e.nativeEvent.stopImmediatePropagation(); const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (!step) return;
    e.preventDefault(); const all = [...nav.current.querySelectorAll('button')]; all[(all.indexOf(document.activeElement) + step + all.length) % all.length].focus();
  };
  const items = [[fly ? 'Keep flying' : 'Keep driving', onResume], [fly ? 'Jump to a car' : h.dmg ? 'Repair my car' : 'Back on the road', () => { onResume(); game.pause(false); game.respawn(); }], ['Change camera', () => { onResume(); game.action('camera', true); }],
    isNet && !race && [fly ? 'Switch to my car' : 'Switch to FPV drone', () => tell('role', fly ? 'car' : 'drone')], ['Settings', () => set({ settingsOpen: true })], !isNet && ['Restart', onAgain], isNet && room?.host === me && ['Bring everyone back', () => tell('lobby')], isNet ? ['Leave room', leaveRoom, 1] : ['Quit to garage', onExit, 1]].filter(Boolean);
  return <div className="pit" role="dialog" aria-label={isNet ? 'Options' : 'Paused'} onKeyDown={keys}>
    <div className="board2"><h2>{isNet ? 'Options' : 'Paused'}</h2><nav ref={nav}>{items.map(([t, f, out], i) => <button key={t} className={out ? 'out' : ''} style={{ '--i': i }} onClick={f}><span>{t}</span></button>)}</nav>
      {!touch && <Keys list={fly ? [['W A S D', 'Fly'], ['Space', 'Climb'], ['Shift', 'Descend'], ['Q E', 'Strafe'], ['R', 'Next car'], ['C', 'View']] : [['W A S D', 'Drive'], ['Space', 'Slide'], ['Shift', 'Boost'], ['R', 'Reset, repair'], ['C', 'Camera'], ...(isNet ? [['M', 'Mic'], ['Enter', 'Chat']] : [])]} />}</div>
    {isNet && <aside className="mix"><Volumes /></aside>}
    {!isNet && <aside><TrackMap id={session.map} w={22}>{h.dots.slice().reverse().map((d, i) => <circle key={i} cx={-d.x} cy={-d.z} r={d.me ? 34 : 22} className={d.me ? 'me' : ''} />)}</TrackMap><h3>{S.name}</h3>
      <dl>{fly ? <div><dt>Height</dt><dd>{h.alt} m</dd></div> : race ? <><div><dt>Position</dt><dd>{pos}/{h.order.length}</dd></div><div><dt>Lap</dt><dd>{h.lap}/{h.laps}</dd></div><div><dt>Time</dt><dd>{fmt(h.time)}</dd></div></> : <div><dt>Best drift</dt><dd>{h.drift.best.toLocaleString()}</dd></div>}{record > 0 && !fly && <div><dt>Your record</dt><dd>{fmt(record)}</dd></div>}</dl><div className="mix"><Volumes voices={false} /></div></aside>}
  </div>;
}
const PAPER = ['#efb821', '#ff5a3c', '#4fd0ff', '#a6dc5a', '#fffaf0'];
const Confetti = () => <div className="confetti" aria-hidden="true">{Array.from({ length: 46 }, (_, i) => <i key={i} style={{ left: `${(i * 37) % 100}%`, background: PAPER[i % 5], animationDelay: `${(i * 0.23) % 2.2}s`, animationDuration: `${2.4 + ((i * 7) % 10) / 6}s` }} />)}</div>;
function Results({ rows, onAgain, onExit, net, host, best, medal, lap, map }) {
  const mine = rows.findIndex((r) => r.me), next = !net && nextMedal(map, bests.get(map));
  return <>{(medal || (mine === 0 && rows.length > 1 && rows[0].time > 0)) && <Confetti />}<div className="results" role="dialog" aria-label="Results"><h2>{mine >= 0 && rows[mine].time ? (rows.length > 1 ? `You finished ${ord(mine + 1)}` : 'Stage complete') : 'Race over'}</h2>{medal ? <p className="award"><Medal kind={medal} /><span><b>{medal[0].toUpperCase() + medal.slice(1)} medal</b>New best lap, {fmt(best)}</span></p> : best && <p className="pb">New best lap, {fmt(best)}</p>}
    {next && lap > 0 && <p className="goal">{((bests.get(map) - next.ms) / 1000).toFixed(2)} s off the {next.name} medal ({fmt(next.ms)})</p>}
    <table><thead><tr><th>Pos</th><th>Driver</th><th>Time</th><th>Best lap</th></tr></thead><tbody>{rows.map((r, i) => <tr key={r.id} className={r.me ? 'me' : ''}><td>{r.time ? i + 1 : '–'}</td><td>{r.name}</td><td>{r.time ? (r.est ? '~' : '') + fmt(r.time) : 'Did not finish'}</td><td>{r.best ? fmt(r.best) : ''}</td></tr>)}</tbody></table>
    <div className="row">{net ? host ? <button className="sign" onClick={() => tell('lobby')}>Back to lobby</button> : <p>Back to the lobby in a moment</p> : <><button className="sign" onClick={onAgain}>Race again</button><button className="plain" onClick={onExit}>Back to garage</button></>}</div></div></>;
}
export default function Hud({ game, onAgain, onExit, onResume }) {
  const { hud: h, session, room, me, touch, result, paused, chat, voice } = useStore(), set = useStore.setState, isNet = session?.kind === 'net', [typing, setTyping] = useState(false), [, tick] = useState(0), box = useRef();
  useEffect(() => { const f = () => setTyping(true); addEventListener('dl-chat', f); return () => removeEventListener('dl-chat', f); }, []);
  useEffect(() => { const t = setTimeout(() => tick((n) => n + 1), 8100); return () => clearTimeout(t); }, [chat]);
  if (!h || !session) return null;
  const race = h.mode === 'race', fly = !!h.drone, pos = h.order ? h.order.findIndex((o) => o.me) + 1 : 0, recent = chat.filter((m) => Date.now() - m.at < 8000).slice(-4), msg = h.wet ? 'Stuck in the water' : h.off ? 'Off the stage' : h.back ? 'Wrong way' : null;
  const net = isNet && room?.phase === 'results' ? room.results.map((r) => ({ ...r, me: r.id === me })) : null, rows = net || result?.rows;
  return (
    <div className={`hud ${paused && !rows ? 'held' : ''} ${isNet ? 'multi' : ''}`} ref={box}>
      <div className="tl"><button className="icon dark" aria-label="Pause and options" onClick={() => set({ paused: true })}>☰</button>{!fly && <button className="icon dark" aria-label="Change camera" onClick={() => game.action('camera', true)}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" aria-hidden="true"><path d="M3 7h4l2-3h6l2 3h4v12H3z" /><circle cx="12" cy="13" r="3.6" /></svg></button>}
        {fly ? <div className="pos"><p>{race ? <>Leader<br /><time>{h.order[0]?.name || '–'}</time></> : <>FPV drone<br /><time>{session.kind === 'solo' ? 'Solo' : 'Live'}</time></>}</p></div> : race ? <div className="pos"><strong>{pos}<small>/{h.order.length}</small></strong><p>Lap {h.lap}/{h.laps}<br /><time>{fmt(h.time)}</time></p></div> : <div className="pos"><p>Best drift<br /><time>{h.drift.best.toLocaleString()}</time></p></div>}</div>
      {!fly && race && (h.gap?.front || h.gap?.back || h.split != null) && !rows && <ul className="gaps">{h.split != null && <li className={h.split <= 0 ? 'up' : 'down'}><b>{h.split <= 0 ? '−' : '+'}{Math.abs(h.split).toFixed(2)}</b>your best</li>}{h.gap?.front && <li><b>{h.gap.front.s.toFixed(1)} s</b>to {h.gap.front.name}</li>}{h.gap?.back && <li className="behind"><b>{h.gap.back.s.toFixed(1)} s</b>{h.gap.back.name} behind</li>}</ul>}
      {!rows && h.feed?.length > 0 && <ol className="feed" role="status">{h.feed.map((f) => <li key={f.id}><b>{f.text}</b>{f.note && <span>{f.note}</span>}</li>)}</ol>}
      {!fly && !rows && <PaceNote next={h.next} jump={h.jump} />}
      <div className="tr"><TrackMap id={session.map} w={30} className="mini">{h.dots.slice().reverse().map((d, i) => <circle key={i} cx={-d.x} cy={-d.z} r={d.me ? 38 : 28} className={d.me ? 'me' : ''} />)}</TrackMap>
        {isNet && room && <ul className="crew">{room.players.map((p) => <Person key={p.id} p={p} me={me} host={room.host} compact />)}</ul>}{isNet && <MicButton small={touch} />}</div>
      {h.count > 0 && h.count <= 3 && <div className="count" key={h.count}>{h.count}</div>}{h.count > 3 && <div className="hold">Get ready<small>Hit the gas right on Go for a perfect start</small></div>}{h.count === 0 && <div className="count go">Go</div>}
      {msg && h.count < 0 && !h.finished && <div className="warn" role="alert"><b>{msg}</b><span>{touch ? 'Use the menu to get back on the road' : 'Press R to get back on the road'}</span></div>}
      {h.finished > 0 && !rows && <div className="warn fin"><b>Finished {ord(pos)}</b><span>Waiting for the others</span></div>}
      {h.drift && (h.drift.cur > 40 || h.drift.last > 0) && <div className={`drift ${h.drift.cur > 40 ? '' : 'done'}`}>{(h.drift.cur > 40 ? h.drift.cur : h.drift.last).toLocaleString()}</div>}
      {fly && <Goggles h={h} touch={touch} game={game} />}
      {!fly && <div className={`speed ${h.boosting ? 'hot' : ''}`}><p><b>{h.gear}</b><strong>{h.kmh}</strong><span>km/h</span></p>
        <i className="revs"><i style={{ transform: `scaleX(${Math.min(1, h.rpm)})` }} className={h.rpm > 0.9 ? 'red' : ''} /></i>
        <i className="boost" role="meter" aria-label="Boost" aria-valuenow={Math.round(h.boost * 100)}><i style={{ transform: `scaleX(${h.boost})` }} /></i>
        {h.dmg && <Damage d={h.dmg} />}
        <small>{h.dmg?.some((d) => d > 0.7) ? (touch ? 'Repair from the menu' : 'R to repair') : h.draft ? 'Slipstream' : h.boost > 0.25 ? (touch ? 'Boost ready' : 'Shift to boost') : 'Drift to fill boost'}</small></div>}
      {isNet && <div className="talkbox">{typing ? <Chat autoFocus onDone={() => setTyping(false)} /> : recent.map((m) => <p key={m.at + m.id}><b>{m.name}</b> {m.text}</p>)}</div>}
      {!race && isNet && room && room.players.some((p) => p.drift) && <ol className="board">{[...room.players].filter((p) => p.drift).sort((a, b) => b.drift - a.drift).slice(0, 4).map((p) => <li key={p.id}>{p.name} <b>{p.drift.toLocaleString()}</b></li>)}</ol>}
      {touch && !rows && (fly ? <Sticks input={game.input} /> : <TouchPad input={game.input} />)}
      {rows && <Results rows={rows} best={result?.best} medal={isNet ? null : result?.medal} lap={result?.lap} map={session.map} net={isNet} host={room?.host === me} onAgain={onAgain} onExit={onExit} />}
      {paused && !rows && <Pit h={h} session={session} fly={fly} race={race} touch={touch} isNet={isNet} room={room} me={me} game={game} onAgain={onAgain} onExit={onExit} onResume={onResume} />}
    </div>
  );
}

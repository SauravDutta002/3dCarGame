import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store.js';
import { tell, leaveRoom } from '../net/client.js';
import { TrackMap, fmt, ord } from './bits.jsx';
import { Person, Chat, MicButton } from './Room.jsx';

const BEND = { 1: 'M18 54V26Q18 12 32 12T46 26V40', 2: 'M20 54V30Q20 16 34 16H48', 3: 'M22 54V36Q22 20 46 18', 4: 'M25 54V38Q26 24 44 14', 5: 'M28 54V36Q29 22 40 10', 6: 'M30 54V34Q31 20 36 9' };
const HEAD = { 1: 'M36 36 46 50 56 36', 2: 'M44 6 56 16 44 26', 3: 'M40 9 53 17 44 29', 4: 'M33 12 48 11 46 26', 5: 'M29 14 43 6 46 21', 6: 'M26 16 38 5 46 19' };
const GRADE = { 1: 'hairpin', 2: 'tight', 3: 'medium', 4: 'open', 5: 'fast', 6: 'flat out' };
function PaceNote({ next, jump }) {
  if (jump) return <div className="pace" role="status"><svg viewBox="0 0 64 64"><path d="M6 48Q22 46 32 26T58 48" /></svg><p><b>Jump</b><span>{Math.round(jump / 10) * 10} m</span></p></div>;
  if (!next) return null; const { dir, grade, d } = next;
  return <div className="pace"><svg viewBox="0 0 64 64" style={{ transform: dir > 0 ? 'scaleX(-1)' : '' }}><path d={BEND[grade]} /><path d={HEAD[grade]} /></svg><p><b>{dir > 0 ? 'Left' : 'Right'} {grade}</b><span>{GRADE[grade]}{d > 12 ? `, ${Math.round(d / 10) * 10} m` : ''}</span></p></div>;
}
function TouchPad({ input }) {
  const bind = (k, v) => ({ onPointerDown: (e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); input.touch[k] = v; }, onPointerUp: () => { input.touch[k] = 0; }, onPointerCancel: () => { input.touch[k] = 0; }, onContextMenu: (e) => e.preventDefault() });
  useEffect(() => () => { input.touch = { steer: 0, up: 0, down: 0, hand: 0, boost: 0 }; }, [input]);
  return <div className="pads"><div><button {...bind('steer', 1)} aria-label="Steer left">‹</button><button {...bind('steer', -1)} aria-label="Steer right">›</button></div><div><button {...bind('boost', 1)} className="bo">Boost</button><button {...bind('hand', 1)} className="hb">Slide</button><button {...bind('down', 1)} className="br">Brake</button><button {...bind('up', 1)} className="go">Gas</button></div></div>;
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
function Results({ rows, onAgain, onExit, net, host, best }) {
  const mine = rows.findIndex((r) => r.me);
  return <div className="results" role="dialog" aria-label="Results"><h2>{mine >= 0 && rows[mine].time ? `You finished ${ord(mine + 1)}` : 'Race over'}</h2>{best && <p className="pb">New best lap, {fmt(best)}</p>}
    <table><thead><tr><th>Pos</th><th>Driver</th><th>Time</th><th>Best lap</th></tr></thead><tbody>{rows.map((r, i) => <tr key={r.id} className={r.me ? 'me' : ''}><td>{r.time ? i + 1 : '–'}</td><td>{r.name}</td><td>{r.time ? (r.est ? '~' : '') + fmt(r.time) : 'Did not finish'}</td><td>{r.best ? fmt(r.best) : ''}</td></tr>)}</tbody></table>
    <div className="row">{net ? host ? <button className="sign" onClick={() => tell('lobby')}>Back to lobby</button> : <p>Back to the lobby in a moment</p> : <><button className="sign" onClick={onAgain}>Race again</button><button className="plain" onClick={onExit}>Back to garage</button></>}</div></div>;
}
export default function Hud({ game, onAgain, onExit, onResume }) {
  const { hud: h, session, room, me, touch, result, paused, chat, voice } = useStore(), set = useStore.setState, isNet = session?.kind === 'net', [typing, setTyping] = useState(false), [, tick] = useState(0), box = useRef();
  useEffect(() => { const f = () => setTyping(true); addEventListener('dl-chat', f); return () => removeEventListener('dl-chat', f); }, []);
  useEffect(() => { const t = setTimeout(() => tick((n) => n + 1), 8100); return () => clearTimeout(t); }, [chat]);
  if (!h || !session) return null;
  const race = h.mode === 'race', fly = !!h.drone, pos = h.order ? h.order.findIndex((o) => o.me) + 1 : 0, recent = chat.filter((m) => Date.now() - m.at < 8000).slice(-4), msg = h.wet ? 'Stuck in the water' : h.off ? 'Off the stage' : h.back ? 'Wrong way' : null;
  const net = isNet && room?.phase === 'results' ? room.results.map((r) => ({ ...r, me: r.id === me })) : null, rows = net || result?.rows;
  return (
    <div className="hud" ref={box}>
      <div className="tl"><button className="icon dark" aria-label="Pause and options" onClick={() => set({ paused: true })}>☰</button>
        {fly ? <div className="pos"><p>{race ? <>Leader<br /><time>{h.order[0]?.name || '–'}</time></> : <>FPV drone<br /><time>{session.kind === 'solo' ? 'Solo' : 'Live'}</time></>}</p></div> : race ? <div className="pos"><strong>{pos}<small>/{h.order.length}</small></strong><p>Lap {h.lap}/{h.laps}<br /><time>{fmt(h.time)}</time></p></div> : <div className="pos"><p>Best drift<br /><time>{h.drift.best.toLocaleString()}</time></p></div>}</div>
      {!fly && <PaceNote next={h.next} jump={h.jump} />}
      <div className="tr"><TrackMap id={session.map} w={30} className="mini">{h.dots.slice().reverse().map((d, i) => <circle key={i} cx={-d.x} cy={-d.z} r={d.me ? 38 : 28} className={d.me ? 'me' : ''} />)}</TrackMap>
        {isNet && room && <ul className="crew">{room.players.map((p) => <Person key={p.id} p={p} me={me} host={room.host} compact />)}</ul>}{isNet && <MicButton small={touch} />}</div>
      {h.count > 0 && h.count <= 3 && <div className="count" key={h.count}>{h.count}</div>}{h.count > 3 && <div className="hold">Get ready</div>}{h.count === 0 && <div className="count go">Go</div>}
      {msg && h.count < 0 && !h.finished && <div className="warn" role="alert"><b>{msg}</b><span>{touch ? 'Use the menu to get back on the road' : 'Press R to get back on the road'}</span></div>}
      {h.finished > 0 && !rows && <div className="warn fin"><b>Finished {ord(pos)}</b><span>Waiting for the others</span></div>}
      {h.drift && (h.drift.cur > 40 || h.drift.last > 0) && <div className={`drift ${h.drift.cur > 40 ? '' : 'done'}`}>{(h.drift.cur > 40 ? h.drift.cur : h.drift.last).toLocaleString()}</div>}
      {fly && <Goggles h={h} touch={touch} game={game} />}
      {!fly && <div className={`speed ${h.boosting ? 'hot' : ''}`}><p><b>{h.gear}</b><strong>{h.kmh}</strong><span>km/h</span></p>
        <i className="revs"><i style={{ transform: `scaleX(${Math.min(1, h.rpm)})` }} className={h.rpm > 0.9 ? 'red' : ''} /></i>
        <i className="boost" role="meter" aria-label="Boost" aria-valuenow={Math.round(h.boost * 100)}><i style={{ transform: `scaleX(${h.boost})` }} /></i>
        <small>{h.draft ? 'Slipstream' : h.boost > 0.25 ? (touch ? 'Boost ready' : 'Shift to boost') : 'Drift to fill boost'}</small></div>}
      {isNet && <div className="talkbox">{typing ? <Chat autoFocus onDone={() => setTyping(false)} /> : recent.map((m) => <p key={m.at + m.id}><b>{m.name}</b> {m.text}</p>)}</div>}
      {!race && isNet && room && room.players.some((p) => p.drift) && <ol className="board">{[...room.players].filter((p) => p.drift).sort((a, b) => b.drift - a.drift).slice(0, 4).map((p) => <li key={p.id}>{p.name} <b>{p.drift.toLocaleString()}</b></li>)}</ol>}
      {touch && !rows && (fly ? <Sticks input={game.input} /> : <TouchPad input={game.input} />)}
      {rows && <Results rows={rows} best={result?.best} net={isNet} host={room?.host === me} onAgain={onAgain} onExit={onExit} />}
      {paused && !rows && <div className="results menu" role="dialog" aria-label="Paused"><h2>{isNet ? 'Options' : 'Paused'}</h2>
        <div className="stack"><button className="sign" onClick={onResume}>{fly ? 'Keep flying' : 'Keep driving'}</button><button className="plain" onClick={() => { onResume(); game.respawn(); }}>{fly ? 'Jump to a car' : 'Put me back on the road'}</button><button className="plain" onClick={() => game.action('camera', true)}>Change camera</button><button className="plain" onClick={() => set({ settingsOpen: true })}>Settings</button>
          {isNet && !race && <button className="plain" onClick={() => tell('role', fly ? 'car' : 'drone')}>{fly ? 'Switch to my car' : 'Switch to FPV drone'}</button>}
          {isNet ? <>{room?.host === me && <button className="plain" onClick={() => tell('lobby')}>Bring everyone to the lobby</button>}<button className="link" onClick={leaveRoom}>Leave room</button></> : <><button className="plain" onClick={onAgain}>Restart</button><button className="link" onClick={onExit}>Quit to garage</button></>}</div>
        {!touch && fly && <p className="keys"><kbd>W A S D</kbd> fly and turn <kbd>Space</kbd> climb <kbd>Shift</kbd> descend <kbd>Q E</kbd> strafe <kbd>R</kbd> next car <kbd>C</kbd> view</p>}
        {!touch && !fly && <p className="keys"><kbd>W A S D</kbd> drive <kbd>Space</kbd> slide <kbd>Shift</kbd> boost <kbd>R</kbd> reset <kbd>C</kbd> camera{isNet && <> <kbd>M</kbd> mic <kbd>Enter</kbd> chat</>}</p>}</div>}
    </div>
  );
}

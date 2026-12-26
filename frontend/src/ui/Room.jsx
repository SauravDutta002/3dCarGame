import { useEffect, useRef, useState } from 'react';
import { useStore, toast } from '../store.js';
import { CARS } from '../sim/cars.js';
import { tell, leaveRoom, toggleMic, voice } from '../net/client.js';
import { Segments, StagePicker, Gear, Mic } from './bits.jsx';

export function MicButton({ small }) {
  const v = useStore((s) => s.voice), ptt = useStore((s) => s.settings.ptt);
  return <button className={`mic ${v.on ? 'on' : ''}`} aria-pressed={v.on} disabled={v.busy} onClick={() => toggleMic()} aria-label={v.on ? 'Turn microphone off' : 'Turn microphone on'}><Mic on={v.on} />{!small && <span>{v.on ? (ptt ? 'Hold V to talk' : 'Mic is on') : 'Turn on mic'}</span>}</button>;
}
export function Person({ p, me, host, compact }) {
  const v = useStore((s) => s.voice), talk = v.talking[p.id], muted = v.muted[p.id], mine = p.id === me, link = v.link[p.id];
  return (
    <li className={`${talk ? 'talk' : ''} ${p.online ? '' : 'away'}`}>
      <b className="plate" style={{ borderColor: p.color }}>{p.number}</b>
      <div><strong>{p.name}{mine && ' (you)'}</strong>{!compact && <span>{!p.online ? 'Reconnecting…' : p.id === host ? 'Host' : p.driving ? (p.role === 'drone' ? 'Flying' : 'Driving') : p.ready ? 'Ready' : 'Not ready'}, {p.role === 'drone' ? 'FPV drone' : CARS[p.car].name}{!mine && link === 'failed' ? ', voice blocked by network' : ''}</span>}</div>
      {p.mic || talk ? mine ? <i className="mk"><Mic on /></i> : <button className="icon" aria-pressed={!!muted} aria-label={muted ? `Unmute ${p.name}` : `Mute ${p.name}`} onClick={() => voice.mute(p.id, !muted)}><Mic on={!muted} /></button> : <i className="mk off"><Mic /></i>}
      {!compact && me === host && !mine && <button className="link" onClick={() => tell('kick', p.id)}>Remove</button>}
    </li>
  );
}
export function Chat({ onDone, autoFocus }) {
  const chat = useStore((s) => s.chat), [t, setT] = useState(''), end = useRef();
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [chat]);
  return <section className="chat"><ol aria-live="polite">{chat.map((m) => <li key={m.at + m.id}><b>{m.name}</b> {m.text}</li>)}<li ref={end} /></ol>
    <form onSubmit={(e) => { e.preventDefault(); if (t.trim()) tell('chat', t); setT(''); onDone?.(); }}><input autoFocus={autoFocus} value={t} maxLength={160} placeholder="Message the room" aria-label="Message the room" onChange={(e) => setT(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && onDone?.()} /></form></section>;
}
export default function Room() {
  const { room, me, net } = useStore(), set = useStore.setState; if (!room) return null;
  const mine = room.players.find((p) => p.id === me), host = room.host === me, lobby = room.phase === 'lobby', waiting = room.players.filter((p) => p.online && !p.ready && p.id !== room.host), race = room.mode === 'race', url = `${location.origin}${location.pathname}?room=${room.code}`;
  const share = async () => { try { if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title: 'Dustline', url }); else { await navigator.clipboard.writeText(url); toast('Invite link copied'); } } catch (e) { if (e.name !== 'AbortError') toast(url, 9000); } };
  return (
    <main className="sheet room">
      <header><h1>{room.name}</h1><button className="icon" onClick={() => set({ settingsOpen: true })} aria-label="Settings"><Gear /></button></header>
      <div className="invite"><span className="code">{room.code}</span><button className="plain" onClick={share}>Copy invite link</button><MicButton /></div>
      {net !== 'online' && <p className="note" role="status">Connection lost. Reconnecting…</p>}
      <div className="body">
        <section className="people"><h2>Drivers {room.players.length}/{room.max}</h2><ul>{room.players.map((p) => <Person key={p.id} p={p} me={me} host={room.host} />)}</ul></section>
        <div className="role"><Segments label="I want to" value={mine?.role} disabled={!!mine?.driving} onChange={(role) => tell('role', role)} options={[['car', 'Drive'], ['drone', 'Fly an FPV drone']]} />{mine?.role === 'drone' && <p>{race ? 'You film the race from the air. Drones have no finishing place.' : 'Chase the others from the air.'}</p>}</div>
        <Segments label="Mode" value={room.mode} disabled={!host || !lobby} onChange={(mode) => tell('configure', { mode })} options={[['race', 'Race'], ['cruise', 'Cruise']]} />
        <StagePicker value={room.map} disabled={!host || !lobby} onChange={(map) => tell('configure', { map })} />
        {race && <Segments label="Laps" value={room.laps} disabled={!host || !lobby} onChange={(laps) => tell('configure', { laps })} options={[1, 2, 3, 4, 5].map((n) => [n, n])} />}
        <Chat />
      </div>
      <footer>
        {!lobby ? room.phase === 'cruise' ? <button data-full className="sign" onClick={() => tell('drive')}>Join the cruise</button> : <p className="note">A race is under way. You’re in the next one.</p>
          : host ? <button data-full className="sign" disabled={race && waiting.length > 0} onClick={() => tell('start')}>{!race ? 'Start cruising' : waiting.length ? `Waiting for ${waiting.length} to ready up` : 'Start race'}</button>
            : race ? <button data-full className={mine?.ready ? 'plain' : 'sign'} onClick={() => tell('ready', !mine?.ready)}>{mine?.ready ? 'Ready. Tap to undo' : 'I’m ready'}</button> : <p className="note">Waiting for the host to set off.</p>}
        <button className="link" onClick={leaveRoom}>Leave room</button>
      </footer>
    </main>
  );
}

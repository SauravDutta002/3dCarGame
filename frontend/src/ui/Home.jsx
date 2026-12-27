import { useEffect, useState } from 'react';
import { useStore, bests } from '../store.js';
import { MAPS } from '../sim/maps.js';
import { net, connect, createRoom, joinRoom } from '../net/client.js';
import { Segments, StagePicker, Gear, MedalBoard } from './bits.jsx';

export default function Home({ onSolo }) {
  const { profile, setProfile, solo, setSolo, net: status, rooms, loading } = useStore(), set = useStore.setState, online = status === 'online';
  const [invite, setInvite] = useState(() => (new URLSearchParams(location.search).get('room') || '').toUpperCase());
  const [view, setView] = useState(null), [code, setCode] = useState(''), [busy, setBusy] = useState(false), [mk, setMk] = useState({ mode: 'race', isPublic: true }), [slow, setSlow] = useState(false);
  useEffect(() => { connect(); const t = setTimeout(() => setSlow(true), 5000); return () => clearTimeout(t); }, []);
  useEffect(() => { const f = (e) => e.key === 'Escape' && setView(null); addEventListener('keydown', f); return () => removeEventListener('keydown', f); }, []);
  const go = async (fn) => { setBusy(true); if (!profile.name.trim()) setProfile({ name: 'Driver ' + (10 + Math.floor(Math.random() * 90)) }); const ok = await fn(); setBusy(false); return ok; };
  const join = (c) => go(() => joinRoom(c)), solos = (mode) => { setSolo({ mode }); setView('solo'); };
  const state = !net.configured ? 'Online play is not set up' : online ? 'Online' : slow ? 'Waking the server, up to a minute' : 'Connecting…', race = solo.mode === 'race';

  const top = <div className="topbar"><label className="who"><span>Driver</span><input value={profile.name} maxLength={16} placeholder="Your name" onChange={(e) => setProfile({ name: e.target.value })} /></label><span className={`net ${online ? 'up' : ''}`} role="status">{state}</span><button className="icon" onClick={() => set({ settingsOpen: true })} aria-label="Settings"><Gear /></button></div>;
  if (!view) return <>{top}
    <main className="front">
      <h1>Dustline</h1>
      <nav className="post" aria-label="Play">
        {invite && <button className="arrow go" data-full disabled={!online || busy} onClick={async () => { if (!(await join(invite))) setInvite(''); }}><b>Join room {invite}</b><span>{online ? 'You’ve been invited' : state}</span></button>}
        <button className={`arrow ${invite ? '' : 'go'}`} onClick={() => setView('friends')}><b>Play with friends</b><span>{rooms?.length ? `${rooms.length} open ${rooms.length === 1 ? 'room' : 'rooms'}, live voice` : 'Rooms for 8, live voice'}</span></button>
        <button className="arrow" onClick={() => solos('race')}><b>Solo race</b><span>Beat the clock and up to 7 rivals</span></button>
        <button className="arrow" onClick={() => solos('cruise')}><b>Cruise</b><span>Free driving, or fly a drone</span></button>
      </nav>
    </main></>;

  return <>{top}
    <main className="sheet">
      <header><button className="back" onClick={() => setView(null)}>‹ Back</button><h1>{view === 'friends' ? 'Play with friends' : race ? 'Solo race' : 'Cruise'}</h1></header>
      {view === 'friends' ? <div className="body">
        {!online && <p className="note">{!net.configured ? 'Add VITE_SERVER_URL to the site’s environment settings and redeploy to play online.' : slow ? 'Waking the game server. This can take up to a minute the first time. Solo works right away.' : 'Connecting to the game server…'}</p>}
        <form className="join" onSubmit={(e) => { e.preventDefault(); join(code); }}>
          <label className="field">Have a room code?<input className="code" value={code} maxLength={5} autoComplete="off" autoCapitalize="characters" placeholder="ABCDE" onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))} /></label>
          <button className="plain" disabled={!online || busy || code.length < 5}>Join</button>
        </form>
        <div className="make"><h2>Start a new room</h2>
          <StagePicker value={solo.map} onChange={(map) => setSolo({ map })} />
          <div className="pair"><Segments label="Mode" value={mk.mode} onChange={(mode) => setMk({ ...mk, mode })} options={[['race', 'Race'], ['cruise', 'Cruise']]} />
            <Segments label="Who can join" value={mk.isPublic} onChange={(isPublic) => setMk({ ...mk, isPublic })} options={[[true, 'Anyone'], [false, 'Link only']]} /></div>
        </div>
        <section className="rooms"><h2>Open rooms</h2>
          {!rooms?.length ? <p>{online ? 'Nobody is hosting right now. Create a room and share the link.' : 'Rooms appear here once connected.'}</p>
            : <ul>{rooms.map((r) => <li key={r.code}><img src={`/stages/${r.map}.webp`} alt="" /><div><strong>{r.name}</strong><span>{MAPS[r.map].name}, {r.mode === 'race' ? (r.phase === 'lobby' ? 'race, in lobby' : 'race under way') : 'cruise'}</span></div><button className="plain" disabled={busy || r.count >= r.max} onClick={() => join(r.code)}>{r.count >= r.max ? 'Full' : `Join ${r.count}/${r.max}`}</button></li>)}</ul>}
        </section>
      </div> : <div className="body">
        <StagePicker value={solo.map} onChange={(map) => setSolo({ map })} />
        {race ? <>
          <MedalBoard map={solo.map} ms={bests.get(solo.map)} />
          <div className="pair"><Segments label="Laps" value={solo.laps} onChange={(laps) => setSolo({ laps })} options={[1, 2, 3, 5].map((n) => [n, n])} /><Segments label="Rivals" value={solo.bots} onChange={(bots) => setSolo({ bots })} options={[0, 3, 5, 7].map((n) => [n, n])} /></div>
          <Segments label="Rival pace" value={solo.level} onChange={(level) => setSolo({ level })} options={[[0, 'Relaxed'], [1, 'Quick'], [2, 'Flat out']]} />
          <Segments label="Race the ghost of your best lap" value={solo.ghost} onChange={(ghost) => setSolo({ ghost })} options={[[true, 'On'], [false, 'Off']]} />
        </> : <><Segments label="Take out" value={solo.role} onChange={(role) => setSolo({ role })} options={[['car', 'My car'], ['drone', 'FPV drone']]} />
          <p className="note">{solo.role === 'drone' ? 'Fly a drone and chase AI cars around the stage.' : 'Hold a slide to build a drift score. Sliding also fills your boost.'}</p></>}
      </div>}
      <footer>{view === 'friends' ? <button data-full className="sign wide" disabled={!online || busy} onClick={() => go(() => createRoom({ ...mk, map: solo.map, laps: solo.laps, name: `${useStore.getState().profile.name || 'Open'}’s ${mk.mode}` }))}>Create room</button>
        : <button className="sign wide" data-full disabled={loading} onClick={onSolo}>{race ? 'Start race' : solo.role === 'drone' ? 'Take off' : 'Start cruising'}</button>}</footer>
    </main></>;
}

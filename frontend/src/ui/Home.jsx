import { useEffect, useState } from 'react';
import { useStore, bests } from '../store.js';
import { MAPS } from '../sim/maps.js';
import { net, connect, createRoom, joinRoom } from '../net/client.js';
import { Segments, StagePicker, TrackMap, Gear, fmt } from './bits.jsx';

export default function Home({ onSolo }) {
  const { profile, setProfile, solo, setSolo, net: status, rooms, loading } = useStore(), set = useStore.setState;
  const invite = new URLSearchParams(location.search).get('room') || '';
  const [tab, setTab] = useState(net.configured ? 'friends' : 'solo'), [code, setCode] = useState(invite), [busy, setBusy] = useState(false), [mk, setMk] = useState({ mode: 'race', isPublic: true }), [slow, setSlow] = useState(false);
  useEffect(() => { connect(); const t = setTimeout(() => setSlow(true), 5000); return () => clearTimeout(t); }, []);
  const go = async (fn) => { setBusy(true); if (!profile.name.trim()) setProfile({ name: 'Driver ' + (10 + Math.floor(Math.random() * 90)) }); await fn(); setBusy(false); }, online = status === 'online';
  const best = bests.get(solo.map);
  return (
    <main className="sheet">
      <header><h1>Dustline</h1><button className="icon" onClick={() => set({ settingsOpen: true })} aria-label="Settings"><Gear /></button></header>
      <label className="field">Driver name<input value={profile.name} maxLength={16} placeholder="What should people call you?" onChange={(e) => setProfile({ name: e.target.value })} /></label>
      <div className="tabs" role="tablist"><button role="tab" aria-selected={tab === 'friends'} onClick={() => setTab('friends')}>With friends</button><button role="tab" aria-selected={tab === 'solo'} onClick={() => setTab('solo')}>Solo</button></div>

      {tab === 'friends' ? <div className="body">
        {!net.configured ? <p className="note">No game server is set. Add VITE_SERVER_URL to the site’s environment settings and redeploy to play online.</p>
          : !online && <p className="note" role="status">{slow ? 'Waking the game server. This can take up to a minute the first time. Solo works right away.' : 'Connecting to the game server…'}</p>}
        <form className="join" onSubmit={(e) => { e.preventDefault(); go(() => joinRoom(code)); }}>
          <label className="field">{invite ? 'You were invited to room' : 'Room code'}<input className="code" value={code} maxLength={5} autoComplete="off" autoCapitalize="characters" placeholder="ABCDE" onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))} /></label>
          <button className={invite ? 'sign' : 'plain'} disabled={!online || busy || code.length < 5}>Join</button>
        </form>
        <div className="make">
          <Segments label="New room" value={mk.mode} onChange={(mode) => setMk({ ...mk, mode })} options={[['race', 'Race'], ['cruise', 'Cruise']]} />
          <Segments label="Who can find it" value={mk.isPublic} onChange={(isPublic) => setMk({ ...mk, isPublic })} options={[[true, 'Anyone'], [false, 'Link only']]} />
          <button className="sign wide" disabled={!online || busy} onClick={() => go(() => createRoom({ ...mk, map: solo.map, laps: solo.laps, name: `${profile.name || 'Open'}’s ${mk.mode}` }))}>Create room</button>
        </div>
        <section className="rooms"><h2>Open rooms</h2>
          {!rooms?.length ? <p>{online ? 'Nobody is hosting right now. Create a room and share the link.' : 'Rooms appear here once connected.'}</p>
            : <ul>{rooms.map((r) => <li key={r.code}><TrackMap id={r.map} w={40} /><div><strong>{r.name}</strong><span>{MAPS[r.map].name}, {r.mode === 'race' ? (r.phase === 'lobby' ? 'race, in lobby' : 'race under way') : 'cruise'}</span></div><button className="plain" disabled={busy || r.count >= r.max} onClick={() => go(() => joinRoom(r.code))}>{r.count >= r.max ? 'Full' : `Join ${r.count}/${r.max}`}</button></li>)}</ul>}
        </section>
      </div> : <div className="body">
        <Segments label="Mode" value={solo.mode} onChange={(mode) => setSolo({ mode })} options={[['race', 'Race'], ['cruise', 'Cruise']]} />
        <StagePicker value={solo.map} onChange={(map) => setSolo({ map })} />
        {solo.mode === 'race' ? <>
          <div className="pair"><Segments label="Laps" value={solo.laps} onChange={(laps) => setSolo({ laps })} options={[1, 2, 3, 5].map((n) => [n, n])} /><Segments label="Rivals" value={solo.bots} onChange={(bots) => setSolo({ bots })} options={[0, 3, 5, 7].map((n) => [n, n])} /></div>
          <Segments label="Rival pace" value={solo.level} onChange={(level) => setSolo({ level })} options={[[0, 'Relaxed'], [1, 'Quick'], [2, 'Flat out']]} />
          <p className="best">Your best lap here <b>{fmt(best)}</b></p>
        </> : <p className="note">No clock and no rivals. Hold a slide to build a drift score.</p>}
        <button className="sign wide" disabled={loading} onClick={() => onSolo()}>{solo.mode === 'race' ? 'Start race' : 'Start cruising'}</button>
      </div>}
    </main>
  );
}

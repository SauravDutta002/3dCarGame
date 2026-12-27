import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore, get, set, toast, bests, ghosts } from './store.js';
import { medalFor } from './sim/medals.js';
import { Game } from './game/Game.js';
import { net, send, tell, voice, toggleMic, pushToTalk } from './net/client.js';
import { useShape } from './immersive.js';
import Home from './ui/Home.jsx';
import Garage from './ui/Garage.jsx';
import Room from './ui/Room.jsx';
import Hud from './ui/Hud.jsx';
import Settings from './ui/Settings.jsx';
import { CAMERAS } from './ui/bits.jsx';

export default function App() {
  const canvas = useRef(), [game, setGame] = useState(null), [fail, setFail] = useState(false);
  const { screen, room, me, profile, settings, solo, loading, settingsOpen, paused, toast: msg } = useStore();

  const shape = useShape(screen === 'drive');

  useEffect(() => {
    let g; try {
      g = new Game(canvas.current, get().settings, {
        onHud: (hud) => set({ hud }), send,
        onAction: (a, down) => {
          if (a === 'menu') { if (get().screen === 'drive') set({ paused: !get().paused }); } else if (a === 'mic') { if (get().room) toggleMic(); } else if (a === 'ptt') pushToTalk(down);
          else if (a === 'chat' && get().room) dispatchEvent(new Event('dl-chat')); else if (a === 'camera') { get().setSettings({ camera: g.settings.camera }); if (!g.fly) toast(CAMERAS[g.settings.camera], 1400); }
        },
        onLap: (n, t, rec) => { const s = get().session; if (s.kind === 'net') tell('lap', n); if (rec) ghosts.offer(s.map, rec); const b = bests.get(s.map); if (!b || t < b) { bests.set(s.map, t); s.pb = t; const won = medalFor(s.map, t); if (won && won !== medalFor(s.map, b)) { s.medal = won; toast(`${won[0].toUpperCase()}${won.slice(1)} medal!`); } else if (b) toast('New best lap'); } },
        onDrift: (v) => { if (get().session?.kind === 'net') tell('drift', v); },
        onFinish: (time) => {
          const s = get().session; if (s.kind !== 'solo') return;
          setTimeout(() => {
            if (get().session !== s || !g.world) return; const L = g.world.length * s.laps, now = g.now() - s.startAt;
            const rows = g.standings().map((r) => ({ id: r.id, name: r.name, me: r.me, best: r.me ? g.lapBest : 0, time: r.me ? time : r.fin || (now * (L + 20)) / Math.max(L * 0.1, r.prog), est: !r.me && !r.fin })).sort((a, b) => a.time - b.time); set({ result: { rows, best: s.pb, medal: s.medal, lap: g.lapBest } });
          }, 1800);
        },
      });
    } catch (e) { console.error(e); setFail(true); return; }
    net.game = g; if (import.meta.env.DEV || location.hash === '#debug') Object.assign(window, { __game: g, __net: net, __get: get }); setGame(g); const t = setTimeout(() => { g.garage(get().solo.map, get().profile); set({ loading: false }); }, 30);
    return () => { clearTimeout(t); g.dispose(); net.game = null; };
  }, []);

  // garage backdrop follows the chosen stage
  const map = screen === 'room' && room ? room.map : solo.map;
  useEffect(() => { if (game && !loading && screen !== 'drive') game.garage(map, get().profile); }, [game, loading, screen, map]);
  useEffect(() => { game?.applySettings({ ...settings }); voice.setVolume(settings.voice); }, [game, settings]);
  useEffect(() => { game?.pause(paused || settingsOpen); }, [game, paused, settingsOpen]);

  const begin = useCallback(async (session) => {
    set({ session, screen: 'drive', hud: null, result: null, paused: false }); game.offset = session.kind === 'net' ? net.offset : 0;
    try { await game.start(session); } catch (e) { console.error(e); toast('Could not load the cars. Check your connection.'); if (session.kind === 'solo') set({ screen: 'home' }); }
  }, [game]);
  const startSolo = useCallback(() => { const { solo: s, profile: p } = get(); begin({ kind: 'solo', ...s, role: s.mode === 'cruise' ? s.role : 'car', ghost: s.mode === 'race' && s.ghost ? ghosts.get(s.map) : null, profile: { ...p, name: '' }, slot: s.mode === 'race' ? s.bots : 0, startAt: Date.now() + (s.mode === 'race' ? 4600 : 0) }); }, [begin]);

  // the room's phase drives what is on screen
  const mine = room?.players.find((p) => p.id === me), live = !!mine?.driving && ['countdown', 'racing', 'cruise', 'results'].includes(room.phase);
  useEffect(() => {
    if (!game || !room) return;
    if (live && room.phase !== 'results' && (screen !== 'drive' || (get().session?.role || 'car') !== mine.role)) begin({ kind: 'net', mode: room.mode, map: room.map, laps: room.laps, role: mine.role, slot: mine.slot, startAt: room.startAt || Date.now(), me, profile: { car: mine.car, color: mine.color, number: mine.number }, players: room.players });
    else if (!live && screen === 'drive') { game.stop(); set({ screen: 'room', session: null, hud: null, paused: false }); }
    else if (screen === 'drive') game.setPlayers(room.players);
  }, [game, room, live, screen, me, begin, mine]);
  useEffect(() => { if (game && screen === 'home') game.stop(); }, [game, screen]);

  const change = (p) => { get().setProfile(p); game?.showCar(get().profile); if (get().room) { clearTimeout(change.t); change.t = setTimeout(() => tell('profile', get().profile), 250); } };
  const exit = () => { game.stop(); set({ screen: 'home', session: null, hud: null, result: null, paused: false }); };
  return (
    <div className={`app ${screen} ${shape}`}>
      <canvas ref={canvas} aria-label="Game view" />
      {fail ? <main className="sheet"><h1>Dustline</h1><p className="note">This browser could not start 3D graphics. Turn on hardware acceleration in its settings, or try another browser.</p></main> : <>
        {screen === 'home' && <Home onSolo={startSolo} />}{screen === 'room' && <Room />}
        {screen !== 'drive' && <Garage onChange={change} />}
        {screen === 'drive' && game && <Hud game={game} onAgain={startSolo} onExit={exit} onResume={() => set({ paused: false })} />}
      </>}
      {settingsOpen && <Settings />}{msg && <div className="toast" role="status">{msg}</div>}
    </div>
  );
}

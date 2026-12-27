import { useEffect, useRef } from 'react';
import { useStore } from '../store.js';
import { voice } from '../net/client.js';
import { goFull, leaveFull } from '../immersive.js';
import { Segments, Volumes, CAMERAS } from './bits.jsx';
export default function Settings() {
  const { settings: s, setSettings, voice: v } = useStore(), ref = useRef(), close = () => useStore.setState({ settingsOpen: false });
  useEffect(() => { ref.current.showModal(); }, []);
  return <dialog data-nofull ref={ref} className="settings" onClose={close} onClick={(e) => e.target === ref.current && ref.current.close()}><div>
    <h2>Settings</h2>
    <Volumes />
    <Segments label="Driving camera" value={s.camera} onChange={(camera) => setSettings({ camera })} options={CAMERAS.map((c, i) => [i, c])} />
    <Segments label="Graphics" value={s.quality} onChange={(quality) => setSettings({ quality })} options={[['low', 'Low'], ['medium', 'Medium'], ['high', 'High']]} />
    <Segments label="Painted look (Medium and High)" value={s.paint} onChange={(paint) => setSettings({ paint })} options={[[true, 'On'], [false, 'Off']]} />
    <Segments label="Motion blur (Medium and High)" value={s.blur} onChange={(blur) => setSettings({ blur })} options={[[true, 'On'], [false, 'Off']]} />
    <Segments label="Neon lights under cars" value={s.neon} onChange={(neon) => setSettings({ neon })} options={[[true, 'On'], [false, 'Off']]} />
    <Segments label="Go full screen when playing" value={s.full} onChange={(full) => { setSettings({ full }); if (full) goFull(); else leaveFull(); }} options={[[true, 'On'], [false, 'Off']]} />
    <Segments label="When a friend talks" value={s.duck} onChange={(duck) => setSettings({ duck })} options={[[true, 'Lower the game'], [false, 'Change nothing']]} />
    <Segments label="Microphone" value={s.ptt} onChange={(ptt) => { setSettings({ ptt }); if (v.on) voice.gate(!ptt); }} options={[[false, 'Always open'], [true, 'Hold V to talk']]} />
    <button className="sign wide" onClick={() => ref.current.close()}>Done</button></div></dialog>;
}

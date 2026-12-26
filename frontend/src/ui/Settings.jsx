import { useEffect, useRef } from 'react';
import { useStore } from '../store.js';
import { voice } from '../net/client.js';
import { Segments } from './bits.jsx';
export default function Settings() {
  const { settings: s, setSettings, voice: v } = useStore(), ref = useRef(), close = () => useStore.setState({ settingsOpen: false });
  useEffect(() => { ref.current.showModal(); }, []);
  return <dialog ref={ref} className="settings" onClose={close} onClick={(e) => e.target === ref.current && ref.current.close()}><div>
    <h2>Settings</h2>
    <Segments label="Graphics" value={s.quality} onChange={(quality) => setSettings({ quality })} options={[['low', 'Low'], ['medium', 'Medium'], ['high', 'High']]} />
    <Segments label="Painted look (Medium and High)" value={s.paint} onChange={(paint) => setSettings({ paint })} options={[[true, 'On'], [false, 'Off']]} />
    <label className="slide">Engine and effects<input type="range" min="0" max="1" step="0.05" value={s.sfx} onChange={(e) => setSettings({ sfx: +e.target.value })} /></label>
    <label className="slide">Voices<input type="range" min="0" max="1" step="0.05" value={s.voice} onChange={(e) => setSettings({ voice: +e.target.value })} /></label>
    <Segments label="Microphone" value={s.ptt} onChange={(ptt) => { setSettings({ ptt }); if (v.on) voice.gate(!ptt); }} options={[[false, 'Always open'], [true, 'Hold V to talk']]} />
    <button className="sign wide" onClick={() => ref.current.close()}>Done</button></div></dialog>;
}

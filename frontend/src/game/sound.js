import { clamp } from '../sim/rng.js';
import { gearing } from '../sim/physics.js';
/** Everything is synthesised, so there are no audio files to download. */
export class Sound {
  constructor() { this.vol = 0.6; this.remote = new Map(); }
  wake() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const A = window.AudioContext || window.webkitAudioContext; if (!A) return; const c = this.ctx = new A(); c.onerror = () => setTimeout(() => c.state !== 'closed' && c.resume().catch(() => {}), 800); // device unplugged or restarted
    this.master = c.createGain(); this.master.gain.value = this.vol * (this.low ? 0.4 : 1); this.master.connect(c.destination);
    this.bus = c.createGain(); this.bus.gain.value = 0; this.bus.connect(this.master);
    const buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = buf.getChannelData(0); let b = 0; for (let i = 0; i < d.length; i++) { b = b * 0.6 + (Math.random() * 2 - 1) * 0.4; d[i] = b * 1.6; } this.noise = buf;
    this.eng = this.engine(true); this.grav = this.hiss('lowpass', 420, 0.6); this.slide = this.hiss('bandpass', 1300, 0.8); this.whoosh = this.hiss('bandpass', 950, 1.6); this.wind = this.hiss('bandpass', 700, 0.4); this.rain = this.hiss('highpass', 2400, 0.3);
  }
  engine(full) {
    const c = this.ctx, f = c.createBiquadFilter(), g = c.createGain(), os = (full ? [['sawtooth', 1], ['square', 0.5], ['sawtooth', 1.505]] : [['sawtooth', 1]]).map(([t, r]) => { const o = c.createOscillator(); o.type = t; o.frequency.value = 50 * r; o.connect(f); o.start(); return [o, r]; });
    f.type = 'lowpass'; f.Q.value = 2; g.gain.value = 0; f.connect(g); g.connect(this.bus); return { f, g, os };
  }
  hiss(type, freq, q) { const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; s.loop = true; f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.value = 0; s.connect(f); f.connect(g); g.connect(this.bus); s.start(0, Math.random()); return { f, g, s }; }
  volume(v) { this.vol = v; this.level(0.05); }
  /** Drops the game under a friend's voice, then brings it back. */
  duck(on) { if (on === this.low) return; this.low = on; this.level(on ? 0.08 : 0.35); }
  level(time) { if (this.master) this.master.gain.setTargetAtTime(this.vol * (this.low ? 0.4 : 1), this.ctx.currentTime, time); }
  drive(on) { if (this.bus) this.bus.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.12); if (!on) { for (const e of this.remote.values()) { e.os.forEach(([o]) => o.stop()); e.g.disconnect(); } this.remote.clear(); } }
  set(e, vf, thr, vol, top) {
    const t = this.ctx.currentTime, { rpm } = gearing(vf, top), hz = 44 + rpm * 105;
    e.os.forEach(([o, k]) => o.frequency.setTargetAtTime(hz * k, t, 0.05)); e.f.frequency.setTargetAtTime(240 + rpm * 700 + thr * 900, t, 0.06); e.g.gain.setTargetAtTime(vol * (0.5 + thr * 0.5), t, 0.06);
  }
  /** Four slightly detuned motors that rise with the throttle. */
  fly(c, others, cam, look) { if (!this.ctx) return; const t = this.ctx.currentTime, v = Math.hypot(c.vx, c.vz), hz = 175 + c.thr * 190 + v * 1.6; this.eng.os.forEach(([o], i) => o.frequency.setTargetAtTime(hz * (1 + i * 0.027), t, 0.06)); this.eng.f.frequency.setTargetAtTime(1500 + c.thr * 1500, t, 0.05); this.eng.g.gain.setTargetAtTime(0.045 + c.thr * 0.03, t, 0.05); this.grav.g.gain.setTargetAtTime(0, t, 0.05); this.slide.g.gain.setTargetAtTime(0, t, 0.05); this.whoosh.g.gain.setTargetAtTime(0, t, 0.05); this.wind.g.gain.setTargetAtTime(clamp(v / 60, 0, 1) * 0.28, t, 0.1); this.weather(others, cam, look, t); }
  update(c, others, cam, look) {
    if (!this.ctx) return; const t = this.ctx.currentTime, v = Math.abs(c.vf); const jet = !!c.spec.jets; this.whoosh.f.frequency.setTargetAtTime(jet ? 380 + v * 6 : 950, t, 0.1); this.whoosh.g.gain.setTargetAtTime(c.boosting ? (jet ? 0.85 : 0.3) : jet ? 0.08 + c.thr * 0.1 : 0, t, jet ? 0.12 : 0.05); this.set(this.eng, c.vf, c.thr, 0.1, c.spec.top);
    this.grav.g.gain.setTargetAtTime(c.ground ? clamp(v / 45, 0, 1) * (c.off ? 0.5 : 0.28) : 0, t, 0.05); this.slide.g.gain.setTargetAtTime(c.ground ? clamp(Math.abs(c.slip) * 1.5 - 0.12 + c.hand * 0.2, 0, 1) * clamp(v / 18, 0, 1) * 0.3 : 0, t, 0.06);
    this.wind.g.gain.setTargetAtTime(clamp(v / 60, 0, 1) ** 2 * 0.14 + (look.storm ? 0.16 : 0), t, 0.1); this.weather(others, cam, look, t);
  }
  weather(others, cam, look, t) {
    this.rain.g.gain.setTargetAtTime(look.rain ? 0.05 : 0, t, 0.3);
    for (const [id, o] of others) { if (o.drone) continue; const d = Math.hypot(o.x - cam.x, o.z - cam.z); let e = this.remote.get(id); if (!e) this.remote.set(id, (e = this.engine(false))); this.set(e, o.vf, o.thr ?? 1, 0.13 * clamp(1 - d / 70, 0, 1) ** 2, 45); }
    for (const [id, e] of this.remote) if (!others.has(id)) { e.os.forEach(([o]) => o.stop()); e.g.disconnect(); this.remote.delete(id); }
  }
  beep(f, len = 0.16, vol = 0.18) { if (!this.ctx) return; const c = this.ctx, o = c.createOscillator(), g = c.createGain(), t = c.currentTime; o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len); o.connect(g); g.connect(this.master); o.start(); o.stop(t + len); }
  /** Bending metal: a burst of clanging partials over a crunch. */
  crash(k) {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime, v = clamp(k / 18, 0.15, 0.8), out = c.createGain(); out.gain.setValueAtTime(v * 0.22, t); out.gain.exponentialRampToValueAtTime(0.001, t + 0.5); out.connect(this.master);
    for (const f of [311, 523, 787, 1240, 1870]) { const o = c.createOscillator(); o.type = 'square'; o.frequency.setValueAtTime(f * (0.9 + Math.random() * 0.25), t); o.frequency.exponentialRampToValueAtTime(f * 0.7, t + 0.4); const g = c.createGain(); g.gain.value = 0.28; o.connect(g); g.connect(out); o.start(t + Math.random() * 0.03); o.stop(t + 0.5); }
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; f.type = 'highpass'; f.frequency.value = 1500; g.gain.setValueAtTime(v * 0.7, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.38); s.connect(f); f.connect(g); g.connect(this.master); s.start(0, Math.random()); s.stop(t + 0.4);
  }
  thud(k) { if (!this.ctx) return; const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime; s.buffer = this.noise; f.type = 'lowpass'; f.frequency.value = 180 + k * 40; g.gain.setValueAtTime(clamp(k / 12, 0.08, 0.9), t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.28); s.connect(f); f.connect(g); g.connect(this.master); s.start(0, Math.random()); s.stop(t + 0.3); }
}

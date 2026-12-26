/**
 * Peer-to-peer voice. Each pair of players shares one RTCPeerConnection with a single two-way audio line.
 * The lower id always sends the offer; the other side asks for one with "hello", so the two never collide.
 */
export class Voice {
  constructor(signal, onChange) { this.signal = signal; this.onChange = onChange; this.peers = new Map(); this.ice = []; this.volume = 1; this.muted = {}; this.track = null; this.open = false; this.me = null; this.talk = {}; this.timer = setInterval(() => this.tick(), 120); }
  setup(me, ice) { if (me !== this.me) this.closeAll(); this.me = me; this.ice = ice || this.ice; }
  sync(ids) { for (const id of [...this.peers.keys()]) if (!ids.includes(id)) this.close(id); for (const id of ids) if (id !== this.me && !this.peers.has(id)) { this.peers.set(id, { hello: 0 }); } this.tick(); }

  async mic(on) {
    if (on && !this.track) {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser only allows the microphone on a secure (https) page.');
      const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).catch((e) => { throw new Error(e.name === 'NotAllowedError' ? 'Microphone is blocked. Allow it from the address bar, then try again.' : e.name === 'NotFoundError' ? 'No microphone found.' : 'Could not start the microphone.'); });
      this.track = s.getAudioTracks()[0]; this.track.onended = () => { this.track = null; this.open = false; this.push(); this.onChange({ on: false, error: 'The microphone was disconnected.' }); }; this.self = this.meter(s); this.push();
    }
    if (!on && this.track) { this.track.onended = null; this.track.stop(); this.track = null; this.self = null; this.push(); }
    this.gate(on);
  }
  gate(open) { this.open = open; if (this.track) this.track.enabled = open; }
  push() { for (const p of this.peers.values()) p.sender?.replaceTrack(this.track).catch(() => {}); }
  meter(stream) { if (!this.ctx) { const c = (this.ctx = new (window.AudioContext || window.webkitAudioContext)()); c.onerror = () => setTimeout(() => c.resume().catch(() => {}), 800); } this.ctx.resume(); const a = this.ctx.createAnalyser(); a.fftSize = 512; this.ctx.createMediaStreamSource(stream).connect(a); return { a, d: new Uint8Array(512), hold: 0 }; }
  level(m) { m.a.getByteTimeDomainData(m.d); let s = 0; for (const v of m.d) s += (v - 128) ** 2; if (Math.sqrt(s / 512) > 3.2) m.hold = 4; else m.hold = Math.max(0, m.hold - 1); return m.hold > 0; }

  build(id, sid) {
    const p = this.peers.get(id) || {}; this.teardown(p); this.peers.set(id, p); p.sid = sid; p.queue = [];
    const pc = (p.pc = new RTCPeerConnection({ iceServers: this.ice })); p.audio = new Audio(); p.audio.autoplay = true; p.audio.volume = this.volume; p.audio.muted = !!this.muted[id];
    pc.onicecandidate = (e) => e.candidate && p.pc === pc && this.signal(id, { sid, ice: e.candidate });
    pc.ontrack = (e) => { const s = new MediaStream([e.track]); p.audio.srcObject = s; p.audio.play().catch(() => addEventListener('pointerdown', () => p.audio?.play().catch(() => {}), { once: true })); p.meter = this.meter(s); };
    pc.onconnectionstatechange = () => { if (p.pc !== pc) return; if (pc.connectionState === 'failed') p.hello = 0; this.report(); };
    return p;
  }
  async handle(from, d) {
    if (!d || typeof d !== 'object' || !this.me) return;
    try {
      if (d.hello) { if (this.me > from) return; const sid = Math.random().toString(36).slice(2), p = this.build(from, sid); p.sender = p.pc.addTransceiver('audio', { direction: 'sendrecv' }).sender; await p.sender.replaceTrack(this.track); await p.pc.setLocalDescription(); if (p.sid === sid) this.signal(from, { sid, sdp: p.pc.localDescription }); return; }
      if (d.sdp?.type === 'offer') { if (this.me < from) return; const p = this.build(from, d.sid); p.hello = Date.now(); await p.pc.setRemoteDescription(d.sdp); const t = p.pc.getTransceivers()[0]; t.direction = 'sendrecv'; p.sender = t.sender; await p.sender.replaceTrack(this.track); await p.pc.setLocalDescription(); this.signal(from, { sid: d.sid, sdp: p.pc.localDescription }); return this.drain(p); }
      const p = this.peers.get(from); if (!p?.pc || p.sid !== d.sid) return;
      if (d.sdp) { await p.pc.setRemoteDescription(d.sdp); return this.drain(p); }
      if (d.ice) { if (p.pc.remoteDescription) await p.pc.addIceCandidate(d.ice); else p.queue.push(d.ice); }
    } catch (e) { console.warn('voice', from, e.message); }
  }
  drain(p) { for (const c of p.queue.splice(0)) p.pc.addIceCandidate(c).catch(() => {}); }

  tick() {
    const now = Date.now(), talk = {};
    for (const [id, p] of this.peers) {
      if (this.me > id && p.pc?.connectionState !== 'connected' && now - (p.hello || 0) > 8000) { p.hello = now; this.signal(id, { hello: 1 }); }
      if (p.meter && !this.muted[id] && this.level(p.meter)) talk[id] = true;
    }
    if (this.self && this.open && this.level(this.self)) talk[this.me] = true;
    if (Object.keys(talk).join() !== Object.keys(this.talk).join()) { this.talk = talk; this.onChange({ talking: talk }); }
  }
  report() { this.onChange({ link: Object.fromEntries([...this.peers].map(([id, p]) => [id, p.pc?.connectionState || 'new'])) }); }
  setVolume(v) { this.volume = v; for (const p of this.peers.values()) if (p.audio) p.audio.volume = v; }
  mute(id, on) { this.muted = { ...this.muted, [id]: on }; const p = this.peers.get(id); if (p?.audio) p.audio.muted = on; this.onChange({ muted: this.muted }); }
  teardown(p) { if (p.pc) { const pc = p.pc; p.pc = null; pc.onicecandidate = pc.ontrack = pc.onconnectionstatechange = null; pc.close(); } if (p.audio) { p.audio.srcObject = null; p.audio = null; } p.meter = null; p.sender = null; }
  close(id) { const p = this.peers.get(id); if (p) { this.teardown(p); this.peers.delete(id); this.report(); } }
  closeAll() { for (const id of [...this.peers.keys()]) this.close(id); }
}

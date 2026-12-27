import { clamp } from '../sim/rng.js';
const KEYS = { KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', Space: 'hand', ShiftLeft: 'shift', ShiftRight: 'shift', KeyE: 'e', KeyQ: 'q' };
const ACTIONS = { KeyR: 'reset', KeyC: 'camera', KeyM: 'mic', Escape: 'menu', Enter: 'chat', KeyV: 'ptt' };

export class Input {
  constructor(onAction) {
    this.keys = new Set(); this.fingers = new Map(); this.clear(); this.release(); this.on = onAction; this.active = false; this.pad = {};
    const typing = (e) => /INPUT|TEXTAREA|SELECT/.test(e.target.tagName);
    this.kd = (e) => {
      if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (this.active && KEYS[e.code]) { if (!this.keys.has(e.code)) { this.keys.add(e.code); this.sync(); } e.preventDefault(); }
      const a = ACTIONS[e.code]; if (a && !e.repeat && (this.active || a === 'ptt')) { this.on(a, true); }
    };
    this.ku = (e) => { if (this.keys.delete(e.code)) this.sync(); if (e.code === 'KeyV') this.on('ptt', false); };
    this.bl = () => { this.clear(); this.on('ptt', false); };
    addEventListener('keydown', this.kd); addEventListener('keyup', this.ku); addEventListener('blur', this.bl);
  }
  clear() { this.keys.clear(); this.down = {}; }
  /** Rebuild from every held key, so W and the up arrow can overlap. With left and right both held, the newer one steers. */
  sync() {
    const d = {}; for (const c of this.keys) { const k = KEYS[c]; d[k] = 1; if (k === 'left') d.right = 0; if (k === 'right') d.left = 0; }
    this.down = d;
  }
  /** One entry per finger: lifting one never lets go of a button another finger still holds. */
  press(id, key) { if (this.fingers.get(id) === key) return; this.fingers.delete(id); this.fingers.set(id, key); this.hold(); }
  release(id) { if (id === undefined) this.fingers.clear(); else this.fingers.delete(id); this.hold(); }
  hold() {
    const t = { steer: 0, up: 0, down: 0, hand: 0, boost: 0 }; for (const k of this.fingers.values()) { if (k === 'left') t.steer = 1; else if (k === 'right') t.steer = -1; else t[k] = 1; }
    this.touch = t;
  }
  read() {
    const d = this.down, t = this.touch; let steer = (d.left ? 1 : 0) - (d.right ? 1 : 0) + t.steer, up = d.up || t.up || 0, dn = d.down || t.down || 0, hand = !!(d.hand || t.hand), boost = !!(d.shift || d.e || t.boost);
    const p = [...(navigator.getGamepads?.() || [])].find((g) => g?.connected && g.mapping === 'standard');
    if (p) {
      const ax = Math.abs(p.axes[0]) > 0.12 ? p.axes[0] : 0; steer -= Math.sign(ax) * Math.abs(ax) ** 1.4; up = Math.max(up, p.buttons[7].value, p.buttons[0].value); dn = Math.max(dn, p.buttons[6].value, p.buttons[1].value); hand ||= p.buttons[2].pressed; boost ||= p.buttons[5].pressed; this.pad.dev = p;
      for (const [b, a] of [[3, 'camera'], [8, 'reset'], [9, 'menu']]) { if (p.buttons[b].pressed && !this.pad[b] && this.active) this.on(a, true); this.pad[b] = p.buttons[b].pressed; }
    }
    return { steer: clamp(steer, -1, 1), throttle: up, brake: dn, hand, boost };
  }
  /** Drone sticks: mode 2 on a gamepad, the layout FPV pilots use. */
  readDrone() {
    const d = this.down, s = this.sticks || {}, p = [...(navigator.getGamepads?.() || [])].find((g) => g?.connected && g.mapping === 'standard'), ax = (i) => { const v = p?.axes[i] || 0; return Math.abs(v) > 0.08 ? v : 0; };
    if (p) for (const [b, a] of [[3, 'camera'], [8, 'reset'], [9, 'menu']]) { if (p.buttons[b].pressed && !this.pad[b] && this.active) this.on(a, true); this.pad[b] = p.buttons[b].pressed; }
    const v = (a, b, st, pad) => clamp((d[a] ? 1 : 0) - (d[b] ? 1 : 0) + (st || 0) - pad, -1, 1);
    return { pitch: v('up', 'down', s.pitch, ax(3)), yaw: v('left', 'right', s.yaw, ax(0)), roll: v('q', 'e', s.roll, ax(2)), lift: v('hand', 'shift', s.lift, ax(1)) };
  }
  rumble(k, ms = 120) { this.pad.dev?.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: Math.min(1, k), weakMagnitude: Math.min(1, k * 0.7) }).catch(() => {}); }
  dispose() { removeEventListener('keydown', this.kd); removeEventListener('keyup', this.ku); removeEventListener('blur', this.bl); }
}

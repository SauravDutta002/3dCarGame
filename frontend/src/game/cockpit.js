import * as THREE from 'three';
import { gearing } from '../sim/physics.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0), TOP_KMH = 260;
const screenTex = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.redraw = (...a) => { draw(c.getContext('2d'), ...a); t.needsUpdate = true; }; return t; };
function dials(g) {
  g.fillStyle = '#12110f'; g.fillRect(0, 0, 512, 224); g.textAlign = 'center'; g.textBaseline = 'middle';
  for (const [cx, n, label, step] of [[116, 8, 'rpm x1000', 1], [396, 13, 'km/h', 20]]) {
    g.fillStyle = '#1f1d1a'; g.beginPath(); g.arc(cx, 112, 104, 0, 7); g.fill(); g.lineWidth = 4; g.strokeStyle = '#efb821'; g.stroke();
    for (let i = 0; i <= n; i++) { const a = Math.PI / 2 + 0.95 + (i / n) * 4.38, s = Math.sin(a), c = Math.cos(a), hot = step === 1 && i > 6; g.strokeStyle = g.fillStyle = hot ? '#ff5a3c' : '#fffaf0'; g.lineWidth = 5; g.beginPath(); g.moveTo(cx + c * 82, 112 + s * 82); g.lineTo(cx + c * 97, 112 + s * 97); g.stroke(); if (step === 1 || i % 2 === 0) { g.font = '700 22px "Overpass Variable", sans-serif'; g.fillText(i * step, cx + c * 63, 114 + s * 63); } }
    g.fillStyle = '#b9ae98'; g.font = '600 17px "Overpass Variable", sans-serif'; g.fillText(label, cx, 172);
  }
}

const weave = (g) => { g.fillStyle = '#1b1c1f'; g.fillRect(0, 0, 64, 64); for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const l = g.createLinearGradient(x * 8, y * 8, x * 8 + 8, y * 8 + 8), up = (x + y) % 2; l.addColorStop(0, up ? '#3d3f45' : '#17181a'); l.addColorStop(1, up ? '#232428' : '#2c2e33'); g.fillStyle = l; g.fillRect(x * 8, y * 8, 8, 8); } };
/** Rim path: round on top, flattened at the bottom like a race car's. */
const rimPoint = (a) => { const x = Math.cos(a) * 0.175, y = Math.sin(a) * 0.172, f = -0.128; return V(x, y < f ? f + (y - f) * 0.16 : y, 0); };
class Arc extends THREE.Curve { constructor(a, b) { super(); this.r = [a, b]; } getPoint(t, o = new THREE.Vector3()) { return o.copy(rimPoint(this.r[0] + (this.r[1] - this.r[0]) * t)); } }

/**
 * The driver's seat: dash, wheel, gloves and pillars built around the eye point, plus the car's own bonnet cut from its model.
 * fit: { base, top, front, half } is the windscreen measured from the model. Forward is +z, left is +x; the driver sits on the right.
 */
export class Cockpit {
  constructor(fit, spec, paint, crisp) {
    this.spec = spec; this.root = new THREE.Group(); this.own = []; this.hood = new THREE.Group(); this.hood.matrixAutoUpdate = false; this.steer = 0; this.sway = V(0, 0, 0);
    this.eye = V(-Math.min(0.37, fit.half * 0.47), fit.base + Math.min(0.27, (fit.top - fit.base) * 0.66), fit.front - 0.98); this.root.position.copy(this.eye); this.eye.y += 0.11; this.eye.z -= 0.04; // sit above the fittings to see the road and the bonnet
    const own = (o) => (this.own.push(o), o), mat = (c, e) => own(crisp(new THREE.MeshLambertMaterial({ color: c, emissive: e || '#000' }))), flat = (o) => own(crisp(new THREE.MeshBasicMaterial({ fog: false, ...o }))), gloss = (o) => own(crisp(new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.2, ...o })));
    const put = (g, m, x, y, z, to = this.root) => { const o = new THREE.Mesh(own(g), m); o.position.set(x, y, z); to.add(o); return o; }, box = (w, h, d, m, x, y, z, to) => put(new THREE.BoxGeometry(w, h, d), m, x, y, z, to);
    const bar = (a, b, r, m) => { const o = put(new THREE.CylinderGeometry(r, r, a.distanceTo(b), 12), m, 0, 0, 0); o.position.copy(a).lerp(b, 0.5); o.quaternion.setFromUnitVectors(UP, b.clone().sub(a).normalize()); return o; };
    const cf = own(screenTex(64, 64, weave)); cf.redraw(); cf.wrapS = cf.wrapT = THREE.RepeatWrapping; cf.repeat.set(16, 3);
    const soft = mat('#34343a'), black = mat('#1d1d21'), suede = mat('#26262b'), steel = gloss({ color: '#a9adb3', roughness: 0.3, metalness: 0.6 }), carbon = gloss({ map: cf, roughness: 0.28 }), suit = mat('#ded8c8'), glove = mat('#2a2a30'), coat = gloss({ roughness: 0.3 }), glow = (this.glow = flat({ color: '#28b8ff' })), cx = -this.eye.x, W = fit.half + 0.03;
    coat.color = paint.color; // follows the car's colour but never its scratches
    // dash: suede top, carbon face, a painted spear and a line of light
    box(W * 2, 0.3, 0.3, black, cx, -0.52, 0.86); put(new THREE.CylinderGeometry(0.045, 0.045, W * 2, 14).rotateZ(Math.PI / 2), suede, cx, -0.318, 0.7); box(W * 2, 0.02, 0.36, suede, cx, -0.29, 0.88); box(W * 2, 0.125, 0.012, carbon, cx, -0.415, 0.703).rotation.x = -0.12; box(W * 2, 0.006, 0.01, glow, cx, -0.353, 0.668); box(W * 2, 0.026, 0.02, coat, cx, -0.49, 0.7);
    for (const x of [cx + W - 0.16, cx + 0.02, cx - W + 0.12]) { put(new THREE.CylinderGeometry(0.036, 0.036, 0.02, 20).rotateX(Math.PI / 2), steel, x, -0.412, 0.695); put(new THREE.CylinderGeometry(0.029, 0.029, 0.022, 20).rotateX(Math.PI / 2), black, x, -0.412, 0.693); for (const i of [-1, 0, 1]) box(0.05, 0.005, 0.004, steel, x, -0.412 + i * 0.014, 0.681); }
    // live map on the centre screen, with toggles and a starter button below
    const con = new THREE.Group(); con.position.set(cx + 0.1, -0.318, 0.63); con.rotation.set(0.2, -0.42, 0); this.root.add(con); box(0.27, 0.175, 0.022, black, 0, 0, 0.012, con); box(0.276, 0.181, 0.012, steel, 0, 0, 0.018, con);
    this.map = own(screenTex(320, 200, (g, w, at) => this.drawMap(g, w, at))); put(new THREE.PlaneGeometry(0.252, 0.1575).rotateY(Math.PI), flat({ map: this.map }), 0, 0, 0, con);
    for (let i = 0; i < 5; i++) { box(0.03, 0.03, 0.02, black, 0.085 - i * 0.036, -0.117, 0.006, con); box(0.009, 0.026, 0.012, steel, 0.085 - i * 0.036, -0.112, -0.006, con).rotation.x = i % 2 ? 0.5 : -0.5; box(0.01, 0.005, 0.005, flat({ color: ['#5dd06a', '#efb821', '#5dd06a', '#ff4a32', '#5dd06a'][i] }), 0.085 - i * 0.036, -0.138, 0, con); }
    put(new THREE.CylinderGeometry(0.018, 0.02, 0.016, 20).rotateX(Math.PI / 2), flat({ color: '#ff3a26' }), -0.108, -0.119, 0, con); put(new THREE.TorusGeometry(0.021, 0.004, 8, 20), steel, -0.108, -0.119, -0.004, con);
    bar(V(cx - 0.06, -0.74, 0.42), V(cx - 0.05, -0.42, 0.45), 0.011, steel); put(new THREE.CylinderGeometry(0.022, 0.026, 0.075, 16), coat, cx - 0.05, -0.385, 0.45); put(new THREE.SphereGeometry(0.0225, 14, 8), steel, cx - 0.05, -0.35, 0.45);
    // pillars, header, roof, doors and a roll cage in the car's colour
    for (const s of [1, -1]) {
      const x = cx + s * W; bar(V(x, -0.33, 0.98), V(cx + s * (W - 0.1), 0.42, 0.5), 0.03, black); bar(V(x - s * 0.06, -0.36, 0.86), V(cx + s * (W - 0.15), 0.4, 0.42), 0.0185, coat); bar(V(cx + s * (W - 0.1), 0.42, 0.5), V(cx + s * (W - 0.1), 0.42, -0.6), 0.035, black); bar(V(x - s * 0.05, -0.34, 0.6), V(x - s * 0.05, -0.62, -0.1), 0.02, coat); bar(V(x - s * 0.05, -0.62, 0.6), V(x - s * 0.05, -0.34, -0.1), 0.02, coat);
      box(0.07, 0.4, 1.5, soft, x + s * 0.03, -0.51, 0.2); box(0.09, 0.03, 1.5, suede, x + s * 0.02, -0.3, 0.2); box(0.006, 0.006, 1.3, glow, x - s * 0.008, -0.335, 0.2);
      const pod = put(new THREE.SphereGeometry(0.075, 18, 12).scale(0.95, 0.72, 1.2), coat, x + s * 0.2, -0.17, 0.9); pod.rotation.y = s * 0.25; const g = put(new THREE.CircleGeometry(0.058, 22).scale(1.05, 0.78, 1).rotateY(Math.PI), (this.side ||= gloss({ color: '#cfd8dc', metalness: 1, roughness: 0.06 })), x + s * 0.185, -0.17, 0.822); g.rotation.y = -s * 0.32; bar(V(x, -0.27, 0.86), V(x + s * 0.17, -0.2, 0.9), 0.011, black);
    }
    bar(V(cx - W + 0.15, 0.4, 0.42), V(cx + W - 0.15, 0.4, 0.42), 0.0185, coat); box(W * 2 - 0.16, 0.05, 0.1, black, cx, 0.45, 0.48); box(W * 2 - 0.2, 0.03, 1.1, soft, cx, 0.48, -0.05); box(W * 2 - 0.12, 0.06, 0.012, black, cx, 0.41, 0.55);
    this.mirror = own(crisp(new THREE.MeshStandardMaterial({ color: '#cfd8dc', metalness: 1, roughness: 0.06 }))); this.live = flat({ color: '#e6ebee' }); const mx = cx * 0.94; box(0.35, 0.104, 0.024, black, mx, 0.262, 0.56); box(0.354, 0.108, 0.01, steel, mx, 0.262, 0.565); this.rear = box(0.33, 0.0895, 0.004, this.mirror, mx, 0.262, 0.5465); bar(V(mx, 0.31, 0.57), V(mx, 0.42, 0.54), 0.008, black);
    // instruments under a stitched hood
    const pod = new THREE.Group(); pod.position.set(0, -0.212, 0.75); pod.rotation.x = 0.16; this.root.add(pod); box(0.37, 0.17, 0.05, black, 0, 0, 0.035, pod); put(new THREE.CylinderGeometry(0.19, 0.19, 0.09, 28, 1, false, Math.PI / 2, Math.PI).rotateX(Math.PI / 2).scale(1, 0.16, 1), suede, 0, 0.082, 0.01, pod);
    const face = own(screenTex(512, 224, dials)); face.redraw(); const panel = put(new THREE.PlaneGeometry(0.33, 0.144).rotateY(Math.PI), flat({ map: face }), 0, 0, 0.008, pod), needle = flat({ color: '#ff7a1c' });
    this.needles = [116, 396].map((px) => { const n = new THREE.Group(); n.position.set(-(px / 512 - 0.5) * 0.33, 0, -0.004); panel.add(n); box(0.005, 0.056, 0.002, needle, 0, 0.022, 0, n); put(new THREE.CylinderGeometry(0.008, 0.008, 0.005, 12).rotateX(Math.PI / 2), needle, 0, 0, 0, n); put(new THREE.TorusGeometry(0.0685, 0.0022, 8, 40), glow, n.position.x, 0, -0.001, panel); return n; });
    this.digit = own(screenTex(64, 80, (g, t) => { g.fillStyle = '#12110f'; g.fillRect(0, 0, 64, 80); g.fillStyle = '#efb821'; g.font = '900 72px "Overpass Variable", sans-serif'; g.textAlign = 'center'; g.fillText(t, 32, 66); })); put(new THREE.PlaneGeometry(0.036, 0.045).rotateY(Math.PI), flat({ map: this.digit }), 0, -0.012, 0.004, pod);
    this.off = flat({ color: '#2c2a26' }); this.leds = Array.from({ length: 9 }, (_, i) => { const on = flat({ color: i < 4 ? '#5dd06a' : i < 7 ? '#efb821' : '#ff4a32' }), o = box(0.017, 0.009, 0.008, on, 0.112 - i * 0.028, 0.08, -0.012, pod); o.userData.on = on; return o; });
    // steering wheel: suede rim, painted grips, carbon spokes with buttons, paddles behind
    const col = new THREE.Group(); col.position.set(0, -0.247, 0.48); col.rotation.x = 0.36; this.root.add(col); this.wheel = new THREE.Group(); col.add(this.wheel); bar(V(0, -0.26, 0.49), V(0, -0.36, 0.74), 0.028, black);
    const arc = (a, b, r, m, n = 24) => put(new THREE.TubeGeometry(new Arc(a, b), n, r, 12, false), m, 0, 0, 0, this.wheel); arc(0, Math.PI * 2, 0.0148, suede, 72); arc(-0.42, 0.5, 0.0186, coat); arc(Math.PI - 0.5, Math.PI + 0.42, 0.0186, coat); arc(Math.PI / 2 - 0.1, Math.PI / 2 + 0.1, 0.0162, flat({ color: '#efb821' }), 6); for (const a of [0.52, -0.44, Math.PI - 0.52, Math.PI + 0.44]) arc(a - 0.012, a + 0.012, 0.0194, steel, 2);
    for (const a of [0.06, Math.PI - 0.06, -Math.PI / 2]) { const L = a < 0 ? 0.1 : 0.135, p = box(L, a < 0 ? 0.05 : 0.046, 0.008, carbon, Math.cos(a) * L * 0.75, Math.sin(a) * L * 0.75 - 0.004, 0.014, this.wheel); p.rotation.z = a; }
    box(0.115, 0.085, 0.02, black, 0, 0, 0.008, this.wheel); put(new THREE.CylinderGeometry(0.031, 0.034, 0.014, 26).rotateX(Math.PI / 2), coat, 0, 0, -0.006, this.wheel); put(new THREE.TorusGeometry(0.0335, 0.003, 8, 28), steel, 0, 0, -0.008, this.wheel); box(0.008, 0.034, 0.004, flat({ color: '#fffaf0' }), 0.006, 0, -0.015, this.wheel).rotation.z = 0.5; box(0.008, 0.034, 0.004, flat({ color: '#fffaf0' }), -0.008, 0, -0.015, this.wheel).rotation.z = 0.5;
    for (const [x, y, c] of [[0.086, 0.017, '#ff3a26'], [0.086, -0.011, '#efb821'], [0.112, 0.004, '#5dd06a'], [-0.086, 0.017, '#28b8ff'], [-0.086, -0.011, '#fffaf0'], [-0.112, 0.004, '#ff8a1c']]) { put(new THREE.CylinderGeometry(0.0075, 0.0085, 0.01, 14).rotateX(Math.PI / 2), flat({ color: c }), x, y, 0.006, this.wheel); }
    for (const s of [1, -1]) box(0.075, 0.034, 0.005, steel, s * 0.105, 0.062, 0.036, this.wheel).rotation.z = s * 0.35;
    // gloves hold the rim at nine and three; sleeves follow them
    this.arms = [1, -1].map((s) => {
      const hand = new THREE.Group(); hand.position.set(s * 0.175, 0.012, 0); this.wheel.add(hand); const palm = put(new THREE.SphereGeometry(0.036, 16, 12).scale(0.85, 1.25, 0.95), glove, s * 0.006, 0, -0.014, hand); palm.rotation.z = -s * 0.15; put(new THREE.SphereGeometry(0.026, 14, 10).scale(0.8, 1.15, 0.6), coat, s * 0.012, 0.002, -0.036, hand);
      for (let i = 0; i < 4; i++) { put(new THREE.CapsuleGeometry(0.0108, 0.03, 4, 10).rotateX(Math.PI / 2), glove, s * 0.004, 0.032 - i * 0.021, 0.016, hand); put(new THREE.SphereGeometry(0.0075, 8, 6), coat, s * 0.013, 0.032 - i * 0.021, -0.003, hand); } put(new THREE.CapsuleGeometry(0.0118, 0.038, 4, 10), glove, -s * 0.018, 0.026, -0.018, hand).rotation.z = s * 0.5;
      const cuff = put(new THREE.CylinderGeometry(0.0325, 0.036, 0.05, 16), coat, 0, 0, 0), arm = put(new THREE.CylinderGeometry(0.034, 0.055, 1, 16), suit, 0, 0, 0); return { s, hand, arm, cuff, elbow: V(s * 0.27, -0.64, 0.08) };
    });
    this.root.visible = this.hood.visible = false; this.a = V(0, 0, 0); this.b = V(0, 0, 0); this.tick = 0;
  }
  /** Line lights and dial rings share the car's neon colour. */
  tint(c) { this.glow.color.copy(c); }
  /** Shows the live picture behind the car, or plain reflective glass when tex is null. */
  useMirror(tex) { const m = tex ? this.live : this.mirror; if (tex && this.live.map !== tex) { this.live.map = tex; this.live.needsUpdate = true; } if (this.rear.material !== m) this.rear.material = m; }
  drawMap(g, w, at) {
    const K = 200 / 1000, P = (x, z) => [160 - x * K, 100 - z * K], line = (c, l) => { g.strokeStyle = c; g.lineWidth = l; g.beginPath(); for (let i = 0; i < w.n; i += 6) g.lineTo(...P(w.x[i], w.z[i])); g.closePath(); g.stroke(); }; g.fillStyle = '#0c1418'; g.fillRect(0, 0, 320, 200); g.strokeStyle = '#16262d'; g.lineWidth = 1; g.beginPath(); for (let i = 0; i < 320; i += 32) { g.moveTo(i, 0); g.lineTo(i, 200); g.moveTo(0, i); g.lineTo(320, i); } g.stroke();
    g.lineJoin = 'round'; const hue = `#${this.glow.color.getHexString()}`; line(hue, 8); line('#f4fbff', 3); const [x, y] = P(at.x, at.z); g.save(); g.translate(x, y); g.rotate(-at.yaw); g.fillStyle = '#efb821'; g.strokeStyle = '#0c1418'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, -15); g.lineTo(10, 11); g.lineTo(0, 5); g.lineTo(-10, 11); g.closePath(); g.stroke(); g.fill(); g.restore();
  }
  /** Cuts the bonnet, wings and bumper out of the car's own body so the view ahead matches the car (dents included). */
  setHood(meshes, front) {
    this.hood.children.forEach((m) => m.geometry.dispose()); this.hood.clear();
    for (const m of meshes) {
      const g = m.geometry, p = g.attributes.position, ix = g.index, n = ix ? ix.count : p.count, keep = []; for (let i = 0; i < n; i += 3) { const a = ix ? ix.getX(i) : i, b = ix ? ix.getX(i + 1) : i + 1, c = ix ? ix.getX(i + 2) : i + 2; if (Math.min(p.getZ(a), p.getZ(b), p.getZ(c)) > front - 0.06) keep.push(a, b, c); }
      if (!keep.length) continue; const h = new THREE.BufferGeometry(); for (const k in g.attributes) h.setAttribute(k, g.attributes[k]); h.setIndex(keep); const o = new THREE.Mesh(h, m.material); o.castShadow = m.castShadow; o.receiveShadow = m.receiveShadow; this.hood.add(o);
    }
  }
  show(on) { this.root.visible = this.hood.visible = on; }
  update(s, dt, w) {
    if (w && this.tick++ % 12 === 0) this.map.redraw(w, s);
    const k = Math.min(1, dt * 16); this.steer += (s.steer - this.steer) * k; this.wheel.rotation.z = -this.steer * 1.75;
    const { gear, rpm } = gearing(s.vf, this.spec.top), kmh = Math.abs(s.vf) * 3.6, buzz = Math.sin(performance.now() * 0.09) * 0.012; this.rev = (this.rev ?? rpm) + (rpm - (this.rev ?? rpm)) * k; const dial = (v) => 2.19 - 4.38 * Math.min(1, v) + buzz;
    this.needles[0].rotation.z = -dial(this.rev * 0.94); this.needles[1].rotation.z = -dial(kmh / TOP_KMH); this.leds.forEach((l, i) => { l.material = this.rev > 0.5 + i * 0.05 ? l.userData.on : this.off; }); if (gear !== this.gear) this.digit.redraw((this.gear = gear));
    for (const { s: side, hand, arm, cuff, elbow } of this.arms) { // sleeves run from the elbow to wherever the glove is
      const a = this.a.set(side * 0.012, -0.012, -0.03); hand.localToWorld(a); this.root.worldToLocal(a); const d = this.b.copy(a).sub(elbow), L = d.length(); d.divideScalar(L); arm.position.copy(elbow).addScaledVector(d, L / 2); arm.scale.y = L; arm.quaternion.setFromUnitVectors(UP, d); cuff.position.copy(a).addScaledVector(d, -0.02); cuff.quaternion.copy(arm.quaternion);
    }
  }
  /** Puts the camera at the driver's eyes: it leans with the car, looks into corners and gets pushed about by braking and bumps. */
  view(cam, body, dt, peek, shake, t) {
    body.updateWorldMatrix(true, false); const acc = body.rotation.x * -1.1, k = Math.min(1, dt * 6); this.sway.x += (body.rotation.z * 0.35 - this.sway.x) * k; this.sway.z += (acc * -0.7 - this.sway.z) * k;
    const e = this.a.copy(this.eye); e.x += this.sway.x; e.z += this.sway.z * 0.5; e.y += Math.sin(t * 83) * shake * 0.018; e.x += Math.sin(t * 71) * shake * 0.018; cam.position.copy(body.localToWorld(e)); body.getWorldQuaternion(cam.quaternion); cam.quaternion.multiply((this.q ||= new THREE.Quaternion()).setFromEuler(new THREE.Euler(-0.13, Math.PI + peek, 0, 'YXZ')));
  }
  dispose() { this.hood.children.forEach((m) => m.geometry.dispose()); this.own.forEach((o) => o.dispose()); this.root.removeFromParent(); this.hood.removeFromParent(); }
}

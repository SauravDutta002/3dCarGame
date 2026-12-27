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

/**
 * The driver's seat: dash, wheel, gloves and pillars built around the eye point, plus the car's own bonnet cut from its model.
 * fit: { base, top, front, half } is the windscreen measured from the model. Forward is +z, left is +x; the driver sits on the right.
 */
export class Cockpit {
  constructor(fit, spec, paint, crisp) {
    this.spec = spec; this.root = new THREE.Group(); this.own = []; this.hood = new THREE.Group(); this.hood.matrixAutoUpdate = false; this.steer = 0; this.sway = V(0, 0, 0);
    this.eye = V(-Math.min(0.37, fit.half * 0.47), fit.base + Math.min(0.27, (fit.top - fit.base) * 0.66), fit.front - 0.98); this.root.position.copy(this.eye); this.eye.y += 0.065; this.eye.z -= 0.05; // sit a little above the fittings to see the road
    const own = (o) => (this.own.push(o), o), mat = (c, e) => own(crisp(new THREE.MeshLambertMaterial({ color: c, emissive: e || '#000' }))), flat = (o) => own(crisp(new THREE.MeshBasicMaterial({ fog: false, ...o })));
    const put = (g, m, x, y, z, to = this.root) => { const o = new THREE.Mesh(own(g), m); o.position.set(x, y, z); to.add(o); return o; }, box = (w, h, d, m, x, y, z, to) => put(new THREE.BoxGeometry(w, h, d), m, x, y, z, to);
    const bar = (a, b, r, m) => { const o = put(new THREE.CylinderGeometry(r, r, a.distanceTo(b), 10), m, 0, 0, 0); o.position.copy(a).lerp(b, 0.5); o.quaternion.setFromUnitVectors(UP, b.clone().sub(a).normalize()); return o; };
    const soft = mat('#2b2926'), black = mat('#191816'), trim = mat('#3b3833'), steel = mat('#8d8a84'), cloth = mat('#b3202a'), glove = mat('#e9e2d0'), coat = mat('#fff'), cx = -this.eye.x, W = fit.half + 0.03;
    coat.color = paint.color; // follows the car's colour but never its scratches
    // dash, with a rolled top edge and a strip in the car's own colour
    box(W * 2, 0.34, 0.36, soft, cx, -0.45, 0.84); put(new THREE.CylinderGeometry(0.05, 0.05, W * 2, 12).rotateZ(Math.PI / 2), black, cx, -0.285, 0.69); box(W * 2, 0.02, 0.34, black, cx, -0.262, 0.87); box(W * 2, 0.035, 0.02, coat, cx, -0.375, 0.655);
    // centre console, switches and gear lever
    box(0.3, 0.2, 0.06, black, cx, -0.47, 0.64); for (let i = 0; i < 6; i++) { box(0.022, 0.03, 0.03, steel, cx - 0.1 + i * 0.04, -0.44, 0.6); box(0.016, 0.01, 0.01, flat({ color: i % 3 ? '#5dd06a' : '#ff5a3c' }), cx - 0.1 + i * 0.04, -0.405, 0.606); }
    bar(V(cx - 0.06, -0.72, 0.42), V(cx - 0.05, -0.36, 0.45), 0.011, steel); put(new THREE.SphereGeometry(0.03, 14, 10), cloth, cx - 0.05, -0.345, 0.45);
    // pillars, header, roof, doors and the roll cage
    for (const s of [1, -1]) {
      const x = cx + s * W; bar(V(x, -0.3, 0.98), V(cx + s * (W - 0.1), 0.38, 0.5), 0.033, soft); bar(V(x - s * 0.06, -0.32, 0.86), V(cx + s * (W - 0.15), 0.36, 0.42), 0.019, steel); bar(V(cx + s * (W - 0.1), 0.38, 0.5), V(cx + s * (W - 0.1), 0.38, -0.6), 0.035, soft);
      box(0.07, 0.42, 1.5, soft, x + s * 0.03, -0.47, 0.2); box(0.09, 0.03, 1.5, black, x + s * 0.02, -0.252, 0.2); box(0.05, 0.11, 0.17, coat, x + s * 0.2, -0.16, 0.86).rotation.y = s * 0.3; bar(V(x, -0.24, 0.84), V(x + s * 0.18, -0.18, 0.88), 0.012, black);
    }
    box(W * 2 - 0.16, 0.05, 0.1, soft, cx, 0.4, 0.48); box(W * 2 - 0.2, 0.03, 1.1, soft, cx, 0.43, -0.05); box(W * 2 - 0.12, 0.07, 0.012, black, cx, 0.355, 0.55);
    this.mirror = own(crisp(new THREE.MeshStandardMaterial({ color: '#cfd8dc', metalness: 1, roughness: 0.06 }))); box(0.25, 0.075, 0.03, black, cx, 0.245, 0.56); box(0.23, 0.058, 0.006, this.mirror, cx, 0.245, 0.543).rotation.x = -0.08; bar(V(cx, 0.28, 0.57), V(cx, 0.36, 0.54), 0.008, black);
    // instruments
    const pod = new THREE.Group(); pod.position.set(0, -0.2, 0.74); pod.rotation.x = 0.16; this.root.add(pod); box(0.37, 0.17, 0.05, black, 0, 0, 0.035, pod); put(new THREE.CylinderGeometry(0.19, 0.19, 0.09, 20, 1, false, Math.PI / 2, Math.PI).rotateX(Math.PI / 2).scale(1, 0.2, 1), black, 0, 0.08, 0.01, pod);
    const face = own(screenTex(512, 224, dials)); face.redraw(); const panel = put(new THREE.PlaneGeometry(0.33, 0.144).rotateY(Math.PI), flat({ map: face }), 0, 0, 0.008, pod), needle = flat({ color: '#ff8a1c' });
    this.needles = [116, 396].map((px) => { const n = new THREE.Group(); n.position.set(-(px / 512 - 0.5) * 0.33, 0, -0.004); panel.add(n); box(0.005, 0.056, 0.002, needle, 0, 0.022, 0, n); put(new THREE.CylinderGeometry(0.008, 0.008, 0.005, 12).rotateX(Math.PI / 2), needle, 0, 0, 0, n); return n; });
    this.digit = own(screenTex(64, 80, (g, t) => { g.fillStyle = '#12110f'; g.fillRect(0, 0, 64, 80); g.fillStyle = '#efb821'; g.font = '900 72px "Overpass Variable", sans-serif'; g.textAlign = 'center'; g.fillText(t, 32, 66); })); put(new THREE.PlaneGeometry(0.036, 0.045).rotateY(Math.PI), flat({ map: this.digit }), 0, -0.012, 0.004, pod);
    this.off = flat({ color: '#2c2a26' }); this.leds = Array.from({ length: 9 }, (_, i) => { const on = flat({ color: i < 4 ? '#5dd06a' : i < 7 ? '#efb821' : '#ff4a32' }), o = box(0.017, 0.009, 0.008, on, 0.112 - i * 0.028, 0.083, -0.012, pod); o.userData.on = on; return o; });
    // steering wheel: turns in its own plane, tipped toward the driver
    const col = new THREE.Group(); col.position.set(0, -0.245, 0.47); col.rotation.x = 0.36; this.root.add(col); this.wheel = new THREE.Group(); col.add(this.wheel); bar(V(0, -0.25, 0.48), V(0, -0.34, 0.74), 0.028, black);
    put(new THREE.TorusGeometry(0.172, 0.0155, 12, 44), black, 0, 0, 0, this.wheel); put(new THREE.TorusGeometry(0.172, 0.0166, 10, 6, 0.2).rotateZ(Math.PI / 2 - 0.1), flat({ color: '#efb821' }), 0, 0, 0, this.wheel);
    for (const a of [0, Math.PI, -Math.PI / 2]) { const p = box(0.135, 0.03, 0.007, steel, Math.cos(a) * 0.1, Math.sin(a) * 0.1, 0.012, this.wheel); p.rotation.z = a; }
    put(new THREE.CylinderGeometry(0.047, 0.052, 0.03, 24).rotateX(Math.PI / 2), black, 0, 0, 0.004, this.wheel); put(new THREE.CylinderGeometry(0.03, 0.03, 0.006, 20).rotateX(Math.PI / 2), coat, 0, 0, -0.013, this.wheel);
    // gloves hold the rim at nine and three; sleeves follow them
    this.arms = [1, -1].map((s) => {
      const hand = new THREE.Group(); hand.position.set(s * 0.172, 0.012, 0); this.wheel.add(hand); const palm = put(new THREE.SphereGeometry(0.036, 14, 10).scale(0.85, 1.25, 0.95), glove, s * 0.006, 0, -0.014, hand); palm.rotation.z = -s * 0.15;
      for (let i = 0; i < 4; i++) put(new THREE.CapsuleGeometry(0.0105, 0.03, 3, 8).rotateX(Math.PI / 2), glove, s * 0.004, 0.03 - i * 0.02, 0.016, hand); put(new THREE.CapsuleGeometry(0.0115, 0.036, 3, 8), glove, -s * 0.018, 0.026, -0.018, hand).rotation.z = s * 0.5;
      const cuff = put(new THREE.CylinderGeometry(0.031, 0.034, 0.05, 14), trim, 0, 0, 0), arm = put(new THREE.CylinderGeometry(0.034, 0.055, 1, 14), cloth, 0, 0, 0); return { s, hand, arm, cuff, elbow: V(s * 0.27, -0.6, 0.08) };
    });
    this.root.visible = this.hood.visible = false; this.a = V(0, 0, 0); this.b = V(0, 0, 0);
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
  update(s, dt) {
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
    const e = this.a.copy(this.eye); e.x += this.sway.x; e.z += this.sway.z * 0.5; e.y += Math.sin(t * 83) * shake * 0.018; e.x += Math.sin(t * 71) * shake * 0.018; cam.position.copy(body.localToWorld(e)); body.getWorldQuaternion(cam.quaternion); cam.quaternion.multiply((this.q ||= new THREE.Quaternion()).setFromEuler(new THREE.Euler(-0.075, Math.PI + peek, 0, 'YXZ')));
  }
  dispose() { this.hood.children.forEach((m) => m.geometry.dispose()); this.own.forEach((o) => o.dispose()); this.root.removeFromParent(); this.hood.removeFromParent(); }
}

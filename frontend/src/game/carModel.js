import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CARS } from '../sim/cars.js';

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), cache = new Map();
/** Cars write alpha 0 so the painterly filter leaves them crisp. */
const crisp = (m) => { m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a = 0.0;'); }; return m; };
const shared = {
  matte: crisp(new THREE.MeshLambertMaterial({ vertexColors: true })),
  Glass: crisp(new THREE.MeshPhongMaterial({ color: '#2b4150', specular: '#a9c4d4', shininess: 40 })),
  Headlight: crisp(new THREE.MeshLambertMaterial({ color: '#fff3d0', emissive: '#c9b98c' })),
  Ink: crisp(new THREE.MeshBasicMaterial({ color: '#17130f' })),
};
const SOLO = ['Paint', 'Glass', 'Headlight', 'Taillight', 'Decal', 'Ink'];

function bake(meshes, offset) {
  const by = new Map();
  for (const m of meshes) {
    const src = m.geometry, g = new THREE.BufferGeometry(), name = m.material.name, key = SOLO.includes(name) ? name : 'matte', n = src.attributes.position.count;
    for (const [a, k] of [['position', 3], ['normal', 3], ['uv', 2]]) { const at = src.attributes[a], out = new Float32Array(n * k); if (at) for (let i = 0; i < n; i++) for (let c = 0; c < k; c++) out[i * k + c] = at.getComponent(i, c); g.setAttribute(a, new THREE.BufferAttribute(out, k)); }
    if (src.index) g.setIndex(new THREE.BufferAttribute(new Uint32Array(src.index.array), 1));
    g.applyMatrix4(m.matrixWorld); if (offset) g.translate(-offset.x, -offset.y, -offset.z);
    if (key === 'matte') { const c = m.material.color, col = new Float32Array(n * 3); for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); }
    (by.get(key) || by.set(key, []).get(key)).push(g);
  }
  return [...by].map(([key, gs]) => [key, gs.length > 1 ? mergeGeometries(gs) : gs[0]]);
}
export function loadCar(id) {
  if (!cache.has(id)) cache.set(id, loader.loadAsync(`/models/${id}.glb`).then(({ scene }) => {
    scene.updateMatrixWorld(true); const S = CARS[id], groups = { body: [] };
    scene.traverse((o) => { if (!o.isMesh) return; let p = o, w = null; while (p && !w) { w = /^Wheel_(FL|FR|RL|RR)/.exec(p.name)?.[1]; p = p.parent; } (groups[w || 'body'] ||= []).push(o); });
    const out = { body: bake(groups.body), wheels: {} };
    for (const k of ['FL', 'FR', 'RL', 'RR']) {
      const box = new THREE.Box3(); groups[k].forEach((m) => box.expandByObject(m, true));
      const hub = new THREE.Vector3((k[1] === 'L' ? 1 : -1) * S.track, S.r, (box.min.z + box.max.z) / 2); out.wheels[k] = { hub, parts: bake(groups[k], hub) };
    }
    return out;
  }).catch((e) => { cache.delete(id); throw e; }));
  return cache.get(id);
}
function numberTex(n) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  g.fillStyle = '#f4f0e4'; g.fillRect(0, 0, 128, 128); g.strokeStyle = '#17130f'; g.lineWidth = 7; g.strokeRect(3, 3, 122, 122);
  g.fillStyle = '#17130f'; g.font = '800 88px "Overpass Variable", sans-serif'; g.textAlign = 'center'; g.fillText(String(n), 64, 95, 108);
  const t = new THREE.CanvasTexture(c); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function tagSprite() {
  const c = document.createElement('canvas'); c.width = 384; c.height = 72; const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, fog: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor })); s.scale.set(3.2, 0.6, 1); s.position.y = 2.7; s.userData.draw = (name, talk) => {
    const g = c.getContext('2d'); g.clearRect(0, 0, 384, 72); g.font = '700 38px "Overpass Variable", sans-serif'; g.textAlign = 'center'; const w = Math.min(330, g.measureText(name).width) + 36;
    g.fillStyle = talk ? '#efb821' : 'rgba(23,19,15,.72)'; g.beginPath(); g.roundRect(192 - w / 2, 6, w, 60, 8); g.fill(); g.fillStyle = talk ? '#17130f' : '#fbf6e8'; g.fillText(name, 192, 50, 330); t.needsUpdate = true;
  }; return s;
}

export class CarView {
  constructor(spec, { car, color, number, name }) {
    this.root = new THREE.Group(); this.tilt = new THREE.Group(); this.body = new THREE.Group(); this.root.add(this.tilt); this.tilt.add(this.body); this.root.rotation.order = 'YXZ';
    this.wheels = []; this.spin = 0; this.sq = 0; this.lean = 0; this.bob = 0; this.bobV = 0; this.dead = false; this.id = car;
    this.paint = crisp(new THREE.MeshPhongMaterial({ color, specular: '#5a5550', shininess: 28 }));
    this.tail = crisp(new THREE.MeshLambertMaterial({ color: '#c91c1c', emissive: '#ff2a1a', emissiveIntensity: 0.25 }));
    this.decal = crisp(new THREE.MeshLambertMaterial({ map: numberTex(number) }));
    if (name) { this.tag = tagSprite(); this.tag.userData.draw(name, false); this.name = name; this.root.add(this.tag); }
    this.ready = loadCar(car).then((t) => {
      if (this.dead) return; const mats = { ...shared, Paint: this.paint, Taillight: this.tail, Decal: this.decal };
      const add = (parent, parts) => parts.forEach(([k, g]) => { const m = new THREE.Mesh(g, mats[k]); m.castShadow = k !== 'Ink' && k !== 'Decal'; m.receiveShadow = k === 'Paint' || k === 'matte'; parent.add(m); });
      add(this.body, t.body); const rear = Math.min(...t.body.map(([, g]) => { if (!g.boundingBox) g.computeBoundingBox(); return g.boundingBox.min.z; })); for (const f of this.flames) f.position.z = rear + 0.06;
      for (const k of ['FL', 'FR', 'RL', 'RR']) { const st = new THREE.Group(), sp = new THREE.Group(); st.position.copy(t.wheels[k].hub); st.add(sp); add(sp, t.wheels[k].parts); this.tilt.add(st); this.wheels.push({ st, sp, front: k[0] === 'F' }); }
    });
    this.spec = spec; this.flames = [];
    for (const [r, l, c] of [[0.2, 1.5, '#ff8a1c'], [0.1, 0.95, '#fff3c4']]) { // boost flame: two nested cones behind the car
      const m = new THREE.Mesh(new THREE.ConeGeometry(r, l, 10, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -l / 2), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide, fog: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor }));
      m.position.set(0, 0.36, -spec.wb / 2 - 0.86); m.visible = false; this.body.add(m); this.flames.push(m);
    }
  }
  restyle({ color, number }) { this.paint.color.set(color); this.decal.map.dispose(); this.decal.map = numberTex(number); }
  setTalking(on) { if (this.tag && on !== this.talk) { this.talk = on; this.tag.userData.draw(this.name, on); } }
  /** s: { x, y, z, yaw, pitch, roll, vf, steer, brk, land, yawRate } */
  update(s, dt) {
    this.root.position.set(s.x, s.y, s.z); this.root.rotation.y = s.yaw; this.tilt.rotation.x = -s.pitch; this.tilt.rotation.z = s.roll;
    const acc = dt > 0 ? ((s.vf - (this.pvf ?? s.vf)) / dt) : 0; this.pvf = s.vf; const k = Math.min(1, dt * 7);
    this.sq += (Math.max(-14, Math.min(12, acc)) * 0.0045 - this.sq) * k; this.lean += (Math.max(-1, Math.min(1, s.vf * (s.yawRate || 0) * 0.05)) * 0.095 - this.lean) * k;
    if (s.land > 1) this.bobV -= s.land * 0.22; this.bobV += (-this.bob * 190 - this.bobV * 13) * Math.min(dt, 0.03); this.bob = Math.max(-0.14, Math.min(0.1, this.bob + this.bobV * Math.min(dt, 0.03)));
    this.body.rotation.x = -this.sq; this.body.rotation.z = this.lean; this.body.position.y = this.bob;
    this.spin += (s.vf / this.spec.r) * dt; for (const w of this.wheels) { w.sp.rotation.x = this.spin; if (w.front) w.st.rotation.y = s.steer * 0.5; }
    for (const [i, f] of this.flames.entries()) { f.visible = !!s.boosting; f.scale.set(1, 1, 0.7 + 0.5 * Math.abs(Math.sin(performance.now() * (0.031 + i * 0.013)))); }
    this.tail.emissiveIntensity = s.brk ? 1.6 : 0.25;
  }
  dispose() { this.dead = true; for (const f of this.flames) { f.geometry.dispose(); f.material.dispose(); } this.root.removeFromParent(); this.decal.map.dispose(); for (const m of [this.paint, this.tail, this.decal]) m.dispose(); if (this.tag) { this.tag.material.map.dispose(); this.tag.material.dispose(); } }
}

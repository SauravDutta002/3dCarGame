import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CARS } from '../sim/cars.js';

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), cache = new Map();
/** Cars write alpha 0 so the painterly filter leaves them crisp. */
const crisp = (m) => { m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a = 0.0;'); }; return m; };
/** Body paint that collects road dirt from the sills upward. */
const lacquer = (m, dirt, tone) => { m.onBeforeCompile = (s) => {
  s.uniforms.uDirt = dirt; s.uniforms.uTone = tone;
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vObj;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position;');
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vObj; uniform float uDirt; uniform vec3 uTone; float grime;')
    .replace('#include <color_fragment>', '#include <color_fragment>\nfloat blot = sin(vObj.x * 9.0 + vObj.z * 5.0) * sin(vObj.z * 11.0 - vObj.y * 7.0) * 0.16; grime = uDirt * smoothstep(1.0, 0.3, vObj.y + blot - max(0.0, -vObj.z) * 0.12); diffuseColor.rgb = mix(diffuseColor.rgb, uTone, grime * 0.8);')
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.95, grime);')
    .replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a = 0.0;'); }; return m; };
let envTex = null;
export const setEnv = (t) => { envTex = shared.Glass.envMap = t; shared.Glass.needsUpdate = true; };
export const setNight = (on) => { shared.Headlight.emissive.set(on ? '#fff0c4' : '#c9b98c'); shared.Headlight.emissiveIntensity = on ? 2.2 : 1; };
const shared = {
  matte: crisp(new THREE.MeshLambertMaterial({ vertexColors: true })),
  Glass: crisp(new THREE.MeshStandardMaterial({ color: '#22323d', roughness: 0.08, metalness: 0.55 })),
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
    this.paint = lacquer(new THREE.MeshStandardMaterial({ color, roughness: 0.3, metalness: 0.12, envMap: envTex, envMapIntensity: 0.8 }), (this.dirt = { value: 0 }), (this.dirtColor = { value: new THREE.Color('#b8a888') }));
    this.tail = crisp(new THREE.MeshLambertMaterial({ color: '#c91c1c', emissive: '#ff2a1a', emissiveIntensity: 0.25 }));
    this.decal = crisp(new THREE.MeshLambertMaterial({ map: numberTex(number) }));
    if (name) { this.tag = tagSprite(); this.tag.userData.draw(name, false); this.name = name; this.root.add(this.tag); }
    this.ready = loadCar(car).then((t) => {
      if (this.dead) return; const mats = { ...shared, Paint: this.paint, Taillight: this.tail, Decal: this.decal };
      const add = (parent, parts) => parts.forEach(([k, g]) => { const m = new THREE.Mesh(g, mats[k]); m.castShadow = k !== 'Ink' && k !== 'Decal'; m.receiveShadow = k === 'Paint' || k === 'matte'; parent.add(m); });
      add(this.body, t.body); const rear = Math.min(...t.body.map(([, g]) => { if (!g.boundingBox) g.computeBoundingBox(); return g.boundingBox.min.z; })); for (const f of this.flames) f.position.z = rear + 0.06;
      for (const k of ['FL', 'FR', 'RL', 'RR']) { const st = new THREE.Group(), sp = new THREE.Group(); st.position.copy(t.wheels[k].hub); st.add(sp); add(sp, t.wheels[k].parts); this.tilt.add(st); this.wheels.push({ st, sp, front: k[0] === 'F', hub: t.wheels[k].hub, drop: 0 }); }
    });
    this.spec = spec; this.flames = [];
    for (const [r, l, c] of [[0.2, 1.5, '#ff8a1c'], [0.1, 0.95, '#fff3c4']]) { // boost flame: two nested cones behind the car
      const m = new THREE.Mesh(new THREE.ConeGeometry(r, l, 10, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -l / 2), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide, fog: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor }));
      m.position.set(0, spec.pipe || 0.36, -spec.wb / 2 - 0.86); m.visible = false; this.body.add(m); this.flames.push(m);
    }
  }
  restyle({ color, number }) { this.paint.color.set(color); this.decal.map.dispose(); this.decal.map = numberTex(number); }
  setTalking(on) { if (this.tag && on !== this.talk) { this.talk = on; this.tag.userData.draw(this.name, on); } }
  /** s: { x, y, z, yaw, pitch, roll, vf, steer, brk, land, yawRate } */
  update(s, dt, w) {
    this.root.position.set(s.x, s.y, s.z); this.root.rotation.y = s.yaw; this.tilt.rotation.x = -s.pitch; this.tilt.rotation.z = s.roll;
    const acc = dt > 0 ? ((s.vf - (this.pvf ?? s.vf)) / dt) : 0; this.pvf = s.vf; const k = Math.min(1, dt * 7);
    this.sq += (Math.max(-14, Math.min(12, acc)) * 0.0045 - this.sq) * k; this.lean += (Math.max(-1, Math.min(1, s.vf * (s.yawRate || 0) * 0.05)) * 0.095 - this.lean) * k;
    if (s.land > 1) this.bobV -= s.land * 0.22; this.bobV += (-this.bob * 190 - this.bobV * 13) * Math.min(dt, 0.03); this.bob = Math.max(-0.14, Math.min(0.1, this.bob + this.bobV * Math.min(dt, 0.03)));
    this.body.rotation.x = -this.sq; this.body.rotation.z = this.lean; this.body.position.y = this.bob;
    this.spin += (s.vf / this.spec.r) * dt; const sy = Math.sin(s.yaw), cy = Math.cos(s.yaw);
    for (const q of this.wheels) { // each wheel follows the ground under it, and hangs down in the air
      q.sp.rotation.x = this.spin; if (q.front) q.st.rotation.y = s.steer * 0.5; if (!w) continue; const { x, z, y } = q.hub;
      const want = s.ground === false ? -0.13 : Math.max(-0.13, Math.min(0.1, w.height(s.x + sy * z + cy * x, s.z + cy * z - sy * x) - (s.y + z * Math.sin(s.pitch) + x * Math.sin(s.roll)))); q.drop += (want - q.drop) * Math.min(1, dt * 22); q.st.position.y = y + q.drop;
    }
    if (s.ground !== false) this.dirt.value = Math.min(0.9, this.dirt.value + Math.abs(s.vf) * dt * 0.00035);
    for (const [i, f] of this.flames.entries()) { f.visible = !!s.boosting; f.scale.set(1, 1, 0.7 + 0.5 * Math.abs(Math.sin(performance.now() * (0.031 + i * 0.013)))); }
    this.tail.emissiveIntensity = s.brk ? 1.6 : 0.25;
  }
  /** Turns the whole car into a see-through blue shape. */
  haunt() {
    const m = (this.spook = new THREE.MeshLambertMaterial({ color: '#8fdcff', emissive: '#2c86b8', transparent: true, opacity: 0.34, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor }));
    this.ready.then(() => this.root.traverse((o) => { if (o.isMesh && !this.flames.includes(o)) { if (o.material === shared.Ink) o.visible = false; o.material = m; o.castShadow = o.receiveShadow = false; } }), () => {}); return this;
  }
  dispose() { this.spook?.dispose(); this.dead = true; for (const f of this.flames) { f.geometry.dispose(); f.material.dispose(); } this.root.removeFromParent(); this.decal.map.dispose(); for (const m of [this.paint, this.tail, this.decal]) m.dispose(); if (this.tag) { this.tag.material.map.dispose(); this.tag.material.dispose(); } }
}

/** The FPV quad, as other players see it. */
export class DroneView {
  constructor({ color, name }) {
    this.root = new THREE.Group(); this.tilt = new THREE.Group(); this.root.add(this.tilt); this.props = []; this.mats = []; this.geos = [];
    const mat = (c, e) => { const m = crisp(new THREE.MeshLambertMaterial({ color: c, emissive: e || '#000' })); this.mats.push(m); return m; }, add = (g, m, x, y, z, ry = 0) => { this.geos.push(g); const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.rotation.y = ry; o.castShadow = true; this.tilt.add(o); return o; };
    const dark = mat('#1d1f23'), shell = mat(color), led = mat('#ff2a1a', '#ff2a1a'), lens = mat('#9fd0ff', '#3a6a8a'), B = (x, y, z) => new THREE.BoxGeometry(x, y, z);
    add(B(0.2, 0.05, 0.46), dark, 0, 0, 0); add(B(0.17, 0.11, 0.3), shell, 0, 0.08, -0.03); add(B(0.11, 0.11, 0.08), dark, 0, 0.09, 0.2); add(new THREE.CylinderGeometry(0.035, 0.035, 0.05, 10).rotateX(Math.PI / 2), lens, 0, 0.1, 0.26); add(B(0.16, 0.03, 0.03), led, 0, 0.03, -0.24);
    const blur = new THREE.MeshBasicMaterial({ color: '#23262a', transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide }); this.mats.push(blur);
    for (const r of [Math.PI / 4, -Math.PI / 4]) add(B(0.06, 0.03, 0.95), dark, 0, 0, 0, r);
    for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { add(new THREE.CylinderGeometry(0.045, 0.05, 0.08, 10), z > 0 ? shell : dark, x * 0.33, 0.04, z * 0.33); const d = add(new THREE.CircleGeometry(0.22, 18).rotateX(-Math.PI / 2), blur, x * 0.33, 0.1, z * 0.33); d.castShadow = false; this.props.push(add(B(0.42, 0.012, 0.035), dark, x * 0.33, 0.1, z * 0.33)); }
    if (name) { this.name = name; this.tag = tagSprite(); this.tag.position.y = 0.9; this.tag.userData.draw(name, false); this.root.add(this.tag); }
  }
  setTalking(on) { if (this.tag && on !== this.talk) { this.talk = on; this.tag.userData.draw(this.name, on); } }
  update(s) { this.root.position.set(s.x, s.y, s.z); this.root.rotation.y = s.yaw; this.tilt.rotation.set(-s.pitch, 0, s.roll); this.props.forEach((p, i) => { p.rotation.y += i % 2 ? 1.9 : -1.9; }); }
  dispose() { this.root.removeFromParent(); this.mats.forEach((m) => m.dispose()); this.geos.forEach((g) => g.dispose()); if (this.tag) { this.tag.material.map.dispose(); this.tag.material.dispose(); } }
}

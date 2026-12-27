import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CARS } from '../sim/cars.js';
import { Cockpit } from './cockpit.js';

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), cache = new Map();
/** Cars write alpha 0 so the painterly filter leaves them crisp. */
const crisp = (m) => { m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a = 0.0;'); }; return m; };
/** Body paint that collects road dirt from the sills upward. */
const lacquer = (m, dirt, tone, hurt, box) => { m.onBeforeCompile = (s) => {
  s.uniforms.uDirt = dirt; s.uniforms.uTone = tone; s.uniforms.uHurt = hurt; s.uniforms.uBox = box;
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vObj;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position;');
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vObj; uniform float uDirt; uniform vec3 uTone; uniform vec4 uHurt; uniform vec3 uBox; float grime;\nfloat h3(vec3 p){ p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }\nfloat vn(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y), mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }')
    .replace('#include <color_fragment>', `#include <color_fragment>\nfloat blot = sin(vObj.x * 9.0 + vObj.z * 5.0) * sin(vObj.z * 11.0 - vObj.y * 7.0) * 0.16; grime = uDirt * smoothstep(1.0, 0.3, vObj.y + blot - max(0.0, -vObj.z) * 0.12); diffuseColor.rgb = mix(diffuseColor.rgb, uTone, grime * 0.8);
      vec4 zone = uHurt * smoothstep(vec4(1.2, 1.2, 0.34, 0.34), vec4(0.15, 0.15, 0.0, 0.0), vec4(uBox.x - vObj.z, vObj.z - uBox.y, uBox.z - vObj.x, uBox.z + vObj.x)); float bash = max(max(zone.x, zone.y), max(zone.z, zone.w));
      float scuff = vn(vObj * vec3(9.0, 26.0, 7.0)) * 0.6 + vn(vObj * vec3(31.0, 70.0, 19.0)) * 0.4, deep = vn(vObj * 5.0);
      float bare = smoothstep(0.9 - bash * 0.42, 0.96 - bash * 0.42, scuff + deep * 0.12); diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 - bash * 0.35 * deep), mix(vec3(0.03, 0.027, 0.025), vec3(0.14, 0.135, 0.13), scuff), bare * step(0.05, bash));`)
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.95, max(grime, bash * 0.7));')
    .replace('#include <opaque_fragment>', `float rim = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.5); float lum = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722)); outgoingLight = mix(vec3(lum), outgoingLight, 1.0 + 0.32 * (1.0 - bash)) * 0.93 + vec3(0.75, 0.88, 1.0) * rim * 0.16 * (1.0 - max(grime, bash)); // richer colour under a clear coat\n#include <opaque_fragment>`)
    .replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a = 0.0;'); }; return m; };
let envTex = null;
export const setEnv = (t) => { envTex = shared.Glass.envMap = t; shared.Glass.needsUpdate = true; };
export const setNight = (on) => { shared.Headlight.emissive.set(on ? '#fff0c4' : '#c9b98c'); shared.Headlight.emissiveIntensity = on ? 2.2 : 1; };
const shared = {
  matte: crisp(new THREE.MeshLambertMaterial({ vertexColors: true })),
  Glass: crisp(new THREE.MeshStandardMaterial({ color: '#22323d', roughness: 0.08, metalness: 0.55 })),
  Headlight: crisp(new THREE.MeshLambertMaterial({ color: '#fff3d0', emissive: '#c9b98c' })),
  Ink: crisp(new THREE.MeshBasicMaterial({ color: '#17130f' })),
  Broken: crisp(new THREE.MeshLambertMaterial({ color: '#4a453d' })),
};
// ---- lights that glow: halos on the lamps, beams in the dark and neon under the car
export const eye = new THREE.Vector3();
let dark = 0.3, neonOn = true; export const setMood = (d) => { dark = d; }, setNeon = (on) => { neonOn = on; };
const ADD = { transparent: true, depthWrite: false, fog: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };
const glowTex = (rays) => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, '#fff'); r.addColorStop(rays ? 0.1 : 0.3, rays ? 'rgba(255,255,255,.55)' : 'rgba(255,255,255,.7)'); r.addColorStop(rays ? 0.35 : 0.65, rays ? 'rgba(255,255,255,.13)' : 'rgba(255,255,255,.22)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); if (rays) { const l = g.createLinearGradient(0, 0, 128, 0); l.addColorStop(0, 'rgba(255,255,255,0)'); l.addColorStop(0.5, 'rgba(255,255,255,.8)'); l.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = l; g.fillRect(0, 62.5, 128, 3); } return new THREE.CanvasTexture(c); };
let kit; const lights = () => (kit ||= {
  flare: glowTex(true), pool: glowTex(false), quad: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), cone: new THREE.CylinderGeometry(0.1, 1.9, 11, 20, 1, true).translate(0, -5.5, 0).rotateX(-Math.PI / 2 + 0.05),
  beam: new THREE.ShaderMaterial({ ...ADD, side: THREE.DoubleSide, uniforms: { k: { value: 0 } }, vertexShader: 'varying float l; varying float f; void main(){ l = uv.y; vec3 n = normalize(normalMatrix * normal); vec4 p = modelViewMatrix * vec4(position, 1.0); f = abs(dot(n, normalize(-p.xyz))); gl_Position = projectionMatrix * p; }', fragmentShader: 'uniform float k; varying float l; varying float f; void main(){ gl_FragColor = vec4(1.0, 0.93, 0.74, k * l * l * f * f); }' }),
});
/** Average position of the outermost lamps at one end of the car. */
function lampAt(parts, key, end) {
  const p = parts.find(([k]) => k === key)?.[1].attributes.position; if (!p) return null; let far = -1e9; for (let i = 0; i < p.count; i++) if (p.getX(i) > 0.1) far = Math.max(far, p.getZ(i) * end); let n = 0, x = 0, y = 0;
  for (let i = 0; i < p.count; i++) if (p.getX(i) > 0.1 && p.getZ(i) * end > far - 0.4) { x += p.getX(i); y += p.getY(i); n++; } return n ? [x / n, y / n, far * end] : null;
}
/** A bright version of the paint, or ice blue for greys. */
const neonFor = (color) => { const c = new THREE.Color(color), h = c.getHSL({}); return h.s < 0.25 ? c.set('#28b8ff') : c.setHSL(h.h, 1, 0.52); };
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
/** Pushes a point of the bodywork in. d: damage 0..1 for front, rear, left, right. box: front z, rear z, half width. */
function crumple(p, d, box) {
  const [x, y, z] = p, n = Math.sin(x * 6.3 + y * 5.1) * Math.sin(z * 5.7 + x * 2.9 + y * 4.3), ease = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
  const f = ease((z - box[0] + 1) / 1) * d[0], r = ease((box[1] + 1 - z) / 1) * d[1], l = ease((x - box[2] + 0.42) / 0.42) * d[2], q = ease((-x - box[2] + 0.42) / 0.42) * d[3], fold = (k, m) => (k > 0 ? Math.sin(Math.min(1, k / m) * Math.PI) * m : 0);
  p[0] = x - l * (0.15 + 0.1 * n) + q * (0.15 + 0.1 * n) + (f + r) * 0.07 * n; p[1] = y + (y > 0.55 ? fold(f, d[0]) * 0.2 + fold(r, d[1]) * 0.1 : 0) - (f + r) * 0.05 * (1 + n); p[2] = z - f * (0.3 + 0.16 * n) + r * (0.26 + 0.14 * n) + (l + q) * 0.05 * n; return p;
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
    this.paint = lacquer(new THREE.MeshStandardMaterial({ color, roughness: 0.2, metalness: 0.1, envMap: envTex, envMapIntensity: 0.62 }), (this.dirt = { value: 0 }), (this.dirtColor = { value: new THREE.Color('#b8a888') }), (this.hurt = { value: new THREE.Vector4() }), (this.box = { value: new THREE.Vector3(2.2, -2.2, 0.95) }));
    this.tail = crisp(new THREE.MeshLambertMaterial({ color: '#c91c1c', emissive: '#ff2a1a', emissiveIntensity: 0.25 }));
    this.decal = crisp(new THREE.MeshLambertMaterial({ map: numberTex(number) }));
    if (name) { this.tag = tagSprite(); this.tag.userData.draw(name, false); this.name = name; this.root.add(this.tag); }
    this.ready = loadCar(car).then((t) => {
      if (this.dead) return; const mats = { ...shared, Paint: this.paint, Taillight: this.tail, Decal: this.decal };
      const add = (parent, parts) => parts.map(([k, g]) => { const m = new THREE.Mesh(g, mats[k]); m.castShadow = k !== 'Ink' && k !== 'Decal'; m.receiveShadow = k === 'Paint' || k === 'matte'; m.userData.key = k; m.userData.whole = g; parent.add(m); return m; });
      this.panels = add(this.body, t.body); const rear = Math.min(...t.body.map(([, g]) => { if (!g.boundingBox) g.computeBoundingBox(); return g.boundingBox.min.z; })), edge = new THREE.Box3(); for (const [k, g] of t.body) if (k === 'Paint') edge.union(g.boundingBox); this.box.value.set(edge.max.z, edge.min.z, edge.max.x); for (const f of this.flames) if (!f.userData.jet) f.position.z = rear + 0.06; this.wire(t.body);
      for (const k of ['FL', 'FR', 'RL', 'RR']) { const st = new THREE.Group(), sp = new THREE.Group(); st.position.copy(t.wheels[k].hub); st.add(sp); add(sp, t.wheels[k].parts); this.tilt.add(st); this.wheels.push({ st, sp, front: k[0] === 'F', hub: t.wheels[k].hub, drop: 0 }); }
    });
    this.spec = spec; this.flames = []; const jets = spec.jets || [null];
    for (const jet of jets) for (const [r, l, c] of jet ? [[0.25, 3.1, '#ff6a14'], [0.18, 2.2, '#49a8ff'], [0.1, 1.5, '#f4fbff']] : [[0.2, 1.5, '#ff8a1c'], [0.1, 0.95, '#fff3c4']]) { // boost flame: two nested cones behind the car
      const m = new THREE.Mesh(new THREE.ConeGeometry(r, l, 10, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -l / 2), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide, fog: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor }));
      m.position.set(jet?.[0] || 0, jet?.[1] || spec.pipe || 0.36, jet?.[2] ?? -spec.wb / 2 - 0.86); m.userData.jet = !!jet; m.renderOrder = 6 + this.flames.length; m.visible = false; this.body.add(m); this.flames.push(m);
    }
  }
  /** Adds the glowing parts once the model is in and the lamps can be found. */
  wire(parts) {
    const K = lights(), fx = (this.fx = new THREE.Group()), spr = (at, c, s) => [1, -1].map((x) => { const o = new THREE.Sprite(new THREE.SpriteMaterial({ map: K.flare, color: c, ...ADD, opacity: 0 })); o.position.set(at[0] * x, at[1], at[2]); o.userData.s = s; fx.add(o); return o; }), f = lampAt(parts, 'Headlight', 1), r = lampAt(parts, 'Taillight', -1);
    this.front = f ? spr([f[0], f[1], f[2] + 0.1], '#ffeec2', 1.7) : []; this.rear = r ? spr([r[0], r[1], r[2] - 0.1], '#ff2414', 1.25) : []; this.beams = f ? [1, -1].map((x) => { const m = new THREE.Mesh(K.cone, K.beam); m.position.set(f[0] * x, f[1], f[2]); m.rotation.y = x * 0.03; fx.add(m); return m; }) : [];
    this.neonMat = new THREE.MeshBasicMaterial({ map: K.pool, color: neonFor(this.paint.color), ...ADD, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }); this.neon = new THREE.Mesh(K.quad, this.neonMat); this.neon.scale.set(this.spec.track * 2 + 2.7, 1, this.spec.wb + 3.4); this.neon.position.y = 0.09; this.neon.renderOrder = 2; this.tilt.add(this.neon); this.body.add(fx);
    if (this.spec.jets) this.burners = this.spec.jets.map(([x, y, z]) => { const o = new THREE.Sprite(new THREE.SpriteMaterial({ map: K.pool, color: '#ff8a2a', ...ADD, opacity: 0 })); o.position.set(x, y, z - 0.02); fx.add(o); return o; }); if (this.spook) this.fx.visible = this.neon.visible = false;
  }
  /** Lamps flare when they face you, brake lights flash, and everything glows harder in the dark. */
  shine(s) {
    if (!this.fx || this.spook) return; const dx = eye.x - s.x, dz = eye.z - s.z, L = Math.hypot(dx, dz) || 1, face = (dx * Math.sin(s.yaw) + dz * Math.cos(s.yaw)) / L, t = performance.now(), far = Math.min(1.8, 1 + L / 60);
    const lit = (list, k, big = 1) => { for (const o of list) { o.visible = k > 0.02 && !this.isIn; o.material.opacity = Math.min(1, k); o.scale.setScalar(o.userData.s * big * far * (0.75 + k * 0.35)); } };
    lit(this.front, Math.max(0, face) ** 1.6 * (0.4 + dark * 0.75), 0.7 + dark * 0.7); lit(this.rear, Math.max(0, -face) ** 1.3 * (s.brk ? 0.95 : dark * 0.5), s.brk ? 1.15 : 0.75);
    lights().beam.uniforms.k.value = dark > 0.45 ? dark * 0.2 : 0; for (const b of this.beams) b.visible = dark > 0.45 && !this.isIn && this.levels?.[0] !== 7;
    this.neon.visible = neonOn && L < 120 && s.ground !== false && !this.isIn; this.neonMat.opacity = 0.2 + dark * 0.45 + (s.boosting ? 0.12 : 0);
    for (const o of this.burners || []) { const k = s.boosting ? 1 : 0.35 + Math.min(0.35, Math.abs(s.vf) / 90); o.visible = !this.isIn; o.material.opacity = Math.max(0, 0.3 - face) * k * 0.6; o.scale.setScalar((s.boosting ? 1.7 : 0.95) * (0.92 + 0.08 * Math.sin(t * 0.05))); }
  }
  restyle({ color, number }) { this.paint.color.set(color); this.neonMat?.color.copy(neonFor(color)); this.decal.map.dispose(); this.decal.map = numberTex(number); }
  setTalking(on) { if (this.tag && on !== this.talk) { this.talk = on; this.tag.userData.draw(this.name, on); } }
  /** Shows damage on the body. Returns the zone that just got worse, or -1. */
  batter(d) {
    if (!this.panels) return -1; const lv = d.map((v) => Math.round(v * 7)), old = this.levels || [0, 0, 0, 0]; let worse = -1, more = 0; for (let i = 0; i < 4; i++) if (lv[i] - old[i] > more) { more = lv[i] - old[i]; worse = i; }
    if (lv.every((v, i) => v === old[i])) return -1; this.levels = lv; const k = lv.map((v) => v / 7), whole = lv.every((v) => !v), B = this.box.value.toArray(), p = [0, 0, 0]; this.hurt.value.set(...k);
    for (const m of this.panels) {
      const src = m.userData.whole, key = m.userData.key; if (key === 'Headlight') m.material = lv[0] > 4 ? shared.Broken : shared.Headlight; if (whole) { if (m.geometry !== src) { m.geometry.dispose(); m.geometry = src; } continue; }
      if (m.geometry === src) m.geometry = src.clone(); const a = src.attributes.position, o = m.geometry.attributes.position; for (let i = 0; i < a.count; i++) { p[0] = a.getX(i); p[1] = a.getY(i); p[2] = a.getZ(i); crumple(p, k, B); o.setXYZ(i, ...p); } o.needsUpdate = true; if (key === 'Paint' || key === 'matte') m.geometry.computeVertexNormals(); m.geometry.boundingSphere = null;
    }
    if (this.cabin) this.cabin.setHood(this.panels, this.fit.front); return worse;
  }
  /** Swaps between the car seen from outside and the driver's seat. */
  inside(on, s, dt, w) {
    if (!this.panels) return; if (on && !this.cabin) {
      const g = this.panels.find((m) => m.userData.key === 'Glass')?.userData.whole; g?.computeBoundingBox(); const b = g?.boundingBox; this.fit = b ? { base: b.min.y, top: b.max.y, front: b.max.z, half: Math.max(0.66, b.max.x) } : { base: 0.98, top: 1.38, front: 0.72, half: 0.7 };
      this.cabin = new Cockpit(this.fit, this.spec, this.paint, crisp); this.cabin.setHood(this.panels, this.fit.front); this.body.add(this.cabin.root, this.cabin.hood);
    }
    if (this.cabin) { if (on !== this.isIn) { this.isIn = on; this.cabin.show(on); for (const m of this.panels) m.visible = !on; this.cabin.tint(neonFor(this.paint.color)); this.cabin.mirror.envMap = envTex; this.cabin.mirror.needsUpdate = true; } if (on) this.cabin.update(s, dt, w); }
  }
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
    for (const [i, f] of this.flames.entries()) { const w = f.userData.jet && !s.boosting && Math.abs(s.vf) > 2; f.visible = !!s.boosting || w; const k = w ? 0.55 : 1; f.scale.set(k, k, (0.7 + 0.5 * Math.abs(Math.sin(performance.now() * (0.031 + i * 0.013)))) * (w ? 0.22 : 1)); }
    this.shine(s);
    this.tail.emissiveIntensity = s.brk ? 1.6 : 0.25;
  }
  /** Turns the whole car into a see-through blue shape. */
  haunt() {
    const m = (this.spook = new THREE.MeshLambertMaterial({ color: '#8fdcff', emissive: '#2c86b8', transparent: true, opacity: 0.34, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor }));
    this.ready.then(() => this.root.traverse((o) => { if (this.fx) this.fx.visible = this.neon.visible = false; if (o.isMesh && !this.flames.includes(o) && o !== this.neon && o.parent !== this.fx) { if (o.material === shared.Ink) o.visible = false; o.material = m; o.castShadow = o.receiveShadow = false; } }), () => {}); return this;
  }
  dispose() { this.neonMat?.dispose(); this.fx?.children.forEach((o) => o.isSprite && o.material.dispose()); this.cabin?.dispose(); for (const m of this.panels || []) if (m.geometry !== m.userData.whole) m.geometry.dispose(); this.spook?.dispose(); this.dead = true; for (const f of this.flames) { f.geometry.dispose(); f.material.dispose(); } this.root.removeFromParent(); this.decal.map.dispose(); for (const m of [this.paint, this.tail, this.decal]) m.dispose(); if (this.tag) { this.tag.material.map.dispose(); this.tag.material.dispose(); } }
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

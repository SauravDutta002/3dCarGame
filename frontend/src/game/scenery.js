import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GRID, CELL, HALF, SIZE, poseAt } from '../sim/track.js';
import { fbm, rng, noise2, clamp } from '../sim/rng.js';
import { LOOKS } from './looks.js';

const C = (h) => new THREE.Color(h);
let noiseTex;
function noiseTexture() {
  if (noiseTex) return noiseTex;
  const N = 256, d = new Uint8Array(N * N * 4), tile = (x, y, f, s, o) => { // blend copies so it repeats seamlessly
    const u = x / N, v = y / N, a = fbm(u * f, v * f, s, o), b = fbm((u - 1) * f, v * f, s, o), c = fbm(u * f, (v - 1) * f, s, o), e = fbm((u - 1) * f, (v - 1) * f, s, o);
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + e * u) * v;
  };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = (y * N + x) * 4; d[i] = clamp((tile(x, y, 6, 3, 4) - 0.5) * 2.2 + 0.5, 0, 1) * 255; d[i + 1] = clamp((tile(x, y, 22, 9, 3) - 0.5) * 2.2 + 0.5, 0, 1) * 255; d[i + 2] = noise2(x / 1.7, y / 1.7, 5) * 255; d[i + 3] = 255;
  }
  noiseTex = new THREE.DataTexture(d, N, N); noiseTex.wrapS = noiseTex.wrapT = THREE.RepeatWrapping; noiseTex.magFilter = THREE.LinearFilter; noiseTex.minFilter = THREE.LinearMipmapLinearFilter; noiseTex.generateMipmaps = true; noiseTex.anisotropy = 4; noiseTex.needsUpdate = true;
  return noiseTex;
}

/** Signed distance to the centre line. It interpolates cleanly, so ruts and edges stay sharp at 1 m per texel. */
function roadField(w) {
  const N = 1024, px = SIZE / N, near = new Float32Array(N * N).fill(1e9), lat = new Float32Array(N * N).fill(40), R = 16, rc = Math.ceil(R / px);
  for (let i = 0; i < w.n; i++) {
    const cx = Math.round((w.x[i] + HALF) / px), cz = Math.round((w.z[i] + HALF) / px);
    for (let v = Math.max(0, cz - rc); v < Math.min(N, cz + rc); v++) for (let u = Math.max(0, cx - rc); u < Math.min(N, cx + rc); u++) {
      const dx = (u + 0.5) * px - HALF - w.x[i], dz = (v + 0.5) * px - HALF - w.z[i], d = dx * dx + dz * dz, g = v * N + u;
      if (d < near[g] && d < R * R) { near[g] = d; lat[g] = dx * w.tz[i] - dz * w.tx[i]; }
    }
  }
  const h = new Uint16Array(N * N * 2); for (let i = 0; i < N * N; i++) { h[i * 2] = THREE.DataUtils.toHalfFloat(lat[i]); h[i * 2 + 1] = THREE.DataUtils.toHalfFloat(Math.min(near[i] < 1e8 ? Math.abs(lat[i]) + Math.max(0, Math.sqrt(near[i]) - 13) * 4 : 40, 40)); }
  const t = new THREE.DataTexture(h, N, N, THREE.RGFormat, THREE.HalfFloatType); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

function terrain(w, L) {
  const mat = new THREE.MeshLambertMaterial({ color: '#fff' }), field = roadField(w);
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uField: { value: field }, uNoise: { value: noiseTexture() }, uA: { value: C(L.a) }, uB: { value: C(L.b) }, uSlope: { value: C(L.slope) }, uRoad: { value: C(L.road) }, uRut: { value: C(L.rut) }, uHalf: { value: w.map.half }, uWet: { value: L.rain ? 1 : 0 }, uIce: { value: C(L.ice || '#fff') }, uLake: { value: w.map.lake ?? -999 } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; varying float vUp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position; vUp = normal.y;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vW; varying float vUp;
      uniform sampler2D uField, uNoise; uniform vec3 uA, uB, uSlope, uRoad, uRut; uniform float uHalf, uWet, uLake; uniform vec3 uIce;
      float bump(float x, float c, float r){ float d = (x - c) / r; return exp(-d * d); }`)
      .replace('#include <color_fragment>', `
      vec3 n1 = texture2D(uNoise, vW.xz / 97.0).rgb, n2 = texture2D(uNoise, vW.xz / 19.0).rgb, n3 = texture2D(uNoise, vW.zx / 4.3).rgb;
      vec2 fd = texture2D(uField, vW.xz / ${SIZE.toFixed(1)} + 0.5).rg; float lat = fd.r, d = fd.g; // unsigned copy avoids a false zero where the field ends
      vec3 g = mix(uA, uB, smoothstep(0.32, 0.68, n1.r * 0.65 + n2.r * 0.35));
      g = mix(g, uSlope, smoothstep(0.93, 0.8, vUp + (n2.g - 0.5) * 0.1));
      g *= 0.86 + 0.28 * n3.r; g *= 0.94 + 0.12 * step(0.62, n3.g);
      float edge = d + (n2.g - 0.5) * 2.4 + (n3.r - 0.5) * 1.1;
      float road = 1.0 - smoothstep(uHalf - 0.7, uHalf + 0.7, edge);
      float wob = (n1.g - 0.5) * 2.2;
      float rut = max(max(bump(lat, 0.9 + wob, 0.24), bump(lat, -0.75 + wob, 0.24)), 0.7 * max(bump(lat, 2.7 - wob, 0.2), bump(lat, -2.6 - wob * 0.6, 0.22)));
      vec3 r = uRoad * (0.9 + 0.2 * n3.r) * (0.93 + 0.14 * n2.r);
      r = mix(r, uRut, rut * (0.35 + 0.5 * n2.g)); r = mix(r, uRoad * 1.08, bump(d, uHalf - 0.9, 0.7) * 0.5);
      r = mix(r, uRut * 0.72, uWet * smoothstep(0.56, 0.7, n2.r) * 0.75);
      float ice = uLake > -900.0 ? smoothstep(uLake + 0.35, uLake + 0.08, vW.y) * smoothstep(0.4, 0.62, n1.g * 0.5 + n2.r * 0.5 + 0.16) : 0.0;
      vec3 iceC = uIce * (0.82 + 0.34 * n1.r); iceC = mix(iceC, vec3(0.9, 0.96, 1.0), 0.6 * smoothstep(0.035, 0.0, abs(n2.g - 0.5)));
      g = mix(g, iceC, ice); r = mix(r, mix(iceC, uRoad, 0.45), ice * 0.8);
      diffuseColor.rgb = mix(g, r, road);
      float relief = mix(n3.r * 0.09 + n2.g * 0.12, n3.r * 0.05 - rut * 0.06, road) * (1.0 - ice);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      { vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition); vec3 r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1);
        float near = 1.0 - smoothstep(18.0, 60.0, length(vViewPosition)); vec3 gr = sign(det) * (dFdx(relief) * r1 + dFdy(relief) * r2) * near * ${L.night ? '0.3' : '1.0'}; normal = normalize(abs(det) * normal - gr); }`);
  };
  const group = new THREE.Group(), T = 8, per = (GRID - 1) / T, nor = new Float32Array(GRID * GRID * 3), v = new THREE.Vector3();
  for (let z = 0; z < GRID; z++) for (let x = 0; x < GRID; x++) {
    const g = z * GRID + x, l = w.H[z * GRID + Math.max(0, x - 1)], r = w.H[z * GRID + Math.min(GRID - 1, x + 1)], u = w.H[Math.max(0, z - 1) * GRID + x], b = w.H[Math.min(GRID - 1, z + 1) * GRID + x];
    v.set(l - r, 2 * CELL, u - b).normalize(); nor.set([v.x, v.y, v.z], g * 3);
  }
  const idx = [];
  for (let z = 0; z < per; z++) for (let x = 0; x < per; x++) { const a = z * (per + 1) + x, b = a + 1, c = a + per + 1; idx.push(a, c, b, b, c, c + 1); }
  for (let tz = 0; tz < T; tz++) for (let tx = 0; tx < T; tx++) {
    const p = new Float32Array((per + 1) ** 2 * 3), nn = new Float32Array(p.length); let o = 0;
    for (let z = 0; z <= per; z++) for (let x = 0; x <= per; x++, o += 3) {
      const gx = tx * per + x, gz = tz * per + z, g = gz * GRID + gx;
      p[o] = gx * CELL - HALF; p[o + 1] = w.H[g]; p[o + 2] = gz * CELL - HALF; nn[o] = nor[g * 3]; nn[o + 1] = nor[g * 3 + 1]; nn[o + 2] = nor[g * 3 + 2];
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(p, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nn, 3)); geo.setIndex(idx); geo.computeBoundingSphere();
    const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; m.matrixAutoUpdate = false; group.add(m);
  }
  group.userData.dispose = () => field.dispose();
  return group;
}

function tint(geo, fn) {
  geo = geo.index ? geo.toNonIndexed() : geo; geo.deleteAttribute('uv');
  const p = geo.attributes.position, c = new Float32Array(p.count * 3), col = new THREE.Color();
  for (let i = 0; i < p.count; i++) { fn(col, p.getX(i), p.getY(i), p.getZ(i), i); c.set([col.r, col.g, col.b], i * 3); }
  geo.setAttribute('color', new THREE.BufferAttribute(c, 3)); return geo;
}
function limb(a, b, r0, r1, color, sides = 5) {
  const d = new THREE.Vector3().subVectors(b, a), g = new THREE.CylinderGeometry(r1, r0, d.length(), sides, 1, true); g.translate(0, d.length() / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); g.translate(a.x, a.y, a.z);
  const c = C(color); return tint(g, (o, x, y) => o.copy(c).multiplyScalar(0.8 + 0.035 * Math.min(8, y)));
}
function deadTree(seed) {
  const r = rng(seed), out = [], V = THREE.Vector3;
  const grow = (p, dir, len, rad, lvl) => {
    const q = p.clone().addScaledVector(dir, len); out.push(limb(p, q, rad, rad * 0.66, lvl ? '#8a7264' : '#77604f', lvl > 1 ? 3 : 5)); if (lvl > 3) return;
    for (let i = 0, n = lvl === 0 ? 3 : 2; i < n; i++) grow(q, dir.clone().add(new V((r() - 0.5) * 1.5, 0.15 + r() * 0.35, (r() - 0.5) * 1.5)).normalize(), len * (0.55 + r() * 0.25), rad * 0.62, lvl + 1);
    if (lvl < 2) grow(p.clone().lerp(q, 0.55 + r() * 0.2), dir.clone().add(new V((r() - 0.5) * 2.4, 0.2, (r() - 0.5) * 2.4)).normalize(), len * 0.5, rad * 0.4, lvl + 2);
  };
  grow(new V(0, -0.3, 0), new V((r() - 0.5) * 0.2, 1, (r() - 0.5) * 0.2).normalize(), 3.6, 0.3, 0); return mergeGeometries(out);
}
function pine(seed, snow) {
  const r = rng(seed), out = [limb(new THREE.Vector3(0, -0.4, 0), new THREE.Vector3(0, 2.4, 0), 0.24, 0.17, '#5a4334')], tiers = 5, dark = C(snow ? '#2f4a40' : '#2f4a38'), lite = C(snow ? '#f0f4f8' : '#5f7d4c');
  for (let t = 0; t < tiers; t++) {
    const rad = 2.1 - t * 0.38, y = 1.5 + t * 1.25, n = 9, g = new THREE.ConeGeometry(rad, 2.3, n, 1, true), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getY(i) < 0) { const k = i % (n + 1) === n ? 0 : i % (n + 1), j = k % 2 ? 0.72 : 1.08; p.setXYZ(i, p.getX(i) * j, p.getY(i) + (k % 2 ? 0.28 : -0.12), p.getZ(i) * j); }
    g.rotateY(r() * 6); g.translate((r() - 0.5) * 0.15, y + 1.1, (r() - 0.5) * 0.15); g.computeVertexNormals();
    out.push(tint(g, (o, x, yy, z) => { const rr = Math.hypot(x, z) / rad; o.copy(dark).lerp(lite, snow ? (rr < 0.22 || r() < 0.24 ? 0.8 : 0.08) : rr * 0.55 + t * 0.06); }));
  }
  return mergeGeometries(out);
}
function blob(x, y, z, s, c0, c1, r, flat = 0.75) {
  const g = new THREE.IcosahedronGeometry(s, 1), a = C(c0), b = C(c1), k = r() * 50; g.scale(1, flat, 1);
  const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const q = 0.82 + 0.36 * noise2(p.getX(i) * 1.7 + k, p.getY(i) * 1.7 + p.getZ(i) * 1.3, 4); p.setXYZ(i, p.getX(i) * q, p.getY(i) * q, p.getZ(i) * q); }
  g.computeVertexNormals(); g.translate(x, y, z); return tint(g, (o, X, Y) => o.copy(a).lerp(b, clamp((Y - y) / (s * 1.4) + 0.5, 0, 1)));
}
function tallTree(seed) {
  const r = rng(seed), h = 9 + r() * 3, out = [limb(new THREE.Vector3(0, -0.4, 0), new THREE.Vector3((r() - 0.5) * 0.8, h, (r() - 0.5) * 0.8), 0.36, 0.2, '#7a5140', 6)];
  for (let i = 0; i < 4; i++) { const a = r() * 6.28, y = h * (0.62 + i * 0.12), d = 1.5 * (1 - i * 0.18); out.push(limb(new THREE.Vector3(0, y - 1.2, 0), new THREE.Vector3(Math.cos(a) * d, y, Math.sin(a) * d), 0.1, 0.05, '#6d483a', 3), blob(Math.cos(a) * d, y + 0.4, Math.sin(a) * d, 1.9 - i * 0.2, '#2f4c37', '#64824f', r, 0.62)); }
  return mergeGeometries(out);
}
function bush(seed) { const r = rng(seed), out = []; for (let i = 0; i < 3; i++) out.push(blob((r() - 0.5) * 1.6, 0.45, (r() - 0.5) * 1.6, 0.6 + r() * 0.5, '#56683d', '#93a05f', r)); return mergeGeometries(out); }
const TREES = { dead: deadTree, pine: (s) => pine(s), snowpine: (s) => pine(s, true), tall: tallTree, bush };

function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }

function sky(L) {
  const m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { a: { value: C(L.top) }, b: { value: C(L.horizon) }, f: { value: C(L.fog) }, n: { value: noiseTexture() }, k: { value: L.cloud }, au: { value: L.night ? 1 : 0 }, t: { value: 0 }, s: { value: new THREE.Vector3(...L.dir).normalize() }, sc: { value: C(L.sun) } },
    vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w * 0.99999; }',
    fragmentShader: `varying vec3 d; uniform vec3 a, b, f, s, sc; uniform sampler2D n; uniform float k, t, au;
      void main(){ vec3 v = normalize(d); float h = max(v.y, 0.0); vec3 c = mix(b, a, pow(h, 0.55)); vec2 p = v.xz / (h + 0.22) * 0.16 + t * 0.0012;
        float q = texture2D(n, p).r * 0.65 + texture2D(n, p * 2.7 + 0.3).r * 0.35; float cl = smoothstep(0.75 - k * 0.42, 0.95 - k * 0.3, q) * smoothstep(0.02, 0.25, h);
        c = mix(c, mix(b, vec3(1.0), 0.55), cl * 0.8); c += sc * pow(max(dot(v, s), 0.0), 24.0) * 0.18; c = mix(f, c, smoothstep(-0.01, 0.16, v.y));  
        if (au > 0.0) { // stars, then two drifting curtains of light
          float st = texture2D(n, v.xz / (h + 0.4) * 3.7).b; c += vec3(0.8, 0.9, 1.0) * smoothstep(0.965, 1.0, st) * smoothstep(0.1, 0.4, h) * 0.7;
          vec2 q2 = v.xz / (h + 0.3); for (int i = 0; i < 2; i++) { float f = float(i); float w = texture2D(n, q2 * (0.07 + f * 0.03) + vec2(t * 0.0022, f * 0.37 - t * 0.0012)).r; float ray = 0.55 + 0.45 * texture2D(n, vec2(atan(v.x, v.z) * 2.2 + f, t * 0.006)).g;
            float band = smoothstep(0.13, 0.0, abs(w - 0.5)) * smoothstep(0.04, 0.24, h) * smoothstep(0.95, 0.35, h); c += mix(vec3(0.1, 0.95, 0.5), vec3(0.5, 0.25, 0.95), clamp(h * 1.5 + f * 0.25, 0.0, 1.0)) * band * ray * (0.75 - f * 0.25); } }
        gl_FragColor = vec4(c, 1.0); }` });
  const o = new THREE.Mesh(new THREE.SphereGeometry(800, 32, 16), m); o.frustumCulled = false; o.renderOrder = -10; return o;
}

function precipitation(L) {
  const N = L.rain ? 2600 : L.storm ? 5200 : 1800, r = rng(5), box = 44, seg = L.rain ? 2 : 1, p = new Float32Array(N * 3 * seg), e = new Float32Array(N * seg);
  for (let i = 0; i < N; i++) { const q = [r() * box, r() * box, r() * box]; for (let k = 0; k < seg; k++) { p.set(q, (i * seg + k) * 3); e[i * seg + k] = k; } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('e', new THREE.BufferAttribute(e, 1));
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: { value: 0 }, c: { value: new THREE.Vector3() }, px: { value: 1 } },
    vertexShader: `attribute float e; uniform float t, px; uniform vec3 c; varying float al; void main(){ vec3 q = position; ${L.rain ? 'q.y -= t * 26.0; q.x += t * 3.0;' : L.storm ? 'q.y -= t * 5.0; q.x += sin(t * 0.9 + position.z) * 1.5 + t * 15.0; q.z += t * 5.0;' : 'q.y -= t * 2.6; q.x += sin(t * 0.7 + position.z) * 1.2 + t * 2.0;'}
      vec3 o = c - ${(box / 2).toFixed(1)}; q = mod(q - o, ${box.toFixed(1)}) + o; ${L.rain ? 'q += e * vec3(-0.09, 0.8, 0.0);' : ''} vec4 mv = viewMatrix * vec4(q, 1.0); al = smoothstep(1.0, 4.0, -mv.z) * (1.0 - smoothstep(14.0, 22.0, -mv.z)); gl_Position = projectionMatrix * mv; gl_PointSize = px * 60.0 / -mv.z; }`,
    fragmentShader: `varying float al; void main(){ ${L.rain ? 'gl_FragColor = vec4(0.86, 0.92, 0.95, al * 0.3);' : 'float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(vec3(1.0), al * smoothstep(0.5, 0.2, d) * 0.9);'} }` });
  const o = L.rain ? new THREE.LineSegments(g, m) : new THREE.Points(g, m); o.frustumCulled = false; return o;
}

export function buildScenery(w, q) {
  const L = LOOKS[w.id], root = new THREE.Group(), P = w.props, M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), S = new THREE.Vector3(), T = new THREE.Vector3();
  const place = (x, y, z, yaw, s) => M.compose(T.set(x, y, z), Q.setFromAxisAngle(Y, yaw), typeof s === 'number' ? S.setScalar(s) : S.set(...s));
  const vc = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), own = [];
  const ground = terrain(w, L); root.add(ground); own.push(ground.userData);

  // trees and rocks are grouped into tiles so whole tiles can be culled
  const scatter = (geos, items, pick, color) => {
    const tiles = new Map();
    for (const it of items) { const k = `${Math.floor(it[0] / 200)},${Math.floor(it[2] / 200)},${pick(it)}`; (tiles.get(k) || tiles.set(k, []).get(k)).push(it); }
    for (const [k, list] of tiles) {
      const m = new THREE.InstancedMesh(geos[+k.split(',')[2]], vc, list.length);
      list.forEach((it, i) => { m.setMatrixAt(i, place(it[0], it[1], it[2], it[4], it[3])); m.setColorAt(i, color(it)); });
      m.castShadow = q.propShadow; m.computeBoundingSphere(); root.add(m); own.push(m);
    }
  };
  const col = new THREE.Color();
  scatter([1, 2, 3].map((s) => TREES[L.tree](s * 7 + 3)), P.trees, (t) => t[5] % 3, (t) => col.setScalar(0.86 + 0.28 * ((t[4] * 10) % 1)));
  const rr = rng(8), rocks = [0, 1].map(() => blob(0, 0, 0, 1, L.snow ? '#7d8592' : L.slope, L.snow ? '#eef2f6' : L.a, rr, 0.7));
  scatter(rocks, P.rocks, (t) => (t[5] < 0.5 ? 0 : 1), (t) => col.setScalar(0.85 + t[5] * 0.25));

  if (L.tufts && q.tufts) {
    const r = rng(3), g = new THREE.BufferGeometry(), v = [], N = Math.round(5000 * q.tufts), items = [];
    for (let b = 0; b < 5; b++) { const a = r() * 6.28, x = Math.cos(a) * 0.16, z = Math.sin(a) * 0.16, h = 0.3 + r() * 0.35; v.push(x - z * 0.4, 0, z + x * 0.4, x + z * 0.4, 0, z - x * 0.4, x * 2.6, h, z * 2.6); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(v.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    for (let i = 0; i < N * 2 && items.length < N; i++) { const k = (r() * w.n) | 0, s = r() < 0.5 ? 1 : -1, d = s * (w.map.half + 0.9 + r() * r() * 22), x = w.x[k] + w.tz[k] * d, z = w.z[k] - w.tx[k] * d; if (w.D[Math.round((z + HALF) / CELL) * GRID + Math.round((x + HALF) / CELL)] > w.map.half + 0.4) items.push([x, w.height(x, z) - 0.03, z, 0.7 + r() * 0.9, r() * 6.28]); }
    const m = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), items.length), base = C(L.tufts);
    items.forEach((it, i) => { m.setMatrixAt(i, place(it[0], it[1], it[2], it[4], it[3])); m.setColorAt(i, col.copy(base).multiplyScalar(0.8 + r() * 0.5)); }); m.receiveShadow = true; m.frustumCulled = false; root.add(m); own.push(m);
  }

  // fences: posts every ~4 m, two rails between neighbours
  const posts = [], rails = [];
  for (const side of [0, 1]) for (let i = 0; i < w.n; i += 2) {
    const f = w.fence[side][i], sg = side ? -1 : 1; if (!f) continue;
    const at = (k) => { const x = w.x[k] + w.tz[k] * f * sg, z = w.z[k] - w.tx[k] * f * sg; return [x, w.height(x, z), z]; }, a = at(i), j = (i + 2) % w.n;
    posts.push(a); if (w.fence[side][j]) rails.push([a, at(j)]);
  }
  if (posts.length) {
    const box = new THREE.BoxGeometry(1, 1, 1), wood = new THREE.MeshLambertMaterial({ color: L.fence }), pm = new THREE.InstancedMesh(box, wood, posts.length), rm = new THREE.InstancedMesh(box, wood, rails.length * 2), o = new THREE.Object3D();
    posts.forEach((p, i) => pm.setMatrixAt(i, place(p[0], p[1] + 0.5, p[2], i * 0.7, [0.16, 1.3 + (i % 3) * 0.06, 0.16])));
    rails.forEach(([a, b], i) => { for (let k = 0; k < 2; k++) { const y = 0.45 + k * 0.45; o.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + y, (a[2] + b[2]) / 2); o.lookAt(b[0], b[1] + y, b[2]); o.scale.set(0.07, 0.15, Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) + 0.1); o.updateMatrix(); rm.setMatrixAt(i * 2 + k, o.matrix); } });
    for (const m of [pm, rm]) { m.castShadow = q.propShadow; m.frustumCulled = false; root.add(m); own.push(m); }
  }

  const chevron = (dir) => canvasTex(128, 128, (g) => { g.fillStyle = '#23262a'; g.fillRect(0, 0, 128, 128); g.fillStyle = '#efb821'; g.fillRect(6, 6, 116, 116); g.fillStyle = '#23262a'; g.translate(64, 64); g.scale(dir > 0 ? 1 : -1, 1); g.beginPath(); g.moveTo(-34, 0); g.lineTo(6, -42); g.lineTo(32, -42); g.lineTo(-8, 0); g.lineTo(32, 42); g.lineTo(6, 42); g.fill(); });
  const plate = new THREE.PlaneGeometry(0.95, 0.95), stick = new THREE.BoxGeometry(0.09, 1.7, 0.07);
  for (const dir of [1, -1]) {
    const L2 = P.signs.filter((s) => s[4] === dir); if (!L2.length) continue;
    const a = new THREE.InstancedMesh(plate, new THREE.MeshLambertMaterial({ map: chevron(dir), side: THREE.DoubleSide }), L2.length), b = new THREE.InstancedMesh(stick, new THREE.MeshLambertMaterial({ color: '#6b5a4c' }), L2.length);
    L2.forEach((s, i) => { a.setMatrixAt(i, place(s[0] + Math.sin(s[3]) * 0.06, s[1] + 1.55, s[2] + Math.cos(s[3]) * 0.06, s[3], 1)); b.setMatrixAt(i, place(s[0], s[1] + 0.8, s[2], s[3], 1)); });
    for (const m of [a, b]) { m.castShadow = q.propShadow; m.frustumCulled = false; root.add(m); own.push(m); }
  }

  // roadside crowd
  const coat = tint(new THREE.CylinderGeometry(0.2, 0.27, 0.8, 7).translate(0, 1.05, 0), (o) => o.set('#fff')), legs = tint(new THREE.CylinderGeometry(0.2, 0.17, 0.7, 6).translate(0, 0.35, 0), (o) => o.set('#4a4c58')), head = tint(new THREE.IcosahedronGeometry(0.17, 1).translate(0, 1.62, 0), (o) => o.set('#d9b08c')), hat = tint(new THREE.CylinderGeometry(0.1, 0.18, 0.14, 7).translate(0, 1.77, 0), (o) => o.set('#c9c4ba'));
  const cm = new THREE.InstancedMesh(mergeGeometries([coat, legs, head, hat]), vc, P.crowd.length), coats = ['#c8553d', '#3e6fa3', '#d9a419', '#5c7a4e', '#8a5a83', '#d8d2c4', '#3b4452'];
  P.crowd.forEach((p, i) => { cm.setMatrixAt(i, place(p[0], p[1], p[2], p[3], 0.92 + p[4] * 0.16)); cm.setColorAt(i, col.set(coats[(p[4] * 97) % coats.length | 0])); }); cm.castShadow = q.propShadow; cm.frustumCulled = false; root.add(cm); own.push(cm);

  // start arch
  const s0 = poseAt(w, 0), arch = new THREE.Group(), span = w.map.half + 1.8, red = new THREE.MeshLambertMaterial({ color: '#b3202a' });
  for (const x of [-span, span]) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.5, 5.4, 0.5), red); m.position.set(x, 2.4, 0); arch.add(m); }
  const banner = canvasTex(1024, 128, (g) => { g.fillStyle = '#f1ebdc'; g.fillRect(0, 0, 1024, 128); for (let i = 0; i < 16; i++) for (let j = 0; j < 4; j++) if ((i + j) % 2) { g.fillStyle = '#23262a'; g.fillRect((i % 8) * 24 + (i > 7 ? 832 : 0), j * 32, 24, 32); } g.fillStyle = '#b3202a'; g.font = '800 92px "Overpass Variable", sans-serif'; g.textAlign = 'center'; g.fillText('DUSTLINE', 512, 98); });
  const bm = new THREE.Mesh(new THREE.BoxGeometry(span * 2 + 0.5, 1.3, 0.3), [red, red, red, red, new THREE.MeshLambertMaterial({ map: banner }), new THREE.MeshLambertMaterial({ map: banner })]); bm.position.y = 5; arch.add(bm);
  arch.position.set(s0.x, s0.y, s0.z); arch.rotation.y = s0.yaw; arch.traverse((o) => { o.castShadow = true; }); root.add(arch);

  if (w.map.water) { const m = new THREE.Mesh(new THREE.PlaneGeometry(SIZE, SIZE).rotateX(-Math.PI / 2), new THREE.MeshPhongMaterial({ color: '#7f979b', shininess: 60, specular: '#aab8b8', transparent: true, opacity: 0.82 })); m.position.y = w.water; root.add(m); }
  const dome = sky(L); root.add(dome);
  const rain = L.rain || L.snow ? precipitation(L) : null; if (rain) root.add(rain);
  const birds = [];
  if (L.birds) for (let i = 0; i < 9; i++) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.3, 0, 0, -0.3, 1.1, 0, -0.1, 0, 0, -0.3, 0, 0, 0.3, -1.1, 0, -0.1], 3));
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: '#3a3c40', side: THREE.DoubleSide })); m.frustumCulled = false; root.add(m); birds.push({ m, a: i * 0.35, h: 24 + (i % 3) * 3, r: 60 + (i % 4) * 7 });
  }

  const sun = new THREE.DirectionalLight(L.sun, L.sunI), hemi = new THREE.HemisphereLight(L.amb, L.gnd, L.ambI), dir = new THREE.Vector3(...L.dir).normalize();
  sun.castShadow = true; sun.shadow.mapSize.setScalar(q.shadow); const R = 46, cam = sun.shadow.camera; Object.assign(cam, { left: -R, right: R, top: R, bottom: -R, near: 10, far: 260 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.06;
  root.add(sun, sun.target, hemi);
  const f = new THREE.Vector3(), step = (2 * R) / q.shadow;
  return {
    root, dome, look: L, fog: new THREE.Fog(L.fog, L.near, L.far * q.fogMul), sun,
    update(t, camera, focus, px) {
      dome.position.copy(camera.position); dome.material.uniforms.t.value = t;
      if (rain) { rain.material.uniforms.t.value = t; rain.material.uniforms.c.value.copy(camera.position); rain.material.uniforms.px.value = px; }
      f.set(Math.round(focus.x / step) * step, Math.round(focus.y / step) * step, Math.round(focus.z / step) * step); sun.target.position.copy(f); sun.position.copy(f).addScaledVector(dir, 130);
      for (const b of birds) { const a = b.a + t * 0.16, fl = Math.sin(t * 7 + b.a * 9) * 0.45, p = b.m.geometry.attributes.position; b.m.position.set(focus.x + Math.cos(a) * b.r, focus.y + b.h, focus.z + Math.sin(a) * b.r); b.m.rotation.y = -a; p.setY(2, fl); p.setY(5, fl); p.needsUpdate = true; }
    },
    dispose() {
      own.forEach((o) => o.dispose?.()); sun.shadow.map?.dispose();
      root.traverse((o) => { o.geometry?.dispose(); for (const m of [].concat(o.material || [])) { if (m.map) m.map.dispose(); m.dispose(); } });
    },
  };
}

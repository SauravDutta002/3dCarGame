import * as THREE from 'three';
import { clamp } from '../sim/rng.js';

/** Soft puffs for dust, spray and powder. */
export class Dust {
  constructor(scene, n = 420) {
    this.n = n; this.i = 0; this.live = new Float32Array(n * 6); const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(n * 3).fill(-999); this.dat = new Float32Array(n * 2);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('dat', new THREE.BufferAttribute(this.dat, 2)); this.geo = g;
    this.mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { c: { value: new THREE.Color() }, h: { value: 800 } },
      vertexShader: 'attribute vec2 dat; uniform float h; varying float a; void main(){ vec4 m = viewMatrix * vec4(position, 1.0); a = dat.y * smoothstep(0.6, 3.0, -m.z); gl_Position = projectionMatrix * m; gl_PointSize = min(260.0, dat.x * h / -m.z); }',
      fragmentShader: 'uniform vec3 c; varying float a; void main(){ vec2 p = gl_PointCoord - 0.5; float d = length(p) + 0.05 * sin(atan(p.y, p.x) * 5.0); float k = smoothstep(0.5, 0.12, d) * a; if (k < 0.004) discard; gl_FragColor = vec4(c, k); }' });
    this.obj = new THREE.Points(g, this.mat); this.obj.frustumCulled = false; this.obj.renderOrder = 5; scene.add(this.obj);
  }
  puff(x, y, z, vx, vy, vz, size, life, alpha) { const i = this.i = (this.i + 1) % this.n; this.pos.set([x, y, z], i * 3); this.live.set([vx, vy, vz, life, life, size], i * 6); this.dat[i * 2] = size * 0.4; this.dat[i * 2 + 1] = alpha; (this.alpha ||= new Float32Array(this.n))[i] = alpha; }
  update(dt) {
    for (let i = 0; i < this.n; i++) { const o = i * 6, L = this.live; if (L[o + 3] <= 0) { this.dat[i * 2 + 1] = 0; continue; } L[o + 3] -= dt; const k = clamp(L[o + 3] / L[o + 4], 0, 1), d = 1 - dt * 1.7; for (let c = 0; c < 3; c++) { this.pos[i * 3 + c] += L[o + c] * dt; L[o + c] *= d; } this.dat[i * 2] = L[o + 5] * (0.4 + 1.6 * (1 - k)); this.dat[i * 2 + 1] = this.alpha[i] * k * Math.min(1, (1 - k) * 8); }
    this.geo.attributes.position.needsUpdate = this.geo.attributes.dat.needsUpdate = true;
  }
  dispose() { this.obj.removeFromParent(); this.geo.dispose(); this.mat.dispose(); }
}

/** Paint chips, bent trim and sparks thrown off in a crash. */
export class Scraps {
  constructor(scene, n = 90) {
    this.n = n; this.i = 0; this.p = Array.from({ length: n }, () => ({ life: 0 })); this.o = new THREE.Object3D(); this.c = new THREE.Color();
    this.obj = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), n); this.obj.frustumCulled = false; this.o.scale.setScalar(0); this.o.updateMatrix(); for (let i = 0; i < n; i++) { this.obj.setMatrixAt(i, this.o.matrix); this.obj.setColorAt(i, this.c); } scene.add(this.obj);
  }
  burst(x, y, z, vx, vz, color, count) {
    const R = Math.random, r = (k) => (R() - 0.5) * k;
    for (let q = 0; q < count; q++) { const i = (this.i = (this.i + 1) % this.n), hot = q % 2 === 0; this.p[i] = { x: x + r(0.8), y: y + r(0.4), z: z + r(0.8), vx: vx * 0.6 + r(9), vy: 1.5 + R() * 4.5, vz: vz * 0.6 + r(9), a: r(6), b: r(6), sa: r(24), sb: r(24), life: hot ? 0.35 + R() * 0.3 : 1.6 + R(), s: hot ? [0.02, 0.02, 0.16] : [0.05 + R() * 0.13, 0.015, 0.05 + R() * 0.1] }; this.obj.setColorAt(i, hot ? this.c.set('#ffb52e') : q % 4 === 1 ? this.c.copy(color).multiplyScalar(0.85) : this.c.set('#23211e')); }
    this.obj.instanceColor.needsUpdate = true;
  }
  update(dt, w) {
    if (!dt) return; let any = false; for (const [i, p] of this.p.entries()) {
      if (p.life <= 0) continue; any = true; p.life -= dt; p.vy -= 14.5 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.a += p.sa * dt; p.b += p.sb * dt; const g = w.height(p.x, p.z) + 0.03; if (p.y < g) { p.y = g; p.vy *= -0.35; p.vx *= 0.6; p.vz *= 0.6; p.sa *= 0.5; p.sb *= 0.5; }
      this.o.position.set(p.x, p.y, p.z); this.o.rotation.set(p.a, p.b, 0); this.o.scale.set(...p.s).multiplyScalar(p.life > 0 ? Math.min(1, p.life * 4) : 0); this.o.updateMatrix(); this.obj.setMatrixAt(i, this.o.matrix);
    }
    if (any) this.obj.instanceMatrix.needsUpdate = true;
  }
  dispose() { this.obj.removeFromParent(); this.obj.geometry.dispose(); this.obj.material.dispose(); this.obj.dispose(); }
}

/** One ring buffer of tyre-mark quads shared by every car. */
export class Skids {
  constructor(scene, n = 2600) {
    this.n = n; this.i = 0; this.last = new Map(); const g = this.geo = new THREE.BufferGeometry(), idx = new Uint32Array(n * 6); this.pos = new Float32Array(n * 12); this.al = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3], i * 6);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('al', new THREE.BufferAttribute(this.al, 1)); g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, uniforms: { c: { value: new THREE.Color() } },
      vertexShader: 'attribute float al; varying float a; void main(){ vec4 m = viewMatrix * vec4(position, 1.0); a = al * (1.0 - smoothstep(60.0, 130.0, -m.z)); gl_Position = projectionMatrix * m; }', fragmentShader: 'uniform vec3 c; varying float a; void main(){ gl_FragColor = vec4(c, a); }' });
    this.obj = new THREE.Mesh(g, this.mat); this.obj.frustumCulled = false; scene.add(this.obj);
  }
  mark(key, x, y, z, nx, nz, a) {
    const l = this.last.get(key); if (a <= 0.02) { this.last.delete(key); return; }
    if (l) { const d = Math.hypot(x - l.x, z - l.z); if (d < 0.35) return; if (d < 4) { const i = this.i = (this.i + 1) % this.n, w = 0.13; this.pos.set([l.x - l.nx * w, l.y, l.z - l.nz * w, l.x + l.nx * w, l.y, l.z + l.nz * w, x - nx * w, y, z - nz * w, x + nx * w, y, z + nz * w], i * 12); this.al.set([l.a, l.a, a, a], i * 4); for (let k = 1; k < 60; k++) { const j = ((i + k) % this.n) * 4; for (let q = 0; q < 4; q++) this.al[j + q] *= 0.97; } this.dirty = true; } }
    this.last.set(key, { x, y, z, nx, nz, a });
  }
  update() { if (this.dirty) { this.geo.attributes.position.needsUpdate = this.geo.attributes.al.needsUpdate = true; this.dirty = false; } }
  clear() { this.al.fill(0); this.last.clear(); this.dirty = true; }
  dispose() { this.obj.removeFromParent(); this.geo.dispose(); this.mat.dispose(); }
}

/** Kuwahara brush filter, gentle grade and vignette. Alpha 0 marks cars, which keep their ink lines. */
export class PaintPass {
  constructor(renderer, msaa) {
    this.r = renderer; this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: msaa }); this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.mat = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { t: { value: this.rt.texture }, p: { value: new THREE.Vector2() }, k: { value: 1 }, mb: { value: 0 } }, vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `varying vec2 u; uniform sampler2D t; uniform vec2 p; uniform float k, mb;
        vec4 best; void quad(vec2 s){ vec3 m = vec3(0.0), q = vec3(0.0); for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++) { vec3 c = min(texture2D(t, u + vec2(float(i), float(j)) * s * p * 1.35).rgb, 4.0); m += c; q += c * c; } m /= 9.0; q = abs(q / 9.0 - m * m); float v = q.r + q.g + q.b; if (v < best.a) best = vec4(m, v); }
        void main(){ vec4 o = texture2D(t, u); vec3 c = o.rgb;
          if (k > 0.0) { best = vec4(o.rgb, 1e9); quad(vec2(1.0, 1.0)); quad(vec2(-1.0, 1.0)); quad(vec2(1.0, -1.0)); quad(vec2(-1.0, -1.0)); c = mix(o.rgb, best.rgb, k * smoothstep(0.2, 0.95, o.a)); }
          if (mb > 0.0) { // streak outward from the vanishing point; cars (alpha 0) stay sharp and do not smear
            vec2 dv = u - vec2(0.5, 0.56); float s = mb * smoothstep(0.1, 0.62, length(dv)) * o.a, ww = 1.0; vec3 acc = c; for (int i = 1; i < 8; i++) { vec4 q = texture2D(t, u - dv * s * float(i) * 0.024); acc += min(q.rgb, 4.0) * q.a; ww += q.a; } c = mix(c, acc / ww, smoothstep(0.0, 0.12, s)); }
          c = c / (1.0 + max(max(c.r, max(c.g, c.b)) - 0.85, 0.0)); float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); c = mix(vec3(l), c, 0.98);
          vec2 q = u - 0.5; c *= 1.0 - dot(q, q) * 0.42; gl_FragColor = vec4(c, 1.0); #include <colorspace_fragment>
        }`.replace('; #include', ';\n#include') });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat); this.mesh.frustumCulled = false;
  }
  size(w, h) { this.rt.setSize(w, h); this.mat.uniforms.p.value.set(1 / w, 1 / h); }
  render(scene, camera, k, blur = 0) { this.mat.uniforms.k.value = k; this.mat.uniforms.mb.value = blur; this.r.setRenderTarget(this.rt); this.r.render(scene, camera); this.r.setRenderTarget(null); this.r.render(this.mesh, this.cam); }
  dispose() { this.rt.dispose(); this.mat.dispose(); this.mesh.geometry.dispose(); }
}

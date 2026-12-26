export const LOOKS = {
  dustbone: { top: '#4f86bd', horizon: '#e3e2d8', fog: '#dcd3c2', near: 90, far: 620, a: '#b3a48c', b: '#94856f', slope: '#8a7a66', road: '#cdbfa5', rut: '#9d8f78', sun: '#fff0d2', sunI: 3.02, amb: '#b9cbe0', gnd: '#a8927a', ambI: 2.62, dir: [0.55, 0.62, 0.4], tree: 'dead', dust: '#d6c7aa', cloud: 0.35, fence: '#7a644c' },
  greenmoor: { top: '#8db4d6', horizon: '#eceee6', fog: '#dfe4da', near: 100, far: 700, a: '#93a164', b: '#74884e', slope: '#7d7a55', road: '#b3a084', rut: '#8d7b62', sun: '#fff6df', sunI: 2.69, amb: '#cfdde8', gnd: '#8a8f5e', ambI: 2.80, dir: [-0.5, 0.7, 0.35], tree: 'bush', dust: '#cbb893', cloud: 0.75, birds: true, tufts: '#8c9b58', fence: '#7a644c' },
  rainwood: { top: '#78868a', horizon: '#b9c2b6', fog: '#a3aea1', near: 25, far: 300, a: '#56704c', b: '#3f5a42', slope: '#5d5740', road: '#9c8462', rut: '#6f5b43', sun: '#dfe6dc', sunI: 1.29, amb: '#b9c8c6', gnd: '#5a6348', ambI: 3.32, dir: [0.3, 0.85, -0.3], tree: 'tall', dust: '#8f8061', cloud: 0.9, rain: true, tufts: '#527046', fence: '#6a5240' },
  pinefall: { top: '#9fb9c6', horizon: '#e4e8dd', fog: '#ccd5c8', near: 45, far: 430, a: '#8a9660', b: '#687c4c', slope: '#7c7254', road: '#c6b593', rut: '#9a8a6c', sun: '#fff1cf', sunI: 2.80, amb: '#c3d3d4', gnd: '#7f8258', ambI: 2.54, dir: [0.6, 0.55, -0.45], tree: 'pine', dust: '#d3c4a0', cloud: 0.6, tufts: '#7f8f52', fence: '#6d543c' },
  whitepass: { top: '#8fb2d2', horizon: '#eef1f4', fog: '#e2e8ee', near: 60, far: 480, a: '#eef1f5', b: '#d5deea', slope: '#a9afb9', road: '#c9d3e2', rut: '#a3b1c7', sun: '#fff3e0', sunI: 2.24, amb: '#c4d6ee', gnd: '#c9d2e0', ambI: 2.80, dir: [-0.55, 0.5, -0.5], tree: 'snowpine', dust: '#f4f7fb', cloud: 0.7, snow: true, fence: '#6b5a4c' },
};
export const QUALITY = {
  low: { scale: 0.7, shadow: 512, propShadow: false, paint: 0, msaa: 2, tufts: 0, fogMul: 0.7 },
  medium: { scale: 0.85, shadow: 1024, propShadow: true, paint: 1, msaa: 2, tufts: 0.5, fogMul: 0.9 },
  high: { scale: 1, shadow: 2048, propShadow: true, paint: 1, msaa: 4, tufts: 1, fogMul: 1 },
};

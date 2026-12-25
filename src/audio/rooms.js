// Room acoustics. Impulse responses are computed from the real room sizes in layout.js: image-source early reflections,
// then a diffuse tail with its own decay time per frequency band. Built once per class, on first use.
import { rooms } from '../layout.js';
import { rng } from '../core/rng.js';

// rt = decay time (s) at <250 Hz, 250-1k, 1k-4k, >4k. wet = level against the dry sound. ref = energy a wall bounce keeps.
const classes = {
  corridor: { size: [3, 26, 3.1],    rt: [1.5, 1.6, 1.3, 0.75],   wet: 0.46, ref: 0.86 },
  hall:     { size: [10, 8, 4.2],    rt: [1.7, 1.7, 1.4, 0.8],    wet: 0.44, ref: 0.86 },
  ward:     { size: [8, 14, 3.6],    rt: [1.5, 1.4, 1.15, 0.7],   wet: 0.38, ref: 0.82 },
  tiled:    { size: [8, 6, 3.0],     rt: [1.0, 1.35, 1.45, 1.0],  wet: 0.52, ref: 0.93 },
  wood:     { size: [5, 7, 3.1],     rt: [0.6, 0.5, 0.42, 0.32],  wet: 0.24, ref: 0.62 },
  machine:  { size: [8, 8, 3.4],     rt: [1.1, 1.0, 0.85, 0.55],  wet: 0.36, ref: 0.80 },
  locker:   { size: [0.55, 0.5, 1.9], rt: [0.14, 0.12, 0.09, 0.05], wet: 0.40, ref: 0.80 },
};
const byRoom = { lobby: 'hall', reception: 'wood', pharmacy: 'wood', office: 'wood', records: 'wood', wardA: 'ward', childrens: 'ward',
  washroom: 'tiled', hydro: 'tiled', morgue: 'tiled', theatre: 'tiled', laundry: 'tiled', xray: 'machine', generator: 'machine' };
export const classOf = id => rooms[id]?.corridor ? 'corridor' : byRoom[id] ?? 'ward';
export const wetOf = cls => classes[cls].wet;

const cache = new Map();
export function impulse(ac, cls, short) {
  if (cache.has(cls)) return cache.get(cls);
  const c = classes[cls], sr = ac.sampleRate, rand = rng('ir-' + cls);
  const len = Math.max(0.15, Math.max(...c.rt) * (short ? 0.7 : 1.05)), N = Math.ceil(len * sr);
  const buf = ac.createBuffer(2, N, sr), L = buf.getChannelData(0), R = buf.getChannelData(1);
  // early reflections: mirror images of a source two steps ahead of the listener, both off-centre
  const [w, d, h] = c.size, s = [w * 0.37, d * 0.42, Math.min(h * 0.5, 1.4)], l = [w * 0.56, Math.min(d * 0.42 + Math.min(2, d * 0.3), d * 0.95), Math.min(h * 0.55, 1.6)];
  const direct = Math.hypot(s[0] - l[0], s[1] - l[1], s[2] - l[2]), O = 3;
  for (let i = -O; i <= O; i++) for (let j = -O; j <= O; j++) for (let k = -O; k <= O; k++) {
    const order = Math.abs(i) + Math.abs(j) + Math.abs(k); if (!order || order > 4) continue;
    const x = (i & 1 ? w - s[0] : s[0]) + i * w - l[0], y = (j & 1 ? d - s[1] : s[1]) + j * d - l[1], z = (k & 1 ? h - s[2] : s[2]) + k * h - l[2];
    const r = Math.hypot(x, y, z), t = (r - direct) / 343 + 0.0004, a = Math.pow(c.ref, order) * direct / r * 0.75, pan = x / r;
    for (const [ch, side] of [[L, -1], [R, 1]]) {
      const n = Math.round((t + side * -pan * 0.00028) * sr), g = a * (0.72 + 0.28 * side * pan);
      if (n > 0 && n < N - 2) { ch[n] += g * 0.6; ch[n + 1] += g * 0.3; ch[n - 1] += g * 0.1; }   // walls soften a click a little
    }
  }
  // diffuse tail in four bands (three one-pole splits), building up while the early echoes thin out
  const mix = Math.min(0.03, 0.0025 * Math.sqrt(w * d * h)), k = [250, 1000, 4000].map(f => 1 - Math.exp(-2 * Math.PI * f / sr));
  for (const ch of [L, R]) {
    let a = 0, b = 0, e = 0; const g = [1.9, 1.5, 1, 0.62], q = c.rt.map(t => Math.exp(-6.91 / (t * sr))), v = [1, 1, 1, 1], tail = 0.105;
    for (let n = 0; n < N; n++) {
      const x = rand() * 2 - 1; a += k[0] * (x - a); b += k[1] * (x - b); e += k[2] * (x - e);
      for (let m = 0; m < 4; m++) v[m] *= q[m];
      const on = Math.min(1, n / sr / mix), out = Math.min(1, (N - n) / (0.03 * sr));
      ch[n] += tail * on * on * out * (a * g[0] * v[0] * 2.4 + (b - a) * g[1] * v[1] + (e - b) * g[2] * v[2] + (x - e) * g[3] * v[3]) * (cls === 'locker' ? 2.5 : 1);
    }
  }
  let E = 0; for (let n = 0; n < N; n++) E += L[n] * L[n] + R[n] * R[n];
  const g = 1 / Math.sqrt(E / 2); for (let n = 0; n < N; n++) { L[n] *= g; R[n] *= g; }                 // unit energy: levels are set by `wet`
  cache.set(cls, buf); return buf;
}

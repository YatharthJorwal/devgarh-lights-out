// Things screwed to the building: lights, fans, pipes, conduit, switches, radiators, signs, the hydrotherapy tank.
import * as THREE from 'three';
import { rng } from '../core/rng.js';
import { loadModel } from '../core/assets.js';
import { Mesher, castLow, at } from './mesher.js';
import { T, rooms, doors } from './plan.js';
import { onWall, face } from './trim.js';

const mul = (m, ...a) => m.clone().multiply(at(...a));
const pt = (m, x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(m).toArray();

/* ---------- instanced sets that follow room visibility ---------- */
export class Instances {
  constructor(geo, mat, items, { shadow = false, dynamic = false, name = '' } = {}) {       // items: [{room, matrix}]
    this.items = items; this.mesh = new THREE.InstancedMesh(geo, mat, items.length); this.mesh.name = name; this.mesh.castShadow = shadow; if (geo.userData.low) castLow(this.mesh); this.mesh.receiveShadow = true; this.mesh.frustumCulled = false; this.on = items.map(() => true); this.slot = items.map((_, i) => i);
    if (dynamic) this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.pack(); }
  colour() { const n = this.items.length; this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3); this.col = new Float32Array(n * 3); return this; }
  setColour(i, r, g, b) { this.col[i * 3] = r; this.col[i * 3 + 1] = g; this.col[i * 3 + 2] = b; const s = this.slot[i]; if (s >= 0) { this.mesh.instanceColor.setXYZ(s, r, g, b); this.mesh.instanceColor.needsUpdate = true; } }
  setMatrix(i, m) { this.items[i].matrix.copy(m); if (this.slot[i] >= 0) { this.mesh.setMatrixAt(this.slot[i], m); this.mesh.instanceMatrix.needsUpdate = true; } }
  pack() { let n = 0; this.items.forEach((it, i) => { if (this.on[i]) { this.slot[i] = n; this.mesh.setMatrixAt(n, it.matrix); if (this.col) this.mesh.instanceColor.setXYZ(n, this.col[i * 3], this.col[i * 3 + 1], this.col[i * 3 + 2]); n++; } else this.slot[i] = -1; }); this.mesh.count = n; this.mesh.visible = n > 0; this.mesh.instanceMatrix.needsUpdate = true; if (this.col) this.mesh.instanceColor.needsUpdate = true; }
  show(set) { let ch = false; for (let i = 0; i < this.items.length; i++) { const v = set.has(this.items[i].room); if (v !== this.on[i]) { this.on[i] = v; ch = true; } } if (ch) this.pack(); }
}
/** Lit glass: instance colour is emitted light, not paint. */
function glowMaterial(o) { const m = new THREE.MeshStandardMaterial(o); m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', '').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n#ifdef USE_INSTANCING_COLOR\n totalEmissiveRadiance += vColor.rgb;\n#elif defined(USE_COLOR)\n totalEmissiveRadiance += vColor.rgb;\n#endif'); }; m.customProgramCacheKey = () => 'level-glow'; return m; }

/* ---------- lights ---------- */
const GLOW = { tube: [1.55, 1.85, 1.9], bulb: [3.6, 2.35, 1.15], lamp: [2.6, 1.8, 0.95], theatre: [2.6, 2.7, 2.5] };
export const LIGHTS = [
  ...[10.5, 15, 19.5, 24, 28.5, 33].map((x, i) => ({ room: 'corridorN', kind: 'tube', x, z: 9.5, tilt: i === 3 ? 0.30 : 0 })),
  ...[10.5, 15, 19, 25, 28.8, 33].map((x, i) => ({ room: 'corridorS', kind: 'tube', x, z: 21.5, tilt: i === 1 ? -0.34 : 0 })),
  ...[13.4, 17.8].map(z => ({ room: 'corridorW', kind: 'tube', x: 9.5, z, turn: 1 })), ...[13.4, 17.8].map(z => ({ room: 'corridorE', kind: 'tube', x: 34.5, z, turn: 1 })),
  { room: 'lobby', kind: 'lamp', x: 22, z: 25.4, drop: 1.1 }, { room: 'lobby', kind: 'lamp', x: 22, z: 28.9, drop: 1.1 },
  { room: 'reception', kind: 'tube', x: 14, z: 26 }, { room: 'pharmacy', kind: 'tube', x: 30, z: 26.2, turn: 1 },
  ...[8.9, 13.1, 17.3].map(z => ({ room: 'wardA', kind: 'shade', x: 4, z, drop: 0.95 })), { room: 'washroom', kind: 'bulb', x: 4, z: 23, drop: 0.55 },
  ...[8.6, 13.2].map(z => ({ room: 'childrens', kind: 'shade', x: 40, z, drop: 0.95 })), { room: 'xray', kind: 'tube', x: 40, z: 19.4 },
  { room: 'generator', kind: 'lamp', x: 12.2, z: 4.6, drop: 0.85 }, { room: 'laundry', kind: 'lamp', x: 18.4, z: 4, drop: 0.7 }, { room: 'laundry', kind: 'bulb', x: 22.2, z: 4.4, drop: 0.7 },
  { room: 'office', kind: 'shade', x: 26.5, z: 3.4, drop: 0.7 }, { room: 'morgue', kind: 'tube', x: 31, z: 4, turn: 1 }, { room: 'morgue', kind: 'tube', x: 34, z: 4, turn: 1 },
  { room: 'theatre', kind: 'theatre', x: 15, z: 15.4 }, { room: 'theatre', kind: 'tube', x: 12.9, z: 12.6 }, { room: 'theatre', kind: 'tube', x: 17.1, z: 18.4 },
  { room: 'records', kind: 'bulb', x: 22, z: 13.4, drop: 0.6 }, { room: 'records', kind: 'bulb', x: 22, z: 17.4, drop: 0.6 },
  { room: 'hydro', kind: 'bulb', x: 28.1, z: 15.2, drop: 0.8 }, { room: 'hydro', kind: 'shade', x: 31.6, z: 17.6, drop: 0.8 },
];
const BULB = [[0.0, -0.062], [0.018, -0.058], [0.029, -0.043], [0.032, -0.028], [0.028, -0.010], [0.017, 0.012], [0.013, 0.028]];
const SHADE = [[0.215, 0], [0.222, 0.004], [0.216, 0.012], [0.185, 0.045], [0.12, 0.085], [0.055, 0.112], [0.04, 0.135], [0.038, 0.175], [0.03, 0.18]];
const rose = (R, x, h, z, r = 0.045) => R.b('plastic_black').lathe(at(x, h, z, 0, Math.PI), [[r, 0], [r, 0.012], [r * 0.7, 0.03], [r * 0.25, 0.04], [0, 0.041]], { sides: 8, k: 0.9 });
const inside = (M, m, prof, o) => M.lathe(m, [...prof].reverse().map(([r, y]) => [Math.max(0, r - 0.003), y]), o);

export async function buildLights(room, group, { quality }) {
  const sets = { tube: [], bulb: [], theatre: [], lamp: [] }, fixtures = [], r = rng('lights');
  LIGHTS.forEach((L, n) => {
    const R = room(L.room), h = rooms[L.room].h, p = { id: `${L.room}_${n}`, room: L.room, kind: L.kind === 'tube' || L.kind === 'theatre' ? L.kind : 'bulb', position: new THREE.Vector3() }; let set, matrix;
    if (L.kind === 'tube') {
      const y = h - (h > 3.3 ? 0.62 : 0.36), ry = (L.turn ? Math.PI / 2 : 0) + r.range(-0.02, 0.02), tl = L.tilt ?? r.range(-0.012, 0.012), m = mul(at(L.x, y, L.z, ry), 0, tl ? -Math.abs(Math.sin(tl)) * 0.5 : 0, 0, 0, 0, tl), P = R.b('metal_paint'), E = P;
      P.shadow.box(mul(m, 0, 0.03, 0), 1.26, 0.04, 0.19, { b: 0 });
      P.box(mul(m, 0, 0.042, 0), 1.26, 0.046, 0.05, { b: 0.006, c: [0.82, 0.84, 0.8], seg: 2 });
      for (const s of [-1, 1]) { P.box(mul(m, 0, 0.030, s * 0.062, 0, s * 0.62), 1.24, 0.003, 0.092, { b: 0, k: 0.8, seg: 2 }); R.b('plastic_black').box(mul(m, s * 0.612, 0.004, 0), 0.018, 0.05, 0.034, { b: 0.004 }); P.box(mul(m, s * 0.632, 0.036, 0), 0.006, 0.055, 0.14, { b: 0.001, k: 0.75 });
        const a = pt(m, s * 0.45, 0.06, 0), fell = L.tilt && s === (L.tilt > 0 ? -1 : 1); if (!fell) P.tube([a, [a[0], h, a[2]]], 0.0045, { sides: 5, k: 0.6, step: 3 }); else P.tube([[a[0], h, a[2]], [a[0] + 0.02, h - 0.1, a[2] + 0.02], [a[0] - 0.03, h - 0.19, a[2]]], 0.004, { sides: 5, k: 0.6 }); rose(R, a[0], h, a[2], 0.028); }
      const c0 = pt(m, 0, 0.06, 0); R.b('plastic_black').tube([c0, [c0[0] + 0.02, h - 0.16, c0[2] + 0.03], [c0[0], h, c0[2]]], 0.004, { sides: 5, bend: 0.05, step: 0.2 }); rose(R, c0[0], h, c0[2], 0.035);
      set = 'tube'; matrix = m; p.position.set(...pt(m, 0, -0.01, 0));
    } else if (L.kind === 'theatre') {
      const y = 2.35, m = at(L.x, y, L.z, 0.5, 0, 0), P = R.b('enamel_white'), S = R.b('metal_steel'), c = [0.9, 0.92, 0.88], tip = mul(m, 0, 0, 0, 0, 0.22, 0.10);
      P.lathe(at(L.x, h - 0.09, L.z), [[0.0, 0], [0.17, 0.002], [0.18, 0.02], [0.16, 0.06], [0.1, 0.09]], { sides: 20, c }); P.tube([[L.x, h, L.z], [L.x, 2.86, L.z]], 0.034, { sides: 12, c });
      P.lathe(at(L.x, 2.8, L.z), [[0.0, 0], [0.055, 0.005], [0.06, 0.03], [0.06, 0.1], [0.045, 0.12], [0.034, 0.125]], { sides: 14, c });
      const arc = []; for (let i = 0; i <= 12; i++) { const a = Math.PI * i / 12; arc.push(pt(m, Math.cos(a) * 0.52, Math.sin(a) * 0.50, 0)); } P.tube(arc, 0.017, { sides: 8, c, step: 1 });
      for (const s of [-1, 1]) S.lathe(mul(m, s * 0.545, 0, 0, 0, 0, s * Math.PI / 2), [[0.032, -0.03], [0.034, 0.0], [0.03, 0.03], [0, 0.034]], { sides: 10 });
      P.shadow.lathe(tip, [[0.49, -0.03], [0.4, 0.14], [0, 0.2]], { sides: 12 }); for (const s of [-1, 1]) P.shadow.box(mul(m, s * 0.5, 0.2, 0, 0, 0, s * 0.35), 0.035, 0.5, 0.035, { b: 0 });
      const dome = [[0.485, -0.035], [0.5, -0.02], [0.495, 0.0], [0.46, 0.07], [0.38, 0.14], [0.25, 0.19], [0.1, 0.215], [0, 0.22]]; P.lathe(tip, dome, { sides: 28, c }); inside(R.b('metal_steel'), tip, [[0.485, -0.035], [0.46, 0.05], [0.44, 0.055], [0, 0.055]], { sides: 28, k: 0.85 });
      for (let i = 0; i < 7; i++) { const a = i / 6 * Math.PI * 2, rr = i === 6 ? 0 : 0.29; S.lathe(mul(tip, Math.cos(a) * rr, 0.02, Math.sin(a) * rr), [[0.098, -0.035], [0.104, -0.03], [0.104, 0.03]], { sides: 16 }); inside(S, mul(tip, Math.cos(a) * rr, 0.02, Math.sin(a) * rr), [[0.098, -0.035], [0.09, 0.02]], { sides: 16, k: 0.7 }); }
      S.tube([pt(tip, 0, -0.03, 0), pt(tip, 0, -0.17, 0)], 0.014, { sides: 8, caps: true }); set = 'theatre'; matrix = tip; p.position.set(L.x, y - 0.05, L.z);
    } else {
      const y = h - L.drop, x = L.x, z = L.z, sway = r.range(-0.03, 0.03); set = L.kind === 'lamp' ? 'lamp' : 'bulb';
      if (L.kind === 'lamp') { matrix = at(x, y + 1.18, z, r() * 6); p.position.set(x, y, z); if (L.drop > 1.18 + 0.02 || y + 1.18 < h) R.b('plastic_black').tube([[x, y + 1.17, z], [x, h, z]], 0.006, { sides: 6 }); }
      else { const top = [x, h, z], bx = x + sway * 0.5, m = at(bx, y, z, r() * 6, sway * 0.6, sway); R.b('plastic_black').tube([top, [(x + bx) / 2, (h + y) / 2, z], pt(m, 0, 0.10, 0)], 0.0042, { sides: 5, step: 0.4 }); rose(R, x, h, z);
        R.b('plastic_black').lathe(m, [[0.0, 0.022], [0.02, 0.022], [0.021, 0.05], [0.017, 0.075], [0.012, 0.1], [0, 0.102]], { sides: 10 });
        if (L.kind === 'shade') { const E = R.b('metal_paint'), sm = mul(m, 0, -0.075, 0); E.shadow.lathe(sm, [[0.215, 0], [0.055, 0.11], [0, 0.18]], { sides: 10 }); R.b('metal_paint').lathe(sm, SHADE, { sides: 18, c: [0.42, 0.50, 0.44] }); inside(E, sm, SHADE.slice(1, 7), { sides: 18, c: [1, 0.98, 0.92] }); }
        matrix = m; p.position.set(bx, y - 0.02, z); } }
    p.light = L; p.set = set; p.slot = sets[set].push({ room: L.room, matrix }) - 1; fixtures.push(p);
  });
  const g = { tube: new Mesher(), bulb: new Mesher(), theatre: new Mesher() };
  g.tube.lathe(at(-0.6, 0, 0, 0, 0, -Math.PI / 2), [[0.0135, 0], [0.0135, 1.2]], { sides: 10 }); g.bulb.lathe(at(), BULB, { sides: 14 });
  for (let i = 0; i < 7; i++) { const a = i / 6 * Math.PI * 2, q = i === 6 ? 0 : 0.29; g.theatre.lathe(at(Math.cos(a) * q, 0.002, Math.sin(a) * q), [[0, -0.012], [0.05, -0.008], [0.096, 0.004]], { sides: 16 }); }
  const mats = { tube: glowMaterial({ color: 0xb9bcb2, roughness: 0.28 }), bulb: glowMaterial({ color: 0x8f8a78, roughness: 0.12 }), theatre: glowMaterial({ color: 0x9aa19c, roughness: 0.12 }), lamp: null }, out = [];
  for (const k of ['tube', 'bulb', 'theatre']) { const s = sets[k] = new Instances(g[k].geometry(), mats[k], sets[k], { name: 'glow_' + k }).colour(); s.pack(); group.add(s.mesh); out.push(s); }
  // enamel yard lamp (Poly Haven)
  try { const { scene } = await loadModel('bld_lamp'); const items = sets.lamp; let lit = null;
    scene.updateMatrixWorld(true); scene.traverse(o => { if (!o.isMesh) return; const plain = new Mesher(); plain.add(o.matrixWorld, o.geometry); if (!/glass/i.test(o.material.name)) plain.shadow.lathe(at(), [[0.27, -1.27], [0.12, -0.98], [0.1, -0.75], [0, -0.7]], { sides: 10 }); const geo = plain.geometry(), glass = /glass/i.test(o.material.name), mat = glass ? glowMaterial({ color: 0xa9a48f, roughness: 0.25 }) : o.material; if (!glass) { mat.emissive?.setScalar(0); mat.emissiveIntensity = 0; mat.emissiveMap = null; mat.side = THREE.DoubleSide; } const s = new Instances(geo, mat, items.map(i => ({ room: i.room, matrix: i.matrix })), { name: 'lamp_' + (glass ? 'glass' : 'body') }); if (glass) { s.colour(); s.pack(); lit = s; } group.add(s.mesh); out.push(s); }); sets.lamp = lit;
  } catch (e) { console.warn('bld_lamp', e.message); sets.lamp = null; }
  for (const f of fixtures) { const c = GLOW[f.set], s = sets[f.set], i = f.slot; f.level = 0; f.setLevel = v => { if (Math.abs(v - f.level) < 0.004) return; f.level = v; s?.setColour(i, c[0] * v, c[1] * v, c[2] * v); }; }
  return { fixtures, sets: out };
}

/* ---------- fans ---------- */
export const FANS = [['wardA', 4, 11, 0.6], ['wardA', 4, 15.2, 0.6], ['childrens', 40, 10.9, 0.6], ['office', 26.5, 5.7, 0.42], ['reception', 14, 24.6, 0.42], ['lobby', 22, 27.1, 0.8]];
export function buildFans(room, group, mat) {
  const M = new Mesher(), items = [], c = [0.78, 0.76, 0.68];
  M.lathe(at(), [[0, -0.055], [0.05, -0.052], [0.095, -0.03], [0.115, 0.0], [0.112, 0.035], [0.08, 0.06], [0.03, 0.068], [0, 0.068]], { sides: 20, c });
  for (let i = 0; i < 3; i++) { const m = at(0, 0, 0, i * Math.PI * 2 / 3); M.box(mul(m, 0.155, -0.02, 0), 0.16, 0.006, 0.035, { c, b: 0.001, k: 0.7 }); const w = mul(m, 0.44, -0.022, 0, 0, 0.17); // blade: tapering sheet, wider at the tip
    for (const [y, s] of [[0.002, 1], [-0.002, -1]]) for (let q = 0; q < 3; q++) { const x0 = -0.23 + q * 0.17, x1 = x0 + 0.17, W = x => 0.052 + (x + 0.23) * 0.04; face(M, w, [[x0, y, -W(x0)], [x1, y, -W(x1)], [x1, y, W(x1)], [x0, y, W(x0)]], [0, s, 0], c, s > 0 ? 0.55 : 0.85 - q * 0.05); } }
  for (const [id, x, z, drop] of FANS) { const h = rooms[id].h, y = h - drop, R = room(id); R.b('metal_paint').tube([[x, h, z], [x, y + 0.06, z]], 0.012, { sides: 8, c }); R.b('metal_paint').lathe(at(x, h - 0.09, z), [[0.02, 0], [0.05, 0.03], [0.068, 0.09]], { sides: 14, c }); R.b('metal_paint').lathe(at(x, y + 0.06, z), [[0.05, 0], [0.045, 0.03], [0.014, 0.05]], { sides: 12, c });
    items.push({ room: id, matrix: at(x, y, z, x * 1.7 + z), x, y, z, a: x * 1.7 + z, v: 0, top: [2.6, 0, 4.2, 0, 3.4, 2.0][items.length] }); }
  const set = new Instances(M.geometry(), mat, items, { name: 'fans', dynamic: true }), m4 = new THREE.Matrix4(); group.add(set.mesh); let t = 0;
  return { set, update(dt, power) { t += dt; for (let i = 0; i < items.length; i++) { const f = items[i], goal = power ? f.top : 0; if (f.v === goal && !goal) continue; f.v += (goal - f.v) * Math.min(1, dt * 0.35); if (f.v < 0.002 && !goal) f.v = 0; f.a += f.v * dt; if (!set.on[i]) continue; m4.makeRotationY(f.a); m4.setPosition(f.x + Math.sin(f.a) * 0.004 * f.v, f.y, f.z + Math.cos(f.a) * 0.004 * f.v); set.setMatrix(i, m4); } } };
}

/* ---------- pipes, conduit, switches, radiators ---------- */
/** Pipe along a wall face at height y; drops: [[u, yEnd]...] branches down. */
export function pipeRun(R, f, ua, ub, y, r, { mat = 'metal_paint', c = [0.8, 0.82, 0.78], off = 0.05, bracket = 1.4, ends = [] } = {}) {
  const M = R.b(mat), P = (u, yy, d) => pt(onWall(f, u, yy, T + d), 0, 0, 0), pts = [P(ua, y, off), P(ub, y, off)]; if (ends[0] !== undefined) pts.unshift(P(ua, ends[0], off)); if (ends[1] !== undefined) pts.push(P(ub, ends[1], off));
  if (r > 0.02) M.shadow.tube(pts, r, { sides: 4, step: 9 });
  M.tube(pts, r, { sides: r > 0.02 ? 8 : 6, bend: r * 3.2, c, step: 1.4 });
  for (let u = ua + 0.35; u < ub - 0.2; u += bracket) { const m = onWall(f, u, y, T + off); M.lathe(mul(m, -0.012, 0, 0, 0, 0, -Math.PI / 2), [[r + 0.004, 0], [r + 0.004, 0.024]], { sides: 8, c, k: 0.7 }); M.box(mul(m, 0, 0, -off / 2), 0.022, 0.03, off, { c, k: 0.65, b: 0, skip: 'zZ' }); }
  for (let u = ua + 2.2; u < ub - 0.5; u += 3.1) M.lathe(mul(onWall(f, u, y, T + off), -0.03, 0, 0, 0, 0, -Math.PI / 2), [[r, 0], [r + 0.007, 0.002], [r + 0.007, 0.058], [r, 0.06]], { sides: 8, c, k: 0.85 });
}
export function valve(R, m, r = 0.055) { const M = R.b('metal_rust'), c = [0.95, 0.5, 0.42]; M.tube(Array.from({ length: 11 }, (_, i) => pt(m, Math.cos(i / 5 * Math.PI) * r, Math.sin(i / 5 * Math.PI) * r, 0.07)), 0.006, { sides: 5, c }); for (let i = 0; i < 3; i++) M.box(mul(m, 0, 0, 0.07, 0, 0, i * Math.PI / 3), r * 2, 0.007, 0.007, { c, b: 0 }); M.tube([pt(m, 0, 0, 0), pt(m, 0, 0, 0.08)], 0.007, { sides: 6, k: 0.8 }); M.lathe(mul(m, 0, 0, 0, 0, Math.PI / 2), [[0.032, -0.02], [0.034, 0], [0.026, 0.03], [0.014, 0.034]], { sides: 10, k: 0.8 }); }
/** Conduit from the ceiling down to a switch board beside a door. */
export function switchBoard(R, f, u, { y = 1.42, n = 2 } = {}) {
  const h = rooms[f.room].h, w = 0.075 + n * 0.055, m = onWall(f, u, y, T), M = R.b('metal_paint'); R.b('wood_dark').box(mul(m, 0, 0, 0.012), w, 0.13, 0.024, { b: 0.005, k: 0.95 });
  for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * 0.062, B = R.b('plastic_black'); B.lathe(mul(m, x, 0.008, 0.024, 0, Math.PI / 2), [[0.024, 0], [0.0235, 0.008], [0.016, 0.017], [0, 0.02]], { sides: 12 }); B.box(mul(m, x, 0.013, 0.048, 0, -0.5), 0.007, 0.007, 0.02, { b: 0.002 }); }
  const a = pt(m, 0, 0.065, 0.014), b = pt(m, 0, h - y - 0.012, 0.014); M.tube([a, b], 0.0085, { sides: 6, c: [0.8, 0.8, 0.76], step: 0.8 }); for (let q = y + 0.35; q < h - 0.1; q += 0.62) M.box(mul(m, 0, q - y, 0.012), 0.04, 0.016, 0.02, { b: 0.002, k: 0.7, skip: 'z' });
}
export function radiator(R, f, u, colliders, { n = 11, h = 0.62, mat = 'metal_paint', c = [0.86, 0.85, 0.78] } = {}) {
  const M = R.b(mat), w = n * 0.058, m = onWall(f, u, 0.1, T + 0.085), leg = 0.1; void leg;
  for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * 0.058; for (const z of [-0.036, 0.042]) M.box(mul(m, x, h / 2 + 0.02, z), 0.03, h - 0.08, z > 0 ? 0.03 : 0.05, { c, b: z > 0 ? 0.008 : 0, k: z > 0 ? 1 : 0.75, skip: z > 0 ? 'yYz' : 'yYzZ' }); for (const y of [0.045, h - 0.005]) M.box(mul(m, x, y, 0), 0.0565, 0.075, 0.125, { c, b: 0.012, skip: i && i < n - 1 ? 'zxX' : 'z' }); if (i % 2) M.shadow.box(mul(m, x + 0.029, h / 2, 0), 0.075, h, 0.1, { b: 0 }); if (!i || i === n - 1) M.box(mul(m, x, -0.04, 0), 0.03, 0.12, 0.1, { c, b: 0.004 }); }
  const s = 1; M.tube([pt(m, s * (w / 2 - 0.02), 0.05, 0), pt(m, s * (w / 2 + 0.1), 0.05, 0), pt(m, s * (w / 2 + 0.1), -0.1, 0)], 0.013, { sides: 7, bend: 0.03, c }); valve(R, mul(m, s * (w / 2 + 0.05), 0.05, 0, 0, 0, 0, 0.5), 0.05);
  const p = pt(m, 0, 0, 0), a = f.axis === 'x', hw = w / 2 + 0.03, hd = 0.08; colliders.push({ minx: p[0] - (a ? hw : hd), maxx: p[0] + (a ? hw : hd), minz: p[2] - (a ? hd : hw), maxz: p[2] + (a ? hd : hw), h: h + 0.12, room: f.room, kind: 'radiator' });
}

/* ---------- signs ---------- */
export const PLATES = { wardA: 'Ward A', washroom: 'Washroom', childrens: "Children's Ward", xray: 'X-ray', generator: 'Generator Room', laundry: 'Laundry', office: 'Matron', morgue: 'Mortuary', theatre: 'Operating Theatre', records: 'Records', hydro: 'Hydrotherapy', reception: 'Reception', pharmacy: 'Dispensary' };
export const BOARDS = [['corridorN', 12.9, 9.5, 0, 'Ward A'], ['corridorN', 21.7, 9.5, 0, 'Laundry'], ['corridorN', 31, 9.5, 0, "Children's Ward"], ['corridorS', 12.4, 21.5, 0, 'Washroom'], ['corridorS', 17, 21.5, 0, 'Operating Theatre'], ['corridorS', 27, 21.5, 0, 'X-ray'], ['corridorW', 9.5, 15.5, 1, 'Operating Theatre'], ['corridorE', 34.5, 15.6, 1, 'Hydrotherapy']];
/** All sign faces share one atlas and one mesh. */
export function buildSigns(room, faces, materials, group) {
  const want = new Map(); for (const t of Object.values(PLATES)) want.set('door|' + t, null); for (const b of BOARDS) want.set('ward|' + b[4], null);
  const W = 1024, cell = [], cv = document.createElement('canvas'); let x = 0, y = 0, row = 0;
  for (const k of want.keys()) { const [kind, text] = k.split('|'); const m = materials.sign(kind, text), im = m.map?.image, sw = kind === 'ward' ? 512 : 256, sh = im ? Math.round(sw * im.height / im.width) : Math.round(sw * 0.4); if (x + sw > W) { x = 0; y += row + 4; row = 0; } cell.push({ k, im, x, y, w: sw, h: sh, a: sh / sw, m }); x += sw; row = Math.max(row, sh); }
  const H = Math.max(64, 2 ** Math.ceil(Math.log2(y + row))); cv.width = W; cv.height = H; const g = cv.getContext('2d'); g.fillStyle = '#c9c4b2'; g.fillRect(0, 0, W, H); for (const c of cell) { if (c.im) g.drawImage(c.im, c.x, c.y, c.w, c.h); want.set(c.k, c); }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; const mat = new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, roughness: 0.42, metalness: 0, name: 'signs' });
  const M = new Mesher(), plate = (m, c, w) => { const h = w * c.a, u0 = (c.x + 1) / W, u1 = (c.x + c.w - 1) / W, v1 = 1 - (c.y + 1) / H, v0 = 1 - (c.y + c.h - 1) / H; M.poly(m, [[-w / 2, -h / 2, 0], [w / 2, -h / 2, 0], [w / 2, h / 2, 0], [-w / 2, h / 2, 0]], [0.92, 0.92, 0.92], 1, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]); return h; };
  const r = rng('signs');
  for (const d of doors) for (const [id, text] of [[d.a, PLATES[d.a]]]) { if (!text || d.kind === 'arch') continue; const other = d.b; if (!other) continue; const f = faces.find(q => q.room === other && q.openings.some(o => o.id === d.id)); if (!f) continue; const c = want.get('door|' + text), W2 = 0.3, side = (d.c + d.w / 2 + 0.36 < f.u1) ? 1 : -1, u = d.c + side * (d.w / 2 + 0.32), m = onWall(f, u, 1.72, T + 0.012); m.multiply(at(0, 0, 0, 0, 0, r.chance(0.2) ? r.range(-0.12, 0.12) : r.range(-0.01, 0.01)));
    const h = plate(mul(m, 0, 0, 0.004), c, W2); room(other).b('metal_paint').box(mul(m, 0, 0, -0.004), W2 + 0.012, h + 0.012, 0.012, { b: 0.003, k: 0.8 }); }
  for (const [id, x0, z0, turn, text] of BOARDS) { const c = want.get('ward|' + text), w = 1.15, h = w * c.a, ry = turn ? 0 : Math.PI / 2, y0 = 2.22 + h / 2, m = at(x0, y0, z0, ry + 0, 0, r.range(-0.03, 0.03)), H0 = rooms[id].h, R = room(id); plate(mul(m, 0, 0, 0.0145), c, w); plate(mul(m, 0, 0, -0.0145, Math.PI), c, w); R.b('wood_dark').box(m, w + 0.05, h + 0.05, 0.028, { b: 0.006 }); for (const s of [-1, 1]) { const a = pt(m, s * w * 0.4, h / 2 + 0.02, 0); R.b('metal_rust').tube([a, [a[0], H0, a[2]]], 0.006, { sides: 5, step: 3, k: 0.8 }); } }
  const mesh = new THREE.Mesh(M.geometry(), mat); mesh.name = 'signs'; mesh.receiveShadow = true; group.add(mesh); return mesh;
}

/* ---------- hydrotherapy tank ---------- */
export const TANK = { minx: 26.3, maxx: 29.9, minz: 13.9, maxz: 16.4, h: 0.55, rim: 0.24, room: 'hydro', kind: 'tank' };
export function buildTank(R, group, colliders) {
  const { minx: a, maxx: b, minz: c, maxz: d, h, rim: q } = TANK, M = R.b('tile_wall'), G = R.b('concrete'), n = 6, bot = -0.42, col = [0.92, 0.94, 0.92];
  const wall = (p0, p1, y0, y1, hint, k0, k1) => { const s = 6; for (let i = 0; i < s; i++) { const A = [p0[0] + (p1[0] - p0[0]) * i / s, p0[1] + (p1[1] - p0[1]) * i / s], B = [p0[0] + (p1[0] - p0[0]) * (i + 1) / s, p0[1] + (p1[1] - p0[1]) * (i + 1) / s]; face(M, null, [[A[0], y0, A[1]], [B[0], y0, B[1]], [B[0], y1, B[1]], [A[0], y1, A[1]]], hint, col, [k0, k0, k1, k1]); } }; void n;
  const e = 0.02, t = h - e; wall([a, c], [b, c], 0, t, [0, 0, -1], 0.8, 1); wall([a, d], [b, d], 0, t, [0, 0, 1], 0.8, 1); wall([a, c], [a, d], 0, t, [-1, 0, 0], 0.8, 1); wall([b, c], [b, d], 0, t, [1, 0, 0], 0.8, 1);
  const A = a + q, B = b - q, C = c + q, D = d - q; wall([A, C], [B, C], bot, t, [0, 0, 1], 0.12, 0.85); wall([A, D], [B, D], bot, t, [0, 0, -1], 0.12, 0.85); wall([A, C], [A, D], bot, t, [1, 0, 0], 0.12, 0.85); wall([B, C], [B, D], bot, t, [-1, 0, 0], 0.12, 0.85);
  M.poly(null, [[A, bot, D], [B, bot, D], [B, bot, C], [A, bot, C]], col, 0.12);
  // coping stones
  for (const [x, z, sx, sz] of [[(a + b) / 2, c + q / 2, b - a + 0.05, q + 0.05], [(a + b) / 2, d - q / 2, b - a + 0.05, q + 0.05], [a + q / 2, (c + d) / 2, q + 0.05, d - c - 2 * q - 0.052], [b - q / 2, (c + d) / 2, q + 0.05, d - c - 2 * q - 0.052]]) { const long = Math.max(sx, sz), k = Math.round(long / 0.6), ax = sx > sz; for (let i = 0; i < k; i++) { const o = (i + 0.5) / k * long - long / 2; G.box(at(x + (ax ? o : 0), h - 0.005, z + (ax ? 0 : o), 0), ax ? long / k - 0.006 : sx, 0.05, ax ? sz : long / k - 0.006, { b: 0.012, c: [0.86, 0.85, 0.82], k: 0.88 + ((i * 7) % 4) * 0.04 }); } }
  // hand rail and a filler pipe
  const S = R.b('metal_steel'); S.tube([[b - 0.12, h, c + 0.55], [b - 0.12, h + 0.62, c + 0.55], [B - 0.1, h + 0.62, c + 0.55], [B - 0.1, -0.1, c + 0.55]], 0.019, { sides: 9, bend: 0.12 }); S.tube([[b - 0.12, h, c + 1.05], [b - 0.12, h + 0.62, c + 1.05], [B - 0.1, h + 0.62, c + 1.05], [B - 0.1, -0.1, c + 1.05]], 0.019, { sides: 9, bend: 0.12 });
  S.tube([[a + 0.1, h, (c + d) / 2], [a + 0.1, h + 0.34, (c + d) / 2], [A + 0.16, h + 0.34, (c + d) / 2], [A + 0.16, h + 0.2, (c + d) / 2]], 0.024, { sides: 9, bend: 0.09 }); for (const s of [-0.16, 0.16]) valve(R, at(a + 0.1, h + 0.05, (c + d) / 2 + s, -Math.PI / 2, -Math.PI / 2), 0.05);
  const water = new THREE.Mesh(new THREE.PlaneGeometry(B - A, D - C).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x060a08, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.93, name: 'tank_water' })); water.position.set((A + B) / 2, 0.16, (C + D) / 2); water.receiveShadow = true; R.group.add(water); void group;
  colliders.push({ minx: a - 0.02, maxx: b + 0.02, minz: c - 0.02, maxz: d + 0.02, h, room: 'hydro', kind: 'tank' });
  return { minx: A, maxx: B, minz: C, maxz: D };
}

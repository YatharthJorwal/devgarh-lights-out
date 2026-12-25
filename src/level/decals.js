// Flat dirt: stains, cracks, mould, puddles, leaves, posters. Quads follow the wall's small waves and are merged per room and per picture.
import * as THREE from 'three';
import { rng } from '../core/rng.js';
import { T, rooms } from './plan.js';

/* All matt decals share one sheet, so a room's dirt is one draw call. Puddles keep their own glossy material. */
const SHEET = [['cracks', 640], ['stain_leak', 320], ['poster_tb', 384], ['stain_damp', 512], ['mould', 512], ['leaves', 512], ['calendar_1962', 320], ['poster_rules', 320], ['peel', 448], ['child_drawings', 512], ['blood_dry', 320], ['scratches', 320], ['handprint', 200], ['grime_edge', 640], ['blood_drag', 480]];
export function decalSheet(materials, tier) {
  const S = 2048, K = tier === 'low' ? 0.5 : 1, cv = document.createElement('canvas'); cv.width = cv.height = S * K; const g = cv.getContext('2d'), at = new Map(); let x = 6, y = 6, row = 0;
  const list = SHEET.map(([n, w]) => { const im = materials.decal(n)?.map?.image; return { n, w, im, h: im ? Math.round(w * im.height / im.width) : w }; }).sort((a, b) => b.h - a.h);
  for (const d of list) { if (x + d.w + 6 > S) { x = 6; y += row + 12; row = 0; } if (y + d.h > S) console.warn('decal sheet full', d.n); if (d.im) g.drawImage(d.im, x * K, y * K, d.w * K, d.h * K); at.set(d.n, [x / S, 1 - (y + d.h) / S, d.w / S, d.h / S]); x += d.w + 12; row = Math.max(row, d.h); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return { at, mat: new THREE.MeshStandardMaterial({ map: t, vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, roughness: 0.8, name: 'decal_sheet' }) };
}

const LIFT = 0.0035;
/** Decal on a wall surface S of face f. Centre (u, y), size w x h, rot in radians. */
export function wallDecal(R, S, f, u, y, w, h, name, { rot = 0, c = [1, 1, 1], k = 1, lift = LIFT } = {}) {
  const { M, r: q } = R.d(name), n = Math.max(1, Math.ceil(w / 0.36)), m = Math.max(1, Math.ceil(h / 0.36)), ids = [], cs = Math.cos(rot), sn = Math.sin(rot), N = [S.nx, S.ny, S.nz];
  for (let j = 0; j <= m; j++) for (let i = 0; i <= n; i++) { const a = (i / n - 0.5) * w, b = (j / m - 0.5) * h, U = u + a * cs - b * sn, V = Math.max(0.002, Math.min(f.h - 0.002, y + a * sn + b * cs)), p = S.pos(Math.max(f.u0 + 0.002, Math.min(f.u1 - 0.002, U)), V, lift); ids.push(M.vert(p[0], p[1], p[2], ...N, q[0] + q[2] * (S.flip ? 1 - i / n : i / n), q[1] + q[3] * j / m, c, k)); }
  for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const A = j * (n + 1) + i; S.flip ? M.quad(ids[A], ids[A + n + 1], ids[A + n + 2], ids[A + 1]) : M.quad(ids[A], ids[A + 1], ids[A + n + 2], ids[A + n + 1]); }
}
/** Decal on the floor (up = true) or a ceiling at height y, clipped to a rectangle. */
export function flatDecal(R, x, z, w, d, name, { y = 0.004, up = true, rot = 0, c = [1, 1, 1], k = 1, clip } = {}) {
  const { M, r: g } = R.d(name), n = Math.max(1, Math.ceil(w / 0.6)), m = Math.max(1, Math.ceil(d / 0.6)), ids = [], cs = Math.cos(rot), sn = Math.sin(rot), r = clip ?? rooms[R.id].rect.map((v, i) => v + (i < 2 ? T : -T));
  // clip in the decal's own axes only when it is square to the room; otherwise keep it inside by moving the centre
  const ex = (Math.abs(w * cs) + Math.abs(d * sn)) / 2, ez = (Math.abs(w * sn) + Math.abs(d * cs)) / 2; x = Math.min(Math.max(x, r[0] + ex), Math.max(r[2] - ex, r[0] + ex)); z = Math.min(Math.max(z, r[1] + ez), Math.max(r[3] - ez, r[1] + ez));
  for (let j = 0; j <= m; j++) for (let i = 0; i <= n; i++) { const a = (i / n - 0.5) * w, b = (j / m - 0.5) * d; ids.push(M.vert(x + a * cs - b * sn, y, z + a * sn + b * cs, 0, up ? 1 : -1, 0, g[0] + g[2] * i / n, g[1] + g[3] * (up ? 1 - j / m : j / m), c, k)); }
  for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const A = j * (n + 1) + i; up ? M.quad(ids[A], ids[A + n + 1], ids[A + n + 2], ids[A + 1]) : M.quad(ids[A], ids[A + 1], ids[A + n + 2], ids[A + n + 1]); }
}

/** General wear for a wall: cracks from openings, damp at the foot, leaks from the top, mould in the corners. amount 0..1 */
export function ageWall(R, S, f, amount, seed, { tiled = false } = {}) {
  const r = rng('age-' + seed), L = f.u1 - f.u0, clear = (u, y, w, h) => !f.openings.some(o => u + w / 2 > o.from - 0.1 && u - w / 2 < o.to + 0.1 && y + h / 2 > o.bottom - 0.1 && y - h / 2 < o.top + 0.1);
  const put = (n, fn) => { const q = n * L * amount / 10, c = Math.floor(q) + (r.chance(q % 1) ? 1 : 0); for (let i = 0; i < c; i++) fn(); };
  const drop = (name, w, h, y, o = {}) => { for (let t = 0; t < 6; t++) { const u = r.range(f.u0 + w / 2, f.u1 - w / 2); if (f.u1 - f.u0 < w || !clear(u, y, w, h)) continue; wallDecal(R, S, f, u, y, w, h, name, { k: r.range(0.8, 1), ...o }); return; } };
  put(1.6, () => { const h = r.range(1.2, 2.1); drop('stain_leak', r.range(0.5, 1.0), h, f.h - h / 2 - 0.01); });
  put(tiled ? 0.4 : 1.2, () => { const s = r.range(0.9, 1.9); drop('stain_damp', s, s, r.range(0.35, 0.8)); });
  put(tiled ? 0.5 : 1.5, () => { const s = r.range(0.8, 1.6); drop('cracks', s, s * r.range(0.8, 1.2), r.range(1.2, f.h - 0.7), { rot: r.range(-0.4, 0.4) }); });
  put(1.0, () => { const s = r.range(0.7, 1.5); drop('mould', s, s, r.chance(0.6) ? f.h - s / 2 : s / 2); });
  if (!tiled) put(0.6, () => { const s = r.range(0.6, 1.1); drop('peel', s, s, r.range(0.6, 2.3)); });
  for (let u = f.u0; u < f.u1; u += r.range(1.3, 3.2)) { const w = Math.min(r.range(1.4, 2.6), f.u1 - u), h = r.range(0.35, 0.8); if (w > 0.5 && clear(u + w / 2, h / 2, w, h)) wallDecal(R, S, f, u + w / 2, h / 2 + 0.06, w, h, 'grime_edge', { k: 0.9 }); }
  for (const o of f.openings) { // trouble always starts at the corners of openings
    if (o.type === 'window' && r.chance(0.8)) { const s = r.range(0.7, 1.2), e = r.chance(0.5) ? o.from : o.to; wallDecal(R, S, f, e + (e === o.from ? -s * 0.42 : s * 0.42), o.bottom - s * 0.36, s, s, 'cracks', { rot: r.range(-0.6, 0.6) }); const h = Math.min(o.bottom, r.range(0.7, 1.0)); if (h > 0.4) wallDecal(R, S, f, r.range(o.from + 0.2, o.to - 0.2), o.bottom - h / 2 - 0.02, 0.8, h, 'stain_leak'); }
    if (o.type === 'door' && r.chance(0.5 * amount + 0.15)) { const s = r.range(0.7, 1.1), e = r.chance(0.5) ? o.from : o.to; if (e - s > f.u0 && e + s < f.u1 && o.top + s < f.h) wallDecal(R, S, f, e + (e === o.from ? -0.1 : 0.1), o.top + s * 0.52, s, s, 'cracks', { rot: r.range(-0.5, 0.5) }); }
  }
}

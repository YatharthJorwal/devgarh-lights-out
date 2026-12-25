// Walls, floors and ceilings, with plaster fallen to scratch coat and brick, broken floors and missing ceiling boards.
import { rng } from '../core/rng.js';
import { fbm, noise, lattice, smooth, at, CELL } from './mesher.js';
import { T, rooms } from './plan.js';

/* ---------- surfaces: (u, v, depth) -> world ---------- */
export function wallSurface(f, seed, amp = 0.004) {
  const x = f.axis === 'x', flip = x ? f.sign < 0 : f.sign > 0;                 // U x V agrees with the normal unless flipped
  const s = { flip, nx: x ? 0 : f.sign, ny: 0, nz: x ? f.sign : 0, amp,
    disp: (u, v) => amp * lattice(u, v, seed),
    pos(u, v, d) { const w = f.face + f.sign * (this.disp(u, v) + d); return x ? [u, v, w] : [w, v, u]; },
    nrm(u, v, rough = 1) { const e = 0.09, k = amp * 2.4 * rough, a = fbm(u * 1.7, v * 1.7, seed), du = (fbm((u + e) * 1.7, v * 1.7, seed) - a) / e * k, dv = (fbm(u * 1.7, (v + e) * 1.7, seed) - a) / e * k;
      const l = 1 / Math.sqrt(1 + du * du + dv * dv), q = f.sign * l; return x ? [-du * l, -dv * l, q] : [q, -dv * l, -du * l]; },
    uv: (u, v) => [flip ? -u : u, v] };
  return s;
}
export function floorSurface(y = 0, seed = 1, amp = 0.0) {
  return { flip: true, nx: 0, ny: 1, nz: 0, amp, disp: () => 0, pos: (u, v, d) => [u, y + d, v],
    nrm(u, v, rough = 1) { const e = 0.1, k = amp * rough, a = noise(u * 1.3, v * 1.3, seed), du = (noise((u + e) * 1.3, v * 1.3, seed) - a) / e * k, dv = (noise(u * 1.3, (v + e) * 1.3, seed) - a) / e * k, l = 1 / Math.sqrt(1 + du * du + dv * dv); return [-du * l, l, -dv * l]; },
    uv: (u, v) => [u, v] };
}
export function ceilSurface(h, seed = 1, amp = 0.003) {
  return { flip: false, nx: 0, ny: -1, nz: 0, amp, disp: (u, v) => amp * lattice(u, v, seed), pos(u, v, d) { return [u, h - d - this.disp(u, v), v]; },
    nrm(u, v, rough = 1) { const e = 0.1, k = amp * 2 * rough, a = noise(u * 1.3, v * 1.3, seed), du = (noise((u + e) * 1.3, v * 1.3, seed) - a) / e * k, dv = (noise(u * 1.3, (v + e) * 1.3, seed) - a) / e * k, l = 1 / Math.sqrt(1 + du * du + dv * dv); return [-du * l, -l, -dv * l]; },
    uv: (u, v) => [u, v] };
}

/* ---------- damage field ---------- */
/** blobs: [{u, v, ru, rv, deep, seed, rough}]. Returns {raw(u,v), deep(u,v), paint(u,v)}; negative means the layer is gone. */
export function damageField(blobs, keep = () => 1) {
  const one = (b, u, v) => { const du = (u - b.u) / b.ru, dv = (v - b.v) / b.rv; const r = Math.sqrt(du * du + dv * dv);
    return r - 1 + (fbm(u * 2.6, v * 2.6, b.seed) - 0.5) * 1.25 * (b.rough ?? 1) + (noise(u * 17, v * 17, b.seed + 3) - 0.5) * 0.16; };
  const all = (u, v, deepOnly) => { let m = 9; for (const b of blobs) { if (deepOnly && !b.deep) continue; if (Math.abs(u - b.u) > b.ru * 1.9 + 0.3 || Math.abs(v - b.v) > b.rv * 1.9 + 0.3) continue; m = Math.min(m, one(b, u, v)); } return m > 8 ? m : Math.max(m, 1 - keep(u, v) / 0.10); };
  return { blobs, deep: (u, v) => all(u, v, true), paint: (u, v) => all(u, v, false) - 0.10 - 0.42 * fbm(u * 3.1, v * 3.1, 77),
    hits: (u0, u1, v0, v1) => blobs.some(b => u1 > b.u - b.ru * 1.9 && u0 < b.u + b.ru * 1.9 && v1 > b.v - b.rv * 1.9 && v0 < b.v + b.rv * 1.9) };
}

const uniq = a => { a.sort((x, y) => x - y); const o = [a[0]]; for (const x of a) if (x - o.at(-1) > 0.004) o.push(x); else if (a.at(-1) === x) o[o.length - 1] = x; return o; };
/** Grid lines: lattice steps, extra lines hugging both ends, and any hard edges. */
export const lines = (a, b, step = CELL, hard = [], near = [0.05, 0.16, 0.34]) => {
  const o = [a, b, ...hard.filter(x => x > a && x < b)]; for (let x = Math.ceil(a / step) * step; x < b; x += step) o.push(+x.toFixed(4));
  for (const n of near) if (b - a > n * 3) o.push(a + n, b - n); return uniq(o); };

/** One layer of a cell grid cut by iso-line F > 0, with an optional broken rim down to depth `to`. */
const PU = new Float64Array(8), PV = new Float64Array(8), PK = new Int32Array(8), CU = new Float64Array(2), CV = new Float64Array(2), CS = [false, false], CI = [0, 1, 1, 0], CJ = [0, 0, 1, 1];
function march(S, M, us, vs, F, depth, colour, rim, only) {
  const nu = us.length, nv = vs.length, N = nu * nv, G = new Float32Array(N), ids = new Int32Array(N * 3).fill(-1);
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) G[j * nu + i] = F(us[i], vs[j]);
  const put = (key, u, v) => { let k = ids[key]; if (k < 0) { const p = S.pos(u, v, depth), n = S.nrm(u, v, depth < 0 ? 2.5 : 1), t = S.uv(u, v), c = colour(u, v); ids[key] = k = M.vert(p[0], p[1], p[2], n[0], n[1], n[2], t[0], t[1], c, c[3] ?? 1); } return k; };
  for (let j = 0; j < nv - 1; j++) for (let i = 0; i < nu - 1; i++) {
    const a0 = j * nu + i; if (G[a0] <= 0 && G[a0 + 1] <= 0 && G[a0 + nu] <= 0 && G[a0 + nu + 1] <= 0 || (only && !only(us[i], us[i + 1], vs[j], vs[j + 1]))) continue;
    let n = 0, cuts = 0;
    for (let e = 0; e < 4; e++) { const f = (e + 1) & 3, a = i + CI[e], b = j + CJ[e], a2 = i + CI[f], b2 = j + CJ[f], g0 = G[b * nu + a], g1 = G[b2 * nu + a2];
      if (g0 > 0) { PU[n] = us[a]; PV[n] = vs[b]; PK[n++] = b * nu + a; }
      if (g0 > 0 !== g1 > 0) { const t = g0 / (g0 - g1), u = us[a] + (us[a2] - us[a]) * t, v = vs[b] + (vs[b2] - vs[b]) * t; PU[n] = u; PV[n] = v; PK[n++] = (a === a2 ? 2 * N : N) + Math.min(b, b2) * nu + Math.min(a, a2); if (cuts < 2) { CU[cuts] = u; CV[cuts] = v; CS[cuts] = g0 > 0; } cuts++; } }
    const v0 = put(PK[0], PU[0], PV[0]); let prev = put(PK[1], PU[1], PV[1]);
    for (let q = 2; q < n; q++) { const v = put(PK[q], PU[q], PV[q]); S.flip ? M.tri(v0, v, prev) : M.tri(v0, prev, v); prev = v; }
    if (rim && cuts === 2) { const A = CS[0] ? 0 : 1, B = 1 - A, mu = (CU[0] + CU[1]) / 2, mv = (CV[0] + CV[1]) / 2;
      const p = S.pos(CU[A], CV[A], depth), q = S.pos(CU[B], CV[B], depth), p2 = S.pos(CU[A], CV[A], rim.to), q2 = S.pos(CU[B], CV[B], rim.to);
      const o = S.pos(mu, mv, depth), gu = F(mu + 0.01, mv) - F(mu - 0.01, mv), gv = F(mu, mv + 0.01) - F(mu, mv - 0.01), e = S.pos(mu - gu, mv - gv, depth); let nx = e[0] - o[0], ny = e[1] - o[1], nz = e[2] - o[2]; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      const R = rim.M, b = R.nv, w = Math.hypot(CU[0] - CU[1], CV[0] - CV[1]), u = CU[A], d = depth - rim.to;
      R.vert(p[0], p[1], p[2], nx, ny, nz, u, 0, rim.c); R.vert(q[0], q[1], q[2], nx, ny, nz, u + w, 0, rim.c); R.vert(q2[0], q2[1], q2[2], nx, ny, nz, u + w, d, rim.c, 0.7); R.vert(p2[0], p2[1], p2[2], nx, ny, nz, u, d, rim.c, 0.7); R.windTo(null, b, nx, ny, nz); }
  }
}
const steps = (a, b, size) => { const n = Math.max(1, Math.round((b - a) / size)), o = []; for (let k = 0; k <= n; k++) o.push(a + (b - a) * k / n); return o; };
const thin = (a, k) => a.length <= k + 1 ? [a[0], a.at(-1)] : a.filter((_, i) => i % k === 0 && i < a.length - 1 - (k >> 1) || i === a.length - 1);
/** Lowest value of F on a coarse sample of a block. */
const lowest = (F, u0, u1, v0, v1) => { let m = 9; for (let j = 0; j <= 4; j++) for (let i = 0; i <= 4; i++) m = Math.min(m, F(u0 + (u1 - u0) * i / 4, v0 + (v1 - v0) * j / 4)); return m; };

/** Fill one band of a surface. fine is the cell size used inside damage. */
export function fillBand(S, M, us, vs, { skip = () => false, colour, field, layers, fine = 0.045 }) {
  const w = us.length, ids = new Int32Array(w * vs.length).fill(-1), vert = (u, v) => { const p = S.pos(u, v, 0), n = S.nrm(u, v), t = S.uv(u, v), c = colour(u, v); return M.vert(p[0], p[1], p[2], n[0], n[1], n[2], t[0], t[1], c, c[3] ?? 1); };
  const put = (i, j) => { const k = j * w + i; return ids[k] < 0 ? ids[k] = vert(us[i], vs[j]) : ids[k]; }, quad = (A, B, C, D) => S.flip ? M.quad(A, D, C, B) : M.quad(A, B, C, D);
  for (let j = 0; j < vs.length - 1; j++) for (let i = 0; i < w - 1; i++) {
    const u0 = us[i], u1 = us[i + 1], v0 = vs[j], v1 = vs[j + 1]; if (skip((u0 + u1) / 2, (v0 + v1) / 2)) continue;
    if (field && field.hits(u0, u1, v0, v1) && lowest(field.paint, u0, u1, v0, v1) < 0.09) {
      const a = steps(u0, u1, 0.25), b = steps(v0, v1, 0.25);
      for (let y = 0; y < b.length - 1; y++) for (let x = 0; x < a.length - 1; x++) { if (lowest(field.paint, a[x], a[x + 1], b[y], b[y + 1]) > 0.09) { quad(vert(a[x], b[y]), vert(a[x + 1], b[y]), vert(a[x + 1], b[y + 1]), vert(a[x], b[y + 1])); continue; }
        layers(steps(a[x], a[x + 1], fine), steps(b[y], b[y + 1], fine), M, colour); }
      continue; }
    quad(put(i, j), put(i + 1, j), put(i + 1, j + 1), put(i, j + 1));
  }
}

/** Paint, scratch coat and brick for a refined block. mats: {coat, brick} meshers */
export const wallLayers = (S, field, mats, seed) => (a, b, M, colour) => {
  const edge = (u, v) => { const p = field.paint(u, v), c = colour(u, v), k = (c[3] ?? 1) * (p < 0.10 ? 0.84 + 1.6 * p : 1); return [c[0], c[1], c[2], k]; };
  march(S, M, a, b, field.paint, 0, edge, { M: mats.coat, to: -0.005, c: [0.92, 0.89, 0.82] });
  const coat = (u, v) => { const d = field.deep(u, v), k = (0.62 + 0.35 * fbm(u * 5, v * 5, seed + 4)) * (d < 0.12 ? 1.1 : 1) * (field.paint(u, v) > -0.03 ? 0.75 : 1); return [0.95, 0.91, 0.84, k]; };
  const low = lowest(field.deep, a[0], a.at(-1), b[0], b.at(-1)), far = low > 0.1, ca = far ? thin(a, 2) : a, cb = far ? thin(b, 2) : b;
  march(S, mats.coat, ca, cb, field.deep, -0.005, coat, { M: mats.coat, to: -0.026, c: [0.74, 0.69, 0.60] }, (u0, u1, v0, v1) => lowest(field.paint, u0, u1, v0, v1) < 0.06);
  if (low < 0.06) { const ai = thin(a, 3), bi = thin(b, 3), M2 = mats.brick, ids = [];
    for (const v of bi) for (const u of ai) { const p = S.pos(u, v, -0.026), n = S.nrm(u, v, 1.5), t = S.uv(u, v), k = 0.42 + 0.58 * smooth(0.03, -0.32, field.deep(u, v)); ids.push(M2.vert(p[0], p[1], p[2], n[0], n[1], n[2], t[0], t[1], [0.9, 0.84, 0.8], k)); }
    const w = ai.length; for (let j = 0; j < bi.length - 1; j++) for (let i = 0; i < w - 1; i++) { const A = j * w + i; S.flip ? M2.quad(ids[A], ids[A + w], ids[A + w + 1], ids[A + 1]) : M2.quad(ids[A], ids[A + 1], ids[A + w + 1], ids[A + w]); } }
};

/* ---------- broken tiling ---------- */
/** Tile-aligned rectangles around blobs, inside bounds [u0, u1, v0, v1] and clear of the cut rectangles. */
export function tileZones(blobs, size, B, cut = []) {
  const out = []; for (const b of blobs) { const z = { u0: Math.max(Math.ceil(B[0] / size - 1e-6), Math.floor((b.u - b.ru * 1.35) / size) - 1) * size, u1: Math.min(Math.floor(B[1] / size + 1e-6), Math.ceil((b.u + b.ru * 1.35) / size) + 1) * size, v0: Math.max(Math.ceil(B[2] / size - 1e-6), Math.floor((b.v - b.rv * 1.35) / size) - 1) * size, v1: Math.min(Math.floor(B[3] / size + 1e-6), Math.ceil((b.v + b.rv * 1.35) / size) + 1) * size, b };
    if (z.u1 - z.u0 < size * 0.9 || z.v1 - z.v0 < size * 0.9) continue; const hit = (c, p) => z.u0 < c.u1 + p && z.u1 > c.u0 - p && z.v0 < c.v1 + p && z.v1 > c.v0 - p; if (out.some(q => hit(q, 0.01)) || cut.some(q => hit(q, 0))) continue; out.push(z); }
  return out;
}
const clip = (P, nx, ny, d) => { const o = []; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], da = d - a[0] * nx - a[1] * ny, db = d - b[0] * nx - b[1] * ny; if (da >= 0) o.push(a); if (da >= 0 !== db >= 0) { const t = da / (da - db); o.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); } } return o; };
/** Tiles lost whole, snapped across, or rocking in their bed. M = tile mesher, U = bed mesher. */
export function brokenTiles(S, M, U, z, size, { depth = 0.014, c = [1, 1, 1], bed = [0.62, 0.58, 0.52] } = {}) {
  const b = z.b, r = rng('tile' + b.seed + z.u0.toFixed(1)), nu = Math.round((z.u1 - z.u0) / size), nv = Math.round((z.v1 - z.v0) / size), st = [];
  const P3 = (p, d) => S.pos(p[0], p[1], d), N = [S.nx, S.ny, S.nz];
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const u = z.u0 + (i + 0.5) * size, v = z.v0 + (j + 0.5) * size, f = Math.hypot((u - b.u) / b.ru, (v - b.v) / b.rv) - 1 + (r() - 0.5) * 0.9; st.push(!i || !j || i === nu - 1 || j === nv - 1 ? 3 : f < -0.1 ? 0 : f < 0.35 ? r.pick([0, 1, 1, 2, 3]) : 3); }            // 0 gone, 1 snapped, 2 rocking, 3 whole
  const solid = (i, j) => i < 0 || j < 0 || i >= nu || j >= nv || st[j * nu + i] === 3;
  const flat = (m, P, d, k, cc, lift) => { const ids = P.map((p, q) => { const w = P3(p, d + (lift ? lift[q] : 0)), t = S.uv(p[0], p[1]); return m.vert(w[0], w[1], w[2], ...N, t[0], t[1], cc, k); }); for (let q = 2; q < ids.length; q++) S.flip ? m.tri(ids[0], ids[q], ids[q - 1]) : m.tri(ids[0], ids[q - 1], ids[q]); };
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const s = st[j * nu + i], u = z.u0 + i * size, v = z.v0 + j * size, Q = [[u, v], [u + size, v], [u + size, v + size], [u, v + size]];
    if (s !== 3) flat(U, Q, -depth, 0.55 + 0.4 * r(), bed);
    if (s === 0) continue; let P = Q, lift = null;
    if (s === 1) { const a = r() * 6.283, nx = Math.cos(a), ny = Math.sin(a), k = (u + size / 2) * nx + (v + size / 2) * ny + size * r.range(-0.12, 0.3); P = clip(Q, nx, ny, k); if (r.chance(0.5)) { const e = a + r.range(0.6, 1.4); P = clip(P, Math.cos(e), Math.sin(e), (u + size / 2) * Math.cos(e) + (v + size / 2) * Math.sin(e) + size * r.range(0.1, 0.35)); } if (P.length < 3) continue; }
    if (s === 2) { const q = r.range(0.004, 0.011); lift = r.pick([[q, 0, -q, 0], [0, q, 0, -q], [q, q, -q, -q], [-q, q, q, -q]]); }
    flat(M, P, 0, s === 2 ? 0.92 : 1, c, lift);
    for (let e = 0; e < P.length; e++) { const A = P[e], B = P[(e + 1) % P.length], mu = (A[0] + B[0]) / 2, mv = (A[1] + B[1]) / 2, on = [[mv - v, 0, -1], [u + size - mu, 1, 0], [v + size - mv, 0, 1], [mu - u, -1, 0]].find(q => Math.abs(q[0]) < 1e-5); if (s === 3 && on && solid(i + on[1], j + on[2])) continue;
      const du = B[1] - A[1], dv = A[0] - B[0], l = Math.hypot(du, dv) || 1, o = S.pos(mu, mv, 0), t = S.pos(mu + du / l * 0.01, mv + dv / l * 0.01, 0), n = [t[0] - o[0], t[1] - o[1], t[2] - o[2]].map(x => x * 100), base = M.nv, la = lift ? lift[e] : 0, lb = lift ? lift[(e + 1) % 4] : 0;
      for (const [p, d, k] of [[A, la, 0.85], [B, lb, 0.85], [B, -depth, 0.45], [A, -depth, 0.45]]) { const w = P3(p, d), q = S.uv(p[0], p[1]); M.vert(w[0], w[1], w[2], n[0], n[1], n[2], q[0], q[1], c, k); } M.windTo(null, base, ...n); } }
}

/* ---------- walls ---------- */
/** style.bands = [{to, mat, c}] bottom to top; the last one reaches the ceiling. */
export function buildWall(R, f, style, damage, fine) {
  const seed = Math.round(f.line * 31 + f.sign * 7 + (f.axis === 'x' ? 500 : 0) + 1000), S = wallSurface(f, seed, style.amp ?? 0.004), out0 = f.end0 === 'out', out1 = f.end1 === 'out', wave = S.disp;
  // the waviness dies out at outside corners and round the arch so that faces meet; at inside corners the wall runs on behind its neighbour
  if (f.openings.some(o => o.id === 'lobby_arch')) S.disp = () => 0; else if (out0 || out1) S.disp = (u, v) => wave.call(S, u, v) * Math.min(1, out0 ? Math.max(0, u - f.u0) / 0.34 : 1, out1 ? Math.max(0, f.u1 - u) / 0.34 : 1);
  const w0 = f.u0 - (f.end0 === 'in' ? 0.02 : 0), w1 = f.u1 + (f.end1 === 'in' ? 0.02 : 0);
  const cut = f.openings.map(o => o.type === 'window' ? { u0: o.from - 0.012, u1: o.to + 0.012, v0: o.bottom - 0.012, v1: o.top + 0.012 } : { u0: o.from, u1: o.to, v0: 0, v1: o.top });
  const keep = (u, v) => { let d = Math.min(u - f.u0, f.u1 - u); for (const c of cut) d = Math.min(d, Math.hypot(Math.max(c.u0 - u, 0, u - c.u1), Math.max(c.v0 - v, 0, v - c.v1)) - 0.06); return Math.max(0, d); };
  const band0 = style.bands[0], tiled = band0.mat.startsWith('tile_wall'), low = tiled ? damage.filter(b => b.v < band0.to) : []; if (tiled) damage = damage.filter(b => b.v - b.rv > band0.to + 0.05);
  const zones = low.length ? tileZones(low, 0.15, [f.u0 + 0.02, f.u1 - 0.02, 0.15, band0.to], cut) : [], field = damage.length ? damageField(damage, keep) : null, layers = field && wallLayers(S, field, { coat: R.b('render'), brick: R.b('brick') }, seed);
  const skip = (u, v) => cut.some(c => u > c.u0 && u < c.u1 && v > c.v0 && v < c.v1);
  const us_ = extra => lines(w0, w1, CELL, [...cut.flatMap(c => [c.u0, c.u1]), ...extra], f.end0 === 'on' || f.end1 === 'on' ? [0.16] : [0.07, 0.18, 0.34]), us = us_([]);
  for (const z of zones) brokenTiles(S, R.b('tile_wall'), R.b('render'), z, 0.15, { depth: 0.012, bed: [0.8, 0.75, 0.66] });
  let lo = 0; style.bands.forEach((b, i) => {
    const hi = i === style.bands.length - 1 ? f.h : b.to, hard = cut.flatMap(c => [c.v0, c.v1]);
    const near = [...(lo === 0 ? [0.10, 0.22, 0.42] : []), ...(hi === f.h ? [f.h - 0.05, f.h - 0.16, f.h - 0.34] : [])], c = b.c ?? [1, 1, 1];
    const zs = i ? [] : zones; fillBand(S, R.b(b.mat), zs.length ? us_(zs.flatMap(z => [z.u0, z.u1])) : us, lines(lo, hi, CELL, [...hard, ...near, ...zs.flatMap(z => [z.v0, z.v1])], []), { skip: zs.length ? (u, v) => skip(u, v) || zs.some(z => u > z.u0 && u < z.u1 && v > z.v0 && v < z.v1) : skip, colour: () => c, field: b.mat.startsWith('wood') ? null : field, layers, fine }); lo = hi; });
  return S;
}

/** Straight moulding along a wall face. profile = [[depth, y]...] listed from the bottom outer edge up and back to the wall. */
export function moulding(M, f, ua, ub, profile, { c = [1, 1, 1], k = 1, seg = 1, caps = true, y0 = 0 } = {}) {
  const x = f.axis === 'x', n = Math.max(1, Math.ceil((ub - ua) / seg)), P = (u, d, y) => { const w = f.face + f.sign * d; return x ? [u, y, w] : [w, y, u]; }; let len = 0;
  for (let i = 0; i < profile.length - 1; i++) { const [d0, a] = profile[i], [d1, b] = profile[i + 1], l = Math.hypot(d1 - d0, b - a) || 1; let nd = (b - a) / l, ny = -(d1 - d0) / l;
    const N = x ? [0, ny, nd * f.sign] : [nd * f.sign, ny, 0]; let pa = -1, pb = -1;
    for (let s = 0; s <= n; s++) { const u = ua + (ub - ua) * s / n, p = P(u, d0, a + y0), q = P(u, d1, b + y0), va = M.vert(...p, ...N, u, len, c, k), vb = M.vert(...q, ...N, u, len + l, c, k);
      if (s) { const t = M.ni; M.quad(pa, va, vb, pb); const e = f.axis === 'x' ? f.sign > 0 : f.sign < 0; if (!e) { M.ni = t; M.quad(pa, pb, vb, va); } } pa = va; pb = vb; }
    len += l; }
  if (caps) for (const [u, s] of [[ua, -1], [ub, 1]]) { const N = x ? [s, 0, 0] : [0, 0, s], ids = profile.map(([d, y]) => M.vert(...P(u, d, y + y0), ...N, d, y, c, k * 0.9)); const g = (f.axis === 'x' ? f.sign > 0 : f.sign < 0) !== (s > 0);
    for (let i = 2; i < ids.length; i++) g ? M.tri(ids[0], ids[i - 1], ids[i]) : M.tri(ids[0], ids[i], ids[i - 1]); }
}

/* ---------- floors ---------- */
export function buildFloor(R, id, mat, { c = [1, 1, 1], blobs = [], hole = null, seed = 3, under = 'concrete' } = {}) {
  const r = rooms[id].rect, S = floorSurface(0, seed, mat.startsWith('wood') ? 0.004 : 0.006), size = mat.startsWith('tile_checker') ? 0.2 : 0.25, M = R.b(mat);
  const zones = blobs.length ? tileZones(blobs, size, [r[0] + 0.2, r[2] - 0.2, r[1] + 0.2, r[3] - 0.2]) : [], cut = hole ? [{ u0: hole.minx, u1: hole.maxx, v0: hole.minz, v1: hole.maxz }, ...zones] : zones;
  for (const z of zones) brokenTiles(S, M, R.b(under), z, size, { depth: 0.016, c, bed: [0.72, 0.68, 0.62] });
  const near = [T, T + 0.06, T + 0.17, T + 0.36], skip = cut.length ? (u, v) => cut.some(z => u > z.u0 && u < z.u1 && v > z.v0 && v < z.v1) : undefined;
  fillBand(S, M, lines(r[0], r[2], CELL, cut.flatMap(z => [z.u0, z.u1]), near), lines(r[1], r[3], CELL, cut.flatMap(z => [z.v0, z.v1]), near), { skip, colour: () => c });
}

/* ---------- ceilings ---------- */
const extent = id => { const r = rooms[id].rect, i = T - 0.006;                       // stop just inside the wall faces; corridor joins run to the line
  if (id === 'corridorW' || id === 'corridorE') return [r[0] + i, r[1], r[2] - i, r[3]]; return [r[0] + i, r[1] + i, r[2] - i, r[3] - i]; };

/** Framed boards with battens, some sagging, stained, hanging or gone. avoid = [[x, z]...] points that must keep their board. */
export function boardCeiling(R, id, { size = 1.2, c = [1, 1, 1], miss = 0.05, sag = 0.12, hang = 0.02, avoid = [], force = [] } = {}) {
  const [x0, z0, x1, z1] = extent(id), h = rooms[id].h, r = rng('ceil-' + id), M = R.b('ceiling'), D = R.b('wood_dark'), nx = Math.max(1, Math.round((x1 - x0) / size)), nz = Math.max(1, Math.round((z1 - z0) / size)), w = (x1 - x0) / nx, d = (z1 - z0) / nz, gone = [];
  let voids = false;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const cx = x0 + (i + 0.5) * w, cz = z0 + (j + 0.5) * d, near = avoid.some(p => Math.abs(p[0] - cx) < w * 0.5 + 0.12 && Math.abs(p[1] - cz) < d * 0.5 + 0.12), roll = r(), f = force.find(q => Math.abs(q[0] - cx) <= w / 2 && Math.abs(q[1] - cz) <= d / 2)?.[2];
    const kind = f ?? (near ? 'ok' : roll < miss ? 'gone' : roll < miss + hang ? 'hang' : roll < miss + hang + sag ? 'sag' : 'ok'), tone = r.range(0.84, 1), n = kind === 'sag' ? 5 : 3;
    if (kind === 'gone' || kind === 'hang') { voids = true; gone.push({ x: cx, z: cz, w, d, kind });
      if (kind === 'hang') { const a = r.range(0.35, 0.95), e = r.chance(0.5) ? 1 : -1; M.box(at(cx - e * w / 2, h - 0.005, cz, 0, 0, -e * a).multiply(at(e * w * 0.46, 0, 0)), w * 0.9, 0.011, d * 0.94, { b: 0.002, c, k: tone * 0.9 }); }
      else for (let q = r.int(1, 3); q--;) { const e = r.pick([[-1, 0], [1, 0], [0, -1], [0, 1]]), l = r.range(0.12, 0.4), t = r.range(0.06, 0.22); M.box(at(cx + e[0] * (w / 2 - t / 2) + (e[0] ? 0 : r.range(-0.3, 0.3)), h + 0.004, cz + e[1] * (d / 2 - t / 2) + (e[1] ? 0 : r.range(-0.3, 0.3)), r.range(-0.25, 0.25)), e[0] ? t : l, 0.01, e[0] ? l : t, { b: 0.001, c, k: tone * 0.85 }); }
      continue; }
    const s = kind === 'sag' ? r.range(0.05, 0.13) : r.range(0, 0.012), ox = r.range(-0.2, 0.2), ids = [], uo = r() * 5, vo = r() * 5;
    for (let b = 0; b <= n; b++) for (let a = 0; a <= n; a++) { const p = a / n * 2 - 1, q = b / n * 2 - 1, bulge = (1 - p * p) * (1 - q * q), y = h - s * bulge * (1 + ox * p), X = cx + p * w / 2, Z = cz + q * d / 2, g = 2 * s / (w / 2);
      const tx = p < -0.99 && i === 0 ? -0.045 : p > 0.99 && i === nx - 1 ? 0.045 : 0, tz = q < -0.99 && j === 0 ? -0.045 : q > 0.99 && j === nz - 1 ? 0.045 : 0; const nX = -p * (1 - q * q) * g, nZ = -q * (1 - p * p) * g, l = 1 / Math.hypot(nX, 1, nZ), rim = Math.max(Math.abs(p), Math.abs(q)) > 0.99 ? 0.8 : 1; ids.push(M.vert(X + tx, y, Z + tz, -nX * l, -l, -nZ * l, X + uo, Z + vo, c, tone * rim)); }
    for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) { const A = b * (n + 1) + a; M.quad(ids[A], ids[A + 1], ids[A + n + 2], ids[A + n + 1]); }
  }
  // battens over the joints and round the edge
  const strip = (ax, az, bx, bz) => { const L = Math.hypot(bx - ax, bz - az), along = Math.abs(bx - ax) > Math.abs(bz - az); M.box(at((ax + bx) / 2, h - 0.006, (az + bz) / 2, along ? 0 : Math.PI / 2), L, 0.018, 0.046, { b: 0.004, c, k: 0.86, skip: 'YxX', seg: Math.ceil(L / 0.8) }); };
  for (let i = 0; i <= nx; i++) strip(Math.min(Math.max(x0 + i * w, x0 + 0.02), x1 - 0.02), z0, Math.min(Math.max(x0 + i * w, x0 + 0.02), x1 - 0.02), z1);
  for (let j = 0; j <= nz; j++) { const z = Math.min(Math.max(z0 + j * d, z0 + 0.02), z1 - 0.02), open = (id === 'corridorW' || id === 'corridorE') && (j === 0 || j === nz); if (!open) strip(x0, z, x1, z); }
  if (voids) voidAbove(R, id, gone, D);
  return gone;
}

/** Joists, lath and a dark roof space over missing ceiling pieces. */
function voidAbove(R, id, gone, D) {
  const [x0, z0, x1, z1] = extent(id), h = rooms[id].h, alongX = x1 - x0 < z1 - z0, dark = [0.10, 0.095, 0.09], top = h + 0.62, r = rng('void-' + id);
  D.poly(null, [[x0, top, z0], [x1, top, z0], [x1, top, z1], [x0, top, z1]], dark, 0.5);
  for (const g of gone) { const m = 0.5, a0 = Math.max(x0, g.x - g.w / 2 - m), a1 = Math.min(x1, g.x + g.w / 2 + m), b0 = Math.max(z0, g.z - g.d / 2 - m), b1 = Math.min(z1, g.z + g.d / 2 + m), s = 0.41;
    if (alongX) for (let z = Math.ceil(b0 / s) * s; z < b1; z += s) D.box(at((a0 + a1) / 2, h + 0.1, z), a1 - a0, 0.15, 0.05, { b: 0.004, c: [0.62, 0.55, 0.48], k: 0.75 });
    else for (let x = Math.ceil(a0 / s) * s; x < a1; x += s) D.box(at(x, h + 0.1, (b0 + b1) / 2, Math.PI / 2), b1 - b0, 0.15, 0.05, { b: 0.004, c: [0.62, 0.55, 0.48], k: 0.75 });
    for (let q = 0; q < 5; q++) { const l = r.range(0.3, g.w); alongX ? D.box(at(g.x + r.range(-0.3, 0.3), h + 0.02 + q * 0.001, g.z + r.range(-0.5, 0.5) * g.d, r.range(1.45, 1.7)), l, 0.008, 0.032, { b: 0, c: [0.8, 0.7, 0.58] }) : D.box(at(g.x + r.range(-0.5, 0.5) * g.w, h + 0.02 + q * 0.001, g.z + r.range(-0.3, 0.3), r.range(-0.12, 0.12)), l, 0.008, 0.032, { b: 0, c: [0.8, 0.7, 0.58] }); }
    // side walls of the roof space so no light escapes
    for (const [p, q, n] of [[[x0, z0], [x1, z0], 1], [[x1, z1], [x0, z1], 1], [[x0, z1], [x0, z0], 1], [[x1, z0], [x1, z1], 1]]) { void n; if (gone[0] !== g) break; D.poly(null, [[p[0], h - 0.01, p[1]], [q[0], h - 0.01, q[1]], [q[0], top, q[1]], [p[0], top, p[1]]], dark, 0.8); }
  }
}

/** Smooth lime plaster on lath, with holes that show the lath. */
export function plasterCeiling(R, id, { c = [1, 1, 1], blobs = [], fine = 0.05, mat = 'plaster_white' } = {}) {
  const [x0, z0, x1, z1] = extent(id), h = rooms[id].h, S = ceilSurface(h, 7, 0.004), M = R.b(mat), D = R.b('wood_dark'), field = blobs.length ? damageField(blobs, (u, v) => Math.min(u - x0, x1 - u, v - z0, z1 - v)) : null;
  const layers = field && ((a, b, M1, colour) => {
    march(S, M1, a, b, field.paint, 0, (u, v) => { const p = field.paint(u, v); return [c[0], c[1], c[2], p < 0.1 ? 0.8 + 2 * p : 1]; }, { M: R.b('render'), to: -0.006, c: [0.85, 0.82, 0.76] });
    march(S, R.b('render'), a, b, field.deep, -0.006, (u, v) => [0.8, 0.76, 0.68, 0.6 + 0.4 * fbm(u * 5, v * 5, 3)], { M: R.b('render'), to: -0.03, c: [0.7, 0.66, 0.6] }, (u0, u1, v0, v1) => lowest(field.paint, u0, u1, v0, v1) < 0.06); });
  fillBand(S, M, lines(x0, x1), lines(z0, z1), { colour: () => c, field, layers, fine });
  const deep = blobs.filter(b => b.deep); if (!deep.length) return [];
  const gone = deep.map(b => ({ x: b.u, z: b.v, w: b.ru * 2.4, d: b.rv * 2.4, kind: 'lath' })), r = rng('lath-' + id), alongX = x1 - x0 < z1 - z0;
  voidAbove(R, id, gone, D);
  for (const b of deep) for (let s = -1.6; s < 1.6; s += 0.058 / (alongX ? b.ru : b.rv)) { // laths run across the joists
    const len = (alongX ? b.rv : b.ru) * 1.6, p = (alongX ? b.u + s * b.ru : b.v + s * b.rv); let t = -1; const cc = [0.92, 0.8, 0.66], kk = r.range(0.5, 0.95);
    while (t < 1) { const e = Math.min(1, t + r.range(0.5, 1.6)), l = (e - t) * len, m = ((t + e) / 2) * len; if (r.chance(0.72)) { const X = alongX ? p : b.u + m, Z = alongX ? b.v + m : p; if (X > x0 && X < x1 && Z > z0 && Z < z1) D.box(at(X, h + 0.034, Z, alongX ? Math.PI / 2 : 0, 0, r.range(-0.01, 0.01)), l, 0.007, 0.034, { b: 0, c: cc, k: kk, skip: 'Y' }); } t = e + 0.02; } }
  return gone;
}

/** Bits of board and plaster lying under a hole. */
export function rubble(R, seed, x, z, spread, n, { mats = ['render', 'ceiling'], big = 0.22, bounds } = {}) {
  const r = rng('rubble-' + seed); for (let i = 0; i < n; i++) { const a = r() * 6.283, q = Math.pow(r(), 0.7) * spread, s = big * Math.pow(r(), 2.6) + 0.012, X = x + Math.cos(a) * q, Z = z + Math.sin(a) * q; if (bounds && (X < bounds[0] || X > bounds[2] || Z < bounds[1] || Z > bounds[3])) continue; const t = Math.min(0.02, s * 0.5) * r.range(0.6, 1);
    R.b(r.pick(mats)).box(at(X, t * 0.6 + r() * s * 0.08, Z, r() * 6.3, r.range(-0.12, 0.12), r.range(-0.12, 0.12)), s * r.range(0.6, 1.4), t, s, { b: s > 0.14 ? 0.002 : 0, skip: 'y', c: [0.85, 0.8, 0.72], k: r.range(0.55, 0.95) }); }
}

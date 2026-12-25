// Joinery and masonry details that sit on the walls: door frames, the lobby arch, windows, skirting, wainscot, cornices, ventilators.
import { rng } from '../core/rng.js';
import { at } from './mesher.js';
import { T } from './plan.js';
import { moulding } from './shell.js';

export const JAMB = 0.045;                                          // thickness of the door lining inside the opening
const RY = f => f.axis === 'x' ? (f.sign > 0 ? 0 : Math.PI) : (f.sign > 0 ? Math.PI / 2 : -Math.PI / 2);
/** Matrix whose +z points into the room, origin on the wall centre line at (u, y), pushed d along the normal. */
export const onWall = (f, u, y, d = 0) => { const w = f.line + f.sign * d; return f.axis === 'x' ? at(u, y, w, RY(f)) : at(w, y, u, RY(f)); };

/** Polygon turned to face the hint direction (all in local space). */
export function face(M, m, pts, hint, c, k, uvs) {
  const [a, b, d] = pts, ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
  const s = (uy * vz - uz * vy) * hint[0] + (uz * vx - ux * vz) * hint[1] + (ux * vy - uy * vx) * hint[2];
  if (s < 0) { pts = [...pts].reverse(); if (Array.isArray(k)) k = [...k].reverse(); if (uvs) uvs = [...uvs].reverse(); } M.poly(m, pts, c, k, uvs);
}

/** Mitred moulding round an opening: profile [[outward, proud]...], hw = half width of the inner edge. Runs up, over and down (and along the bottom if closed). */
export function surround(M, m, hw, y0, y1, profile, { c = [1, 1, 1], k = 1, closed = false, z = T } = {}) {
  const n = 2;
  for (let i = 0; i < profile.length - 1; i++) { const [w0, d0] = profile[i], [w1, d1] = profile[i + 1], dl = Math.hypot(w1 - w0, d1 - d0) || 1, hw_ = (d0 - d1) / dl, hz = (w1 - w0) / dl;
    for (const s of [-1, 1]) for (let q = 0; q < n; q++) { const t0 = q / n, t1 = (q + 1) / n, b0 = closed ? y0 - w0 : y0, b1 = closed ? y0 - w1 : y0, yA = t => b0 + (y1 + w0 - b0) * t, yB = t => b1 + (y1 + w1 - b1) * t;
      face(M, m, [[s * (hw + w0), yA(t0), z + d0], [s * (hw + w1), yB(t0), z + d1], [s * (hw + w1), yB(t1), z + d1], [s * (hw + w0), yA(t1), z + d0]], [s * hw_, 0, hz], c, k, [[w0, yA(t0)], [w1, yB(t0)], [w1, yB(t1)], [w0, yA(t1)]]); }
    for (const s of closed ? [1, -1] : [1]) { const Y = w => s > 0 ? y1 + w : y0 - w; face(M, m, [[-(hw + w0), Y(w0), z + d0], [hw + w0, Y(w0), z + d0], [hw + w1, Y(w1), z + d1], [-(hw + w1), Y(w1), z + d1]], [0, s * hw_, hz], c, k, [[w0, -hw - w0], [w0, hw + w0], [w1, hw + w1], [w1, -hw - w1]]); } }
}
const ARCHITRAVE = [[0, 0], [0, 0.014], [0.008, 0.019], [0.052, 0.019], [0.058, 0.026], [0.072, 0.026], [0.078, 0.02], [0.078, 0]];

/** The half of a door frame that belongs to one room: lining from the wall centre to its face, architrave, plinths, threshold. */
export function doorFrame(R, f, o, { mat = 'wood_door', c = [0.9, 0.9, 0.9], sill = 'concrete' } = {}) {
  const M = R.b(mat), w = o.to - o.from, hw = w / 2, u = (o.from + o.to) / 2, m = onWall(f, u, 0), J = JAMB, dep = T + 0.006;
  for (const s of [-1, 1]) M.box(m.clone().multiply(at(s * (hw - J / 2), o.top / 2, dep / 2)), J, o.top, dep, { c, b: 0.004, skip: 'zyY', seg: 4 });
  M.box(m.clone().multiply(at(0, o.top - J / 2, dep / 2)), w - 2 * J, J, dep, { c, b: 0.003, skip: 'zYxX' });
  surround(M, m, hw - J + 0.008, 0, o.top - J + 0.008, ARCHITRAVE, { c, z: T });
  for (const s of [-1, 1]) M.box(m.clone().multiply(at(s * (hw - J + 0.008 + 0.041), 0.085, T + 0.014)), 0.092, 0.17, 0.03, { c, b: 0.005, skip: 'zy' });
  R.b(sill).box(m.clone().multiply(at(0, 0.003, T / 2 + 0.02)), w - 2 * J, 0.012, T + 0.04, { c: [0.72, 0.7, 0.66], b: 0.004, skip: 'zyxX', seg: 2 });
}

/** The masonry half-arch on one side of the lobby opening. */
export function archway(R, f, o, { mat = 'plaster_white', c = [1, 1, 1], spring = 1.95 } = {}) {
  const M = R.b(mat), hw = (o.to - o.from) / 2, m = onWall(f, (o.from + o.to) / 2, 0), top = o.top, rise = top - spring - 0.02, N = 28, z = T, pt = i => { const a = Math.PI * i / N; return [Math.cos(a) * hw, spring + Math.sin(a) * rise]; };
  const e = 0.015, inn = (p, s = 1) => [p[0] * (1 - s * e / hw), p[1] - (p[1] > spring ? s * e * 0.8 : 0)];
  for (let i = 0; i < N; i++) { const a = pt(i), b = pt(i + 1), A = inn(a), B = inn(b), am = Math.PI * (i + 0.5) / N, h = [-Math.cos(am), -Math.sin(am), 0];
    face(M, m, [[a[0], a[1], z], [a[0], top, z], [b[0], top, z], [b[0], b[1], z]], [0, 0, 1], c, 1);
    face(M, m, [[A[0], A[1], z - e], [B[0], B[1], z - e], [B[0], B[1], 0], [A[0], A[1], 0]], h, c, 0.9); face(M, m, [[a[0], a[1], z], [b[0], b[1], z], [B[0], B[1], z - e], [A[0], A[1], z - e]], [h[0], h[1], 1], c, 1);
    // raised band around the arch
    for (const [r0, d0, r1, d1] of [[-0.004, -0.02, -0.004, 0.028], [-0.004, 0.028, 0.15, 0.028], [0.15, 0.028, 0.17, 0.045], [0.17, 0.045, 0.2, 0.045], [0.2, 0.045, 0.2, 0]]) { const P = (q, r, d) => { const t = Math.PI * q / N; return [Math.cos(t) * (hw + r), spring + Math.sin(t) * (rise + r), z + d]; }; face(M, m, [P(i, r0, d0), P(i + 1, r0, d0), P(i + 1, r1, d1), P(i, r1, d1)], r0 === r1 ? [(d1 > d0 ? h[0] : -h[0]), (d1 > d0 ? h[1] : -h[1]), 0] : [0, 0, 1], c, 1); } }
  for (const s of [-1, 1]) { const n = 5; for (let i = 0; i < n; i++) { const y0 = spring * i / n, y1 = spring * (i + 1) / n; face(M, m, [[s * (hw - e), y0, z - e], [s * (hw - e), y1, z - e], [s * (hw - e), y1, 0], [s * (hw - e), y0, 0]], [-s, 0, 0], c, 0.95); face(M, m, [[s * hw, y0, z], [s * hw, y1, z], [s * (hw - e), y1, z - e], [s * (hw - e), y0, z - e]], [-s, 0, 1], c, 1); }
    M.box(m.clone().multiply(at(s * (hw + 0.094), spring / 2, z + 0.010)), 0.212, spring, 0.04, { c, b: 0.006, skip: 'zy', seg: 5 });
    M.box(m.clone().multiply(at(s * (hw + 0.094), spring + 0.0, z + 0.018)), 0.26, 0.09, 0.075, { c, b: 0.012, skip: 'z' }); M.box(m.clone().multiply(at(s * (hw + 0.094), 0.09, z + 0.016)), 0.236, 0.18, 0.06, { c, b: 0.008, skip: 'zy' }); }
  M.box(m.clone().multiply(at(0, top + 0.09, z + 0.03)), 0.2, 0.3, 0.07, { c, b: 0.012, skip: 'z' });
  R.b('concrete').box(m.clone().multiply(at(0, 0.002, T / 2)), hw * 2 - 0.02, 0.01, T, { c: [0.75, 0.73, 0.7], b: 0.003, skip: 'zyxX', seg: 5 });
}

/** A tall casement window in its opening. style: 'tall' | 'small'. Returns pane centres that are broken. */
export function windowUnit(R, f, o, { c = [0.92, 0.92, 0.9], wall = 'plaster_white', wallC = [1, 1, 1], broken = 0.12, tall = true } = {}) {
  const r = rng('win-' + o.id), hw = (o.to - o.from) / 2, h = o.top - o.bottom, m = onWall(f, (o.from + o.to) / 2, o.bottom), W = R.b(wall), F = R.b('wood_door'), z1 = T, e = 0.012, L = (x, y, z) => m.clone().multiply(at(x, y, z)), out = [];
  // reveals with a small chamfer
  const side = (p0, p1, hint, n) => { for (let i = 0; i < n; i++) { const t0 = i / n, t1 = (i + 1) / n, P = (t, z, g) => [p0[0] + (p1[0] - p0[0]) * t + hint[0] * -g, p0[1] + (p1[1] - p0[1]) * t + hint[1] * -g, z]; face(W, m, [P(t0, z1 - e, 0), P(t1, z1 - e, 0), P(t1, -T, 0), P(t0, -T, 0)], hint, wallC, [0.95, 0.95, 0.55, 0.55]); face(W, m, [P(t0, z1 - 0.005, e + 0.010), P(t1, z1 - 0.005, e + 0.010), P(t1, z1 - e, 0), P(t0, z1 - e, 0)], [hint[0], hint[1], 1], wallC, 1); } };
  side([-hw, 0], [-hw, h], [1, 0, 0], 3); side([hw, 0], [hw, h], [-1, 0, 0], 3); side([-hw, h], [hw, h], [0, -1, 0], 2); side([-hw, 0], [hw, 0], [0, 1, 0], 2);
  R.b('concrete').box(L(0, -0.004, (0.03 + T + 0.05) / 2), hw * 2 + (0.14), 0.04, T + 0.05 - 0.03, { c: [0.8, 0.79, 0.76], b: 0.008, skip: 'z', seg: 3 });
  // frame, transom, mullion, glazing bars
  const J = 0.05, D = 0.07, bar = (x, y, sx, sy, sz = D, z = 0) => F.box(L(x, y, z), sx, sy, sz, { c, b: 0.005, skip: 'z' });
  bar(-hw + J / 2, h / 2, J, h); bar(hw - J / 2, h / 2, J, h); bar(0, h - J / 2, hw * 2 - 2 * J, J); bar(0, J / 2 + 0.01, hw * 2 - 2 * J, J + 0.02);
  const trans = tall ? h * 0.70 : 0, panes = [], S = 0.042, sd = 0.045;
  const sash = (xa, xb, ya, yb, cols, rows) => { const cx = (xa + xb) / 2, cy = (ya + yb) / 2, sw = xb - xa, sh = yb - ya; bar(xa + S / 2, cy, S, sh, sd, 0.008); bar(xb - S / 2, cy, S, sh, sd, 0.008); bar(cx, yb - S / 2, sw - 2 * S, S, sd, 0.008); bar(cx, ya + S / 2, sw - 2 * S, S, sd, 0.008);
    const iw = sw - 2 * S, ih = sh - 2 * S; for (let i = 1; i < cols; i++) bar(xa + S + iw * i / cols, cy, 0.02, ih, 0.03, 0.008); for (let j = 1; j < rows; j++) bar(cx, ya + S + ih * j / rows, iw, 0.02, 0.03, 0.008);
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) panes.push([xa + S + iw * i / cols, xa + S + iw * (i + 1) / cols, ya + S + ih * j / rows, ya + S + ih * (j + 1) / rows]); };
  if (tall) { bar(0, trans, hw * 2 - 2 * J, 0.055); bar(0, (trans + J) / 2, 0.055, trans - J); const g = 0.0275; sash(-hw + J, -g, J + 0.02, trans - g, 1, 3); sash(g, hw - J, J + 0.02, trans - g, 1, 3); sash(-hw + J, hw - J, trans + g, h - J, hw > 0.55 ? 4 : 3, 1);
    R.b('metal_rust').box(L(-0.045, trans * 0.48, 0.045), 0.018, 0.11, 0.014, { b: 0.003 }); R.b('metal_rust').box(L(-0.02, trans * 0.48, 0.055), 0.07, 0.012, 0.01, { b: 0.002 }); }
  else { bar(0, h / 2, 0.05, h - 2 * J); sash(-hw + J, -0.025, J, h - J, 1, 1); sash(0.025, hw - J, J, h - J, 1, 1); }
  const G = R.b('glass_dirty');
  for (const [a, b, y0, y1] of panes) { const cx = (a + b) / 2, cy = (y0 + y1) / 2;
    if (!r.chance(broken)) { G.poly(m, [[a, y0, 0.008], [b, y0, 0.008], [b, y1, 0.008], [a, y1, 0.008]], [1, 1, 1], 1, [[a, y0], [b, y0], [b, y1], [a, y1]]); continue; }
    out.push([cx, cy]); const hx = (b - a) * r.range(-0.2, 0.2), hy = (y1 - y0) * r.range(-0.15, 0.2), N = 13, ring = [], rim = [];
    for (let i = 0; i < N; i++) { const q = i / N * Math.PI * 2, X = Math.cos(q), Y = Math.sin(q), s = Math.min(Math.abs((b - a) / 2 / (X || 1e-6)), Math.abs((y1 - y0) / 2 / (Y || 1e-6))); rim.push([cx + X * s, cy + Y * s]); const g = r.range(0.3, 0.98); ring.push([cx + hx + (X * s - hx) * g, cy + hy + (Y * s - hy) * g]); }
    for (let i = 0; i < N; i++) { const j = (i + 1) % N, k = r.chance(0.5) ? ring[i] : ring[j]; const P = [[...rim[i], 0.008], [...rim[j], 0.008], [...k, 0.008]]; face(G, m, P, [0, 0, 1], [1, 1, 1], 1, P); } }
  // iron bars outside the glass
  const I = R.b('metal_rust'), nb = Math.max(3, Math.round(hw * 2 / 0.15)); for (let i = 1; i < nb; i++) { const x = -hw + hw * 2 * i / nb, p = new Array(2).fill(0).map((_, q) => { const v = [x, q ? h : 0, -0.066], w = L(...v).elements; return [w[12], w[13], w[14]]; }); I.tube(p, 0.007, { sides: 4, k: 0.7, step: 3 }); }
  for (const y of tall ? [h * 0.33, h * 0.66] : [h * 0.5]) I.box(L(0, y, -0.066), hw * 2, 0.022, 0.006, { b: 0, k: 0.7 });
  return out.map(p => { const e2 = L(p[0], p[1], 0).elements; return [e2[12], e2[13], e2[14]]; });
}

/** Painted steel angle that saves an outside corner from trolleys. */
export function cornerGuard(R, f, end, { h = 1.35 } = {}) { const s = end ? -1 : 1, u = (end ? f.u1 : f.u0) + s * 0.021, m = onWall(f, u, 0.12 + h / 2, T + 0.002); R.b('metal_paint').box(m, 0.05, h, 0.012, { c: [0.72, 0.74, 0.68], b: 0.004, skip: 'zy', seg: 4 }); }

/* ---------- running trims ---------- */
export const SKIRT = [[0.018, 0], [0.018, 0.098], [0.013, 0.112], [0.0, 0.118]];
const gaps = (f, pad) => f.openings.filter(o => o.type === 'door').map(o => [o.from - pad, o.to + pad]);
/** Call fn(ua, ub) for every stretch of the face that is not a doorway. ext: how far to overrun outside corners. */
export function runs(f, pad, ext, fn) { let s = f.u0 - (f.end0 === 'out' ? ext : 0); for (const [a, b] of gaps(f, pad)) { if (a - s > 0.02) fn(s, a); s = b; } const e = f.u1 + (f.end1 === 'out' ? ext : 0); if (e - s > 0.02) fn(s, e); }
export const doorPad = o => o === 'arch' ? 0.2 : 0.052;
export function skirting(R, f, mat, c, k = 1, profile = SKIRT) { const arch = f.openings.some(o => o.id === 'lobby_arch'); runs(f, arch ? 0.215 : 0.054, profile[0][0], (a, b) => moulding(R.b(mat), f, a, b, profile, { c, k, seg: 0.6 })); }
export const CORNICE = h => [[0, h - 0.16], [0.012, h - 0.155], [0.018, h - 0.13], [0.03, h - 0.10], [0.055, h - 0.065], [0.09, h - 0.04], [0.10, h - 0.025], [0.12, h - 0.022], [0.12, h]];
export function cornice(R, f, mat, c, h) { moulding(R.b(mat), f, f.u0 - (f.end0 === 'out' ? 0.12 : 0), f.u1 + (f.end1 === 'out' ? 0.12 : 0), CORNICE(h), { c, seg: 0.8, caps: false }); }

/** Timber wainscot: rails and stiles over the flat dado band. */
export function wainscot(R, f, top, mat = 'wood_dark', c = [0.85, 0.8, 0.75]) {
  const M = R.b(mat), blocked = f.openings.filter(o => o.type === 'door'); void blocked;
  runs(f, f.openings.some(o => o.id === 'lobby_arch') ? 0.215 : 0.054, 0.02, (a, b) => {
    moulding(M, f, a, b, [[0.024, 0], [0.024, 0.15], [0.016, 0.17], [0.014, 0.19], [0, 0.19]], { c, seg: 0.8 });
    moulding(M, f, a, b, [[0, top - 0.10], [0.016, top - 0.10], [0.016, top - 0.02], [0.03, top - 0.012], [0.034, top + 0.004], [0.03, top + 0.014], [0, top + 0.014]], { c, seg: 0.8 });
    const n = Math.max(1, Math.round((b - a) / 0.55)); for (let i = 0; i <= n; i++) { const u = Math.min(Math.max(a + (b - a) * i / n, a + 0.04), b - 0.04); M.box(onWall(f, u, (0.18 + top - 0.09) / 2, T + 0.007), 0.08, top - 0.27, 0.018, { c, b: 0.005, skip: 'zyY', seg: 2 }); }
  });
}

/** Louvred ventilator, 60 x 28 cm. */
export function ventilator(R, f, u, y, { w = 0.6, h = 0.28, mat = 'wood_door', c = [0.8, 0.8, 0.78] } = {}) {
  const M = R.b(mat), m = onWall(f, u, y, 0), L = (x, yy, z, rx = 0) => m.clone().multiply(at(x, yy, z, 0, rx));
  R.b('wood_door').poly(m, [[-w / 2, -h / 2, T + 0.004], [w / 2, -h / 2, T + 0.004], [w / 2, h / 2, T + 0.004], [-w / 2, h / 2, T + 0.004]], [0.05, 0.05, 0.05], 1);
  for (const s of [-1, 1]) { M.box(L(s * (w / 2), 0, T + 0.01), 0.04, h + 0.04, 0.036, { c, b: 0.004, skip: 'z' }); M.box(L(0, s * (h / 2), T + 0.01), w, 0.04, 0.036, { c, b: 0.004, skip: 'z' }); }
  const n = Math.round(h / 0.05); for (let i = 0; i < n; i++) M.box(L(0, -h / 2 + (i + 0.5) * h / n, T + 0.014, 0.7), w - 0.04, 0.006, 0.034, { c, b: 0, k: 0.9, skip: 'xXz' });
}

// Where everything stands. One function per room; positions of gameplay things always come from layout.js.
import { rooms, anchors } from '../layout.js';
import { rng } from '../core/rng.js';
import { Bag, trs, fillet } from './kit.js';
import * as M from './makers.js';

const PI = Math.PI, H = PI / 2, E = H, W = -H, N = PI, S = 0;        // yaw that turns a prop's front (+z) to face that way
const T = M.T;
const A = Object.fromEntries([...anchors.fuses, ...anchors.keys, ...anchors.notes, ...anchors.batteries, ...anchors.hides].map(a => [a.id, a]));

// The scans are cleaner and brighter than 32 years of monsoon allow: pull each one down to the room.
export const TONE = { ph_chair: [0.60, 0.58, 0.52], ph_bench: [0.60, 0.50, 0.48], ph_table: [0.56, 0.52, 0.48], ph_stool: [0.72, 0.68, 0.58], ph_cart: [0.68, 0.72, 0.66], ph_dresser: [0.7, 0.66, 0.62], ph_clock: [0.78, 0.72, 0.66], ph_desk: [0.66, 0.68, 0.62], ph_schooldesk: [0.66, 0.58, 0.5], ph_rocker: [0.75, 0.68, 0.62], ph_suitcase: [0.8, 0.74, 0.66], ph_tub: [0.68, 0.62, 0.56], ph_crate: [0.7, 0.64, 0.58], ph_ladder: [0.62, 0.56, 0.5], ph_carton: [0.72, 0.64, 0.52], ph_cabinet: [0.86, 0.82, 0.72], ph_nightstand: [0.85, 0.8, 0.74], ph_barrel: [0.85, 0.85, 0.8], ph_stool2: [0.8, 0.74, 0.66], ph_tea: [0.75, 0.72, 0.64], ph_oillamp: [0.75, 0.70, 0.62], ph_armchair: [0.85, 0.80, 0.70], wheelchair: [0.74, 0.72, 0.66], ph_compressor: [0.8, 0.76, 0.7] };

/** Collects the furniture of one cell (a room, or a third of a long corridor). */
export class Cell {
  constructor(id, room, rect, models, colliders) { Object.assign(this, { id, room, rect, models, colliders }); this.big = new Bag(); this.small = new Bag(); this.r = rng('cell-' + id); this.own = []; }
  /** Put a bag down. o: {y, s, tint, rx, rz, small, sx, sy, sz} */
  put(bag, x, z, yaw = 0, o = {}) { const s = o.s ?? 1, m = trs(x, o.y ?? 0, z, yaw, o.rx ?? 0, o.rz ?? 0, o.sx ?? s, o.sy ?? s, o.sz ?? s); (o.small ? this.small : this.big).add(bag, m, { tint: o.tint ?? 1, shift: o.shift ?? [this.r() * 3, this.r() * 3] }); return m; }
  m(name, x, z, yaw = 0, o = {}) { const b = this.models[name]; if (!b) return null; const a = TONE[name], t = o.tint ?? 1, q = i => (Array.isArray(t) ? t[i] : t) * (a ? a[i] : 1); return this.put(b, x, z, yaw, { ...o, tint: [q(0), q(1), q(2)] }); }
  /** Something that will move by itself later: gets its own mesh. */
  mover(name, bag, x, z, yaw, y = 0) { if (bag) (this.movers ??= []).push({ name, bag, x, y, z, yaw }); }
  little(bag, x, y, z, yaw = 0, o = {}) { return this.put(bag, x, z, yaw, { ...o, y, small: true }); }
  /** Solid box, w along x and d along z, turned by yaw. Odd angles become a few small boxes that follow the shape. */
  col(x, z, w, d, h, yaw = 0) {
    const add = (cx, cz, ww, dd) => { const c = { minx: cx - ww / 2, maxx: cx + ww / 2, minz: cz - dd / 2, maxz: cz + dd / 2, h, prop: true }; this.colliders.push(c); this.own.push(c); return c; };
    const q = yaw / H, near = Math.abs(q - Math.round(q)); if (near < 0.03) return Math.round(q) % 2 ? add(x, z, d, w) : add(x, z, w, d);
    const n = Math.max(1, Math.ceil(Math.max(w, d) / 0.3)), long = w > d, L = Math.max(w, d), t = Math.min(w, d), c = Math.cos(yaw), s = Math.sin(yaw), e = Math.abs(L / n * (long ? c : s)) + t * Math.abs(long ? s : c), f = Math.abs(L / n * (long ? s : c)) + t * Math.abs(long ? c : s);
    let last; for (let i = 0; i < n; i++) { const o = (i + 0.5) / n * L - L / 2, lx = long ? o : 0, lz = long ? 0 : o; last = add(x + lx * c + lz * s, z - lx * s + lz * c, e * 0.86, f * 0.86); } return last;
  }
}
const lerp = (a, b, t) => a + (b - a) * t;
const memo = new Map(), once = (k, f) => { if (!memo.has(k)) memo.set(k, f()); return memo.get(k); };
const stack = (n, seed) => once('fold' + n + seed, () => M.foldedSheets(n, seed));

/** A ward bed with whatever was left on it. state: made | bare | rolled | stained | rumpled | slid | lump */
function bed(c, x, z, yaw, state, { n = 0, chart = null, s = 1, seed = 1, slippers = true, plate = true } = {}) {
  const r = c.r, g = new Bag(), top = 0.51; g.add(c.models.ph_bed ?? new Bag());
  const mat = (tint = 1) => g.add(once('mat' + seed % 4, () => M.mattress(seed % 4 + 1)), trs(state === 'made' ? 0 : r.range(-0.015, 0.02), top, state === 'made' ? 0 : r.range(-0.02, 0.03), state === 'made' ? 0 : r.range(-0.025, 0.025)), { tint });
  if (state === 'rolled') g.add(once('rolled', () => M.mattressRolled(1)), trs(0, top, -0.52, r.range(-0.05, 0.05)));
  else if (state === 'halfoff') { g.add(once('mat' + seed % 4, () => M.mattress(seed % 4 + 1)), trs(0.30, top - 0.055, 0.05, 0.10, 0, -0.20)); }
  else if (state !== 'bare') mat(state === 'made' ? 0.9 : 1);
  if (state === 'made') {
    g.add(M.drape('made', 'x:clean'), trs(0, top + 0.122, 0)); g.add(M.pillow(3, { mat: 'x:clean', dent: 0.05, h: 0.12 }), trs(0, top + 0.118, -0.70));
    const f = new Bag(); f.mat('x:clean').grid(20, 8, (u, v) => { const a = u * 2 - 1, d = Math.max(0, Math.abs(a) - 0.93) / 0.07, q = v * PI; return [a * 0.452, 0.026 - d * d * 0.08 + 0.006 * Math.sin(q) + 0.002 * Math.sin(a * 17 + v * 5), -0.42 + v * 0.24]; }, { U: 0.9, V: 0.24, flip: true }); f.grid(20, 1, (u, v) => { const a = u * 2 - 1, d = Math.max(0, Math.abs(a) - 0.93) / 0.07; return [a * 0.452, 0.026 * v - d * d * 0.08 + 0.002 * Math.sin(a * 17 + 5) * v, -0.18]; }, { U: 0.9, V: 0.03 }); g.add(f, trs(0, top + 0.122, 0));
    g.add(M.drape('blanket', 'fabric_dark', [0.95, 0.52, 0.42], 1), trs(0, top + 0.141, 0.62, 0, 0, 0, 1.03, 1, 1));
  }
  if (state === 'rumpled') g.add(once('rumple', () => M.drape('rumple')), trs(0, top + 0.122, -0.05, 0, 0, 0, seed % 2 ? 1 : -1, 1, 1), { tint: r.range(0.62, 0.92) });
  if (state === 'slid') g.add(once('slid', () => M.drape('slid')), trs(0, top + 0.122, 0, 0, 0, 0, seed % 2 ? 1 : -1, 1, 1), { tint: r.range(0.62, 0.92) });
  if (state === 'lump') g.add(M.drape('roll', 'fabric_sheet', 0.82), trs(0, top + 0.10, -0.04, 0, 0, 0, 0.92, 0.72, 0.90));
  if (['stained', 'rumpled', 'lump'].includes(state) && r.chance(0.75)) g.add(once('pil' + seed % 3, () => M.pillow(seed % 3 + 1)), trs(r.range(-0.06, 0.06), top + 0.115, -0.68, r.range(-0.25, 0.25)), { tint: [0.75, 0.68, 0.55] });
  const m = c.put(g, x, z, yaw, { s, tint: state === 'made' ? 1 : r.range(0.78, 1), shift: [0, 0] });
  if (plate && n) c.small.add(M.numberPlate(n), m.clone().multiply(trs(0, 0.97, -0.955, 0, H)));
  if (chart) c.small.add(once('ch' + chart, () => M.bedChart(chart)), m.clone().multiply(trs(r.range(-0.12, 0.12), 0.80, 1.005, 0, 0, state === 'made' ? 0 : r.range(-0.05, 0.05))));
  if (slippers) c.small.add(once('slip' + seed % 3, () => M.slippers(seed % 3)), m.clone().multiply(trs((seed % 2 ? 1 : -1) * 0.30, 0, r.range(-0.1, 0.3), (seed % 2 ? -1 : 1) * H + r.range(-0.15, 0.15))));
  c.col(x, z, 0.92 * s, 2.02 * s, 0.75 * s, yaw); return m;
}
/** Bottles along a shelf edge. */
function bottles(c, x0, x1, y, z, yaw, seed, { dens = 0.8, depth = 0.10, types = [0, 1, 2, 3], fallen = 0.06, big = false } = {}) {
  const r = rng('bot' + seed), L = Math.hypot(x1[0] - x0[0], x1[1] - x0[1]); let t = 0.05;
  while (t < L - 0.05) { const k = r.pick(types), sc = big ? 1.22 : 1, R = [0.034, 0.045, 0.026, 0.058][k] * sc; if (r.chance(dens)) { const col = r.pick([0, 0, 0, 1, 1, 2, 3, 3, 4]), lab = r.chance(0.72) ? r.int(0, 11) : -1, b = once(`b${k}${col}${lab}`, () => M.bottle(k, col, lab, { stopper: k === 3 ? 'none' : k === 1 && col > 1 ? 'glass' : 'cork', seg: 8 })), u = t / L, off = r.range(-depth, depth) * 0.5, down = r.chance(fallen); c.little(b, lerp(x0[0], x1[0], u) + Math.sin(yaw) * off, y + (down ? R : 0), lerp(x0[1], x1[1], u) + Math.cos(yaw) * off, yaw + r.range(-0.7, 0.7), { rz: down ? H : 0, tint: r.range(0.6, 1), s: sc }); } t += R * 2 + r.range(0.004, 0.05); }
}
const LT = { grey: [0.50, 0.55, 0.47], cream: [0.78, 0.74, 0.60], green: [0.30, 0.42, 0.33], dark: [0.26, 0.27, 0.25] }, lockerTint = t => LT[Object.keys(LT).find(k => T[k] === t)] ?? t;
const locker = (c, id, tint) => { tint = lockerTint(tint); const a = A[id]; c.put(once('lb' + tint, () => M.lockerBody(tint)), a.pos[0], a.pos[2], a.yaw + PI); const s = Math.abs(Math.sin(a.yaw)) > 0.5; c.col(a.pos[0], a.pos[2], M.LOCKER.w, M.LOCKER.d, M.LOCKER.h, a.yaw).hide = id; void s; c.lockers = [...(c.lockers ?? []), { a, tint }]; };
const filled = (c, w, d, h, n, x, z, yaw, seed, { tint = T.green, full = 0.9, files = true, skip = [] } = {}) => { const sh = once('sh' + [w, d, h, n, tint], () => M.steelShelf(w, d, h, n, tint)); c.put(sh, x, z, yaw); const r = rng('fill' + seed), ys = sh.levels, gap = ys[1] - ys[0]; ys.forEach((y, i) => { if (skip.includes(i) || (i === ys.length - 1 && r.chance(0.5))) return; const g = new Bag(), hh = i === ys.length - 1 ? 0.24 : Math.min(0.27, gap - 0.06); if (files && r.chance(0.82)) g.add(M.fileRow(w - 0.05, seed + '-' + i, { h: hh, d: d * 0.78, full: full * r.range(0.7, 1) }), trs(-w / 2 + 0.03, y, 0)); else { let x0 = -w / 2 + 0.16; while (x0 < w / 2 - 0.14) { if (r.chance(0.8)) g.add(once('bun' + r.int(0, 3), () => M.bundle(r.int(0, 3))), trs(x0, y, 0, r.range(-0.1, 0.1))); x0 += r.range(0.25, 0.32); } } c.put(g, x, z, yaw, { shift: [0, 0] }); }); c.col(x, z, w, d, h, yaw); };

/* ================= rooms ================= */
export const furnish = {
  lobby(c) {
    const r = c.r, reg = A.register.pos;
    // counter: the register lies on it, patients' side faces the front door and the hall
    c.put(M.receptionCounter(3.2, 0.66, A.register.surface), 19.2, 26.35, E); c.col(19.2, 26.35, 3.26, 0.72, 1.06, E);
    c.little(M.deskBell(), 19.30, 1.06, 26.95); c.little(M.inkStand(), 19.34, 1.06, 25.86, E + 0.2); c.m('ph_lantern', 19.12, 25.32, 0.5, { y: 1.06, s: 1.15, small: true, tint: 0.8 }); c.little(M.bookPile(3, 4), 19.12, 1.06, 27.55, 0.4); c.little(M.sheetOf('form1', 0.21, 0.29, 0.01), 19.28, 1.061, 27.18, 1.2); void reg;
    c.little(M.paperDrift(21, 9, 0.6, 0.9), 18.4, 0, 27.3); c.m('ph_stool', 18.35, 27.0, 0.6); c.col(18.35, 27.0, 0.42, 0.42, 0.58);
    c.little(M.keyRack(), 17.115, 1.35, 28.15, E); c.put(M.pigeonholes(1.1, 0.8), 17.11, 24.35, E, { y: 0.98 }); c.put(M.simpleTable(1.2, 0.42, 0.96, { mat: 'wood_dark', tint: [0.95, 0.8, 0.66], shelf: true }), 17.36, 24.35, E); c.col(17.36, 24.35, 1.2, 0.46, 0.96, E); c.little(M.bookPile(4, 9), 17.40, 0.175, 24.2, 0.2); c.little(M.bookPile(3, 2), 17.36, 0.96, 23.95, 1.2);
    // the clock stopped at nine
    c.m('ph_clock', 24.75, 23.36, S); c.col(24.75, 23.33, 0.66, 0.44, 2.19); { const f = new Bag(); f.mat('a:paper'); M.disc(f, 'clock', 0.155); f.mat('x:ink').box(0.007, 0.10, 0.001, 0, -0.012, 0.004, { bevel: 0 }); f.at(0, 0, 0.004, 0, 0, H).box(0.010, 0.075, 0.001, 0, -0.012, 0, { bevel: 0 }).end(); c.little(f, 24.75, 1.735, 23.36 + 0.145, 0); }
    c.put(M.pedestal(1.02), 26.55, 23.45, S); c.m('ph_bust', 26.55, 23.45, -0.55, { y: 1.02, s: 1.05, tint: [0.80, 0.78, 0.72] }); c.col(26.55, 23.45, 0.40, 0.40, 1.5);
    // benches along the east wall, one shoved out of line
    c.m('ph_bench', 26.55, 25.1, W, { s: 1.08 }); c.col(26.55, 25.1, 1.26, 0.52, 0.9, W); c.m('ph_bench', 26.42, 27.0, W - 0.16, { s: 1.08 }); c.col(26.42, 27.0, 1.26, 0.52, 0.9, W);
    c.m('ph_suitcase', 25.75, 25.35, W + 0.3); c.col(25.75, 25.35, 0.28, 0.68, 0.5); c.m('ph_suitcase', 26.50, 27.25, W, { y: 0.60, s: 0.8, rx: -H, tint: [0.75, 0.55, 0.42] });
    c.put(once('heap2', () => M.drape('heap2', 'fabric_dark', [0.8, 0.95, 0.85])), 26.45, 26.7, 1, { y: 0.50, s: 0.36, small: true });
    // luggage dropped by the front door in 1962
    c.m('ph_crate', 24.35, 30.35, 0.12); c.col(24.35, 30.35, 0.88, 0.44, 0.35, 0.12); c.m('ph_suitcase', 24.5, 30.36, 0.25, { y: 0.35, tint: [0.62, 0.42, 0.30] }); c.m('ph_suitcase', 23.72, 30.15, 1.25, { rz: 0, tint: [1, 0.92, 0.8] }); c.col(23.72, 30.15, 0.32, 0.66, 0.56); c.put(M.luggageRoll(), 25.05, 29.55, 0.5); c.col(25.05, 29.55, 0.82, 0.32, 0.3, 0.5);
    c.m('ph_crutches', 26.80, 28.35, W, { rx: -0.13 }); c.little(M.slippers(2), 24.3, 0, 29.3, 2.3); c.little(M.sheetOf('news', 0.4, 0.55, 0.02), 23.6, 0.002, 29.2, 0.7);
    // an armchair under a dust sheet, facing whoever comes in
    c.put(M.drape('dust', 'fabric_sheet', 0.86), 18.35, 30.05, 2.5, { s: 0.92 }); c.col(18.3, 30.1, 0.9, 0.9, 1.0);
    c.put(M.runner(1.7, 5.6, 1, [2.6, 0.75, 0.55]), 22.02, 27.7, 0.015);
    c.little(M.pictureFrame('group', 0.62, 0.41), 26.895, 1.82, 26.1, W); c.little(M.pictureFrame('portrait', 0.50, 0.63, { bar: 0.05 }), 17.115, 2.15, 27.15, E); c.little(M.garland(0.52), 17.13, 2.46, 27.15, E); 
    c.little(M.paperDrift(3, 26, 1.7, 1.2), 21.1, 0, 24.6, 0.4); void r;
  },

  reception(c) {
    const p = A.switchlog.pos; // desk with its user's side to the window
    c.m('ph_desk', 13.95, 27.72, S, { sy: 0.77 / 0.788, tint: [0.78, 0.82, 0.76] }); c.col(13.95, 27.72, 2.0, 0.94, 0.77);
    c.put(M.phone(true), 13.15, p[2], N + 0.25, { y: 0.77, small: false }); c.m('ph_oillamp', 14.55, 27.42, 0, { y: 0.77, s: 0.72, tint: 0.7, small: true }); c.little(M.bookPile(4, 21), 14.72, 0.77, 27.95, 0.3); c.little(M.mug(0.8), 14.12, 0.77, 27.95, 2.1); c.little(M.paperDrift(22, 7, 0.28, 0.2), 14.1, 0.771, 27.55); c.little(M.inkStand(), 13.75, 0.77, 28.02, N);
    c.m('ph_chair', 13.55, 28.45, 2.6, { s: 0.80 }); c.col(13.55, 28.45, 0.45, 0.45, 0.95);
    c.put(M.switchboardPBX(), 16.50, 28.05, W); c.col(16.52, 28.05, 0.74, 0.70, 1.4, W); c.m('ph_stool2', 15.62, 27.85, 0.4); c.col(15.62, 27.85, 0.4, 0.4, 0.46);
    // battery table by the hall wall
    const b = A.bat1.pos; c.m('ph_table', 16.36, b[2], E, { sx: 0.58, sy: 0.77 / 0.549, sz: 1.28 }); c.col(16.36, b[2], 1.06, 0.86, 0.77, E); c.little(M.bookPile(3, 5), 16.58, 0.77, 23.72, 0.3); c.little(M.kidneyDish(), 16.55, 0.77, 24.32, 1); c.m('ph_carton', 16.40, 23.95, 0.2, { y: 0.02, small: true });
    // records behind the desk: shelves, cabinets, one drawer still open
    c.m('ph_bookshelf', 11.42, 24.02, E, { sx: 0.95 }); c.col(11.42, 24.02, 1.32, 0.58, 2.06, E); for (const [i, y] of [0.10, 0.375, 0.655, 0.95, 1.265, 1.65].entries()) { const g = i % 3 === 2 ? M.books(12, 'r' + i, { h: 0.21 }) : M.fileRow(1.05, 'rc' + i, { h: 0.24, d: 0.34 }); c.little(g, 11.44, y, 24.02 + 0.56, E, { shift: [0, 0] }); }
    c.put(M.fileCabinet(0.46, 0.62, 1.32, 4, T.grey, 2), 11.44, 27.0, E); c.put(M.fileCabinet(0.46, 0.62, 1.32, 4, T.grey), 11.44, 27.48, E); c.col(11.50, 27.24, 0.96, 0.72, 1.32, E); c.m('ph_carton', 11.45, 27.45, 1.4, { y: 1.32, small: true }); c.m('ph_mantel', 11.42, 27.0, E, { y: 1.32, small: true });
    c.m('ph_carton', 11.5, 28.45, 0.3); c.m('ph_carton', 11.52, 28.42, 1.2, { y: 0.335, tint: 0.8 }); c.col(11.5, 28.45, 0.5, 0.6, 0.68);
    c.little(M.paperDrift(5, 34, 0.9, 0.7), 12.25, 0, 26.95); c.little(M.paperDrift(6, 12, 0.7, 0.5), 15.0, 0, 26.6);
    c.little(M.wallClock(), 14.5, 2.2, 23.115, S); c.little(M.pictureFrame('group', 0.5, 0.33), 11.115, 1.75, 28.3, E, { rz: 0.06 }); locker(c, 'hideRecep', T.grey);
    c.m('ph_chair', 15.35, 24.6, 2.0, { s: 0.80, y: 0.21, rx: H - 0.02 }); c.col(15.35, 24.55, 0.5, 0.8, 0.45);
  },

  pharmacy(c) {
    const f = A.fuse_pharmacy.pos, h = A.fuse_pharmacy.surface; // dispensing counter across the back
    c.put(M.receptionCounter(3.3, 0.66, h), 31.2, f[2] - 0.2, N); c.col(31.2, f[2] - 0.2, 3.36, 0.72, h);
    c.put(M.scales(), 30.6, f[2] - 0.2, N + 0.2, { y: h, small: true }); c.little(M.mortar(), 31.35, h, 27.72, 0.4); c.m('ph_chem', 32.35, 27.45, N, { y: h, s: 0.7, small: true }); c.little(M.kidneyDish(), 30.15, h, 27.38, 0.5); c.little(M.bookPile(2, 12), 29.95, h, 27.68, 0.2); bottles(c, [30.85, 27.8], [31.3, 27.8], h, 0, N, 'cnt', { dens: 0.6 }); c.little(M.sheetOf('ledger', 0.21, 0.29, 0.01), 31.62, h, 27.62, 0.3);
    // bottle shelves on the back wall and the west wall
    const shelf = (x, z, yaw, w, seed) => { const sh = once('dsh' + w, () => M.dispenserShelf(w)); c.put(sh, x, z, yaw); c.col(x, z, w, 0.36, 2.2, yaw); const dx = Math.cos(yaw), dz = -Math.sin(yaw); sh.levels.forEach((y, i) => { if (i === 0) return; const a = w / 2 - 0.05; bottles(c, [x - dx * a, z - dz * a], [x + dx * a, z + dz * a], y, 0, yaw, seed + i, { dens: i > 5 ? 0.55 : 0.86, types: i < 3 ? [1, 3, 1] : i > 4 ? [0, 2, 2] : [0, 1, 0, 2], big: true }); }); };
    shelf(28.72, 28.70, N, 1.5, 'p1'); shelf(30.36, 28.70, N, 1.5, 'p2'); shelf(32.0, 28.70, N, 1.5, 'p3'); shelf(27.30, 25.05, E, 1.5, 'p4');
    c.m('ph_cabinet', 27.44, 26.65, E); c.col(27.44, 26.65, 1.2, 0.62, 1.18, E); c.m('ph_microscope', 27.42, 26.85, E + 0.3, { y: 1.18, small: true }); c.m('ph_medbox', 27.44, 26.38, E + 0.1, { y: 1.18, small: true, tint: [0.7, 0.75, 0.7] });
    c.m('ph_rack', 32.55, 23.75, W); c.col(32.55, 23.75, 0.92, 0.6, 1.9, W); for (const [y, n] of [[0.24, 2], [0.66, 2], [1.16, 1], [1.66, 1]]) for (let i = 0; i < n; i++) c.m('ph_carton', 32.55, 23.55 + i * 0.42, W + c.r.range(-0.2, 0.2), { y: y + 0.015, s: 0.85, small: true, tint: c.r.range(0.6, 0.95) });
    c.m('ph_stool', 30.9, 26.4, 0.4); c.col(30.9, 26.4, 0.4, 0.4, 0.58); c.m('ph_crate', 32.5, 25.2, W); c.col(32.5, 25.2, 0.86, 0.42, 0.35, W); bottles(c, [32.4, 24.95], [32.4, 25.5], 0.35, 0, W, 'cr', { dens: 0.7 });
    // one shelf let go: glass on the floor below it
    c.little(M.shards(3, 60, 0.55), 28.25, 0, 25.35); for (const [x, z, a] of [[28.1, 24.9, 0.4], [28.45, 25.5, 2.1], [28.0, 25.8, 4]]) c.little(once('b10-1', () => M.bottle(1, 0, 2)), x, 0.045, z, a, { rz: H }); c.little(M.paperDrift(8, 10, 0.7, 0.5), 29.2, 0, 26.3);
    c.little(M.wallClock(), 32.885, 2.25, 26.4, W);
  },

  wardA(c) {
    const b13 = [1.3, 13.4]; const wx = 1.3, ex = 6.72;
    const west = [[7.0, 'rolled', 9, 'chart1'], [8.6, 'stained', 10], [10.2, 'slid', 11, 'chart3'], [11.8, 'bare', 12], [15.0, 'rumpled', 14, 'chart2'], [16.6, 'rolled', 15], [18.05, 'halfoff', 16]];
    west.forEach(([z, st, n, ch], i) => bed(c, wx, z, E + c.r.range(-0.02, 0.02), st, { n, chart: ch, seed: i + 1 }));
    bed(c, b13[0], b13[1], E, 'made', { n: 13, chart: 'chart13', seed: 4 });
    const east = [[7.05, 'stained', 1, 'chart2'], [11.55, 'rolled', 2], [13.1, 'rumpled', 3, 'chart1'], [16.25, 'lump', 4, 'chart2'], [19.3, 'bare', 5]];
    east.forEach(([z, st, n, ch], i) => bed(c, ex, z, W + c.r.range(-0.03, 0.03), st, { n, chart: ch, seed: i + 8 }));
    bed(c, 4.35, 7.15, 0.62, 'stained', { n: 7, seed: 21, slippers: false });                       // dragged out of line in the hurry, then left
    // bedside lockers
    const f = A.fuse_wardA; const ns = (x, z, yaw, o = {}) => { c.m('ph_nightstand', x, z, yaw, { sy: o.sy ?? 0.97, tint: o.tint ?? c.r.range(0.8, 1), ...o }); c.col(x, z, 0.5, 0.5, 0.6); };
    ns(f.pos[0] - 0.12, f.pos[2] + 0.06, E, { sy: f.surface / 0.6155 }); ns(0.42, 7.8, E); ns(0.42, 11.0, E); ns(0.42, 14.22, E, { tint: 1 }); ns(0.42, 17.32, E); ns(7.6, 12.32, W);
    c.little(M.mug(0.9), 0.38, 0.60, 7.72, 1); c.little(M.kidneyDish(), 0.45, 0.60, 11.02, 0.4); c.little(M.basin(0.13), 0.44, 0.60, 17.32); c.little(M.mug(1), 0.45, 0.597, 14.12, 2.5); c.m('ph_lantern', 0.36, 14.34, 1, { y: 0.597, small: true, tint: 0.6 }); c.little(M.mug(0.8), 0.50, 0.60, 19.08, 0.5); bottles(c, [7.5, 12.2], [7.5, 12.45], 0.6, 0, W, 'w1');
    // ward sister's table in the aisle
    c.m('ph_table', 4.0, 16.6, E + 0.04, { sx: 0.86, sy: 0.76 / 0.549, sz: 1.1 }); c.col(4.0, 16.6, 0.74, 1.56, 0.76); c.m('ph_oillamp', 3.95, 17.05, 0, { y: 0.76, s: 0.72, tint: 0.75, small: true }); c.little(M.openBook('ledger', 0.42, 0.30, { thick: 0.02 }), 4.02, 0.76, 16.45, E); c.little(M.bundle(2), 3.92, 0.76, 16.0, 0.3); c.little(M.kidneyDish(), 4.2, 0.76, 16.85, 1.1); c.m('ph_chair', 4.72, 16.95, 1.95, { s: 0.80 }); c.col(4.72, 16.95, 0.46, 0.46, 0.9);
    // drips, screens, a wheelchair's worth of small griefs
    for (const [x, z, l] of [[2.25, 10.75, 0], [0.42, 15.8, 0.05], [5.95, 12.33, 0], [2.42, 18.42, 0]]) { c.put(once('iv' + (l ? 1 : 0), () => M.ivStand({ bottle: !l, lean: l })), x, z, c.r() * 6); c.col(x, z, 0.2, 0.2, 1.8); }
    { const s = M.screenFrame(), at = trs(5.15, 0, 15.38, 0.22); c.put(s, 5.15, 15.38, 0.22); s.panels.forEach((p, i) => { const d = once('curt', () => M.drape('curtain', 'fabric_sheet', [0.62, 0.72, 0.62])); if (i === 1) { const g = new Bag(); g.add(d); c.mover('curtain', g, 5.15, 15.38, 0.22, 1.60); } else c.big.add(d, at.clone().multiply(p)); }); c.col(5.15, 15.38, 2.0, 0.10, 1.62, 0.22); }
    c.m('ph_crutches', 7.76, 8.35 - 0.05, W, { rx: -0.12 }); c.little(M.basin(0.15, 0.8), 2.0, 0, 8.0, 0); c.little(M.bucket(0.9), 5.6, 0, 19.55, 1); c.little(M.basin(0.14), 5.95, 0.0, 12.0);
    c.put(once('heap1', () => M.drape('heap1')), 3.0, 9.4, 1.0, { s: 0.9, tint: 0.75 }); c.put(once('heap2b', () => M.drape('heap2')), 5.35, 9.0, 2.2, { s: 0.8, tint: 0.6 });
    c.little(M.paperDrift(9, 16, 1.0, 1.4), 4.1, 0, 10.6); c.little(M.wallClock(), 4.6, 2.5, 6.115, S); locker(c, 'hideWardA', T.grey);
    { const st = new Bag(); st.add(M.strap(0.98, 0.665, 0), trs(0, 0, 0.25)); st.add(M.strap(0.98, 0.665, 0), trs(0, 0, -0.35)); c.put(st, wx, 8.6, E, { small: true }); }
  },

  washroom(c) {
    const b = A.bat6; for (const [i, x] of [0.75, 1.65, 2.55, 5.25, 6.15].entries()) { c.put(once('wb' + i % 2, () => M.washBasin(i)), x, 20.10, S, { rz: i === 2 ? 0.05 : 0 }); c.col(x, 20.35, 0.56, 0.5, 0.82); if (i !== 3) c.put(once('mir' + (i === 1 || i === 4 ? 1 : 0), () => M.mirror(i === 1 || i === 4)), x, 20.105, S, { y: 1.52, small: true, rz: i === 4 ? 0.09 : 0 }); }
    // three stalls on the south wall
    const x0 = 2.15, w = 0.98, d = 1.42; for (let i = 0; i <= 3; i++) { c.put(once('sw', () => M.stallWall(d)), x0 + i * w, 25.9, N); c.col(x0 + i * w, 25.9 - d / 2, 0.05, d, 1.95); }
    for (let i = 0; i < 3; i++) { const x = x0 + (i + 0.5) * w; c.put(once('wc', () => M.wc()), x, 25.9, N); c.col(x, 25.62, 0.42, 0.56, 0.42); const a = [0.95, 0.12, 1.75][i], hx = x0 + i * w + 0.03, dz = 25.9 - d; c.put(once('sdoor', () => M.stallDoor(w - 0.10)), hx, dz, a, i === 2 ? { rz: 0.055, y: -0.03 } : {}); c.col(hx + Math.cos(a) * 0.42, dz - Math.sin(a) * 0.42, Math.max(0.05, Math.cos(a) * 0.84), Math.max(0.05, Math.sin(a) * 0.84), 1.85); }
    c.big.mat('metal_steel', 0.6).box(w * 3, 0.03, 0.045, x0 + w * 1.5, 1.96, 25.9 - d);
    c.put(M.bathtub(), 0.52, 22.95, S); c.col(0.52, 22.95, 0.76, 1.68, 0.58); c.put(M.duckboard(0.5, 1.2), 1.28, 22.9, 0.06); c.put(M.towelRail(), 0.105, 24.05, E, { y: 1.25, small: true });
    // cleaner's shelf in the corner
    c.put(M.simpleTable(1.5, 0.82, b.surface, { tint: T.cream, shelf: true }), 0.92, 25.46, N); c.col(0.92, 25.46, 1.5, 0.86, b.surface); c.little(M.bucket(1), 1.45, 0.18, 25.55); c.little(stack(3, 'w'), 0.45, b.surface, 25.62, 0.1, { tint: 0.7 }); c.little(M.mug(0.8), 1.38, b.surface, 25.45, 1); bottles(c, [0.95, 25.7], [1.55, 25.7], b.surface, 0, N, 'wr', { types: [1, 3], dens: 0.5 }); c.little(M.basin(0.16), 0.4, 0.18, 25.55);
    c.put(M.mop(), 5.62, 25.72, 0.4, { rx: 0.10 }); c.put(M.bucket(0.8), 5.55, 25.35, 0.3); c.col(5.55, 25.5, 0.3, 0.6, 0.3); c.little(M.basin(0.15), 3.1, 0, 23.9, 0); c.put(once('heap2b', () => M.drape('heap2')), 2.0, 21.6, 0.4, { s: 0.7, tint: 0.55 }); locker(c, 'hideWash', T.cream);
  },

  childrens(c) {
    const f = A.fuse_childrens, dr = A.drawing; const cot = (x, z, yaw, seed, stuff = true) => { c.put(once('cage' + seed, () => M.cageCot(seed % 2 ? T.cream : [0.70, 0.84, 0.92], seed)), x, z, yaw, { tint: c.r.range(0.8, 1) }); c.col(x, z, 0.68, 1.26, 1.05, yaw); if (stuff) { const g = new Bag(); g.add(once('mat' + seed % 4, () => M.mattress(seed % 4 + 1)), trs(0, 0.42, 0, 0, 0, 0, 0.66, 0.8, 0.61)); if (seed % 2) g.add(once('rumple', () => M.drape('rumple')), trs(0, 0.52, 0, 0, 0, 0, 0.58, 0.42, 0.55), { tint: 0.8 }); g.add(once('pil1', () => M.pillow(1)), trs(0.02, 0.52, -0.42, 0.2, 0, 0, 0.62), { tint: [0.8, 0.74, 0.62] }); c.put(g, x, z, yaw, { shift: [0, 0] }); } };
    cot(37.35, 6.78, S, 1); cot(38.45, 6.78, S, 2); cot(39.55, 6.78, S, 3); cot(40.65, 6.78, S, 4);
    c.put(M.toyChest(), f.pos[0] + 0.05, f.pos[2] - 0.13, 0.1); c.col(f.pos[0] + 0.05, f.pos[2] - 0.13, 1.0, 0.58, 0.5);
    for (const [z, st, i] of [[8.35, 'rumpled', 1], [10.75, 'stained', 2], [14.05, 'rolled', 3], [15.25, 'slid', 4]]) bed(c, 43.0, z, W, st, { s: 0.70, seed: i + 30, slippers: i < 3, plate: false, chart: i === 2 ? 'chart2' : null });
    for (const [x, sd] of [[38.6, 5], [39.75, 6], [40.9, 7]]) cot(x, 15.22, N, sd, sd !== 6);
    // drawing desk, crayons, small chair
    const sy = dr.surface / 0.883; c.m('ph_schooldesk', dr.pos[0], dr.pos[2], E, { sx: 0.92, sy, sz: 0.9, tint: 0.85 }); c.col(dr.pos[0], dr.pos[2], 0.66, 0.5, 0.54, E); c.m('ph_chair', dr.pos[0] + 0.58, dr.pos[2] + 0.12, W - 0.35, { s: 0.52 }); c.col(dr.pos[0] + 0.58, dr.pos[2] + 0.12, 0.34, 0.34, 0.6);
    for (const [i, t] of [[0.62, 0.1, 0.08], [0.1, 0.1, 0.12], [0.75, 0.5, 0.06], [0.45, 0.48, 0.52]].entries()) { const k = new Bag(); k.mat('x:rubberpaint', t).at(0, 0.005, 0, 0, 0, H).cyl(0.0045, 0.06 - i * 0.008, 0, 0, 0, 6).end(); c.little(k, dr.pos[0] + 0.12 + 0.02 * i, dr.surface, dr.pos[2] - 0.20 + i * 0.03, i * 1.3); }
    // the same lady, again and again
    for (const [cell, z, y, w, a] of [['kid1', 10.75, 1.02, 0.17, 0.05], ['kid3', 11.05, 1.28, 0.17, -0.07], ['kid1', 13.0, 1.12, 0.17, 0.09], ['kid2', 10.9, 0.78, 0.22, -0.03], ['kid3', 12.95, 0.80, 0.17, 0.03]]) c.little(M.pinned(cell, w), 36.106, y, z, E, { rz: a });
    c.mover('rocker', c.models.ph_rocker, 41.35, 12.95, W + 0.1); for (const [x, z, a] of [[40.35, 12.10, 0.85], [39.98, 12.78, 1.35], [40.05, 13.55, 1.9], [40.62, 14.10, 2.5]]) { c.m('ph_chair', x, z, a, { s: 0.52, tint: c.r.range(0.7, 1) }); c.col(x, z, 0.32, 0.32, 0.62); } c.col(41.35, 12.95, 0.68, 0.72, 0.95);
    c.little(M.doll(), 42.62, 0.5, 6.86, 0.35); c.put(M.pullDuck(c.models.ph_elephant), 41.7, 8.25, 2.4, { small: true }); c.mover('ball', M.ball(), 38.9, 12.85, 0.4); c.little(M.ball(0.05, [0.12, 0.2, 0.35], [0.5, 0.42, 0.2]), 41.9, 0, 7.45);
    for (let i = 0; i < 7; i++) c.little(once('blk' + i % 4, () => M.toyBlock(i)), 38.9 + c.r.range(-0.3, 0.3), 0, 13.9 + c.r.range(-0.2, 0.25), c.r() * 6); c.little(M.toyBlock(0), 38.94, 0, 13.55, 0.2); c.little(M.toyBlock(2), 38.945, 0.048, 13.552, 0.5); c.little(M.toyBlock(1), 38.94, 0.096, 13.548, 0.1); c.little(M.doll(1), 39.98, 0.255, 12.80, 1.35, { s: 0.9 });
    c.m('ph_cabinet', 36.44, 7.15, E, { tint: [0.92, 0.95, 1] }); c.col(36.44, 7.15, 1.2, 0.62, 1.18, E); c.little(stack(4, 'c'), 36.42, 1.18, 7.35, E); c.little(M.basin(0.16), 36.42, 1.18, 6.85); c.little(M.blackboard(), 42.45, 1.45, 15.885, N); locker(c, 'hideChild', T.cream);
    c.put(once('heap2b', () => M.drape('heap2')), 38.3, 9.1 - 1.0, 0.5, { s: 0.75, tint: 0.8 });
  },

  xray(c) {
    const b = A.bat4; c.put(M.xrayMachine(), 42.05, 18.75, S); c.col(42.05, 18.87, 2.04, 0.66, 0.8); c.col(41.70, 18.24, 0.55, 0.45, 1.9);
    c.put(M.controlDesk(1.35, 0.78, b.surface), 43.2, 22.10, N); c.col(43.2, 22.10, 1.4, 0.80, b.surface); c.put(M.leadScreen(), 43.35, 20.85, N); c.col(43.35, 20.85, 1.0, 0.14, 2.0); c.m('ph_stool2', 42.95, 21.42, 0); c.col(42.95, 21.42, 0.38, 0.38, 0.46);
    c.put(M.lightBox(1.8, 0.62), 39.35, 22.895, N, { y: 1.52 }); for (const [i, cell] of ['chest1', 'skull2', 'chest3', 'hand'].entries()) c.little(M.film(cell, 0.35, 0.42), 39.35 + 0.66 - i * 0.44, 1.53, 22.79, N, { rz: [0.02, -0.01, 0.03, -0.05][i] }); c.put(M.simpleTable(2.0, 0.55, 0.86, { tint: T.grey, shelf: true }), 39.35, 22.60, N); c.col(39.35, 22.60, 2.0, 0.58, 0.86); for (const [i, cell] of ['skull', 'hand', 'chest2'].entries()) c.little(M.film(cell), 38.75 + i * 0.44, 0.866, 22.62, c.r.range(-0.4, 0.4), { rx: -H }); c.little(M.bundle(1), 40.12, 0.86, 22.62, 0.2); c.little(M.fileRow(1.6, 'xf', { h: 0.36, d: 0.4 }), 40.2, 0.182, 22.60, N, { shift: [0, 0] });
    c.little(M.film('chest3'), 38.1, 0.004, 21.4, 0.7, { rx: -H }); c.little(M.film('chest1'), 38.7, 0.006, 20.8, 2.2, { rx: -H }); c.little(M.film('pelvis'), 37.6, 0.005, 20.6, 1.2, { rx: -H });
    for (const [i, x] of [41.2, 41.85, 42.5].entries()) c.little(once('apr' + i % 2, () => M.apron(i % 2 ? [0.42, 0.44, 0.46] : [0.35, 0.42, 0.38])), x, 1.62, 16.115, S);
    c.m('ph_rack', 43.55, 16.75, W); c.col(43.55, 16.75, 0.92, 0.6, 1.9, W); for (const y of [0.24, 0.66, 1.16]) c.little(M.fileRow(0.8, 'xr' + y, { h: 0.36, d: 0.42 }), 43.55, y + 0.012, 16.35, W, { shift: [0, 0] }); c.m('ph_carton', 43.5, 16.7, W, { y: 1.66, small: true });
    c.put(M.chestStand(), 37.4, 16.18, S); c.col(37.4, 16.35, 0.55, 0.4, 1.7); c.m('ph_chair', 38.35, 16.6, 0.5, { s: 0.80 }); c.col(38.35, 16.6, 0.45, 0.45, 0.95); c.little(M.filmLine(), 41.9, 2.05, 22.84, N); locker(c, 'hideXray', T.grey);
    c.little(M.paperDrift(31, 14, 0.8, 0.5), 41.6, 0, 21.9);
  },

  generator(c) {
    const g = anchors.generator.pos, b = A.bat8; c.mover('genset', M.genset(), g[0], g[2], S); c.col(g[0], g[2], 2.44, 1.16, 1.2);
    c.put(M.workbench(2.1, 0.80, b.surface), 9.22, 7.42, N); c.col(9.22, 7.42, 2.1, 0.86, b.surface); c.m('ph_vice', 10.05, 7.14, N, { y: b.surface + 0.0, small: true }); c.m('ph_toolbox', 9.55, 7.55, N + 0.2, { y: b.surface, small: true }); c.m('ph_wrench', 9.38, 7.1, 1.2, { y: b.surface + 0.015, rx: H, small: true }); c.m('ph_can', 8.55, 7.6, 1, { y: b.surface, small: true }); c.m('ph_can', 8.42, 7.45, 2, { y: b.surface, small: true, tint: 0.7 }); c.m('ph_can', 8.75, 7.12, 0.4, { y: b.surface + 0.062, rz: H, small: true, tint: 0.8 }); c.m('ph_jerrycan', 8.7, 7.42, 0.2, { y: 0.195, small: true, tint: [0.55, 0.6, 0.6] }); c.m('ph_crate', 9.6, 7.42, 0.1, { y: 0.2, s: 0.8, small: true }); c.little(M.toolBoard(), 9.2, 1.32, 7.885, N); c.little(M.coil(), 9.95, 0.2, 7.4);
    c.put(M.fuelTank(), 8.50, 2.35, E); c.col(8.50, 2.35, 1.2, 0.62, 1.7, E); for (const [x, z, t] of [[8.55, 3.75, 0.85], [8.62, 4.48, 0.7], [9.2, 4.2, 1]]) { c.m('ph_barrel', x, z, c.r() * 6, { tint: [t * 0.75, t * 0.7, t * 0.66] }); c.col(x, z, 0.6, 0.6, 0.93); } c.m('ph_jerrycan', 9.72, 4.55, 0.9, { tint: [0.55, 0.6, 0.6] }); c.col(9.72, 4.55, 0.3, 0.3, 0.45);
    c.m('ph_compressor', 12.95, 0.72, E, { tint: 0.82 }); c.col(12.95, 0.72, 0.6, 1.68, 1.15, E); c.put(M.meterPanel(), 14.95, 0.105, S); c.col(14.95, 0.24, 1.18, 0.3, 1.95);
    c.m('ph_ladder', 10.3, 0.62, 0.1); c.col(10.3, 0.62, 0.96, 0.5, 1.33); c.m('ph_barrel', 8.75, 0.75, 1, { tint: [0.6, 0.42, 0.34] }); c.col(8.75, 0.75, 0.6, 0.6, 0.93);
    c.m('ph_crate', 13.75, 7.55, 0.05); c.col(13.75, 7.55, 0.84, 0.42, 0.36); c.put(M.bucket(0.8), 12.9 + 0.35, 6.9 + 0.62, 0); c.little(M.paperDrift(41, 6, 0.6, 0.4), 10.9, 0, 6.2); locker(c, 'hideGen', T.grey);
    c.put(M.cableRun(), 0, 0, 0, { shift: [0, 0] });
  },

  laundry(c) {
    const b = A.bat3; for (const [i, x] of [19.3, 20.75].entries()) { c.put(once('cop', () => M.copper()), x, 0.68, S); c.col(x, 0.62, 1.0, 1.04, 0.84); if (i) c.put(M.copperLid(), x + 0.02, 0.68, 0.3, { y: 0.838 }); else c.put(M.copperLid(), x - 0.62, 0.42, 0.2, { y: 0.40, rz: 1.30 }); c.big.mat('metal_rust', 0.7).tube(fillet([[x, 0.7, 0.16], [x, 2.2, 0.16], [x, 2.5, 0.05]], 0.1, 4), 0.055, 9); }
    c.put(M.mangle(), 22.75, 1.15, S); c.col(22.75, 1.15, 1.2, 0.62, 1.3); { const s = new Bag(); s.add(M.drape('towel', 'fabric_sheet', 0.8), trs(0, 0, 0, 0, 0, 0, 1.6, 1, 1)); c.put(s, 22.7, 1.15 + 0.12, 0, { y: 0.96, small: true }); }
    // folding table: linen counted out in tens and never collected
    c.put(M.simpleTable(2.3, 1.15, b.surface, { mat: 'wood_floor', tint: [0.9, 0.85, 0.78], shelf: true, leg: 0.075 }), 23.27, 5.35, E); c.col(23.27, 5.35, 2.3, 1.18, b.surface, E); for (const [x, z, n, s] of [[23.5, 4.55, 6, 'a'], [23.5, 5.0, 4, 'b'], [23.05, 4.6, 3, 'd'], [23.55, 6.1, 7, 'e'], [23.1, 6.25, 2, 'f']]) c.put(stack(n, s), x, z, H + c.r.range(-0.08, 0.08), { y: b.surface, tint: c.r.range(0.72, 1) }); c.put(stack(5, 'g'), 23.4, 4.9, H, { y: 0.18, tint: 0.7 }); c.put(stack(4, 'h'), 23.35, 5.8, H, { y: 0.18, tint: 0.7 }); c.little(M.sheetOf('ledger', 0.21, 0.29, 0.012), 22.95, b.surface, 5.05, 1.2);
    // lines of sheets
    const line = (x, z, l, yaw, items) => { c.put(once('line' + l, () => M.washLine(l)), x, z, yaw); for (const [o, n, t, flip] of items) { const dx = Math.cos(yaw) * o, dz = -Math.sin(yaw) * o; c.put(once('hang' + n, () => M.drape('hang' + n)), x + dx, z + dz, yaw, { y: 2.0 - Math.cos(o / l * PI) * 0.04, sx: flip ? -1 : 1, tint: t }); const w = n === 1 ? 1.32 : 1.02; c.col(x + dx, z + dz, w, 0.10, 1.95, yaw); } };
    line(18.85, 2.72, 4.0, 0.0, [[-0.95, 1, 0.92], [0.62, 2, 0.8, 1]]); line(21.35, 4.55, 7.6, H, [[0.62, 1, 0.95, 1]]);
    // baskets, tubs, washboards
    for (const [x, z, s, t] of [[17.35, 7.35, 1, 0.8], [18.1, 7.4, 0.9, 1], [23.45, 3.62, 1.0, 0.9]]) { c.put(once('wick', () => M.wicker()), x, z, c.r() * 3, { s }); c.put(once('heap1', () => M.drape('heap1')), x, z, c.r() * 6, { y: 0.30 * s, s: 0.52 * s, tint: t * 0.8 }); c.col(x, z, 0.66 * s, 0.66 * s, 0.5); }
    c.m('ph_tub', 16.55, 5.9, 0.4); c.col(16.55, 5.9, 0.6, 0.6, 0.36); c.put(M.washboard(), 16.5, 5.75, 0.6, { y: 0.03, rx: -0.42 }); c.m('ph_tub', 21.95, 7.4, 1); c.col(21.95, 7.4, 0.6, 0.6, 0.36); c.m('ph_jug', 17.0, 6.45, 0, { small: true, s: 1.1 }); c.little(M.bucket(0.8), 18.62, 0, 1.35, 0); c.put(once('heap2b', () => M.drape('heap2')), 18.9, 5.6, 0.7, { tint: 0.7 });
    // uniforms on pegs, still in the shape of the people
    c.put(M.uniforms(), 23.885, 2.0, W, { y: 0 }); locker(c, 'hideLaundry', T.green);
  },

  office(c) {
    const k = A.dispensary_key; c.put(M.pedestalDesk(1.75, 0.95, k.surface), 26.2, k.pos[2] - 0.08, S); c.col(26.2, k.pos[2] - 0.08, 1.78, 0.98, k.surface);
    c.m('ph_armchair', 26.25, 1.28, 0.22, { tint: [0.62, 0.70, 0.60], s: 0.95 }); c.col(26.25, 1.28, 0.8, 0.74, 1.0); c.m('ph_oillamp', 25.62, 2.22, 0, { y: k.surface, s: 0.78, tint: 0.8, small: true }); c.m('ph_specs', 26.18, 2.60, 0.4, { y: k.surface + 0.021, small: true }); c.little(M.inkStand(), 26.35, k.surface, 2.12, N); c.little(M.bookPile(3, 31), 26.86, k.surface, 2.15, 0.3); c.little(M.gauzeRoll(), 26.30, k.surface, 2.72, 0.7); c.little(M.bellRing(), 26.82, k.surface, 2.62);
    c.m('ph_dresser', 24.46, 3.62, E, { sx: 0.78, sy: 0.96 }); c.col(24.46, 3.62, 1.6, 0.66, 2.15, E); c.m('ph_tea', 24.55, 3.75, E, { y: 0.885 * 0.96, s: 0.9, small: true }); c.m('ph_mantel', 24.42, 3.2, E, { y: 0.885 * 0.96, small: true });
    // her own bed, stripped; the washstand where the bandages were done
    bed(c, 28.35, 1.35, S, 'bare', { slippers: true, plate: false, seed: 5 }); c.put(M.washStand(), 24.42, 6.55, E); c.col(24.42, 6.55, 0.62, 0.48, 0.78, E); { const m = M.gauzeStrip([[0, 0, 0], [0.1, 0.004, 0.03], [0.2, 0.004, -0.02], [0.27, -0.03, 0.0], [0.28, -0.20, 0.01], [0.285, -0.42, 0.0]]); c.little(m, 24.42, 0.86, 6.45, 0.3); } c.little(M.gauzeRoll(0.03), 24.28, 0.78, 6.78, 0.5); c.little(M.gauzeRoll(0.024, 0.06), 24.62, 0.0, 7.05, 1.2); c.put(M.mirrorBack(), 24.108, 6.55, E, { y: 1.55, small: true, rz: 0.03 }); { const p = []; for (let i = 0; i < 26; i++) p.push([i * 0.075, 0.004, Math.sin(i * 0.55) * 0.12 * Math.sin(i * 0.2)]); c.little(M.gauzeStrip(p), 24.7, 0.0, 7.0, 0.35); }
    c.put(M.pictureFrame('portrait', 0.42, 0.53, { bar: 0.045, depth: 0.03 }), 24.11, 1.7, E, { y: 1.72, small: true }); c.put(M.garland(0.44), 24.125, 1.7, E, { y: 1.98, small: true }); c.little(M.cross(), 28.89, 1.9, 1.35, W);
    c.m('ph_bookshelf', 28.60, 3.85, W, { sx: 0.92 }); c.col(28.60, 3.85, 1.28, 0.56, 2.06, W); for (const [i, y] of [0.10, 0.375, 0.655, 0.95, 1.265, 1.65].entries()) c.little(M.books(i === 5 ? 9 : 20, 'o' + i, { h: 0.23 }), 28.56, y, 3.85 - 0.55, W);
    c.put(M.runner(2.3, 2.2, 5, [1.7, 1.0, 0.85]), 26.7, 4.6, 0.03); c.m('ph_chair', 27.35, 3.95, 2.9, { s: 0.80, tint: [0.62, 0.55, 0.46] }); c.col(27.35, 3.95, 0.45, 0.45, 0.95); c.little(M.wallClock(), 28.0, 2.15, 7.885, N); locker(c, 'hideOffice', T.dark);
  },

  morgue(c) {
    const f = A.fuse_morgue, t = A.toetag, h = f.surface; const s1 = [34.74, 1.78], s2 = [30.6, 2.02], s3 = [32.66, 1.9];
    c.put(once('slab11', () => M.slab(1.12, 2.24, h)), ...s1, S); c.col(...s1, 1.16, 2.26, h); c.put(once('slab9', () => M.slab(0.92, 2.24, h)), ...s2, N); c.col(...s2, 0.96, 2.26, h); c.put(once('slab9', () => null), ...s3, S); c.col(...s3, 0.96, 2.26, h);
    c.put(M.drape('body', 'fabric_sheet', 0.92), s1[0] + 0.20, s1[1] - 0.02, S, { y: h }); c.put(M.drape('roll', 'fabric_sheet', 0.96), s2[0], s2[1] - 0.10, S, { y: h, sz: 0.93, sx: 0.96 });
    { const st = new Bag(); st.mat('paper', [0.5, 0.42, 0.3]).tube([[0.0, 0.004, -0.02], [-0.03, 0.02, -0.12], [0.02, 0.10, -0.20]], 0.0016, 4); c.little(st, t.pos[0] - 0.09, h, t.pos[2], 0.2); }
    c.put(M.stainCard('blood_dry', 0.7), s3[0], s3[1] + 0.2, 0.4, { y: h + 0.0015, small: true }); c.little(M.instruments(3), s3[0] - 0.05, h + 0.001, s3[1] - 0.55, 0.4); c.little(M.kidneyDish(), s3[0] + 0.22, h, s3[1] + 0.72, 1.9); c.put(once('heap2b', () => M.drape('heap2')), s3[0] + 0.05, s3[1] + 0.45, 0, { y: h, s: 0.42, tint: 0.6 });
    // drawer wall on the east side, one tray run out
    const dw = [35.88, 4.72]; c.mover('drawer', M.drawerLoad(), dw[0] - 0.12, dw[1] + 0.80, W, 0.08 + 0.66); c.col(35.30, dw[1] + 0.80, 0.64, 1.0, 1.4, W); c.put(M.drawerWall(3, 3, 5), dw[0], dw[1], W); c.col(dw[0] - 0.08, dw[1], 2.54, 0.20, 2.14, W);
    c.put(M.tiledSink(1.3, 0.55), 34.9, 7.88, N); c.col(34.9, 7.6, 1.32, 0.60, 0.88); c.put(M.hangScale(), 33.85, 3.45, 0.3, { y: 1.55 }); c.big.mat('metal_steel', 0.5).bar(33.85, 2.62, 3.45, 33.85, 3.0, 3.45, 0.006, 5);
    c.put(M.trolleyBed(), 29.75, 4.55, 0.02, { shift: [0.2, 0.7] }); c.col(29.75, 4.55, 0.62, 1.9, 0.85); c.put(M.drape('rumple', 'fabric_sheet', 0.75), 29.75, 4.6, 0, { y: 0.85, sx: 0.66, sz: 0.8, sy: 0.75 }); c.put(M.bucket(1), 31.55, 0.45, 0); c.put(M.bucket(0.8), 33.72, 7.5, 1.2); c.little(M.basin(0.17), 33.7, 0, 0.42);
    c.little(M.tagHooks(), 29.115, 1.5, 2.6, E); for (const [i, z] of [3.0, 3.5].entries()) c.little(once('apr' + i, () => M.apron(i ? [0.42, 0.44, 0.46] : [0.62, 0.58, 0.50])), 29.115, 1.62, z + 0.1, E);
    locker(c, 'hideMorgue', T.cream);
  },

  theatre(c) {
    const t = A.theatre, b = A.bat7; c.put(M.opTable(), 15.0, 15.1, S); c.col(15.0, 15.1, 0.62, 2.0, 0.88); c.put(M.drape('drape', 'fabric_sheet', [0.62, 0.72, 0.62]), 15.0, 15.1, S, { y: 0.865 }); for (const z of [-0.45, 0.62]) c.little(M.strap(0.62, 0.885, 0, 0.05), 15.0, z > 0 ? 0.01 : 0, 15.1 + z);
    c.m('ph_cart', t.pos[0] + 0.03, t.pos[2] + 0.02, 0.0, { sx: 0.72, sy: t.surface / 0.8968, sz: 0.80, tint: [0.78, 0.82, 0.80] }); c.col(t.pos[0] + 0.03, t.pos[2] + 0.02, 0.92, 0.6, t.surface); c.little(M.kidneyDish(), t.pos[0] + 0.28, t.surface, t.pos[2] + 0.12, 0.5); c.little(M.gauzeRoll(), t.pos[0] + 0.30, t.surface, t.pos[2] - 0.12, 0.4); c.little(stack(2, 'th'), t.pos[0], 0.21, t.pos[2], 0.1, { tint: 0.7, s: 0.8 });
    c.put(M.mayo(), 16.05, 14.55, -0.35); c.col(16.05, 14.55, 0.5, 0.4, 0.95); c.little(M.instruments(1), 16.02, 0.962, 14.55, -0.35 + H);
    c.put(M.gasMachine(), 13.75, 13.95, 0.75); c.col(13.75, 13.95, 0.62, 0.56, 1.35, 0.0); c.put(once('iv0', () => M.ivStand()), 14.1, 16.35, 1); c.col(14.1, 16.35, 0.2, 0.2, 1.8); c.m('ph_stool2', 14.35, 13.55, 0.3); c.col(14.35, 13.55, 0.36, 0.36, 0.46); c.m('ph_stool2', 16.35, 16.35, 0.8, { rx: H, y: 0.21 }); c.col(16.35, 16.2, 0.46, 0.46, 0.4);
    // battery counter in the south-west corner
    c.put(M.simpleTable(1.75, 0.92, b.surface, { mat: 'enamel_white', tint: 0.95, shelf: true }), 12.05, 19.38, N); c.col(12.05, 19.38, 1.75, 0.94, b.surface); c.little(M.basin(0.17), 11.55, b.surface, 19.4); c.little(M.kidneyDish(), 12.55, b.surface, 19.35, 0.8); c.little(stack(3, 'ti'), 12.35, 0.18, 19.4, 0.1, { tint: 0.75 }); bottles(c, [11.35, 19.55], [12.7, 19.55], b.surface, 0, N, 'thb', { dens: 0.45, types: [1, 3, 0] }); c.little(M.bucket(0.9), 11.75, 0.18, 19.35, 0);
    for (const z of [12.0, 12.75]) { c.put(once('wb0', () => M.washBasin(0)), 11.10, z, E); c.col(11.36, z, 0.56, 0.52, 0.82, E); }
    c.put(M.glassCabinet(), 13.35, 11.32, S); c.col(13.35, 11.32, 1.1, 0.42, 1.85); c.m('ph_cabinet', 17.6, 11.45, S, { tint: [0.9, 0.92, 0.88] }); c.col(17.6, 11.42, 1.2, 0.62, 1.18); c.little(stack(4, 'tx'), 17.35, 1.18, 11.4, 0.1); c.m('ph_medbox', 17.95, 11.42, 0.2, { y: 1.18, small: true, tint: [0.7, 0.75, 0.7] });
    c.put(M.bucket(1, 'enamel_white'), 15.62, 15.75, 0); c.put(M.trolleyBed(), 17.0, 19.38, H + 0.03, { shift: [0.5, 0.1] }); c.col(17.0, 19.38, 1.9, 0.62, 0.85); c.little(M.wallClock(), 15.0, 2.35, 11.115, S); c.put(once('heap2b', () => M.drape('heap2')), 16.4, 17.9, 1.2, { s: 0.7, tint: [0.45, 0.52, 0.44] }); c.little(M.paperDrift(51, 8, 0.6, 0.5), 17.3, 0, 14.2);
    locker(c, 'hideTheatre', T.cream);
  },

  records(c) {
    const f = A.casefile, b = A.bat2; for (const [i, z] of [13.75, 14.97, 16.19, 17.41, 18.63].entries()) filled(c, 1.18, 0.44, 2.35, 7, 19.34, z, E, 'rw' + i, { skip: i === 2 ? [5] : [] });
    for (const [i, z] of [11.75, 12.97, 14.19, 15.41, 16.63].entries()) filled(c, 1.18, 0.44, 2.35, 7, 24.66, z, W, 're' + i, { tint: T.grey, skip: i === 1 ? [3, 4] : [] });
    for (const [i, z] of [13.45, 14.67, 15.89].entries()) { filled(c, 1.18, 0.40, 2.05, 6, 23.05, z, W, 'rm' + i); }
    // reading table
    c.m('ph_table', f.pos[0] + 0.03, f.pos[2] + 0.05, E, { sx: 0.80, sy: f.surface / 0.549, sz: 1.25 }); c.col(f.pos[0] + 0.03, f.pos[2] + 0.05, 0.84, 1.46, f.surface); c.m('ph_lantern', 21.38, 15.92, 0.4, { y: f.surface, small: true, s: 1.1, tint: 0.7 }); c.little(M.bookPile(5, 61), 21.35, f.surface, 14.95, 0.2); c.little(M.bundle(3), 21.02, f.surface, 15.92, 0.4); c.little(M.folder('form2'), 21.0, f.surface, 14.95, 0.25); c.m('ph_chair', 20.55, 15.62, 0.9, { s: 0.80 }); c.col(20.55, 15.62, 0.46, 0.46, 0.95);
    c.put(M.fileCabinet(0.525, 0.74, b.surface, 3, T.grey, 1), 24.48, 18.375, W); c.put(M.fileCabinet(0.525, 0.74, b.surface, 3, T.grey), 24.48, 18.90, W); c.col(24.46, 18.64, 1.04, 0.80, b.surface, W); c.little(M.bookPile(3, 62), 24.6, b.surface, 18.98, 0.3); c.little(M.bundle(1), 24.62, b.surface, 18.42, 0.1);
    c.m('ph_ladder', 21.0, 12.25 + 1.2, 1.35); c.col(21.0, 13.45, 0.6, 0.9, 1.33); c.m('ph_carton', 23.05, 17.2, 0.2); c.col(23.05, 17.2, 0.42, 0.5, 0.35); c.m('ph_carton', 20.05, 19.5, 0.1); c.m('ph_carton', 20.08, 19.5, 0.3, { y: 0.335, tint: 0.8 }); c.col(20.05, 19.5, 0.46, 0.56, 0.68); c.m('ph_carton', 24.3, 19.58, 1.4); c.col(24.3, 19.58, 0.56, 0.46, 0.35);
    // floor drifts where somebody pulled whole shelves out, looking for one name
    c.little(M.paperDrift(63, 60, 1.0, 1.5), 22.3, 0, 14.3); c.little(M.paperDrift(64, 34, 0.8, 0.9), 20.35, 0, 17.4); c.little(M.paperDrift(65, 22, 0.6, 1.2), 23.8, 0, 13.4); for (const [x, z, s] of [[22.45, 13.3, 1], [22.3, 15.9, 2], [20.2, 16.7, 3], [23.95, 14.6, 1]]) c.little(M.bookPile(2, 'f' + s), x, 0, z, s * 2); c.little(M.bundle(2), 22.55, 0, 16.9, 0.7); locker(c, 'hideRecords', T.grey);
  },

  hydro(c) {
    const b = A.bat5; for (const [i, [x, z, yaw, cov]] of [[25.72, 18.55, S, 1], [27.15, 18.55, S, 1], [32.38, 13.35, S, 2]].entries()) { c.put(once('tub' + cov, () => M.hydroTub(cov)), x, z, yaw + (i === 1 ? 0.03 : 0)); c.col(x, z, 0.92, 2.0, 0.68, yaw); }
    c.put(M.needleShower(), 32.25, 11.72, 2.4); c.col(32.25, 11.72, 0.96, 0.96, 2.2); c.put(M.slatBench(1.35, 0.46, b.surface), b.pos[0] + 0.05, b.pos[2] + 0.02, S); c.col(b.pos[0] + 0.05, b.pos[2] + 0.02, 1.35, 0.46, b.surface); c.little(stack(3, 'hy'), 26.45, b.surface, 12.24, 0.1, { tint: 0.7 }); c.put(M.towelRail(), 25.105, 13.2, E, { y: 1.35, small: true }); c.little(M.slippers(1), 25.85, 0, 12.68, 0.2); c.little(M.slippers(2), 26.35, 0, 12.70, -0.1);
    c.put(M.duckboard(0.6, 1.5), 28.15, 18.7, 0.05); c.put(M.duckboard(0.6, 1.3), 31.5, 13.3, 0.04); c.put(M.bucket(0.9), 28.25, 19.55, 0); c.col(28.25, 19.55, 0.3, 0.3, 0.28); c.put(M.bucket(0.8, 'enamel_white'), 30.55, 12.75, 1); c.m('ph_stool', 30.75, 11.45, 0.5); c.col(30.75, 11.45, 0.4, 0.4, 0.58); c.little(stack(1, 'hz'), 30.75, 0.58, 11.45, 0.4, { tint: 0.75, s: 0.8 });
    c.put(M.valveBoard(), 30.6, 19.885, N, { y: 0 }); c.col(30.6, 19.80, 1.1, 0.22, 1.5); c.m('ph_crutches', 32.78, 16.6, W, { rx: -0.12 }); c.put(once('heap2b', () => M.drape('heap2')), 26.4, 17.05, 2, { s: 0.7, tint: 0.55 }); c.little(M.basin(0.15), 28.9, 0, 12.6); locker(c, 'hideHydro', T.cream);
  },

  corridorN(c, part) {
    if (part === 0) { c.put(M.trolleyBed(), 15.0, 8.47, H, { shift: [0.3, 0.3] }); c.col(15.0, 8.47, 1.9, 0.62, 0.85); c.put(M.drape('rumple', 'fabric_sheet', 0.8), 15.0, 8.47, H, { y: 0.85, sx: 0.66, sy: 0.75, sz: 0.85 }); c.little(M.fireBuckets(), 9.9, 1.05, 8.115, S); c.m('ph_bench', 13.3, 10.62, N, { s: 1.08 }); c.col(13.3, 10.62, 1.26, 0.52, 0.9); c.little(M.slippers(1), 13.1, 0, 10.2, 0.2); c.m('ph_chair', 16.4, 10.55, N + 0.5, { s: 0.8 }); c.col(16.4, 10.55, 0.46, 0.46, 0.95); c.little(M.paperDrift(71, 14, 1.4, 0.6), 11.6, 0, 9.6); }
    if (part === 1) { c.put(M.linenTrolley(), 23.4, 8.42, S); c.col(23.4, 8.42, 1.05, 0.56, 1.0); c.m('ph_nightstand', 18.5, 10.62, N); c.col(18.5, 10.62, 0.5, 0.5, 0.6); c.little(M.basin(0.16), 18.5, 0.615, 10.62); c.little(M.bucket(0.9), 19.45, 0, 10.1, 0.4); c.little(M.paperDrift(72, 10, 1.2, 0.5), 24.6, 0, 10.1); c.little(M.fireBuckets(), 17.6, 1.05, 8.115, S); c.m('ph_bench', 25.2, 10.62, N, { s: 1.08, tint: 0.8 }); c.col(25.2, 10.62, 1.26, 0.52, 0.9); }
    if (part === 2) { c.m('ph_crutches', 30.9, 8.25, S, { rx: -0.12 }); c.put(M.trolleyBed(), 28.75 + 0.6, 8.47, H - 0.02, { shift: [0.9, 0.1] }); c.col(29.35, 8.47, 1.9, 0.62, 0.85); c.put(once('iv1', () => M.ivStand({ bottle: false, lean: 0.05 })), 30.55, 8.42, 2); c.col(30.55, 8.42, 0.2, 0.2, 1.8); c.m('ph_chair', 31.2, 10.6, N - 0.3, { s: 0.8 }); c.col(31.2, 10.6, 0.46, 0.46, 0.95); c.little(M.paperDrift(73, 9, 1.0, 0.6), 33.2, 0, 10.2); }
  },
  corridorS(c, part) {
    if (part === 0) { c.m('ph_bench', 10.25, 22.62, N, { s: 1.08 }); c.col(10.25, 22.62, 1.26, 0.52, 0.9); c.little(M.fireBuckets(), 15.1, 1.05, 22.885, N); c.m('ph_cabinet', 12.3, 20.42, S, { tint: [0.85, 0.88, 0.84] }); c.col(12.3, 20.42, 1.2, 0.62, 1.18); c.little(stack(3, 'cs'), 12.55, 1.18, 20.4, 0.1); c.little(M.bucket(1), 12.95, 0, 21.0, 0); c.little(M.paperDrift(81, 12, 1.2, 0.6), 16.0, 0, 21.2); }
    if (part === 1) { c.m('ph_chair', 18.05, 20.45, 0.25, { s: 0.8 }); c.col(18.05, 20.45, 0.46, 0.46, 0.95); c.little(M.wallClock(), 19.9, 2.25, 20.115, S); c.little(M.paperDrift(82, 10, 1.1, 0.7), 20.0, 0, 21.8); c.m('ph_stool', 19.55, 22.65, 0.2); c.col(19.55, 22.65, 0.4, 0.4, 0.58); }
    if (part === 2) { c.m('ph_bench', 32.2, 22.62, N, { s: 1.08 }); c.col(32.2, 22.62, 1.26, 0.52, 0.9); c.put(M.trolleyBed(), 30.6, 20.47, H, { shift: [0.7, 0.4] }); c.col(30.6, 20.47, 1.9, 0.62, 0.85); c.little(stack(2, 'ct'), 30.1, 0.85, 20.47, H, { tint: 0.7 }); c.little(M.fireBuckets(), 27.6, 1.05, 20.115, S); c.little(M.paperDrift(83, 10, 1.2, 0.6), 27.9, 0, 22.2); }
  },
  corridorW(c) { c.m('ph_cabinet', 8.44, 13.4, E); c.col(8.44, 13.4, 1.2, 0.62, 1.18, E); c.little(stack(5, 'cw'), 8.42, 1.18, 13.2, E); c.m('ph_medbox', 8.45, 13.72, E + 0.2, { y: 1.18, small: true, tint: [0.7, 0.75, 0.7] }); c.m('ph_bench', 10.62, 12.3, W, { s: 1.08 }); c.col(10.62, 12.3, 1.26, 0.52, 0.9, W); c.put(once('iv0', () => M.ivStand()), 8.4, 15.4, 0.4); c.col(8.4, 15.4, 0.2, 0.2, 1.8); c.little(M.bucket(0.9), 9.9, 0, 16.3, 0); c.little(M.paperDrift(91, 10, 0.6, 1.2), 9.7, 0, 14.4); },
  corridorE(c) { c.m('ph_bench', 33.38, 13.1, E, { s: 1.08 }); c.col(33.38, 13.1, 1.26, 0.52, 0.9, E); c.m('ph_chair', 35.55, 12.2, W, { s: 0.8 }); c.col(35.55, 12.2, 0.46, 0.46, 0.95); c.put(M.linenTrolley(2), 33.42, 18.2, E); c.col(33.42, 18.2, 1.05, 0.56, 1.0, E); c.m('ph_suitcase', 35.6, 16.2, W + 0.2, { tint: [0.7, 0.5, 0.38] }); c.col(35.6, 16.2, 0.3, 0.68, 0.56); c.little(M.slippers(0), 35.0, 0, 16.4, 1.3); c.little(M.paperDrift(92, 8, 0.6, 1.0), 34.6, 0, 12.8); },
};

/** Long corridors are cut in three so that far parts can be left undrawn. */
export function cellList() {
  const out = []; for (const id in rooms) { const [x0, z0, x1, z1] = rooms[id].rect; if (x1 - x0 > 20) for (let i = 0; i < 3; i++) { const cut = [x0, 17, 27, x1]; out.push({ id: `${id}:${i}`, room: id, part: i, rect: [cut[i], z0, cut[i + 1], z1] }); } else out.push({ id, room: id, part: 0, rect: [x0, z0, x1, z1] }); }
  return out;
}
export { A as anchorById };

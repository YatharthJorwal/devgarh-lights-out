// THE BUILDING. Reads layout.js, builds every room once at load, then only moves doors, fans and visibility.
//
//   level.group / colliders / doors / fixtures / windows / update(dt) / setVisibleFrom(x, z) / surfaceAt(x, z)    see CONTRACT.md
//   level.leaks         [{x, z, h}] where water comes through the ceiling (drips, puddles)
//   level.builtins      footprints of fixed things: hydrotherapy tank, radiators ({minx, minz, maxx, maxz, h, room, kind})
//   level.visibleRooms  Set of room ids drawn right now
import * as THREE from 'three';
import { rooms, windows, doors as doorDefs, anchors, roomAt, computeWalls, wallColliders, WALL_T } from './layout.js';
import { rng } from './core/rng.js';
import { loadModel } from './core/assets.js';
import { Mesher, Tinted, castLow, at } from './level/mesher.js';
import { wallFaces, makeShade, T } from './level/plan.js';
import * as shell from './level/shell.js';
import * as trim from './level/trim.js';
import * as fit from './level/fittings.js';
import { wallDecal, flatDecal, ageWall, decalSheet } from './level/decals.js';
import { createDoors } from './level/doors.js';
import { buildOutside } from './level/outside.js';

const DADO = 'plaster_white|dado:1.35', NEAT = 'plaster_white|dado:1.35,peel:-0.10', GREY = [0.50, 0.50, 0.47], DARK = [0.34, 0.35, 0.33], CREAM = [0.95, 0.93, 0.88];
const tiled = (top, h = 1.65) => [{ to: h, mat: 'tile_wall' }, { mat: top }];
// walls: bands from the floor up. skirt: [material, colour]. damage: patches of lost plaster per 10 m. age: stains.
const CORR = { walls: [{ mat: DADO }], skirt: ['concrete', DARK], floor: 'tile_floor|wet:0.62', ceil: 'board', miss: 0.05, sag: 0.16, hang: 0.025, damage: 1.5, age: 1, broken: 0.7 };
const STYLE = {
  corridorN: { ...CORR }, corridorS: { ...CORR }, corridorW: { ...CORR }, corridorE: { ...CORR },
  lobby: { walls: [{ to: 0.86, mat: 'wood_dark' }, { mat: 'plaster_white|peel:-0.07' }], wainscot: 0.86, floor: 'tile_checker|wet:0.5', ceil: 'plaster', cornice: true, damage: 1.6, age: 1, broken: 0.5 },
  reception: { walls: [{ mat: NEAT }], skirt: ['wood_dark', CREAM], floor: 'tile_checker|wet:0.3', ceil: 'board', damage: 1.0, age: 0.8, broken: 0.5 },
  pharmacy: { walls: [{ mat: 'plaster_green|peel:-0.12' }], skirt: ['wood_dark', CREAM], floor: 'tile_checker|wet:0.25', ceil: 'board', miss: 0.02, damage: 0.7, age: 0.7, broken: 0.3 },
  wardA: { walls: [{ mat: 'plaster_white|dado:1.35,peel:-0.05' }], skirt: ['concrete', DARK], floor: 'tile_floor|wet:0.5', ceil: 'board', size: 1.35, miss: 0.06, damage: 1.4, age: 1, broken: 0.6 },
  washroom: { walls: tiled('plaster_white|damp:1.3'), skirt: null, floor: 'tile_checker|wet:0.9', ceil: 'board', miss: 0.10, sag: 0.25, damage: 1.5, age: 1.1, broken: 0.8 },
  childrens: { walls: [{ mat: 'plaster_green|dado:0.95' }], skirt: ['wood_dark', CREAM], floor: 'tile_checker|wet:0.4', ceil: 'board', size: 1.35, damage: 1.3, age: 0.9, broken: 0.5 },
  xray: { walls: [{ mat: 'plaster_green|dado:1.35,peel:-0.06' }], skirt: ['concrete', DARK], floor: 'concrete|wet:0.4', ceil: 'board', damage: 0.8, age: 0.8, broken: 0 },
  generator: { walls: [{ mat: 'plaster_white|peel:0.10,damp:1.3' }], skirt: ['concrete', GREY], floor: 'concrete|wet:0.7', ceil: 'board', miss: 0.10, damage: 2.6, age: 1.1, broken: 0 },
  laundry: { walls: [{ mat: 'plaster_white|dado:1.35,peel:0.07,damp:1.3' }], skirt: ['concrete', GREY], floor: 'concrete|wet:0.75', ceil: 'board', miss: 0.08, sag: 0.25, damage: 2.2, age: 1.1, broken: 0 },
  office: { walls: [{ to: 0.86, mat: 'wood_dark' }, { mat: 'plaster_green|peel:-0.14' }], wainscot: 0.86, floor: 'wood_floor|wet:0.12', ceil: 'plaster', cornice: true, damage: 0.8, age: 0.6, broken: 0 },
  morgue: { walls: tiled('plaster_white|damp:1.2'), floor: 'tile_floor|wet:0.7', ceil: 'board', miss: 0.04, damage: 0.9, age: 0.9, broken: 0.4 },
  theatre: { walls: tiled('plaster_green|peel:-0.08'), floor: 'tile_floor|wet:0.4', ceil: 'plaster', damage: 1.0, age: 0.8, broken: 0.5 },
  records: { walls: [{ mat: NEAT }], skirt: ['wood_dark', CREAM], floor: 'wood_floor|wet:0.3', ceil: 'board', miss: 0.07, sag: 0.2, damage: 1.2, age: 1, broken: 0 },
  hydro: { walls: tiled('plaster_white|damp:1.4,peel:0.05'), floor: 'tile_floor|wet:0.85', ceil: 'board', miss: 0.10, sag: 0.22, damage: 1.5, age: 1.2, broken: 0.7 },
};
const WOOD = new Set(['office', 'records']), CONCRETE = new Set(['generator', 'laundry', 'xray']);
// Boards that are certainly gone, with water under them: these make the pictures.
const HOLES = { corridorN: [[17.3, 10.0, 'gone'], [26.2, 8.8, 'hang']], corridorS: [[22.2, 20.9, 'gone'], [30.9, 22.1, 'hang']], corridorW: [[8.8, 11.9, 'gone'], [10.2, 19.4, 'gone']], corridorE: [[35.2, 19.2, 'gone'], [33.8, 11.8, 'hang']], wardA: [[2.4, 15.4, 'gone'], [6.4, 10.3, 'hang']], childrens: [[42.3, 10.6, 'gone']], hydro: [[27.6, 18.3, 'gone']], laundry: [[20.6, 2.0, 'gone']], generator: [[9.6, 1.5, 'gone']], records: [[24.0, 15.4, 'gone']], washroom: [[1.8, 24.6, 'gone']] };

const parse = key => { const [name, o] = key.split('|'), over = { vertexColors: true }; if (o) for (const p of o.split(',')) { const [k, v] = p.split(':'); over[k] = +v; } return [name, over]; };

// Paints that ride along on another material: render coat and mortar on concrete, bakelite and rust on painted metal.
const ALIAS = { render: ['concrete', [1, 0.95, 0.86]], plastic_black: ['metal_paint', [0.13, 0.12, 0.115]], metal_rust: ['metal_paint', [0.62, 0.40, 0.29]], enamel_white: ['metal_paint', [1, 1, 1]] };
const TIMBER = new Set(Object.keys(STYLE).filter(id => STYLE[id].wainscot || STYLE[id].skirt?.[0] === 'wood_dark'));

class Room {
  constructor(id, shade, sheet) { this.sheet = sheet; this.id = id; this.shade = shade; this.group = new THREE.Group(); this.group.name = id; this.m = new Map(); this.dm = new Map(); }
  b(key) { let x = this.m.get(key); if (x) return x; const a = ALIAS[key] ?? (key === 'wood_dark' && !TIMBER.has(this.id) ? ['wood_door', [0.62, 0.42, 0.32]] : null); // small stuff shares a material and only brings its colour
    x = a ? Tinted.of(this.b(a[0]), a[1]) : new Mesher(this.shade); this.m.set(key, x); return x; }
  /** Mesher and picture rectangle for a decal. */
  d(name) { const r = this.sheet.at.get(name), key = r ? 'sheet' : name; let x = this.dm.get(key); if (!x) this.dm.set(key, x = new Mesher(this.shade)); return { M: x, r: r ?? [0, 0, 1, 1] }; }
  /** Seen from far away (through a doorway or down a corridor): no torch shadows, and rooms drop their stains. */
  setFar(d) { const cast = d < 9, dirt = d < 11 || !!rooms[this.id].corridor; if (cast !== this.cast) { this.cast = cast; if (this.caster) this.caster.castShadow = cast; } if (dirt !== this.stained) { this.stained = dirt; for (const m of this.dirt) m.visible = dirt; } }
  finish(materials, shadows) {
    this.caster = null; this.dirt = []; this.cast = this.stained = true;
        for (const [key, m] of this.m) { if (!m.ni || m instanceof Tinted) continue; const [name, over] = parse(key), m0 = !!m.low?.ni; if (!shadows) m.low = null; const mesh = new THREE.Mesh(m.geometry(), materials.get(name, over)); mesh.name = this.id + ':' + key; mesh.receiveShadow = !name.startsWith('glass'); if (shadows && m0) { castLow(mesh); this.caster = mesh; } if (name.startsWith('glass')) mesh.renderOrder = 2; this.group.add(mesh); }
    let n = 1; for (const [name, m] of this.dm) { const mesh = new THREE.Mesh(m.geometry(), name === 'sheet' ? this.sheet.mat : materials.decal(name, { vertexColors: true })); mesh.name = this.id + ':decal_' + name; mesh.receiveShadow = true; mesh.renderOrder = 1 + n++ * 0.01; this.group.add(mesh); this.dirt.push(mesh); }
    this.group.traverse(o => { o.matrixAutoUpdate = false; }); this.m = this.dm = null;
  }
}

/** Patches of lost plaster for one wall. */
function patches(f, style, r) {
  const L = f.u1 - f.u0, n = style.damage * L / 10, count = Math.floor(n) + (r.chance(n % 1) ? 1 : 0), out = [];
  const anchorsHere = [[anchors.fuseBox.pos, 'generator'], ...anchors.notes.filter(q => q.wall).map(q => [q.pos, q.room])].filter(q => q[1] === f.room).map(q => q[0]);
  for (let i = 0; i < count; i++) for (let t = 0; t < 8; t++) {
    const kind = r(), big = r.chance(0.35) ? 1.5 : 1, ru = r.range(0.28, 0.72) * big, rv = ru * r.range(0.55, 1.1), u = r.range(f.u0 + 0.2, f.u1 - 0.2), v = kind < 0.45 ? r.range(0.1, 0.7) : kind < 0.75 ? r.range(1.0, 2.2) : f.h - r.range(0.0, 0.5);
    if (anchorsHere.some(p => Math.abs((f.axis === 'x' ? p[0] : p[2]) - u) < ru + 0.7 && Math.abs((f.axis === 'x' ? p[2] : p[0]) - f.face) < 0.5)) continue;
    if (f.openings.some(o => u + ru * 0.5 > o.from && u - ru * 0.5 < o.to && v + rv * 0.5 > o.bottom && v - rv * 0.5 < o.top)) continue;
    out.push({ u, v, ru, rv, deep: r.chance(0.62), seed: r.int(1, 999), rough: r.range(0.9, 1.3) }); break; }
  return out;
}

export async function createLevel(ctx, { quality } = {}) {
  const t0 = performance.now(), { materials } = ctx, tier = quality?.tier ?? 'high', fine = tier === 'high' ? 0.0625 : tier === 'medium' ? 0.07 : 0.1;
  const group = new THREE.Group(); group.name = 'level';
  const colliders = wallColliders(), builtins = [], faces = wallFaces(), R = {}, shattered = [], wetSpots = [], glassSpots = [], leaks = [];
  const breathe = () => new Promise(r => setTimeout(r, 0));
  const tankBox = [{ ...fit.TANK }], sheet = decalSheet(materials, tier);
  for (const id in rooms) R[id] = new Room(id, makeShade(id, faces, id === 'hydro' ? tankBox : []), sheet);
  const room = id => R[id];

  /* ---------- shell and trims, room by room ---------- */
  for (const id in rooms) {
    const Q = R[id], st = STYLE[id], h = rooms[id].h, rc = rooms[id].rect, r = rng('room-' + id), mine = faces.filter(f => f.room === id), wallMat = st.walls.at(-1).mat, surf = new Map();
    for (const f of mine) {
      const S = shell.buildWall(Q, f, { bands: st.walls, amp: st.walls.length > 1 && st.walls[0].mat === 'tile_wall' ? 0.0022 : 0.0045 }, patches(f, st, r), fine); surf.set(f, S);
      if (st.skirt) trim.skirting(Q, f, st.skirt[0], st.skirt[1]);
      if (st.wainscot) trim.wainscot(Q, f, st.wainscot);
      if (st.cornice) trim.cornice(Q, f, wallMat.startsWith('plaster_white') ? wallMat : 'render', [0.96, 0.95, 0.92], h);
      if (st.walls[0].mat === 'tile_wall') { trim.runs(f, 0.055, 0.014, (a, b) => { shell.moulding(Q.b('tile_wall'), f, a, b, [[0, 1.632], [0.010, 1.632], [0.014, 1.639], [0.014, 1.668], [0.010, 1.675], [0, 1.675]], { c: [0.42, 0.50, 0.46], seg: 0.8 }); shell.moulding(Q.b('tile_wall'), f, a, b, [[0.030, 0], [0.018, 0.012], [0.010, 0.05], [0.010, 0.10], [0, 0.104]], { c: [0.5, 0.56, 0.52], seg: 0.8 }); }); }
      if (f.end0 === 'out') trim.cornerGuard(Q, f, 0); if (f.end1 === 'out') trim.cornerGuard(Q, f, 1);
      for (const o of f.openings) {
        if (o.type === 'window') { const w = windows.find(q => q.id === o.id), bits = trim.windowUnit(Q, f, o, { wall: wallMat, broken: id === 'washroom' ? 0.5 : 0.10, tall: w.h > 1 }); for (const p of bits) shattered.push({ room: id, p, f }); }
        else if (o.id === 'lobby_arch') trim.archway(Q, f, o, { mat: wallMat });
        else trim.doorFrame(Q, f, o, { mat: 'wood_door', sill: WOOD.has(id) ? 'wood_dark' : 'concrete' });
      }
      ageWall(Q, S, f, st.age, id + f.axis + f.line + f.sign, { tiled: st.walls[0].mat === 'tile_wall' });
    }
    // floor
    const fb = []; if (!st.floor.startsWith('wood')) { const area = (rc[2] - rc[0]) * (rc[3] - rc[1]), n = Math.round(area / 22 * st.broken + r() * 0.8); for (let i = 0; i < n; i++) { const s = r.range(0.18, 0.5); fb.push({ u: r.range(rc[0] + 0.4, rc[2] - 0.4), v: r.range(rc[1] + 0.4, rc[3] - 0.4), ru: s * r.range(0.8, 1.6), rv: s, seed: r.int(1, 999), rough: 1.2 }); } }
    let hole = null; if (id === 'hydro') { const t = fit.TANK; hole = { minx: t.minx + 0.1, maxx: t.maxx - 0.1, minz: t.minz + 0.1, maxz: t.maxz - 0.1 }; for (let i = fb.length; i--;) if (fb[i].u > t.minx - 0.8 && fb[i].u < t.maxx + 0.8 && fb[i].v > t.minz - 0.8 && fb[i].v < t.maxz + 0.8) fb.splice(i, 1); }
    shell.buildFloor(Q, id, st.floor, { blobs: fb, hole, seed: 3 });
    for (const b of fb) shell.rubble(Q, id + b.seed, b.u, b.v, b.ru, tier === 'low' ? 5 : 12, { mats: ['concrete'], big: 0.06 });
    // ceiling
    const lights = fit.LIGHTS.filter(l => l.room === id).map(l => [l.x, l.z]).concat(fit.FANS.filter(q => q[0] === id).map(q => [q[1], q[2]])), avoid = [...lights, ...lights.flatMap(([x, z]) => [[x - 0.5, z], [x + 0.5, z], [x, z - 0.5], [x, z + 0.5]]), ...fit.BOARDS.filter(b => b[0] === id).flatMap(b => [-1, 0, 1].flatMap(k => [-0.55, 0.55].map(q => b[3] ? [b[1] + q, b[2] + k] : [b[1] + k, b[2] + q])))]; let gone;
    if (st.ceil === 'plaster') { const cb = id === 'lobby' ? [{ u: 24.6, v: 27.2, ru: 0.85, rv: 0.7, deep: true, seed: 5 }, { u: 18.7, v: 24.6, ru: 0.6, rv: 0.5, deep: false, seed: 8 }] : id === 'theatre' ? [{ u: 17.4, v: 13.6, ru: 0.8, rv: 0.65, deep: true, seed: 6 }, { u: 12.6, v: 17.6, ru: 0.5, rv: 0.6, deep: false, seed: 4 }] : [{ u: 25.3, v: 1.6, ru: 0.55, rv: 0.6, deep: true, seed: 7 }];
      gone = shell.plasterCeiling(Q, id, { mat: id === 'lobby' ? wallMat : 'plaster_white|peel:-0.05', blobs: cb.map(b => ({ rough: 1.2, ...b })), fine: fine * 1.2 }); }
    else gone = shell.boardCeiling(Q, id, { size: st.size, miss: st.miss, sag: st.sag, hang: st.hang, avoid, force: HOLES[id] });
    const inside = [rc[0] + T + 0.05, rc[1] + T + 0.05, rc[2] - T - 0.05, rc[3] - T - 0.05];
    for (const g of gone) { // rubble, water and stains around every hole
      shell.rubble(Q, id + g.x.toFixed(1) + g.z.toFixed(1), g.x, g.z, 0.95, tier === 'low' ? 14 : 34, { mats: g.kind === 'lath' ? ['render'] : ['ceiling', 'render', 'ceiling'], big: 0.24, bounds: inside });
      const w = r.range(1.3, 2.3), d = w * 0.78, x = g.x + r.range(-0.4, 0.4), z = g.z + r.range(-0.4, 0.4); flatDecal(Q, x, z, w, d, 'puddle', { y: 0.005, rot: r.range(-0.4, 0.4) }); wetSpots.push([x, z, w * 0.42]); leaks.push({ x: g.x, z: g.z, h: h + 0.1, room: id });
      const s = Math.max(g.w, g.d) * r.range(1.7, 2.3); flatDecal(Q, g.x, g.z, s, s, 'stain_damp', { y: h - (st.ceil === 'plaster' ? 0.008 : 0.0165), up: false, rot: r() * 6 }); }
    const area = (rc[2] - rc[0]) * (rc[3] - rc[1]); for (let i = 0, n = Math.round(area / 16 * st.age); i < n; i++) { const s = r.range(0.8, 1.7), x = r.range(rc[0], rc[2]), z = r.range(rc[1], rc[3]); flatDecal(Q, x, z, s, s, r.chance(0.6) ? 'stain_damp' : 'mould', { y: h - (st.ceil === 'plaster' ? 0.008 : 0.0165), up: false, rot: r() * 6 }); if (r.chance(0.4)) leaks.push({ x, z, h, room: id }); }
    for (let i = 0, n = Math.round(area / 26 * st.age); i < n; i++) { const x = r.range(rc[0] + 0.8, rc[2] - 0.8), z = r.range(rc[1] + 0.8, rc[3] - 0.8), w = r.range(0.8, 1.8); if (id === 'hydro' && x > fit.TANK.minx - 0.8 && x < fit.TANK.maxx + 0.8 && z > fit.TANK.minz - 0.7 && z < fit.TANK.maxz + 0.7) continue; if (r.chance(CONCRETE.has(id) || st.floor.includes('tile') ? 0.6 : 0.2)) { flatDecal(Q, x, z, w, w * 0.78, 'puddle', { y: 0.0045, rot: r.range(-0.5, 0.5) }); wetSpots.push([x, z, w * 0.42]); } else flatDecal(Q, x, z, w, w, 'stain_damp', { y: 0.004, rot: r() * 6 }); }
    details(id, Q, mine, surf, r);
    await breathe();
  }

  /* ---------- the particular things in each room ---------- */
  function details(id, Q, mine, surf, r) {
    const F = (axis, line) => mine.find(f => f.axis === axis && f.line === line), c = rooms[id].corridor;
    // switches beside every door, inside the room and never in the corridor
    if (!c) for (const f of mine) for (const o of f.openings) if (o.type === 'door' && o.id !== 'lobby_arch' && o.id !== 'front') { const u = o.to + 0.3 < f.u1 - 0.1 ? o.to + 0.27 : o.from - 0.27; fit.switchBoard(Q, f, u, { n: 1 + (o.id.length % 3) }); break; }
    const rad = (axis, line, u, n) => { const f = F(axis, line), k = colliders.length; fit.radiator(Q, f, u, colliders, { n }); builtins.push(...colliders.slice(k)); };
    const vents = (axis, line, us, y) => { for (const u of us) trim.ventilator(Q, F(axis, line), u, y); };
    if (id === 'corridorN') { const f = F('x', 8); fit.pipeRun(Q, f, 8.5, 25.4, 2.74, 0.034, { ends: [undefined, 0.02], c: [0.72, 0.76, 0.70] }); fit.pipeRun(Q, f, 8.4, 35.6, 2.62, 0.017, { off: 0.032, bracket: 1.1 }); fit.pipeRun(Q, f, 28.2, 35.75, 2.74, 0.034, { ends: [0.02], c: [0.72, 0.76, 0.70] }); vents('x', 11, [13.2, 16.6, 25.8, 31.4], 2.62); }
    if (id === 'corridorS') { const f = F('x', 20); fit.pipeRun(Q, f, 11.1, 32.8, 2.70, 0.030, { c: [0.72, 0.76, 0.70], ends: [undefined, 0.02] }); vents('x', 23, [14.6, 18.4, 26.2, 31.9], 2.62); const s = F('x', 23); wallDecal(Q, surf.get(s), s, 18.6, 1.62, 0.5, 0.72, 'poster_tb', { rot: 0.02 }); }
    if (id === 'corridorW') { const f = F('z', 11); fit.pipeRun(Q, f, 11.4, 19.6, 2.70, 0.026, { c: [0.72, 0.76, 0.70] }); vents('z', 8, [13.0, 15.6], 2.62); const w = F('z', 8); wallDecal(Q, surf.get(w), w, 18.88, 1.22, 0.24, 0.27, 'handprint', { rot: 0.2 }); }
    if (id === 'corridorE') { const f = F('z', 33); fit.pipeRun(Q, f, 11.3, 19.7, 2.70, 0.026, { c: [0.72, 0.76, 0.70], ends: [undefined, undefined] }); vents('z', 36, [12.2, 16.2], 2.62); const w = F('z', 36); wallDecal(Q, surf.get(w), w, 12.7, 1.6, 0.42, 0.6, 'poster_rules', { rot: -0.03 }); }
    if (id === 'lobby') { rad('x', 31, 18.7, 13); rad('x', 31, 25.3, 13); drift(Q, r); }
    if (id === 'reception') rad('x', 29, 14, 13);
    if (id === 'office') { rad('x', 0, 26.5, 12); const f = F('z', 24); wallDecal(Q, surf.get(f), f, 5.2, 1.66, 0.36, 0.54, 'calendar_1962'); }
    if (id === 'wardA') { for (const z of [9.5, 12.5, 15.5]) rad('z', 0, z, 12); const f = F('z', 8); wallDecal(Q, surf.get(f), f, 12.2, 1.7, 0.42, 0.6, 'poster_rules'); }
    if (id === 'childrens') { rad('z', 44, 9.5, 12); const f = F('z', 36); wallDecal(Q, surf.get(f), f, 12.2, 1.35, 0.95, 0.62, 'child_drawings'); }
    if (id === 'washroom') { fit.pipeRun(Q, F('x', 26), 0.6, 7.6, 2.3, 0.024, { ends: [0.4, undefined] }); fit.pipeRun(Q, F('z', 0), 20.5, 25.7, 1.28, 0.016, { off: 0.03, bracket: 0.9 }); }
    if (id === 'hydro') { const f = F('x', 20); fit.pipeRun(Q, f, 25.5, 32.6, 2.2, 0.034, { ends: [0.05, undefined] }); fit.pipeRun(Q, F('z', 25), 11.6, 19.4, 2.35, 0.022, { ends: [undefined, 0.3] }); const g = F('z', 25), m = trim.onWall(g, 15.15, 1.05, T + 0.05); fit.pipeRun(Q, g, 14.9, 15.4, 1.2, 0.028, { ends: [0.03, 0.03] }); fit.valve(Q, m, 0.075); }
    if (id === 'laundry') { fit.pipeRun(Q, F('x', 0), 16.6, 23.6, 2.7, 0.040, { mat: 'metal_rust' }); vents('x', 8, [17.6, 22.4], 2.7); }
    if (id === 'generator') { fit.pipeRun(Q, F('x', 8), 13.2, 15.6, 2.62, 0.02, {}); vents('x', 0, [9.4, 14.6], 2.8); vents('z', 16, [6.4], 2.8); }
    if (id === 'morgue') { vents('x', 0, [31, 34], 2.55); fit.pipeRun(Q, F('z', 36), 0.6, 7.4, 2.3, 0.02, { ends: [0.05, undefined] }); flatDecal(Q, 32.6, 5.6, 1.5, 0.5, 'blood_drag', { rot: 1.4, k: 0.8 }); }
    if (id === 'theatre') { flatDecal(Q, 15.3, 16.6, 0.9, 0.9, 'blood_dry', { rot: 0.7, k: 0.8 }); vents('x', 11, [15], 2.95); vents('x', 20, [17.4], 2.95); }
    if (id === 'xray' || id === 'pharmacy' || id === 'records') vents(id === 'records' ? 'z' : 'x', id === 'xray' ? 23 : id === 'pharmacy' ? 29 : 25, [id === 'xray' ? 40 : id === 'pharmacy' ? 30 : 15.5], 2.62);
    if (c) { const rc = rooms[id].rect, along = rc[2] - rc[0] > 5; flatDecal(Q, along ? r.range(12, 32) : (rc[0] + rc[2]) / 2, along ? (rc[1] + rc[3]) / 2 : r.range(12.5, 18.5), 1.1, 0.85, 'scratches', { rot: r() * 6 }); flatDecal(Q, along ? r.range(12, 32) : (rc[0] + rc[2]) / 2 + 0.6, along ? rc[1] + 0.7 : r.range(12.5, 18.5), 1.3, 1.3, 'leaves', { rot: r() * 6, y: 0.006 }); }
  }
  /** Wind-blown leaves banked up inside the front door. */
  function drift(Q, r) {
    for (const [x, z, s] of [[20.9, 30.0, 1.5], [23.2, 30.2, 1.35], [22.1, 29.2, 1.3], [19.4, 30.1, 1.1], [25.6, 29.9, 1.2]]) flatDecal(Q, x, z, s, s, 'leaves', { rot: r() * 6, y: 0.006 + r() * 0.002 });
    const M = Q.b('wood_dark'), n = tier === 'low' ? 160 : 420; for (let i = 0; i < n; i++) { const side = r.chance(0.5) ? -1 : 1, bank = r() < 0.72, x = bank ? 22 + side * (1.05 + Math.pow(r(), 1.7) * 3.2) : r.range(19.5, 24.5), z = bank ? 30.86 - Math.pow(r(), 2.2) * 1.0 : 30.6 - Math.pow(r(), 1.4) * 5.0, s = r.range(0.025, 0.06), y = 0.006 + (bank ? Math.pow(r(), 2) * Math.max(0, 0.13 - (30.86 - z) * 0.16) : 0), a = r() * 6.3, curl = r.range(0.1, 0.5) * s, t = r.pick([[1, 0.62, 0.36], [0.85, 0.55, 0.36], [0.7, 0.55, 0.42], [1, 0.78, 0.5]]), m = at(x, y, z, a, r.range(-0.4, 0.4), r.range(-0.4, 0.4));
      const P = [[0, 0, -s], [s * 0.5, curl, -s * 0.1], [0, curl * 0.3, s], [-s * 0.5, curl, -s * 0.1]]; for (const k of [[0, 2, 1], [0, 3, 2]]) { const q = k.map(j => P[j]); M.poly(m, q, t, 1); M.poly(m, [q[0], q[2], q[1]], t, 0.6); } } }
  for (const s of shattered) { const { p, f, room: id } = s, r = rng('shards' + p.map(v => v.toFixed(1))), x = p[0] + (f.axis === 'z' ? f.sign * 0.5 : 0), z = p[2] + (f.axis === 'x' ? f.sign * 0.5 : 0); glassSpots.push([x, z, 0.6]); const G = R[id].b('glass_dirty'); for (let i = 0; i < 16; i++) { const a = r() * 6.3, q = r() * 0.55, X = x + Math.cos(a) * q, Z = z + Math.sin(a) * q, e = r.range(0.015, 0.07), t = r() * 6.3; if (!(roomAt(X, Z) === id)) continue; G.poly(null, [0, 1, 2].map(k => [X + Math.cos(t - k * 2.1) * e * r.range(0.5, 1), 0.007 + r() * 0.006, Z + Math.sin(t - k * 2.1) * e]), [1, 1, 1], 1); } }

  const tankInner = fit.buildTank(R.hydro, group, colliders); builtins.push(colliders.at(-1)); void tankInner;
  const heavy = await pipesModel(colliders, builtins, tier !== 'low'); for (const k of heavy) group.add(k.mesh);
  const lights = await fit.buildLights(room, group, { quality });
  const fans = fit.buildFans(room, group, materials.get('metal_paint', { vertexColors: true }));
  const signs = fit.buildSigns(room, faces, materials, group);
  for (const id in R) { R[id].finish(materials, tier !== 'low'); group.add(R[id].group); }
  await breathe();
  const doors = createDoors(ctx, colliders); group.add(doors.group);
  const outside = buildOutside(ctx, group);
  group.add(shadowWalls());
  ctx.scene?.add(group);

  /* ---------- what can be seen from here ---------- */
  const portals = {}; for (const id in rooms) portals[id] = [];
  const link = (a, b, x0, z0, x1, z1, door) => { portals[a].push({ to: b, x0, z0, x1, z1, door }); portals[b].push({ to: a, x0, z0, x1, z1, door }); };
  for (const d of doorDefs) if (d.b) { const w = d.w / 2; d.axis === 'x' ? link(d.a, d.b, d.c - w, d.at, d.c + w, d.at, doors.map.get(d.id)) : link(d.a, d.b, d.at, d.c - w, d.at, d.c + w, doors.map.get(d.id)); }
  for (const [a, b, x, z] of [['corridorN', 'corridorW', 8, 11], ['corridorN', 'corridorE', 33, 11], ['corridorS', 'corridorW', 8, 20], ['corridorS', 'corridorE', 33, 20]]) link(a, b, x, z, x + 3, z, null);
  const seen = new Set(), before = new Set(); let lastX = 1e9, lastZ = 1e9, lastSig = -1, lastA = 0, lastH = 0, aim = 0, half = 9;
  const PAD = 0.16;                                              // update() asks again after every 12 cm the camera moves
  /** Walk outward through doorways, narrowing the angle each time. lo/hi are angles around mid. */
  function look(id, x, z, mid, lo, hi, depth) {
    seen.add(id); if (depth > 6) return; const list = portals[id];
    for (let i = 0; i < list.length; i++) { const p = list[i]; const along = p.x0 === p.x1, dist = along ? Math.abs(x - p.x0) : Math.abs(z - p.z0), c = along ? (p.z0 + p.z1) / 2 : (p.x0 + p.x1) / 2, off = Math.max(0, Math.abs((along ? z : x) - c) - (along ? p.z1 - p.z0 : p.x1 - p.x0) / 2);
      if (p.door && p.door.angle < 0.02 && Math.hypot(dist, off) > 3.2) continue;                                  // shut: only the wired glass, and only close by
      if (dist < PAD + 0.25 && off < PAD) { if (depth < 2 && p.to !== rootRoom) look(p.to, x, z, mid, lo, hi, depth + 1); continue; }
      const ex = along ? 0 : PAD, ez = along ? PAD : 0; let a = Math.atan2(p.z0 - ez - z, p.x0 - ex - x), b = Math.atan2(p.z1 + ez - z, p.x1 + ex - x), d = b - a; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; if (d < 0) { a = b; d = -d; }
      if (p.door ? d * Math.min(1, 0.12 + p.door.angle) < 0.03 : d < 0.002) continue;                                    // a slit a few pixels wide
      const m = a + d / 2, half = d / 2; if (hi - lo > 6.28) { if (depth > 0 && p.to === rootRoom) continue; look(p.to, x, z, m, -half, half, depth + 1); continue; }
      let o = m - mid; while (o > Math.PI) o -= 2 * Math.PI; while (o < -Math.PI) o += 2 * Math.PI; const l = Math.max(lo, o - half), q = Math.min(hi, o + half); if (q <= l) continue;
      const dd = along ? (p.x0 - x) : (p.z0 - z), dir = along ? Math.cos(mid + (l + q) / 2) : Math.sin(mid + (l + q) / 2); if (dd * dir <= 0) continue;
      if (p.to !== rootRoom) look(p.to, x, z, mid, l, q, depth + 1); }
  }
  const fwd = new THREE.Vector3(); let rootRoom = null; const sets = [...lights.sets, fans.set, ...heavy];
  /** Where the camera points, as an angle in the floor plan and half its width; 9 = look everywhere. */
  function readView(x, z) { const c = ctx.camera; half = 9; aim = 0; if (!c || Math.abs(c.position.x - x) + Math.abs(c.position.z - z) > 0.3) return;
    fwd.set(0, 0, -1).applyQuaternion(c.quaternion); const p = Math.asin(Math.max(-1, Math.min(1, fwd.y))), tv = Math.tan((c.fov ?? 68) * Math.PI / 360) / (c.zoom || 1), reach = Math.cos(p) - tv * Math.abs(Math.sin(p)); if (reach < 0.12) return;
    aim = Math.atan2(fwd.z, fwd.x); const h = Math.atan2(tv * (c.aspect || 1.78) * 1.03, reach) + 0.09; half = h > 1.5 ? 9 : h; }
  function setVisibleFrom(x, z, force = false) {
    readView(x, z); let turn = Math.abs(aim - lastA); if (turn > Math.PI) turn = 2 * Math.PI - turn;
    let sig = 0, n = 1; for (const d of doors.map.values()) { sig += (d.angle > 0.02 ? 1 : 0) * n; n = (n * 2) % 1000003; }
    if (!force && sig === lastSig && Math.abs(x - lastX) + Math.abs(z - lastZ) < 0.10 && turn < 0.05 && Math.abs(half - lastH) < 0.03) return; lastA = aim; lastH = half; lastX = x; lastZ = z; lastSig = sig;
    before.clear(); for (const id of seen) before.add(id); seen.clear(); rootRoom = roomAt(x, z);
    if (!rootRoom) { let b = 1e9; for (const id in rooms) { const r = rooms[id].rect, d = Math.hypot(Math.max(r[0] - x, 0, x - r[2]), Math.max(r[1] - z, 0, z - r[3])); if (d < b) { b = d; rootRoom = id; } } }
    look(rootRoom, x, z, aim, -half, half, 0);
    for (const id of seen) { const r = rooms[id].rect; R[id].setFar(Math.hypot(Math.max(r[0] - x, 0, x - r[2]), Math.max(r[1] - z, 0, z - r[3]))); }
    let same = before.size === seen.size; if (same) for (const id of seen) if (!before.has(id)) { same = false; break; } if (same && !force) return;
    for (const id in R) R[id].group.visible = seen.has(id); for (const s of sets) s.show(seen); doors.show(seen);
    outside.group.visible = windows.some(w => seen.has(w.room)); outside.porch.visible = seen.has('lobby') && (doors.map.get('front').angle > 0.005 || !roomAt(x, z));
  }

  const surfaceAt = (x, z) => { for (const g of glassSpots) if (Math.hypot(x - g[0], z - g[1]) < g[2]) return 'glass'; for (const w of wetSpots) if (Math.hypot(x - w[0], z - w[1]) < w[2]) return 'wet'; const id = roomAt(x, z); return WOOD.has(id) ? 'wood' : CONCRETE.has(id) || !id ? 'concrete' : 'tile'; };
  const wins = windows.map(w => { const r = rooms[w.room].rect, x = w.axis === 'x', s = Math.sign(x ? (r[1] + r[3]) / 2 - w.at : (r[0] + r[2]) / 2 - w.at); return { id: w.id, room: w.room, position: new THREE.Vector3(x ? w.c : w.at, w.sill + w.h / 2, x ? w.at : w.c), normal: new THREE.Vector3(x ? 0 : s, 0, x ? s : 0), w: w.w, h: w.h }; });
  setVisibleFrom(anchors.playerStart.pos[0], anchors.playerStart.pos[2], true);

  const level = { group, colliders, doors: doors.map, fixtures: lights.fixtures, windows: wins, leaks, builtins, visibleRooms: seen, surfaceAt, setVisibleFrom,
    update(dt) { const moved = doors.update(dt); fans.update(dt, !!ctx.state?.power); outside.update(dt); const p = ctx.camera?.position; if (p && lastX < 1e8) setVisibleFrom(p.x, p.z); void moved; },
    /** Show everything (debug views). */ showAll() { for (const id in R) { R[id].group.visible = true; seen.add(id); } for (const s of sets) s.show(seen); doors.show(seen); outside.group.visible = outside.porch.visible = true; lastSig = -1; },
    buildMs: 0, signs };
  level.buildMs = Math.round(performance.now() - t0);
  return level;
}

/** Heavy flanged pipes in the two plant rooms (Poly Haven). Local frame: x out from the wall, y up, z along it. */
async function pipesModel(colliders, builtins, shadow) {
  const out = []; try { const { scene } = await loadModel('bld_pipes'), parts = {}, mats = new Map(), V = (...a) => new THREE.Vector3(...a); scene.updateMatrixWorld(true);
    scene.traverse(o => { if (!o.isMesh) return; let n = o; while (n && !/pipe0\d/.test(n.name)) n = n.parent; if (!n) return; const id = n.name.match(/pipe0\d/)[0]; (parts[id] ??= []).push([o, new THREE.Matrix4().copy(n.matrixWorld).setPosition(0, 0, 0)]); });
    const put = (id, X, Y, x, y, z) => { for (const [o] of parts[id] ?? []) { const local = new THREE.Matrix4(); let q = o; const chain = []; while (q && !/pipe0\d/.test(q.name)) { chain.push(q); q = q.parent; } chain.reverse().forEach(k => local.multiply(k.matrix)); if (q) { const own = q.matrix.clone(), c = CENTRE[id]; own.premultiply(new THREE.Matrix4().makeTranslation(-c[0], -c[1], -c[2])); local.premultiply(own); }
      const m = new THREE.Matrix4().makeBasis(X, Y, V().crossVectors(X, Y)).setPosition(x, y, z).multiply(local); if (!mats.has(o.material)) mats.set(o.material, new Mesher()); mats.get(o.material).add(m, o.geometry); } };
    const CENTRE = { pipe01: [0.4, -0.525, -0.025], pipe02: [-0.6, -0.025, -0.025], pipe03: [-0.2, -0.325, -0.025], pipe05: [0.4, 0.675, -0.025], pipe06: [0.4, 0.175, -0.025], pipe07: [0, 0.075, -0.025], pipe08: [-0.3, -0.725, -0.025], pipe04: [-0.1, 0.675, -0.025] };
    const up = V(0, 1, 0), x = V(1, 0, 0), z = V(0, 0, 1), y = 2.86, o = 0.17; put('pipe02', x, z, o, y, 6.92); put('pipe06', up, z, o, y, 5.76); put('pipe02', x, z, o, y, 4.6); put('pipe02', x, z, o, y, 2.64); put('pipe01', x, z, o, y, 1.23);
    put('pipe04', V(0, 0, -1), V(0, -1, 0), o, y - 0.09, 0.50); put('pipe01', x, up, o, 2.09, 0.47); put('pipe01', x, up, o, 1.62, 0.47); put('pipe01', x, up, o, 0.85, 0.47); put('pipe01', x, up, o, -0.01, 0.47);
    const items = [{ room: 'generator', matrix: at(8 + T, 0, 0) }, { room: 'laundry', matrix: at(24 - T, 0, 8, Math.PI) }];
    for (const [m, g] of mats) out.push(new fit.Instances(g.geometry(), m, items.map(q => ({ ...q })), { name: 'pipes' }));
    for (const b of [{ minx: 8.1, maxx: 8.4, minz: 0.34, maxz: 0.6, room: 'generator' }, { minx: 23.6, maxx: 23.9, minz: 7.4, maxz: 7.66, room: 'laundry' }]) { const c = { ...b, h: 3, kind: 'pipe' }; colliders.push(c); builtins.push(c); }
  } catch (e) { console.warn('bld_pipes', e.message); } return out;
}

/** The walls as plain boxes, seen only by the shadow map: one draw call, no leaks when a room is hidden. */
function shadowWalls() {
  const M = new Mesher(), H = 4.8, t = WALL_T - 0.05, S = (w, a, b, y0, y1) => { if (b - a < 0.01 || y1 - y0 < 0.01) return; const x = w.axis === 'x', l = b - a, h = y1 - y0; M.box(at(x ? (a + b) / 2 : w.at, (y0 + y1) / 2, x ? w.at : (a + b) / 2), x ? l : t, h, x ? t : l, { b: 0 }); };
  for (const w of computeWalls()) { let s = w.from - t / 2; for (const o of w.openings) { S(w, s, o.from, -0.4, H); S(w, o.from, o.to, o.top, H); if (o.bottom > 0) S(w, o.from, o.to, -0.4, o.bottom); s = o.to; } S(w, s, w.to + t / 2, -0.4, H); }
  const mesh = new THREE.Mesh(M.geometry(), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })); mesh.name = 'shadow_walls'; mesh.castShadow = true; mesh.receiveShadow = false; mesh.frustumCulled = false; mesh.renderOrder = -10; return mesh;
}

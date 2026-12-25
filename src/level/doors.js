// Door leaves: geometry, hinge physics, colliders, prompts and events. Leaves are drawn with one InstancedMesh per part.
import * as THREE from 'three';
import { doors as defs, rooms, DOOR_H } from '../layout.js';
import { rng } from '../core/rng.js';
import { Mesher, castLow, at, fbm } from './mesher.js';
import { JAMB, face } from './trim.js';

const GAP = 0.004, OPEN = Math.PI / 2 - 0.02, FAR = 1e4;
const AJAR = { wardA_s: 0.16, records_n: 0.32, laundry: 0.12, hydro_e: 0.24, child_s: 0.1, recep_lobby: 0.4, front: 0.16 };      // opening at the start, 0..1

/* ---------- leaf geometry: hinge edge on x=0, leaf runs to +x, centred on z=0, foot at y=0 ---------- */
const leafShade = (w, h) => (x, y, z) => { const e = Math.min(x, w - x, 0.2) / 0.2, f = Math.min(1, y / 0.5), hand = Math.exp(-((x - w + 0.1) ** 2) / 0.02 - ((y - 1.05) ** 2) / 0.05); return (0.86 + 0.14 * e) * (0.66 + 0.34 * f) * (0.82 + 0.3 * fbm(x * 2.3, y * 1.9, 41)) * (1 - 0.22 * hand); };
function leaf(kind, w, h) {
  const t = kind === 'front' ? 0.058 : 0.042, W = new Mesher(leafShade(w, h)), G = new Mesher(), B = new Mesher(), c = [0.95, 0.95, 0.95], Z = [1, -1];
  const bar = (x0, x1, y0, y1, th = t, k = 1, b = 0.004) => W.box(at((x0 + x1) / 2, (y0 + y1) / 2, 0), x1 - x0, y1 - y0, th, { c, k, b, seg: 2 });
  /** Sunk panel with a raised field, both faces. */
  const panel = (x0, x1, y0, y1, raise = 0.028) => { for (const s of Z) { const z = s * 0.007, zr = s * (t / 2 - 0.009), i = 0.014, q = raise + 0.03;
    const P = (a, d) => [[x0 + a, y0 + a, d], [x1 - a, y0 + a, d], [x1 - a, y1 - a, d], [x0 + a, y1 - a, d]], ring = (a, da, b, db, k) => { const A = P(a, da), C = P(b, db), H = [[0, -1], [1, 0], [0, 1], [-1, 0]]; for (let e = 0; e < 4; e++) { const f = (e + 1) % 4, up = (Math.abs(db) > Math.abs(da)) ? 1 : -1; face(W, null, [A[e], A[f], C[f], C[e]], [H[e][0] * 0.7 * up, H[e][1] * 0.7 * up, s], c, k); } };
    ring(0, s * t / 2, i, z, 0.72); ring(i, z, raise, z, 0.7); ring(raise, z, q, zr, 0.92); const F = P(q, zr); for (let n = 0; n < 2; n++) { const a = F[0][1] + (F[3][1] - F[0][1]) * n / 2, b = F[0][1] + (F[3][1] - F[0][1]) * (n + 1) / 2; face(W, null, [[F[0][0], a, zr], [F[1][0], a, zr], [F[1][0], b, zr], [F[0][0], b, zr]], [0, 0, s], c, 0.97); } } };
  const both = fn => Z.forEach(fn), S = kind === 'half' ? 0.085 : 0.108;
  if (kind === 'front') {
    const s = 0.12; bar(0, s, 0, h); bar(w - s, w, 0, h); for (const [a, b] of [[0, 0.2], [0.78, 0.92], [1.42, 1.54], [h - 0.12, h]]) bar(s, w - s, a, b);
    panel(s, w - s, 0.2, 0.78); panel(s, w - s, 0.92, 1.42); panel(s, w - s, 1.54, h - 0.12);
    both(z => { for (const y of [0.1, 0.85, 1.48, h - 0.06]) for (let i = 0; i < 6; i++) B.lathe(at(0.06 + (w - 0.12) * i / 5, y, z * t / 2, 0, z * Math.PI / 2), [[0.016, 0], [0.011, 0.009], [0.0, 0.012]], { sides: 6, k: 0.55 }); });
    B.box(at(w / 2 + 0.06, 1.2, -(t / 2 + 0.014)), w - 0.2, 0.035, 0.016, { b: 0.003, k: 0.5 });                 // sliding bolt on the inside
    both(z => { const m = at(w - 0.075, 1.05, z * (t / 2 + 0.012)), pts = []; for (let i = 0; i <= 14; i++) { const a = i / 14 * Math.PI * 2, e = m.clone().multiply(at(Math.sin(a) * 0.055, -Math.cos(a) * 0.055 - 0.055, z * 0.012)).elements; pts.push([e[12], e[13], e[14]]); } B.tube(pts, 0.008, { sides: 6, k: 0.8 }); B.box(at(w - 0.075, 1.05, z * (t / 2 + 0.004)), 0.07, 0.1, 0.008, { b: 0.003, k: 0.75 }); });
  } else {
    const y1 = 0.24, y2 = 0.92, y3 = 1.06, y4 = h - 0.115;
    bar(0, S, 0, h); bar(w - S, w, 0, h); bar(S, w - S, 0, y1); bar(S, w - S, y2, y3); bar(S, w - S, y4, h); panel(S, w - S, y1, y2);
    both(z => { const b = 0.014, zc = z * 0.011; for (const [cx, cy, sx, sy] of [[S + b / 2, (y3 + y4) / 2, b, y4 - y3], [w - S - b / 2, (y3 + y4) / 2, b, y4 - y3], [w / 2, y3 + b / 2, w - 2 * S - 2 * b, b], [w / 2, y4 - b / 2, w - 2 * S - 2 * b, b]]) W.box(at(cx, cy, zc), sx, sy, 0.014, { c, k: 0.85, b: 0.004 }); });
    const g = [[S, y3], [w - S, y3], [w - S, y4], [S, y4]]; both(z => face(G, null, g.map(p => [p[0], p[1], z * 0.002]), [0, 0, z], [1, 1, 1], 1, g.map(p => [p[0] / 0.5, p[1] / 0.5])));
    both(z => { const f = z * (t / 2 + 0.0015); W.box(at(w / 2, 0.105, f), w - 0.05, 0.17, 0.003, { b: 0, c: [0.5, 0.47, 0.42] });                                    // kick plate
      B.box(at(w - S / 2, 1.12, f), 0.062, 0.30, 0.003, { b: 0, k: 0.8 });                                                                              // finger plate
      const kx = w - S / 2; B.lathe(at(kx, 0.99, z * t / 2, 0, z * Math.PI / 2), [[0.026, 0], [0.022, 0.007], [0.011, 0.012], [0.010, 0.034], [0.026, 0.047], [0.028, 0.064], [0, 0.077]], { sides: 9, k: 0.9 });
      B.box(at(kx, 0.90, f), 0.032, 0.05, 0.004, { b: 0, k: 0.7 }); });
  }
  // shadow stand-in: a slab with the window cut out
  { const q = W.shadow, bx = (x0, x1, y0, y1) => q.box(at((x0 + x1) / 2, (y0 + y1) / 2, 0), x1 - x0, y1 - y0, t * 0.7, { b: 0 }); if (kind === 'front') bx(0, w, 0, h); else { bx(0, w, 0, 1.06); bx(0, S, 1.06, h); bx(w - S, w, 1.06, h); bx(S, w - S, h - 0.115, h); } }
  const hinge = kind === 'front' ? [0.25, 1.05, h - 0.25] : [0.22, h - 0.25]; for (const y of hinge) B.lathe(at(-0.004, y - 0.05, 0), [[0.008, 0], [0.008, 0.1]], { sides: 6, k: 0.5 });
  return { wood: W.geometry(), glass: G.nv ? G.geometry() : null, brass: B.geometry(), t };
}

/* ---------- wired glass ---------- */
function wiredGlass(materials) {
  const S = 256, cv = document.createElement('canvas'); cv.width = cv.height = S; const g = cv.getContext('2d'), r = rng('wired'); g.fillStyle = 'rgba(84,94,86,0.72)'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(${r.pick(['40,44,36', '108,114,102', '74,68,50'])},${r.range(0.04, 0.16)})`; g.beginPath(); g.ellipse(r() * S, r() * S, r.range(3, 34), r.range(3, 26), r() * 3, 0, 7); g.fill(); }
  g.strokeStyle = 'rgba(34,36,32,0.85)'; g.lineWidth = 1.1; for (let i = 0; i <= 20; i++) { const p = i * S / 20; g.beginPath(); g.moveTo(p, 0); g.lineTo(p, S); g.moveTo(0, p); g.lineTo(S, p); g.stroke(); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  void materials; return new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.62, metalness: 0, depthWrite: false, name: 'wired_glass' });
}

/* ---------- moving doors ---------- */
export function createDoors(ctx, colliders) {
  const { materials } = ctx, group = new THREE.Group(), map = new Map(), kinds = new Map(); group.name = 'doors';
  const mats = { wood: materials.get('wood_door', { vertexColors: true }), brass: materials.get('metal_brass', { vertexColors: true }), glass: wiredGlass(materials) };
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  const emit = (door, action) => ctx.events.emit('door', { door, action });

  for (const def of defs) {
    if (def.kind === 'arch') continue;
    const x = def.axis === 'x', dbl = def.kind !== 'single', clear = def.w - 2 * JAMB, lw = dbl ? clear / 2 - GAP * 1.5 : clear - GAP * 2, lh = DOOR_H - JAMB - GAP - 0.012, kind = def.kind === 'front' ? 'front' : dbl ? 'half' : 'single';
    const key = kind + lw.toFixed(3); if (!kinds.has(key)) kinds.set(key, { kind, lw, lh, items: [], meshes: [] });
    // hinge on the side nearer the end of the wall, so an open leaf rests against a corner
    const r = rooms[def.a].rect, lo = x ? r[0] : r[1], hi = x ? r[2] : r[3], left = def.c - lo <= hi - def.c;
    const box = { minx: FAR, minz: FAR, maxx: FAR, maxz: FAR, h: DOOR_H, door: def.id };
    const door = { id: def.id, def, isOpen: false, locked: !!def.key, sealed: false, position: new THREE.Vector3(x ? def.c : def.at, 1.05, x ? def.at : def.c), openAmount: 0, collider: box, angle: 0, vel: 0, goal: 0, from: 0, t: 1, dur: 1, side: 1, rattle: 0, slamming: false, awake: true, creakT: 0, leaves: [] };
    for (const s of dbl ? [-1, 1] : [left ? -1 : 1]) { // s = which jamb the hinge is on, along u
      const pu = def.c + s * (def.w / 2 - JAMB - GAP), park = { minx: FAR, minz: FAR, maxx: FAR, maxz: FAR, h: DOOR_H, door: def.id, leaf: true }; colliders.push(park);
      door.leaves.push({ s, pu, park, lw, lag: s > 0 && dbl ? 0.93 : 1 }); kinds.get(key).items.push({ door, leaf: door.leaves.at(-1), rooms: [def.a, def.b] }); }
    colliders.push(box);
    if (AJAR[def.id]) { door.angle = door.goal = door.from = OPEN * AJAR[def.id]; door.side = def.kind === 'front' || rng(def.id)() < 0.5 ? -1 : 1; }
    const heavy = def.kind === 'front' ? 2.1 : dbl ? 1.25 : 1;

    const aim = (goal, dur) => { door.from = door.angle; door.goal = goal; door.t = 0; door.dur = Math.max(0.05, dur); door.awake = true; };
    door.setOpen = (open, speed = 1, awayFrom = null) => {
      open = !!open; if (open && (door.sealed || door.locked)) { door.try(); return false; }
      if (open === door.isOpen && door.slamming === false && Math.abs(door.goal - (open ? OPEN : 0)) < 0.01) return true;
      if (open && door.angle < 0.12) door.side = def.kind === 'front' ? -1 : awayFrom ? ((x ? awayFrom.z : awayFrom.x) < def.at ? 1 : -1) : door.side;      // front leaves swing into the hall
      door.slamming = false; aim(open ? OPEN : 0, (open ? 1.05 : 1.25) * heavy / speed); door.isOpen = open; emit(door, open ? 'open' : 'close'); return true; };
    door.slam = () => { if (door.angle < 0.02 && !door.isOpen) return; door.slamming = true; door.isOpen = false; aim(0, 0.16 + 0.12 * heavy * door.angle / OPEN); };
    door.try = () => { door.rattle = 1; door.awake = true; emit(door, 'locked'); };

    const spot = new THREE.Vector3();
    ctx.interactables.add({ id: 'door:' + def.id, radius: 1.75, position: () => { // the handle side nearest the person, just off the leaf
      const p = ctx.player?.eye ?? ctx.camera.position, side = (x ? p.z : p.x) < def.at ? -1 : 1, a = door.angle, l = door.leaves[0], mid = dbl && a < 0.9, reach = mid ? 0 : l.lw * 0.62;
      const u = mid ? def.c : l.pu - l.s * Math.cos(a) * reach, w = def.at + (mid ? 0 : Math.sin(a) * reach * door.side) + side * 0.12; return spot.set(x ? u : w, 1.12, x ? w : u); },
      enabled: () => def.kind !== 'front' || !door.isOpen, prompt: () => door.sealed ? 'Try the front door' : door.locked ? 'Try the door' : door.isOpen ? 'Close' : 'Open',
      use: () => { if (door.sealed || door.locked) door.try(); else door.setOpen(!door.isOpen, 1, ctx.player?.position); } });
    map.set(def.id, door);
  }

  for (const k of kinds.values()) { const g = leaf(k.kind, k.lw, k.lh); for (const part of ['wood', 'glass', 'brass']) { if (!g[part]) continue; const mesh = new THREE.InstancedMesh(g[part], mats[part], k.items.length); mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled = false; mesh.castShadow = false; if (part === 'wood') castLow(mesh); mesh.receiveShadow = part !== 'glass'; mesh.name = `leaf_${k.kind}_${part}`; mesh.renderOrder = part === 'glass' ? 3 : 0; if (part === 'wood') { const r = rng('tone' + k.kind); for (let i = 0; i < k.items.length; i++) { const t = r.range(0.72, 1); mesh.setColorAt(i, new THREE.Color(t, t * r.range(0.95, 1), t * r.range(0.9, 1))); } } group.add(mesh); k.meshes.push(mesh); } k.show = k.items.map(() => true); }

  /* ----- placement ----- */
  function place(it) { const { door, leaf } = it, d = door.def, x = d.axis === 'x', a = door.angle * leaf.lag * door.side + (door.rattle > 0 ? Math.sin(door.rattle * 46) * 0.011 * door.rattle : 0);
    // local +x must run from the hinge to the middle of the opening, and rotate towards door.side on the wall normal
    const base = x ? (leaf.s < 0 ? 0 : Math.PI) : (leaf.s < 0 ? -Math.PI / 2 : Math.PI / 2);
    const turn = x ? (leaf.s < 0 ? -a : a) : (leaf.s < 0 ? a : -a);
    v.set(x ? leaf.pu : d.at, 0.012, x ? d.at : leaf.pu); q.setFromAxisAngle(Y, base + turn); m4.compose(v, q, one); }
  let dirty = true;
  function redraw() { for (const k of kinds.values()) { let n = 0; for (let i = 0; i < k.items.length; i++) { const it = k.items[i]; if (!it.show) continue; place(it); for (const m of k.meshes) m.setMatrixAt(n, m4); n++; } for (const m of k.meshes) { m.count = n; m.visible = n > 0; m.instanceMatrix.needsUpdate = true; } } dirty = false; }

  const hits = (b, p) => p && p.x > b.minx - 0.27 && p.x < b.maxx + 0.27 && p.z > b.minz - 0.27 && p.z < b.maxz + 0.27;
  const tmp = { minx: 0, minz: 0, maxx: 0, maxz: 0 };
  const put = (b, u0, u1, w0, w1, x, force) => { if (u0 > u1) [u0, u1] = [u1, u0]; if (w0 > w1) [w0, w1] = [w1, w0]; tmp.minx = x ? u0 : w0; tmp.maxx = x ? u1 : w1; tmp.minz = x ? w0 : u0; tmp.maxz = x ? w1 : u1; if (!force && hits(tmp, ctx.player?.position)) { b.minx = b.minz = b.maxx = b.maxz = FAR; return false; } Object.assign(b, tmp); return true; };
  const park = b => { b.minx = b.minz = b.maxx = b.maxz = FAR; };
  /** Solid boxes for the current angle: the doorway while nearly shut, the leaf itself once it stands open, nothing in between. */
  function solid(door, force) { const d = door.def, x = d.axis === 'x', a = door.angle, th = 0.03; let ok = true;
    if (a < 0.75) { const dep = Math.sin(a) * door.leaves[0].lw * door.side; ok = put(door.collider, d.c - d.w / 2, d.c + d.w / 2, d.at + Math.min(-th, dep), d.at + Math.max(th, dep), x, force); for (const l of door.leaves) park(l.park); }
    else { park(door.collider); for (const l of door.leaves) { if (a < OPEN - 0.25) { park(l.park); continue; } const e = l.pu - l.s * (Math.cos(a * l.lag) * l.lw); ok = put(l.park, l.pu + l.s * 0.02, e - l.s * 0.022, d.at, d.at + door.side * Math.sin(a) * l.lw, x, force) && ok; } }
    return ok; }

  function step(door, dt) {
    if (door.rattle > 0) { door.rattle = Math.max(0, door.rattle - dt * 2.2); dirty = true; }
    if (door.t < 1) { // someone standing in the doorway holds a closing door
      if (door.goal === 0 && !door.slamming && ctx.player && door.angle < 1.1 && door.angle > 0.2) { const p = ctx.player.position, x = door.def.axis === 'x', u = x ? p.x : p.z, w = x ? p.z : p.x; if (Math.abs(u - door.def.c) < door.def.w / 2 && Math.abs(w - door.def.at) < 0.35) dt *= 0.02; }
      door.t = Math.min(1, door.t + dt / door.dur); }
    const e = door.slamming ? door.t * door.t : door.t * door.t * (3 - 2 * door.t), want = door.from + (door.goal - door.from) * e, K = door.slamming ? 900 : 130, C = door.slamming ? 40 : 11.5;
    const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n; for (let i = 0; i < n; i++) { door.vel += ((want - door.angle) * K - door.vel * C) * h; door.angle += door.vel * h;
      if (door.angle > OPEN + 0.012) { door.angle = OPEN + 0.012; door.vel *= -0.28; }                             // meets the wall
      if (door.slamming && door.angle <= 0) { door.angle = 0; const hard = Math.abs(door.vel) > 0.8; door.vel *= -0.1; if (hard || door.t >= 1) { door.slamming = false; door.rattle = 0.5; emit(door, 'slam'); } } }
    const sp = Math.abs(door.vel); if (!door.slamming && sp > 0.25 && sp < 1.6 && (door.creakT -= dt) < 0) { door.creakT = 1.6; if ((door.id.charCodeAt(1) + door.id.length) % 3) emit(door, 'creak'); }
    door.openAmount = Math.max(0, Math.min(1, door.angle / OPEN));
    if (door.t >= 1 && Math.abs(door.vel) < 0.004 && Math.abs(want - door.angle) < 0.002 && door.rattle <= 0 && !door.slamming) { door.angle = Math.max(0, want); door.vel = 0; if (solid(door)) door.awake = false; } else solid(door);
    dirty = true;
  }
  for (const d of map.values()) { d.openAmount = d.angle / OPEN; solid(d, true); }
  for (const k of kinds.values()) for (const it of k.items) it.show = true;
  redraw();

  let drift = 9; const r = rng('drift');
  return { group, map, mats, get moving() { return dirty; },
    update(dt) { let moved = false; for (const d of map.values()) if (d.awake) { step(d, dt); moved = true; }
      // a draught nudges the doors that stand ajar
      if ((drift -= dt) < 0) { drift = r.range(7, 16); for (const d of map.values()) if (!d.isOpen && !d.awake && d.angle > 0.08 && r.chance(0.4)) { const a = Math.min(0.62, Math.max(0.12, d.angle + r.range(-0.09, 0.09))); d.from = d.angle; d.goal = a; d.t = 0; d.dur = 2.6; d.awake = true; } }
      if (dirty) redraw(); return moved; },
    show(set) { for (const k of kinds.values()) for (const it of k.items) { const s = set.has(it.rooms[0]) || set.has(it.rooms[1]); if (s !== it.show) { it.show = s; dirty = true; } } if (dirty) redraw(); } };
}

// A stand-in building made straight from src/layout.js, only for the light tests.
import * as THREE from 'three';
import { rooms, windows, doors, computeWalls, wallColliders, roomAt, WALL_T } from '../src/layout.js';
import { rng } from '../src/core/rng.js';

export function mockLevel(ctx, { openDoors = [] } = {}) {
  const M = ctx.materials, group = new THREE.Group(), T = WALL_T / 2, r = rng('mock');
  const buckets = new Map();
  const push = (name, o, u, v, w, h, n, ao) => {             // panel with corner o, unit axes u,v, size w,h, normal n
    const b = buckets.get(name) ?? buckets.set(name, { p: [], n: [], t: [], c: [], i: [] }).get(name), sx = Math.max(1, Math.ceil(w / 0.35)), sy = Math.max(1, Math.ceil(h / 0.35)), base = b.p.length / 3;
    for (let y = 0; y <= sy; y++) for (let x = 0; x <= sx; x++) { const a = x / sx * w, c = y / sy * h, P = [0, 1, 2].map(k => o[k] + u[k] * a + v[k] * c); b.p.push(...P); b.n.push(...n); b.t.push(n[1] ? P[0] : a, n[1] ? P[2] : P[1]); const s = ao(P); b.c.push(s, s, s); }
    const flip = new THREE.Vector3(...u).cross(new THREE.Vector3(...v)).dot(new THREE.Vector3(...n)) < 0;
    for (let y = 0; y < sy; y++) for (let x = 0; x < sx; x++) { const a = base + y * (sx + 1) + x, q = a + 1, c = a + sx + 1, d = c + 1; flip ? b.i.push(a, c, q, q, c, d) : b.i.push(a, q, c, q, d, c); }
  };
  const near = d => 0.42 + 0.58 * Math.min(1, d / 0.45);
  for (const id in rooms) { const R = rooms[id], [x0, z0, x1, z1] = R.rect, ao = P => { let d = 9; if (!R.corridor || true) d = Math.min(P[0] - x0, x1 - P[0], P[2] - z0, z1 - P[2]); return near(Math.max(0, d)); };
    push(R.corridor ? 'tile_checker' : id === 'wardA' ? 'tile_floor' : 'tile_floor', [x0, 0, z0], [1, 0, 0], [0, 0, 1], x1 - x0, z1 - z0, [0, 1, 0], ao); push('ceiling', [x0, R.h, z0], [1, 0, 0], [0, 0, 1], x1 - x0, z1 - z0, [0, -1, 0], ao); }
  for (const w of computeWalls()) for (const side of [-1, 1]) {
    const id = side < 0 ? w.neg : w.pos; if (!id) { continue; } const H = rooms[id].h, x = w.axis === 'x', at = w.at + side * T, n = x ? [0, 0, side] : [side, 0, 0], u = x ? [1, 0, 0] : [0, 0, 1];
    const wall = (a, b, y0, y1) => { if (b - a < 0.01 || y1 - y0 < 0.01) return; const cut = [y0, ...[1.35].filter(c => c > y0 && c < y1), y1]; for (let k = 0; k < cut.length - 1; k++) push(cut[k] < 1.3 ? 'plaster_dado' : 'plaster_white', x ? [a, cut[k], at] : [at, cut[k], a], u, [0, 1, 0], b - a, cut[k + 1] - cut[k], n, P => near(Math.min(P[1], H - P[1]))); };
    let s = w.from; for (const o of w.openings) { wall(s, o.from, 0, H); wall(o.from, o.to, 0, o.bottom); wall(o.from, o.to, o.top, H); s = o.to;
      const J = (p0, uu, vv, ww, hh, nn) => push('wood_dark', p0, uu, vv, ww, hh, nn, () => 0.8), e0 = w.at, d = side * T, inn = x ? [0, 0, side] : [side, 0, 0];
      for (const [c, sg] of [[o.from, 1], [o.to, -1]]) J(x ? [c, o.bottom, Math.min(e0, e0 + d)] : [Math.min(e0, e0 + d), o.bottom, c], x ? [0, 0, 1] : [1, 0, 0], [0, 1, 0], T, o.top - o.bottom, x ? [sg, 0, 0] : [0, 0, sg]);
      if (o.type === 'window') push('wood_dark', x ? [o.from, o.bottom, Math.min(e0, e0 + d)] : [Math.min(e0, e0 + d), o.bottom, o.from], u, x ? [0, 0, 1] : [1, 0, 0], o.to - o.from, T, [0, 1, 0], () => 0.9); }
    wall(s, w.to, 0, H);
  }
  for (const [name, b] of buckets) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(b.n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(b.t, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(b.c, 3)); g.setIndex(b.i); const m = new THREE.Mesh(g, M.get(name, { vertexColors: true })); m.castShadow = m.receiveShadow = true; group.add(m); }
  const box = (mat, w, h, d, x, y, z, ry = 0) => { const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (i < 8 ? d : w), uv.getY(i) * (i > 7 && i < 16 ? d : h)); const m = new THREE.Mesh(g, M.get(mat)); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = m.receiveShadow = true; group.add(m); return m; };
  for (const w of windows) { const x = w.axis === 'x', yc = w.sill + w.h / 2; for (const o of [-w.w / 2 + 0.025, 0, w.w / 2 - 0.025]) box('wood_dark', x ? 0.05 : 0.05, w.h, 0.05, x ? w.c + o : w.at, yc, x ? w.at : w.c + o); for (const o of [-0.5, -1 / 6, 1 / 6, 0.5]) box('wood_dark', x ? w.w : 0.045, 0.035, x ? 0.045 : w.w, x ? w.c : w.at, yc + o * w.h, x ? w.at : w.c); }
  const colliders = wallColliders(), fixtures = [], doorMap = new Map();
  for (const d of doors) { const open = openDoors.includes(d.id) || d.kind === 'arch', x = d.axis === 'x', D = { id: d.id, def: d, isOpen: open, openAmount: open ? 1 : 0, position: new THREE.Vector3(x ? d.c : d.at, 0, x ? d.at : d.c) }; doorMap.set(d.id, D); if (d.kind === 'arch') continue;
    if (open) { box('wood_door', x ? 0.045 : d.w, 2.06, x ? d.w : 0.045, x ? d.c - d.w / 2 : d.at + d.w / 2 + 0.1, 1.04, x ? d.at - d.w / 2 - 0.1 : d.c - d.w / 2); } else { box('wood_door', x ? d.w : 0.045, 2.06, x ? 0.045 : d.w, x ? d.c : d.at, 1.04, x ? d.at : d.c); colliders.push(x ? { minx: d.c - d.w / 2, maxx: d.c + d.w / 2, minz: d.at - 0.05, maxz: d.at + 0.05, h: 2.1 } : { minz: d.c - d.w / 2, maxz: d.c + d.w / 2, minx: d.at - 0.05, maxx: d.at + 0.05, h: 2.1 }); } }
  const glow = new THREE.MeshStandardMaterial({ color: 0x999988, emissive: 0xd8ffe6, emissiveIntensity: 0 });
  const fix = (room, x, z, kind) => { const alongZ = room === 'corridorW' || room === 'corridorE', g = new THREE.CylinderGeometry(0.019, 0.019, 1.2, 8); g.rotateZ(Math.PI / 2); if (alongZ) g.rotateY(Math.PI / 2); const m = new THREE.Mesh(g, glow.clone()); m.position.set(x, rooms[room].h - 0.12, z); group.add(m); box('metal_paint', alongZ ? 0.12 : 1.26, 0.05, alongZ ? 1.26 : 0.12, x, rooms[room].h - 0.06, z).castShadow = false; fixtures.push({ id: room + fixtures.length, room, position: m.position.clone(), kind, setLevel: v => { m.material.emissiveIntensity = v * 7; } }); };
  for (const id in rooms) { const R = rooms[id], [x0, z0, x1, z1] = R.rect; if (R.corridor) { const long = x1 - x0 > z1 - z0, L = long ? x1 - x0 : z1 - z0, n = Math.max(1, Math.round(L / 5)); for (let i = 0; i < n; i++) { const c = (i + 0.5) / n * L; fix(id, long ? x0 + c : (x0 + x1) / 2, long ? (z0 + z1) / 2 : z0 + c, 'tube'); } } else { fix(id, (x0 + x1) / 2, z0 + (z1 - z0) * 0.3, 'tube'); if (z1 - z0 > 7) fix(id, (x0 + x1) / 2, z0 + (z1 - z0) * 0.75, 'tube'); } }
  // cots, a trolley, a cabinet, a chair, a tall figure
  const cot = (x, z, ry) => { const g = new THREE.Group(), add = (m, w, h, d, a, b, c) => { const k = box(m, w, h, d, a, b, c); g.add(k); }; add('fabric_sheet', 0.86, 0.16, 1.9, 0, 0.56, 0); add('metal_paint', 0.9, 0.05, 1.95, 0, 0.45, 0); for (const sx of [-0.43, 0.43]) for (const sz of [-0.96, 0.96]) add('metal_paint', 0.035, 1.02, 0.035, sx, 0.51, sz); for (const sz of [-0.96, 0.96]) { add('metal_paint', 0.86, 0.035, 0.03, 0, 1.0, sz); for (let i = -2; i <= 2; i++) add('metal_paint', 0.018, 0.5, 0.018, i * 0.16, 0.76, sz); } add('fabric_stained', 0.5, 0.1, 0.32, 0, 0.68, -0.72); g.position.set(x, 0, z); g.rotation.y = ry; group.add(g); };
  for (const z of [7.2, 9.5, 12.5, 15.5]) { cot(1.35, z, Math.PI / 2); cot(6.6, z + (z === 9.5 ? 1.7 : 0), -Math.PI / 2); }
  box('metal_steel', 0.9, 0.04, 0.5, 15, 0.86, 10.3); box('metal_steel', 0.9, 0.04, 0.5, 15, 0.3, 10.3); for (const a of [-0.42, 0.42]) for (const b of [-0.22, 0.22]) box('metal_steel', 0.025, 0.85, 0.025, 15 + a, 0.45, 10.3 + b);
  box('metal_paint', 0.9, 1.9, 0.45, 20.4, 0.95, 10.65); box('wood_dark', 1.6, 1.06, 0.6, 19.2, 0.53, 26.4); box('wood_dark', 2.2, 0.45, 0.4, 25.6, 0.22, 26);
  const fig = (x, z) => { const g = new THREE.Group(), b = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.34, 1.65, 18), M.get('fabric_stained')), h = new THREE.Mesh(new THREE.SphereGeometry(0.125, 20, 14), M.get('fabric_sheet')); b.position.y = 0.85; h.position.y = 1.88; h.scale.y = 1.25; g.add(b, h); g.traverse(o => { o.castShadow = o.receiveShadow = true; }); g.position.set(x, 0, z); group.add(g); };
  fig(22.5, 9.6); fig(4.2, 16.5);
  ctx.scene.add(group);
  return { group, colliders, doors: doorMap, fixtures, windows: windows.map(w => ({ id: w.id, room: w.room, w: w.w, h: w.h })), update() {}, setVisibleFrom() {}, surfaceAt: () => 'tile', roomAt };
}

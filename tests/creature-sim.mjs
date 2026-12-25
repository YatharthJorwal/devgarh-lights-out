// Headless test of the Matron's mind and the nav grid: node tests/creature-sim.mjs [minutes=40] [seeds=3]
// Real walls from layout.js, fake doors, lockers and beds, and a fake player who walks, runs, hides and shines a torch about.
import { Vector3 } from 'three';
import { anchors, doors, wallColliders, roomAt, rooms } from '../src/layout.js';
import { Events } from '../src/core/events.js';
import { rng } from '../src/core/rng.js';
import { createNav } from '../src/nav.js';
import { createBrain } from '../src/creature/brain.js';

import fs from 'node:fs';
// COLLIDERS=file.json uses the boxes of the finished game ([minx,minz,maxx,maxz,h,isDoor]) instead of made-up beds and lockers
const REAL = process.env.COLLIDERS && JSON.parse(fs.readFileSync(process.env.COLLIDERS)).filter(c => !c[5]).map(c => ({ minx: c[0], minz: c[1], maxx: c[2], maxz: c[3], h: c[4] }));
const minutes = +(process.argv[2] ?? 40), seeds = +(process.argv[3] ?? 3), DT = 1 / 30;
let failed = 0; const check = (ok, msg) => { console.log((ok ? '  ok   ' : '  FAIL ') + msg); if (!ok) failed++; };

function world(seed) {
  const r = rng('sim-' + seed), walls = wallColliders(), colliders = REAL ? REAL.slice() : walls.slice(), map = new Map();
  for (const def of doors) {
    const x = def.axis === 'x', c = { h: 2.1 }, d = { id: def.id, def, isOpen: false, openAmount: 0, locked: def.id === 'pharmacy', sealed: def.kind === 'front', collider: c, opens: 0, want: 0, sp: 1,
      box: x ? { minx: def.c - def.w / 2, maxx: def.c + def.w / 2, minz: def.at - 0.04, maxz: def.at + 0.04 } : { minx: def.at - 0.04, maxx: def.at + 0.04, minz: def.c - def.w / 2, maxz: def.c + def.w / 2 },
      setOpen(v, s = 1) { if (d.locked || d.sealed) return; if (d.isOpen === v) return; d.want = v ? 1 : 0; d.isOpen = v; d.sp = s; d.opens++; place(); map.events?.emit('door', { door: d, action: v ? 'open' : 'close' }); }, slam() { d.setOpen(false, 6); } };
    const place = () => { if (d.isOpen) Object.assign(c, { minx: -99, maxx: -98, minz: -99, maxz: -98 }); else Object.assign(c, d.box); };
    if (def.kind === 'arch') { d.isOpen = true; d.openAmount = d.want = 1; } else if (r.chance(0.3)) { d.isOpen = !d.locked && !d.sealed; d.openAmount = d.want = d.isOpen ? 1 : 0; }
    place(); d.place = place; map.set(def.id, d); if (def.kind !== 'arch') colliders.push(c);
  }
  const hides = anchors.hides.map(h => { const [x, , z] = h.pos, f = [-Math.sin(h.yaw), -Math.cos(h.yaw)]; if (!REAL) colliders.push({ minx: x - 0.35, maxx: x + 0.35, minz: z - 0.35, maxz: z + 0.35, h: 1.95 });
    return { id: h.id, yaw: h.yaw, position: new Vector3(x, 0, z), inside: new Vector3(x, 1.55, z), exit: new Vector3(x + f[0] * 0.8, 0, z + f[1] * 0.8) }; });
  // beds and tables, kept clear of anchors and doorways
  const keep = [...anchors.patrol, ...hides.map(h => [h.exit.x, h.exit.z]), ...doors.map(d => d.axis === 'x' ? [d.c, d.at] : [d.at, d.c])];
  if (!REAL) for (const id in rooms) if (!rooms[id].corridor) { const [x0, z0, x1, z1] = rooms[id].rect; for (let i = 0; i < 7; i++) { const x = r.range(x0 + 0.8, x1 - 0.8), z = r.range(z0 + 0.8, z1 - 0.8), w = r.range(0.3, 1), l = r.range(0.3, 0.5); if (keep.every(k => Math.abs(k[0] - x) > w + 1.1 || Math.abs(k[1] - z) > l + 1.1)) colliders.push({ minx: x - w, maxx: x + w, minz: z - l, maxz: z + l, h: r.pick([0.6, 0.9, 1.9]) }); } }
  return { colliders, walls, doors: map, hides, update(dt) { for (const d of map.values()) d.openAmount += Math.max(-dt * d.sp * 1.4, Math.min(dt * d.sp * 1.4, d.want - d.openAmount)); } };
}

for (let s = 0; s < seeds; s++) {
  console.log(`seed ${s}: ${minutes} game minutes`);
  const r = rng('run-' + s), L = world(s), events = new Events(), nav = createNav(L), game = { phase: 'play', power: false };
  const P = { position: new Vector3(22, 0, 28), eye: new Vector3(22, 1.6, 28), velocity: new Vector3(), yaw: 0, pitch: -0.1, torchOn: true, battery: 1, crouching: false, hidden: null };
  L.doors.events = events; const brain = createBrain({ nav, level: L, events, player: () => P, state: game, hides: () => L.hides, random: r });
  const st = { states: {}, visited: new Set(), hunts: 0, caught: 0, longest: 0, lost: 0, maxStill: 0, camp: 0, maxCamp: 0, wallMin: 9, inDoor: 0, seeDist: [], escapes: 0 };
  let huntStart = -1, t = 0, respawn = 0, still = 0; const last = new Vector3();
  events.on('creature:state', ({ state, prev }) => { if (state === 'hunt') { st.hunts++; huntStart = t; st.seeDist.push(brain.position.distanceTo(P.position)); } if (prev === 'hunt') { st.longest = Math.max(st.longest, t - huntStart); huntStart = -1; } });
  events.on('creature:lose', () => st.lost++);
  events.on('creature:waypoint', ({ index }) => st.visited.add(index));
  events.on('caught', () => { st.caught++; brain.reset(); P.hidden = null; P.position.set(2.6, 0, 12.5); respawn = 9; path = null; });
  brain.spawnAt(34.5, 9.5, 0); brain.activate(1);

  // the pretend player
  let path = null, leg = 0, mode = 'walk', modeT = 0, stepT = 0, stam = 5;
  const player = dt => {
    const danger = brain.state === 'hunt';
    if (P.hidden) { P.torchOn = r.f > 1; modeT -= dt; if (modeT <= 0 && brain.position.distanceTo(P.position) > 5) { const h = P.hidden; P.hidden = null; P.position.copy(h.exit); events.emit('hide', { hide: h, inside: false }); P.torchOn = true; } return; }
    if ((modeT -= dt) <= 0) { modeT = r.range(4, 14); mode = r.pick(['walk', 'walk', 'walk', 'stand', 'crouch', 'dark']); }
    P.crouching = mode === 'crouch'; P.torchOn = danger ? false : mode !== 'dark' && mode !== 'crouch';
    P.yaw += Math.sin(t * 0.7) * dt; P.pitch = Math.sin(t * 0.31) * 0.35 - 0.05;
    if (!path || leg >= path.length) {
      let goal; const hide = danger && L.hides.filter(h => h.exit.distanceTo(P.position) < 14).sort((a, b) => a.exit.distanceTo(P.position) - b.exit.distanceTo(P.position))[0];
      if (hide && hide.exit.distanceTo(P.position) < 0.5) { P.hidden = hide; P.position.copy(hide.position); modeT = r.range(8, 25); events.emit('hide', { hide, inside: true }); path = null; return; }
      goal = hide ? [hide.exit.x, hide.exit.z] : r.pick(anchors.patrol);
      path = nav.path(P.position, new Vector3(goal[0], 0, goal[1])); leg = 1; if (!path || path.length < 2) return;
    }
    const run = danger && stam > 0; stam = Math.min(5, stam + (run ? -dt : dt * 0.6));
    const v = mode === 'stand' && !danger ? 0 : run ? 4.3 : P.crouching && !danger ? 0.95 : 1.9;
    const g = path[leg], dx = g.x - P.position.x, dz = g.z - P.position.z, d = Math.hypot(dx, dz);
    if (d < 0.1) { leg++; return; }
    for (const q of L.doors.values()) if (!q.isOpen && !q.locked && !q.sealed) { const x = q.def.axis === 'x' ? q.def.c : q.def.at, z = q.def.axis === 'x' ? q.def.at : q.def.c; if (Math.hypot(P.position.x - x, P.position.z - z) < 0.9) q.setOpen(true); }
    P.yaw = Math.atan2(-dx, -dz) + Math.sin(t * 1.3) * 0.5; const m = Math.min(d, v * dt);
    P.velocity.set(dx / d * v, 0, dz / d * v); P.position.x += dx / d * m; P.position.z += dz / d * m;
    if ((stepT -= dt * v) <= 0 && v > 0) { stepT = 0.75; events.emit('noise', { pos: P.position, radius: run ? 10 : P.crouching ? 0.8 : 3 }); }
  };

  const T0 = performance.now(); let worst = 0, sum = 0, nf = 0;
  for (t = 0; t < minutes * 60; t += DT) {
    L.update(DT); player(DT); P.eye.set(P.position.x, P.crouching ? 1.0 : 1.62, P.position.z);
    if (respawn > 0) { if ((respawn -= DT) <= 0) { const far = anchors.patrol.filter(p => Math.hypot(p[0] - P.position.x, p[1] - P.position.z) > 18); const p = r.pick(far); brain.spawnAt(p[0], p[1], 0); brain.activate(1 + (st.caught % 4)); } else continue; }
    const a = performance.now(); brain.update(DT); const e = performance.now() - a; worst = Math.max(worst, e); sum += e; nf++;
    st.states[brain.state] = (st.states[brain.state] ?? 0) + DT;
    const p = brain.position;
    for (const w of L.walls) { const dx = Math.max(w.minx - p.x, 0, p.x - w.maxx), dz = Math.max(w.minz - p.z, 0, p.z - w.maxz), d = Math.hypot(dx, dz); if (d < st.wallMin) st.wallMin = d; }
    for (const q of L.doors.values()) if (!q.isOpen && q.openAmount < 0.2 && p.x > q.box.minx && p.x < q.box.maxx && p.z > q.box.minz && p.z < q.box.maxz) st.inDoor++;
    // stuck = has somewhere to go, is not pausing or opening a door, and does not move
    if (p.distanceTo(last) > 0.1) { last.copy(p); still = 0; } else if (brain.pause <= 0 && brain.doorT <= 0 && brain.path && ['patrol', 'investigate', 'search', 'hunt'].includes(brain.state)) { still += DT; st.maxStill = Math.max(st.maxStill, still); }
    if (P.hidden && !brain.sawHide && p.distanceTo(P.hidden.exit) < 2) { st.camp += DT; st.maxCamp = Math.max(st.maxCamp, st.camp); if (process.env.TRACE && st.camp > 11 && Math.abs(st.camp % 1) < DT) console.log('    camping', st.camp.toFixed(0), P.hidden.id, brain.state, 'pause', brain.pause.toFixed(2), 'contact', brain.contact.toFixed(1), 'pos', p.x.toFixed(2), p.z.toFixed(2), 'goal', brain.target.x.toFixed(1), brain.target.z.toFixed(1), 'door', brain.door?.id, 'speed', brain.speed.toFixed(2)); } else st.camp = 0;
    if (huntStart >= 0 && t - huntStart > 180) { st.longest = 999; console.log('    endless hunt: she', p.toArray().map(v => +v.toFixed(2)), 'him', P.position.toArray().map(v => +v.toFixed(2)), 'hidden', P.hidden?.id, 'contact', brain.contact.toFixed(1), 'pause', brain.pause.toFixed(1), 'door', brain.door?.id, 'path', brain.path?.length, brain.leg, 'saw', brain.sawHide?.id); break; }
  }
  const pts = anchors.patrol.map((q, i) => i).filter(i => { const w = nav.path(new Vector3(22, 0, 9.5), new Vector3(anchors.patrol[i][0], 0, anchors.patrol[i][1])); return !w; });
  check(st.wallMin > 0.1, `keeps off the walls (closest ${st.wallMin.toFixed(2)} m)`);
  check(st.inDoor === 0, `never walks through a closed door (${st.inDoor} frames)`);
  check(st.maxStill < 3, `never stuck (longest ${st.maxStill.toFixed(2)} s, unstuck ${brain.stats.unstuck}x)`);
  check(st.longest < 180, `every hunt ends (${st.hunts} hunts, ${st.caught} caught, ${st.lost} lost him, longest ${st.longest.toFixed(0)} s, seen from ${(st.seeDist.reduce((a, b) => a + b, 0) / (st.seeDist.length || 1)).toFixed(1)} m)`);
  check(pts.length === 0, `every patrol point has a path ${pts}`);
  check(st.visited.size === anchors.patrol.length, `reaches every patrol point (${st.visited.size}/${anchors.patrol.length}) missing ${anchors.patrol.map((_, i) => i).filter(i => !st.visited.has(i))}`);
  check(st.maxCamp < 12, `does not camp a cupboard (longest ${st.maxCamp.toFixed(1)} s)`);
  console.log(`  time ${JSON.stringify(Object.fromEntries(Object.entries(st.states).map(([k, v]) => [k, Math.round(v / 6 / minutes) / 10])))}  cpu avg ${(sum / nf).toFixed(3)} ms, worst ${worst.toFixed(1)} ms, ${((performance.now() - T0) / 1000).toFixed(1)} s real`);

  // rage: from the far corner she must arrive, through closed doors, wherever he stands
  let ok = 0, slow = 0; brain.reset();
  for (const [x, z] of anchors.patrol) {
    for (const q of L.doors.values()) if (q.def.kind !== 'arch') { q.isOpen = false; q.openAmount = q.want = 0; q.place(); }
    let got = false; const off = events.on('caught', () => { got = true; });
    P.hidden = null; P.position.set(x, 0, z); P.velocity.set(0, 0, 0); P.eye.set(x, 1.62, z); brain.reset(); const [sx, sz] = Math.hypot(x - 34.5, z - 9.5) > 10 ? [34.5, 9.5] : [9.5, 21.5]; brain.spawnAt(sx, sz, 0); brain.setRage(true);
    respawn = 0; let k = 0; for (; k < 40 && !got; k += DT) { L.update(DT); brain.update(DT); } if (got) ok++; else console.log('    rage stopped', roomAt(x, z), [x, z], 'at', brain.position.toArray().map(v => +v.toFixed(2)), brain.state, 'pause', brain.pause.toFixed(2), 'door', brain.door?.id, 'leg', brain.leg, brain.path?.map(q => [+q.x.toFixed(2), +q.z.toFixed(2)]).join(' ')); slow = Math.max(slow, k); off(); P.position.set(x, 0, z);
  }
  check(ok === anchors.patrol.length, `rage reaches him everywhere (${ok}/${anchors.patrol.length}, slowest ${slow.toFixed(1)} s)`);
}
console.log(failed ? `${failed} FAILED` : 'ALL PASSED'); process.exit(failed ? 1 : 0);

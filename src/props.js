// PROPS. Furniture, hiding places, things to pick up, the fuse board and the generator.
//   createProps(ctx, { quality }) -> { group, hides, pickups, fuseBox, generator, setVisibleFrom, update, moveScare, scares }
// Hand-built pieces are in props/makers.js, placement in props/rooms.js, geometry and occlusion in props/kit.js.
// Each room becomes one mesh per material ("big" things, plus a "small" set that is not drawn from far away).
import * as THREE from 'three';
import { rooms, anchors, roomAt, doors as doorDefs } from './layout.js';
import { url, loadModel, progress } from './core/assets.js';
import { Bag, Voxels, bagsFromScans, shadowProxy, toGeometry, trs } from './props/kit.js';
import * as M from './props/makers.js';
import { makePapers, makeFilms } from './props/papers.js';
import { makeMaterials, scanMaterials } from './props/mats.js';
import { Cell, furnish, cellList, TONE } from './props/rooms.js';

const SMALL_FAR = 11;                       // metres past which the small set of a room is not drawn
const NO_CAST = /^(a:|x:stain|glass)/;                                        // never throw a shadow
const breathe = () => new Promise(r => setTimeout(r, 0));

export async function createProps(ctx, { quality } = {}) {
  const t0 = performance.now(), T = { t: t0 }, lap = k => { const n = performance.now(); T[k] = (T[k] ?? 0) + Math.round(n - T.t); T.t = n; }, { interactables, events, materials } = ctx, colliders = ctx.level.colliders, low = quality?.tier === 'low';
  const group = new THREE.Group(); group.name = 'props';
  const aniso = low ? 2 : 4;

  /* ---------- load ---------- */
  progress.total++;
  const clothJob = fetch(url('assets/models/cloth.json')).then(r => { if (!r.ok) throw new Error('cloth ' + r.status); return r.json(); }).finally(() => { progress.done++; });
  const [scanMats, scans] = await Promise.all([scanMaterials(quality), loadModel('scans')]), models = bagsFromScans(scans.scene);
  lap('load'); const papers = makePapers({ anisotropy: aniso }), films = makeFilms({ anisotropy: aniso });
  M.setAtlases(papers.uv, films.uv, await clothJob);
  const shared = makeMaterials(materials, papers, films), mat = k => scanMats[k] ?? shared(k), proxyMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, name: 'props_proxy' });

  const meshOf = (key, part, cast = true) => { const m = new THREE.Mesh(toGeometry(part), mat(key)), clear = m.material.transparent; m.name = key; m.castShadow = cast && !NO_CAST.test(key); m.receiveShadow = true; if (clear) m.renderOrder = key === 'x:stain' ? 1 : 3; return m; };
  const objectOf = (bag, name, cast = true) => { const g = new THREE.Group(); g.name = name; for (const [k, p] of bag.parts) g.add(meshOf(k, p, cast)); return g; };
  const still = o => { o.updateMatrixWorld(true); o.traverse(c => { c.matrixAutoUpdate = false; }); return o; };

  lap('papers');
  /* ---------- furnish, shade, merge ---------- */
  const cells = [], movers = {}, lockers = [], quad = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  for (const def of cellList()) {
    const c = new Cell(def.id, def.room, def.rect, models, colliders);
    try { furnish[def.room]?.(c, def.part); } catch (e) { console.error('props room', def.id, e); }
    lap('build'); const vox = new Voxels(def.rect, quality?.tier === 'high' ? 14 : low ? 7 : 10);
    for (const [k, p] of c.big.parts) if (!NO_CAST.test(k)) vox.addPart(p); for (const [k, p] of c.small.parts) if (!NO_CAST.test(k)) vox.addPart(p, 0.8);
    const world = (c.movers ?? []).map(m => { const b = new Bag(); b.add(m.bag, trs(m.x, m.y, m.z, m.yaw)); if (m.name !== 'ball') for (const p of b.parts.values()) vox.addPart(p, 0.7); return b; });
    for (const p of c.big.parts.values()) vox.shade(p); for (const p of c.small.parts.values()) vox.shade(p);
    lap('shade'); const g = new THREE.Group(), big = new THREE.Group(), small = new THREE.Group(); g.name = def.id; big.name = 'big'; small.name = 'small'; g.add(big, small);
    for (const [k, p] of c.big.parts) big.add(meshOf(k, p, false)); const px = shadowProxy([...c.big.parts].filter(([k]) => !NO_CAST.test(k) && !/^x:/.test(k)).map(([, p]) => p), proxyMat); if (px) big.add(px); for (const [k, p] of c.small.parts) small.add(meshOf(k, p, false));
    lap('mesh'); const fl = new THREE.Mesh(quad, new THREE.MeshBasicMaterial({ map: vox.floorTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, name: 'floor_shadow' }));
    fl.position.set(def.rect[0] + vox.nx * 0.03125, 0.0095, def.rect[1] + vox.nz * 0.03125); fl.scale.set(vox.nx * 0.0625, 1, vox.nz * 0.0625); fl.renderOrder = 2; fl.name = 'floor_shadow'; big.add(fl);
    lap('floor'); still(g); group.add(g); Object.assign(c, { g, bigG: big, smallG: small }); cells.push(c);
    (c.movers ?? []).forEach((m, i) => { const b = new Bag(); b.add(m.bag); for (const [k, p] of world[i].parts) { vox.shade(p); b.parts.get(k).c = p.c; } const o = objectOf(b, m.name); o.position.set(m.x, m.y, m.z); o.rotation.y = m.yaw; g.add(o); movers[m.name] = { o, home: o.position.clone(), yaw: m.yaw, cell: c }; });
    for (const l of c.lockers ?? []) lockers.push({ ...l, cell: c });
    lap('mesh'); await breathe(); lap('wait');
  }
  const cellAt = (x, z) => cells.find(c => x >= c.rect[0] && x < c.rect[2] && z >= c.rect[1] && z < c.rect[3]);

  /* ---------- hiding places ---------- */
  const leafCache = new Map(), hides = lockers.map(({ a, tint, cell }) => {
    const key = tint.join(); if (!leafCache.has(key)) leafCache.set(key, [M.lockerDoor(tint, 1, false), M.lockerDoor(tint, -1, true)].map(b => [...b.parts].map(([k, p]) => [k, toGeometry(p)])));
    const root = new THREE.Group(), [x, , z] = a.pos, fx = -Math.sin(a.yaw), fz = -Math.cos(a.yaw);
    const leaves = leafCache.get(key).map((parts, i) => { const g = new THREE.Group(); for (const [k, geo] of parts) { const m = new THREE.Mesh(geo, mat(k)); m.castShadow = k === 'enamel_white'; m.receiveShadow = true; g.add(m); } g.position.set((i ? 1 : -1) * (M.LOCKER.w / 2 - 0.012), 0, M.LOCKER.d / 2 - 0.004); root.add(g); return g; });
    root.position.set(x, 0, z); root.rotation.y = a.yaw + Math.PI; root.name = a.id; cell.g.add(root); let open = -1;
    const hide = { id: a.id, room: a.room, position: new THREE.Vector3(x + fx * 0.3, 1.25, z + fz * 0.3), yaw: a.yaw, inside: new THREE.Vector3(x - fx * 0.10, 1.50, z - fz * 0.10), exit: new THREE.Vector3(x + fx * 0.86, 0, z + fz * 0.86), object: root,
      setOpen(v) { v = Math.max(0, Math.min(1, v)); if (v === open) return; open = v; leaves[0].rotation.y = -v * 1.85; leaves[1].rotation.y = v * 1.70; } };
    hide.setOpen(0);
    interactables.add({ id: a.id, position: hide.position, radius: 1.8, prompt: () => 'Hide', enabled: () => !ctx.player?.hidden && (ctx.state?.phase ?? 'play') === 'play', use: () => ctx.player?.enterHide(hide) });
    return hide;
  });

  /* ---------- pickups ---------- */
  const pickups = new Map(), glints = [], bags = { fuse: M.fuse(), battery: M.battery(), key: M.key() };
  const spot = (s, f, t) => { const d = new Uint8Array(s * s * 4), c = (s - 1) / 2; for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) f(d, (y * s + x) * 4, (x - c) / c, (y - c) / c); const q = new THREE.DataTexture(d, s, s); q.magFilter = q.minFilter = THREE.LinearFilter; q.needsUpdate = true; return q; };
  const blob = new THREE.MeshBasicMaterial({ map: spot(32, (d, o, a, b) => { d[o + 3] = 210 * Math.pow(1 - Math.min(1, Math.hypot(a, b)), 1.4); }), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, name: 'blob' });
  const shadowUnder = (o, w, d, y) => { const s = new THREE.Mesh(quad, blob); s.scale.set(w, 1, d); s.position.y = y; s.renderOrder = 2; o.add(s); };
  const addPickup = (type, a, bag, { yaw = 0, lift = 0, prompt, shadow = null }) => {
    const o = objectOf(bag, a.id, false), cell = cellAt(a.pos[0], a.pos[2]); o.position.set(a.pos[0], a.surface ? a.surface + lift : a.pos[1], a.pos[2]); if (shadow) shadowUnder(o, shadow[0], shadow[1], 0.0015 - lift); o.rotation.y = yaw; cell.g.add(o);
    const position = new THREE.Vector3(a.pos[0], a.surface ? a.surface + 0.03 : a.pos[1], a.pos[2]); let taken = false;
    const p = { id: a.id, type, object: o, position, get taken() { return taken; }, take(quiet = false) { if (type !== 'note') { if (taken) return; taken = true; o.visible = false; interactables.remove(a.id); const g = glints.find(q => q.id === a.id); if (g) g.on = false; } if (!quiet) events.emit('pickup', { id: a.id, type }); } };
    interactables.add({ id: a.id, position, radius: type === 'note' ? 1.7 : 1.9, prompt: () => prompt, enabled: () => !taken && !ctx.player?.hidden, use: () => p.take() });
    pickups.set(a.id, p); if (type !== 'note') glints.push({ id: a.id, x: position.x, y: position.y, z: position.z, on: true, ph: glints.length * 1.7 });
  };
  const yawFuse = { fuse_wardA: 0.5, fuse_childrens: -0.4, fuse_morgue: 1.2, fuse_pharmacy: 0.3 };
  for (const a of anchors.fuses) addPickup('fuse', a, bags.fuse, { yaw: yawFuse[a.id] ?? 0.4, lift: 0.0162, prompt: 'Take the fuse', shadow: [0.17, 0.075] });
  for (const a of anchors.keys) addPickup('key', a, bags.key, { yaw: 0.7, lift: 0.001, prompt: 'Take the key', shadow: [0.13, 0.06] });
  anchors.batteries.forEach((a, i) => addPickup('battery', a, bags.battery, { yaw: 0.6 + i * 0.9, prompt: 'Take the batteries', shadow: [0.12, 0.12] }));
  const noteBag = { rules: () => M.rulesFrame(), register: () => M.openBook('register', 0.60, 0.41, { thick: 0.034 }), switchlog: () => M.clipboard('switchlog'), casefile: () => M.folder('casefile'), drawing: () => M.sheetOf('drawing', 0.34, 0.256, 0.008), theatre: () => M.sheetOf('theatre', 0.21, 0.282, 0.012), diary: () => M.openBook('diary', 0.29, 0.20, { thick: 0.02 }), toetag: () => M.sheetOf('toetag', 0.13, 0.066, 0.003) };
  const yawNote = { register: Math.PI / 2, switchlog: Math.PI + 0.12, casefile: Math.PI / 2 + 0.1, drawing: Math.PI / 2 - 0.15, theatre: 0.35, diary: Math.PI + 0.12, toetag: 0.25 };
  for (const a of anchors.notes) addPickup('note', a, noteBag[a.id]?.() ?? M.sheetOf('form3', 0.21, 0.29, 0.01), { yaw: a.wall ? Math.atan2(a.wall[0], a.wall[2]) : yawNote[a.id] ?? 0, prompt: a.id === 'toetag' ? 'Read the tag' : a.id === 'drawing' ? 'Look at the drawing' : 'Read' });

  // a small warm catch-light on things worth picking up, only when the torch is near and roughly on them
  const gpos = new Float32Array(glints.length * 3), gcol = new Float32Array(glints.length * 3); glints.forEach((g, i) => { gpos[i * 3] = g.x; gpos[i * 3 + 1] = g.y + 0.012; gpos[i * 3 + 2] = g.z; });
  const ggeo = new THREE.BufferGeometry(); ggeo.setAttribute('position', new THREE.BufferAttribute(gpos, 3)); const gattr = new THREE.BufferAttribute(gcol, 3).setUsage(THREE.DynamicDrawUsage); ggeo.setAttribute('color', gattr);
  const star = spot(32, (d, o, a, b) => { const r = Math.hypot(a, b), v = Math.max(0, 1 - r) ** 2 * 0.35 + (Math.exp(-Math.abs(a) * 16) * Math.max(0, 1 - Math.abs(b)) ** 2 + Math.exp(-Math.abs(b) * 16) * Math.max(0, 1 - Math.abs(a)) ** 2) * 0.8; d[o] = d[o + 1] = d[o + 2] = Math.min(255, v * 255); d[o + 3] = 255; });
  const glintPts = new THREE.Points(ggeo, new THREE.PointsMaterial({ map: star, size: 0.075, sizeAttenuation: true, vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, name: 'glint' })); glintPts.name = 'glints'; glintPts.frustumCulled = false; glintPts.renderOrder = 6; group.add(glintPts);

  /* ---------- fuse board ---------- */
  const fbA = anchors.fuseBox, fb = new THREE.Group(); fb.name = 'fuse_board'; fb.position.set(fbA.pos[0] - fbA.normal[0] * 0.038, fbA.pos[1], fbA.pos[2] - fbA.normal[2] * 0.038); fb.rotation.y = Math.atan2(fbA.normal[0], fbA.normal[2]);
  fb.add(objectOf(M.fuseBoard(), 'board')); const lever = objectOf(M.knifeLever(), 'lever'); lever.position.set(0.18, -0.142, 0.062); fb.add(lever);
  const slots = [0, 1, 2, 3].map(i => { const [x, y] = M.fuseSlot(i), o = objectOf(bags.fuse, 'slot' + i); o.position.set(x, y, 0.088); o.rotation.z = Math.PI / 2; o.visible = false; fb.add(o); return o; }); cellAt(fbA.pos[0] - 0.5, fbA.pos[2]).g.add(fb);
  let leverV = 0, leverNow = 0, installed = 0; const slotT = [1, 1, 1, 1], setLeverAngle = v => { lever.rotation.x = (1 - v) * 1.05; }; setLeverAngle(0);
  const fuseBox = { object: fb, setInstalled(n) { for (let i = 0; i < 4; i++) { if (i < n && !slots[i].visible) slotT[i] = 0; slots[i].visible = i < n; } installed = n; }, setLever(v) { leverV = Math.max(0, Math.min(1, v)); }, get installed() { return installed; } };

  /* ---------- generator ---------- */
  const gen = movers.genset?.o ?? new THREE.Group(), genHome = gen.position.clone(), fan = objectOf(M.genFan(), 'fan', false), fly = objectOf(M.genFlywheel(), 'flywheel', false), dial = new THREE.Group(), needle = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.036, 0.001).translate(0, 0.016, 0), new THREE.MeshBasicMaterial({ color: 0x0a0806 }));
  fan.position.set(-0.90, 0.62, 0); fly.position.set(0.335, 0.53, 0); dial.position.set(1.194, 1.23, 0.21); dial.rotation.y = Math.PI / 2; needle.position.set(-0.12, 0, 0.002); needle.rotation.z = 2.2; dial.add(needle); gen.add(fan, fly, dial);
  let running = false, rev = 0; const genCell = movers.genset?.cell, generator = { object: gen, setRunning(on) { running = !!on; }, get running() { return running; } };

  /* ---------- wheelchair, rat ---------- */
  const CH = { x: 26.1, z: 21.6, yaw: -Math.PI / 2 + 0.12 }, chair = new THREE.Group(); chair.name = 'wheelchair'; if (models.wheelchair) { const b = new Bag(); b.add(models.wheelchair, null, { tint: TONE.wheelchair }); const v = new Voxels([-1, -1, 1, 1]); for (const p of b.parts.values()) { v.addPart(p, 0.7); v.shade(p); } chair.add(objectOf(b, 'chair')); } shadowUnder(chair, 1.15, 1.35, 0.0105);
  chair.position.set(CH.x, 0, CH.z); chair.rotation.y = CH.yaw; group.add(chair); const chairCol = { minx: 0, maxx: 0, minz: 0, maxz: 0, h: 1.05, prop: true, moves: true }, chairBox = () => { const r = 0.43; chairCol.minx = chair.position.x - r; chairCol.maxx = chair.position.x + r; chairCol.minz = chair.position.z - r; chairCol.maxz = chair.position.z + r; }; chairBox(); colliders.push(chairCol);
  const rat = new THREE.Group(); rat.name = 'rat'; if (models.ph_rat) rat.add(objectOf(models.ph_rat, 'rat')); rat.scale.setScalar(1.35); rat.visible = false; group.add(rat);

  /* ---------- scares ---------- */
  const live = new Map(), ease = t => t * t * (3 - 2 * t), clamp01 = t => Math.max(0, Math.min(1, t)), mv = movers;
  const scares = {
    // the empty chair rolls three metres west along the corridor, drifts to the north wall and turns
    wheelchair: { d: 4.6, at: () => chair.position, step(t) { const k = ease(t); chair.position.set(CH.x - 2.75 * k, Math.abs(Math.sin(t * 40)) * 0.002 * (1 - t), CH.z - 0.95 * ease(clamp01((t - 0.25) / 0.75))); chair.rotation.y = CH.yaw - 0.12 * k + 1.15 * ease(clamp01((t - 0.55) / 0.45)); chairBox(); }, end() { ctx.nav?.rebuild?.(); } },
    // Ward A: the middle curtain of the screen lifts as if somebody walked past it
    swing_bed_curtain: { d: 3.2, at: () => mv.curtain?.home, step(t) { if (mv.curtain) mv.curtain.o.rotation.x = Math.sin(t * 13) * 0.24 * Math.exp(-t * 2.6) * Math.min(1, t * 9); }, end() { if (mv.curtain) mv.curtain.o.rotation.x = 0; } },
    // children's ward: the rocking chair starts by itself and dies down
    rocking_chair: { d: 9, at: () => mv.rocker?.home, step(t) { const m = mv.rocker; if (!m) return; const a = Math.sin(t * 34) * 0.17 * Math.exp(-t * 2.4) * Math.min(1, t * 8); m.o.rotation.set(a, m.yaw, 0, 'YXZ'); m.o.position.y = Math.abs(a) * 0.02; }, end() { const m = mv.rocker; if (m) m.o.rotation.set(0, m.yaw, 0); } },
    // children's ward: the ball rolls out from under the cots
    ball: { d: 3.4, at: () => mv.ball?.home, step(t) { const m = mv.ball; if (!m) return; const k = 1 - (1 - t) ** 2; m.o.position.set(m.home.x + 1.3 * k, 0, m.home.z - 1.5 * k); m.o.rotation.y = m.yaw + k * 6; } },
    // mortuary: the open drawer slides out another hand's width
    morgue_drawer: { d: 1.5, at: () => mv.drawer?.home, step(t) { if (mv.drawer) mv.drawer.o.position.x = mv.drawer.home.x - 0.2 * ease(t); } },
    // a rat runs along the skirting of the south corridor
    rat: { d: 2.6, at: () => rat.position, step(t) { rat.visible = t < 0.995; rat.position.set(18.7 - 5.6 * t, Math.abs(Math.sin(t * 60)) * 0.008, 21.0 + 0.05 * Math.sin(t * 17)); rat.rotation.y = -Math.PI / 2 + 0.2 * Math.cos(t * 17); }, end() { rat.visible = false; } },
  };
  function moveScare(name) { const s = scares[name]; if (!s || live.has(name)) return false; live.set(name, { s, t: 0 }); s.step(0); events.emit('scare', { name, position: (s.at() ?? chair.position).clone() }); return true; }

  /* ---------- light box ---------- */
  const filmMat = films.material; let filmGlow = 0; events.on('power', ({ on }) => { filmGlow = on ? 1 : 0; if (!on) filmMat.emissiveIntensity = 0; });

  /* ---------- visibility ---------- */
  const glazed = new Set(doorDefs.filter(d => d.kind === 'arch' || d.kind === 'double').map(d => d.id)), seen = new Set(), reach = quality?.drawDist ?? 45, near = low ? 6 : SMALL_FAR; let camX = anchors.playerStart.pos[0], camZ = anchors.playerStart.pos[2];
  const see = id => { seen.add(id); if (rooms[id]?.corridor) for (const k in rooms) if (rooms[k].corridor) seen.add(k); };
  function setVisibleFrom(x, z) {
    camX = x; camZ = z; let vis = ctx.level.visibleRooms;
    if (!vis) { seen.clear(); vis = seen; see(roomAt(x, z) ?? 'lobby'); for (let i = 0; i < 2; i++) for (const d of doorDefs) if (d.b && (glazed.has(d.id) || ctx.level.doors?.get?.(d.id)?.isOpen)) { if (seen.has(d.a) && !seen.has(d.b)) see(d.b); else if (seen.has(d.b) && !seen.has(d.a)) see(d.a); } }
    for (const c of cells) { const d = Math.hypot(Math.max(c.rect[0] - x, 0, x - c.rect[2]), Math.max(c.rect[1] - z, 0, z - c.rect[3])); c.g.visible = vis.has(c.room) && d < reach; c.smallG.visible = d < near; }
    chair.visible = vis.has('corridorS');
  }

  /* ---------- per frame ---------- */
  let time = 0; const cam = ctx.camera, dir = new THREE.Vector3();
  function update(dt) {
    time += dt;
    for (const [name, l] of live) { l.t = Math.min(1, l.t + dt / l.s.d); l.s.step(l.t); if (l.t >= 1) { l.s.end?.(); live.delete(name); } }
    if (leverNow !== leverV) { const s = dt * 5.5; leverNow = Math.abs(leverV - leverNow) <= s ? leverV : leverNow + Math.sign(leverV - leverNow) * s; setLeverAngle(leverNow * leverNow); }
    for (let i = 0; i < 4; i++) if (slotT[i] < 1) { slotT[i] = Math.min(1, slotT[i] + dt * 4); slots[i].position.z = 0.088 + (1 - slotT[i]) ** 2 * 0.12; }
    const goal = running ? 1 : 0; if (rev !== goal) rev += Math.sign(goal - rev) * Math.min(Math.abs(goal - rev), dt * (running ? 0.35 : 0.22));
    if (rev > 0.001 && genCell?.g.visible) { fan.rotation.x += dt * 46 * rev; fly.rotation.x += dt * 38 * rev; const s = 0.0035 * Math.sin(rev * Math.PI * 0.5) * (rev < 0.98 ? 1.9 : 1); gen.position.set(genHome.x + Math.sin(time * 87) * s, Math.abs(Math.sin(time * 71)) * s, genHome.z + Math.cos(time * 93) * s * 0.7); needle.rotation.z = 2.2 - 3.3 * rev + Math.sin(time * 31) * 0.05; }
    if (filmGlow > 0) filmMat.emissiveIntensity = 0.55 + 0.05 * Math.sin(time * 50) + (Math.sin(time * 3.1) * Math.sin(time * 7.7) > 0.86 ? -0.4 : 0);
    if (cam) {                                                                                        // catch-lights
      cam.getWorldDirection(dir); const torch = ctx.player ? ctx.player.torchOn : true; let any = false;
      for (let i = 0; i < glints.length; i++) { const g = glints[i]; let v = 0; if (g.on && torch) { const dx = g.x - cam.position.x, dy = g.y - cam.position.y, dz = g.z - cam.position.z, d = Math.hypot(dx, dy, dz); if (d < 7.5 && d > 0.5) { const a = (dx * dir.x + dy * dir.y + dz * dir.z) / d; if (a > 0.86) { v = (a - 0.86) / 0.14 * Math.min(1, (7.5 - d) / 2.5) * (0.10 + 0.55 * Math.max(0, Math.sin(time * 1.35 + g.ph)) ** 10); any = true; } } } gcol[i * 3] = v; gcol[i * 3 + 1] = v * 0.80; gcol[i * 3 + 2] = v * 0.52; }
      if (any || glintPts.visible) { gattr.needsUpdate = true; glintPts.visible = any; }
    }
  }
  ctx.scene?.add(group); setVisibleFrom(camX, camZ);
  const stats = () => { let tris = 0, meshes = 0; group.traverse(o => { if (o.isMesh) { meshes++; tris += (o.geometry.index?.count ?? 0) / 3; } }); return { meshes, tris: Math.round(tris) }; };
  return { group, hides, pickups, fuseBox, generator, setVisibleFrom, update, moveScare, scares: Object.keys(scares), cells, chair, stats, buildMs: Math.round(performance.now() - t0), timing: T };
}

// Runs in Node, no browser: node tests/player-logic.mjs
// Collision, doorways, moving doors, stamina, battery, hiding and using things, on the real floor plan and the real player.
import assert from 'node:assert/strict';
globalThis.matchMedia ??= () => ({ matches: false }); globalThis.location ??= { search: '' };
const { Mover, FEEL, stepStamina, stepBattery, createPlayer } = await import('../src/player.js');
const L = await import('../src/layout.js');
const { Events } = await import('../src/core/events.js');
const { Interactables } = await import('../src/core/interact.js');
const { rng } = await import('../src/core/rng.js');
const { PerspectiveCamera, Vector3 } = await import('three');
const walls = L.wallColliders(), r = rng('walk'), R = FEEL.radius;
const wallDepth = (x, z) => { let d = -1; for (const b of walls) { const dx = x - Math.max(b.minx, Math.min(b.maxx, x)), dz = z - Math.max(b.minz, Math.min(b.maxz, z)); d = Math.max(d, R - Math.hypot(dx, dz)); } return d; };
let n = 0; const test = (name, f) => { const out = f(); n++; console.log('ok  ' + name + (out ? '  (' + out + ')' : '')); };

test('random walks at every speed and frame rate never enter a wall or leave the building', () => {
  let worst = 0, steps = 0; const seen = new Set();
  for (let w = 0; w < 60; w++) {
    const m = new Mover(), [sx, sz] = L.anchors.patrol[w % L.anchors.patrol.length]; m.place(sx, sz); if (wallDepth(sx, sz) > 0) continue;
    let a = r() * 6.28; const dt = [1 / 120, 1 / 60, 1 / 30, 1 / 12][w % 4], v = [1.9, 4.3, 9, 30][(w >> 2) % 4];   // 30 m/s: far faster than anything in the game
    for (let i = 0; i < 3000; i++, steps++) {
      if (r() < 0.03) a = r() * 6.28; m.vx = Math.cos(a) * v; m.vz = Math.sin(a) * v; m.step([walls], dt);
      worst = Math.max(worst, wallDepth(m.x, m.z)); const id = L.roomAt(m.x, m.z); if (id) seen.add(id);
      assert(m.x > -0.2 && m.x < 44.2 && m.z > -0.2, `outside at ${m.x},${m.z}`);
      if (m.z > 31.5) m.place(sx, sz); }
  }
  assert(worst < 2e-3, 'deepest ' + worst); return `${steps} steps, deepest ${worst.toExponential(1)} m, rooms visited ${seen.size}/18`;
});

test('every doorway can be walked and sprinted through, both ways, also off-centre and at an angle', () => {
  let c = 0;
  for (const d of L.doors) for (const dir of [1, -1]) for (const off of [-0.45, 0, 0.45]) for (const slant of [-0.35, 0, 0.35]) for (const v of [0.95, 4.3]) {
    if (d.id === 'front' && dir > 0 === false) continue;
    const m = new Mover(), side = d.w / 2 * off * 1.4; const s = [d.c + side - slant * 1.0, d.at - dir * 1.0]; d.axis === 'x' ? m.place(s[0], s[1]) : m.place(s[1], s[0]);
    if (wallDepth(m.x, m.z) > 0) continue;
    for (let i = 0; i < 240; i++) {
      const u = d.axis === 'x' ? m.x : m.z, w = d.axis === 'x' ? m.z : m.x; if ((w - d.at) * dir > 0.6) break;
      let du = i < 40 ? slant : (d.c - u) * 0.8, l = Math.hypot(du, 1); const vu = du / l * v, vw = dir / l * v; if (d.axis === 'x') { m.vx = vu; m.vz = vw; } else { m.vz = vu; m.vx = vw; } m.step([walls], 1 / 30);
    }
    const w = d.axis === 'x' ? m.z : m.x; assert((w - d.at) * dir > 0.5, `${d.id} dir ${dir} off ${off} slant ${slant} v ${v} stopped at ${(w - d.at).toFixed(2)}`); c++;
  }
  return c + ' passes';
});

test('leaning into a corner is perfectly still', () => {
  const m = new Mover(); m.place(1, 7); let jitter = 0, px = 0, pz = 0;
  for (let i = 0; i < 300; i++) { m.vx = -1.6; m.vz = -1.1; m.step([walls], 1 / 60); if (i > 100) jitter = Math.max(jitter, Math.abs(m.x - px) + Math.abs(m.z - pz)); px = m.x; pz = m.z; }
  assert(jitter < 1e-6, 'moved ' + jitter); assert(Math.abs(m.x - 0.38) < 1e-3 && Math.abs(m.z - 6.38) < 1e-3);
});

test('sliding along a wall keeps its speed and does not catch on the joins between wall pieces', () => {
  const m = new Mover(); m.place(12.5, 8.6); let slow = 9;
  for (let i = 0; i < 300 && m.x < 19; i++) { const x = m.x; m.vx = 1.9; m.vz = -0.6; m.step([walls], 1 / 60); slow = Math.min(slow, (m.x - x) * 60); }
  assert(slow > 1.88, 'slowest ' + slow); return 'slowest ' + slow.toFixed(3) + ' m/s';
});

test('a gap narrower than the body holds still instead of shaking', () => {
  const gap = [{ minx: 0, maxx: 2, minz: 0, maxz: 1, h: 1 }, { minx: 0, maxx: 2, minz: 1.4, maxz: 2.4, h: 1 }], m = new Mover(); m.place(-0.6, 1.2); let j = 0, p = 0;
  for (let i = 0; i < 200; i++) { m.vx = 1.9; m.vz = 0; m.step([gap], 1 / 60); if (i > 100) j = Math.max(j, Math.abs(m.x - p)); p = m.x; } assert(j < 1e-5, 'jitter ' + j); assert(m.x < 0.1);
});

test('a door leaf that swings into the player, or shuts on them, never traps them', () => {
  for (const d of L.doors.filter(d => d.kind !== 'arch' && d.id !== 'front')) for (const push of [1, -1]) {
    const leaf = d.axis === 'x' ? { minx: d.c - d.w / 2, maxx: d.c + d.w / 2, minz: d.at - 0.04, maxz: d.at + 0.04, h: 2.1 } : { minz: d.c - d.w / 2, maxz: d.c + d.w / 2, minx: d.at - 0.04, maxx: d.at + 0.04, h: 2.1 };
    const m = new Mover(); d.axis === 'x' ? m.place(d.c, d.at + 0.05 * push) : m.place(d.at + 0.05 * push, d.c); let t = 0;
    for (; t < 200; t++) { if (d.axis === 'x') { m.vz = push * 1.9; m.vx = 0; } else { m.vx = push * 1.9; m.vz = 0; } m.step([walls, [leaf]], 1 / 60); if (m.depth(leaf, m.x, m.z) <= 0) break; }
    assert(t < 60, d.id + ' stuck'); assert(wallDepth(m.x, m.z) < 2e-3);
    for (let i = 0; i < 60; i++) { if (d.axis === 'x') m.vz = -push * 4.3; else m.vx = -push * 4.3; m.step([walls, [leaf]], 1 / 60); }
    const w = d.axis === 'x' ? m.z : m.x; assert((w - d.at) * push > 0.3, d.id + ' walked through the shut door');
  }
  // a leaf swept over a standing player beside a wall
  const m = new Mover(), leaf = { minx: 20, maxx: 21, minz: 8.1, maxz: 8.2, h: 2.1 }; m.place(20.4, 8.5);
  for (let i = 0; i < 120; i++) { leaf.maxz = 8.2 + Math.min(1, i / 40) * 0.9; m.step([walls, [leaf]], 1 / 60); assert(wallDepth(m.x, m.z) < 2e-3); } assert(m.depth(leaf, m.x, m.z) < 0.013);
});

test('stamina: about 5 s of sprint, then tired until it recovers', () => {
  const s = { stamina: 1, rest: 0, exhausted: false }; let t = 0; while (!s.exhausted) { stepStamina(s, 1 / 60, true, 4.3); t += 1 / 60; } assert(t > 4.8 && t < 5.2);
  let q = 0; while (s.exhausted) { stepStamina(s, 1 / 60, false, 1.5); q += 1 / 60; } assert(q > 2 && q < 4.5); while (s.stamina < 1) { stepStamina(s, 1 / 60, false, 0); q += 1 / 60; } return `${t.toFixed(1)} s to empty, ${q.toFixed(1)} s to full`;
});

test('battery: about 4 min of light, goes out, creeps back a little', () => {
  const b = { battery: 1, torchOn: true, offTime: 0 }; let t = 0, ev; while (!ev) { ev = stepBattery(b, 1 / 30); t += 1 / 30; } assert.equal(ev, 'dead'); assert(!b.torchOn && t > 235 && t < 245);
  for (let i = 0; i < 40 * 30; i++) stepBattery(b, 1 / 30); assert(b.battery > 0.04 && b.battery <= 0.06); return t.toFixed(0) + ' s';
});

/* the whole player with a pretend game round it */
const make = () => {
  const said = [], down = new Set(), held = new Set(), log = [];
  const ctx = { events: new Events(), interactables: new Interactables(), camera: new PerspectiveCamera(68, 16 / 9, 0.05, 70), state: { phase: 'play', power: false }, level: { colliders: [...walls] },
    input: { move: { x: 0, y: 0 }, look: { dx: 0, dy: 0 }, enabled: true, usingTouch: false, pressed: a => down.has(a), held: a => held.has(a), tap: null, takeTap() { const t = this.tap; this.tap = null; return t; } },
    ui: { prompt: t => said.push(t), marker() {}, setBattery() {}, holdProgress() {} } };
  for (const e of ['step', 'noise', 'torch', 'hide']) ctx.events.on(e, d => log.push([e, { ...d }]));
  const p = ctx.player = createPlayer(ctx); const run = (s, dt = 1 / 60) => { for (let i = 0; i < s / dt; i++) { p.update(dt); down.clear(); } };
  return { ctx, p, run, down, held, said, log };
};

test('walking has weight, steps land on the stride, and noise grows from crouch to sprint', () => {
  const { ctx, p, run, held, down, log } = make(); p.spawn([9.5, 0, 9.5], -Math.PI / 2); ctx.input.move.y = 1;
  run(0.05); assert(p.velocity.x > 0.1 && p.velocity.x < 1, 'instant start'); run(3); assert(Math.abs(p.velocity.x - 1.9) < 0.02);
  const walk = log.filter(e => e[0] === 'step').length, loud = {}; assert(walk >= 5 && walk <= 8, 'steps ' + walk); loud.walk = log.findLast(e => e[0] === 'noise')[1].radius;
  held.add('sprint'); run(2); assert(p.velocity.x > 4.1); loud.sprint = log.findLast(e => e[0] === 'noise')[1].radius; held.clear(); down.add('crouch'); run(1.5); assert(p.crouching && p.velocity.x < 1 && Math.abs(p.eye.y - 0.95) < 0.05);
  loud.crouch = log.findLast(e => e[0] === 'noise')[1].radius; assert(loud.crouch < loud.walk && loud.walk < loud.sprint);
  ctx.input.move.y = 0; run(0.4); assert(Math.hypot(p.velocity.x, p.velocity.z) < 0.01); return JSON.stringify(loud, (k, v) => typeof v === 'number' ? +v.toFixed(1) : v);
});

test('nobody leaves by the front door before the power is back', () => {
  const { ctx, p, run } = make(); p.spawn([22, 0, 28.6], Math.PI); ctx.input.move.y = 1; run(4); assert(p.position.z < 30.75); ctx.state.power = true; run(1.5); assert(p.position.z > 31);
});

test('hiding: in, look out through the louvres, out again', () => {
  const { ctx, p, run, down, log, said } = make(); const h = L.anchors.hides[0], f = [-Math.sin(h.yaw), -Math.cos(h.yaw)];
  const hide = { id: h.id, yaw: h.yaw, position: new Vector3(...h.pos), inside: new Vector3(h.pos[0], 1.5, h.pos[2]), exit: new Vector3(h.pos[0] + f[0] * 0.75, 0, h.pos[2] + f[1] * 0.75), open: 0, setOpen(v) { this.open = v; } };
  p.spawn([hide.exit.x - 0.4, 0, hide.exit.z], 0); p.enterHide(hide); run(0.3); assert(hide.open > 0.5 && !p.hidden); run(1.1); assert(p.hidden === hide && hide.open === 0);
  assert(Math.abs(p.eye.x - hide.inside.x) < 0.03 && Math.abs(Math.sin(p.yaw - h.yaw)) < 0.01); ctx.input.look.dx = 3; run(0.02); assert(Math.abs(p.yaw - h.yaw) < 0.51); assert.equal(said.at(-1), 'Step out');
  down.add('use'); run(1.2); assert(!p.hidden && Math.hypot(p.position.x - hide.exit.x, p.position.z - hide.exit.z) < 0.05); assert.deepEqual(log.filter(e => e[0] === 'hide').map(e => e[1].inside), [true, false]);
});

test('using things: nearest in view, never through a wall, tap on the thing works', () => {
  const { ctx, p, run, down, said } = make(); let used = ''; const add = (id, x, y, z, o) => ctx.interactables.add({ id, position: new Vector3(x, y, z), prompt: () => id, use: () => { used = id; }, ...o });
  p.spawn([20, 0, 9.5], 0); add('note', 20.1, 1.0, 8.3); add('behind', 20, 1.2, 10.9); add('nextroom', 19.2, 1.3, 7.8);
  run(0.1); assert.equal(said.at(-1), 'note'); down.add('use'); run(0.05); assert.equal(used, 'note'); used = '';
  p.yaw = -0.9; ctx.interactables.remove('note'); run(0.05); assert.equal(said.at(-1), null);
  add('side', 20.75, 1.4, 8.3); p.yaw = 0.2; run(0.05); const q = new Vector3(20.75, 1.4, 8.3).project(ctx.camera); ctx.input.tap = { x: q.x, y: q.y }; run(0.05); assert.equal(used, 'side');
  used = ''; add('valve', 20, 1.5, 8.4, { hold: 0.5 }); ctx.interactables.remove('side'); p.yaw = 0; run(0.05); assert.equal(said.at(-1), 'valve');
});

test('lookAt turns the head the short way and resolves', () => { const { p, run } = make(); p.spawn([22, 0, 28], 0); let done = false; p.lookAt(new Vector3(22, 1.7, 36), 0.8).then(() => { done = true; }); run(0.9); assert(Math.abs(Math.abs(p.yaw) - Math.PI) < 0.02); queueMicrotask(() => assert(done)); });

test('the whole update is quick', () => { const { ctx, p, run } = make(); p.spawn([9.5, 0, 9.5], -1.2); ctx.input.move.y = 1; run(2); const t = performance.now(); run(100); const ms = (performance.now() - t) / 6000; assert(ms < 0.2); return ms.toFixed(4) + ' ms a frame'; });
console.log(`\n${n} passed`);

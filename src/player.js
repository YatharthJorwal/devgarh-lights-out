// The player's body: walking, collision, head motion, breathing, stamina, torch battery, hiding and using things.
// It owns the camera while the game is running. Pure parts (Mover, stepStamina, stepBattery) run in Node: tests/player-logic.mjs.
import { Vector3 } from 'three';
import { wallColliders, anchors } from './layout.js';
import { options } from './core/settings.js';

const PI = Math.PI, TAU = PI * 2;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const wrap = a => { a = (a + PI) % TAU; return a < 0 ? a + PI : a - PI; };
const toward = (v, to, step) => v < to ? Math.min(to, v + step) : Math.max(to, v - step);

/** Every number that decides how the body feels. */
export const FEEL = {
  radius: 0.28, eyeStand: 1.62, eyeCrouch: 0.95,
  walk: 1.9, crouch: 0.95, sprint: 4.3, tired: 1.5,
  accel: 8.5, sprintAccel: 6.2, decel: 10.5,
  sprintSeconds: 5, restDelay: 0.7, restStill: 6, restWalk: 9.5, tiredUntil: 0.28,
  batterySeconds: 240, batteryLow: 0.15,
  stride: { walk: 0.86, crouch: 0.66, sprint: 1.38, tired: 0.74 },
  noise: { walk: 4.2, crouch: 1.1, sprint: 11, tired: 5.5 },
  surface: { tile: 1, wood: 1.1, concrete: 0.95, wet: 1.3, glass: 1.9 },
};

/* ------------------------------------------------------------------ collision */
const WALL_H = 3;            // colliders this tall are walls: they never move and never give way
const SUBSTEP = 0.08;        // longest move per sub-step; far below the 0.2 m wall thickness

/** A circle that slides along axis-aligned boxes [{minx,minz,maxx,maxz,h}]. */
export class Mover {
  constructor(radius = FEEL.radius) {
    this.r = radius; this.x = this.z = this.vx = this.vz = this.safeX = this.safeZ = 0;
    this.near = []; this.count = 0; this.nx = this.nz = 0; this.blocked = false;
  }
  place(x, z) { this.x = this.safeX = x; this.z = this.safeZ = z; this.vx = this.vz = 0; }

  /** How deep a circle at (x,z) sits in box b (<= 0 is clear). Leaves the way out in this.nx, this.nz. */
  depth(b, x, z) {
    const dx = x - clamp(x, b.minx, b.maxx), dz = z - clamp(z, b.minz, b.maxz), d2 = dx * dx + dz * dz;
    if (d2 > 1e-12) { const d = Math.sqrt(d2); this.nx = dx / d; this.nz = dz / d; return this.r - d; }
    const w = x - b.minx, e = b.maxx - x, n = z - b.minz, s = b.maxz - z, m = Math.min(w, e, n, s);
    this.nx = m === w ? -1 : m === e ? 1 : 0; this.nz = this.nx ? 0 : m === n ? -1 : 1;
    return this.r + m;
  }

  /** Push out of everything nearby, deepest first. False when there is no room to stand here. */
  settle(clip = true) {
    for (let i = 0; i < 8; i++) {
      let worst = 1e-5, nx = 0, nz = 0;
      for (let k = 0; k < this.count; k++) { const p = this.depth(this.near[k], this.x, this.z); if (p > worst) { worst = p; nx = this.nx; nz = this.nz; } }
      if (worst <= 1e-5) return true;
      this.x += nx * worst; this.z += nz * worst; this.blocked = true;
      if (clip) { const vn = this.vx * nx + this.vz * nz; if (vn < 0) { this.vx -= vn * nx; this.vz -= vn * nz; } }
    }
    for (let k = 0; k < this.count; k++) if (this.depth(this.near[k], this.x, this.z) > 2e-3) return false;
    return true;
  }

  hitsWall(world, x, z, slack = 0.03) { for (const b of world) if (b.h >= WALL_H && this.depth(b, x, z) > slack) return true; return false; }

  /** Move by the current velocity. `worlds` is a list of collider lists. */
  step(worlds, dt) {
    this.blocked = false;
    const reach = this.r + Math.hypot(this.vx, this.vz) * dt + 0.15, x0 = this.x, z0 = this.z;
    let n = 0, sx = 0, sz = 0;
    for (const w of worlds) for (const b of w) {
      if (b.maxx < x0 - reach || b.minx > x0 + reach || b.maxz < z0 - reach || b.minz > z0 + reach || b.h < 0.13) continue;
      // Something that is not a wall has moved into us (a door leaf, a rolling wheelchair). It must not trap us:
      // ignore it as an obstacle this frame and drift out of it instead.
      if (b.h < WALL_H && this.depth(b, x0, z0) > 0.012) { const p = this.wayOut(worlds, b); if (p) { sx += p[0]; sz += p[1]; } continue; }
      this.near[n++] = b;
    }
    this.count = n;
    if (sx || sz) { const l = Math.hypot(sx, sz), m = Math.min(l, 1.8 * dt) / l; this.advance(sx * m, sz * m, false); }
    const dx = this.vx * dt, dz = this.vz * dt, steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / SUBSTEP));
    for (let i = 0; i < steps; i++) { this.advance(this.vx * dt / steps, this.vz * dt / steps, true); if (!this.vx && !this.vz) break; }
    let bad = !Number.isFinite(this.x + this.z);
    for (let k = 0; !bad && k < n; k++) if (this.near[k].h >= WALL_H && this.depth(this.near[k], this.x, this.z) > 0.02) bad = true;
    if (bad) { this.x = this.safeX; this.z = this.safeZ; this.vx = this.vz = 0; } else { this.safeX = this.x; this.safeZ = this.z; }
  }

  advance(dx, dz, clip) {
    const x = this.x, z = this.z;
    this.x += dx; this.z += dz;
    if (this.settle(clip)) return;
    this.x = x + dx; this.z = z; if (this.settle(clip)) return;       // a gap too narrow for us: try one axis, then the other
    this.x = x; this.z = z + dz; if (this.settle(clip)) return;
    this.x = x; this.z = z; if (clip) this.vx = this.vz = 0;
  }

  /** Shortest way out of a moved box that does not lead into a wall. */
  wayOut(worlds, b) {
    const r = this.r + 0.005, w = this.x - (b.minx - r), e = b.maxx + r - this.x, n = this.z - (b.minz - r), s = b.maxz + r - this.z;
    let best = null, bd = 1e9;
    for (let i = 0; i < 4; i++) {
      const d = i === 0 ? w : i === 1 ? e : i === 2 ? n : s; if (d >= bd) continue;
      const dx = i === 0 ? -d : i === 1 ? d : 0, dz = i === 2 ? -d : i === 3 ? d : 0;
      let hit = false; for (const l of worlds) if (this.hitsWall(l, this.x + dx, this.z + dz)) { hit = true; break; }
      if (!hit) { bd = d; best = i; }
    }
    if (best === null) return null;
    out[0] = best === 0 ? -bd : best === 1 ? bd : 0; out[1] = best === 2 ? -bd : best === 3 ? bd : 0; return out;
  }
}
const out = [0, 0];

/* ------------------------------------------------------------------ stamina and battery */
/** s = {stamina, rest, exhausted}. Changes it in place. */
export function stepStamina(s, dt, running, speed) {
  if (running) { s.rest = 0; s.stamina = Math.max(0, s.stamina - dt / FEEL.sprintSeconds); if (s.stamina === 0) s.exhausted = true; return s; }
  s.rest += dt;
  if (s.rest > FEEL.restDelay) s.stamina = Math.min(1, s.stamina + dt / (speed < 0.3 ? FEEL.restStill : FEEL.restWalk));
  if (s.exhausted && s.stamina >= FEEL.tiredUntil) s.exhausted = false;
  return s;
}
/** s = {battery, torchOn, offTime}. Old zinc cells creep back a little when rested, so nobody is left in the dark for good. */
export function stepBattery(s, dt) {
  if (s.torchOn) { s.offTime = 0; s.battery = Math.max(0, s.battery - dt / FEEL.batterySeconds); if (s.battery === 0) { s.torchOn = false; return 'dead'; } }
  else { s.offTime += dt; if (s.battery < 0.06 && s.offTime > 4) s.battery = Math.min(0.06, s.battery + dt * 0.002); }
  return null;
}

/* ------------------------------------------------------------------ the player */
export function createPlayer(ctx) {
  const { camera, events, state } = ctx;
  camera.rotation.order = 'YXZ';
  const baseFov = camera.fov ?? 68;
  const body = new Mover();
  const own = [];                                    // colliders the body adds for itself
  const hasWalls = ctx.level?.colliders?.some(c => c.h >= WALL_H);
  if (!hasWalls) own.push(...wallColliders());
  // While the power is off nobody walks out of the front door, even in the seconds before it slams.
  const guard = { minx: anchors.exit.pos[0] - 1.6, maxx: anchors.exit.pos[0] + 1.6, minz: 30.95, maxz: 31.25, h: 4 };
  own.push(guard);
  const worlds = [ctx.level?.colliders ?? [], own];

  const P = {
    position: new Vector3(...anchors.playerStart.pos), eye: new Vector3(), velocity: new Vector3(),
    yaw: anchors.playerStart.yaw, pitch: 0, torchOn: false, battery: 1, torchLevel: 0, stamina: 1, exhausted: false, rest: 9, offTime: 0,
    crouching: false, sprinting: false, moving: false, hidden: null, hiding: false, noise: 0, inventory: new Set(), frozen: false, target: null,
    update, spawn, setTorch, addBattery, enterHide, leaveHide, lookAt, shake, fitCamera,
  };
  body.place(P.position.x, P.position.z);

  let crouch = 0, eyeH = FEEL.eyeStand, phase = 0.4, amp = 0, run = 0, tiredMix = 0, breath = 0, clock = 0, lean = 0, dip = 0, dipV = 0;
  let trauma = 0, traumaDrop = 1, turn = null, crouchDown = -1, holdT = 0, hideMove = null, hideYaw = 0, fovKick = 0, shownPrompt = null, flick = 1, flickT = 0, grabbed = 0;
  const fwd = new Vector3(), right = new Vector3(), tmp = new Vector3(), ray = new Vector3(), last = new Vector3();

  function spawn(pos, yaw = 0) {
    const x = pos.x ?? pos[0], z = pos.z ?? pos[2];
    body.place(x, z); P.position.set(x, 0, z); P.velocity.set(0, 0, 0);
    P.yaw = yaw; P.pitch = 0; P.crouching = P.sprinting = false; P.hidden?.setOpen?.(0); P.hidden = null; P.hiding = false; hideMove = null;
    crouch = amp = trauma = lean = dip = dipV = 0; phase = 0.4; P.stamina = 1; P.exhausted = false; P.noise = 0; eyeH = FEEL.eyeStand;
    turn?.done(); turn = null; writeCamera(0);
  }

  function setTorch(on) {
    on = !!on;
    if (on && P.battery <= 0.004) { if (P.torchOn) P.torchOn = false; events.emit('torch', { on: false, dead: true }); return; }
    if (on === P.torchOn) return;
    P.torchOn = on; events.emit('torch', { on });
  }
  function addBattery(v) { P.battery = clamp(P.battery + v, 0, 1); ctx.ui?.setBattery?.(P.battery, true); }

  /** Kick the camera. amount 0..1, dies away over `seconds`. */
  function shake(amount, seconds = 0.5) {
    if (amount < trauma * 0.6) return;
    trauma = Math.min(1, Math.max(trauma, amount)); traumaDrop = trauma / Math.max(0.05, seconds * 1.3);
    ctx.input?.rumble?.(amount, seconds);
  }

  /** Turn the head to a point. Resolves when it gets there, or when something else takes over. */
  function lookAt(pos, seconds = 0.8) {
    turn?.done();
    return new Promise(res => { turn = { p: new Vector3(pos.x ?? pos[0], pos.y ?? pos[1], pos.z ?? pos[2]), t: 0, d: Math.max(0.05, seconds), y0: P.yaw, p0: P.pitch, done: res }; });
  }

  /* ---------- hiding ---------- */
  const at = v => v?.isVector3 ? v : tmp.set(...v);
  function enterHide(hide) {
    if (P.hidden || hideMove || !hide) return;
    P.crouching = P.sprinting = false; body.vx = body.vz = 0;
    hideMove = { hide, dir: 1, t: 0, d: 1.25, x0: P.position.x, z0: P.position.z, y0: eyeH, yaw0: P.yaw, pitch0: P.pitch, told: false };
    P.hiding = true; ctx.ui?.prompt?.(shownPrompt = null);
  }
  function leaveHide() {
    const hide = P.hidden ?? hideMove?.hide; if (!hide) return;
    if (hideMove?.dir === -1) return;
    const wasIn = !!P.hidden, e = at(hide.exit);
    P.hidden = null; if (wasIn) events.emit('hide', { hide, inside: false });
    if (state.phase !== 'play' || !wasIn) { hide.setOpen?.(0); hideMove = null; P.hiding = false; body.place(e.x, e.z); P.position.set(e.x, 0, e.z); eyeH = FEEL.eyeStand; return; }
    hideMove = { hide, dir: -1, t: 0, d: 0.95, x0: P.position.x, z0: P.position.z, y0: eyeH, yaw0: P.yaw, pitch0: P.pitch, told: true };
    P.hiding = true; ctx.ui?.prompt?.(shownPrompt = null);
  }
  function stepHide(dt) {
    const m = hideMove, h = m.hide, inX = h.inside.x ?? h.inside[0], inY = h.inside.y ?? h.inside[1], inZ = h.inside.z ?? h.inside[2], exX = h.exit.x ?? h.exit[0], exZ = h.exit.z ?? h.exit[2];
    m.t += dt; const t = clamp(m.t / m.d, 0, 1);
    if (m.dir > 0) {
      h.setOpen?.(t < 0.72 ? smooth(t / 0.26) : 1 - smooth((t - 0.72) / 0.26));
      const a = smooth(t / 0.38), b = smooth((t - 0.3) / 0.46);                // to the front of the locker, then backwards in
      P.position.set(lerp(lerp(m.x0, exX, a), inX, b), 0, lerp(lerp(m.z0, exZ, a), inZ, b));
      eyeH = lerp(m.y0, inY, b); P.yaw = m.yaw0 + wrap(h.yaw - m.yaw0) * smooth((t - 0.12) / 0.6); P.pitch = lerp(m.pitch0, 0, smooth(t / 0.7));
      if (t > 0.74 && !m.told) { m.told = true; P.hidden = h; events.emit('hide', { hide: h, inside: true }); shake(0.12, 0.25); }
    } else {
      h.setOpen?.(t < 0.6 ? smooth(t / 0.4) : 1 - smooth((t - 0.6) / 0.38));
      const b = smooth((t - 0.22) / 0.6);
      P.position.set(lerp(m.x0, exX, b), 0, lerp(m.z0, exZ, b)); eyeH = lerp(m.y0, FEEL.eyeStand, b);
      P.yaw = m.yaw0 + wrap(h.yaw - m.yaw0) * smooth(t / 0.5) * 0.6;
    }
    if (t >= 1) { h.setOpen?.(0); hideMove = null; P.hiding = false; hideYaw = h.yaw; if (m.dir < 0) body.place(exX, exZ); }
  }

  /* ---------- using things ---------- */
  /** Is there a wall or a closed door between a and b? Boxes that hold the item itself (its locker, its door leaf) do not count. */
  function clearTo(a, b) {
    for (const w of worlds) for (const c of w) {
      if (c === guard) continue;
      if (c.h < WALL_H) { if (c.h < 1.35 || (b.x > c.minx - 0.35 && b.x < c.maxx + 0.35 && b.z > c.minz - 0.35 && b.z < c.maxz + 0.35)) continue; }
      const dx = b.x - a.x, dz = b.z - a.z; let t0 = 0, t1 = 0.985;
      if (Math.abs(dx) < 1e-9) { if (a.x < c.minx || a.x > c.maxx) continue; } else { const p = (c.minx - a.x) / dx, q = (c.maxx - a.x) / dx; t0 = Math.max(t0, Math.min(p, q)); t1 = Math.min(t1, Math.max(p, q)); }
      if (Math.abs(dz) < 1e-9) { if (a.z < c.minz || a.z > c.maxz) continue; } else { const p = (c.minz - a.z) / dz, q = (c.maxz - a.z) / dz; t0 = Math.max(t0, Math.min(p, q)); t1 = Math.min(t1, Math.max(p, q)); }
      if (t0 < t1) return false;
    }
    return true;
  }
  const where = it => typeof it.position === 'function' ? it.position() : it.position;
  /** Best usable thing along `dir`. The current one keeps a small lead so the prompt does not flutter between neighbours. */
  function pick(dir, minDot) {
    let win = null, best = -1;
    const items = ctx.interactables?.items; if (!items) return null;
    for (const it of items.values()) {
      const p = where(it); if (!p) continue;
      const dx = p.x - P.eye.x, dy = p.y - P.eye.y, dz = p.z - P.eye.z, len = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (len > it.radius + (it === P.target ? 0.08 : 0)) continue;
      const flat = Math.hypot(dx, dz), dot = len < 0.35 ? 1 : (dx * dir.x + dy * dir.y + dz * dir.z) / len;
      // Looking down at your feet is awkward on a phone, so judge low things mostly by heading.
      const head = flat < 0.05 ? 1 : (dx * dir.x + dz * dir.z) / (flat * (Math.hypot(dir.x, dir.z) || 1));
      const score = Math.max(dot, head * 0.9) - len * 0.035 + (it === P.target ? 0.035 : 0);
      if (dot < minDot * 0.62 || Math.max(dot, head * 0.93) < minDot || score <= best) continue;
      if (!it.enabled() || !clearTo(P.eye, p)) continue;
      best = score; win = it;
    }
    return win;
  }
  function use(it) { holdT = 0; ctx.ui?.holdProgress?.(0); it.use(ctx); }
  function interact(dt, input) {
    if (P.hidden) { say('Step out'); ctx.ui?.marker?.(null); P.target = null; if (input.pressed('use')) leaveHide(); return; }
    const it = P.target = pick(fwd, 0.76), text = it ? it.prompt?.() ?? 'Use' : null;
    say(text || null);
    if (it && text && ctx.ui?.marker) { last.copy(where(it)).project(camera); last.z < 1 ? ctx.ui.marker(last.x, last.y) : ctx.ui.marker(null); } else ctx.ui?.marker?.(null);
    const tap = input.takeTap?.();
    if (tap) {
      ray.set(tap.x, tap.y, 0.5).unproject(camera).sub(camera.position).normalize();
      let hit = pick(ray, 0.94);
      if (!hit && it) { const p = where(it); tmp.copy(p).sub(P.eye).normalize(); if (tmp.dot(ray) > 0.8) hit = it; }   // big things such as doors
      if (hit && !hit.hold) return use(hit);
    }
    if (!it || !text) { holdT = 0; return; }
    if (it.hold) { if (input.held('use')) { holdT += dt; ctx.ui?.holdProgress?.(clamp(holdT / it.hold, 0, 1)); if (holdT >= it.hold) use(it); } else if (holdT) { holdT = 0; ctx.ui?.holdProgress?.(0); } }
    else if (input.pressed('use')) use(it);
  }
  function say(text) { if (text !== shownPrompt) { shownPrompt = text; ctx.ui?.prompt?.(text); } }

  /* ---------- every frame ---------- */
  function update(dt) {
    dt = Math.min(dt, 0.1); clock += dt;
    const input = ctx.input, playing = state.phase === 'play', free = playing && !P.frozen && input?.enabled !== false;

    // look
    const lx = input?.look.dx ?? 0, ly = input?.look.dy ?? 0; if (input) input.look.dx = input.look.dy = 0;
    if (turn) {
      turn.t += dt; const k = smooth(turn.t / turn.d), dx = turn.p.x - P.position.x, dz = turn.p.z - P.position.z;
      P.yaw = turn.y0 + wrap(Math.atan2(-dx, -dz) - turn.y0) * k; P.pitch = lerp(turn.p0, clamp(Math.atan2(turn.p.y - eyeH, Math.hypot(dx, dz)), -1.2, 1.2), k);
      if (turn.t >= turn.d) { const f = turn.done; turn = null; f(); }
    } else if (free && !hideMove) {
      P.yaw -= lx; P.pitch = clamp(P.pitch - ly, -1.45, 1.45);
      if (P.hidden) { P.yaw = hideYaw + clamp(wrap(P.yaw - hideYaw), -0.5, 0.5); P.pitch = clamp(P.pitch, -0.35, 0.3); }
    }
    fwd.set(-Math.sin(P.yaw), 0, -Math.cos(P.yaw)); right.set(-fwd.z, 0, fwd.x);

    if (free) {
      if (input.pressed('torch')) setTorch(!P.torchOn);
      if (!P.hidden && !hideMove && input.pressed('crouch')) { P.crouching = !P.crouching; crouchDown = P.crouching && !input.usingTouch ? 0 : -1; }
      if (crouchDown >= 0) { if (input.held('crouch')) crouchDown += dt; else { if (crouchDown > 0.35) P.crouching = false; crouchDown = -1; } }   // a long press crouches only while held
    }

    // walk
    let speed = 0;
    if (hideMove) { stepHide(dt); P.velocity.set(0, 0, 0); P.sprinting = false; body.vx = body.vz = 0; }
    else if (!P.hidden) {
      const mx = free ? input.move.x : 0, my = free ? input.move.y : 0, mag = Math.min(1, Math.hypot(mx, my));
      const wantRun = free && input.held('sprint') && my > 0.35 && mag > 0.6;
      if (wantRun && P.crouching && !P.exhausted) P.crouching = false;
      P.sprinting = wantRun && !P.exhausted && !P.crouching && crouch < 0.6 && (P.sprinting ? P.stamina > 0 : P.stamina > 0.12);
      let top = P.crouching ? FEEL.crouch : P.sprinting ? FEEL.sprint : P.exhausted ? FEEL.tired : FEEL.walk;
      if (my < -0.2) top *= 0.78; else if (Math.abs(mx) > Math.abs(my)) top *= 0.9;
      const k = mag > 0.001 ? top * mag / Math.max(mag, Math.hypot(mx, my)) : 0, tx = (right.x * mx + fwd.x * my) * k, tz = (right.z * mx + fwd.z * my) * k;
      const ex = tx - body.vx, ez = tz - body.vz, e = Math.hypot(ex, ez), braking = tx * tx + tz * tz < body.vx * body.vx + body.vz * body.vz;
      if (e > 1e-6) { const a = Math.min(1, (braking ? FEEL.decel : P.sprinting ? FEEL.sprintAccel : FEEL.accel) * dt / e); body.vx += ex * a; body.vz += ez * a; }
      guard.h = state.power ? 0 : 4;
      const bx = body.x, bz = body.z; body.step(worlds, dt);
      speed = Math.hypot(body.x - bx, body.z - bz) / dt;
      P.position.set(body.x, 0, body.z); P.velocity.set(body.vx, 0, body.vz);
    }
    P.moving = speed > 0.25;
    stepStamina(P, dt, P.sprinting && speed > 2.2, speed);
    if (stepBattery(P, dt) === 'dead') events.emit('torch', { on: false, dead: true });
    stepFlicker(dt);

    // feet: one step event per stride, and the head is lowest just after it
    const gait = P.crouching ? 'crouch' : P.sprinting ? 'sprint' : P.exhausted ? 'tired' : 'walk';
    P.noise = Math.max(0, P.noise - dt * 9);
    if (speed > 0.25 && !P.hidden && !hideMove) {
      const before = Math.floor(phase); phase += Math.min(speed, 5) * dt / FEEL.stride[gait];
      if (Math.floor(phase) !== before) footfall(gait, speed);
      if (phase > 64) phase -= 64;
    } else if (speed < 0.05 && amp < 0.02) phase = Math.floor(phase) + 0.45;    // first step comes soon after setting off

    // blends
    const k = (rate) => 1 - Math.exp(-dt * rate);
    amp = lerp(amp, clamp(speed / FEEL.walk, 0, 1), k(9)); run = lerp(run, P.sprinting ? 1 : 0, k(5)); tiredMix = lerp(tiredMix, P.exhausted ? 1 : clamp(1 - P.stamina * 1.6, 0, 0.8), k(1.4));
    crouch = toward(crouch, P.crouching ? 1 : 0, dt * (P.crouching ? 4.2 : 3.4));
    if (!P.hidden && !hideMove) eyeH = lerp(FEEL.eyeStand, FEEL.eyeCrouch, smooth(crouch));
    lean = lerp(lean, free ? clamp(input.move.x * -0.014 * amp + lx * 0.35, -0.035, 0.035) : 0, k(6));
    dipV += (-dip * 190 - dipV * 19) * dt; dip += dipV * dt;                     // knees: a small spring that each footfall loads
    trauma = Math.max(0, trauma - traumaDrop * dt);
    fovKick = lerp(fovKick, options.reduceShake ? 0 : run * 4 - crouch * 2, k(5));

    writeCamera(dt);
    if (free && !hideMove && !turn) interact(dt, input);
    else { if (shownPrompt !== null) say(null); ctx.ui?.marker?.(null); P.target = null; input?.takeTap?.(); }
  }

  const stepEvt = { pos: P.position, surface: 'tile', run: false, crouch: false, speed: 0 }, noiseEvt = { pos: P.position, radius: 0 };
  function footfall(gait, speed) {
    const surface = ctx.level?.surfaceAt?.(P.position.x, P.position.z) ?? 'tile';
    dipV -= gait === 'sprint' ? 0.34 : gait === 'crouch' ? 0.07 : gait === 'tired' ? 0.2 : 0.13;
    stepEvt.surface = surface; stepEvt.run = gait === 'sprint'; stepEvt.crouch = gait === 'crouch'; stepEvt.speed = speed;
    events.emit('step', stepEvt);
    const r = FEEL.noise[gait] * (FEEL.surface[surface] ?? 1) * clamp(speed / FEEL[gait], 0.45, 1);
    P.noise = Math.max(P.noise, r); noiseEvt.radius = r; events.emit('noise', noiseEvt);
  }

  /** Below 15 % the bulb browns out and stutters. torchLevel is a ready-made 0..1 multiplier for the light. */
  function stepFlicker(dt) {
    if (!P.torchOn) { P.torchLevel = 0; return; }
    if (P.battery > FEEL.batteryLow) { P.torchLevel = 0.75 + 0.25 * smooth(P.battery / 0.5); return; }
    const low = 1 - P.battery / FEEL.batteryLow;
    if ((flickT -= dt) < 0) { const out = Math.random() < 0.12 + low * 0.3; flick = out ? 0.05 + Math.random() * 0.3 : 0.75 + Math.random() * 0.25; flickT = out ? 0.03 + Math.random() * 0.09 : (0.12 + Math.random() * 1.6) * (1.15 - low * 0.8); }
    P.torchLevel = flick * lerp(0.75, 0.32, low);
  }

  const wob = (a, b, c) => (Math.sin(clock * a) + Math.sin(clock * b + 1.7) * 0.6 + Math.sin(clock * c + 4.1) * 0.4) / 2;
  function writeCamera(dt) {
    const calm = options.reduceShake ? 0.22 : 1, bobMix = amp * (1 - smooth(crouch) * 0.35);
    const p = phase - Math.floor(phase), side = Math.sin(PI * phase), rise = 0.5 - 0.5 * Math.cos(TAU * p);
    const up = lerp(lerp(0.026, 0.055, run), 0.034, tiredMix * (1 - run)) * bobMix * calm, across = lerp(lerp(0.016, 0.03, run), 0.034, tiredMix * (1 - run)) * bobMix * calm;
    breath += dt * lerp(0.24, 0.62, Math.max(tiredMix, run * 0.6)) * TAU; if (breath > TAU * 50) breath -= TAU * 50;
    const br = Math.sin(breath), brA = (0.0035 + 0.011 * tiredMix) * (P.hidden ? 1.5 : 1) * calm;
    const tq = trauma * trauma * (options.reduceShake ? 0.12 : 1);
    const ox = side * across + wob(0.6, 1.13, 0.37) * 0.004 * calm;
    P.eye.set(P.position.x + right.x * ox, eyeH + (rise - 0.5) * up + dip * calm + br * brA + wob(41, 57, 73) * 0.012 * tq, P.position.z + right.z * ox);
    if (state.phase === 'caught') {                                              // held by the head: pulled up to her face, then the knees go
      if (!grabbed) { grabbed = 1e-4; shake(0.5, 0.7); }
      grabbed += dt; P.pitch = lerp(P.pitch, 0.06, 1 - Math.exp(-dt * 9)); P.eye.y -= smooth((grabbed - 1.1) / 1.4) * 0.22 * calm;
    } else grabbed = 0;
    camera.position.copy(P.eye);
    camera.rotation.set(
      clamp(P.pitch + br * brA * 0.9 - dip * 0.35 * calm + wob(0.47, 0.93, 0.29) * 0.003 * calm + wob(47, 61, 83) * 0.075 * tq, -1.5, 1.5),
      P.yaw + side * across * 0.22 + wob(0.39, 0.71, 0.23) * 0.004 * calm + wob(43, 59, 79) * 0.06 * tq,
      lean * calm - side * across * 0.35 + wob(37, 53, 71) * 0.07 * tq);
    fitCamera();
    camera.updateMatrixWorld();
  }

  /** Tall screens get a taller field of view, so a phone held upright still sees the sides of a corridor. */
  function fitCamera() {
    if (!camera.isPerspectiveCamera) return;
    const wide = 2 * Math.atan(Math.tan(47 * PI / 360) / camera.aspect) * 180 / PI, f = clamp(Math.max(baseFov, wide), baseFov, 86) + (camera.aspect < 1 ? fovKick * 0.4 : fovKick);
    if (Math.abs(f - camera.fov) > 0.02) { camera.fov = f; camera.updateProjectionMatrix(); }
  }

  writeCamera(0);
  return P;
}

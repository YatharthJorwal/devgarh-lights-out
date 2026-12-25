// The Matron's mind: senses, states, where she walks. No rendering here, so tests/creature-sim.mjs can run it in Node.
// She never reads the player's coordinates outside `sense()` (and in rage, where the lights are on and she sees everything).
import { Vector3 } from 'three';
import { anchors, rooms, roomAt } from '../layout.js';

const TAU = Math.PI * 2;
const wrap = a => { a = (a + Math.PI) % TAU; return (a < 0 ? a + TAU : a) - Math.PI; };
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const yawTo = (from, x, z) => Math.atan2(-(x - from.x), -(z - from.z));
const SPEED = { patrol: 1.0, investigate: 1.5, search: 1.0, hunt: 2.9, rage: 4.1 };
const EYE = 1.86, REACH = 1.0;
const LOSE = 6;

export function createBrain({ nav, level, events, player, state: game, hides, random = Math.random }) {
  const pos = new Vector3(22, 0, 9.5), head = new Vector3(), tmp = new Vector3(), lit = new Vector3(), gaze = new Vector3();
  const known = new Vector3(), knownVel = new Vector3(), goal = new Vector3(), lastPos = new Vector3(), carrot = new Vector3(), beam = new Vector3(), tmp2 = new Vector3(), avoid = new Vector3();
  const b = {
    position: pos, yaw: 0, state: 'dormant', active: false, level: 1, rage: false, speed: 0, speedScale: 1, rootScale: 1,
    gaze, gazeOn: 0,        // where the head turns, and how strongly (0..1)
    alert: 0,               // 0..1, how sure she is that somebody is there
    pause: 0, listening: 0, door: null, doorT: 0, feel: 0, // feel: a hand moves along things while she searches a spot
    path: null, target: goal, known, stats: { repaths: 0, unstuck: 0, stuckMax: 0 },
  };
  let leg = 0, legT = 0, wp = -1, contact = 99, huntT = 0, farT = 0, awayT = 0, senseT = 0, repathT = 0, stuckT = 0, tries = 0, sawHide = null, seenNow = false, seenT = 99;
  let quietT = 0, avoidT = 0, spots = [], spotI = 0, spotT = 0, searchT = 0, caught = false, closing = null, litT = 0, sameSpot = 0;
  const visited = anchors.patrol.map((_, i) => -i * 0.001); let clock = 0;
  const camped = new Map();  // hide id -> time she last stood there

  const setState = s => { if (b.state === s) return; const prev = b.state; b.state = s; events.emit('creature:state', { state: s, prev }); };
  const pl = () => player();
  const spots0 = () => hides() ?? [];

  /* ---------- walking ---------- */
  function go(x, z) {
    goal.set(x, 0, z);
    const p = nav.path(pos, goal); b.stats.repaths++;
    b.path = p; leg = 1; legT = 0;
    return !!p;
  }
  const arrived = (r = 0.35) => !b.path || (leg >= b.path.length - 1 && flat(pos, b.path[b.path.length - 1]) < r);

  /** The next closed door between her and the point she is walking to. */
  function doorAhead(dx, dz) {
    if (!level.doors) return null;
    for (const d of level.doors.values()) {
      const q = d.def; if (!q || q.kind === 'arch' || d.isOpen && d.openAmount > 0.45) continue;
      const along = q.axis === 'x', off = along ? pos.x - q.c : pos.z - q.c, gap = along ? q.at - pos.z : q.at - pos.x, v = along ? dz : dx;
      if (Math.abs(off) < q.w / 2 + 0.35 && Math.abs(gap) < 1.05 && gap * v > 0 && Math.abs(v) > 0.25) return d;
    }
    return null;
  }

  function walk(dt, want) {
    if (b.pause > 0) { b.pause -= dt; want = 0; }
    if (b.doorT > 0) {                              // hand on the door
      b.doorT -= dt; want = 0;
      const d = b.door;
      if (d) { if (b.doorT < b.doorHalf && !d.isOpen && !d.locked && !d.sealed) d.setOpen(true, b.rage ? 4 : b.state === 'hunt' ? 2.6 : 1, pos); if (d.isOpen && d.openAmount > 0.6 && (b.state === 'hunt' || b.rage)) b.doorT = 0; }
      if (b.doorT <= 0) { closing = d; b.door = null; }
    }
    if (!b.path || leg >= b.path.length) want = 0;
    let dx = 0, dz = 0, d = 0;
    if (want > 0 || b.path && leg < b.path.length) {
      // look ahead along the path for the farthest point she can walk straight to: rounds the corners without leaving walkable floor
      while (leg < b.path.length - 1 && (flat(pos, b.path[leg]) < 0.12 || flat(pos, b.path[leg]) < 1.1 && nav.lineWalkable(pos.x, pos.z, b.path[leg + 1].x, b.path[leg + 1].z))) leg++;
      carrot.copy(b.path[leg]); d = flat(pos, carrot);
      if (d < 0.9 && leg < b.path.length - 1) {
        const n = b.path[leg + 1], l = flat(carrot, n) || 1, s = Math.min(1, (0.9 - d) / l);
        tmp.set(carrot.x + (n.x - carrot.x) * s, 0, carrot.z + (n.z - carrot.z) * s);
        if (nav.lineWalkable(pos.x, pos.z, tmp.x, tmp.z)) carrot.copy(tmp);
        d = flat(pos, carrot);
      }
      if (d > 1e-4) { dx = (carrot.x - pos.x) / d; dz = (carrot.z - pos.z) / d; }
      if (leg >= b.path.length - 1 && d < 0.06) { want = 0; leg = b.path.length; }
    }
    if (want > 0) {
      const door = doorAhead(dx, dz);
      if (door && !b.door) {
        if (door.locked || door.sealed) { b.path = null; want = 0; }
        else { b.door = door; const fast = b.rage ? 0.16 : b.state === 'hunt' ? 0.55 : 1.5; b.doorT = fast; b.doorHalf = fast * 0.62; want = 0; }
      }
      // slower through a turn: the body has to come round first
      const turn = Math.abs(wrap(yawTo(pos, pos.x + dx, pos.z + dz) - b.yaw));
      want *= turn > 1.9 ? 0.12 : turn > 0.9 ? 0.5 : 1;
    }
    const acc = b.state === 'hunt' || b.rage ? 7 : 2.4;
    b.speed += Math.max(-acc * 2 * dt, Math.min(acc * dt, want - b.speed)); if (b.speed < 0.01) b.speed = 0;
    if (d > 0 && b.speed > 0) {
      const step = Math.min(d, b.speed * b.rootScale * dt), nx = pos.x + dx * step, nz = pos.z + dz * step;
      if (nav.lineWalkable(pos.x, pos.z, nx, nz) || nav.clear(nx, nz, 0.2)) { pos.x = nx; pos.z = nz; }
      else if (nav.cellCentre(pos.x, pos.z, tmp)) {     // pinched between two cells: slide to the free one and think again
        const l = flat(tmp, pos), m = Math.min(1, step / (l || 1)); pos.x += (tmp.x - pos.x) * m; pos.z += (tmp.z - pos.z) * m;
        if (l < 0.02) b.path = null;
      }
    }
    if (d > 0.05) turnTo(yawTo(pos, pos.x + dx, pos.z + dz), dt, b.state === 'hunt' || b.rage ? 7 : 2.3);
    // tidy woman: on her rounds she closes some doors behind her
    if (closing && b.state === 'patrol') {
      const q = closing.def, cx = q.axis === 'x' ? q.c : q.at, cz = q.axis === 'x' ? q.at : q.c, away = Math.hypot(pos.x - cx, pos.z - cz), p = pl();
      if (away > 1.5) { if (closing.isOpen && random() < 0.4 && (!p || Math.hypot(p.position.x - cx, p.position.z - cz) > 1.6)) closing.setOpen(false, 0.7); closing = null; }
    } else if (closing && b.state !== 'patrol') closing = null;

    // stuck: she wants to move and does not
    if (want > 0.2 && flat(pos, lastPos) < 0.12) {
      stuckT += dt; b.stats.stuckMax = Math.max(b.stats.stuckMax, stuckT);
      if (stuckT > 0.8) { stuckT = 0; tries++; b.stats.unstuck++; unstick(); }
    } else if (want > 0.2) { lastPos.copy(pos); stuckT = 0; if (tries && legT > 2) tries = 0; }
    else if (want === 0) { lastPos.copy(pos); stuckT = 0; }
    legT += dt;
  }
  function unstick() {
    if (tries >= 2) nav.rebuild();
    const w = nav.nearestWalkable(pos.x, pos.z, tmp); if (w && !nav.walkable(pos.x, pos.z)) { pos.x = w.x; pos.z = w.z; }
    if (tries >= 3) { tries = 0; if (b.state === 'patrol' || b.state === 'dormant') nextWaypoint(); else if (b.state === 'hunt') { go(known.x, known.z); } else startSearch(pos); return; }
    go(goal.x, goal.z);
  }
  const turnTo = (y, dt, rate) => { const e = wrap(y - b.yaw); b.yaw = wrap(b.yaw + Math.max(-rate * dt, Math.min(rate * dt, e * Math.min(1, dt * rate * 2.2)))); };

  /* ---------- the round ---------- */
  function nextWaypoint() {
    const p = pl(), half = p ? (p.position.x < 22 ? -1 : 1) : 0;
    let best = -1, bs = -1e9;
    for (let i = 0; i < anchors.patrol.length; i++) {
      const [x, z] = anchors.patrol[i]; if (i === wp || !nav.nearestWalkable(x, z, tmp)) continue;
      const d = Math.hypot(x - pos.x, z - pos.z); if (d < 3) continue;
      let s = (clock - visited[i]) / 60 - Math.abs(d - 8) * 0.055 + random() * 1.4;
      // gentle rubber band, by half of the building only
      const side = x < 22 ? -1 : 1;
      if (farT > 60 && side === half) s += 1.6 + Math.min(2, (farT - 60) / 60);
      if (awayT > 0 && p) s += side === half ? -2.5 : 1.5;
      if (avoidT > 0) { const e = Math.hypot(x - avoid.x, z - avoid.z); if (e < 9) s -= 9 - e; }      // leave the cupboard alone for a while
      if (s > bs) { bs = s; best = i; }
    }
    if (best < 0) best = Math.floor(random() * anchors.patrol.length);
    wp = best; const w = nav.nearestWalkable(anchors.patrol[wp][0], anchors.patrol[wp][1], tmp);
    if (!w || !go(w.x, w.z)) visited[wp] = clock;
  }
  function startPatrol() { setState('patrol'); b.pause = 0.4; b.feel = 0; nextWaypoint(); }
  /** She has looked and found nobody: for a while her round takes her to the other half of the building. */
  function leave(seconds) { awayT = Math.max(awayT, seconds); if (b.state === 'patrol') { b.pause = 0; nextWaypoint(); } }
  function patrol(dt) {
    if (b.pause <= 0 && arrived()) {
      visited[wp] = clock; events.emit('creature:waypoint', { index: wp });
      const inRoom = !rooms[roomAt(pos.x, pos.z)]?.corridor;
      nextWaypoint(); b.pause = inRoom ? 1.5 + random() * 3 : random() < 0.35 ? 1 + random() * 1.6 : 0; b.listening = b.pause;
    }
    walk(dt, avoidT > 22 || awayT > 0 ? 1.35 : SPEED.patrol);
  }

  /* ---------- going to look ---------- */
  function investigate(x, z, urgency = 0) {
    if (b.state === 'hunt' || b.state === 'attack' || b.state === 'pose' || b.rage) return;
    const w = nav.nearestWalkable(x, z, tmp); if (!w) return;
    const same = b.state === 'investigate' && Math.hypot(goal.x - w.x, goal.z - w.z) < 1.2;
    known.set(x, 0, z);
    if (same) return;
    const first = b.state !== 'investigate';
    if (go(w.x, w.z)) { setState('investigate'); if (first) { b.pause = 0.9 - urgency * 0.5; b.listening = 1; } setGaze(x, 1.3, z, 1); }
  }
  const setGaze = (x, y, z, w) => { gaze.set(x, y, z); b.gazeOn = w; };

  /* ---------- searching a place ---------- */
  function startSearch(at) {
    setState('search'); spots.length = 0; spotI = 0; spotT = 0; searchT = 0; b.path = null;
    const room = roomAt(at.x, at.z);
    // stand near the cupboards in this room, best one first, at most two. She does not open them.
    const near = spots0().filter(h => roomAt(h.exit.x, h.exit.z) === room && Math.hypot(h.exit.x - at.x, h.exit.z - at.z) < 7 && clock - (camped.get(h.id) ?? -99) > 25)
      .sort((p, q) => Math.hypot(p.exit.x - at.x, p.exit.z - at.z) - Math.hypot(q.exit.x - at.x, q.exit.z - at.z)).slice(0, 2);
    for (const h of near) if (random() < 0.8) spots.push({ x: h.exit.x + Math.cos(h.yaw) * (random() < 0.5 ? 0.35 : -0.35), z: h.exit.z - Math.sin(h.yaw) * 0.35, hide: h, stay: 2.6 + random() * 1.8 });
    for (let i = 0, n = 0; i < 24 && n < 3; i++) {
      const a = random() * TAU, r = 1.6 + random() * 3.4, x = at.x + Math.cos(a) * r, z = at.z + Math.sin(a) * r;
      if (nav.walkable(x, z) && (roomAt(x, z) === room || random() < 0.25)) { spots.push({ x, z, stay: 1.2 + random() * 1.6 }); n++; }
    }
    // shuffle, but look round the spot itself first
    for (let i = spots.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); const t = spots[i]; spots[i] = spots[j]; spots[j] = t; }
    b.pause = 1.6 + random(); b.listening = 1; b.gazeOn = 0;
  }
  function search(dt) {
    searchT += dt;
    if (b.pause <= 0) {
      if (b.path && !arrived(0.3)) { if ((spotT += dt) > 9) b.path = null; }
      else if (b.path) {                                  // reached a spot: stand, tilt the head, listen, feel along the wall
        const s = spots[spotI - 1]; b.path = null; spotT = 0; b.pause = s?.stay ?? 1.5; b.listening = 1; b.feel = s?.hide ? 1 : random() < 0.5 ? 0.6 : 0;
        if (s?.hide) { camped.set(s.hide.id, clock); setGaze(s.hide.position.x, 1.5, s.hide.position.z, 0.8); faceT = 2.5; }
      } else if (spotI < spots.length && searchT < 26) { b.feel = 0; b.gazeOn = 0; const s = spots[spotI++]; go(s.x, s.z); spotT = 0; }
      else { b.feel = 0; b.gazeOn = 0; awayT = Math.max(awayT, 14); startPatrol(); return; }
    }
    if (faceT > 0 && b.pause > 0) { faceT -= dt; turnTo(yawTo(pos, gaze.x, gaze.z), dt, 1.6); }
    walk(dt, SPEED.search);
  }
  let faceT = 0;

  /* ---------- the chase ---------- */
  function startHunt() {
    if (b.state === 'hunt') return;
    setState('hunt'); huntT = 0; repathT = 0; contact = 0; b.listening = 0; b.feel = 0; b.pause = b.rage ? 0 : 0.55; b.alert = 1; b.gazeOn = 1;
    events.emit('creature:see', {});
  }
  function hunt(dt) {
    const p = pl(); if (!p) return;
    huntT += dt; repathT -= dt;
    if (b.rage) { known.copy(p.position); contact = 0; }
    setGaze(known.x, p.crouching ? 1.0 : 1.55, known.z, 1);
    const dist = flat(pos, p.position), clear = nav.losClear(headAt(), eyeOf(p));
    // caught: hands on
    const open = !p.hidden || sawHide || b.rage;
    if (open && (seenNow || b.rage) && ((dist < REACH && clear) || (dist < 1.7 && arrived(0.5) && (clear || p.hidden)))) return attack();
    if (sawHide && p.hidden === sawHide) { known.copy(sawHide.exit); if (flat(pos, sawHide.exit) < 0.75) return attack(); }
    if (repathT <= 0) {
      repathT = 0.28;
      const lead = Math.min(0.5, contact), x = known.x + knownVel.x * lead, z = known.z + knownVel.z * lead;
      if (!b.path || Math.hypot(goal.x - x, goal.z - z) > 0.3 || leg >= b.path.length) { if (!go(x, z)) go(known.x, known.z); }
    }
    if (!b.rage && contact > LOSE) { awayT = huntT > 22 ? 55 : 0; events.emit('creature:lose', {}); sawHide = null; b.alert = 0.4; startSearch(known); return; }
    if (!b.rage && contact > 1.6 && arrived(0.5) && b.pause <= 0) { b.pause = 0.9; b.listening = 1; }   // the trail ran out: she stops and listens until the time is up
    walk(dt, (b.rage ? SPEED.rage : SPEED.hunt + 0.2 * b.level) * b.speedScale);
  }
  function attack() {
    setState('attack'); b.path = null; b.speed = 0;
    if (!caught) { caught = true; events.emit('caught', {}); }
  }

  /* ---------- a scripted walk: no senses, no noise, she only passes ---------- */
  let route = [], routeDone = null, routeSpeed = 1;
  function stage(points, speed, done) {
    stop('stage'); clearCaught(); route = points.slice(); routeSpeed = speed ?? 1.1; routeDone = done ?? null;
    if (!nextStop()) endStage();
  }
  const clearCaught = () => { caught = false; };
  function nextStop() { while (route.length) { const [x, z] = route.shift(); if (go(x, z)) return true; } return false; }
  function endStage() { const f = routeDone; routeDone = null; b.path = null; f?.(); }
  function stageStep(dt) { walk(dt, routeSpeed); if (b.pause <= 0 && b.doorT <= 0 && arrived(0.4) && !nextStop()) endStage(); }

  /* ---------- senses ---------- */
  const headAt = () => head.set(pos.x, EYE, pos.z);
  const eyeOf = p => p.eye ?? p.position;
  function sense(dt) {
    const p = pl(); if (!p || game.phase === 'caught' || game.phase === 'menu') return;
    const me = headAt(), eye = eyeOf(p), dist = flat(pos, p.position), torch = p.torchOn && !(p.battery <= 0);
    // was he seen getting in?
    seenNow = false; let rate = 0;
    if (p.hidden) {
      if (sawHide === p.hidden) { seenNow = true; rate = 1; }
      else if (torch && dist < 6) { tmp.copy(p.hidden.exit ?? p.position); tmp.y = 1.5; if (nav.losClear(me, tmp)) { rate = 1.4; seenNow = true; } }   // light through the slats
    } else {
      const reach = torch ? 15 : p.crouching ? 1.8 : 4;
      if (dist < reach && nav.losClear(me, eye)) { seenNow = true; rate = torch ? 0.75 + 5 * Math.max(0, 1 - dist / 11) : dist < 1.3 ? 6 : 1.9; }
    }
    if (seenNow) {
      seenT = 0; b.alert = Math.min(1, b.alert + rate * dt); known.copy(p.position); if (p.velocity) knownVel.copy(p.velocity); else knownVel.set(0, 0, 0);
      setGaze(eye.x, eye.y, eye.z, 1);                    // the face turns first
      if (b.state === 'hunt') contact = 0;
      else if (b.alert >= 1) { if (p.hidden) sawHide = p.hidden; startHunt(); }
      else if (b.alert > 0.3 && b.pause < 0.25 && b.state !== 'investigate') { b.pause = 0.25; b.listening = 1; }
      return;
    }
    // the lit wall: she cannot see him, but she turns to the light
    if (torch && !p.hidden) {
      const c = Math.cos(p.pitch ?? 0), dx = -Math.sin(p.yaw) , dz = -Math.cos(p.yaw), max = 14, flatD = nav.rayDistance(eye.x, eye.z, dx, dz, max);
      const dn = -Math.tan(p.pitch ?? 0), floor = dn > 0.02 ? eye.y / dn : 99, r = Math.max(0, Math.min(flatD, floor) - 0.15);
      lit.set(eye.x + dx * r, Math.max(0.05, eye.y - dn * r), eye.z + dz * r);
      if (flatD < max && flat(pos, lit) < 9 && c > 0.2 && nav.losClear(me, lit)) {
        litT += dt; setGaze(lit.x, lit.y, lit.z, 1); b.alert = Math.min(0.85, b.alert + dt * 0.5);
        if (b.state === 'hunt') { if (contact > 0.8) { known.set(lit.x, 0, lit.z); knownVel.set(0, 0, 0); contact = Math.min(contact, 2.5); } }
        else if (litT > 0.7) { litT = 0; beam.set(lit.x + (eye.x - lit.x) * 0.35, 0, lit.z + (eye.z - lit.z) * 0.35); investigate(beam.x, beam.z, 0.6); }
        return;
      }
    }
    litT = Math.max(0, litT - dt); b.alert = Math.max(0, b.alert - dt * 0.12);
  }

  /** Something made a noise. */
  function hear(at, radius) {
    if (!b.active || b.rage || b.state === 'attack' || b.state === 'pose') return;
    const d = flat(pos, at); if (d > radius) return;
    if (b.door || closing) { const q = (b.door ?? closing).def, cx = q.axis === 'x' ? q.c : q.at, cz = q.axis === 'x' ? q.at : q.c; if (Math.hypot(at.x - cx, at.z - cz) < 1.3) return; } // her own door
    const blur = Math.min(2.2, d * 0.14), a = random() * TAU, x = at.x + Math.cos(a) * blur, z = at.z + Math.sin(a) * blur;
    if (b.state === 'hunt') { if (contact > 0.4 && !sawHide) { known.set(x, 0, z); knownVel.set(0, 0, 0); contact = Math.min(contact, 2.2); } return; }
    if (avoidT > 22 && Math.hypot(at.x - avoid.x, at.z - avoid.z) < 3) return;
    b.alert = Math.min(0.8, b.alert + 0.25);
    investigate(x, z, 0.35);
  }

  events.on('noise', e => { if (e?.pos) hear(e.pos, e.radius ?? 6); });
  events.on('door', ({ door: d, action }) => {                                   // doors he uses are heard too
    const p = pl(); if (!d?.def || d === b.door || d === closing || !p || !['open', 'close', 'slam'].includes(action)) return;
    const q = d.def, x = q.axis === 'x' ? q.c : q.at, z = q.axis === 'x' ? q.at : q.c;
    if (Math.hypot(p.position.x - x, p.position.z - z) < 2.6) hear(tmp2.set(x, 1, z), action === 'slam' ? 13 : 5.5);
  });
  events.on('hide', ({ hide, inside }) => {
    if (!b.active) return;
    if (inside && b.state === 'hunt' && (seenT < 0.9 || b.rage)) sawHide = hide;   // she watched the door close
    if (!inside) sawHide = null;
  });

  /* ---------- every frame ---------- */
  function update(dt) {
    if (b.state === 'stage') { clock += dt; stageStep(dt); return; }
    if (!b.active || b.state === 'attack' || b.state === 'pose' || b.state === 'dormant') { b.speed = Math.max(0, b.speed - 6 * dt); return; }
    clock += dt; contact += dt; seenT += dt; awayT = Math.max(0, awayT - dt); avoidT = Math.max(0, avoidT - dt);
    b.listening = Math.max(0, b.listening - dt * (b.pause > 0 ? 0 : 2));
    const p = pl(); farT = p && flat(pos, p.position) > 14 ? farT + dt : Math.max(0, farT - dt * 3);
    if ((senseT += dt) >= 0.1) { sense(senseT); senseT = 0; }
    if (b.rage && b.state !== 'hunt' && b.state !== 'attack') startHunt();
    if (b.state !== 'hunt' && b.gazeOn > 0 && seenT > 2.5 && b.pause <= 0 && b.state === 'patrol') b.gazeOn = Math.max(0, b.gazeOn - dt * 0.5);
    switch (b.state) {
      case 'patrol': patrol(dt); break;
      case 'investigate':
        walk(dt, SPEED.investigate);
        if (seenNow === false && b.pause <= 0 && arrived(0.6)) startSearch(known);
        break;
      case 'search': search(dt); break;
      case 'hunt': hunt(dt); break;
    }
    // never stand in front of an occupied cupboard for long unless she knows
    if (p?.hidden && !sawHide && !b.rage && p.hidden.exit && flat(pos, p.hidden.exit) < 2.2) { if (avoidT < 21 && (quietT += dt) > 6) { quietT = 0; avoid.copy(p.hidden.exit); avoidT = 30; b.feel = 0; b.gazeOn = 0; startPatrol(); b.pause = 0; } } else quietT = Math.max(0, quietT - dt);
  }

  function activate(level = 1) {
    b.level = Math.max(1, Math.min(4, level)); b.active = true; caught = false;
    if (['dormant', 'pose', 'attack', 'stage'].includes(b.state)) { routeDone = null; b.alert = 0; sawHide = null; const w = nav.nearestWalkable(pos.x, pos.z, tmp); if (w && !nav.walkable(pos.x, pos.z)) { pos.x = w.x; pos.z = w.z; } startPatrol(); }
  }
  function spawnAt(x, z, yaw = 0) { pos.set(x, 0, z); b.yaw = yaw; b.path = null; b.speed = 0; b.pause = 0; b.door = null; b.doorT = 0; b.alert = 0; b.gazeOn = 0; closing = null; stuckT = 0; tries = 0; lastPos.copy(pos); }
  function setRage(on) { b.rage = !!on; if (on) { b.active = true; caught = false; if (b.state !== 'attack') { sawHide = null; startHunt(); } } }
  function stop(s = 'dormant') { b.active = false; b.path = null; b.speed = 0; b.pause = 0; b.door = null; b.doorT = 0; b.alert = 0; b.feel = 0; b.listening = 0; b.gazeOn = 0; sawHide = null; closing = null; setState(s); }
  function reset() { b.rage = false; caught = false; farT = awayT = quietT = avoidT = 0; contact = 99; camped.clear(); stop(); }
  const stareAt = p => { setGaze(p.x, p.y || 1.5, p.z, 1); seenT = 0; };
  return Object.assign(b, { update, activate, stage, spawnAt, setRage, stop, reset, hear, stareAt, investigate, leave, turnTo, get sawHide() { return sawHide; }, get leg() { return leg; }, get contact() { return contact; } });
}

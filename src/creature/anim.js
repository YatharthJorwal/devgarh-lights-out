// How she moves: poses, planted feet, the hitch in her walk, the head that finds the light before the body does, and the end.
import { Quaternion, Vector3 } from 'three';
import { PoseMixer } from './rig.js';

const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t, smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }, ramp = (a, b, t) => smooth((t - a) / (b - a));
const wrap = a => { a = (a + Math.PI) % (Math.PI * 2); return (a < 0 ? a + Math.PI * 2 : a) - Math.PI; };
const damp = (v, t, r, dt) => t + (v - t) * Math.exp(-r * dt);
const wob = (t, s) => Math.sin(t * 1.0 + s) * 0.5 + Math.sin(t * 2.17 + s * 2.3) * 0.3 + Math.sin(t * 4.31 + s * 5.1) * 0.2;   // smooth, never repeats soon

const FK = ['hips', 'spine1', 'spine2', 'chest', 'neck1', 'neck2', 'head', 'jaw', 'gauze'];
for (const s of 'LR') { FK.push('clav' + s, 'arm' + s, 'fore' + s, 'foreTw' + s, 'hand' + s, 'foot' + s, 'toe' + s); }
const LR = (n, x, y, z) => ({ [n + 'L']: [x, y, z], [n + 'R']: [x, -y, -z] });

// hands: [curl, spread, thumb]; lift: metres the hips sink; lean of the whole body forward
const STAND = { spine1: [-.03, 0, 0], spine2: [-.07, 0, 0], chest: [-.12, 0, .02], neck1: [-.30, 0, .02], neck2: [.02, 0, .03], head: [.24, 0, .09], jaw: [-.13, 0, 0], ...LR('clav', 0, -.12, -.07), ...LR('arm', .05, 0, .035), foreL: [.17, 0, .02], handL: [-.02, 0, .06], armR: [.16, 0, .03], foreR: [.95, .10, 0], foreTwR: [0, .12, 0], handR: [.10, 0, .05] };
const POSES = {
  stand:       { d: STAND, drop: .012, L: [.20, .02], R: [1.32, 0] },
  walk:        { d: { ...STAND, spine1: [-.05, 0, 0], chest: [-.14, 0, .02], neck1: [-.36, 0, .02], head: [.30, 0, .11] }, drop: .050, L: [.24, .02], R: [1.32, 0] },
  stalk:       { d: { ...STAND, spine1: [-.10, 0, 0], spine2: [-.12, 0, 0], chest: [-.16, 0, 0], neck1: [-.42, 0, 0], neck2: [-.05, 0, 0], head: [.52, 0, .05], jaw: [-.17, 0, 0], armL: [.42, 0, .02], foreL: [.75, 0, 0], handL: [-.35, 0, 0], armR: [-.10, 0, .10], foreR: [.55, 0, 0] }, drop: .075, L: [.30, .10], R: [1.36, 0] },
  search:      { d: { ...STAND, spine1: [-.07, 0, 0], spine2: [-.10, 0, 0], neck1: [-.38, 0, 0], head: [.36, 0, .22], jaw: [-.16, 0, 0], armL: [.75, 0, .10], foreL: [.95, 0, 0], handL: [-.55, 0, 0], armR: [-.05, 0, .08], foreR: [.62, 0, 0] }, drop: .04, L: [.12, .16], R: [1.36, 0] },
  hunt:        { d: { hips: [-.22, 0, 0], spine1: [-.26, 0, .03], spine2: [-.26, 0, .04], chest: [-.24, 0, -.05], neck1: [.16, 0, 0], neck2: [.26, 0, .02], head: [.42, 0, .10], jaw: [-.42, 0, 0], ...LR('clav', 0, -.14, -.20), armL: [2.05, .02, -.03], foreL: [.36, 0, 0], handL: [-.55, 0, 0], armR: [-.30, 0, .30], foreR: [1.05, 0, 0], handR: [.1, 0, 0] }, drop: .20, L: [.42, .22], R: [1.36, 0] },
  notice:      { d: { ...STAND, spine1: [.02, 0, 0], chest: [-.04, 0, 0], neck1: [-.10, 0, .05], neck2: [.05, 0, .1], head: [.12, 0, .34], jaw: [-.30, 0, 0], ...LR('clav', 0, -.05, -.22), armL: [.12, 0, -.06], foreL: [.4, 0, 0] }, drop: 0, L: [.05, .25], R: [1.36, 0] },
  door:        { d: { ...STAND, spine1: [-.08, .10, 0], chest: [-.14, .12, 0], armL: [1.0, 0, 0], foreL: [.6, 0, 0], handL: [-.4, 0, 0] }, drop: .03, L: [.55, .06], R: [1.32, 0] },
  still:       { d: { ...STAND, head: [.20, 0, .20], ...LR('arm', .02, 0, .02), foreR: [.10, 0, 0], foreL: [.07, 0, 0], foreTwR: [0, 0, 0] }, drop: 0, L: [.16, .02], R: [1.32, 0] },
  facing_wall: { d: { ...STAND, spine1: [-.10, 0, 0], spine2: [-.16, 0, 0], chest: [-.24, 0, 0], neck1: [-.55, 0, 0], neck2: [-.22, 0, 0], head: [-.20, 0, .06], ...LR('arm', .02, 0, .015), ...LR('clav', 0, -.18, .05), foreR: [.08, 0, 0], foreL: [.05, 0, 0] }, drop: .01, L: [.10, .02], R: [1.32, 0] },
  bed_lean:    { d: { hips: [-.62, 0, 0], spine1: [-.24, 0, 0], spine2: [-.22, 0, 0], chest: [-.20, 0, 0], neck1: [-.12, 0, 0], neck2: [.05, 0, 0], head: [.10, 0, .16], jaw: [-.2, 0, 0], ...LR('clav', 0, -.18, -.05), armL: [1.28, 0, .02], foreL: [.30, 0, 0], handL: [-.75, 0, 0], armR: [1.22, 0, .02], foreR: [.35, 0, 0], handR: [-.2, 0, 0] }, drop: .06, L: [.08, .10], R: [1.32, 0] },
  door_peek:   { d: { ...STAND, hips: [0, 0, .10], spine1: [-.06, 0, .20], spine2: [-.08, 0, .20], chest: [-.10, 0, .14], neck1: [-.25, 0, .10], neck2: [0, 0, .10], head: [.25, 0, .35], jaw: [-.22, 0, 0], armL: [1.45, .2, -.25], foreL: [1.0, 0, 0], handL: [-.5, 0, 0] }, drop: .06, L: [.65, .10], R: [1.32, 0] },
  reach:       { d: { ...STAND, spine1: [-.14, 0, 0], spine2: [-.16, 0, 0], chest: [-.10, 0, 0], neck1: [-.05, 0, 0], neck2: [.15, 0, 0], head: [.30, 0, .16], jaw: [-.48, 0, 0], ...LR('clav', 0, -.12, -.14), armL: [1.56, .06, 0], foreL: [.26, 0, 0], handL: [-.45, 0, 0], armR: [1.38, -.04, .02], foreR: [.40, 0, 0], handR: [-.2, 0, 0] }, drop: .05, L: [.30, .22], R: [1.32, 0] },
  grab:        { d: { hips: [-.10, 0, 0], spine1: [-.16, 0, 0], spine2: [-.18, 0, 0], chest: [-.14, 0, 0], neck1: [-.16, 0, 0], neck2: [.08, 0, 0], head: [.36, 0, .05], jaw: [-.16, 0, 0], ...LR('clav', 0, -.36, -.16), ...LR('arm', 1.4, -.1, -.1), ...LR('fore', .9, 0, 0) }, drop: .05, L: [.32, .14], R: [.32, .14] },
};

/** root = the group that is placed in the world (the whole creature), not the skeleton's own parent node. */
export function createAnim(rig, events, root) {
  const mix = new PoseMixer(rig, FK), B = n => rig.bone(n), R = rig.rest;
  const poses = {}; for (const k in POSES) poses[k] = { ...POSES[k], a: mix.compile(POSES[k].d) };
  const legs = [rig.limb('thighL', 'shinL', 'footL', [0, 0, -1]), rig.limb('thighR', 'shinR', 'footR', [0, 0, -1])];
  const arms = [rig.limb('armL', 'foreL', 'handL', [0, 0, 1]), rig.limb('armR', 'foreR', 'handR', [0, 0, 1])];
  const hips = B('hips'), hipsY = R.get('hips').y, hipsZ = R.get('hips').z, headB = B('head');
  const ankle = R.get('footL').y, legLen = legs[0].length;

  // finger flex axes from the shape of each hand
  const fingers = [];
  for (const s of 'LR') {
    const k = s === 'L' ? -1 : 1, w = R.get('hand' + s), a = R.get('f21' + s).clone().sub(w), b = R.get('f51' + s).clone().sub(w), palm = new Vector3().crossVectors(a, b).normalize(); if (palm.x * k > 0) palm.negate();
    for (let f = 1; f <= 5; f++) for (let j = 1; j <= 3; j++) {
      const p = R.get(`f${f}${j}${s}`), n = j < 3 ? R.get(`f${f}${j + 1}${s}`) : null, dir = n ? n.clone().sub(p).normalize() : p.clone().sub(R.get(`f${f}${j - 1}${s}`)).normalize();
      const toward = f === 1 ? palm.clone().multiplyScalar(.55).add(b.clone().normalize().multiplyScalar(.0)).add(new Vector3(0, -.1, .85)) : palm;
      fingers.push({ bone: B(`f${f}${j}${s}`), axis: new Vector3().crossVectors(dir, toward).normalize(), side: palm, f, j, hand: s === 'L' ? 0 : 1, sp: (f - 3) * (s === 'L' ? 1 : -1), v: Math.sin(f * 3.7 + j * 1.3) });
    }
  }
  const curl = [[.2, .02, 0], [1.3, 0, 0]], q0 = new Quaternion(), q1 = new Quaternion(), qr = new Quaternion(), v = new Vector3(), w = new Vector3(), u = new Vector3(), fwd = new Vector3(), right = new Vector3(), pole = new Vector3(), UPV = new Vector3(0, 1, 0), S = new Vector3();

  const st = {
    pose: null, face: new Vector3(), rootScale: 1, drop: 0, t: 0, phase: 0, steps: 0, lookY: 0, lookX: 0, lookVY: 0, tick: 3, tickA: 0, tickY: 0, tiltT: 0, tilt: 0, tiltGoal: 0, bellT: 0, bellA: 0, bellV: 0, bellDir: 1, shake: 0, wasHunt: false, noticeT: 0, ikL: 0, ikR: 0, lean: 0, turn: 0, lastYaw: 0, jaw: 0,
    feet: [0, 1].map(i => ({ p: new Vector3(), from: new Vector3(), to: new Vector3(), t: 1, dur: .4, yaw: 0, yaw0: 0, yaw1: 0, lift: 0, side: i ? 1 : -1 })), hx: 0, hv: 0, lastS: 0, sway: 0,
  };
  const targetL = new Vector3(), targetR = new Vector3(), doorP = new Vector3();
  const evt = { pos: new Vector3() }, bellEvt = { pos: new Vector3() };

  function snap(pos, yaw) {
    for (const f of st.feet) { f.t = 1; f.p.set(pos.x + Math.cos(yaw) * f.side * .095, 0, pos.z - Math.sin(yaw) * f.side * .095); f.yaw = f.yaw1 = yaw; f.lift = 0; }
    st.lastYaw = yaw; st.turn = 0; st.fresh = true; st.lookX = st.lookY = 0; st.wasHunt = false; st.noticeT = 0; st.ikL = st.ikR = 0;
  }

  /** Feet stay where they were put down. A foot steps when it has fallen too far behind where it should be. */
  function feet(dt, pos, yaw, vx, vz, speed, run, frozen) {
    const cy = Math.cos(yaw), sy = Math.sin(yaw), A = clamp(.09 + speed * .135, .09, run ? .37 : .26), width = run ? .075 : .085;
    for (let i = 0; i < 2; i++) {
      const f = st.feet[i], o = st.feet[1 - i], hx = pos.x + cy * f.side * width, hz = pos.z - sy * f.side * width;
      if (f.t < 1) {
        f.t = Math.min(1, f.t + dt / f.dur); const left = (1 - f.t) * f.dur;
        f.to.set(hx + vx * left + (speed > .05 ? vx / speed * A : 0), 0, hz + vz * left + (speed > .05 ? vz / speed * A : 0)); f.yaw1 = yaw + f.side * -.10;
        const e = smooth(f.t); f.p.lerpVectors(f.from, f.to, e); f.lift = Math.sin(Math.PI * Math.pow(f.t, .8)) * (run ? .16 : f.side > 0 ? .022 : .05); f.yaw = f.yaw0 + wrap(f.yaw1 - f.yaw0) * e;
        if (f.t >= 1) { f.lift = 0; st.steps++; if (!frozen) { evt.pos.copy(f.p); events.emit('creature:step', evt); } }
      } else if (!frozen) {
        const dx = hx - f.p.x, dz = hz - f.p.z, behind = speed > .05 ? (dx * vx + dz * vz) / speed : Math.hypot(dx, dz), off = Math.hypot(dx, dz), twist = Math.abs(wrap(yaw - f.yaw));
        const free = o.t >= 1 || run && o.t > .5, turnWait = f.side === st.lastS && o.t >= 1 && off < A * 1.6;       // left, right, left
        if (free && !turnWait && (behind > A * .82 || off > (speed > .05 ? A * 1.5 : .13) || twist > .55)) {
          f.t = 0; f.from.copy(f.p); f.yaw0 = f.yaw; st.lastS = f.side; f.dur = run ? clamp(.52 / Math.max(speed, 1), .13, .26) : clamp(.44 / Math.max(speed, .8), .28, .46) * (f.side > 0 ? 1.22 : .92);      // the right leg drags
        }
      }
    }
  }

  function setFingers(t, dt, busy) {
    for (let i = 0; i < fingers.length; i++) {
      const g = fingers[i], c = curl[g.hand], live = wob(t * .9 + g.f * .8, g.f * 2.1 + g.hand * 4) * busy * (g.hand ? .05 : 1);
      let a = c[0] * (g.f === 1 ? .55 : 1) * (g.j === 1 ? .8 : g.j === 2 ? 1.12 : .72) + g.v * .07 * (1 - g.hand * .7) + live * .22;
      if (g.f === 1 && g.j === 1) a -= .18;
      g.bone.quaternion.setFromAxisAngle(g.axis, a); if (g.j === 1 && g.f > 1) g.bone.quaternion.premultiply(q0.setFromAxisAngle(g.side, g.sp * (c[1] + live * .06)));
    }
  }

  function footIK() {
    for (let i = 0; i < 2; i++) {
      const f = st.feet[i], L = legs[i]; pole.set(-Math.sin(f.yaw), 0, -Math.cos(f.yaw));
      v.copy(L.up.position).applyMatrix4(hips.matrixWorld); w.set(f.p.x, ankle + f.lift, f.p.z); const flat = Math.hypot(w.x - v.x, w.z - v.z), reach = legLen * .992, need = Math.sqrt(Math.max(0.01, reach * reach - Math.min(flat, reach * .9) ** 2));
      let heel = 0; if (v.y - w.y > need) { heel = v.y - w.y - need; w.y += heel; }                                       // tiptoe rather than slide
      L.solve(w, pole);
      L.end.parent.updateWorldMatrix(true, false); L.end.parent.matrixWorld.decompose(v, q0, S); q1.setFromAxisAngle(UPV, f.yaw);
      const pitch = clamp(-heel * 5 - (f.t < 1 ? f.lift * 4 * (1 - f.t * 1.6) : 0), -.9, .4); qr.setFromAxisAngle(u.set(1, 0, 0), pitch); L.end.quaternion.copy(q0.invert().multiply(q1).multiply(qr));
      B(i ? 'toeR' : 'toeL').quaternion.setFromAxisAngle(u.set(1, 0, 0), -Math.min(0, pitch) * .8);
    }
  }

  /** b = the brain. Everything below is driven by its public fields only. */
  function update(dt, b, player) {
    const t = st.t += dt, pos = b.position, yaw = b.yaw, moving = b.speed > .06, hunt = b.state === 'hunt', posed = st.pose, sp = b.speed;
    fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw)); right.set(Math.cos(yaw), 0, -Math.sin(yaw));
    // which body does she wear just now
    if (hunt && !st.wasHunt) { st.noticeT = b.rage ? 0 : .55; st.shake = 1; } st.wasHunt = hunt; st.noticeT = Math.max(0, st.noticeT - dt);
    const doorWork = b.doorT > 0 && b.door;
    const name = posed ? posed : hunt ? (st.noticeT > 0 ? 'notice' : doorWork ? 'door' : 'hunt') : b.state === 'attack' ? 'grab' : doorWork ? 'door' : b.state === 'investigate' ? 'stalk' : b.state === 'search' ? 'search' : moving ? 'walk' : 'stand';
    const P = poses[name]; mix.target.set(P.a);
    const rate = st.fresh ? 0 : name === 'hunt' ? 9 : name === 'notice' ? 22 : hunt ? 11 : name === 'grab' ? 12 : 3.6;
    for (let i = 0; i < 3; i++) { curl[0][i] = st.fresh ? P.L[i] ?? 0 : damp(curl[0][i], P.L[i] ?? 0, rate, dt); curl[1][i] = st.fresh ? P.R[i] ?? 0 : damp(curl[1][i], P.R[i] ?? 0, rate, dt); }
    st.drop = st.fresh ? P.drop : damp(st.drop, P.drop, hunt ? 8 : 3, dt);

    // steps
    st.turn = damp(st.turn, wrap(yaw - st.lastYaw) / Math.max(dt, 1e-3), 6, dt); st.lastYaw = yaw;
    root.updateMatrixWorld(); feet(dt, pos, yaw, fwd.x * sp, fwd.z * sp, sp, hunt && sp > 1.8, false);
    const fl = st.feet[0], fr = st.feet[1], swing = fl.t < 1 ? Math.sin(Math.PI * fl.t) : fr.t < 1 ? -Math.sin(Math.PI * fr.t) : 0;       // +1 = left foot in the air
    st.sway = damp(st.sway, swing, 14, dt); const go = clamp(sp / 1.0, 0, 1), rs = hunt ? 1 : 0;
    // the hitch: she glides on the left leg, then the right one drags and catches up
    const drag = fr.t < 1 ? Math.sin(Math.PI * fr.t) : 0, push = fl.t < 1 ? Math.sin(Math.PI * fl.t) : 0;
    st.rootScale = hunt || posed ? 1 : damp(st.rootScale, 1.12 + push * .16 - drag * .50, 16, dt);

    /* breath, sway, tremor */
    const br = Math.sin(t * (hunt ? 7 : 1.5)), calm = posed === 'still' ? .35 : 1, br2 = Math.max(0, br) * (hunt ? .03 : .016);
    mix.plus('chest', br * -.012); mix.plus('spine2', br * .008); mix.plus('clavL', 0, 0, -br2); mix.plus('clavR', 0, 0, br2); mix.plus('jaw', -.02 * Math.max(0, br));
    mix.plus('spine1', wob(t * .5, 1) * .012 * calm, wob(t * .37, 2) * .03 * calm, wob(t * .43, 3) * .018 * calm);
    mix.plus('neck1', wob(t * .6, 4) * .02 * calm, 0, wob(t * .47, 5) * .025 * calm); mix.plus('armL', wob(t * .55, 6) * .025 * calm, 0, wob(t * .4, 7) * .012); mix.plus('foreL', wob(t * .7, 8) * .03 * calm);
    if (!hunt && go > 0) {        // the glide: level hips, the drag shows in the shoulders and the neck
      mix.plus('hips', 0, st.sway * .05 * go, st.sway * -.020 * go); mix.plus('spine1', 0, st.sway * -.05 * go, drag * .055 * go); mix.plus('chest', drag * -.05 * go, st.sway * -.05 * go, drag * -.03 * go);
      mix.plus('neck1', drag * -.07 * go, 0, 0); mix.plus('head', drag * .10 * go, 0, drag * .09 * go); mix.plus('clavR', 0, 0, drag * .10 * go); mix.plus('armL', st.sway * -.09 * go); mix.plus('armR', st.sway * .035 * go);
    }
    if (name === 'hunt') {        // broken run: everything a little late and not quite symmetrical
      const k = clamp(sp / 2.5, 0, 1), s = st.sway; mix.plus('hips', 0, s * .20 * k, s * -.09 * k); mix.plus('spine1', 0, s * -.16 * k, s * .10 * k); mix.plus('chest', wob(t * 9, 1) * .05, s * -.18 * k, wob(t * 7, 2) * .06); mix.plus('neck2', wob(t * 11, 3) * .05, s * .08 * k, wob(t * 8, 4) * .08);
      mix.plus('armL', wob(t * 5, 5) * .16 + s * -.22 * k, 0, wob(t * 6, 6) * .10); mix.plus('foreL', wob(t * 7, 7) * .20); mix.plus('handL', wob(t * 9, 8) * .18); mix.plus('armR', s * .5 * k, 0, wob(t * 5, 9) * .10); mix.plus('foreR', wob(t * 6, 3) * .18); mix.plus('jaw', wob(t * 13, 1) * .10);
    }
    if (st.shake > 0) { st.shake = Math.max(0, st.shake - dt * 2.4); const k = st.shake * st.shake; mix.plus('head', Math.sin(t * 61) * .06 * k, Math.sin(t * 73) * .16 * k, Math.sin(t * 57) * .14 * k); mix.plus('chest', Math.sin(t * 49) * .02 * k); }
    // a small wrong jerk of the head now and then
    st.tick -= dt; if (st.tick < 0) { st.tick = 3.5 + Math.abs(wob(t * 3.3, 1)) * 9; st.tickA = 1; st.tickY = wob(t * 7, 2) > 0 ? 1 : -1; }
    if (st.tickA > 0) { st.tickA = Math.max(0, st.tickA - dt * 2.2); const k = st.tickA > .85 ? (1 - st.tickA) / .15 : st.tickA / .85; if (posed !== 'still' && !hunt) { mix.plus('head', 0, st.tickY * .16 * k, st.tickY * .20 * k); mix.plus('clavL', 0, 0, -.05 * k); } }
    // listening: the head tips over one way, waits, tips the other way
    if (!hunt && !posed && (b.listening > 0 || b.state === 'search')) { if ((st.tiltT -= dt) < 0) { st.tiltT = 1.1 + Math.abs(wob(t * 2.1, 3)) * 2.2; st.tiltGoal = (st.tiltGoal > 0 ? -1 : 1) * (.22 + Math.abs(wob(t * 1.7, 5)) * .30); } } else st.tiltGoal = 0;
    st.tilt = damp(st.tilt, st.tiltGoal, 5, dt); mix.plus('head', 0, st.tilt * -.25, st.tilt * .62); mix.plus('neck2', 0, 0, st.tilt * .38);
    if (posed === 'facing_wall') { const k = Math.sin(t * 1.15); mix.plus('hips', k * .018); mix.plus('spine1', k * .014); mix.plus('head', Math.max(0, k) * -.05); }
    if (posed === 'bed_lean') { const k = Math.sin(t * .9), k2 = Math.sin(t * .9 + 1.4); mix.plus('armL', k * .10, 0, k * .10); mix.plus('foreL', k2 * .12); mix.plus('spine2', k * .02, k * .04); mix.plus('head', k2 * .03, k * .06); }
    if (posed === 'reach') { mix.plus('armL', wob(t * 1.4, 1) * .08, wob(t * 1.1, 2) * .06); mix.plus('handL', wob(t * 2.2, 3) * .15); }

    /* the face turns to the light first */
    let gy = 0, gx = 0;
    if (b.gazeOn > 0 && (!posed || posed === 'reach' || posed === 'door_peek' || posed === 'still')) {
      v.copy(b.gaze).sub(pos); const flat = Math.hypot(v.x, v.z); gy = clamp(wrap(Math.atan2(-v.x, -v.z) - yaw), -1.45, 1.45) * b.gazeOn; let bow = 0; for (let i = 0; i < 7; i++) bow += mix.now[i * 3]; gx = clamp(Math.atan2(b.gaze.y - 1.86, Math.max(.6, flat)) - .05 - bow, -.7, .6) * b.gazeOn;
    }
    const lr = hunt ? 14 : b.alert > .5 ? 7 : 3.2; st.lookY = st.fresh ? gy : damp(st.lookY, gy, lr, dt); st.lookX = st.fresh ? gx : damp(st.lookX, gx, lr, dt);
    const Y = st.lookY, Xx = st.lookX; mix.plus('chest', 0, Y * .10); mix.plus('neck1', Xx * .2, Y * .22); mix.plus('neck2', Xx * .3, Y * .28); mix.plus('head', Xx * .5, Y * .40, Y * -.08);

    /* the bell: a pendulum in a tired wrist */
    const ring = !hunt && !posed && (b.state === 'patrol' || b.state === 'stage') && moving; st.bellT += dt * (ring ? 1 : 0); const drive = ring ? Math.sin(st.bellT * Math.PI * 2 / 1.36) : 0;
    st.bellA = damp(st.bellA, ring ? 1 : 0, 2.5, dt); mix.plus('foreR', drive * .10 * st.bellA, drive * .17 * st.bellA); mix.plus('handR', 0, drive * .16 * st.bellA, drive * .20 * st.bellA);
    if (ring && Math.sign(drive) !== st.bellDir && drive) { st.bellDir = Math.sign(drive); if (st.bellDir > 0) { B('bell').getWorldPosition(bellEvt.pos); events.emit('creature:bell', bellEvt); } }
    st.hv += (-st.hx * 160 - st.hv * 5 + st.turn * 1.5 + drive * 26 * st.bellA + st.sway * go * 4) * dt; st.hx += st.hv * dt; B('bell').rotation.set(clamp(st.hx * .5, -.5, .5), clamp(st.hx, -.7, .7), 0);

    /* put it together */
    mix.apply(dt, rate, st.fresh); setFingers(t, dt, hunt ? 1 : b.state === 'search' ? .9 : .35);
    st.lean = damp(st.lean, hunt ? clamp(st.turn * -.05, -.18, .18) : 0, 5, dt); hips.rotation.z += st.lean;
    const bob = name === 'hunt' ? Math.abs(st.sway) * .05 - .02 : -drag * .022 * go;
    hips.position.set(st.sway * -.018 * go * (hunt ? 1.6 : 1), hipsY - st.drop + bob, hipsZ + (name === 'hunt' ? .12 : name === 'bed_lean' ? .20 : name === 'facing_wall' ? .03 : .015));
    root.updateMatrixWorld(); footIK();
    // left hand: door handle, wall or cupboard she feels along
    let ik = 0;
    if (doorWork) { const q = b.door.def, al = q.axis === 'x', hx = al ? q.c + .36 * (q.w > 1.2 ? .15 : 1) : q.at, hz = al ? q.at : q.c + .36 * (q.w > 1.2 ? .15 : 1); doorP.set(hx, 1.05, hz).addScaledVector(fwd, -.05); v.copy(doorP).sub(pos); if (v.length() < 1.35) { targetL.copy(doorP); ik = 1; } }
    else if (b.feel > 0 && !moving && b.state === 'search') { targetL.copy(pos).addScaledVector(fwd, .52).addScaledVector(right, -.10 + Math.sin(t * .8) * .20); targetL.y = 1.22 + Math.sin(t * 1.25) * .20 + Math.max(0, Math.sin(t * 3.1)) * .02; ik = b.feel * .9; }
    st.ikL = damp(st.ikL, ik, 5, dt); if (st.ikL > .01) { armPole(0); arms[0].solve(targetL, pole, st.ikL); }
    face(); st.fresh = false;
  }
  function armPole(i) { pole.copy(right).multiplyScalar(i ? .55 : -.55).addScaledVector(fwd, -.35); pole.y = -.75; }
  function face() { headB.updateWorldMatrix(true, false); st.face.set(0, .055, -.10).applyMatrix4(headB.matrixWorld); }

  /* ---------- the end: she takes his head in her hands. T seconds, driven against the camera every frame. ---------- */
  const KILL = 2.3, cp = new Vector3(), cd = new Vector3(), cr = new Vector3(), cu = new Vector3(), cq = new Quaternion(), start = new Vector3(), at = new Vector3(), headQ = new Quaternion();
  function startKill(camera, b) { start.copy(b.position); st.killYaw = b.yaw; st.shake = .8; st.pose = null; st.rise = 0; }
  function updateKill(dt, T, camera, b) {
    const t = st.t += dt; camera.getWorldPosition(cp); camera.getWorldQuaternion(cq); cd.set(0, 0, -1).applyQuaternion(cq); cr.set(1, 0, 0).applyQuaternion(cq); cu.set(0, 1, 0).applyQuaternion(cq); cd.y *= .35; cd.normalize();
    const come = ramp(0, .36, T), press = ramp(1.62, 2.24, T), open = ramp(.72, 1.75, T), slip = ramp(1.02, 1.72, T), grip = ramp(.46, .60, T), tilt = ramp(.75, 1.9, T);
    const dist = lerp(lerp(1.05, .40, come), .30, ramp(.5, 1.6, T)) - press * .165, faceYaw = Math.atan2(cd.x, cd.z);           // looking back at him
    at.copy(cp).addScaledVector(cd, dist); at.y = cp.y + .028 + open * .022 + press * .052;
    b.yaw = b.yaw + wrap(faceYaw - b.yaw) * (1 - Math.exp(-dt * 16)); const yaw = b.yaw; fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw)); right.set(Math.cos(yaw), 0, -Math.sin(yaw));
    mix.target.set(poses.grab.a); curl[0][0] = curl[1][0] = damp(curl[0][0], -.04 + ramp(.36, .6, T) * .60 + Math.sin(t * 17) * .03, 16, dt); curl[0][1] = curl[1][1] = damp(curl[0][1], .30 - grip * .18, 14, dt);
    const j = B('jaw'), trem = .4 + open; mix.plus('jaw', -open * .62 - press * .16 + Math.sin(t * 43) * .012 * open); mix.plus('head', open * .13 + Math.sin(t * 31) * .010 * trem, Math.sin(t * 27) * .012 * trem, tilt * .30 + Math.sin(t * 23) * .012 * trem); mix.plus('neck2', 0, 0, tilt * .10); mix.plus('chest', Math.sin(t * 19) * .012);
    mix.plus('gauze', slip * .06, slip * .05, slip * .26);
    if (st.shake > 0) { st.shake = Math.max(0, st.shake - dt * 1.6); mix.plus('head', 0, Math.sin(t * 71) * .10 * st.shake, Math.sin(t * 59) * .12 * st.shake); }
    mix.apply(dt, 13, false); setFingers(t, dt, .25); B('bell').visible = false; B('gauze').position.y = R.get('gauze').y - R.get('head').y + slip * .030; B('gauze').position.z = R.get('gauze').z - R.get('head').z - slip * .009; j.position.y = R.get('jaw').y - R.get('head').y - open * .012;
    headQ.setFromAxisAngle(UPV, yaw); q1.setFromAxisAngle(u.set(1, 0, 0), -.02 + open * .16 + press * .20 + Math.sin(t * 31) * .008 * trem); headQ.multiply(q1); q1.setFromAxisAngle(u.set(0, 0, 1), tilt * .30 + Math.sin(t * 23) * .010 * trem + Math.sin(t * 59) * .10 * st.shake); headQ.multiply(q1);
    // place her so that the face lands on `at`: feet on the floor, knees and hips give the height
    hips.position.set(0, hipsY - st.drop + (st.rise ?? 0), hipsZ + .10); root.position.copy(b.position); root.rotation.y = yaw; root.updateMatrixWorld(); headB.parent.matrixWorld.decompose(v, q0, S); headB.quaternion.copy(q0.invert().multiply(headQ)); face();
    const k = 1 - Math.exp(-dt * 26); v.copy(at).sub(st.face); b.position.x += v.x * k; b.position.z += v.z * k; st.rise = clamp((st.rise ?? 0) + v.y * k, -.75, .10); hips.position.y = hipsY - st.drop + st.rise; root.position.copy(b.position); root.updateMatrixWorld();
    feet(dt, b.position, yaw, v.x * 3, v.z * 3, Math.min(2, v.length() * 4), false, true); for (const f of st.feet) if (Math.hypot(f.p.x - b.position.x, f.p.z - b.position.z) > .35) { f.p.set(b.position.x + right.x * f.side * .1, 0, b.position.z + right.z * f.side * .1); f.yaw = yaw; } footIK();
    // she takes his head: open hands rise in front of the lens, then sweep round either side of it and close behind his ears
    const rise = ramp(.02, .34, T), round = ramp(.40, .62, T);
    for (let i = 0; i < 2; i++) {
      const sd = i ? -1 : 1, tr = i ? targetR : targetL, wide = lerp(lerp(.46, .235, rise), .300, round) + Math.sin(t * 29 + i) * .0015, fwdD = lerp(lerp(.62, .40, rise), .10, round);
      tr.copy(cp).addScaledVector(cr, sd * wide).addScaledVector(cd, fwdD).addScaledVector(cu, lerp(lerp(-.62, -.215, rise), -.10, round) + (i ? .012 : -.012)); pole.copy(right).multiplyScalar(i ? .9 : -.9); pole.y = -.5; arms[i].solve(tr, pole);
      const back = lerp(.22, .95, round); u.copy(cu).multiplyScalar(1.02 - back * .8).addScaledVector(cd, -back).addScaledVector(cr, sd * lerp(-.18, .05, round)).normalize(); aimHand(arms[i].end, i, u, w.copy(cr).multiplyScalar(-sd * lerp(.55, 1, round)).addScaledVector(cd, -.8 * (1 - round)));
    }
    face();
  }
  const hf = ['L', 'R'].map((s, i) => { const dir = R.get('f31' + s).clone().sub(R.get('hand' + s)).normalize(), a = R.get('f21' + s).clone().sub(R.get('hand' + s)), b = R.get('f51' + s).clone().sub(R.get('hand' + s)), palm = new Vector3().crossVectors(a, b).normalize(); if (palm.x * (i ? 1 : -1) > 0) palm.negate(); return { dir, palm }; });
  const M = [new Vector3(), new Vector3(), new Vector3()], qa = new Quaternion(), qb = new Quaternion(); let mat = null;
  function basis(out, y, z) { M[1].copy(y).normalize(); M[0].crossVectors(M[1], z).normalize(); M[2].crossVectors(M[0], M[1]); mat ??= root.matrix.clone(); return out.setFromRotationMatrix(mat.makeBasis(M[0], M[1], M[2])); }
  function aimHand(H, i, dir, palm) { basis(qa, hf[i].dir, hf[i].palm).invert(); basis(qb, dir, palm).multiply(qa); H.parent.updateWorldMatrix(true, false); H.parent.matrixWorld.decompose(v, q0, S); H.quaternion.copy(q0.invert().multiply(qb)); }

  function setPose(n) { st.pose = n && poses[n] ? n : null; st.fresh = true; B('bell').visible = true; B('gauze').position.copy(R.get('gauze')).sub(R.get('head')); B('jaw').position.copy(R.get('jaw')).sub(R.get('head')); st.rise = 0; }
  return { update, updateKill, startKill, setPose, snap, st, killLength: KILL, poses: Object.keys(poses), legs };
}

// The hospital's own lights, once the power is back: which of them live, how each one starts and flickers, and the four that really light the room.
import { roomAt } from '../layout.js';
import { rng } from '../core/rng.js';
import { lamps, air, LAMPS, LV } from './lightmodel.js';
import { Slots, writeRoom } from './portals.js';

const KIND = {                  // candela, colour, how much is thrown down
  tube: { cd: 14, rgb: [0.80, 1.0, 0.86], down: 0.85 },
  bulb: { cd: 10, rgb: [1.0, 0.74, 0.44], down: 0.35 },
  theatre: { cd: 24, rgb: [0.95, 1.0, 0.93], down: 1.0 },
};

export function createLamps(ctx) {
  const r = rng('lamps');
  const list = (ctx.level?.fixtures ?? []).map((f, i) => {
    const kind = KIND[f.kind] ? f.kind : 'tube', roll = r();
    // corridors keep a rhythm of light and dark; nobody has changed a tube since 1962
    const mode = kind === 'theatre' ? 'ok' : roll < 0.24 ? 'dead' : roll < 0.48 ? 'bad' : 'ok';
    return { f, i, kind, k: KIND[kind], room: f.room ?? roomAt(f.position.x, f.position.z), mode, down: f.light?.kind === 'shade' || f.light?.kind === 'lamp' ? 0.92 : KIND[kind].down, level: 0, sent: -1, wait: 0, t: 0, hold: 0, on: 0, start: 0, blinks: 0, force: 0, seed: r() * 100, tint: r.range(-0.05, 0.05) };
  });
  for (const l of list) { l.f.setLevel?.(0.02); l.f.setLevel?.(0); }        // whatever the building starts with, it starts dark
  const body = ctx.scene.getObjectByName('lamp_body'); if (body?.material?.emissiveIntensity > 1) body.material.emissiveIntensity = 0;   // the yard lamp's own glow map ignores the switch
  // Every room and every stretch of corridor must have at least one lamp that works
  const alive = new Set(list.filter(l => l.mode !== 'dead').map(l => l.room));
  for (const l of list) if (!alive.has(l.room)) { l.mode = 'ok'; alive.add(l.room); }
  for (const l of list) if (l.room === 'corridorN' && l.mode === 'dead') l.mode = 'bad';   // the last chase starts here: she must be seen coming
  let on = false, pick = 0, dying = null, vx = 0, vz = 0, fx = 0, fz = 0, room = null, any = 0;
  const slots = new Slots(LAMPS, 0.35);
  const score = i => {
    const l = list[i]; if (l.mode === 'dead' || (!on && l !== dying)) return Infinity;
    const dx = l.f.position.x - vx, dz = l.f.position.z - vz, d = Math.hypot(dx, dz); if (d > 26) return Infinity;
    return d - (dx * fx + dz * fz) * 0.35 - (l.room === room ? 5 : 0);     // lamps ahead of the eye matter more than those behind
  };

  function drive(l, dt) {
    if (l === dying) {                       // one tube that never quite died: long dark, a few tries, a dull glow
      if ((l.hold -= dt) < 0) { l.blinks = l.blinks > 0 ? l.blinks - 1 : Math.floor(2 + Math.random() * 7); l.on = l.blinks % 2 ? 0.25 + Math.random() * 0.75 : 0.04; l.hold = l.blinks ? 0.03 + Math.random() * 0.13 : 0.9 + Math.random() * 3.6; if (!l.blinks) l.on = Math.random() < 0.75 ? 0.34 : 0.06; }
      l.level += (l.on - l.level) * Math.min(1, dt * 30); return l.level;
    }
    if (!on || l.mode === 'dead') return l.level = l.level < 0.01 ? 0 : l.level * Math.exp(-dt * 14);
    l.t += dt; if (l.t < l.start) return l.level = 0;
    let want;
    if (l.kind === 'bulb') want = 1 - Math.exp(-(l.t - l.start) * 3);
    else if (l.blinks > 0) {                 // starter clicking: ends glow, tube strikes and fails, then catches
      if ((l.hold -= dt) < 0) { l.blinks--; l.on = l.on > 0.3 ? 0.05 + Math.random() * 0.08 : 0.5 + Math.random() * 0.5; l.hold = l.on > 0.3 ? 0.025 + Math.random() * 0.07 : 0.06 + Math.random() * 0.34; }
      want = l.on;
    } else want = Math.min(1, 0.72 + (l.t - l.start) * 0.035);
    if (l.blinks <= 0 && (l.mode === 'bad' || l.force > 0)) {
      l.force -= dt;
      if ((l.hold -= dt) < 0) { const out = l.on > 0.5; l.on = out ? Math.random() * 0.35 : 1; l.hold = out ? 0.02 + Math.random() * 0.09 : l.force > 0 || Math.random() < 0.55 ? 0.03 + Math.random() * 0.16 : 0.8 + Math.random() * 4; }
      want *= l.on * (0.94 + 0.06 * Math.sin(l.t * 61 + l.seed));
    } else want *= 0.985 + 0.015 * Math.sin(l.t * 38 + l.seed);
    return l.level += (want - l.level) * Math.min(1, dt * (want > l.level ? 40 : 26));
  }

  return {
    list, slots, get on() { return on; },
    setPower(v, fromX = 12, fromZ = 3) {
      on = v; dying = null; pick = -100;
      for (const l of list) { l.t = 0; l.start = v ? 0.05 + Math.hypot(l.f.position.x - fromX, l.f.position.z - fromZ) * 0.05 + r() * 0.5 : 0; l.blinks = l.kind === 'tube' ? 2 + Math.floor(r() * 7) : l.kind === 'theatre' ? 3 : 0; l.on = 0; l.hold = 0; }
    },
    flicker(id, seconds) { for (const l of list) if (l.room === id) { l.force = Math.max(l.force, seconds); l.hold = 0; } },
    /** a single failing tube while the building is dead, for the title view */
    setDying(id, nearX) { if (on) return; dying = null; let b = 1e9; if (id) for (const l of list) if (l.room === id && Math.abs(l.f.position.x - nearX) < b) { b = Math.abs(l.f.position.x - nearX); dying = l; } pick = -100; },
    update(dt, cut) {
      const cam = ctx.camera, e = cam.matrixWorld.elements; vx = cam.position.x; vz = cam.position.z; fx = -e[8]; fz = -e[10];
      any = 0;
      for (const l of list) { const v = drive(l, dt) * (1 - cut); if (Math.abs(v - l.sent) > 0.008 || (v === 0 && l.sent !== 0)) { l.f.setLevel?.(v); l.sent = v; } if (v > 0) any = 1; }
      if ((pick -= dt) <= 0) { const jump = pick < -50; pick = 0.15; room = roomAt(vx, vz); slots.choose(list.length, score); if (jump) slots.snap(); for (let k = 0; k < LAMPS; k++) fill(k); }
      slots.step(dt);
      for (let k = 0; k < LAMPS; k++) {
        const i = slots.item[k], o = k * LV * 4; if (i < 0) { lamps[o + 5] = 0; continue; }
        if (seen[k] !== i) fill(k);
        const l = list[i], v = l.sent * slots.gain[k] * l.k.cd * (l === dying ? 1.5 : 1), warm = 1 - Math.min(1, l.sent * 1.4);
        lamps[o + 4] = v * l.k.rgb[0] * (1 + l.tint + warm * 0.25); lamps[o + 5] = v * l.k.rgb[1]; lamps[o + 6] = v * l.k.rgb[2] * (1 - l.tint - warm * 0.3);
      }
      air[7] = any;
      return any;
    },
  };
  function fill(k) {
    const i = slots.item[k]; seen[k] = i; if (i < 0) return; const l = list[i], p = l.f.position, o = k * LV * 4;
    lamps[o] = p.x; lamps[o + 1] = p.y - 0.12; lamps[o + 2] = p.z; lamps[o + 3] = l.kind === 'theatre' ? 9 : 8.5; lamps[o + 7] = l.down;
    writeRoom(lamps, o + 8, l.room, p.x, p.z, vx, vz, room, ctx.level?.doors);
  }
}
const seen = new Array(LAMPS).fill(-2);

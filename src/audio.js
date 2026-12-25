// Sound direction: what plays when. The graph is in audio/engine.js, levels in audio/mix.js, room acoustics in audio/rooms.js.
// Rule of the house: long quiet, then loud. Anything added here should make the building quieter, not busier.
import { rooms, roomAt, anchors, doors as doorDefs } from './layout.js';
import { options, quality } from './core/settings.js';
import { bank } from './audio/bank.js';
import { late } from './audio/mix.js';
import { classOf } from './audio/rooms.js';
import { createEngine, dB } from './audio/engine.js';

const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const rand = (a, b) => a + Math.random() * (b - a);
// how much of the storm reaches each room: windows or not, and how far inside
const STORM = { wardA: 0.8, childrens: 0.8, lobby: 0.75, laundry: 0.7, reception: 0.6, office: 0.6, washroom: 0.55, generator: 0.5 };
const DRIPS = [[4.6, 24.4, 'washroom'], [30.6, 14.2, 'hydro'], [33.9, 5.2, 'morgue'], [3.1, 7.2, 'wardA'], [27.5, 21.9, 'corridorS'], [9.3, 17.0, 'corridorW'], [21.0, 1.6, 'laundry']];

export function createAudio(ctx, { ac, tier = quality.tier } = {}) {
  const { events } = ctx, E = createEngine({ tier, volume: options.volume, ac });
  const api = { play: E.play, loop: E.loop, names: Object.keys(bank), unlock() {}, setTension() {}, setHeartbeat() {}, setRoom() {}, setPaused() {}, update() {}, engine: E };
  if (E.dead) return api;
  const { buses, ramp, listener } = E, now = () => E.ac.currentTime;
  api.ready = E.preload();

  let phase = ctx.state?.phase ?? 'menu', power = false, room = null, inside = false, paused = false, rage = false;
  let tension = 0, tensionAt = -9, heart = 0, heartAt = -9, stress = 0;      // stress = the value actually used, smoothed
  let T = 0, volume = options.volume, lastLoud = -99, hush = 0;
  const eye = { x: 22, y: 1.6, z: 28 };

  /* ---------- is something in the way? 0 = open air, 1 = walls and shut doors ---------- */
  const link = new Map();
  for (const d of doorDefs) if (d.b) { const k = [d.a, d.b].sort().join('|'); (link.get(k) ?? link.set(k, []).get(k)).push(d); }
  const occluded = p => {
    const e = ctx.player?.eye ?? listener, a = room ?? roomAt(e.x, e.z), b = roomAt(p.x, p.z);
    let clear; try { clear = ctx.nav?.losClear?.(e, p); } catch { clear = undefined; }
    if (clear ?? (a === b)) return 0;
    if (a === b) return 0.3;                                                   // round a cupboard, same air
    if (a && b && rooms[a].corridor && rooms[b].corridor) return 0.45;         // round a corner of the ring
    const ds = a && b ? link.get(a < b ? a + '|' + b : b + '|' + a) : null;
    if (ds) for (const d of ds) if (d.kind === 'arch' || (ctx.level?.doors?.get(d.id)?.openAmount ?? 0) > 0.25) return 0.5;
    return ds ? 0.8 : 1;
  };
  E.occlude = occluded;

  /* ---------- continuous layers: started when needed, stopped when silent for a while ---------- */
  const layers = {};
  function layer(key, name, vol, fade = 1.5, position = null, from = undefined, rate = 1) {
    let L = layers[key];
    if (vol < 0.004) { if (L) { L.v.setVolume(0, fade); L.idle ??= T; if (T - L.idle > fade * 2 + 3) { L.v.stop(0.1); delete layers[key]; } } return L?.v; }
    if (!L || !L.v.playing) L = layers[key] = { v: E.loop(name, { position, volume: vol, fade, offset: from ?? Math.random(), rate }), idle: null, last: vol };
    L.idle = null;
    if (Math.abs(vol - L.last) > 0.015 * Math.max(0.2, L.last)) { L.last = vol; L.v.setVolume(vol, fade); }
    if (position) L.v.setPosition(position);
    return L.v;
  }
  const kill = (key, fade = 0.1) => { layers[key]?.v.stop(fade); delete layers[key]; };

  const say = (name, o) => { if (phase !== 'menu') lastLoud = T; return E.play(name, o); };
  const inGame = () => phase === 'play';

  /* ---------- events ---------- */
  let side = 1;
  const SURF = { tile: 'step_tile', wood: 'step_wood', concrete: 'step_concrete', wet: 'step_wet', glass: 'step_glass' };
  events.on('step', ({ surface, run, crouch } = {}) => {
    if (!inGame()) return; side = -side;
    E.play(SURF[surface] ?? 'step_tile', { volume: (crouch ? 0.32 : run ? 1.75 : 1) * rand(0.82, 1.12), rate: (run ? 1.07 : crouch ? 0.93 : 1) * rand(0.95, 1.05) });
  });
  events.on('torch', ({ on, dead } = {}) => { if (inGame()) E.play(dead ? 'torch_flicker' : on ? 'torch_on' : 'torch_off'); });
  events.on('pickup', ({ type } = {}) => {
    if (type !== 'note') E.play({ fuse: 'pickup_fuse', key: 'pickup_key', battery: 'pickup_battery' }[type] ?? 'pickup_battery');
    if (type === 'fuse' && (ctx.state?.fuses ?? 0) >= 2) for (const n of late) E.ensure(n);          // the power stage is near: get its sounds ready
  });
  events.on('note', ({ open } = {}) => E.play(open ? 'paper_open' : 'paper_close'));
  events.on('door', ({ door, action } = {}) => {
    if (!door || phase === 'intro' || phase === 'menu') return;
    const position = door.position, big = door.def?.kind === 'double' || door.def?.kind === 'front', rate = (big ? 0.86 : 1) * rand(0.96, 1.04);
    if (action === 'open') { if (phase !== 'ended') say('door_open', { position, rate }); }
    else if (action === 'close') say('door_close', { position, rate, delay: clamp((door.dur ?? 1.25) * 0.93 - 0.56 / rate, 0, 3) });      // the event comes when it starts to swing; the thud belongs at the end
    else if (action === 'creak') E.play('door_creak', { position, rate: rate * rand(0.95, 1.2), volume: rand(0.3, 0.6) });
    else if (action === 'slam') say('door_slam', { position, rate, volume: big ? 1.25 : 1 });
    else if (action === 'locked') E.play('door_locked', { position, rate });
    else if (action === 'unlock') { E.play('pickup_key', { position, rate: 0.9 }); E.play('torch_off', { position, rate: 0.55, volume: 2.4, delay: 0.34 }); }
  });
  events.on('hide', ({ hide, inside: i } = {}) => {
    inside = !!i; const position = hide?.position;
    E.play('locker_open', { position, volume: 0.8 }); E.play('locker_close', { position, delay: 0.42, volume: i ? 0.8 : 0.6 });
    const t = 0.5; ramp(E.muffle.frequency, inside ? 1150 : E.CLEAR, t, now() + (i ? 0.55 : 0)); ramp(E.box.gain, inside ? 0.8 : 1, t);
    space();
  });
  events.on('fuse:installed', () => E.play('fuse_insert', { position: at(anchors.fuseBox.pos) }));
  events.on('power', ({ on } = {}) => {
    power = !!on; if (!power) return;
    const f = nearestLight(0); say('lights_hum_on', { position: f?.position });
  });
  events.on('lightning', ({ strength = 0.7, distance } = {}) => {
    let m = distance ?? 1400 * (1.5 - strength); if (m < 30) m *= 1000;                               // accept km or metres
    const near = m < 1300, delay = clamp(m / 343, 0.05, 7);
    E.play(near ? 'thunder_near' : 'thunder_far', { delay, volume: clamp(0.45 + strength * 0.65, 0.3, 1.1) * (phase === 'menu' ? 0.6 : 1), rate: rand(0.9, 1.06) });
  });
  events.on('scare', ({ name, position } = {}) => {
    const c = ctx.creature?.position;
    if (name === 'front_slam') { E.play('bolt_release', { position: at(anchors.exit.pos), rate: 0.84, volume: 0.45, delay: 0.42 }); return; }   // the slam itself comes from the door event
    if (name === 'rage') { rage = true; say('matron_scream', { position: c ? head(c) : undefined }); return; }
    if (name === 'kill') return hitAndSilence();
    const n = { wheelchair: 'wheelchair_roll', tv: 'radio_static', radio: 'radio_static', swing_bed_curtain: 'paper_close', bulb: 'bulb_pop', glass: 'glass_break' }[name] ?? (bank[name] ? name : null);
    if (!n) return;
    const h = say(n, { position }); if (bank[n].loop) setTimeout(() => h.stop(0.6), 3500);
  });
  function hitAndSilence() {                                                  // full level at once, then the whole world is taken away
    for (const k in layers) kill(k, 0.02);
    E.play('jumpscare', { delay: 0.07 }); lastLoud = T; hush = 1;             // 70 ms of nothing first: the ear lets go, then it lands
    ramp(E.ears.gain, 0, 0.05); ramp(E.deaf.frequency, 420, 0.05); E.earRing(1.5, 8);
  }
  events.on('creature:see', () => spotted());
  events.on('creature:state', ({ state } = {}) => { if (state === 'hunt') spotted(); });
  let seenAt = -99;
  function spotted() {
    if (T - seenAt < 14 || !inGame()) return; seenAt = T;
    const c = ctx.creature?.position; say('matron_notice', { position: c ? head(c) : undefined }); if (!rage) E.play('stinger_hard', { delay: 0.12, volume: 0.9 });
  }
  let bellAt = -99, strokes = 0;                                               // she swings it every other step: mostly a touch, every third stroke a real ring
  events.on('creature:bell', ({ pos } = {}) => { bellAt = T; const p = pos ?? ctx.creature?.position; if (p) E.play('bell_single', { position: hand(p), rate: rand(0.992, 1.008), volume: ctx.creature?.state === 'hunt' || strokes++ % 3 === 0 ? rand(0.75, 1) : rand(0.22, 0.45) }); });
  let stepAt = -99, lx = 0, lz = 0, gone = 0;
  events.on('creature:step', ({ pos } = {}) => { stepAt = T; const p = pos ?? ctx.creature?.position; if (p) E.play('matron_step', { position: p, rate: rand(0.94, 1.05), volume: ctx.creature?.state === 'hunt' ? 1.25 : 1 }); });
  events.on('phase', ({ phase: p, ending } = {}) => {
    const was = phase; phase = p;
    if (p === 'play' && was !== 'paused') {                                   // hearing comes back slowly after waking in bed 13
      if (hush) { hush = 0; ramp(E.ears.gain, 1, 5); ramp(E.deaf.frequency, E.CLEAR, 7); E.earRing(0, 5); } else { ramp(E.ears.gain, 1, 1.5); ramp(E.deaf.frequency, E.CLEAR, 1.5); }
      inside = false; ramp(E.muffle.frequency, E.CLEAR, 0.2); ramp(E.box.gain, 1, 0.2); ghostAt = T + rand(38, 60); stress = 0;
    }
    if (p === 'ended') {
      for (const k in layers) kill(k, 1.2); ramp(E.box.gain, 0, 2.5);
      if (ending === 'admitted') { ramp(E.ears.gain, 0.8, 3); ramp(E.deaf.frequency, 2400, 1); ramp(E.box.gain, 1, 1); E.play('bell_far', { delay: 3.5, volume: 0.8 }); }
    }
    if (p === 'intro') for (const k of ['dread']) layer(k, 'music_dread', 0, 2);
  });

  /* ---------- helpers that make small points without garbage in the frame loop ---------- */
  const P = () => ({ x: 0, y: 0, z: 0 }), set = (o, x, y, z) => { o.x = x; o.y = y; o.z = z; return o; };
  const at = a => ({ x: a[0], y: a[1], z: a[2] }), head = c => ({ x: c.x, y: 1.85, z: c.z }), hand = c => ({ x: c.x, y: 0.95, z: c.z });
  const bellPos = P(), rainPos = P(), genPos = at(anchors.generator.pos); genPos.y = 0.9;

  function space() { E.setSpace(inside ? 'locker' : classOf(room ?? 'lobby'), 0.45); }
  function enter(id) { if (!id || id === room) return; room = id; space(); }

  /* ---------- the far-off building ---------- */
  // Drips keep time in wet rooms. Every minute or so, something else, far away and once. Never twice in a row, never while she hunts.
  const dripAt = DRIPS.map(() => rand(0, 3)), dripPos = DRIPS.map(([x, z]) => ({ x, y: 0.05, z })), RAN = ['door_creak', 'metal_bang', 'door_creak', 'knock', 'wheelchair_roll', 'glass_break'];
  let ghostAt = 45, lastGhost = '';
  function drips() {
    for (let i = 0; i < DRIPS.length; i++) if (T > dripAt[i]) {
      dripAt[i] = T + rand(1.4, 3.6) * (Math.random() < 0.12 ? 2.5 : 1);
      const p = dripPos[i], d = Math.hypot(p.x - eye.x, p.z - eye.z);
      if (d < 13) E.play('drip', { position: p, volume: rand(0.5, 1), rate: rand(0.92, 1.1) });
    }
  }
  function ghosts() {
    if (T < ghostAt) return;
    const busy = stress > 0.4 || T - lastLoud < 22;
    ghostAt = T + (busy ? rand(8, 16) : rand(45, 95)); if (busy) return;
    let n; do n = RAN[Math.floor(Math.random() * ((ctx.state?.fuses ?? 0) ? RAN.length : 3))]; while (n === lastGhost); lastGhost = n;
    const far = anchors.patrol.filter(([x, z]) => { const d = Math.hypot(x - eye.x, z - eye.z); return d > 10 && d < 24 && roomAt(x, z) !== room; });
    if (!far.length) return;
    const [x, z] = far[Math.floor(Math.random() * far.length)];
    E.play(n, { position: { x, y: 1.2, z }, volume: rand(0.45, 0.8), rate: rand(0.86, 1.02) });
  }

  /* ---------- fixtures that buzz once the power is on ---------- */
  function nearestLight(skip) {
    const f = ctx.level?.fixtures; if (!f) return null; let a = null, b = null, da = 1e9, dbb = 1e9;
    for (const x of f) { const d = (x.position.x - eye.x) ** 2 + (x.position.z - eye.z) ** 2; if (d < da) { b = a; dbb = da; a = x; da = d; } else if (d < dbb) { b = x; dbb = d; } }
    return skip ? b : a;
  }

  /* ---------- breath and heart ---------- */
  let breathAt = 0, beatAt = 0, flickAt = 0, mBreathAt = 0, whispAt = 0, gust = 0.5, mood = 0, moodAt = 60;
  function body(d) {
    const pl = ctx.player, st = pl?.stamina ?? 1, winded = clamp((0.62 - st) / 0.5), near = d < 9 ? 1 - d / 9 : 0;
    const held = inside && d < 2.6;                                           // she is right outside: nobody breathes
    if (T > breathAt && !held) {
      if (winded > 0.05 || pl?.sprinting && st < 0.8) { const r = 0.92 + 0.3 * winded; E.play('breath_run', { rate: r * rand(0.97, 1.03), volume: (0.35 + 0.75 * winded) * (pl?.crouching || inside ? 0.6 : 1) }); breathAt = T + 1.02 / r + rand(0, 0.1); }
      else if (stress > 0.5 || inside) { E.play('breath_scared', { rate: rand(0.95, 1.06), volume: (inside ? 0.8 : 0.3) + 0.7 * clamp(stress - 0.4) }); breathAt = T + rand(2.6, 3.7); }
      else breathAt = T + 0.4;
    }
    const h = clamp(Math.max(heart, inside ? near * 1.1 : 0, winded * 0.45));
    if (h > 0.06 && T > beatAt) { const bpm = 64 + 78 * h; E.play('heartbeat', { volume: 0.12 + 1.05 * h * h + (held ? 0.35 : 0), rate: 0.94 + 0.3 * h }); beatAt = T + 60 / bpm * rand(0.985, 1.015); }
    else if (h <= 0.06) beatAt = T;
    if (pl?.torchOn && pl.battery < 0.15 && T > flickAt) { if (flickAt) E.play('torch_flicker', { volume: rand(0.5, 1) }); flickAt = T + rand(1.2, 5) * (0.4 + pl.battery * 5); }
  }

  /* ---------- her ---------- */
  function matron(c, d) {
    const s = c?.state, up = (!!c?.active || s === 'stage') && s !== 'dormant' && s !== 'pose', hunt = s === 'hunt' || s === 'attack';
    let v = 0;
    if (up) { v = hunt ? 1.15 : s === 'patrol' || s === 'investigate' || s === 'stage' ? 0.8 : 0.4; if (T - bellAt < 7 && !hunt) v *= 0.3; }          // when she rings single strokes the loop is only the clapper
    if (up || layers.bell) { if (c) set(bellPos, c.position.x, 0.95, c.position.z); const b = layer('bell', 'matron_bell_walk', v, hunt ? 0.25 : 0.8, bellPos, 0); if (b) { const r = hunt ? 1.0 + 0.5 : 1; if (b.rate !== r) b.setRate(r, 0.3); } }
    if (up) {                                                                 // if no step events come from her, count footfalls from how far she has moved
      const m = Math.hypot(c.position.x - lx, c.position.z - lz); lx = c.position.x; lz = c.position.z; gone += m < 1 ? m : 0;
      if (gone > (hunt ? 1.15 : 0.66)) { gone = 0; if (T - stepAt > 3) E.play('matron_step', { position: c.position, rate: rand(0.94, 1.05), volume: hunt ? 1.25 : 1 }); }
    }
    if (c && (up || s === 'pose') && d < 8 && T > mBreathAt) { mBreathAt = T + rand(5, 7.5); E.play('matron_breath', { position: head(c.position), volume: s === 'pose' ? 0.7 : 1, rate: hunt ? 1.25 : rand(0.94, 1.02) }); }
    if (up && s === 'search' && d < 11 && T > whispAt) { if (whispAt) E.play('matron_whisper', { position: head(c.position), volume: 0.8 }); whispAt = T + rand(7, 13); }
  }

  /* ---------- per frame ---------- */
  let slow = 0, vi = 0;
  function update(dt) {
    if (paused) return;
    T += dt;
    if (volume !== options.volume) { volume = options.volume; ramp(E.out.gain, volume, 0.08); }
    const cam = ctx.camera; if (cam) { const m = cam.matrixWorld.elements; set(eye, m[12], m[13], m[14]); E.setListener(eye, m); }
    if (!E.unlocked) return;
    const c = ctx.creature, live = c && (c.active || c.state === 'pose'), d = live ? Math.hypot(c.position.x - eye.x, c.position.z - eye.z) : 99;
    // tension comes from the director; if nobody sets it, work it out from her
    const own = !live ? 0.05 : c.state === 'hunt' ? 0.75 + 0.25 * clamp(1 - d / 12) : 0.7 * clamp(1 - d / 13), want = T - tensionAt < 1.5 ? tension : inGame() ? own : 0;
    stress += (want - stress) * Math.min(1, dt * (want > stress ? 3 : 0.5)); if (T - heartAt > 1.5) heart = clamp(stress * 1.25 - 0.4);
    if (inGame()) { body(d); matron(c, d); drips(); ghosts(); } else if (layers.bell) kill('bell', 0.3);
    refreshOne();
    if ((slow -= dt) > 0) return; slow = 0.12;
    if (inGame()) { const r = roomAt(eye.x, eye.z); if (r) enter(r); }
    beds();
  }
  let ambTo = 1, duckUntil = -1;
  let it = null;                                                              // one voice per frame gets its walls checked again
  function refreshOne() { it ??= E.voices.values(); const n = it.next(); if (n.done) it = null; else if (n.value.playing && n.value.src) n.value.refresh(); }

  function beds() {
    const menu = phase === 'menu', intro = phase === 'intro', play = phase === 'play', on = menu || intro || play;
    gust = clamp(gust + rand(-0.05, 0.05), 0.15, 1);
    const front = ctx.level?.doors?.get('front')?.openAmount ?? 0, near = room === 'lobby' ? 1 : room === 'corridorS' ? 0.35 : 0;
    const storm = menu ? 0.9 : intro ? 1.35 : Math.max(STORM[room] ?? 0.32, front * near * 1.7), open = intro ? 1 : menu ? 0.55 : Math.max((STORM[room] ?? 0) * 0.55, front * near);
    const rn = layer('rain', 'amb_rain_out', on ? storm * 0.8 : 0, 0.9); if (rn && rn.tone !== undefined) toneTo(rn, open); else if (rn) addTone(rn, open);
    layer('wind', 'amb_wind', on ? storm * gust * (menu ? 0.8 : 0.65) : 0, 2.5);
    layer('tone', 'amb_room_tone', play ? 1 : menu ? 0.5 : 0, 2);
    // rain at the nearest pane, so weather has a direction
    let w = null, best = 11; const ws = play && ctx.level?.windows; if (ws) for (const x of ws) if (x.room === room) { const q = Math.hypot(x.position.x - eye.x, x.position.z - eye.z); if (q < best) { best = q; w = x; } }
    if (w) set(rainPos, w.position.x, w.position.y, w.position.z);
    if (w || layers.pane) layer('pane', 'amb_rain_out', w ? 0.75 : 0, 0.7, rainPos);
    // power
    const pw = power && play; if (pw || layers.gen) layer('gen', 'generator_run', pw ? 1 : 0, 1.2, genPos);
    for (let i = 0; i < (tier === 'low' ? 1 : 2); i++) { const f = pw ? nearestLight(i) : null, k = 'hum' + i; if (f || layers[k]) layer(k, 'lights_hum', f ? (i ? 0.6 : 1) : 0, 0.3, f?.position); }
    // music. Below about 0.15 there is none: silence is the default state of this building.
    if (T > moodAt) { mood = mood ? 0 : 0.34; moodAt = T + (mood ? rand(16, 26) : rand(70, 130)); }        // once in a while the drone surfaces for no reason
    const s = play ? stress : 0, esc = play && power && (rage || s > 0.6) ? 1 : 0, hunt = esc ? 0 : smooth(0.62, 0.82, s);
    layer('escape', 'music_escape', esc * (0.7 + 0.3 * s), esc ? 0.7 : 3, null, 0);
    layer('hunt', 'music_hunt', hunt, hunt > (layers.hunt?.last ?? 0) ? 0.35 : 4.5, null, 0);
    layer('dread', 'music_dread', menu ? 0.55 : esc ? 0 : Math.max(smooth(0.17, 0.5, s) * (1 - 0.7 * hunt) * (inside ? 0.3 : 1), play && s < 0.3 ? mood : 0), 3.5);
    const a = T < duckUntil ? 0.3 : play && hunt > 0.5 ? 0.6 : 1; if (a !== ambTo) { ambTo = a; ramp(buses.amb.gain, a, a < 1 ? 0.8 : 3); }
  }
  // Indoors the storm is dull; at an open door it is not. The bed gets its own low-pass.
  function addTone(v, open) { const f = E.ac.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 0.4; f.frequency.value = 700 + 9000 * open * open; v.gain.disconnect(buses.amb); v.gain.connect(f); f.connect(buses.amb); v.filter = f; v.tone = open; }
  function toneTo(v, open) { if (Math.abs(open - v.tone) > 0.03) { v.tone = open; ramp(v.filter.frequency, 700 + 9000 * open * open, 0.5); } }

  /* ---------- public ---------- */
  api.unlock = () => E.unlock();
  api.play = (name, o) => { if (inGame() && !/^(step|torch|pickup|paper)/.test(name)) lastLoud = T; if (name === 'phone_voice') duckUntil = T + 7.6; return E.play(name, o); };
  api.setTension = v => { tension = clamp(v); tensionAt = T; };
  api.setHeartbeat = v => { heart = clamp(v); heartAt = T; };
  api.setRoom = id => enter(id);
  api.setVolume = v => { volume = v; ramp(E.out.gain, v, 0.08); };
  api.setPaused = on => {
    if (on === paused) return; paused = on;
    if (on) { ramp(E.master.gain, 0, 0.12); setTimeout(() => { if (paused) E.setRunning(false); }, 220); } else { E.setRunning(true); ramp(E.master.gain, 1, 0.35); }
  };
  api.update = update;
  Object.defineProperty(api, 'debug', { get: () => ({ phase, room, stress, tension, heart, T, voices: [...E.voices].map(v => v.name), layers: Object.fromEntries(Object.entries(layers).map(([k, l]) => [k, +l.last.toFixed(3)])) }) });
  space();
  return api;
}

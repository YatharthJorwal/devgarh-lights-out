// Story, objectives, scripted scares, death and endings.
import { Vector3 } from 'three';
import { anchors, doors, roomAt, rooms } from './layout.js';
import { notes, objectives, lines, endings } from './story.js';
import { store } from './core/settings.js';

const V = (x, y, z) => new Vector3(x, y, z);
const LIVES = 4;                                // the fourth time she catches you is the last
const wait = s => new Promise(r => setTimeout(r, s * 1000));

export function createDirector(ctx) {
  const { events, state, ui, player, level, props, creature, audio, atmosphere, interactables, input, view, camera, nav } = ctx;
  const door = id => level.doors.get(id);
  const seen = new Set();                       // one-time things already done
  const once = k => !seen.has(k) && !!seen.add(k);
  let timers = [], room = null, roomTime = 0, run = 0, carrying = 0, menuT = 0, quiet = 0, saveT = 0;
  const got = new Set(), been = new Set();      // pickups taken, rooms visited
  // Game-time timers: they stop with the game and are dropped on a new run.
  const after = (s, f) => timers.push({ t: s, f, run });
  const far = (min, points = anchors.patrol) => {  // a patrol point far from the player and out of sight
    const pts = points.map(([x, z]) => V(x, 0, z)).map(p => ({ p, d: p.distanceTo(player.position) }));
    const ok = pts.filter(o => o.d > min && !nav.losClear(V(o.p.x, 1.6, o.p.z), player.eye));
    return (ok.length ? ok[Math.floor(Math.random() * ok.length)] : pts.sort((a, b) => b.d - a.d)[0]).p;
  };
  /** Out of sight but not far: the closest hidden patrol point at least `min` metres off. */
  const lurk = min => {
    let best = null, bd = 1e9;
    for (const [x, z] of anchors.patrol) { const d = Math.hypot(x - player.position.x, z - player.position.z); if (d < min || d >= bd || nav.losClear(V(x, 1.6, z), player.eye)) continue; bd = d; best = V(x, 0, z); }
    return best ?? far(min);
  };
  const staged = () => creature.state === 'pose' || creature.state === 'stage';   // a scripted appearance is running
  const busy = () => ['hunt', 'attack', 'investigate', 'search'].includes(creature.state) || staged();
  const facing = new Vector3(), toward = new Vector3();
  /** Is the player looking at this spot, with nothing in the way? */
  const sees = (x, y, z, cos = 0.9) => {
    toward.set(x, y, z).sub(player.eye); const l = toward.length();
    return toward.multiplyScalar(1 / (l || 1)).dot(camera.getWorldDirection(facing)) > cos && nav.losClear(player.eye, tmp.set(x, 1.6, z));
  };
  const tmp = new Vector3();
  /** Call f(seconds waited) every 0.2 s of play until it returns true. */
  const watch = (f, t = 0) => after(0.2, () => { if (!f(t + 0.2)) watch(f, t + 0.2); });

  /* ---------- progress: kept in this browser, so leaving early costs nothing ---------- */
  const readSave = () => { const s = store.get('save'); return s?.v === 1 && Array.isArray(s.got) ? s : null; };
  function savedLine() { const s = readSave(); if (!s) return null; const n = s.got.filter(i => i.startsWith('fuse_')).length, m = Math.max(1, Math.round(s.time / 60)); return `${n ? `${n} of 4 fuses found` : 'No fuses yet'}, ${m} ${m === 1 ? 'minute' : 'minutes'} in`; }
  /** Only while it is calm: nobody should wake up in her hands. */
  function save() {
    if (!['play', 'paused'].includes(state.phase) || state.power || seen.has('power') || !seen.has('shut') || player.hidden || player.hiding || busy()) return false;
    if (creature.active && creature.position.distanceTo(player.position) < 8) return false;
    const p = player.position;
    store.set('save', { v: 1, got: [...got], been: [...been], seen: [...seen], carrying, installed: state.installed, deaths: state.deaths, time: Math.round(state.time), battery: player.battery, at: [+p.x.toFixed(2), +p.z.toFixed(2), +player.yaw.toFixed(2)], open: !door('pharmacy').locked });
    return true;
  }
  const forget = () => store.set('save', null);
  addEventListener('pagehide', save); document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });

  /* ---------- run control ---------- */
  function menu() {
    state.phase = 'menu'; events.emit('phase', { phase: 'menu' });
    creature.vanish(); input.enabled = false; menuT = 0;
    view.setFx({ danger: 0, pain: 0, glitch: 0, blackout: 0 });
    ui.hud(false); ui.fade(0, 0.6); ui.showMenu();
  }

  async function start(fresh = true) {
    const old = fresh ? null : readSave(); if (!old) forget();
    run++; chase = slow = 0; timers = []; seen.clear(); got.clear(); been.clear(); room = null; roomTime = 0; carrying = 0;
    Object.assign(state, { phase: 'intro', power: false, fuses: 0, installed: 0, deaths: 0, time: 0, reading: false });
    events.emit('phase', { phase: 'intro' });
    audio.unlock(); input.enabled = false;
    await ui.fade(1, 0.5);
    if (!old) await ui.showIntro(lines.intro);
    const f = door('front');
    if (old) restore(old); else { f.sealed = false; f.setOpen(true, 10); player.spawn(V(...anchors.playerStart.pos), anchors.playerStart.yaw); }
    player.setTorch(true);
    player.frozen = false; input.enabled = true; ui.hud(true);
    state.phase = 'play'; events.emit('phase', { phase: 'play' });
    ui.fade(0, 2.2);
    if (old) {
      after(1.6, () => { ui.subtitle(lines.resumed, 4); ui.objective(goalNow()); });
      if (state.fuses) after(14, () => wake(12)); else opening();
      return;
    }
    after(3.2, () => {
      f.slam(); f.sealed = true; once('shut');
      events.emit('scare', { name: 'front_slam' }); player.shake(0.35, 0.5);
      after(2.2, () => { ui.subtitle(lines.doorShut, 5); ui.objective(objectives.start); });
      after(8.2, () => { ui.subtitle(lines.plan(input.usingTouch ? 'Tap the folded sheet, top right.' : 'Press M.'), 5); ui.callMap?.(); });
      opening();
    });
  }
  const goalNow = () => state.installed === 4 ? 'Throw the switch' : state.fuses === 4 ? objectives.install : seen.has('box') || state.fuses ? objectives.fuses(state.fuses) : objectives.start;
  /** Put the building back the way it was left. */
  function restore(o) {
    for (const id of o.seen) seen.add(id); for (const id of o.been) been.add(id);
    for (const id of o.got) { got.add(id); props.pickups.get(id)?.take(true); if (id.startsWith('fuse_')) state.fuses++; if (id === 'dispensary_key') player.inventory.add(id); }
    state.installed = o.installed; carrying = o.carrying; state.deaths = o.deaths; state.time = o.time;
    props.fuseBox.setInstalled(state.installed); if (o.open) door('pharmacy').locked = false;
    const f = door('front'); f.setOpen(false, 20); f.sealed = true;
    const w = nav.nearestWalkable(o.at[0], o.at[1]) ?? { x: 22, z: 26 };
    player.spawn(V(w.x, 0, w.z), o.at[2]); player.battery = Math.max(0.35, o.battery);
  }
  /** Start her round somewhere out of sight. */
  function wake(min = 14) {
    if (state.phase !== 'play' || state.power) return; if (staged()) creature.vanish();
    // Already walking, but at the other end of the building and not on to him: bring her round.
    if (creature.active && ['patrol', 'search'].includes(creature.state) && creature.position.distanceTo(player.position) > min + 5) creature.vanish();
    if (!creature.active) { const p = lurk(min); creature.spawnAt(p.x, p.z, 0); }
    creature.activate(Math.max(1, state.fuses));
  }

  /* ---------- the plan ---------- */
  async function openPlan() {
    if (state.phase !== 'play' || state.reading || player.hiding) return;
    state.reading = true; input.enabled = false; events.emit('note', { id: 'plan', open: true });
    try { await ui.map({ x: player.position.x, z: player.position.z, yaw: player.yaw, been, fuses: got, told: seen.has('note:theatre'), key: player.inventory.has('dispensary_key'), shopOpen: !door('pharmacy').locked }); }
    finally { state.reading = false; input.enabled = true; events.emit('note', { id: 'plan', open: false }); }
  }

  /* ---------- fuse box, lever, exit, phone ---------- */
  const fb = anchors.fuseBox.pos;
  interactables.add({
    id: 'fusebox', position: V(fb[0] - 0.1, fb[1], fb[2]), radius: 2.0,
    enabled: () => state.phase === 'play' && !state.power,
    prompt: () => state.installed === 4 ? 'Throw the switch' : carrying ? (carrying > 1 ? 'Fit the fuses' : 'Fit the fuse') : 'Look at the fuse box',
    use: () => {
      if (state.installed === 4) return power();
      if (!carrying) { sawBox(); ui.subtitle(lines.fuseBox, 4); return; }
      sawBox();
      const n = carrying; carrying = 0;
      for (let i = 0; i < n; i++) after(0.55 * i, () => {
        state.installed++; props.fuseBox.setInstalled(state.installed);
        events.emit('fuse:installed', { n: state.installed }); events.emit('noise', { pos: player.position, radius: 5 });
        if (state.installed === 4) ui.objective('Throw the switch');
      });
    },
  });
  function sawBox() { if (early()) visitor(); if (once('box')) { ui.subtitle(lines.fuseBox, 5); ui.objective(state.fuses === 4 ? objectives.install : objectives.fuses(state.fuses)); } }

  async function power() {
    if (!once('power')) return;
    const r = run;
    props.fuseBox.setLever(1); audio.play('lever', { position: V(...fb) });
    after(0.9, () => { props.generator.setRunning(true); audio.play('generator_start', { position: V(...anchors.generator.pos) }); player.shake(0.12, 2); });
    after(3.1, () => {
      if (r !== run) return;
      state.power = true; events.emit('power', { on: true }); atmosphere.setPower(true);
      const f = door('front'); f.sealed = false; f.locked = false; audio.play('bolt_release', { position: f.position });
      ui.subtitle(lines.power, 5);
    });
    after(5.6, () => {
      ui.objective(objectives.escape);
      if (creature.active) creature.vanish();
      chase = 0.001;                               // she comes once the player steps out (see update)
    });
  }
  let chase = 0, slow = 0;
  function startChase(x, z, yaw) {
    chase = 0; creature.spawnAt(x, z, yaw); creature.setRage(true);
    events.emit('scare', { name: 'rage' }); player.shake(0.4, 0.8);
  }
  /** The last run should be a near miss: she is fast while far behind and only just faster than a walk when close,
   *  unless the player stops moving. */
  function paceChase(dt, d) {
    const v = Math.hypot(player.velocity.x, player.velocity.z);
    slow = v < 0.6 ? slow + dt : Math.max(0, slow - dt * 3);
    const want = Math.min(4.6, Math.max(2.05, 2.05 + (d - 4.5) * 0.28)) + Math.min(2, Math.max(0, slow - 1.2) * 1.6);
    creature.speedScale = want / 4.1;
  }

  interactables.add({
    id: 'phone', position: V(anchors.notes[1].pos[0] - 0.45, 0.85, anchors.notes[1].pos[2]), radius: 1.9,
    enabled: () => phone === 1 && state.phase === 'play', prompt: () => 'Answer',
    use: () => {
      phone = 2; ring?.stop?.(0.05); ring = null;
      audio.play('phone_voice', { position: V(anchors.notes[1].pos[0] - 0.45, 0.95, anchors.notes[1].pos[2]) });
      ui.subtitle('"Hello? Is that the electricity office?"', 3.4);
      after(3.6, () => ui.subtitle('"Please send a man. About the lights."', 3.4));
      after(7.4, () => ui.subtitle('The cable was cut thirty-two years ago.', 4));
    },
  });
  let phone = 0, ring = null;

  /* ---------- events ---------- */
  events.on('pickup', ({ id, type }) => {
    if (type !== 'note') { got.add(id); after(0.5, save); }
    if (type === 'note') return readNote(id);
    if (type === 'battery') { player.addBattery(0.5); ui.subtitle(lines.battery, 1.8); return; }
    if (type === 'key') { player.inventory.add(id); ui.subtitle(lines.key, 4); after(1.4, () => { door('office').isOpen && !busy() && door('office').slam(); }); return; }
    if (type !== 'fuse') return;
    state.fuses++; carrying++;
    const n = state.fuses;
    ui.subtitle(n === 1 ? lines.firstFuse : lines['fuse' + n], 5);
    ui.objective(n === 4 ? objectives.install : objectives.fuses(n));
    const here = player.position.clone();
    after(n === 1 ? 1.6 : 0.8, () => audio.play('bell_single', { position: far(12), volume: 0.9 }));
    after(n === 1 ? 4 : 1.5, () => {
      wake(n === 1 ? 9 : 10);
      // The first time, and now and then later, she comes to see who took it. The bell and the hint give time to put the torch out.
      if (n === 1 || Math.random() < 0.6) after(n === 1 ? 2.5 : 3, () => { if (creature.active) creature.hear(here, 60); });
      if (n === 1) after(1.2, () => { if (once('bell')) ui.subtitle(lines.bellNear, 5); });
    });
    if (n === 2) after(9, () => atmosphere.blackout(1.4));
  });

  async function readNote(id) {
    if (state.reading || !notes[id]) return;
    state.reading = true; input.enabled = false;
    events.emit('note', { id, open: true });
    try { await ui.note(notes[id]); } finally { state.reading = false; input.enabled = true; events.emit('note', { id, open: false }); }
    once('note:' + id);
    if (id === 'rules' && once('rulesbell')) after(1.2, () => audio.play('bell_far', { position: far(14) }));
    if (id === 'toetag' && once('tagbang')) after(1.5, () => { audio.play('metal_bang', { position: V(35.5, 1, 4) }); player.shake(0.25, 0.4); });
  }

  events.on('door', ({ door: d, action }) => {
    if (action === 'locked' && d.def?.key) {
      if (player.inventory.has(d.def.key)) { d.locked = false; events.emit('door', { door: d, action: 'unlock' }); after(0.5, () => d.setOpen(true, 1, player.position)); }
      else ui.subtitle(lines.locked, 3);
    } else if (action === 'locked' && d.id === 'front') ui.subtitle(lines.frontLocked, 3);
    else if (action === 'open' && d.id === 'front' && state.power && state.phase === 'play') escape();
  });
  let calls = 0;
  events.on('creature:state', ({ state: s, prev }) => { if (s === 'hunt') calls++; if (s === 'patrol' && prev === 'search' && !state.power) { creature.brain.leave(calls > 1 ? 45 : 28); calls = 0; } });
  events.on('creature:see', () => { if (!state.power && once('see')) ui.subtitle(lines.seen, 4); });
  events.on('creature:bell', ({ pos }) => { if (creature.active && !state.power && !seen.has('see') && pos?.distanceTo(player.position) < 16 && once('bell')) ui.subtitle(lines.bellNear, 4.5); });
  events.on('fuse:installed', () => after(0.4, save));
  events.on('hide', ({ inside }) => { if (inside && once('hide')) ui.subtitle(lines.hideFirst, 3.5); });
  events.on('caught', () => caught());

  async function caught() {
    if (state.phase !== 'play') return;
    const r = run;
    state.phase = 'caught'; events.emit('phase', { phase: 'caught' });
    if (player.hidden) player.leaveHide();
    player.frozen = true; input.enabled = false; ui.prompt(null);
    events.emit('scare', { name: 'kill' });
    view.setFx({ pain: 1, danger: 1 });
    if (creature.face) player.lookAt(creature.face, 0.25);
    await Promise.race([creature.kill(camera), wait(6)]);
    await ui.fade(1, 0.12);
    if (r !== run) return;
    creature.vanish(); state.deaths++; { const o = readSave(); if (o) store.set('save', { ...o, deaths: Math.min(LIVES - 1, state.deaths) }); }
    view.setFx({ pain: 0, danger: 0, glitch: 0 });
    if (state.deaths >= LIVES) return end('admitted');
    await wait(1.4);
    await ui.caught(state.deaths, lines['caught' + state.deaths]);
    if (r !== run) return;
    player.spawn(V(...anchors.respawn.pos), anchors.respawn.yaw);
    player.addBattery(0.35); player.frozen = false; input.enabled = true;
    state.phase = 'play'; events.emit('phase', { phase: 'play' });
    ui.fade(0, 2.5);
    creature.reset();
    after(state.power ? 4 : 9, () => {
      chase = 0;
      const p = state.power ? V(34.5, 0, 9.5) : far(18);
      creature.spawnAt(p.x, p.z, 0); creature.activate(Math.max(1, state.fuses)); if (state.power) creature.setRage(true);
    });
    ui.objective(state.power ? objectives.escape : goalNow());
  }

  async function escape() {
    state.phase = 'ended'; events.emit('phase', { phase: 'ended' });
    input.enabled = false; player.frozen = true; creature.vanish(); ui.prompt(null);
    audio.play('ending_rain');
    player.lookAt(V(22, 1.7, 36), 0.8);
    await wait(1.6); await ui.fade(1, 1.6); end('escape');
  }
  async function end(kind) {
    const r = run;
    state.phase = 'ended'; events.emit('phase', { phase: 'ended', ending: kind }); forget();
    input.enabled = false; creature.vanish(); ui.hud(false);
    await ui.ending(endings[kind]);
    if (r === run) resetWorld();
  }
  // Pickups, doors and lights are easiest to restore with a clean load.
  function resetWorld() { location.reload(); }

  /* ---------- she is seen before she is met ---------- */
  const early = () => state.phase === 'play' && !creature.active && !state.fuses && !state.power;
  const gone = (dark = 0.6) => { atmosphere.blackout(dark); after(Math.min(0.3, dark / 2), () => { if (staged()) creature.vanish(); }); };
  /** The first minute: she passes the archway, stops, turns her face to the torch, and walks on. */
  function opening() {
    if (seen.has('crossing')) return;
    after(5, () => watch(t => {
      if (!early() || t > 150) return true;
      if (staged()) return false;
      const p = player.position;
      if (room === 'lobby' && p.z > 25.4 && sees(22, 1.5, 22, 0.88)) { once('crossing'); cross(); return true; }
      if (room === 'corridorS') {                              // he was quicker: he sees her back go round the far corner instead
        const west = Math.sin(player.yaw) > 0, x = west ? 13.2 : 30.8, d = Math.abs(p.x - x);
        if (d > 6 && d < 15 && sees(x, 1.5, 21.5, 0.94)) { once('crossing'); corner(west); return true; }
      }
      return false;
    }));
  }
  const tooClose = () => creature.state === 'stage' && creature.position.distanceTo(player.position) < 3.4;
  function cross() {
    const from = player.position.x > 22 ? 17 : 27, to = 44 - from;
    creature.spawnAt(from, 21.5, 0);
    creature.stage([[from > 22 ? 21 : 23, 21.5]], 1.2, () => {
      if (player.torchOn) creature.stareAt(player.eye);
      audio.play('stinger_soft', { volume: 0.8 });
      after(1.5, () => { if (creature.state === 'stage') creature.stage([[to, 21.5]], 1.2, () => creature.vanish()); });
      after(4.5, () => ui.subtitle(lines.crossing, 4.5));
    });
    watch(t => { if (creature.state !== 'stage') return true; if (tooClose()) { gone(0.8); return true; } return t > 25; });
  }
  function corner(west) {
    creature.spawnAt(west ? 13.2 : 30.8, 21.5, west ? Math.PI / 2 : -Math.PI / 2);
    creature.stage([[west ? 9.5 : 34.5, 21.3], [west ? 9.5 : 34.5, 15]], 1.15, () => creature.vanish());
    after(1.2, () => audio.play('stinger_soft', { volume: 0.7 })); after(4, () => ui.subtitle(lines.crossing, 4.5));
    watch(t => { if (creature.state !== 'stage') return true; if (tooClose()) { gone(0.8); return true; } return t > 25; });
  }
  /** Somebody stands with her face to the wall, just at the end of the light. */
  function wallflower() {
    after(0.8, () => {
      if (!early() || staged() || room !== 'corridorN') return void seen.delete('silhouette');
      const p = player.position.x, dir = Math.sin(player.yaw) > 0 ? -1 : 1;
      const spot = [15.6, 17.6, 23.6, 29.6, 34].map(x => [x, Math.abs((x - p) * dir - 10.5)]).filter(([x]) => Math.abs(x - p) > 7.5).sort((a, b) => a[1] - b[1])[0];
      if (!spot) return void seen.delete('silhouette');
      const x = spot[0], z = 8.62;
      creature.spawnAt(x, z, 0); creature.pose('facing_wall');
      watch(t => {
        if (creature.state !== 'pose') return true;
        const d = player.position.distanceTo(creature.position);
        if ((d < 13 && player.torchOn && sees(x, 1.6, z, 0.95)) || d < 4.5) { audio.play('stinger_soft'); after(d < 5 ? 0.2 : 1.5, () => { gone(); after(1.8, () => audio.play('bell_far', { position: V(x, 1.4, z) })); }); return true; }
        // He never looked, or went another way: nobody poses for an empty corridor. Try again next time.
        if (t > 25 || (room !== 'corridorN' && !nav.losClear(player.eye, tmp.set(x, 1.6, z)))) { creature.vanish(); if (t < 25) seen.delete('silhouette'); return true; }
        return false;
      });
    });
  }
  /** While he studies the fuse box, the door behind him opens. */
  function visitor() {
    if (!once('visitor')) return;
    after(3.5, () => watch(t => {
      if (!early() || t > 30) return true;
      if (room !== 'generator') { seen.delete('visitor'); return true; }
      if (staged() || sees(12, 1.5, 7.6, 0.35)) return false;
      door('gen_hall').setOpen(true, 0.6, V(12, 0, 9)); audio.play('door_creak', { position: V(12, 1.2, 8) });
      creature.spawnAt(12, 8.5, 0); creature.pose('still');
      watch(w => {
        if (creature.state !== 'pose') return true;
        const d = player.position.distanceTo(creature.position), seenHer = sees(12, 1.6, 8.5, 0.9);
        if (seenHer || d < 3.2) { audio.play(d < 4 ? 'stinger_hard' : 'stinger_soft'); player.shake(0.15, 0.4); after(d < 3.2 ? 0.05 : 1.0, () => gone(1)); return true; }
        if (w > 16) { audio.play('matron_whisper', { position: V(12, 1.6, 8.5) }); creature.vanish(); return true; }
        return false;
      });
      return true;
    }));
  }

  /* ---------- scripted scares ---------- */
  function onEnter(id) {
    been.add(id);
    if (id === 'generator') after(0.8, () => { if (room === 'generator') sawBox(); });
    if (id === 'corridorN' && early() && !staged() && once('silhouette')) wallflower();
    if (id === 'corridorS' && state.time > 45 && state.fuses >= 1 && once('wheelchair')) after(1.2, () => { props.moveScare('wheelchair'); });
    if (id === 'lobby' && state.time > 60 && phone === 0) { phone = 1; ring = audio.loop?.('phone_ring', { position: V(13.2, 0.9, 27.6), volume: 0.8, fade: 0 }) ?? audio.play('phone_ring', { position: V(13.2, 0.9, 27.6) }); after(28, () => { if (phone === 1) { ring?.stop?.(0.05); phone = 3; } }); }
    if (id === 'childrens' && once('child')) after(3.5, () => props.moveScare('rocking_chair'));
    if (id === 'childrens' && state.fuses >= 1 && once('ball')) after(9, () => props.moveScare('ball'));
    if (id === 'laundry' && once('rat')) after(2.5, () => props.moveScare('rat'));
    if (id === 'wardA' && state.fuses < 2 && once('curtain')) after(5, () => props.moveScare('swing_bed_curtain'));
    if (id === 'childrens' && once('knocks')) after(14, () => { audio.play('knock', { position: V(43, 1, 12.5) }); after(2.6, () => audio.play('knock', { position: V(43, 1, 12.5), volume: 0.7 })); });
    if (id === 'morgue' && once('morgue')) after(7, () => { atmosphere.blackout(0.9); after(0.5, () => props.moveScare('morgue_drawer')); audio.play('metal_bang', { position: V(35.4, 1, 2.5) }); });
    if (id === 'theatre' && once('theatre')) after(5, () => audio.play('matron_whisper', { position: V(12, 1.7, 12) }));
    if (id === 'wardA' && state.fuses >= 2 && !busy() && once('bedlean')) {
      // Lightning shows her making bed 13.
      const x = 2.6, z = 13.4;
      if (player.position.distanceTo(V(x, 0, z)) > 4) {
        const wasActive = creature.active, lvl = state.fuses;
        creature.spawnAt(x, z, Math.PI / 2); creature.pose('bed_lean'); atmosphere.lightning(1);
        after(1.5, () => { atmosphere.blackout(0.8); after(0.4, () => { creature.vanish(); atmosphere.lightning(0.7); audio.play('matron_whisper', { position: V(x, 1.5, z) }); after(8, () => { if (wasActive && !creature.active) { const p = far(14); creature.spawnAt(p.x, p.z, 0); creature.activate(lvl); } }); }); });
      }
    }
  }

  /* ---------- per frame ---------- */
  let tension = 0;
  function update(dt) {
    if (state.phase === 'menu') {           // slow drift through the entrance hall behind the title
      menuT += dt;
      camera.position.set(22 + Math.sin(menuT * 0.07) * 0.9, 1.55 + Math.sin(menuT * 0.31) * 0.02, 29.2 - Math.min(1, menuT / 40) * 1.6);
      camera.rotation.set(-0.03 + Math.sin(menuT * 0.23) * 0.01, Math.sin(menuT * 0.11) * 0.16, 0);
      return;
    }
    if (state.phase === 'play' || state.phase === 'intro') for (let i = timers.length - 1; i >= 0; i--) { const t = timers[i]; if ((t.t -= dt) <= 0) { timers.splice(i, 1); if (t.run === run) t.f(); } }
    if (state.phase !== 'play') return;
    const id = roomAt(player.position.x, player.position.z);
    if (id && id !== room) { room = id; roomTime = 0; audio.setRoom(id); onEnter(id); } else roomTime += dt;

    if (chase) {                                 // power is on: wait for the player to leave the generator room
      chase += dt;
      if (room === 'corridorN') startChase(player.position.x > 24 ? 9.5 : 34.5, 9.5, player.position.x > 24 ? -Math.PI / 2 : Math.PI / 2);
      else if (room !== 'generator' && room !== 'laundry') startChase(34.5, 9.5, Math.PI / 2);
      else if (chase > 22) startChase(20, 9.5, 0);
    }
    // how scared should everything be
    const d = creature.active || staged() ? creature.position.distanceTo(player.position) : 99;
    const target = creature.state === 'hunt' ? 0.75 + 0.25 * Math.max(0, 1 - d / 12) : creature.active ? Math.max(creature.state === 'investigate' || creature.state === 'search' ? 0.45 : 0.15, 0.75 * Math.max(0, 1 - d / 13)) : 0.05 + Math.min(0.12, state.time / 600);
    if (state.power && creature.active) paceChase(dt, d); else creature.speedScale = [0.8, 0.82, 0.9, 0.96, 1][state.fuses] - 0.04 * state.deaths;
    tension += (target - tension) * Math.min(1, dt * (target > tension ? 2.2 : 0.35));
    audio.setTension(tension); audio.setHeartbeat(Math.max(0, tension * 1.25 - 0.4));
    ui.setDanger(tension); ui.setBattery(player.battery); ui.setStamina(player.stamina);
    view.setFx({ danger: Math.max(0, (tension - 0.35) / 0.65), pain: 0, glitch: d < 5 ? (1 - d / 5) * 0.5 : 0, blackout: 0 });

    if (input.pressed('map')) openPlan();
    if ((saveT -= dt) < 0) saveT = save() ? 10 : 2;

    // nothing happening for a long time: a small reminder that somebody else is here
    quiet = tension > 0.35 ? 0 : quiet + dt;
    if (quiet > 75 && state.time > 90) { quiet = 0; const s = ['metal_bang', 'door_creak', 'bell_far', 'knock'][Math.floor(Math.random() * 4)]; audio.play(s, { position: far(9), volume: 0.7 }); if (Math.random() < 0.4) atmosphere.blackout(0.4); }
  }

  events.on('pause', ({ on }) => { if (on && state.phase === 'play') { state.phase = 'paused'; ui.pauseMenu(true); audio.setPaused(true); } else if (!on && state.phase === 'paused') { state.phase = 'play'; ui.pauseMenu(false); audio.setPaused(false); } });

  return { menu, start, save, savedLine, update, power, caught, escape, get room() { return room; }, get tension() { return tension; } };
}

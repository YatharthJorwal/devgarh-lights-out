// Controls: touch (floating stick, drag to look, thumb buttons), mouse and keyboard, gamepad.
// Everything is read once a frame by update(); other code only looks at move, look, pressed() and held().
import { options, isTouch } from './core/settings.js';

const KEYS = { KeyE: 'use', Enter: 'use', Space: 'use', KeyF: 'torch', KeyC: 'crouch', ShiftLeft: 'sprint', ShiftRight: 'sprint', Escape: 'pause', KeyP: 'pause', KeyM: 'map', Tab: 'map' };
// Ctrl also crouches, but only on a Mac: elsewhere Ctrl+W (crouch and walk forward) closes the browser tab.
if (/Mac/.test(navigator.platform ?? '') && !isTouch) KEYS.ControlLeft = 'crouch';
const MOVE = { KeyW: [0, 1], KeyS: [0, -1], KeyA: [-1, 0], KeyD: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
const PAD = [[0, 'use'], [2, 'torch'], [3, 'torch'], [1, 'crouch'], [10, 'sprint'], [6, 'sprint'], [9, 'pause'], [8, 'map']];

const STICK = 54;                    // px from the middle to a full walk
const RUN_IN = 1.42, RUN_OUT = 1.12; // how far past the ring the thumb goes to start, and stop, running
const DEAD = 0.14;
const TOUCH_LOOK = 0.0042;           // radians per px at a slow drag
const MOUSE_LOOK = 0.0021;
const TAP_MS = 230, TAP_PX = 10;

const ICON = {
  use: '<path d="M8 13V5.6a1.6 1.6 0 0 1 3.2 0V11m0-.6V4.1a1.6 1.6 0 0 1 3.2 0V11m0-.3V5.6a1.6 1.6 0 0 1 3.2 0V15a6.4 6.4 0 0 1-6.4 6.4c-2.6 0-4-1-5.3-3L3.6 14a1.5 1.5 0 0 1 2.5-1.7L8 14.6"/>',
  torch: '<path d="m10.6 9.2 4.2 4.2-6.6 6.7a1.6 1.6 0 0 1-2.2 0l-2-2a1.6 1.6 0 0 1 0-2.2zM10.6 9.2l.5-3.4 7.1 7.1-3.4.5M9 14.6l-1.1 1.1M16.2 4.6l.5-2.3M19.4 7.8l2.3-.5M18 6l2.2-2.2"/>',
  crouch: '<circle cx="8.6" cy="6.6" r="2.4"/><path d="M9.6 10.6c3.6-.3 7.4 1.6 7.8 5.6l-6.6-1.5.4 5.8H8.6M10 11.4l-3.6 3 1.6 2M17.4 16.2l-2.6 1.6 1 2.7h-2.4"/>',
  map: '<path d="M3.5 6.2 9 4.2l6 2.2 5.5-2v13.4l-5.5 2-6-2.2-5.5 2zM9 4.2v13.4M15 6.4v13.4"/>',
  pause: '<path d="M8.5 5.5v13M15.5 5.5v13"/>',
};
const svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;

export function createInput(ctx) {
  const move = { x: 0, y: 0 }, look = { dx: 0, dy: 0 };
  const queued = new Set(), now = new Set(), keys = new Set(), btnHeld = new Map(), padHeld = new Set();
  let usingTouch = isTouch, bufX = 0, bufY = 0, rawX = 0, rawY = 0, tap = null, lastT = performance.now(), wasEnabled = null;

  /* ---------- the layer ---------- */
  const layer = document.createElement('div'); layer.className = 'dg-touch'; layer.setAttribute('aria-hidden', 'true');
  layer.innerHTML = `<div class="dg-stick"><i class="dg-stick-ring"></i><i class="dg-stick-run"></i><i class="dg-stick-knob"></i></div>
    <div class="dg-btn dg-btn-pause" data-act="pause">${svg(ICON.pause)}</div>
    <div class="dg-btn dg-btn-map" data-act="map">${svg(ICON.map)}</div>
    <div class="dg-btn dg-btn-use" data-act="use">${svg(ICON.use)}</div>
    <div class="dg-btn dg-btn-torch" data-act="torch"><svg class="dg-ring" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="30"/><circle class="v" cx="32" cy="32" r="30" pathLength="100"/></svg>${svg(ICON.torch)}</div>
    <div class="dg-btn dg-btn-crouch" data-act="crouch">${svg(ICON.crouch)}</div>`;
  const mount = document.getElementById('ui');
  mount ? mount.before(layer) : document.body.append(layer);
  const $ = s => layer.querySelector(s), stickEl = $('.dg-stick'), knob = $('.dg-stick-knob');
  const btn = { use: $('.dg-btn-use'), torch: $('.dg-btn-torch'), crouch: $('.dg-btn-crouch'), pause: $('.dg-btn-pause'), map: $('.dg-btn-map') };

  /* ---------- touch ---------- */
  const fingers = new Map();           // identifier -> {role, x, y, x0, y0, t, t0, moved, act}
  let stick = null, looker = null, running = false;
  function startStick(f) {
    stick = f; const m = STICK + 14;     // keep the whole ring on the screen
    f.ox = Math.max(m, f.x); f.oy = Math.min(innerHeight - m, Math.max(m, f.y));
    // Clamping the ring must not count as a push, so keep the offset. Near an edge there is little room to push
    // outwards, so pushes that way count for more.
    f.bx = f.x - f.ox; f.by = f.y - f.oy; f.sx = f.sy = 0;
    f.kx = STICK / Math.max(22, Math.min(STICK, f.x - 6)); f.ky = STICK / Math.max(22, Math.min(STICK, innerHeight - f.y - 6)); layer.classList.add('stick-on'); drawStick(f);
  }
  function drawStick(f) {
    const l = Math.hypot(f.sx, f.sy), k = l > STICK * 1.25 ? STICK * 1.25 / l : 1;
    stickEl.style.transform = `translate3d(${f.ox}px,${f.oy}px,0)`; knob.style.transform = `translate3d(${f.sx * k}px,${f.sy * k}px,0)`;
    stickEl.classList.toggle('run', running);
    if (running) stickEl.style.setProperty('--a', Math.atan2(f.sy, f.sx) + 'rad');
  }
  function moveStick(f) {
    f.sx = f.x - f.ox - f.bx; f.sy = f.y - f.oy - f.by;
    if (f.sx < 0) f.sx *= f.kx; if (f.sy > 0) f.sy *= f.ky;
    let l = Math.hypot(f.sx, f.sy); const max = STICK * 1.75;
    if (l > max) { const k = (l - max) / l; f.ox += f.sx * k; f.oy += f.sy * k; f.sx -= f.sx * k; f.sy -= f.sy * k; l = max; f.kx = f.ky = 1; }   // the ring follows a wandering thumb
    const up = -f.sy / (l || 1);
    running = running ? l > STICK * RUN_OUT && up > 0.3 : l > STICK * RUN_IN && up > 0.45;
    drawStick(f);
  }
  function release(f, cancelled) {
    if (f === stick) { stick = null; running = false; layer.classList.remove('stick-on'); stickEl.classList.remove('run'); }
    if (f === looker) { looker = null; for (const o of fingers.values()) if (o !== f && o.role === 'look') { looker = o; break; } }
    if (f.act) { btnHeld.delete(f.act); btn[f.act].classList.remove('down'); if (f.act === 'pause' && !cancelled && f.moved < 30) queued.add('pause'); }
    else if (!cancelled && f.moved < TAP_PX && performance.now() - f.t0 < TAP_MS) tap = { x: f.x / innerWidth * 2 - 1, y: 1 - f.y / innerHeight * 2 };
  }
  function dropLost(e) {                 // a finger the browser forgot to tell us about
    for (const [id, f] of fingers) { let alive = false; for (const t of e.touches) if (t.identifier === id) alive = true; if (!alive) { fingers.delete(id); release(f, true); } }
  }
  function onStart(e) {
    if (e.cancelable) e.preventDefault(); setTouch(true); dropLost(e);
    for (const t of e.changedTouches) {
      const act = t.target.closest?.('[data-act]')?.dataset.act, f = { x: t.clientX, y: t.clientY, x0: t.clientX, y0: t.clientY, t: e.timeStamp, t0: performance.now(), moved: 0, act, role: 'look', vx: 1 };
      fingers.set(t.identifier, f);
      if (act) { btnHeld.set(act, 1); btn[act].classList.add('down'); if (act !== 'pause') queued.add(act); }
      const tall = innerHeight > innerWidth, left = f.x < innerWidth * (tall ? 0.5 : 0.44) && f.y > innerHeight * (tall ? 0.42 : 0.18);
      if (!act && left && !stick) { f.role = 'stick'; startStick(f); }
      else if (!looker) looker = f;      // a finger that lands on a button can still drag the view
    }
  }
  function onMove(e) {
    if (e.cancelable) e.preventDefault(); dropLost(e);
    for (const t of e.changedTouches) {
      const f = fingers.get(t.identifier); if (!f) continue;
      const dx = t.clientX - f.x, dy = t.clientY - f.y, ms = Math.max(4, Math.min(60, e.timeStamp - f.t)), d = Math.hypot(dx, dy);
      f.x = t.clientX; f.y = t.clientY; f.t = e.timeStamp; f.moved += d;
      if (f.role === 'stick') { moveStick(f); continue; }
      if (f !== looker || d > 140 || (f.act && f.moved < 14)) continue;      // d > 140: the browser swapped two fingers
      // Slow drags are exact, quick flicks turn further. The speed is smoothed so the gain never jumps.
      f.speed = (f.speed ?? 0) * 0.6 + d / ms * 0.4; const g = TOUCH_LOOK * (1 + 1.15 * Math.min(1, Math.max(0, (f.speed - 0.25) / 1.6)));
      bufX += dx * g; bufY += dy * g * 0.82;
    }
  }
  function onEnd(e) { if (e.cancelable) e.preventDefault(); for (const t of e.changedTouches) { const f = fingers.get(t.identifier); if (f) { fingers.delete(t.identifier); release(f, e.type === 'touchcancel'); } } dropLost(e); }
  const passive = { passive: false };
  layer.addEventListener('touchstart', onStart, passive); layer.addEventListener('touchmove', onMove, passive);
  layer.addEventListener('touchend', onEnd, passive); layer.addEventListener('touchcancel', onEnd, passive);

  /** Let go of everything: tab hidden, phone turned, menu opened. */
  function reset() {
    for (const f of fingers.values()) { if (f.act) btn[f.act].classList.remove('down'); } fingers.clear(); btnHeld.clear(); keys.clear(); queued.clear();
    stick = looker = null; running = false; bufX = bufY = rawX = rawY = 0; tap = null; drag = null; layer.classList.remove('stick-on'); stickEl.classList.remove('run');
  }

  /* ---------- mouse and keyboard ---------- */
  let locked = false, everLocked = false, refused = 0, letGo = false, drag = null;
  const playing = () => ctx.state?.phase === 'play' && !ctx.state.reading;
  const askLock = () => {
    if (usingTouch || locked || refused > 1 || !layer.requestPointerLock) return;
    letGo = false;
    try { layer.requestPointerLock()?.catch?.(fail); } catch { fail(); }
  };
  let failT = 0;
  function fail() { const t = performance.now(); if (t - failT < 50) return; failT = t; if (!everLocked) { refused++; if (refused > 1 || document.pointerLockElement == null) ctx.events?.emit('controls', { dragLook: true }); } }
  document.addEventListener('pointerlockerror', fail);
  document.addEventListener('pointerlockchange', () => {
    const was = locked; locked = document.pointerLockElement === layer; if (locked) { everLocked = true; refused = 0; drag = null; }
    if (was && !locked && !letGo && playing()) ctx.events?.emit('pause', { on: true });      // Esc frees the mouse, and we never see the key
  });
  const fake = e => e.sourceCapabilities?.firesTouchEvents;             // mouse events the browser makes up after a touch
  document.addEventListener('mousemove', e => {
    if (fake(e)) return; if (usingTouch && Math.abs(e.movementX) + Math.abs(e.movementY) > 2 && !fingers.size && !isTouch) setTouch(false);
    if (locked) { if (Math.abs(e.movementX) < 400 && Math.abs(e.movementY) < 400) { rawX += e.movementX; rawY += e.movementY; } }
    else if (drag) { const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.hypot(dx, dy); rawX += dx * 1.7; rawY += dy * 1.7; }
  });
  layer.addEventListener('mousedown', e => {
    if (fake(e)) return; e.preventDefault(); setTouch(false);
    if (locked) { if (e.button === 0) queued.add('use'); else if (e.button === 2) queued.add('torch'); btnHeld.set('use', e.button === 0 ? 1 : 0); return; }
    drag = { x: e.clientX, y: e.clientY, moved: 0, t: performance.now(), button: e.button };
  });
  document.addEventListener('mouseup', e => {
    if (fake(e)) return; btnHeld.delete('use');
    if (drag) { if (drag.moved < 6 && performance.now() - drag.t < 350) { if (drag.button === 2) queued.add('torch'); else if (drag.button === 0) { tap = { x: e.clientX / innerWidth * 2 - 1, y: 1 - e.clientY / innerHeight * 2 }; if (playing()) askLock(); } } drag = null; }
  });
  addEventListener('keydown', e => {
    if (e.ctrlKey && e.code !== 'ControlLeft' || e.metaKey || e.altKey) return;
    if (/^(input|select|textarea|button)$/i.test(e.target?.tagName ?? '') && !playing()) return;     // menus keep their own keys
    const a = KEYS[e.code]; if (!a && !MOVE[e.code] && e.code !== 'ArrowLeft' && e.code !== 'ArrowRight') return;
    if (playing()) e.preventDefault(); if (!e.repeat) { keys.add(e.code); if (a) queued.add(a); if (!isTouch) setTouch(false); }
  });
  addEventListener('keyup', e => keys.delete(e.code));

  /* ---------- page manners ---------- */
  for (const t of ['contextmenu', 'gesturestart', 'gesturechange', 'dblclick', 'selectstart', 'dragstart']) document.addEventListener(t, e => { if (e.cancelable) e.preventDefault(); }, passive);
  // Pinching or dragging anywhere that is not a scrolling panel must not move the page.
  document.addEventListener('touchmove', e => { if (e.cancelable && (e.touches.length > 1 || !e.target.closest?.('.dg-scroll, input'))) e.preventDefault(); }, passive);
  addEventListener('blur', reset); addEventListener('orientationchange', reset); let wide = innerWidth;
  addEventListener('resize', () => { if (Math.abs(innerWidth - wide) > 40) reset(); wide = innerWidth; });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { reset(); if (playing()) ctx.events?.emit('pause', { on: true }); } });

  /* ---------- gamepad ---------- */
  let padIdle = 0; const padMove = { x: 0, y: 0 };
  function readPad(dt) {
    padMove.x = padMove.y = 0; if ((padIdle -= dt) > 0) return;
    let pads; try { pads = navigator.getGamepads?.(); } catch { padIdle = 1e9; return; }
    let pad = null; if (pads) for (const p of pads) if (p?.connected) { pad = p; break; }
    if (!pad) { padIdle = 0.5; return; }
    const round = (x, y, dead, curve, o) => { const l = Math.hypot(x, y), k = l < dead ? 0 : Math.pow(Math.min(1, (l - dead) / (1 - dead)), curve) / l; o.x = x * k; o.y = y * k; };
    round(pad.axes[0] ?? 0, -(pad.axes[1] ?? 0), 0.16, 1.2, padMove); round(pad.axes[2] ?? 0, pad.axes[3] ?? 0, 0.12, 1.9, padLook);
    bufX += padLook.x * 3.1 * dt; bufY += padLook.y * 2.1 * dt;
    for (const [i, a] of PAD) { const id = a + i, on = !!pad.buttons[i]?.pressed; if (on && !padHeld.has(id)) { padHeld.add(id); queued.add(a); if (!isTouch) setTouch(false); } else if (!on) padHeld.delete(id); }
  }
  const padLook = { x: 0, y: 0 };

  function setTouch(on) { if (usingTouch !== on) { usingTouch = on; document.body.classList.toggle('dg-using-touch', on); ctx.events?.emit('controls', { touch: on }); } }
  document.body.classList.toggle('dg-using-touch', usingTouch);

  /* ---------- once a frame ---------- */
  function update(dt) {
    const t = performance.now(); dt ??= Math.min(0.1, (t - lastT) / 1000); lastT = t;
    readPad(dt);
    now.clear(); for (const a of queued) now.add(a); queued.clear();
    if (now.has('pause') && ctx.state?.phase === 'play' && !ctx.state.reading) { letGo = true; reset(); now.clear(); ctx.events?.emit('pause', { on: true }); }
    if (api.enabled !== wasEnabled) { wasEnabled = api.enabled; layer.classList.toggle('off', !api.enabled); }

    let x = 0, y = 0;
    if (stick) {
      const l = Math.hypot(stick.sx, stick.sy) / STICK;
      if (l > DEAD) { const m = Math.min(1, (l - DEAD) / (1 - DEAD)), k = Math.pow(m, 1.25) / l / STICK; x = stick.sx * k; y = -stick.sy * k; if (running) { const n = Math.hypot(x, y); x /= n; y /= n; } }
    }
    for (const k of keys) { const v = MOVE[k]; if (v) { x += v[0]; y += v[1]; } }
    x += padMove.x; y += padMove.y; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    if (keys.has('ArrowLeft')) bufX -= 2.2 * dt; if (keys.has('ArrowRight')) bufX += 2.2 * dt;

    // Touch and pad go through a one-frame filter that hides uneven event timing. The mouse stays raw.
    const s = options.sensitivity ?? 1, k = 1 - Math.exp(-dt / 0.016), ox = bufX * k, oy = bufY * k; bufX -= ox; bufY -= oy;
    look.dx = ox * s + rawX * MOUSE_LOOK * s; look.dy = oy * s + rawY * MOUSE_LOOK * s; rawX = rawY = 0;
    move.x = x; move.y = y;
    if (!api.enabled) { move.x = move.y = look.dx = look.dy = bufX = bufY = 0; now.clear(); tap = null; }
  }

  let rumbleT = 0;
  const api = {
    move, look, enabled: false, layer, buttons: btn, update, reset,
    get usingTouch() { return usingTouch; }, get locked() { return locked; }, get dragLook() { return !usingTouch && !locked; },
    pressed: a => now.has(a),
    held: a => btnHeld.get(a) === 1 || (a === 'sprint' && running) || held(a),
    takeTap() { const t = tap; tap = null; return t; },
    press(a) { setTouch(true); queued.add(a); },
    lockPointer: askLock,
    unlockPointer() { letGo = true; if (locked) try { document.exitPointerLock(); } catch { /* already free */ } },
    /** A short buzz on phones and pads that have one. */
    rumble(amount, seconds) {
      const t = performance.now(); if (options.reduceShake || amount < 0.2 || t - rumbleT < 180) return; rumbleT = t;
      try { if (usingTouch && navigator.userActivation?.hasBeenActive) navigator.vibrate?.(Math.round(20 + amount * 90)); else for (const p of navigator.getGamepads?.() ?? []) p?.vibrationActuator?.playEffect?.('dual-rumble', { duration: Math.min(600, seconds * 1000), strongMagnitude: amount, weakMagnitude: amount * 0.6 }); } catch { /* not allowed here */ }
    },
  };
  function held(a) { for (const k of keys) if (KEYS[k] === a) return true; for (const [i, b] of PAD) if (b === a && padHeld.has(a + i)) return true; return false; }
  return api;
}

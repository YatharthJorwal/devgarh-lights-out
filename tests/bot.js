// A scripted player for whole-game tests. Load in index.html?test=1 with: await import('/tests/bot.js')
const G = window.GAME, T = window.THREE, V = (x, y, z) => new T.Vector3(x, y, z);
const log = [];
for (const e of ['pickup', 'door', 'creature:state', 'caught', 'fuse:installed', 'power', 'scare', 'phase', 'hide']) G.events.on(e, d => log.push(`${G.state.time.toFixed(1)} ${e} ${d?.id ?? d?.action ?? d?.state ?? d?.name ?? d?.phase ?? d?.n ?? ''}${d?.door ? ' ' + d.door.id : ''}`));
const real = G.view.render; const quiet = f => { G.view.render = () => {}; try { return f(); } finally { G.view.render = real; } };
const manual = { x: 0, y: 0, sprint: false, crouch: false }; const press = new Set();
export function takeover() {
  G.input.update = () => { G.input.move.x = manual.x; G.input.move.y = manual.y; if (G.input.look) { G.input.look.dx = 0; G.input.look.dy = 0; } };
  G.input.held = a => a === 'sprint' ? manual.sprint : a === 'crouch' ? manual.crouch : false;
  G.input.pressed = a => press.delete(a);
}
export const step = (s, dt = 1 / 30) => quiet(() => { for (let t = 0; t < s; t += dt) window.frame(dt, 1); });
export const tick = async (s) => { for (let t = 0; t < s; t += 0.5) { step(0.5); await new Promise(r => setTimeout(r, 0)); } };
export const pos = () => { const p = G.player.position; return [+p.x.toFixed(2), +p.z.toFixed(2)]; };
export const face = (x, y, z) => { const e = G.player.eye, d = V(x, y, z).sub(e); G.player.yaw = Math.atan2(-d.x, -d.z); G.player.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z)); };
/** Walk by the real controls. forward = move.y>0 or <0, detected once. */
let sign = 0;
export async function goto(x, z, { sprint = false, limit = 60, reach = 0.45, onStep } = {}) {
  const P = G.player; let path = G.nav.path(P.position, V(x, 0, z)); if (!path) return 'NO PATH from ' + pos();
  if (!sign) { sign = 1; face(...path[Math.min(1, path.length - 1)].toArray()); const a = P.position.clone(); manual.y = 1; step(0.4); const f = V(-Math.sin(P.yaw), 0, -Math.cos(P.yaw)); if (P.position.clone().sub(a).dot(f) < 0) sign = -1; }
  let detour = 0, side = 0, i = 0, t = 0, last = P.position.clone(), still = 0;
  while (t < limit) {
    if (G.state.phase !== 'play' || P.frozen) { manual.y = 0; return 'INTERRUPTED ' + G.state.phase + ' ' + pos(); }
    while (i < path.length && Math.hypot(path[i].x - P.position.x, path[i].z - P.position.z) < 0.4) i++;
    if (Math.hypot(x - P.position.x, z - P.position.z) < reach || i >= path.length) { manual.y = 0; manual.sprint = false; step(0.2); return 'ok ' + pos() + ' ' + t.toFixed(1) + 's'; }
    if (detour > 0) { P.yaw = side; P.pitch = 0; manual.y = sign; step(0.1); t += 0.1; detour -= 0.1; if (detour <= 0) { detour = 0; still = 0; path = G.nav.path(P.position, V(x, 0, z)) ?? path; i = 0; } last.copy(P.position); continue; }
    const w = path[i]; P.yaw = Math.atan2(-(w.x - P.position.x), -(w.z - P.position.z)); P.pitch = 0;
    for (const d of G.level.doors.values()) if (!d.isOpen && !d.locked && !d.sealed && d.id !== 'front' && d.position.distanceTo(V(P.position.x, d.position.y, P.position.z)) < 1.3) d.setOpen(true, 2, P.position);
    manual.y = sign; manual.sprint = sprint; step(0.1); t += 0.1; onStep?.();
    if (P.position.distanceTo(last) < 0.01) { if ((still += 0.1) > 0.7 && !detour) { detour = 1.1; side = Math.random() * 6.28; }
      if (still > 2.5) { path = G.nav.path(P.position, V(x, 0, z)) ?? path; i = 0; if (still > 6) { manual.y = 0; return 'STUCK at ' + pos() + ' for ' + [x, z]; } } } else still = 0;
    last.copy(P.position); if (Math.round(t * 10) % 20 === 0) await new Promise(r => setTimeout(r, 0));
  }
  manual.y = 0; return 'TIMEOUT ' + pos();
}
/** Use an interactable the way the player does: look at it, check the prompt target, use it. */
export function use(id) {
  const it = G.interactables.items.get(id); if (!it) return 'no interactable ' + id;
  const p = typeof it.position === 'function' ? it.position() : it.position; face(p.x, p.y, p.z); step(0.15); face(p.x, p.y, p.z); step(0.05);
  const b = G.interactables.best(G.camera.position, G.camera.getWorldDirection(V(0, 0, 0)));
  const got = b?.id; press.add('use'); step(0.1);
  return got === id ? 'used ' + id + ' "' + it.prompt() + '"' : `aimed at ${id}, got ${got}, dist ${p.distanceTo(G.camera.position).toFixed(2)}, enabled ${it.enabled()}`;
}
export const near = (p, d = 0.9) => { // a walkable spot near an anchor
  for (let r = d; r < 2.2; r += 0.15) for (let a = 0; a < 16; a++) { const x = p[0] + Math.cos(a * Math.PI / 8) * r, z = p[2] + Math.sin(a * Math.PI / 8) * r; if (G.nav.walkable(x, z) && Math.hypot(x - p[0], z - p[2]) < 1.85 && window.sameRoom(x, z, p)) return [x, z]; } return [p[0], p[2]]; };
import { roomAt } from '../src/layout.js'; window.sameRoom = (x, z, p) => roomAt(x, z) === roomAt(p[0], p[2]);
export { log, manual, press };
window.bot = { takeover, step, tick, pos, face, goto, use, near, log, manual, press };

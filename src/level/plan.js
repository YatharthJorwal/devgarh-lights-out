// Turns layout.js into per-room wall faces, and answers "how dark is this corner" for baked occlusion.
import { rooms, doors, windows, computeWalls, roomAt, WALL_T } from '../layout.js';
import { noise } from './mesher.js';

export const T = WALL_T / 2;
const same = (a, b) => a && b && (a === b || (rooms[a].corridor && rooms[b].corridor));
const rA = (axis, u, w) => axis === 'x' ? roomAt(u, w) : roomAt(w, u);

/** Every wall face, seen from inside its room: {room, axis, face, sign, u0, u1, end0, end1, openings, h}.
 *  A point on it is (u, y) with the wall normal pointing +sign on the other axis. end: 'in' | 'out' (corner sticks into the room) | 'on' (carries straight on). */
export function wallFaces() {
  const list = [];
  for (const w of computeWalls()) for (const [room, sign] of [[w.neg, -1], [w.pos, 1]]) list.push({ room, axis: w.axis, line: w.at, sign, from: w.from, to: w.to, openings: w.openings.map(o => ({ ...o, other: sign < 0 ? w.pos : w.neg })), other: [{ from: w.from, to: w.to, room: sign < 0 ? w.pos : w.neg }] });
  list.sort((a, b) => (a.room ?? '').localeCompare(b.room ?? '') || a.axis.localeCompare(b.axis) || a.line - b.line || a.sign - b.sign || a.from - b.from);
  const out = [];
  for (const f of list) { const p = out.at(-1);
    if (p && p.room === f.room && p.axis === f.axis && p.line === f.line && p.sign === f.sign && p.to === f.from) { p.to = f.to; p.openings.push(...f.openings); p.other.push(...f.other); } else out.push(f); }
  for (const f of out) {
    f.face = f.line + f.sign * T; f.h = f.room ? rooms[f.room].h : 4.6;
    const end = (u, d) => { const a = rA(f.axis, u + d * 0.5, f.line + f.sign * 0.5), b = rA(f.axis, u + d * 0.5, f.line - f.sign * 0.5);
      if (f.room === null) return a ? 'in' : b ? 'on' : 'out';
      return same(a, f.room) ? (same(b, f.room) ? 'out' : 'on') : 'in'; };
    f.end0 = end(f.from, -1); f.end1 = end(f.to, 1);
    f.u0 = f.from + (f.end0 === 'in' ? T : f.end0 === 'out' ? -T : 0); f.u1 = f.to - (f.end1 === 'in' ? T : f.end1 === 'out' ? -T : 0);
  }
  return out;
}

const fall = (d, r) => 1 - d / Math.sqrt(d * d + r * r);

/** Occlusion function for a room: shade(x, y, z, nx, ny, nz) -> 0..1 */
export function makeShade(id, faces, extra = []) {
  const h = rooms[id].h, group = rooms[id].corridor ? f => f.room && rooms[f.room].corridor : f => f.room === id, segs = [];
  const r = rooms[id].rect;
  for (const f of faces) { if (!group(f)) continue;
    let s = f.u0; const nx = f.axis === 'x' ? 0 : f.sign, nz = f.axis === 'x' ? f.sign : 0;
    const add = (a, b) => { if (b - a < 0.02) return; const S = f.axis === 'x' ? { x0: a, x1: b, z0: f.face, z1: f.face, nx, nz } : { x0: f.face, x1: f.face, z0: a, z1: b, nx, nz };
      if (S.x1 < r[0] - 1.2 || S.x0 > r[2] + 1.2 || S.z1 < r[1] - 1.2 || S.z0 > r[3] + 1.2) return; segs.push(S); };
    for (const o of f.openings) if (o.type === 'door') { add(s, o.from); s = o.to; } add(s, f.u1);
  }
  const boxes = extra;                                           // built-ins: {minx,maxx,minz,maxz,h}
  return (x, y, z, nx, ny, nz) => {
    let a = 1;
    if (ny < 0.7) { const d = Math.max(0, y); a *= 1 - 0.40 * fall(d, 0.42) - 0.24 * fall(d, 0.06); }
    if (ny > -0.7) { const d = Math.max(0, h - y); if (y < h + 0.02) a *= 1 - 0.40 * fall(d, 0.5) - 0.22 * fall(d, 0.07); }
    for (let i = 0; i < segs.length; i++) { const s = segs[i], pd = (x - s.x0) * s.nx + (z - s.z0) * s.nz;
      if (nx * s.nx + nz * s.nz > 0.7 && pd < 0.16) continue;
      const dx = Math.max(s.x0 - x, 0, x - s.x1), dz = Math.max(s.z0 - z, 0, z - s.z1), d = Math.sqrt(dx * dx + dz * dz); if (d > 2.4) continue;
      a *= 1 - 0.38 * fall(d, 0.48) - 0.24 * fall(d, 0.06); }
    for (let i = 0; i < boxes.length; i++) { const b = boxes[i]; if (y > b.h + 0.3) continue; const dx = Math.max(b.minx - x, 0, x - b.maxx), dz = Math.max(b.minz - z, 0, z - b.maxz), d = Math.sqrt(dx * dx + dz * dz); if (d < 1.2 && (d > 0.004 || y < 0.02)) a *= 1 - 0.45 * fall(d + Math.max(0, y - b.h), 0.22); }
    // the shader adds its own dirt, so this is only a slow unevenness in the light
    return a * (0.93 + 0.10 * noise(x * 0.7 + z * 0.43, y * 0.6 + (x - z) * 0.21, 5));
  };
}
export { rooms, doors, windows, roomAt };

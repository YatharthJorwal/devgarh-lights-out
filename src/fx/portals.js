// Which doorway should a lamp or a window spill its light through? One per light, picked towards the viewer.
import { rooms, doors, WALL_T } from '../layout.js';

const list = [];
for (const d of doors) if (d.b) list.push({ id: d.id, a: d.a, b: d.b, axis: d.axis, at: d.at, c: d.c, w: d.w, h: d.h ?? 2.1, arch: d.kind === 'arch' });
for (const [a, b, at, c] of [['corridorN', 'corridorW', 11, 9.5], ['corridorN', 'corridorE', 11, 34.5], ['corridorS', 'corridorW', 20, 9.5], ['corridorS', 'corridorE', 20, 34.5]])
  list.push({ id: null, a, b, axis: 'x', at, c, w: 3 - WALL_T, h: 3.1, arch: true });

list.push({ id: 'front', a: 'lobby', b: 'outside', axis: 'x', at: 31, c: 22, w: 2, h: 2.1, arch: false });     // the porch and the wet steps

const OUT = [12, 31, 32, 46];
const PAD = 0.1;                     // half a wall, so jambs and sills are lit from both sides
export function writeBox(out, o, id) {
  const r = id === 'outside' ? OUT : rooms[id]?.rect; if (!r) { out[o] = out[o + 1] = 1e6; out[o + 2] = out[o + 3] = -1e6; return; }
  out[o] = r[0] - PAD; out[o + 1] = r[1] - PAD; out[o + 2] = r[2] + PAD; out[o + 3] = r[3] + PAD;
}
/** Writes [room box][next room box][doorway] at out[o..o+12]. x,z = the light, vx,vz = the viewer, vr = the viewer's room. */
export function writeRoom(out, o, id, x, z, vx, vz, vr, levelDoors) {
  writeBox(out, o, id);
  let best = null, score = 26, bestOpen = 0;
  for (const p of list) {
    if (p.a !== id && p.b !== id) continue;
    const open = p.arch ? 1 : levelDoors?.get(p.id)?.openAmount ?? 0; if (open < 0.06) continue;
    const px = p.axis === 'x' ? p.c : p.at, pz = p.axis === 'x' ? p.at : p.c, other = p.a === id ? p.b : p.a;
    let s = Math.hypot(px - x, pz - z) + Math.hypot(px - vx, pz - vz); if (other === vr) s -= 8; if (other === 'outside') s += 3;
    if (s < score) { score = s; best = p; bestOpen = open; }
  }
  if (!best) { out[o + 4] = out[o + 5] = 1e6; out[o + 6] = out[o + 7] = -1e6; out[o + 8] = out[o + 9] = out[o + 10] = out[o + 11] = 0; return; }
  writeBox(out, o + 4, best.a === id ? best.b : best.a);
  const half = Math.max(0.03, best.w / 2 * bestOpen); out[o + 8] = best.at; out[o + 9] = best.c; out[o + 10] = best.axis === 'x' ? half : -half; out[o + 11] = best.h;
}

/** Fixed number of slots following a changing wish list. Slots keep their item while it is still wanted and fade between items. */
export class Slots {
  constructor(n, fade) { this.n = n; this.fade = fade; this.item = new Array(n).fill(-1); this.gain = new Float32Array(n); this.want = new Array(n).fill(-1); this.next = new Array(n).fill(-1); }
  /** score(i) lower is better, Infinity = never. No allocation. */
  choose(count, score) {
    const w = this.want; let filled = 0; for (let k = 0; k < this.n; k++) { w[k] = -1; this.sc ??= new Float32Array(this.n); this.sc[k] = Infinity; }
    for (let i = 0; i < count; i++) { const s = score(i); if (!(s < this.sc[this.n - 1])) continue; let k = this.n - 1; while (k > 0 && this.sc[k - 1] > s) { this.sc[k] = this.sc[k - 1]; w[k] = w[k - 1]; k--; } this.sc[k] = s; w[k] = i; filled++; }
    for (let k = 0; k < this.n; k++) this.next[k] = w.includes(this.item[k]) ? this.item[k] : -1;
    for (const i of w) if (i >= 0 && !this.next.includes(i)) { const k = this.next.indexOf(-1); if (k >= 0) this.next[k] = i; }
    return filled;
  }
  step(dt) { for (let k = 0; k < this.n; k++) { if (this.item[k] !== this.next[k]) { this.gain[k] -= dt / this.fade; if (this.gain[k] <= 0 || this.item[k] < 0) { this.gain[k] = 0; this.item[k] = this.next[k]; } } else this.gain[k] = this.item[k] < 0 ? 0 : Math.min(1, this.gain[k] + dt / this.fade); } }
  snap() { for (let k = 0; k < this.n; k++) { this.item[k] = this.next[k]; this.gain[k] = this.item[k] < 0 ? 0 : 1; } }
}

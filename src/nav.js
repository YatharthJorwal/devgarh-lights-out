// Navigation grid and sight lines, built from level.colliders. No DOM, so it also runs in Node for the tests.
// Cell centres sit on multiples of 0.25 m, which lines up with the centre of every doorway in layout.js.
import { Vector3 } from 'three';

const CELL = 0.25, R = 0.29;                 // R = how far a body centre must stay from any solid box
const X0 = -0.5, Z0 = -0.5, W = 181, H = 129; // covers x -0.5..44.5, z -0.5..31.5
const N = W * H;
const DX = [1, -1, 0, 0, 1, 1, -1, -1], DZ = [0, 0, 1, -1, 1, -1, 1, -1];
const DC = [1, 1, 1, 1, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2];

export function createNav(level) {
  const block = new Uint8Array(N);           // 1 = solid
  const extra = new Float32Array(N);         // added cost: near walls and furniture
  const doorOf = new Int16Array(N);          // index into doorList + 1 for cells inside a doorway
  const comp = new Uint16Array(N);           // connected area, 0 = none
  const g = new Float32Array(N), f = new Float32Array(N), from = new Int32Array(N), stamp = new Uint32Array(N), closed = new Uint32Array(N);
  const heap = new Int32Array(N * 2);
  let run = 0, main = 1, tall = [], doorList = [], doorBoxes = new Set(), builtWith = -1;

  const ix = x => Math.round((x - X0) / CELL), iz = z => Math.round((z - Z0) / CELL);
  const cx = i => X0 + (i % W) * CELL, cz = i => Z0 + Math.floor(i / W) * CELL;
  const at = (x, z) => { const i = ix(x), j = iz(z); return i < 0 || j < 0 || i >= W || j >= H ? -1 : j * W + i; };
  const shut = d => !(d.isOpen || d.openAmount > 0.45);
  const barred = d => d.sealed || d.locked;

  function rebuild() {
    block.fill(0); extra.fill(0); doorOf.fill(0); comp.fill(0);
    doorList = level.doors ? [...level.doors.values()] : [];
    doorBoxes = new Set(doorList.map(d => d.collider).filter(Boolean)); for (const c of level.colliders) if (c.door) doorBoxes.add(c);   // leaves swing: never part of the grid
    tall = [];
    for (const c of level.colliders) {
      if (doorBoxes.has(c)) continue;
      if ((c.h ?? 3) > 1.5) tall.push(c);
      if ((c.h ?? 3) < 0.12) continue;       // rubble, mats and thresholds are stepped over
      const far = 0.62, i0 = Math.max(0, Math.floor((c.minx - far - X0) / CELL)), i1 = Math.min(W - 1, Math.ceil((c.maxx + far - X0) / CELL));
      const j0 = Math.max(0, Math.floor((c.minz - far - Z0) / CELL)), j1 = Math.min(H - 1, Math.ceil((c.maxz + far - Z0) / CELL));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = X0 + i * CELL, z = Z0 + j * CELL;
        const dx = Math.max(c.minx - x, 0, x - c.maxx), dz = Math.max(c.minz - z, 0, z - c.maxz), d = Math.hypot(dx, dz), k = j * W + i;
        if (d < R) block[k] = 1; else if (d < far) extra[k] = Math.max(extra[k], (far - d) / (far - R) * 1.3);
      }
    }
    // doorways: remember which door each cell in the gap belongs to
    doorList.forEach((d, n) => {
      const q = d.def; if (!q) return;
      const half = q.w / 2, t = 0.36, along = q.axis === 'x';
      const x0 = along ? q.c - half : q.at - t, x1 = along ? q.c + half : q.at + t, z0 = along ? q.at - t : q.c - half, z1 = along ? q.at + t : q.c + half;
      for (let j = iz(z0); j <= iz(z1); j++) for (let i = ix(x0); i <= ix(x1); i++) if (i >= 0 && j >= 0 && i < W && j < H) { doorOf[j * W + i] = n + 1; if (q.kind === 'front') block[j * W + i] = 1; }
    });
    // connected areas, so nobody is ever sent into a sealed pocket between two cupboards
    let id = 0, best = 0; const stack = [];
    for (let s = 0; s < N; s++) {
      if (block[s] || comp[s]) continue;
      id++; let count = 0; stack.push(s); comp[s] = id;
      while (stack.length) { const k = stack.pop(); count++; const i = k % W, j = (k - i) / W;
        for (let d = 0; d < 4; d++) { const a = i + DX[d], b = j + DZ[d]; if (a < 0 || b < 0 || a >= W || b >= H) continue; const m = b * W + a; if (!block[m] && !comp[m]) { comp[m] = id; stack.push(m); } } }
      // the outside of the building is also one big area: ignore the one that touches the grid corner
      if (count > best && comp[0] !== id) { best = count; main = id; }
    }
    builtWith = level.colliders.length;
  }

  const open = k => k >= 0 && !block[k] && comp[k] === main;
  const passable = k => open(k) && !(doorOf[k] && barred(doorList[doorOf[k] - 1]));
  const walkable = (x, z) => open(at(x, z));

  function nearestCell(x, z, max = 14, test = open) {
    const k = at(x, z); if (test(k)) return k;
    const i = ix(x), j = iz(z); let best = -1, bd = 1e9;
    for (let r = 1; r <= max; r++) {
      for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) {
        if (Math.max(Math.abs(a), Math.abs(b)) !== r) continue;
        const p = i + a, q = j + b; if (p < 0 || q < 0 || p >= W || q >= H) continue;
        const m = q * W + p; if (!test(m)) continue;
        const d = (cx(m) - x) ** 2 + (cz(m) - z) ** 2; if (d < bd) { bd = d; best = m; }
      }
      if (best >= 0 && r * CELL > Math.sqrt(bd)) break;
    }
    return best;
  }
  function nearestWalkable(x, z, out = new Vector3()) {
    const k = nearestCell(x, z, 40); return k < 0 ? null : (at(x, z) === k ? out.set(x, 0, z) : out.set(cx(k), 0, cz(k)));
  }

  /** True if a body can go straight from one point to the other. */
  function lineWalkable(ax, az, bx, bz) {
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / (CELL * 0.4)));
    for (let s = 0; s <= n; s++) { const t = s / n; if (!passable(at(ax + (bx - ax) * t, az + (bz - az) * t))) return false; }
    return true;
  }
  /** Exact test (no grid): is a circle of radius r free of walls and furniture here? */
  function clear(x, z, r = 0.17) {
    for (const c of level.colliders) {
      if (doorBoxes.has(c) || (c.h ?? 3) < 0.12) continue;
      const dx = Math.max(c.minx - x, 0, x - c.maxx), dz = Math.max(c.minz - z, 0, z - c.maxz); if (dx * dx + dz * dz < r * r) return false;
    }
    return true;
  }
  /** Centre of the nearest free cell. */
  function cellCentre(x, z, out) { const k = nearestCell(x, z, 40); return k < 0 ? null : out.set(cx(k), 0, cz(k)); }
  const costly = (a, b) => { // string pulling must not shave along walls that A* chose to avoid
    const ax = cx(a), az = cz(a), bx = cx(b), bz = cz(b), n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / CELL));
    let m = 0; for (let s = 1; s < n; s++) { const t = s / n, k = at(ax + (bx - ax) * t, az + (bz - az) * t); m = Math.max(m, extra[k] - (doorOf[k] ? 2 : 0)); }
    return m > 0.95;
  };

  /** Smoothed list of points, or null. The first point is the start. */
  function path(a, b) {
    if (level.colliders.length !== builtWith) rebuild();
    const s = nearestCell(a.x, a.z, 14), e = nearestCell(b.x, b.z, 14, passable);
    if (s < 0 || e < 0) return null;
    run++; let size = 0; const ex = e % W, ez = (e - ex) / W;
    const hs = k => { const p = Math.abs(k % W - ex), q = Math.abs(Math.floor(k / W) - ez); return Math.max(p, q) + 0.4142 * Math.min(p, q); };
    const up = k => { let i = size++; while (i > 0) { const p = (i - 1) >> 1; if (f[heap[p]] <= f[k]) break; heap[i] = heap[p]; i = p; } heap[i] = k; };
    const pop = () => { const top = heap[0], k = heap[--size]; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= size) break; if (c + 1 < size && f[heap[c + 1]] < f[heap[c]]) c++; if (f[heap[c]] >= f[k]) break; heap[i] = heap[c]; i = c; } if (size) heap[i] = k; return top; };
    g[s] = 0; f[s] = hs(s); from[s] = -1; stamp[s] = run; up(s);
    let found = false;
    while (size) {
      const k = pop(); if (closed[k] === run) continue; closed[k] = run;
      if (k === e) { found = true; break; }
      const i = k % W, j = (k - i) / W;
      for (let d = 0; d < 8; d++) {
        const m = k + DX[d] + DZ[d] * W, p = i + DX[d], q = j + DZ[d];
        if (p < 0 || q < 0 || p >= W || q >= H || closed[m] === run || !passable(m)) continue;
        if (d > 3 && (!passable(j * W + p) || !passable(q * W + i))) continue;    // no cutting corners
        let c = DC[d] * (1 + extra[m]);
        if (doorOf[m] && !doorOf[k]) c += shut(doorList[doorOf[m] - 1]) ? 9 : 1;
        const t = g[k] + c;
        if (stamp[m] !== run || t < g[m] - 1e-4) { g[m] = t; f[m] = t + hs(m); from[m] = k; stamp[m] = run; if (size < heap.length) up(m); }
      }
    }
    if (!found) return null;
    const cells = []; for (let k = e; k >= 0; k = from[k]) cells.push(k); cells.reverse();
    const out = [new Vector3(cx(s), 0, cz(s))]; let i = 0;
    while (i < cells.length - 1) {
      let j = Math.min(cells.length - 1, i + 90);
      while (j > i + 1 && (!lineWalkable(cx(cells[i]), cz(cells[i]), cx(cells[j]), cz(cells[j])) || costly(cells[i], cells[j]))) j -= j - i > 12 ? 4 : 1;
      j = Math.max(i + 1, j); out.push(new Vector3(cx(cells[j]), 0, cz(cells[j]))); i = j;
    }
    const last = out[out.length - 1]; if (at(b.x, b.z) === e) last.set(b.x, 0, b.z);
    return out;
  }
  const pathLength = p => { let l = 0; for (let i = 1; i < p.length; i++) l += p[i].distanceTo(p[i - 1]); return l; };

  /** Slab test on the floor plan. Returns the entry distance 0..1 along the segment, or 2. */
  function hit(c, ax, az, dx, dz) {
    let t0 = 0, t1 = 1;
    if (Math.abs(dx) < 1e-9) { if (ax < c.minx || ax > c.maxx) return 2; } else { let a = (c.minx - ax) / dx, b = (c.maxx - ax) / dx; if (a > b) { const t = a; a = b; b = t; } if (a > t0) t0 = a; if (b < t1) t1 = b; if (t0 > t1) return 2; }
    if (Math.abs(dz) < 1e-9) { if (az < c.minz || az > c.maxz) return 2; } else { let a = (c.minz - az) / dz, b = (c.maxz - az) / dz; if (a > b) { const t = a; a = b; b = t; } if (a > t0) t0 = a; if (b < t1) t1 = b; if (t0 > t1) return 2; }
    return t0;
  }
  function doorBlocks(d, ax, az, dx, dz) {
    if (d.def?.kind === 'arch' || (d.openAmount ?? (d.isOpen ? 1 : 0)) > 0.3) return 2;
    const q = d.def; if (!q) return d.collider ? hit(d.collider, ax, az, dx, dz) : 2;
    box.minx = q.axis === 'x' ? q.c - q.w / 2 : q.at - 0.05; box.maxx = q.axis === 'x' ? q.c + q.w / 2 : q.at + 0.05;
    box.minz = q.axis === 'x' ? q.at - 0.05 : q.c - q.w / 2; box.maxz = q.axis === 'x' ? q.at + 0.05 : q.c + q.w / 2;
    return hit(box, ax, az, dx, dz);
  }
  const box = { minx: 0, maxx: 0, minz: 0, maxz: 0 };

  /** Clear sight between two points. Closed doors and anything taller than 1.5 m block it. */
  function losClear(a, b) {
    if (level.colliders.length !== builtWith) rebuild();
    const dx = b.x - a.x, dz = b.z - a.z;
    for (let i = 0; i < tall.length; i++) if (hit(tall[i], a.x, a.z, dx, dz) <= 1) return false;
    for (let i = 0; i < doorList.length; i++) if (doorBlocks(doorList[i], a.x, a.z, dx, dz) <= 1) return false;
    return true;
  }
  /** How far a level ray gets before a wall, tall furniture or closed door. (dx, dz) is a unit vector. */
  function rayDistance(x, z, dx, dz, max) {
    let t = 1; const ex = dx * max, ez = dz * max;
    for (let i = 0; i < tall.length; i++) { const h = hit(tall[i], x, z, ex, ez); if (h < t) t = h; }
    for (let i = 0; i < doorList.length; i++) { const h = doorBlocks(doorList[i], x, z, ex, ez); if (h < t) t = h; }
    return t * max;
  }

  rebuild();
  return { path, losClear, walkable, nearestWalkable, rebuild, lineWalkable, clear, cellCentre, rayDistance, pathLength, cell: CELL };
}

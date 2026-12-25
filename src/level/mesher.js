// Geometry builder: growable buffers plus the few solid shapes the building is made of.
// Every shape writes metre UVs and a vertex colour that already contains the room's ambient occlusion (this.shade).
import * as THREE from 'three';

const V3 = THREE.Vector3;
const grow = (a, n) => { if (n <= a.length) return a; const b = new a.constructor(Math.max(n, a.length * 2)); b.set(a); return b; };
export const WHITE = [1, 1, 1];
export const tint = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const _v = new V3(), _n = new V3();

/** Matrix from position and Euler angles (Y, then X, then Z). */
export const at = (x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, s = 1) =>
  new THREE.Matrix4().compose(new V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new V3(s, s, s));

export class Mesher {
  constructor(shade = null) {
    this.p = new Float32Array(3072); this.n = new Float32Array(3072); this.t = new Float32Array(2048); this.c = new Float32Array(3072);
    this.i = new Uint32Array(4096); this.nv = 0; this.ni = 0; this.shade = shade; this.low = null;
  }

  /** Raw vertex. k is an extra multiplier, colour c gets the room shade on top. Returns the index. */
  vert(x, y, z, nx, ny, nz, u, v, c = WHITE, k = 1, shaded = true) {
    const j = this.nv++, a = j * 3;
    if (a + 3 > this.p.length) { this.p = grow(this.p, a + 3); this.n = grow(this.n, a + 3); this.c = grow(this.c, a + 3); }
    if (j * 2 + 2 > this.t.length) this.t = grow(this.t, j * 2 + 2);
    this.p[a] = x; this.p[a + 1] = y; this.p[a + 2] = z; this.n[a] = nx; this.n[a + 1] = ny; this.n[a + 2] = nz;
    this.t[j * 2] = u; this.t[j * 2 + 1] = v;
    const s = k * (shaded && this.shade ? this.shade(x, y, z, nx, ny, nz) : 1);
    this.c[a] = c[0] * s; this.c[a + 1] = c[1] * s; this.c[a + 2] = c[2] * s;
    return j;
  }
  tri(a, b, c) { if (this.ni + 3 > this.i.length) this.i = grow(this.i, this.ni + 3); this.i[this.ni++] = a; this.i[this.ni++] = b; this.i[this.ni++] = c; }
  quad(a, b, c, d) { this.tri(a, b, c); this.tri(a, c, d); }

  /** Vertex through a matrix. */
  mv(m, x, y, z, nx, ny, nz, u, v, c, k) {
    if (!m) return this.vert(x, y, z, nx, ny, nz, u, v, c, k);
    _v.set(x, y, z).applyMatrix4(m); _n.set(nx, ny, nz).transformDirection(m);
    return this.vert(_v.x, _v.y, _v.z, _n.x, _n.y, _n.z, u, v, c, k);
  }

  /** Flat polygon from corner points [[x,y,z]...] (counter-clockwise from the front), normal computed. uvs optional. */
  poly(m, pts, c = WHITE, k = 1, uvs = null, uo = 0, vo = 0) {
    const [a, b, d] = pts, ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], e = pts.length > 3 ? pts[3] : d;
    let vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2]; void e;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz), base = this.nv;
    pts.forEach((p, i) => { const uv = uvs ? uvs[i] : ax >= ay && ax >= az ? [p[2] + uo, p[1] + vo] : ay >= az ? [p[0] + uo, p[2] + vo] : [p[0] + uo, p[1] + vo];
      this.mv(m, p[0], p[1], p[2], nx, ny, nz, uv[0], uv[1], c, typeof k === 'number' ? k : k[i]); });
    for (let i = 2; i < pts.length; i++) this.tri(base, base + i - 1, base + i);
  }

  /** Chamfered box centred at the matrix origin. b = chamfer. skip: string of faces to leave out, from 'xXyYzZ' (capital = positive side). seg = subdivisions along the longest axis. */
  box(m, sx, sy, sz, { b = 0.004, c = WHITE, k = 1, skip = '', seg = 1, uv = 1, grainY = false } = {}) {
    const hx = sx / 2, hy = sy / 2, hz = sz / 2; b = Math.min(b, hx * 0.45, hy * 0.45, hz * 0.45);
    const uo = (this.nv * 0.137) % 7, vo = (this.nv * 0.311) % 7;
    const face = (o, U, W, N, lu, lw, name) => {          // o centre offset along N, U and W unit axes with U x W = N
      if (skip.includes(name)) return;
      const nu = seg > 1 && lu >= lw ? seg : 1, nw = seg > 1 && lw > lu ? seg : 1, ids = [];
      for (let j = 0; j <= nw; j++) for (let i = 0; i <= nu; i++) {
        const s = (i / nu - 0.5) * lu, t = (j / nw - 0.5) * lw;
        const x = N[0] * o + U[0] * s + W[0] * t, y = N[1] * o + U[1] * s + W[1] * t, z = N[2] * o + U[2] * s + W[2] * t;
        // grain follows the longer axis of the face (texture v = length)
        const long = grainY ? lu > lw : false; ids.push(this.mv(m, x, y, z, N[0], N[1], N[2], (long ? t : s) * uv + uo, (long ? s : t) * uv + vo, c, k));
      }
      for (let j = 0; j < nw; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i; this.quad(ids[a], ids[a + 1], ids[a + nu + 2], ids[a + nu + 1]); }
    };
    const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1], nX = [-1, 0, 0], nY = [0, -1, 0], nZ = [0, 0, -1], ix = sx - 2 * b, iy = sy - 2 * b, iz = sz - 2 * b;
    face(hz, X, Y, Z, ix, iy, 'Z'); face(hz, nX, Y, nZ, ix, iy, 'z'); face(hx, nZ, Y, X, iz, iy, 'X'); face(hx, Z, Y, nX, iz, iy, 'x'); face(hy, X, nZ, Y, ix, iz, 'Y'); face(hy, X, Z, nY, ix, iz, 'y');
    if (b <= 0) return;
    const q = Math.SQRT1_2, ck = Math.min(1.25, k * 1.12), S = [-1, 1];
    const strip = (p0, p1, p2, p3, nx, ny, nz, L) => { const base = this.nv; [[p0, 0, 0], [p1, L, 0], [p2, L, b], [p3, 0, b]].forEach(([p, u, v]) => this.mv(m, p[0], p[1], p[2], nx, ny, nz, u * uv + uo, v + vo, c, ck)); this.windTo(m, base, nx, ny, nz); };
    for (const a of S) for (const d of S) {
      if (!skip.includes(a > 0 ? 'Y' : 'y') && !skip.includes(d > 0 ? 'Z' : 'z')) strip([-hx + b, a * hy, d * (hz - b)], [hx - b, a * hy, d * (hz - b)], [hx - b, a * (hy - b), d * hz], [-hx + b, a * (hy - b), d * hz], 0, a * q, d * q, ix);
      if (!skip.includes(a > 0 ? 'X' : 'x') && !skip.includes(d > 0 ? 'Z' : 'z')) strip([a * hx, -hy + b, d * (hz - b)], [a * hx, hy - b, d * (hz - b)], [a * (hx - b), hy - b, d * hz], [a * (hx - b), -hy + b, d * hz], a * q, 0, d * q, iy);
      if (!skip.includes(a > 0 ? 'X' : 'x') && !skip.includes(d > 0 ? 'Y' : 'y')) strip([a * hx, d * (hy - b), -hz + b], [a * hx, d * (hy - b), hz - b], [a * (hx - b), d * hy, hz - b], [a * (hx - b), d * hy, -hz + b], a * q, d * q, 0, iz);
    }
  }
  /** Two triangles over the last four vertices, wound to agree with the given local normal. */
  windTo(m, base, nx, ny, nz) {
    _n.set(nx, ny, nz); if (m) _n.transformDirection(m); const p = this.p, a = base * 3;
    const ux = p[a + 3] - p[a], uy = p[a + 4] - p[a + 1], uz = p[a + 5] - p[a + 2], vx = p[a + 6] - p[a], vy = p[a + 7] - p[a + 1], vz = p[a + 8] - p[a + 2];
    const d = (uy * vz - uz * vy) * _n.x + (uz * vx - ux * vz) * _n.y + (ux * vy - uy * vx) * _n.z;
    if (d >= 0) this.quad(base, base + 1, base + 2, base + 3); else this.quad(base, base + 3, base + 2, base + 1);
  }

  /** Round bar or pipe along a polyline, corners rounded with radius bend. */
  tube(pts, r, { sides = 8, bend = 0, c = WHITE, k = 1, caps = false, step = 1.0 } = {}) {
    let P = pts.map(p => new V3(...p));
    if (bend > 0) { const Q = [P[0]];
      for (let i = 1; i < P.length - 1; i++) { const a = P[i - 1], o = P[i], b = P[i + 1], d1 = a.clone().sub(o), d2 = b.clone().sub(o), l = Math.min(bend, d1.length() * 0.45, d2.length() * 0.45); d1.setLength(l).add(o); d2.setLength(l).add(o);
        for (let s = 0; s <= 4; s++) { const t = s / 4; Q.push(d1.clone().multiplyScalar((1 - t) * (1 - t)).addScaledVector(o, 2 * t * (1 - t)).addScaledVector(d2, t * t)); } }
      Q.push(P[P.length - 1]); P = Q; }
    const R = [P[0]]; for (let i = 1; i < P.length; i++) { const n = Math.max(1, Math.round(P[i].distanceTo(P[i - 1]) / step)); for (let s = 1; s <= n; s++) R.push(P[i - 1].clone().lerp(P[i], s / n)); }
    const dir = new V3(), side = new V3(), up = new V3(), prev = new V3(); let len = 0; const rows = [];
    for (let i = 0; i < R.length; i++) {
      dir.copy(R[Math.min(i + 1, R.length - 1)]).sub(R[Math.max(i - 1, 0)]).normalize();
      if (!i) { side.set(Math.abs(dir.y) > 0.9 ? 1 : 0, Math.abs(dir.y) > 0.9 ? 0 : 1, 0).cross(dir).normalize(); } else side.copy(prev).addScaledVector(dir, -prev.dot(dir)).normalize();
      prev.copy(side); up.copy(dir).cross(side); if (i) len += R[i].distanceTo(R[i - 1]); const row = [];
      for (let s = 0; s <= sides; s++) { const a = s / sides * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a), nx = side.x * ca + up.x * sa, ny = side.y * ca + up.y * sa, nz = side.z * ca + up.z * sa;
        row.push(this.vert(R[i].x + nx * r, R[i].y + ny * r, R[i].z + nz * r, nx, ny, nz, a * r, len, c, k * (0.86 + 0.14 * ny))); }
      rows.push(row);
    }
    for (let i = 1; i < rows.length; i++) for (let s = 0; s < sides; s++) this.quad(rows[i - 1][s], rows[i - 1][s + 1], rows[i][s + 1], rows[i][s]);
    if (caps) for (const e of [0, R.length - 1]) { dir.copy(R[e]).sub(R[e ? e - 1 : 1]).normalize(); const o = this.vert(R[e].x, R[e].y, R[e].z, dir.x, dir.y, dir.z, 0, 0, c, k), ring = [];
      for (let s = 0; s <= sides; s++) { const a = rows[e][s] * 3; ring.push(this.vert(this.p[a], this.p[a + 1], this.p[a + 2], dir.x, dir.y, dir.z, 0, 0, c, k)); }
      for (let s = 0; s < sides; s++) e ? this.tri(o, ring[s], ring[s + 1]) : this.tri(o, ring[s + 1], ring[s]); }
  }

  /** Surface of revolution about local +y. profile = [[radius, y]...] from bottom to top (outside surface). flat = hard edges. */
  lathe(m, profile, { sides = 16, c = WHITE, k = 1, flat = false, arc = Math.PI * 2 } = {}) {
    const segs = profile.length - 1; let len = 0;
    const nrm = i => { const a = profile[i], b = profile[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; return [dy / l, -dx / l]; };
    const ring = (i, n, v) => { const out = []; for (let s = 0; s <= sides; s++) { const a = s / sides * arc, ca = Math.cos(a), sa = Math.sin(a); out.push(this.mv(m, profile[i][0] * ca, profile[i][1], profile[i][0] * sa, n[0] * ca, n[1], n[0] * sa, a * Math.max(0.03, profile[i][0]), v, c, k)); } return out; };
    let low = null;
    for (let i = 0; i < segs; i++) {
      const n = nrm(i), l = Math.hypot(profile[i + 1][0] - profile[i][0], profile[i + 1][1] - profile[i][1]);
      const avg = (a, b) => { const d = a[0] * b[0] + a[1] * b[1]; if (flat || d < 0.5) return null; const x = a[0] + b[0], y = a[1] + b[1], q = Math.hypot(x, y) || 1; return [x / q, y / q]; };
      const nPrev = i ? avg(nrm(i - 1), n) : null, nNext = i < segs - 1 ? avg(n, nrm(i + 1)) : null;
      const A = nPrev && low ? low : ring(i, nPrev ?? n, len), B = ring(i + 1, nNext ?? n, len + l); len += l; low = nNext ? B : null;
      for (let s = 0; s < sides; s++) this.quad(A[s], B[s], B[s + 1], A[s + 1]);
    }
  }

  /** Append a loaded BufferGeometry-like mesh. */
  add(m, geo, c = WHITE, k = 1) { const P = geo.attributes.position, N = geo.attributes.normal, T = geo.attributes.uv, b = this.nv, ix = geo.index;
    for (let i = 0; i < P.count; i++) this.mv(m, P.getX(i), P.getY(i), P.getZ(i), N.getX(i), N.getY(i), N.getZ(i), T ? T.getX(i) : 0, T ? T.getY(i) : 0, c, k);
    if (ix) for (let i = 0; i < ix.count; i += 3) this.tri(b + ix.getX(i), b + ix.getX(i + 1), b + ix.getX(i + 2)); else for (let i = 0; i < P.count; i += 3) this.tri(b + i, b + i + 1, b + i + 2); }

  /** A second, much simpler shape that only the shadow map draws (see castLow). */
  get shadow() { return this.low ??= new Mesher(); }

  geometry() {
    if (this.low?.ni) { // shadow triangles go first in the index, the real ones after them
      const L = this.low, first = L.ni, b = this.nv; for (let j = 0; j < L.nv; j++) this.vert(L.p[j * 3], L.p[j * 3 + 1], L.p[j * 3 + 2], 0, 1, 0, 0, 0, WHITE, 1, false);
      const all = new Uint32Array(first + this.ni); for (let k = 0; k < first; k++) all[k] = L.i[k] + b; all.set(this.i.subarray(0, this.ni), first); this.i = all; this.ni = all.length; this.low = null; const g = this.geometry(); g.userData.low = first; g.setDrawRange(first, all.length - first); return g; }
    const g = new THREE.BufferGeometry(), nv = this.nv, n8 = new Int8Array(nv * 4), c8 = new Uint8Array(nv * 4);
    for (let i = 0; i < nv; i++) for (let k = 0; k < 3; k++) { n8[i * 4 + k] = Math.round(Math.max(-1, Math.min(1, this.n[i * 3 + k])) * 127); c8[i * 4 + k] = Math.round(Math.max(0, Math.min(1, this.c[i * 3 + k])) * 255); }
    const nb = new THREE.InterleavedBuffer(n8, 4), cb = new THREE.InterleavedBuffer(c8, 4);
    g.setAttribute('position', new THREE.BufferAttribute(this.p.slice(0, nv * 3), 3));
    g.setAttribute('normal', new THREE.InterleavedBufferAttribute(nb, 3, 0, true));
    g.setAttribute('color', new THREE.InterleavedBufferAttribute(cb, 3, 0, true));
    g.setAttribute('uv', new THREE.BufferAttribute(this.t.slice(0, nv * 2), 2));
    g.setIndex(new THREE.BufferAttribute(nv > 65535 ? this.i.slice(0, this.ni) : new Uint16Array(this.i.subarray(0, this.ni)), 1));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

/** Let a mesh whose geometry carries shadow triangles cast those and draw the rest. */
export function castLow(mesh) { const g = mesh.geometry, n = g.userData.low; mesh.castShadow = !!n; if (!n) return mesh; const rest = g.index.count - n; mesh.onBeforeShadow = () => { g.setDrawRange(0, n); }; mesh.onAfterShadow = () => { g.setDrawRange(n, rest); }; return mesh; }

/** A coloured view onto another Mesher: several paints of one material end up in one draw call. */
export class Tinted extends Mesher {
  static of(base, tint) { const v = Object.create(Tinted.prototype); Object.defineProperties(v, Object.fromEntries(['p', 'n', 't', 'c', 'i', 'nv', 'ni', 'shade', 'low'].map(k => [k, { get: () => base[k], set: x => { base[k] = x; } }]))); v.k3 = tint; return v; }
  vert(x, y, z, nx, ny, nz, u, v, c = WHITE, k = 1, shaded = true) { const t = this.k3; return super.vert(x, y, z, nx, ny, nz, u, v, [c[0] * t[0], c[1] * t[1], c[2] * t[2]], k, shaded); }
}

/* ---------- noise ---------- */
const hash = (x, y, s) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 2147483647 ^ 0x5bd1e995); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** Value noise 0..1 */
export function noise(x, y, s = 0) { const X = Math.floor(x), Y = Math.floor(y); let fx = x - X, fy = y - Y; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = hash(X, Y, s), b = hash(X + 1, Y, s), c = hash(X, Y + 1, s), d = hash(X + 1, Y + 1, s); return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy; }
export const fbm = (x, y, s = 0) => noise(x, y, s) * 0.53 + noise(x * 2.1, y * 2.1, s + 11) * 0.29 + noise(x * 4.3, y * 4.3, s + 23) * 0.18;
/** Straight-line interpolated lattice noise -1..1 (so neighbouring grids of any fineness meet exactly on lattice lines). */
export const CELL = 0.8;
export function lattice(u, v, s, cell = CELL) { const x = u / cell, y = v / cell, X = Math.floor(x + 1e-6), Y = Math.floor(y + 1e-6), fx = x - X, fy = y - Y;
  const a = hash(X, Y, s), b = hash(X + 1, Y, s), c = hash(X, Y + 1, s), d = hash(X + 1, Y + 1, s); return (a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy) * 2 - 1; }
export const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

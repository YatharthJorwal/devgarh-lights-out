// Geometry kit for props: a Bag collects triangles per material, with UVs in metres and vertex colours,
// and a voxel grid bakes ambient occlusion into those colours and into a soft contact-shadow sheet on the floor.
import * as THREE from 'three';
import { ALIAS } from './mats.js';

const V3 = THREE.Vector3, M4 = THREE.Matrix4;
const _m = new M4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new V3(), _s = new V3();
export const trs = (x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, sx = 1, sy = sx, sz = sx) =>
  new M4().compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ')), _s.set(sx, sy, sz));

/** Round off the corners of a polyline: pts [[x,y,z],...], r = corner radius. */
export function fillet(pts, r = 0.05, n = 4, closed = false) {
  const out = [], N = pts.length;
  for (let i = 0; i < N; i++) {
    if (!closed && (i === 0 || i === N - 1)) { out.push(pts[i]); continue; }
    const p = pts[i], a = pts[(i + N - 1) % N], b = pts[(i + 1) % N];
    const da = [a[0] - p[0], a[1] - p[1], a[2] - p[2]], db = [b[0] - p[0], b[1] - p[1], b[2] - p[2]];
    const la = Math.hypot(...da), lb = Math.hypot(...db), k = Math.min(r, la * 0.49, lb * 0.49);
    for (let j = 0; j <= n; j++) {
      const t = j / n, u = (1 - t) * (1 - t) * k / la, v = t * t * k / lb;
      out.push([p[0] + da[0] * u + db[0] * v, p[1] + da[1] * u + db[1] * v, p[2] + da[2] * u + db[2] * v]);
    }
  }
  return out;
}

export class Bag {
  constructor() { this.parts = new Map(); this.stack = []; this.m = new M4(); this.key = 'metal_paint'; this.t = [1, 1, 1]; }
  /** Choose the material for what follows. Tint multiplies the albedo (0..1, linear). A '|2' suffix makes it double sided. */
  mat(key, tint = 1) { let t = typeof tint === 'number' ? [tint, tint, tint] : tint; const a = ALIAS[key]; if (a) { key = a[0]; const c = a[1]; t = [t[0] * c[0], t[1] * c[1], t[2] * c[2]]; } this.key = key; this.t = t; return this; }
  at(x, y, z, ry = 0, rx = 0, rz = 0, s = 1) { this.stack.push(this.m); this.m = this.m.clone().multiply(trs(x, y, z, ry, rx, rz, s)); return this; }
  end() { this.m = this.stack.pop(); return this; }
  part(key = this.key) { let p = this.parts.get(key); if (!p) this.parts.set(key, p = { p: [], n: [], u: [], c: [], i: [] }); return p; }
  /** One vertex in local space. */
  v(P, x, y, z, nx, ny, nz, u, v, k = 1) {
    const e = this.m.elements, l = 1;
    P.p.push(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]);
    let a = e[0] * nx + e[4] * ny + e[8] * nz, b = e[1] * nx + e[5] * ny + e[9] * nz, c = e[2] * nx + e[6] * ny + e[10] * nz;
    const L = Math.hypot(a, b, c) || l; P.n.push(a / L, b / L, c / L); P.u.push(u, v);
    P.c.push(this.t[0] * k, this.t[1] * k, this.t[2] * k); return P.p.length / 3 - 1;
  }
  /** Box centred on x,z and standing on y (base). Rounded edges by smooth normals. skip: string of faces to leave out ('b' bottom, 't','n','s','e','w'). */
  box(w, h, d, x = 0, y = 0, z = 0, { bevel = 0.004, skip = '', seg = 0.5, uv = null } = {}) {
    const thin = Math.min(w, h, d) < 0.0125, P = this.part(), X = w / 2, Y = h / 2, Z = d / 2, B = skip || thin ? 0 : Math.min(bevel, X * 0.9, Y * 0.9, Z * 0.9), cy = y + Y;
    // face: axis index, sign, u axis, v axis (right handed so u x v = normal)
    const F = [['e', 0, 1, 2, 1], ['w', 0, -1, 2, 1], ['t', 1, 1, 0, 2], ['b', 1, -1, 0, 2], ['s', 2, 1, 0, 1], ['n', 2, -1, 0, 1]];
    const H = [X, Y, Z], c = [x, cy, z], corner = {};
    for (const [name, ax, sg, ua, va] of F) {
      if (skip.includes(name)) continue;
      const nu = Math.max(1, Math.ceil((H[ua] * 2) / seg - 0.2)), nv = Math.max(1, Math.ceil((H[va] * 2) / seg - 0.2));
      const n = [0, 0, 0]; n[ax] = sg; const ids = [];
      for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
        const o = [0, 0, 0]; o[ax] = sg * H[ax]; o[ua] = (i / nu * 2 - 1) * (H[ua] - B); o[va] = (j / nv * 2 - 1) * (H[va] - B);
        const id = this.v(P, c[0] + o[0], c[1] + o[1], c[2] + o[2], ...n, uv ? uv[0] + (uv[2] - uv[0]) * i / nu : o[ua] + c[ua], uv ? uv[1] + (uv[3] - uv[1]) * j / nv : o[va] + c[va]);
        ids.push(id);
        if ((i === 0 || i === nu) && (j === 0 || j === nv)) { const s = [0, 0, 0]; s[ax] = sg; s[ua] = i ? 1 : -1; s[va] = j ? 1 : -1; corner[s.join() + '|' + ax] = id; }
      }
      const flip = ((ua + 1) % 3 === va ? 1 : -1) * sg < 0;
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
        const a = ids[j * (nu + 1) + i], b = a + 1, e = a + nu + 1, f = e + 1;
        flip ? P.i.push(a, e, b, b, e, f) : P.i.push(a, b, e, b, f, e);
      }
    }
    if (B > 0.0005) {
      const g = (s, ax) => corner[s.join() + '|' + ax];
      for (let ax = 0; ax < 3; ax++) { const u = (ax + 1) % 3, v = (ax + 2) % 3;          // edges running along ax
        for (const su of [-1, 1]) for (const sv of [-1, 1]) {
          const lo = [0, 0, 0], hi = [0, 0, 0]; lo[ax] = -1; hi[ax] = 1; lo[u] = hi[u] = su; lo[v] = hi[v] = sv;
          const a = g(lo, u), b = g(hi, u), e = g(lo, v), f = g(hi, v);
          su * sv > 0 ? P.i.push(a, e, b, b, e, f) : P.i.push(a, b, e, b, f, e);
        } }
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) { const s = [sx, sy, sz], a = g(s, 0), b = g(s, 1), e = g(s, 2); sx * sy * sz > 0 ? P.i.push(a, b, e) : P.i.push(a, e, b); }
    }
    return this;
  }
  /** Sweep a round bar along points. */
  tube(pts, r = 0.012, seg = 6, { closed = false, caps = true, k = 1 } = {}) {
    const P = this.part(), N = pts.length, T = [], a = new V3(), b = new V3(); let len = 0;
    for (let i = 0; i < N; i++) {
      const p0 = pts[closed ? (i + N - 1) % N : Math.max(0, i - 1)], p1 = pts[closed ? (i + 1) % N : Math.min(N - 1, i + 1)];
      T.push(new V3(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]).normalize());
    }
    const nrm = new V3(Math.abs(T[0].y) > 0.9 ? 1 : 0, Math.abs(T[0].y) > 0.9 ? 0 : 1, 0); nrm.addScaledVector(T[0], -nrm.dot(T[0])).normalize();
    const rings = [], M = closed ? N + 1 : N;
    for (let k2 = 0; k2 < M; k2++) {
      const i = k2 % N, p = pts[i], R = Array.isArray(r) ? r[i] : r;
      nrm.addScaledVector(T[i], -nrm.dot(T[i])).normalize(); b.crossVectors(T[i], nrm);
      if (k2) { const q = pts[(k2 - 1) % N]; len += Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); }
      const ring = [];
      for (let j = 0; j <= seg; j++) { const an = j / seg * Math.PI * 2; a.copy(nrm).multiplyScalar(Math.cos(an)).addScaledVector(b, Math.sin(an)); ring.push(this.v(P, p[0] + a.x * R, p[1] + a.y * R, p[2] + a.z * R, a.x, a.y, a.z, an * R, len, k)); }
      rings.push(ring);
    }
    for (let i = 0; i < M - 1; i++) for (let j = 0; j < seg; j++) { const A = rings[i][j], B = rings[i][j + 1], C = rings[i + 1][j], D = rings[i + 1][j + 1]; P.i.push(A, B, C, B, D, C); }
    if (caps && !closed) for (const e of [0, N - 1]) {
      const t = T[e], s = e ? 1 : -1, p = pts[e], c = this.v(P, p[0], p[1], p[2], t.x * s, t.y * s, t.z * s, 0, 0, k), ring = rings[e], ids = [];
      for (let j = 0; j <= seg; j++) { const o = ring[j] * 3; const x = P.p[o], y = P.p[o + 1], z = P.p[o + 2]; const id = P.p.length / 3; P.p.push(x, y, z); const nn = c * 3; P.n.push(P.n[nn], P.n[nn + 1], P.n[nn + 2]); P.u.push(P.u[ring[j] * 2], 0); P.c.push(P.c[nn], P.c[nn + 1], P.c[nn + 2]); ids.push(id); }
      for (let j = 0; j < seg; j++) e ? P.i.push(c, ids[j], ids[j + 1]) : P.i.push(c, ids[j + 1], ids[j]);
    }
    return this;
  }
  bar(x0, y0, z0, x1, y1, z1, r = 0.012, seg = 6) { return this.tube([[x0, y0, z0], [x1, y1, z1]], r, seg); }
  /** Turned shape round the y axis. profile [[r,y],...] from bottom to top; sharp: angle over which an edge stays hard. */
  lathe(profile, x = 0, y = 0, z = 0, seg = 14, { sx = 1, sz = 1, arc = Math.PI * 2, k = 1 } = {}) {
    const P = this.part(), n = profile.length; let len = 0;
    for (let i = 0; i < n - 1; i++) {
      const [r0, y0] = profile[i], [r1, y1] = profile[i + 1], dl = Math.hypot(r1 - r0, y1 - y0); if (dl < 1e-6) continue;
      const seg2 = (a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l]; };
      const N = seg2(profile[i], profile[i + 1]), prev = i ? seg2(profile[i - 1], profile[i]) : N, next = i < n - 2 ? seg2(profile[i + 1], profile[i + 2]) : N;
      const sm = (a, b) => a[0] * b[0] + a[1] * b[1] > 0.72 ? [a[0] + b[0], a[1] + b[1]] : a;
      const n0 = sm(N, prev), n1 = sm(N, next), base = P.p.length / 3, R = Math.max(r0, r1);
      for (let j = 0; j <= seg; j++) {
        const an = j / seg * arc, c = Math.cos(an), s = Math.sin(an);
        this.v(P, x + r0 * c * sx, y + y0, z + r0 * s * sz, n0[0] * c, n0[1], n0[0] * s, an * R, len, k);
        this.v(P, x + r1 * c * sx, y + y1, z + r1 * s * sz, n1[0] * c, n1[1], n1[0] * s, an * R, len + dl, k);
      }
      for (let j = 0; j < seg; j++) { const a = base + j * 2; if (r1 > 1e-5) P.i.push(a, a + 1, a + 3); if (r0 > 1e-5) P.i.push(a, a + 3, a + 2); }
      len += dl;
    }
    return this;
  }
  cyl(r, h, x = 0, y = 0, z = 0, seg = 12, { r2 = r, bevel = 0.003, k = 1 } = {}) { const b = Math.min(bevel, h * 0.3, r * 0.4); return this.lathe([[0, 0], [r - b, 0], [r, b], [r2, h - b], [r2 - b, h], [0, h]], x, y, z, seg, { k }); }
  sphere(r, x, y, z, seg = 12, { sy = 1, k = 1 } = {}) { const pr = []; const n = Math.max(4, seg >> 1); for (let i = 0; i <= n; i++) { const a = -Math.PI / 2 + i / n * Math.PI; pr.push([Math.max(0, Math.cos(a) * r), Math.sin(a) * r * sy]); } return this.lathe(pr, x, y, z, seg, { k }); }
  /** Parametric sheet. f(u,v) -> [x,y,z] or [x,y,z,shade]; U,V = size in metres for the UVs. uv = [u0,v0,u1,v1] maps into an atlas instead. */
  grid(nu, nv, f, { U = 1, V = 1, uv = null, flip = false, fine = 1 } = {}) {
    const P = this.part(), g = [], w = nu + 1;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) g.push(f(i / nu, j / nv, i, j));
    const base = P.p.length / 3, FU = nu * fine, FV = nv * fine, at = fine > 1 ? (i, j) => f(Math.min(FU, Math.max(0, i)) / FU, Math.min(FV, Math.max(0, j)) / FV) : (i, j) => g[Math.min(nv, Math.max(0, j)) * w + Math.min(nu, Math.max(0, i))];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const p = g[j * w + i], I = i * fine, J = j * fine, a = at(I - 1, J), b = at(I + 1, J), c = at(I, J - 1), d = at(I, J + 1);
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - c[0], vy = d[1] - c[1], vz = d[2] - c[2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; if (flip) { nx = -nx; ny = -ny; nz = -nz; }
      const u = i / nu, v = j / nv;
      this.v(P, p[0], p[1], p[2], nx, ny, nz, uv ? uv[0] + (uv[2] - uv[0]) * u : u * U, uv ? uv[1] + (uv[3] - uv[1]) * v : v * V, p[3] ?? 1);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = base + j * w + i, b = a + 1, c = a + w, d = c + 1; flip ? P.i.push(a, c, b, b, c, d) : P.i.push(a, b, c, b, d, c); }
    return this;
  }
  /** Flat card facing +y (rx=-90deg to stand it up facing +z). uv from an atlas cell. curl lifts the corners. */
  card(w, d, x, y, z, ry = 0, { uv = [0, 0, 1, 1], curl = 0, rx = 0, rz = 0, n = curl ? 4 : 1 } = {}) {
    this.at(x, y, z, ry, rx, rz);
    this.grid(n, n, (u, v) => { const a = u * 2 - 1, b = v * 2 - 1; return [a * w / 2, curl * (a * a * 0.6 + b * b * 0.4 + a * b * 0.35 * Math.sign(curl)) , -b * d / 2]; }, { uv });
    return this.end();
  }
  /** Copy another bag in, moved by a matrix. tint number or [r,g,b]; shift = random uv offset for shared materials. */
  add(bag, m = null, { tint = 1, shift = null } = {}) {
    const M = m ? _m.multiplyMatrices(this.m, m) : _m.copy(this.m), e = M.elements, det = M.determinant() < 0;
    const t = typeof tint === 'number' ? [tint, tint, tint] : tint;
    for (const [key, s] of bag.parts) {
      const d = this.part(key), base = d.p.length / 3, sh = shift && !/^[as]:/.test(key) ? shift : [0, 0];
      for (let i = 0; i < s.p.length; i += 3) {
        const x = s.p[i], y = s.p[i + 1], z = s.p[i + 2], a = s.n[i], b = s.n[i + 1], c = s.n[i + 2];
        d.p.push(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]);
        const nx = e[0] * a + e[4] * b + e[8] * c, ny = e[1] * a + e[5] * b + e[9] * c, nz = e[2] * a + e[6] * b + e[10] * c, L = Math.hypot(nx, ny, nz) || 1;
        d.n.push(nx / L, ny / L, nz / L); d.c.push(s.c[i] * t[0], s.c[i + 1] * t[1], s.c[i + 2] * t[2]);
      }
      for (let i = 0; i < s.u.length; i += 2) d.u.push(s.u[i] + sh[0], s.u[i + 1] + sh[1]);
      if (det) for (let i = 0; i < s.i.length; i += 3) d.i.push(s.i[i] + base, s.i[i + 2] + base, s.i[i + 1] + base);
      else for (let i = 0; i < s.i.length; i++) d.i.push(s.i[i] + base);
    }
    return this;
  }
  get tris() { let n = 0; for (const p of this.parts.values()) n += p.i.length / 3; return n; }
  bounds() { const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const p of this.parts.values()) for (let i = 0; i < p.p.length; i++) { const k = i % 3; if (p.p[i] < lo[k]) lo[k] = p.p[i]; if (p.p[i] > hi[k]) hi[k] = p.p[i]; } return { lo, hi }; }
}

/** Turn the packed scan file into one Bag per model. Materials A and B become keys s:a and s:b (one texture atlas each). */
export function bagsFromScans(scene) {
  const out = {}, v = new V3(), nm = new THREE.Matrix3(); scene.updateMatrixWorld(true);
  scene.traverse(o => {
    if (!o.isMesh) return; const key = o.material.name === 'B' ? 's:b' : 's:a', g = o.geometry, P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, I = g.index, bag = out[o.name] ??= new Bag(), d = bag.part(key), base = d.p.length / 3; nm.getNormalMatrix(o.matrixWorld);
    for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld); d.p.push(v.x, v.y, v.z); v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); d.n.push(v.x, v.y, v.z); d.u.push(U.getX(i), U.getY(i)); d.c.push(1, 1, 1); }
    for (let i = 0; i < I.count; i++) d.i.push(I.getX(i) + base);
  });
  return out;
}

/** Pinched ends of a sheet have no direction of their own (a zero normal turns into black sparks in the shader): borrow it from the triangles around them. */
function mendNormals(p) {
  const N = p.n, P = p.p, I = p.i, bad = new Set(); for (let i = 0; i < N.length; i += 3) if (!(Math.abs(N[i]) + Math.abs(N[i + 1]) + Math.abs(N[i + 2]) > 0.3)) { bad.add(i / 3); N[i] = N[i + 1] = N[i + 2] = 0; }
  if (!bad.size) return;
  for (let t = 0; t < I.length; t += 3) { const q = [I[t], I[t + 1], I[t + 2]]; if (!q.some(k => bad.has(k))) continue; const [a, b, c] = q.map(k => k * 3), ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2], nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; for (const k of q) if (bad.has(k)) { N[k * 3] += nx; N[k * 3 + 1] += ny; N[k * 3 + 2] += nz; } }
  for (const k of bad) { const o = k * 3, l = Math.hypot(N[o], N[o + 1], N[o + 2]); if (l > 1e-12) { N[o] /= l; N[o + 1] /= l; N[o + 2] /= l; } else { N[o] = 0; N[o + 1] = 1; N[o + 2] = 0; } }
}

export function toGeometry(p) {
  mendNormals(p);
  const g = new THREE.BufferGeometry(), n = p.p.length / 3, c = new Uint8Array(n * 4), N = new Int8Array(n * 4);     // four bytes a vertex each: phones want aligned data
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { c[i * 4 + k] = Math.max(0, Math.min(255, p.c[i * 3 + k] * 255 + 0.5)); N[i * 4 + k] = Math.round(p.n[i * 3 + k] * 127); }
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p.p), 3));
  g.setAttribute('normal', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(N, 4), 3, 0, true));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(p.u), 2));
  g.setAttribute('color', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(c, 4), 3, 0, true));
  g.setIndex(new THREE.BufferAttribute(n > 65535 ? new Uint32Array(p.i) : new Uint16Array(p.i), 1));
  g.computeBoundingSphere(); g.computeBoundingBox();
  return g;
}

/* ---------- ambient occlusion ---------- */
const CELL = 0.0625, HY = 40;                      // 6.25 cm cells, 2.5 m high
const raySet = n => {                              // cosine-weighted directions round +y
  const o = []; for (let i = 0; i < n; i++) { const r = Math.sqrt((i + 0.5) / n), a = i * 2.39996; o.push([r * Math.cos(a), Math.sqrt(1 - r * r), r * Math.sin(a)]); } return o;
};
const STEPS = [0.075, 0.15, 0.24, 0.35, 0.5, 0.7];
const FADE = STEPS.map(s => 1 - s / 0.95);

/** All shadow casters of a room in one position-only mesh. It has nothing to draw in the picture itself, only in the shadow map. */
export function shadowProxy(parts, material) {
  let nv = 0, ni = 0; for (const p of parts) { nv += p.p.length / 3; ni += p.i.length; } if (!ni) return null;
  const pos = new Float32Array(nv * 3), idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni); let a = 0, b = 0;
  for (const p of parts) { pos.set(p.p, a * 3); for (let i = 0; i < p.i.length; i++) idx[b++] = p.i[i] + a; a += p.p.length / 3; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeBoundingSphere(); g.computeBoundingBox(); g.setDrawRange(0, 0);
  const m = new THREE.Mesh(g, material); m.castShadow = true; m.receiveShadow = false; m.name = 'shadow_proxy'; m.renderOrder = -9;
  m.onBeforeShadow = () => { g.drawRange.count = Infinity; }; m.onAfterShadow = () => { g.drawRange.count = 0; }; return m;
}

export class Voxels {
  constructor(rect, rays = 14) {
    this.dirs = raySet(rays); this.x0 = rect[0]; this.z0 = rect[1]; this.nx = Math.ceil((rect[2] - rect[0]) / CELL); this.nz = Math.ceil((rect[3] - rect[1]) / CELL);
    this.g = new Uint8Array(this.nx * this.nz * HY);
  }
  /** Spread each triangle's area over the cells it crosses. */
  addPart(p, gain = 1) {
    const { nx, nz, g, x0, z0 } = this, P = p.p, I = p.i;
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      const ax = P[a], ay = P[a + 1], az = P[a + 2], ux = P[b] - ax, uy = P[b + 1] - ay, uz = P[b + 2] - az, vx = P[c] - ax, vy = P[c + 1] - ay, vz = P[c + 2] - az;
      const area = 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx); if (area < 1e-7) continue;
      const n = Math.min(60, Math.max(1, Math.ceil(Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz)) / 0.045)));
      const add = Math.min(255, area / (n * n) / (CELL * CELL) * 200 * gain);
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        let s = (i + 0.5) / n, q = (j + 0.5) / n; if (s + q > 1) { s = 1 - s; q = 1 - q; }
        const x = (ax + ux * s + vx * q - x0) / CELL | 0, y = (ay + uy * s + vy * q) / CELL | 0, z = (az + uz * s + vz * q - z0) / CELL | 0;
        if (x < 0 || z < 0 || y < 0 || x >= nx || z >= nz || y >= HY) continue;
        const k = (y * nz + z) * nx + x; g[k] = Math.min(255, g[k] + add + 0.5);
      }
    }
  }
  /** Light reaching a point with this normal, 0..1. */
  open(x, y, z, nx, ny, nz, wall = 0.55) {
    // tangent frame
    let tx, ty, tz; if (Math.abs(ny) < 0.9) { const l = Math.hypot(nz, nx); tx = nz / l; ty = 0; tz = -nx / l; } else { const l = Math.hypot(nz, ny); tx = 0; ty = -nz / l; tz = ny / l; }
    const bx = ny * tz - nz * ty, by = nz * tx - nx * tz, bz = nx * ty - ny * tx; let sum = 0; const D = this.dirs;
    for (let i = 0; i < D.length; i++) {
      const d = D[i], dx = tx * d[0] + nx * d[1] + bx * d[2], dy = ty * d[0] + ny * d[1] + by * d[2], dz = tz * d[0] + nz * d[1] + bz * d[2]; let T = 1;
      for (let s = 0; s < STEPS.length; s++) {
        const r = STEPS[s], px = (x + dx * r - this.x0) / CELL, py = (y + dy * r) / CELL, pz = (z + dz * r - this.z0) / CELL;
        if (py < 0) { T *= 1 - 0.6 * FADE[s]; break; }
        if (px < 0 || pz < 0 || px >= this.nx || pz >= this.nz) { T *= 1 - wall * FADE[s]; break; }
        if (py >= HY) break;
        const o = this.g[((py | 0) * this.nz + (pz | 0)) * this.nx + (px | 0)];
        if (o) { T *= 1 - o / 255 * FADE[s]; if (T < 0.05) break; }
      }
      sum += T;
    }
    return sum / D.length;
  }
  shade(p) {
    const P = p.p, N = p.n, C = p.c;
    for (let i = 0; i < P.length; i += 3) {
      const a = this.open(P[i] + N[i] * 0.05, P[i + 1] + N[i + 1] * 0.05, P[i + 2] + N[i + 2] * 0.05, N[i], N[i + 1], N[i + 2]);
      const k = Math.min(1, 0.12 + 1.0 * Math.pow(a, 1.25)); C[i] *= k; C[i + 1] *= k; C[i + 2] *= k;
    }
  }
  /** A black sheet whose alpha is the shadow of the furniture on the floor. */
  floorTexture() {
    const { nx, nz } = this, a = new Float32Array(nx * nz), d = new Uint8Array(nx * nz * 4);
    for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) a[z * nx + x] = 1 - this.open(this.x0 + (x + 0.5) * CELL, 0.012, this.z0 + (z + 0.5) * CELL, 0, 1, 0, 0);
    for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) {      // 3x3 blur
      let s = 0, w = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const X = x + i, Z = z + j; if (X < 0 || Z < 0 || X >= nx || Z >= nz) continue; const k = (2 - Math.abs(i)) * (2 - Math.abs(j)); s += a[Z * nx + X] * k; w += k; }
      d[((nz - 1 - z) * nx + x) * 4 + 3] = Math.min(235, Math.max(0, Math.pow(s / w, 0.85) * 285 - 6));
    }
    const t = new THREE.DataTexture(d, nx, nz); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
  }
}

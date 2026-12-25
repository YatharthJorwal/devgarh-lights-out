// What little can be seen of the hillside: wet ground, porch, trees, a ridge and low cloud. Light level follows the lightning.
import * as THREE from 'three';
import { rng } from '../core/rng.js';
import { Mesher, at, fbm } from './mesher.js';
import { face } from './trim.js';
import { T } from './plan.js';

function skyCanvas() {
  const W = 1024, H = 256, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'), r = rng('ridge');
  const s = g.createLinearGradient(0, 0, 0, H); s.addColorStop(0, '#1c242b'); s.addColorStop(0.45, '#39444b'); s.addColorStop(0.62, '#4a555a'); s.addColorStop(1, '#2b3234'); g.fillStyle = s; g.fillRect(0, 0, W, H);
  g.globalAlpha = 0.05; for (let i = 0; i < 160; i++) { const x = r() * W, y = r() * H * 0.6, w = r.range(60, 240), h = r.range(8, 34); g.fillStyle = r.chance(0.5) ? '#0e1417' : '#6f7c82'; for (const o of [-W, 0, W]) { g.beginPath(); g.ellipse(x + o, y, w, h, 0, 0, 7); g.fill(); } } g.globalAlpha = 1;
  for (const [base, amp, col, tree] of [[150, 26, '#2a3336', 0], [172, 22, '#1a2123', 7], [196, 14, '#0c1011', 15]]) { const y = x => base + Math.sin(x / W * Math.PI * 4 + base) * amp + Math.sin(x / W * Math.PI * 10 + base * 2) * amp * 0.4;
    g.fillStyle = col; g.beginPath(); g.moveTo(0, H); for (let x = 0; x <= W; x += 4) g.lineTo(x, y(x)); g.lineTo(W, H); g.fill();
    if (tree) for (let x = 0; x < W; x += tree * r.range(0.25, 0.8)) { const h = tree * r.range(1.4, 3.8), Y = y(x) + 4; g.beginPath(); g.moveTo(x, Y - h); g.lineTo(x - h * 0.17, Y); g.lineTo(x + h * 0.17, Y); g.fill(); } }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; return t;
}
function deodarCanvas() { const W = 256, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'), r = rng('deodar'); g.strokeStyle = g.fillStyle = '#0b0f0e'; g.lineWidth = 7; g.beginPath(); g.moveTo(W / 2, H); g.lineTo(W / 2, 14); g.stroke();
  for (let y = 22; y < H - 60; y += r.range(7, 15)) for (const s of [-1, 1]) { const L = (y / H) ** 0.8 * W * 0.5 * r.range(0.6, 1), d = L * r.range(0.05, 0.3); g.lineWidth = 2; g.beginPath(); g.moveTo(W / 2, y); g.quadraticCurveTo(W / 2 + s * L * 0.6, y + d * 0.2, W / 2 + s * L, y + d); g.stroke();
    for (let q = 0.1; q < 1; q += 0.04) { const x = W / 2 + s * L * q, Y = y + d * q * q; g.globalAlpha = r.range(0.6, 1); g.beginPath(); g.ellipse(x, Y + r.range(0, 5), r.range(3, 9), r.range(2, 6), r.range(-0.5, 0.5), 0, 7); g.fill(); } g.globalAlpha = 1; }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }

export function buildOutside(ctx, group) {
  const G = new THREE.Group(); G.name = 'outside'; group.add(G); const m = ctx.materials;
  const skyM = new THREE.MeshBasicMaterial({ map: skyCanvas(), fog: false, side: THREE.DoubleSide, name: 'outside_sky' }), treeM = new THREE.MeshBasicMaterial({ map: deodarCanvas(), fog: false, alphaTest: 0.45, side: THREE.DoubleSide, name: 'outside_trees' });
  // a ring close enough to stay inside the camera's 70 m, far enough for parallax against the bars
  const sky = new Mesher(), cx = 22, cz = 15.5, N = 48; for (let i = 0; i < N; i++) { const a = i / N * Math.PI * 2, b = (i + 1) / N * Math.PI * 2, P = q => [cx + Math.cos(q) * 37, cz + Math.sin(q) * 33], p = P(a), q = P(b), u0 = i / N * 3, u1 = (i + 1) / N * 3; sky.poly(null, [[p[0], -7, p[1]], [q[0], -7, q[1]], [q[0], 19, q[1]], [p[0], 19, p[1]]], [1, 1, 1], 1, [[u0, 0], [u1, 0], [u1, 1], [u0, 1]]); }
  const skyMesh = new THREE.Mesh(sky.geometry(), skyM); skyMesh.renderOrder = -5; G.add(skyMesh);
  const r = rng('trees'), trees = new Mesher(), spots = [[-9, 7], [-7, 12.4], [-11, 15.5], [-8, 21.6], [-12, 10], [52, 8], [54, 12.5], [51, 15], [12, -9], [17, -7.5], [21.5, -10], [26, -7], [28.5, -11], [14.5, 38], [9, 40], [18, 43], [25.5, 41], [29, 38], [32, 42], [22.7, 46]];
  for (const [x, z] of spots) { const h = r.range(9, 15), w = h * r.range(0.34, 0.46), a = Math.atan2(cx - x, cz - z) + r.range(-0.3, 0.3), c = Math.cos(a), s = Math.sin(a), y = -0.8; trees.poly(null, [[x - c * w / 2, y, z + s * w / 2], [x + c * w / 2, y, z - s * w / 2], [x + c * w / 2, y + h, z - s * w / 2], [x - c * w / 2, y + h, z + s * w / 2]], [1, 1, 1], 1, [[0, 0], [1, 0], [1, 1], [0, 1]]); }
  G.add(new THREE.Mesh(trees.geometry(), treeM));
  // ground, porch and steps: only the front door ever shows them close up
  const mud = new Mesher(), n = 14; { const X = i => -14 + i * 72 / n, Z = j => -14 + j * 60 / n, id = []; for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) id.push(mud.vert(X(i), -0.55 - fbm(i * 0.9, j * 0.9, 3) * 0.12, Z(j), 0, 1, 0, X(i), Z(j), [0.7, 0.7, 0.7])); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const A = j * (n + 1) + i; mud.quad(id[A], id[A + n + 1], id[A + n + 2], id[A + 1]); } }
  const porch = new THREE.Group(); G.add(porch); porch.add(new THREE.Mesh(mud.geometry(), m.get('mud', { vertexColors: true, wet: 1 })));
  const P = new Mesher(), W = new Mesher(), z0 = 31, c = [0.8, 0.79, 0.76]; P.box(at(22, -0.32, z0 + T + 1.3), 5.4, 0.6, 2.6, { b: 0.02, c, seg: 6 }); for (let i = 0; i < 3; i++) P.box(at(22, -0.23 - i * 0.16, z0 + T + 2.75 + i * 0.3), 3.6, 0.3, 0.32, { b: 0.015, c, seg: 5 });
  for (const s of [-1, 1]) { W.lathe(at(22 + s * 2.35, -0.02, z0 + 2.45), [[0.24, 0], [0.24, 0.12], [0.2, 0.16], [0.17, 0.2], [0.15, 2.7], [0.18, 2.76], [0.22, 2.82], [0.22, 2.95]], { sides: 18 }); }
  W.box(at(22, 3.1, z0 + T + 1.3), 5.6, 0.34, 2.9, { b: 0.02, seg: 6 });
  // outer face of the entrance hall
  const F = (x0, x1, y0, y1) => { const k = Math.max(1, Math.ceil((x1 - x0) / 0.8)); for (let i = 0; i < k; i++) face(W, null, [[x0 + (x1 - x0) * i / k, y0, z0 + T], [x0 + (x1 - x0) * (i + 1) / k, y0, z0 + T], [x0 + (x1 - x0) * (i + 1) / k, y1, z0 + T], [x0 + (x1 - x0) * i / k, y1, z0 + T]], [0, 0, 1], [1, 1, 1], 1); };
  F(16.9, 18.1, -0.6, 4.6); F(19.3, 21, -0.6, 4.6); F(18.1, 19.3, -0.6, 0.9); F(18.1, 19.3, 3.1, 4.6); F(21, 23, 2.1, 4.6); F(23, 24.7, -0.6, 4.6); F(24.7, 25.9, -0.6, 0.9); F(24.7, 25.9, 3.1, 4.6); F(25.9, 27.1, -0.6, 4.6);
  porch.add(new THREE.Mesh(P.geometry(), m.get('concrete', { vertexColors: true, wet: 1 })), new THREE.Mesh(W.geometry(), m.get('plaster_white', { vertexColors: true })));
  G.traverse(o => { o.receiveShadow = false; o.matrixAutoUpdate = false; });
  let flash = 0, sent = -1; ctx.events.on('lightning', e => { flash = Math.max(flash, 0.35 + 0.65 * (e?.strength ?? 1)); });
  const base = new THREE.Color(0.10, 0.125, 0.145);
  return { group: G, porch, update(dt) { if (flash > 0) { flash = flash < 0.01 ? 0 : flash * Math.exp(-dt * 7); } if (Math.abs(flash - sent) < 0.004) return; sent = flash; skyM.color.copy(base).multiplyScalar(1 + flash * 9); treeM.color.copy(base).multiplyScalar(0.6 + flash * 1.2); } };
}

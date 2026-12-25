// The electrician's copy of the floor plan: drawn from src/layout.js, with his pencil marks on it.
import { rooms, computeWalls, doors, anchors, roomAt } from '../layout.js';
import { plan as T } from '../story.js';
import { rng } from '../core/rng.js';
import { sheet, esc } from './notes.js';

const NAME = { lobby: ['Entrance', 'hall'], reception: ['Reception'], pharmacy: ['Dispensary'], wardA: ['Ward A'], washroom: ['Washroom'], childrens: ["Children's", 'ward'], xray: ['X-ray'],
  generator: ['Generator', 'room'], laundry: ['Laundry'], office: ["Matron's", 'office'], morgue: ['Mortuary'], theatre: ['Operating', 'theatre'], records: ['Records'], hydro: ['Hydro-', 'therapy'] };

/** st = { x, z, yaw, been: Set of room ids, fuses: Set of fuse ids taken, told: he has read where they are, key, shopOpen, boxSeen } */
export function planSheet(st) {
  const tall = innerHeight > innerWidth, r = rng('plan'), j = n => (r() - 0.5) * n;
  const P = tall ? (x, z) => [31 - z, x] : (x, z) => [x, z], W = tall ? 31 : 44, H = tall ? 44 : 31;          // turned a quarter on a phone held upright, words stay level
  const pt = (x, z, k = 0.07) => { const p = P(x, z); return `${(p[0] + j(k)).toFixed(2)} ${(p[1] + j(k)).toFixed(2)}`; };
  const pen = (d, cls) => `<path class="${cls}" d="${d}"/>`;
  let floor = '', walls = '', words = '', marks = '';
  for (const id of st.been) if (rooms[id]) {                                                              // rooms he has been in: quick pencil shading
    const [x0, z0, x1, z1] = rooms[id].rect; let d = '';
    for (let c = x0 + z0 + 0.7; c < x1 + z1; c += 0.85) { const a = Math.max(x0 + 0.25, c - z1 + 0.25), b = Math.min(x1 - 0.25, c - z0 - 0.25); if (b - a > 0.3) d += `M${pt(a, c - a, 0.2)}L${pt(b, c - b, 0.2)}`; }
    floor += pen(d, 'hatch');
  }
  for (const w of computeWalls()) {
    let s = w.from; const line = (a, b) => { if (b - a > 0.05) walls += pen(w.axis === 'x' ? `M${pt(a, w.at)}L${pt(b, w.at)}` : `M${pt(w.at, a)}L${pt(w.at, b)}`, 'wall'); };
    for (const o of w.openings) if (o.type === 'door') { line(s, o.from); s = o.to; } line(s, w.to);
  }
  for (const d of doors) if (d.kind !== 'arch') {                                                          // a small quarter turn at each door
    const a = d.c - d.w / 2, b = d.c + d.w / 2, k = d.at + (d.at > (d.axis === 'x' ? 15 : 22) ? -1 : 1) * Math.min(1, d.w);
    walls += pen(d.axis === 'x' ? `M${pt(a, d.at)}L${pt(a, k)}L${pt(b, d.at)}` : `M${pt(d.at, a)}L${pt(k, a)}L${pt(d.at, b)}`, 'leaf');
  }
  const word = (x, z, lines, cls, dy = 0) => { const p = P(x, z); return lines.map((l, i) => `<text class="${cls}" x="${p[0].toFixed(2)}" y="${(p[1] + dy + (i - (lines.length - 1) / 2) * 1.22 + 0.42).toFixed(2)}">${esc(l)}</text>`).join(''); };
  for (const id in NAME) { const q = rooms[id].rect; words += word((q[0] + q[2]) / 2, (q[1] + q[3]) / 2, NAME[id], 'room'); }

  const ring = (x, z, R = 0.95) => { let d = ''; for (let i = 0; i <= 13; i++) { const a = i / 12 * Math.PI * 2 + 0.4, p = P(x, z); d += `${i ? 'L' : 'M'}${(p[0] + Math.cos(a) * (R + j(0.16))).toFixed(2)} ${(p[1] + Math.sin(a) * (R + j(0.16))).toFixed(2)}`; } return pen(d, 'red'); };
  const cross = (x, z, k = 0.62) => { const p = P(x, z); return pen(`M${p[0] - k} ${p[1] - k}L${p[0] + k} ${p[1] + k}M${p[0] + k} ${p[1] - k}L${p[0] - k} ${p[1] + k}`, 'red'); };
  const b = anchors.fuseBox.pos; { const p = P(b[0] - 1, b[2] + 0.2); marks += cross(b[0] - 1, b[2] + 0.2) + `<text class="hand" text-anchor="end" x="${(p[0] - 1).toFixed(2)}" y="${(p[1] + 0.45).toFixed(2)}">${esc(T.key.box)}</text>`; }
  for (const f of anchors.fuses) {
    const [x, , z] = f.pos, got = st.fuses.has(f.id); if (!got && !st.told) continue;
    const p = P(x, z), right = p[0] > W - 5, dx = right ? -1.5 : 1.5;
    marks += got ? pen(`M${p[0] - 0.7} ${p[1]}L${p[0] - 0.1} ${p[1] + 0.7}L${p[0] + 0.9} ${p[1] - 0.9}`, 'red') : ring(x, z) + `<text class="hand" text-anchor="${right ? 'end' : 'start'}" x="${p[0] + dx}" y="${p[1] + 0.4}">${esc(T.key.fuse)}</text>`;
  }
  const e = anchors.exit.pos; { const p = P(e[0], e[2]); marks += tall ? `<text class="hand" x="${p[0] + 0.6}" y="${p[1] + 4.1}">${esc(T.key.out)}</text>` : `<text class="hand" x="${p[0] + 1.6}" y="${p[1] - 0.5}">${esc(T.key.out)}</text>`; }
  // where he is now: a solid arrow that points the way he faces
  const me = P(st.x, st.z), f = P(st.x - Math.sin(st.yaw), st.z - Math.cos(st.yaw)), a = Math.atan2(f[1] - me[1], f[0] - me[0]) * 180 / Math.PI;
  marks += `<g transform="translate(${me[0].toFixed(2)} ${me[1].toFixed(2)}) rotate(${a.toFixed(0)})"><path class="me" d="M1.15 0L-.75 .82L-.35 0L-.75 -.82Z"/></g>`;

  const room = rooms[roomAt(st.x, st.z)]?.name, foot = st.told && !st.shopOpen && !st.key ? `<p class="foot">${esc(T.key.shop)}</p>` : '';
  const svg = `<svg class="plan" viewBox="-0.8 -0.8 ${W + 1.6} ${H + 1.6}" role="img" aria-label="Floor plan. You are in the ${esc(room ?? 'building')}.">${floor}<g>${walls}</g>${words}${marks}</svg>`;
  return sheet('jobsheet', 'jobsheet', `<header><strong>${esc(T.title)}</strong><span>${esc(T.place)}</span></header>${svg}${foot}`, { folds: [['v', 0.5], ['h', 0.5]], tide: 1, fox: 50, dirty: 0.8, rough: 1 });
}

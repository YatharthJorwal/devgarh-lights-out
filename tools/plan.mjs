import * as L from '../src/layout.js';
const g = Array.from({ length: 31 }, () => Array(44).fill('.')); let n = 0; const key = {};
for (const id in L.rooms) { const c = String.fromCharCode(65 + n++); key[c] = id; const r = L.rooms[id].rect; for (let z = r[1]; z < r[3]; z++) for (let x = r[0]; x < r[2]; x++) { if (g[z][x] !== '.') console.log('OVERLAP', id, x, z); g[z][x] = c; } }
console.log(g.map(r => r.join('')).join('\n')); console.log(key);
const W = L.computeWalls(), op = W.flatMap(w => w.openings.map(o => o.id));
for (const d of [...L.doors, ...L.windows]) if (op.filter(o => o === d.id).length !== 1) console.log('BAD OPENING', d.id);
for (const d of L.doors) { const [p, q] = d.axis === 'x' ? [[d.c, d.at - .5], [d.c, d.at + .5]] : [[d.at - .5, d.c], [d.at + .5, d.c]]; const s = [L.roomAt(...p), L.roomAt(...q)]; if (!(s.includes(d.a) && s.includes(d.b))) console.log('WRONG ROOMS', d.id, s); }
const A = L.anchors; for (const l of [A.fuses, A.keys, A.notes, A.batteries, A.hides, [A.fuseBox, A.generator, A.exit]]) for (const a of l) if (L.roomAt(a.pos[0], a.pos[2]) !== a.room) console.log('ANCHOR', a.id, L.roomAt(a.pos[0], a.pos[2]));
for (const p of A.patrol) if (!L.roomAt(...p)) console.log('PATROL', p);
// flood-fill reachability at 0.25 m with a 0.3 m body
const C = L.wallColliders(), s = 4, seen = new Set(), q = [[22, 28.5]], hit = (x, z) => C.some(c => x > c.minx - .3 && x < c.maxx + .3 && z > c.minz - .3 && z < c.maxz + .3); const rs = new Set();
while (q.length) { const [x, z] = q.pop(), k = x * s + ',' + z * s; if (seen.has(k) || x < 0 || z < 0 || x > 44 || z > 30.6 || hit(x, z)) continue; seen.add(k); rs.add(L.roomAt(x, z)); q.push([x + 1 / s, z], [x - 1 / s, z], [x, z + 1 / s], [x, z - 1 / s]); }
console.log('walls', W.length, 'colliders', C.length, 'reachable', [...rs].filter(Boolean).length, '/', Object.keys(L.rooms).length);

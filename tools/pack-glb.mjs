// node tools/pack-glb.mjs in.glb assets/models/name.json   -> host-safe model file
import fs from 'node:fs';
const [, , i, o] = process.argv; const b = fs.readFileSync(i);
if (b.toString('latin1', 0, 4) !== 'glTF') throw new Error('not a GLB');
fs.writeFileSync(o, JSON.stringify({ glb: b.toString('base64') }));
console.log(o, (fs.statSync(o).size / 1024).toFixed(0) + ' KB');

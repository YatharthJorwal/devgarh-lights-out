// node tools/matron-lod.mjs matron-c.glb assets/models/matron_lod.json
// Coarser triangle lists over the same vertices: used for her shadow, and for the whole body beyond a few metres.
import fs from 'node:fs'; import { NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS } from '@gltf-transform/extensions'; import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(process.argv[2]), out = {};
for (const m of doc.getRoot().listMeshes()) {
  const p = m.listPrimitives()[0], pos = p.getAttribute('POSITION'), uv = p.getAttribute('TEXCOORD_0'), n = pos.getCount(), P = new Float32Array(n * 3), U = new Float32Array(n * 2), e = [];
  for (let i = 0; i < n; i++) { pos.getElement(i, e); P.set(e.slice(0, 3), i * 3); uv.getElement(i, e); U.set(e.slice(0, 2), i * 2); }
  const idx = new Uint32Array(p.getIndices().getArray()), want = Math.floor(idx.length * 0.34 / 3) * 3;
  const [r, err] = MeshoptSimplifier.simplifyWithAttributes(idx, P, 3, U, 2, [0.6, 0.6], null, want, 0.03, []);
  const o = MeshoptEncoder.reorderMesh(r.slice(), true, true)[0]; void o;
  out[m.getName()] = Buffer.from(new Uint16Array(r).buffer).toString('base64'); console.log(m.getName(), idx.length / 3, '->', r.length / 3, 'error', err.toFixed(4));
}
fs.writeFileSync(process.argv[3], JSON.stringify(out)); console.log((fs.statSync(process.argv[3]).size / 1024).toFixed(0) + ' KB');

// Something dim for metal, glass and wet floors to reflect: a dark ward with two windows, and the same ward under tubes. Baked once.
import * as THREE from 'three';

function room(power) {
  const s = new THREE.Scene(), m = (r, g, b) => new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), side: THREE.DoubleSide });
  const box = new THREE.Mesh(new THREE.BoxGeometry(9, 3.2, 12), [
    m(0.012, 0.015, 0.017), m(0.010, 0.012, 0.014), power ? m(0.10, 0.12, 0.105) : m(0.009, 0.011, 0.013), m(0.004, 0.005, 0.006), m(0.007, 0.009, 0.011), m(0.007, 0.009, 0.011)].map(x => { if (power) x.color.multiplyScalar(3.2); x.side = THREE.BackSide; return x; }));
  s.add(box);
  const add = (w, h, x, y, z, ry, rx, c) => { const q = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m(...c)); q.position.set(x, y, z); q.rotation.set(rx, ry, 0); s.add(q); };
  const sky = power ? [0.05, 0.08, 0.11] : [0.16, 0.235, 0.32];
  for (const z of [-3.6, -0.6, 2.6]) { for (const o of [-0.34, 0.34]) for (const y of [0, 0.62, -0.62]) add(0.56, 0.5, -4.4, 0.35 + y, z + o, Math.PI / 2, 0, sky); }
  if (power) for (const z of [-4, 0, 4]) add(0.14, 1.3, 0.4, 1.5, z, 0, Math.PI / 2, [3.4, 4.2, 3.6]);
  return s;
}
export function createEnvironment(renderer, { quality }) {
  const pm = new THREE.PMREMGenerator(renderer), size = quality.tier === 'high' ? 128 : 64, bake = p => { const s = room(p), t = pm.fromScene(s, 0.02, 0.05, 30, { size }); s.traverse(o => { o.geometry?.dispose(); [].concat(o.material ?? []).forEach(x => x.dispose()); }); return t.texture; };
  const night = bake(false), power = bake(true); pm.dispose(); return { night, power };
}

// Asset loading. The host refuses .glb/.bin, so models ship as assets/models/<name>.json = {"glb":"<base64>"}
// (made by tools/pack-glb.mjs). Textures are .webp/.jpg/.png, audio is .mp3.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const base = new URL('../../', import.meta.url).href;
export const url = p => base + p;
const texLoader = new THREE.TextureLoader();
const gltfLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const cache = new Map();

/** Progress hook: main.js reads assets.done / assets.total. */
export const progress = { done: 0, total: 0 };
const track = p => { progress.total++; const f = () => { progress.done++; }; p.then(f, f); return p; };

/** Load a texture. srgb=true for colour maps only. Returns a Promise<THREE.Texture> (cached). */
export function loadTexture(path, { srgb = false, repeat = true, anisotropy = 4 } = {}) {
  const key = path + srgb + repeat;
  if (!cache.has(key)) cache.set(key, track(texLoader.loadAsync(url(path)).then(t => {
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = anisotropy;
    return t;
  })));
  return cache.get(key);
}

/** Load a packed model by name. Returns Promise<{scene, animations}> (cached: clone scene before placing twice). */
export function loadModel(name) {
  const key = 'model:' + name;
  if (!cache.has(key)) cache.set(key, track((async () => {
    const r = await fetch(url(`assets/models/${name}.json`));
    if (!r.ok) throw new Error(`model ${name}: ${r.status}`);
    const { glb } = await r.json();
    const bin = atob(glb), buf = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    return gltfLoader.parseAsync(buf.buffer, '');
  })()));
  return cache.get(key);
}

export async function loadAudioData(path) {
  const r = await track(fetch(url(path)));
  if (!r.ok) throw new Error(`audio ${path}: ${r.status}`);
  return r.arrayBuffer();
}

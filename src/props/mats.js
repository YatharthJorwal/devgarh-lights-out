// Materials for props: shared ones come from ctx.materials, a few small ones are made here. Names starting 'x:' are aliases,
// so that dozens of small coloured things still share a handful of draw calls (their colour lives in the vertices).
import * as THREE from 'three';
import { loadTexture } from '../core/assets.js';

export const ALIAS = {
  'x:porcelain': ['x:gloss', [0.52, 0.49, 0.42]], 'x:cell': ['x:gloss', [0.40, 0.035, 0.028]], 'x:cell2': ['x:gloss', [0.03, 0.03, 0.035]], 'x:soap': ['x:gloss', [0.55, 0.30, 0.22]],
  'x:bakelite': ['x:gloss', [0.016, 0.0145, 0.013]], 'plastic_black': ['x:gloss', [0.016, 0.0145, 0.013]], 'rubber': ['x:matte', [0.022, 0.021, 0.019]], 'metal_brass': ['x:metal', [0.40, 0.255, 0.095]], 'x:bottle': ['x:gloss', [1, 1, 1]],
  'fabric_dark': ['fabric_sheet', [0.115, 0.108, 0.095]], 'x:redpaint': ['enamel_white', [1, 1, 1]], 'x:gauze': ['fabric_sheet', [1, 0.97, 0.90]],
  'x:ink': ['x:matte', [0.025, 0.024, 0.024]], 'x:cord': ['x:matte', [0.07, 0.06, 0.05]], 'x:rubberpaint': ['x:matte', [1, 1, 1]], 'x:slate': ['x:matte', [0.021, 0.022, 0.024]], 'x:hole': ['x:matte', [0.004, 0.004, 0.004]],
  'x:brass': ['x:metal', [0.70, 0.47, 0.19]], 'x:copper': ['x:metal', [0.50, 0.235, 0.14]],
  'x:rustwash': ['x:stain', [0.22, 0.085, 0.03]], 'x:scum': ['x:stain', [0.045, 0.045, 0.028]], 'x:soot': ['x:stain', [0.012, 0.011, 0.010]], 'x:oil': ['x:stain', [0.010, 0.009, 0.007]], 'x:dust': ['x:stain', [0.30, 0.26, 0.20]], 'x:blood': ['x:stain', [0.085, 0.018, 0.012]],
};

const GRIME = { wood_dark: { grime: 0.4 }, wood_door: { grime: 0.5 }, metal_paint: { grime: 0.5 }, enamel_white: { grime: 0.6 } };   // small things need less of the big-scale dirt

function stainTexture() {
  const S = 128, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'), d = g.createImageData(S, S);
  const h = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  const n = (x, y) => { const X = Math.floor(x), Y = Math.floor(y), f = x - X, k = y - Y, u = f * f * (3 - 2 * f), v = k * k * (3 - 2 * k); return (h(X, Y) * (1 - u) + h(X + 1, Y) * u) * (1 - v) + (h(X, Y + 1) * (1 - u) + h(X + 1, Y + 1) * u) * v; };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const a = x / S * 2 - 1, b = y / S * 2 - 1, e = Math.max(0, 1 - Math.pow(Math.max(Math.abs(a), Math.abs(b)), 3)) * Math.max(0, 1.15 - Math.hypot(a, b));
    const f = n(x / 13, y / 13) * 0.55 + n(x / 5, y / 5) * 0.3 + n(x / 2, y / 2) * 0.15, o = (y * S + x) * 4; d.data[o] = d.data[o + 1] = d.data[o + 2] = 255; d.data[o + 3] = Math.max(0, Math.min(255, (e * 1.5 - 0.15) * (0.25 + 0.95 * f) * 255));
  }
  g.putImageData(d, 0, 0); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/** The two scan atlases: colour, normal and packed occlusion/roughness/metal. */
export async function scanMaterials(quality) {
  const anisotropy = quality?.tier === 'high' ? 4 : 2, small = quality?.tier === 'low';
  const get = async (f, srgb) => { const t = await loadTexture('assets/models/' + f + '.webp', { srgb, repeat: false, anisotropy }); t.flipY = false; if (small && t.image.width > 1024) { const c = document.createElement('canvas'); c.width = c.height = 1024; c.getContext('2d').drawImage(t.image, 0, 0, 1024, 1024); t.image = c; } t.needsUpdate = true; return t; };
  return Object.fromEntries(await Promise.all(['a', 'b'].map(async k => { const [c, n, r] = await Promise.all([get(`scans_${k}_c`, true), get(`scans_${k}_n`), get(`scans_${k}_r`)]); return ['s:' + k, new THREE.MeshStandardMaterial({ map: c, normalMap: n, roughnessMap: r, metalnessMap: r, aoMap: r, roughness: 1, metalness: 1, vertexColors: true, name: 'props_scans_' + k })]; })));
}

export function makeMaterials(shared, papers, films) {
  const own = {
    'a:paper': papers.material, 'a:film': films.material,
    'x:gloss': new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2, metalness: 0, vertexColors: true, name: 'props_gloss' }),
    'x:matte': new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0, vertexColors: true, name: 'props_matte' }),
    'x:metal': new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.34, metalness: 0.9, vertexColors: true, name: 'props_metal' }),
    'x:mirror': new THREE.MeshStandardMaterial({ color: 0x434a46, roughness: 0.24, metalness: 0.9, vertexColors: true, name: 'props_mirror' }),
    'x:clean': shared.get('fabric_sheet', { vertexColors: true, map: null, color: new THREE.Color(0xbdbcb4), grime: 0.05 }),
    'x:stain': new THREE.MeshStandardMaterial({ map: stainTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2, roughness: 0.5, metalness: 0, vertexColors: true, name: 'props_stain' }),
  };
  const cache = new Map();
  /** Material for a bag key, or undefined when a model has not been registered. */
  return key => { let m = cache.get(key) ?? own[key]; if (!m) m = shared.get(key, { vertexColors: true, ...GRIME[key] }); cache.set(key, m); return m; };
}

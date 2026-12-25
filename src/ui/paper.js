// Drawn textures for the interface: paper, stains, chipped enamel lettering and plates. No image files.
import { rng } from '../core/rng.js';

const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return [c, c.getContext('2d')]; };
const cache = new Map();
const once = (k, f) => cache.get(k) ?? cache.set(k, f()).get(k);
const cssUrl = c => `url(${c.toDataURL('image/jpeg', 0.82)})`;

/** Tiling paper grain in near-white greys, to multiply over a flat paper colour. */
export const grain = () => once('grain', () => {
  const S = 256, [c, g] = canvas(S, S), im = g.createImageData(S, S), r = rng('grain'), n = new Float32Array(S * S);
  for (let i = 0; i < n.length; i++) n[i] = r();
  const at = (x, y) => n[((y + S) % S) * S + (x + S) % S];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const fine = at(x, y), soft = (at(x - 1, y) + at(x + 1, y) + at(x, y - 1) + at(x, y + 1) + at(x + 2, y) + at(x - 2, y)) / 6, v = 255 - 10 * fine - 34 * Math.abs(soft - 0.5), i = (y * S + x) * 4;
    im.data[i] = v; im.data[i + 1] = v - 1; im.data[i + 2] = v - 3; im.data[i + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  for (let i = 0; i < 190; i++) {                                        // pulp fibres
    const x = r() * S, y = r() * S, a = r() * 6.28, l = 3 + r() * 10; g.strokeStyle = r() < 0.5 ? `rgba(70,50,25,${0.05 + r() * 0.12})` : `rgba(255,255,250,${0.1 + r() * 0.3})`; g.lineWidth = 0.5 + r() * 0.5;
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + r() * 3, y + Math.sin(a) * l * 0.5 + r() * 3, x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }
  return cssUrl(c);
});

function blob(g, r, x, y, rad, wob) {
  g.beginPath(); const N = 26, o = []; let v = 0; for (let i = 0; i < N; i++) { v = v * 0.55 + (r() - 0.5) * wob; o.push(1 + v); }
  for (let i = 0; i <= N; i++) { const k = o[i % N], a = i / N * 6.283; g[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * rad * k, y + Math.sin(a) * rad * k); } g.closePath();
}

/** A soft wandering edge, for water marks. */
function pool(g, r, x, y, rad, wob, scale = 1) {
  const a = [r() * 6.28, r() * 6.28, r() * 6.28, r() * 6.28], at = t => rad * scale * (1 + wob * (Math.sin(t * 2 + a[0]) + 0.6 * Math.sin(t * 3 + a[1]) + 0.3 * Math.sin(t * 7 + a[2]) + 0.12 * Math.sin(t * 17 + a[3])));
  g.beginPath(); for (let i = 0; i <= 120; i++) { const t = i / 120 * 6.2832, k = at(t); g[i ? 'lineTo' : 'moveTo'](x + Math.cos(t) * k, y + Math.sin(t) * k); } g.closePath();
}

/** One sheet's worth of age: tide marks, foxing, creases and thumbed edges. Multiply over the paper. */
export const age = (seed, { folds = [], tide = 2, fox = 60, dirty = 1 } = {}) => once('age' + seed, () => {
  const W = 420, H = 580, [c, g] = canvas(W, H), r = rng('age-' + seed); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 5; i++) { const x = r() * W, y = r() * H, R = 90 + r() * 170, q = g.createRadialGradient(x, y, 0, x, y, R); q.addColorStop(0, `rgba(126,92,46,${0.05 + r() * 0.08})`); q.addColorStop(1, 'rgba(126,92,46,0)'); g.fillStyle = q; g.fillRect(0, 0, W, H); }
  for (let i = 0; i < tide; i++) {                                       // water came in from an edge and dried
    const side = r.int(0, 3), x = side < 2 ? side * W : r() * W, y = side < 2 ? r() * H : (side - 2) * H, R = 70 + r() * 120;
    const rings = r() < 0.5 ? 2 : 1; for (let k = 0; k < rings; k++) { pool(g, rng(seed + i + k), x, y, R, 0.09, 1 - k * 0.3); g.fillStyle = 'rgba(120,84,38,.07)'; g.fill(); g.save(); g.clip(); for (const [w, a] of [[26, 0.03], [12, 0.045], [5, 0.07], [1.6, 0.16]]) { g.lineWidth = w; g.strokeStyle = `rgba(92,58,22,${a / (k + 1)})`; g.stroke(); } g.restore(); }
  }
  for (let i = 0; i < fox; i++) { const s = 0.5 + r() ** 4 * 5, x = r() * W, y = r() * H; blob(g, r, x, y, s, 0.5); g.fillStyle = `rgba(112,66,26,${0.05 + r() * 0.2})`; g.fill(); }
  for (const f of folds) {                                               // folded in the dark, more than once
    const v = f[0] === 'v', p = f[1] * (v ? W : H); const q = v ? g.createLinearGradient(p - 9, 0, p + 9, 0) : g.createLinearGradient(0, p - 9, 0, p + 9);
    q.addColorStop(0, 'rgba(60,44,22,0)'); q.addColorStop(0.45, 'rgba(60,44,22,.2)'); q.addColorStop(0.5, 'rgba(50,34,16,.36)'); q.addColorStop(0.53, 'rgba(255,255,248,.5)'); q.addColorStop(1, 'rgba(255,255,248,0)');
    g.fillStyle = q; v ? g.fillRect(p - 9, 0, 18, H) : g.fillRect(0, p - 9, W, 18);
    for (let i = 0; i < 14; i++) { const u = r() * (v ? H : W); g.fillStyle = `rgba(80,56,28,${r() * 0.24})`; v ? g.fillRect(p - 1 + r() * 2, u, 1, 3 + r() * 16) : g.fillRect(u, p - 1 + r() * 2, 3 + r() * 16, 1); }
  }
  for (const [x0, y0, x1, y1] of [[0, 0, 26, 0], [W, 0, W - 26, 0], [0, 0, 0, 26], [0, H, 0, H - 30]]) { const q = g.createLinearGradient(x0, y0, x1, y1); q.addColorStop(0, `rgba(84,58,26,${0.34 * dirty})`); q.addColorStop(1, 'rgba(84,58,26,0)'); g.fillStyle = q; g.fillRect(0, 0, W, H); }
  return cssUrl(c);
});

/** A torn or worn outline as a CSS polygon. */
export const outline = (seed, rough = 3, torn = '') => once('edge' + seed + rough + torn, () => {
  const r = rng('edge-' + seed), pts = [], N = 34; let v = 0;
  const run = (side, x0, y0, x1, y1) => { const k = torn.includes(side) ? 4 : 1; for (let i = 0; i < N; i++) { const t = i / N; v = v * 0.6 + r() * rough * k * 0.4; const nx = y0 === y1 ? 0 : x0 ? -1 : 1, ny = x0 === x1 ? 0 : y0 ? -1 : 1; pts.push(`calc(${(x0 + (x1 - x0) * t) * 100}% + ${(nx * v).toFixed(1)}px) calc(${(y0 + (y1 - y0) * t) * 100}% + ${(ny * v).toFixed(1)}px)`); } };
  run('t', 0, 0, 1, 0); run('r', 1, 0, 1, 1); run('b', 1, 1, 0, 1); run('l', 0, 1, 0, 0);
  return `polygon(${pts.join(',')})`;
});

/* ------------------------------------------------------------------ enamel */
const rust = ['#3a2015', '#4c2a18', '#6a3a1e', '#2a1a14'];
function chip(g, r, x, y, s) {
  const q = g.createRadialGradient(x, y, s * 0.4, x, y, s * 2.4); q.addColorStop(0, 'rgba(112,62,28,.5)'); q.addColorStop(1, 'rgba(112,62,28,0)'); g.fillStyle = q; g.fillRect(x - s * 2.4, y - s * 2.4, s * 4.8, s * 4.8);
  const len = s * (2 + r() * 9), w = s * (0.3 + r() * 0.5), d = g.createLinearGradient(0, y, 0, y + len); d.addColorStop(0, 'rgba(98,54,26,.42)'); d.addColorStop(1, 'rgba(98,54,26,0)'); g.fillStyle = d; g.fillRect(x - w / 2, y, w, len);   // rust runs down
  const st = Math.floor(r() * 1e6); blob(g, rng(st), x + s * 0.05, y + s * 0.07, s * 1.13, 0.55); g.fillStyle = 'rgba(250,252,246,.8)'; g.fill();     // broken glassy rim
  blob(g, rng(st), x, y, s, 0.55); g.fillStyle = '#14100e'; g.fill(); blob(g, r, x + s * 0.12, y + s * 0.1, s * 0.66, 0.6); g.fillStyle = r.pick(rust); g.fill();
}
function weather(g, r, W, H, s) {
  for (let i = 0; i < 26; i++) { const x = r() * W, y = r() * H, R = s * (0.1 + r() * 0.5), q = g.createRadialGradient(x, y, 0, x, y, R); q.addColorStop(0, `rgba(88,84,60,${r() * 0.15})`); q.addColorStop(1, 'rgba(88,84,60,0)'); g.fillStyle = q; g.fillRect(x - R, y - R, R * 2, R * 2); }
  for (let i = 0; i < W * H / 900; i++) { g.fillStyle = `rgba(40,34,24,${r() * 0.24})`; const k = r() ** 3 * s * 0.02 + 0.5; g.fillRect(r() * W, r() * H, k, k); }
  g.lineCap = 'round'; for (let i = 0; i < 22; i++) { const x = r() * W, y = r() * H, a = r() * 0.8 - 0.4, l = s * (0.05 + r() * 0.4); g.strokeStyle = r() < 0.6 ? `rgba(60,56,44,${r() * 0.3})` : `rgba(255,255,255,${r() * 0.5})`; g.lineWidth = 0.4 + r() * 0.8; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); }
}

/** Lettering in old white enamel, chipped along its edges. Returns a canvas; canvas.box = its size in CSS px. */
export function enamelText(text, { font, size, stretchY = 1, seed = text, chips = 1, tone = ['#eef1e8', '#cdd4c8'] }) {
  const dpr = Math.min(2, devicePixelRatio || 1), S = size * dpr, [, m] = canvas(1, 1); m.font = font(S);
  const k = m.measureText(text), pad = Math.ceil(S * 0.05), L = k.actualBoundingBoxLeft, W = Math.ceil(L + k.actualBoundingBoxRight) + pad * 2, H = Math.ceil((k.actualBoundingBoxAscent + k.actualBoundingBoxDescent) * stretchY) + pad * 2;
  const put = g => { g.font = font(S); g.textBaseline = 'alphabetic'; g.setTransform(1, 0, 0, stretchY, pad + L, pad + k.actualBoundingBoxAscent * stretchY); g.fillText(text, 0, 0); g.setTransform(1, 0, 0, 1, 0, 0); };
  const [mask, mg] = canvas(W, H); mg.fillStyle = '#000'; put(mg);
  const [c, g] = canvas(W, H), r = rng('enamel-' + seed), q = g.createLinearGradient(0, 0, 0, H); q.addColorStop(0, tone[0]); q.addColorStop(1, tone[1]); g.fillStyle = q; g.fillRect(0, 0, W, H);
  weather(g, r, W, H, S);
  const step = Math.max(2, Math.round(S / 42)), a = mg.getImageData(0, 0, W, H).data, solid = (x, y) => x >= 0 && y >= 0 && x < W && y < H && a[(y * W + x) * 4 + 3] > 128, edge = [];
  for (let y = 0; y < H; y += step) for (let x = 0; x < W; x += step) if (solid(x, y) && !(solid(x - step, y) && solid(x + step, y) && solid(x, y - step) && solid(x, y + step))) edge.push(x, y);
  const n = Math.round(chips * W / S * 9); for (let i = 0; i < n && edge.length; i++) { const e = r.int(0, edge.length / 2 - 1) * 2, big = r() < 0.12; chip(g, r, edge[e], edge[e + 1], S * (big ? 0.035 + r() * 0.045 : 0.006 + r() ** 2 * 0.026)); }
  const [inv, ig] = canvas(W, H); ig.fillRect(0, 0, W, H); ig.globalCompositeOperation = 'destination-out'; ig.drawImage(mask, 0, 0);
  g.shadowColor = 'rgba(20,24,20,.75)'; g.shadowBlur = S * 0.035; g.shadowOffsetY = -S * 0.008; g.drawImage(inv, 0, 0); g.shadowColor = 'transparent';   // the glaze rolls over at the edges
  g.globalCompositeOperation = 'destination-in'; g.drawImage(mask, 0, 0);
  c.style.width = W / dpr + 'px'; c.style.height = H / dpr + 'px'; c.box = { w: W / dpr, h: H / dpr, pad: pad / dpr };
  return c;
}

/** A small enamel plate as a CSS background: white glaze, a painted line round it, two screws, chips at the corners. */
export const plate = (w, h, seed, { screws = true, line = '#22344d', chips = 7, round = false } = {}) => once(`plate${w}x${h}${seed}`, () => {
  const D = 2, W = w * D, H = h * D, [c, g] = canvas(W, H), r = rng('plate-' + seed), q = g.createLinearGradient(0, 0, W * 0.3, H); q.addColorStop(0, '#f0f2ea'); q.addColorStop(0.55, '#dbe0d5'); q.addColorStop(1, '#bcc4b8'); g.fillStyle = q; g.fillRect(0, 0, W, H);
  weather(g, r, W, H, H * 0.6);
  const i = H * 0.085; g.strokeStyle = line; g.lineWidth = D * 1.6; g.beginPath(); round ? g.arc(W / 2, H / 2, W / 2 - i, 0, 7) : g.roundRect ? g.roundRect(i, i, W - i * 2, H - i * 2, H * 0.09) : g.rect(i, i, W - i * 2, H - i * 2); g.stroke();
  if (screws) for (const x of [H * 0.27, W - H * 0.27]) { const s = H * 0.07, z = g.createRadialGradient(x - s * 0.4, H / 2 - s * 0.4, 0, x, H / 2, s); z.addColorStop(0, '#a89a83'); z.addColorStop(0.6, '#5a4a38'); z.addColorStop(1, '#1f1712'); g.fillStyle = 'rgba(100,58,26,.3)'; g.beginPath(); g.arc(x, H / 2 + s * 0.3, s * 1.7, 0, 7); g.fill(); g.fillStyle = z; g.beginPath(); g.arc(x, H / 2, s, 0, 7); g.fill(); g.strokeStyle = '#17110d'; g.lineWidth = D; const a = r() * 3; g.beginPath(); g.moveTo(x - Math.cos(a) * s * 0.8, H / 2 - Math.sin(a) * s * 0.8); g.lineTo(x + Math.cos(a) * s * 0.8, H / 2 + Math.sin(a) * s * 0.8); g.stroke(); }
  if (round) for (let k = 0; k < chips; k++) { const a = r() * 6.28, d = W * (0.47 + r() * 0.03); chip(g, r, W / 2 + Math.cos(a) * d, H / 2 + Math.sin(a) * d, H * (0.012 + r() ** 2 * 0.07)); }
  else for (let k = 0; k < chips; k++) { const side = r.int(0, 3), near = r() < 0.6; const x = side < 2 ? side * W : near ? (r() < 0.5 ? r() * W * 0.1 : W - r() * W * 0.1) : r() * W, y = side < 2 ? r() * H : (side - 2) * H; chip(g, r, x, y, H * (0.02 + r() ** 2 * 0.1)); }
  return cssUrl(c);
});

/** Wait for the lettering fonts, but never for long: the game starts without them if the network is slow. */
export const fontsReady = (list, ms = 2500) => Promise.race([Promise.all(list.map(([f, t]) => document.fonts.load(f, t).catch(() => {}))), new Promise(r => setTimeout(r, ms))]);

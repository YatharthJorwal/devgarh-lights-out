// The title: enamel sign lettering that is mostly dark until a torch passes over it. Drag or move the mouse to point the torch.
import { enamelText, plate, fontsReady } from './paper.js';
import { options } from '../core/settings.js';

const BIG = s => `800 condensed ${s}px "Anek Devanagari", "Arial Narrow", Impact, sans-serif`;
const SMALL = s => `700 condensed ${s}px "Anek Devanagari", "Arial Narrow", Impact, sans-serif`;
export const titleFonts = [[BIG(40), 'DEVGARHLightsOutदेवगढ़'], [SMALL(40), 'StartLightsOut13']];

export function createTitle(host) {
  host.innerHTML = '<div class="dg-lock"><div class="dim"></div><div class="lit"></div></div>';
  const lock = host.firstChild, dim = lock.firstChild, lit = lock.lastChild;
  let shown = false, t = 0, x = 0.3, y = 0.4, tx = null, ty = 0, held = 0, W = 0, H = 0, out = 0, nextOut = 6, outT = 0, key = '';
  const small = [];

  function draw() {
    const w = innerWidth, h = innerHeight, tall = h > w, want = tall ? w - 40 : Math.min(w * 0.52, h * 1.18, 860), k = [w, h].join(); if (k === key) return; key = k;
    const stretch = tall ? 1.42 : 1.12, probe = document.createElement('canvas').getContext('2d'); probe.font = BIG(100);
    const size = want / (probe.measureText('DEVGARH').width / 100), big = enamelText('DEVGARH', { font: BIG, size, stretchY: stretch, seed: 'devgarh-7' });
    const s2 = size * (tall ? 0.42 : 0.36), a = enamelText('Lights Out', { font: SMALL, size: s2, stretchY: 1.12, seed: 'lights', chips: 0.4 }), b = enamelText('देवगढ़', { font: SMALL, size: s2, stretchY: 1.12, seed: 'hindi-2', chips: 0.35 });
    W = big.box.w; H = big.box.h + Math.max(a.box.h, b.box.h) - size * 0.02; lock.style.width = W + 'px'; lock.style.height = H + 'px';
    const top = big.box.h - size * 0.02, base = Math.max(a.box.h, b.box.h);
    const set = (c, l, y0) => { c.style.left = l + 'px'; c.style.top = y0 + 'px'; return c; };
    const d = big.box.pad - a.box.pad; set(big, 0, 0); set(a, d, top); set(b, W - b.box.w - d, top + (base - b.box.h) * 0.35); a.classList.add('sm');
    const copy = c => { const d = document.createElement('canvas'); d.width = c.width; d.height = c.height; d.getContext('2d').drawImage(c, 0, 0); d.style.cssText = c.style.cssText; d.className = c.className; return d; };
    dim.replaceChildren(copy(big), copy(a), copy(b)); lit.replaceChildren(big, a, b); small.length = 0; small.push(a, dim.children[1]);
    lock.style.setProperty('--r', Math.max(190, W * (tall ? 0.68 : 0.5)) + 'px');
  }
  const aim = e => { const r = lock.getBoundingClientRect(), p = e.touches?.[0] ?? e; tx = (p.clientX - r.left) / (r.width || 1); ty = (p.clientY - r.top) / (r.height || 1); held = 2.5; };
  addEventListener('mousemove', e => shown && aim(e)); addEventListener('touchstart', e => shown && aim(e), { passive: true }); addEventListener('touchmove', e => shown && aim(e), { passive: true });
  addEventListener('resize', () => shown && draw());

  return {
    async show() { shown = true; draw(); await fontsReady(titleFonts); if (shown) { key = ''; draw(); } },
    hide() { shown = false; },
    update(dt) {
      if (!shown) return; t += dt; held -= dt;
      const still = options.reduceShake, gx = held > 0 && tx !== null ? tx : still ? 0.42 : 0.43 + Math.sin(t * 0.37 - 0.5) * 0.3 + Math.sin(t * 0.91) * 0.05, gy = held > 0 && tx !== null ? ty : still ? 0.5 : 0.52 + Math.sin(t * 0.53) * 0.22, k = 1 - Math.exp(-dt * (held > 0 ? 7 : 1.6));
      x += (gx - x) * k; y += (gy - y) * k; lock.style.setProperty('--x', (x * W).toFixed(1) + 'px'); lock.style.setProperty('--y', (y * H).toFixed(1) + 'px');
      if (still) return;
      // Every so often "Lights Out" does as it says.
      if ((nextOut -= dt) < 0 && !out) { out = 1; outT = 0; }
      if (out) { outT += dt; const on = outT < 0.05 || (outT > 0.11 && outT < 0.2) || (outT > 0.24 && outT < 0.28) || (outT > 1.5 && outT < 1.56) || outT > 1.72; for (const c of small) c.style.opacity = on ? 1 : 0.04; if (outT > 1.72) { out = 0; nextOut = 7 + Math.random() * 7; } }
    },
  };
}
/** Paint a button as an enamel door plate. */
export const asPlate = (el, w, h, seed, o) => { el.style.backgroundImage = plate(w, h, seed, o); };

// Turns a note from src/story.js into a sheet of paper. `hand` picks the paper; the title picks the form it was written on.
// Lines spoken by the narrator are shown under the sheet, not on it. Unknown text still renders, just more plainly.
import { rng } from '../core/rng.js';
import { grain, age, outline } from './paper.js';

export const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const NARRATOR = /^(The last line has|The body under|For now\.|A tall white lady|Rows of beds)/;
const TURN = /^(Under it, in fresh blue ink|On the back):/;

/** SVG filters shared by the sheets: added once. */
export const defs = `<svg class="dg-defs" width="0" height="0" aria-hidden="true"><defs>
<filter id="dg-crayon" x="-4%" y="-4%" width="108%" height="108%"><feTurbulence type="fractalNoise" baseFrequency=".62" numOctaves="2" seed="4" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="3.4" xChannelSelector="R" yChannelSelector="G" result="d"/><feColorMatrix in="n" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -7 0 0 4.35" result="g"/><feComposite in="d" in2="g" operator="in"/></filter>
<filter id="dg-crayon-text" x="-4%" y="-4%" width="108%" height="108%"><feTurbulence type="fractalNoise" baseFrequency=".6" numOctaves="2" seed="4" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="2.6" xChannelSelector="R" yChannelSelector="G" result="d"/><feColorMatrix in="n" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -5 0 0 3.75" result="g"/><feComposite in="d" in2="g" operator="in"/></filter>
<filter id="dg-stamp" x="-4%" y="-4%" width="108%" height="108%"><feTurbulence type="fractalNoise" baseFrequency=".09 .11" numOctaves="3" seed="9" result="n"/><feColorMatrix in="n" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -5 0 3.7" result="g"/><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="1" result="f"/><feDisplacementMap in="SourceGraphic" in2="f" scale="1.6" result="d"/><feComposite in="d" in2="g" operator="in"/></filter>
<filter id="dg-type" x="-2%" y="-2%" width="104%" height="104%"><feTurbulence type="fractalNoise" baseFrequency=".75" numOctaves="1" seed="2" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="1.3"/></filter>
</defs></svg>`;

const hand = (text, seed, cls = '') => {                              // no two words sit quite level
  const r = rng(seed); return `<span class="${cls}">` + esc(text).split(/(\s+)/).map(w => /\S/.test(w) ? `<i style="transform:translateY(${((r() - 0.5) * 1.8).toFixed(1)}px) rotate(${((r() - 0.5) * 1.5).toFixed(2)}deg)">${w}</i>` : w).join('') + '</span>';
};
const typed = (text, seed) => {                                       // a tired typewriter: some letters low, some faint, some struck hard
  const r = rng(seed); return text.split(/(\s+)/).map(w => /\S/.test(w) ? '<b>' + [...w].map(c => { const k = r(); return k < 0.22 ? `<i style="${k < 0.09 ? `transform:translateY(${((r() - 0.5) * 2.4).toFixed(1)}px)` : k < 0.16 ? `opacity:${(0.55 + r() * 0.3).toFixed(2)}` : '-webkit-text-stroke:.9px'}">${esc(c)}</i>` : esc(c); }).join('') + '</b>' : w.replace(/\n/g, '<br>')).join('');
};
export const stamp = (html, cls = '') => `<div class="dg-stamp ${cls}">${html}</div>`;
export const sheet = (cls, seed, inner, { folds, tide, fox, dirty, rough = 2.2, torn = '' } = {}) =>
  `<div class="dg-lift"><div class="dg-sheet ${cls}" style="background-image:${age(seed, { folds, tide, fox, dirty })},${grain()};clip-path:${outline(seed, rough, torn)}">${inner}</div></div>`;

const paras = t => t.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);

/* ---------- ink ---------- */
export const ledgerRow = ([no, bed, rest], seed, cls = '') => `<div class="row ${cls}"><span>${hand(no, seed + 'n')}</span><span>${hand(bed, seed + 'b')}</span><span>${hand(rest, seed + 'r')}</span></div>`;
export const ledgerHead = (a, b) => `<header><strong>${esc(a)}</strong><span>${esc(b)}</span></header><div class="row cols"><span>No.</span><span>Bed</span><span>Remarks</span></div>`;
function ledger(lines) {
  let head = '', rows = '';
  for (const l of lines) {
    const m = /^No\. (\d+)\s{2,}Bed (\d+)\s*(.*)$/.exec(l);
    if (m) rows += ledgerRow(m.slice(1), 'reg' + m[1], m[3] ? '' : 'wet'); else if (/^[A-Z —–,\d]+$/.test(l) && !head) { const [a, b = ''] = l.split(/\s+[—–]\s+/); head = ledgerHead(a, b); } else if (l.trim()) rows += `<div class="free">${hand(l, l)}</div>`;
  }
  return sheet('ledger', 'register', head + rows + '<div class="row"></div>', { folds: [['v', 0.5]], tide: 2, fox: 80, torn: 'b' });
}
function tag(lines) {
  const rows = lines.map(l => { const m = /^(\w[\w ]*):\s+(.*)$/.exec(l); return m ? `<dt>${esc(m[1])}</dt><dd>${hand(/^[A-Z]{4,}$/.test(m[2]) ? m[2][0] + m[2].slice(1).toLowerCase() : m[2], 'tag' + m[1])}</dd>` : ''; }).join('');
  return `<div class="dg-tagwrap"><svg class="string" viewBox="0 0 120 130" aria-hidden="true"><path d="M58 128C40 92 30 60 44 22S88-14 86 20s-20 70-24 108" fill="none" stroke="#0007" stroke-width="5" transform="translate(2 4)"/><path d="M58 128C40 92 30 60 44 22S88-14 86 20s-20 70-24 108" fill="none" stroke="#a69a7c" stroke-width="2.6"/><path d="M58 128C40 92 30 60 44 22S88-14 86 20s-20 70-24 108" fill="none" stroke="#5d543f" stroke-width="2.6" stroke-dasharray="2 5"/></svg>${sheet('tag', 'toetag', `<div class="eye"></div><strong>Devgarh Sanatorium</strong><span class="sub">Mortuary</span><dl>${rows}</dl>`, { tide: 1, fox: 50, folds: [['v', 0.72]], rough: 1 })}</div>`;
}
function page(note, ps) {
  const diary = /diary/i.test(note.title), body = ps.map((p, i) => `<p>${p.split('\n').map((l, j) => hand(l, note.title + i + j)).join('<br>')}</p>`).join('');
  if (diary) return sheet('diary', 'diary', body, { folds: [['h', 0.52]], tide: 1, fox: 60, torn: 'r' });
  const [form, date] = note.title.split(/,\s*/);
  return sheet('slip', 'slip' + note.title, `<header><strong>Devgarh Sanatorium</strong><span>${esc(form)}</span><span class="date">Date ${hand(date ?? '', 'date')}</span></header>${body}`, { folds: [['h', 0.34], ['h', 0.68]], tide: 2, fox: 50, torn: 't' });
}

/* ---------- typewriter ---------- */
function carbon(note, ps) {
  let out = '', inked = false; const file = /file/i.test(note.title);
  for (const [i, p] of ps.entries()) {
    if (TURN.test(p)) { inked = true; continue; }
    if (inked) out += `<p class="fresh">${p.replace(/^"|"$/g, '').split('\n').map((l, j) => hand(l, 'fresh' + i + j)).join('<br>')}</p>`; else out += `<p class="typed">${typed(p, note.title + i)}</p>`;
  }
  return sheet('carbon' + (file ? ' file' : ''), note.title, `<i class="hole"></i><i class="hole two"></i><h2 class="typed">${typed(note.title, 't' + note.title)}</h2>${out}${file ? stamp('Not to leave<br>this building', 'low') : stamp('Devgarh<br>19 Aug 1962', 'round')}`, { folds: file ? [['h', 0.5]] : [['h', 0.5], ['v', 0.5]], tide: 2, fox: 34, dirty: 0.8, torn: file ? '' : 'b' });
}

/* ---------- printed notice ---------- */
function notice(note, ps) {
  const caps = t => esc(t).replace(/\b([A-Z]{2,}(?: [A-Z]{2,})*)\b/g, '<b>$1</b>'); let list = '', foot = '';
  for (const p of ps) { const items = p.split('\n').map(l => /^\d+\.\s+(.*)$/.exec(l)?.[1]); if (items.every(Boolean)) list += items.map(t => `<li><span>${caps(t)}</span></li>`).join(''); else { const [a, b = ''] = p.split('\n'); foot += `<footer><span>${esc(a)}</span>${/^By order/.test(a) ? `<em>${esc(b.split(',')[0])}</em>` : ''}<span>${esc(b)}</span></footer>`; } }
  return `<div class="dg-frame">${sheet('notice', 'rules', `<header><strong>${esc(note.title)}</strong><span lang="hi">वार्ड के नियम</span></header><ol>${list}</ol>${foot}`, { tide: 3, fox: 110, rough: 0.2 })}<i class="glare"></i></div>`;
}

/* ---------- crayon ---------- */
function art() {
  const r = rng('child'), j = n => (r() - 0.5) * n;
  const line = (pts, c, w = 5, extra = '') => `<path d="${pts.map(([x, y], i) => `${i ? 'L' : 'M'}${(x + j(2.4)).toFixed(1)} ${(y + j(2.4)).toFixed(1)}`).join('')}" stroke="${c}" stroke-width="${w}" ${extra}/>`;
  const arc = (cx, cy, rx, ry, a0, a1, c, w = 4) => line(Array.from({ length: 15 }, (_, i) => { const a = a0 + (a1 - a0) * i / 14; return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]; }), c, w);
  const scrub = (x0, y0, x1, y1, n, c, w, k = 0) => line(Array.from({ length: n }, (_, i) => { const t = i / (n - 1); return [(i % 2 ? x1 - k * t : x0 + k * t) + j(5), y0 + (y1 - y0) * t]; }), c, w);
  let s = scrub(0, 306, 300, 372, 15, '#54452f', 7);                                                      // floor
  // the lady, right to the top of the page
  s += scrub(118, 94, 182, 330, 34, '#e8e6da', 8, -26) + line([[120, 92], [92, 332], [208, 332], [180, 92]], '#262320', 4) + line([[122, 100], [86, 168], [80, 208]], '#e8e6da', 9) + line([[178, 100], [212, 160], [222, 196]], '#e8e6da', 9);
  s += line([[78, 208], [70, 220]], '#262320', 3) + line([[80, 209], [78, 224]], '#262320', 3) + line([[83, 208], [86, 221]], '#262320', 3);
  s += scrub(126, 30, 174, 84, 15, '#e8e6da', 8) + arc(150, 56, 29, 34, 0, 6.5, '#262320', 4);
  s += scrub(114, 4, 186, 28, 9, '#e8e6da', 8) + line([[112, 30], [118, 4], [184, 3], [189, 30], [112, 31]], '#262320', 4) + line([[150, 9], [150, 24]], '#8d2f22', 5) + line([[142, 16], [158, 17]], '#8d2f22', 5);
  for (const x of [139, 161]) for (let i = 0; i < 3; i++) s += arc(x + j(3), 52 + j(3), 7 + j(4), 6 + j(4), i, i + 11, '#191614', 3.6);           // no eyes, only scribble
  s += line([[133, 72], [167, 71]], '#191614', 3.5);
  s += scrub(214, 200, 238, 224, 8, '#d9a826', 7) + line([[211, 226], [218, 200], [234, 200], [242, 226], [210, 227]], '#7c5a10', 3) + line([[226, 199], [225, 188]], '#7c5a10', 4) + arc(226, 231, 3, 3, 0, 6.3, '#7c5a10', 4);
  // beds, a smile in every one but one
  const bed = (x, y, k, empty) => { let b = scrub(x, y, x + 58 * k, y + 20 * k, 7, empty ? '#dcd8c8' : '#6f8a7c', 6 * k) + line([[x, y - 13 * k], [x, y + 28 * k]], '#262320', 3) + line([[x + 60 * k, y - 4], [x + 60 * k, y + 28 * k]], '#262320', 3) + line([[x, y + 22 * k], [x + 60 * k, y + 22 * k]], '#262320', 3);
    if (!empty) b += scrub(x + 5 * k, y - 11 * k, x + 21 * k, y + 2 * k, 6, '#c99a6c', 5 * k) + arc(x + 13 * k, y - 5 * k, 10 * k, 9 * k, 0, 6.4, '#262320', 2.4) + arc(x + 13 * k, y - 5 * k, 5 * k, 5 * k, 0.4, 2.7, '#8d2f22', 2.6) + line([[x + 10 * k, y - 8 * k], [x + 10 * k, y - 7 * k]], '#262320', 3) + line([[x + 16 * k, y - 8 * k], [x + 16 * k, y - 7 * k]], '#262320', 3); return b; };
  s += bed(8, 250, 0.9) + bed(8, 312, 1.02) + bed(230, 250, 0.9) + bed(226, 314, 1.02, true);
  return `<svg viewBox="-6 -8 312 392" fill="none" stroke-linecap="round" stroke-linejoin="round" filter="url(#dg-crayon)" aria-hidden="true">${s}</svg>`;
}
function drawing(note, ps) {
  const i = ps.findIndex(p => TURN.test(p)), back = i < 0 ? ps.filter(p => !NARRATOR.test(p)) : ps.slice(i + 1);
  return `<div class="dg-pair">${sheet('sugar', 'drawing', art(), { folds: [['h', 0.5]], tide: 1, fox: 30, rough: 3 })}${back.length ? sheet('sugar reverse', 'drawing-back', `<p>${back.map(p => p.split('\n').map(esc).join('<br>')).join('<br>')}</p>`, { folds: [['h', 0.5]], tide: 1, fox: 40, rough: 3 }) : ''}</div>`;
}

/** -> {html, aside[]} */
export function noteSheet(note) {
  const all = note.body.split('\n'), aside = all.filter(l => NARRATOR.test(l)), body = all.filter(l => !NARRATOR.test(l)).join('\n'), ps = paras(body);
  const h = note.hand, html = h === 'type' ? carbon(note, ps) : h === 'print' ? notice(note, ps) : h === 'crayon' ? drawing(note, ps) : /register/i.test(note.title) ? ledger(body.split('\n')) : /\btag\b/i.test(note.title) ? tag(body.split('\n')) : page(note, ps);
  return { html, aside };
}

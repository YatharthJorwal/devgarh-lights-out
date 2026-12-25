// Everything drawn over the 3D view: title, loading, intro, prompts, subtitles, notes, pause and options, being caught, endings.
// Look: 1960s hospital stationery and enamel signs, seen by torchlight. Styles in style.css, paper in ui/paper.js and ui/notes.js.
import { options, saveOptions, setQuality, quality } from './core/settings.js';
import { notes } from './story.js';
import { createTitle, asPlate } from './ui/title.js';
import { noteSheet, defs, esc, sheet, stamp, ledgerHead, ledgerRow } from './ui/notes.js';
import { grain, plate, fontsReady } from './ui/paper.js';
import { planSheet } from './ui/plan.js';

const FONTS = 'https://fonts.googleapis.com/css2?family=Anek+Devanagari:wdth,wght@75..100,500..800&family=Besley:ital,wght@0,400..800;1,400..600&family=Cutive+Mono&family=La+Belle+Aurore&family=Cedarville+Cursive&family=Nothing+You+Could+Do&family=Chelsea+Market&display=swap';
const wait = ms => new Promise(r => setTimeout(r, ms));
const el = (cls, html = '', tag = 'div') => { const e = document.createElement(tag); if (cls) e.className = cls; e.innerHTML = html; return e; };
const FUSE = on => `<svg class="${on ? 'on' : ''}" viewBox="0 0 26 12" aria-hidden="true"><path d="M1 3.5h4v5H1zM21 3.5h4v5h-4z"/><rect x="5" y="1.2" width="16" height="9.6" rx="1.6"/></svg>`;

export function createUI(ctx) {
  if (!document.querySelector('link[data-dg-fonts]')) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = FONTS; l.dataset.dgFonts = ''; document.head.append(l); }
  const root = document.getElementById('ui') ?? document.body.appendChild(Object.assign(document.createElement('div'), { id: 'ui' }));
  root.classList.add('dg');
  root.innerHTML = `${defs}
  <div class="dg-hud" aria-hidden="true"><i class="dg-mark"></i><div class="dg-prompt"><kbd>E</kbd><span></span><i class="hold"></i></div>
    <div class="dg-obj"><span></span><div class="fuses"></div></div><div class="dg-cell"><i></i></div><div class="dg-wind"><i></i></div><div class="dg-hints"></div></div>
  <div class="dg-fade"></div>
  <div class="dg-sub"><p></p></div><div class="dg-sr" role="status" aria-live="polite"></div>
  <div class="dg-words"></div>`;
  const $ = s => root.querySelector(s), hudEl = $('.dg-hud'), mark = $('.dg-mark'), promptEl = $('.dg-prompt'), promptText = promptEl.querySelector('span'), holdEl = promptEl.querySelector('.hold'), objEl = $('.dg-obj'), cell = $('.dg-cell'), wind = $('.dg-wind'), hints = $('.dg-hints'), fadeEl = $('.dg-fade'), subEl = $('.dg-sub'), live = $('.dg-sr'), words = $('.dg-words');
  const { events } = ctx, input = () => ctx.input, touch = () => ctx.input?.usingTouch ?? document.body.classList.contains('dg-using-touch');
  let modal = null, hudOn = false, hinted = false, hintT = 0, subT = 0, objT = 0, cellT = 0, windT = 0, objective = '', battery = 1, stamina = 1;

  /* ---------- panels: one at a time, focus kept inside, Esc and gamepad work ---------- */
  function open(node, { esc: onEsc, focus = 'button', label } = {}) {
    if (label) { node.setAttribute('role', 'dialog'); node.setAttribute('aria-modal', 'true'); node.setAttribute('aria-label', label); }
    const panel = { node, onEsc, back: modal, from: document.activeElement }; modal = panel; root.append(node); document.body.classList.add('dg-modal');
    requestAnimationFrame(() => node.classList.add('on')); node.querySelector(focus)?.focus({ preventScroll: true }); return panel;
  }
  function close(panel, ms = 260) {
    if (!panel?.node.isConnected || panel.shut) return; panel.shut = true; panel.node.classList.remove('on'); panel.node.classList.add('off'); panel.node.inert = true;
    if (modal === panel) modal = panel.back; if (!modal) document.body.classList.remove('dg-modal'); document.activeElement?.blur?.(); setTimeout(() => panel.node.remove(), ms); if (panel.back) panel.from?.focus?.({ preventScroll: true });
  }
  addEventListener('keydown', e => {
    if (e.key === 'Tab' || modal && e.key.startsWith('Arrow')) document.body.classList.add('dg-keys'); if (!modal || e.repeat && e.key !== 'Tab') return;
    if (e.key === 'Escape') { e.preventDefault(); modal.onEsc?.(); } else if (e.key === 'Tab') {
      const f = [...modal.node.querySelectorAll('button, input, [tabindex="0"]')].filter(x => x.offsetParent !== null); if (!f.length) return;
      const i = f.indexOf(document.activeElement), n = e.shiftKey ? i - 1 : i + 1; if (n < 0 || n >= f.length || i < 0) { e.preventDefault(); f[(n + f.length) % f.length].focus(); }
    }
  });
  const pad = { a: true, b: true, up: true, down: true };
  function padMenu() {
    let p = null; try { for (const g of navigator.getGamepads?.() ?? []) if (g?.connected) { p = g; break; } } catch { return; } if (!p) return;
    const b = i => !!p.buttons[i]?.pressed, y = p.axes[1] ?? 0, now = { a: b(0) || b(9), b: b(1), up: b(12) || y < -0.6, down: b(13) || y > 0.6 }, hit = k => now[k] && !pad[k];
    if (modal) {
      if (Object.keys(now).some(hit)) document.body.classList.add('dg-keys');
      const f = [...modal.node.querySelectorAll('button, input')].filter(x => x.offsetParent !== null), i = f.indexOf(document.activeElement);
      if (hit('down')) f[(i + 1) % f.length]?.focus(); if (hit('up')) f[(i - 1 + f.length) % f.length]?.focus(); if (hit('a')) (i >= 0 ? f[i] : modal.node.querySelector('button'))?.click(); if (hit('b')) modal.onEsc?.();
    }
    Object.assign(pad, now);
  }

  /* ---------- loading: forty-six tally marks, and one more ---------- */
  let load = null, marks = [], lastMark = -1;
  function buildLoading() {
    let d = '', x = 14, y = 14; marks = [];
    for (let i = 0; i < 47; i++) { const g = i % 5, w = (i * 7919 % 13) / 13 - 0.5; d += g === 4 ? `<path d="M${x - 37 + w} ${y + 30 + w * 3}L${x + 5} ${y + 4 - w * 3}"/>` : `<path d="M${x + w * 3} ${y + w * 3}q${w * 3} 16 ${-w * 2} 33"/>`; x += g === 4 ? 18 : 9.5; if (i === 24) { x = 14; y += 52; } }
    load = el('dg-load', `<div class="card" role="progressbar" aria-label="Loading" aria-valuemin="0" aria-valuemax="100">${sheet('tally', 'tally', `<svg viewBox="6 0 262 118" fill="none" stroke-linecap="round" aria-hidden="true">${d}</svg>`, { tide: 1, fox: 40, folds: [['v', 0.5]], torn: 'rl' })}<p></p></div>`);
    root.append(load); marks = [...load.querySelectorAll('path')];
  }
  function setLoading(v, label) {
    if (!load) { if (v >= 1) return; buildLoading(); }
    const n = v >= 1 ? 47 : Math.min(46, Math.floor(v * 47));
    if (n !== lastMark) { lastMark = n; marks.forEach((m, i) => m.classList.toggle('in', i < n)); load.firstChild.setAttribute('aria-valuenow', Math.round(Math.min(1, v) * 100)); }
    if (label) load.querySelector('p').textContent = label;
    if (v >= 1) { const l = load; load = null; l.querySelector('p').textContent = ''; setTimeout(() => { l.classList.add('off'); setTimeout(() => l.remove(), 900); }, 380); }
  }

  /* ---------- title ---------- */
  let title = null, menuPanel = null;
  function showMenu() {
    if (menuPanel) return;
    const saved = ctx.director?.savedLine?.() ?? null;
    const m = el('dg-menu', `<h1 aria-label="Devgarh: Lights Out"></h1><div class="go"><button class="dg-plate start">${saved ? 'Continue' : 'Start'}</button>${saved ? '<button class="dg-plain fresh">New game</button>' : ''}<button class="dg-plain opts">Options</button></div>${saved ? `<p class="went">${esc(saved)}</p>` : ''}<p class="ear"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 15v-3a8 8 0 0 1 16 0v3M4 14.5h2.6v6H5.4A1.4 1.4 0 0 1 4 19.1zm16 0h-2.6v6h1.2a1.4 1.4 0 0 0 1.4-1.4z"/></svg><span>Best with headphones, in the dark. Has sudden loud sounds and flashing light.</span></p><p class="turn"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="8" width="19" height="10.5" rx="2"/><path d="M8 4.6a9 9 0 0 1 8.4.4m-2.6.6 2.9-.4-.7-2.8"/></svg><span>Turn your phone sideways to see more.</span></p>`);
    const start = m.querySelector('.start'); asPlate(start, 230, 70, 'start');
    title ??= createTitle(m.querySelector('h1')); title.show();
    menuPanel = open(m, { focus: '.none' });
    const go = fresh => {
      if (!menuPanel || menuPanel.shut) return;
      try { ctx.audio?.unlock?.(); } catch (e) { console.error(e); } input()?.lockPointer?.();
      title.hide(); title = null; close(menuPanel, 700); menuPanel = null; ctx.director?.start?.(fresh); events.emit('ui:start');
    };
    start.onclick = () => go(!saved); const again = m.querySelector('.fresh'); if (again) again.onclick = () => go(true);
    m.querySelector('.opts').onclick = () => { try { ctx.audio?.unlock?.(); } catch { /* later */ } showOptions(); };
  }

  /* ---------- options ---------- */
  const quality0 = quality.tier;
  function apply(k) { saveOptions(); if (k === 'brightness') ctx.view?.setBrightness?.(options.brightness); if (k === 'volume') ctx.audio?.setVolume?.(options.volume); events.emit('options', { key: k, value: options[k] }); }
  function optionsForm() {
    const slide = (k, name, min, max, step, show) => `<label class="rowl"><span>${name}</span><input type="range" id="dg-${k}" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${options[k]}"><output>${show(options[k])}</output></label>`;
    const tick = (id, name, on) => `<label class="rowl tick"><span>${name}</span><input type="checkbox" id="dg-${id}" ${on ? 'checked' : ''}><i></i></label>`;
    const ten = v => Math.round(v * 10), mid = v => (v > 1.005 ? '+' : '') + Math.round((v - 1) * 100) / 10;
    const f = el('dg-form', `${slide('sensitivity', 'Look speed', 0.3, 2.4, 0.05, ten)}${slide('volume', 'Volume', 0, 1, 0.05, ten)}${slide('brightness', 'Brightness', 0.6, 1.6, 0.05, mid)}
      <fieldset class="rowl"><legend>Picture</legend>${['low', 'medium', 'high'].map(q => `<label class="radio"><input type="radio" name="dg-q" value="${q}" ${(options.quality ?? quality.tier) === q ? 'checked' : ''}><i></i>${q[0].toUpperCase() + q.slice(1)}</label>`).join('')}</fieldset><p class="small later" hidden>The new picture setting needs a restart. Your progress is kept. <button class="dg-line redo" type="button">Restart now</button></p>
      ${tick('subs', 'Subtitles', options.subtitles)}${tick('shake', 'Camera shake', !options.reduceShake)}`);
    const show = { sensitivity: ten, volume: ten, brightness: mid };
    const ink = i => i.style.setProperty('--v', (i.value - i.min) / (i.max - i.min));
    f.querySelectorAll('input[type=range]').forEach(i => { ink(i); i.oninput = () => { options[i.dataset.k] = +i.value; i.nextElementSibling.textContent = show[i.dataset.k](+i.value); ink(i); apply(i.dataset.k); }; });
    f.querySelectorAll('input[type=radio]').forEach(i => { i.onchange = () => { setQuality(i.value); f.querySelector('.later').hidden = options.quality === quality0; apply('quality'); }; });
    f.querySelector('.redo').onclick = () => { ctx.director?.save?.(); location.reload(); };
    f.querySelector('#dg-subs').onchange = e => { options.subtitles = e.target.checked; if (!options.subtitles) subEl.classList.remove('on'); apply('subtitles'); };
    f.querySelector('#dg-shake').onchange = e => { options.reduceShake = !e.target.checked; apply('reduceShake'); };
    return f;
  }
  const card = inner => sheet('card', 'card', inner, { tide: 1, fox: 40, dirty: 0.7, folds: [], rough: 1 });
  function showOptions() {
    const n = el('dg-panel dg-scroll', card('<h2>Options</h2><div class="slot"></div><div class="acts"><button class="dg-ink main">Done</button></div>'));
    n.querySelector('.slot').replaceWith(optionsForm()); const p = open(n, { label: 'Options', focus: '.main', esc: () => close(p) }); n.querySelector('.main').onclick = () => close(p);
  }

  /* ---------- pause ---------- */
  const howTouch = '<dt>Walk</dt><dd>Left thumb. Push past the ring to run.</dd><dt>Look</dt><dd>Drag on the right.</dd><dt>Use</dt><dd>The hand button, or tap the thing itself.</dd><dt>Map</dt><dd>The folded sheet, top right.</dd><dt>Hide</dt><dd>Crouch, torch out, or get in a locker.</dd>';
  const howKeys = '<dt>W A S D</dt><dd>Walk</dd><dt>Mouse</dt><dd>Look. If it will not turn, hold and drag.</dd><dt>E</dt><dd>Use</dd><dt>F</dt><dd>Torch</dd><dt>C</dt><dd>Crouch</dd><dt>Shift</dt><dd>Run</dd><dt>M</dt><dd>Floor plan</dd><dt>Esc</dt><dd>Pause</dd>';
  let pausePanel = null;
  function resume() { if (!pausePanel) return; input()?.reset?.(); input()?.lockPointer?.(); events.emit('pause', { on: false }); pauseMenu(false); }
  function pauseMenu(on) {
    if (!on) { if (pausePanel) { close(pausePanel); pausePanel = null; } return; }
    if (pausePanel) return; input()?.unlockPointer?.();
    const canFull = document.fullscreenEnabled && document.documentElement.requestFullscreen;
    const n = el('dg-panel dg-pause dg-scroll', card(`<div class="cols"><section><h2>Paused</h2>${objective ? `<p class="now">${esc(objective)}</p>` : ''}<div class="acts"><button class="dg-ink main">Resume</button>${canFull ? '<button class="dg-line full">Full screen</button>' : ''}<button class="dg-line quit">Leave the game</button></div><dl class="how">${touch() ? howTouch : howKeys}</dl></section><section><div class="slot"></div></section></div>`));
    n.querySelector('.slot').replaceWith(optionsForm()); pausePanel = open(n, { label: 'Paused', focus: '.main', esc: resume });
    n.querySelector('.main').onclick = resume;
    const full = n.querySelector('.full'); if (full) { const name = () => { full.textContent = document.fullscreenElement ? 'Leave full screen' : 'Full screen'; }; name(); full.onclick = async () => { try { document.fullscreenElement ? await document.exitFullscreen() : await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); name(); } catch { full.textContent = 'Full screen is not allowed here'; full.disabled = true; } }; }
    const quit = n.querySelector('.quit'); quit.onclick = () => { if (quit.dataset.sure) location.reload(); else { quit.dataset.sure = 1; quit.textContent = 'Leave? You can carry on later'; setTimeout(() => { delete quit.dataset.sure; quit.textContent = 'Leave the game'; }, 4000); } };
  }

  /* ---------- words over black ---------- */
  /** Wait, or stop early when the player taps or presses a key. `after` ms are never skipped. */
  const beat = (ms, after = 250) => new Promise(res => {
    let t = 0; const t0 = performance.now(), types = ['pointerdown', 'keydown'], done = () => { clearTimeout(t); types.forEach(x => removeEventListener(x, skip, true)); res(); }, skip = e => { if (e.repeat || performance.now() - t0 < after) return; done(); };
    types.forEach(x => addEventListener(x, skip, true)); t = setTimeout(done, ms);
  });
  const say = t => { live.textContent = ''; setTimeout(() => { live.textContent = t; }, 30); };
  async function showIntro(lines) {
    words.className = 'dg-words intro on'; words.replaceChildren(); await fontsReady([['500 20px Besley', 'a']], 1200); await wait(350);
    for (const l of lines) { for (const p of words.children) p.classList.add('old'); const p = el('', esc(l), 'p'); words.append(p); say(l); void p.offsetWidth; p.classList.add('on'); await beat(1500 + l.length * 46, 450); }
    await beat(900); words.classList.remove('on'); await wait(700); words.replaceChildren();
  }

  const rowsOf = (from, to) => notes.register.body.split('\n').map(l => /^No\. (\d+)\s+Bed (\d+)\s*(.*)$/.exec(l)).filter(m => m && +m[1] >= from && +m[1] <= to);
  async function caught(n, line) {
    subtitle(null); prompt(null); marker(null);
    const name = n >= 2 ? `<span class="write">${n >= 3 ? 'Electrician' : 'Electr'}</span>` : '';
    words.className = 'dg-words caught'; words.innerHTML = `<div class="bed"><i class="num" style="background-image:${plate(150, 150, 'thirteen', { screws: false, chips: 9, round: true })}">13</i>${sheet('chart', 'chart', `<strong>Devgarh Sanatorium</strong><dl><dt>Name</dt><dd>${name}</dd><dt>Admitted</dt><dd>24 Aug 1994</dd><dt>Night staff</dt><dd>A. Noronha</dd></dl>`, { tide: 1, fox: 40, rough: 1 })}</div><p>${esc(line ?? '')}</p>`;
    void words.offsetWidth; words.classList.add('on'); say(line ?? ''); await beat(1500, 1500); words.classList.add('two'); await beat(3000 + (line?.length ?? 0) * 40, 900);
    words.classList.remove('on'); await wait(600); words.replaceChildren();
  }

  async function ending(o) {
    hud(false); subtitle(null);
    const out = /discharged/i.test(o.title), st = ctx.state ?? {}, t = Math.round(st.time ?? 0), times = ['', 'Put back to bed once.', 'Put back to bed twice.'][st.deaths] ?? '';
    const rows = rowsOf(45, 46).map(m => ledgerRow(m.slice(1), 'reg' + m[1])).join('') + ledgerRow(['47', '13', out ? 'Electrician.' : 'Electrician. Quiet now.'], 'mine', 'mine' + (out ? ' out' : ''));
    const n = el('dg-end dg-scroll ' + (out ? 'out' : 'in'), `<div class="inner">${sheet('ledger strip', 'end', ledgerHead('Devgarh Sanatorium', 'Admissions') + rows + stamp(esc(o.title), 'slam'), { tide: 2, fox: 60, torn: 'tb', folds: [['v', 0.5]] })}<div class="tell"><h2>${esc(o.title)}</h2>${o.body.split(/\n\s*\n/).map((p, i) => `<p style="--i:${i}">${esc(p)}</p>`).join('')}<p class="small" style="--i:4">${out ? `${Math.floor(t / 60)} min ${String(t % 60).padStart(2, '0')} s inside.` : ''} ${out ? times : ''}</p><button class="dg-plate again">Back to the start</button></div></div>`);
    const again = n.querySelector('.again'); asPlate(again, 250, 64, 'again'); input()?.unlockPointer?.();
    const p = open(n, { label: o.title, focus: '.none' }); say(o.title + '. ' + o.body);
    await new Promise(r => { again.onclick = r; }); n.classList.add('leaving'); await wait(450); return p;
  }

  /* ---------- notes ---------- */
  /** Hold a sheet up to the light until the player taps, clicks or presses a key. */
  function paper(html, cls, label, keys = [], back = 'Put it back') {
    return new Promise(res => {
      const n = el(cls, `${html}<div class="light"></div><button class="dg-plain back">${back}</button>`), t0 = performance.now(); let gone = false;
      const shut = () => { if (gone || performance.now() - t0 < 320) return; gone = true; removeEventListener('keydown', key, true); removeEventListener('mousedown', click, true); removeEventListener('wheel', wheel); clearInterval(poll); close(p, 240); res(); };
      const key = e => { if (e.repeat) return; if (['Escape', 'Enter', ' ', 'e', 'E', ...keys].includes(e.key)) { e.preventDefault(); e.stopPropagation(); shut(); } else if (e.key === 'ArrowDown' || e.key === 's') n.scrollBy({ top: 90, behavior: 'smooth' }); else if (e.key === 'ArrowUp' || e.key === 'w') n.scrollBy({ top: -90, behavior: 'smooth' }); };
      const click = e => { if (document.pointerLockElement) { e.stopPropagation(); shut(); } };   // a locked mouse never reaches the paper
      const wheel = e => { if (document.pointerLockElement) n.scrollTop += e.deltaY; };
      let was = true; const poll = setInterval(() => { let b = false; try { for (const g of navigator.getGamepads?.() ?? []) if (g?.connected && (g.buttons[0]?.pressed || g.buttons[1]?.pressed)) b = true; } catch { /* none */ } if (b && !was) shut(); was = b; }, 80);
      const p = open(n, { label, focus: '.back', esc: shut }); n.onclick = shut; addEventListener('keydown', key, true); addEventListener('mousedown', click, true); addEventListener('wheel', wheel, { passive: true });
      const more = () => n.classList.toggle('more', n.scrollHeight - n.clientHeight - n.scrollTop > 24); n.onscroll = more; setTimeout(more, 420); document.fonts?.ready.then(more);
    });
  }
  function note(o) {
    const { html, aside } = noteSheet(o);
    return paper(`<div class="dg-sr">${esc(o.title + '. ' + o.body)}</div><div class="roll" aria-hidden="true">${html}${aside.length ? `<div class="aside">${aside.map(a => `<p>${esc(a)}</p>`).join('')}</div>` : ''}</div>`, `dg-note dg-scroll h-${o.hand}`, o.title);
  }

  /** The floor plan on the job sheet. Closes like a note. */
  function map(st) {
    ctx.input?.buttons?.map?.classList.remove('call');
    return paper(`<div class="roll">${planSheet(st)}</div>`, 'dg-note dg-scroll h-plan', 'Floor plan', ['m', 'M', 'Tab']);
  }
  const callMap = () => { if (touch()) ctx.input?.buttons?.map?.classList.add('call'); };

  /* ---------- in play ---------- */
  function hud(on) {
    hudOn = !!on; document.body.classList.toggle('dg-playing', hudOn); if (!hudOn) { prompt(null); marker(null); return; }
    document.activeElement?.blur?.(); if (hinted) return; hinted = true; hintT = 13; if (!ctx.player?.torchOn && !everLit) ctx.input?.buttons?.torch.classList.add('call');
    hints.innerHTML = touch() ? '<p class="l">Walk here<small>Push past the ring to run</small></p><p class="r">Look here<small>Tap things to use them</small></p>' : `<p class="k">${[['W A S D', 'Walk'], ['Mouse', 'Look'], ['E', 'Use'], ['F', 'Torch'], ['M', 'Plan'], ['C', 'Crouch'], ['Shift', 'Run']].map(([k, v]) => `<span><kbd>${k}</kbd>${v}</span>`).join('')}</p>`;
    setTimeout(() => hints.classList.add('on'), 1800);
  }
  let lastPrompt;
  function prompt(text) {
    text ||= null; if (text === lastPrompt) return; lastPrompt = text;
    if (text) promptText.textContent = text; promptEl.classList.toggle('on', !!text); ctx.input?.buttons?.use.classList.toggle('lit', !!text); if (!text) holdProgress(0);
  }
  const pressUse = e => { e.preventDefault(); e.stopPropagation(); ctx.input?.press?.('use'); };
  promptEl.addEventListener('touchstart', pressUse, { passive: false });
  let mx = 9, my = 9;
  /** A small ring over the thing the prompt is about. x, y in -1..1. */
  function marker(x, y) {
    if (x === null || x === undefined) { if (mx !== 9) { mx = my = 9; mark.classList.remove('on'); } return; }
    if (Math.abs(x - mx) + Math.abs(y - my) < 0.002) return; if (mx === 9) mark.classList.add('on'); mx = x; my = y;
    mark.style.transform = `translate3d(${((x + 1) * innerWidth / 2).toFixed(1)}px,${((1 - y) * innerHeight / 2).toFixed(1)}px,0)`;
  }
  let lastHold = 0;
  function holdProgress(v) { if (v !== lastHold) { lastHold = v; holdEl.style.transform = `scaleX(${v})`; } }
  function setObjective(text) {
    objective = (text ?? '').replace(/\s+/g, ' ').trim(); const m = /^(.*?)\s*(\d)\s*\/\s*(\d)$/.exec(objective);
    objEl.classList.remove('on'); if (!objective) return; void objEl.offsetWidth;
    objEl.firstChild.textContent = m ? m[1] : objective; objEl.querySelector('.fuses').innerHTML = m ? Array.from({ length: +m[3] }, (_, i) => FUSE(i < +m[2])).join('') : '';
    objEl.classList.toggle('loud', /\bRUN\b/.test(objective)); objEl.classList.add('on'); objT = /\bRUN\b/.test(objective) ? 14 : 8; say(objective);
  }
  function subtitle(text, seconds = 4) {
    if (!text) { subT = 0; subEl.classList.remove('on'); return; }
    say(text); if (!options.subtitles) return; subEl.firstChild.innerHTML = `<span>${esc(text)}</span>`; subEl.classList.add('on'); hints.classList.add('hush'); subT = Math.max(seconds, 1.2 + text.length * 0.045);
  }
  let fades = 0;
  function fade(v, seconds = 0.6) { fadeEl.style.transition = `opacity ${seconds}s linear`; void fadeEl.offsetWidth; fadeEl.style.opacity = v; const n = ++fades; return wait(seconds * 1000 + 40).then(() => { if (n === fades) fadeEl.style.transition = 'none'; }); }
  let ring = null, ringV = -1;
  function setBattery(v, tell = false) {
    battery = v; ring ??= ctx.input?.layer?.querySelector('.dg-ring .v') ?? null; const q = Math.round(v * 100);
    if (q !== ringV) { ringV = q; ring?.setAttribute('stroke-dasharray', `${q} 100`); ctx.input?.buttons?.torch.classList.toggle('low', q <= 15); cell.firstChild.style.transform = `scaleX(${v.toFixed(2)})`; cell.classList.toggle('low', q <= 15); }
    if (tell) cellT = 4;
  }
  let windV = -1;
  function setStamina(v) { stamina = v; const q = Math.round(v * 100); if (q !== windV) { if (q < windV || q < 60) windT = 0.8; windV = q; wind.firstChild.style.transform = `scaleX(${v.toFixed(2)})`; wind.classList.toggle('low', q < 28); } }
  let dangerV = 0;
  /** The view itself shows danger (render.js). Here the controls only step back a little. */
  function setDanger(v) { const q = Math.round(v * 5) / 5; if (q !== dangerV) { dangerV = q; ctx.input?.layer?.style.setProperty('--fade', (1 - q * 0.35).toFixed(2)); } }
  let everLit = false;
  events.on('torch', ({ on, dead }) => { if (on && !everLit) { everLit = true; ctx.input?.buttons?.torch.classList.remove('call'); } cellT = dead ? 5 : 2.6; ctx.input?.buttons?.torch.classList.toggle('lit', on); });
  events.on('phase', ({ phase }) => { const held = phase === 'caught' || phase === 'ended'; document.body.classList.toggle('dg-held', held); if (held) { subtitle(null); hintT = 0; hints.classList.remove('on'); } });
  events.on('controls', ({ dragLook }) => { if (dragLook) { document.body.classList.add('dg-drag'); const m = hints.querySelector('.k span:nth-child(2)'); if (m) m.innerHTML = '<kbd>Hold and drag</kbd>Look'; } });

  const on = (node, v) => { if (node.classList.contains('on') !== v) node.classList.toggle('on', v); };
  let walked = 0, turned = 0, yaw = 0;
  function update(dt) {
    padMenu(); title?.update(dt);
    const phase = ctx.state?.phase; if (phase === 'menu') ctx.player?.fitCamera?.(); if (phase === 'paused' || ctx.state?.reading) return;
    if (subT > 0 && (subT -= dt) <= 0) { subEl.classList.remove('on'); hints.classList.remove('hush'); }
    if (objT > 0 && (objT -= dt) <= 0) objEl.classList.remove('on');
    cellT = Math.max(0, cellT - dt); windT = Math.max(0, windT - dt);
    on(cell, hudOn && (cellT > 0 || (battery < 0.16 && !!ctx.player?.torchOn))); on(wind, hudOn && windT > 0 && stamina < 0.985);
    const crouched = !!ctx.player?.crouching, b = ctx.input?.buttons?.crouch; if (b && b.classList.contains('lit') !== crouched) b.classList.toggle('lit', crouched);
    if (hintT > 0 && hudOn) {                                                  // each hint goes once its thumb has done the thing
      walked += Math.hypot(ctx.input?.move.x ?? 0, ctx.input?.move.y ?? 0) * dt; const y = ctx.player?.yaw ?? 0; if (Math.abs(y - yaw) < 1) turned += Math.abs(y - yaw); yaw = y;
      if (walked > 0.35) hints.classList.add('walked'); if (turned > 0.5) hints.classList.add('turned');
      hintT -= dt; if (hintT <= 0 || (walked > 1.5 && turned > 0.5)) { hintT = 0; hints.classList.remove('on'); }
    }
  }
  setTimeout(grain, 600);

  return { showMenu, map, callMap, showIntro, hud, prompt, marker, holdProgress, objective: setObjective, subtitle, note, fade, caught, ending, pauseMenu, showOptions, setBattery, setStamina, setDanger, setLoading, update, el: root, get objectiveText() { return objective; } };
}

// Boots every module in order, then runs the frame loop.
import * as THREE from 'three';
import { Events } from './core/events.js';
import { Interactables } from './core/interact.js';
import { quality } from './core/settings.js';
import { progress } from './core/assets.js';
import { createRenderer } from './render.js';
import { createMaterials } from './materials.js';
import { createLevel } from './level.js';
import { createProps } from './props.js';
import { createNav, createCreature } from './creature-api.js';
import { createAudio } from './audio.js';
import { createInput } from './input.js';
import { createPlayer } from './player.js';
import { createUI } from './ui.js';
import { createAtmosphere } from './atmosphere.js';
import { createDirector } from './director.js';

const test = new URLSearchParams(location.search).has('test');   // test pages step the game by hand
const boot = document.getElementById('boot');
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(68, innerWidth / innerHeight, 0.05, 70);
camera.rotation.order = 'YXZ';
scene.add(camera);

const ctx = {
  scene, camera, events: new Events(), interactables: new Interactables(),
  state: { phase: 'menu', power: false, fuses: 0, installed: 0, deaths: 0, time: 0, reading: false },
};
ctx.view = createRenderer(document.getElementById('view'), { quality });
ctx.renderer = ctx.view.renderer;
ctx.view.setScene(scene, camera);
ctx.input = createInput(ctx);
ctx.ui = createUI(ctx);
boot.hidden = true;

let stage = 0;
const stages = 7;
const step = async (label, work) => {
  ctx.ui.setLoading((stage + (progress.total ? progress.done / progress.total : 0) * 0.9) / stages, label);
  await new Promise(r => setTimeout(r, 0));                     // let the bar paint
  const t = setInterval(() => ctx.ui.setLoading((stage + (progress.total ? progress.done / progress.total : 0) * 0.9) / stages, label), 120);
  try { return await work(); } finally { clearInterval(t); stage++; }
};

ctx.materials = await step('Damp plaster', () => createMaterials({ renderer: ctx.renderer, quality }));
ctx.level = await step('Eighteen rooms', () => createLevel(ctx, { quality }));
ctx.props = await step('Beds, still made', () => createProps(ctx, { quality }));
ctx.nav = createNav(ctx.level);
ctx.player = createPlayer(ctx);
ctx.audio = createAudio(ctx);
ctx.creature = await step('Somebody on the ward', () => createCreature(ctx));
ctx.atmosphere = await step('Rain', () => createAtmosphere(ctx));
ctx.director = createDirector(ctx);
await step('Lights out', async () => { try { await (ctx.atmosphere.precompile ?? ctx.view.precompile)?.(); } catch (e) { console.warn('precompile', e); } });
ctx.ui.setLoading(1, '');

let visX = 1e9, visZ = 1e9, visT = 0;
function frame(dt) {
  const { state, player, input } = ctx;
  input.update(dt);
  if (state.phase !== 'paused' && !state.reading) {
    state.time += dt;
    if (state.phase !== 'menu') player.update(dt);
    ctx.level.update(dt);
    ctx.props.update(dt);
    if (state.phase === 'play' || state.phase === 'caught' || ctx.creature.state === 'pose') ctx.creature.update(dt);
    ctx.director.update(dt);
    const p = camera.position;
    if ((visT -= dt) < 0 || Math.abs(p.x - visX) + Math.abs(p.z - visZ) > 0.6) {
      visX = p.x; visZ = p.z; visT = 0.25;
      ctx.level.setVisibleFrom(p.x, p.z); ctx.props.setVisibleFrom(p.x, p.z);
    }
    ctx.atmosphere.update(dt);
  }
  ctx.audio.update(dt);
  ctx.ui.update(dt);
  ctx.view.render(dt);
}

addEventListener('resize', () => ctx.view.resize());
ctx.view.resize();
window.GAME_READY = true;
ctx.director.menu();

if (test) {
  window.GAME = ctx; window.THREE = THREE;
  // step n frames of the game, drawing only the last one
  window.frame = (dt = 1 / 30, n = 1) => { const r = ctx.view.render; ctx.view.render = () => {}; for (let i = 1; i < n; i++) frame(dt); ctx.view.render = r; frame(dt); };
  window.READY = true;
} else {
  let last = performance.now();
  const loop = now => { const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000)); last = now; requestAnimationFrame(loop); if (!document.hidden) frame(dt); };
  requestAnimationFrame(loop);
}

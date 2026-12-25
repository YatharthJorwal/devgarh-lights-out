// Renderer, camera look and automatic resolution. The look itself is in src/fx/post.js, the lighting maths in src/fx/lightmodel.js.
import * as THREE from 'three';
import { installLightModel } from './fx/lightmodel.js';
import { Governor } from './fx/governor.js';
import { createPost } from './fx/post.js';
import { options, quality as savedQuality } from './core/settings.js';

installLightModel();          // must run before any material compiles, so it happens on import

/** Shared with atmosphere.js: how the "camera" is set right now. */
export const look = { exposure: 1, power: 0, flash: 0 };

export function createRenderer(canvas, { quality = savedQuality } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, depth: false, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.NoToneMapping;         // post.js tone maps, once
  renderer.outputColorSpace = THREE.SRGBColorSpace;   // only affects things drawn straight to the canvas; the final pass encodes itself
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.info.autoReset = true;
  renderer.setClearColor(0x000000, 1);
  canvas?.addEventListener?.('webglcontextlost', e => e.preventDefault());
  const post = createPost(renderer, { quality });

  let scene = null, camera = null, brightness = 1, time = 0, grainT = 0;
  const fx = { danger: 0, pain: 0, glitch: 0, blackout: 0 }, now = { danger: 0, pain: 0, glitch: 0, blackout: 0 };
  const lookNow = { exposure: 1, toe: 0.045, time: 0 };

  const gov = new Governor([1, 0.9, 0.8, 0.71, 0.63, 0.56, 0.5], s => post.setScale(s));
  let last = 0;
  const measure = () => { const t = performance.now(); if (view.autoQuality) gov.tick(t - last); last = t; };

  const view = {
    renderer, post, autoQuality: true, look,
    get resolution() { return gov.steps[gov.step]; }, get frameMs() { return gov.avg; }, get info() { return post.info; },
    setScene(s, c) { scene = s; camera = c; },
    resize() {
      const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
      if (!w || !h) return;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality.pixelRatio)); renderer.setSize(w, h, false);
      const b = renderer.getDrawingBufferSize(new THREE.Vector2()); post.setSize(b.x, b.y);
      if (camera) { camera.aspect = w / h; camera.updateProjectionMatrix(); }
    },
    setBrightness(v) { brightness = Math.max(0.3, Math.min(3, +v || 1)); },
    setFx(o) { for (const k in fx) if (o[k] !== undefined) fx[k] = Math.max(0, Math.min(1, +o[k] || 0)); },
    render(dt = 1 / 60) {
      if (!scene || !camera) return;
      measure();
      time += dt; const u = post.fin.uniforms;
      for (const k in fx) now[k] += (fx[k] - now[k]) * Math.min(1, dt * (k === 'danger' ? 3 : k === 'blackout' ? 30 : 14));
      u.uFx.value.set(now.danger, now.pain, now.glitch, now.blackout);
      u.uMood.value.set(look.power, look.flash, 0);
      // film runs at 24 frames a second: the grain changes then, not on every screen refresh
      if ((grainT += dt) > 1 / 24) { grainT %= 1 / 24; u.uGrain.value.x = Math.random(); u.uGrain.value.y = Math.random(); }
      u.uGrain.value.z = 1 / (256 * Math.max(1, renderer.getPixelRatio() * 0.85)); u.uGrain.value.w = (options.grain ?? 1) * 0.12;
      lookNow.exposure = look.exposure * Math.pow(brightness, 1.35); lookNow.toe = 0.045 * Math.pow(brightness, 1.8); lookNow.time = time % 600;
      post.render(scene, camera, lookNow, dt);
    },
    /** Compile every program for the real render target, upload every texture, and draw once with nothing culled, so play never hitches. */
    async precompile() {
      if (!scene || !camera) return;
      const hidden = [], culled = [];
      scene.traverse(o => { if (!o.visible && !o.isLight) { hidden.push(o); o.visible = true; } if (o.frustumCulled && (o.isMesh || o.isPoints)) { culled.push(o); o.frustumCulled = false; } });
      try {
        renderer.setRenderTarget(post.sceneRT);
        await renderer.compileAsync(scene, camera);
        const seen = new Set();
        scene.traverse(o => { for (const m of [].concat(o.material ?? [])) for (const k in m) { const t = m[k]; if (t?.isTexture && !t.isRenderTargetTexture && !seen.has(t) && (t.image || t.source?.data)) { seen.add(t); renderer.initTexture(t); } } });
        const s = [post.sceneRT.viewport.clone(), post.sceneRT.scissor.clone()];
        post.sceneRT.viewport.set(0, 0, 16, 16); post.sceneRT.scissor.set(0, 0, 16, 16);
        renderer.setRenderTarget(post.sceneRT); renderer.render(scene, camera);
        post.sceneRT.viewport.copy(s[0]); post.sceneRT.scissor.copy(s[1]);
      } finally {
        for (const o of hidden) o.visible = false; for (const o of culled) o.frustumCulled = true;
        renderer.setRenderTarget(null);
      }
      view.render(0.001); gov.reset(120);          // the film passes compile here
    },
  };
  view.setBrightness(options.brightness ?? 1); view.resize();
  return view;
}

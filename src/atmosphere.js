// Light, weather and the state of the "camera". Parts live in src/fx: torch, weather, lamps, air, environment.
// The scene holds exactly one three.js light, always present, so its programs never recompile. Everything else is numbers in lightmodel.js.
import * as THREE from 'three';
import { roomAt, rooms } from './layout.js';
import { quality as savedQuality } from './core/settings.js';
import { look } from './render.js';
import { air, bounce } from './fx/lightmodel.js';
import { createTorch, beam } from './fx/torch.js';
import { createWeather } from './fx/weather.js';
import { createLamps } from './fx/lamps.js';
import { createDust, createDrips } from './fx/air.js';
import { createEnvironment } from './fx/environment.js';

const ease = (a, b, dt, up, down = up) => a + (b - a) * (1 - Math.exp(-dt * (b > a ? up : down)));

export function createAtmosphere(ctx, { quality = savedQuality } = {}) {
  const { scene, camera } = ctx, renderer = ctx.view?.renderer ?? ctx.renderer?.renderer ?? ctx.renderer;
  const FOG = 0.012;
  scene.background = new THREE.Color(0x000000);
  scene.fog = new THREE.FogExp2(new THREE.Color(0.0016, 0.0024, 0.0030), FOG);
  const env = createEnvironment(renderer, { quality }); scene.environment = env.night; scene.environmentIntensity = 0.6;
  const torch = createTorch(ctx, { quality }), weather = createWeather(ctx, { quality }), lamps = createLamps(ctx);
  const dust = createDust(scene, { quality }), drips = createDrips(ctx, { quality });
  air[16] = 0.030; air[17] = 0.031; air[18] = 0.034;            // how much of the beam the mist gives back

  let time = 0, used = 0, power = false, mood = 0, dark = 0, stutter = 0, stutT = 0, stut = 0, cutNow = 0, nerves = 0, eye = 1, amb = 0.4, fogBase = 1, menu = null, first = true, flickT = 0;

  function update(dt) {
    dt = Math.min(dt, 0.1); time += dt;
    const { state, player } = ctx, phase = state?.phase ?? 'play', inMenu = phase === 'menu';
    if (menu !== inMenu) { menu = inMenu; lamps.setDying(inMenu && !power ? 'corridorS' : null, 24.6); eye = inMenu ? 2 : eye; }
    camera.updateMatrixWorld();
    const p = camera.position, room = roomAt(p.x, p.z);

    // Everything electric dies, then stutters back.
    if (dark > 0) { if ((dark -= dt) <= 0) { stutter = 0.75; stutT = 0; tryPlay('torch_flicker'); } }
    else if (stutter > 0) { stutter -= dt; if ((stutT -= dt) < 0) { stut = Math.random() < 0.35 + stutter * 0.6 ? 0.55 + Math.random() * 0.45 : 0; stutT = 0.02 + Math.random() * 0.09; } if (stutter <= 0) stut = 0; }
    if (flickT > 0 && dark <= 0 && stutter <= 0) { flickT -= dt; if ((stutT -= dt) < 0) { stut = Math.random() < 0.45 ? 0.3 + Math.random() * 0.6 : 0; stutT = 0.025 + Math.random() * 0.12; } if (flickT <= 0) stut = 0; }
    cutNow = dark > 0 ? 1 : stut;
    nerves = ease(nerves, inMenu ? 0 : ctx.director?.tension ?? 0, dt, 1.5);

    weather.gain = ease(weather.gain, inMenu ? 2.2 : 1, dt, 1); weather.shadowed = torch.flashing;
    weather.update(dt, time, phase !== 'ended' || inMenu);
    const on = !inMenu && !!player?.torchOn && phase !== 'intro';
    torch.update(dt, on, player?.battery ?? 1, cutNow, nerves, on ? player.torchLevel : undefined);
    torch.lendToSky(weather.flash > 0.03 && torch.level === 0 ? weather.mainWindow() : null, weather.flash);
    lamps.update(dt, dark > 0 ? 1 : stut);

    // Ambient: what the eye still finds with nothing switched on. More near windows, almost nothing in the inner rooms.
    const f = weather.flash; mood = ease(mood, power && dark <= 0 ? 1 : 0, dt, 1.2, 6);
    amb = ease(amb, weather.near || !room ? 1 : rooms[room].corridor ? 0.48 : 0.36, dt, first ? 1e3 : 1.4);
    // Eyes get used to the dark: after a few seconds without the torch even the inner rooms give up their outlines, so hiding is playable.
    used = ease(used, torch.level > 0.02 || inMenu ? 0 : 1, dt, 0.55, 5);
    const inner = weather.near || !room ? 0 : rooms[room].corridor ? 0.35 : 1;
    const a = (amb + used * (0.25 + 1.05 * inner)) * (1 - mood) * 0.026, g = mood * 0.024, fl = f * 0.10 * (weather.near ? 1 : 0.35);
    air[12] = a * 0.62 + g * 0.80 + fl * 0.80; air[13] = a * 0.92 + g * 1.0 + fl * 0.95; air[14] = a * 1.18 + g * 0.86 + fl * 1.15;
    const wantEnv = mood > 0.35 ? env.power : env.night; if (scene.environment !== wantEnv) scene.environment = wantEnv;
    scene.environmentIntensity = (mood > 0.35 ? 0.15 + 0.35 * mood : 0.25 + 0.55 * amb) + f * 2.0 + torch.level * 0.25;
    beam.uAmbient.value.setRGB(0.0004 + mood * 0.014 + f * 0.05, 0.0006 + mood * 0.018 + f * 0.06, 0.0009 + mood * 0.016 + f * 0.07);
    scene.fog.density = FOG * fogBase * (1 + 0.5 * mood); scene.fog.color.setRGB(0.0016 * amb + mood * 0.020 + f * 0.05, 0.0024 * amb + mood * 0.027 + f * 0.06, 0.0031 * amb + mood * 0.023 + f * 0.075);

    // The pupil and the film stock: close white walls stop the lens down, darkness opens it slowly.
    const lit = torch.level, near = Math.pow(Math.min(9, Math.max(0.6, torch.hitDistance)) / 2.6, 0.8);
    const target = (2.5 + (near - 2.5) * Math.min(1, lit * 1.6)) * (1 - 0.55 * mood) ;
    eye = first ? target : ease(eye, target, dt, 0.55 + 2.2 * lit, 5); look.exposure = eye; look.power = mood; look.flash = f;
    dust.uni.uPx.value = (ctx.view?.post?.sceneRT.viewport.w ?? 540) * camera.projectionMatrix.elements[5] * 0.5;
    first = false;
  }
  const tryPlay = (n, o) => { try { if (ctx.state?.phase === 'play' && ctx.player?.torchOn) ctx.audio?.play?.(n, o); } catch { /* sound is optional */ } };

  return {
    update, torch, weather, lamps, drips, dust, env,
    setPower(v) { power = !!v; lamps.setPower(power, 11, 3.2); if (power) weather.clouds = 0.6; else weather.clouds = 1; },
    get power() { return power; },
    flickerRoom(id, seconds = 1.5) { if (power) lamps.flicker(id, seconds); if (!power || !id || id === roomAt(camera.position.x, camera.position.z)) flickT = Math.max(flickT, Math.min(seconds, 3)); },
    lightning(strength = 1) { weather.strike(strength); weather.delay(14); },
    blackout(seconds = 1) { dark = Math.max(dark, seconds); stutter = 0; flickT = 0; },
    setFog(density) { fogBase = Math.max(0, density); },
    /** Warm every shader, the title-screen lamp, the power-on lights and the creature included. */
    async precompile() {
      const l = air[7], w = air[15], b = bounce[5]; scene.environment = env.power; air[7] = 1; air[15] = 1; bounce[5] = 0.01;
      try { torch.spot.shadow.needsUpdate = true; await ctx.view?.precompile?.(); } finally { scene.environment = env.night; air[7] = l; air[15] = w; bounce[5] = b; }
    },
  };
}

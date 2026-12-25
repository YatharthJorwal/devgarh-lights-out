// The night outside: moonlight, rain on the glass, lightning. Nothing here is a three.js light; see lightmodel.js.
import * as THREE from 'three';
import { rooms, roomAt, windows as plan } from '../layout.js';
import { wins, air, WINS, WV } from './lightmodel.js';
import { beam, beamGLSL } from './torch.js';
import { options } from '../core/settings.js';
import { Slots, writeRoom } from './portals.js';

const SKY = [0.040, 0.060, 0.082];          // radiance of the wet night sky through dirty glass
const MOON = [0.98, 1.36, 1.74];            // strength of the moonbeam on a floor
const FLASH = [0.80, 0.92, 1.12];

const FALL = /* glsl */`
float h1( float n ) { return fract( sin( n * 127.1 ) * 43758.5453 ); }
float h2( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float n2( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( h2( i ), h2( i + vec2( 1., 0. ) ), f.x ), mix( h2( i + vec2( 0., 1. ) ), h2( i + 1.0 ), f.x ), f.y ); }
// falling rain at a given depth: q in metres on that sheet, cell apart, repeating every p metres, falling at v m/s; never thinner than a pixel
float fall( vec2 q, float cell, float p, float v, float seed ) {
	q.x += q.y * 0.07; float x = q.x / cell, c = floor( x ), r = h1( c + seed ), y = q.y / p + uTime * v / p * ( 0.85 + 0.3 * r ) + r * 9.0, k = h2( vec2( c, floor( y ) + seed ) );
	float px = fwidth( x ), thin = max( 0.05, px * 0.9 ), w = abs( fract( x ) - 0.2 - 0.6 * k );
	return step( 0.6, k ) * smoothstep( thin, 0.0, w ) * min( 1.0, 0.05 / px ) * smoothstep( 0.0, 0.3, fract( y ) ) * smoothstep( 0.75, 0.45, fract( y ) );
}
`;

export function createWeather(ctx, { quality }) {
  // Work from the level's windows where they exist, but take orientation from the plan: the normal always points into the room.
  const list = (ctx.level?.windows?.length ? ctx.level.windows : plan).map(w => {
    const p = plan.find(o => o.id === w.id) ?? w, r = rooms[p.room].rect, along = p.axis === 'x';
    const nx = along ? 0 : Math.sign((r[0] + r[2]) / 2 - p.at), nz = along ? Math.sign((r[1] + r[3]) / 2 - p.at) : 0;
    return { id: p.id, room: p.room, x: along ? p.c : p.at, y: p.sill + p.h / 2, z: along ? p.at : p.c, nx, nz, hw: p.w / 2, hh: p.h / 2, moon: new Float32Array(3), flash: new Float32Array(3) };
  });
  const aimAt = (out, w, elev, side) => {   // unit vector from the room towards the light in the sky
    const c = Math.cos(elev); out[0] = -w.nx * c * Math.cos(side) + w.nz * c * Math.sin(side); out[1] = Math.sin(elev); out[2] = -w.nz * c * Math.cos(side) - w.nx * c * Math.sin(side);
  };
  for (const w of list) w.room === 'lobby' ? aimAt(w.moon, w, 0.33, -0.10) : aimAt(w.moon, w, 0.40, w.nz ? -0.32 : 0.42);   // long panes across the entrance hall
  const slots = new Slots(WINS, 0.5);

  /* ---------- lightning: a leader stroke, one or two return strokes, a flicker, an afterglow ---------- */
  const strokes = Array.from({ length: 6 }, () => ({ t: 0, a: 0, d: 0.05 })); let strokeN = 0, clock = 1e3, next = 9, flash = 0, power = 0;
  function strike(strength = 0.6 + Math.random() * 0.4, distance) {
    strength = Math.max(0.05, Math.min(1.5, strength)); clock = 0; power = strength * (options.reduceShake ? 0.4 : 1);     // people who asked for less motion get a glow, not a strobe
   
    const s = strokes, r = Math.random; strokeN = 0;
    const add = (t, a, d) => { const k = s[strokeN++]; k.t = t; k.a = a; k.d = d; };
    add(0, 0.55, 0.035); const gap = 0.07 + r() * 0.06; add(gap, 1.0, 0.055 + r() * 0.03); if (r() < 0.7) add(gap + 0.09 + r() * 0.10, 0.35 + r() * 0.45, 0.07);
    if (r() < 0.45) add(gap + 0.30 + r() * 0.15, 0.25 + r() * 0.3, 0.10); add(gap + 0.02, 0.10, 0.42);
    const el = 0.10 + r() * 0.13, side = (r() - 0.5) * 0.9;              // low, so the panes land on the far wall
    for (const w of list) aimAt(w.flash, w, el, side);
    for (let k = 0; k < WINS; k++) if (slots.item[k] >= 0) wins.set(list[slots.item[k]].flash, k * WV * 4 + 24);
    distance ??= strength >= 0.9 ? 150 + r() * 450 : 700 + (1 - strength) * 2500 + r() * 1800;
    ctx.events?.emit('lightning', { strength, distance: Math.round(distance) });
  }

  /* ---------- glass: one instanced draw for every window ---------- */
  const g = new THREE.InstancedBufferGeometry(); const quad = new THREE.PlaneGeometry(1, 1); g.index = quad.index; g.setAttribute('position', quad.attributes.position); g.instanceCount = list.length;
  const A = new Float32Array(list.length * 4), B = new Float32Array(list.length * 4);
  list.forEach((w, i) => { A.set([w.x, w.y, w.z, w.hw], i * 4); B.set([w.nx, w.nz, w.hh, i * 7.31], i * 4); });
  g.setAttribute('aA', new THREE.InstancedBufferAttribute(A, 4)); g.setAttribute('aB', new THREE.InstancedBufferAttribute(B, 4));
  const outside = !!ctx.scene.getObjectByName('outside');      // the building brings its own hillside: then the glass only adds its milky film and water
  const uni = { ...beam, uSky: { value: new THREE.Color() }, uFlash: { value: new THREE.Color() } };
  const glass = new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms: uni, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide, defines: { ...(quality.rain ? { RAIN: 1 } : {}), ...(outside ? { OUTSIDE: 1 } : {}) },
    vertexShader: /* glsl */`
attribute vec4 aA, aB; varying vec3 vW; varying vec2 vQ; varying vec3 vN; varying float vS;
void main() {
	vec3 n = vec3( aB.x, 0.0, aB.y ), s = vec3( n.z, 0.0, - n.x );
	vQ = vec2( position.x * 2.0 * aA.w, position.y * 2.0 * aB.z ); vN = n; vS = aB.w;
	vW = aA.xyz + s * vQ.x + vec3( 0.0, vQ.y, 0.0 ) + n * 0.012; gl_Position = projectionMatrix * viewMatrix * vec4( vW, 1.0 );
}`,
    fragmentShader: beamGLSL + /* glsl */`
uniform vec3 uSky, uFlash; varying vec3 vW, vN; varying vec2 vQ; varying float vS;
${FALL}void main() {
	vec3 r = normalize( vW - cameraPosition ); float k = max( - dot( r, vN ), 0.08 ); vec3 side = vec3( vN.z, 0.0, - vN.x );
	vec2 a = vec2( dot( r, side ), r.y ) / k;                                         // where the eye points outside
	vec2 bend = vec2( 0.0 ); float wet = 0.0, bead = 0.0;
	#ifdef RAIN
		// beads sitting on the glass, each a small upside-down picture of the sky
		vec2 b = vQ * 26.0 + vS, bi = floor( b ); vec2 bc = fract( b ) - 0.5 - ( vec2( h2( bi ), h2( bi + 7.7 ) ) - 0.5 ) * 0.6; float br = 0.10 + 0.24 * h2( bi + 3.1 ) * h2( bi + 5.0 );
		float bd = length( bc * vec2( 1.0, 0.85 ) ) / br; bead = smoothstep( 1.0, 0.8, bd ) * step( 0.35, h2( bi + 1.7 ) ); bend += bead * bc / br * 1.4;
		// runs of water, wandering
		float x = vQ.x * 9.0 + vS + sin( vQ.y * 6.0 + vS + sin( vQ.y * 17.0 ) * 0.4 ) * 0.22, c = floor( x ), rr = h1( c + vS ); float y = fract( vQ.y * 0.45 + uTime * ( 0.06 + 0.22 * rr * rr ) + rr * 5.0 );
		float w = abs( fract( x ) - 0.5 ); wet = step( 0.3, rr ) * smoothstep( 0.13, 0.03, w ) * smoothstep( 0.02, 0.06, y ) * smoothstep( 1.0, 0.15, y ); bend.x += wet * ( fract( x ) - 0.5 ) * 6.0;
	#endif
	vec2 s = a + bend * 0.5;
	float cloud = n2( s * vec2( 1.6, 3.2 ) + vec2( uTime * 0.02, vS ) ) * 0.65 + n2( s * vec2( 4.0, 7.0 ) - uTime * 0.03 ) * 0.35;
	// a black line of deodars on the slope, thinned by rain
	float t = s.x * 5.0 + vS, ridge = 0.05 + 0.09 * sin( s.x * 1.3 + vS ) + 0.05 * sin( s.x * 3.1 ), spike = abs( fract( t ) - 0.5 ) * 2.0; ridge += ( 1.0 - spike ) * ( 0.10 + 0.20 * h1( floor( t ) ) );
	float open = smoothstep( ridge - 0.03, ridge + 0.04, s.y );
	vec3 sky = uSky * ( 0.35 + 1.1 * cloud ) + uFlash * ( 0.25 + 1.3 * cloud * cloud );
	#ifdef OUTSIDE
		vec3 col = ( uSky * ( 0.10 + 0.35 * cloud ) + uFlash * ( 0.05 + 0.42 * cloud * cloud ) ) * mix( 0.45, 1.0, open );
	#else
		vec3 col = sky * mix( 0.10, 1.0, open );
	#endif
	#ifdef RAIN
		float f = fall( vQ + a * 0.9, 0.035, 0.7, 6.5, 1.0 ) + 0.8 * fall( vQ + a * 3.0, 0.07, 1.1, 7.5, 5.0 ) + 0.7 * fall( vQ + a * 7.0, 0.13, 1.6, 8.0, 9.0 );
		vec3 torch = torchAt( vW ); vec3 out1 = torch * 0.0009;
		col += f * ( ( uSky * 0.6 + uFlash * 0.16 ) + out1 * 2.0 );
		float glint = bead * smoothstep( 0.45, 0.9, dot( bend, vec2( 0.35, 0.7 ) ) ) + wet * smoothstep( 0.2, 0.0, abs( bend.x - 0.35 ) );
		col += glint * ( torch * 0.004 + ( uSky * 0.8 + uFlash * 0.4 ) ); col *= 1.0 - 0.35 * bead * smoothstep( 0.2, -0.8, bend.y );
	#endif
	float grime = 0.55 + 0.45 * smoothstep( 0.25, 0.75, n2( vQ * 3.1 + vS ) * 0.6 + n2( vQ * 9.0 - vS ) * 0.4 );
	gl_FragColor = vec4( col * grime, 1.0 );
}` }));
  glass.frustumCulled = false; glass.renderOrder = 4; glass.name = 'rain-glass'; ctx.scene.add(glass);

  // Rain past the open front door: two curtains beyond the porch, drawn only while the door stands open.
  const cg = new THREE.BufferGeometry(); { const p = [], ix = []; [34.35, 36.6, 40].forEach((z, i) => { const w = 3.5 + i * 2.6; p.push(22 - w, -0.7, z, 22 + w, -0.7, z, 22 + w, 6.5, z, 22 - w, 6.5, z); ix.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3); }); cg.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); cg.setIndex(ix); }
  const curtain = new THREE.Mesh(cg, new THREE.ShaderMaterial({ uniforms: uni, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide,
    vertexShader: 'varying vec3 vW; void main() { vW = position; gl_Position = projectionMatrix * viewMatrix * vec4( position, 1.0 ); }',
    fragmentShader: beamGLSL + FALL + /* glsl */`
uniform vec3 uSky, uFlash; varying vec3 vW;
void main() { float f = 1.6 * fall( vW.xy, 0.07, 1.3, 7.5, vW.z ) + 1.3 * fall( vW.xy + 3.3, 0.11, 1.7, 8.5, vW.z + 4.0 );
	float haze = step( 39.0, vW.z ) * smoothstep( -0.6, 1.2, vW.y ) * ( 0.7 + 0.5 * n2( vW.xy * 0.4 + uTime * 0.05 ) );
	float spill = 0.5 * smoothstep( 3.2, 0.0, abs( vW.x - 22.0 ) ) * smoothstep( 41.0, 33.0, vW.z );
	gl_FragColor = vec4( f * ( uSky * 0.7 + uFlash * 0.09 + uAmbient * 9.0 * spill + torchAt( vW ) * 0.05 ) + haze * ( uSky * 0.20 + uFlash * 0.045 ), 1.0 ); }` }));
  curtain.frustumCulled = false; curtain.visible = false; curtain.renderOrder = 3; curtain.name = 'rain-door'; ctx.scene.add(curtain);

  let pick = 0, near = 0, room = null, vx = 0, vz = 0;
  const score = i => { const w = list[i], d = Math.hypot(w.x - vx, w.z - vz); return w.room === room ? d * 0.4 : d > 24 ? Infinity : d + 3; };

  const weather = {
    list, glass, strike, shadowed: false, gain: 1, get flash() { return flash; }, get near() { return near; }, get next() { return next; },
    delay(s) { next = Math.max(next, s); }, clouds: 1,
    /** hits the ambient of the whole house too: light finds its way through transoms and gaps */
    update(dt, time, auto) {
      const p = ctx.camera.position; vx = p.x; vz = p.z; curtain.visible = (ctx.level?.doors?.get('front')?.openAmount ?? 0) > 0.02;
      if ((clock += dt) < 2) { flash = 0; for (let i = 0; i < strokeN; i++) { const k = strokes[i], t = clock - k.t; if (t >= 0) flash += k.a * Math.exp(-t / k.d); } flash *= power; } else flash = 0;
      if (auto && (next -= dt) < 0) { next = 25 + Math.random() * 45; strike(Math.random() < 0.3 ? 0.9 + Math.random() * 0.2 : 0.35 + Math.random() * 0.45); }
      if ((pick -= dt) <= 0) {
        const jump = pick < -50; pick = 0.2; room = roomAt(vx, vz); slots.choose(list.length, score); if (jump) slots.snap();
        near = 0; for (const w of list) if (w.room === room) near = 1;
        for (let k = 0; k < WINS; k++) fill(k);
      }
      slots.step(dt);
      const drift = weather.clouds * (0.86 + 0.14 * Math.sin(time * 0.13) * Math.sin(time * 0.047 + 1));     // cloud passing the moon
      let any = 0;
      for (let k = 0; k < WINS; k++) {
        const i = slots.item[k], o = k * WV * 4; if (i < 0 || slots.gain[k] <= 0) { wins[o + 7] = wins[o + 23] = wins[o + 27] = 0; continue; }
        if (seen[k] !== i) fill(k);
        any = 1; const gn = slots.gain[k]; wins[o + 7] = Math.max(1e-4, gn); wins[o + 23] = gn * drift; wins[o + 27] = flash > 0.002 ? gn : 0;
      }
      for (let c = 0; c < 3; c++) { air[c] = SKY[c] * drift; air[4 + c] = MOON[c] * weather.gain; air[8 + c] = FLASH[c] * flash * 7.5; }
      air[11] = weather.shadowed ? 0.16 : 0.5; air[3] = time % 600; air[15] = any;
      uni.uSky.value.setRGB(SKY[0] * drift * 0.8, SKY[1] * drift * 0.8, SKY[2] * drift * 0.8); uni.uFlash.value.setRGB(FLASH[0] * flash * 3.2, FLASH[1] * flash * 3.2, FLASH[2] * flash * 3.2);
    },
    reset() { pick = -100; },
    /** the window that should throw shadows for a viewer here: nearest in this room, or null */
    mainWindow() { let b = null, s = 1e9; for (const w of list) { if (w.room !== room) continue; const d = Math.abs(Math.hypot(w.x - vx, w.z - vz) - 4.5); if (d < s) { s = d; b = w; } } return b; },
  };
  const seen = new Array(WINS).fill(-2);
  function fill(k) {
    const i = slots.item[k]; seen[k] = i; if (i < 0) return; const w = list[i], o = k * WV * 4;
    wins[o] = w.x; wins[o + 1] = w.y; wins[o + 2] = w.z; wins[o + 3] = w.hw; wins[o + 4] = w.nx; wins[o + 5] = w.nz; wins[o + 6] = w.hh;
    writeRoom(wins, o + 8, w.room, w.x, w.z, vx, vz, room, ctx.level?.doors);
    wins.set(w.moon, o + 20); wins.set(w.flash, o + 24);
  }
  pick = -100; return weather;
}

// The camera: one HDR frame in, one graded film frame out. Tone mapping and the sRGB curve happen here and nowhere else.
// Passes: scene, a few tiny bloom steps (all together about 10 % of one screen on phones), one final pass with 5 texture reads.
import * as THREE from 'three';

const vert = /* glsl */`out vec2 vUv; void main() { vec2 p = vec2( ( gl_VertexID << 1 ) & 2, gl_VertexID & 2 ); vUv = p; gl_Position = vec4( p * 2.0 - 1.0, 0.0, 1.0 ); }`;

const downFrag = /* glsl */`
precision highp float;
uniform sampler2D tMap; uniform vec4 uRect; uniform vec2 uTexel; uniform vec2 uKnee;
in vec2 vUv; out vec4 o;
vec3 tap( vec2 d ) {
	vec3 c = texture( tMap, min( vUv * uRect.xy + d * uTexel, uRect.zw ) ).rgb;
	c = all( greaterThanEqual( c, vec3( 0.0 ) ) ) ? min( c, vec3( 60.0 ) ) : vec3( 0.0 );   // a broken pixel (NaN) must not bloom
	#ifdef FIRST
		float l = max( c.r, max( c.g, c.b ) ) * uKnee.y;      // only what would burn out on film passes
		c *= uKnee.y * smoothstep( uKnee.x * 0.6, uKnee.x * 1.6, l ) / ( 1.0 + l );
	#endif
	return c;
}
void main() {
	#ifdef FIRST
		o = vec4( ( tap( vec2( -1., -1. ) ) + tap( vec2( 1., -1. ) ) + tap( vec2( -1., 1. ) ) + tap( vec2( 1., 1. ) ) ) * 0.25, 1.0 );
	#else
		o = vec4( tap( vec2( 0. ) ) * 0.25 + ( tap( vec2( -1.4, -1.4 ) ) + tap( vec2( 1.4, -1.4 ) ) + tap( vec2( -1.4, 1.4 ) ) + tap( vec2( 1.4, 1.4 ) ) ) * 0.125
			+ ( tap( vec2( -2., 0. ) ) + tap( vec2( 2., 0. ) ) + tap( vec2( 0., -2. ) ) + tap( vec2( 0., 2. ) ) ) * 0.0625, 1.0 );
	#endif
}`;

const upFrag = /* glsl */`
precision highp float;
uniform sampler2D tMap; uniform vec2 uTexel; uniform vec3 uTint;
in vec2 vUv; out vec4 o;
void main() {
	vec4 d = vec4( uTexel, - uTexel.x, 0.0 ) * 1.1;
	vec3 c = texture( tMap, vUv ).rgb * 0.25;
	c += ( texture( tMap, vUv + d.xw ).rgb + texture( tMap, vUv - d.xw ).rgb + texture( tMap, vUv + d.wy ).rgb + texture( tMap, vUv - d.wy ).rgb ) * 0.125;
	c += ( texture( tMap, vUv + d.xy ).rgb + texture( tMap, vUv - d.xy ).rgb + texture( tMap, vUv + d.zy ).rgb + texture( tMap, vUv - d.zy ).rgb ) * 0.0625;
	o = vec4( c * uTint, 1.0 );
}`;

const finalFrag = /* glsl */`
precision highp float;
uniform sampler2D tScene, tBloom, tGrain;
uniform vec4 uRect;      // scene uv scale, last valid uv
uniform vec4 uLook;      // exposure, toe, aspect, time
uniform vec4 uFx;        // danger, pain, glitch, blackout
uniform vec4 uGrain;     // offset, scale, strength
uniform vec3 uMood;      // power on, lightning, wet lens
in vec2 vUv; out vec4 o;

float hash( vec2 p ) { p = fract( p * vec2( 443.897, 441.423 ) ); p += dot( p, p.yx + 19.19 ); return fract( p.x * p.y * 95.4307 ); }
vec3 scene( vec2 uv ) { vec3 c = texture( tScene, clamp( uv * uRect.xy, vec2( 0.0 ), uRect.zw ) ).rgb; return all( greaterThanEqual( c, vec3( 0.0 ) ) ) ? c : vec3( 0.004 ); }

// Hill's ACES fit (what three.js uses) with a softer toe, so the darks thin out instead of clipping to nothing
vec3 aces( vec3 c ) {
	c = mat3( 0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777 ) * ( c / 0.6 );
	c = ( c * ( c + uLook.y ) ) / ( c * ( 0.983729 * c + 0.4329510 ) + 0.238081 );
	return clamp( mat3( 1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602 ) * c, 0.0, 1.0 );
}

void main() {
	vec2 uv = vUv, c = uv - 0.5;
	float r2 = dot( c * vec2( uLook.z, 1.0 ), c * vec2( uLook.z, 1.0 ) ) / ( 0.25 * ( uLook.z * uLook.z + 1.0 ) );   // 1 in the corners
	float t = uLook.w;

	// a frame slipping in the gate, not a broken video card
	float torn = 0.0;
	if ( uFx.z > 0.02 ) {
		float g = uFx.z * uFx.z, beat = floor( t * 13.0 );
		float slip = step( 1.0 - 0.35 * g, hash( vec2( beat, 3.1 ) ) );
		uv.y += slip * ( hash( vec2( beat, 7.7 ) ) - 0.5 ) * 0.05 * g;
		float band = smoothstep( 0.07, 0.0, abs( fract( vUv.y - t * 0.37 ) - 0.5 ) ) ;
		torn = g * ( band * 0.8 + slip * 0.5 );
		uv.x += ( hash( vec2( floor( vUv.y * 160.0 ), beat ) ) - 0.5 ) * 0.022 * torn;
	}

	// lateral colour: nothing in the middle, about a pixel at the edge
	vec2 ca = c * r2 * ( 0.0026 + 0.004 * uFx.x + 0.012 * uFx.y + 0.012 * torn );
	vec3 col = vec3( scene( uv - ca ).r, scene( uv ).g, scene( uv + ca ).b );
	if ( uFx.y > 0.01 ) {                                          // dazed: the two eyes stop agreeing
		vec2 off = vec2( 0.016 + 0.01 * sin( t * 5.0 ), 0.006 * cos( t * 3.7 ) ) * uFx.y;
		col = mix( col, scene( uv + off ), 0.42 * uFx.y );
	}

	col *= uLook.x;
	col += texture( tBloom, uv ).rgb;                              // halation, already tinted on the way up

	// lens falloff, closing in with fear
	float v = 1.0 / ( 1.0 + r2 * ( 0.42 + 0.9 * uFx.x + 1.2 * uFx.y ) );
	col *= v * v * ( 1.0 - 0.25 * torn * hash( vec2( floor( t * 24.0 ), 1.0 ) ) );
	float shut = uFx.w * uFx.w * ( 3.0 - 2.0 * uFx.w );
	col *= ( 1.0 - shut ) * mix( 1.0, smoothstep( 1.5 - 1.7 * shut, 0.7 - 1.0 * shut, r2 ), step( 0.001, shut ) );

	col = aces( col );

	// print: cold thin shadows, slightly warm highlights, colour held back
	float l = dot( col, vec3( 0.2126, 0.7152, 0.0722 ) );
	col = mix( vec3( l ), col, 0.90 - 0.22 * uFx.x + 0.06 * uMood.x );
	vec3 cold = mix( vec3( 0.87, 0.985, 1.13 ), vec3( 0.90, 1.05, 0.98 ), uMood.x );
	vec3 warm = mix( vec3( 1.035, 1.0, 0.945 ), vec3( 0.985, 1.02, 0.965 ), uMood.x );
	col *= mix( mix( cold, vec3( 1.0 ), smoothstep( 0.0, 0.16, l ) ), warm, smoothstep( 0.18, 0.8, l ) );
	col = mix( col, col * vec3( 1.15, 0.55, 0.45 ), uFx.y * smoothstep( 0.1, 1.0, r2 ) * 0.8 );
	col += vec3( 0.00065, 0.00095, 0.00120 ) * ( 1.0 - shut * 0.7 );    // base fog of the film: black is never empty

	col = clamp( col, 0.0, 1.0 );
	vec3 s = mix( 1.055 * pow( col, vec3( 1.0 / 2.4 ) ) - 0.055, col * 12.92, step( col, vec3( 0.0031308 ) ) );

	// grain lives in the density of the film: strongest in the lower middle, faint in black, gone in white
	vec4 g = texture( tGrain, gl_FragCoord.xy * uGrain.z + uGrain.xy );
	float ls = dot( s, vec3( 0.3, 0.59, 0.11 ) );
	float amt = uGrain.w * ( 0.16 + 1.9 * sqrt( ls ) * ( 1.0 - ls ) * ( 1.0 - ls ) ) * ( 1.0 + 0.6 * uFx.x + torn );
	s += ( ( g.r - 0.5 ) + ( vec3( g.g, 0.5, g.b ) - 0.5 ) * 0.35 ) * amt;
	// triangular dither, one step of an 8 bit screen
	float n = fract( g.a + fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) );
	s += ( ( n < 0.5 ? sqrt( 2.0 * n ) - 1.0 : 1.0 - sqrt( 2.0 - 2.0 * n ) ) ) / 255.0;
	o = vec4( s, 1.0 );
}`;

const raw = (fragmentShader, uniforms, extra = {}) => new THREE.RawShaderMaterial({
  glslVersion: THREE.GLSL3, vertexShader: 'precision highp float;\n' + vert, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...extra });

function grainTexture() {
  // R: luminance grain clumped over about 1.5 px, G/B: a little colour grain, A: white noise for dither. Made in ~10 ms, nothing to download.
  const N = 256, a = new Float32Array(N * N), px = new Uint8Array(N * N * 4);
  let h = 0x9e3779b9; const rnd = () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return (h >>> 0) / 4294967296; };
  for (let ch = 0; ch < 3; ch++) {
    for (let i = 0; i < a.length; i++) a[i] = rnd() + rnd() + rnd() - 1.5;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const at = (dx, dy) => a[((y + dy) & 255) * N + ((x + dx) & 255)];
      const v = ch ? at(0, 0) * 0.5 + (at(1, 0) + at(0, 1) + at(1, 1)) * 0.3 : at(0, 0) * 0.62 + (at(1, 0) + at(-1, 0) + at(0, 1) + at(0, -1)) * 0.24;
      px[(y * N + x) * 4 + ch] = Math.max(0, Math.min(255, 127.5 + v * 118));
    }
  }
  for (let i = 0; i < N * N; i++) px[i * 4 + 3] = rnd() * 256;
  const t = new THREE.DataTexture(px, N, N, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}

export function createPost(renderer, { quality }) {
  const gl = renderer.getContext(), full = quality.post === 'full';
  const canFloat = !!gl.getExtension('EXT_color_buffer_float'); gl.getExtension('EXT_color_buffer_half_float');
  // 32 bit packed float halves the bandwidth on phones and still has far finer steps than the screen in the darks
  const packed = canFloat && !full;
  const fmt = packed ? { format: THREE.RGBFormat, type: THREE.UnsignedInt101111Type } : { format: THREE.RGBAFormat, type: THREE.HalfFloatType };
  const want = full ? 4 : quality.tier === 'medium' ? 2 : 0;
  const counts = gl.getInternalformatParameter(gl.RENDERBUFFER, packed ? gl.R11F_G11F_B10F : gl.RGBA16F, gl.SAMPLES) ?? [];
  const samples = want ? ([...counts].filter(n => n <= 4).sort((a, b) => a - b).find(n => n >= want) ?? 0) : 0;
  const base = { ...fmt, depthBuffer: false, stencilBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
  const sceneRT = new THREE.WebGLRenderTarget(4, 4, { ...base, depthBuffer: true, samples });
  sceneRT.texture.name = 'frame'; sceneRT.scissorTest = true;
  const levels = full ? 5 : 3, firstDiv = full ? 2 : 4;
  const mips = Array.from({ length: levels }, () => new THREE.WebGLRenderTarget(4, 4, base));

  const V2 = THREE.Vector2, V3 = THREE.Vector3, V4 = THREE.Vector4;
  const down0 = raw('#define FIRST\n' + downFrag, { tMap: { value: sceneRT.texture }, uRect: { value: new V4() }, uTexel: { value: new V2() }, uKnee: { value: new V2(1.15, 1) } });
  const down = raw(downFrag, { tMap: { value: null }, uRect: { value: new V4(1, 1, 1, 1) }, uTexel: { value: new V2() }, uKnee: { value: new V2() } });
  const up = raw(upFrag, { tMap: { value: null }, uTexel: { value: new V2() }, uTint: { value: new V3() } }, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true });
  const fin = raw(finalFrag, { tScene: { value: sceneRT.texture }, tBloom: { value: mips[0].texture }, tGrain: { value: grainTexture() }, uRect: { value: new V4() }, uLook: { value: new V4(1, 0.045, 1, 0) },
    uFx: { value: new V4() }, uGrain: { value: new V4(0, 0, 1 / 256, 0.1) }, uMood: { value: new V3() } });
  const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
  const mesh = new THREE.Mesh(tri, fin); mesh.frustumCulled = false;
  const stage = new THREE.Scene(); stage.add(mesh); const cam = new THREE.Camera();
  const draw = (mat, target) => { mesh.material = mat; renderer.setRenderTarget(target); renderer.render(stage, cam); };
  // Wide steps are pulled towards red: light that crossed the film and bounced back off the base.
  const tints = full ? [[0.85, 0.8, 0.78], [0.8, 0.66, 0.58], [0.72, 0.42, 0.3], [0.62, 0.26, 0.15]] : [[0.8, 0.68, 0.6], [0.72, 0.36, 0.24]];
  let W = 4, H = 4, scale = 1;

  const post = {
    sceneRT, samples, packed, fin,
    setSize(w, h) {
      W = w; H = h; sceneRT.setSize(w, h);
      mips.forEach((m, i) => m.setSize(Math.max(2, Math.round(w / (firstDiv << i))), Math.max(2, Math.round(h / (firstDiv << i)))));
      post.setScale(scale); fin.uniforms.uLook.value.z = w / h;
    },
    /** Draw the 3D frame into a corner of the same target. Nothing is reallocated, so a step costs nothing. */
    setScale(s) {
      scale = s; const w = Math.max(2, Math.round(W * s)), h = Math.max(2, Math.round(H * s));
      sceneRT.viewport.set(0, 0, w, h); sceneRT.scissor.set(0, 0, w, h);
      const r = fin.uniforms.uRect.value.set(w / W, h / H, (w - 0.5) / W, (h - 0.5) / H); down0.uniforms.uRect.value.copy(r);
      down0.uniforms.uTexel.value.set((w / mips[0].width) * 0.25 / W * (full ? 1 : 1), (h / mips[0].height) * 0.25 / H);
    },
    render(scene, camera, look, dt) {
      const auto = renderer.autoClear; renderer.autoClear = true;
      renderer.setRenderTarget(sceneRT); renderer.render(scene, camera);
      post.info.calls = renderer.info.render.calls; post.info.triangles = renderer.info.render.triangles;
      const sh = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false; renderer.autoClear = false;
      down0.uniforms.uKnee.value.y = look.exposure;
      draw(down0, mips[0]);
      for (let i = 1; i < levels; i++) { down.uniforms.tMap.value = mips[i - 1].texture; down.uniforms.uTexel.value.set(1 / mips[i - 1].width, 1 / mips[i - 1].height); draw(down, mips[i]); }
      for (let i = levels - 1; i > 0; i--) { up.uniforms.tMap.value = mips[i].texture; up.uniforms.uTexel.value.set(1 / mips[i].width, 1 / mips[i].height); up.uniforms.uTint.value.fromArray(tints[i - 1]).multiplyScalar(1); draw(up, mips[i - 1]); }
      const u = fin.uniforms; u.uLook.value.x = look.exposure; u.uLook.value.y = look.toe; u.uLook.value.w = look.time;
      draw(fin, null);
      renderer.autoClear = auto; renderer.shadowMap.autoUpdate = sh;
    },
    info: { calls: 0, triangles: 0 },
  };
  return post;
}

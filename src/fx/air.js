// Small things in the air and off the ceiling: dust in the beam, drips from leaks. Two draw calls, animated on the GPU.
import * as THREE from 'three';
import { rooms } from '../layout.js';
import { rng } from '../core/rng.js';
import { beam, beamGLSL } from './torch.js';

export function createDust(scene, { quality }) {
  const n = quality.dust, r = rng('dust'), g = new THREE.BufferGeometry(), p = new Float32Array(n * 3), s = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { p.set([r(), r(), r()], i * 3); s.set([r(), r(), r(), Math.pow(r(), 3)], i * 4); }
  g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('aS', new THREE.BufferAttribute(s, 4));
  const uni = { ...beam, uPx: { value: 500 } };
  const m = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: uni, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    vertexShader: beamGLSL + /* glsl */`
attribute vec4 aS; uniform float uPx; varying vec3 vC; varying float vSoft;
void main() {
	vec3 box = vec3( 4.0, 2.7, 4.0 ), t = vec3( uTime );
	vec3 w = position * box + vec3( sin( t.x * 0.11 + aS.x * 40.0 ) * 0.35 + uTime * 0.018, - uTime * ( 0.012 + 0.03 * aS.w ) + sin( t.y * 0.23 + aS.y * 40.0 ) * 0.12, cos( t.z * 0.09 + aS.z * 40.0 ) * 0.35 );
	w = mod( w - cameraPosition + box * 0.5, box ) - box * 0.5 + cameraPosition;       // endless box of air around the head
	vec4 mv = viewMatrix * vec4( w, 1.0 ); float d = max( - mv.z, 0.01 );
	gl_Position = projectionMatrix * mv;
	float size = ( 0.0011 + 0.0022 * aS.w ), coc = 0.0032 * abs( 1.0 / d - 1.0 / 2.6 );  // near specks swim out of focus
	float px = uPx * ( size / d + coc ), show = max( px, 1.6 );
	gl_PointSize = min( show, 26.0 ); vSoft = clamp( px / 12.0, 0.0, 1.0 );
	float spark = 0.55 + 0.45 * sin( uTime * ( 0.6 + 2.0 * aS.x ) + aS.y * 30.0 );
	vec3 light = min( torchAt( w ), vec3( 40.0 ) ) * 0.11 + uAmbient;
	float keep = pow( uPx * size / d / show, 2.0 );
	vC = light * spark * clamp( keep * 9.0, 0.0, 1.0 ) * smoothstep( 0.22, 0.6, d ) * smoothstep( 2.6, 1.6, d ) * smoothstep( 0.0, 0.1, w.y );
	vC *= min( 1.0, 0.16 / max( vC.r, 0.0001 ) );                                        // specks, not sparks
	if ( max( vC.r, vC.g ) < 0.0015 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
}`,
    fragmentShader: /* glsl */`
varying vec3 vC; varying float vSoft;
void main() { float r = length( gl_PointCoord - 0.5 ) * 2.0; float a = mix( exp( - r * r * 3.5 ), smoothstep( 1.0, 0.8, r ) * ( 0.75 + 0.35 * r ), vSoft ); if ( r > 1.0 ) discard; gl_FragColor = vec4( vC * a, 1.0 ); }` }));
  m.frustumCulled = false; m.renderOrder = 51; m.name = 'dust'; m.uni = uni; scene.add(m); return m;
}

/** Leaks: [x, z] spots with their own rhythm. Uses level.leaks ([{x,z,h?}] or Vector3s) when the building offers them. */
export function createDrips(ctx, { quality }) {
  const r = rng('drips'), given = ctx.level?.leaks;
  const spots = (given?.length ? given.map(l => [l.x, l.z, l.h]) : [[13.4, 9.1], [19.2, 10.2], [30.6, 8.9], [9.1, 13.8], [10.2, 17.2], [34.0, 14.2], [12.2, 21.0], [25.1, 22.1], [31.2, 20.8], [24.4, 25.1], [3.2, 9.6], [6.1, 16.2], [2.2, 23.6], [40.2, 9.0], [18.4, 5.4], [28.2, 16.6], [14.8, 1.4]])
    .slice(0, quality.tier === 'low' ? 10 : 24).map(([x, z, h]) => ({ x, z, h: h ?? (Object.values(rooms).find(o => x >= o.rect[0] && x < o.rect[2] && z >= o.rect[1] && z < o.rect[3])?.h ?? 3.1) - 0.04, period: r.range(1.7, 7.5), phase: r() * 20, last: 0 }));
  const g = new THREE.InstancedBufferGeometry(), A = new Float32Array(spots.length * 4), B = new Float32Array(spots.length * 2);
  spots.forEach((s, i) => { A.set([s.x, s.z, s.h, s.period], i * 4); B.set([s.phase, r()], i * 2); });
  // quad 0 the falling drop, quad 1 the ring it leaves
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0, -1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1]), 3)); g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  g.setAttribute('aA', new THREE.InstancedBufferAttribute(A, 4)); g.setAttribute('aB', new THREE.InstancedBufferAttribute(B, 2)); g.instanceCount = spots.length;
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: beam, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false,
    vertexShader: beamGLSL + /* glsl */`
attribute vec4 aA; attribute vec2 aB; varying vec2 vQ; varying vec3 vC; varying float vK;
void main() {
	float t = mod( uTime + aB.x, aA.w ), fall = sqrt( 2.0 * aA.z / 9.8 ); vQ = position.xy; vK = position.z; vec3 w;
	if ( position.z < 0.5 ) {
		float y = aA.z - 4.9 * t * t, v = 9.8 * t; vec3 f = vec3( aA.x, y, aA.y ), side = normalize( cross( vec3( 0.0, 1.0, 0.0 ), cameraPosition - f ) );
		w = f + side * position.x * 0.0022 + vec3( 0.0, position.y * ( 0.003 + v * 0.011 ), 0.0 ); vC = ( torchAt( f ) * 0.10 + uAmbient * 6.0 ) * step( t, fall );
	} else {
		float a = ( t - fall ) / 0.42, on = step( 0.0, a ) * step( a, 1.0 ); float rad = 0.015 + 0.13 * sqrt( max( a, 0.0 ) ); w = vec3( aA.x + position.x * rad, 0.012, aA.y + position.y * rad ); vC = ( torchAt( w ) * 0.035 + uAmbient * 3.0 ) * on * ( 1.0 - a ) * ( 1.0 - a );
	}
	gl_Position = projectionMatrix * viewMatrix * vec4( w, 1.0 );
	if ( max( vC.r, vC.g ) < 0.0005 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
}`,
    fragmentShader: 'varying vec2 vQ; varying vec3 vC; varying float vK; void main() { float r = length( vQ ); float a = vK < 0.5 ? ( 1.0 - vQ.x * vQ.x ) * ( 1.0 - vQ.y * vQ.y ) : smoothstep( 0.74, 0.88, r ) * smoothstep( 1.0, 0.92, r ); gl_FragColor = vec4( vC * a, 1.0 ); }' }));
  m.frustumCulled = false; m.renderOrder = 6; m.name = 'drips'; ctx.scene.add(m);
  return { mesh: m, spots };
}

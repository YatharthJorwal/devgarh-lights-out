// Extra lighting that every lit material understands, added once to three's shader chunks before anything compiles.
// Three things plain three.js lights cannot do cheaply:
//   1. lamps that stay in their own room and spill correctly through one open doorway (no light through walls, no extra shadow maps)
//   2. windows: soft sky glow, a hard moonbeam in the shape of the panes, lightning, and their reflection in wet floors
//   3. the torch's bounce, and floor mist that glows inside the beam
// The numbers live in shared Float32Arrays. three passes typed arrays by reference, so one write reaches every material.
import * as THREE from 'three';

export const LAMPS = 4, WINS = 4, LV = 5, WV = 7;
export const lamps = new Float32Array(LAMPS * LV * 4);    // [pos, radius] [rgb, down-bias] [room box] [next room box] [doorway]
export const wins = new Float32Array(WINS * WV * 4);      // [centre, halfW] [nx, nz, halfH, sky] [box] [next box] [doorway] [moon dir, gain] [flash dir, gain]
export const bounce = new Float32Array(3 * 4);            // [pos, softness²] [rgb, -] [normal, -]
export const air = new Float32Array(5 * 4);               // [sky rgb, time] [moon rgb, lamps on] [flash rgb, share of soft light] [ambient rgb, windows on] [mist rgb gain, -]

const pars = /* glsl */`
#if defined( STANDARD ) || defined( LAMBERT ) || defined( PHONG ) || defined( TOON )
#define LX_ON
uniform vec4 lxLamp[ ${LAMPS * LV} ];
uniform vec4 lxWin[ ${WINS * WV} ];
uniform vec4 lxBounce[ 3 ];
uniform vec4 lxAir[ 5 ];

float lxIn( const in vec4 b, const in vec2 p ) {
	vec2 d = min( p - b.xy, b.zw - p );
	return smoothstep( 0.0, 0.1, min( d.x, d.y ) );
}
// 1 inside room a; in room b only what the doorway g lets through along d (towards the light)
float lxRoom( const in vec4 a, const in vec4 b, const in vec4 g, const in vec3 p, const in vec3 d ) {
	float m = lxIn( a, p.xz );
	if ( m > 0.99 || g.z == 0.0 ) return m;
	float k = lxIn( b, p.xz );
	if ( k <= 0.0 ) return m;
	bool alongX = g.z > 0.0;
	float den = alongX ? d.z : d.x;
	float t = ( g.x - ( alongX ? p.z : p.x ) ) / ( abs( den ) < 1e-4 ? 1e-4 : den );
	if ( t < 0.0 ) return m;
	vec3 h = p + d * t;
	float e = 0.02 + 0.03 * t * length( d );
	return max( m, k * smoothstep( - e, e, abs( g.z ) - abs( ( alongX ? h.x : h.z ) - g.y ) ) * smoothstep( - e, e, g.w - h.y ) );
}
// how much of a window is seen from p along unit direction d; blur grows with distance
float lxPane( const in vec4 w0, const in vec4 w1, const in vec3 p, const in vec3 d, const in float blur, out vec2 q ) {
	vec3 n = vec3( w1.x, 0.0, w1.y );
	float k = - dot( d, n );
	q = vec2( 0.0 );
	if ( k < 0.03 ) return 0.0;
	float t = dot( p - w0.xyz, n ) / k;
	vec3 h = p + d * t - w0.xyz;
	q = vec2( dot( h, vec3( n.z, 0.0, - n.x ) ), h.y );
	float e = 0.012 + blur * max( t, 0.0 ), H = w1.z, W = w0.w - 0.09;
	vec2 m = smoothstep( vec2( - e ), vec2( e ), vec2( W, H - 0.09 ) - abs( q ) );
	// the joinery of level/trim.js: two sashes of three panes under a transom with four lights, or a plain pair when small
	bool tall = H > 0.55, high = tall && q.y > 0.4 * H;
	float thick = min( high ? 1.0 : abs( q.x ) - 0.062, tall ? abs( q.y - 0.4 * H ) - 0.062 : 1.0 );
	float thin = high ? abs( fract( q.x / W * 2.0 + 0.5 ) - 0.5 ) * W * 0.5 : tall ? abs( fract( ( q.y / H * 0.5 + 0.5 ) * 4.286 + 0.5 ) - 0.5 ) * H * 0.4667 : 1.0;
	return m.x * m.y * smoothstep( - e, e, thick ) * ( 1.0 - clamp( 0.016 / e, 0.0, 1.0 ) * smoothstep( e, 0.0, thin - 0.008 ) );
}
// water running down the glass bends the moonlight: soft wandering lines, and now and then a drop that runs
float lxWater( const in vec2 q, const in float time ) {
	float x = q.x * 6.5 + sin( q.y * 3.1 + time * 0.35 ) * 0.45 + sin( q.y * 8.7 - time * 0.6 + q.x * 5.0 ) * 0.16;
	float c = floor( x ), h = fract( sin( c * 91.7 + 1.3 ) * 437.5 ), u = fract( x ) - 0.3 - 0.4 * h;
	float run = fract( q.y * ( 0.25 + 0.2 * h ) + time * ( 0.10 + 0.34 * h * h ) + h * 7.0 );
	float film = 0.86 + 0.16 * sin( x * 5.1 + sin( q.y * 2.3 + time * 0.4 ) * 1.7 );
	return film + step( 0.4, h ) * ( 0.75 * exp( - u * u * 90.0 ) - 0.42 * exp( - u * u * 22.0 ) ) * smoothstep( 0.0, 0.6, run ) * smoothstep( 1.0, 0.93, run );
}
#endif
`;

const body = /* glsl */`
#if defined( LX_ON ) && defined( RE_Direct )
	vec3 lxBeam = vec3( 0.0 );
	#if NUM_SPOT_LIGHTS > 0
		lxBeam = directLight.color;
	#endif
	mat3 lxView = mat3( viewMatrix );
	vec3 lxP = cameraPosition + geometryPosition * lxView;
	vec3 lxN = geometryNormal * lxView;

	if ( lxAir[ 1 ].w > 0.0 ) {
		for ( int i = 0; i < ${LAMPS}; i ++ ) {
			int o = i * ${LV};
			vec4 a = lxLamp[ o ], c = lxLamp[ o + 1 ];
			vec3 v = a.xyz - lxP;
			float d2 = dot( v, v ), r2 = a.w * a.w;
			if ( c.g > 0.0 && d2 < r2 ) {
				float m = lxRoom( lxLamp[ o + 2 ], lxLamp[ o + 3 ], lxLamp[ o + 4 ], lxP, v );
				if ( m > 0.0 ) {
					vec3 l = v * inversesqrt( d2 );
					float f = 1.0 - ( d2 * d2 ) / ( r2 * r2 );
					directLight.color = c.rgb * ( m * f * f / ( d2 + 0.12 ) * mix( 1.0, smoothstep( - 0.35, 0.45, l.y ), c.w ) );
					directLight.direction = lxView * l;
					directLight.visible = true;
					RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
				}
			}
		}
	}

	// open ground under a black sky gets less than a pale room does
	float lxOut = step( lxP.x, -0.3 ) + step( 44.3, lxP.x ) + step( lxP.z, -0.3 ) + step( 31.3, lxP.z ) > 0.0 ? 0.22 : 1.0;
	#if defined( RE_IndirectDiffuse )
		irradiance += lxAir[ 3 ].rgb * ( lxOut * ( 0.72 + 0.28 * lxN.y ) );
		if ( lxBounce[ 1 ].g > 0.0 ) {
			vec3 v = lxBounce[ 0 ].xyz - lxP;
			float d2 = dot( v, v ) + 1e-4;
			vec3 l = v * inversesqrt( d2 );
			float wrap = saturate( dot( lxN, l ) * 0.75 + 0.25 );
			irradiance += lxBounce[ 1 ].rgb * ( wrap * ( 0.3 + 0.7 * saturate( - dot( l, lxBounce[ 2 ].xyz ) ) ) / ( d2 + lxBounce[ 0 ].w ) );
		}
		if ( lxAir[ 3 ].w > 0.0 ) {
			vec2 q;
			#if defined( RE_IndirectSpecular ) && defined( STANDARD )
				vec3 lxR = reflect( - ( geometryViewDir * lxView ), lxN );
				float lxBlur = 0.015 + material.roughness * material.roughness * 0.9;
			#endif
			for ( int i = 0; i < ${WINS}; i ++ ) {
				int o = i * ${WV};
				vec4 w0 = lxWin[ o ], w1 = lxWin[ o + 1 ], bm = lxWin[ o + 5 ], fl = lxWin[ o + 6 ];
				vec4 ba = lxWin[ o + 2 ], bb = lxWin[ o + 3 ], gate = lxWin[ o + 4 ];
				if ( w1.w <= 0.0 ) continue;
				vec3 v = w0.xyz - lxP;
				float room = lxRoom( ba, bb, gate, lxP, v );
				vec3 sky = lxAir[ 0 ].rgb * w1.w + lxAir[ 2 ].rgb * ( fl.w * lxAir[ 2 ].w );
				if ( room > 0.0 ) {
					float d2 = dot( v, v );
					vec3 l = v * inversesqrt( d2 + 1e-4 );
					float area = 4.0 * w0.w * w1.z;
					float facing = saturate( - ( l.x * w1.x + l.z * w1.y ) );
					irradiance += sky * ( room * area * facing * saturate( dot( lxN, l ) * 0.8 + 0.2 ) / ( d2 + area * 0.4 ) );
					#if defined( RE_IndirectSpecular ) && defined( STANDARD )
						if ( material.roughness < 0.75 ) radiance += sky * ( room * lxPane( w0, w1, lxP, lxR, lxBlur, q ) / ( 1.0 + lxBlur * 6.0 ) );
					#endif
				}
				float nl = dot( lxN, bm.xyz );
				if ( nl > 0.0 && bm.w > 0.0 ) {
					float p = lxPane( w0, w1, lxP, bm.xyz, 0.013, q );
					if ( p > 0.0 ) irradiance += lxAir[ 1 ].rgb * ( bm.w * nl * p * lxWater( q, lxAir[ 0 ].w ) * lxRoom( ba, bb, gate, lxP, bm.xyz ) );
				}
				nl = dot( lxN, fl.xyz );
				if ( fl.w > 0.0 && nl > 0.0 ) {
					float p = lxPane( w0, w1, lxP, fl.xyz, 0.006, q );
					if ( p > 0.0 ) irradiance += lxAir[ 2 ].rgb * ( fl.w * nl * p * lxWater( q, lxAir[ 0 ].w ) * lxRoom( ba, bb, gate, lxP, fl.xyz ) );
				}
			}
		}
	#endif
#endif
`;

let done = false;
export function installLightModel() {
  if (done) return; done = true;
  const C = THREE.ShaderChunk;
  // A torch reflector is some centimetres wide, so within arm's reach its light levels off instead of burning out.
  C.lights_pars_begin = C.lights_pars_begin.replace('pow( lightDistance, decayExponent )', '( pow( lightDistance, decayExponent ) + 1.4 )') + pars;
  // our code goes after the spot loop, inside the same chunk, where three has just worked out the torch at this pixel
  C.lights_fragment_begin += body;
  C.lights_fragment_maps += `
#if defined( LX_ON ) && defined( RE_Direct ) && defined( USE_ENVMAP ) && defined( STANDARD ) && defined( RE_IndirectSpecular )
	iblIrradiance *= lxOut; radiance *= mix( 0.4, 1.0, lxOut );
#endif
`;
  for (const id of ['physical', 'standard', 'lambert', 'phong', 'toon']) {
    const u = THREE.ShaderLib[id]?.uniforms; if (!u) continue;
    u.lxLamp = { value: lamps }; u.lxWin = { value: wins }; u.lxBounce = { value: bounce }; u.lxAir = { value: air };
  }
  // Fog: a thin even haze plus mist lying on the floor (scale height 0.2 m), integrated along the view ray.
  C.fog_pars_vertex = `
#ifdef USE_FOG
	varying float vFogDepth;
	varying vec3 vFogW;
#endif`;
  C.fog_vertex = `
#ifdef USE_FOG
	vFogDepth = length( mvPosition.xyz );
	vFogW = mvPosition.xyz * mat3( viewMatrix );
#endif`;
  C.fog_pars_fragment = `
#ifdef USE_FOG
	uniform vec3 fogColor;
	varying float vFogDepth;
	varying vec3 vFogW;
	#ifdef FOG_EXP2
		uniform float fogDensity;
	#else
		uniform float fogNear;
		uniform float fogFar;
	#endif
#endif`;
  C.fog_fragment = `
#ifdef USE_FOG
	#ifdef FOG_EXP2
		float lxAt = cameraPosition.y + vFogW.y, lxDy = cameraPosition.y - lxAt;
		lxDy = abs( lxDy ) < 0.02 ? 0.02 : lxDy;
		float lxLow = 0.2 * abs( ( exp( - max( lxAt, 0.0 ) * 5.0 ) - exp( - cameraPosition.y * 5.0 ) ) / lxDy );
		vec2 lxXZ = cameraPosition.xz + vFogW.xz;
		float lxDrift = 0.0;
		#ifdef LX_ON
			lxDrift = lxAir[ 0 ].w * 0.11;
		#endif
		lxLow *= 1.0 + 0.55 * sin( lxXZ.x * 0.9 + lxDrift * 2.0 + sin( lxXZ.y * 1.3 - lxDrift ) ) * sin( lxXZ.y * 0.7 - lxDrift * 1.4 );
		float fogFactor = 1.0 - exp( - vFogDepth * fogDensity * ( 1.0 + 26.0 * lxLow ) );
	#else
		float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
	#endif
	vec3 lxFog = fogColor;
	#if defined( LX_ON ) && defined( RE_Direct )
		lxFog += lxBeam * lxAir[ 4 ].rgb;
	#endif
	gl_FragColor.rgb = mix( gl_FragColor.rgb, lxFog, fogFactor );
#endif`;
}

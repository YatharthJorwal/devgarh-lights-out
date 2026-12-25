// MATERIALS. Every surface in the building.
//
//   const M = await createMaterials({ renderer, quality });
//   M.get('plaster_dado')                          cached MeshStandardMaterial, UVs in metres
//   M.get('metal_paint', { vertexColors: true })   any MeshStandardMaterial property can be overridden
//   M.decal('stain_leak')                          .userData.size = [w, h] in metres (natural size of the quad)
//   M.sign('ward', 'Ward A')                       .userData.size = [w, h] in metres
//
// Extra override keys that are not three.js properties (all optional):
//   dado: 1.35    plaster only: one wall mesh, institutional green below that height, dark line, this paint above
//   peel: 0.1     plaster only: more (+) or less (-) paint gone. Useful range -0.15 to 0.2
//   damp: 0..1.5  how much monsoon damp climbs this surface (architecture only)
//   wet:  0..1    floors only: share of the floor that is wet and shiny
//   grime: 0..1.5 strength of the large-scale dirt that hides texture tiling
//   repeat: m     size in metres of one texture tile
//
// How it works. Walls and ceilings are layered in the shader: scanned bare plaster and brick below, a chalk undercoat,
// then oil paint. A distance field taken from a scanned peeling wall decides where paint is left, and slow world-space
// noise moves the threshold, so paint fails where damp rises and no two metres look the same. Everything else is one
// colour map plus one packed map (normal XY + roughness). Vertex-colour AO also attracts dirt into the corners.
import * as THREE from 'three';
import { loadTexture } from './core/assets.js';
import { rng } from './core/rng.js';

const T = 'assets/tex/';
const lin = h => new THREE.Color(h);

// size = metres per texture tile, ns = normal strength, r = [scale, offset] on packed roughness, metal, grime, damp, wet
const WALLS = {
  plaster_white: { paint: 0xb7b3a6, under: 0xa2a69b, peel: [.375, .13, .15, .20], gloss: [.80, .62], damp: 1,   grime: 1 },
  plaster_green: { paint: 0x8a978a, under: 0xaaa798, peel: [.375, .14, .14, .20], gloss: [.66, .44], damp: 1,   grime: 1 },
  plaster_dado:  { paint: 0x5e6b63, under: 0x8f9488, peel: [.375, .12, .08, .20], gloss: [.58, .34], damp: 1,   grime: 1 },
  ceiling:       { paint: 0xaaa59a, under: 0x98948a, peel: [.40, 0, 0, .24],      gloss: [.92, .85], damp: 1,   grime: 1, ceil: true },
};
const SURF = {
  brick:          { c: 'brick_c',          n: 'brick_n',        size: 1.2,  world: 1, ns: 1.1, r: [1, 0],     metal: 0,   grime: 1,   damp: .8 },
  concrete:       { c: 'concrete_c',       n: 'concrete_n',     size: 2.2,  world: 1, ns: .9,  r: [1, 0],     metal: 0,   grime: 1,   damp: .8, wet: .55 },
  tile_floor:     { c: 'tile_floor_c',     n: 'tile_floor_n',   size: 2.0,  world: 1, ns: 1,   r: [.95, 0],   metal: 0,   grime: 1,   wet: .5, cells: 8 },
  tile_checker:   { c: 'tile_checker_c',   n: 'tile_checker_n', size: 2.0,  world: 1, ns: 1,   r: [.95, 0],   metal: 0,   grime: 1,   wet: .5, cells: 10, parity: 1 },
  tile_wall:      { c: 'tile_wall_c',      n: 'tile_wall_n',    size: 1.8,  world: 1, ns: 1,   r: [.95, -.05], metal: 0,  grime: 1,   damp: .7, cells: 12 },
  wood_floor:     { c: 'wood_floor_c',     n: 'wood_floor_n',   size: 2.0,  world: 1, ns: 1,   r: [1, 0],     metal: 0,   grime: 1,   wet: .25 },
  mud:            { c: 'mud_c',            n: 'mud_n',          size: 1.2,  world: 1, ns: 1.2, r: [1, 0],     metal: 0,   grime: .7 },
  wood_door:      { c: 'wood_door_c',      n: 'wood_door_n',    size: 1.1,  ns: 1,   r: [1, 0],     metal: 0,   grime: .8 },
  wood_dark:      { c: 'wood_dark_c',      n: 'wood_dark_n',    size: .9,   ns: 1,   r: [1, 0],     metal: 0,   grime: .8 },
  metal_paint:    { c: 'metal_paint_c',    n: 'metal_paint_n',  size: .9,   ns: 1,   r: [1, 0],     metal: 0,   grime: .8 },
  metal_rust:     { c: 'metal_rust_c',     n: 'metal_rust_n',   size: .7,   ns: 1.2, r: [1, 0],     metal: .25, grime: .7 },
  metal_steel:    { c: 'metal_steel_c',    n: 'metal_steel_n',  size: .6,   ns: 1,   r: [1, 0],     metal: 1,   grime: .7, rusty: 1 },
  metal_brass:    { c: 'metal_brass_c',    n: 'metal_brass_n',  size: .4,   ns: 1,   r: [1, 0],     metal: .95, grime: .6 },
  fabric_sheet:   { c: 'fabric_sheet_c',   n: 'fabric_n',       size: 1.3,  nsize: .8, ns: 1, r: [.1, .85], metal: 0, grime: .7 },
  fabric_stained: { c: 'fabric_stained_c', n: 'fabric_n',       size: 1.1,  nsize: .8, ns: 1, r: [.1, .85], metal: 0, grime: .7 },
  fabric_dark:    { tint: 0x34332f,        n: 'fabric_n',       size: .8,   ns: 1,   r: [.1, .86],  metal: 0,   grime: .8, weave: .9 },
  leather:        { c: 'leather_c',        n: 'leather_n',      size: .6,   ns: 1,   r: [1, 0],     metal: 0,   grime: .8 },
  rubber:         { tint: 0x24231f,        n: 'micro_n',        size: .5,   ns: 1,   r: [.35, .60], metal: 0,   grime: 1, dusty: .45 },
  plastic_black:  { tint: 0x242321,        n: 'micro_n',        size: .5,   ns: .7,  r: [.7, .30],  metal: 0,   grime: .7, dusty: .35 },
  paper:          { c: 'paper_c',          n: 'paper_n',        size: .5,   ns: 1,   r: [1, .05],   metal: 0,   grime: .4 },
  enamel_white:   { c: 'enamel_c',         n: 'enamel_n',       size: .6,   ns: 1,   r: [1, 0],     metal: 0,   grime: .8 },
  glass:          { tint: 0x8fa39c, glass: .16 },
  glass_dirty:    { c: 'glass_dirty_c', size: 1.1, glass: 1, grime: 0 },
};
export const materialNames = ['plaster_green', 'plaster_white', 'plaster_dado', 'ceiling', 'brick', 'concrete', 'tile_floor', 'tile_checker', 'tile_wall', 'wood_floor', 'wood_door', 'wood_dark', 'metal_paint', 'metal_rust', 'metal_steel', 'metal_brass', 'fabric_sheet', 'fabric_stained', 'fabric_dark', 'leather', 'rubber', 'paper', 'glass', 'glass_dirty', 'plastic_black', 'enamel_white', 'mud'];

// name: [natural width m, height m, roughness, extra]
const DECALS = {
  blood_dry: [.9, .9, .52], blood_drag: [2.4, .8, .55], handprint: [.24, .27, .55], stain_damp: [1.8, 1.8, .7], stain_leak: [.8, 1.6, .7], mould: [1.6, 1.6, .95],
  cracks: [1.6, 1.6, .95], peel: [1.1, 1.1, .92], puddle: [1.7, 1.3, .04], leaves: [1.3, 1.3, .8], scratches: [1.0, .8, .9], grime_edge: [2.0, .7, .95],
  poster_tb: [.50, .72, .8], poster_rules: [.42, .60, .8], calendar_1962: [.36, .54, .78], child_drawings: [.95, .62, .85],
};

const VERT_PARS = `
varying vec3 vDgP;
#include <uv_pars_vertex>`;
const VERT = `
#include <project_vertex>
{ vec4 dgp = vec4( transformed, 1.0 );
#ifdef USE_SKINNING
  dgp.xyz = position;      // dirt must not swim over a moving body
#endif
#ifdef DG_WORLD
  #ifdef USE_BATCHING
  dgp = batchingMatrix * dgp;
  #endif
  #ifdef USE_INSTANCING
  dgp = instanceMatrix * dgp;
  #endif
  dgp = modelMatrix * dgp;
#elif defined( USE_INSTANCING )
  dgp.xyz += instanceMatrix[3].xyz * .37;   // props: dirt sticks to the object, and differs per instance
#endif
vDgP = dgp.xyz; }`;

const FRAG_PARS = `
varying vec3 vDgP;
uniform sampler2D dgNoise;
uniform vec4 dgK;       // grime, damp, wet, rust-to-dielectric
uniform vec2 dgR;       // roughness scale, offset
#ifdef DG_WALL
uniform sampler2D dgMask;
uniform vec3 dgPaint, dgUnder, dgPaint2, dgUnder2;
uniform vec4 dgPeel, dgPeel2;    // base, rising damp, leaks, patchiness
uniform vec4 dgGloss;            // worn/fresh roughness, twice
uniform float dgDado;
#endif
float dgSat( float x ) { return clamp( x, 0., 1. ); }
vec2 dgHash( vec2 p ) { vec3 q = fract( p.xyx * vec3( .1031, .1030, .0973 ) ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.xx + q.yz ) * q.zy ); }
float dgEdge( float a, float b, float x ) { float t = dgSat( ( x - a ) / ( b - a ) ); return 6. * t * ( 1. - t ) / ( b - a ); }   // slope of smoothstep
vec3 dgBump( vec3 pos, vec3 N, float f, float dh, float fd ) {      // bevel at paint edges: height slope times the gradient of the distance field
  vec3 sx = dFdx( pos ), sy = dFdy( pos ), r1 = cross( sy, N ), r2 = cross( N, sx );
  float det = dot( sx, r1 ) * fd; vec3 g = sign( det ) * ( dFdx( f ) * r1 + dFdy( f ) * r2 ) * dh / max( abs( det ), 1e-9 );
  float l = length( g ); return normalize( N - g * min( 1., 1.3 / max( l, 1e-4 ) ) );
}
vec4 dgNR; float dgRough, dgMetal, dgFlat, dgH, dgF;
#include <uv_pars_fragment>`;

// Shared start: slow noise a (7.7 m) and b (1.9 m), planar world coordinates.
const MACRO = `
  vec3 dgA = abs( cross( dFdx( vDgP ), dFdy( vDgP ) ) );
  bool dgFlatUp = dgA.y > max( dgA.x, dgA.z );
  vec2 dgW = dgFlatUp ? vDgP.xz : vec2( dgA.x > dgA.z ? vDgP.z : vDgP.x, vDgP.y );
  float dgSide = dgFlatUp ? 0. : floor( ( dgA.x > dgA.z ? vDgP.x + 50. : vDgP.z ) * 2. );
  dgW.x += dgSide * 3.7;
  vec3 na = texture2D( dgNoise, dgW * DG_NS ).rgb, nb = texture2D( dgNoise, dgW * DG_NS * 4.1 + .37 ).rgb;
  float dgAO = 1.;
  #ifdef USE_COLOR
  dgAO = vColor.g;
  #endif
  float dgCorner = smoothstep( .95, .45, dgAO );
`;

const WALL_MAP = `
${MACRO}
  float h = vDgP.y;
  #ifdef DG_CEIL
    // water that came through the roof: ringed blotches
    float ring = na.r * .72 + nb.g * .28, dampF = smoothstep( .60, .70, ring ) * dgK.y, tide = exp( -pow( ( ring - .615 ) / .016, 2. ) ) * dgK.y, drip = 0.;
    float mouldF = smoothstep( .70, .92, ring + dgCorner * .25 ) * dgK.y;
  #else
    float wob = ( nb.g - .5 ) * .30, line = .10 + 1.35 * na.r * na.r + dgCorner * .15;
    float dampF = ( 1. - smoothstep( -.12, .10, h - line + wob ) ) * dgK.y;
    float tide = exp( -pow( ( h - line + wob - .07 ) / .035, 2. ) ) * dgK.y * smoothstep( .1, .5, line );
    float drip = smoothstep( .66, .90, na.b * .62 + nb.b * .38 ) * smoothstep( .9, 2.9, h + nb.r * .8 ) * dgK.y;
    float mouldF = ( dampF * smoothstep( .35, .85, nb.g ) + smoothstep( 2.3, 3.4, h ) * smoothstep( .55, .95, nb.r * .6 + na.g * .4 + dgCorner * .3 ) );
  #endif
  vec2 uvw = vMapUv + fract( vec2( dgSide * .37, dgSide * .61 ) );
  #ifdef DG_TWOTAP
    float kk = na.r * 5., ki = floor( kk ), kw = smoothstep( .35, .65, fract( kk ) + ( nb.g - .5 ) * .3 );
    vec2 o1 = fract( sin( vec2( 3.1, 7.7 ) * ki ) * 9.13 ), o2 = fract( sin( vec2( 3.1, 7.7 ) * ( ki + 1. ) ) * 9.13 ), gx = dFdx( vMapUv ), gy = dFdy( vMapUv );
    float fs = mix( textureGrad( dgMask, uvw + o1, gx * 5., gy * 5. ).r, textureGrad( dgMask, uvw + o2, gx * 5., gy * 5. ).r, kw );
    #define DG_TAP( s ) mix( textureGrad( s, uvw + o1, gx, gy ), textureGrad( s, uvw + o2, gx, gy ), kw )
  #else
    float fs = texture2D( dgMask, uvw, 2.4 ).r;
    #define DG_TAP( s ) texture2D( s, uvw )
  #endif
  vec3 bare = DG_TAP( map ).rgb; dgNR = DG_TAP( normalMap ); vec3 mk = DG_TAP( dgMask ).rgb;
  vec3 paint = dgPaint, under = dgUnder; vec4 peel = dgPeel; vec2 gloss = dgGloss.xy; float lineF = 0.;
  #ifdef DG_DADO
    float dl = h - dgDado + ( nb.r - .5 ) * .004, low = 1. - smoothstep( -.0015, .0015, dl );   // hand-ruled, so it wanders a little
    paint = mix( paint, dgPaint2, low ); under = mix( under, dgUnder2, low ); peel = mix( peel, dgPeel2, low ); gloss = mix( gloss, dgGloss.zw, low );
    lineF = smoothstep( .0, .002, dl ) * ( 1. - smoothstep( .032, .034, dl ) );
    paint = mix( paint, vec3( .035, .038, .032 ), lineF * .92 );
  #endif
  float th = peel.x + peel.y * dampF + peel.z * drip + peel.w * ( nb.r * .55 + na.r * .45 - .5 ) + .08 * ( na.g - .5 ) + dgCorner * .03;
  float f = mk.r, aa = max( fwidth( f ), .006 ), wear = dgNR.b;
  float cover = smoothstep( th - aa, th + aa, f );                       // any paint at all
  float wU = .012 + .06 * nb.g * nb.g, top = smoothstep( th + wU - aa, th + wU + aa, f );   // the top coat has receded further than the undercoat
  float worn = mix( .30, 1., smoothstep( .10, .75, wear + ( nb.g - .5 ) * .5 ) );
  vec3 oil = mix( mix( under, paint, .35 ), paint, worn ) * ( .84 + .26 * wear );
  vec3 chalk = under * ( .74 + .30 * wear );
  vec3 c = mix( bare * ( 1. - .42 * smoothstep( th - .06, th, f ) ), mix( chalk, oil, top ), cover );
  c = mix( c, under * 1.12, ( smoothstep( th + wU - aa * 2., th + wU, f ) - smoothstep( th + wU, th + wU + aa * 2.5, f ) ) * .35 * cover );  // broken edge catches light
  // dirt
  float soot = dgK.x * ( .10 + .34 * mk.b * na.g + .26 * smoothstep( .45, 1., na.r ) + .42 * dgCorner );
  c *= mix( vec3( 1. ), vec3( .50, .43, .32 ), dgSat( soot ) );
  c = mix( c, c * vec3( .52, .44, .31 ), dgSat( drip * .85 + mk.g * .22 * dgK.x * na.b ) );
  c = mix( c, c * vec3( .47, .45, .38 ), dampF * .72 );
  c = mix( c, c * .6 + vec3( .052, .038, .020 ), tide * .45 );
  float mould = dgSat( mouldF ) * smoothstep( .38, .62, mk.b * .55 + nb.g * .45 );
  c = mix( c, vec3( .018, .020, .014 ) + c * .12, mould * .72 );
  diffuseColor.rgb *= c;
  float gl = mix( gloss.x, gloss.y, worn * wear );
  dgRough = mix( .95, mix( .9, gl, top ), cover ); dgRough = mix( dgRough, dgRough * .52, dampF * .8 ); dgRough = mix( dgRough, .95, mould * .8 );
  dgRough = clamp( dgRough + soot * .18, .16, 1. ); dgMetal = 0.;
  dgF = fs; dgH = .0030 * dgEdge( th - aa, th + aa, f ) + .0014 * dgEdge( th + wU - aa, th + wU + aa, f ); dgFlat = mix( 1.45, .62, cover );
`;

const SURF_MAP = `
${MACRO}
  vec4 tx = vec4( 1. );
  #ifdef DG_CELLS
    // every tile borrows its face from another tile of the scan, so the floor never repeats
    vec2 cell = floor( vMapUv * DG_CELLS ), off = floor( dgHash( cell + 17. ) * DG_CELLS );
    #ifdef DG_PARITY
      off.y += mod( off.x + off.y, 2. );
    #endif
    vec2 flip = sign( dgHash( cell + 71. ) - .5 ); if ( ! dgFlatUp ) flip.y = 1.;      // walls keep their runs pointing down
    vec2 uvc = ( cell + off + .5 + ( fract( vMapUv * DG_CELLS ) - .5 ) * flip ) / DG_CELLS, gx = dFdx( vMapUv ) * flip, gy = dFdy( vMapUv ) * flip;
    tx = textureGrad( map, uvc, gx, gy ); dgNR = textureGrad( normalMap, uvc, gx, gy ); dgNR.xy = .5 + ( dgNR.xy - .5 ) * flip;
  #else
    #ifdef USE_MAP
      tx = texture2D( map, vMapUv );
    #endif
    #ifdef USE_NORMALMAP
      dgNR = texture2D( normalMap, vNormalMapUv );
    #else
      dgNR = vec4( .5, .5, .5, 1. );
    #endif
  #endif
  vec3 c = tx.rgb; dgRough = dgNR.b * dgR.x + dgR.y; dgFlat = 1.; dgF = 0.; dgH = 0.;
  #ifdef DG_WEAVE
    c *= .72 + .56 * dgNR.b;
  #endif
  #ifdef DG_DUSTY
    float dst = dgSat( dgNR.b * 1.1 + ( nb.g - .5 ) * .5 ) * DG_DUSTY; c = mix( c, vec3( .16, .135, .10 ), dst );
  #endif
  float g1 = smoothstep( .40, 1., na.r ), soot = dgK.x * ( .08 + .30 * g1 + .22 * smoothstep( .5, 1., nb.g ) + .5 * dgCorner );
  c *= mix( vec3( 1. ), vec3( .46, .40, .31 ), dgSat( soot ) ); c *= .90 + .2 * na.g;
  dgRough = dgRough + soot * .22;
  #ifdef DG_WORLD
    if ( ! dgFlatUp ) {
      float wob = ( nb.g - .5 ) * .30, line = .08 + 1.1 * na.r * na.r, dampF = ( 1. - smoothstep( -.12, .10, vDgP.y - line + wob ) ) * dgK.y;
      float drip = smoothstep( .66, .90, na.b * .62 + nb.b * .38 ) * smoothstep( .9, 2.9, vDgP.y ) * dgK.y;
      c = mix( c, c * vec3( .48, .45, .36 ), dgSat( dampF * .7 + drip * .7 ) );
      c = mix( c, vec3( .02, .022, .015 ), dampF * smoothstep( .55, .9, nb.g ) * .5 );
      dgRough = mix( dgRough, dgRough * .6, dampF );
    } else {
      float wn = na.r * .55 + nb.r * .27 + na.g * .18;
      float w = wn + ( dgNR.b - .5 ) * -.10 + ( .5 - dot( tx.rgb, vec3( .6 ) ) ) * .06;
      float wt = 1. - dgK.z * .62, wet = smoothstep( wt - .02, wt + .035, w ) * step( .001, dgK.z ), rim = smoothstep( wt - .10, wt, w ) * step( .001, dgK.z );
      c *= mix( 1., .62, rim ); c *= mix( 1., .66, wet );
      dgRough = mix( mix( dgRough, dgRough * .62, rim ), .055 + .05 * nb.g, wet ); dgFlat = mix( 1., .16, wet );
      dgF = wn; float lip = dgEdge( wt - .012, wt + .030, w ) * step( .001, dgK.z ); dgH = .0045 * lip; dgRough = max( dgRough, .20 * dgSat( lip * .04 ) );    // the curved lip of the water catches the torch
    }
  #endif
  dgMetal = metalness;
  #ifdef DG_RUSTY
    float ru = smoothstep( .18, .42, ( tx.r - tx.b ) / ( tx.r + .02 ) ); dgMetal *= 1. - ru; dgMetal *= 1. - .45 * dgSat( soot );
  #endif
  diffuseColor.rgb *= c;
  #ifdef DG_GLASS
    diffuseColor.a *= tx.a;
    dgRough = mix( .10, .85, tx.a );
  #endif
  dgRough = clamp( dgRough, .045, 1. );
`;
const NORMAL = `
#ifdef USE_NORMALMAP_TANGENTSPACE
  vec3 mapN; mapN.xy = ( dgNR.xy * 2. - 1. ) * normalScale * dgFlat; mapN.z = sqrt( max( .04, 1. - dot( mapN.xy, mapN.xy ) ) );
  normal = normalize( tbn * mapN );
#endif
#if defined( DG_WALL ) || defined( DG_WORLD )
  normal = dgBump( - vViewPosition, normal, dgF, dgH, faceDirection );
#endif`;

function patch(m, { defines, uniforms }) {
  Object.assign(m.defines ??= {}, defines);
  const isWall = 'DG_WALL' in defines;
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <uv_pars_vertex>', VERT_PARS).replace('#include <project_vertex>', VERT);
    s.fragmentShader = s.fragmentShader.replace('#include <uv_pars_fragment>', FRAG_PARS)
      .replace('#include <map_fragment>', isWall ? WALL_MAP : SURF_MAP)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = dgRough * roughness;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = dgMetal;')
      .replace('#include <normal_fragment_maps>', NORMAL);
  };
  m.customProgramCacheKey = () => 'dg3' + (isWall ? 'w' : 's');   // defines are part of three's own key
  m.userData.uniforms = uniforms;
  return m;
}

export async function createMaterials({ renderer, quality } = {}) {
  const tier = quality?.tier ?? 'high', aniso = Math.min(renderer?.capabilities?.getMaxAnisotropy?.() ?? 4, tier === 'high' ? 8 : tier === 'medium' ? 4 : 2);
  const shrink = t => {      // low tier: a quarter of the texture memory
    if (tier !== 'low' || !t.image || t.image.width <= 512) return t;
    const c = document.createElement('canvas'); c.width = c.height = 512; c.getContext('2d').drawImage(t.image, 0, 0, 512, 512); t.image = c; t.needsUpdate = true; return t;
  };
  const load = (file, srgb, repeat = true) => loadTexture(T + file, { srgb, repeat, anisotropy: aniso }).then(shrink)
    .catch(e => { console.error('texture', file, e?.message ?? e); const t = new THREE.DataTexture(new Uint8Array([128, 128, 160, 255]), 1, 1); t.needsUpdate = true; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; });

  const files = new Map([['wall_a', ['wall_a.webp', true]], ['wall_n', ['wall_n.jpg', false]], ['wall_m', ['wall_m.jpg', false]], ['noise', ['noise.jpg', false]]]);
  for (const s of Object.values(SURF)) { if (s.c) files.set(s.c, [s.c + '.webp', true]); if (s.n) files.set(s.n, [s.n + '.webp', false]); }
  const tex = {}, dtex = {};
  const decalJobs = Object.keys(DECALS).map(n => load('decal_' + n + '.webp', true, false).then(t => { dtex[n] = t; }));
  await Promise.all([...files].map(([k, [f, s]]) => load(f, s).then(t => { tex[k] = t; })).concat(decalJobs, loadSignFonts()));
  tex.noise.anisotropy = 1; tex.damp = dtex.stain_damp;
  const scaled = new Map();
  const at = (name, size) => { const k = name + '@' + size; if (!scaled.has(k)) { const t = tex[name].clone(); t.repeat.set(1 / size, 1 / size); scaled.set(k, t); } return scaled.get(k); };

  const cache = new Map(), OWN = ['dado', 'peel', 'damp', 'wet', 'grime', 'repeat'];
  function build(name, o) {
    const own = {}, rest = {}; for (const k in o) (OWN.includes(k) ? own : rest)[k] = o[k];
    const w = WALLS[name], s = SURF[name];
    if (!w && !s) { console.warn('unknown material', name); return new THREE.MeshStandardMaterial({ color: 0x77756e, roughness: .9, ...rest }); }
    if (w) {
      const size = own.repeat ?? 1.6, p = own.peel ?? 0, d = WALLS.plaster_dado, defines = { DG_WALL: '', DG_WORLD: '', DG_NS: '.13' };
      if (w.ceil) defines.DG_CEIL = ''; if (own.dado) defines.DG_DADO = ''; if (tier === 'high') defines.DG_TWOTAP = '';
      const m = new THREE.MeshStandardMaterial({ map: at('wall_a', size), normalMap: at('wall_n', size), roughness: 1, metalness: 0, name, ...rest });
      return patch(m, { defines, uniforms: {
        dgNoise: { value: tex.noise }, dgMask: { value: tex.wall_m }, dgPaint: { value: lin(w.paint) }, dgUnder: { value: lin(w.under) }, dgPaint2: { value: lin(d.paint) }, dgUnder2: { value: lin(d.under) },
        dgPeel: { value: new THREE.Vector4(w.peel[0] + p, ...w.peel.slice(1)) }, dgPeel2: { value: new THREE.Vector4(d.peel[0] + p, ...d.peel.slice(1)) },
        dgGloss: { value: new THREE.Vector4(...w.gloss, ...d.gloss) }, dgDado: { value: own.dado ?? 0 }, dgK: { value: new THREE.Vector4(own.grime ?? w.grime, own.damp ?? w.damp, 0, 0) }, dgR: { value: new THREE.Vector2(1, 0) } } });
    }
    if (name === 'glass') return new THREE.MeshStandardMaterial({ color: s.tint, roughness: .06, metalness: 0, transparent: true, opacity: s.glass, depthWrite: false, name, ...rest });
    const size = own.repeat ?? s.size, defines = { DG_NS: s.world ? '.13' : '.42' };
    if (s.world) defines.DG_WORLD = ''; if (s.cells) defines.DG_CELLS = s.cells.toFixed(1); if (s.parity) defines.DG_PARITY = ''; if (s.rusty) defines.DG_RUSTY = '';
    if (s.weave) defines.DG_WEAVE = ''; if (s.dusty) defines.DG_DUSTY = s.dusty.toFixed(2); if (s.glass) defines.DG_GLASS = '';
    const p = { roughness: 1, metalness: s.metal ?? 0, name, normalScale: new THREE.Vector2(s.ns ?? 1, s.ns ?? 1) };
    if (s.c) p.map = at(s.c, size); if (s.tint) p.color = s.tint; if (s.n) p.normalMap = at(s.n, s.nsize ?? size);
    if (s.glass) Object.assign(p, { transparent: true, depthWrite: false });
    if (name.startsWith('fabric')) p.side = THREE.DoubleSide;
    return patch(new THREE.MeshStandardMaterial({ ...p, ...rest }), { defines, uniforms: { dgNoise: { value: tex.noise }, dgR: { value: new THREE.Vector2(...(s.r ?? [1, 0])) },
      dgK: { value: new THREE.Vector4(own.grime ?? s.grime ?? 0, own.damp ?? s.damp ?? 0, own.wet ?? s.wet ?? 0, 0) } } });
  }
  const keyOf = o => { let k = ''; for (const p of Object.keys(o).sort()) { const v = o[p]; k += p + ':' + (v?.uuid ?? v?.getHexString?.() ?? JSON.stringify(v)) + ';'; } return k; };
  const get = (name, o = {}) => { const k = name + '|' + keyOf(o); let m = cache.get(k); if (!m) cache.set(k, m = build(name, o)); return m; };

  const decals = new Map();
  function decal(name, o = {}) {
    const k = name + '|' + keyOf(o); if (decals.has(k)) return decals.get(k);
    const d = DECALS[name]; if (!d) console.warn('unknown decal', name);
    const m = new THREE.MeshStandardMaterial({ map: dtex[name] ?? null, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, roughness: d?.[2] ?? .9, metalness: 0, name: 'decal_' + name, ...o });
    m.userData.size = d ? [d[0], d[1]] : [1, 1]; decals.set(k, m); return m;
  }
  const signs = new Map();
  const sign = (kind, text = '', o = {}) => { const k = kind + '|' + text + '|' + keyOf(o); if (!signs.has(k)) signs.set(k, makeSign(kind, text, { tex, rng, aniso, ...o })); return signs.get(k); };
  const decalSize = Object.fromEntries(Object.entries(DECALS).map(([k, v]) => [k, [v[0], v[1]]]));
  return { get, names: materialNames.slice(), decal, decalNames: Object.keys(DECALS), decalSize, sign, textures: tex };
}

// ---------------------------------------------------------------- signs
// Drawn on canvases at load: vitreous enamel plates, letterpress pages behind glass, bed charts.
// text may hold several lines ('\n'). A Hindi line is added under known English names unless the text already has one.
const HINDI = { 'entrance hall': 'प्रवेश कक्ष', reception: 'पूछताछ', enquiries: 'पूछताछ', dispensary: 'औषधालय', pharmacy: 'औषधालय', 'ward a': 'वार्ड ए', 'ward b': 'वार्ड बी', washroom: 'स्नानघर', "children's ward": 'शिशु वार्ड', 'x-ray': 'एक्स-रे', 'x-ray room': 'एक्स-रे कक्ष',
  generator: 'जनरेटर', 'generator room': 'जनरेटर कक्ष', laundry: 'धुलाई घर', "matron's office": 'मेट्रन कार्यालय', matron: 'मेट्रन', mortuary: 'शवगृह', 'operating theatre': 'शल्य कक्ष', theatre: 'शल्य कक्ष', 'records room': 'अभिलेख कक्ष', records: 'अभिलेख कक्ष', hydrotherapy: 'जल चिकित्सा', 'north corridor': 'उत्तर गलियारा', 'south corridor': 'दक्षिण गलियारा', 'east corridor': 'पूर्व गलियारा', 'west corridor': 'पश्चिम गलियारा',
  exit: 'निकास', 'way out': 'निकास', silence: 'शांत रहें', 'no entry': 'प्रवेश निषेध', 'no smoking': 'धूम्रपान निषेध', 'do not spit': 'थूकना मना है', private: 'निजी', 'staff only': 'केवल कर्मचारी', danger: 'ख़तरा', 'danger 440 volts': 'ख़तरा 440 वोल्ट', 'devgarh sanatorium': 'देवगढ़ आरोग्याश्रम', 'fire bucket': 'आग बाल्टी', 'visiting hours': 'मिलने का समय', stores: 'भंडार', linen: 'चादर भंडार', 'lights out at nine': 'रात नौ बजे बत्ती बंद' };
const hasHindi = t => /[\u0900-\u097f]/.test(t);
const F_PLATE = 'DGPlate,"Oswald","Arial Narrow",Impact,sans-serif', F_HINDI = 'DGHindi,"Noto Serif Devanagari","Nirmala UI","Kohinoor Devanagari",Mangal,serif', F_PRINT = 'DGPrint,"Old Standard TT",Georgia,serif', F_BOLD = 'DGPrintBold,"Old Standard TT",Georgia,serif', F_TYPE = 'DGType,"Courier New",monospace', F_HAND = 'DGHand,"Segoe Script","Bradley Hand",cursive';
let fontJob;
const loadSignFonts = () => fontJob ??= (async () => {   // fonts travel as base64 because the host serves no .woff2
  try { const j = await (await fetch(new URL('../assets/tex/fonts.json', import.meta.url))).json();
    await Promise.all(Object.entries(j).map(async ([n, b]) => { const f = new FontFace(n, `url(data:font/woff2;base64,${b})`); await f.load(); document.fonts.add(f); }));
  } catch (e) { console.warn('sign fonts', e?.message ?? e); }
})();
const SIGNS = { door: [.34, .125, 1024], ward: [1.1, .30, 1024], frame: [.46, .62, 768], chart: [.23, .32, 640] };

function makeSign(kind, text, { tex, aniso = 4, rng, ...over }) {
  const [w, h, W] = SIGNS[kind] ?? SIGNS.door, H = Math.round(W * h / w), r = rng('sign' + kind + text);
  const mk = (cw, ch) => { const c = document.createElement('canvas'); c.width = cw; c.height = ch; return c; };
  const c = mk(W, H), x = c.getContext('2d'), rc = mk(W / 2, H / 2), q = rc.getContext('2d'); q.scale(.5, .5);
  const rough = v => `rgb(0,${Math.round(v * 255)},0)`;
  const cover = (g, t, ox, oy, s, op, al) => { const im = tex[t]?.image; if (!im?.width || im.width < 8) return; g.save(); g.globalCompositeOperation = op; g.globalAlpha = al; g.drawImage(im, im.width * ox, im.height * oy, im.width * s, im.height * s * H / W, 0, 0, W, H); g.restore(); };
  const fitFont = (t, fam, size, max) => { x.font = `${size}px ${fam}`; const m = x.measureText(t).width; if (m > max) x.font = `${size * max / m}px ${fam}`; };
  const blob = (g, cx, cy, rad, n = 16, j = .45) => { g.beginPath(); for (let i = 0; i < n; i++) { const a = i / n * 6.283, d = rad * (1 - j + 2 * j * r()); g[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * d, cy + Math.sin(a) * d * .85); } g.closePath(); };
  // a knock: enamel gone, iron underneath rusted, brown weep running down from it
  const knock = (cx, cy, rad) => {
    const g = x.createRadialGradient(cx, cy, rad * .6, cx, cy, rad * 2.6); g.addColorStop(0, 'rgba(92,52,24,.5)'); g.addColorStop(.45, 'rgba(104,62,30,.16)'); g.addColorStop(1, 'rgba(110,70,34,0)'); x.fillStyle = g; x.fillRect(cx - rad * 3, cy - rad * 3, rad * 6, rad * 6);
    const len = rad * r.range(3, 9), lg = x.createLinearGradient(0, cy, 0, cy + len); lg.addColorStop(0, 'rgba(96,54,24,.55)'); lg.addColorStop(1, 'rgba(110,70,34,0)'); x.fillStyle = lg;
    for (let i = 0; i < 4; i++) { const wd = rad * r.range(.15, .5), xx = cx + (r() - .5) * rad * 1.3; x.fillRect(xx, cy, wd, len * r.range(.4, 1)); }
    x.save(); x.shadowColor = 'rgba(0,0,0,.55)'; x.shadowBlur = 2; x.shadowOffsetX = -1; x.shadowOffsetY = -1; blob(x, cx, cy, rad); x.fillStyle = '#d9d5c4'; x.fill(); x.restore();
    blob(x, cx, cy, rad * .88); x.fillStyle = '#1a1614'; x.fill(); for (let i = 0; i < 7; i++) { blob(x, cx + (r() - .5) * rad, cy + (r() - .5) * rad, rad * r.range(.15, .45), 9); x.fillStyle = r.pick(['rgba(94,50,26,.8)', 'rgba(60,34,22,.9)', 'rgba(120,66,32,.5)']); x.fill(); }
    q.fillStyle = rough(.9); q.beginPath(); q.arc(cx, cy, rad, 0, 7); q.fill(); };
  const screw = (sx, sy, sr) => { const g = x.createRadialGradient(sx, sy, sr, sx, sy, sr * 3.4); g.addColorStop(0, 'rgba(84,46,22,.7)'); g.addColorStop(.4, 'rgba(94,54,26,.2)'); g.addColorStop(1, 'rgba(100,60,30,0)'); x.fillStyle = g; x.fillRect(sx - sr * 4, sy - sr * 4, sr * 8, sr * 8); x.fillStyle = '#3b2a1f'; x.beginPath(); x.arc(sx, sy, sr, 0, 7); x.fill(); x.fillStyle = '#6b5a48'; x.beginPath(); x.arc(sx - sr * .15, sy - sr * .15, sr * .72, 0, 7); x.fill(); x.save(); x.translate(sx, sy); x.rotate(r() * 3); x.fillStyle = '#1d1611'; x.fillRect(-sr * .7, -sr * .13, sr * 1.4, sr * .26); x.restore(); };
  const round = (g, a, b, ww, hh, rr) => { g.beginPath(); g.roundRect(a, b, ww, hh, rr); };
  const params = { metalness: 0, roughness: 1 };

  if (kind === 'door' || kind === 'ward') {
    const blue = kind === 'ward', ground = blue ? '#2f5074' : '#d6d3c6', inkC = blue ? '#dedbcd' : '#1a2233', lines = String(text).split('\n').filter(Boolean);
    if (!lines.some(hasHindi)) { const key = t => (t ?? '').toLowerCase().replace(/\u2019/g, "'").trim(), k = HINDI[key(lines.join(' '))] ?? HINDI[key(lines[0])]; if (k) lines.push(k); }
    x.clearRect(0, 0, W, H); const rad = H * (blue ? .05 : .09); round(x, 0, 0, W, H, rad); x.save(); x.clip(); x.fillStyle = ground; x.fillRect(0, 0, W, H); q.fillStyle = rough(.17); q.fillRect(0, 0, W, H);
    const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, 'rgba(255,255,255,.10)'); g.addColorStop(.08, 'rgba(255,255,255,0)'); g.addColorStop(.92, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.30)'); x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.strokeStyle = inkC; x.lineWidth = H * .022; const m = H * .065; round(x, m, m, W - 2 * m, H - 2 * m, rad * .7); x.stroke();
    x.fillStyle = inkC; x.textAlign = 'center'; x.textBaseline = 'middle'; const weight = lines.map(l => hasHindi(l) ? .74 : 1), tot = weight.reduce((a, b) => a + b, 0), box = H * .74; let y = H * .13;
    lines.forEach((l, i) => { const hh = box * weight[i] / tot, hin = hasHindi(l); if (!hin) x.letterSpacing = H * .018 + 'px'; fitFont(hin ? l : l.toUpperCase(), hin ? F_HINDI : F_PLATE, hh * (hin ? .82 : 1.06), W - H * .62); x.fillText(hin ? l : l.toUpperCase(), W / 2, y + hh * (hin ? .56 : .54)); x.letterSpacing = '0px'; y += hh; });
    cover(x, 'enamel_c', r() * .4, r() * .5, .55, 'multiply', blue ? .5 : .55);     // scanned scratches, runs and small chips
    x.globalCompositeOperation = 'multiply'; for (let i = 0; i < 9; i++) { const xx = r() * W, l = x.createLinearGradient(0, 0, 0, H * r.range(.5, 1.1)); l.addColorStop(0, 'rgba(120,96,62,.22)'); l.addColorStop(1, 'rgba(140,116,80,0)'); x.fillStyle = l; x.fillRect(xx, 0, r.range(2, W * .03), H); } x.globalCompositeOperation = 'source-over';
    const s = H * .035, sy = H / 2; if (blue) { for (const a of [.06, .94]) screw(W * a, H * .11, s * .8); } else for (const a of [.045, .955]) screw(W * a, sy, s * 1.5);
    const n = r.int(3, 6); for (let i = 0; i < n; i++) { const e = r.int(0, 3), t = r(); knock(e < 2 ? t * W : e === 2 ? r() * H * .08 : W - r() * H * .08, e === 0 ? r() * H * .05 : e === 1 ? H - r() * H * .06 : t * H, H * r.range(.02, .085)); } if (r.chance(.6)) knock(W * r.range(.15, .85), H * r.range(.25, .8), H * r.range(.02, .055));
    x.restore(); Object.assign(params, { alphaTest: .5 });
  } else if (kind === 'frame') {
    // teak frame, cream mount page, letterpress, cloudy glass
    x.fillStyle = '#4a3222'; x.fillRect(0, 0, W, H); cover(x, 'wood_dark_c', .1, .1, .8, 'source-over', 1); q.fillStyle = rough(.55); q.fillRect(0, 0, W, H); const b = W * .062;
    x.strokeStyle = 'rgba(0,0,0,.55)'; x.lineWidth = 2; for (const [a, d, e, f] of [[0, 0, b, b], [W, 0, W - b, b], [0, H, b, H - b], [W, H, W - b, H - b]]) { x.beginPath(); x.moveTo(a, d); x.lineTo(e, f); x.stroke(); }
    x.fillStyle = 'rgba(255,220,170,.10)'; x.fillRect(0, 0, W, 4); x.fillStyle = 'rgba(0,0,0,.45)'; x.fillRect(b - 7, b - 7, W - 2 * b + 14, H - 2 * b + 14);
    x.save(); x.beginPath(); x.rect(b, b, W - 2 * b, H - 2 * b); x.clip(); x.fillStyle = '#c4b58f'; x.fillRect(b, b, W, H); cover(x, 'paper_c', r() * .3, 0, .62, 'source-over', 1); q.fillStyle = rough(.14); q.fillRect(b, b, W - 2 * b, H - 2 * b);
    page(x, String(text), b * 1.75, b * 1.9, W - b * 3.5, H - b * 3.8, r);
    stains(x, W, H, b, r, tex.damp?.image); const sh = x.createLinearGradient(0, b, 0, b + 34); sh.addColorStop(0, 'rgba(20,14,8,.65)'); sh.addColorStop(1, 'rgba(20,14,8,0)'); x.fillStyle = sh; x.fillRect(b, b, W, 34); const sv = x.createLinearGradient(b, 0, b + 26, 0); sv.addColorStop(0, 'rgba(20,14,8,.5)'); sv.addColorStop(1, 'rgba(20,14,8,0)'); x.fillStyle = sv; x.fillRect(b, b, 26, H);
    cover(x, 'glass_dirty_c', .2, .1, .7, 'source-over', .14); x.restore();
  } else {
    // bed chart: printed form, fever curve and remarks in pen. First line = bed, other lines = remarks
    x.fillStyle = '#c4b58f'; x.fillRect(0, 0, W, H); cover(x, 'paper_c', r() * .3, .05, .6, 'source-over', 1); q.fillStyle = rough(.85); q.fillRect(0, 0, W, H); const L = String(text).split('\n'), k = '#35312a', pen = '#23304f', P = W * .07;
    x.fillStyle = k; x.textAlign = 'center'; x.textBaseline = 'alphabetic'; x.font = `${W * .052}px ${F_BOLD}`; x.fillText('DEVGARH SANATORIUM', W / 2, H * .115); x.font = `${W * .038}px ${F_PRINT}`; x.fillText('TEMPERATURE & DIET CHART', W / 2, H * .152);
    x.textAlign = 'left'; const row = (lb, val, yy, x0 = P, x1 = W - P) => { x.fillStyle = k; x.font = `${W * .036}px ${F_PRINT}`; x.fillText(lb, x0, yy); const lw = x.measureText(lb).width + 8; x.fillRect(x0 + lw, yy + 4, x1 - x0 - lw, 1.2); if (val) { x.fillStyle = pen; x.font = `${W * .046}px ${F_HAND}`; x.fillText(val, x0 + lw + 10, yy - 1, x1 - x0 - lw - 10); } };
    const bed = L[0] || 'Bed'; row('Bed No.', bed.replace(/^bed\s*(no\.?)?\s*/i, ''), H * .205, P, W * .48); row('Ward', /child/i.test(bed) ? 'Ch.' : 'A', H * .205, W * .52); row('Name', L[1] ?? '', H * .25); 
    const gx = P * 1.7, gy = H * .29, gw = W - P * 2.7, gh = H * .36; x.strokeStyle = 'rgba(70,96,92,.55)'; for (let i = 0; i <= 28; i++) { x.lineWidth = i % 2 ? .6 : 1.3; x.beginPath(); x.moveTo(gx + gw * i / 28, gy); x.lineTo(gx + gw * i / 28, gy + gh); x.stroke(); } for (let i = 0; i <= 20; i++) { x.lineWidth = i % 5 ? .6 : 1.5; x.beginPath(); x.moveTo(gx, gy + gh * i / 20); x.lineTo(gx + gw, gy + gh * i / 20); x.stroke(); }
    x.fillStyle = k; x.font = `${W * .026}px ${F_PRINT}`; x.textAlign = 'right'; for (let i = 0; i < 5; i++) x.fillText(String(106 - i * 2), gx - 6, gy + gh * i / 4 + 6); x.textAlign = 'left';
    x.strokeStyle = pen; x.lineWidth = 2.4; x.lineJoin = 'round'; x.beginPath(); const stop = r.int(15, 25); let v = .55; for (let i = 0; i <= stop; i++) { v = Math.min(.92, Math.max(.1, v + (i % 2 ? -.16 : .13) * r.range(.5, 1.3) - (i > stop - 4 ? .05 : 0))); const X = gx + gw * (i + .5) / 28, Y = gy + gh * v; x[i ? 'lineTo' : 'moveTo'](X, Y); } x.stroke(); 
    x.font = `${W * .036}px ${F_PRINT}`; x.fillStyle = k; x.fillText('Remarks', P, H * .705); const rem = L.slice(2); for (let i = 0; i < 6; i++) { const yy = H * (.748 + i * .040); x.fillStyle = 'rgba(53,49,42,.6)'; x.fillRect(P, yy + 5, W - 2 * P, 1); if (rem[i]) { x.save(); x.translate(P + 6, yy); x.rotate((r() - .5) * .02); x.fillStyle = pen; x.font = `${W * .044}px ${F_HAND}`; x.fillText(rem[i], 0, 0, W - 2 * P - 12); x.restore(); } }
    stains(x, W, H, 0, r, tex.damp?.image); x.fillStyle = '#6d6a62'; round(x, W * .36, -6, W * .28, H * .045, 6); x.fill(); x.fillStyle = 'rgba(255,255,255,.18)'; x.fillRect(W * .37, 2, W * .26, 3); x.fillStyle = 'rgba(70,40,20,.5)'; x.fillRect(W * .36, H * .036, W * .28, 5);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; const rt = new THREE.CanvasTexture(rc); rt.anisotropy = 1;
  const m = new THREE.MeshStandardMaterial({ map: t, roughnessMap: rt, name: 'sign_' + kind, ...params, ...over }); m.userData.size = [w, h]; return m;
}
/** Letterpress page: short upper-case or first line = heading, blank lines = gaps, "By order," block set right. */
function page(x, text, X, Y, W, H, r) {
  const L = text.split('\n'), title = L.length > 1 ? L.shift().trim() : null; while (L.length && !L[0].trim()) L.shift();
  const inkC = '#2b2720'; x.fillStyle = inkC; x.strokeStyle = inkC; x.lineWidth = 4; x.strokeRect(X - 14, Y - 14, W + 28, H + 28); x.lineWidth = 1; x.strokeRect(X - 7, Y - 7, W + 14, H + 14);
  x.textBaseline = 'alphabetic'; x.textAlign = 'center'; let y = Y + W * .075; x.font = `${W * .052}px ${F_BOLD}`; x.fillText('DEVGARH SANATORIUM', X + W / 2, y); x.font = `${W * .042}px ${F_HINDI}`; x.fillText('देवगढ़ आरोग्याश्रम', X + W / 2, y + W * .058); y += W * .085; x.fillRect(X + W * .3, y, W * .4, 2);
  if (title) { const t = title.toUpperCase(); let f = W * .125; x.font = `${f}px ${F_PLATE}`; const mw = x.measureText(t).width; if (mw > W * .92) { f *= W * .92 / mw; x.font = `${f}px ${F_PLATE}`; } y += f * 1.12; x.save(); x.fillStyle = '#7b3022'; x.fillText(t, X + W / 2, y); x.restore(); }
  y += W * .03; const room = Y + H - y; let f = title ? W * .062 : L.length < 3 ? W * .14 : W * .07, out;
  for (; f > 9; f *= .95) { out = []; x.font = `${f}px ${F_PRINT}`; for (const raw of L) { const num = raw.match(/^\s*(\d+\.)\s+(.*)$/), ind = num ? f * 1.5 : 0, words = (num ? num[2] : raw.trim()).split(/\s+/); let line = ''; let first = true; if (!raw.trim()) { out.push([null, 0, '']); continue; }
      for (const w of words.concat(null)) { if (w === null || x.measureText(line + ' ' + w).width > W - ind) { out.push([line, ind, first && num ? num[1] : '']); first = false; line = w ?? ''; } else line = line ? line + ' ' + w : w; } } if (out.reduce((a, l) => a + (l[0] === null ? .55 : 1.28), 0) * f < room) break; }
  const alone = !title && L.length < 3; x.textAlign = 'left'; let right = false; const left = room - out.reduce((a, l) => a + (l[0] === null ? .55 : 1.28), 0) * f; y += Math.min(left * .35, f);
  for (const [l, ind, n] of out) { if (l === null) { y += f * .55; continue; } y += f * 1.28; if (/^by order/i.test(l)) right = true; x.globalAlpha = r.range(.82, .97); if (alone) { x.textAlign = 'center'; x.fillText(l, X + W / 2, y + W * .1); continue; } if (n) x.fillText(n, X, y); if (right) { x.textAlign = 'right'; x.fillText(l, X + W, y); x.textAlign = 'left'; } else x.fillText(l, X + ind, y); } x.globalAlpha = 1;
}
/** Foxing, one tide mark, soiled edges. */
function stains(x, W, H, b, r, damp) {
  x.save(); x.globalCompositeOperation = 'multiply'; for (let i = 0; i < 70; i++) { const X = r() * W, Y = r() * H, s = r.range(1, 9) * (r.chance(.12) ? 3 : 1), g = x.createRadialGradient(X, Y, 0, X, Y, s); g.addColorStop(0, `rgba(134,92,46,${r.range(.25, .6)})`); g.addColorStop(1, 'rgba(150,110,60,0)'); x.fillStyle = g; x.fillRect(X - s, Y - s, 2 * s, 2 * s); }
  if (damp?.width > 8) for (let i = 0; i < 2; i++) { x.save(); x.translate(r() * W, H * r.range(.7, 1.05)); x.rotate(r() * 6.3); const z = H * r.range(.8, 1.3); x.globalAlpha = i ? .25 : .5; x.drawImage(damp, -z / 2, -z / 2, z, z); x.restore(); }
  for (const [x0, y0, x1, y1] of [[b, 0, b + W * .10, 0], [W - b, 0, W - b - W * .10, 0], [0, b, 0, b + W * .10], [0, H - b, 0, H - b - W * .14]]) { const g = x.createLinearGradient(x0, y0, x1, y1); g.addColorStop(0, 'rgba(120,88,48,.6)'); g.addColorStop(1, 'rgba(150,118,72,0)'); x.fillStyle = g; x.fillRect(0, 0, W, H); } x.restore();
}

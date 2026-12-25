// Her body in the scene: model, skin and cloth shading, the bell, cloth chains, and the animation that drives them.
import * as THREE from 'three';
import { loadModel, loadTexture, url } from '../core/assets.js';
import { createRig } from './rig.js';
import { createAnim } from './anim.js';
import { createChains } from './cloth.js';

/* ---------- shading ---------- */
// matron_*_n.webp: R,G = normal, B = roughness. One texture less to sample.
const NORMAL = /* glsl */`
	vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
	mapN.xy *= normalScale;
	#ifdef MATRON_CLOTH
		vec2 wv = vNormalMapUv * 1024.0; float wk = 1.0 - smoothstep( 0.12, 0.55, max( length( dFdx( wv ) ), length( dFdy( wv ) ) ) );
		mapN.xy += wk * 0.30 * vec2( sin( wv.x * 4.7 ) * step( 0.0, sin( wv.y * 2.35 ) ), sin( wv.y * 4.7 ) * step( 0.0, sin( wv.x * 2.35 ) ) );
	#endif
	mapN.z = sqrt( max( 0.05, 1.0 - dot( mapN.xy, mapN.xy ) ) );
	normal = normalize( tbn * mapN );`;
const ROUGH = /* glsl */`float roughnessFactor = roughness * texture2D( normalMap, vNormalMapUv ).b;`;
const FLESH = /* glsl */`
uniform float uLamp;
void RE_Direct_Matron( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
	float ndl = dot( geometryNormal, directLight.direction ), nv = saturate( dot( geometryNormal, geometryViewDir ) );
	// a torch at arm's length would burn her out; the eye would have closed down: soft knee on strong light
	vec3 lc = directLight.color / ( 1.0 + max( directLight.color.r, directLight.color.g ) * MATRON_KNEE );
	lc *= mix( 0.22, 1.0, smoothstep( 0.10, 0.60, length( vViewPosition ) ) );     // too close to the lens to be in the beam
	vec3 hard = lc * saturate( ndl );
	vec3 sp = hard * BRDF_GGX_Multiscatter( directLight.direction, geometryViewDir, geometryNormal, material );
	#ifdef MATRON_CLOTH
		sp *= mix( 1.0, 0.18, smoothstep( 0.45, 0.80, material.roughness ) );       // dry cotton hardly shines; the soaked parts do
	#endif
	reflectedLight.directSpecular += sp;
	#ifdef MATRON_CLOTH
		// thin wet cotton: a little light comes through, and fuzz catches it at the edge
		float through = saturate( - ndl ) * 0.16 + saturate( ( ndl + 0.18 ) / 1.18 ) * 0.92;
		vec3 d = lc * ( through + pow( 1.0 - nv, 4.0 ) * 0.10 * saturate( ndl + 0.5 ) );
	#else
		// red travels farther under the skin than blue, so the shadow edge is warm
		vec3 wr = vec3( 0.46, 0.22, 0.13 ), k = saturate( ( vec3( ndl ) + wr ) / ( 1.0 + wr ) );
		vec3 d = lc * mix( vec3( saturate( ndl ) ), k * k, 0.75 );
		d += lc * vec3( 0.16, 0.045, 0.03 ) * pow( 1.0 - nv, 3.0 ) * saturate( ndl + 0.6 );
	#endif
	reflectedLight.directDiffuse += d * BRDF_Lambert( material.diffuseContribution );
}
#undef RE_Direct
#define RE_Direct RE_Direct_Matron
`;
// uLamp: in the last two seconds she must be seen even with the torch out. A dim lamp at the eye, without adding a light to the scene.
const LAMP = /* glsl */`
	if ( uLamp > 0.0 ) { float lk = saturate( dot( normal, normalize( normalize( vViewPosition ) + vec3( - 0.35, - 0.55, 0.25 ) ) ) * 0.8 + 0.2 ); float ld = length( vViewPosition ); reflectedLight.directDiffuse += diffuseColor.rgb * uLamp * lk * ( 0.35 + 0.65 * lk ) / ( 0.45 + ld * ld * 4.0 ); reflectedLight.directSpecular += vec3( uLamp * 0.035 * pow( lk, 24.0 ) * ( 1.0 - roughnessFactor ) ); }
	#include <aomap_fragment>`;

function material(map, normalMap, cloth, lamp) {
  const m = new THREE.MeshStandardMaterial({ map, normalMap, roughness: 1, metalness: 0, vertexColors: true, side: cloth ? THREE.DoubleSide : THREE.FrontSide, alphaTest: cloth ? 0.5 : 0, name: cloth ? 'matron_cloth' : 'matron_skin' });
  m.normalScale.set(cloth ? 1 : 1.0, cloth ? 1 : 1.0); if (cloth) m.shadowSide = THREE.DoubleSide;
  m.color.setRGB(...(cloth ? [.52, .52, .53] : [.60, .58, .56])); m.defines = { ...m.defines, MATRON_KNEE: '0.15', ...(cloth ? { MATRON_CLOTH: 1 } : { MATRON_SKIN: 1 }) };
  m.onBeforeCompile = s => {
    s.uniforms.uLamp = lamp;
    s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_maps>', NORMAL).replace('#include <roughnessmap_fragment>', ROUGH).replace('#include <lights_physical_pars_fragment>', '#include <lights_physical_pars_fragment>\n' + FLESH).replace('#include <aomap_fragment>', LAMP);
  };
  m.customProgramCacheKey = () => 'matron' + (cloth ? 'C' : 'S');
  return m;
}

/* ---------- the handbell: handle through the fist along z, mouth away from the thumb ---------- */
function makeBell() {
  const col = (g, f) => { const p = g.attributes.position, c = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { const k = f(p.getX(i), p.getY(i), p.getZ(i)); c[i * 3] = k[0]; c[i * 3 + 1] = k[1]; c[i * 3 + 2] = k[2]; } g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g; };
  const V = (x, y) => new THREE.Vector2(x, y), g = new THREE.Group();
  const cup = col(new THREE.LatheGeometry([V(.0, .0), V(.012, .001), V(.022, .006), V(.028, .016), V(.031, .034), V(.034, .056), V(.040, .074), V(.050, .088), V(.0535, .094), V(.0525, .097), V(.047, .092), V(.036, .074), V(.030, .050), V(.026, .018), V(.0, .010)], 28),
    (x, y, z) => { const n = .5 + .5 * Math.sin(x * 190 + y * 90) * Math.sin(z * 170 - y * 60), rim = y > .084 ? 1.15 : 1, inner = Math.hypot(x, z) < .5 * (.03 + y * .3) ? .35 : 1, k = (.42 + .58 * n) * rim * inner; return [k, k * (.86 + .06 * n), k * (.62 + .1 * (1 - n))]; });
  const brass = new THREE.MeshStandardMaterial({ color: 0xa8823f, metalness: .92, roughness: .36, vertexColors: true, name: 'matron_brass', side: THREE.DoubleSide });
  const wood = new THREE.MeshStandardMaterial({ color: 0x2a1a10, roughness: .55, name: 'matron_wood' });
  const handle = new THREE.LatheGeometry([V(0, 0), V(.008, .0), V(.010, .012), V(.0135, .035), V(.0125, .070), V(.009, .092), V(.012, .102), V(.0135, .112), V(.009, .121), V(0, .123)], 14);
  const a = new THREE.Mesh(cup, brass), b = new THREE.Mesh(handle, wood), ferrule = new THREE.Mesh(col(new THREE.CylinderGeometry(.0115, .014, .014, 14), () => [.8, .72, .55]), brass), clap = new THREE.Mesh(col(new THREE.SphereGeometry(.011, 10, 8), () => [.3, .27, .22]), brass);
  clap.position.y = .080; ferrule.position.y = -.004; handle.rotateX(Math.PI); b.position.y = -.008; g.add(a, b, ferrule, clap);
  const holder = new THREE.Group(); g.rotation.x = Math.PI / 2; g.position.z = .052; holder.add(g); for (const m of [a, b]) m.castShadow = true; return holder;
}

export async function createBody(ctx) {
  const tex = (n, srgb) => loadTexture(`assets/tex/${n}.webp`, { srgb, repeat: false, anisotropy: 4 });
  const loadLod = async () => { try { return await (await fetch(url('assets/models/matron_lod.json'))).json(); } catch { return null; } };
  const [gltf, lod, sc, sn, cc, cn] = await Promise.all([loadModel('matron_body'), loadLod(), tex('matron_skin_c', true), tex('matron_skin_n'), tex('matron_cloth_c', true), tex('matron_cloth_n')]);
  for (const t of [sc, sn, cc, cn]) if (t.flipY) { t.flipY = false; t.needsUpdate = true; }
  const object = new THREE.Group(); object.name = 'matron'; object.add(gltf.scene);
  const lamp = { value: 0 }, skinMat = material(sc, sn, false, lamp), clothMat = material(cc, cn, true, lamp);
  // move the skeleton root straight under the group, so positions are model space
  const hips = gltf.scene.getObjectByName('hips'), meshes = []; gltf.scene.traverse(o => { if (o.isSkinnedMesh) meshes.push(o); });
  for (const m of meshes) { m.material = /cloth/i.test(m.name) || /cloth/i.test(m.material.name) ? clothMat : skinMat; m.castShadow = true; m.receiveShadow = true; m.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 1.7);
    // same vertices, fewer triangles: always for the shadow, and for the picture beyond FAR metres
    const g = m.geometry, fine = g.index, b64 = lod?.[/cloth/i.test(m.name) ? 'cloth' : 'skin']; m.userData.fine = fine; m.userData.coarse = fine;
    if (b64) { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); m.userData.coarse = new THREE.BufferAttribute(new Uint16Array(u.buffer), 1); }
    m.onBeforeShadow = () => { g.index = m.userData.coarse; }; m.onAfterShadow = () => { g.index = m.userData.now; }; m.userData.now = fine; }
  const rig = createRig(gltf.scene), anim = createAnim(rig, ctx.events, object); rig.bone('bell').add(makeBell());

  const names = re => [...rig.bones.keys()].filter(n => re.test(n)).sort((a, b) => a.length - b.length || (a < b ? -1 : 1)), group = (pre, k, n) => Array.from({ length: k }, (_, i) => Array.from({ length: n }, (_, j) => `${pre}${i}_${j}`));
  const leg = { a: new THREE.Vector3(), b: new THREE.Vector3(), r: 0 }, caps = [.078, .075, .078, .075, .125, .10, .085].map(r => ({ ...leg, a: new THREE.Vector3(), b: new THREE.Vector3(), r }));
  const legCaps = caps.slice(0, 4), backCaps = caps.slice(4);
  const skirt = createChains(rig, { base: 'hips', names: group('sk', 12, 5), end: true, stiff: [14, 5.5, 3.2, 2.4], drag: 2.6, gravity: .10, hang: .92, link: .6, ring: true, fits: true, hull: true, centre: .078 });
  const veil = createChains(rig, { base: 'head', lay: 'chest', names: group('vl', 5, 4), end: true, stiff: [14, 6, 4], drag: 3.0, gravity: .30, hang: .25, link: .5, ring: false, behind: .035 });
  const loose = createChains(rig, { base: 'gauze', names: [names(/^ga\d/), names(/^gb\d/)], end: false, stiff: [3, 1.6, 1.2], drag: 2.2, gravity: .6, hang: .9, link: 0 });
  const hair = createChains(rig, { base: 'head', names: [names(/^hL\d/), names(/^hR\d/)], end: false, stiff: [6, 3], drag: 2.6, gravity: .5, hang: .8, link: 0 });
  const all = [skirt, veil, loose, hair], b = n => rig.bone(n), at = (n, v) => v.setFromMatrixPosition(b(n).matrixWorld);
  const hipRest = rig.rest.get('hips').y + .16 - .035; let time = 0, last = new THREE.Vector3(), lite = 0;

  function capsules() {
    at('thighL', caps[0].a); at('shinL', caps[0].b); caps[1].a.copy(caps[0].b); at('footL', caps[1].b); at('thighR', caps[2].a); at('shinR', caps[2].b); caps[3].a.copy(caps[2].b); at('footR', caps[3].b);
    at('spine2', caps[4].a); at('chest', caps[4].b); at('clavL', caps[5].a); at('armL', caps[5].b); at('clavR', caps[6].a); at('armR', caps[6].b); caps[6].r = caps[5].r;
  }
  const FAR = 3.4; let coarse = false;
  function detail(cam) {
    const d = cam ? cam.position.distanceTo(object.position) : 0, c = coarse ? d > FAR - .5 : d > FAR; if (c === coarse) return; coarse = c;
    for (const m of meshes) { m.userData.now = c ? m.userData.coarse : m.userData.fine; m.geometry.index = m.userData.now; }
  }
  function secondary(dt, yaw) {
    detail(ctx.camera);
    object.updateMatrixWorld(); capsules(); time += dt;
    skirt.update(dt, yaw, legCaps, .05, time, Math.max(.70, Math.min(1, (b('hips').matrixWorld.elements[13] + .16) / hipRest)));
    veil.update(dt, yaw, backCaps, .05, time); b('gauze').updateWorldMatrix(true, false); loose.update(dt, yaw, backCaps, .12, time); hair.update(dt, yaw, backCaps, .08, time);
  }
  const reset = () => { for (const c of all) c.reset(); };
  return {
    object, rig, anim, killLength: anim.killLength, poses: anim.poses, materials: [skinMat, clothMat], lamp,
    get face() { return anim.st.face; }, get rootScale() { return anim.st.rootScale; },
    snap(brain) { object.position.copy(brain.position); object.rotation.y = brain.yaw; anim.snap(brain.position, brain.yaw); reset(); last.copy(brain.position); lamp.value = 0; },
    setPose(n) { for (const m of meshes) m.castShadow = true; anim.setPose(n); reset(); },
    update(dt, brain, player) {
      if (dt <= 0) return; if (last.distanceToSquared(brain.position) > 1) { this.snap(brain); } last.copy(brain.position);
      object.position.copy(brain.position); object.rotation.y = brain.yaw; anim.update(dt, brain, player); secondary(dt, brain.yaw); const near = player?.eye ? Math.max(0, 1 - player.eye.distanceTo(anim.st.face) / 1.15) : 0, want = player?.torchOn && !(player.battery <= 0) ? near * near * 1.6 : 0; lamp.value += (want - lamp.value) * Math.min(1, dt * 6);
    },
    startKill(camera, brain) { for (const m of meshes) m.castShadow = false; anim.startKill(camera, brain); },
    updateKill(dt, T, camera, brain) { if (dt <= 0) return; anim.updateKill(dt, T, camera, brain); secondary(dt, brain.yaw); last.copy(brain.position); const on = ctx.player?.torchOn && !(ctx.player.battery <= 0); lamp.value += ((on ? 1.15 : .8) - lamp.value) * Math.min(1, dt * 8); },
  };
}

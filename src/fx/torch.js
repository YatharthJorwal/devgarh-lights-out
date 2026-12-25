// The torch: cookie, hand, battery, bounce and the faint beam in the air.
import * as THREE from 'three';
import { rooms, roomAt } from '../layout.js';
import { bounce } from './lightmodel.js';

const ANGLE = 0.74, TAN = Math.tan(ANGLE);
const HAND = new THREE.Vector3(0.21, -0.19, -0.1);
const smooth = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };

/** Beam pattern of a cheap two-cell torch: a lopsided hot spot, reflector rings, a wide dim spill with a bright lip, one speck and one hair on the lens. */
export function makeCookie(N = 512) {
  const px = new Uint8Array(N * N * 4); let h = 1234567; const rnd = () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return (h >>> 0) / 4294967296; };
  const ph = [0.4, 2.1, 4.4, 1.3, 5.2].map(v => v);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x + 0.5) / N * 2 - 1, v = (y + 0.5) / N * 2 - 1;
    const r = Math.hypot(u, v), a = Math.atan2(v, u);
    const hu = u - 0.018, hv = (v + 0.012) * 1.09, hr = Math.hypot(hu, hv), ha = Math.atan2(hv, hu);
    const facet = 1 + 0.10 * Math.sin(ha * 3 + ph[0]) + 0.05 * Math.sin(ha * 7 + ph[1]) * smooth(0.02, 0.2, hr);
    // hot spot: broad shoulders, small dimple where the filament sits
    let i = 0.80 * Math.exp(-Math.pow(hr / (0.150 * facet), 2.0)) - 0.10 * Math.exp(-Math.pow(hr / 0.03, 2));
    i += 0.30 * Math.exp(-Math.pow(hr / 0.36, 1.7));                                                       // corona
    for (const [c, w, k, p] of [[0.205, 0.012, 0.040, 2], [0.262, 0.017, 0.034, 4], [0.36, 0.011, 0.018, 1], [0.52, 0.028, 0.009, 3]])
      i += k * Math.exp(-(((hr + 0.008 * Math.sin(ha * 2 + ph[p])) - c) ** 2) / (w * w)) * (0.65 + 0.35 * Math.sin(ha * p + ph[p]));
    i += 0.135 * (1 - 0.40 * r) * (1 + 0.08 * Math.sin(a * 2 + ph[2]) + 0.05 * Math.sin(a * 5 + ph[4]));     // spill
    i *= 1 - 0.93 * smooth(0.46, 0.94, r + 0.012 * Math.sin(a * 3 + 1));                                      // the rim dissolves, it is not a circle cut out of paper
    i *= 1 - smooth(0.9, 0.99, r);
    i *= 1 - 0.42 * Math.exp(-(((u + 0.10) ** 2 + ((v - 0.075) * 1.25) ** 2) / 0.0007));                    // speck of dust
    const hx = u - 0.25, hy = v + 0.21 + 0.10 * Math.sin(hx * 9);                                             // hair
    i *= 1 - 0.22 * Math.exp(-(hy * hy) / 0.00009) * smooth(0.17, 0.06, Math.abs(hx));
    i = Math.max(0, i);
    const edge = smooth(0.1, 0.9, r);                                                                       // the rim runs warmer
    const o = (y * N + x) * 4, enc = c => { c = Math.min(1, c); c = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055; return Math.max(0, Math.min(255, Math.floor(c * 255 + rnd()))); };
    px[o] = enc(i); px[o + 1] = enc(i * (1 - 0.06 * edge)); px[o + 2] = enc(i * (1 - 0.2 * edge)); px[o + 3] = 255;
  }
  const t = new THREE.DataTexture(px, N, N, THREE.RGBAFormat); t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; t.name = 'fx_torch';
  return t;
}

function flatCookie() { const t = new THREE.DataTexture(new Uint8Array(4 * 4 * 4).fill(255), 4, 4, THREE.RGBAFormat); t.needsUpdate = true; return t; }

/** Shared by dust, drips and rain on the glass, so they catch the beam. */
export const beam = {
  uTorchPos: { value: new THREE.Vector3() }, uTorchDir: { value: new THREE.Vector3(0, 0, -1) }, uTorchCol: { value: new THREE.Color(0, 0, 0) }, uHit: { value: 4 }, uTime: { value: 0 },
  uAmbient: { value: new THREE.Color(0, 0, 0) },
};
export const beamGLSL = /* glsl */`
uniform vec3 uTorchPos, uTorchDir, uTorchCol, uAmbient; uniform float uHit, uTime;
// torch light arriving at a point in the air (no shadow)
vec3 torchAt( vec3 p ) {
	vec3 d = p - uTorchPos; float d2 = dot( d, d ) + 0.02, c = dot( d, uTorchDir ) * inversesqrt( d2 );
	float t = sqrt( max( 0.0, 1.0 - c * c ) ) / max( c, 0.01 ) / ${TAN.toFixed(4)};
	return uTorchCol * ( step( 0.0, c ) * ( 0.8 * exp( - t * t * 40.0 ) + 0.30 * exp( - t * t * 8.0 ) + 0.09 * smoothstep( 0.95, 0.45, t ) ) / d2 );
}`;

/** Distance to the first solid thing along a ray: 2D boxes with heights, floor and ceiling. Allocates nothing. */
export const hit = { d: 0, x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, kind: 0 };       // kind 0 floor, 1 ceiling, 2 wall or prop
export function castRay(colliders, ox, oy, oz, dx, dy, dz, max = 24) {
  let best = max, nx = -dx, ny = -dy, nz = -dz, kind = 2;
  if (dy < -1e-4) { const t = -oy / dy; if (t < best) { best = t; nx = 0; ny = 1; nz = 0; kind = 0; } }
  const ix = 1 / (Math.abs(dx) < 1e-6 ? 1e-6 : dx), iz = 1 / (Math.abs(dz) < 1e-6 ? 1e-6 : dz);
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i]; if (!(c.maxx > c.minx)) continue;
    let ax = (c.minx - ox) * ix, bx = (c.maxx - ox) * ix, az = (c.minz - oz) * iz, bz = (c.maxz - oz) * iz;
    if (ax > bx) { const s = ax; ax = bx; bx = s; } if (az > bz) { const s = az; az = bz; bz = s; }
    const n = ax > az ? ax : az, f = bx < bz ? bx : bz;
    if (n > f || n < 0.02 || n >= best) continue;
    const y = oy + dy * n, h = c.h ?? 4;
    if (y > h) { if (dy < 0) { const t = (h - oy) / dy; if (t > n && t < f && t < best) { best = t; nx = 0; ny = 1; nz = 0; kind = 2; } } continue; }
    best = n; kind = 2; ny = 0; if (ax > az) { nx = -Math.sign(dx); nz = 0; } else { nx = 0; nz = -Math.sign(dz); }
  }
  if (dy > 1e-4) { const id = roomAt(ox + dx * best, oz + dz * best) ?? roomAt(ox, oz), t = ((id ? rooms[id].h : 3.1) - oy) / dy; if (t < best) { best = t; nx = 0; ny = -1; nz = 0; kind = 1; } }
  hit.d = best; hit.x = ox + dx * best; hit.y = oy + dy * best; hit.z = oz + dz * best; hit.nx = nx; hit.ny = ny; hit.nz = nz; hit.kind = kind;
  return hit;
}

const POWER = 94;                               // candela on the axis: 2 m is bright, 14 m is a rumour
const FRESH = [1.0, 0.80, 0.545], TIRED = [1.0, 0.50, 0.17];

export function createTorch(ctx, { quality }) {
  const { scene, camera } = ctx;
  const spot = new THREE.SpotLight(0xffffff, 0, 26, ANGLE, 0.08, 2);
  const lamp = spot.map = makeCookie(quality.tier === 'low' ? 256 : 512); spot.castShadow = true; spot.name = 'torch';
  const sh = spot.shadow; sh.mapSize.set(quality.shadowSize, quality.shadowSize); sh.camera.near = 0.16; sh.camera.far = 26;
  sh.bias = quality.shadowSize >= 2048 ? -0.00035 : -0.0007; sh.normalBias = 0.018; sh.radius = quality.shadowSize >= 2048 ? 3.2 : quality.shadowSize >= 1024 ? 2.2 : 1.5; sh.autoUpdate = false; sh.needsUpdate = true;
  scene.add(spot, spot.target);

  // Beam in the air: the back of an open cone, shaded with the light a ray collects on its way through. One draw call, no depth test, stops at the hit.
  let cone = null;
  if (quality.tier !== 'low') {
    const L = 7, g = new THREE.CylinderGeometry(0.05, L * TAN * 0.8, L, 20, 1, false); g.translate(0, -L / 2, 0); g.rotateX(Math.PI / 2);   // apex at 0, opens to -z
    cone = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: beam, side: THREE.BackSide, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
      vertexShader: 'varying vec3 vW; void main() { vec4 w = modelMatrix * vec4( position, 1.0 ); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: beamGLSL + /* glsl */`
varying vec3 vW;
void main() {
	vec3 r = normalize( vW - cameraPosition ); vec3 sum = vec3( 0.0 );
	float s = 0.7;
	for ( int i = 0; i < 6; i ++ ) {
		vec3 p = cameraPosition + r * s;
		float smoke = 0.7 + 0.3 * sin( p.x * 2.1 + uTime * 0.31 + sin( p.z * 1.7 + uTime * 0.23 ) ) * sin( p.y * 3.3 - uTime * 0.17 + p.z * 0.9 );
		sum += torchAt( p ) * ( smoke * s * 0.4 * smoothstep( 0.05, 1.1, dot( p - uTorchPos, p - uTorchPos ) ) * smoothstep( uHit, uHit * 0.72, s ) );
		s *= 1.45;
	}
	gl_FragColor = vec4( sum * 0.0008, 1.0 );
}` }));
    cone.frustumCulled = false; cone.renderOrder = 50; cone.name = 'torch-beam'; cone.castShadow = false; scene.add(cone);
  }

  const q = new THREE.Quaternion(), qc = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ'), pos = new THREE.Vector3(), dir = new THREE.Vector3(), aim = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  let yaw = 0, pitch = 0, lx = 0, ly = 0, vx = 0, vy = 0, first = true, lit = 0, t = 0, dip = 0, dipT = 1, level = 0, bd = 3, bi = 0;
  const col = new THREE.Color(), bn = new THREE.Vector3(0, 1, 0), bp = new THREE.Vector3(), bc = new THREE.Vector3();
  const wave = (a, b) => Math.sin(t * a + b) * 0.6 + Math.sin(t * a * 2.17 + b * 3.1) * 0.4;

  const torch = {
    spot, cone, pos, dir, get level() { return level; }, hitDistance: 4,
    /** given: the player's own 0..1 level when it has one (player.torchLevel), so lamp and interface stutter together; on: does the player want light; cut 0..1: multiplied in (blackout, scares); nerves 0..1 */
    update(dt, on, battery, cut, nerves, given) {
      t += dt; camera.updateWorldMatrix(true, false);
      camera.matrixWorld.decompose(pos, qc, aim);
      // The hand follows the eyes a moment late and overshoots a little.
      e.setFromQuaternion(qc); let dy = e.y - yaw; if (dy > Math.PI) dy -= Math.PI * 2; if (dy < -Math.PI) dy += Math.PI * 2; let dp = e.x - pitch; yaw = e.y; pitch = e.x;
      if (first || Math.abs(dy) > 1) { dy = dp = 0; lx = ly = vx = vy = 0; first = false; }
      lx -= dy; ly -= dp;
      for (let i = 0, n = Math.max(1, Math.ceil(dt / 0.012)), h = dt / n; i < n; i++) { vx += (-150 * lx - 17 * vx) * h; vy += (-150 * ly - 17 * vy) * h; lx += vx * h; ly += vy * h; }
      lx = Math.max(-0.3, Math.min(0.3, lx)); ly = Math.max(-0.22, Math.min(0.22, ly));
      const shake = 0.0022 + 0.007 * nerves;
      e.set(pitch + ly + wave(1.3, 0) * 0.004 + wave(7.3, 1) * shake, yaw + lx + wave(0.9, 2) * 0.005 + wave(6.1, 4) * shake, 0);
      q.setFromEuler(e);
      aim.copy(HAND); aim.y += wave(1.1, 5) * 0.004; pos.add(aim.applyQuaternion(qc));
      dir.set(-HAND.x / 7, -HAND.y / 7, -1).normalize().applyQuaternion(q);

      // Filament and battery
      const tired = 1 - smooth(0, 0.4, battery), low = battery < 0.15 ? 1 - battery / 0.15 : 0;
      if ((dipT -= dt) < 0) { if (dip > 0) { dip = 0; dipT = 0.05 + Math.random() * (low ? 1.6 - low : 9); } else { dip = low ? 0.35 + 0.6 * Math.random() : Math.random() < 0.25 ? 0.12 : 0; dipT = 0.03 + Math.random() * (0.05 + 0.18 * low); } }
      if (given !== undefined && low) dip = 0;
      const want = on && battery > 0 ? (given !== undefined ? given * (1 - 0.35 * tired) : (1 - 0.72 * tired) * (1 - 0.05 * low * (1 + wave(23, 0)))) * (1 - dip) * (1 - cut) : 0;
      lit += (want - lit) * (1 - Math.exp(-dt * (want > lit ? 34 : 22)));
      if (lit < 0.002) lit = 0; level = lit;
      const cool = Math.max(tired * 0.75, 1 - smooth(0, 0.85, lit));             // a dim filament is an orange one
      col.setRGB(FRESH[0], FRESH[1] + (TIRED[1] - FRESH[1]) * cool, FRESH[2] + (TIRED[2] - FRESH[2]) * cool);

      spot.position.copy(pos); spot.target.position.copy(pos).add(dir); spot.color.copy(col); spot.intensity = POWER * lit;
      sh.needsUpdate = lit > 0 || !sh.map;          // the map must exist before the first draw, even with the torch off
      spot.updateMatrixWorld(); spot.target.updateMatrixWorld();

      // Bounce: most of the light lands on one patch, and that patch lights the room.
      const c = ctx.level?.colliders, r = castRay(c ?? none, pos.x, pos.y, pos.z, dir.x, dir.y, dir.z);
      const k = 1 - Math.exp(-dt * 16); bd += (r.d - bd) * k; torch.hitDistance = r.d;
      // Looking down a long corridor the axis lands far away, but the spill has already hit the walls beside you: keep the glow within 4.5 m.
      const far = r.d > 4.5, rd = far ? 4.5 : r.d, off = far ? 0 : Math.min(0.35, 0.05 + r.d * 0.1);
      aim.set(pos.x + dir.x * rd + r.nx * off, Math.max(0.12, pos.y + dir.y * rd + r.ny * off), pos.z + dir.z * rd + r.nz * off); if (bp.distanceToSquared(aim) > 16) bp.copy(aim); else bp.lerp(aim, k);
      aim.set(r.nx, r.ny, r.nz); if (far) aim.set(-dir.x, 0.4, -dir.z); bn.lerp(aim, k);
      const a = far ? 0.24 : r.kind === 0 ? 0.20 : r.kind === 1 ? 0.42 : 0.38; bi += (a - bi) * k;       // floor drinks light, plaster gives it back
      bounce[0] = bp.x; bounce[1] = bp.y; bounce[2] = bp.z; bounce[3] = 0.05 + Math.min(bd, 5) ** 2 * 0.10;
      const p = lit * bi * 9.0; bounce[4] = p * col.r * 0.96; bounce[5] = p * col.g; bounce[6] = p * col.b * 0.92;
      bounce[8] = bn.x; bounce[9] = bn.y; bounce[10] = bn.z;

      beam.uTorchPos.value.copy(pos); beam.uTorchDir.value.copy(dir); beam.uTorchCol.value.copy(col).multiplyScalar(POWER * lit); beam.uHit.value = Math.max(0.5, bd); beam.uTime.value = t % 3600;
      if (cone) { cone.visible = lit > 0; if (lit > 0) { cone.position.copy(pos); cone.quaternion.copy(q); } }
    },
  };
  const none = [], plain = flatCookie();
  let lent = false;
  Object.defineProperty(torch, 'flashing', { get: () => lent });
  /** With the torch off, its shadow map is idle: lightning borrows it, so beds and people throw real shadows across the ward. */
  torch.lendToSky = (w, flash) => {
    if (!w) { if (lent) { lent = false; spot.map = lamp; spot.angle = ANGLE; spot.penumbra = 0.08; sh.camera.near = 0.16; } return; }
    if (!lent) { lent = true; spot.map = plain; spot.angle = 1.12; spot.penumbra = 0.7; sh.camera.near = 0.3; }
    spot.position.set(w.x + w.nx * 0.16, w.y + 0.25, w.z + w.nz * 0.16); spot.target.position.set(w.x + w.nx * 5, 0.55, w.z + w.nz * 5);
    spot.color.setRGB(0.82, 0.93, 1.1); spot.intensity = 26 * flash; sh.needsUpdate = true; spot.updateMatrixWorld(); spot.target.updateMatrixWorld();
  };
  return torch;
}

// Cheap cloth: a few chains of points per garment, pulled back to their sewn shape, pushed out by the legs and the back.
// Points live in world space, so walking, turning and stopping swing the skirt and veil by themselves.
import { Quaternion, Vector3 } from 'three';

const d0 = new Vector3(), d1 = new Vector3(), v0 = new Vector3(), v1 = new Vector3(), v2 = new Vector3(), q0 = new Quaternion(), q1 = new Quaternion(), qp = new Quaternion();

/** rig: { bone(name), rest: Map name -> Vector3 (model space) }. spec: { base, names: [[bone names per chain]], end: is the last name only an end marker, stiff: [..], drag, hang: 0 = turns with the base bone, 1 = always hangs upright, behind: metres its lower points stay behind that bone, lay: a bone whose back the cloth lies on instead of the base } */
export function createChains(rig, spec) {
  const base = rig.bone(spec.base), lay = spec.lay ? rig.bone(spec.lay) : null, baseRest = rig.rest.get(spec.base), chains = spec.names.map(ns => {
    const bones = ns.map(n => rig.bone(n)), rest = ns.map(n => rig.rest.get(n).clone().sub(baseRest));
    if (!spec.end) { const a = rest[rest.length - 1], b = rest[rest.length - 2]; rest.push(a.clone().multiplyScalar(2).sub(b)); }
    const dir = [], len = []; for (let i = 0; i < rest.length - 1; i++) { dir.push(rest[i + 1].clone().sub(rest[i])); len.push(dir[i].length()); dir[i].normalize(); }
    const m = rest[rest.length - 1], out = new Vector3(m.x, 0, m.z + (spec.centre ?? 0)).normalize();
    return { bones, rest, dir, len, out, p: rest.map(() => new Vector3()), o: rest.map(() => new Vector3()), live: spec.end ? bones.length - 1 : bones.length };
  });
  const frame = new Quaternion(), baseQ = new Quaternion(), baseP = new Vector3(), yawQ = new Quaternion(), layP = new Vector3(), layN = new Vector3();
  let fresh = true, sz = 1;
  const at = (ch, j) => { v1.copy(ch.rest[j]); if (sz !== 1) v1.sub(ch.rest[0]).multiplyScalar(sz).add(ch.rest[0]); return v1.applyQuaternion(frame).add(baseP); };

  /** capsules: [{a: Vector3, b: Vector3, r}] in world space. */
  function update(dt, yaw, capsules, wind = 0, time = 0, size = 1) {      // size < 1 gathers the cloth up when she crouches, so it never piles on the floor
    dt = Math.min(dt, 0.04); sz = size;
    base.matrixWorld.decompose(baseP, baseQ, v2);
    yawQ.set(0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)); if (lay) { lay.matrixWorld.decompose(layP, frame, v1); layN.set(0, 0, 1).applyQuaternion(frame); base.matrixWorld.decompose(baseP, baseQ, v2); } else frame.copy(baseQ); frame.slerp(yawQ, spec.hang);
    const keep = Math.exp(-spec.drag * dt), g = -9.8 * spec.gravity * dt * dt;
    for (let c = 0; c < chains.length; c++) {
      const ch = chains[c], n = ch.p.length; if (spec.fits) ch.bones[0].scale.setScalar(size);
      ch.p[0].copy(ch.rest[0]).applyQuaternion(baseQ).add(baseP);
      if (fresh) for (let j = 1; j < n; j++) { ch.p[j].copy(at(ch, j)); ch.o[j].copy(ch.p[j]); }
      for (let j = 1; j < n; j++) {
        const p = ch.p[j], o = ch.o[j];
        v0.copy(p).sub(o).multiplyScalar(keep); const m = v0.length(); if (m > 0.35) v0.multiplyScalar(0.35 / m);
        o.copy(p); p.add(v0); p.y += g; if (wind) { p.x += Math.sin(time * 1.7 + c + j) * wind * dt; p.z += Math.cos(time * 1.3 + c * 2 + j) * wind * dt; }
        at(ch, j); const k = 1 - Math.exp(-spec.stiff[Math.min(j - 1, spec.stiff.length - 1)] * dt); p.lerp(v1, k);
      }
      for (let it = 0; it < 2; it++) for (let j = 1; j < n; j++) {
        const p = ch.p[j];
        if (spec.hull) {                                       // a skirt encloses the legs: no point may be further in than the outermost leg on its side
          d0.copy(ch.out).applyQuaternion(yawQ); let far = -1e9;
          for (let i = 0; i < capsules.length; i++) { const s = capsules[i]; if (i % 2 && p.y > s.a.y + 0.05) continue;       /* above the knee only the thigh counts */ const h = s.a.y - s.b.y, t = Math.abs(h) < 1e-3 ? 0 : Math.max(0, Math.min(1, (s.a.y - p.y) / h)); far = Math.max(far, (s.a.x + (s.b.x - s.a.x) * t) * d0.x + (s.a.z + (s.b.z - s.a.z) * t) * d0.z + s.r); }
          const e = far - (p.x * d0.x + p.z * d0.z); if (e > 0) { p.x += d0.x * e; p.z += d0.z * e; }
        } else for (let i = 0; i < capsules.length; i++) {      // the back
          const s = capsules[i];
          v0.copy(s.b).sub(s.a); const t = Math.max(0, Math.min(1, v1.copy(p).sub(s.a).dot(v0) / v0.lengthSq())); v1.copy(s.a).addScaledVector(v0, t); v0.copy(p).sub(v1); const l = v0.length();
          if (l < s.r && l > 1e-5) p.addScaledVector(v0, (s.r - l) / l);
        }
        if (spec.behind && j > 1) { const e = spec.behind - (v0.copy(p).sub(layP).dot(layN)); if (e > 0) p.addScaledVector(layN, e); }      // never through the neck to the front
        if (p.y < 0.03) p.y = 0.03;
        v0.copy(p).sub(ch.p[j - 1]); const l = v0.length(); if (l > 1e-5) p.addScaledVector(v0, (ch.len[j - 1] * size - l) / l);
      }
    }
    // neighbours share some of the movement, so a ring of chains moves as one cloth
    if (spec.link && !fresh) for (let j = 1; j < chains[0].p.length; j++) for (let c = 0; c < chains.length; c++) {
      if (!spec.ring && c === chains.length - 1) break;
      const a = chains[c], b = chains[(c + 1) % chains.length]; v0.copy(b.p[j]).sub(a.p[j]); v1.copy(b.rest[j]).sub(a.rest[j]).applyQuaternion(frame); const want = v1.length(), l = v0.length();
      const e = (l - Math.max(want * 0.8, Math.min(want * 1.22, l))) * 0.5 * spec.link; if (l > 1e-5 && e) { a.p[j].addScaledVector(v0, e / l); b.p[j].addScaledVector(v0, -e / l); }
    }
    fresh = false;
    for (let c = 0; c < chains.length; c++) {
      const ch = chains[c]; qp.copy(baseQ);
      for (let j = 0; j < ch.live; j++) {
        d0.copy(ch.dir[j]).applyQuaternion(frame); d1.copy(ch.p[j + 1]).sub(ch.p[j]).normalize();
        q0.setFromUnitVectors(d0, d1).multiply(frame);              // world orientation of this piece
        ch.bones[j].quaternion.copy(q1.copy(qp).invert().multiply(q0)); qp.copy(q0);
      }
    }
  }
  return { update, reset() { fresh = true; }, chains };
}

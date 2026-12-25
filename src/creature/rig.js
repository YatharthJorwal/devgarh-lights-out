// Bone helpers. Every bone has an unrotated rest pose, so rotations read in body axes:
// she faces -z, her left is -x. x+ lifts a hanging arm or leg forward and leans the spine back; y+ turns left; z+ tilts to her left.
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';

const a = new Vector3(), b = new Vector3(), c = new Vector3(), m = new Matrix4(), q = new Quaternion(), pq = new Quaternion(), P0 = new Vector3(), P1 = new Vector3(), S = new Vector3(), X = new Vector3(), Y = new Vector3(), Z = new Vector3();
const frame = (out, dir, pole) => { Y.copy(dir).normalize(); X.crossVectors(Y, pole).normalize(); Z.crossVectors(X, Y); return out.setFromRotationMatrix(m.makeBasis(X, Y, Z)); };

export function createRig(root) {
  const bones = new Map(), rest = new Map();
  root.traverse(o => { if (o.isBone) bones.set(o.name, o); });
  const walk = (o, p) => { const w = p.clone().add(o.position); rest.set(o.name, w); for (const k of o.children) if (k.isBone) walk(k, w); };
  walk(bones.get('hips'), new Vector3());
  const bone = n => { const o = bones.get(n); if (!o) throw new Error('no bone ' + n); return o; };

  /** Two-bone limb. rest frames are worked out once; solve() puts the end bone at `target` (world) with the joint bending towards `pole` (world direction). */
  function limb(up, mid, end, poleRest) {
    const A = bone(up), B = bone(mid), E = bone(end), ra = rest.get(up), rb = rest.get(mid), re = rest.get(end);
    const l1 = ra.distanceTo(rb), l2 = rb.distanceTo(re), pr = new Vector3(...poleRest);
    const f1 = frame(new Quaternion(), a.copy(rb).sub(ra), pr).invert(), f2 = frame(new Quaternion(), a.copy(re).sub(rb), pr).invert();
    const kA = new Quaternion(), kB = new Quaternion(), w = new Quaternion(), w2 = new Quaternion();
    return {
      length: l1 + l2, up: A, mid: B, end: E,
      solve(target, pole, weight = 1) {
        kA.copy(A.quaternion); kB.copy(B.quaternion);
        A.parent.updateWorldMatrix(true, false); A.parent.matrixWorld.decompose(c, pq, S); P0.copy(A.position).applyMatrix4(A.parent.matrixWorld);
        a.copy(target).sub(P0); let d = a.length(); const max = (l1 + l2) * 0.997; if (d > max) { a.multiplyScalar(max / d); d = max; } if (d < 0.05) d = 0.05; a.normalize();
        const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
        b.copy(pole).addScaledVector(a, -pole.dot(a)); if (b.lengthSq() < 1e-6) b.set(0, 0, 1); b.normalize();
        P1.copy(P0).addScaledVector(a, x).addScaledVector(b, h);                                             // knee or elbow
        frame(w, c.copy(P1).sub(P0), b).multiply(f1); A.quaternion.copy(q.copy(pq).invert().multiply(w));
        c.copy(P0).addScaledVector(a, d).sub(P1); frame(w2, c, b).multiply(f2); B.quaternion.copy(q.copy(w).invert().multiply(w2));
        if (weight < 1) { A.quaternion.slerp(kA, 1 - weight); B.quaternion.slerp(kB, 1 - weight); }
      },
    };
  }
  return { bones, rest, bone, limb };
}

/** A pose is a flat array of x,y,z angles for the listed bones. */
export class PoseMixer {
  constructor(rig, names) { this.names = names; this.ix = new Map(names.map((n, i) => [n, i * 3])); this.b = names.map(n => rig.bone(n)); const n = names.length * 3; this.target = new Float32Array(n); this.now = new Float32Array(n); this.add = new Float32Array(n); this.vel = new Float32Array(n); this.e = new Euler(); }
  compile(def, base) { const out = base ? Float32Array.from(base) : new Float32Array(this.names.length * 3); for (const k in def) { const i = this.ix.get(k); if (i === undefined) throw new Error('pose bone ' + k); const v = def[k]; out[i] = v[0]; out[i + 1] = v[1]; out[i + 2] = v[2]; } return out; }
  /** Critically damped move towards the target, then add this frame's extras. */
  apply(dt, rate, snap) {
    const { target: t, now, add, vel, b, e } = this;
    for (let i = 0; i < now.length; i++) { if (snap) { now[i] = t[i]; vel[i] = 0; } else { const w = rate, x = now[i] - t[i], y = (vel[i] + w * x) * dt, k = Math.exp(-w * dt); vel[i] = (vel[i] - w * y) * k; now[i] = t[i] + (x + y) * k; } }
    for (let i = 0; i < b.length; i++) { const k = i * 3; b[i].quaternion.setFromEuler(e.set(now[k] + add[k], now[k + 1] + add[k + 1], now[k + 2] + add[k + 2], 'YXZ')); }
    add.fill(0);
  }
  plus(n, x, y = 0, z = 0) { const i = this.ix.get(n); this.add[i] += x; this.add[i + 1] += y; this.add[i + 2] += z; }
}

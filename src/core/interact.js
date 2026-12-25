// Registry of things the player can use. Props, doors and the director register here; the player queries it.
import { Vector3 } from 'three';
const tmp = new Vector3();
export class Interactables {
  constructor() { this.items = new Map(); }
  /** {id, position:Vector3 (or ()=>Vector3), radius=1.9, prompt:()=>string, enabled:()=>bool, use:(ctx)=>void, hold?:seconds} */
  add(it) { this.items.set(it.id, { radius: 1.9, enabled: () => true, ...it }); return it.id; }
  remove(id) { this.items.delete(id); }
  /** Best target in front of the camera, or null. losFn(from,to)=>bool is optional. */
  best(camPos, camDir, losFn) {
    let win = null, score = 0.72;
    for (const it of this.items.values()) {
      if (!it.enabled()) continue;
      const p = typeof it.position === 'function' ? it.position() : it.position;
      const d = tmp.copy(p).sub(camPos), len = d.length();
      if (len > it.radius) continue;
      const dot = len < 0.35 ? 1 : d.multiplyScalar(1 / len).dot(camDir);
      if (dot > score && (!losFn || losFn(camPos, p))) { score = dot; win = it; }
    }
    return win;
  }
}

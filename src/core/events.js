// Tiny event bus. Event names are listed in CONTRACT.md.
export class Events {
  constructor() { this.m = new Map(); }
  on(n, f) { (this.m.get(n) ?? this.m.set(n, new Set()).get(n)).add(f); return () => this.off(n, f); }
  off(n, f) { this.m.get(n)?.delete(f); }
  emit(n, d) { this.m.get(n)?.forEach(f => { try { f(d); } catch (e) { console.error('event', n, e); } }); }
}

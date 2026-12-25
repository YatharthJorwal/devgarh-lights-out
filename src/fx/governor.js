// Decides when to draw fewer pixels. Slow to act, slower to undo, and it remembers what did not work.
//  - acts only after about half a second of clearly slow frames, then waits for the result
//  - if four steps down did not help (a screen can only show 60 or 30, so one step may not), pixels were not the problem (a 30 fps battery saver, a busy CPU): it goes back and leaves things alone
//  - a step up that fails is not tried again for a minute, then two, then four
export class Governor {
  constructor(steps, apply) { this.steps = steps; this.apply = apply; this.step = 0; this.avg = 16; this.changes = 0; this.span = 3600; this.reset(); }
  reset(hold = 90) { this.hold = hold; this.bad = this.good = 0; this.best = 0; this.forgive = 0; this.raised = 0; this.lock = 0; this.from = -1; this.was = 0; this.fails = 0; this.patience = 3600; }
  go(n) { n = Math.min(this.steps.length - 1, Math.max(0, n)); this.bad = this.good = 0; this.hold = 50; if (n === this.step) return; this.step = n; this.changes++; this.apply(this.steps[n]); }
  tick(ms) {
    if (!(ms > 1 && ms < 250)) return;                    // hidden tab, first frame
    this.avg += (Math.min(ms, 100) - this.avg) * 0.06;
    if (this.forgive > 0 && --this.forgive === 0) this.best = 0;
    if (this.raised > 0) this.raised--;
    if (this.hold > 0) { this.hold--; return; }
    if (this.lock > 0) { this.lock--; return; }
    if (this.from >= 0 && !this.judged) {                 // first look after a step down
      this.judged = true;
      if (this.avg < this.was * 0.93) this.from = -1;
      else if (++this.fails >= 4 || this.step === this.steps.length - 1) { const back = this.from; this.from = -1; this.fails = 0; this.go(back); this.lock = this.patience; this.patience *= 5; return; }
    }
    if (this.avg > 24) { this.bad++; this.good = 0; } else if (this.avg < 18.2) { this.good++; this.bad = 0; } else { if (this.bad > 0) this.bad--; this.good = 0; }
    if (this.bad > 25 && this.step < this.steps.length - 1) {
      if (this.raised > 0) { this.best = this.step + 1; this.forgive = this.span; this.span = Math.min(this.span * 2, 60000); }
      if (this.from < 0) { this.from = this.step; this.fails = 0; this.was = this.avg; } this.judged = false;
      this.go(this.step + (this.avg > 40 ? 2 : 1));
    } else if (this.good > 420 && this.step > this.best) { this.go(this.step - 1); this.raised = 700; this.from = -1; }
  }
}

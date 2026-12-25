// The WebAudio graph: loading, voices, buses, reverb, limiter. Knows nothing about the game's rules (that is ../audio.js).
import { loadAudioData } from '../core/assets.js';
import { bank, PAD } from './bank.js';
import { spec, first, late } from './mix.js';
import { impulse, wetOf } from './rooms.js';

export const dB = x => Math.pow(10, x / 20);
const CLEAR = 19000, MUFFLED = 620;       // low-pass in the open, and through a wall
const NOOP = { playing: false, setVolume() {}, setPosition() {}, setRate() {}, stop() {} };

export function createEngine({ tier, volume, ac: given }) {
  const AC = window.AudioContext || window.webkitAudioContext;
  let ac = given ?? null;
  try { ac ??= new AC({ latencyHint: 'interactive' }); } catch (e) { console.warn('audio: no WebAudio, playing silent', e); }
  const cap = { low: { voices: 14, hrtf: 3 }, medium: { voices: 22, hrtf: 7 }, high: { voices: 36, hrtf: 16 } }[tier] ?? { voices: 22, hrtf: 7 };
  const buffers = new Map(), pending = new Map(), voices = new Set();
  const listener = { x: 0, y: 1.6, z: 0 };
  let hrtf = 0, unlocked = !!given, occlude = null;
  if (!ac) return { ac: null, dead: true, play: () => NOOP, loop: () => NOOP, ensure() {}, NOOP, listener, voices };

  /* ---------- buses ---------- */
  const G = (v, to) => { const g = ac.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
  const F = (type, f, to, q = 0.707) => { const b = ac.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(to); return b; };
  const out = G(volume, ac.destination);
  // Safety: a fast limiter, then a curve that cannot pass -1 dBFS. The compressor adds make-up gain by itself; TRIM takes it back.
  const clip = ac.createWaveShaper(); { const n = 2049, c = new Float32Array(n), top = 0.89, knee = 0.7; for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1, a = Math.abs(x); c[i] = Math.sign(x) * (a < knee ? a : knee + (top - knee) * Math.tanh((a - knee) / (top - knee))); } clip.curve = c; }
  clip.connect(out);
  const trim = G(dB(-4.0), clip), lim = ac.createDynamicsCompressor();
  lim.threshold.value = -8; lim.knee.value = 4; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.14; lim.connect(trim);
  const master = G(1, F('highpass', 24, lim));
  const deaf = F('lowpass', CLEAR, master, 0.5), ears = G(1, deaf);              // everything the character hears: goes dull after a blow
  const muffle = F('lowpass', CLEAR, ears, 0.5), box = G(1, muffle);             // the world as heard from inside a locker
  const buses = { world: G(1, box), amb: G(1, box), sky: G(1, F('lowpass', 5200, box, 0.4)), self: G(1, ears), music: G(1, master), fx: G(1, master) };

  /* ---------- reverb: two convolvers, crossfaded when the room class changes ---------- */
  const send = G(1), wetBus = G(1, box); send.channelCount = 1; send.channelCountMode = 'explicit';
  const slot = () => { const i = G(0), c = ac.createConvolver(), o = G(0, wetBus); c.normalize = false; send.connect(i); i.connect(c); c.connect(o); return { i, c, o, cls: null }; };
  const slots = [slot(), slot()]; let cur = 0;
  function setSpace(cls, t = 0.5) {
    if (slots[cur].cls === cls) return;
    const now = ac.currentTime, a = slots[cur]; cur ^= 1; const b = slots[cur];
    if (b.cls !== cls) { b.c.buffer = impulse(ac, cls, tier === 'low'); b.cls = cls; }
    for (const [s, v] of [[a, 0], [b, 1]]) { ramp(s.i.gain, v, t * 0.5, now); ramp(s.o.gain, v * wetOf(s.cls ?? cls), t, now); }
  }
  function ramp(p, v, t, now = ac.currentTime) { p.cancelScheduledValues(now); if (t <= 0.001) p.setValueAtTime(v, now); else p.setTargetAtTime(v, now, t / 3); }

  /* ---------- files ---------- */
  // Weak phones decode at 24 kHz: half the memory, and their speakers lose nothing. Old Safari has callbacks only, and may refuse the rate.
  let small = null; if (tier === 'low' && !given) try { small = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 1, 24000); } catch { small = null; }
  const decode = data => new Promise((ok, no) => { const p = (small ?? ac).decodeAudioData(data, ok, no); p?.then?.(ok, no); });
  function onsets(buf, slots, soft) {       // decoders disagree about mp3 start delay, so find where each variant really begins
    const d = buf.getChannelData(0), sr = buf.sampleRate;
    return slots.map(([at, len]) => {
      const a = Math.floor(at * sr), b = Math.min(d.length, Math.ceil((at + len + 0.055) * sr)); let top = 0;
      for (let i = a; i < b; i += 2) { const v = Math.abs(d[i]); if (v > top) top = v; }
      let i = a; const th = top * (soft ? 0.006 : 0.03); while (i < b && Math.abs(d[i]) < th) i++;
      const s = Math.max(a, i - Math.round(0.0012 * sr)); return [s / sr, Math.max(0.02, (b - s) / sr)];
    });
  }
  const SOFT = /breath|creak|stinger_soft|thunder_far|wheelchair|paper|whisper/;
  function ensure(name) {
    if (buffers.has(name) || !bank[name]) return Promise.resolve(buffers.get(name));
    if (!pending.has(name)) pending.set(name, loadAudioData(`assets/audio/${name}.mp3`).then(decode).then(buf => {
      const m = bank[name], r = { buf, lu: m.lu, slots: m.slots ? onsets(buf, m.slots, SOFT.test(name)) : null, loop: m.loop ?? m.cycle ?? 0, last: -1 };
      buffers.set(name, r); return r;
    }).catch(e => { console.warn('audio: skipped', name, e?.message ?? e); return null; }));    // a missing file is a silent one
    return pending.get(name);
  }
  async function preload() {
    const rest = Object.keys(bank).filter(n => !first.includes(n) && !late.includes(n)), q = [...first, ...rest];
    const worker = async () => { while (q.length) await ensure(q.shift()); };
    await Promise.all([worker(), worker(), worker(), worker()]);
  }

  /* ---------- voices ---------- */
  class Voice {
    constructor(name, s, pos, vol, rate, loop) {
      this.name = name; this.s = s; this.vol = vol; this.rate = rate; this.loop = loop; this.t0 = ac.currentTime; this.playing = true; this.src = null; this.occ = 0; this.pos = null; this.fadeIn = 0;
      this.gain = G(0); this.lp = null; this.pan = null; this.snd = null;
      if (pos) {
        this.pos = { x: pos.x, y: pos.y || 0.05, z: pos.z };
        this.lp = F('lowpass', CLEAR, this.gain, 0.5);
        const p = this.pan = ac.createPanner(); this.h = hrtf < cap.hrtf && s.prio > 1; if (this.h) hrtf++;
        p.panningModel = this.h ? 'HRTF' : 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = s.ref; p.rolloffFactor = s.roll; p.maxDistance = 60;
        this.place(0); this.gain.connect(p); p.connect(buses[s.bus]);
      } else { this.gain.connect(buses[s.bus]); }
      if (s.send) { this.snd = G(0, send); (pos ? this.lp : this.gain).connect(this.snd); }
      this.head = this.lp ?? this.gain;
      voices.add(this);
    }
    begin(r, when, offset) {
      if (!this.playing) return this;
      const src = this.src = ac.createBufferSource(); src.buffer = r.buf; src.playbackRate.value = this.rate; src.connect(this.head);
      this.unit = dB(this.s.level - r.lu);
      if (this.loop) {
        const a = r.slots ? r.slots[0][0] : PAD; src.loop = true; src.loopStart = a; src.loopEnd = a + r.loop; src.start(when, a + offset * r.loop);
      } else {
        let k = Math.floor(Math.random() * r.slots.length); if (k === r.last && r.slots.length > 1) k = (k + 1) % r.slots.length; r.last = k;    // never the same step twice
        src.start(when, r.slots[k][0], r.slots[k][1]);
      }
      this.end = this.loop ? Infinity : when + r.slots[r.last][1] / this.rate;
      src.onended = () => this.free();
      this.t0 = when; this.occ = this.pos && occlude ? occlude(this.pos) : 0; this.apply(this.fadeIn, when, true);
      return this;
    }
    apply(t, now = ac.currentTime, start = false) {
      const v = this.unit === undefined ? 0 : this.vol * this.unit, o = this.occ;
      if (start && t <= 0.001) { this.gain.gain.setValueAtTime(v * (1 - 0.55 * o), now); } else ramp(this.gain.gain, v * (1 - 0.55 * o), t, now);
      if (this.lp) ramp(this.lp.frequency, CLEAR * Math.pow(MUFFLED / CLEAR, o), start ? 0 : Math.max(t, 0.12), now);
      if (this.snd) {                                                               // reverb falls off slower than the direct sound: far = wetter
        let k = 1; if (this.pos) { const d = Math.max(this.s.ref, this.dist()); k = v * this.s.ref / (this.s.ref + this.s.roll * 0.5 * (d - this.s.ref)); }
        ramp(this.snd.gain, k * this.s.send, start ? 0 : Math.max(t, 0.1), now);
      }
    }
    dist() { return Math.hypot(this.pos.x - listener.x, this.pos.y - listener.y, this.pos.z - listener.z); }
    place(t) { const p = this.pan, q = this.pos; if (p.positionX) { if (t) { const n = ac.currentTime; p.positionX.setTargetAtTime(q.x, n, t); p.positionY.setTargetAtTime(q.y, n, t); p.positionZ.setTargetAtTime(q.z, n, t); } else { p.positionX.value = q.x; p.positionY.value = q.y; p.positionZ.value = q.z; } } else p.setPosition(q.x, q.y, q.z); }
    refresh() { if (this.pos && occlude) { this.occ += (occlude(this.pos) - this.occ) * 0.7; this.apply(0.15); } }
    setVolume(v, t = 0.1) { if (Math.abs(v - this.vol) < 1e-4) return; this.vol = v; this.apply(t); }
    setPosition(p) { if (!this.pos || !p) return; this.pos.x = p.x; this.pos.y = p.y || 0.05; this.pos.z = p.z; this.place(0); }
    setRate(r, t = 0.2) { this.rate = r; if (this.src) ramp(this.src.playbackRate, r, t); }
    stop(fade = 0.08) {
      if (!this.playing) return; this.playing = false; const now = ac.currentTime;
      if (!this.src) return this.free();
      this.vol = 0; ramp(this.gain.gain, 0, fade); if (this.snd) ramp(this.snd.gain, 0, fade);
      try { this.src.stop(now + fade * 2.4 + 0.01); } catch { this.free(); }
    }
    free() { this.playing = false; if (!voices.delete(this)) return; if (this.h) hrtf--; for (const n of [this.src, this.lp, this.gain, this.pan, this.snd]) try { n?.disconnect(); } catch {} }
  }

  /** Make room for a new voice, or say no. */
  function admit(s, name) {
    let same = 0, oldest = null, weak = null;
    for (const v of voices) { if (v.name === name && v.playing) { same++; if (!oldest || v.t0 < oldest.t0) oldest = v; } if (!v.loop && v.playing && (!weak || v.s.prio < weak.s.prio || (v.s.prio === weak.s.prio && v.t0 < weak.t0))) weak = v; }
    if (same >= s.max) oldest.stop(0.03);
    if (s.prio >= 8) { if (voices.size >= cap.voices && weak && weak.s.prio < 8) weak.stop(0.02); return true; }      // bell, scream, jumpscare: never refused
    if (voices.size >= cap.voices + 8) return false;                             // even counting those still fading out
    if (voices.size >= cap.voices) { if (!weak || weak.s.prio > s.prio) return false; weak.stop(0.02); }
    return true;
  }
  const live = () => unlocked && ac.state !== 'closed';

  function play(name, { position, volume = 1, rate = 1, delay = 0 } = {}) {
    if (!bank[name]) { console.warn('audio: unknown sound', name); return NOOP; }
    if (bank[name].loop) return loop(name, { position, volume, fade: 0.4 });
    const r = buffers.get(name); if (!r) { ensure(name); return NOOP; }                 // late is worse than silent
    if (!live() || volume <= 0) return NOOP;
    const s = spec(name); if (!admit(s, name)) return NOOP;
    return new Voice(name, s, position, volume, rate, false).begin(r, ac.currentTime + delay, 0);
  }
  function loop(name, { position, volume = 1, fade = 0.3, rate = 1, offset } = {}) {
    if (!bank[name]) { console.warn('audio: unknown loop', name); return NOOP; }
    const v = new Voice(name, spec(name), position, volume, rate, true); v.fadeIn = fade;
    const go = r => r ? v.begin(r, ac.currentTime, offset ?? 0) : v.free();
    const r = buffers.get(name); r ? go(r) : ensure(name).then(go); return v;
  }

  /* ---------- listener ---------- */
  const li = ac.listener;
  function setListener(e, m) {           // m = camera.matrixWorld.elements
    listener.x = e.x; listener.y = e.y; listener.z = e.z;
    if (li.positionX) { li.positionX.value = e.x; li.positionY.value = e.y; li.positionZ.value = e.z; li.forwardX.value = -m[8]; li.forwardY.value = -m[9]; li.forwardZ.value = -m[10]; li.upX.value = m[4]; li.upY.value = m[5]; li.upZ.value = m[6]; }
    else { li.setPosition(e.x, e.y, e.z); li.setOrientation(-m[8], -m[9], -m[10], m[4], m[5], m[6]); }
  }

  /* ---------- after a blow: two thin tones that fade, never loud ---------- */
  function earRing(delay = 0, secs = 7) {
    const t = ac.currentTime + delay;
    for (const [f, g] of [[5870, 0.010], [3170, 0.004]]) {
      const o = ac.createOscillator(), a = G(0, master); o.frequency.value = f; o.connect(a);
      a.gain.setValueAtTime(0, t); a.gain.linearRampToValueAtTime(g, t + 0.5); a.gain.setTargetAtTime(0, t + 0.9, secs / 4.5);
      o.start(t); o.stop(t + secs + 1.5); o.onended = () => a.disconnect();
    }
  }

  /* ---------- start, stop, interruptions ---------- */
  let wantRun = false;
  const wake = () => { if (wantRun && unlocked && ac.state !== 'running' && ac.state !== 'closed' && !document.hidden) ac.resume?.().catch?.(() => {}); };
  function unlock() {
    wantRun = true;
    if (!unlocked) { unlocked = true; const s = ac.createBufferSource(); s.buffer = ac.createBuffer(1, 1, ac.sampleRate); s.connect(ac.destination); s.start(0); }   // iOS wants a sound inside the tap
    ac.resume?.().catch?.(() => {});
  }
  function setRunning(on) { wantRun = on; if (given) return; if (on) wake(); else ac.suspend?.().catch?.(() => {}); }
  if (!given) {
    for (const e of ['pointerup', 'touchend', 'keydown', 'click']) addEventListener(e, () => { if (!unlocked) unlock(); else wake(); }, { passive: true, capture: true });
    document.addEventListener('visibilitychange', () => { if (document.hidden) ac.suspend?.().catch?.(() => {}); else wake(); });
    ac.onstatechange = () => { if (ac.state === 'interrupted') setTimeout(wake, 400); };                     // iOS: a call or Siri took the speaker
  }

  return { ac, buses, master, out, deaf, ears, muffle, box, wetBus, lim, voices, buffers, listener, NOOP, CLEAR,
    ramp, setSpace, setListener, ensure, preload, play, loop, earRing, unlock, setRunning, get unlocked() { return unlocked; }, set occlude(f) { occlude = f; } };
}

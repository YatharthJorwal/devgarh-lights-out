"""python3 tools/sound-synth/make.py [name ...]   Renders sounds, encodes mono mp3 into assets/audio, writes src/audio/bank.js.

One-shot variants share one file, each in its own slot; the runtime finds each onset itself, so encoder delay does not matter.
Loops are periodic: the file holds [last PAD s | the loop | first PAD s], and the runtime loops [PAD, PAD+len]. Any encoder
delay only shifts the phase, so the seam stays exact."""
import json, os, subprocess, sys, time
import numpy as np
sys.path.insert(0, os.path.dirname(__file__))
from dsp import SR, R, n, peak, limit, unit, balance, fade
import foley, voice, ambience, music          # noqa: F401  (they fill the registry)
from foley import S
from ambience import L

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT, WAV = ROOT + '/assets/audio', '/tmp/raw/sound/wav'
META = '/tmp/raw/sound/meta.json'
PAD, GAP = .12, .09
os.makedirs(WAV, exist_ok=True); os.makedirs(OUT, exist_ok=True)


# Energy split to aim for, in percent: <200 Hz, 200-800, 800-3k, 3-8k, >8k. Nothing important may live only under 200 Hz,
# because a phone speaker plays nothing down there.
EQ = dict(
    step_tile=(24, 28, 32, 14, 2), step_wood=(40, 39, 17, 4, .3), step_concrete=(32, 24, 25, 17, 2), step_wet=(20, 22, 34, 20, 4), step_glass=(14, 12, 24, 37, 13),
    matron_step=(56, 29, 12, 3, .2), bell_single=(0, 20, 62, 16, 2), bell_far=(0, 46, 50, 4, 0), door_open=(12, 32, 43, 12, 1), door_close=(46, 30, 18, 5, 1),
    door_slam=(42, 32, 19, 6, 1), door_locked=(26, 25, 34, 14, 1), door_creak=(2, 40, 44, 12, 2), bolt_release=(32, 36, 23, 8, 1), locker_open=(12, 30, 39, 17, 2), locker_close=(32, 34, 25, 8, 1),
    pickup_battery=(8, 34, 38, 17, 3), fuse_insert=(18, 24, 37, 18, 3), lever=(38, 28, 21, 11, 2), torch_on=(3, 15, 48, 29, 5), torch_off=(4, 20, 50, 22, 4),
    metal_bang=(46, 37, 15, 2, 0), knock=(32, 46, 18, 4, 0), glass_break=(2, 10, 28, 42, 18), bulb_pop=(1, 16, 23, 42, 18), wheelchair_roll=(22, 32, 35, 10, 1),
    heartbeat=(62, 36, 2, .1, .1), thunder_near=(44, 36, 15, 5, .3), thunder_far=(62, 34, 4, .1, .1), generator_start=(42, 32, 18, 7, 1), generator_run=(42, 32, 18, 7, 1),
    lights_hum=(26, 38, 26, 9, 1), lights_hum_on=(18, 34, 29, 17, 2), stinger_soft=(14, 46, 33, 7, .3), stinger_hard=(28, 28, 30, 13, 1), jumpscare=(12, 18, 46, 21, 3),
    matron_scream=(2, 14, 56, 24, 4), matron_notice=(2, 28, 46, 19, 5), amb_room_tone=(66, 28, 5, 1, .1), amb_wind=(24, 54, 17, 4, 1), amb_rain_out=(3, 13, 31, 39, 14),
    ending_rain=(9, 14, 28, 35, 14), music_dread=(46, 36, 15, 3, .1), music_hunt=(34, 28, 25, 12, 1), music_escape=(32, 30, 26, 11, 1), matron_bell_walk=(0, 26, 55, 16, 3),
)


def loud(x):
    from check import lufs_m
    return float(np.max(lufs_m(np.concatenate([x, np.zeros(n(.4))]))))


def write(name, x, kbps):
    raw = (np.clip(x, -1, 1) * 32767).astype('<i2').tobytes()
    w = f'{WAV}/{name}.wav'
    base = ['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(SR), '-ac', '1', '-i', '-']
    subprocess.run(base + [w], input=raw, check=True)
    subprocess.run(base + ['-c:a', 'libmp3lame', '-b:a', f'{kbps}k', '-compression_level', '0', '-map_metadata', '-1', f'{OUT}/{name}.mp3'], input=raw, check=True)


def main(names):
    meta = json.load(open(META)) if os.path.exists(META) else {}
    known = {**S, **L}
    for name in names or known:
        t0 = time.time()
        d = known[name]
        if name in L:
            x = d['fn'](R(name))
            x = balance(x, EQ[name]) if name in EQ else x
            x = limit(unit(x) * 10 ** (d.get('push', 0) / 20), -2.5, circular=True) if d.get('push') else peak(x, -2.5)
            p = n(PAD)
            write(name, np.concatenate([x[-p:], x, x[:p]]), d['kbps'])
            if name in ('music_hunt', 'music_escape'):
                x = np.roll(x, n(.045))             # put the loop point just before a beat, not on it
                p = n(PAD); write(name, np.concatenate([x[-p:], x, x[:p]]), d['kbps'])
            meta[name] = dict(loop=round(len(x) / SR, 6), lu=round(loud(x), 1))
        else:
            parts, slots, at, lu = [], [], .03, []
            parts.append(np.zeros(n(.03)))
            for v in range(d['variants']):
                y = d['fn'](R(f'{name}/{v}'), v)
                if name in EQ:
                    y = fade(balance(np.concatenate([y, np.zeros(n(.1))]), EQ[name])[:len(y)], .0004, min(.2, len(y) / SR * .25))
                y = limit(unit(y) * 1.5, -2) if name in ('jumpscare', 'matron_scream', 'thunder_near') else peak(y, -2.0)
                lu.append(loud(y))
                slots.append([round(at, 4), round(len(y) / SR, 4)])
                parts += [y, np.zeros(n(GAP))]
                at += len(y) / SR + n(GAP) / SR
            write(name, np.concatenate(parts), d['kbps'])
            meta[name] = dict(slots=slots, lu=round(float(np.median(lu)), 1))
            if name == 'phone_ring':
                meta[name]['cycle'] = 3.0
        kb = os.path.getsize(f'{OUT}/{name}.mp3') / 1024
        meta[name]['kb'] = round(kb, 1)
        print(f'{name:20s} {kb:7.1f} KB  {time.time() - t0:5.1f}s', flush=True)
    meta = {k: meta[k] for k in known if k in meta}
    json.dump(meta, open(META, 'w'))
    rows = ',\n'.join(f'  {k}: ' + json.dumps({a: b for a, b in m.items() if a != 'kb'}).replace('"', '') for k, m in meta.items())
    open(ROOT + '/src/audio/bank.js', 'w').write(
        '// Written by tools/sound-synth/make.py. slots = [start, length] of each variant in the file; loop = seconds of one period after PAD.\n// lu = loudest 400 ms in LUFS, measured, so the mixer can place every sound by loudness instead of by peak.\n'
        f'export const PAD = {PAD};\nexport const bank = {{\n{rows},\n}};\n')
    print('total', round(sum(m['kb'] for m in meta.values())), 'KB,', len(meta), 'files')


main(sys.argv[1:])

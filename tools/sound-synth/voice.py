"""Breath, whisper, the scream and the telephone voice: formant synthesis after Klatt (1980), plus rough phonation."""
import numpy as np
from dsp import *
from foley import sound, bell, crackle, latch, S

# F1 F2 F3 (adult woman), B1 B2 B3, voicing, aspiration, frication, frication centre, frication Q
P = {
    'iy': (310, 2790, 3310, 60, 110, 180, 1, 0, 0), 'ih': (430, 2480, 3070, 60, 100, 160, 1, 0, 0),
    'eh': (610, 2330, 2990, 70, 100, 160, 1, 0, 0), 'ae': (860, 2050, 2850, 90, 110, 170, 1, 0, 0),
    'aa': (850, 1220, 2810, 90, 90, 160, 1, 0, 0), 'ah': (760, 1400, 2780, 80, 90, 160, 1, 0, 0),
    'ao': (590, 920, 2710, 80, 90, 150, 1, 0, 0), 'ow': (520, 1000, 2650, 70, 80, 150, 1, 0, 0),
    'uh': (470, 1160, 2680, 70, 90, 150, 1, 0, 0), 'uw': (370, 950, 2670, 60, 90, 150, 1, 0, 0),
    'er': (500, 1640, 1960, 80, 100, 120, 1, 0, 0), 'ax': (600, 1500, 2800, 90, 110, 170, .85, .05, 0),
    'l': (360, 1100, 2900, 70, 110, 200, .7, 0, 0), 'r': (420, 1300, 1700, 80, 110, 150, .75, 0, 0),
    'w': (330, 730, 2500, 70, 100, 200, .7, 0, 0), 'y': (300, 2700, 3300, 60, 120, 200, .7, 0, 0),
    'm': (280, 1100, 2400, 130, 250, 320, .42, 0, 0), 'n': (280, 1700, 2700, 130, 260, 320, .42, 0, 0),
    'h': (0, 0, 0, 200, 160, 220, 0, .8, 0), 'dh': (300, 1500, 2700, 90, 160, 240, .45, .05, .05, 6200, .8),
    'th': (320, 1500, 2700, 150, 180, 260, 0, .08, .22, 6600, .7), 's': (320, 1700, 2800, 160, 180, 260, 0, .02, .8, 6900, 1.8),
    'z': (300, 1700, 2800, 110, 180, 260, .4, .02, .42, 6700, 1.8), 'f': (320, 1100, 2400, 160, 180, 260, 0, .06, .26, 5600, .6),
    'v': (300, 1100, 2400, 90, 160, 240, .45, 0, .1, 5400, .6), 'sh': (320, 1900, 2700, 160, 180, 260, 0, .03, .85, 3300, 1.7),
    # stops: closure, then release
    't_': (300, 1900, 2800, 160, 200, 260, 0, 0, 0), 't^': (380, 1900, 2800, 160, 180, 240, 0, .4, 1.0, 5200, 1.4),
    'd_': (250, 1900, 2800, 100, 200, 260, .2, 0, 0), 'd^': (330, 1900, 2800, 100, 180, 240, .5, .1, .5, 4700, 1.4),
    'k_': (300, 2200, 2900, 160, 200, 260, 0, 0, 0), 'k^': (380, 2200, 2900, 160, 180, 240, 0, .5, .8, 2400, 2.2),
    'p_': (300, 950, 2300, 160, 200, 260, 0, 0, 0), 'p^': (380, 950, 2300, 160, 180, 240, 0, .5, .5, 1300, .8),
    'b_': (250, 900, 2300, 100, 200, 260, .22, 0, 0), 'b^': (330, 900, 2300, 100, 180, 240, .5, .05, .35, 1100, .8),
    '-': (0, 0, 0, 120, 150, 200, 0, 0, 0),
}


def speak(rng, phones, f0=None, scale=1.0, whisper=False, asp=.12, smear=.045, bw=1.0, jitter=.006, shimmer=.05, oq=.62, tilt=2600):
    """phones = [(symbol, seconds, loudness=1)]. f0 = function of u in 0..1 giving Hz. Returns audio."""
    CR = 400
    fr = []
    for ph in phones:
        s, d, g = (*ph, 1.0)[:3]
        p = P[s]
        fr += [[*p[:6], p[6] * g, p[7] * g, p[8] * g, *(p[9:] if len(p) > 9 else (5000, 1))]] * max(1, int(round(d * CR)))
    A = np.array(fr, float)
    for c in range(3):                              # 'h' and pauses borrow the neighbour's mouth shape
        z = A[:, c] == 0
        if z.any():
            i = np.arange(len(A))
            j = np.minimum(np.searchsorted(i[~z], i), (~z).sum() - 1)
            A[z, c] = A[~z, c][j[z]]
    def sm(x, w):
        k = np.hanning(max(3, int(w * CR) | 1))
        k /= k.sum()
        return np.convolve(np.pad(x, len(k) // 2, 'edge'), k, 'valid')
    N = int(len(A) / CR * SR)
    up = lambda x: np.interp(np.arange(N) / SR * CR, np.arange(len(x)), x)
    F = [up(sm(A[:, c], smear)) * scale for c in range(3)]
    B = [up(sm(A[:, c], .03)) * bw for c in range(3, 6)]
    av, ah, af = (up(sm(A[:, c], w)) for c, w in ((6, .022), (7, .022), (8, .012)))
    nz = rng.standard_normal(N)
    if whisper:
        F[0] = F[0] * 1.14 + 40
        src = nz * (av * .8 + ah * .7) * .32
        B = [b * 1.7 + 40 for b in B]
    else:
        u = np.arange(N) / N
        g, frc = glottal(f0(u), rng, oq=oq, tilt=tilt, jitter=jitter, shimmer=shimmer)
        g /= np.std(g) + 1e-9
        src = g * av * .5 + nz * (ah * .35 + av * asp * (.4 + .6 * (frc < oq)))
    x = src
    for f, b in zip((*F, 4150 * scale, 5100 * scale), (*B, 320 * bw, 420 * bw)):
        x = reso(x, np.minimum(f, 14000), b)
    x = np.diff(x, prepend=0) * 2.2                 # lip radiation
    fric = tvbp(rng.standard_normal(N), up(sm(A[:, 9], .01)), up(sm(A[:, 10], .01))) * af
    return x / (np.percentile(np.abs(x), 99.5) + 1e-9) + fric * (.55 if whisper else .30)


def stop(c, cl=.05, rel=.03, g=1):
    return [(c + '_', cl), (c + '^', rel, g)]


# ------------------------------------------------------------------ breath
def tract(x, form):
    """Parallel formants on turbulence."""
    y = np.zeros(len(x))
    for f, b, g in form:
        w = TAU * f / SR
        al = np.sin(w) * np.sinh(np.log(2) / 2 * (b / f) * w / np.sin(w))
        y += g * signal.lfilter([al / (1 + al), 0, -al / (1 + al)], [1, -2 * np.cos(w) / (1 + al), (1 - al) / (1 + al)], x)
    return y


from scipy import signal  # noqa: E402
INH = [(420, 300, .25), (980, 420, .7), (1900, 600, 1), (3100, 900, .8), (4700, 1600, .55), (7200, 3000, .3)]
EXH = [(480, 260, .8), (1180, 380, 1), (2350, 560, .55), (3500, 900, .32), (5200, 1800, .14)]
NOSE = [(270, 200, .7), (950, 600, .8), (2100, 900, .55), (3900, 2200, .25)]


def puff(rng, dur, form, shape, tremble=0.0, trate=7.5):
    N = n(dur)
    e = env(shape, N)
    if tremble:
        e *= np.clip(1 + tremble * np.sin(TAU * trate * tt(N) + 1.2 * wander(rng, N, 3)) + .3 * tremble * wander(rng, N, 16), .05, None)
    x = rng.standard_normal(N) * (1 + .16 * wander(rng, N, 55))
    return tract(x, form) * e


@sound('breath_run', 4, 56)
def breath_run(rng, v):
    di, do = rng.uniform(.34, .42), rng.uniform(.42, .5)
    y = zeros(1.05)
    add(y, puff(rng, di, INH, [(0, 0), (di * .55, 1, 'cos'), (di * .9, .75), (di, 0, 'cos')]), .01, .62)
    ex = puff(rng, do, EXH, [(0, 0), (.05, 1, 'cos'), (do * .45, .6, 'cos'), (do, 0, 'cos')])
    N = len(ex)                                    # a trace of voice as the chest pushes
    g, _ = glottal(np.linspace(128, 92, N), rng, jitter=.02, shimmer=.15, tilt=900)
    ex += .10 * tract(g / np.std(g), [(560, 120, 1), (1180, 160, .5), (2400, 260, .15)]) * env([(0, 0), (.05, 1, 'cos'), (.2, .1, 'cos'), (do, 0)], N)
    add(y, ex, di + .05, 1)
    return fade(y, .01, .05)


@sound('breath_scared', 4, 48)
def breath_scared(rng, v):
    y = zeros(2.5)
    t = .02
    for k in range([3, 2, 4, 2][v]):               # the breath catches on the way in
        d = rng.uniform(.13, .24)
        add(y, puff(rng, d, INH if v % 2 else NOSE, [(0, 0), (d * .4, 1, 'cos'), (d, .1, 'cos')], .2), t, .5 + .14 * k)
        t += d * rng.uniform(.75, .95)
    t += rng.uniform(.12, .3)
    d = rng.uniform(.95, 1.2)
    add(y, puff(rng, d, EXH if v % 2 else NOSE, [(0, 0), (.1, .8, 'cos'), (d * .5, .55), (d, 0, 'cos')], .42, rng.uniform(6.5, 8.5)), t, .62)
    return fade(y, .01, .1)


@sound('matron_breath', 2, 48)
def matron_breath(rng, v):
    """Air through a throat that has not been used for speech in years: a wet rattle on the way in, a long rasp out."""
    y = zeros(4.6)
    di, do = 1.5, 2.3
    N = n(di)
    a = puff(rng, di, [(330, 200, .7), (760, 260, 1), (1650, 380, .8), (2700, 700, .5), (4400, 1500, .22)], [(0, 0), (.6, .8, 'cos'), (1.3, 1), (di, 0, 'cos')], .12, 11)
    a += .55 * tvbp(rng.standard_normal(N), 1750 + 260 * wander(rng, N, 2.5) + np.linspace(0, 420, N), 14) * env([(0, 0), (.7, 1, 'cos'), (di, 0, 'cos')], N)
    add(y, a, .02, .8)
    for d, at, g, r0, r1 in ((di * .8, .25, .30, 26, 44), (do * .92, di + .32, .8, 41, 19)):   # vocal fry
        M = n(d)
        rate = np.linspace(r0, r1, M) * (1 + .16 * wander(rng, M, 7))
        fry = stickslip(rng, d, rate, .16, env([(0, 0), (.15, 1, 'cos'), (d * .7, .8), (d, 0, 'cos')], M), .0005)
        add(y, tract(fry, [(410, 90, 1), (980, 130, .9), (2150, 220, .5), (3300, 400, .25)]) * 1.6, at, g)
    add(y, puff(rng, do, [(380, 220, .8), (880, 300, 1), (1900, 500, .55), (3000, 900, .28)], [(0, 0), (.12, 1, 'cos'), (1.3, .6), (do, 0, 'cos')], .3, 13), di + .26, .7)
    wetc = crackle(rng, 3.6, 70, (500, 2600), (.001, .005), lambda p: .4 + .6 * np.sin(np.pi * p))
    add(y, wetc, .3, .035)
    return fade(sat(unit(y) * 1.4), .02, .25)


PHR = [
    [('l', .10), ('aa', .16), ('ih', .13), *stop('t', .05, .05), ('s', .20), ('-', .10), ('aa', .18), ('uh', .16), *stop('t', .07, .14)],                             # lights... out
    [*stop('p', .05, .05), ('uh', .11), *stop('t', .05, .03), ('ih', .11), *stop('t', .05, .04), ('aa', .20), ('uh', .18), *stop('t', .07, .14)],                     # put it out
    [*stop('b', .05, .03), ('eh', .17), *stop('d', .05, .03), ('-', .08), ('th', .15), ('er', .17), *stop('t', .06, .05), ('iy', .30), ('n', .18, 1.6)],               # bed thirteen
    [*stop('k', .05, .06), ('w', .06), ('aa', .14), ('ih', .11), ('ax', .10), *stop('t', .06, .04), ('-', .10), ('n', .12, 1.6), ('aa', .24), ('uh', .24)],           # quiet now
]


@sound('matron_whisper', 4, 64)
def matron_whisper(rng, v):
    y = zeros(2.35)
    for k, (sc, g, at) in enumerate(((.90, 1, .22), (.97, .5, .235), (.80, .55, .19))):
        ph = [(p[0], p[1] * rng.uniform(1.05, 1.25), *(p[2:])) for p in PHR[v]]
        w = speak(rng, ph, scale=sc, whisper=True, bw=1.1)
        add(y, w, at + (0 if k == 0 else rng.uniform(-.012, .02)), g)
    add(y, puff(rng, .5, EXH, [(0, 0), (.1, 1, 'cos'), (.5, 0, 'cos')], .2), 1.75, .22)
    y = hp(y, 160)
    rev = conv(y[::-1], tail(rng, 1.0, .7, hfdamp=.3))[:n(2.85)][::-1]     # a smear that arrives before the words
    y = unit(y)
    y[:] += .16 * unit(rev[-len(y):])
    return fade(sat(y * 1.3), .02, .3)


# ------------------------------------------------------------------ the scream
def scream(rng, D, f0pts, rough=.6, breath=.35, scale=1.0, sub=.5):
    N = n(D)
    f = env(f0pts, N)
    f *= 1 + .022 * wander(rng, N, 9) + .012 * wander(rng, N, 45)
    ph = np.cumsum(f) / SR
    nh = 16
    s = np.zeros(N)
    for k in range(1, nh + 1):
        s += np.sin(TAU * k * ph + .3 * k) / k ** .75 * (f * k < 15000)
    # nonlinear phonation: period doubling and chaos come and go. 30-150 Hz roughness is what makes a scream unbearable.
    on = np.clip(.5 + .9 * wander(rng, N, 5), 0, 1)
    s *= 1 + sub * on * np.sin(TAU * ph * .5)
    rr = np.cumsum(72 + 22 * wander(rng, N, 4)) / SR
    s *= 1 - rough * (.5 + .5 * np.sin(TAU * rr)) * (.55 + .45 * on)
    s = s / np.std(s) + breath * rng.standard_normal(N) * (.6 + .8 * on)
    jaw = env([(0, .7), (.12, 1.05, 'cos'), (D * .7, 1.0), (D, .75)], N) * scale
    x = np.zeros(N)
    for fc, q, g in ((980, 4.5, 1), (1720, 6, 1.0), (2950, 7, .95), (4100, 8, .5), (6200, 5, .2)):
        x += g * tvbp(s, fc * jaw * (1 + .03 * wander(rng, N, 6)), q)
    return sat(x / np.std(x) * .8, 1.5)


@sound('matron_scream', 1, 96)
def matron_scream(rng, v):
    D = 2.9
    y = zeros(D)
    add(y, scream(rng, 2.7, [(0, 420), (.09, 900, 'cos'), (.35, 1240, 'cos'), (1.5, 1090), (2.1, 1180, 'cos'), (2.7, 520, 'cos')]) * env([(0, 0), (.035, 1), (1.7, .95), (2.7, 0, 'cos')]), .0, 1)
    add(y, scream(rng, 2.5, [(0, 300), (.12, 640, 'cos'), (.5, 790, 'cos'), (1.6, 730), (2.5, 380, 'cos')], .7, .5, .86) * env([(0, 0), (.08, 1), (1.6, .8), (2.5, 0, 'cos')]), .05, .55)
    N = n(2.4)
    fry = stickslip(rng, 2.4, 46 + 14 * wander(rng, N, 6), .2, env([(0, 0), (.1, 1), (1.8, 1), (2.4, 0)], N), .0006)
    add(y, unit(tract(fry, [(420, 120, 1), (900, 160, 1), (1900, 260, .6)])), .1, .8)
    y = wet(y, tail(rng, 1.9, 1.7, ((63, -10), (400, 0), (2500, -2), (8000, -16)), .5, .018), .4)
    return fade(limit(unit(hp(y[:n(3.9)], 170, 3)) * 1.9, -2), .003, 1.2)


@sound('matron_notice', 2, 72)
def matron_notice(rng, v):
    """She sees the light: one hard breath in, voice caught in it, the bell jerks in her hand."""
    y = zeros(1.9)
    N = n(.62)
    a = puff(rng, .62, INH, [(0, 0), (.03, .8), (.42, 1), (.62, 0, 'cos')], .15, 24)
    add(y, unit(a), .01, .6)
    s = scream(rng, .55, [(0, 210), (.4, 560 + 90 * v, 'exp'), (.55, 700)], .75, .5, .8, .8) * env([(0, 0), (.1, .5), (.42, 1), (.55, 0, 'cos')])
    add(y, unit(s), .05, .42)
    for at, g in ((.02, .4), (.11, .22), (.52, .5)):
        add(y, bell(rng, 1.2, g + .3, .22), at, g * .8)
    N = n(.9)                                      # throat closes: croak
    rate = np.linspace(38, 13, N) * (1 + .15 * wander(rng, N, 9))
    add(y, unit(tract(stickslip(rng, .9, rate, .12, env([(0, 1), (.9, 0)], N), .0006), [(380, 90, 1), (870, 130, 1), (2000, 260, .5)])), .72, .5)
    return fade(sat(unit(y) * 1.3), .002, .2)


# ------------------------------------------------------------------ the telephone
def telephone(rng, x, level=1.0):
    """Carbon microphone, 300-2900 Hz line, crackle, hum from the exchange, slow fading."""
    N = len(x)
    y = bp(bp(x, 330, 2850, 3), 300, 3000, 2)
    y = y / (np.percentile(np.abs(y), 99.7) + 1e-9)
    y = np.tanh(1.5 * (y + .28 * y * y)) * .75
    y *= np.clip(.86 + .2 * wander(rng, N, 1.7), .35, 1.1)
    drop = np.clip((wander(rng, N, 9) + 1.55) * 3, .12, 1)    # contacts that fail for a moment
    y *= lp(drop, 90, 1)
    y = y * level + .30 * np.concatenate([np.zeros(n(.13)), y])[:N] * level * .5
    hiss = bp(rng.standard_normal(N), 350, 3000) * .020 * (1 + .3 * wander(rng, N, 3))
    hum = sum(np.sin(TAU * 50 * k * tt(N) + k) * a for k, a in ((3, .5), (5, .35), (7, .8), (9, .4), (11, .5), (15, .25))) * .012
    c = crackle(rng, N / SR, int(N / SR * 26), (500, 2900), (.0003, .0016), None, 1.1) * .05
    return bp(y + hiss + hum + c, 260, 3100, 2)


@sound('phone_voice', 1, 72)
def phone_voice(rng, v):
    """Old woman on a bad line. Timed to the subtitles in director.js: 0-3.4 s, then 3.6-7 s, then the line dies."""
    a = [('h', .09), ('eh', .11), ('l', .09), ('ow', .17), ('uw', .20), ('-', .34),
         ('ih', .09), ('z', .09), ('dh', .05), ('ae', .15), *stop('t', .05, .03, .6), ('dh', .05), ('ax', .06),
         ('ih', .08), ('l', .07), ('eh', .10), *stop('k', .05, .03, .6), *stop('t', .03, .03, .6), ('r', .06), ('ih', .09), ('s', .10), ('ih', .07), *stop('t', .04, .03, .6), ('iy', .13),
         ('aa', .19), ('f', .11), ('ih', .10), ('s', .20), ('-', .05)]
    b = [*stop('p', .06, .04, .6), ('l', .07), ('iy', .23), ('z', .09), ('s', .11), ('eh', .16), ('n', .09), *stop('d', .04, .02, .6), ('ax', .08), ('m', .11), ('ae', .30), ('n', .20), ('-', .42),
         ('ax', .09), *stop('b', .05, .02, .6), ('aa', .14), ('uh', .11), *stop('t', .04, .03, .6), ('dh', .05), ('ax', .06), ('l', .11), ('aa', .22), ('ih', .20), *stop('t', .05, .04, .6), ('s', .24), ('-', .05)]
    def f0(base, pts):
        us, vs = zip(*pts)
        k = wander(rng, 64, 64 * SR / 64 / 8) * 0
        def g(u):
            t = u * len(u) / SR
            trem = 1 + .045 * np.sin(TAU * 5.3 * t + 1.1 * np.sin(TAU * .6 * t)) + .012 * wander(rng, len(u), 12)
            return base * np.interp(u, us, vs) * trem
        return g
    kw = dict(asp=.26, smear=.075, bw=1.35, jitter=.016, shimmer=.16, oq=.72, tilt=2000, scale=.99)
    x = zeros(8.0)
    A = speak(rng, a, f0(196, [(0, .92), (.12, 1.0), (.22, 1.22), (.33, 1.0), (.6, 1.06), (.85, 1.0), (.93, 1.2), (1, 1.3)]), **kw)
    B = speak(rng, b, f0(184, [(0, 1.1), (.15, 1.16), (.3, 1.0), (.5, .92), (.62, .96), (.8, 1.05), (1, .72)]), **kw)
    add(x, A, .42)
    add(x, B, 3.72)
    add(x, puff(rng, .5, INH, [(0, 0), (.3, 1, 'cos'), (.5, 0, 'cos')], .2), 3.26, .10)
    add(x, puff(rng, .8, EXH, [(0, 0), (.2, 1, 'cos'), (.8, 0, 'cos')], .3), 6.55, .12)
    y = telephone(rng, x)
    y[:n(.16)] *= .15
    y[n(7.35):] = 0                                 # cut, mid-breath
    add(y, latch(rng, .5, .8), .03, .22)            # receiver lifted
    add(y, bp(latch(rng, 1, .5), 400, 3200), .15, .5)
    add(y, bp(latch(rng, 1, .5), 300, 2800), 7.35, .7)
    M = n(.62)
    add(y, bp(rng.standard_normal(M), 350, 2600) * .012, 7.38)
    return fade(y / np.percentile(np.abs(y), 99.95) * .9, .004, .1)

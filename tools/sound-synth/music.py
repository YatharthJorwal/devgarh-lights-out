"""Dark ambience and hits. No tunes: sub drones, bowed metal, detuned strings, prepared piano, pulses, clusters."""
import numpy as np
from dsp import *
from foley import sound, bell, hit, sheet, S
from ambience import loop, cw, ctvbp
from voice import scream

D1 = 36.708


def q(f, T):
    """Nearest frequency that fits a whole number of cycles in the loop."""
    return np.round(f * T) / T


def bowed(rng, N, peaks, bw=.7):
    """Bowed metal: noise through needle-thin resonances. Each tone breathes and beats by itself, like a waterphone."""
    F = np.fft.rfftfreq(N, 1 / SR)
    m = np.zeros(len(F))
    for f, a in peaks:
        b = bw * (f / 500) ** .5
        i0, i1 = np.searchsorted(F, [f - 60 * b, f + 60 * b])
        m[i0:i1] += a / (1 + ((F[i0:i1] - f) / b) ** 2)
    y = np.fft.irfft(np.fft.rfft(rng.standard_normal(N)) * m, N)
    return y / (np.std(y) + 1e-12)


def strings(rng, N, freqs, drift=9, vib=(4.6, 9), bright=1.0, rate=.6, press=.5, glide=None, circular=True):
    """A section: every player slightly out of tune, own vibrato, own bow noise. freqs in Hz."""
    out = np.zeros(N)
    t = tt(N)
    for i, f in enumerate(freqs):
        w = wander(rng, N, rate, circular)
        vr = vib[0] * rng.uniform(.85, 1.15)
        if circular:
            vr = q(vr, N / SR)
        cents = drift * w + rng.normal(0, drift * .8) + vib[1] * np.sin(TAU * vr * t + rng.uniform(0, TAU)) * (.6 + .4 * wander(rng, N, .5, circular))
        if glide is not None:
            cents = cents + glide(i)
        fi = f * 2 ** (cents / 1200)
        if circular:
            fi += (np.round(fi.sum() / SR) - fi.sum() / SR) * SR / N
        ph = np.cumsum(fi) / SR
        x = np.zeros(N)
        K = int(min(28, 9000 / f))
        for k in range(1, K + 1):
            x += np.sin(TAU * k * ph + rng.uniform(0, 6)) / k ** (1.05 / bright)
        bow = 1 + press * .5 * wander(rng, N, 28, circular)
        out += x * bow * np.maximum(.1, 1 + .45 * wander(rng, N, .8, circular))
    # body of the instrument
    return fcurve(out, [(30, -8), (110, 0), (280, 3), (500, 0), (1200, 2), (2700, 3), (4200, -3), (9000, -20)]) / np.sqrt(len(freqs)) if circular else out / np.sqrt(len(freqs))


def swell(N, spans, circular=True):
    """Sum of raised-cosine swells [(centre, rise, fall, gain)] on a loop."""
    T = N / SR
    t = tt(N)
    e = np.zeros(N)
    for c, a, b, g in spans:
        d = (t - c + T / 2) % T - T / 2 if circular else t - c
        e += g * np.where(d < 0, np.where(d > -a, .5 + .5 * np.cos(np.pi * d / a), 0), np.where(d < b, .5 + .5 * np.cos(np.pi * d / b), 0))
    return e


def piano(rng, f0, dur=5, prep=.6, force=1.0):
    """Low piano strings with a bolt wedged between them: stretched partials, a dead thud, and a rattle that fades."""
    B = 4.5e-4
    k = np.arange(1, 34)
    out = np.zeros(n(dur))
    for det in (-1.3, 0, 1.7):
        f = k * f0 * 2 ** (det / 1200) * np.sqrt(1 + B * k * k)
        a = np.abs(np.sin(np.pi * k / 7.8)) / k ** (1.15 - .35 * force)
        out += modal(f, a, 3.2 / (1 + .16 * k) * (.55 if prep else 1), dur, rng)
    if prep:
        m = modal(f0 * np.array([5.3, 8.7, 13.9, 19.2, 27.4]), [1, .9, .7, .5, .35], [.42, .34, .25, .18, .1], dur, rng, split=.006)
        r = np.maximum(0, unit(out)) ** 4 * hp(rng.standard_normal(len(out)), 1500) * np.exp(-tt(len(out)) / .5)
        out = unit(out) + prep * .5 * unit(m) + prep * .8 * r
    add(out, hit([62, 97, 148, 240], [1, .8, .5, .3], [.05, .04, .03, .02], .3, rng, ms=5, noise_amt=.06, noise_band=(200, 1800), noise_tau=.02), 0, .5 * np.max(np.abs(out)))
    return unit(out)


def drum(rng, f=48, tau=.16, g=1.0, slap=.25):
    N = n(tau * 7)
    t = tt(N)
    y = np.sin(TAU * (f * t + f * .9 * .03 * (1 - np.exp(-t / .03)))) * np.exp(-t / tau) * np.minimum(1, t / .002)
    y = y + .35 * sat(y * 3) ** 3
    add(y, hit([118, 187, 263, 402], [1, .7, .5, .3], [.06, .045, .03, .02], .3, rng, ms=3, noise_amt=.12, noise_band=(300, 3200), noise_tau=.012), 0, slap * 2)
    return y * g


HALL = dict(pts=((40, -6), (150, 0), (600, 1), (2500, -4), (8000, -20)), hfdamp=.55, pre=.03)


@loop('music_dread', 64)
def music_dread(rng):
    T = 48
    N = n(T)
    t = tt(N)
    y = np.zeros(N)
    sub = np.zeros(N)
    for f, a in ((D1, 1), (D1 * 2, .55), (D1 * 2 + .33, .5), (D1 * 3 + .21, .25), (D1 * 2 * 1.0595, .22)):
        sub += a * np.sin(TAU * q(f, T) * t + rng.uniform(0, 6)) * cw(rng, N, .12, .35, .1)
    sub = sub + .5 * bp(np.tanh(sub * 1.4), 90, 420)
    y += .30 * sub * (.35 + .65 * swell(N, [(9, 9, 10, 1), (33, 10, 11, .9)]))
    m1 = bowed(rng, N, [(233.4, .7), (311, 1), (417.8, .8), (563, .9), (742, .7), (886, .45), (1183, .5), (1533, .3), (2105, .2), (2960, .1)], .8)
    y += .085 * m1 * swell(N, [(6, 4, 9, .9), (27, 7, 6, 1), (43, 5, 5, .55)])
    m2 = bowed(rng, N, [(1396, 1), (1481, .9), (1968, .5), (2217, .7), (3140, .35), (4430, .2)], 1.1)
    y += .030 * m2 * swell(N, [(19, 5, 4, 1), (38, 6, 3, .8)])
    st = strings(rng, N, [73.4, 73.4, 77.8, 103.8, 110.0, 146.8, 155.6, 155.6], drift=13, vib=(4.2, 5), bright=.9, press=.8)
    y += .050 * st * swell(N, [(13, 6, 7, .8), (34, 8, 6, 1)])
    hi = strings(rng, N, [587, 622, 659, 698], drift=16, vib=(5, 10), bright=.8, press=1.0)
    y += .016 * hi * swell(N, [(23.5, 7, 2.5, 1)])
    for at, f, g in ((2.2, 27.5, 1), (17.6, 29.1, .7), (30.4, 27.5, .85), (30.95, 41.2, .35), (44.1, 30.9, .5)):
        add(y, piano(rng, f, 6, .7, .7), at, .34 * g, wrap=True)
    return cwet(y, tail(rng, 4.8, 4.8, **HALL), .75)


@loop('music_hunt', 88, 3)
def music_hunt(rng):
    T, beats = 24.0, 56                               # 140 a minute
    N = n(T)
    b = T / beats
    y = np.zeros(N)
    for i in range(beats * 2):                        # eighths, accented 3+3+2
        acc = i % 8 in (0, 3, 6)
        t0 = i * b / 2
        add(y, drum(rng, 46 if acc else 58, .15 if acc else .06, 1 if acc else .42, .3 if acc else .5), t0, .55, wrap=True)
        k = n(b * .46)
        root = 36.7 * (1.0595 if (i // 16) % 4 == 3 else 1)
        s = strings(rng, k, [root * 2, root * 2 * 1.007, root * 4, root * 4 * 1.0595], 5, (5, 0), 1.25, 4, 1.0, circular=False)
        add(y, s * env([(0, 0), (.006, 1), (k / SR * .5, .5), (k / SR, 0, 'cos')], k), t0, (.10 if acc else .055), wrap=True)
    tr = 1 + .75 * np.sin(TAU * q(11.3, T) * tt(N)) * swell(N, [(6, 3, 3, 1), (18, 3, 3, 1)])
    for base, spans, g, dirn in (((1175, 1245, 1319, 1397, 1480, 1568, 1661), [(5.2, 4.6, .35, 1), (17, 5, .4, 1)], .058, 1),
                                 ((622, 659, 698, 740, 784, 831), [(11, 4, .5, 1), (23, 5, .5, .9)], .060, 1)):
        gl = [rng.uniform(150, 700) for _ in base]
        c = strings(rng, N, base, 22, (6.2, 24), 1.1, 1.4, 1.2, glide=lambda i: dirn * gl[i] * (swell(N, spans) - .5))
        y += g * c * tr * swell(N, spans)
    mt = bowed(rng, N, [(523, .6), (788, .9), (1171, 1), (1840, .9), (2533, .8), (3377, .6), (4490, .4)], 6)
    y += .055 * mt * swell(N, [(i * b * 4, .8 if i % 2 else .3, .25, .4 if i % 4 else 1) for i in range(14)])
    for i in (0, 16, 32, 44):                         # iron on the bar line
        add(y, sheet(rng, 1.6, 1.4, 78), i * b, .34, wrap=True)
        add(y, piano(rng, 27.5, 3, 1, 1), i * b, .38, wrap=True)
    return cwet(y, tail(rng, 1.7, 1.7, **HALL), .32)


@loop('music_escape', 88, 3)
def music_escape(rng):
    T, beats = 24.0, 64                               # 160 a minute
    N = n(T)
    b = T / beats
    t = tt(N)
    y = np.zeros(N)
    for i in range(beats * 2):
        acc = i % 4 == 0
        add(y, drum(rng, 50 if acc else 66, .12 if acc else .045, 1 if acc else .36 + .12 * (i % 2), .3 if acc else .6), i * b / 2, .52, wrap=True)
    # Shepard rise: every voice climbs an octave per loop third, fading in at the bottom and out at the top. It never arrives.
    V, oct_t = 7, 12.0
    for v in range(V):
        for det in (-7, 0, 6):
            u = ((t / oct_t + v) % V) / V             # position across V octaves
            f = 27.5 * 2 ** (u * V + det / 1200)
            ph = np.cumsum(f) / SR
            a = np.sin(np.pi * u) ** 2
            x = sum(np.sin(TAU * k * ph + k * det) / k ** .9 * np.clip((9000 - f * k) / 3000, 0, 1) for k in range(1, 9))
            y += .060 * a * x * (.75 + .25 * np.sin(TAU * 1 / b * t))
    c = strings(rng, N, [880, 932, 988, 1047, 1109, 1865, 1976], 20, (6.5, 26), 1.1, 1.4, 1.2)
    y += .050 * c * swell(N, [(6, 5.5, .3, .8), (12, 5, .3, .9), (18, 5, .3, 1), (23.9, 5, .3, 1.1)]) * (1 + .6 * np.sin(TAU * 12.5 * t))
    brass = strings(rng, N, [73.4, 77.8, 110, 116.5, 155.6], 8, (5, 4), 1.5, .8, .6)
    y += .085 * brass * swell(N, [(i * b * 8, .05, b * 3.4, 1 if i % 2 == 0 else .7) for i in range(8)])
    for i in (0, 16, 32, 48):
        add(y, sheet(rng, 1.4, 1.2, 84), i * b, .32, wrap=True)
        add(y, piano(rng, 29.1, 3, 1, 1), i * b, .30, wrap=True)
    return cwet(y, tail(rng, 1.3, 1.3, **HALL), .28)


# ------------------------------------------------------------------ hits
@sound('stinger_soft', 2, 72)
def stinger_soft(rng, v):
    """Something has been standing there for a while. A breath of bowed metal that leans in, then one muted low string."""
    D = 4.0
    N = n(D)
    s = [1, .944][v]
    m = bowed(rng, N, [(f * s, a) for f, a in ((311, .8), (329, .7), (466, .6), (622, .9), (659, .8), (988, .5), (1396, .35), (1975, .2))], 2.5)
    y = .5 * m / 3 * env([(0, 0), (1.25, 1, 'cos'), (1.45, .5, 'cos'), (3.6, 0, 'cos'), (D, 0)], N)
    st = strings(rng, N, [146.8 * s, 155.6 * s, 311 * s, 329.6 * s], 12, (5, 14), .9, 2, 1, circular=False)
    y += .06 * hp(st, 120) * env([(0, 0), (1.3, 1, 'exp'), (1.5, .3, 'cos'), (3.4, 0, 'cos'), (D, 0)], N)
    add(y, piano(rng, 32.7 * s, 2.7, .8, .6), 1.3, .55)
    return fade(wet(y, tail(rng, 2.6, 2.2, **HALL), .6)[:n(4.6)], .05, 1.6)


@sound('stinger_hard', 2, 80)
def stinger_hard(rng, v):
    D = 3.0
    N = n(D)
    s = [1, 1.06][v]
    y = zeros(D)
    c = strings(rng, N, [f * s for f in (277, 294, 311, 554, 587, 622, 1175, 1245, 1319, 2349, 2489)], 24, (6.5, 30), 1.4, 3, 1.2, circular=False, glide=lambda i: np.linspace(0, -160, N))
    y += .34 * unit(hp(c, 150)) * env([(0, 0), (.004, 1), (.25, .7), (1.4, .18, 'exp'), (D, .001, 'exp')], N)
    m = bowed(rng, N, [(f * s, a) for f, a in ((788, .9), (1171, 1), (1840, .9), (2533, .8), (3377, .6))], 7)
    y += .16 * m / 3 * env([(0, 0), (.004, 1), (.5, .35, 'exp'), (D, .001, 'exp')], N)
    add(y, piano(rng, 27.5 * s, 2.8, 1, 1), 0, .6)
    add(y, drum(rng, 44, .26, 1, .6), 0, .55)
    add(y, sheet(rng, 1.8, .9, 84, 1.3), 0, .5)
    y = wet(y, tail(rng, 2.2, 1.8, **HALL), .4)
    return fade(limit(unit(y[:n(3.6)]) * 1.6, -2), .0005, 1.3)


@sound('jumpscare', 1, 112)
def jumpscare(rng, v):
    """Her face. Full level in 3 ms, no build-up, everything at once, then ripped away. The runtime cuts to near silence after."""
    D = 2.3
    N = n(D)
    y = zeros(D)
    k = n(.05)
    add(y, hp(rng.standard_normal(k), 900) * np.exp(-tt(k) / .012), 0, .30)
    add(y, scream(rng, 2.0, [(0, 980), (.06, 1290, 'cos'), (.9, 1180), (1.5, 1360, 'cos'), (2.0, 700, 'cos')], .7, .45) * env([(0, .6), (.004, 1), (1.6, .95), (2.0, 0, 'cos')]), 0, .55)
    add(y, scream(rng, 2.0, [(0, 620), (.08, 830, 'cos'), (1.4, 760), (2.0, 420, 'cos')], .8, .6, .84) * env([(0, .6), (.004, 1), (1.5, .85), (2.0, 0, 'cos')]), .0, .40)
    c = strings(rng, N, (554, 587, 622, 1109, 1175, 1245, 2217, 2349, 2489, 2637), 30, (7, 40), 1.4, 5, 1.3, circular=False)
    y += .32 * unit(hp(c, 250)) * env([(0, 0), (.003, 1), (1.4, .7), (D, .02, 'exp')], N)
    m = bowed(rng, N, [(788, .9), (1171, 1), (1840, .9), (2533, 1), (3377, .8), (4490, .5)], 14)
    y += .10 * m * env([(0, 0), (.003, 1), (1.2, .5), (D, .01, 'exp')], N)
    t = tt(N)
    y += .45 * np.sin(TAU * (34 * t + 62 * .22 * (1 - np.exp(-t / .22)))) * env([(0, 0), (.004, 1), (.9, .4, 'exp'), (D, .01, 'exp')], N)
    add(y, sheet(rng, 1.6, .7, 90, 1.4), 0, .5)
    for at in (0, .09, .17, .31, .42, .60, .71, .93):
        add(y, bell(rng, 1.3, 1, .3, .3), at, .17)
    return fade(limit(sat(unit(y) * 2.6, 1.0), -2, rel=.09), .0004, .35)

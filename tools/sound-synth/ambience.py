"""Weather, building tone, machines, thunder. Loops here are circular signals."""
import numpy as np
from dsp import *
from foley import sound, bell, hit, sheet, _jit, creak, latch
from voice import speak, PHR, puff, EXH

L = {}   # loops: name -> dict(fn, kbps, push)


def loop(name, kbps=64, push=0):
    def d(f):
        L[name] = dict(fn=f, kbps=kbps, push=push)
        return f
    return d


def ctvbp(x, fc, q, warm=.5):
    """Moving bandpass on a periodic signal: run in with the end of the loop so the filter state is periodic too."""
    p = n(warm)
    w = lambda a: np.concatenate([a[-p:], a]) if np.ndim(a) else a
    return tvbp(w(x), w(fc), w(q))[p:]


def cw(rng, N, rate, depth=1.0, lo=0.0):
    return np.maximum(lo, 1 + depth * wander(rng, N, rate, True))


# ------------------------------------------------------------------ rain
def rain(rng, D, spectrum, drops, pane, gutter):
    N = n(D)
    y = noise(rng, N, spectrum) * cw(rng, N, .35, .10) * cw(rng, N, 2.5, .05)
    # near drops: each a tiny impact with its own size, following a power law, so the sheet of noise breaks into grains
    g = np.zeros(N)
    for _ in range(int(D * drops)):
        f = np.exp(rng.uniform(np.log(900), np.log(9000)))
        ta = rng.uniform(.0004, .003)
        t = tt(n(ta * 6))
        a = min(rng.pareto(1.7) + .1, 7)
        add(g, a * np.sin(TAU * f * t) * np.exp(-t / ta), rng.uniform(0, D), rng.choice([-1, 1]), wrap=True)
    y += .16 * g
    for _ in range(int(D * pane)):                  # drops on the window pane and sill
        a = min(rng.pareto(1.8) + .15, 4)
        f = rng.uniform(520, 1500)
        add(y, hit([f, f * 1.9, f * 3.1], [1, .6, .3], [.007, .004, .0025], .04, rng, ms=.6), rng.uniform(0, D), .42 * a, wrap=True)
    t = 0
    while gutter and t < D - .08:                    # a broken gutter dripping into standing water, never quite regular
        add(y, bubble(rng.uniform(430, 1250), rng.uniform(.008, .022), rng.uniform(.4, 1.3), .15), t, 1.0, wrap=True)
        t += rng.gamma(5, 1 / gutter / 5)
    gur = ctvbp(rng.standard_normal(N), 420 * (1 + .22 * wander(rng, N, 6, True)), 5.0)
    y += .8 * gur * cw(rng, N, 9, .7)
    return y


@loop('amb_rain_out', 64, 5)
def amb_rain_out(rng):
    return rain(rng, 20, [(30, -26), (80, -16), (200, -9), (500, -5), (1200, -2), (3000, 0), (6000, -2), (10000, -8), (16000, -20)], 260, 9, 2.6)


@loop('ending_rain', 72, 2)
def ending_rain(rng):
    y = rain(rng, 18, [(30, -20), (80, -12), (200, -7), (500, -4), (1200, -1), (3000, 0), (7000, -1), (12000, -5), (16000, -12)], 900, 0, 5)
    N = len(y)
    leaf = noise(rng, N, [(200, -30), (900, -8), (2400, 0), (5000, -4), (12000, -18)]) * np.maximum(0, 1 + 1.1 * wander(rng, N, 1.1, True))
    y += .35 * leaf
    w = noise(rng, N, [(20, -20), (90, 0), (400, -10), (2000, -34)]) * cw(rng, N, .3, .6)
    y += .35 * w
    add(y, unit(thunder(R('end-thunder'), 5200, 6.5)), 7.5, 1.5, wrap=True)
    return y


@loop('amb_room_tone', 40)
def amb_room_tone(rng):
    """Empty building: air moving in long corridors, standing waves, a pipe that ticks now and then."""
    N = n(20)
    y = noise(rng, N, [(20, -18), (45, 0), (90, -4), (200, -13), (500, -24), (1500, -36), (6000, -48), (15000, -60)]) * cw(rng, N, .25, .18)
    F = np.fft.rfftfreq(N, 1 / SR)
    X = np.fft.rfft(rng.standard_normal(N))
    m = sum(a / (1 + ((F - f) / b) ** 2) for f, b, a in ((57, .9, 1), (86, 1.1, .8), (118, 1.2, .7), (171, 1.6, .5), (236, 2, .42), (343, 2.6, .3), (512, 3.5, .16)))
    r = np.fft.irfft(X * m, N)
    y += .75 * r / np.std(r)
    for t, g in ((3.7, 1), (4.05, .5), (11.2, .7), (16.9, .4)):
        add(y, hit([412, 933, 1610, 2540], [1, .8, .5, .3], [.05, .04, .025, .014], .3, rng, ms=1.6), t, .5 * g, wrap=True)
    return y


@loop('amb_wind', 40)
def amb_wind(rng):
    N = n(24)
    g = wander(rng, N, .22, True) + .4 * wander(rng, N, .8, True)
    g = (g - g.min()) / np.ptp(g)
    x = rng.standard_normal(N)
    y = 1.0 * ctvbp(x, 130 * (1 + 1.1 * g), .8) * (.25 + g ** 1.5)
    y += .55 * ctvbp(rng.standard_normal(N), 330 * (1 + .9 * g), 1.4) * (.1 + g ** 2)
    y += .50 * ctvbp(rng.standard_normal(N), 415 * (1 + .55 * g + .02 * wander(rng, N, 3, True)), 26) * g ** 2.2          # a gap under a door
    y += .28 * ctvbp(rng.standard_normal(N), 905 * (1 + .42 * g + .02 * wander(rng, N, 4, True)), 34) * np.roll(g, n(1.7)) ** 3
    y += .10 * noise(rng, N, [(500, -20), (3000, 0), (12000, -14)]) * g ** 2 * .3
    return y


# ------------------------------------------------------------------ thunder
def thunder(rng, dist, dur, height=3800, wid=.004):
    """Few's model: a crooked lightning channel is a string of small sources, each sending an N-wave. The nearest reach us
    first and sharpest; the far ones arrive over seconds, dulled by the air. The rumble is geometry, not an effect."""
    c, N = 340.0, n(dur)
    p = np.array([dist, 0, 0.0])
    d = np.array([0, 0, 1.0])
    out = [np.zeros(N) for _ in range(5)]
    edges = [900, 1700, 3000, 5200]
    pts = []
    drift = np.zeros(3)
    def walk(p, d, count, g):
        nonlocal drift
        for i in range(count):
            if i % 34 == 0:                          # long straight reaches: where one lies side-on, its waves pile up into a clap
                drift = rng.normal(0, 1, 3) * (.34, .34, .1)
            d = d * .8 + rng.normal(0, .2, 3) + drift
            d[2] = abs(d[2]) * .8 + .10
            d /= np.linalg.norm(d)
            pts.append((p.copy(), d.copy(), g))
            p = p + d * 9
            if g == 1 and rng.random() < .012:
                q = d + rng.normal(0, 1, 3)
                walk(p.copy(), q / np.linalg.norm(q), int(rng.integers(20, 70)), .55)
            if p[2] > height:                       # then runs along inside the cloud
                d[2] = 0
                d[0] += rng.normal(.15, .3)
                p[2] = height
        return p
    walk(p, d, int(height / 9 * 1.9), 1)
    r0 = min(np.linalg.norm(q) for q, _, _ in pts)
    for q, d, g in pts:
        r = np.linalg.norm(q)
        at = (r - r0) / c + .01
        if at > dur - .05:
            continue
        T = wid * (r / 400) ** .25 * rng.uniform(.6, 2.2)
        k = max(6, n(T))
        w = 1 - 2 * np.arange(k) / (k - 1)
        w[:2] *= (.5, .9)
        a = g / r * (.25 + abs(np.dot(q / r, d)) ** .5 * .9) * rng.uniform(.4, 1.6)
        add(out[int(np.searchsorted(edges, r))], w, at, a)
    y = np.zeros(N)
    for x, r in zip(out, (500, 1300, 2300, 4000, 7000)):
        y += lp(lp(x, 9.0e6 / r ** 1.22, 1), 14.0e6 / r ** 1.2, 1)
    h = tail(rng, dur * .75, dur * .7, ((30, 2), (100, 3), (300, -2), (900, -12), (3000, -30)), .45, .12)     # hills throw it back
    y = wet(y, h, .55)[:N]
    lowm = sat(unit(lp(y, 160)) * 3, 1.2)            # harmonics of the rumble, so small speakers keep some of it
    return unit(y) + .22 * bp(lowm, 140, 700)


@sound('thunder_near', 2, 56)
def thunder_near(rng, v):
    y = unit(thunder(rng, [330, 520][v], 4.8, wid=.0032))
    N = n(.16)                                       # the tearing sound just before the crack
    add(y, crackle_burst(rng, .5), 0, .5)
    y = sat(y * 2.6, 1.0)
    return fade(y, .001, 1.5)


def crackle_burst(rng, D):
    N = n(D)
    x = hp(rng.standard_normal(N), 700) * (np.abs(wander(rng, N, 130)) ** 1.6) * env([(0, .4), (.03, 1), (D, .001, 'exp')], N)
    return unit(x)


@sound('thunder_far', 3, 40)
def thunder_far(rng, v):
    D = 6.2
    y = unit(thunder(rng, [2900, 4200, 5600][v], D, wid=.007))
    return fade(sat(y * 1.7) * env([(0, .2), (.5, 1, 'cos'), (D, .9)], len(y)), .15, 2.4)


# ------------------------------------------------------------------ machines
def fire(rng, cyl, g=1.0):
    """One combustion stroke of an old two-cylinder diesel: thump in the block, hard knock, wet exhaust."""
    y = zeros(.3)
    f = 1.0 if cyl else 1.06
    add(y, hit([47 * f, 74 * f, 113 * f, 176 * f, 262 * f, 395 * f], [1, 1, .8, .6, .4, .28], [.045, .04, .032, .024, .018, .012], .25, rng, ms=5), 0, g)
    add(y, hit(_jit(rng, [880, 1430, 2120, 3050, 4300], .02), [.8, 1, .8, .5, .25], [.008, .007, .005, .004, .003], .06, rng, ms=.5, noise_amt=.12, noise_band=(1200, 6000), noise_tau=.004), .002, .32 * g * rng.uniform(.6, 1.3))
    N = n(.12)
    add(y, bp(rng.standard_normal(N), 85, 620) * env([(0, 0), (.012, 1), (.12, .001, 'exp')], N), .028, .42 * g)
    return y


@loop('generator_run', 80)
def generator_run(rng):
    D = 8.0
    N = n(D)
    y = np.zeros(N)
    for i in range(100):                             # 750 rpm, two cylinders, four stroke: 12.5 firings a second
        add(y, fire(rng, i % 2, rng.uniform(.82, 1.05) * (1 if i % 2 else .86)), i * .08 + rng.normal(0, .0012), 1, wrap=True)
        for k in range(2):
            add(y, hit(_jit(rng, [2450, 3720, 5400], .03), [1, .8, .4], [.004, .003, .002], .03, rng, ms=.3), i * .08 + .02 + .04 * k, .07 * rng.uniform(.5, 1.2), wrap=True)
    t = tt(N)
    alt = sum(a * np.sin(TAU * f * t + f) for f, a in ((50, .5), (100, 1), (150, .5), (200, .45), (300, .5), (400, .2), (600, .22), (900, .12)))
    y += .075 * alt * (1 + .25 * np.sin(TAU * 12.5 * t))
    fan = noise(rng, N, [(60, -20), (250, -4), (900, 0), (3000, -10), (9000, -28)]) * (1 + .3 * np.sin(TAU * 25 * t) + .15 * np.sin(TAU * 12.5 * t))
    y += .06 * fan
    add(y, sheet(rng, .5, 2, 150), 2.31, .12, wrap=True)
    return cconv(y, np.concatenate([[1.0], .9 * tail(rng, .7, .6, ((63, 0), (400, 0), (3000, -6), (9000, -20)))]))


@sound('generator_start', 1, 80)
def generator_start(rng, v):
    """Cranking against compression, two coughs, then it catches. Running by 2.0 s: the lights follow at 2.2 s."""
    D = 4.6
    N = n(D)
    y = zeros(D)
    crank = env([(0, 0), (.12, .6, 'cos'), (1.3, 1), (1.7, .2, 'cos'), (1.9, 0), (D, 0)], N)
    t = 0.05
    while t < 1.65:                                  # compression strokes: the starter groans and slows on each one
        d = .34 - .10 * t / 1.65
        M = n(d)
        g = bp(rng.standard_normal(M), 120, 900) * np.sin(np.linspace(0, np.pi, M)) ** 2
        add(y, g, t, .28)
        add(y, hit([61, 97, 154], [1, .7, .4], [.05, .04, .03], .2, rng, ms=9), t + d * .6, .5)
        t += d
    slow = 1 - .28 * np.abs(np.sin(np.cumsum(env([(0, 1.45), (1.65, 2.05), (D, 2.05)], N)) / SR * TAU * .5 * 1.0))
    f = 178 * slow * env([(0, .5), (.3, 1, 'cos'), (1.6, 1.15), (D, 1.15)], N)
    ph = np.cumsum(f) / SR
    whine = sat(np.sin(TAU * ph) + .6 * np.sin(TAU * 2 * ph) + .5 * np.sin(TAU * 5.02 * ph) + .3 * np.sin(TAU * 11 * ph), 1.4)
    y += .20 * bp(whine, 150, 4200) * crank
    for at, g in ((.92, .7), (1.22, .9)):
        add(y, fire(rng, 0, g * 1.2), at)
    t, i = 1.52, 0
    while t < D:
        r = np.interp(t, [1.52, 2.2, 3.0], [6.0, 13.6, 12.5])
        add(y, fire(rng, i % 2, np.interp(t, [1.5, 1.9, 2.6], [.8, 1.35, 1.0]) * rng.uniform(.85, 1.1)), t)
        t += 1 / r * (1 + .05 * rng.standard_normal() * (t < 2.3))
        i += 1
    y = wet(y, tail(rng, .8, .7, ((63, 0), (400, 0), (3000, -6), (9000, -20))), .4)[:N]
    return fade(sat(unit(y) * 1.5), .01, 1.3)


def ballast(rng, N, bright=1.0):
    t = tt(N)
    y = np.zeros(N)
    for k in range(1, 34):
        a = k ** (-.85 / bright) * (1.5 if k % 3 == 0 else 1) * rng.uniform(.35, 1.1)
        y += a * np.sin(TAU * 100 * k * t + rng.uniform(0, TAU))
    return y


@loop('lights_hum', 56)
def lights_hum(rng):
    N = n(6)
    y = ballast(rng, N) * cw(rng, N, 1.5, .06) + .5 * ballast(rng, N, 1.3) * cw(rng, N, 4, .14)
    gate = np.abs(np.sin(TAU * 50 * tt(N))) ** 5
    y += .30 * noise(rng, N, [(800, -20), (3000, 0), (7000, -3), (14000, -22)]) * gate
    return y


@sound('lights_hum_on', 1, 72)
def lights_hum_on(rng, v):
    """Tubes striking one after another down the corridor: relay clack, tink-tink of the starter, then the ballast sings."""
    D = 4.2
    y = zeros(D)
    for at, g, br in ((.02, 1, 1), (.34, .6, .8), (.62, .8, .9), (1.05, .4, .7), (1.32, .5, .8), (1.9, .28, .6), (2.5, .2, .5)):
        add(y, hit([190, 340, 560, 1210], [1, .8, .6, .3], [.03, .025, .02, .012], .2, rng, ms=2.0, noise_amt=.08), at, .75 * g)
        for k in range(int(rng.integers(2, 5))):
            q = at + .06 + k * rng.uniform(.06, .14)
            f = rng.uniform(3300, 4700)
            add(y, modal([f, f * 1.73, f * 2.6], [1, .6, .3], [.028, .018, .01], .2, rng), q, .26 * g)
            M = n(.05)
            add(y, ballast(rng, M, br) * env([(0, 1), (.05, 0)], M), q, .045 * g)
        M = n(max(.3, D - at - .4))
        add(y, ballast(rng, M, br) * env([(0, 0), (.05, 1), (M / SR, .6)], M), at + .4, .035 * g)
    y = wet(y, tail(rng, 1.4, 1.2, ((63, -10), (400, 0), (3000, -3), (9000, -14)), .5, .012), .4)[:n(D)]
    return fade(y, .001, 1.4)


@loop('radio_static', 56)
def radio_static(rng):
    D = 10
    N = n(D)
    y = noise(rng, N, [(120, -30), (400, -4), (1200, 0), (3200, -3), (5200, -30), (9000, -60)]) * cw(rng, N, 1.2, .35, .15) * cw(rng, N, 14, .22, .2)
    for k, (f, d, g) in enumerate(((1150, 420, .35), (2230, 260, .16))):   # heterodyne whistles sliding between stations
        fi = f + d * wander(rng, N, .5, True)
        fi += (np.round(fi.sum() / SR) - fi.sum() / SR) * SR / N
        y += g * np.sin(TAU * np.cumsum(fi) / SR) * np.maximum(0, wander(rng, N, .7, True))
    vo = speak(rng, [(p[0], p[1] * 1.25, *p[2:]) for p in PHR[3] + [('-', .4)] + PHR[0]], lambda u: 175 * (1 + .04 * np.sin(u * 60)), scale=.97, smear=.09, bw=1.7)[::-1]
    vo = bp(vo, 420, 2300)
    add(y, vo / np.std(vo), 3.2, .30, wrap=True)
    for _ in range(int(D * 16)):
        f = np.exp(rng.uniform(np.log(600), np.log(4200)))
        add(y, modal([f], [min(rng.pareto(1.2) + .2, 8)], [rng.uniform(.0004, .003)], .02), rng.uniform(0, D), .7, wrap=True)
    return y


@loop('matron_bell_walk', 64)
def matron_bell_walk(rng):
    """The bell hanging from her hand as she walks. Mostly the clapper just touching; every few steps it speaks. She limps."""
    D = 16.0
    y = np.zeros(n(D))
    gaps = np.array([.86, 1.22] * 8) * (1 + .05 * rng.standard_normal(16))
    ts = np.concatenate([[0], np.cumsum(gaps * D / gaps.sum())[:-1]]) + .05
    for i, t in enumerate(ts):
        loud = i in (3, 6, 10, 15)
        fo = rng.uniform(.62, .78) if loud else rng.uniform(.14, .34)
        add(y, bell(rng, 3.2 if loud else 1.4, fo, .8 if loud else .26, crack=.06), t, 1 if loud else .7, wrap=True)
        if loud or rng.random() < .5:
            add(y, bell(rng, 1.6, fo * .5, .4, crack=0), t + rng.uniform(.2, .36), .6, wrap=True)
        M = n(.34)
        add(y, bp(rng.standard_normal(M), 1200, 5200) * np.sin(np.linspace(0, np.pi, M)) ** 2, t - .05, .006, wrap=True)       # wet cloth
        c = unit(creak(rng, .3, 60, 160, [(0, 0), (.1, 1, 'cos'), (.3, 0, 'cos')]))
        add(y, c, t + .3, .018, wrap=True)                                                                                    # leather strap
    return y

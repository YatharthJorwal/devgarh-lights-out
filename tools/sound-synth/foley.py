"""Foley: footsteps, doors, lockers, small objects, switches, impacts, glass, water, bell, telephone bell."""
import numpy as np
from dsp import *

S = {}   # name -> dict(fn, variants, kbps)


def sound(name, variants=1, kbps=64):
    def d(f):
        S[name] = dict(fn=f, variants=variants, kbps=kbps)
        return f
    return d


# ------------------------------------------------------------------ footsteps
def _jit(rng, xs, s=.06):
    return [x * (1 + s * rng.standard_normal()) for x in xs]


def _scrape(rng, dur, band, shape):
    """Sole dragging: noise whose level follows the load, roughened at grain rate."""
    N = n(dur)
    x = bp(rng.standard_normal(N), *band)
    rough = np.abs(bp(rng.standard_normal(N), 30, 260, 1))
    rough /= rough.mean()
    return x * (.35 + .65 * rough) * env(shape, N)


def step(rng, kind):
    dur = {'wet': .62, 'glass': .6, 'wood': .5}.get(kind, .42)
    y = zeros(dur)
    h, toe = .008, .008 + rng.uniform(.085, .13)
    k = rng.uniform(.85, 1.15)
    if kind in ('tile', 'wet', 'glass'):          # terrazzo: stiff floor, so the shoe and leg ring, not the ground
        body = hit(_jit(rng, [92, 168, 305]), [1, .8, .5], [.022, .014, .008], .16, rng, ms=5)
        click = hit(_jit(rng, [560, 1120, 1750, 2500, 3500, 5100]), [.35, .55, .62, .5, .3, .16], [.010, .009, .007, .0055, .004, .003], .06, rng, ms=.55, noise_amt=.10, noise_band=(1800, 9500), noise_tau=.004)
        ball = hit(_jit(rng, [120, 235, 520, 1250, 2600]), [.7, .5, .3, .16, .1], [.018, .012, .008, .005, .003], .1, rng, ms=3.2, noise_amt=.05, noise_band=(900, 6000), noise_tau=.009)
        gc, ga = 12, .022
    elif kind == 'wood':                          # boards on joists over a void: low modes, long enough to hear a note
        f0 = rng.uniform(84, 104)
        body = hit([f0, f0 * 1.52, f0 * 2.61, f0 * 3.72, f0 * 5.3, f0 * 7.9], [.45, .6, 1, .85, .55, .32], [.075, .06, .046, .03, .02, .012], .4, rng, ms=4)
        click = hit(_jit(rng, [640, 1080, 1720, 2500]), [.5, .4, .26, .14], [.012, .009, .006, .004], .07, rng, ms=1.5, noise_amt=.05, noise_band=(900, 5000), noise_tau=.006)
        ball = hit([f0 * 1.1, f0 * 1.7, f0 * 2.9, 700, 1250], [.5, .6, .7, .35, .18], [.06, .05, .03, .01, .006], .3, rng, ms=5)
        gc, ga = 6, .012
    else:                                         # raw concrete: dead, dull, gritty
        body = hit(_jit(rng, [74, 128, 210]), [1, .7, .35], [.02, .014, .009], .14, rng, ms=7)
        click = hit(_jit(rng, [390, 640, 980, 1600]), [.6, .55, .36, .2], [.009, .007, .005, .004], .05, rng, ms=1.6, noise_amt=.09, noise_band=(500, 3800), noise_tau=.008)
        ball = hit(_jit(rng, [105, 190, 420]), [.6, .4, .25], [.016, .01, .007], .1, rng, ms=6, noise_amt=.05, noise_band=(500, 3500), noise_tau=.014)
        gc, ga = 80, .05
    add(y, body, h, .7 * k)
    add(y, click, h, .8 * k)
    add(y, ball, toe, .5 * k)
    # grit under the sole: some at the heel, most as the foot rolls
    roll = lambda p: np.exp(-((p - .15) / .12) ** 2) * .8 + np.exp(-((p - .62) / .2) ** 2)
    add(y, crackle(rng, .24, gc, (1800, 8500), (.0003, .0012), roll), h, ga)
    s = _scrape(rng, .2, (700, 5200) if kind != 'concrete' else (900, 6500), [(0, 0), (.05, .3, 'cos'), (.12, 1, 'cos'), (.2, 0, 'cos')])
    add(y, s, h + .02, .005 if kind != 'concrete' else .022)
    if kind == 'wet':
        # sole slaps a film of water, throws droplets, then sucks free as it lifts
        N = n(.13)
        slap = tvbp(rng.standard_normal(N), env([(0, 4200), (.13, 1300, 'exp')], N), 1.1) * env([(0, 0), (.004, 1), (.13, .001, 'exp')], N)
        add(y, slap, h + .001, .5)
        add(y, slap[::1] * .6, toe, .5)
        for _ in range(rng.integers(9, 15)):
            f = np.exp(rng.uniform(np.log(700), np.log(3600)))
            add(y, bubble(f, rng.uniform(.004, .013), rng.uniform(.04, .16)), h + abs(rng.normal(.02, .09)))
        N = n(.11)
        suck = tvbp(rng.standard_normal(N), env([(0, 700), (.11, 2100, 'exp')], N), 2.5) * env([(0, 0), (.08, 1, 'cos'), (.11, 0)], N)
        add(y, suck, toe + .12, .35)
    if kind == 'glass':
        for c, cnt, at in ((.05, 26, h), (.12, 46, toe - .01), (.1, 12, toe + .13)):
            for _ in range(cnt):
                f = np.exp(rng.uniform(np.log(2300), np.log(11500)))
                a = min(rng.pareto(1.5) + .1, 5) * .05
                add(y, a * modal([f, f * rng.uniform(1.4, 1.9)], [1, .6], [rng.uniform(.002, .02), .004], .08, rng), at + rng.uniform(0, c))
        add(y, crackle(rng, .22, 160, (2500, 12000), (.0002, .0009), roll), h, .075)
    return fade(y, .001, .05)


for _k in ('tile', 'wood', 'concrete', 'wet', 'glass'):
    sound('step_' + _k, 5, 64)(lambda rng, v, k=_k: step(rng, k))


@sound('matron_step', 4, 48)
def matron_step(rng, v):
    """A bare, wet foot: soft heel, skin slap, then the hem and the toes dragging. No shoe click at all."""
    y = zeros(.95)
    add(y, hit(_jit(rng, [58, 96, 171, 290]), [1, .8, .4, .16], [.04, .028, .016, .01], .3, rng, ms=11), .01, 1)
    N = n(.07)
    add(y, bp(rng.standard_normal(N), 380, 2100) * env([(0, 0), (.003, 1), (.07, .001, 'exp')], N), .07, .17)
    add(y, _scrape(rng, .62, (260, 2300), [(0, 0), (.1, .5, 'cos'), (.36, 1, 'cos'), (.62, 0, 'cos')]), .2, .022 * rng.uniform(.7, 1.4))
    add(y, _scrape(rng, .7, (1800, 7000), [(0, 0), (.35, 1, 'cos'), (.7, 0, 'cos')]), .12, .005)
    return fade(y, .002, .08)


# ------------------------------------------------------------------ the bell
BELL_F = 742.0
#        hum   prime tierce quint nominal ... : the minor third (1.2) is what makes a bell sound like a bell, and sad
BELL_R = [.503, 1.0, 1.197, 1.506, 2.0, 2.51, 2.67, 3.02, 3.36, 4.18, 5.12, 6.24, 7.45, 8.9]
BELL_A = [.42, .62, .70, .26, 1.0, .30, .34, .42, .20, .30, .20, .13, .08, .05]
BELL_T = [3.4, 2.1, 1.9, 1.1, 1.25, .75, .70, .55, .45, .32, .22, .15, .10, .07]


def bell(rng, dur=4.5, force=1.0, damp=1.0, crack=.12, pos=None):
    """Brass handbell. A harder strike is brighter (shorter clapper contact), a hand on the shoulder shortens it."""
    a = np.array(BELL_A) * (.75 + .5 * rng.random(len(BELL_A)))
    a *= np.array(BELL_R) ** (-.55 * (1 - force))
    y = modal(np.array(BELL_R) * BELL_F, a, np.array(BELL_T) * damp, dur, rng, split=.0032)
    y = conv(y, pulse(.28 + .9 * (1 - force)))[:len(y)]
    y = unit(y)
    k = n(.05)
    c = modal([3100, 4700, 6900, 9800], [1, .8, .6, .4], [.006, .005, .003, .002], .05, rng) + .5 * hp(rng.standard_normal(k), 3500) * np.exp(-tt(k) / .0025)
    add(y, c, 0, .09 * force)
    if crack:                                     # hairline crack: the edges buzz against each other while it is loud
        L = min(len(y), n(.5))
        b = np.maximum(0, y[:L]) ** 3 * np.exp(-tt(L) / .11)
        y[:L] += crack * hp(b, 1800) * 6
    return fade(y, .0001, dur * .3) * force


@sound('bell_single', 3, 72)
def bell_single(rng, v):
    y = zeros(3.0)
    add(y, bell(rng, 2.95, 1.0), .004)
    if v != 1:                                    # the clapper comes back once
        add(y, bell(rng, 2.6, .45, .9), .004 + rng.uniform(.24, .33), .38)
    return fade(y, .0005, .9)


@sound('bell_far', 2, 48)
def bell_far(rng, v):
    y = zeros(2.6)
    add(y, bell(rng, 2.5, .8, crack=0), .01)
    if v:
        add(y, bell(rng, 2.2, .5, crack=0), .36, .45)
    y = lp(lp(y, 2100, 1), 3800, 2)
    y = wet(y, tail(rng, 2.4, 2.0, ((63, -14), (250, -4), (700, 0), (2000, -6), (6000, -26)), .6, .03), .75)
    return fade(y[:n(3.6)], .001, 1.5)


# ------------------------------------------------------------------ doors
WOOD = ([108, 163, 226, 318, 437, 590, 812, 1120], [1, .85, .8, .55, .42, .3, .18, .1], [.10, .085, .07, .055, .04, .03, .02, .012])
LATCH = ([1240, 1910, 2780, 3920, 5450, 7300], [.6, .9, 1, .7, .5, .3], [.02, .018, .016, .012, .008, .005])


def latch(rng, g=1.0, ms=.5):
    y = zeros(.16)
    f = _jit(rng, LATCH[0], .04)
    add(y, hit(f, LATCH[1], LATCH[2], .12, rng, ms=ms, noise_amt=.15, noise_tau=.003), 0, g)
    add(y, hit([320, 610, 980], [1, .7, .4], [.014, .01, .008], .06, rng, ms=2), .001, g * .7)
    return y


def creak(rng, dur, lo, hi, level, gate=.0, body=None, jitter=.045):
    """Dry hinge: stick-slip pulses whose rate wanders with the door's speed, ringing the hinge plate and the leaf."""
    N = n(dur)
    w = wander(rng, N, 3.2) * .55 + wander(rng, N, 9) * .22 + .5 * np.sin(np.linspace(0, np.pi, N))
    w = (w - w.min()) / (np.ptp(w) + 1e-9)
    rate = lo * (hi / lo) ** w
    a = np.clip(env(level, N) * (1 + .5 * wander(rng, N, 5)), 0, None)
    if gate:
        a *= np.clip((wander(rng, N, 3.5) + gate) * 3, 0, 1)
    x = stickslip(rng, dur, rate, jitter, a)
    f, q, g = body or ([285, 415, 640, 905, 1330, 1840, 2560, 3400, 4600], [14, 16, 20, 24, 26, 26, 24, 20, 16], [.5, .8, 1, .95, .8, .62, .42, .24, .12])
    y = np.zeros(N)
    for fk, qk, gk in zip(f, q, g):
        y += gk * tvbp(x, fk * (1 + .02 * wander(rng, N, 2)), qk)
    return y + .08 * hp(x, 900)


@sound('door_creak', 3, 56)
def door_creak(rng, v):
    d = [2.7, 1.9, 3.3][v]
    y = creak(rng, d, [38, 62, 24][v], [260, 420, 190][v], [(0, 0), (.25, .8, 'cos'), (d * .6, 1, 'cos'), (d, 0, 'cos')], gate=[.9, 1.2, .5][v])
    return fade(y, .02, .15)


@sound('door_open', 3, 64)
def door_open(rng, v):
    y = zeros(1.75)
    # knob turns, spring winds, tongue leaves the plate
    add(y, crackle(rng, .13, 12, (1500, 5200), (.001, .003)), .01, .035)
    add(y, latch(rng, .75), .15)
    add(y, hit(*WOOD, .3, rng, ms=5), .16, .16)
    c = unit(creak(rng, 1.35, 55 + 15 * v, 300 + 60 * v, [(0, 0), (.08, 1, 'cos'), (.5, .55, 'cos'), (1.35, 0, 'cos')], gate=.8))
    add(y, c, .24, .34)
    N = n(.9)
    add(y, bp(rng.standard_normal(N), 90, 520) * env([(0, 0), (.3, 1, 'cos'), (.9, 0, 'cos')], N), .3, .035)
    return fade(y, .002, .1)


@sound('door_close', 3, 64)
def door_close(rng, v):
    y = zeros(1.35)
    c = unit(creak(rng, .55, 70, 260, [(0, 0), (.1, .6, 'cos'), (.55, .1, 'cos')], gate=.6))
    add(y, c, 0, .16)
    add(y, hit(*WOOD, .55, rng, ms=4.5, noise_amt=.05, noise_band=(200, 1800), noise_tau=.02), .56, 1.0)
    add(y, latch(rng, .5), .575)
    add(y, latch(rng, .28), .575 + rng.uniform(.05, .08))
    add(y, glass_rattle(rng, .4, 6), .57, .1)
    return fade(y, .002, .1)


def glass_rattle(rng, dur, bounces):
    """A loose pane chattering in its putty: a bouncing contact that gets faster and quieter."""
    y = zeros(dur + .1)
    t, gap, a = 0, .035, 1
    modes = _jit(rng, [980, 1650, 2480, 3600, 5100], .05)
    for _ in range(bounces):
        add(y, hit(modes, [.6, 1, .8, .5, .3], [.02, .022, .018, .012, .008], .1, rng, ms=.5), t, a)
        t += gap * rng.uniform(.8, 1.25)
        gap *= .8
        a *= rng.uniform(.6, .85)
        if t > dur:
            break
    return y


@sound('door_slam', 2, 80)
def door_slam(rng, v):
    y = zeros(2.1)
    add(y, hit([46, 71, 98, 142], [1, .9, .7, .5], [.16, .13, .1, .08], .9, rng, ms=7), .006, 1.0)
    add(y, hit(*WOOD, .7, rng, ms=1.6, noise_amt=.25, noise_band=(150, 5000), noise_tau=.018), .004, 1.2)
    add(y, hit([1500, 2150, 3300], [1, .7, .5], [.012, .009, .006], .06, rng, ms=.6, noise_amt=.5, noise_band=(1200, 9000), noise_tau=.006), .003, .5)
    add(y, latch(rng, 1.0, .3), .012, .6)
    add(y, glass_rattle(rng, .7, 14), .016, .42)
    add(y, hit(*WOOD, .5, rng, ms=4), .11 + .03 * v, .22)          # the leaf bounces in the frame once
    add(y, crackle(rng, 1.2, 34, (900, 5200), (.0006, .003), lambda p: np.exp(-p * 3.2)), .12, .035)   # plaster dust and flakes
    y = sat(unit(y) * 1.6, 1.0)
    return fade(wet(y, tail(rng, 1.1, 1.1, ((63, 2), (250, 0), (2000, -5), (8000, -18)), .55, .012), .42)[:n(2.2)], .0008, .5)


@sound('door_locked', 2, 64)
def door_locked(rng, v):
    y = zeros(1.0)
    t = .01
    for i in range(3 + v):
        add(y, latch(rng, rng.uniform(.6, 1), .6), t)
        add(y, hit(*WOOD, .22, rng, ms=5), t + .012, rng.uniform(.3, .5))
        add(y, glass_rattle(rng, .1, 3), t + .015, .14)
        t += rng.uniform(.13, .2)
    return fade(y, .001, .1)


@sound('bolt_release', 1, 80)
def bolt_release(rng, v):
    """Electric dead bolt: mains buzz in the solenoid, plunger slams back, bar drops, whole door frame rings."""
    y = zeros(2.6)
    N = n(.42)
    t = tt(N)
    buzz = sat(sum(np.sin(TAU * 100 * k * t + k) / k ** .7 for k in range(1, 22)) * .4, 2) * env([(0, 0), (.02, .7), (.38, 1), (.42, 0)], N)
    add(y, bp(buzz, 90, 3800), .02, .16)
    steel = ([188, 342, 611, 987, 1530, 2210, 3140, 4600], [.8, 1, .9, .8, .6, .5, .36, .2], [.28, .24, .2, .17, .12, .09, .06, .04])
    add(y, hit(*steel, 1.6, rng, ms=.9, noise_amt=.3, noise_band=(500, 7000), noise_tau=.01), .43, 1.0)
    add(y, hit([52, 88, 131], [1, .8, .6], [.12, .1, .08], .6, rng, ms=6), .43, .9)
    add(y, hit(*steel, 1.4, rng, ms=1.4, noise_amt=.12), .66, .55)
    N = n(.5)
    add(y, modal([1720, 2930, 4260], [1, .7, .4], [.12, .1, .07], .5, rng) * (1 + .8 * np.sin(TAU * 31 * tt(N))), .68, .07)   # return spring
    y = wet(y, tail(rng, 1.8, 1.8, ((63, 0), (400, 0), (3000, -8), (9000, -22)), .55, .014), .5)
    return fade(sat(unit(y[:n(2.8)]) * 1.3), .002, .7)


# ------------------------------------------------------------------ steel locker
def sheet(rng, dur, ms, lo=95, bright=1.0):
    """Thin steel sheet: dense inharmonic modes, highs die first."""
    k = 46
    f = np.sort(np.exp(rng.uniform(np.log(lo), np.log(5200), k)))
    tau = .30 * (lo / f) ** .42 * rng.uniform(.6, 1.3, k)
    a = (f / lo) ** (.12 * bright) * rng.uniform(.4, 1, k)
    return unit(hit(f, a, tau, dur, rng, ms=ms * .55, noise_amt=.0))


@sound('locker_open', 2, 64)
def locker_open(rng, v):
    y = zeros(1.25)
    add(y, latch(rng, .8), .01)
    add(y, sheet(rng, .6, 2.2), .02, .35)
    thin = ([520, 830, 1290, 1980, 2870, 4100], [20, 26, 30, 32, 30, 24], [.5, .8, 1, .9, .6, .3])
    add(y, unit(creak(rng, .8, 90, 520, [(0, 0), (.1, 1, 'cos'), (.8, 0, 'cos')], gate=.7, body=thin)), .12, .22)
    add(y, sheet(rng, .5, 5), .55, .1)
    return fade(y, .001, .15)


@sound('locker_close', 2, 64)
def locker_close(rng, v):
    y = zeros(1.1)
    thin = ([520, 830, 1290, 1980, 2870], [20, 26, 30, 32, 30], [.5, .8, 1, .8, .5])
    add(y, unit(creak(rng, .4, 110, 420, [(0, 0), (.1, 1, 'cos'), (.4, .2, 'cos')], gate=.6, body=thin)), 0, .14)
    add(y, sheet(rng, .7, 2.6), .4, .75)
    add(y, hit([74, 118, 187], [1, .8, .5], [.07, .055, .04], .3, rng, ms=7), .4, .5)
    add(y, latch(rng, .6), .43)
    return fade(y, .001, .2)


# ------------------------------------------------------------------ small objects
CERAMIC = [2650, 4180, 5930, 7640, 9900]


@sound('pickup_fuse', 2, 64)
def pickup_fuse(rng, v):
    """Porcelain body, brass caps: a short dry clink, a second one as it is lifted."""
    y = zeros(.6)
    for at, g in ((.01, 1), (.075, .45), (.19, .7)):
        add(y, hit(_jit(rng, CERAMIC, .02), [1, .8, .6, .35, .2], [.022, .017, .012, .008, .005], .12, rng, ms=.25, noise_amt=.1, noise_tau=.002), at, g)
        add(y, hit([410, 760, 1320], [1, .8, .5], [.012, .01, .007], .06, rng, ms=1.8), at, .5 * g)
    add(y, modal([3380, 5210, 8020], [1, .7, .4], [.07, .05, .03], .3, rng), .19, .12)
    add(y, _scrape(rng, .16, (900, 5200), [(0, 0), (.05, 1, 'cos'), (.16, 0, 'cos')]), .03, .03)
    return fade(y, .0005, .06)


@sound('pickup_key', 2, 64)
def pickup_key(rng, v):
    y = zeros(1.0)
    base = [2130, 3420, 4870, 6350, 8240, 10100]
    t = .008
    for i in range(7):
        add(y, hit(_jit(rng, base, .09), rng.uniform(.3, 1, 6), rng.uniform(.03, .13, 6), .5, rng, ms=.2, noise_amt=.05, noise_tau=.0015), t, rng.uniform(.25, 1) * (.9 ** i))
        t += rng.uniform(.03, .15)
    return fade(y, .0005, .15)


@sound('pickup_battery', 1, 56)
def pickup_battery(rng, v):
    y = zeros(.55)
    for at, g in ((.01, 1), (.09, .8), (.21, .5)):
        add(y, hit(_jit(rng, [510, 930, 1640, 2890, 4300]), [1, .9, .7, .4, .25], [.014, .012, .009, .006, .004], .08, rng, ms=.8, noise_amt=.05, noise_tau=.003), at, g)
    add(y, _scrape(rng, .22, (1200, 6500), [(0, 0), (.08, 1, 'cos'), (.22, 0, 'cos')]), .1, .05)
    return fade(y, .001, .06)


def paper(rng, dur, count, shape):
    y = crackle(rng, dur, count, (700, 9000), (.0002, .0011), shape, 1.25) * .5
    N = len(y)
    e = np.array([shape(p) for p in np.linspace(0, 1, 200)])
    e = np.interp(np.linspace(0, 1, N), np.linspace(0, 1, 200), e)
    y += bp(rng.standard_normal(N), 900, 7000) * e * .10 * (1 + .6 * wander(rng, N, 22))
    return y + .5 * bp(y, 1500, 2600)


@sound('paper_open', 2, 64)
def paper_open(rng, v):
    return fade(paper(rng, .95, 420, lambda p: .9 * np.exp(-((p - .2) / .12) ** 2) + .55 * np.exp(-((p - .55) / .1) ** 2) + .3 * np.exp(-((p - .8) / .1) ** 2) + .03), .01, .1)


@sound('paper_close', 1, 56)
def paper_close(rng, v):
    y = paper(rng, .6, 240, lambda p: np.exp(-((p - .25) / .14) ** 2) + .4 * np.exp(-((p - .62) / .1) ** 2) + .02)
    add(y, hit([190, 340, 620], [1, .6, .3], [.012, .009, .006], .06, rng, ms=5), .42, .35 * np.max(np.abs(y)))
    return fade(y, .01, .08)


@sound('fuse_insert', 2, 64)
def fuse_insert(rng, v):
    """Porcelain drags along the clip, sprung brass jaws snap shut, the steel box answers."""
    y = zeros(.9)
    N = n(.2)
    add(y, stickslip(rng, .2, env([(0, 300), (.2, 700, 'exp')], N), .2, env([(0, 0), (.1, .5), (.2, 1)], N)), .01, .08)
    add(y, _scrape(rng, .2, (1600, 8000), [(0, 0), (.15, 1, 'cos'), (.2, 0)]), .01, .06)
    add(y, hit(_jit(rng, CERAMIC, .03), [.7, .6, .4, .3, .2], [.018, .014, .01, .007, .005], .1, rng, ms=.3), .21, .5)
    add(y, latch(rng, 1.0, .35), .215)
    add(y, sheet(rng, .55, 1.8, 170), .216, .42)
    add(y, hit([95, 160, 260], [1, .8, .5], [.05, .04, .03], .25, rng, ms=5), .216, .55)
    return fade(y, .001, .12)


@sound('lever', 1, 80)
def lever(rng, v):
    """The big knife switch: a stiff iron arm, then copper blades driven into their jaws, then the arc."""
    y = zeros(2.0)
    iron = ([240, 390, 660, 1080, 1720, 2600], [14, 18, 22, 24, 22, 18], [.7, 1, 1, .7, .45, .25])
    add(y, unit(creak(rng, .55, 60, 240, [(0, 0), (.1, .7, 'cos'), (.5, 1), (.55, 0)], body=iron, jitter=.09)), .01, .4)
    add(y, sheet(rng, 1.1, 1.1, 120, 1.2), .56, .8)
    add(y, hit([63, 104, 171, 288], [1, .9, .7, .5], [.12, .1, .07, .05], .6, rng, ms=5), .56, 1.0)
    add(y, latch(rng, 1.2, .3), .562)
    N = n(.5)
    arc = hp(rng.standard_normal(N), 1800) * (np.maximum(0, np.sin(TAU * 100 * tt(N))) ** 6) * env([(0, 1), (.09, .25, 'exp'), (.5, .001, 'exp')], N)
    add(y, arc, .565, .4)
    add(y, crackle(rng, .6, 40, (2500, 11000), (.0002, .001), lambda p: np.exp(-p * 5)), .57, .09)
    y = wet(y, tail(rng, 1.3, 1.2, ((63, 0), (400, 0), (3000, -6), (9000, -18)), .5, .01), .35)
    return fade(sat(unit(y[:n(2.1)]) * 1.4), .002, .5)


# ------------------------------------------------------------------ torch
def switch(rng, up):
    y = zeros(.12)
    f = [1180, 2350, 3820, 5600] if up else [930, 1890, 3110, 4700]
    add(y, hit(f, [.7, 1, .7, .4], [.006, .005, .0035, .0025], .04, rng, ms=.35, noise_amt=.2, noise_tau=.0012), .002, .45)
    add(y, hit(f, [1, .9, .6, .3], [.009, .007, .005, .003], .05, rng, ms=.4, noise_amt=.25, noise_tau=.0015), .013 if up else .019, 1)
    add(y, hit([260, 480], [1, .6], [.008, .006], .04, rng, ms=2), .013 if up else .019, .5)
    return fade(y, .0005, .02)


sound('torch_on', 1, 64)(lambda rng, v: switch(rng, True))
sound('torch_off', 1, 64)(lambda rng, v: switch(rng, False))


@sound('torch_flicker', 3, 56)
def torch_flicker(rng, v):
    y = zeros(.4)
    N = len(y)
    g = np.repeat(rng.random(40) > .55, N // 40 + 1)[:N].astype(float)
    g = lp(g, 400, 1)
    y += bp(rng.standard_normal(N), 2200, 7800) * g * .10
    y += crackle(rng, .4, 14, (1500, 7000), (.0002, .0012)) * .22
    y += np.sin(TAU * 3950 * tt(N)) * g * .02
    return fade(y, .002, .06)


# ------------------------------------------------------------------ impacts and breakage
@sound('metal_bang', 3, 56)
def metal_bang(rng, v):
    """Something heavy and hollow, rooms away: a trolley, a duct, a steel door."""
    y = zeros(2.6)
    lo = [70, 104, 58][v]
    k = 34
    f = np.sort(np.exp(rng.uniform(np.log(lo), np.log(3400), k)))
    m = lambda ms: unit(hit(f, (f / lo) ** -.15 * rng.uniform(.4, 1, k), .55 * (lo / f) ** .45 * rng.uniform(.5, 1.3, k), 2.4, rng, ms=ms, split=.004))
    add(y, m(.8), .005, 1)
    add(y, hit([49, 78, 122], [1, .8, .6], [.11, .09, .07], .5, rng, ms=8), .005, .7)
    if v != 1:
        for at, g in ((.21, .4), (.33, .2), (.40, .1)):
            add(y, m(1.3), at * rng.uniform(.9, 1.1), g)
    else:
        N = n(.9)
        add(y, stickslip(rng, .9, env([(0, 55), (.9, 24, 'exp')], N), .15, env([(0, 0), (.1, 1), (.9, 0)], N)), .3, .16)
    y = wet(y, tail(rng, 2.2, 2.0, ((63, 0), (300, 0), (1500, -6), (6000, -24)), .55, .02), .9)
    return fade(lp(y[:n(3.4)], 4200, 1), .001, 1.0)


@sound('knock', 2, 56)
def knock(rng, v):
    """Small knuckles on a steel cupboard door, from inside. Three, evenly spaced: patient."""
    y = zeros(1.7)
    t = .01
    for i in range(3):
        add(y, hit([148, 231, 352, 517, 760, 1130, 1700], [1, .95, .7, .5, .35, .2, .1], [.07, .06, .05, .04, .03, .02, .012], .4, rng, ms=1.3, noise_amt=.05, noise_band=(300, 2500), noise_tau=.006), t, [1, .9, 1.05][i])
        add(y, sheet(rng, .4, 3.0, 140), t, .16)
        t += [.42, .30][v] * rng.uniform(.97, 1.03)
    return fade(y, .001, .2)


@sound('glass_break', 2, 72)
def glass_break(rng, v):
    y = zeros(2.2)
    N = n(.09)
    add(y, hp(rng.standard_normal(N), 1100) * np.exp(-tt(N) / .012), .004, .5)
    add(y, hit([310, 540, 890], [1, .8, .6], [.02, .016, .012], .1, rng, ms=1.5), .004, .6)
    for _ in range(170):                           # shards leave the frame, then bounce on terrazzo
        big = rng.random() < .15
        f = np.exp(rng.uniform(np.log(1500 if big else 2800), np.log(5000 if big else 13000)))
        at = .01 + (rng.exponential(.05) if rng.random() < .45 else rng.gamma(3.2, .13))
        a = (rng.pareto(1.4) + .12)
        a = min(a, 4) * (.11 if big else .055) * np.exp(-at * .9)
        fs = f * np.array([1, rng.uniform(1.5, 1.8), rng.uniform(2.3, 2.9)])
        s = modal(fs, [1, .6, .3], [rng.uniform(.01, .07 if big else .04), .015, .008], .3, rng)
        for b in range(rng.integers(1, 4)):
            add(y, s, at, a * .45 ** b)
            at += rng.uniform(.03, .12) * .7 ** b
    return fade(y, .0005, .3)


@sound('bulb_pop', 2, 64)
def bulb_pop(rng, v):
    y = zeros(1.0)
    add(y, hit([620, 1180, 2050], [1, .7, .5], [.012, .009, .006], .06, rng, ms=.6, noise_amt=1.0, noise_band=(700, 9000), noise_tau=.007), .003, 1)
    for _ in range(26):
        f = np.exp(rng.uniform(np.log(3800), np.log(12500)))
        add(y, modal([f, f * 1.62], [1, .5], [rng.uniform(.006, .03), .008], .12, rng), .01 + rng.gamma(2, .11), rng.uniform(.03, .16))
    N = n(.5)
    add(y, bp(rng.standard_normal(N), 3000, 9000) * env([(0, 1), (.5, .001, 'exp')], N), .01, .05)
    return fade(y, .0005, .15)


@sound('drip', 5, 56)
def drip(rng, v):
    """A drop into a shallow puddle: tiny impact, 10-20 ms of nothing, then the bubble."""
    y = zeros(.5)
    f = [620, 880, 1130, 760, 1480][v] * rng.uniform(.96, 1.04)
    add(y, hp(rng.standard_normal(n(.004)), 2500) * np.exp(-tt(n(.004)) / .0008), .003, .16)
    d = rng.uniform(.010, .022)
    add(y, bubble(f, rng.uniform(.022, .038), 1, .16), .003 + d)
    add(y, bubble(f * rng.uniform(1.6, 2.2), .012, .3, .1), .003 + d + rng.uniform(.012, .05))
    if v % 2:
        add(y, bubble(f * 1.3, .016, .35, .12), .1 + rng.uniform(0, .05))
    y = wet(y, tail(rng, .7, .4, ((200, -6), (800, 0), (4000, -4), (9000, -14)), .4, .008), .35)
    return fade(y[:n(.7)], .0005, .15)


# ------------------------------------------------------------------ wheelchair, phone
@sound('wheelchair_roll', 1, 72)
def wheelchair_roll(rng, v):
    """Three metres on perished tyres: grit under the rims, one dry axle that cries once a turn, then it stops."""
    D = 4.6
    N = n(D)
    spd = env([(0, 0), (.7, 1, 'cos'), (2.6, .8, 'cos'), (4.0, .05, 'cos'), (4.15, 0), (D, 0)], N)
    y = zeros(D)
    rumble = bp(rng.standard_normal(N), 55, 420) * (1 + .35 * wander(rng, N, 14)) * spd ** 1.2
    hiss = bp(rng.standard_normal(N), 900, 4200) * spd ** 1.6 * (1 + .5 * np.abs(wander(rng, N, 40)))
    y += .5 * rumble + .06 * hiss
    ang = np.cumsum(spd * 1.15) / SR               # wheel turns
    add(y, crackle(rng, D, 240, (900, 5200), (.0004, .0018), lambda p: spd[min(N - 1, int(p * N))]), 0, .07)
    sq = np.maximum(0, np.sin(TAU * ang)) ** 3 * (spd > .02)
    rate = 380 * (1 + .55 * np.sin(TAU * ang + .6)) * (.45 + .55 * spd) + 40
    ax = stickslip(rng, D, rate, .025, sq * spd ** .4)
    y += .5 * unit(sum(g * tvbp(ax, f * (1 + .03 * wander(rng, N, 3)), q) for f, q, g in ((870, 18, .7), (1460, 26, 1), (2210, 28, .8), (3300, 22, .4))))
    for i in range(int(ang[-1] * 9)):              # loose spokes and footplate
        k = np.searchsorted(ang, (i + rng.uniform(-.3, .3)) / 9)
        if k < N:
            add(y, hit(_jit(rng, [1350, 2240, 3390, 5100], .05), [.8, 1, .6, .3], [.03, .025, .018, .01], .15, rng, ms=.6), k / SR, .06 * spd[k] * rng.uniform(.3, 1.3))
    add(y, sheet(rng, .6, 3, 160), 4.08, .3)
    add(y, hit([82, 140, 230], [1, .7, .5], [.05, .04, .03], .3, rng, ms=7), 4.08, .4)
    return fade(y, .05, .2)


def ring_burst(rng, dur):
    """Two brass gongs, one hammer, 25 strikes a second."""
    y = zeros(dur + .75)
    g1 = ([1085, 2310, 2790, 4120, 5480, 7230], [.7, 1, .8, .6, .4, .2], [.30, .26, .2, .14, .09, .06])
    g2 = ([1262, 2690, 3240, 4770, 6320, 8300], [.7, 1, .8, .6, .4, .2], [.30, .26, .2, .14, .09, .06])
    t, i = 0, 0
    while t < dur:
        g = g1 if i % 2 == 0 else g2
        add(y, hit(*g, .7, rng, ms=.25, split=.002, noise_amt=.12, noise_tau=.002), t, rng.uniform(.8, 1))
        t += .02 * rng.uniform(.96, 1.04)
        i += 1
    k = len(y)
    y += .12 * unit(bp(y, 300, 900)) * np.max(np.abs(y))        # the bakelite case
    return y


@sound('phone_ring', 1, 72)
def phone_ring(rng, v):
    """Indian exchange cadence: 0.4 on, 0.2 off, 0.4 on, 2.0 off. Exactly 3 s and circular, because the director loops it."""
    y = zeros(3.0)
    add(y, ring_burst(rng, .4), .02, 1, wrap=True)
    add(y, ring_burst(rng, .4), .62, 1, wrap=True)
    return y


# ------------------------------------------------------------------ heart
@sound('heartbeat', 1, 64)
def heartbeat(rng, v):
    """Lub-dub as felt in the ears. The 120-300 Hz part is there so a phone speaker can carry it."""
    y = zeros(.62)
    def thud(f, tau, g, at):
        L = n(tau * 7)
        t = tt(L)
        x = np.sin(TAU * (f * t + f * .25 * tau * (1 - np.exp(-t / tau)))) * np.exp(-t / tau) * np.minimum(1, t / .009)
        x = x + .5 * sat(x * 2.2) ** 3 + .22 * np.sin(TAU * f * 3.1 * t) * np.exp(-t / (tau * .5)) * np.minimum(1, t / .006)
        add(y, x, at, g)
    thud(46, .055, 1, .01)
    thud(61, .038, .40, .29)
    y += .02 * lp(rng.standard_normal(len(y)), 300)[:len(y)] * env([(0, 0), (.04, 1), (.3, .8), (.62, 0)], len(y))
    return fade(y, .003, .1)

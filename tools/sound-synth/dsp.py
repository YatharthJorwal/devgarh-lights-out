"""DSP building blocks for DEVGARH's sound synthesis. Everything is mono float64 at 44.1 kHz.
Anything meant to loop is built *circularly* (FFT filtering, wrap-around grain placement), so the signal itself is periodic."""
import zlib
import numpy as np
from scipy import signal

SR = 44100
TAU = 2 * np.pi


def R(seed):
    return np.random.default_rng(zlib.crc32(seed.encode()))


def n(t):
    return int(round(t * SR))


def zeros(t):
    return np.zeros(n(t))


def tt(N):
    return np.arange(N) / SR


def db(x):
    return 10 ** (x / 20)


def add(buf, x, at=0.0, g=1.0, wrap=False):
    """Mix x into buf at time `at` (seconds). wrap=True folds the tail back to the start (for loops)."""
    i = n(at)
    if wrap:
        N = len(buf)
        i %= N
        k = 0
        while k < len(x):
            m = min(len(x) - k, N - i)
            buf[i:i + m] += g * x[k:k + m]
            k += m
            i = 0
        return buf
    if i < 0:
        x = x[-i:]
        i = 0
    m = min(len(x), len(buf) - i)
    if m > 0:
        buf[i:i + m] += g * x[:m]
    return buf


# ---------- curves ----------
def env(pts, N=None):
    """Piecewise envelope [(t, v, 'lin'|'exp'|'cos')]; the shape belongs to the segment that ENDS at the point."""
    N = N or n(pts[-1][0])
    t = tt(N)
    out = np.full(N, float(pts[-1][1]))
    for a, b in zip(pts[:-1], pts[1:]):
        m = (t >= a[0]) & (t < b[0])
        u = (t[m] - a[0]) / max(1e-9, b[0] - a[0])
        s = b[2] if len(b) > 2 else 'lin'
        if s == 'exp':
            v0, v1 = max(a[1], 1e-5), max(b[1], 1e-5)
            out[m] = v0 * (v1 / v0) ** u
        elif s == 'cos':
            out[m] = a[1] + (b[1] - a[1]) * (0.5 - 0.5 * np.cos(np.pi * u))
        else:
            out[m] = a[1] + (b[1] - a[1]) * u
    out[t < pts[0][0]] = pts[0][1]
    return out


def wander(rng, N, rate, circular=False):
    """Smooth random curve, about unit variance, moving at `rate` Hz."""
    k = max(4, int(np.ceil(N / SR * rate)))
    v = rng.standard_normal(k)
    if circular:
        x = np.fft.rfft(v)
        X = np.zeros(N // 2 + 1, complex)
        X[:len(x)] = x
        if k % 2 == 0:
            X[k // 2] *= 0.5
        return np.fft.irfft(X, N) * (N / k)
    from scipy.interpolate import CubicSpline
    v = np.concatenate([v, rng.standard_normal(3)])
    return CubicSpline(np.arange(len(v)), v)(np.arange(N) / N * k)


# ---------- filters ----------
def lp(x, f, o=2):
    return signal.sosfilt(signal.butter(o, min(f, SR * .49), 'low', fs=SR, output='sos'), x)


def hp(x, f, o=2):
    return signal.sosfilt(signal.butter(o, f, 'high', fs=SR, output='sos'), x)


def bp(x, a, b, o=2):
    return signal.sosfilt(signal.butter(o, [a, min(b, SR * .49)], 'band', fs=SR, output='sos'), x)


def fcurve(x, pts):
    """Zero-phase circular EQ. pts = [(Hz, dB)...], interpolated over log frequency."""
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    g = np.interp(np.log2(np.maximum(f, 1.0)), [np.log2(p[0]) for p in pts], [p[1] for p in pts])
    g = 10 ** (g / 20)
    g[0] = 0
    return np.fft.irfft(X * g, len(x))


def noise(rng, N, pts=None):
    """White noise, or noise with a spectrum given as [(Hz, dB)...]. Unit rms and periodic over N."""
    x = rng.standard_normal(N)
    if pts:
        x = fcurve(x, pts)
        x /= np.std(x) + 1e-12
    return x


def cconv(x, h):
    """Circular convolution, for reverb on loops."""
    N = len(x)
    if len(h) > N:
        h2 = np.zeros(N)
        for i in range(0, len(h), N):
            s = h[i:i + N]
            h2[:len(s)] += s
        h = h2
    return np.fft.irfft(np.fft.rfft(x) * np.fft.rfft(h, N), N)


def conv(x, h):
    return signal.fftconvolve(x, h)


def reso(x, fc, bw, block=32):
    """Two-pole resonator (Klatt form, unity gain at DC) with fixed or time-varying centre and bandwidth."""
    N = len(x)
    if np.isscalar(fc) and np.isscalar(bw):
        r = np.exp(-np.pi * bw / SR)
        b1, c = 2 * r * np.cos(TAU * fc / SR), -r * r
        return signal.lfilter([1 - b1 - c], [1, -b1, -c], x)
    out = np.empty(N)
    z = np.zeros(2)
    fc = np.broadcast_to(fc, (N,))
    bw = np.broadcast_to(bw, (N,))
    idx = np.arange(0, N, block)
    r = np.exp(-np.pi * bw[idx] / SR)
    B = 2 * r * np.cos(TAU * fc[idx] / SR)
    C = -r * r
    for k, i in enumerate(idx):
        out[i:i + block], z = signal.lfilter([1 - B[k] - C[k]], [1, -B[k], -C[k]], x[i:i + block], zi=z)
    return out


def tvbp(x, fc, q, block=32):
    """Constant-peak bandpass with a moving centre."""
    N = len(x)
    out = np.empty(N)
    z = np.zeros(2)
    fc = np.broadcast_to(fc, (N,))
    q = np.broadcast_to(q, (N,))
    for i in range(0, N, block):
        w = TAU * min(max(fc[i], 20), SR * .45) / SR
        al = np.sin(w) / (2 * q[i])
        a0 = 1 + al
        out[i:i + block], z = signal.lfilter([al / a0, 0, -al / a0], [1, -2 * np.cos(w) / a0, (1 - al) / a0], x[i:i + block], zi=z)
    return out


# ---------- sources ----------
def modal(freqs, amps, taus, dur, rng=None, split=0.0):
    """Sum of decaying sinusoids. split = fractional doublet split (bells, thin plates), which makes slow beating."""
    N = n(dur)
    t = tt(N)
    out = np.zeros(N)
    for f, a, tau in zip(freqs, amps, taus):
        if f > SR * .47:
            continue
        ph = rng.uniform(0, TAU) if rng is not None else 0.0
        L = min(N, n(tau * 9) + 1)
        tl = t[:L]
        e = a * np.exp(-tl / tau)
        if split:
            d = f * split * (rng.uniform(.6, 1.4) if rng is not None else 1)
            out[:L] += e * (.62 * np.sin(TAU * (f - d / 2) * tl + ph) + .38 * np.sin(TAU * (f + d / 2) * tl + ph * 1.7))
        else:
            out[:L] += e * np.sin(TAU * f * tl + ph)
    return out


def pulse(ms, soft=1.0):
    """Half-sine contact force with unit area. Longer contact = duller hit."""
    N = max(2, n(ms / 1000))
    p = np.sin(np.pi * (np.arange(N) + .5) / N) ** (1 + soft)
    return p / p.sum()


def hit(freqs, amps, taus, dur, rng, ms=1.0, split=0.0, noise_amt=0.0, noise_band=(1500, 9000), noise_tau=.006):
    """One impact: contact pulse into a modal body plus a short broadband contact noise.
    amps are per-mode *energies' roots*: a mode that dies fast starts louder, as it does when a real hit feeds every mode."""
    amps = [a * min(3.5, (.03 / max(t, .0005)) ** .5) for a, t in zip(amps, taus)]
    m = modal(freqs, amps, taus, dur, rng, split)
    y = conv(m, pulse(ms))[:len(m)]
    if noise_amt:
        k = len(y)
        y += noise_amt * bp(rng.standard_normal(k), *noise_band) * np.exp(-tt(k) / noise_tau)
    j = min(len(y), n(.004))
    y[-j:] *= np.linspace(1, 0, j)
    return y


def crackle(rng, dur, count, band, tau=(.0004, .002), envf=None, amp_exp=1.6):
    """Many tiny independent contacts (grit, paper fibres, glass dust). Amplitudes follow a power law, like real ones."""
    N = n(dur)
    out = np.zeros(N)
    k = 0
    while k < count:
        p = rng.uniform(0, 1)
        if envf is not None and rng.uniform() > envf(p):
            continue
        k += 1
        a = min(rng.pareto(amp_exp) + .15, 6) * rng.choice([-1, 1])
        ta = rng.uniform(*tau)
        L = n(ta * 6)
        f = np.exp(rng.uniform(np.log(band[0]), np.log(band[1])))
        t = tt(L)
        g = np.sin(TAU * f * t) * np.exp(-t / ta)
        i = int(p * (N - 1))
        m = min(L, N - i)
        out[i:i + m] += a * g[:m]
    return out


def stickslip(rng, dur, rate, jitter=.05, amp=None, sharp=.00025):
    """Friction pulses. rate = curve (Hz) of slip events. A longer stick stores more energy, so its slip is louder."""
    N = n(dur)
    L = n(sharp * 8)
    out = np.zeros(N + L + 8)
    g = np.exp(-tt(L) / sharp)
    t = 0.0
    while True:
        i = int(t * SR)
        if i >= N:
            break
        r = max(3.0, rate[i])
        period = max((1 / r) * (1 + jitter * rng.standard_normal()), .0008)
        a = (period * 200) ** .45 * (1 + .25 * rng.standard_normal())
        if amp is not None:
            a *= amp[i]
        out[i:i + L] += a * g
        t += period
    y = out[:N]
    return y - lp(y, 25, 1)


def glottal(f0, rng=None, oq=.62, tilt=0.0, jitter=.006, shimmer=.05):
    """Rosenberg-type glottal flow derivative following an f0 curve (Hz). Returns (wave, phase 0..1)."""
    N = len(f0)
    f = np.array(f0, float)
    if rng is not None and jitter:
        f *= 1 + jitter * wander(rng, N, 60) + jitter * .5 * wander(rng, N, 6)
    f = np.maximum(f, 15)
    ph = np.cumsum(f) / SR
    fr = ph % 1.0
    cyc = np.floor(ph).astype(int)
    up = oq * .66
    dn = oq - up
    g = np.where(fr < up, .5 * (1 - np.cos(np.pi * fr / up)), np.where(fr < oq, np.cos(np.pi / 2 * (fr - up) / dn), 0.0))
    if rng is not None and shimmer:
        g = g * (1 + shimmer * rng.standard_normal(cyc.max() + 2))[cyc]
    d = np.diff(g, prepend=g[0]) * SR / f / 12
    if tilt:
        d = lp(d, tilt, 1)
    return d, fr


def bubble(f, tau, amp=1.0, rise=.12):
    """Minnaert bubble: the 'plink' of a drop is a trapped air bubble ringing, its pitch rising as it nears the surface."""
    L = n(tau * 7)
    t = tt(L)
    return amp * np.exp(-t / tau) * np.minimum(1, t / .0006) * np.sin(TAU * f * (t + rise * t * t / (2 * tau)))


# ---------- spaces, dynamics ----------
def tail(rng, rt, dur=None, pts=((63, 0), (1000, 0), (8000, -10)), hfdamp=.5, pre=.006):
    """Diffuse reverb tail whose highs die faster, for sounds whose space is part of the sound. Unit energy."""
    N = n(dur or rt * 1.2)
    t = tt(N)
    out = np.zeros(N)
    for k, (a, b) in enumerate([(40, 200), (200, 700), (700, 2200), (2200, 6000), (6000, 14000)]):
        out += bp(rng.standard_normal(N), a, b) * np.exp(-6.91 * t / (rt * (1 - hfdamp * k / 4)))
    out = np.concatenate([np.zeros(n(pre)), fcurve(out, list(pts))])
    return out / np.sqrt(np.sum(out ** 2))


def wet(x, h, mix):
    """Dry + reverb, with the reverb matched to the dry energy times mix. Output is longer than x by the tail."""
    y = conv(x, h)
    y *= np.sqrt(np.sum(x ** 2) / (np.sum(y ** 2) + 1e-12)) * mix
    y[:len(x)] += x * (1 - mix * .5)
    return y


def cwet(x, h, mix):
    y = cconv(x, h)
    return y * np.std(x) / (np.std(y) + 1e-12) * mix + x * (1 - mix * .5)


def sat(x, drive=1.0):
    return np.tanh(x * drive) / np.tanh(drive)


def fade(x, a=.002, b=.02):
    x = x.copy()
    i, j = max(1, n(a)), max(1, n(b))
    x[:i] *= .5 - .5 * np.cos(np.pi * np.arange(i) / i)
    x[-j:] *= .5 + .5 * np.cos(np.pi * np.arange(j) / j)
    return x


def unit(x):
    return x / (np.max(np.abs(x)) + 1e-12)


def peak(x, d=-2.0):
    return unit(x) * db(d)


def rms(x):
    return np.sqrt(np.mean(x ** 2))


def limit(x, ceiling_db=-2.0, look=.002, rel=.06, circular=False):
    """Look-ahead limiter: keeps loud things dense without clipping."""
    from scipy.ndimage import minimum_filter1d, uniform_filter1d
    if circular:
        p = min(len(x), n(1.0))
        return limit(np.concatenate([x[-p:], x, x[:p]]), ceiling_db, look, rel)[p:p + len(x)]
    c = db(ceiling_db)
    L = n(look)
    g = minimum_filter1d(np.minimum(1, c / np.maximum(np.abs(x), 1e-9)), 2 * L + 1)
    B = 16
    pad = (-len(g)) % B
    gb = np.concatenate([g, np.full(pad, g[-1])]).reshape(-1, B).min(1)
    ab = np.exp(-B / (rel * SR))
    s, o = 1.0, np.empty(len(gb))
    for i, v in enumerate(gb):
        s = min(v, 1 - (1 - s) * ab)
        o[i] = s
    g2 = np.minimum(np.repeat(o, B)[:len(x)], g)
    return np.clip(x * uniform_filter1d(g2, L), -c, c)


BANDS = (20, 200, 800, 3000, 8000, 20000)


def shares(x):
    P = np.abs(np.fft.rfft(x)) ** 2
    f = np.fft.rfftfreq(len(x), 1 / SR)
    e = np.array([P[(f >= a) & (f < b)].sum() for a, b in zip(BANDS[:-1], BANDS[1:])]) + 1e-15
    return e / e.sum()


def balance(x, want, lim=17):
    """Gentle five-band EQ (one point per band, straight lines between) that moves the energy split towards a target.
    Targets come from what recordings of the real thing show. Zero phase and periodic, so it is safe on loops."""
    w = np.maximum(np.array(want, float), .05)
    w /= w.sum()
    c = [70, 420, 1600, 4900, 11500]
    g = np.zeros(5)
    y = x
    for _ in range(6):
        g = np.clip(g + .8 * 10 * np.log10(w / shares(y)), -lim, lim)
        g -= np.average(g, weights=w)
        y = fcurve(x, [(20, g[0] - 3), *zip(c, g), (19000, g[4] - 4)])
    return y

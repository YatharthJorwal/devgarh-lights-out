"""python3 tools/sound-synth/check.py [stats|sheet|loops|similar] [names...]  Measures the shipped mp3 files (decoded, not the WAVs)."""
import json, os, re, subprocess, sys
import numpy as np
from scipy import signal
sys.path.insert(0, os.path.dirname(__file__))
from dsp import SR, n
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
META = json.load(open('/tmp/raw/sound/meta.json')) if os.path.exists('/tmp/raw/sound/meta.json') else {}
PAD = .12


def dec(name):
    r = subprocess.run(['ffmpeg', '-v', 'error', '-i', f'{ROOT}/assets/audio/{name}.mp3', '-f', 'f32le', '-ac', '1', '-ar', str(SR), '-'], capture_output=True, check=True)
    return np.frombuffer(r.stdout, '<f4').astype(float)


def kweight(x):                                     # ITU-R BS.1770, coefficients re-derived for 44.1 kHz
    def shelf(f0, G, Q):
        K = np.tan(np.pi * f0 / SR); Vh = 10 ** (G / 20); Vb = Vh ** .4996667741545416
        a0 = 1 + K / Q + K * K
        return [(Vh + Vb * K / Q + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q + K * K) / a0], [1, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0]
    b, a = shelf(1681.974450955533, 3.999843853973347, .7071752369554196)
    x = signal.lfilter(b, a, x)
    K = np.tan(np.pi * 38.13547087602444 / SR); Q = .5003270373238773; a0 = 1 + K / Q + K * K
    return signal.lfilter([1, -2, 1], [1, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0], x)


def lufs_m(x, win=.4):
    z = kweight(x) ** 2
    w = min(len(z), n(win))
    c = np.concatenate([[0], np.cumsum(z)])
    m = (c[w:] - c[:-w]) / n(win)
    return -0.691 + 10 * np.log10(m[::64] + 1e-12)


def bands(x):
    P = np.abs(np.fft.rfft(x)) ** 2; f = np.fft.rfftfreq(len(x), 1 / SR)      # whole file, no window: a window would hide the attack
    e = [P[(f >= a) & (f < b)].sum() for a, b in ((20, 200), (200, 800), (800, 3000), (3000, 8000), (8000, 20000))]
    s = sum(e)
    return [round(100 * v / s) for v in e], (f * P).sum() / P.sum()


def parts(name):
    x, m = dec(name), META[name]
    if 'loop' in m:
        return [x[n(PAD):n(PAD) + n(m['loop'])]]
    return [x[n(a):n(a + d) + n(.05)] for a, d in m['slots']]


def onset(x):
    e = np.abs(x); p = e.max()
    a = np.argmax(e > p * .02); b = np.argmax(e > p * .9)
    return a / SR * 1000, (b - a) / SR * 1000


def stats(names):
    print(f'{"name":17s} v  len   peak  maxM   int  onset attack centroid  <200 -800 -3k -8k >8k')
    for nm in names:
        for v, x in enumerate(parts(nm)):
            m = lufs_m(x); e, c = bands(x); o = onset(x)
            g = m[m > -70]; i = 10 * np.log10(np.mean(10 ** (g / 10))) if len(g) else -99
            print(f'{nm if v == 0 else "":17s} {v} {len(x)/SR:5.2f} {20*np.log10(np.abs(x).max()+1e-9):6.1f} {m.max():6.1f} {i:6.1f} {o[0]:5.0f} {o[1]:6.1f} {c:7.0f}   ' + ' '.join(f'{k:4d}' for k in e))


def loops(names):
    """Seam test on the decoded mp3: jump at the loop point against the usual sample-to-sample change, and how well what
    follows loopEnd matches what follows loopStart."""
    for nm in names:
        if 'loop' not in META[nm]: continue
        x = dec(nm); a = n(PAD); b = a + n(META[nm]['loop'])
        d = np.abs(np.diff(x[a:b])); jump = abs(x[a] - x[b - 1]); w = n(.05)
        err = np.sqrt(np.mean((x[b:b + w] - x[a:a + w]) ** 2) / (np.mean(x[a:a + w] ** 2) + 1e-15))
        y = np.concatenate([x[a:b], x[a:b]]); k = b - a
        hf = signal.sosfilt(signal.butter(4, 6000, 'high', fs=SR, output='sos'), y); E = lambda i: np.sqrt(np.mean(hf[i - 64:i + 64] ** 2))
        ref = np.array([E(i) for i in range(4096, k - 4096, 1511)])
        print(f'{nm:18s} jump/p99step {jump/np.percentile(d,99):5.2f}   wrap mismatch {20*np.log10(err+1e-9):6.1f} dB   HF at seam vs median {20*np.log10(E(k)/np.median(ref)):5.1f} dB (p99 {20*np.log10(np.percentile(ref,99)/np.median(ref)):4.1f})')


def sheet(names, out='/tmp/raw/sound/sheet.png', cols=4, fmax=12000):
    import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
    it = []
    for nm in names:
        nm, _, v = nm.partition(':'); P = parts(nm)
        it += [(nm + (f' {i}' if len(P) > 1 else ''), P[i]) for i in ([int(v)] if v else range(len(P)))]
    rows = -(-len(it) // cols)
    fig, ax = plt.subplots(rows, cols, figsize=(4.1 * cols, 2.7 * rows), squeeze=False, facecolor='#111')
    for a in ax.flat: a.axis('off')
    for a, (nm, x) in zip(ax.flat, it):
        a.axis('on'); L = len(x) / SR; nf = 512 if L < .7 else 1024 if L < 5 else 4096
        f, t, Z = signal.stft(x, SR, nperseg=nf, noverlap=nf * 3 // 4, padded=False)
        Z = 20 * np.log10(np.abs(Z) + 1e-9); top = Z.max()
        a.pcolormesh(t, np.maximum(f, 30), Z, vmin=top - 75, vmax=top, cmap='magma', shading='nearest', rasterized=True)
        a.set_yscale('log'); a.set_ylim(40, fmax); a.set_title(nm, color='w', fontsize=9, pad=2); a.tick_params(colors='#aaa', labelsize=6)
        a.set_yticks([50, 100, 200, 500, 1000, 2000, 5000, 10000], ['50', '100', '200', '500', '1k', '2k', '5k', '10k'])
        w = a.inset_axes([0, 0, 1, .16]); k = max(1, len(x) // 1200); y = np.abs(x[:len(x) // k * k]).reshape(-1, k).max(1)
        w.fill_between(np.arange(len(y)), y, -y, color='#6cf', lw=0); w.axis('off'); w.set_ylim(-1, 1)
    fig.tight_layout(pad=.4); fig.savefig(out, dpi=70, facecolor='#111'); print(out, len(it))


def similar(names):
    """Distance between sounds by loudness-normalised log-mel envelope over time; prints the closest pairs."""
    def feat(x):
        x = x / (np.sqrt(np.mean(x ** 2)) + 1e-9); f, t, Z = signal.stft(x[:n(3)], SR, nperseg=1024, noverlap=512); Z = np.abs(Z) ** 2
        ed = np.geomspace(60, 14000, 25); M = np.array([Z[(f >= a) & (f < b)].sum(0) if ((f >= a) & (f < b)).any() else Z[np.argmin(abs(f - a))] for a, b in zip(ed[:-1], ed[1:])])
        M = 10 * np.log10(M + 1e-6); T = np.linspace(0, M.shape[1] - 1, 16); return np.array([np.interp(T, np.arange(M.shape[1]), r) for r in M]).ravel(), len(x) / SR
    F = {nm: feat(parts(nm)[0]) for nm in names}; ks = list(F); D = []
    for i, a in enumerate(ks):
        for b in ks[i + 1:]:
            D.append((np.sqrt(np.mean((F[a][0] - F[b][0]) ** 2)) + 6 * abs(np.log2(F[a][1] / F[b][1])), a, b))
    for d, a, b in sorted(D)[:14]: print(f'{d:5.1f}  {a} / {b}')


if __name__ == '__main__':
    cmd = sys.argv[1]; a = sys.argv[2:]
    if cmd == 'sheet':
        o = a.pop(0); sheet(a or list(META), o)
    else:
        {'stats': stats, 'loops': loops, 'similar': similar}[cmd](a or list(META))

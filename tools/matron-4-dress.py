"""Matron, step 4: gauze, collar, cuffs, straps, hair; cloth atlas; bone weights; ambient occlusion; GLB.
Writes assets/tex/matron_cloth_{c,n}.webp and work/matron.glb"""
import sys, os, json, struct; sys.path.insert(0, os.path.dirname(__file__))
import importlib; L = importlib.import_module('matron-lib'); globals().update({k: getattr(L, k) for k in dir(L) if not k.startswith('__')})
from PIL import Image
from scipy import ndimage as ndi
from scipy.spatial import cKDTree
OUT = os.path.join(os.path.dirname(__file__), '../assets/tex'); S = 1024; rnd = np.random.default_rng(7); reset()
D = np.load(f'{W}/body.npz', allow_pickle=True); names = list(D['names']); ni = {n: i for i, n in enumerate(names)}; H = {n: D['H'][i] for i, n in enumerate(names)}; par = dict(zip(names, D['par']))
K = np.load(f'{W}/skin.npz'); sV, sN, sW, sUV = K['V'], K['N'], K['W'], K['UV']; sF = [list(dict.fromkeys(map(int, q))) for q in K['F']]
C = dict(np.load(f'{W}/cloth.npz')); get = lambda n: (C[n + '_v'], [list(dict.fromkeys(map(int, q))) for q in C[n + '_f']])
G = list(D['groups']); bF = [list(dict.fromkeys(q)) for q in D['quads'][D['fgrp'] == G.index('body')]]; bV = D['V'].copy(); bW = D['Wm']; bN = vnormals(bV, bF); used = np.unique(np.concatenate([np.array(f) for f in bF]))
BT = bvh(bV, bF); WY = 1.295; WC = (0., -.078)

parts = {}                          # name -> dict(v, f, uv (in atlas px), w (weights over all bones))
def grid_faces(r, c, wrap=False): return [[j * c + i, (j + 1) * c + i, (j + 1) * c + (i + 1) % c, j * c + (i + 1) % c] for j in range(r - 1) for i in range(c if wrap else c - 1)]
def rect(R, u, v, pad=2): x, y, w, h = R; return np.stack([(x + pad + u * (w - 2 * pad)) / S, (y + pad + v * (h - 2 * pad)) / S], -1)      # wide pads keep a neighbour's torn edge out of the mip levels
RECT = dict(skirt=(0, 0, 1024, 384), apron=(0, 384, 480, 316), veil=(480, 384, 360, 406), sleeveL=(840, 384, 184, 130), sleeveR=(840, 514, 184, 130), bib=(840, 644, 120, 146), cuffL=(960, 644, 64, 73), cuffR=(960, 717, 64, 73),
            torso=(0, 700, 480, 180), g0=(0, 880, 480, 36), g1=(0, 916, 480, 36), g2=(0, 952, 480, 36), g3=(0, 988, 480, 36), hair=(480, 790, 160, 234), collar=(640, 790, 384, 60), tail=(640, 850, 384, 50), band=(640, 900, 384, 45), strap=(640, 945, 384, 40), wisp=(640, 985, 384, 39))

# ---- bones for cloth, veil, gauze, hair
bones = [(n, par[n] or None, H[n]) for n in names]; NK, NSEG = 12, 4
sk = C['skirt_v'].reshape(*C['skirt_grid'], 3); MS, NS = sk.shape[0] - 1, sk.shape[1]
def add_bone(n, p, h): bones.append((n, p, np.asarray(h, float)))
for k in range(NK):
    c = int(round(k / NK * NS)); cols = [(c + d) % NS for d in range(-NS // NK // 2, NS // NK // 2 + 1)]
    for j in range(NSEG + 1): add_bone(f'sk{k}_{j}', 'hips' if j == 0 else f'sk{k}_{j-1}', sk[int(round(j / NSEG * MS)), cols].mean(0))
vl = C['veil_v'].reshape(*C['veil_grid'], 3); VJ = [.22, .46, .70, 1.0]; VK = 5
for k in range(VK):
    c = int(round((k + .5) / VK * (vl.shape[1] - 1)))
    for j, t in enumerate(VJ): add_bone(f'vl{k}_{j}', 'head' if j == 0 else f'vl{k}_{j-1}', vl[int(round(t * (vl.shape[0] - 1))), max(0, c - 5):c + 6].mean(0))
add_bone('gauze', 'head', (0, 1.915, -.13))
bi = lambda: {b[0]: i for i, b in enumerate(bones)}

def W0(n): return np.zeros((n, 400))
def one(n, b): w = W0(n); w[:, bi()[b]] = 1; return w
kd = cKDTree(bV[used])
def from_body(v, k=6, drop=()):
    d, i = kd.query(v, k); a = 1 / (d + .004) ** 2; a /= a.sum(1, keepdims=True); w = W0(len(v)); w[:, :len(names)] = (bW[used][i] * a[..., None]).sum(1)
    for b in drop: w[:, ni[b]] = 0
    return w / np.maximum(w.sum(1, keepdims=True), 1e-9)
def from_part(v, src, k=5):
    p = parts[src]; d, i = cKDTree(p['v']).query(v, k); a = 1 / (d + .004) ** 2; a /= a.sum(1, keepdims=True); return (p['w'][i] * a[..., None]).sum(1)
def relax(w, f, it=8):
    e = edges(f); deg = np.zeros(len(w)); np.add.at(deg, e[:, 0], 1); np.add.at(deg, e[:, 1], 1)
    for _ in range(it): a = np.zeros_like(w); np.add.at(a, e[:, 0], w[e[:, 1]]); np.add.at(a, e[:, 1], w[e[:, 0]]); w = .5 * w + .5 * a / np.maximum(deg, 1)[:, None]
    return w

# ---- skirt
def chain_w(t, u, wrap, NKn, pref, segs, base):
    """t 0..1 down the cloth, u 0..1 across; segs = t of each joint"""
    n = len(t); w = W0(n); B = bi(); cen = [(segs[j] + segs[j + 1]) / 2 for j in range(len(segs) - 1)]
    x = u * NKn if wrap else u * NKn - .5; k0 = np.floor(x).astype(int); fu = x - k0
    lev = np.interp(t, [segs[0]] + cen, np.arange(len(cen) + 1)); l0 = np.floor(np.clip(lev, 0, len(cen) - 1e-6)).astype(int); fl = lev - l0     # level 0 = base bone, 1.. = chain bones
    for dk, wk in ((0, 1 - fu), (1, fu)):
        kk = (k0 + dk) % NKn if wrap else np.clip(k0 + dk, 0, NKn - 1)
        for dl, wl in ((0, 1 - fl), (1, fl)):
            L_ = np.minimum(l0 + dl, len(cen))
            for i in range(n):
                ww = wk[i] * wl[i]
                if ww > 0: w[i, B[base] if L_[i] == 0 else B[f'{pref}{kk[i]}_{L_[i]-1}']] += ww
    return w
jj, ii = np.meshgrid(np.arange(MS + 1), np.arange(NS), indexing='ij'); t, u = jj.ravel() / MS, ii.ravel() / NS
v, f = get('skirt'); segs = [j / NSEG for j in range(NSEG + 1)]; w = chain_w(t, u, True, NK, 'sk', segs, 'hips')
# uneven hem: some of it has rotted away
v = v.copy(); vv = np.concatenate([v, v[np.arange(MS + 1) * NS]]); uu = np.concatenate([u, np.ones(MS + 1)]); tt = np.concatenate([t, np.arange(MS + 1) / MS]); ww = np.concatenate([w, w[np.arange(MS + 1) * NS]])
f = [[j * NS + i, (j + 1) * NS + i, (j + 1) * NS + i + 1 if i < NS - 1 else len(v) + j + 1, j * NS + i + 1 if i < NS - 1 else len(v) + j] for j in range(MS) for i in range(NS)]
parts['skirt'] = dict(v=vv, f=f, uv=rect(RECT['skirt'], uu, tt), w=ww)

# ---- apron follows the skirt
v, f = get('apron'); r, c = C['apron_grid']; jj, ii = np.meshgrid(np.arange(r), np.arange(c), indexing='ij'); parts['apron'] = dict(v=v, f=f, uv=rect(RECT['apron'], ii.ravel() / (c - 1), jj.ravel() / (r - 1)), w=from_part(v, 'skirt', 8))
top = jj.ravel() / (r - 1); m = (1 - ss(0, .10, top))[:, None]; parts['apron']['w'] = parts['apron']['w'] * (1 - m) + one(len(v), 'hips') * m

# ---- bodice: torso and sleeves get their own rectangles
v, f = get('bodice')

def bodice_uv(p):
    """0 trunk, -1/1 left/right sleeve; along the sleeve 0..1; angle round trunk or arm"""
    p = np.asarray(p, float); sh_ = p.shape[:-1]; q = p.reshape(-1, 3); best = np.full(len(q), 9.); t_ = np.zeros(len(q)); a_ = np.zeros(len(q)); side = np.zeros(len(q))
    for s, k in (('L', -1), ('R', 1)):
        A0, A1, A2 = H['arm' + s], H['fore' + s], H['hand' + s]; L1, L2 = np.linalg.norm(A1 - A0), np.linalg.norm(A2 - A1) * .62
        for (x0, x1, o0, l_) in ((A0, A1, 0., L1), (A1, A1 + (A2 - A1) * .62, L1, L2)):
            e = x1 - x0; tt = ((q - x0) @ e) / (e @ e); c_ = np.clip(tt, 0, 1); d = q - x0 - c_[:, None] * e; r = np.linalg.norm(d, axis=1); m = (r < best) & (r < .10) & (q[:, 0] * k > .145 + .05 * ss(1.55, 1.64, q[:, 1])); best = np.where(m, r, best); t_ = np.where(m, (o0 + c_ * l_) / (L1 + L2), t_); a_ = np.where(m, np.arctan2(d[:, 0], -d[:, 2]), a_); side = np.where(m, k, side)
    a_ = np.where(side == 0, np.arctan2(q[:, 0], -(q[:, 2] - WC[1])), a_); return side.reshape(sh_), t_.reshape(sh_), a_.reshape(sh_)
def folds(p, fine=False):
    """Height of the creases in worn cotton: metres. fine adds what the mesh is too coarse for."""
    side, t, a = bodice_uv(p); f3 = lambda x, y, z, sd, o=2: noise3(np.stack([np.broadcast_to(x, t.shape), np.broadcast_to(y, t.shape), np.broadcast_to(z, t.shape)], -1).reshape(-1, 3), 1, sd, o).reshape(t.shape); X, Y, Z = p[..., 0], p[..., 1], p[..., 2]; ridge = lambda n: 1 - np.minimum(1, np.abs(n) * 2.6)
    ca, sa = np.cos(a), np.sin(a); elbow = np.exp(-((t - .53) / .15) ** 2); cuff = ss(.78, .97, t); top = np.exp(-(t / .12) ** 2)
    sl = ridge(f3(ca * 1.1, sa * 1.1 + t * 3, t * 15, 31)) * .0105 * (.25 + elbow) + ridge(f3(ca * .9 + t * 2, sa * .9, t * 8, 32)) * .0062 + ridge(f3(ca * 4.2, sa * 4.2, t * 3, 33)) * .0050 * cuff
    ax = np.abs(X); arm = np.hypot(ax - .150, Y - 1.535); an = np.arctan2(Y - 1.535, ax - .150); th = np.arctan2(X, -(Z - WC[1]))
    tr = ridge(f3(np.cos(th) * 5.2, np.sin(th) * 5.2, Y * 3.0, 34)) * .0066 * ss(1.44, 1.32, Y) + ridge(f3(an * 2.6, arm * 6, np.sign(X) * 2 + Z * 4, 35)) * .0080 * np.exp(-(arm / .085) ** 2) + ridge(f3(X * 13 + Y * 9 * np.sign(X), Y * 7, Z * 13, 36)) * .0034
    h = np.where(side == 0, tr, sl)
    if fine: h = h * .55 + np.where(side == 0, ridge(f3(X * 34 + Y * 18 * np.sign(X), Y * 22, Z * 34, 37)) * .0012, ridge(f3(ca * 3, sa * 3, t * 44, 38)) * .0016 * (.35 + elbow)) + ridge(f3(X * 70, Y * 52, Z * 70, 39)) * .0004
    return h
nb = vnormals(v, f); v = v + nb * (folds(v) - .002)[:, None] * (.25 + .75 * ss(1.292, 1.318, v[:, 1]))[:, None]; C['bodice_v'] = v
w = relax(from_body(v, drop=('jaw', 'head')), f, 10); part = np.array(['torso'] * len(v), dtype=object); uv = np.zeros((len(v), 2)); arm = {}
for s in 'LR':
    k = -1 if s == 'L' else 1; aw = w[:, [ni[n + s] for n in ('arm', 'armTw', 'fore', 'foreTw')]].sum(1); arm[s] = (aw > .5) & (v[:, 0] * k > 0)
fpart = []
for q in f: fpart.append('sleeveL' if arm['L'][q].sum() * 2 >= len(q) else 'sleeveR' if arm['R'][q].sum() * 2 >= len(q) else 'torso')
nv_, nf_, nuv_, src_, seen = [], [], [], [], {}
for q, pn in zip(f, fpart):
    if pn == 'torso': a = np.arctan2(v[q][:, 0], -(v[q][:, 2] - WC[1])) / (2 * np.pi) + .5; tv = 1 - (v[q][:, 1] - 1.28) / (1.70 - 1.28)
    else:
        s = pn[-1]; A0, A1, A2 = H['arm' + s], H['fore' + s], H['hand' + s]; p = v[q]; L1 = np.linalg.norm(A1 - A0); L2 = np.linalg.norm(A2 - A1)
        t1 = (p - A0) @ (A1 - A0) / L1 ** 2; t2 = (p - A1) @ (A2 - A1) / L2 ** 2; low = t1 > 1; ax = np.where(low[:, None], A1 + t2[:, None] * (A2 - A1), A0 + t1[:, None] * (A1 - A0)); d = p - ax
        a = np.arctan2(d[:, 0], -d[:, 2]) / (2 * np.pi) + .5; tv = np.where(low, L1 + t2 * L2, t1 * L1) / (L1 + .62 * L2)
    a = np.where(a < a.max() - .5, a + 1, a); out = []
    for i, au, av in zip(q, a, tv):
        key = (i, pn, round(au, 4))
        if key not in seen: seen[key] = len(nv_); nv_.append(v[i]); src_.append(i); R_ = RECT[pn]; nuv_.append(rect(R_, np.clip(au, 0, 1.06) / 1.06, np.clip(av, 0, 1), 10) if pn == 'torso' else rect(R_, np.clip(av, 0, 1), np.clip(au, 0, 1.1) / 1.1, 12))
        out.append(seen[key])
    nf_.append(out)
parts['bodice'] = dict(v=np.array(nv_), f=nf_, uv=np.array(nuv_), w=w[src_]); BO = bvh(v, f)

v, f = get('bib'); r, c = C['bib_grid']; v[:, 2] -= .0035 * ss(1.32, 1.36, v[:, 1]); jj, ii = np.meshgrid(np.arange(r), np.arange(c), indexing='ij'); parts['bib'] = dict(v=v, f=f, uv=rect(RECT['bib'], ii.ravel() / (c - 1), 1 - jj.ravel() / (r - 1)), w=from_part(v, 'bodice', 8)); bibv = v.reshape(r, c, 3)

def ribbon(pts, nor, width, cols, R, u0=0, u1=1, thick=0., wob=0.):
    """A strip along pts; nor = outward direction at each point."""
    pts = np.asarray(pts, float); n = len(pts); tan = np.gradient(pts, axis=0); tan /= np.linalg.norm(tan, axis=1, keepdims=True); side = np.cross(tan, nor); side /= np.linalg.norm(side, axis=1, keepdims=True)
    s = (np.arange(cols) / (cols - 1) - .5); g = pts[:, None] + side[:, None] * (s[None, :, None] * np.asarray(width).reshape(-1, 1, 1)) + nor[:, None] * (thick * (1 - (2 * s) ** 2)[None, :, None])
    if wob: g += nor[:, None] * (noise3(g, 40, 9, 2) * wob)[..., None]
    f = [[i * cols + j, (i + 1) * cols + j, (i + 1) * cols + j + 1, i * cols + j + 1] for i in range(n - 1) for j in range(cols - 1)]
    U, Vv = np.meshgrid(np.linspace(u0, u1, n), np.linspace(0, 1, cols), indexing='ij'); return g.reshape(-1, 3), f, rect(R, U.ravel(), Vv.ravel())
def put(n, v, f, uv, w): parts[n] = dict(v=v, f=f, uv=uv, w=w)

# ---- waistband
th = np.linspace(0, 2 * np.pi, 61); p = np.stack([WC[0] + np.sin(th) * .1305, WY - .004 + .003 * np.sin(th * 2), WC[1] - np.cos(th) * .1135], 1); nn = np.stack([np.sin(th), 0 * th, -np.cos(th)], 1); v, f, uv = ribbon(p, nn, .046, 4, RECT['band'], thick=.003, wob=.004); put('band', v, f, uv, one(len(v), 'hips') * .6 + one(len(v), 'spine1') * .4)
# ---- the strap that holds, over her left shoulder, crossing at the back
SM = cKDTree(C['bodice_v'])
def surf(p, off=.006):   # nearest point of the dress or skin, pushed out
    a = BO.find_nearest(Vector(p)); b = BT.find_nearest(Vector(p)); h = a if a[3] is not None and a[3] < (b[3] or 9) + .02 else b; q, nr = np.array(h[0]), np.array(h[1]); 
    if nr @ (np.asarray(p) - np.array([0, p[1], -.08])) < 0: nr = -nr
    return q + nr * off, nr
def drape(ctrl, n, off=.007):
    ctrl = np.array(ctrl); cs = np.linspace(0, 1, len(ctrl)); ts = np.linspace(0, 1, n); q = np.stack([np.interp(ts, cs, ctrl[:, i]) for i in range(3)], 1); r = [surf(p, off) for p in q]; q = np.array([a for a, _ in r]); m = np.array([b for _, b in r])
    for _ in range(3): q[1:-1] = .5 * q[1:-1] + .25 * (q[:-2] + q[2:]); m[1:-1] = .5 * m[1:-1] + .25 * (m[:-2] + m[2:])
    return q, m / np.linalg.norm(m, axis=1, keepdims=True)
for k_, cx in ((-1, 1), (1, -2)):
    c0 = bibv[-1, cx]; top_ = 1.0; q, m = drape([c0 - [0, .02, 0], c0 + [k_ * .003, .045, .012], (k_ * .098, 1.655, -.125), (k_ * .092, 1.69, -.07), (k_ * .075, 1.63, -.005), (k_ * .03, 1.50, .012), (-k_ * .035, 1.38, .006), (-k_ * .070, 1.30, -.012)], 34, .009); v, f, uv = ribbon(q, m, .036, 3, RECT['strap'], 0 if k_ < 0 else 1, 1 if k_ < 0 else 0, thick=.002); put('strap' + ('L' if k_ < 0 else 'R'), v, f, uv, from_part(v, 'bodice', 6))

# ---- collar: what is left of a stiff white collar, one side torn down
cz = H['neck1'][2] + .010; n, rows = 49, 6; ph = np.linspace(.10, 2 * np.pi - .10, n); g = np.zeros((n, rows, 3)); cv = C['bodice_v']; topn = cv[(cv[:, 1] > 1.60) & (np.hypot(cv[:, 0], cv[:, 2] - cz) < .10)]
for i, a in enumerate(ph):
    d = np.array([np.sin(a), 0, -np.cos(a)]); yt = 1.728 - .022 * (np.cos(a) * .5 + .5) ** 1.5; rs = []
    for T_ in (BO, BT):
        h_ = T_.ray_cast(Vector(np.array([0, yt, cz]) + d * .3), Vector(-d))[0]
        if h_: rs.append(np.hypot(h_.x, h_.z - cz))
    r0 = min(max(rs + [.045]) + .003, .068)
    for j in range(rows):
        s_ = j / (rows - 1); rr = r0 + .002 + .020 * s_ ** 1.3; y = yt + .003 - .046 * s_ - .005 * np.sin(a * 3 + 1) * s_ - .010 * np.exp(-((a - 5.4) / .5) ** 2) * s_; p_ = np.array([d[0] * rr, y, cz + d[2] * rr])
        for T_ in (BO, BT):
            hh = T_.find_nearest(Vector(p_)); nn = np.array(hh[1]); q_ = np.array(hh[0]); nn = nn if nn @ (p_ - np.array([0, p_[1] - .03, cz])) > 0 else -nn; gap = (p_ - q_) @ nn; p_ = p_ + nn * max(0, min(.03, .006 - gap)) if s_ > .25 else p_
        g[i, j] = p_
for _ in range(2): g[1:-1] = .5 * g[1:-1] + .25 * (g[:-2] + g[2:])
v = g.reshape(-1, 3); f = [[i * rows + j, (i + 1) * rows + j, (i + 1) * rows + j + 1, i * rows + j + 1] for i in range(n - 1) for j in range(rows - 1)]; U, Vv = np.meshgrid(np.linspace(0, 1, n), np.linspace(0, 1, rows), indexing='ij'); w = from_part(v, 'bodice', 8); wn = from_body(v); k_ = (1 - Vv.ravel())[:, None] * .55; put('collar', v, f, rect(RECT['collar'], U.ravel(), Vv.ravel()), w * (1 - k_) + wn * k_)
# ---- cuffs: starched once
for s in 'LR':
    a, b = H['fore' + s], H['hand' + s]; e = (b - a) / np.linalg.norm(b - a); s1 = np.cross(e, [0, 0, 1.]); s1 /= np.linalg.norm(s1); s2 = np.cross(e, s1); Ln = np.linalg.norm(b - a); n, r = 25, 6; g = np.zeros((r, n, 3)); sv_ = C['bodice_v']; ts = ((sv_ - a) @ e) / Ln; near_ = np.linalg.norm(sv_ - (a + ts[:, None] * e * Ln), axis=1) < .11; tE = np.percentile(ts[near_ & (ts > .1) & (ts < 1)], 96); print('sleeve ends at', tE)
    for j in range(r):
        t = tE - .10 + .20 * j / (r - 1); ax = a + e * t * Ln
        for i in range(n): an = i / (n - 1) * 2 * np.pi * .985 + (.4 if s == 'L' else 2.2); rad = .0475 + .0040 * np.cos(2 * an + 1) + .003 * (j / (r - 1)) + .002 * np.sin(an * 3 + j); g[j, i] = ax + (s1 * np.cos(an) + s2 * np.sin(an)) * rad + e * .004 * np.sin(an * 2)
    v = g.reshape(-1, 3); U, Vv = np.meshgrid(np.linspace(0, 1, n), np.linspace(0, 1, r)); w = one(len(v), 'fore' + s) * .45 + one(len(v), 'foreTw' + s) * .55; put('cuff' + s, v, grid_faces(r, n), rect(RECT['cuff' + s], U.ravel(), Vv.ravel()), w)

# ---- gauze over the eyes: strips wound round the head, each lying on the last
hz = -.118; surfR = {}
def head_r(ph, y, base):
    out = np.zeros(len(ph))
    for i, (a, yy) in enumerate(zip(ph, y)):
        d = np.array([np.sin(a), 0, -np.cos(a)]); h = BT.ray_cast(Vector(np.array([0, yy, hz]) + d * .3), Vector(-d))[0]; out[i] = np.hypot(h.x, h.z - hz) if h else .09
    return out
NG = 73; ph = np.linspace(-np.pi, np.pi, NG); layers = [(1.924, .000, .000, .048), (1.934, .030, .006, .036), (1.909, -.027, .010, .036), (1.930, -.020, -.006, .034), (1.913, .017, .004, .038)]
gz = []
for k, (y0, tx, tz, wd) in enumerate(layers):
    cols = 5; g = np.zeros((NG, cols, 3)); wv = noise3(np.stack([np.sin(ph), np.cos(ph), 0 * ph], 1), 1.6, 20 + k, 2) * .006
    for j in range(cols):
        s = j / (cols - 1) - .5; y = y0 - s * wd + tx * np.sin(ph) + tz * -np.cos(ph) + wv + .010 * (1 - np.cos(ph)) * .5; r = head_r(ph, y, k)
        for _ in range(9): a = .5 * (np.roll(r[:-1], 1) + np.roll(r[:-1], -1)); r[:-1] = np.maximum(r[:-1], a); r[-1] = r[0]       # cloth bridges the hollows
        r = r + .0028 + .0021 * k + .0011 * (2 * s) ** 4 + .0010 * np.sin(ph * 2 + k * 1.7) * s * 2 + .0009 * noise3(np.stack([np.sin(ph) * 3, y * 60, np.cos(ph) * 3], 1), 2.2, 30 + k, 2); r[-1] = r[0]
        g[:, j] = np.stack([np.sin(ph) * r, y, hz - np.cos(ph) * r], 1)
    v = g.reshape(-1, 3); f = [[i * cols + j, (i + 1) * cols + j, (i + 1) * cols + j + 1, i * cols + j + 1] for i in range(NG - 1) for j in range(cols - 1)]
    U, Vv = np.meshgrid(np.linspace(0, 1, NG), np.linspace(0, 1, cols), indexing='ij'); put(f'gauze{k}', v, f, rect(RECT[f'g{max(0, k - 1)}'], U.ravel(), Vv.ravel()), one(len(v), 'gauze')); gz.append(g)
# loose ends, in front of the veil
def tail(name, start, ln, wd, lean, u0, u1, bn):
    n = 18; t = np.linspace(0, 1, n); p = np.array(start) + np.stack([lean[0] * t + .006 * np.sin(t * 9), -ln * t, lean[1] * t + .006 * np.cos(t * 7)], 1); an = .5 + 1.3 * t; nr = np.stack([-np.cos(an) * np.sign(-start[0]), 0 * t, -np.sin(an)], 1)
    for i in range(n):
        for T_ in (BO, BT):
            h = T_.find_nearest(Vector(p[i])); d = p[i] - np.array(h[0]); nn = np.array(h[1]); 
            if d @ nn < .012: p[i] += nn * (.012 - d @ nn)
    p[1:-1] = .5 * p[1:-1] + .25 * (p[:-2] + p[2:]); v, f, uv = ribbon(p, nr, wd * (1 - .35 * t), 4, RECT['tail'], u0, u1)
    for j in range(3): add_bone(f'{bn}{j}', 'gauze' if j == 0 else f'{bn}{j-1}', p[int(j / 3 * (n - 1))])
    B = bi(); w = W0(len(v)); tv = np.repeat(t, 4); lev = np.interp(tv, [0, .17, .5, .83], [0, 1, 2, 3])
    for i, l in enumerate(lev): a = int(min(l, 2.999)); fr = l - a; w[i, B['gauze'] if a == 0 else B[f'{bn}{a-1}']] += 1 - fr; w[i, B[f'{bn}{a}']] += fr
    put(name, v, f, uv, w)
tail('tail1', (-.080, 1.905, -.150), .27, .023, (-.022, -.012), 0, .62, 'ga'); tail('tail2', (.080, 1.895, -.145), .13, .020, (.010, -.004), .64, 1, 'gb')

# ---- veil
v, f = get('veil'); r, c = C['veil_grid']; jj, ii = np.meshgrid(np.arange(r), np.arange(c), indexing='ij'); put('veil', v, f, rect(RECT['veil'], ii.ravel() / (c - 1), jj.ravel() / (r - 1)), chain_w(jj.ravel() / (r - 1), ii.ravel() / (c - 1), False, VK, 'vl', VJ, 'head')); VB = bvh(v, f); vfront = v.reshape(r, c, 3)

p_ = vfront[1] * [1, 1, 1]; o_ = p_ - np.array([0, 1.90, -.10]); o_ /= np.linalg.norm(o_, axis=1, keepdims=True); back_ = vfront[4] - vfront[1]; back_ /= np.linalg.norm(back_, axis=1, keepdims=True); n = len(p_); rows = 5; g = np.zeros((n, rows, 3))
for j in range(rows): s_ = j / (rows - 1); g[:, j] = p_ + back_ * (-.006 + .046 * s_) + o_ * (.004 + .007 * np.sin(np.pi * min(1, s_ * 1.15)) + .003 * s_ + .0015 * noise3(p_ * 40 + j, 1, 44, 2))[:, None]
for i in range(n):                                                      # stay outside the veil
    for j in range(rows): h_ = VB.find_nearest(Vector(g[i, j])); d_ = (g[i, j] - np.array(h_[0])) @ o_[i]; g[i, j] += o_[i] * max(0, .0035 - d_)
v = g.reshape(-1, 3); f = [[i * rows + j, (i + 1) * rows + j, (i + 1) * rows + j + 1, i * rows + j + 1] for i in range(n - 1) for j in range(rows - 1)]; U, Vv = np.meshgrid(np.linspace(0, 1, n), np.linspace(0, 1, rows), indexing='ij'); put('cap', v, f, rect(RECT['band'], U.ravel(), Vv.ravel()), one(len(v), 'head'))
# ---- hair: thin wet strands from under the veil
for n, h in (('hL', [(-.075, 1.93, -.15), (-.082, 1.80, -.16), (-.085, 1.68, -.165)]), ('hR', [(.075, 1.93, -.15), (.082, 1.80, -.16), (.085, 1.68, -.165)])):
    for j, p in enumerate(h[:2]): add_bone(f'{n}{j}', 'head' if j == 0 else f'{n}{j-1}', p)
hv, hf, hu, hw = [], [], [], []; B = bi()
for i in range(74):
    side = -1 if rnd.random() < .54 else 1; front = rnd.random() ** 1.3; col = (0.10 + .30 * (1 - front)) if side < 0 else 1 - (0.10 + .30 * (1 - front)); 
    st = vfront[2, int(np.clip(col, 0, 1) * (c - 1))] * [.965, 1, 1] + [0, rnd.uniform(-.01, .004), rnd.uniform(-.004, .012)]; ln = rnd.uniform(.12, .36) * (1.1 if side < 0 else .9); n = 11; t = np.linspace(0, 1, n); p = np.zeros((n, 3)); p[0] = st; vel = np.array([side * .25 + rnd.normal(0, .18), -1, -.30 * front + rnd.normal(0, .12)]); curl = rnd.uniform(.3, 1.2); phs = rnd.uniform(0, 6)
    for j in range(1, n):
        vel += np.array([rnd.normal(0, .06) + .12 * np.sin(phs + j * curl), -.35, rnd.normal(0, .06)]); vel /= np.linalg.norm(vel); q = p[j - 1] + vel * ln / (n - 1)
        for T_ in (BT, BO):
            h = T_.find_nearest(Vector(q)); d = q - np.array(h[0]); nn = np.array(h[1]); gap = .0035 + .004 * rnd.random()
            if T_ is BO and h[3] is not None and h[3] > .03: continue
            if d @ nn < gap: q = q + nn * (gap - d @ nn)
        p[j] = q
    nr = np.stack([np.full(n, side * .75), 0 * t, np.full(n, -.66)], 1); wd = rnd.uniform(.004, .013) * (1 - .55 * t); g, f_, _ = ribbon(p, nr, wd, 2, RECT['hair']); lane = rnd.integers(0, 8); uu = (np.tile([0., 1.], n) + lane) / 8; uv = rect(RECT['hair'], uu, np.repeat(t, 2)); base = sum(map(len, hv)); hv.append(g); hf += [[a + base for a in q] for q in f_]; hu.append(uv)
    w = W0(len(g)); nm = 'hL' if side < 0 else 'hR'; tv = np.clip(np.repeat(t, 2) * ln / .30, 0, 1); lev = np.interp(tv, [0, .30, .85], [0, 1, 2])
    for a, l in enumerate(lev): z = int(min(l, 1.999)); fr = l - z; w[a, B['head'] if z == 0 else B[f'{nm}{z-1}']] += 1 - fr; w[a, B[f'{nm}{z}']] += fr
    hw.append(w)
put('hair', np.concatenate(hv), hf, np.concatenate(hu), np.concatenate(hw))
add_bone('bell', 'handR', H['handR'] + (H['f31R'] - H['handR']) * .82 + np.array([-.016, 0, 0]))

# ==== cloth atlas ====
pn = list(parts); V = np.concatenate([parts[n]['v'] for n in pn]); UVs = np.concatenate([parts[n]['uv'] for n in pn]); off = np.cumsum([0] + [len(parts[n]['v']) for n in pn]); F = [[i + off[k] for i in q] for k, n in enumerate(pn) for q in parts[n]['f']]; reg = np.concatenate([np.full(len(parts[n]['v']), k) for k, n in enumerate(pn)])
N = np.concatenate([vnormals(parts[n]['v'], parts[n]['f']) for n in pn]); Wt = np.concatenate([parts[n]['w'] for n in pn])[:, :len(bones)]
fkeep = lambda n: [q for k, m in enumerate(pn) if m == n for q in [[i + off[k] for i in g] for g in parts[n]['f']]]
# weld seams for the normals (skirt back seam, bodice seams)
kd2 = cKDTree(V); pr = kd2.query_pairs(1e-6, output_type='ndarray')
if len(pr): M = N.copy(); np.add.at(M, pr[:, 0], N[pr[:, 1]]); np.add.at(M, pr[:, 1], N[pr[:, 0]]); N = M / np.maximum(np.linalg.norm(M, axis=1, keepdims=True), 1e-9)
orient = {'skirt': 1, 'apron': 1}
for k, n in enumerate(pn):          # all normals point away from the body
    s = slice(off[k], off[k + 1]); c_ = np.array([0, 0, -.08]) if n not in ('hair',) else np.array([0, 0, -.1]); d = V[s] - c_; d[:, 1] = 0
    if n.startswith('cuff') or n == 'bodice': continue
    if (np.sum(N[s] * d, 1) > 0).mean() < .5: N[s] *= -1; parts[n]['f'] = [q[::-1] for q in parts[n]['f']]
F = [[i + off[k] for i in q] for k, n in enumerate(pn) for q in parts[n]['f']]
if '--geo' not in sys.argv:
    A = raster(V, N, UVs, F, reg, S); pos, rid, near, su, sv = A['pos'], A['rid'], A['near'], A['su'], A['sv']; X, Y, Z = pos[..., 0], pos[..., 1], pos[..., 2]; P = pos.reshape(-1, 3)
    # paint on the undraped sheet too (u, v of each rectangle), so stains follow the cloth
    yy, xx = np.mgrid[0:S, 0:S]; U = np.zeros((S, S)); Vv = np.zeros((S, S)); R = {}; key = np.zeros((S, S))
    for i, (n, (x0, y0, w0, h0)) in enumerate(RECT.items()): sl = (slice(y0, y0 + h0), slice(x0, x0 + w0)); U[sl] = (xx[sl] - x0) / w0; Vv[sl] = (yy[sl] - y0) / h0; m = np.zeros((S, S), bool); m[sl] = True; R[n] = m; key[sl] = i
    inr = lambda *k: np.any([R[i] for i in k], 0); nz3 = lambda s, seed=0, o=4: noise3(P, s, seed, o).reshape(S, S)
    met = np.stack([xx / 400., yy / 400., key * 3.7], -1).reshape(-1, 3); nuv = lambda s, seed=0, o=4: noise3(met, s, seed, o).reshape(S, S)          # sheet noise, about metres
    gauss = lambda d, w: np.exp(-(d / w) ** 2); m1, m2, m3, m4 = nuv(3, 1), nuv(9, 2), nuv(30, 3), nuv(110, 4, 3); p1, p2 = nz3(5, 11), nz3(16, 12)
    dress = inr('skirt', 'torso', 'sleeveL', 'sleeveR'); white = inr('apron', 'bib', 'veil', 'collar', 'cuffL', 'cuffR', 'band', 'strap'); gauze = inr('g0', 'g1', 'g2', 'g3', 'tail', 'wisp'); hair = R['hair']
    ones = np.ones((S, S, 3)); col = np.where(dress[..., None], ones * c3(45, 50, 54), np.where(white[..., None], ones * c3(138, 132, 116), np.where(gauze[..., None], ones * c3(144, 137, 122), ones * c3(118, 112, 102))))
    ring = lambda f, c, w: np.exp(-((f - c) / w) ** 2)
    alpha = np.ones((S, S)); rough = np.full((S, S), .88) + .05 * m2; wetness = np.zeros((S, S))
    # --- dress: washed-out slate, bleached on the ridges of the folds, brown and soaked at the hem
    col = np.where(dress[..., None], mix(mix(mix(col, c3(68, 73, 74), ss(-.05, .6, m1 + .35 * m3) * .42), c3(32, 36, 39), ss(.0, .6, -m2) * .38), c3(58, 60, 48), ss(.1, .55, m2 + .3 * m3) * .35), col)
    stripe = R['skirt'] | R['torso']; 
    tide = Y + .10 * p1 + .035 * p2 - .30; soak = ss(.10, -.02, tide); col = np.where(R['skirt'][..., None], mix(mix(mix(col, c3(58, 47, 34), soak * .85), c3(30, 24, 18), ss(.0, -.20, tide + .05 * m3) * .85), c3(120, 104, 74), ring(tide, .085, .012) * .55), col); wetness = np.where(R['skirt'], np.maximum(wetness, soak * .8), wetness)
    drip = ss(.35, .8, nuv(1, 40, 1) * 0 + noise3(np.stack([xx / 9., yy / 260., key], -1).reshape(-1, 3), 1, 41, 3).reshape(S, S) + .1); col = np.where(dress[..., None], mix(col, c3(44, 42, 36), drip * .55), col)
    # --- white linen: yellow, tide lines, tea-brown blooms, a wiped old bloodstain in the lap
    yel = ss(-.3, .5, m1); col = np.where(white[..., None], mix(col, c3(118, 104, 80), yel * .55), col)
    f1 = m1 * .8 + m2 * .35 + .12 * m3
    for cc, wd, st in ((.13, .018, .85), (.27, .013, .7), (-.08, .012, .5)): col = np.where(white[..., None], mix(col, c3(86, 66, 42), ring(f1, cc, wd) * st), col)
    col = np.where(white[..., None], mix(col, c3(108, 90, 62), ss(.10, .16, f1) * .42), col); col = np.where(white[..., None], mix(col, c3(70, 62, 50), ss(.05, .55, m2 + .5 * m3) * .42), col)
    au, av = U - .53, Vv - .36; b1 = np.hypot(au * 1.05, (av) * .95 * (1 - .25 * np.sign(av))) + .07 * m2 + .045 * m3; blood = R['apron'] * (ss(.17, .08, b1) * (.42 + .5 * m2 + .3 * m3) + .55 * ring(b1, .155, .010) * ss(-.3, .3, m2)); smear = R['apron'] * ss(.25, .6, noise3(np.stack([U * 26 + Vv * 5, Vv * 3.2, key], -1).reshape(-1, 3), 1, 50, 3).reshape(S, S) + .1) * gauss(np.hypot((U - .40) / .13, (Vv - .47) / .16), 1); col = mix(col, c3(66, 33, 22), np.clip(blood, 0, 1) * .72); col = mix(col, c3(78, 44, 28), smear * .75)
    hem = R['apron'] * ss(.80, 1.0, Vv + .06 * m2) + R['veil'] * ss(.72, 1.0, Vv + .10 * m2) * .8 + R['bib'] * ss(.7, 1, Vv) * .3; col = mix(col, c3(60, 48, 34), hem * .72)
    brow = R['veil'] * ss(.10, .0, Vv + .02 * m3); col = mix(col, c3(84, 62, 40), brow * .75); under = R['collar'] * ss(.45, .0, Vv) + inr('cuffL', 'cuffR') * ss(.6, 1.0, Vv + .1 * m3); col = mix(col, c3(74, 56, 38), under * .7)
    # --- mildew everywhere: clusters of small black-green spots
    sp = ss(.30, .46, nuv(75, 60, 2)) * ss(.0, .35, nuv(5, 61, 3)); col = np.where((dress | white)[..., None], mix(col, c3(34, 38, 28), sp * .75), col)
    # --- gauze: loose weave, brown seepage over the eyes with a yellow rim
    eye = np.minimum(np.hypot((X + .029) / 1.15, (Y - 1.912) / 1.0), np.hypot((X - .028) / 1.1, (Y - 1.914) / 1.05)) + .006 * p2 + .004 * m3; frontal = gauze & (Z < -.13) & inr('g0', 'g1', 'g2', 'g3')
    run = np.maximum(gauss(X + .030 + .003 * p2, .007), gauss(X - .027 + .003 * p2, .006)) * ss(1.918, 1.905, Y); col = np.where(gauze[..., None], mix(mix(col, c3(112, 98, 76), ss(-.2, .5, m2) * .55), c3(92, 84, 70), ss(.0, .5, m1 + .4 * m3) * .5), col); seep = np.maximum(ss(.026, .009, eye), run * .95) * frontal
    col = mix(col, c3(118, 84, 48), ss(.036, .022, eye) * frontal * .75); col = mix(col, c3(66, 36, 19), seep * .92); col = mix(col, c3(26, 13, 9), ss(.014, .004, eye) * frontal * .92); wetness = np.maximum(wetness, seep * .75)
    gv0 = np.minimum(Vv, 1 - Vv); col = np.where(inr('g0', 'g1', 'g2', 'g3')[..., None], col * (.42 + .58 * ss(.02, .20, gv0 + .03 * m3))[..., None], col)
    ts = R['tail'] * ss(.0, .6, m2 + .5 * m3 + .15); col = mix(col, c3(92, 62, 36), ts * .75)
    weave = .5 + .5 * np.sin(xx * 2 * np.pi / 3.0 + m3 * 2.5) * np.sin(yy * 2 * np.pi / 3.0 + m3 * 2); col = np.where(gauze[..., None], col * (.80 + .30 * weave)[..., None], col)
    # --- hair: eight lanes of strands
    lane = (U * 8) % 1; k8 = np.floor(U * 8); st = np.zeros((S, S)); tone = np.zeros((S, S)); lw = RECT['hair'][2] / 8
    for i in range(7):
        rr = np.random.default_rng(100 + i); c0, a0, ph0 = rr.uniform(.18, .82, 8)[k8.astype(int) % 8], rr.uniform(.03, .14, 8)[k8.astype(int) % 8], rr.uniform(0, 6, 8)[k8.astype(int) % 8]; cx = c0 + a0 * np.sin(Vv * 5 + ph0) * Vv; e = np.exp(-(((lane - cx) * lw) / 1.05) ** 2) * (Vv < rr.uniform(.6, 1.05, 8)[k8.astype(int) % 8]); tone = np.where(e > st, rr.uniform(.55, 1.25, 8)[k8.astype(int) % 8], tone); st = np.maximum(st, e)
    col = np.where(hair[..., None], ones * c3(122, 116, 106) * np.maximum(tone, .5)[..., None] * (1 - .35 * Vv)[..., None], col); alpha = np.where(hair, st, alpha); rough = np.where(hair, .42, rough)
    # --- holes, torn hems, frayed edges
    edge = lambda d, a, seed: ss(-.002, .002, d + a * nuv(26, seed, 3) + a * .5 * nuv(90, seed + 1, 2))
    lin = noise3(np.stack([xx / 5., yy / 60., key], -1).reshape(-1, 3), 1, 77, 3).reshape(S, S)
    alpha = np.where(R['skirt'], np.minimum(alpha, edge((.955 - Vv) + .075 * noise3(np.stack([U * 26, U * 0, U * 0 + 3], -1).reshape(-1, 3), 1, 70, 3).reshape(S, S) + .05 * lin, .03, 71)), alpha)
    alpha = np.where(R['apron'], np.minimum(alpha, edge((.965 - Vv) + .05 * lin, .03, 73) * edge(np.minimum(U, 1 - U) - .008 + .01 * lin, .012, 74)), alpha); alpha = np.where(R['veil'], np.minimum(alpha, edge((.965 - Vv) + .05 * lin, .035, 75) * edge(np.minimum(U, 1 - U) - .010 + .012 * lin, .015, 76)), alpha)
    hol = nuv(7, 80, 3) + .35 * nuv(40, 81, 2); hm = (R['skirt'] & (Vv > .45)) * 1. + (R['apron'] & (Vv > .3)) * 1. + (R['veil'] & (Vv > .75)) * .9; hthr = .70 - .12 * ss(.5, 1, Vv); alpha = np.where((hm > 0) & (hol > hthr), 0, alpha); col = mix(col, c3(48, 38, 28), ss(hthr - .16, hthr - .01, hol) * hm * .8)
    gv = np.minimum(Vv, 1 - Vv) * 36; alpha = np.where(inr('g0', 'g1', 'g2', 'g3', 'tail'), np.minimum(alpha, ss(.2, 1.6, gv + 2.6 * lin + 1.2 * m4)), alpha); alpha = np.where(R['tail'] & (Vv >= 0), np.minimum(alpha, np.where((U > .60) & (U < .62) | (U > .97), ss(.0, .4, lin), 1)), alpha); alpha = np.where(R['tail'] & (weave < .22) & (m2 > .05), 0, alpha)
    for n_ in ('strap',): alpha = np.where(R[n_], np.minimum(alpha, edge(np.minimum(Vv, 1 - Vv) - .02, .05, 85)), alpha)
    bod = inr('torso', 'sleeveL', 'sleeveR'); fh = np.where(bod, folds(pos, True), 0.); fa = folds(pos) * bod; lo = ndi.gaussian_filter(fa, 7); cr = np.clip((fa - lo) / .0022, -1, 1) * bod
    col = np.where(bod[..., None], col * (1 + .15 * cr)[..., None], col); col = mix(col, c3(38, 36, 30), bod * ss(-.1, -.8, cr) * .5)                       # dirt settles in the creases
    pits = bod * (np.exp(-(np.hypot(np.abs(X) - .150, Y - 1.50) / .055) ** 2)); col = mix(col, c3(70, 58, 38), ring(pits + .18 * m2, .42, .05) * bod * .6); col = mix(col, c3(44, 42, 36), ss(.45, .9, pits + .2 * m2) * .6); wetness = np.maximum(wetness, ss(.3, .9, pits) * .35)
    chestst = bod * np.exp(-((X / .06) ** 2)) * ss(1.45, 1.62, Y) * (Z < -.05); col = mix(col, c3(48, 34, 24), chestst * ss(-.3, .5, m2 + .4 * m3) * .8); col = mix(col, c3(58, 50, 38), R['torso'] * ss(1.36, 1.30, Y + .02 * m2) * .6)
    tearf = nuv(6, 95, 3) + .5 * nuv(34, 96, 2) * .6; tr_ = bod * ss(.60, .64, tearf); col = mix(col, c3(20, 19, 18), tr_ * .92); col = mix(col, c3(120, 112, 94), bod * ring(tearf, .585, .018) * .55)          # small tears, a dark under-dress behind them
    sm_ = bod * (gauss(X, .0022) * (Z < -.05) * (Y > 1.50) + gauss(np.abs(X) - .128 - .06 * (1.62 - Y), .002) * (Y > 1.47)); btn = np.zeros((S, S)); 
    for by in (1.640, 1.600, 1.560): btn = np.maximum(btn, ss(.0075, .0060, np.hypot(X - .006, Y - by)) * (Z < -.05) * R['torso'])
    # --- height for the normal map: crumples, seams, frayed thread, weave of the gauze
    crum = np.abs(nuv(11, 90, 4)); h = -np.clip(.16 - crum, 0, 1) * .010 * (white | dress) + m3 * .0009 + m4 * .00045; h += np.where(gauze, weave * .0010 + lin * .0009, 0); 
    h = h + fh * .65 - sm_ * .0010 + btn * .0022 - tr_ * .0012; col = mix(col, c3(26, 30, 32), sm_ * .5); col = mix(col, c3(96, 90, 76), btn * .9)
    seam = R['apron'] * (gauss(np.minimum(U, 1 - U) - .028, .004) + gauss(Vv - .93, .004)) + R['veil'] * (gauss(np.minimum(U, 1 - U) - .035, .005) + gauss(Vv - .035, .004)) + R['collar'] * gauss(Vv - .86, .05) + R['band'] * gauss(np.minimum(Vv, 1 - Vv) - .16, .05) + R['bib'] * gauss(np.minimum(np.minimum(U, 1 - U), Vv) - .05, .012); h -= seam * .0011; col = mix(col, c3(92, 76, 52), seam * .5)
    nx, ny = height_normal(np.where(near, h, 0), su, sv); nx, ny = nx * near, ny * near
    # fray shows as light threads at torn edges
    al = np.where(near | hair, alpha, alpha); fr = ndi.gaussian_filter((al > .5).astype(float), 2.2); col = np.where(((al > .5) & (fr < .93) & ~hair & ~gauze)[..., None], mix(col, c3(120, 106, 82), np.clip(1.2 * (.93 - fr), 0, 1) * .6), col)
    col *= (1 + .10 * m4 + .06 * m3)[..., None]; rough = np.clip(rough - .48 * wetness + .06 * m3, .25, .98)
    rgb = u8(col); a8 = u8(al); Image.fromarray(np.dstack([rgb, a8])).save(f'{OUT}/matron_cloth_c.webp', quality=80, method=6, exact=True); Image.fromarray(u8(np.stack([nx * .5 + .5, ny * .5 + .5, rough], -1))).save(f'{OUT}/matron_cloth_n.webp', quality=78, method=6)
    prev = np.where((al > .5)[..., None], col, c3(200, 0, 200)); Image.fromarray(u8(np.concatenate([prev, np.stack([nx * .5 + .5, ny * .5 + .5, rough], -1)], 1))).resize((1600, 800)).save(f'{W}/clothtex.jpg', quality=88)
    print({f: os.path.getsize(f'{OUT}/{f}') // 1024 for f in ('matron_cloth_c.webp', 'matron_cloth_n.webp')})

# ==== ambient occlusion per vertex, whole figure
allV = np.concatenate([sV, V]); allN = np.concatenate([sN, N]); allF = sF + [[i + len(sV) for i in q] for q in F]; nohair = [q for q in allF if q[0] < len(sV) or reg[q[0] - len(sV)] != pn.index('hair')]; AT = bvh(allV, nohair)
g = (1 + 5 ** .5) / 2; NR = 40; i = np.arange(NR) + .5; phi = np.arccos(1 - 2 * i / NR); thh = 2 * np.pi * i / g; dirs = np.stack([np.sin(phi) * np.cos(thh), np.cos(phi), np.sin(phi) * np.sin(thh)], 1)
ao = np.zeros(len(allV)); two = np.concatenate([np.zeros(len(sV), bool), np.ones(len(V), bool)])
for k in range(len(allV)):
    n = allN[k]; o = Vector(allV[k] + n * .0025); hit = tot = 0.
    for d in dirs:
        c_ = d @ n
        if c_ < .08: continue
        h = AT.ray_cast(o, Vector(d), .16); tot += c_
        if h[0] is not None: hit += c_ * (1 - (h[3] / .16) ** 1.0)
    ao[k] = 1 - hit / max(tot, 1e-6)
    if two[k] and ao[k] < .75:                                     # cloth is seen from both sides: take the open one
        o = Vector(allV[k] - n * .0025); hit = tot = 0.
        for d in dirs:
            c_ = -(d @ n)
            if c_ < .08: continue
            h = AT.ray_cast(o, Vector(d), .16); tot += c_
            if h[0] is not None: hit += c_ * (1 - h[3] / .16)
        ao[k] = max(ao[k], 1 - hit / max(tot, 1e-6))
ao = np.clip(ao, 0, 1); ao = .16 + .84 * ao ** 1.35; e = edges(allF)
for _ in range(1): a = np.zeros(len(ao)); dg = np.zeros(len(ao)); np.add.at(a, e[:, 0], ao[e[:, 1]]); np.add.at(a, e[:, 1], ao[e[:, 0]]); np.add.at(dg, e[:, 0], 1); np.add.at(dg, e[:, 1], 1); ao = .6 * ao + .4 * a / np.maximum(dg, 1)
mouth_reg = np.isin(K['reg'], [list(K['patches']).index(n) for n in ('mouth', 'teethU', 'teethL', 'tongue')]); ao[:len(sV)][mouth_reg] = np.maximum(ao[:len(sV)][mouth_reg], .35)

# ==== GLB: every bone unrotated at rest, so animation code can think in body axes
nm = [b[0] for b in bones]; Hb = np.array([b[2] for b in bones]); pi = {n: i for i, n in enumerate(nm)}
buf = bytearray(); views, acc = [], []
def add(a, ctype, typ, target=None, mm=False):
    global buf
    while len(buf) % 4: buf += b'\0'
    b = a.tobytes(); views.append({'buffer': 0, 'byteOffset': len(buf), 'byteLength': len(b), **({'target': target} if target else {})}); buf += b; acc.append({'bufferView': len(views) - 1, 'componentType': ctype, 'count': len(a), 'type': typ, **({'min': a.min(0).tolist(), 'max': a.max(0).tolist()} if mm else {})}); return len(acc) - 1
def prim(v, n, uv, w, c, f, mat):
    o = np.argsort(-w, 1)[:, :4]; ww = np.take_along_axis(w, o, 1); ww[ww < .01] = 0; ww /= np.maximum(ww.sum(1, keepdims=True), 1e-9); o = np.where(ww > 0, o, 0); wi = np.round(ww * 255).astype(int); wi[:, 0] += 255 - wi.sum(1)
    t = np.array([t for q in f for t in ([q[0], q[1], q[2]], [q[0], q[2], q[3]] if len(q) > 3 else None) if t], np.uint32); cc = np.repeat((np.clip(c, 0, 1) * 255).astype(np.uint8)[:, None], 4, 1); cc[:, 3] = 255; a = lambda *x, **k: add(*x, **k)
    at = {'POSITION': add(v.astype(np.float32), 5126, 'VEC3', 34962, True), 'NORMAL': add(n.astype(np.float32), 5126, 'VEC3', 34962), 'TEXCOORD_0': add(uv.astype(np.float32), 5126, 'VEC2', 34962), 'JOINTS_0': add(o.astype(np.uint8), 5121, 'VEC4', 34962), 'WEIGHTS_0': add(wi.astype(np.uint8), 5121, 'VEC4', 34962), 'COLOR_0': add(cc, 5121, 'VEC4', 34962)}; acc[at['WEIGHTS_0']]['normalized'] = True; acc[at['COLOR_0']]['normalized'] = True
    return {'attributes': at, 'indices': add(t.ravel(), 5125, 'SCALAR', 34963), 'material': mat}, len(t)
sWf = np.concatenate([sW, np.zeros((len(sV), len(bones) - sW.shape[1]))], 1)
p0, t0 = prim(sV, sN, sUV, sWf, ao[:len(sV)], sF, 0); p1_, t1 = prim(V, N, UVs, Wt, ao[len(sV):], F, 1); ibm = np.tile(np.eye(4, dtype=np.float32), (len(bones), 1, 1)); ibm[:, 3, :3] = -Hb; ia = add(ibm, 5126, 'MAT4')
nodes = [{'name': n, 'translation': (Hb[i] - (Hb[pi[p]] if p else 0)).tolist(), **({'children': [j for j, b in enumerate(bones) if b[1] == n]} if any(b[1] == n for b in bones) else {})} for i, (n, p, _) in enumerate(bones)]
nodes += [{'name': 'skin', 'mesh': 0, 'skin': 0}, {'name': 'cloth', 'mesh': 1, 'skin': 0}]; nb = len(bones)
gl = {'asset': {'version': '2.0'}, 'scene': 0, 'scenes': [{'nodes': [0, nb, nb + 1]}], 'nodes': nodes, 'meshes': [{'name': 'skin', 'primitives': [p0]}, {'name': 'cloth', 'primitives': [p1_]}], 'materials': [{'name': 'skin'}, {'name': 'cloth', 'doubleSided': True}], 'skins': [{'joints': list(range(nb)), 'inverseBindMatrices': ia, 'skeleton': 0}], 'accessors': acc, 'bufferViews': views, 'buffers': [{'byteLength': len(buf)}]}
while len(buf) % 4: buf += b'\0'
gl['buffers'][0]['byteLength'] = len(buf); js = json.dumps(gl).encode(); js += b' ' * (-len(js) % 4)
open(f'{W}/matron.glb', 'wb').write(struct.pack('<4sII', b'glTF', 2, 28 + len(js) + len(buf)) + struct.pack('<I4s', len(js), b'JSON') + js + struct.pack('<I4s', len(buf), b'BIN\0') + bytes(buf))
print('bones', nb, 'verts', len(sV), len(V), 'tris', t0, t1, 'glb KB', os.path.getsize(f'{W}/matron.glb') // 1024, {n: len(parts[n]['f']) * 2 for n in pn})

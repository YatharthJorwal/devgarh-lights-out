"""Matron, step 3: visible skin -> new atlas, painted height, colour and wetness. Writes work/skin.npz and assets/tex/matron_skin_{c,n}.webp
matron_*_n: R,G = tangent-space normal, B = roughness."""
import sys, os; sys.path.insert(0, os.path.dirname(__file__))
import importlib; L = importlib.import_module('matron-lib'); globals().update({k: getattr(L, k) for k in dir(L) if not k.startswith('__')})
from PIL import Image
from scipy import ndimage as ndi
from scipy.spatial import cKDTree
OUT = os.path.join(os.path.dirname(__file__), '../assets/tex'); S = 1024
D = np.load(f'{W}/body.npz', allow_pickle=True); V, Q, QU, UV, fg = D['V'].copy(), D['quads'], D['quv'], D['UV'], D['fgrp']; G = list(D['groups']); names = list(D['names']); ni = {n: i for i, n in enumerate(names)}; Wm = D['Wm']
H = {n: D['H'][i] for i, n in enumerate(names)}; TL = {n: D['T'][i] for i, n in enumerate(names)}
C = dict(np.load(f'{W}/cloth.npz')); parts = [k[:-2] for k in C if k.endswith('_v')]
cl = {n: (C[n + '_v'], [list(dict.fromkeys(map(int, q))) for q in C[n + '_f']]) for n in parts}

# close the eyelids: the sockets show when the gauze slips
MH = os.environ.get('MH', '/tmp/raw/creature/mh/makehuman/data')

sel = np.isin(fg, [G.index(n) for n in ('body', 'helper-upper-teeth', 'helper-lower-teeth', 'helper-tongue')])
q, qu, grp = Q[sel], QU[sel], fg[sel]
ws = lambda *k: Wm[:, [ni[x] for x in k]].sum(1)

# relax the pinched mesh in the hollow of the cheeks
F_all = [list(dict.fromkeys(f)) for f in q]
hd = ws('head', 'jaw'); ck = np.exp(-(((np.abs(V[:, 0]) - .047) / .016) ** 2 + ((V[:, 1] - 1.852) / .026) ** 2 + ((V[:, 2] + .165) / .035) ** 2)) * (hd > .5)
V = smooth(V, F_all, 22, .5, np.clip(ck * 1.6, 0, 1))

nv = vnormals(V, F_all)
x, y, z = V.T; a = np.abs(x)
# ---- big forms on the mesh itself
clav_y = lambda a: 1.626 + .33 * a - .7 * np.maximum(0, a - .075) ** 1
def clav(x, y, z, nz):
    a = np.abs(x); d = y - clav_y(a); m = ss(.012, .024, a) * (1 - ss(.10, .135, a)) * ss(.1, .5, -nz)
    ridge = np.exp(-(d / .0085) ** 2) * .0105; up = -np.exp(-((d - .026) / .013) ** 2) * .013; dn = -np.exp(-((d + .024) / .014) ** 2) * .004
    notch = -np.exp(-((x / .014) ** 2 + ((y - 1.634) / .013) ** 2)) * .009 * ss(.1, .5, -nz)
    return (ridge + up + dn) * m + notch
def cords(x, y, z, nz):                                                    # neck: the two long tendons, windpipe
    a = np.abs(x); t = np.clip((y - 1.64) / .15, 0, 1); cx = .016 + .040 * t; m = ss(1.632, 1.66, y) * (1 - ss(1.775, 1.80, y)) * ss(.0, .35, -nz + .2)
    return (np.exp(-((a - cx) / .0065) ** 2) * .0062 - np.exp(-((a - cx + .015) / .009) ** 2) * .0045 + np.exp(-(x / .008) ** 2) * .003 * ss(1.67, 1.70, y)) * m
def ribs(x, y, z, nz):
    a = np.abs(x); m = ss(.015, .035, a) * (1 - ss(.09, .12, a)) * ss(1.44, 1.47, y) * (1 - ss(1.58, 1.605, y)) * ss(.1, .5, -nz); return np.sin((y + .10 * a) * 2 * np.pi / .032) * .0028 * m - np.exp(-(x / .012) ** 2) * .004 * ss(1.44, 1.47, y) * (1 - ss(1.60, 1.62, y))
big = lambda p, n: (clav(*p.T, n[:, 2]) + cords(*p.T, n[:, 2]) + ribs(*p.T, n[:, 2]))
body_only = (ws('neck1', 'neck2', 'chest', 'clavL', 'clavR', 'head', 'armL', 'armR', 'spine2') > .5)
V += nv * (big(V, nv) * .6 * body_only)[:, None]
# sunken temples and sockets
sock = np.exp(-(((a - .028) / .016) ** 2 + ((y - 1.918) / .012) ** 2)) * (z < -.15) * (hd > .5); V[:, 2] += sock * .006
nv = vnormals(V, F_all)

# ---- which faces can be seen past the clothes
T = {n: bvh(*cl[n]) for n in cl}
def boundary(v, f):
    from collections import Counter
    c = Counter(); [c.update([(min(a, b), max(a, b))]) for g in f for a, b in zip(g, g[1:] + g[:1])]
    k = np.unique(np.array([e for e, m in c.items() if m == 1])); return v[k]
bt = {n: cKDTree(boundary(*cl[n])) for n in cl}
fc = V[q].mean(1); fn = nv[q].mean(1); fn /= np.maximum(np.linalg.norm(fn, axis=1, keepdims=True), 1e-9)
vis = np.ones(len(q), bool); hidden_deep = {'bodice': .030, 'skirt': .10, 'veil': .045, 'apron': 9, 'bib': 9}
handy = Wm[q].mean(1)[:, [ni[k] for k in names if k.startswith('hand') or (k[0] == 'f' and k[1].isdigit())]].sum(1) > .25          # palms face the skirt but must never be culled
for i in range(len(q)):
    if handy[i]: continue
    for n in ('bodice', 'skirt', 'veil'):
        if n not in T: continue
        h = T[n].ray_cast(Vector(fc[i]), Vector(fn[i]), .09 if n != 'skirt' else .6)
        if h[0] is not None and bt[n].query(fc[i])[0] > hidden_deep[n]: vis[i] = False; break
isbody = grp == G.index('body'); nk = neckline(fc, H['neck1'][2] + .008); vis |= isbody & (nk > -.045)
tor = Wm[q].mean(1)[:, [ni[k] for k in ('hips', 'spine1', 'spine2', 'thighL', 'thighR')]].sum(1) > .5
vis &= ~(isbody & tor & (nk < -.045)); vis &= ~(isbody & (fc[:, 1] < 1.45) & (fc[:, 1] > .42) & (Wm[q].mean(1)[:, [ni[k] for k in ('chest', 'shinL', 'shinR')]].sum(1) > .5))
vis |= isbody & (Wm[q].mean(1)[:, [ni[k] for k in ('shinL', 'shinR', 'footL', 'footR')]].sum(1) > .35) & (fc[:, 1] < .66)          # a run shows her legs to the knee
print('visible faces', vis.sum(), 'of', len(q))

# ---- islands of the old layout -> patches of the new one
par = np.arange(len(UV))
def find(k):
    while par[k] != k: par[k] = par[par[k]]; k = par[k]
    return k
for f in qu:
    for k in f[1:]: par[find(k)] = find(f[0])
root = np.array([find(f[0]) for f in qu]); uc = UV[qu].mean(1)
def isl(u, v): i = np.argmin(((uc - (u, v)) ** 2).sum(1)); return root == root[i]
P7 = isl(.38, .6); left = uc[:, 0] < .37
patches = [  # mask, (x, y, w, h) in pixels of the 1024 atlas, rotate
 ('head', isl(.90, .5) & vis, (4, 4, 470, 1016)), ('handR', isl(.45, .1) & vis, (482, 4, 268, 262)), ('handL', isl(.66, .1) & vis, (754, 4, 266, 262)),
 ('chest', P7 & vis & (fc[:, 1] > 1.40) & (np.abs(fc[:, 0]) < .30), (482, 272, 538, 300)),
 ('foreA', P7 & vis & left & (fc[:, 1] < 1.40) & (fc[:, 1] > .7), (482, 578, 170, 150)), ('foreB', P7 & vis & ~left & (fc[:, 1] < 1.40) & (fc[:, 1] > .7), (658, 578, 170, 150)),
 ('shinA', P7 & vis & left & (fc[:, 1] < .75), (482, 734, 130, 90)), ('shinB', P7 & vis & ~left & (fc[:, 1] < .75), (618, 734, 130, 90)),
 ('footA', isl(.1, .08) & vis, (482, 830, 190, 190)), ('footB', isl(.28, .08) & vis, (678, 830, 190, 190)),
 ('mouth', isl(.84, .07), (834, 578, 186, 140)), ('eyeA', isl(.045, .59), (754, 734, 70, 90)), ('eyeB', isl(.12, .59), (828, 734, 70, 90)),
 ('teethU', grp == G.index('helper-upper-teeth'), (874, 830, 146, 58)), ('teethL', grp == G.index('helper-lower-teeth'), (874, 894, 146, 58)), ('tongue', grp == G.index('helper-tongue'), (902, 734, 60, 90))]
nF, nUV, vsrc, reg, luts = [], [], [], [], {}
for k, (nm, m, (X, Y, Wd, Ht)) in enumerate(patches):
    if not m.any(): print('empty patch', nm); continue
    p = UV[qu[m]]; lo, hi = p.reshape(-1, 2).min(0), p.reshape(-1, 2).max(0); s = min((Wd - 6) / (hi[0] - lo[0]), (Ht - 6) / (hi[1] - lo[1])); print(nm, m.sum(), 'px/unit', round(s))
    for fv, fu in zip(q[m], qu[m]):
        out = []
        for vi, ui in dict.fromkeys(zip(fv.tolist(), fu.tolist())):
            key = (vi, ui, k)
            if key not in luts: luts[key] = len(vsrc); vsrc.append(vi); reg.append(k); u = (UV[ui] - lo) * s; nUV.append(((X + 3 + u[0]) / S, (Y + 3 + (hi[1] - lo[1]) * s - u[1]) / S))
            out.append(luts[key])
        nF.append(out)
vsrc = np.array(vsrc); nUV = np.array(nUV); reg = np.array(reg); print('skin verts', len(vsrc), 'faces', len(nF))
sV, sN, sW = V[vsrc], nv[vsrc], Wm[vsrc]

# ---- rasterise position and normal into the atlas
A = raster(sV, sN, nUV, nF, reg, S); pos, nor, rid, mask, near, su, sv = (A[k] for k in ('pos', 'nor', 'rid', 'mask', 'near', 'su', 'sv'))
R = {nm: rid == k for k, (nm, _, _) in enumerate(patches)}; inr = lambda *k: np.any([R[i] for i in k], 0)
P = pos.reshape(-1, 3); N = nor.reshape(-1, 3); sh = (S, S); X, Y, Z = pos[..., 0], pos[..., 1], pos[..., 2]; AX = np.abs(X)
nz3 = lambda s, seed=0, o=4: noise3(P, s, seed, o).reshape(sh)
gauss = lambda d, w: np.exp(-(d / w) ** 2)
face = R['head'] & (Z < -.10) & (Y > 1.78); headr = R['head']; hands = inr('handL', 'handR'); arms = inr('foreA', 'foreB'); feet = inr('footA', 'footB', 'shinA', 'shinB'); chest = R['chest']; teeth = inr('teethU', 'teethL'); wet = inr('mouth', 'tongue')
n1, n2, n3, n4 = nz3(9, 1), nz3(28, 2), nz3(85, 3), nz3(260, 4, 3); fine = nz3(900, 5, 2)

h = np.zeros(sh)
h += big(P, N).reshape(sh) * .75 * (headr | chest)
# mouth: distance from the lip line (the seam between face and mouth cavity), creases running into it
mk, hk = list(R).index('mouth'), list(R).index('head'); sv_, sr_ = vsrc, reg; seam = np.intersect1d(sv_[sr_ == mk], sv_[sr_ == hk]); ring_ = V[seam]; MC = ring_.mean(0); an_ = np.arctan2(ring_[:, 1] - MC[1], ring_[:, 0] - MC[0]); ring_ = ring_[np.argsort(an_)]; ring_ = np.concatenate([ring_ * (1 - t) + np.roll(ring_, -1, 0) * t for t in np.linspace(0, .95, 12)]); print('lips', len(seam), MC.round(4), ring_.min(0).round(4), ring_.max(0).round(4))
lipd = cKDTree(ring_).query(P)[0].reshape(sh); lipd = np.where(face, lipd, 9.); CX = np.abs(ring_[:, 0]).max(); MY = MC[1]; dy = Y - MY; ang = np.arctan2(dy, AX / 1.6); lower = dy < 0
h -= (1 - np.abs(np.sin(ang * 15 + n3 * 1.7 + np.sign(X) * .4))) ** 4 * .0013 * gauss(lipd - .0125, .0085)
def fold(pts, w, d, ridge=.5):                                             # a groove along a polyline in front view, both sides
    pts = np.array(pts); best = np.full(sh, 9.); sgn = np.zeros(sh); wx = AX + n2 * .0022; wy = Y + n1 * .002
    for (x0, y0), (x1, y1) in zip(pts[:-1], pts[1:]):
        ex, ey = x1 - x0, y1 - y0; t = np.clip(((wx - x0) * ex + (wy - y0) * ey) / (ex * ex + ey * ey), 0, 1); cx, cy = wx - x0 - t * ex, wy - y0 - t * ey; dd = np.hypot(cx, cy); k = dd < best; best[k] = dd[k]; sgn[k] = np.sign(cx * ey - cy * ex)[k]
    return (-np.exp(-(best / w) ** 2) * d + ridge * d * np.exp(-((best - w * 1.9) / (w * 1.2)) ** 2)) * face * (Z < -.14)
h += fold([(.0135, 1.868), (.024, 1.858), (.033, 1.842), (.036, 1.826)], .0021, .0019) + fold([(.0275, 1.842), (.030, 1.828), (.027, 1.812)], .0017, .0014) + fold([(.040, 1.868), (.045, 1.850), (.044, 1.830), (.037, 1.812)], .0016, .0010) + fold([(.050, 1.872), (.055, 1.850), (.052, 1.826)], .0014, .0008)
h += fold([(0, 1.8265), (.012, 1.8255), (.020, 1.821)], .002, .0012)
# cheeks: fine lines that hang from the cheekbone; forehead: worry lines
arc = np.hypot(AX - .010, Y - 1.905); h += (np.abs(np.sin(arc * 2 * np.pi / .0074 + n2 * 2.6)) - .6) * .00042 * face * gauss(Y - 1.848, .034) * ss(.028, .042, AX)
h -= (1 - np.abs(np.sin((Y + .0035 * np.cos(X * 60) + n2 * .0022) * np.pi / .0098 + n1 * 1.6))) ** 6 * .0009 * face * ss(1.934, 1.945, Y) * (1 - ss(1.972, 1.990, Y)) * (Z < -.13) * ss(-.35, .25, n2 + .2)
h -= gauss(AX - .007 - .02 * (Y - 1.93), .0014) * .0016 * face * ss(1.918, 1.926, Y) * (1 - ss(1.945, 1.955, Y))
# neck: rings and crepe
neck = headr & (Y < 1.79) | chest & (Y > 1.62); h -= (1 - np.abs(np.sin((Y + .004 * np.cos(X * 45) + n1 * .006) * np.pi / .017))) ** 7 * .0012 * neck
crepe = np.abs(nz3(170, 8, 2)); h -= (1 - np.clip(crepe * 3.2, 0, 1)) * .00042 * (headr | chest) + (1 - np.clip(np.abs(nz3(240, 9, 2)) * 3, 0, 1)) * .00030 * (hands | arms | feet)
# hands: tendons, knuckles, joint creases, veins
vein = np.zeros(sh); nail = np.zeros(sh); tip = np.zeros(sh); knuck = np.zeros(sh)
for s, rg in (('L', 'handL'), ('R', 'handR')):
    k = -1 if s == 'L' else 1; m = R[rg] | inr('foreA', 'foreB') & (np.sign(X) == k); out = np.array([k * 1., 0, 0]); back = (nor @ out)      # back of the hand faces outwards
    wr = H['hand' + s]
    for f in range(1, 6):
        a0, a1, a2, a3 = H[f'f{f}1{s}'], H[f'f{f}2{s}'], H[f'f{f}3{s}'], TL[f'f{f}3{s}']
        def seg(p0, p1):
            e = p1 - p0; t = np.clip(((pos - p0) @ e) / (e @ e), 0, 1); return np.linalg.norm(pos - p0 - t[..., None] * e, axis=2), t
        if f > 1:
            d, t = seg(wr + (a0 - wr) * .12, a0); e = (a0 - wr); side = np.linalg.norm(np.cross(pos - wr, e / np.linalg.norm(e)) * [0 if k else 1, 1, 1], axis=2) if 0 else np.abs((pos - wr)[..., 2] - np.clip(((pos - wr) @ e) / (e @ e), 0, 1) * e[2])
            h += np.exp(-(side / .0032) ** 2) * .0023 * m * ss(.15, .45, back) * ss(.1, .3, t) * (1 - ss(.9, 1., t)) * (d < .03)
        for j, (jp, w) in enumerate(((a0, .009), (a1, .0072), (a2, .006))):
            d = np.linalg.norm(pos - jp, axis=2); g = gauss(d, w * 1.5) * m; knuck = np.maximum(knuck, g * ss(-.1, .5, back)); h += gauss(d, w * 1.35) * .0016 * m * ss(.0, .5, back) * (f > 1)
            ax = (a3 - a0) / np.linalg.norm(a3 - a0); s_ = (pos - jp) @ ax; h -= (1 - np.abs(np.sin(s_ * np.pi / .0028 + n3))) ** 4 * .0008 * gauss(d, w * 1.6) * m
        d, t = seg(a2, a3); L3 = np.linalg.norm(a3 - a2); tt = ((pos - a2) @ (a3 - a2)) / L3 ** 2; fm = m & (d < .014) & (tt > -.2); tip = np.maximum(tip, ss(-.6, 1.05, ((pos - a1) @ (a3 - a1)) / ((a3 - a1) @ (a3 - a1))) * (np.linalg.norm(pos - a1 - np.clip(((pos - a1) @ (a3 - a1)) / ((a3 - a1) @ (a3 - a1)), 0, 1.1)[..., None] * (a3 - a1), axis=2) < .017) * m)
        up = np.cross(a3 - a2, np.cross(out if f > 1 else np.array([0, 0, -1.]), a3 - a2)); up /= np.linalg.norm(up); nail = np.maximum(nail, fm * ss(.45, .62, tt) * ss(.55, .72, nor @ up))
warp = pos + np.stack([nz3(22, 20, 2), nz3(22, 21, 2), nz3(22, 22, 2)], -1) * .012
vn = 1 - np.abs(noise3(warp.reshape(-1, 3), 26, 30, 2).reshape(sh)); vline = ss(.955, .992, vn)
vein = vline * (hands * .9 + arms * .9 + feet * .7) + ss(.965, .995, vn) * (neck * .6 + face * .35 * ss(.045, .06, AX) + headr * .4 * (Y > 1.93) + chest * .55); vein *= ss(-.35, .25, n2 + .25); vein *= 1 - np.clip(nail * 2 + tip * .6, 0, 1); h += ndi.gaussian_filter(vein, 1.2) * .0011 * (hands | arms | feet) + ndi.gaussian_filter(vein, 1.2) * .0004 * (headr | chest)
h += n3 * .00035 + n4 * .00016 + fine * .00006; h = np.where(nail > .5, np.where(True, .0012 + .0002 * n3, h), h); lip = ss(.0088, .0050, lipd + .0010 * n3) * (AX < CX + .004); split = lip * (1 - np.abs(np.sin(X * np.pi / .0031 + n3 * 2.2 + n2 * 2))) ** 5; deep = lip * np.maximum(gauss(X - .0065 - .1 * dy, .0010) * lower, np.maximum(gauss(X + .0125 + .05 * dy, .0009) * lower, gauss(X + .003, .0010) * ~lower)); h -= split * .0010 + deep * .0022; h += lip * n4 * .0004
tornc = gauss(dy - .10 * (AX - CX), .0013) * ss(CX - .002, CX + .002, AX) * (1 - ss(CX + .007, CX + .013, AX)) * face; h -= tornc * .0016                          # the corners have cracked open
h = np.where(teeth | wet, n3 * .0002, h)

# ---- normal
nx, ny = height_normal(h, su, sv)

# ---- colour (linear-ish painting in sRGB space)
col = np.ones((S, S, 3)) * c3(150, 139, 121)
col = mix(col, c3(112, 106, 100), ss(-.25, .55, n1) * .75)                 # grey blotches
col = mix(col, c3(128, 128, 104), ss(.0, .6, nz3(14, 11)) * .55)          # bile
col = mix(col, c3(104, 78, 82), ss(.12, .6, nz3(20, 12)) * .50)           # settled blood
col = mix(col, c3(176, 166, 146), ss(.15, .6, -nz3(40, 13)) * .45)
col = mix(col, c3(96, 72, 60), knuck * .55)
col = mix(col, c3(66, 74, 78), vein * .62)
spots = ss(.42, .62, nz3(130, 14, 2)) * ss(-.1, .4, n1 + .1); col = mix(col, c3(84, 62, 46), spots * .5 * (hands | face | arms | chest | headr))
cav = np.clip((ndi.gaussian_filter(h, 5) - h) / .0011, 0, 1); col = mix(col, c3(52, 38, 31), cav * .78)
soc = face * np.exp(-(((AX - .028) / .021) ** 2 + ((Y - 1.915) / .017) ** 2)); col = mix(col, c3(44, 26, 26), soc * 1.05)
hol = face * np.exp(-(((AX - .047) / .012) ** 2 + ((Y - 1.848) / .022) ** 2)); col = mix(col, c3(76, 66, 62), hol * .75)
col = mix(col, c3(120, 84, 76), face * gauss(np.hypot(X, Y - 1.866), .012) * .4)
col = mix(col, c3(112, 82, 74), lip * .80); col = mix(col, c3(150, 128, 110), lip * ss(.1, .5, nz3(330, 41, 2)) * .55); col = mix(col, c3(58, 30, 28), split * .85); col = mix(col, c3(44, 12, 10), np.clip(deep * 1.6, 0, 1)); col = mix(col, c3(40, 22, 20), ss(.0028, .0004, lipd) * .85); col = mix(col, c3(52, 22, 18), tornc * .95)
peri = gauss(lipd - .008, .009); col = mix(col, c3(80, 62, 56), peri * .55)
dirt = ss(.05, .5, nz3(11, 15) + .35 * n3); col = mix(col, c3(62, 52, 40), dirt * (.30 + .45 * feet + .22 * hands) * ss(-.2, .5, n2 + .2))
col = mix(col, c3(40, 33, 28), tip ** 2 * .85); col = mix(col, c3(140, 122, 84), nail * .9); col = mix(col, c3(36, 27, 20), (nail > .1) * np.clip(1 - nail, 0, 1) * 1.2); col = mix(col, c3(58, 44, 28), nail * ss(-.1, .4, n3) * .6)
# old brown weeping from under the gauze, and from the corners of the mouth
weep = np.zeros(sh)
for i, (x0, w, y1, st) in enumerate(((-.030, .0042, 1.800, 1.), (-.021, .0022, 1.838, .8), (.026, .0036, 1.812, .95), (.034, .0020, 1.845, .8), (-.038, .0018, 1.86, .7))):
    cx = x0 * (1 + .18 * ss(1.89, 1.82, Y)) + .0022 * np.sin(Y * 260 + i * 2) + n1 * .003; weep = np.maximum(weep, gauss(X - cx, w * (.7 + .5 * n3 + .3 * ss(1.9, 1.82, Y))) * ss(y1 - .004, y1 + .02, Y) * st)
weep *= face * (Y < 1.93); col = mix(col, c3(50, 29, 18), weep * (.72 + .3 * n3)); drool = np.maximum(gauss(X - CX + .001 - n2 * .003 - .1 * (MY - Y), .0024), .7 * gauss(X + CX + .001 + n2 * .003, .0017)) * face * (Y < MY + .001) * ss(1.795, 1.82, Y); col = mix(col, c3(44, 28, 21), drool * .7)
col = mix(col, c3(70, 55, 40), feet * (.35 + .4 * ss(.12, .0, Y)))
col *= (1 + .10 * n3 + .08 * n4)[..., None]
# mouth, teeth, lids
tm = c3(132, 112, 72); tl = np.abs(np.sin(X * np.pi / .0066)); tc = np.ones((S, S, 3)) * tm; tc = mix(tc, c3(40, 26, 16), (1 - tl) ** 1.6 * 1.0 + ss(.0, .5, n2) * .5); ty = [V[np.unique(q[grp == G.index(k)])][:, 1] for k in ('helper-upper-teeth', 'helper-lower-teeth')]; gum = np.where(R['teethU'], ss(ty[0].max() - .012, ty[0].max() - .007, Y + n3 * .002), ss(ty[1].min() + .011, ty[1].min() + .006, Y + n3 * .002)); tc = mix(tc, c3(58, 28, 27), gum); col = np.where(teeth[..., None], tc, col)
mc = np.ones((S, S, 3)) * c3(58, 24, 23) * (1 + .25 * n2 + .2 * n3)[..., None]; mc = mix(mc, c3(12, 6, 6), ss(-.205, -.17, Z)); col = np.where(R['mouth'][..., None], mc, col); col = np.where(R['tongue'][..., None], np.ones((S, S, 3)) * c3(74, 46, 46) * (1 + .3 * n3)[..., None], col)
lid = inr('eyeA', 'eyeB'); col = np.where(lid[..., None], np.ones((S, S, 3)) * c3(40, 22, 22), col)
rough = .60 + .12 * n2 - .10 * ss(.1, .5, -n1); rough -= .26 * ss(.1, .55, nz3(16, 17)) * (face | neck | chest | hands); rough -= .30 * weep + .28 * drool + .22 * lip; rough = np.where(teeth, .28, np.where(wet | lid, .24, rough)); rough += cav * .1; rough = np.clip(rough, .2, .95)
# pads and fade outside the islands
col = np.where(near[..., None], col, c3(100, 90, 80)); nx = np.where(near, nx, 0); ny = np.where(near, ny, 0)
Image.fromarray(u8(col)).save(f'{OUT}/matron_skin_c.webp', quality=82, method=6)
Image.fromarray(u8(np.stack([nx * .5 + .5, ny * .5 + .5, rough], -1))).save(f'{OUT}/matron_skin_n.webp', quality=84, method=6)
Image.fromarray(u8(np.concatenate([col, np.stack([nx * .5 + .5, ny * .5 + .5, rough], -1)], 1))).resize((1600, 800)).save(f'{W}/skin.jpg', quality=88)
np.savez(f'{W}/skin.npz', V=sV, N=sN, W=sW, UV=nUV, F=np.array([f + [f[-1]] * (4 - len(f)) for f in nF]), reg=reg, patches=np.array([p[0] for p in patches]))
print({f: os.path.getsize(f'{OUT}/{f}') // 1024 for f in ('matron_skin_c.webp', 'matron_skin_n.webp')})

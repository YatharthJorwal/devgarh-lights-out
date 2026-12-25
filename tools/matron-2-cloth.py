"""Matron, step 2: sew the uniform on the body and let Blender's cloth solver make the folds. Writes work/cloth.npz"""
import sys, os; sys.path.insert(0, os.path.dirname(__file__))
import importlib; L = importlib.import_module('matron-lib'); globals().update({k: getattr(L, k) for k in dir(L) if not k.startswith('__')})
SELF = '--noself' not in sys.argv; only = [a for a in sys.argv[1:] if a[0] != '-']                       # e.g. "skirt veil" to redo some parts
D = np.load(f'{W}/body.npz', allow_pickle=True); V, Q, Wm = D['V'], D['quads'], D['Wm']; names = list(D['names']); G = list(D['groups']); H = {n: D['H'][i] for i, n in enumerate(names)}; ni = {n: i for i, n in enumerate(names)}
bodyF = [list(dict.fromkeys(q)) for q in Q[D['fgrp'] == G.index('body')]]
used = np.unique(np.concatenate([np.array(f) for f in bodyF])); rm = -np.ones(len(V), int); rm[used] = np.arange(len(used))
BV = V[used]; BF = [[int(rm[i]) for i in f] for f in bodyF]; BW = Wm[used]; UV, QUV = D['UV'], D['quv'][D['fgrp'] == G.index('body')]
_ch = np.exp(-((BV[:, 1] - 1.47) / .07) ** 2) * (BV[:, 2] < -.08) * (BW[:, names.index('chest')] + BW[:, names.index('spine2')] > .5)
BV = smooth(BV, BF, 40, .5, np.clip(_ch * 1.5, 0, 1))                                # flat chest, so the cloth does not snag
wsum = lambda *k: BW[:, [ni[x] for x in k]].sum(1)
out = dict(np.load(f'{W}/cloth.npz', allow_pickle=True)) if os.path.exists(f'{W}/cloth.npz') else {}
def save(name, v, f, **kw):
    f = np.array([x + [x[-1]] * (4 - len(x)) for x in [list(map(int, q)) for q in f]]); out[name + '_v'] = v; out[name + '_f'] = f
    for k, a in kw.items(): out[f'{name}_{k}'] = a
    np.savez(f'{W}/cloth.npz', **out); print('saved', name, len(v), 'verts', len(f), 'faces', flush=True)
def load(name): return out[name + '_v'], [list(dict.fromkeys(map(int, q))) for q in out[name + '_f']]
want = lambda n: not only or n in only
WY = 1.295; WC = (0., -.078); WRX, WRZ = .121, .103                                    # the waistband ellipse

ARMS = [k + s for s in 'LR' for k in ('arm', 'armTw', 'fore', 'foreTw', 'hand')] + [f'f{i}{j}{s}' for s in 'LR' for i in range(1, 6) for j in range(1, 4)]
def body_collider(thick=.004, arms=True):
    bad = wsum(*ARMS) > .5; o = mesh('body', BV, BF if arms else [f for f in BF if not bad[f].any()]); collider(o, thick); return o

if want('bodice'):
    reset(); fore = {s: (H[f'fore{s}'], H[f'hand{s}']) for s in 'LR'}; along = lambda p, s: ((p - fore[s][0]) @ (fore[s][1] - fore[s][0])) / ((fore[s][1] - fore[s][0]) @ (fore[s][1] - fore[s][0]))
    # an even mesh wrapped round trunk and arms: voxels, so every thread has the same length and nothing knots
    aw = wsum(*[k + s for s in 'LR' for k in ('arm', 'armTw', 'fore', 'foreTw', 'hand')]); ch = ss(1.36, 1.44, BV[:, 1]) * (1 - ss(1.60, 1.66, BV[:, 1])) * (1 - aw)
    v = BV + vnormals(BV, BF) * (.011 + .015 * aw + .006 * ch)[:, None]; o = mesh('shell', smooth(v, BF, 3), BF); bpy.context.view_layer.objects.active = o; o.select_set(True)
    o.data.remesh_voxel_size = .0125; o.data.use_remesh_fix_poles = False; bpy.ops.object.voxel_remesh(); v = coords(o); f = polys(o); v = smooth(v, f, 4, .5); hipc = np.array([0, WY - .012, 0])
    ax = {}                                                                          # distance to the arm line, to tell sleeve from trunk
    def armd(p, s): A0, A1, A2 = H['arm' + s], *fore[s]; d = lambda a, b: np.linalg.norm(p - a - np.clip(((p - a) @ (b - a)) / ((b - a) @ (b - a)), 0, 1)[:, None] * (b - a), axis=1); return np.minimum(d(A0, A1), d(A1, A2))
    sl = {s: (armd(v, s) < .085) & (v[:, 0] * (-1 if s == 'L' else 1) > .15) for s in 'LR'}; sleeve = sl['L'] | sl['R']; nz = H['neck1'][2] + .008; r = np.hypot(v[:, 0], v[:, 2] - nz)
    keepv = (sleeve | (v[:, 1] > WY - .040)) & ~((v[:, 1] > 1.655 - .32 * np.clip(-(v[:, 2] - nz), 0, .1)) & (r < .064)) & (v[:, 1] < 1.76)
    for s in 'LR': keepv &= ~(sl[s] & (along(v, s) > .62)); keepv &= ~((armd(v, s) < .085) & (along(v, s) > .62) & (v[:, 1] < 1.2))
    f = [q for q in f if keepv[q].all()]; e = edges(f); par = np.arange(len(v))
    def find(a):
        while par[a] != a: par[a] = par[par[a]]; a = par[a]
        return a
    for a, b in e: par[find(a)] = find(b)
    root = np.array([find(i) for i in range(len(v))]); big = np.bincount(root[np.array([q[0] for q in f])]).argmax(); f = [q for q in f if root[q[0]] == big]; u = np.unique(np.concatenate([np.array(q) for q in f])); r3 = -np.ones(len(v), int); r3[u] = np.arange(len(u)); v = v[u]; f = [[int(r3[i]) for i in q] for q in f]; sl = {s: sl[s][u] for s in 'LR'}; sleeve = sl['L'] | sl['R']; nk = ((v[:, 1] > 1.60) & (np.hypot(v[:, 0], v[:, 2] - nz) < .082))
    th = np.arctan2(v[:, 0] - WC[0], -(v[:, 2] - WC[1])); low = ~sleeve & (v[:, 1] < WY + .014); v[low, 0] = WC[0] + np.sin(th[low]) * WRX * 1.03; v[low, 2] = WC[1] - np.cos(th[low]) * WRZ * 1.03
    print('bodice mesh', len(v), 'low', low.sum(), 'neck', nk.sum(), flush=True); body_collider(.004); pin = low * 1.; pin[nk] = 1
    for s in 'LR': pin[sl[s] & (along(v, s) > .57)] = 1
    # push the sleeve ends up the arm a little, so the spare length crumples at the elbow
    for s in 'LR': t = along(v, s); m = sl[s]; v[m] -= ((fore[s][1] - fore[s][0]) * .10)[None] * ss(-.2, .6, t[m])[:, None]
    v = cloth(mesh('bodice', v, f), 60, pin, mass=.2, tension=14, compress=5, shear=4, bend=.12, shrink=-.11, dist=.004, self_dist=.004, selfcol=False, gravity=1, air=1, damping=5, quality=7, colq=3, progress=20); save('bodice', v, f)

def scene_colliders(*parts, thick=.003, body=True, arms=False):
    if body: body_collider(thick, arms)
    for p in parts: v, f = load(p); collider(mesh(p, v, f), thick)

NS, MS = 168, 42
if want('skirt'):
    reset(); body_collider(.006, arms=False)
    th = np.linspace(-np.pi, np.pi, NS, endpoint=False); r = rng = np.random.default_rng(4); LEN = 1.235
    g = np.zeros((MS + 1, NS, 3)); wave = np.sin(th * 21 + .6 * np.sin(th * 3)) + .5 * np.sin(th * 13 + 1.7)
    for j in range(MS + 1):
        t = j / MS; s = t * LEN; flare = .27 * s; rip = (.0065 + .010 * t) * wave
        rx = WRX + flare * 1.02 + rip + .022 * ss(0, .1, t); rz = WRZ + flare * 1.02 + rip + .022 * ss(0, .1, t)
        g[j, :, 0] = WC[0] + np.sin(th) * rx; g[j, :, 2] = WC[1] - np.cos(th) * rz; g[j, :, 1] = WY - s * .962
    v = g.reshape(-1, 3); f = [[j * NS + i, (j + 1) * NS + i, (j + 1) * NS + (i + 1) % NS, j * NS + (i + 1) % NS] for j in range(MS) for i in range(NS)]
    o = mesh('skirt', v, f); pin = np.zeros(len(v)); pin[:NS * 2] = 1
    v = cloth(o, 170, pin, mass=.32, tension=22, compress=10, shear=4, bend=.9, dist=.006, self_dist=.004, air=1.5, damping=10, shrink=-.02)
    save('skirt', v, f, grid=np.array([MS + 1, NS]))

if want('apron'):
    reset(); scene_colliders('skirt', 'bodice', body=False)
    NA, MA = 84, 34; th = np.linspace(-1.92, 1.92, NA + 1); LEN = .93; g = np.zeros((MA + 1, NA + 1, 3)); wave = np.sin(th * 15 + .8) + .4 * np.sin(th * 9)
    sv = load('skirt')[0].reshape(MS + 1, NS, 3)
    for j in range(MA + 1):
        t = j / MA; s = t * LEN; y = WY + .004 - s
        # stand just outside the settled skirt at this height, so it falls against it
        row = sv[np.clip(int(round(s / 1.235 * MS)), 0, MS)]; ra = np.arctan2(row[:, 0] - WC[0], -(row[:, 2] - WC[1])); rr = np.hypot(row[:, 0] - WC[0], row[:, 2] - WC[1])
        env = np.array([rr[np.abs((ra - a + np.pi) % (2 * np.pi) - np.pi) < .22].max() for a in th])
        R = env + .012 + (.003 + .008 * t) * wave; R[...] = R if j else np.hypot(np.sin(th) * WRX, np.cos(th) * WRZ) + .010 + .003 * wave
        g[j, :, 0] = WC[0] + np.sin(th) * R; g[j, :, 2] = WC[1] - np.cos(th) * R; g[j, :, 1] = y
    v = g.reshape(-1, 3); K = NA + 1; f = [[j * K + i, (j + 1) * K + i, (j + 1) * K + i + 1, j * K + i + 1] for j in range(MA) for i in range(NA)]
    o = mesh('apron', v, f); pin = np.zeros(len(v)); pin[:K] = 1
    v = cloth(o, 90, pin, mass=.28, tension=20, compress=8, shear=4, bend=1.0, dist=.004, self_dist=.004, air=1.5, damping=10)
    save('apron', v, f, grid=np.array([MA + 1, NA + 1]))

if want('bib'):
    reset(); scene_colliders('bodice'); T = bvh(*load('bodice')); TB = bvh(BV, BF)
    NB, MB = 22, 26; g = np.zeros((MB + 1, NB + 1, 3))
    for j in range(MB + 1):
        for i in range(NB + 1):
            t = j / MB; x = (i / NB - .5) * (.196 + .012 * t); y = WY - .004 + t * .262
            hit = T.ray_cast(Vector((x, y, -1)), Vector((0, 0, 1)))[0] or TB.ray_cast(Vector((x, y, -1)), Vector((0, 0, 1)))[0]; g[j, i] = (x, y, (hit.z if hit else -.17) - .008)
    for _ in range(12): g[1:-1, :, 2] = np.minimum(g[1:-1, :, 2], .5 * g[1:-1, :, 2] + .25 * (g[:-2, :, 2] + g[2:, :, 2]))
    K = NB + 1; v = g.reshape(-1, 3); f = [[j * K + i, (j + 1) * K + i, (j + 1) * K + i + 1, j * K + i + 1] for j in range(MB) for i in range(NB)]
    pin = np.zeros(len(v)); pin[:K] = 1; top = MB * K; pin[top:top + 3] = 1; pin[top + NB - 2:top + NB + 1] = 1
    v = cloth(mesh('bib', v, f), 45, pin, mass=.25, tension=20, compress=8, shear=5, bend=.7, dist=.004, self_dist=.003, selfcol=False, air=1, damping=6, shrink=-.03)
    save('bib', v, f, grid=np.array([MB + 1, NB + 1]))

if want('veil'):
    reset(); scene_colliders('bodice', thick=.004)
    NV, MV = 64, 60; LN = .80; g = np.zeros((MV + 1, NV + 1, 3)); T = bvh(BV, BF); o0 = np.array([0, H['head'][1] + .040, H['head'][2] - .012]); tilt = .92; A = 2.62
    a = np.linspace(-A, A, NV + 1); dirs = np.stack([np.sin(a), np.cos(a) * math.cos(tilt), -np.cos(a) * math.sin(tilt)], 1); r = np.zeros(NV + 1)
    for i in range(NV + 1): h = T.ray_cast(Vector(o0 + dirs[i] * .4), Vector(-dirs[i]))[0]; r[i] = (np.array(h) - o0) @ dirs[i] if h else .09
    r = np.maximum(r + .009, .078)
    for _ in range(10): r[1:-1] = np.maximum(r[1:-1], .5 * (r[:-2] + r[2:]))
    p0 = o0 + dirs * r[:, None]; ZB = .055                                       # front edge: over the forehead, over the ears, to the side of the neck
    for i in range(NV + 1):
        run = ZB - p0[i, 2]; R0 = .05
        for j in range(MV + 1):
            s = j / MV * LN; t1 = min(s, run) / run; lift = .030 * np.cos(a[i] * .6) * math.sin(math.pi * min(1, t1)); q = p0[i] + np.array([0, lift, min(s, run)]); q[0] *= 1 + .10 * math.sin(math.pi * t1)
            if s > run: d = s - run; an = min(d / R0, math.pi / 2); q[2] += R0 * math.sin(an); q[1] -= R0 * (1 - math.cos(an)) + max(0, d - R0 * math.pi / 2); k = d / LN; q[0] = q[0] * (1 + 2.0 * k) + .012 * k * math.sin(a[i] * 9); q[2] += .012 * k * math.cos(a[i] * 11)
            if s < run + .08:                                                          # over the skull, never through it
                cc = np.array([0, H['head'][1] + .055, H['head'][2] + .004]); dv = q - cc; ln = np.linalg.norm(dv); dv /= ln; h = T.ray_cast(Vector(cc + dv * .4), Vector(-dv))[0]
                if h: q = cc + dv * max(ln, np.linalg.norm(np.array(h) - cc) + .010)
            g[j, i] = q
    K = NV + 1; v = g.reshape(-1, 3); f = [[j * K + i, (j + 1) * K + i, (j + 1) * K + i + 1, j * K + i + 1] for j in range(MV) for i in range(NV)]
    pin = np.zeros(len(v)); pin[:2 * K] = 1; pin[2 * K:3 * K] = .5
    v = cloth(mesh('veil', v, f), 70, pin, mass=.2, tension=18, compress=6, shear=4, bend=1.6, dist=.005, self_dist=.004, air=1, damping=5, quality=8, selfcol=SELF, progress=6)
    save('veil', v, f, grid=np.array([MV + 1, NV + 1]))

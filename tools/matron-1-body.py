"""Matron, step 1: MakeHuman CC0 base mesh + targets -> starved old woman, tall, reposed with arms almost down.
Run: /tmp/bpyenv/bin/python tools/matron-1-body.py   (needs the makehuman repo unpacked at $MH, writes work/body.npz)
"""
import json, os, re, sys
import numpy as np
MH = os.environ.get('MH', '/tmp/raw/creature/mh/makehuman/data'); W = os.environ.get('WORK', '/tmp/raw/creature/work')

V, UV, faces, fuv, fgrp, groups = [], [], [], [], [], []
for line in open(f'{MH}/3dobjs/base.obj'):
    if line.startswith('v '): V.append([float(a) for a in line.split()[1:4]])
    elif line.startswith('vt '): UV.append([float(a) for a in line.split()[1:3]])
    elif line.startswith('g '): groups.append(line.split()[1])
    elif line.startswith('f '):
        p = [q.split('/') for q in line.split()[1:]]
        faces.append([int(q[0]) - 1 for q in p]); fuv.append([int(q[1]) - 1 for q in p]); fgrp.append(len(groups) - 1)
V = np.array(V); UV = np.array(UV); fgrp = np.array(fgrp)
quads = np.array([f + [f[-1]] * (4 - len(f)) for f in faces]); quv = np.array([f + [f[-1]] * (4 - len(f)) for f in fuv])

cache = {}
def target(name):
    if name not in cache:
        idx, d = [], []
        for l in open(f'{MH}/targets/{name}.target'):
            if l[0] in '#\n': continue
            a = l.split(); idx.append(int(a[0])); d.append([float(x) for x in a[1:4]])
        cache[name] = (np.array(idx), np.array(d))
    return cache[name]
def ap(name, w):
    i, d = target(name); V[i] += d * w
def both(name, w):
    d, f = name.split('/'); ap(f'{d}/l-{f}', w); ap(f'{d}/r-{f}', w)

M = 'macrodetails'
for e, w in (('caucasian', .62), ('asian', .13), ('african', .25)): ap(f'{M}/{e}-female-old', w)
ap(f'{M}/universal-female-old-minmuscle-minweight', 1.18)                       # past the end of the slider: starved
ap(f'{M}/height/female-old-minmuscle-minweight-maxheight', 1.0)
ap(f'{M}/proportions/female-old-minmuscle-minweight-uncommonproportions', .35)
ap('breast/female-old-minmuscle-minweight-mincup-minfirmness', 1.0)
face = {
 'head/head-age-incr': 1.0, 'head/head-fat-decr': .7, 'head/head-scale-vert-incr': .25, 'head/head-scale-horiz-decr': .75, 'head/head-invertedtriangular': .7, 'head/head-triangular': .0,
 'forehead/forehead-temple-decr': .9, 'forehead/forehead-scale-vert-incr': .3,
 'chin/chin-bones-decr': .5, 'chin/chin-height-incr': .1, 'chin/chin-width-decr': 1.1, 'chin/chin-prominent-incr': .45, 'chin/chin-triangle': .6,
 'nose/nose-hump-incr': .45, 'nose/nose-width2-decr': .6, 'nose/nose-width3-decr': .35, 'nose/nose-point-down': .45, 'nose/nose-scale-vert-incr': .35, 'nose/nose-volume-decr': .4, 'nose/nose-nostrils-width-decr': .2,
 'mouth/mouth-angles-down': .55, 'mouth/mouth-upperlip-volume-decr': 1.0, 'mouth/mouth-lowerlip-volume-decr': .9, 'mouth/mouth-scale-horiz-incr': .85, 'mouth/mouth-trans-backward': .7, 'mouth/mouth-lowerlip-middle-down': .3, 'expression/units/caucasian/mouth-elevation': .30, 'expression/units/caucasian/mouth-retraction': .25, 'expression/units/caucasian/eye-left-closure': .85, 'expression/units/caucasian/eye-right-closure': .85, 'mouth/mouth-laugh-lines-in': .8, 'mouth/mouth-upperlip-height-incr': .25,
 'neck/neck-scale-vert-incr': .9, 'neck/neck-scale-horiz-decr': .75, 'neck/neck-scale-depth-decr': .45, 'neck/neck-double-decr': 1.0, 'neck/neck-trans-forward': .35,
 'torso/torso-scale-horiz-decr': .25, 'torso/torso-scale-depth-decr': .2, 'torso/torso-muscle-pectoral-decr': 1.0, 'torso/torso-muscle-dorsi-decr': 1.0,
 'hip/hip-scale-horiz-decr': .5, 'stomach/stomach-tone-decr': .2,
 'measure/measure-upperarm-circ-decr': .55, 'measure/measure-wrist-circ-decr': .55, 'measure/measure-neck-circ-decr': .4, 'measure/measure-shoulder-dist-incr': .35,
 'measure/measure-lowerarm-length-incr': .9, 'measure/measure-upperarm-length-incr': .25, 'measure/measure-calf-circ-decr': .6, 'measure/measure-ankle-circ-decr': .5, 'measure/measure-frontchest-dist-decr': .2,
 'asym/asym-jaw-1-l': .35, 'asym/asym-mouth-2-r': .4, 'asym/asym-cheek-1-r': .35, 'asym/asym-nose-2-l': .3,
}
for k, w in face.items(): ap(k, w)
for k, w in {'cheek/cheek-volume-decr': .95, 'cheek/cheek-inner-decr': .4, 'cheek/cheek-bones-incr': .55, 'eyes/eye-push1-in': .8, 'eyes/eye-push2-in': .8, 'eyes/eye-eyefold-down': .4, 'eyes/eye-bag-incr': .6,
             'armslegs/hand-fingers-length-incr': 1.15, 'armslegs/hand-fingers-diameter-decr': .75, 'armslegs/hand-scale-incr': .45, 'armslegs/lowerarm-fat-decr': .45, 'armslegs/lowerarm-muscle-decr': .4,
             'armslegs/upperarm-fat-decr': .8, 'armslegs/lowerleg-fat-decr': .7, 'armslegs/upperleg-fat-decr': .7, 'armslegs/hand-fingers-distance-incr': .25}.items(): both(k, w)

# ---- skeleton from joint helpers
S = json.load(open(f'{MH}/rigs/default.mhskel')); J = {k: V[v].mean(0) for k, v in S['joints'].items()}
bones = S['bones']; head = {b: J[x['head']] for b, x in bones.items()}; tail = {b: J[x['tail']] for b, x in bones.items()}
WT = json.load(open(f'{MH}/rigs/default_weights.mhw'))['weights']

# keep a small skeleton; everything else folds into its nearest kept parent
keep = {'root': 'hips', 'spine05': None, 'spine04': 'spine1', 'spine03': None, 'spine02': 'spine2', 'spine01': 'chest', 'neck01': 'neck1', 'neck02': None, 'neck03': 'neck2', 'head': 'head', 'jaw': 'jaw', 'tongue00': 'tongue'}
for s in 'LR':
    keep |= {f'clavicle.{s}': f'clav{s}', f'upperarm01.{s}': f'arm{s}', f'upperarm02.{s}': f'armTw{s}', f'lowerarm01.{s}': f'fore{s}', f'lowerarm02.{s}': f'foreTw{s}', f'wrist.{s}': f'hand{s}',
             f'upperleg01.{s}': f'thigh{s}', f'lowerleg01.{s}': f'shin{s}', f'foot.{s}': f'foot{s}', f'toe1-1.{s}': f'toe{s}'}
    for f in range(1, 6):
        for k in range(1, 4): keep[f'finger{f}-{k}.{s}'] = f'f{f}{k}{s}'
keep = {k: v for k, v in keep.items() if v}
lip = {'oris05': .0, 'oris06': .0, 'oris03.L': .22, 'oris03.R': .22, 'oris04.L': .04, 'oris04.R': .04}
def owner(b):
    if re.match(r'toe\d-\d\.[LR]', b): return f'toe{b[-1]}'
    while b not in keep: b = bones[b]['parent']
    return keep[b]
names = []; 
def add(b):
    if keep.get(b) and keep[b] not in names: names.append(keep[b])
order = ['root', 'spine04', 'spine02', 'spine01', 'neck01', 'neck03', 'head', 'jaw', 'tongue00'] + [b for b in bones if b in keep]
for b in order: add(b)
inv = {v: k for k, v in keep.items()}
par = {}
for n in names:
    b = bones[inv[n]]['parent']
    while b and b not in keep: b = bones[b]['parent']
    par[n] = keep[b] if b else None
topo = []
while len(topo) < len(names): topo += [n for n in names if n not in topo and (par[n] is None or par[n] in topo)]
names = topo; ni = {n: i for i, n in enumerate(names)}
Wm = np.zeros((len(V), len(names)))
for b, lst in WT.items():
    a = np.array(lst); i = a[:, 0].astype(int); w = a[:, 1].astype(float)
    if b in lip: Wm[i, ni['jaw']] += w * lip[b]; Wm[i, ni['head']] += w * (1 - lip[b])
    else: Wm[i, ni[owner(b)]] += w
for g, bn in (('helper-lower-teeth', 'jaw'), ('helper-upper-teeth', 'head'), ('helper-tongue', 'tongue'), ('helper-l-eye', 'head'), ('helper-r-eye', 'head')):
    k = np.unique(quads[fgrp == groups.index(g)]); Wm[k] = 0; Wm[k, ni[bn]] = 1
Wm /= np.maximum(Wm.sum(1, keepdims=True), 1e-9)

# ---- metres, facing -z, standing on y=0, 2.05 m tall
body = np.unique(quads[fgrp == groups.index('body')])
lo, hi = V[body, 1].min(), V[body, 1].max(); sc = 2.05 / (hi - lo)
T = lambda p: np.stack([-p[..., 0] * sc, (p[..., 1] - lo) * sc, -p[..., 2] * sc], -1)
V = T(V); H = np.array([T(head[inv[n]]) for n in names]); TL = np.array([T(tail[inv[n]]) for n in names])
zc = H[ni['hips'], 2]; V[:, 2] -= zc; H[:, 2] -= zc; TL[:, 2] -= zc

# ---- sculpt the head: what the sliders cannot do
g_ = lambda n: np.unique(quads[fgrp == groups.index(n)]); hw = Wm[:, [ni['head'], ni['jaw']]].sum(1); hd = hw > .5; bodyset = np.zeros(len(V), bool); bodyset[body] = True
E = set(); F_ = [list(dict.fromkeys(q)) for q in quads[fgrp == groups.index('body')]]
for q in F_:
    for a, b in zip(q, q[1:] + q[:1]): E.add((min(a, b), max(a, b)))
E = np.array(sorted(E)); deg = np.zeros(len(V)); np.add.at(deg, E[:, 0], 1); np.add.at(deg, E[:, 1], 1)
def relax(m, it):
    global V
    for _ in range(it): a = np.zeros_like(V); np.add.at(a, E[:, 0], V[E[:, 1]]); np.add.at(a, E[:, 1], V[E[:, 0]]); V = V + ((a / np.maximum(deg, 1)[:, None]) - V) * .5 * np.clip(m, 0, 1)[:, None]
def normals():
    n = np.zeros_like(V); Q_ = quads[fgrp == groups.index('body')]; a = V[Q_]; nn = np.cross(a[:, 2] - a[:, 0], a[:, 3] - a[:, 1]); [np.add.at(n, Q_[:, j], nn) for j in range(4)]; return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
fuvb = quv[fgrp == groups.index('body')]; uc = UV[fuvb].mean(1); par_ = np.arange(len(UV))
def fd(k):
    while par_[k] != k: par_[k] = par_[par_[k]]; k = par_[k]
    return k
for f in fuvb:
    for k in f[1:]: par_[fd(k)] = fd(f[0])
rt = np.array([fd(f[0]) for f in fuvb]); isl = lambda u, v: rt == rt[np.argmin(((uc - (u, v)) ** 2).sum(1))]; Qb = quads[fgrp == groups.index('body')]; inner = np.setdiff1d(np.unique(Qb[isl(.84, .07)]), np.unique(Qb[isl(.90, .5)]))
V[inner, 0] *= .60; V[inner, 1] = 1.845 + (V[inner, 1] - 1.845) * .8                                 # the mouth cavity must stay inside hollow cheeks
X, Y, Z = V.T; A = np.abs(X); bl = lambda x, y, z, r: np.exp(-(((A - x) / r) ** 2 + ((Y - y) / r) ** 2 + ((Z - z) / (r * 1.6)) ** 2)) * hd * bodyset; skin_ = bodyset.copy(); skin_[inner] = False
relax(bl(.047, 1.853, -.165, .024) * 1.6 * skin_, 40); N_ = normals(); X, Y, Z = V.T; A = np.abs(X)
line = lambda pts, w: np.exp(-(np.min([np.hypot(A - x0 - (t := np.clip(((A - x0) * (x1 - x0) + (Y - y0) * (y1 - y0)) / ((x1 - x0) ** 2 + (y1 - y0) ** 2), 0, 1)) * (x1 - x0), Y - y0 - t * (y1 - y0)) for (x0, y0), (x1, y1) in zip(pts[:-1], pts[1:])], axis=0) / w) ** 2) * (Z < -.13) * hd * skin_
d = -.0066 * bl(.049, 1.853, -.160, .018) + .0045 * bl(.058, 1.886, -.170, .012) - .0050 * bl(.066, 1.948, -.150, .016) - .0022 * line([(.014, 1.868), (.025, 1.859), (.034, 1.843), (.036, 1.828)], .0040) + .0016 * line([(.021, 1.868), (.032, 1.857), (.040, 1.842)], .0050)
d += -.0016 * line([(.031, 1.842), (.033, 1.828), (.029, 1.812)], .0035) + .0020 * bl(.037, 1.815, -.17, .010) - .0030 * line([(0, 1.826), (.014, 1.825)], .0035)
neckm = np.exp(-(X / .0065) ** 2) * np.clip((Y - 1.665) / .03, 0, 1) * np.clip((1.795 - Y) / .02, 0, 1) * (N_[:, 2] < -.2) * bodyset; d += .0065 * neckm                                                          # loose skin under the chin
V = V + N_ * (d * skin_)[:, None]
for g, dy, dz, sy in (('helper-upper-teeth', -.0072, -.0015, 1.30), ('helper-lower-teeth', .0010, .0030, 1.10)):
    k = g_(g); m = V[k].mean(0); V[k, 1] = m[1] + (V[k, 1] - m[1]) * sy + dy; V[k, 2] += dz; V[k, 0] *= .80; V[k, 1] += .0011 * np.sin(np.round(V[k, 0] / .0078) * 2.1 + dy * 900)                # long, uneven
print('scale', sc, 'bones', len(names))

# ---- repose: bring the arms down and relax hands, so the cloth is draped on the pose she mostly uses
def rot(axis, a):
    axis = np.asarray(axis, float); axis /= np.linalg.norm(axis); K = np.array([[0, -axis[2], axis[1]], [axis[2], 0, -axis[0]], [-axis[1], axis[0], 0]]); return np.eye(3) + np.sin(a) * K + (1 - np.cos(a)) * K @ K
R = {n: np.eye(3) for n in names}
def dirn(a, b): v = b - a; return v / np.linalg.norm(v)
for s in 'LR':
    k = -1 if s == 'L' else 1                                 # her left is -x
    d = dirn(H[ni[f'arm{s}']], H[ni[f'fore{s}']]); want = np.array([k * .235, -1, .02]); want /= np.linalg.norm(want)
    ax = np.cross(d, want); R[f'arm{s}'] = rot(ax, np.arccos(np.clip(d @ want, -1, 1)) * .9); R[f'clav{s}'] = rot(ax, np.arccos(np.clip(d @ want, -1, 1)) * .1)
    U = R[f'clav{s}'] @ R[f'arm{s}']
    td = dirn(H[ni[f'thigh{s}']], H[ni[f'foot{s}']]); tw = np.array([k * .012, -1, -.012]); tw /= np.linalg.norm(tw); R[f'thigh{s}'] = rot(np.cross(td, tw), np.arccos(np.clip(td @ tw, -1, 1)))
    R[f'foot{s}'] = R[f'thigh{s}'].T
    fd = U @ dirn(H[ni[f'fore{s}']], H[ni[f'hand{s}']]); fw = np.array([k * .1, -1, -.16]); fw /= np.linalg.norm(fw)
    R[f'fore{s}'] = U.T @ rot(np.cross(fd, fw), np.arccos(np.clip(fd @ fw, -1, 1))) @ U
G, P = {}, {}
for n in names:
    p = par[n]; i = ni[n]
    if p is None: G[n] = R[n]; P[n] = H[i]
    else: P[n] = P[p] + G[p] @ (H[i] - H[ni[p]]); G[n] = G[p] @ R[n]
V2 = np.zeros_like(V); T2 = np.zeros_like(TL)
for n in names:
    i = ni[n]; V2 += Wm[:, i:i + 1] * ((V - H[i]) @ G[n].T + P[n]); T2[i] = (TL[i] - H[i]) @ G[n].T + P[n]
H2 = np.array([P[n] for n in names])
np.savez(f'{W}/body.npz', V=V2, UV=UV, quads=quads, quv=quv, fgrp=fgrp, groups=np.array(groups), H=H2, T=T2, names=np.array(names), par=np.array([par[n] or '' for n in names]), Wm=Wm)
for n in ('hips', 'chest', 'neck1', 'head', 'jaw', 'armL', 'foreL', 'handL', 'f31L', 'f33L', 'thighL', 'shinL', 'footL'): print(n, H2[ni[n]].round(3))

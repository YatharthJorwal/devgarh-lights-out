"""Shared helpers for the matron build scripts (Blender as a Python module, bpy 5.3)."""
import bpy, bmesh, math, os
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
W = os.environ.get('WORK', '/tmp/raw/creature/work')

y2b = lambda v: np.stack([np.asarray(v)[..., 0], -np.asarray(v)[..., 2], np.asarray(v)[..., 1]], -1)   # game (y up) -> Blender (z up)
b2y = lambda v: np.stack([np.asarray(v)[..., 0], np.asarray(v)[..., 2], -np.asarray(v)[..., 1]], -1)

def reset(frames=200):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene; s.frame_start = 1; s.frame_end = frames; s.render.fps = 25
    s.render.threads_mode = 'FIXED'; s.render.threads = 2
    return s

def mesh(name, v, f, smooth=True):
    me = bpy.data.meshes.new(name); me.from_pydata(y2b(v).tolist(), [], [list(map(int, x)) for x in f]); me.update()
    if smooth: me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o); return o

def coords(o, evaluated=False):
    if evaluated: o = o.evaluated_get(bpy.context.evaluated_depsgraph_get())
    me = o.data; a = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('co', a); return b2y(a.reshape(-1, 3))
def set_coords(o, v): o.data.vertices.foreach_set('co', y2b(v).ravel()); o.data.update()
def polys(o): return [list(p.vertices) for p in o.data.polygons]

def collider(o, thick=.004, friction=12):
    o.modifiers.new('col', 'COLLISION'); c = o.collision; c.thickness_outer = thick; c.thickness_inner = .02; c.cloth_friction = friction; c.damping = .3; c.use_culling = False

def cloth(o, frames, pin=None, mass=.25, tension=18, compress=6, shear=6, bend=.4, quality=8, dist=.004, self_dist=.004, selfcol=True, shrink=0., gravity=1., air=1., damping=6, colq=3, progress=False):
    if pin is not None:
        g = o.vertex_groups.new(name='pin')
        for i, w in enumerate(pin):
            if w > 0: g.add([i], float(w), 'REPLACE')
    m = o.modifiers.new('cloth', 'CLOTH'); s = m.settings; c = m.collision_settings
    s.quality = quality; s.mass = mass; s.tension_stiffness = tension; s.compression_stiffness = compress; s.shear_stiffness = shear; s.bending_stiffness = bend
    s.tension_damping = damping; s.compression_damping = damping; s.shear_damping = damping; s.bending_damping = .5; s.air_damping = air
    s.shrink_min = shrink; s.shrink_max = shrink; s.effector_weights.gravity = gravity
    if pin is not None: s.vertex_group_mass = 'pin'; s.pin_stiffness = 5
    c.distance_min = dist; c.collision_quality = colq; c.use_self_collision = selfcol; c.self_distance_min = self_dist; c.self_friction = 5
    m.point_cache.frame_start = 1; m.point_cache.frame_end = frames
    sc = bpy.context.scene
    for f in range(1, frames + 1):
        sc.frame_set(f)
        if progress and f % progress == 0: a = coords(o, True); print('  frame', f, a.min(0).round(2), a.max(0).round(2), flush=True)
    v = coords(o, True); o.modifiers.remove(m); set_coords(o, v); return v

def subsurf(o, n=1):
    m = o.modifiers.new('s', 'SUBSURF'); m.levels = n; m.render_levels = n; m.boundary_smooth = 'PRESERVE_CORNERS'
    me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); o.modifiers.remove(m); o.data = me; return o

def bvh(v, f): return BVHTree.FromPolygons([tuple(p) for p in v], [tuple(map(int, q)) for q in f])
def vnormals(v, f):
    n = np.zeros_like(v)
    for k in (3, 4):
        q = np.array([x for x in f if len(x) == k])
        if len(q) == 0: continue
        a = v[q]; nn = np.cross(a[:, 1] - a[:, 0], a[:, 2] - a[:, 0]) if k == 3 else np.cross(a[:, 2] - a[:, 0], a[:, 3] - a[:, 1])
        for j in range(k): np.add.at(n, q[:, j], nn)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
def edges(f):
    e = set()
    for q in f:
        for a, b in zip(q, list(q[1:]) + [q[0]]): e.add((min(a, b), max(a, b)))
    return np.array(sorted(e))
def smooth(v, f, it=5, lam=.5, mask=None):
    e = edges(f); deg = np.zeros(len(v)); np.add.at(deg, e[:, 0], 1); np.add.at(deg, e[:, 1], 1)
    for _ in range(it):
        a = np.zeros_like(v); np.add.at(a, e[:, 0], v[e[:, 1]]); np.add.at(a, e[:, 1], v[e[:, 0]])
        d = (a / np.maximum(deg, 1)[:, None] - v) * lam; v = v + (d if mask is None else d * mask[:, None])
    return v
def noise3(p, scale=1., seed=0, octaves=4, gain=.5):
    """Value noise in 3D, vectorised. p (...,3) -> about -1..1"""
    p = np.asarray(p, float) * scale + seed * 17.31; out = np.zeros(p.shape[:-1]); amp = 1.; tot = 0.
    for o in range(octaves):
        i = np.floor(p).astype(np.int64); f = p - i; u = f * f * f * (f * (f * 6 - 15) + 10)
        def h(dx, dy, dz):
            n = (i[..., 0] + dx) * 374761393 + (i[..., 1] + dy) * 668265263 + (i[..., 2] + dz) * 2147483647 + (seed + o) * 1274126177
            n = (n ^ (n >> 13)) * 1274126177 & 0xffffffff; n = (n ^ (n >> 16)) & 0xffff; return n / 32767.5 - 1
        x0 = h(0,0,0)*(1-u[...,0])+h(1,0,0)*u[...,0]; x1 = h(0,1,0)*(1-u[...,0])+h(1,1,0)*u[...,0]; x2 = h(0,0,1)*(1-u[...,0])+h(1,0,1)*u[...,0]; x3 = h(0,1,1)*(1-u[...,0])+h(1,1,1)*u[...,0]
        out += amp * ((x0*(1-u[...,1])+x1*u[...,1])*(1-u[...,2])+(x2*(1-u[...,1])+x3*u[...,1])*u[...,2]); tot += amp; amp *= gain; p = p * 2.03 + 11.7
    return out / tot
ss = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((np.asarray(x, float) - a) / (b - a), 0, 1))

# ---- previews
def studio():
    s = bpy.context.scene; s.render.engine = 'CYCLES'; s.cycles.device = 'CPU'; s.cycles.samples = 20; s.cycles.use_denoising = True; s.view_settings.view_transform = 'AgX'
    w = bpy.data.worlds.new('w'); s.world = w; w.use_nodes = True; b = w.node_tree.nodes['Background']; b.inputs[0].default_value = (.5, .6, .7, 1); b.inputs[1].default_value = .05
def mat(name, c, r=.7):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Roughness'].default_value = r; return m
def aim(o, pos, look): p = Vector(y2b(pos)); o.location = p; o.rotation_euler = (Vector(y2b(look)) - p).to_track_quat('-Z', 'Y').to_euler()
def shot(path, pos, look, fov=30, light=None, energy=70, size=(480, 640), spot=.9):
    s = bpy.context.scene
    c = bpy.data.objects.get('cam') or bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); l = bpy.data.objects.get('lamp') or bpy.data.objects.new('lamp', bpy.data.lights.new('lamp', 'SPOT'))
    for o in (c, l):
        if o.name not in s.collection.objects: s.collection.objects.link(o)
    c.data.angle = math.radians(fov); aim(c, pos, look); s.camera = c; l.data.energy = energy; l.data.spot_size = spot; l.data.shadow_soft_size = .02; l.data.color = (1, .93, .82); aim(l, light or (pos[0] + .3, pos[1] - .15, pos[2]), look)
    s.render.resolution_x, s.render.resolution_y = size; s.render.filepath = path; s.render.image_settings.file_format = 'JPEG'; bpy.ops.render.render(write_still=True)

def raster(V, N, UVs, faces, reg, S):
    """Fill the atlas with 3D position, normal, region and metres-per-pixel. Returns padded arrays and the mask."""
    from scipy import ndimage as ndi
    pos = np.zeros((S, S, 3)); nor = np.zeros((S, S, 3)); rid = -np.ones((S, S), int); su = np.ones((S, S)); sv = np.ones((S, S))
    tri = [t for f in faces for t in ([f[0], f[1], f[2]], [f[0], f[2], f[3]] if len(f) > 3 else None) if t]
    for t in tri:
        p = UVs[t] * S - .5; x0, y0 = np.floor(p.min(0)).astype(int); x1, y1 = np.ceil(p.max(0)).astype(int); x0 = max(x0, 0); y0 = max(y0, 0); x1 = min(x1, S - 1); y1 = min(y1, S - 1)
        d = (p[1, 0] - p[0, 0]) * (p[2, 1] - p[0, 1]) - (p[2, 0] - p[0, 0]) * (p[1, 1] - p[0, 1])
        if abs(d) < 1e-9 or x1 < x0 or y1 < y0: continue
        gx, gy = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1)); b1 = ((gx - p[0, 0]) * (p[2, 1] - p[0, 1]) - (p[2, 0] - p[0, 0]) * (gy - p[0, 1])) / d; b2 = ((p[1, 0] - p[0, 0]) * (gy - p[0, 1]) - (gx - p[0, 0]) * (p[1, 1] - p[0, 1])) / d
        ok = (b1 >= -.02) & (b2 >= -.02) & (b1 + b2 <= 1.02)
        if not ok.any(): continue
        b0 = 1 - b1 - b2; A = np.stack([b0[ok], b1[ok], b2[ok]], 1); yy, xx = gy[ok], gx[ok]; e1, e2 = V[t[1]] - V[t[0]], V[t[2]] - V[t[0]]
        du = (e1 * (p[2, 1] - p[0, 1]) - e2 * (p[1, 1] - p[0, 1])) / d; dv = (e2 * (p[1, 0] - p[0, 0]) - e1 * (p[2, 0] - p[0, 0])) / d
        pos[yy, xx] = A @ V[t]; nor[yy, xx] = A @ N[t]; rid[yy, xx] = reg[t[0]]; su[yy, xx] = np.linalg.norm(du); sv[yy, xx] = np.linalg.norm(dv)
    mask = rid >= 0; idx = ndi.distance_transform_edt(~mask, return_distances=False, return_indices=True); g = lambda a: a[idx[0], idx[1]]
    nor = g(nor); nor /= np.maximum(np.linalg.norm(nor, axis=2, keepdims=True), 1e-9)
    return dict(pos=g(pos), nor=nor, rid=g(rid), mask=mask, near=ndi.binary_dilation(mask, iterations=6), su=np.maximum(ndi.uniform_filter(g(su), 5), 5e-5), sv=np.maximum(ndi.uniform_filter(g(sv), 5), 5e-5))
def height_normal(h, su, sv):
    from scipy import ndimage as ndi
    nx, ny = -ndi.sobel(h, 1) / 8 / su, -ndi.sobel(h, 0) / 8 / sv; l = np.sqrt(nx ** 2 + ny ** 2 + 1); return nx / l, ny / l
u8 = lambda a: (np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)
c3 = lambda r, g, b: np.array([r, g, b]) / 255.
def mix(col, c, t): t = np.clip(t, 0, 1)[..., None]; return col * (1 - t) + c * t
def neckline(p, nz):
    """>0 inside the torn-open neck of the dress."""
    x, y, z = p[..., 0], p[..., 1], p[..., 2]; r = np.hypot(x, z - nz)
    vee = np.where(z < nz - .01, .006 + .056 * ss(1.525, 1.63, y) - np.abs(x), -1); vee = np.where(y < 1.522, -1, vee); return np.maximum(np.where(y > 1.6, .066 - r, -1), vee)

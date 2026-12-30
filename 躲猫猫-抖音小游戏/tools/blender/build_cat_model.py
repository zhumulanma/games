"""Build a refined brown-tabby cat model for 躲猫猫-抖音小游戏.

Side-view proportions follow the tabby reference: arched back peaking over the
loin, deep chest with a tucked belly, thick neck flowing into the shoulders,
wedge-shaped head with short muzzle, slim tapered legs with compact paws and a
long tapering tail.

Run inside Blender (MCP execute_blender_code or `blender --python`).
Outputs:
  - assets/blender/cat_refined.blend
  - assets/blender/previews/cat_*.png
  - src/assets/catMeshData.ts  (compact geometry consumed by CatModel)
"""

import math
import os
import sys

import bpy
from mathutils import Euler, Matrix, Vector

THIS_DIR = os.path.dirname(os.path.abspath(__file__))
if THIS_DIR not in sys.path:
    sys.path.insert(0, THIS_DIR)

import importlib

import common

importlib.reload(common)
from common import (
    R_B2G,
    R_G2B,
    apply_uvs,
    blade,
    clear_collection,
    combine,
    create_object,
    ellipsoid,
    ensure_collection,
    export_parts,
    loft,
    remesh_union,
    render_to,
    setup_preview,
    smooth_all,
    tube_along_y,
)

PROJECT_DIR = os.path.abspath(os.path.join(THIS_DIR, '..', '..'))
PREVIEW_DIR = os.path.join(PROJECT_DIR, 'assets', 'blender', 'previews')
BLEND_PATH = os.path.join(PROJECT_DIR, 'assets', 'blender', 'cat_refined.blend')
EXPORT_PATH = os.path.join(PROJECT_DIR, 'src', 'assets', 'catMeshData.ts')

COLL_NAME = 'CatStudio'

# ---------------------------------------------------------------------------
# Rig definition (must match CatModel in src/game/catModel.ts)
# ---------------------------------------------------------------------------
FRONT_KNEE = 0.16
HIND_HIP = -0.6
HIND_KNEE = 1.35
HIND_HOCK = -0.85

TAIL_SEG_LEN = [0.06 - (i / 7.0) * 0.012 for i in range(8)]


def build_joint_defs():
    defs = [
        ('root', None, (0, 0, 0), (0, 0, 0)),
        ('torso', 'root', (0, 0, 0), (0, 0, 0)),
        ('head', 'torso', (0, 0.475, 0.285), (0, 0, 0)),
        ('earL', 'head', (-0.062, 0.07, -0.012), (0, -0.5, 0.18)),
        ('earR', 'head', (0.062, 0.07, -0.012), (0, 0.5, -0.18)),
        ('chin', 'head', (0, -0.052, 0.090), (0, 0, 0)),
        ('leg0', 'root', (-0.06, 0.24, 0.17), (0, 0, 0)),
        ('knee0', 'leg0', (0, -0.11, 0), (FRONT_KNEE, 0, 0)),
        ('leg1', 'root', (0.06, 0.24, 0.17), (0, 0, 0)),
        ('knee1', 'leg1', (0, -0.11, 0), (FRONT_KNEE, 0, 0)),
        ('leg2', 'root', (-0.075, 0.25, -0.20), (HIND_HIP, 0, 0)),
        ('knee2', 'leg2', (0, -0.09, 0), (HIND_KNEE, 0, 0)),
        ('hock2', 'knee2', (0, -0.09, 0), (HIND_HOCK, 0, 0)),
        ('leg3', 'root', (0.075, 0.25, -0.20), (HIND_HIP, 0, 0)),
        ('knee3', 'leg3', (0, -0.09, 0), (HIND_KNEE, 0, 0)),
        ('hock3', 'knee3', (0, -0.09, 0), (HIND_HOCK, 0, 0)),
    ]
    for i in range(8):
        if i == 0:
            defs.append(('tail0', 'torso', (0, 0.39, -0.335), (-1.15, 0, 0)))
        else:
            u = i / 7.0
            defs.append(
                (
                    f'tail{i}',
                    f'tail{i - 1}',
                    (0, TAIL_SEG_LEN[i - 1], 0),
                    (0.07 + u * 0.12, 0, 0),
                )
            )
    return defs


def joint_world_matrices(defs):
    world = {}
    for name, parent, pos, rot in defs:
        local = Matrix.Translation(Vector(pos)) @ Euler(rot, 'XYZ').to_matrix().to_4x4()
        if name == 'head':
            local = local @ Matrix.Diagonal((0.9, 0.9, 0.9, 1.0))
        world[name] = (world[parent] @ local) if parent else local
    return world


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def torso_profile(z):
    """Silhouette curves for the torso along z: (top y, bottom y, half width)."""
    top = (
        0.448
        + 0.047 * math.exp(-((z + 0.08) / 0.17) ** 2)
        - 0.010 * math.exp(-((z - 0.32) / 0.09) ** 2)
    )
    bot = (
        0.262
        - 0.042 * math.exp(-((z - 0.185) / 0.105) ** 2)
        + 0.014 * math.exp(-((z + 0.10) / 0.08) ** 2)
        - 0.006 * math.exp(-((z + 0.30) / 0.07) ** 2)
    )
    w = (
        0.090
        + 0.012 * math.exp(-((z - 0.17) / 0.085) ** 2)
        + 0.018 * math.exp(-((z + 0.23) / 0.085) ** 2)
        - 0.005 * math.exp(-((z + 0.05) / 0.08) ** 2)
    )
    return top, bot, w


def limb_uv(y_min, y_max):
    def fn(p):
        u = math.atan2(p.x, p.z) / (2.0 * math.pi) + 0.5
        v = (p.y - y_min) / max(1e-6, (y_max - y_min))
        return u, v

    return fn


# ---------------------------------------------------------------------------
# Parts
# ---------------------------------------------------------------------------

def build_torso(coll):
    rings = []
    n_rings = 32
    segs = 28
    z0, z1 = -0.36, 0.33
    for s in range(n_rings + 1):
        z = z0 + (z1 - z0) * s / n_rings
        t = (z + 0.015) / 0.345
        cap = max(0.0, 1.0 - abs(t) ** 3.0) ** (1.0 / 3.0)
        top, bot, w = torso_profile(z)
        cy = (top + bot) * 0.5
        h = (top - bot) * 0.5
        w *= max(cap, 0.02)
        h *= max(cap, 0.02)
        ring = []
        for i in range(segs):
            a = 2.0 * math.pi * i / segs
            # Slightly egg-shaped cross-section: fuller at the lower ribs.
            yy = math.sin(a)
            xx = math.cos(a) * (1.0 - 0.06 * yy)
            ring.append(Vector((w * xx, cy + h * yy, z)))
        rings.append(ring)
    pieces = [loft(rings)]
    # Chest keel + rounded rump
    pieces.append(ellipsoid((0.0, 0.300, 0.175), (0.072, 0.058, 0.080)))
    pieces.append(ellipsoid((0.0, 0.360, -0.312), (0.078, 0.070, 0.058)))
    for side in (-1, 1):
        pieces.append(ellipsoid((side * 0.054, 0.372, 0.150), (0.052, 0.070, 0.070)))
        pieces.append(ellipsoid((side * 0.066, 0.340, -0.230), (0.062, 0.086, 0.094)))
    # Neck: thick column blending the shoulders/chest into the head socket.
    neck = [
        ((0.0, 0.345, 0.195), (0.098, 0.088, 0.100)),
        ((0.0, 0.378, 0.220), (0.088, 0.080, 0.088)),
        ((0.0, 0.408, 0.240), (0.080, 0.075, 0.080)),
        ((0.0, 0.434, 0.254), (0.076, 0.072, 0.076)),
        ((0.0, 0.452, 0.262), (0.073, 0.072, 0.073)),
    ]
    for c, r in neck:
        pieces.append(ellipsoid(c, r))

    torso = remesh_union(
        coll, 'Torso', pieces, 'torso', 'torso', voxel=0.010, smooth_iters=8, smooth_factor=0.5, target_tris=3400
    )

    def uv_fn(p):
        top, bot, _ = torso_profile(p.z)
        cy = (top + bot) * 0.5
        phi = math.atan2(p.x, -(p.y - cy))
        around = (phi / (2.0 * math.pi) + 1.0) % 1.0
        u = ((p.z + 0.03) / 0.66 + 0.5) * 0.85
        v = 1.0 - around
        return u, v

    apply_uvs(torso, uv_fn, wrap=True)
    return [torso]


def build_head(coll):
    pieces = [
        # Skull
        ellipsoid((0.0, 0.020, 0.004), (0.094, 0.078, 0.086)),
        # Forehead / brow
        ellipsoid((0.0, 0.040, 0.056), (0.056, 0.034, 0.038)),
        # Nose bridge sloping down to the muzzle
        ellipsoid((0.0, 0.008, 0.076), (0.030, 0.028, 0.034)),
        # Short muzzle
        ellipsoid((0.0, -0.028, 0.092), (0.040, 0.029, 0.033)),
        # Neck socket + column (world radius matches torso neck dome)
        ellipsoid((0.0, 0.004, -0.010), (0.086, 0.070, 0.086)),
        ellipsoid((0.0, -0.024, -0.025), (0.080, 0.078, 0.080)),
        ellipsoid((0.0, -0.052, -0.032), (0.070, 0.062, 0.070)),
    ]
    for side in (-1, 1):
        # Cheeks
        pieces.append(ellipsoid((side * 0.048, -0.008, 0.020), (0.036, 0.034, 0.040)))
        # Whisker pads
        pieces.append(ellipsoid((side * 0.021, -0.040, 0.092), (0.021, 0.017, 0.019)))

    head = remesh_union(
        coll, 'Head', pieces, 'head', 'head', voxel=0.006, smooth_iters=8, smooth_factor=0.5, target_tris=3200
    )

    def uv_fn(p):
        u = math.atan2(p.x, p.z - 0.01) / (2.0 * math.pi) + 0.5
        v = 0.5 + math.atan2(p.y - 0.01, math.hypot(p.x, p.z - 0.02)) / math.pi
        return u, v

    apply_uvs(head, uv_fn, wrap=True)
    objs = [head]

    # Nose (proud of the muzzle; muzzle colour is painted in makeFurTexture(true))
    nose = create_object(
        coll,
        'Nose',
        *ellipsoid((0.0, -0.025, 0.120), (0.0125, 0.0085, 0.0075), nu=12, nv=8),
        mat_name='pink',
        joint='head',
    )
    smooth_all(nose)
    apply_uvs(nose, lambda p: (0.5, 0.5))
    objs.append(nose)

    philtrum = create_object(
        coll,
        'Philtrum',
        *blade((0.0, -0.030, 0.126), (0.0, -0.044, 0.116), 0.0022, 0.002, bend=0.001, segs=3),
        mat_name='mouth',
        joint='head',
    )
    smooth_all(philtrum)
    apply_uvs(philtrum, lambda p: (0.5, 0.5))
    objs.append(philtrum)
    return objs


def build_chin(coll):
    pieces = [
        ellipsoid((0.0, 0.0, 0.0), (0.027, 0.019, 0.024)),
        ellipsoid((0.0, 0.008, -0.012), (0.022, 0.016, 0.020)),
    ]
    chin = remesh_union(coll, 'Chin', pieces, 'cream', 'chin', voxel=0.0055, smooth_iters=2, target_tris=280)
    apply_uvs(chin, lambda p: (0.5, 0.5))
    return [chin]


def build_ear(coll, side, joint):
    width, height = 0.078, 0.104
    ns, nt = 12, 8

    def idx_front(si, ti):
        return si * (nt + 1) + ti

    def idx_back(si, ti):
        return (ns + 1) * (nt + 1) + si * (nt + 1) + ti

    def ear_point(s, t, inset=1.0, zoff=0.0):
        # Broad triangular ear with a softly rounded tip.
        taper = (1.0 - s ** 1.65) ** 0.62
        hw = 0.5 * width * taper * (0.92 + 0.08 * math.sin(math.pi * s)) * inset
        hw = max(hw, 0.004 * inset if s < 0.999 else 0.0012)
        cx = 0.004 * s
        cy = height * s
        z_rim = 0.004 - 0.016 * s + 0.010 * math.sin(math.pi * s)
        x = cx + hw * t
        y = cy - 0.004 * (t * t) * s
        scoop = -0.021 * (1.0 - t * t) * (math.sin(math.pi * min(1.0, s * 1.12)) ** 0.8)
        zf = z_rim + scoop + zoff
        th = 0.013 * (1.0 - 0.55 * s) * (1.0 - 0.55 * t * t) + 0.0025
        return Vector((x, y, zf)), Vector((x, y, zf - th))

    total = 2 * (ns + 1) * (nt + 1)
    verts = [None] * total
    faces = []
    for si in range(ns + 1):
        s = si / ns
        for ti in range(nt + 1):
            t = -1.0 + 2.0 * ti / nt
            f, b = ear_point(s, t)
            verts[idx_front(si, ti)] = f
            verts[idx_back(si, ti)] = b
    for si in range(ns):
        for ti in range(nt):
            faces.append((idx_front(si, ti), idx_front(si, ti + 1), idx_front(si + 1, ti + 1), idx_front(si + 1, ti)))
            faces.append((idx_back(si, ti), idx_back(si + 1, ti), idx_back(si + 1, ti + 1), idx_back(si, ti + 1)))
    for ti in range(nt):
        faces.append((idx_front(0, ti), idx_front(0, ti + 1), idx_back(0, ti + 1), idx_back(0, ti)))
        faces.append((idx_front(ns, ti + 1), idx_front(ns, ti), idx_back(ns, ti), idx_back(ns, ti + 1)))
    for si in range(ns):
        faces.append((idx_front(si, 0), idx_back(si, 0), idx_back(si + 1, 0), idx_front(si + 1, 0)))
        faces.append((idx_front(si, nt), idx_front(si + 1, nt), idx_back(si + 1, nt), idx_back(si, nt)))

    outer = create_object(coll, f'EarOuter{joint}', verts, faces, mat_name='fur', joint=joint)
    smooth_all(outer)
    apply_uvs(outer, lambda p: (0.5, max(0.0, min(1.0, p.y / height))))

    verts_i = [None] * total
    faces_i = []
    for si in range(ns + 1):
        s = si / ns
        for ti in range(nt + 1):
            t = -1.0 + 2.0 * ti / nt
            f, b = ear_point(s, t, inset=0.60, zoff=0.0012)
            verts_i[idx_front(si, ti)] = f
            verts_i[idx_back(si, ti)] = Vector((f.x, f.y, f.z - 0.0022))
    for si in range(ns):
        for ti in range(nt):
            faces_i.append((idx_front(si, ti), idx_front(si, ti + 1), idx_front(si + 1, ti + 1), idx_front(si + 1, ti)))
            faces_i.append((idx_back(si, ti), idx_back(si + 1, ti), idx_back(si + 1, ti + 1), idx_back(si, ti + 1)))
    for ti in range(nt):
        faces_i.append((idx_front(0, ti), idx_front(0, ti + 1), idx_back(0, ti + 1), idx_back(0, ti)))
        faces_i.append((idx_front(ns, ti + 1), idx_front(ns, ti), idx_back(ns, ti), idx_back(ns, ti + 1)))
    for si in range(ns):
        faces_i.append((idx_front(si, 0), idx_back(si, 0), idx_back(si + 1, 0), idx_front(si + 1, 0)))
        faces_i.append((idx_front(si, nt), idx_front(si + 1, nt), idx_back(si + 1, nt), idx_back(si, nt)))
    inner = create_object(coll, f'EarInner{joint}', verts_i, faces_i, mat_name='earPink', joint=joint)
    smooth_all(inner)
    apply_uvs(inner, lambda p: (0.5, 0.5))

    tuft_pieces = [
        blade((0.004, 0.004, 0.002), (0.016, 0.030, 0.004), 0.0055, 0.003, bend=0.003),
        blade((-0.006, 0.006, 0.002), (-0.014, 0.026, 0.003), 0.005, 0.003, bend=0.003),
        blade((0.0, 0.009, 0.001), (0.002, 0.034, 0.003), 0.004, 0.0026, bend=0.003),
    ]
    tufts = create_object(coll, f'EarTuft{joint}', *combine(tuft_pieces), mat_name='cream', joint=joint)
    smooth_all(tufts)
    apply_uvs(tufts, lambda p: (0.5, 0.5))
    return [outer, inner, tufts]


def build_front_leg(coll, side, hip_joint, knee_joint):
    upper_pieces = [
        tube_along_y(
            0.052,
            -0.110,
            lambda t: 0.050 - 0.015 * (t ** 0.75),
            segs=16,
            cz_fn=lambda t: -0.006 * t,
            steps=10,
        ),
        ellipsoid((0.0, 0.030, 0.002), (0.050, 0.062, 0.060)),
    ]
    upper = remesh_union(
        coll, f'FrontUpper{hip_joint}', upper_pieces, 'limb', hip_joint, voxel=0.007, smooth_iters=3, target_tris=620
    )
    apply_uvs(upper, limb_uv(-0.110, 0.052), wrap=True)

    # Child segment starts at the joint with a ball slightly wider than the
    # parent's end so the seam stays hidden while the knee bends.
    lower_pieces = [
        tube_along_y(0.0, -0.100, lambda t: 0.034 - 0.006 * t, segs=14, cz_fn=lambda t: 0.002 + 0.003 * t, steps=8),
        ellipsoid((0.0, 0.0, 0.0), (0.041, 0.038, 0.041)),
        ellipsoid((0.0, -0.104, 0.020), (0.032, 0.022, 0.040)),
    ]
    for i in range(4):
        tx = (i - 1.5) * 0.0152
        tz = 0.050 - abs(i - 1.5) * 0.0055
        lower_pieces.append(ellipsoid((tx, -0.113, tz), (0.0105, 0.0115, 0.014), nu=10, nv=7))
    lower = remesh_union(
        coll, f'FrontLower{knee_joint}', lower_pieces, 'limbPaw', knee_joint, voxel=0.0055, smooth_iters=3, target_tris=700
    )
    apply_uvs(lower, limb_uv(-0.126, 0.036), wrap=True)
    return [upper, lower]


def build_hind_leg(coll, side, hip_joint, knee_joint, hock_joint):
    def thigh_radius(t):
        # Rounded muscle cap at the hip end, tapering to the knee.
        body = 0.062 - 0.022 * (t ** 0.7)
        cap = math.sin(min(1.0, t / 0.28) * math.pi * 0.5) ** 0.55
        return body * max(cap, 0.14)

    thigh_pieces = [
        tube_along_y(
            0.135,
            -0.090,
            thigh_radius,
            segs=18,
            cz_fn=lambda t: -0.016 * (1.0 - t) - 0.002 * t,
            steps=14,
        ),
        ellipsoid((0.0, 0.020, -0.004), (0.048, 0.050, 0.056)),
    ]
    thigh = remesh_union(
        coll, f'HindThigh{hip_joint}', thigh_pieces, 'limb', hip_joint, voxel=0.0075, smooth_iters=3, target_tris=720
    )
    apply_uvs(thigh, limb_uv(-0.090, 0.135), wrap=True)

    shank_pieces = [
        tube_along_y(0.0, -0.090, lambda t: 0.040 - 0.013 * t, segs=14, cz_fn=lambda t: -0.004 + 0.004 * t, steps=8),
        ellipsoid((0.0, 0.0, 0.0), (0.044, 0.042, 0.044)),
        ellipsoid((0.0, -0.028, -0.014), (0.028, 0.036, 0.026)),
    ]
    shank = remesh_union(
        coll, f'HindShank{knee_joint}', shank_pieces, 'limb', knee_joint, voxel=0.006, smooth_iters=3, target_tris=580
    )
    apply_uvs(shank, limb_uv(-0.090, 0.044), wrap=True)

    meta_pieces = [
        tube_along_y(0.0, -0.080, lambda t: 0.027 - 0.005 * t, segs=12, cz_fn=lambda t: 0.002 + 0.004 * t, steps=7),
        ellipsoid((0.0, 0.0, 0.0), (0.032, 0.030, 0.032)),
        ellipsoid((0.0, -0.084, 0.014), (0.030, 0.020, 0.038)),
    ]
    for i in range(4):
        tx = (i - 1.5) * 0.0148
        tz = 0.041 - abs(i - 1.5) * 0.005
        meta_pieces.append(ellipsoid((tx, -0.092, tz), (0.010, 0.011, 0.0135), nu=10, nv=7))
    meta = remesh_union(
        coll, f'HindMeta{hock_joint}', meta_pieces, 'limbPaw', hock_joint, voxel=0.0055, smooth_iters=3, target_tris=600
    )
    apply_uvs(meta, limb_uv(-0.104, 0.032), wrap=True)
    return [thigh, shank, meta]


def build_tail(coll):
    objs = []
    for i in range(8):
        u = i / 7.0
        length = TAIL_SEG_LEN[i]
        r0 = 0.036 - u * 0.015
        r1 = 0.036 - min(1.0, (i + 1) / 7.0) * 0.015
        pieces = [
            tube_along_y(-0.006, length + 0.006, lambda t, r0=r0, r1=r1: r0 + (r1 - r0) * t, segs=12, steps=5),
            ellipsoid((0.0, 0.0, 0.0), (r0 * 0.97, r0 * 0.97, r0 * 0.97), nu=12, nv=8),
        ]
        if i == 7:
            # Rounded tail tip
            pieces.append(ellipsoid((0.0, length + 0.004, 0.0), (r1 * 1.02, r1 * 1.05, r1 * 1.02), nu=12, nv=8))
        verts, faces = combine(pieces)
        seg = create_object(coll, f'Tail{i}', verts, faces, mat_name='tail', joint=f'tail{i}')
        smooth_all(seg)

        def uv_fn(p, length=length, i=i):
            u_ = math.atan2(p.x, p.z) / (2.0 * math.pi) + 0.5
            v_ = (i + max(0.0, min(1.0, p.y / length))) / 8.0
            return u_, v_

        apply_uvs(seg, uv_fn, wrap=True)
        objs.append(seg)
    return objs


def add_preview_eyes(coll, world):
    """Preview-only eyes (the game builds animated eyes procedurally)."""
    for side in (-1, 1):
        base = (
            Matrix.Translation(Vector((side * 0.039, 0.031, 0.077)))
            @ Euler((0, side * 0.20, side * 0.12), 'XYZ').to_matrix().to_4x4()
        )
        parts = [
            ('dark', 0.0190, 0.0),
            ('iris', 0.0158, 0.0025),
            ('dark', 0.0056, 0.0048),
        ]
        for mat_name, radius, zoff in parts:
            verts, faces = ellipsoid((0, 0, zoff), (radius * 1.06, radius * 0.86, radius * 0.42), nu=18, nv=12)
            obj = create_object(coll, 'PreviewEye', verts, faces, mat_name=mat_name, joint=None)
            smooth_all(obj)
            obj.matrix_world = R_G2B @ world['head'] @ base @ R_B2G
    for side in (-1, 1):
        base = Matrix.Translation(Vector((side * 0.039 + 0.0055, 0.036, 0.085)))
        verts, faces = ellipsoid((0, 0, 0), (0.003, 0.003, 0.0017), nu=8, nv=6)
        obj = create_object(coll, 'PreviewEyeShine', verts, faces, mat_name='whisker', joint=None)
        obj.matrix_world = R_G2B @ world['head'] @ base @ R_B2G


# ---------------------------------------------------------------------------
# Build
# ---------------------------------------------------------------------------

def main():
    # Keep the preview scene clean if the yarn studio was built in this session.
    old = bpy.data.collections.get('YarnStudio')
    if old is not None:
        clear_collection(old)
        bpy.data.collections.remove(old)

    coll = ensure_collection(COLL_NAME)
    clear_collection(coll)
    os.makedirs(PREVIEW_DIR, exist_ok=True)
    os.makedirs(os.path.dirname(BLEND_PATH), exist_ok=True)

    defs = build_joint_defs()
    world = joint_world_matrices(defs)

    objects = []
    objects += build_torso(coll)
    objects += build_head(coll)
    objects += build_chin(coll)
    objects += build_ear(coll, -1, 'earL')
    objects += build_ear(coll, 1, 'earR')
    objects += build_front_leg(coll, -1, 'leg0', 'knee0')
    objects += build_front_leg(coll, 1, 'leg1', 'knee1')
    objects += build_hind_leg(coll, -1, 'leg2', 'knee2', 'hock2')
    objects += build_hind_leg(coll, 1, 'leg3', 'knee3', 'hock3')
    objects += build_tail(coll)

    for obj in objects:
        joint = obj.get('joint')
        if joint is None:
            continue
        obj.matrix_world = R_G2B @ world[joint] @ R_B2G

    add_preview_eyes(coll, world)

    cam = setup_preview(coll, (0.0, 0.34, 0.0), (1.05, 0.62, 1.35), res=(900, 760), lens=58, name_prefix='cat')
    render_to(cam, (1.05, 0.62, 1.35), (0.0, 0.34, 0.0), os.path.join(PREVIEW_DIR, 'cat_three_quarter.png'))
    render_to(cam, (1.95, 0.46, 0.05), (0.0, 0.33, -0.02), os.path.join(PREVIEW_DIR, 'cat_side.png'), lens=70)
    render_to(cam, (0.0, 0.44, 1.95), (0.0, 0.33, 0.0), os.path.join(PREVIEW_DIR, 'cat_front.png'), lens=70)
    render_to(cam, (0.36, 0.63, 0.98), (0.0, 0.50, 0.30), os.path.join(PREVIEW_DIR, 'cat_face.png'), lens=75)

    bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH)
    print('saved', BLEND_PATH)

    export_parts(
        objects,
        EXPORT_PATH,
        'CAT_PARTS',
        'CatPartData',
        '// AUTO-GENERATED by tools/blender/build_cat_model.py — do not edit by hand.',
    )


if __name__ == '__main__':
    main()

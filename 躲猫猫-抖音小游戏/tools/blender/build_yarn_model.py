"""Build a wound plied-yarn ball (and loose thread) for 躲猫猫-抖音小游戏.

Structure follows the reference yarn ball: strands are wound in side-by-side
bands (several parallel strands per band) in two overlapping layers over a dark
core, with a few thinner strands crossing the surface, so the ball reads as a
tightly wound, slightly lumpy ball of yarn instead of sparse loops.

Run inside Blender (MCP execute_blender_code or `blender --python`).
Outputs:
  - assets/blender/yarn_ball.blend
  - assets/blender/previews/yarn_*.png
  - src/assets/yarnMeshData.ts  (unit-radius geometry; Ball scales by its radius)
"""

import importlib
import math
import os
import random
import sys

import bpy
from mathutils import Matrix, Vector

THIS_DIR = os.path.dirname(os.path.abspath(__file__))
if THIS_DIR not in sys.path:
    sys.path.insert(0, THIS_DIR)

import common

importlib.reload(common)
from common import (
    clear_collection,
    combine,
    create_object,
    ellipsoid,
    ensure_collection,
    export_parts,
    g2b,
    render_to,
    setup_preview,
    smooth_all,
)

PROJECT_DIR = os.path.abspath(os.path.join(THIS_DIR, '..', '..'))
PREVIEW_DIR = os.path.join(PROJECT_DIR, 'assets', 'blender', 'previews')
BLEND_PATH = os.path.join(PROJECT_DIR, 'assets', 'blender', 'yarn_ball.blend')
EXPORT_PATH = os.path.join(PROJECT_DIR, 'src', 'assets', 'yarnMeshData.ts')

COLL_NAME = 'YarnStudio'


def set_vertex_uvs(obj, uvs):
    mesh = obj.data
    if not mesh.uv_layers:
        mesh.uv_layers.new(name='UVMap')
    layer = mesh.uv_layers.active.data
    for poly in mesh.polygons:
        for li in poly.loop_indices:
            vi = mesh.loops[li].vertex_index
            u, v = uvs[vi]
            layer[li].uv = (min(1.0, max(0.0, u)), min(1.0, max(0.0, v)))


def fibonacci_directions(count):
    dirs = []
    golden = math.pi * (3.0 - math.sqrt(5.0))
    for i in range(count):
        y = 1.0 - (i / max(1, count - 1)) * 2.0
        y = max(-1.0, min(1.0, y))
        r = math.sqrt(max(0.0, 1.0 - y * y))
        theta = golden * i
        dirs.append(Vector((math.cos(theta) * r, y, math.sin(theta) * r)))
    return dirs


def jitter_axis(axis, rng, amount=0.3):
    """Tilt a band axis by a small random angle so band directions look organic."""
    r = rng.random() * amount
    a = rng.random() * math.pi * 2.0
    ref = Vector((1, 0, 0)) if abs(axis.x) < 0.9 else Vector((0, 1, 0))
    u = axis.cross(ref).normalized()
    v = axis.cross(u).normalized()
    return (axis * math.cos(r) + (u * math.cos(a) + v * math.sin(a)) * math.sin(r)).normalized()


def strand_loop(axis, offset, base_radius, tube_r, segs, sides, phase, u_repeat=1.0):
    """Closed yarn strand: a latitude circle around `axis` on the ball surface.

    `offset` shifts the circle along the axis so neighbouring strands of the
    same band lie side by side. UVs run along the strand (u) and around it (v).
    """
    n = axis.normalized()
    ref = Vector((0, 1, 0)) if abs(n.y) < 0.9 else Vector((1, 0, 0))
    u = n.cross(ref).normalized()
    v = n.cross(u).normalized()
    cr = math.sqrt(max(base_radius * base_radius - offset * offset, 0.03))
    center = n * offset
    verts = []
    uvs = []
    for s in range(segs):
        theta = 2.0 * math.pi * s / segs
        wob = 1.0 + 0.008 * math.sin(2.0 * theta + phase) + 0.004 * math.sin(3.0 * theta + phase * 1.7)
        p = center + (u * math.cos(theta) + v * math.sin(theta)) * (cr * wob)
        tan = (-u * math.sin(theta) + v * math.cos(theta)).normalized()
        normal = p.normalized()
        side = tan.cross(normal).normalized()
        up = side.cross(tan).normalized()
        rr = tube_r * (0.94 + 0.06 * math.sin(2.0 * theta + phase * 0.7))
        for i in range(sides):
            a = 2.0 * math.pi * i / sides
            verts.append(p + side * (math.cos(a) * rr) + up * (math.sin(a) * rr))
            uvs.append(((s / segs) * u_repeat, i / sides))
    faces = []
    for s in range(segs):
        s_next = (s + 1) % segs
        for i in range(sides):
            i_next = (i + 1) % sides
            a = s * sides + i
            b = s * sides + i_next
            c = s_next * sides + i_next
            d = s_next * sides + i
            faces.append((a, b, c, d))
    return verts, faces, uvs


def build_ball(coll):
    rng = random.Random(20261230)
    pieces = []
    uvs = []

    # Dark inner core: fills the narrow gaps between strands with shadowed depth.
    core_r = 0.805
    core_v, core_f = ellipsoid((0.0, 0.0, 0.0), (core_r, core_r, core_r), nu=24, nv=16)
    pieces.append((core_v, core_f))
    for p in core_v:
        uu = math.atan2(p.z, p.x) / (2.0 * math.pi) + 0.5
        vv = math.atan2(p.y, math.hypot(p.x, p.z)) / math.pi + 0.5
        uvs.append((uu, vv))

    # (band_count, strands_per_band, base_radius, tube_r, segs, sides, spacing_scale)
    layers = [
        (11, 3, 0.882, 0.052, 14, 6, 0.88),
        (10, 4, 0.936, 0.053, 18, 8, 0.86),
    ]
    for count, strands, base_r, tube_r, segs, sides, spacing_scale in layers:
        axes = fibonacci_directions(count)
        for axis in axes:
            n = jitter_axis(axis, rng, 0.3)
            band_r = base_r + (rng.random() - 0.5) * 0.018
            tr = tube_r * (0.94 + rng.random() * 0.12)
            spacing = tr * 2.0 * spacing_scale
            phase0 = rng.random() * math.pi * 2.0
            flip = 1.0 if rng.random() < 0.5 else -1.0
            for j in range(strands):
                off = (j - (strands - 1) / 2.0) * spacing * flip + (rng.random() - 0.5) * tr * 0.35
                v, f, uv = strand_loop(n, off, band_r, tr, segs, sides, phase0 + j * 1.3)
                pieces.append((v, f))
                uvs.extend(uv)

    # Thin strands crossing over the surface, like the pale thread in the reference.
    accents = [
        (Vector((0.25, 0.85, 0.46)), 0.978, 0.028, 24, 8),
        (Vector((-0.62, 0.35, 0.70)), 0.982, 0.025, 24, 8),
        (Vector((0.55, -0.30, 0.78)), 0.968, 0.030, 22, 8),
    ]
    for axis, band_r, tr, segs, sides in accents:
        v, f, uv = strand_loop(axis, 0.0, band_r, tr, segs, sides, rng.random() * 6.0)
        pieces.append((v, f))
        uvs.extend(uv)

    verts, faces = combine(pieces)
    ball = create_object(coll, 'YarnBall', verts, faces, mat_name='yarn', joint='ball')
    smooth_all(ball)
    set_vertex_uvs(ball, uvs)

    # Core uses a darker material (per-face split by radius keeps strands bright).
    mesh = ball.data
    mesh.materials.clear()
    mesh.materials.append(common.get_material('yarn'))
    mesh.materials.append(common.get_material('yarn_core'))
    for poly in mesh.polygons:
        center = Vector()
        for vi in poly.vertices:
            center += mesh.vertices[vi].co
        center = common.b2g(center / len(poly.vertices))
        poly.material_index = 1 if center.length < 0.812 else 0
    return [ball]


def build_thread(coll):
    """Loose yarn end curling away from the ball (unit-radius scale)."""
    pts = [
        Vector((0.62, 0.36, 0.48)),
        Vector((0.92, 0.50, 0.68)),
        Vector((1.10, 0.60, 0.64)),
        Vector((1.19, 0.52, 0.46)),
        Vector((1.15, 0.38, 0.33)),
        Vector((1.24, 0.32, 0.19)),
        Vector((1.36, 0.39, 0.12)),
    ]
    n = len(pts)
    segs = 32
    sides = 8
    verts = []
    uvs = []

    def sample(t):
        f = t * (n - 1)
        i0 = int(min(n - 2, math.floor(f)))
        ft = f - i0
        p0 = pts[max(0, i0 - 1)]
        p1 = pts[i0]
        p2 = pts[i0 + 1]
        p3 = pts[min(n - 1, i0 + 2)]
        return 0.5 * (
            (2 * p1)
            + (-p0 + p2) * ft
            + (2 * p0 - 5 * p1 + 4 * p2 - p3) * ft * ft
            + (-p0 + 3 * p1 - 3 * p2 + p3) * ft * ft * ft
        )

    for s in range(segs + 1):
        t = s / segs
        p = sample(t)
        p_next = sample(min(1.0, t + 0.01))
        tan = (p_next - p).normalized() if (p_next - p).length > 1e-6 else Vector((1, 0, 0))
        ref = Vector((0, 0, 1)) if abs(tan.z) < 0.9 else Vector((1, 0, 0))
        side = tan.cross(ref).normalized()
        up = side.cross(tan).normalized()
        r = 0.046 - 0.014 * t
        for i in range(sides):
            a = 2.0 * math.pi * i / sides
            verts.append(p + side * (math.cos(a) * r) + up * (math.sin(a) * r))
            uvs.append((t, i / sides))
    faces = []
    for s in range(segs):
        for i in range(sides):
            a = s * sides + i
            b = s * sides + (i + 1) % sides
            c = (s + 1) * sides + (i + 1) % sides
            d = (s + 1) * sides + i
            faces.append((a, b, c, d))
    c0 = len(verts)
    verts.append(sum(verts[0:sides], Vector()) / sides)
    uvs.append((0.0, 0.5))
    for i in range(sides):
        faces.append((c0, (i + 1) % sides, i))
    c1 = len(verts)
    base = segs * sides
    verts.append(sum(verts[base:base + sides], Vector()) / sides)
    uvs.append((1.0, 0.5))
    for i in range(sides):
        faces.append((c1, base + i, base + (i + 1) % sides))

    thread = create_object(coll, 'YarnThread', verts, faces, mat_name='yarn', joint='thread')
    smooth_all(thread)
    set_vertex_uvs(thread, uvs)
    return [thread]


def main():
    # Keep the preview scene clean if the cat studio was built in this session.
    old = bpy.data.collections.get('CatStudio')
    if old is not None:
        clear_collection(old)
        bpy.data.collections.remove(old)

    coll = ensure_collection(COLL_NAME)
    clear_collection(coll)
    os.makedirs(PREVIEW_DIR, exist_ok=True)
    os.makedirs(os.path.dirname(BLEND_PATH), exist_ok=True)

    ball_objs = build_ball(coll)
    thread_objs = build_thread(coll)

    # Preview: ball resting on the ground (game y = 1.0 -> Blender z = 1.0)
    center_game = Vector((0.0, 1.0, 0.0))
    for obj in ball_objs + thread_objs:
        obj.matrix_world = Matrix.Translation(g2b(center_game))

    cam = setup_preview(coll, center_game, (2.6, 2.0, 3.2), res=(820, 760), lens=52, name_prefix='yarn')
    render_to(cam, (2.6, 2.0, 3.2), center_game, os.path.join(PREVIEW_DIR, 'yarn_ball.png'))
    render_to(cam, (3.1, 1.4, 0.2), center_game, os.path.join(PREVIEW_DIR, 'yarn_side.png'), lens=58)

    bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH)
    print('saved', BLEND_PATH)

    export_parts(
        ball_objs + thread_objs,
        EXPORT_PATH,
        'YARN_PARTS',
        'YarnPartData',
        '// AUTO-GENERATED by tools/blender/build_yarn_model.py — do not edit by hand.',
    )


if __name__ == '__main__':
    main()

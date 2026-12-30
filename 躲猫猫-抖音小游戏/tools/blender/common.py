"""Shared Blender helpers for building the game's 3D models.

Coordinate conventions
----------------------
Game space: X right, Y up, Z forward (cat faces +Z).
Blender space: Z up, cat faces -Y.  Mapping: game (x, y, z) -> blender (x, -z, y).
All modelling helpers below take/return game-space coordinates; mesh data stays
local to each joint so the game can animate it with its existing rig.
"""

import base64
import json
import math
import os
import struct

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

# Change-of-basis matrices between game and Blender space.
R_G2B = Matrix(
    (
        (1.0, 0.0, 0.0, 0.0),
        (0.0, 0.0, -1.0, 0.0),
        (0.0, 1.0, 0.0, 0.0),
        (0.0, 0.0, 0.0, 1.0),
    )
)
R_B2G = R_G2B.inverted()


def g2b(p):
    return Vector((p[0], -p[2], p[1]))


def b2g(p):
    return Vector((p[0], p[2], -p[1]))


def g2b_dir(p):
    return Vector((p[0], -p[2], p[1]))


def b2g_dir(p):
    return Vector((p[0], p[2], -p[1]))


# ---------------------------------------------------------------------------
# Collections / materials
# ---------------------------------------------------------------------------

# sRGB colours (converted to linear when creating preview materials)
PREVIEW_COLORS = {
    'fur': (0.56, 0.48, 0.37, 1.0),
    'head': (0.58, 0.50, 0.39, 1.0),
    'torso': (0.57, 0.49, 0.38, 1.0),
    'limb': (0.55, 0.47, 0.36, 1.0),
    'limbPaw': (0.60, 0.52, 0.41, 1.0),
    'tail': (0.55, 0.47, 0.36, 1.0),
    'cream': (0.89, 0.84, 0.74, 1.0),
    'pink': (0.70, 0.44, 0.41, 1.0),
    'earPink': (0.84, 0.63, 0.58, 1.0),
    'dark': (0.07, 0.06, 0.06, 1.0),
    'mouth': (0.32, 0.14, 0.14, 1.0),
    'whisker': (0.95, 0.93, 0.88, 1.0),
    'yarn': (0.80, 0.20, 0.30, 1.0),
    'yarn_core': (0.55, 0.12, 0.18, 1.0),
    'ground': (0.50, 0.52, 0.55, 1.0),
    'iris': (0.74, 0.76, 0.32, 1.0),
}


def _srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _linear_rgba(color):
    return (
        _srgb_to_linear(color[0]),
        _srgb_to_linear(color[1]),
        _srgb_to_linear(color[2]),
        color[3] if len(color) > 3 else 1.0,
    )


def ensure_collection(name):
    coll = bpy.data.collections.get(name)
    if coll is None:
        coll = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(coll)
    return coll


def clear_collection(coll):
    """Remove objects in a collection (used when re-running a build script)."""
    for obj in list(coll.objects):
        mesh = obj.data if obj.type == 'MESH' else None
        bpy.data.objects.remove(obj, do_unlink=True)
        if mesh is not None and mesh.users == 0:
            bpy.data.meshes.remove(mesh)


def get_material(name):
    mat = bpy.data.materials.get(name)
    color = _linear_rgba(PREVIEW_COLORS.get(name, (0.7, 0.7, 0.7, 1.0)))
    if mat is None:
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get('Principled BSDF') if mat.use_nodes else None
    if bsdf is not None:
        bsdf.inputs['Base Color'].default_value = color
        bsdf.inputs['Roughness'].default_value = 0.85
    mat.diffuse_color = color
    return mat


# ---------------------------------------------------------------------------
# Primitive generators (game coordinates)
# ---------------------------------------------------------------------------

def ellipsoid(center, radii, nu=18, nv=12, rot=None):
    """UV ellipsoid. rot is an optional 3x3 mathutils Matrix."""
    center = Vector(center)
    verts = []
    faces = []
    for j in range(nv + 1):
        theta = math.pi * j / nv
        y = math.cos(theta)
        r = math.sin(theta)
        for i in range(nu):
            phi = 2.0 * math.pi * i / nu
            p = Vector((r * math.cos(phi) * radii[0], y * radii[1], r * math.sin(phi) * radii[2]))
            if rot is not None:
                p = rot @ p
            verts.append(p + center)
    for j in range(nv):
        for i in range(nu):
            a = j * nu + i
            b = j * nu + (i + 1) % nu
            c = (j + 1) * nu + (i + 1) % nu
            d = (j + 1) * nu + i
            faces.append((a, d, c, b))
    return verts, faces


def loft(rings, cap_start=True, cap_end=True):
    """Connect a list of same-sized rings into a tube. Rings are game-space Vectors."""
    verts = []
    faces = []
    n = len(rings[0])
    for ring in rings:
        verts.extend(ring)
    for i in range(len(rings) - 1):
        for j in range(n):
            a = i * n + j
            b = i * n + (j + 1) % n
            c = (i + 1) * n + (j + 1) % n
            d = (i + 1) * n + j
            faces.append((a, b, c, d))
    if cap_start:
        center = sum(rings[0], Vector()) / n
        ci = len(verts)
        verts.append(center)
        for j in range(n):
            faces.append((ci, (j + 1) % n, j))
    if cap_end:
        center = sum(rings[-1], Vector()) / n
        ci = len(verts)
        verts.append(center)
        base = (len(rings) - 1) * n
        for j in range(n):
            faces.append((ci, base + j, base + (j + 1) % n))
    return verts, faces


def tube_along_y(y0, y1, radius_fn, segs=12, cx_fn=None, cz_fn=None, steps=8, cap=True):
    """Lofted tube along the local Y axis; radius_fn(t) with t in [0, 1] from y0 to y1."""
    rings = []
    for s in range(steps + 1):
        t = s / steps
        y = y0 + (y1 - y0) * t
        r = radius_fn(t)
        cx = cx_fn(t) if cx_fn else 0.0
        cz = cz_fn(t) if cz_fn else 0.0
        ring = []
        for i in range(segs):
            a = 2.0 * math.pi * i / segs
            ring.append(Vector((cx + r * math.cos(a), y, cz + r * math.sin(a))))
        rings.append(ring)
    return loft(rings, cap_start=cap, cap_end=cap)


def blade(base, tip, width, thickness, bend=0.0, segs=5):
    """Curved tapered fur tuft/blade from base to tip in game coords."""
    base = Vector(base)
    tip = Vector(tip)
    axis = tip - base
    length = axis.length
    if length < 1e-6:
        return [], []
    axis.normalize()
    # Side vector roughly horizontal/perpendicular
    ref = Vector((0, 0, 1)) if abs(axis.z) < 0.85 else Vector((1, 0, 0))
    side = axis.cross(ref)
    if side.length < 1e-5:
        side = Vector((1, 0, 0))
    side.normalize()
    normal = side.cross(axis).normalized()
    rings = []
    for s in range(segs + 1):
        t = s / segs
        w = width * (1.0 - t) ** 0.85 * (0.35 + 0.65 * math.sin(min(1.0, t * 2.6) * math.pi * 0.5))
        th = thickness * (1.0 - t) ** 0.9
        center = base + axis * (length * t) + normal * (bend * math.sin(math.pi * t))
        ring = []
        for i in range(6):
            a = 2.0 * math.pi * i / 6
            ring.append(center + side * (math.cos(a) * max(w, 0.0004)) + normal * (math.sin(a) * max(th, 0.0004)))
        rings.append(ring)
    return loft(rings, cap_start=True, cap_end=True)


# ---------------------------------------------------------------------------
# Object creation / modifiers
# ---------------------------------------------------------------------------

def recalc_normals(obj):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()


def create_object(coll, name, verts_g, faces, mat_name='fur', joint=None):
    verts_b = [g2b(v) for v in verts_g]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts_b, [], faces)
    mesh.validate()
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    coll.objects.link(obj)
    if joint is not None:
        obj['joint'] = joint
    obj.data.materials.append(get_material(mat_name))
    recalc_normals(obj)
    return obj


def combine(pieces):
    """Merge multiple (verts, faces) pieces into one."""
    verts = []
    faces = []
    for pv, pf in pieces:
        off = len(verts)
        verts.extend(pv)
        faces.extend(tuple(i + off for i in f) for f in pf)
    return verts, faces


def apply_modifiers(obj):
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    eval_obj = obj.evaluated_get(dg)
    new_mesh = bpy.data.meshes.new_from_object(eval_obj)
    old = obj.data
    obj.modifiers.clear()
    obj.data = new_mesh
    if old.users == 0:
        bpy.data.meshes.remove(old)


def smooth_all(obj):
    mesh = obj.data
    if hasattr(mesh, 'shade_smooth'):
        mesh.shade_smooth()
    else:
        for poly in mesh.polygons:
            poly.use_smooth = True


def remesh_union(coll, name, pieces, mat_name, joint, voxel, smooth_iters=2, smooth_factor=0.5, target_tris=None):
    """Union overlapping shells with a voxel remesh, relax, optionally decimate."""
    verts, faces = combine(pieces)
    obj = create_object(coll, name, verts, faces, mat_name, joint)
    mod = obj.modifiers.new('VoxelRemesh', 'REMESH')
    mod.mode = 'VOXEL'
    mod.voxel_size = voxel
    mod.use_smooth_shade = True
    if smooth_iters > 0:
        sm = obj.modifiers.new('Relax', 'SMOOTH')
        sm.factor = smooth_factor
        sm.iterations = smooth_iters
    apply_modifiers(obj)
    if target_tris is not None:
        tris = sum(len(p.vertices) - 2 for p in obj.data.polygons)
        if tris > target_tris * 1.12:
            dec = obj.modifiers.new('Decimate', 'DECIMATE')
            dec.decimate_type = 'COLLAPSE'
            dec.ratio = target_tris / tris
            dec.use_collapse_triangulate = True
            apply_modifiers(obj)
    smooth_all(obj)
    return obj


def assign_region_materials(obj, classifier):
    """Assign per-face materials using classifier(center_game_vector) -> material name."""
    mesh = obj.data
    mesh.materials.clear()
    slot_names = []
    poly_names = []
    for poly in mesh.polygons:
        center = Vector()
        for vi in poly.vertices:
            center += mesh.vertices[vi].co
        center = b2g(center / len(poly.vertices))
        mat_name = classifier(center)
        poly_names.append(mat_name)
        if mat_name not in slot_names:
            slot_names.append(mat_name)
    for name in slot_names:
        mesh.materials.append(get_material(name))
    index_of = {name: i for i, name in enumerate(slot_names)}
    for poly, name in zip(mesh.polygons, poly_names):
        poly.material_index = index_of[name]


def apply_uvs(obj, uv_fn, wrap=False):
    """Assign UVs per loop.

    With wrap=True the 0/1 seam is split into a real UV seam (duplicated
    vertices) so faces that straddle the seam interpolate within one branch
    instead of stretching across the whole texture.
    """
    mesh = obj.data
    if wrap:
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bm.faces.ensure_lookup_table()

        def raw_uv(vert):
            u, v = uv_fn(b2g(vert.co))
            return min(1.0, max(0.0, u)), min(1.0, max(0.0, v))

        seam_edges = []
        for e in bm.edges:
            if len(e.link_faces) != 2:
                continue
            f0, f1 = e.link_faces
            seam = False
            for vert in e.verts:
                l0 = next(l for l in f0.loops if l.vert == vert)
                l1 = next(l for l in f1.loops if l.vert == vert)
                u0, v0 = raw_uv(l0.vert)
                u1, v1 = raw_uv(l1.vert)
                if abs(u0 - u1) > 0.5 or abs(v0 - v1) > 0.5:
                    seam = True
                    break
            if seam:
                seam_edges.append(e)
        if seam_edges:
            bmesh.ops.split_edges(bm, edges=seam_edges)
        bm.to_mesh(mesh)
        bm.free()
        mesh.update()

    if not mesh.uv_layers:
        mesh.uv_layers.new(name='UVMap')
    layer = mesh.uv_layers.active.data
    for poly in mesh.polygons:
        uvs = []
        for li in poly.loop_indices:
            vi = mesh.loops[li].vertex_index
            p = b2g(mesh.vertices[vi].co)
            u, v = uv_fn(p)
            uvs.append([min(1.0, max(0.0, u)), min(1.0, max(0.0, v)), li])
        if wrap:
            us = [x[0] for x in uvs]
            vs = [x[1] for x in uvs]
            if max(us) - min(us) > 0.5:
                for x in uvs:
                    if x[0] < 0.5:
                        x[0] += 1.0
            if max(vs) - min(vs) > 0.5:
                for x in uvs:
                    if x[1] < 0.5:
                        x[1] += 1.0
        for u, v, li in uvs:
            layer[li].uv = (min(1.0, max(0.0, u)), min(1.0, max(0.0, v)))


# ---------------------------------------------------------------------------
# Preview scene (camera / lights / render)
# ---------------------------------------------------------------------------

def setup_preview(coll, target_game, cam_game, res=(900, 720), lens=55, name_prefix='preview'):
    scene = bpy.context.scene
    # Hide the factory-startup objects so they never block the preview.
    for obj in list(scene.objects):
        if obj.name in {'Cube', 'Light', 'Camera'}:
            obj.hide_render = True
            obj.hide_set(True)
    scene.render.engine = 'BLENDER_EEVEE'
    scene.render.resolution_x = res[0]
    scene.render.resolution_y = res[1]
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = False
    scene.view_settings.view_transform = 'Standard'
    scene.view_settings.look = 'None'

    world = bpy.data.worlds.get('PreviewWorld') or bpy.data.worlds.new('PreviewWorld')
    world.use_nodes = True
    bg = world.node_tree.nodes.get('Background')
    if bg is not None:
        bg.inputs['Color'].default_value = (0.16, 0.18, 0.22, 1.0)
        bg.inputs['Strength'].default_value = 0.42
    scene.world = world

    cam_data = bpy.data.cameras.new(name_prefix + '_cam')
    cam_data.lens = lens
    cam = bpy.data.objects.new(name_prefix + '_cam', cam_data)
    coll.objects.link(cam)
    cam.location = g2b(cam_game)
    target_b = g2b(target_game)
    cam.rotation_euler = (target_b - cam.location).to_track_quat('-Z', 'Y').to_euler()
    scene.camera = cam

    def add_light(name, pos_game, energy, size):
        data = bpy.data.lights.new(name, 'AREA')
        data.energy = energy
        data.size = size
        light = bpy.data.objects.new(name, data)
        coll.objects.link(light)
        light.location = g2b(pos_game)
        light.rotation_euler = (g2b(target_game) - light.location).to_track_quat('-Z', 'Y').to_euler()
        return light

    add_light(name_prefix + '_key', (1.3, 1.5, 1.4), 34.0, 1.4)
    add_light(name_prefix + '_fill', (-1.5, 0.9, 0.9), 11.0, 1.8)
    add_light(name_prefix + '_rim', (-0.4, 1.3, -1.5), 20.0, 1.2)

    # Ground plane in game coords y = 0
    ground_v, ground_f = loft(
        [
            [Vector((-2.2, 0.0, -2.2)), Vector((2.2, 0.0, -2.2)), Vector((2.2, 0.0, 2.2)), Vector((-2.2, 0.0, 2.2))]
        ],
        cap_start=False,
        cap_end=False,
    )
    ground = create_object(coll, name_prefix + '_ground', ground_v, ground_f, 'ground')
    ground.hide_render = False
    return cam


def render_to(cam, cam_game, target_game, filepath, lens=None):
    cam.location = g2b(cam_game)
    target_b = g2b(target_game)
    cam.rotation_euler = (target_b - cam.location).to_track_quat('-Z', 'Y').to_euler()
    if lens is not None:
        cam.data.lens = lens
    scene = bpy.context.scene
    scene.render.filepath = filepath
    scene.render.image_settings.file_format = 'PNG'
    bpy.ops.render.render(write_still=True)
    print('rendered', filepath)


# ---------------------------------------------------------------------------
# Geometry export
# ---------------------------------------------------------------------------

def _to_game_dir(n):
    return Vector((n[0], n[2], -n[1]))


def _smooth_vertex_normals(mesh):
    """Area-weighted smooth normals, independent of Blender's shading flags."""
    normals = [Vector((0.0, 0.0, 0.0)) for _ in range(len(mesh.vertices))]
    for poly in mesh.polygons:
        n = poly.normal
        w = poly.area if hasattr(poly, 'area') and poly.area > 0 else 1.0
        for vi in poly.vertices:
            normals[vi] += n * w
    for i, n in enumerate(normals):
        if n.length > 1e-9:
            n.normalize()
        else:
            normals[i] = Vector((0.0, 0.0, 1.0))
    return normals


def export_parts(objects, out_path, const_name, interface_name, header_comment):
    """Export local mesh data grouped by (joint, material) as compact base64 TS."""
    groups = {}
    for obj in objects:
        if obj.type != 'MESH' or 'joint' not in obj:
            continue
        joint = obj['joint']
        mesh = obj.data
        mesh.calc_loop_triangles()
        if not mesh.uv_layers:
            mesh.uv_layers.new(name='UVMap')
        uv_data = mesh.uv_layers.active.data
        verts_normal = _smooth_vertex_normals(mesh)
        for tri in mesh.loop_triangles:
            poly = mesh.polygons[tri.polygon_index]
            mat = mesh.materials[poly.material_index].name.split('.')[0]
            key = (joint, mat)
            bucket = groups.get(key)
            if bucket is None:
                bucket = {'verts': [], 'index': [], 'lookup': {}}
                groups[key] = bucket
            for li in tri.loops:
                loop = mesh.loops[li]
                vi = loop.vertex_index
                uv = uv_data[li].uv
                ukey = (vi, round(uv[0], 4), round(uv[1], 4))
                idx = bucket['lookup'].get(ukey)
                if idx is None:
                    idx = len(bucket['verts'])
                    bucket['lookup'][ukey] = idx
                    pos = b2g(mesh.vertices[vi].co)
                    nrm = _to_game_dir(verts_normal[vi])
                    bucket['verts'].append((pos, nrm, (uv[0], uv[1])))
                bucket['index'].append(idx)

    entries = []
    total_verts = 0
    total_tris = 0
    for (joint, mat), bucket in sorted(groups.items()):
        verts = bucket['verts']
        indices = bucket['index']
        if not indices:
            continue
        if len(verts) > 65535:
            raise RuntimeError(f'part {joint}/{mat} has too many vertices: {len(verts)}')
        buf = bytearray()
        buf += struct.pack('<II', len(verts), len(indices))
        for pos, nrm, uv in verts:
            buf += struct.pack('<fff', pos.x, pos.y, pos.z)
        for pos, nrm, uv in verts:
            n = nrm.normalized() if nrm.length > 1e-6 else Vector((0, 1, 0))
            nx = max(-127, min(127, int(round(n.x * 127))))
            ny = max(-127, min(127, int(round(n.y * 127))))
            nz = max(-127, min(127, int(round(n.z * 127))))
            buf += struct.pack('<bbbB', nx, ny, nz, 0)
        for pos, nrm, uv in verts:
            u = max(0, min(65535, int(round(uv[0] * 65535))))
            v = max(0, min(65535, int(round(uv[1] * 65535))))
            buf += struct.pack('<HH', u, v)
        for idx in indices:
            buf += struct.pack('<H', idx)
        data_b64 = base64.b64encode(bytes(buf)).decode('ascii')
        entries.append(
            {
                'joint': joint,
                'material': mat,
                'vertices': len(verts),
                'triangles': len(indices) // 3,
                'data': data_b64,
            }
        )
        total_verts += len(verts)
        total_tris += len(indices) // 3

    lines = [header_comment, '', f'export interface {interface_name} {{',
             '  joint: string;', '  material: string;', '  vertices: number;', '  triangles: number;', '  data: string;', '}', '',
             f'export const {const_name}: {interface_name}[] = [']
    for e in entries:
        lines.append(
            "  { joint: '%s', material: '%s', vertices: %d, triangles: %d, data: '%s' },"
            % (e['joint'], e['material'], e['vertices'], e['triangles'], e['data'])
        )
    lines.append('];')
    lines.append('')
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, 'w', encoding='utf-8') as f:
        f.write('\n'.join(lines))
    print(f'exported {len(entries)} parts, {total_verts} verts, {total_tris} tris -> {out_path}')
    return entries

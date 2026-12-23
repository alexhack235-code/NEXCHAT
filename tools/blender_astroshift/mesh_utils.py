"""
mesh_utils.py — Original BMesh Procedural Geometry Helpers for AstroShift.
Provides clean box-UV projection, multi-material mesh assembly, beveled hull blocks,
greeble surface panels, lattice truss girders, ribbed thruster nozzles, and
high-subdivision displaced spheres/asteroids.
"""

import math
import random
import bpy
import bmesh
from mathutils import Vector, Matrix


def link_object(name, mesh_data, parent=None, location=(0, 0, 0), rotation=(0, 0, 0)):
    obj = bpy.data.objects.new(name, mesh_data)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = rotation
    if parent is not None:
        obj.parent = parent
    return obj


def create_empty(name, parent=None, location=(0, 0, 0)):
    obj = bpy.data.objects.new(name, None)
    obj.empty_display_type = 'PLAIN_AXES'
    obj.empty_display_size = 2.0
    bpy.context.collection.objects.link(obj)
    obj.location = location
    if parent is not None:
        obj.parent = parent
    return obj


def box_project_uvs(bm, scale=0.12):
    """Apply clean tri-planar / box UV projection directly inside BMesh."""
    uv_layer = bm.loops.layers.uv.verify()
    for face in bm.faces:
        n = face.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in face.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                u, v = co.x * scale, co.y * scale
            elif ax >= ay and ax >= az:
                u, v = co.y * scale, co.z * scale
            else:
                u, v = co.x * scale, co.z * scale
            loop[uv_layer].uv = (u, v)


def finalize_bmesh_to_mesh(bm, name, materials=None, uv_scale=0.12, auto_uv=True, smooth=None):
    """Convert BMesh to a clean Blender Mesh with UVs, normals, and materials."""
    ngons = [f for f in bm.faces if len(f.verts) > 4]
    if ngons:
        bmesh.ops.triangulate(bm, faces=ngons)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if auto_uv:
        box_project_uvs(bm, scale=uv_scale)
    if smooth is not None:
        for face in bm.faces:
            face.smooth = smooth

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    if materials:
        for mat in materials:
            mesh.materials.append(mat)
    mesh.update()
    return mesh


def add_box(bm, center=(0, 0, 0), size=(1, 1, 1), mat_idx=0, rot_euler=None, bevel_amt=0.0):
    """Add an optionally beveled rectangular slab to BMesh."""
    mat = Matrix.Translation(Vector(center))
    if rot_euler is not None:
        from mathutils import Euler
        mat = mat @ Euler(rot_euler, 'XYZ').to_matrix().to_4x4()
    scale_m = Matrix.Diagonal((size[0], size[1], size[2], 1.0))
    ret = bmesh.ops.create_cube(bm, size=1.0, matrix=mat @ scale_m)
    verts = ret['verts']
    vert_set = set(verts)
    faces = [f for f in bm.faces if all(v in vert_set for v in f.verts)]
    for f in faces:
        f.material_index = mat_idx

    if bevel_amt > 0.0:
        edges = [e for e in bm.edges if e.verts[0] in vert_set and e.verts[1] in vert_set]
        b_ret = bmesh.ops.bevel(
            bm,
            geom=edges,
            offset=bevel_amt,
            segments=2,
            profile=0.5,
            affect='EDGES',
            clamp_overlap=True,
        )
        for f in b_ret.get('faces', []):
            f.material_index = mat_idx
    return faces


def add_tapered_prism(bm, center=(0, 0, 0), size_front=(1, 1), size_back=(1.4, 1.4), length=2.0, mat_idx=0):
    """Add a chamfered/tapered armored fuselage segment oriented along +Y (forward)."""
    cx, cy, cz = center
    hy = length * 0.5
    fx, fz = size_front[0] * 0.5, size_front[1] * 0.5
    bx, bz = size_back[0] * 0.5, size_back[1] * 0.5

    # Front (+Y) and Back (-Y) quads
    v0 = bm.verts.new((cx - bx, cy - hy, cz - bz))
    v1 = bm.verts.new((cx + bx, cy - hy, cz - bz))
    v2 = bm.verts.new((cx + bx, cy - hy, cz + bz))
    v3 = bm.verts.new((cx - bx, cy - hy, cz + bz))

    v4 = bm.verts.new((cx - fx, cy + hy, cz - fz))
    v5 = bm.verts.new((cx + fx, cy + hy, cz - fz))
    v6 = bm.verts.new((cx + fx, cy + hy, cz + fz))
    v7 = bm.verts.new((cx - fx, cy + hy, cz + fz))

    quads = [
        (v0, v3, v2, v1),  # back
        (v4, v5, v6, v7),  # front
        (v0, v1, v5, v4),  # bottom
        (v2, v3, v7, v6),  # top
        (v0, v4, v7, v3),  # left
        (v1, v2, v6, v5),  # right
    ]
    faces = []
    for q in quads:
        f = bm.faces.new(q)
        f.material_index = mat_idx
        faces.append(f)
    return faces


def add_cylinder(bm, center=(0, 0, 0), radius1=1.0, radius2=1.0, depth=2.0, segments=16, axis='Z', mat_idx=0):
    """Add a cylinder/cone aligned to X, Y, or Z."""
    from mathutils import Euler
    mat = Matrix.Translation(Vector(center))
    if axis == 'Y':
        mat = mat @ Euler((math.pi * 0.5, 0, 0), 'XYZ').to_matrix().to_4x4()
    elif axis == 'X':
        mat = mat @ Euler((0, math.pi * 0.5, 0), 'XYZ').to_matrix().to_4x4()

    ret = bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=radius1,
        radius2=radius2,
        depth=depth,
        matrix=mat,
    )
    vert_set = set(ret['verts'])
    faces = [f for f in bm.faces if all(v in vert_set for v in f.verts)]
    for f in faces:
        f.material_index = mat_idx
    return faces


def add_strut(bm, p0, p1, radius=0.18, segments=6, mat_idx=0):
    """Add a hexagonal or octagonal structural beam between two 3D points."""
    v0 = Vector(p0)
    v1 = Vector(p1)
    diff = v1 - v0
    length = diff.length
    if length < 1e-4:
        return
    mid = (v0 + v1) * 0.5
    quat = Vector((0, 0, 1)).rotation_difference(diff.normalized())
    mat = Matrix.Translation(mid) @ quat.to_matrix().to_4x4()
    ret = bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segments,
        radius1=radius,
        radius2=radius,
        depth=length,
        matrix=mat,
    )
    vert_set = set(ret['verts'])
    for f in bm.faces:
        if all(v in vert_set for v in f.verts):
            f.material_index = mat_idx


def add_lattice_truss_bay(bm, y0, y1, half_w, half_h, beam_r=0.22, mat_idx=0):
    """Build a 3D aerospace truss bay with 4 longitudinal rails, end frames, and X-braces."""
    corners_0 = [
        (-half_w, y0, -half_h),
        (half_w, y0, -half_h),
        (half_w, y0, half_h),
        (-half_w, y0, half_h),
    ]
    corners_1 = [
        (-half_w, y1, -half_h),
        (half_w, y1, -half_h),
        (half_w, y1, half_h),
        (-half_w, y1, half_h),
    ]
    # 4 longitudinal beams
    for i in range(4):
        add_strut(bm, corners_0[i], corners_1[i], radius=beam_r * 1.15, segments=6, mat_idx=mat_idx)
        # End frame
        j = (i + 1) % 4
        add_strut(bm, corners_0[i], corners_0[j], radius=beam_r * 0.9, segments=6, mat_idx=mat_idx)
        # Diagonal cross-brace on each of the 4 faces
        add_strut(bm, corners_0[i], corners_1[j], radius=beam_r * 0.65, segments=6, mat_idx=mat_idx)
        add_strut(bm, corners_0[j], corners_1[i], radius=beam_r * 0.65, segments=6, mat_idx=mat_idx)


def add_thruster_nozzle(bm, center, radius=2.4, length=6.0, mat_bell=1, mat_glow=2, segments=20):
    """Add a ribbed aerospace thruster bell facing -Y with recessed glowing ion core."""
    cx, cy, cz = center
    # Outer ribbed cowling rings
    add_cylinder(bm, (cx, cy, cz), radius1=radius * 0.92, radius2=radius * 0.72, depth=length, segments=segments, axis='Y', mat_idx=mat_bell)
    # Cooling rib bands along nozzle exterior
    for t in (0.18, 0.45, 0.72):
        ry = cy - length * 0.5 + length * t
        rr = radius * (0.95 - 0.16 * t)
        add_cylinder(bm, (cx, ry, cz), radius1=rr, radius2=rr, depth=length * 0.08, segments=segments, axis='Y', mat_idx=mat_bell)
    # Recessed glowing ion core cone
    add_cylinder(bm, (cx, cy - length * 0.18, cz), radius1=radius * 0.74, radius2=radius * 0.28, depth=length * 0.68, segments=segments, axis='Y', mat_idx=mat_glow)


def add_greeble_cluster(bm, center, area_x, area_y, z_base, z_dir=1.0, count=14, seed=7, mat_main=0, mat_trim=1):
    """Scatter non-overlapping/varied armored greeble boxes & vents onto a hull deck."""
    rng = random.Random(seed)
    cx, cy = center
    for _ in range(count):
        sx = rng.uniform(area_x * 0.08, area_x * 0.26)
        sy = rng.uniform(area_y * 0.08, area_y * 0.28)
        sz = rng.uniform(0.35, 1.35)
        px = cx + rng.uniform(-area_x * 0.42, area_x * 0.42)
        py = cy + rng.uniform(-area_y * 0.42, area_y * 0.42)
        pz = z_base + z_dir * (sz * 0.5)
        m_i = mat_trim if rng.random() < 0.35 else mat_main
        add_box(bm, center=(px, py, pz), size=(sx, sy, sz), mat_idx=m_i, bevel_amt=0.06)


def add_torus_ring(bm, major_radius=20.0, minor_w=2.4, minor_h=2.8, segments=48, mat_idx=0):
    """Build a square-section structural centrifuge ring around the Y axis (ship spine)."""
    ring_verts = []
    # Cross-section profile (dx in radial, dy along Y)
    hw, hh = minor_w * 0.5, minor_h * 0.5
    profile = [
        (-hh, -hw),
        (hh, -hw),
        (hh, hw),
        (-hh, hw),
    ]
    for i in range(segments):
        ang = (2.0 * math.pi * i) / segments
        ca, sa = math.cos(ang), math.sin(ang)
        loop_v = []
        for py_off, r_off in profile:
            r = major_radius + r_off
            x = r * ca
            z = r * sa
            y = py_off
            loop_v.append(bm.verts.new((x, y, z)))
        ring_verts.append(loop_v)

    for i in range(segments):
        ni = (i + 1) % segments
        v_cur = ring_verts[i]
        v_nxt = ring_verts[ni]
        for k in range(4):
            nk = (k + 1) % 4
            f = bm.faces.new((v_cur[k], v_cur[nk], v_nxt[nk], v_nxt[k]))
            f.material_index = mat_idx

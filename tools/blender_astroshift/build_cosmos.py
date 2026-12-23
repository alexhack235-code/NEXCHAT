"""
build_cosmos.py — Procedural Blender 5.3.0 Geometry Builders for Cosmic Assets:
  6. neutron_star_core.glb
  7. planet_orbital_pack.glb
  8. asteroid_pack.glb
"""

import math
import random
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler, noise

from mesh_utils import (
    link_object,
    create_empty,
    finalize_bmesh_to_mesh,
    add_cylinder,
    box_project_uvs,
)


# ---------------------------------------------------------------------------
# 6. NEUTRON STAR CORE (Core_Sphere, Mag_Ring_01, Mag_Ring_02, Jet_North, Jet_South)
# ---------------------------------------------------------------------------

def build_neutron_star_core(mats):
    root = create_empty('Neutron_Star_Core')
    n_mats = [
        mats['neutron_core'],      # 0
        mats['neutron_mag_ring'],  # 1
        mats['neutron_jet'],       # 2
    ]

    # --- Core_Sphere ---
    bm_core = bmesh.new()
    bmesh.ops.create_uvsphere(bm_core, u_segments=32, v_segments=20, radius=3.2)
    for f in bm_core.faces:
        f.material_index = 0
    mesh_core = finalize_bmesh_to_mesh(bm_core, 'Core_Sphere_Mesh', n_mats, uv_scale=0.25, smooth=True)
    link_object('Core_Sphere', mesh_core, parent=root)

    # --- Mag_Ring_01 & Mag_Ring_02 (tilted magnetic flux rings) ---
    def _build_flux_ring(name, maj_r, min_r, rot_euler):
        bm_r = bmesh.new()
        u_seg, v_seg = 48, 10
        verts_grid = []
        for i in range(u_seg):
            ang = 2.0 * math.pi * i / u_seg
            ca, sa = math.cos(ang), math.sin(ang)
            loop = []
            for j in range(v_seg):
                phi = 2.0 * math.pi * j / v_seg
                r = maj_r + min_r * math.cos(phi)
                z = min_r * math.sin(phi)
                loop.append(bm_r.verts.new((r * ca, r * sa, z)))
            verts_grid.append(loop)
        for i in range(u_seg):
            ni = (i + 1) % u_seg
            for j in range(v_seg):
                nj = (j + 1) % v_seg
                f = bm_r.faces.new((
                    verts_grid[i][j],
                    verts_grid[ni][j],
                    verts_grid[ni][nj],
                    verts_grid[i][nj],
                ))
                f.material_index = 1
        mesh_r = finalize_bmesh_to_mesh(bm_r, f'{name}_Mesh', n_mats, uv_scale=0.15, smooth=True)
        link_object(name, mesh_r, parent=root, rotation=rot_euler)

    _build_flux_ring('Mag_Ring_01', 6.4, 0.24, (0.45, 0.20, 0.0))
    _build_flux_ring('Mag_Ring_02', 8.6, 0.18, (-0.55, 0.42, 0.8))

    # --- Jet_North & Jet_South (Twin relativistic polar plasma beams along Z -> glTF Y) ---
    for j_name, z_sign in (('Jet_North', 1.0), ('Jet_South', -1.0)):
        bm_j = bmesh.new()
        # Outer relativistic cone + bright inner beam core
        r_base = 0.65
        r_tip = 3.8
        length = 28.0
        # Cone oriented away from core along z_sign
        ret_outer = bmesh.ops.create_cone(
            bm_j, cap_ends=False, cap_tris=False, segments=24,
            radius1=(r_base if z_sign > 0 else r_tip),
            radius2=(r_tip if z_sign > 0 else r_base),
            depth=length,
            matrix=Matrix.Translation((0, 0, z_sign * (2.6 + length * 0.5))),
        )
        for f in bm_j.faces:
            f.material_index = 2
        # Inner bright spine
        ret_inner = bmesh.ops.create_cone(
            bm_j, cap_ends=False, cap_tris=False, segments=16,
            radius1=(0.35 if z_sign > 0 else 1.4),
            radius2=(1.4 if z_sign > 0 else 0.35),
            depth=length * 0.92,
            matrix=Matrix.Translation((0, 0, z_sign * (2.6 + length * 0.46))),
        )
        vset_in = set(ret_inner['verts'])
        for f in bm_j.faces:
            if all(v in vset_in for v in f.verts):
                f.material_index = 0
        mesh_j = finalize_bmesh_to_mesh(bm_j, f'{j_name}_Mesh', n_mats, uv_scale=0.1, smooth=True)
        link_object(j_name, mesh_j, parent=root)

    return root


# ---------------------------------------------------------------------------
# 7. PLANET ORBITAL PACK (6 Displaced Hero Planets + Planetary_Ring)
# ---------------------------------------------------------------------------

def _build_displaced_planet(name, mat, seed_vec, relief_amp=0.045, crater_count=22, u_seg=96, v_seg=48, parent=None):
    """Build a unit-radius equirectangular-UV sphere with sculpted terrain relief."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.verify()

    # Build explicit equirectangular grid so UVs have zero polar distortion & wrap cleanly
    rings = []
    for iv in range(v_seg + 1):
        v_frac = iv / v_seg  # 0 (south pole) to 1 (north pole)
        theta = v_frac * math.pi  # 0 to pi
        st = math.sin(theta)
        ct = -math.cos(theta)  # -1 at south pole -> +1 at north pole

        row = []
        for iu in range(u_seg + 1):
            u_frac = iu / u_seg
            phi = u_frac * 2.0 * math.pi
            cp, sp = math.cos(phi), math.sin(phi)

            nx, ny, nz = st * cp, st * sp, ct
            p = Vector((nx, ny, nz))

            # 3D procedural multifractal displacement
            n1 = noise.fractal(p * 2.6 + seed_vec, 1.0, 2.0, 4)
            n2 = 1.0 - abs(noise.noise(p * 5.2 + seed_vec * 1.7))
            disp = (n1 * 0.55 + n2 * 0.45) * relief_amp
            r = 1.0 + disp

            vert = bm.verts.new(p * r)
            row.append((vert, u_frac, v_frac))
        rings.append(row)

    # Stamp spherical craters on rocky/obsidian/mars planets
    if crater_count > 0:
        rng = random.Random(int(seed_vec.x * 100 + seed_vec.y * 17))
        craters = []
        for _ in range(crater_count):
            cdir = Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, 1))).normalized()
            c_rad = rng.uniform(0.08, 0.24)
            c_depth = rng.uniform(0.015, 0.038)
            craters.append((cdir, c_rad, c_depth))
        for row in rings:
            for vert, _, _ in row:
                d_vec = vert.co.normalized()
                delta = 0.0
                for cdir, c_rad, c_depth in craters:
                    ang = d_vec.angle(cdir, 0.0)
                    if ang < c_rad * 1.35:
                        t = ang / c_rad
                        if t < 1.0:
                            delta -= c_depth * (1.0 - t * t)
                        else:
                            delta += c_depth * 0.42 * math.exp(-((t - 1.05) / 0.16) ** 2)
                vert.co = vert.co + d_vec * delta

    # Create quad faces with equirectangular UVs
    for iv in range(v_seg):
        for iu in range(u_seg):
            v00, u00, w00 = rings[iv][iu]
            v10, u10, w10 = rings[iv][iu + 1]
            v11, u11, w11 = rings[iv + 1][iu + 1]
            v01, u01, w01 = rings[iv + 1][iu]
            f = bm.faces.new((v00, v10, v11, v01))
            f.material_index = 0
            f.smooth = True
            uvs = [(u00, w00), (u10, w10), (u11, w11), (u01, w01)]
            for loop, uv in zip(f.loops, uvs):
                loop[uv_layer].uv = uv

    # Merge seam vertices only? Keep UV seam split cleanly by not merging by distance!
    mesh = finalize_bmesh_to_mesh(bm, f'{name}_Mesh', [mat], auto_uv=False, smooth=True)
    return link_object(name, mesh, parent=parent, location=(0, 0, 0))


def build_planet_orbital_pack(mats):
    root = create_empty('Planet_Orbital_Pack')

    _build_displaced_planet('Earth_Hero', mats['planet_earth'], Vector((1.1, 2.3, 3.7)), relief_amp=0.028, crater_count=0, parent=root)
    _build_displaced_planet('Mars_Hero', mats['planet_mars'], Vector((4.5, 1.2, 6.8)), relief_amp=0.048, crater_count=26, parent=root)
    _build_displaced_planet('Nebula_Hero', mats['planet_nebula'], Vector((8.2, 5.1, 2.4)), relief_amp=0.042, crater_count=10, parent=root)
    _build_displaced_planet('Pyros_Hero', mats['planet_pyros'], Vector((12.3, 3.4, 9.1)), relief_amp=0.055, crater_count=14, parent=root)
    _build_displaced_planet('CryoVela_Hero', mats['planet_cryovela'], Vector((16.7, 7.8, 4.2)), relief_amp=0.040, crater_count=12, parent=root)
    _build_displaced_planet('Obsidian_Hero', mats['planet_obsidian'], Vector((21.4, 9.2, 11.5)), relief_amp=0.052, crater_count=28, parent=root)

    # --- Planetary_Ring (annulus in XY plane, radial UVs along V) ---
    bm_ring = bmesh.new()
    uv_layer = bm_ring.loops.layers.uv.verify()
    segs = 96
    r_in, r_out = 1.38, 2.38
    inner_v = []
    outer_v = []
    for i in range(segs + 1):
        u = i / segs
        ang = u * 2.0 * math.pi
        ca, sa = math.cos(ang), math.sin(ang)
        inner_v.append((bm_ring.verts.new((r_in * ca, r_in * sa, 0.0)), u))
        outer_v.append((bm_ring.verts.new((r_out * ca, r_out * sa, 0.0)), u))
    for i in range(segs):
        vi0, u0 = inner_v[i]
        vi1, u1 = inner_v[i + 1]
        vo1, _ = outer_v[i + 1]
        vo0, _ = outer_v[i]
        f = bm_ring.faces.new((vi0, vi1, vo1, vo0))
        f.material_index = 0
        f.smooth = True
        for loop, uv in zip(f.loops, [(u0, 0.0), (u1, 0.0), (u1, 1.0), (u0, 1.0)]):
            loop[uv_layer].uv = uv

    mesh_ring = finalize_bmesh_to_mesh(bm_ring, 'Planetary_Ring_Mesh', [mats['planet_ring']], auto_uv=False, smooth=True)
    link_object('Planetary_Ring', mesh_ring, parent=root)

    return root


# ---------------------------------------------------------------------------
# 8. ASTEROID PACK (Asteroid_A, Asteroid_B, Asteroid_C)
# ---------------------------------------------------------------------------

def _build_asteroid(name, mat, seed_val, scale_vec, parent):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=4, radius=1.0)
    rng = random.Random(seed_val)
    seed_vec = Vector((rng.uniform(0, 50), rng.uniform(0, 50), rng.uniform(0, 50)))

    craters = []
    for _ in range(16):
        cdir = Vector((rng.gauss(0, 1), rng.gauss(0, 1), rng.gauss(0, 1))).normalized()
        craters.append((cdir, rng.uniform(0.18, 0.48), rng.uniform(0.08, 0.22)))

    for v in bm.verts:
        d = v.co.normalized()
        n_coarse = noise.fractal(d * 1.9 + seed_vec, 1.0, 2.0, 4)
        n_ridge = 1.0 - abs(noise.noise(d * 4.2 + seed_vec * 2.1))
        r = 0.86 + n_coarse * 0.28 + n_ridge * 0.14

        for cdir, crad, cdep in craters:
            ang = d.angle(cdir, 0.0)
            if ang < crad * 1.3:
                t = ang / crad
                if t < 1.0:
                    r -= cdep * (1.0 - t * t)
                else:
                    r += cdep * 0.35 * math.exp(-((t - 1.06) / 0.18) ** 2)

        v.co = Vector((d.x * r * scale_vec[0], d.y * r * scale_vec[1], d.z * r * scale_vec[2]))

    mesh = finalize_bmesh_to_mesh(bm, f'{name}_Mesh', [mat], uv_scale=0.35, auto_uv=True, smooth=True)
    return link_object(name, mesh, parent=parent)


def build_asteroid_pack(mats):
    root = create_empty('Asteroid_Pack')
    _build_asteroid('Asteroid_A', mats['asteroid_ore'], 401, (1.25, 0.92, 0.85), root)
    _build_asteroid('Asteroid_B', mats['asteroid_ore'], 502, (0.88, 1.32, 0.78), root)
    _build_asteroid('Asteroid_C', mats['asteroid_ore'], 603, (1.08, 1.02, 1.18), root)
    return root

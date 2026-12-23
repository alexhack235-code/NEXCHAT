"""
build_ships.py — Procedural Blender 5.3.0 Geometry Builders for All 5 Spacecraft & Station Assets:
  1. mothership_aegis.glb
  2. starfighter_vanguard.glb
  3. escort_corvette.glb
  4. enemy_interceptor.glb
  5. space_station_relay.glb
"""

import math
import random
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

from mesh_utils import (
    link_object,
    create_empty,
    finalize_bmesh_to_mesh,
    add_box,
    add_tapered_prism,
    add_cylinder,
    add_strut,
    add_lattice_truss_bay,
    add_thruster_nozzle,
    add_greeble_cluster,
    add_torus_ring,
)


# ---------------------------------------------------------------------------
# 1. MOTHERSHIP AEGIS (~180m capital ship, forward along +Y -> glTF -Z)
# ---------------------------------------------------------------------------

def build_mothership_aegis(mats):
    root = create_empty('Mothership_Aegis')

    ship_mats = [
        mats['hull_armor'],        # 0
        mats['hull_dark_trim'],    # 1
        mats['hull_windows'],      # 2
        mats['copper_truss'],      # 3
        mats['biosphere_terrain'], # 4
        mats['glass_canopy'],      # 5
        mats['thruster_ion'],      # 6
        mats['beacon_amber'],      # 7
        mats['solar_panel'],       # 8
    ]

    # --- A. Hull_Bow (Y = +32 to +90) ---
    bm_bow = bmesh.new()
    # Layered armored bow sections (tapered forward)
    add_tapered_prism(bm_bow, (0, 68, 0), size_front=(11.5, 10.5), size_back=(18.5, 16.5), length=44.0, mat_idx=0)
    add_tapered_prism(bm_bow, (0, 40, 0), size_front=(18.5, 16.5), size_back=(21.0, 18.5), length=16.0, mat_idx=0)
    # Recessed lateral hangar / window deck strips on port and starboard flanks
    add_box(bm_bow, (-8.8, 56, 0.2), size=(2.2, 34.0, 3.2), mat_idx=2)
    add_box(bm_bow, (8.8, 56, 0.2), size=(2.2, 34.0, 3.2), mat_idx=2)
    # Armored over-hanging upper & lower bow brow plates
    add_tapered_prism(bm_bow, (0, 62, 7.8), size_front=(9.2, 3.6), size_back=(15.5, 4.4), length=48.0, mat_idx=0)
    add_tapered_prism(bm_bow, (0, 62, -7.4), size_front=(8.6, 3.2), size_back=(14.5, 4.0), length=46.0, mat_idx=1)
    # Bow bridge superstructure & command tower
    add_box(bm_bow, (0, 44, 11.8), size=(11.0, 14.0, 4.8), mat_idx=0, bevel_amt=0.35)
    add_box(bm_bow, (0, 42, 15.6), size=(7.2, 8.8, 3.2), mat_idx=1, bevel_amt=0.25)
    add_box(bm_bow, (0, 45.5, 15.6), size=(6.4, 2.0, 1.4), mat_idx=2)  # Bridge viewport strip
    # Forward sensor masts & point-defense turrets
    add_cylinder(bm_bow, (-2.2, 40, 19.5), 0.22, 0.08, depth=5.5, segments=8, mat_idx=1)
    add_cylinder(bm_bow, (2.2, 41, 18.5), 0.18, 0.06, depth=4.2, segments=8, mat_idx=1)
    add_box(bm_bow, (0, 74, 10.2), size=(3.2, 3.6, 1.8), mat_idx=1, bevel_amt=0.15)
    add_cylinder(bm_bow, (-0.7, 77.5, 10.4), 0.20, 0.16, depth=4.0, axis='Y', segments=8, mat_idx=1)
    add_cylinder(bm_bow, (0.7, 77.5, 10.4), 0.20, 0.16, depth=4.0, axis='Y', segments=8, mat_idx=1)
    # Bow ram/sensor emitter prow
    add_tapered_prism(bm_bow, (0, 91.5, 0), size_front=(6.2, 5.2), size_back=(11.0, 9.6), length=5.0, mat_idx=1)
    add_box(bm_bow, (0, 94.1, 0), size=(4.4, 0.6, 2.4), mat_idx=6)  # Cyan deflector lip
    # Dorsal & ventral hull greeble panels
    add_greeble_cluster(bm_bow, (0, 62), 11.0, 32.0, 9.8, z_dir=1.0, count=22, seed=101, mat_main=0, mat_trim=1)
    add_greeble_cluster(bm_bow, (0, 60), 10.0, 30.0, -9.2, z_dir=-1.0, count=16, seed=102, mat_main=1, mat_trim=0)

    mesh_bow = finalize_bmesh_to_mesh(bm_bow, 'Hull_Bow_Mesh', ship_mats, uv_scale=0.06)
    link_object('Hull_Bow', mesh_bow, parent=root)

    # --- B. Spine_Truss (Y = -44 to +34, exposed copper/orange central lattice truss) ---
    bm_spine = bmesh.new()
    # Central cylindrical pressurized conduit core
    add_cylinder(bm_spine, (0, -5.0, 0), radius1=4.4, radius2=4.4, depth=80.0, segments=20, axis='Y', mat_idx=1)
    # Armored ring bulkheads along the central core
    for by in range(-40, 33, 8):
        add_cylinder(bm_spine, (0, by, 0), radius1=5.4, radius2=5.4, depth=1.8, segments=20, axis='Y', mat_idx=0)
    # Exposed copper/orange rectangular lattice truss bays (left, right, top, bottom)
    num_bays = 10
    y_start, y_end = -43.0, 33.0
    bay_len = (y_end - y_start) / num_bays
    for b in range(num_bays):
        by0 = y_start + b * bay_len
        by1 = by0 + bay_len
        # Outer full copper truss cage
        add_lattice_truss_bay(bm_spine, by0, by1, half_w=9.2, half_h=7.8, beam_r=0.38, mat_idx=3)
        # Inner upper spine truss girder
        add_lattice_truss_bay(bm_spine, by0, by1, half_w=4.6, half_h=9.2, beam_r=0.28, mat_idx=3)

    mesh_spine = finalize_bmesh_to_mesh(bm_spine, 'Spine_Truss_Mesh', ship_mats, uv_scale=0.10)
    link_object('Spine_Truss', mesh_spine, parent=root)

    # --- C. Hull_Stern (Y = -78 to -42) ---
    bm_stern = bmesh.new()
    add_tapered_prism(bm_stern, (0, -56, 0), size_front=(20.0, 18.0), size_back=(24.0, 20.5), length=28.0, mat_idx=0)
    add_tapered_prism(bm_stern, (0, -74, 0), size_front=(24.0, 20.5), size_back=(21.5, 18.5), length=10.0, mat_idx=1)
    # Aft flanking window decks
    add_box(bm_stern, (-11.2, -56, 0.5), size=(1.6, 20.0, 3.0), mat_idx=2)
    add_box(bm_stern, (11.2, -56, 0.5), size=(1.6, 20.0, 3.0), mat_idx=2)
    # Dorsal aft command/comm spire
    add_box(bm_stern, (0, -54, 11.2), size=(10.5, 14.0, 3.8), mat_idx=0, bevel_amt=0.3)
    add_box(bm_stern, (0, -55, 14.4), size=(6.0, 7.0, 2.8), mat_idx=1, bevel_amt=0.2)
    add_cylinder(bm_stern, (0, -55, 19.5), 0.26, 0.08, depth=8.0, segments=8, mat_idx=1)
    add_cylinder(bm_stern, (-2.6, -57, 17.5), 0.16, 0.06, depth=5.0, segments=8, mat_idx=1)
    add_greeble_cluster(bm_stern, (0, -56), 16.0, 22.0, 9.8, z_dir=1.0, count=18, seed=205, mat_main=0, mat_trim=1)

    mesh_stern = finalize_bmesh_to_mesh(bm_stern, 'Hull_Stern_Mesh', ship_mats, uv_scale=0.06)
    link_object('Hull_Stern', mesh_stern, parent=root)

    # --- D. Three Rotating Centrifuge Biosphere Rings (Ring_01, Ring_02, Ring_03) ---
    ring_specs = [
        ('Ring_01', 18.0, 26.5, 10),
        ('Ring_02', -6.0, 28.5, 12),
        ('Ring_03', -30.0, 26.5, 10),
    ]
    for r_name, r_y, r_rad, num_domes in ring_specs:
        bm_ring = bmesh.new()
        # Structural outer & inner ring frames
        add_torus_ring(bm_ring, major_radius=r_rad, minor_w=3.0, minor_h=3.6, segments=48, mat_idx=1)
        add_torus_ring(bm_ring, major_radius=r_rad - 1.7, minor_w=0.9, minor_h=2.4, segments=48, mat_idx=2)  # Warm lit interior rim
        add_torus_ring(bm_ring, major_radius=r_rad + 1.6, minor_w=0.7, minor_h=1.2, segments=48, mat_idx=0)
        # 4 heavy structural spokes linking hub to ring
        for s_idx in range(4):
            ang = s_idx * (math.pi * 0.5) + math.pi * 0.25
            px = (r_rad - 1.5) * math.cos(ang)
            pz = (r_rad - 1.5) * math.sin(ang)
            hx = 5.0 * math.cos(ang)
            hz = 5.0 * math.sin(ang)
            add_strut(bm_ring, (hx, 0.0, hz), (px, 0.0, pz), radius=0.85, segments=8, mat_idx=0)
            add_strut(bm_ring, (hx, 1.0, hz), (px, 1.0, pz), radius=0.40, segments=6, mat_idx=3)

        # Biosphere domes around the outer perimeter
        for d_idx in range(num_domes):
            ang = (2.0 * math.pi * d_idx) / num_domes
            ca, sa = math.cos(ang), math.sin(ang)
            cx = (r_rad + 0.9) * ca
            cz = (r_rad + 0.9) * sa

            # Lush green terrain pad inside the dome
            orient = Matrix.Translation(Vector((cx, 0.0, cz))) @ Euler((0, -ang + math.pi * 0.5, 0), 'XYZ').to_matrix().to_4x4()
            # Wait: radial outward direction is (ca, 0, sa). Let's align dome +Z to radial outward!
            quat = Vector((0, 0, 1)).rotation_difference(Vector((ca, 0.0, sa)))
            m_dome = Matrix.Translation(Vector((cx, 0.0, cz))) @ quat.to_matrix().to_4x4()

            # Green biosphere terrain disc + small foliage mounds
            ret_t = bmesh.ops.create_cone(
                bm_ring, cap_ends=True, cap_tris=False, segments=12,
                radius1=3.6, radius2=2.8, depth=0.9,
                matrix=m_dome @ Matrix.Translation((0, 0, 0.2))
            )
            vset_t = set(ret_t['verts'])
            for f in bm_ring.faces:
                if all(v in vset_t for v in f.verts):
                    f.material_index = 4

            # Foliage canopy cluster inside the biosphere
            ret_f = bmesh.ops.create_icosphere(
                bm_ring, subdivisions=2, radius=2.3,
                matrix=m_dome @ Matrix.Translation((0, 0, 1.15)) @ Matrix.Diagonal((1.15, 0.85, 0.65, 1.0))
            )
            vset_f = set(ret_f['verts'])
            for f in bm_ring.faces:
                if all(v in vset_f for v in f.verts):
                    f.material_index = 4
                    f.smooth = True

            # Translucent glass canopy shell over the greenery
            ret_g = bmesh.ops.create_uvsphere(
                bm_ring, u_segments=20, v_segments=10, radius=3.95,
                matrix=m_dome @ Matrix.Translation((0, 0, 0.4)) @ Matrix.Diagonal((1.0, 0.74, 0.82, 1.0))
            )
            vset_g = set(ret_g['verts'])
            for f in bm_ring.faces:
                if all(v in vset_g for v in f.verts):
                    f.material_index = 5
                    f.smooth = True

        mesh_ring = finalize_bmesh_to_mesh(bm_ring, f'{r_name}_Mesh', ship_mats, uv_scale=0.12)
        link_object(r_name, mesh_ring, parent=root, location=(0.0, r_y, 0.0))

    # --- E. Swept Wings (Wing_Port at -X, Wing_Stbd at +X) ---
    for w_name, side in (('Wing_Port', -1.0), ('Wing_Stbd', 1.0)):
        bm_w = bmesh.new()
        # Swept armored wing blade built from overlapping tapered segments + leading-edge spar
        for seg in range(5):
            t0 = seg / 5.0
            t1 = (seg + 1) / 5.0
            x_in = side * (10.5 + t0 * 42.5)
            x_out = side * (10.5 + t1 * 42.5)
            xm = 0.5 * (x_in + x_out)
            ym = 11.0 - (t0 + t1) * 0.5 * 13.0
            chord = 15.5 - t0 * 8.0
            thick = 2.6 - t0 * 1.4
            add_box(bm_w, (xm, ym, -0.5), size=(abs(x_out - x_in) + 1.4, chord, thick), mat_idx=0, rot_euler=(0.0, 0.0, -side * 0.24), bevel_amt=0.18)
            # Solar/radiator deck inset on top of wing
            add_box(bm_w, (xm, ym, thick * 0.5 + 0.05), size=(abs(x_out - x_in) * 0.85, chord * 0.62, 0.25), mat_idx=8, rot_euler=(0.0, 0.0, -side * 0.24))
        # Continuous armored leading-edge spar
        add_strut(bm_w, (side * 10.5, 17.5, -0.5), (side * 53.5, 1.5, -0.4), radius=1.05, segments=8, mat_idx=1)
        # Wingtip sensor spire + nav light
        tip_x = side * 53.5
        tip_y = -2.0
        add_box(bm_w, (tip_x, tip_y, -0.4), size=(2.2, 8.5, 1.8), mat_idx=1, bevel_amt=0.15)
        add_cylinder(bm_w, (tip_x, tip_y + 7.5, -0.4), 0.28, 0.06, depth=8.0, axis='Y', segments=8, mat_idx=1)
        add_box(bm_w, (tip_x + side * 0.9, tip_y + 2.0, -0.4), size=(0.5, 1.2, 0.6), mat_idx=7)

        mesh_w = finalize_bmesh_to_mesh(bm_w, f'{w_name}_Mesh', ship_mats, uv_scale=0.08)
        link_object(w_name, mesh_w, parent=root)

    # --- F. Thrusters_Main (7-nozzle hex cluster at stern Y = -81) ---
    bm_thr = bmesh.new()
    # Center nozzle
    add_thruster_nozzle(bm_thr, (0.0, -81.5, 0.0), radius=3.6, length=8.5, mat_bell=1, mat_glow=6, segments=20)
    # 6 surrounding hex nozzles
    for k in range(6):
        ang = k * (math.pi / 3.0)
        nx = 8.4 * math.cos(ang)
        nz = 8.4 * math.sin(ang)
        add_thruster_nozzle(bm_thr, (nx, -80.8, nz), radius=3.0, length=7.8, mat_bell=1, mat_glow=6, segments=18)

    mesh_thr = finalize_bmesh_to_mesh(bm_thr, 'Thrusters_Main_Mesh', ship_mats, uv_scale=0.12)
    link_object('Thrusters_Main', mesh_thr, parent=root)

    # --- G. Shield_Anchor (bow energy dome emitter node) ---
    create_empty('Shield_Anchor', parent=root, location=(0.0, 62.0, 0.0))

    return root


# ---------------------------------------------------------------------------
# 2. STARFIGHTER VANGUARD (~16m wingspan, forward along +Y -> glTF -Z)
# ---------------------------------------------------------------------------

def build_starfighter_vanguard(mats):
    root = create_empty('Starfighter_Vanguard')
    f_mats = [
        mats['fighter_armor'],   # 0
        mats['hull_dark_trim'],  # 1
        mats['glass_canopy'],    # 2
        mats['thruster_ion'],    # 3
        mats['beacon_amber'],    # 4
    ]

    # --- Hull_Main ---
    bm = bmesh.new()
    # Sleek tapered fuselage
    add_tapered_prism(bm, (0, 3.6, 0.0), size_front=(0.45, 0.35), size_back=(1.9, 1.35), length=6.8, mat_idx=0)
    add_tapered_prism(bm, (0, -2.8, 0.0), size_front=(1.9, 1.35), size_back=(2.6, 1.55), length=6.4, mat_idx=0)
    # Nose probe & chin sensor pod
    add_cylinder(bm, (0, 7.6, -0.05), 0.14, 0.04, depth=1.6, axis='Y', segments=10, mat_idx=1)
    add_box(bm, (0, 1.8, -0.78), size=(1.1, 3.6, 0.45), mat_idx=1, bevel_amt=0.06)

    # Cockpit interior tub + pilot console + glass canopy
    add_box(bm, (0, 1.1, 0.65), size=(1.05, 2.5, 0.35), mat_idx=1)
    ret_can = bmesh.ops.create_uvsphere(
        bm, u_segments=16, v_segments=10, radius=1.0,
        matrix=Matrix.Translation((0, 1.0, 0.72)) @ Matrix.Diagonal((0.68, 2.25, 0.62, 1.0))
    )
    vset_c = set(ret_can['verts'])
    for f in bm.faces:
        if all(v in vset_c for v in f.verts):
            f.material_index = 2
            f.smooth = True

    # Lateral air intake cowlings
    for side in (-1.0, 1.0):
        add_box(bm, (side * 1.45, -1.6, 0.0), size=(0.95, 5.2, 1.05), mat_idx=1, bevel_amt=0.08)
        add_box(bm, (side * 1.45, 1.05, 0.0), size=(0.65, 0.25, 0.68), mat_idx=3)  # Intake glow

    # Twin swept main wings (16m wingspan: X = -8 to +8)
    for side in (-1.0, 1.0):
        for seg in range(3):
            t = seg / 3.0
            x_mid = side * (2.5 + t * 5.0)
            y_mid = -1.6 - t * 2.8
            add_box(
                bm,
                (x_mid, y_mid, -0.05),
                size=(2.2, 3.1 - t * 1.1, 0.24 - t * 0.06),
                mat_idx=0,
                rot_euler=(0.0, side * 0.04, -side * 0.28),
                bevel_amt=0.03,
            )
        # Wingtip plasma cannon pod
        wx = side * 7.85
        wy = -4.2
        add_cylinder(bm, (wx, wy + 0.6, -0.08), 0.20, 0.16, depth=4.4, axis='Y', segments=10, mat_idx=1)
        add_cylinder(bm, (wx, wy + 3.0, -0.08), 0.11, 0.08, depth=0.9, axis='Y', segments=8, mat_idx=3)
        # Angled dorsal tail fins
        add_box(
            bm,
            (side * 1.55, -4.8, 1.25),
            size=(0.18, 2.5, 1.85),
            mat_idx=0,
            rot_euler=(-0.32, side * 0.24, 0.0),
            bevel_amt=0.03,
        )

    mesh_hull = finalize_bmesh_to_mesh(bm, 'Starfighter_Hull_Mesh', f_mats, uv_scale=0.22)
    link_object('Hull_Main', mesh_hull, parent=root)

    # --- Thruster_L & Thruster_R ---
    for t_name, sx in (('Thruster_L', -1.25), ('Thruster_R', 1.25)):
        bm_t = bmesh.new()
        add_thruster_nozzle(bm_t, (0.0, 0.0, 0.0), radius=0.68, length=2.2, mat_bell=1, mat_glow=3, segments=16)
        mesh_t = finalize_bmesh_to_mesh(bm_t, f'{t_name}_Mesh', f_mats, uv_scale=0.3)
        link_object(t_name, mesh_t, parent=root, location=(sx, -6.2, 0.0))

    return root


# ---------------------------------------------------------------------------
# 3. ESCORT CORVETTE (~44m gunship / cargo escort)
# ---------------------------------------------------------------------------

def build_escort_corvette(mats):
    root = create_empty('Escort_Corvette')
    c_mats = [
        mats['hull_armor'],      # 0
        mats['hull_dark_trim'],  # 1
        mats['hull_windows'],    # 2
        mats['thruster_ion'],    # 3
        mats['copper_truss'],    # 4
    ]

    # --- Hull_Main ---
    bm = bmesh.new()
    add_tapered_prism(bm, (0, 12.0, 0), size_front=(5.2, 4.2), size_back=(8.8, 6.2), length=18.0, mat_idx=0)
    add_box(bm, (0, -4.0, 0), size=(9.6, 16.0, 6.6), mat_idx=0, bevel_amt=0.3)
    add_box(bm, (0, -14.5, 0), size=(11.2, 6.5, 6.2), mat_idx=1, bevel_amt=0.25)
    # Lateral armored cargo / weapon sponsons
    for side in (-1.0, 1.0):
        add_box(bm, (side * 6.8, -2.0, -0.4), size=(3.6, 18.0, 4.2), mat_idx=0, bevel_amt=0.22)
        add_box(bm, (side * 8.65, -2.0, 0.0), size=(0.35, 12.0, 1.4), mat_idx=2)
        # Forward cannon barrels
        add_cylinder(bm, (side * 6.8, 8.5, -0.2), 0.28, 0.22, depth=4.5, axis='Y', segments=10, mat_idx=1)
    # Bridge cupola
    add_box(bm, (0, 6.0, 4.2), size=(5.4, 7.0, 2.4), mat_idx=1, bevel_amt=0.2)
    add_box(bm, (0, 9.6, 4.3), size=(4.2, 0.4, 1.0), mat_idx=2)
    add_greeble_cluster(bm, (0, -3.0), 7.5, 14.0, 3.3, z_dir=1.0, count=14, seed=307, mat_main=0, mat_trim=4)

    mesh_hull = finalize_bmesh_to_mesh(bm, 'Corvette_Hull_Mesh', c_mats, uv_scale=0.10)
    link_object('Hull_Main', mesh_hull, parent=root)

    # --- Turret_Top ---
    bm_tur = bmesh.new()
    add_cylinder(bm_tur, (0, 0, 0.5), 1.8, 1.5, depth=1.1, segments=14, mat_idx=1)
    add_box(bm_tur, (0, 0, 1.3), size=(2.2, 2.6, 1.0), mat_idx=0, bevel_amt=0.12)
    add_cylinder(bm_tur, (-0.55, 2.2, 1.35), 0.18, 0.14, depth=3.2, axis='Y', segments=8, mat_idx=1)
    add_cylinder(bm_tur, (0.55, 2.2, 1.35), 0.18, 0.14, depth=3.2, axis='Y', segments=8, mat_idx=1)
    mesh_tur = finalize_bmesh_to_mesh(bm_tur, 'Turret_Top_Mesh', c_mats, uv_scale=0.2)
    link_object('Turret_Top', mesh_tur, parent=root, location=(0.0, -5.0, 3.3))

    # --- Thrusters ---
    bm_th = bmesh.new()
    for sx in (-3.2, 3.2):
        for sz in (-1.3, 1.3):
            add_thruster_nozzle(bm_th, (sx, -18.5, sz), radius=1.35, length=3.8, mat_bell=1, mat_glow=3, segments=14)
    mesh_th = finalize_bmesh_to_mesh(bm_th, 'Corvette_Thrusters_Mesh', c_mats, uv_scale=0.2)
    link_object('Thrusters', mesh_th, parent=root)

    return root


# ---------------------------------------------------------------------------
# 4. ENEMY INTERCEPTOR (~15m angular crimson/obsidian blockade fighter)
# ---------------------------------------------------------------------------

def build_enemy_interceptor(mats):
    root = create_empty('Enemy_Interceptor')
    e_mats = [
        mats['interceptor_crimson'],  # 0
        mats['hull_dark_trim'],       # 1
        mats['core_red'],             # 2
    ]

    # --- Hull_Main ---
    bm_h = bmesh.new()
    add_tapered_prism(bm_h, (0, 2.5, 0), size_front=(0.4, 0.3), size_back=(2.2, 1.4), length=7.5, mat_idx=0)
    add_tapered_prism(bm_h, (0, -3.5, 0), size_front=(2.2, 1.4), size_back=(1.6, 1.1), length=4.8, mat_idx=1)
    # Forward dagger mandibles
    for side in (-1.0, 1.0):
        add_tapered_prism(bm_h, (side * 1.3, 4.8, -0.15), size_front=(0.25, 0.2), size_back=(0.7, 0.55), length=4.6, mat_idx=0)
    # Angular faceted cockpit slit
    add_box(bm_h, (0, 1.2, 0.72), size=(1.1, 2.4, 0.55), mat_idx=1, bevel_amt=0.08)
    add_box(bm_h, (0, 2.4, 0.72), size=(0.9, 0.25, 0.25), mat_idx=2)
    mesh_h = finalize_bmesh_to_mesh(bm_h, 'Interceptor_Hull_Mesh', e_mats, uv_scale=0.25)
    link_object('Hull_Main', mesh_h, parent=root)

    # --- Wing_Port & Wing_Stbd (swept-forward angular wings) ---
    for w_name, side in (('Wing_Port', -1.0), ('Wing_Stbd', 1.0)):
        bm_w = bmesh.new()
        add_box(
            bm_w,
            (side * 3.8, 0.4, 0.0),
            size=(5.2, 2.4, 0.25),
            mat_idx=0,
            rot_euler=(0.0, -side * 0.12, side * 0.38),
            bevel_amt=0.04,
        )
        # Vertical wing-fence blade
        add_box(
            bm_w,
            (side * 6.2, 1.6, 0.0),
            size=(0.25, 3.8, 2.4),
            mat_idx=1,
            rot_euler=(0.2, 0.0, 0.0),
            bevel_amt=0.03,
        )
        add_cylinder(bm_w, (side * 6.2, 3.8, -0.6), 0.12, 0.06, depth=1.6, axis='Y', segments=8, mat_idx=2)
        mesh_w = finalize_bmesh_to_mesh(bm_w, f'{w_name}_Mesh', e_mats, uv_scale=0.25)
        link_object(w_name, mesh_w, parent=root)

    # --- Core_Red ---
    bm_c = bmesh.new()
    add_cylinder(bm_c, (0, -6.2, 0), 0.85, 0.45, depth=1.2, axis='Y', segments=14, mat_idx=2)
    ret_sp = bmesh.ops.create_icosphere(bm_c, subdivisions=2, radius=0.95, matrix=Matrix.Translation((0, 0.2, 0)))
    vset_sp = set(ret_sp['verts'])
    for f in bm_c.faces:
        if all(v in vset_sp for v in f.verts):
            f.material_index = 2
            f.smooth = True
    mesh_c = finalize_bmesh_to_mesh(bm_c, 'Core_Red_Mesh', e_mats, uv_scale=0.3)
    link_object('Core_Red', mesh_c, parent=root)

    return root


# ---------------------------------------------------------------------------
# 5. SPACE STATION RELAY (~80m orbital takeover citadel / relay)
# ---------------------------------------------------------------------------

def build_space_station_relay(mats):
    root = create_empty('Space_Station_Relay')
    s_mats = [
        mats['hull_armor'],      # 0
        mats['hull_dark_trim'],  # 1
        mats['hull_windows'],    # 2
        mats['solar_panel'],     # 3
        mats['thruster_ion'],    # 4
        mats['copper_truss'],    # 5
        mats['beacon_amber'],    # 6
    ]

    # --- Core_Spire (Z-axis vertical orbital tower) ---
    bm_sp = bmesh.new()
    add_cylinder(bm_sp, (0, 0, 0), 5.5, 4.8, depth=26.0, segments=16, axis='Z', mat_idx=0)
    add_cylinder(bm_sp, (0, 0, 14.0), 7.8, 6.2, depth=7.0, segments=16, axis='Z', mat_idx=2)  # Command observation disc
    add_cylinder(bm_sp, (0, 0, 19.5), 4.2, 1.8, depth=6.0, segments=12, axis='Z', mat_idx=1)
    add_cylinder(bm_sp, (0, 0, 29.0), 0.45, 0.12, depth=15.0, segments=10, axis='Z', mat_idx=1)  # Upper comms spire
    add_cylinder(bm_sp, (0, 0, 36.8), 0.85, 0.85, depth=1.0, segments=12, axis='Z', mat_idx=4)  # Cyan relay emitter tip
    # Lower reactor core & 4 docking arms
    add_cylinder(bm_sp, (0, 0, -16.5), 4.2, 1.5, depth=8.0, segments=12, axis='Z', mat_idx=1)
    add_cylinder(bm_sp, (0, 0, -21.2), 1.6, 1.6, depth=2.0, segments=12, axis='Z', mat_idx=6)
    for k in range(4):
        ang = k * (math.pi * 0.5)
        dx, dy = 10.0 * math.cos(ang), 10.0 * math.sin(ang)
        add_strut(bm_sp, (3.5 * math.cos(ang), 3.5 * math.sin(ang), 0), (dx, dy, 0), radius=1.2, segments=8, mat_idx=5)
        add_box(bm_sp, (dx, dy, 0), size=(4.2, 4.2, 3.2), mat_idx=0, rot_euler=(0, 0, ang), bevel_amt=0.2)
    mesh_sp = finalize_bmesh_to_mesh(bm_sp, 'Core_Spire_Mesh', s_mats, uv_scale=0.08)
    link_object('Core_Spire', mesh_sp, parent=root)

    # --- Solar_Array_L & Solar_Array_R ---
    for a_name, side in (('Solar_Array_L', -1.0), ('Solar_Array_R', 1.0)):
        bm_sa = bmesh.new()
        # Structural truss boom
        add_strut(bm_sa, (side * 6.0, 0, 4.0), (side * 38.0, 0, 4.0), radius=0.45, segments=6, mat_idx=5)
        # Twin large photovoltaic wings
        for y_off in (-4.8, 4.8):
            add_box(bm_sa, (side * 22.5, y_off, 4.0), size=(28.0, 7.6, 0.32), mat_idx=3, bevel_amt=0.05)
            add_box(bm_sa, (side * 22.5, y_off, 4.0), size=(28.4, 0.45, 0.48), mat_idx=1)
        mesh_sa = finalize_bmesh_to_mesh(bm_sa, f'{a_name}_Mesh', s_mats, uv_scale=0.08)
        link_object(a_name, mesh_sa, parent=root)

    # --- Beacon_Ring ---
    bm_br = bmesh.new()
    # Horizontal ring around Z-axis spire
    segs = 36
    rad = 15.5
    pts = [(rad * math.cos(2 * math.pi * i / segs), rad * math.sin(2 * math.pi * i / segs), 8.0) for i in range(segs)]
    for i in range(segs):
        add_strut(bm_br, pts[i], pts[(i + 1) % segs], radius=0.65, segments=8, mat_idx=1)
        if i % 6 == 0:
            add_box(bm_br, pts[i], size=(1.6, 1.6, 1.6), mat_idx=4, bevel_amt=0.1)
    mesh_br = finalize_bmesh_to_mesh(bm_br, 'Beacon_Ring_Mesh', s_mats, uv_scale=0.15)
    link_object('Beacon_Ring', mesh_br, parent=root)

    return root

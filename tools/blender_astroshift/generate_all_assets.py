r"""
generate_all_assets.py — Master Blender 5.3.0 Asset Pipeline for AstroShift: Beyond Earth.
Run via:
  "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background --python tools/blender_astroshift/generate_all_assets.py
"""

import os
import sys
import json
import struct
import bpy
from mathutils import Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, '..', '..'))
GLB_DIR = os.path.join(REPO_ROOT, 'assets', 'astroshift', 'models')
TEX_DIR_WEB = os.path.join(REPO_ROOT, 'assets', 'astroshift', 'textures')
FBX_DIR = os.path.join(SCRIPT_DIR, 'unity_fbx')
TEX_DIR_FBX = os.path.join(FBX_DIR, 'textures')

import tex_gen
import mat_lib
import build_ships
import build_cosmos


ASSET_BUILDERS = [
    (
        'mothership_aegis',
        build_ships.build_mothership_aegis,
        ['Hull_Bow', 'Spine_Truss', 'Hull_Stern', 'Ring_01', 'Ring_02', 'Ring_03', 'Wing_Port', 'Wing_Stbd', 'Thrusters_Main', 'Shield_Anchor'],
    ),
    (
        'starfighter_vanguard',
        build_ships.build_starfighter_vanguard,
        ['Hull_Main', 'Thruster_L', 'Thruster_R'],
    ),
    (
        'escort_corvette',
        build_ships.build_escort_corvette,
        ['Hull_Main', 'Turret_Top', 'Thrusters'],
    ),
    (
        'enemy_interceptor',
        build_ships.build_enemy_interceptor,
        ['Hull_Main', 'Wing_Port', 'Wing_Stbd', 'Core_Red'],
    ),
    (
        'space_station_relay',
        build_ships.build_space_station_relay,
        ['Core_Spire', 'Solar_Array_L', 'Solar_Array_R', 'Beacon_Ring'],
    ),
    (
        'neutron_star_core',
        build_cosmos.build_neutron_star_core,
        ['Core_Sphere', 'Mag_Ring_01', 'Mag_Ring_02', 'Jet_North', 'Jet_South'],
    ),
    (
        'planet_orbital_pack',
        build_cosmos.build_planet_orbital_pack,
        ['Earth_Hero', 'Mars_Hero', 'Nebula_Hero', 'Pyros_Hero', 'CryoVela_Hero', 'Obsidian_Hero', 'Planetary_Ring'],
    ),
    (
        'asteroid_pack',
        build_cosmos.build_asteroid_pack,
        ['Asteroid_A', 'Asteroid_B', 'Asteroid_C'],
    ),
]


def clear_scene_objects():
    """Remove all objects and orphan meshes while keeping generated images/materials."""
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for mesh in list(bpy.data.meshes):
        if mesh.users == 0:
            bpy.data.meshes.remove(mesh)


def inspect_glb(glb_path, required_nodes):
    """Parse GLB JSON chunk and validate nodes, meshes, materials, and Draco absence."""
    size_bytes = os.path.getsize(glb_path)
    with open(glb_path, 'rb') as f:
        header = f.read(12)
        magic, version, length = struct.unpack('<III', header)
        assert magic == 0x46546C67, f"Invalid GLB magic in {glb_path}"
        chunk_len, chunk_type = struct.unpack('<II', f.read(8))
        assert chunk_type == 0x4E4F534A, f"First GLB chunk not JSON in {glb_path}"
        gltf = json.loads(f.read(chunk_len).decode('utf-8'))

    ext_req = gltf.get('extensionsRequired', [])
    assert 'KHR_draco_mesh_compression' not in ext_req, f"Draco compression forbidden in {glb_path}"

    node_names = [n.get('name', '') for n in gltf.get('nodes', [])]
    missing = [rn for rn in required_nodes if rn not in node_names]
    assert not missing, f"Missing required nodes in {glb_path}: {missing}"
    assert size_bytes < 8 * 1024 * 1024, f"GLB exceeds 8 MB limit: {size_bytes} bytes"

    return {
        'size_bytes': size_bytes,
        'size_mb': round(size_bytes / (1024 * 1024), 3),
        'nodes': node_names,
        'mesh_count': len(gltf.get('meshes', [])),
        'material_count': len(gltf.get('materials', [])),
        'image_count': len(gltf.get('images', [])),
    }


def main():
    os.makedirs(GLB_DIR, exist_ok=True)
    os.makedirs(TEX_DIR_WEB, exist_ok=True)
    os.makedirs(FBX_DIR, exist_ok=True)
    os.makedirs(TEX_DIR_FBX, exist_ok=True)

    bpy.ops.wm.read_factory_settings(use_empty=True)

    print('[AstroShift Blender Pipeline] Generating procedural PBR textures...')
    imgs = tex_gen.generate_all_textures([TEX_DIR_WEB, TEX_DIR_FBX])
    print(f'[AstroShift Blender Pipeline] Generated {len(imgs)} PBR texture maps.')

    mats = mat_lib.create_material_library(imgs)
    print(f'[AstroShift Blender Pipeline] Built {len(mats)} Principled BSDF materials.')

    report = {}
    for asset_name, builder_fn, req_nodes in ASSET_BUILDERS:
        clear_scene_objects()
        root_obj = builder_fn(mats)
        bpy.context.view_layer.update()

        glb_path = os.path.join(GLB_DIR, f'{asset_name}.glb')
        fbx_path = os.path.join(FBX_DIR, f'{asset_name}.fbx')

        bpy.ops.export_scene.gltf(
            filepath=glb_path,
            export_format='GLB',
            export_yup=True,
            export_apply=True,
            export_texcoords=True,
            export_normals=True,
            export_materials='EXPORT',
            export_image_format='AUTO',
            export_draco_mesh_compression_enable=False,
        )

        bpy.ops.export_scene.fbx(
            filepath=fbx_path,
            path_mode='COPY',
            embed_textures=True,
            apply_scale_options='FBX_SCALE_ALL',
            use_space_transform=True,
            axis_forward='-Z',
            axis_up='Y',
            mesh_smooth_type='FACE',
            use_tspace=True,
        )

        stats = inspect_glb(glb_path, req_nodes)
        fbx_bytes = os.path.getsize(fbx_path)
        stats['fbx_path'] = fbx_path
        stats['fbx_mb'] = round(fbx_bytes / (1024 * 1024), 3)
        report[asset_name] = stats
        print(
            f"[EXPORTED] {asset_name}.glb ({stats['size_mb']} MB, meshes={stats['mesh_count']}, "
            f"mats={stats['material_count']}, imgs={stats['image_count']}) | "
            f"{asset_name}.fbx ({stats['fbx_mb']} MB)"
        )

    # Optional preview render if ASTROSHIFT_PREVIEW_DIR env var is set
    preview_dir = os.environ.get('ASTROSHIFT_PREVIEW_DIR', '')
    if preview_dir:
        os.makedirs(preview_dir, exist_ok=True)
        clear_scene_objects()
        build_ships.build_mothership_aegis(mats)
        # Key Sun + Fill + Rim lighting for full cinematic preview
        sun_data = bpy.data.lights.new('SunKey', type='SUN')
        sun_data.energy = 6.5
        sun_data.color = (1.0, 0.96, 0.88)
        sun_obj = bpy.data.objects.new('SunKey', sun_data)
        bpy.context.collection.objects.link(sun_obj)
        sun_obj.rotation_euler = (0.55, 0.35, -2.3)

        fill_data = bpy.data.lights.new('FillWarm', type='SUN')
        fill_data.energy = 2.0
        fill_data.color = (0.65, 0.82, 1.0)
        fill_obj = bpy.data.objects.new('FillWarm', fill_data)
        bpy.context.collection.objects.link(fill_obj)
        fill_obj.rotation_euler = (-0.6, -0.4, 0.8)

        rim_data = bpy.data.lights.new('RimCyan', type='AREA')
        rim_data.energy = 80000.0
        rim_data.color = (0.35, 0.88, 1.0)
        rim_data.size = 60.0
        rim_obj = bpy.data.objects.new('RimCyan', rim_data)
        bpy.context.collection.objects.link(rim_obj)
        rim_obj.location = (-90, -110, 60)

        cam_data = bpy.data.cameras.new('HeroCam')
        cam_data.lens = 30.0
        cam_data.clip_end = 2500.0
        cam_obj = bpy.data.objects.new('HeroCam', cam_data)
        bpy.context.collection.objects.link(cam_obj)
        cam_obj.location = (175, 130, 68)
        direction = (Vector((0, -2, 0)) - cam_obj.location).normalized()
        cam_obj.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
        bpy.context.scene.camera = cam_obj

        # Subtle space starlight environment for PBR metallic reflections
        world = bpy.data.worlds.new('SpaceWorld')
        bpy.context.scene.world = world
        if world.node_tree is None:
            world.use_nodes = True
        bg = world.node_tree.nodes.get('Background')
        if bg:
            bg.inputs[0].default_value = (0.015, 0.022, 0.042, 1.0)
            bg.inputs[1].default_value = 0.85

        scene = bpy.context.scene
        engines = [e.identifier for e in scene.render.bl_rna.properties['engine'].enum_items]
        scene.render.engine = 'BLENDER_EEVEE' if 'BLENDER_EEVEE' in engines else 'BLENDER_EEVEE_NEXT'
        scene.render.resolution_x = 1280
        scene.render.resolution_y = 720
        scene.render.filepath = os.path.join(preview_dir, 'mothership_aegis_preview.png')
        bpy.ops.render.render(write_still=True)
        print(f"[PREVIEW] Rendered {scene.render.filepath}")

        # Render Planet + Ring + Starfighter preview
        clear_scene_objects()
        sun2_obj = bpy.data.objects.new('SunKey2', sun_data)
        bpy.context.collection.objects.link(sun2_obj)
        sun2_obj.rotation_euler = (0.55, 0.35, -2.3)
        fill2_obj = bpy.data.objects.new('FillWarm2', fill_data)
        bpy.context.collection.objects.link(fill2_obj)
        fill2_obj.rotation_euler = (-0.6, -0.4, 0.8)

        pack_root = build_cosmos.build_planet_orbital_pack(mats)
        for obj in list(pack_root.children):
            if obj.name not in ('Earth_Hero', 'Planetary_Ring'):
                obj.hide_render = True
            elif obj.name == 'Planetary_Ring':
                obj.rotation_euler = (0.35, 0.18, 0.0)
        sf_root = build_ships.build_starfighter_vanguard(mats)
        sf_root.location = (1.65, 1.6, 0.45)
        sf_root.scale = (0.045, 0.045, 0.045)
        sf_root.rotation_euler = (0.15, -0.2, -0.6)

        cam2_obj = bpy.data.objects.new('HeroCam2', cam_data)
        bpy.context.collection.objects.link(cam2_obj)
        cam2_obj.location = (2.8, 3.2, 1.4)
        direction = (Vector((0.2, 0.2, 0.0)) - cam2_obj.location).normalized()
        cam2_obj.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
        scene.camera = cam2_obj
        scene.render.filepath = os.path.join(preview_dir, 'planet_starfighter_preview.png')
        bpy.ops.render.render(write_still=True)
        print(f"[PREVIEW] Rendered {scene.render.filepath}")

    print('ASTROSHIFT_REPORT_JSON:' + json.dumps(report))


if __name__ == '__main__':
    main()

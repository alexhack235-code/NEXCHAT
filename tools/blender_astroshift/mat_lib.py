"""
mat_lib.py — Blender 5.3.0 Principled BSDF Material Library for AstroShift.
Builds PBR materials wired with generated Albedo, Normal, Roughness, Metallic,
and Emissive maps compatible with both glTF 2.0 (.glb) and FBX (.fbx) export.
"""

import bpy


def _get_or_create_mat(name):
    if name in bpy.data.materials:
        mat = bpy.data.materials[name]
    else:
        mat = bpy.data.materials.new(name=name)
    if mat.node_tree is None:
        mat.use_nodes = True
    return mat


def _build_pbr_mat(
    name,
    base_color=(0.5, 0.5, 0.5, 1.0),
    metallic=0.5,
    roughness=0.5,
    specular=0.5,
    emission_color=(0.0, 0.0, 0.0, 1.0),
    emission_strength=0.0,
    alpha=1.0,
    transmission=0.0,
    albedo_img=None,
    normal_img=None,
    rough_img=None,
    metal_img=None,
    emissive_img=None,
    uv_scale=(1.0, 1.0),
    normal_strength=1.0,
    blend_alpha=False,
    use_alpha_from_albedo=False,
):
    mat = _get_or_create_mat(name)
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new('ShaderNodeOutputMaterial')
    out.location = (520, 0)

    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    bsdf.location = (200, 0)
    nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])

    # Blender 5.3 Principled BSDF sockets
    bsdf.inputs['Base Color'].default_value = base_color
    bsdf.inputs['Metallic'].default_value = metallic
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Specular IOR Level'].default_value = specular
    bsdf.inputs['Transmission Weight'].default_value = transmission
    bsdf.inputs['Alpha'].default_value = alpha
    bsdf.inputs['Emission Color'].default_value = emission_color
    bsdf.inputs['Emission Strength'].default_value = emission_strength

    def _add_tex(img, y_pos, non_color=False):
        tex = nt.nodes.new('ShaderNodeTexImage')
        tex.location = (-260, y_pos)
        tex.image = img
        if non_color:
            img.colorspace_settings.name = 'Non-Color'
        return tex

    if albedo_img is not None:
        tex_a = _add_tex(albedo_img, 320, non_color=False)
        nt.links.new(tex_a.outputs['Color'], bsdf.inputs['Base Color'])
        if use_alpha_from_albedo:
            nt.links.new(tex_a.outputs['Alpha'], bsdf.inputs['Alpha'])

    if metal_img is not None:
        tex_m = _add_tex(metal_img, 60, non_color=True)
        nt.links.new(tex_m.outputs['Color'], bsdf.inputs['Metallic'])

    if rough_img is not None:
        tex_r = _add_tex(rough_img, -180, non_color=True)
        nt.links.new(tex_r.outputs['Color'], bsdf.inputs['Roughness'])

    if normal_img is not None:
        tex_n = _add_tex(normal_img, -440, non_color=True)
        nmap = nt.nodes.new('ShaderNodeNormalMap')
        nmap.location = (0, -400)
        nmap.inputs['Strength'].default_value = normal_strength
        nt.links.new(tex_n.outputs['Color'], nmap.inputs['Color'])
        nt.links.new(nmap.outputs['Normal'], bsdf.inputs['Normal'])

    if emissive_img is not None:
        tex_e = _add_tex(emissive_img, -700, non_color=False)
        nt.links.new(tex_e.outputs['Color'], bsdf.inputs['Emission Color'])
        bsdf.inputs['Emission Strength'].default_value = max(1.0, emission_strength)

    if blend_alpha:
        if hasattr(mat, 'blend_method'):
            mat.blend_method = 'BLEND'
        if hasattr(mat, 'surface_render_method'):
            mat.surface_render_method = 'BLENDED'

    return mat


def create_material_library(imgs):
    """Build and return all AstroShift PBR materials keyed by logical name."""
    mats = {}

    mats['hull_armor'] = _build_pbr_mat(
        'M_Hull_Armor',
        metallic=0.62,
        roughness=0.38,
        specular=0.50,
        albedo_img=imgs['hull_capital_albedo'],
        normal_img=imgs['hull_capital_normal'],
        rough_img=imgs['hull_capital_rough'],
        metal_img=imgs['hull_capital_metal'],
        normal_strength=1.2,
    )

    mats['hull_dark_trim'] = _build_pbr_mat(
        'M_Hull_DarkTrim',
        base_color=(0.22, 0.25, 0.30, 1.0),
        metallic=0.68,
        roughness=0.40,
        specular=0.50,
        normal_img=imgs['hull_capital_normal'],
        normal_strength=0.95,
    )

    mats['hull_windows'] = _build_pbr_mat(
        'M_Hull_Windows',
        metallic=0.55,
        roughness=0.32,
        specular=0.50,
        albedo_img=imgs['hull_windows_albedo'],
        normal_img=imgs['hull_capital_normal'],
        emissive_img=imgs['hull_windows_emissive'],
        emission_strength=1.0,
    )

    mats['copper_truss'] = _build_pbr_mat(
        'M_Copper_Truss',
        metallic=0.66,
        roughness=0.34,
        specular=0.50,
        albedo_img=imgs['copper_truss_albedo'],
        normal_img=imgs['copper_truss_normal'],
        rough_img=imgs['copper_truss_rough'],
        normal_strength=1.05,
    )

    mats['biosphere_terrain'] = _build_pbr_mat(
        'M_Biosphere_Terrain',
        metallic=0.04,
        roughness=0.76,
        specular=0.50,
        albedo_img=imgs['biosphere_albedo'],
        normal_img=imgs['biosphere_normal'],
        emissive_img=imgs['biosphere_emissive'],
        emission_strength=0.65,
        normal_strength=1.2,
    )

    mats['glass_canopy'] = _build_pbr_mat(
        'M_Glass_Canopy',
        base_color=(0.70, 0.92, 1.0, 1.0),
        metallic=0.05,
        roughness=0.08,
        specular=0.50,
        alpha=0.22,
        transmission=0.0,
        emission_color=(0.14, 0.46, 0.62, 1.0),
        emission_strength=0.12,
        blend_alpha=True,
    )

    mats['thruster_ion'] = _build_pbr_mat(
        'M_Thruster_Ion',
        base_color=(0.45, 0.88, 1.0, 1.0),
        metallic=0.1,
        roughness=0.15,
        emission_color=(0.35, 0.85, 1.0, 1.0),
        emission_strength=1.0,
    )

    mats['beacon_amber'] = _build_pbr_mat(
        'M_Beacon_Amber',
        base_color=(1.0, 0.72, 0.22, 1.0),
        metallic=0.1,
        roughness=0.2,
        emission_color=(1.0, 0.72, 0.22, 1.0),
        emission_strength=1.0,
    )

    mats['shield_anchor_mat'] = _build_pbr_mat(
        'M_Shield_Anchor',
        base_color=(0.20, 0.90, 1.0, 1.0),
        metallic=0.1,
        roughness=0.12,
        alpha=0.28,
        emission_color=(0.18, 0.82, 1.0, 1.0),
        emission_strength=0.65,
        blend_alpha=True,
    )

    mats['fighter_armor'] = _build_pbr_mat(
        'M_Fighter_Armor',
        metallic=0.68,
        roughness=0.28,
        specular=0.50,
        albedo_img=imgs['fighter_albedo'],
        normal_img=imgs['fighter_normal'],
        rough_img=imgs['fighter_rough'],
        normal_strength=1.15,
    )

    mats['interceptor_crimson'] = _build_pbr_mat(
        'M_Interceptor_Crimson',
        metallic=0.72,
        roughness=0.30,
        specular=0.50,
        albedo_img=imgs['interceptor_albedo'],
        normal_img=imgs['interceptor_normal'],
        emissive_img=imgs['interceptor_emissive'],
        emission_strength=1.0,
    )

    mats['core_red'] = _build_pbr_mat(
        'M_Core_Red',
        base_color=(1.0, 0.16, 0.18, 1.0),
        metallic=0.05,
        roughness=0.15,
        emission_color=(1.0, 0.12, 0.16, 1.0),
        emission_strength=1.0,
    )

    mats['solar_panel'] = _build_pbr_mat(
        'M_Solar_Panel',
        metallic=0.58,
        roughness=0.18,
        specular=0.50,
        albedo_img=imgs['solar_albedo'],
        normal_img=imgs['solar_normal'],
        normal_strength=0.85,
    )

    mats['neutron_core'] = _build_pbr_mat(
        'M_Neutron_Core',
        base_color=(0.75, 0.96, 1.0, 1.0),
        metallic=0.0,
        roughness=0.08,
        emission_color=(0.45, 0.92, 1.0, 1.0),
        emission_strength=1.0,
    )

    mats['neutron_jet'] = _build_pbr_mat(
        'M_Neutron_Jet',
        base_color=(0.35, 0.88, 1.0, 1.0),
        metallic=0.0,
        roughness=0.12,
        alpha=0.52,
        emission_color=(0.32, 0.86, 1.0, 1.0),
        emission_strength=1.0,
        blend_alpha=True,
    )

    mats['neutron_mag_ring'] = _build_pbr_mat(
        'M_Neutron_MagRing',
        base_color=(0.30, 0.78, 1.0, 1.0),
        metallic=0.3,
        roughness=0.22,
        alpha=0.72,
        emission_color=(0.24, 0.74, 1.0, 1.0),
        emission_strength=0.9,
        blend_alpha=True,
    )

    # Planet Materials
    mats['planet_earth'] = _build_pbr_mat(
        'M_Planet_Earth',
        metallic=0.06,
        roughness=0.55,
        specular=0.55,
        albedo_img=imgs['earth_albedo'],
        normal_img=imgs['earth_normal'],
        rough_img=imgs['earth_rough'],
        emissive_img=imgs['earth_emissive'],
        emission_strength=0.85,
        normal_strength=1.3,
    )

    mats['planet_mars'] = _build_pbr_mat(
        'M_Planet_Mars',
        metallic=0.04,
        roughness=0.86,
        specular=0.22,
        albedo_img=imgs['mars_albedo'],
        normal_img=imgs['mars_normal'],
        rough_img=imgs['mars_rough'],
        normal_strength=1.5,
    )

    mats['planet_nebula'] = _build_pbr_mat(
        'M_Planet_Nebula',
        metallic=0.12,
        roughness=0.62,
        specular=0.45,
        albedo_img=imgs['nebula_albedo'],
        normal_img=imgs['nebula_normal'],
        emissive_img=imgs['nebula_emissive'],
        emission_strength=0.9,
        normal_strength=1.35,
    )

    mats['planet_pyros'] = _build_pbr_mat(
        'M_Planet_Pyros',
        metallic=0.18,
        roughness=0.72,
        specular=0.35,
        albedo_img=imgs['pyros_albedo'],
        normal_img=imgs['pyros_normal'],
        emissive_img=imgs['pyros_emissive'],
        emission_strength=1.0,
        normal_strength=1.5,
    )

    mats['planet_cryovela'] = _build_pbr_mat(
        'M_Planet_CryoVela',
        metallic=0.08,
        roughness=0.26,
        specular=0.75,
        albedo_img=imgs['cryovela_albedo'],
        normal_img=imgs['cryovela_normal'],
        emissive_img=imgs['cryovela_emissive'],
        emission_strength=0.8,
        normal_strength=1.3,
    )

    mats['planet_obsidian'] = _build_pbr_mat(
        'M_Planet_Obsidian',
        metallic=0.36,
        roughness=0.48,
        specular=0.62,
        albedo_img=imgs['obsidian_albedo'],
        normal_img=imgs['obsidian_normal'],
        emissive_img=imgs['obsidian_emissive'],
        emission_strength=0.95,
        normal_strength=1.4,
    )

    mats['planet_ring'] = _build_pbr_mat(
        'M_Planet_Ring',
        metallic=0.10,
        roughness=0.52,
        specular=0.50,
        albedo_img=imgs['planet_ring_rgba'],
        blend_alpha=True,
        use_alpha_from_albedo=True,
    )

    mats['asteroid_ore'] = _build_pbr_mat(
        'M_Asteroid_Ore',
        metallic=0.35,
        roughness=0.78,
        specular=0.42,
        albedo_img=imgs['asteroid_albedo'],
        normal_img=imgs['asteroid_normal'],
        rough_img=imgs['asteroid_rough'],
        metal_img=imgs['asteroid_metal'],
        uv_scale=(2.0, 2.0),
        normal_strength=1.6,
    )

    return mats

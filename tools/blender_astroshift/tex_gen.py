"""
tex_gen.py — Procedural PBR Texture Generator for AstroShift: Beyond Earth.
Generates original, high-contrast Albedo, OpenGL Normal, Roughness, Metallic,
and Emissive maps (<= 1024px) via vectorized NumPy math and saves them into
both assets/astroshift/textures/ and tools/blender_astroshift/unity_fbx/textures/.
"""

import os
import math
import numpy as np
import bpy


# ---------------------------------------------------------------------------
# Vectorized Noise & Utility Primitives (100% original procedural math)
# ---------------------------------------------------------------------------

def _hash2(ix, iy, seed=42):
    n = (ix * 374761393 + iy * 668265263 + seed * 1442695041) & 0xFFFFFFFF
    n = (n ^ (n >> 13)) * 1274126177 & 0xFFFFFFFF
    return ((n ^ (n >> 16)) & 0xFFFFFF) / 16777216.0


def value_noise_tileable(h, w, scale_y, scale_x, seed=42):
    """Smooth tileable 2D value noise of resolution (h, w)."""
    gy = np.linspace(0, scale_y, h, endpoint=False)
    gx = np.linspace(0, scale_x, w, endpoint=False)
    yy, xx = np.meshgrid(gy, gx, indexing='ij')

    iy0 = np.floor(yy).astype(np.int64) % scale_y
    ix0 = np.floor(xx).astype(np.int64) % scale_x
    iy1 = (iy0 + 1) % scale_y
    ix1 = (ix0 + 1) % scale_x

    fy = yy - np.floor(yy)
    fx = xx - np.floor(xx)
    # Quintic smoothstep
    sy = fy * fy * fy * (fy * (fy * 6.0 - 15.0) + 10.0)
    sx = fx * fx * fx * (fx * (fx * 6.0 - 15.0) + 10.0)

    v00 = _hash2(ix0, iy0, seed)
    v10 = _hash2(ix1, iy0, seed)
    v01 = _hash2(ix0, iy1, seed)
    v11 = _hash2(ix1, iy1, seed)

    nx0 = v00 + sx * (v10 - v00)
    nx1 = v01 + sx * (v11 - v01)
    return nx0 + sy * (nx1 - nx0)


def fbm_tileable(h, w, base_scale=6, octaves=5, persistence=0.52, seed=42):
    """Tileable multi-octave fractal Brownian motion in [0, 1]."""
    total = np.zeros((h, w), dtype=np.float32)
    amp = 1.0
    norm = 0.0
    for i in range(octaves):
        sy = max(2, int(base_scale * (2 ** i)))
        sx = max(2, int(base_scale * (w / max(1, h)) * (2 ** i)))
        total += amp * value_noise_tileable(h, w, sy, sx, seed + i * 97)
        norm += amp
        amp *= persistence
    return np.clip(total / norm, 0.0, 1.0)


def ridged_fbm_tileable(h, w, base_scale=6, octaves=5, seed=101):
    """Ridged multifractal for mountain ranges, canyons, and tectonic seams."""
    total = np.zeros((h, w), dtype=np.float32)
    amp = 1.0
    norm = 0.0
    for i in range(octaves):
        sy = max(2, int(base_scale * (2 ** i)))
        sx = max(2, int(base_scale * (w / max(1, h)) * (2 ** i)))
        n = value_noise_tileable(h, w, sy, sx, seed + i * 131)
        r = 1.0 - np.abs(n * 2.0 - 1.0)
        r = r * r
        total += amp * r
        norm += amp
        amp *= 0.5
    return np.clip(total / norm, 0.0, 1.0)


def height_to_normal(height, strength=3.5):
    """Convert a [0,1] heightmap to an OpenGL (+Y up) RGB tangent normal map."""
    h_up = np.roll(height, -1, axis=0)
    h_dn = np.roll(height, 1, axis=0)
    h_lf = np.roll(height, 1, axis=1)
    h_rt = np.roll(height, -1, axis=1)

    dx = (h_rt - h_lf) * strength
    dy = (h_dn - h_up) * strength
    nz = np.ones_like(height)

    inv_len = 1.0 / np.sqrt(dx * dx + dy * dy + nz * nz + 1e-8)
    nx = (-dx * inv_len) * 0.5 + 0.5
    ny = (-dy * inv_len) * 0.5 + 0.5
    nz = (nz * inv_len) * 0.5 + 0.5
    return np.stack([nx, ny, nz], axis=-1).astype(np.float32)


def add_craters(h, w, count=55, seed=77, min_r=0.015, max_r=0.075):
    """Stamp procedural impact craters with raised rims onto a [0,1] delta map."""
    rng = np.random.default_rng(seed)
    yy, xx = np.meshgrid(
        np.linspace(0.0, 1.0, h, endpoint=False),
        np.linspace(0.0, 1.0, w, endpoint=False),
        indexing='ij'
    )
    out = np.zeros((h, w), dtype=np.float32)
    for _ in range(count):
        cy = rng.uniform(0.0, 1.0)
        cx = rng.uniform(0.0, 1.0)
        rad = rng.uniform(min_r, max_r)
        # Wrap distance for seamless tiling
        dy = np.abs(yy - cy)
        dy = np.minimum(dy, 1.0 - dy)
        dx = np.abs(xx - cx)
        dx = np.minimum(dx, 1.0 - dx)
        d = np.sqrt(dx * dx + dy * dy) / rad
        bowl = np.where(d < 1.0, -0.55 * (1.0 - d * d), 0.0)
        rim = np.exp(-((d - 1.02) / 0.16) ** 2) * 0.28
        out += (bowl + rim) * rng.uniform(0.5, 1.2)
    return out


def _save_image_to_dirs(name, rgb_or_rgba, dirs, is_data=False, fmt='PNG'):
    """Write a float32 HxWx3 or HxWx4 array into Blender Image and save to disk."""
    h, w, c = rgb_or_rgba.shape
    if c == 3:
        alpha = np.ones((h, w, 1), dtype=np.float32)
        rgba = np.concatenate([rgb_or_rgba, alpha], axis=-1)
    else:
        rgba = rgb_or_rgba

    rgba = np.clip(rgba, 0.0, 1.0).astype(np.float32)
    # Blender image buffers are bottom-to-top and require C-contiguous float32 array
    buf = np.ascontiguousarray(np.flipud(rgba), dtype=np.float32)

    ext = '.jpg' if fmt == 'JPEG' else '.png'
    filename = f"{name}{ext}"

    if name in bpy.data.images:
        bpy.data.images.remove(bpy.data.images[name])

    tmp_name = f"_tmp_{name}"
    if tmp_name in bpy.data.images:
        bpy.data.images.remove(bpy.data.images[tmp_name])

    img = bpy.data.images.new(name=tmp_name, width=w, height=h, alpha=(c == 4), float_buffer=False)
    img.pixels.foreach_set(buf.ravel())
    img.update()

    primary_path = None
    for idx, d in enumerate(dirs):
        os.makedirs(d, exist_ok=True)
        out_path = os.path.join(d, filename)
        img.filepath_raw = out_path
        img.file_format = fmt
        img.save()
        if idx == 0:
            primary_path = out_path

    bpy.data.images.remove(img)
    loaded = bpy.data.images.load(primary_path, check_existing=False)
    loaded.name = name
    if is_data:
        loaded.colorspace_settings.name = 'Non-Color'
    else:
        loaded.colorspace_settings.name = 'sRGB'
    return loaded


# ---------------------------------------------------------------------------
# Sci-Fi Armor Panel Generator (Star Wars Capital Ship Greeble)
# ---------------------------------------------------------------------------

def _generate_panel_grid(size=512, seed=11, layers=4):
    """Recursive rectangular subdivision plate IDs, seam masks, and bevel heights."""
    rng = np.random.default_rng(seed)
    plate_id = np.zeros((size, size), dtype=np.float32)
    seam = np.zeros((size, size), dtype=np.float32)
    height = np.full((size, size), 0.55, dtype=np.float32)

    rects = [(0, 0, size, size)]
    for _ in range(layers):
        next_rects = []
        for (x0, y0, x1, y1) in rects:
            rw, rh = x1 - x0, y1 - y0
            if rw < 32 and rh < 32:
                next_rects.append((x0, y0, x1, y1))
                continue
            split_v = (rw > rh * 1.25) or (rw >= 32 and rng.random() < 0.52)
            if split_v and rw >= 32:
                sx = int(rng.integers(x0 + rw // 4, x1 - rw // 4))
                sx = (sx // 4) * 4
                if x0 + 8 < sx < x1 - 8:
                    next_rects.append((x0, y0, sx, y1))
                    next_rects.append((sx, y0, x1, y1))
                else:
                    next_rects.append((x0, y0, x1, y1))
            elif rh >= 32:
                sy = int(rng.integers(y0 + rh // 4, y1 - rh // 4))
                sy = (sy // 4) * 4
                if y0 + 8 < sy < y1 - 8:
                    next_rects.append((x0, y0, x1, sy))
                    next_rects.append((x0, sy, x1, y1))
                else:
                    next_rects.append((x0, y0, x1, y1))
            else:
                next_rects.append((x0, y0, x1, y1))
        rects = next_rects

    # Fine sub-plates and rivets
    rivets = np.zeros((size, size), dtype=np.float32)
    for (x0, y0, x1, y1) in rects:
        val = rng.uniform(0.15, 0.95)
        h_offset = rng.uniform(0.35, 0.85)
        plate_id[y0:y1, x0:x1] = val
        height[y0:y1, x0:x1] = h_offset
        # 2px dark groove border
        seam[y0:min(size, y0 + 2), x0:x1] = 1.0
        seam[max(0, y1 - 2):y1, x0:x1] = 1.0
        seam[y0:y1, x0:min(size, x0 + 2)] = 1.0
        seam[y0:y1, max(0, x1 - 2):x1] = 1.0
        # Corner rivets
        if (x1 - x0) >= 16 and (y1 - y0) >= 16:
            for ry in (y0 + 5, y1 - 6):
                for rx in (x0 + 5, x1 - 6):
                    if 0 <= ry < size and 0 <= rx < size:
                        rivets[max(0, ry - 1):min(size, ry + 2), max(0, rx - 1):min(size, rx + 2)] = 1.0

    height = height * (1.0 - seam * 0.72) + rivets * 0.18
    return plate_id, seam, rivets, np.clip(height, 0.0, 1.0)


# ---------------------------------------------------------------------------
# Master Texture Generation Entrypoint
# ---------------------------------------------------------------------------

def generate_all_textures(dirs):
    """Generate all AstroShift PBR textures and return a dictionary of Blender images."""
    imgs = {}

    # 1. Capital Ship Hull Plating (512x512)
    s = 512
    pid, seam, rivets, pheight = _generate_panel_grid(s, seed=21, layers=6)
    grime = fbm_tileable(s, s, base_scale=8, octaves=4, seed=303)
    # Longitudinal space-wear streaks
    streaks = fbm_tileable(s, s, base_scale=4, octaves=3, seed=304)
    streaks = 0.65 * streaks + 0.35 * np.mean(streaks, axis=1, keepdims=True)

    base_tone = 0.48 + pid * 0.26 - seam * 0.28 - grime * 0.08 + rivets * 0.14
    # Subtle cool titanium tint with occasional slate-blue armor plates
    blue_shift = np.where(pid > 0.72, 0.05, 0.0)
    r = np.clip(base_tone * 0.94, 0.10, 0.94)
    g = np.clip(base_tone * 0.97 + blue_shift * 0.4, 0.10, 0.95)
    b = np.clip(base_tone * 1.03 + blue_shift, 0.12, 0.97)
    albedo = np.stack([r, g, b], axis=-1)

    norm_map = height_to_normal(pheight * 0.85 + grime * 0.15, strength=4.6)
    rough = np.clip(0.30 + grime * 0.24 + seam * 0.35 - pid * 0.10, 0.18, 0.86)
    metal = np.clip(0.68 - seam * 0.40 - grime * 0.12, 0.20, 0.80)

    imgs['hull_capital_albedo'] = _save_image_to_dirs('hull_capital_Albedo', albedo, dirs, False, 'PNG')
    imgs['hull_capital_normal'] = _save_image_to_dirs('hull_capital_Normal', norm_map, dirs, True, 'PNG')
    imgs['hull_capital_rough'] = _save_image_to_dirs('hull_capital_Roughness', np.stack([rough]*3, -1), dirs, True, 'PNG')
    imgs['hull_capital_metal'] = _save_image_to_dirs('hull_capital_Metallic', np.stack([metal]*3, -1), dirs, True, 'PNG')

    # 2. Hull Windows & Hangar Strips (512x512)
    win_albedo = albedo.copy() * 0.55
    win_emissive = np.zeros((s, s, 3), dtype=np.float32)
    rng = np.random.default_rng(55)
    for row in range(12, s - 12, 18):
        for col in range(6, s - 10, 10):
            if rng.random() < 0.82:
                warm = rng.random() < 0.82
                col_rgb = np.array([1.0, 0.82, 0.42], np.float32) if warm else np.array([0.48, 0.90, 1.0], np.float32)
                intensity = rng.uniform(0.75, 1.0)
                win_emissive[row:row + 7, col:col + 7] = col_rgb * intensity
                win_albedo[row:row + 7, col:col + 7] = col_rgb * 0.95

    imgs['hull_windows_albedo'] = _save_image_to_dirs('hull_windows_Albedo', win_albedo, dirs, False, 'PNG')
    imgs['hull_windows_emissive'] = _save_image_to_dirs('hull_windows_Emissive', win_emissive, dirs, False, 'PNG')

    # 3. Copper/Orange Structural Truss Spine (512x512)
    pid_c, seam_c, _, ph_c = _generate_panel_grid(s, seed=88, layers=4)
    grain_c = fbm_tileable(s, s, base_scale=12, octaves=4, seed=404)
    cop_r = np.clip(0.86 + pid_c * 0.12 - seam_c * 0.30 - grain_c * 0.10, 0.20, 0.99)
    cop_g = np.clip(0.40 + pid_c * 0.12 - seam_c * 0.20 - grain_c * 0.08, 0.10, 0.72)
    cop_b = np.clip(0.14 + pid_c * 0.05 - seam_c * 0.08, 0.04, 0.38)
    imgs['copper_truss_albedo'] = _save_image_to_dirs('copper_truss_Albedo', np.stack([cop_r, cop_g, cop_b], -1), dirs, False, 'PNG')
    imgs['copper_truss_normal'] = _save_image_to_dirs('copper_truss_Normal', height_to_normal(ph_c * 0.8 + grain_c * 0.2, 3.8), dirs, True, 'PNG')
    imgs['copper_truss_rough'] = _save_image_to_dirs('copper_truss_Roughness', np.stack([np.clip(0.28 + grain_c * 0.22 + seam_c * 0.32, 0.15, 0.85)]*3, -1), dirs, True, 'PNG')

    # 4. Biosphere Terrain (512x512)
    bio_n = fbm_tileable(s, s, base_scale=6, octaves=5, seed=505)
    bio_r = ridged_fbm_tileable(s, s, base_scale=5, octaves=4, seed=506)
    river_mask = np.exp(-((bio_r - 0.85) / 0.07) ** 2)
    forest_r = 0.16 + bio_n * 0.22
    forest_g = 0.48 + bio_n * 0.44
    forest_b = 0.10 + bio_n * 0.12
    bio_rgb = np.stack([
        forest_r * (1.0 - river_mask) + 0.14 * river_mask,
        forest_g * (1.0 - river_mask) + 0.62 * river_mask,
        forest_b * (1.0 - river_mask) + 0.78 * river_mask,
    ], axis=-1)
    bio_emissive = np.clip(bio_rgb * 0.55, 0.0, 1.0)
    imgs['biosphere_albedo'] = _save_image_to_dirs('biosphere_Albedo', bio_rgb, dirs, False, 'PNG')
    imgs['biosphere_normal'] = _save_image_to_dirs('biosphere_Normal', height_to_normal(bio_n * 0.8 - river_mask * 0.2, 4.5), dirs, True, 'PNG')
    imgs['biosphere_emissive'] = _save_image_to_dirs('biosphere_Emissive', bio_emissive, dirs, False, 'PNG')

    # 5. Starfighter Vanguard Armor (512x512)
    pid_f, seam_f, _, ph_f = _generate_panel_grid(s, seed=64, layers=5)
    f_tone = 0.56 + pid_f * 0.22 - seam_f * 0.30
    # Squadron cobalt-cyan stripe band
    yy_f = np.linspace(0.0, 1.0, s)[:, None]
    stripe_mask = ((yy_f > 0.42) & (yy_f < 0.48)) | ((yy_f > 0.72) & (yy_f < 0.75))
    f_r = np.where(stripe_mask, 0.14, f_tone * 0.95)
    f_g = np.where(stripe_mask, 0.58, f_tone * 0.97)
    f_b = np.where(stripe_mask, 0.92, f_tone * 1.02)
    imgs['fighter_albedo'] = _save_image_to_dirs('fighter_Albedo', np.stack([f_r, f_g, f_b], -1), dirs, False, 'PNG')
    imgs['fighter_normal'] = _save_image_to_dirs('fighter_Normal', height_to_normal(ph_f, 4.0), dirs, True, 'PNG')
    imgs['fighter_rough'] = _save_image_to_dirs('fighter_Roughness', np.stack([np.clip(0.26 + seam_f * 0.4 + (1.0 - pid_f) * 0.15, 0.15, 0.85)]*3, -1), dirs, True, 'PNG')

    # 6. Enemy Interceptor Crimson/Obsidian Armor (512x512)
    pid_e, seam_e, _, ph_e = _generate_panel_grid(s, seed=99, layers=5)
    crimson_band = (pid_e > 0.68)
    e_r = np.where(crimson_band, 0.62, 0.10 + pid_e * 0.08) * (1.0 - seam_e * 0.6)
    e_g = np.where(crimson_band, 0.06, 0.10 + pid_e * 0.06) * (1.0 - seam_e * 0.6)
    e_b = np.where(crimson_band, 0.10, 0.13 + pid_e * 0.08) * (1.0 - seam_e * 0.6)
    e_emissive = np.zeros((s, s, 3), dtype=np.float32)
    e_emissive[:, :, 0] = np.where(seam_e > 0.5, 0.95, 0.0) * ((pid_e > 0.75).astype(np.float32))
    imgs['interceptor_albedo'] = _save_image_to_dirs('interceptor_Albedo', np.stack([e_r, e_g, e_b], -1), dirs, False, 'PNG')
    imgs['interceptor_normal'] = _save_image_to_dirs('interceptor_Normal', height_to_normal(ph_e, 4.2), dirs, True, 'PNG')
    imgs['interceptor_emissive'] = _save_image_to_dirs('interceptor_Emissive', e_emissive, dirs, False, 'PNG')

    # 7. Solar Photovoltaic Array (512x512)
    yy_s, xx_s = np.meshgrid(np.arange(s), np.arange(s), indexing='ij')
    cell_grid = ((yy_s % 32) < 2) | ((xx_s % 64) < 2)
    fine_bus = ((xx_s % 16) == 0)
    sol_r = np.where(cell_grid, 0.72, np.where(fine_bus, 0.35, 0.04))
    sol_g = np.where(cell_grid, 0.62, np.where(fine_bus, 0.42, 0.12))
    sol_b = np.where(cell_grid, 0.32, np.where(fine_bus, 0.58, 0.38))
    sol_h = np.where(cell_grid, 0.25, 0.80).astype(np.float32)
    imgs['solar_albedo'] = _save_image_to_dirs('solar_Albedo', np.stack([sol_r, sol_g, sol_b], -1), dirs, False, 'PNG')
    imgs['solar_normal'] = _save_image_to_dirs('solar_Normal', height_to_normal(sol_h, 3.0), dirs, True, 'PNG')

    # 8. 6 Hero Planets (1024x512 Equirectangular JPEG/PNG for crisp high-res wrap & compact GLB)
    ph, pw = 512, 1024
    lat = np.linspace(-1.0, 1.0, ph)[:, None]  # -1 south pole, +1 north pole
    abs_lat = np.abs(lat)

    # 8a. Earth_Hero
    e_cont = fbm_tileable(ph, pw, base_scale=4, octaves=6, seed=1001)
    e_mount = ridged_fbm_tileable(ph, pw, base_scale=7, octaves=5, seed=1002)
    e_elev = e_cont * 0.75 + e_mount * 0.25
    sea_lvl = 0.48
    is_land = e_elev > sea_lvl
    ice_cap = abs_lat > (0.83 - e_cont * 0.08)

    # Ocean depth gradient
    ocean_depth = np.clip((sea_lvl - e_elev) / 0.35, 0.0, 1.0)
    oc_r = 0.02 + (1.0 - ocean_depth) * 0.06
    oc_g = 0.10 + (1.0 - ocean_depth) * 0.26
    oc_b = 0.28 + (1.0 - ocean_depth) * 0.32

    # Land biomes (green coastal -> forest -> desert/rock -> snowy peaks)
    land_h = np.clip((e_elev - sea_lvl) / 0.42, 0.0, 1.0)
    humid = fbm_tileable(ph, pw, base_scale=5, octaves=4, seed=1003)
    ld_r = 0.12 + (1.0 - humid) * 0.42 + land_h * 0.30
    ld_g = 0.34 + humid * 0.22 + land_h * 0.14
    ld_b = 0.10 + land_h * 0.18
    # Mountain snow
    snow_mask = np.clip((land_h - 0.65) * 3.5, 0.0, 1.0)
    ld_r = ld_r * (1.0 - snow_mask) + 0.90 * snow_mask
    ld_g = ld_g * (1.0 - snow_mask) + 0.93 * snow_mask
    ld_b = ld_b * (1.0 - snow_mask) + 0.96 * snow_mask

    earth_rgb = np.stack([
        np.where(ice_cap, 0.92, np.where(is_land, ld_r, oc_r)),
        np.where(ice_cap, 0.95, np.where(is_land, ld_g, oc_g)),
        np.where(ice_cap, 0.98, np.where(is_land, ld_b, oc_b)),
    ], axis=-1)
    # Subtle wispy cloud swirls baked slightly or kept clean so Three.js cloud sphere layers cleanly
    earth_h = np.where(is_land, 0.3 + land_h * 0.7, 0.25)
    earth_rough = np.where(ice_cap, 0.45, np.where(is_land, 0.82, 0.14))
    # City lights on coastal plains (fine pinpoint metropolitan networks)
    city_macro = fbm_tileable(ph, pw, base_scale=48, octaves=3, seed=1009)
    rng_city = np.random.default_rng(1010)
    city_sparkle = (rng_city.random((ph, pw)) > 0.45)
    city_mask = is_land & (land_h < 0.30) & (abs_lat < 0.65) & (city_macro > 0.72) & city_sparkle
    earth_emissive = np.zeros((ph, pw, 3), dtype=np.float32)
    earth_emissive[city_mask] = np.array([1.0, 0.78, 0.36], dtype=np.float32) * 0.90

    imgs['earth_albedo'] = _save_image_to_dirs('planet_earth_Albedo', earth_rgb, dirs, False, 'JPEG')
    imgs['earth_normal'] = _save_image_to_dirs('planet_earth_Normal', height_to_normal(earth_h, 5.0), dirs, True, 'PNG')
    imgs['earth_rough'] = _save_image_to_dirs('planet_earth_Roughness', np.stack([earth_rough]*3, -1), dirs, True, 'JPEG')
    imgs['earth_emissive'] = _save_image_to_dirs('planet_earth_Emissive', earth_emissive, dirs, False, 'JPEG')

    # 8b. Mars_Hero
    m_base = fbm_tileable(ph, pw, base_scale=5, octaves=6, seed=2001)
    m_ridge = ridged_fbm_tileable(ph, pw, base_scale=6, octaves=5, seed=2002)
    m_craters = add_craters(ph, pw, count=75, seed=2003)
    m_h = np.clip(m_base * 0.55 + m_ridge * 0.35 + m_craters * 0.35, 0.0, 1.0)
    m_ice = abs_lat > (0.87 - m_base * 0.05)
    mars_rgb = np.stack([
        np.where(m_ice, 0.88, 0.44 + m_h * 0.42),
        np.where(m_ice, 0.85, 0.16 + m_h * 0.22),
        np.where(m_ice, 0.83, 0.08 + m_h * 0.12),
    ], axis=-1)
    imgs['mars_albedo'] = _save_image_to_dirs('planet_mars_Albedo', mars_rgb, dirs, False, 'JPEG')
    imgs['mars_normal'] = _save_image_to_dirs('planet_mars_Normal', height_to_normal(m_h, 6.0), dirs, True, 'PNG')
    imgs['mars_rough'] = _save_image_to_dirs('planet_mars_Roughness', np.stack([np.clip(0.75 + (1.0 - m_h) * 0.2, 0.5, 0.96)]*3, -1), dirs, True, 'JPEG')

    # 8c. Nebula_Hero (Kepler-186f amethyst/cyan world)
    n_base = fbm_tileable(ph, pw, base_scale=5, octaves=6, seed=3001)
    n_vein = ridged_fbm_tileable(ph, pw, base_scale=8, octaves=5, seed=3002)
    n_glow = np.clip((n_vein - 0.72) * 3.8, 0.0, 1.0)
    neb_rgb = np.stack([
        0.22 + n_base * 0.38 + n_glow * 0.18,
        0.09 + n_base * 0.16 + n_glow * 0.65,
        0.38 + n_base * 0.46 + n_glow * 0.55,
    ], axis=-1)
    neb_emissive = np.stack([n_glow * 0.20, n_glow * 0.85, n_glow * 1.0], axis=-1)
    imgs['nebula_albedo'] = _save_image_to_dirs('planet_nebula_Albedo', np.clip(neb_rgb, 0, 1), dirs, False, 'JPEG')
    imgs['nebula_normal'] = _save_image_to_dirs('planet_nebula_Normal', height_to_normal(n_base * 0.6 + n_vein * 0.4, 5.5), dirs, True, 'PNG')
    imgs['nebula_emissive'] = _save_image_to_dirs('planet_nebula_Emissive', np.clip(neb_emissive, 0, 1), dirs, False, 'JPEG')

    # 8d. Pyros_Hero (Volcanic Forge World)
    p_crust = fbm_tileable(ph, pw, base_scale=6, octaves=5, seed=4001)
    p_rift = ridged_fbm_tileable(ph, pw, base_scale=7, octaves=5, seed=4002)
    lava_mask = np.clip((p_rift - 0.66) * 3.2, 0.0, 1.0)
    py_rgb = np.stack([
        0.10 + p_crust * 0.16 + lava_mask * 0.88,
        0.07 + p_crust * 0.08 + (lava_mask ** 1.6) * 0.52,
        0.06 + p_crust * 0.06 + (lava_mask ** 3.0) * 0.14,
    ], axis=-1)
    py_emissive = np.stack([
        lava_mask * 1.0,
        (lava_mask ** 1.5) * 0.45,
        (lava_mask ** 3.0) * 0.08,
    ], axis=-1)
    imgs['pyros_albedo'] = _save_image_to_dirs('planet_pyros_Albedo', np.clip(py_rgb, 0, 1), dirs, False, 'JPEG')
    imgs['pyros_normal'] = _save_image_to_dirs('planet_pyros_Normal', height_to_normal(p_crust * (1.0 - lava_mask * 0.5), 6.0), dirs, True, 'PNG')
    imgs['pyros_emissive'] = _save_image_to_dirs('planet_pyros_Emissive', np.clip(py_emissive, 0, 1), dirs, False, 'JPEG')

    # 8e. CryoVela_Hero (Icy Cryosphere Moon)
    c_ice = fbm_tileable(ph, pw, base_scale=5, octaves=5, seed=5001)
    c_cracks = ridged_fbm_tileable(ph, pw, base_scale=9, octaves=5, seed=5002)
    crack_glow = np.clip((c_cracks - 0.74) * 4.0, 0.0, 1.0)
    cryo_rgb = np.stack([
        0.52 + c_ice * 0.40 - crack_glow * 0.30,
        0.74 + c_ice * 0.22 + crack_glow * 0.10,
        0.88 + c_ice * 0.11 + crack_glow * 0.12,
    ], axis=-1)
    cryo_emissive = np.stack([crack_glow * 0.10, crack_glow * 0.68, crack_glow * 0.95], axis=-1)
    imgs['cryovela_albedo'] = _save_image_to_dirs('planet_cryovela_Albedo', np.clip(cryo_rgb, 0, 1), dirs, False, 'JPEG')
    imgs['cryovela_normal'] = _save_image_to_dirs('planet_cryovela_Normal', height_to_normal(c_ice * 0.5 + c_cracks * 0.5, 5.2), dirs, True, 'PNG')
    imgs['cryovela_emissive'] = _save_image_to_dirs('planet_cryovela_Emissive', np.clip(cryo_emissive, 0, 1), dirs, False, 'JPEG')

    # 8f. Obsidian_Hero (Dark Citadel World)
    o_rock = fbm_tileable(ph, pw, base_scale=6, octaves=5, seed=6001)
    o_craters = add_craters(ph, pw, count=60, seed=6002)
    o_h = np.clip(o_rock * 0.65 + o_craters * 0.4, 0.0, 1.0)
    fortress_macro = fbm_tileable(ph, pw, base_scale=40, octaves=3, seed=6005)
    rng_obs = np.random.default_rng(6006)
    fortress_grid = (fortress_macro > 0.74) & (rng_obs.random((ph, pw)) > 0.40) & (abs_lat < 0.65)
    obs_rgb = np.stack([
        0.06 + o_h * 0.10 + fortress_grid * 0.35,
        0.05 + o_h * 0.09,
        0.09 + o_h * 0.14 + fortress_grid * 0.15,
    ], axis=-1)
    obs_emissive = np.zeros((ph, pw, 3), dtype=np.float32)
    obs_emissive[fortress_grid] = np.array([0.95, 0.18, 0.32], dtype=np.float32)
    imgs['obsidian_albedo'] = _save_image_to_dirs('planet_obsidian_Albedo', np.clip(obs_rgb, 0, 1), dirs, False, 'JPEG')
    imgs['obsidian_normal'] = _save_image_to_dirs('planet_obsidian_Normal', height_to_normal(o_h, 6.2), dirs, True, 'PNG')
    imgs['obsidian_emissive'] = _save_image_to_dirs('planet_obsidian_Emissive', obs_emissive, dirs, False, 'JPEG')

    # 9. Planetary Ring Band (512x128 radial V-axis)
    rh, rw = 128, 512
    v_rad = np.linspace(0.0, 1.0, rh)[:, None]
    bands = (
        0.55
        + 0.25 * np.sin(v_rad * 42.0)
        + 0.15 * np.sin(v_rad * 117.0 + 1.3)
        + 0.10 * np.cos(v_rad * 210.0)
    )
    # Cassini-style gap
    gap1 = 1.0 - 0.88 * np.exp(-((v_rad - 0.62) / 0.045) ** 2)
    gap2 = 1.0 - 0.65 * np.exp(-((v_rad - 0.34) / 0.022) ** 2)
    edge_fade = np.sin(v_rad * np.pi) ** 0.65
    ring_alpha = np.clip(bands * gap1 * gap2 * edge_fade, 0.0, 0.92)
    band_tone = 0.68 + 0.22 * np.sin(v_rad * 28.0) + 0.08 * np.cos(v_rad * 76.0)
    ring_rgb = np.stack([
        np.broadcast_to(band_tone * 1.04, (rh, rw)),
        np.broadcast_to(band_tone * 0.98, (rh, rw)),
        np.broadcast_to(band_tone * 0.90, (rh, rw)),
    ], axis=-1)
    ring_rgba = np.concatenate([np.clip(ring_rgb, 0, 1), np.broadcast_to(ring_alpha, (rh, rw))[..., None]], axis=-1)
    imgs['planet_ring_rgba'] = _save_image_to_dirs('planet_ring_Albedo', ring_rgba, dirs, False, 'PNG')

    # 10. Asteroid Ore Surface (512x512)
    a_rock = fbm_tileable(s, s, base_scale=6, octaves=6, seed=7001)
    a_ridge = ridged_fbm_tileable(s, s, base_scale=8, octaves=4, seed=7002)
    a_craters = add_craters(s, s, count=45, seed=7003)
    a_h = np.clip(a_rock * 0.55 + a_ridge * 0.30 + a_craters * 0.40, 0.0, 1.0)
    ore_vein = np.clip((a_ridge - 0.74) * 4.2, 0.0, 1.0)
    ast_rgb = np.stack([
        0.18 + a_h * 0.22 + ore_vein * 0.58,
        0.16 + a_h * 0.20 + ore_vein * 0.44,
        0.15 + a_h * 0.18 + ore_vein * 0.12,
    ], axis=-1)
    ast_metal = np.clip(0.15 + ore_vein * 0.80, 0.05, 0.95)
    ast_rough = np.clip(0.88 - ore_vein * 0.60 - a_h * 0.12, 0.20, 0.95)
    imgs['asteroid_albedo'] = _save_image_to_dirs('asteroid_Albedo', np.clip(ast_rgb, 0, 1), dirs, False, 'PNG')
    imgs['asteroid_normal'] = _save_image_to_dirs('asteroid_Normal', height_to_normal(a_h, 6.5), dirs, True, 'PNG')
    imgs['asteroid_rough'] = _save_image_to_dirs('asteroid_Roughness', np.stack([ast_rough]*3, -1), dirs, True, 'PNG')
    imgs['asteroid_metal'] = _save_image_to_dirs('asteroid_Metallic', np.stack([ast_metal]*3, -1), dirs, True, 'PNG')

    return imgs

use std::collections::BTreeMap;

use nexium_abi::{PixelColor, PixelCommand, PixelRect, RenderOpcode};
use nexium_hal_gpu::PowerBudgetHint;

#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Transform2D {
    pub translate_x: f32,
    pub translate_y: f32,
    pub scale_x: f32,
    pub scale_y: f32,
    pub opacity: f32,
}

impl Default for Transform2D {
    fn default() -> Self {
        Self {
            translate_x: 0.0,
            translate_y: 0.0,
            scale_x: 1.0,
            scale_y: 1.0,
            opacity: 1.0,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ExternalSurfaceKind {
    AndroidHardwareBuffer = 1,
    IosCvPixelBuffer = 2,
    WinDx12SharedHandle = 3,
    LinuxDmaBuf = 4,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ExternalSurfaceHandle {
    pub kind: ExternalSurfaceKind,
    pub native_handle: u64,
    pub width_px: u32,
    pub height_px: u32,
}

#[derive(Clone, Debug, PartialEq)]
pub enum PixelLayerKind {
    SolidRect,
    RoundedBox { radius_px: f32, border_px: f32, border_color: PixelColor },
    BlurBackdrop { radius_px: f32 },
    ExternalVideo { surface: ExternalSurfaceHandle },
    GlyphRun { glyph_count: u32 },
}

#[derive(Clone, Debug, PartialEq)]
pub struct PixelLayerNode {
    pub id: u64,
    pub rect: PixelRect,
    pub color: PixelColor,
    pub transform: Transform2D,
    pub kind: PixelLayerKind,
}

impl PixelLayerNode {
    pub fn content_hash(&self) -> u64 {
        let mut h: u64 = 0xcbf29ce484222325;
        let mix = |acc: &mut u64, bytes: &[u8]| {
            for &b in bytes {
                *acc ^= b as u64;
                *acc = acc.wrapping_mul(0x100000001b3);
            }
        };
        mix(&mut h, &self.id.to_le_bytes());
        mix(&mut h, &self.rect.x.to_bits().to_le_bytes());
        mix(&mut h, &self.rect.y.to_bits().to_le_bytes());
        mix(&mut h, &self.rect.width.to_bits().to_le_bytes());
        mix(&mut h, &self.rect.height.to_bits().to_le_bytes());
        mix(&mut h, &[self.color.r, self.color.g, self.color.b, self.color.a]);
        mix(&mut h, &self.transform.translate_x.to_bits().to_le_bytes());
        mix(&mut h, &self.transform.translate_y.to_bits().to_le_bytes());
        mix(&mut h, &self.transform.scale_x.to_bits().to_le_bytes());
        mix(&mut h, &self.transform.scale_y.to_bits().to_le_bytes());
        mix(&mut h, &self.transform.opacity.to_bits().to_le_bytes());
        match &self.kind {
            PixelLayerKind::SolidRect => mix(&mut h, b"S"),
            PixelLayerKind::RoundedBox {
                radius_px,
                border_px,
                border_color,
            } => {
                mix(&mut h, b"R");
                mix(&mut h, &radius_px.to_bits().to_le_bytes());
                mix(&mut h, &border_px.to_bits().to_le_bytes());
                mix(&mut h, &[border_color.r, border_color.g, border_color.b, border_color.a]);
            }
            PixelLayerKind::BlurBackdrop { radius_px } => {
                mix(&mut h, b"B");
                mix(&mut h, &radius_px.to_bits().to_le_bytes());
            }
            PixelLayerKind::ExternalVideo { surface } => {
                mix(&mut h, b"V");
                mix(&mut h, &surface.native_handle.to_le_bytes());
            }
            PixelLayerKind::GlyphRun { glyph_count } => {
                mix(&mut h, b"G");
                mix(&mut h, &glyph_count.to_le_bytes());
            }
        }
        h
    }

    pub fn transformed_rect(&self) -> PixelRect {
        PixelRect::new(
            self.rect.x + self.transform.translate_x,
            self.rect.y + self.transform.translate_y,
            self.rect.width * self.transform.scale_x,
            self.rect.height * self.transform.scale_y,
        )
    }
}

#[derive(Clone, Debug, PartialEq)]
pub enum FrameSubmitAction {
    SkipPresent,
    PresentRegions { dirty_rects: Vec<PixelRect> },
}

/// Computes minimal dirty bounding rects between consecutive frames.
/// When zero layers change, returns `SkipPresent` -> 0% idle GPU submission.
#[derive(Default)]
pub struct DamageTracker {
    prev_hashes: BTreeMap<u64, (u64, PixelRect)>,
}

impl DamageTracker {
    pub fn diff_frame(&mut self, nodes: &[PixelLayerNode]) -> FrameSubmitAction {
        let mut next_hashes = BTreeMap::new();
        let mut dirty = Vec::new();

        for node in nodes {
            let hash = node.content_hash();
            let rect = node.transformed_rect();
            next_hashes.insert(node.id, (hash, rect));
            match self.prev_hashes.get(&node.id) {
                Some((prev_hash, prev_rect)) if *prev_hash == hash => {
                    let _ = prev_rect;
                }
                Some((_, prev_rect)) => {
                    dirty.push(prev_rect.union(&rect));
                }
                None => {
                    dirty.push(rect);
                }
            }
        }

        for (old_id, (_, old_rect)) in &self.prev_hashes {
            if !next_hashes.contains_key(old_id) {
                dirty.push(*old_rect);
            }
        }

        self.prev_hashes = next_hashes;
        if dirty.is_empty() {
            FrameSubmitAction::SkipPresent
        } else {
            FrameSubmitAction::PresentRegions { dirty_rects: dirty }
        }
    }
}

/// Analytic signed-distance function for rounded rectangle (exact Inigo Quilez SDF).
#[inline]
pub fn sdf_rounded_rect(px: f32, py: f32, rect: PixelRect, radius: f32) -> f32 {
    let hw = (rect.width * 0.5).max(0.0);
    let hh = (rect.height * 0.5).max(0.0);
    let r = radius.max(0.0).min(hw.min(hh));
    let cx = rect.x + hw;
    let cy = rect.y + hh;
    let qx = (px - cx).abs() - hw + r;
    let qy = (py - cy).abs() - hh + r;
    let outside = (qx.max(0.0).powi(2) + qy.max(0.0).powi(2)).sqrt();
    let inside = qx.max(qy).min(0.0);
    outside + inside - r
}

#[inline]
fn blend_pixel(dst: &mut [u8], src: PixelColor, coverage: f32) {
    let cov = coverage.clamp(0.0, 1.0);
    if cov <= 0.0 || src.a == 0 {
        return;
    }
    let sa = (src.a as f32 / 255.0) * cov;
    let inv = 1.0 - sa;
    dst[0] = ((src.r as f32 * sa + dst[0] as f32 * inv).round()).clamp(0.0, 255.0) as u8;
    dst[1] = ((src.g as f32 * sa + dst[1] as f32 * inv).round()).clamp(0.0, 255.0) as u8;
    dst[2] = ((src.b as f32 * sa + dst[2] as f32 * inv).round()).clamp(0.0, 255.0) as u8;
    let out_a = sa + (dst[3] as f32 / 255.0) * inv;
    dst[3] = ((out_a * 255.0).round()).clamp(0.0, 255.0) as u8;
}

/// CPU/SIMD-friendly reference pixel compositor matching our SDF & Dual-Kawase shaders.
pub struct PixelBuffer {
    pub width: u32,
    pub height: u32,
    pub rgba: Vec<u8>,
}

impl PixelBuffer {
    pub fn new(width: u32, height: u32) -> Self {
        let w = width.max(1);
        let h = height.max(1);
        Self {
            width: w,
            height: h,
            rgba: vec![0u8; (w as usize) * (h as usize) * 4],
        }
    }

    pub fn clear(&mut self, color: PixelColor) {
        for chunk in self.rgba.chunks_exact_mut(4) {
            chunk[0] = color.r;
            chunk[1] = color.g;
            chunk[2] = color.b;
            chunk[3] = color.a;
        }
    }

    pub fn fill_rounded_rect(&mut self, rect: PixelRect, radius_px: f32, fill: PixelColor) {
        let x0 = (rect.x.floor() as i32 - 1).max(0) as u32;
        let y0 = (rect.y.floor() as i32 - 1).max(0) as u32;
        let x1 = ((rect.x + rect.width).ceil() as i32 + 1).min(self.width as i32) as u32;
        let y1 = ((rect.y + rect.height).ceil() as i32 + 1).min(self.height as i32) as u32;
        if x0 >= x1 || y0 >= y1 {
            return;
        }

        for py in y0..y1 {
            let row_off = (py as usize) * (self.width as usize) * 4;
            for px in x0..x1 {
                let d = sdf_rounded_rect(px as f32 + 0.5, py as f32 + 0.5, rect, radius_px);
                let cov = (0.5 - d).clamp(0.0, 1.0);
                if cov > 0.0 {
                    let idx = row_off + (px as usize) * 4;
                    blend_pixel(&mut self.rgba[idx..idx + 4], fill, cov);
                }
            }
        }
    }

    /// Dual-Kawase-style box/tent blur pass over a region; automatically skips under thermal throttling.
    pub fn blur_region(&mut self, rect: PixelRect, radius_px: f32, power: PowerBudgetHint) -> bool {
        if power.throttle_heavy_media || radius_px < 1.0 {
            return false;
        }
        let r = (radius_px.round() as i32).clamp(1, 8);
        let x0 = (rect.x.floor() as i32).clamp(0, self.width as i32);
        let y0 = (rect.y.floor() as i32).clamp(0, self.height as i32);
        let x1 = ((rect.x + rect.width).ceil() as i32).clamp(0, self.width as i32);
        let y1 = ((rect.y + rect.height).ceil() as i32).clamp(0, self.height as i32);
        if x0 >= x1 || y0 >= y1 {
            return false;
        }

        let snapshot = self.rgba.clone();
        let w = self.width as i32;
        for py in y0..y1 {
            for px in x0..x1 {
                let mut acc = [0u32; 4];
                let mut count = 0u32;
                let samples = [
                    (0, 0),
                    (-r, -r),
                    (r, -r),
                    (-r, r),
                    (r, r),
                ];
                for (dx, dy) in samples {
                    let sx = (px + dx).clamp(0, w - 1);
                    let sy = (py + dy).clamp(0, self.height as i32 - 1);
                    let idx = ((sy * w + sx) as usize) * 4;
                    acc[0] += snapshot[idx] as u32;
                    acc[1] += snapshot[idx + 1] as u32;
                    acc[2] += snapshot[idx + 2] as u32;
                    acc[3] += snapshot[idx + 3] as u32;
                    count += 1;
                }
                let out_idx = ((py * w + px) as usize) * 4;
                self.rgba[out_idx] = (acc[0] / count) as u8;
                self.rgba[out_idx + 1] = (acc[1] / count) as u8;
                self.rgba[out_idx + 2] = (acc[2] / count) as u8;
                self.rgba[out_idx + 3] = (acc[3] / count) as u8;
            }
        }
        true
    }

    pub fn execute_commands(&mut self, commands: &[PixelCommand], power: PowerBudgetHint) -> usize {
        let mut executed = 0usize;
        for cmd in commands {
            match cmd.opcode {
                RenderOpcode::Clear => {
                    self.clear(cmd.color);
                    executed += 1;
                }
                RenderOpcode::DrawRect => {
                    self.fill_rounded_rect(cmd.rect, 0.0, cmd.color);
                    executed += 1;
                }
                RenderOpcode::DrawRoundedRect => {
                    self.fill_rounded_rect(cmd.rect, cmd.radius_px, cmd.color);
                    executed += 1;
                }
                RenderOpcode::BlurRegion => {
                    if self.blur_region(cmd.rect, cmd.radius_px, power) {
                        executed += 1;
                    }
                }
                _ => {}
            }
        }
        executed
    }

    pub fn pixel_at(&self, x: u32, y: u32) -> PixelColor {
        if x >= self.width || y >= self.height {
            return PixelColor::TRANSPARENT;
        }
        let idx = ((y as usize) * (self.width as usize) + (x as usize)) * 4;
        PixelColor::rgba(self.rgba[idx], self.rgba[idx + 1], self.rgba[idx + 2], self.rgba[idx + 3])
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn damage_tracker_skips_idle_frames_and_catches_translation() {
        let mut tracker = DamageTracker::default();
        let node = PixelLayerNode {
            id: 1,
            rect: PixelRect::new(10.0, 20.0, 100.0, 40.0),
            color: PixelColor::rgba(0, 255, 136, 255),
            transform: Transform2D::default(),
            kind: PixelLayerKind::RoundedBox {
                radius_px: 12.0,
                border_px: 0.0,
                border_color: PixelColor::TRANSPARENT,
            },
        };

        match tracker.diff_frame(std::slice::from_ref(&node)) {
            FrameSubmitAction::PresentRegions { dirty_rects } => assert_eq!(dirty_rects.len(), 1),
            FrameSubmitAction::SkipPresent => panic!("first frame must present"),
        }

        assert_eq!(
            tracker.diff_frame(std::slice::from_ref(&node)),
            FrameSubmitAction::SkipPresent
        );

        let mut moved = node.clone();
        moved.transform.translate_y = 24.0;
        match tracker.diff_frame(&[moved]) {
            FrameSubmitAction::PresentRegions { dirty_rects } => {
                assert_eq!(dirty_rects[0], PixelRect::new(10.0, 20.0, 100.0, 64.0));
            }
            FrameSubmitAction::SkipPresent => panic!("moved layer must mark union damage"),
        }
    }

    #[test]
    fn sdf_compositor_renders_rounded_rect_and_respects_thermal_blur_throttle() {
        let mut fb = PixelBuffer::new(64, 64);
        let cmds = vec![
            PixelCommand::clear(PixelColor::rgba(10, 15, 20, 255)),
            PixelCommand::rounded_rect(
                PixelRect::new(8.0, 8.0, 48.0, 48.0),
                12.0,
                PixelColor::rgba(0, 220, 130, 255),
            ),
            PixelCommand::blur_region(PixelRect::new(8.0, 8.0, 48.0, 48.0), 4.0),
        ];

        let executed_hot = fb.execute_commands(
            &cmds,
            PowerBudgetHint {
                recommended_fps_cap: 30,
                throttle_heavy_media: true,
                cool_charge_mode: true,
            },
        );
        assert_eq!(executed_hot, 2);
        assert_eq!(fb.pixel_at(32, 32), PixelColor::rgba(0, 220, 130, 255));
        assert_eq!(fb.pixel_at(9, 9), PixelColor::rgba(10, 15, 20, 255));

        let executed_cool = fb.execute_commands(&cmds, PowerBudgetHint::default());
        assert_eq!(executed_cool, 3);
    }
}

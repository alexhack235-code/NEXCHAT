#[inline(always)]
fn clamp_f32(v: f32, min_v: f32, max_v: f32) -> f32 {
    v.max(min_v).min(max_v)
}

pub fn rubber_band_offset(dx: f32, max_pull: f32, knee: f32) -> f32 {
    if dx <= 0.0 || max_pull <= 0.0 {
        return 0.0;
    }
    let k = if knee > 1.0 { knee } else { 54.0 };
    clamp_f32((max_pull * dx) / (dx + k), 0.0, max_pull)
}

pub fn compute_window_bounds(
    total: i32,
    window_size: i32,
    anchor_idx: i32,
    at_bottom: bool,
    extra_before: i32,
    extra_after: i32,
) -> (i32, i32) {
    if total <= 0 {
        return (0, 0);
    }
    let w = if window_size > 1 { window_size } else { 50 };
    let eb = extra_before.max(0);
    let ea = extra_after.max(0);
    if total <= w + eb + ea {
        return (0, total);
    }
    if at_bottom || anchor_idx < 0 || anchor_idx >= total {
        return ((total - (w + eb)).max(0), total);
    }
    let half_before = (w * 6) / 10;
    let half_after = w - half_before;
    let mut start = (anchor_idx - half_before - eb).max(0);
    let mut end = (anchor_idx + half_after + ea).min(total);
    if end - start < w {
        if start == 0 {
            end = (w + ea).min(total);
        } else {
            start = (end - (w + eb)).max(0);
        }
    }
    (start, end)
}

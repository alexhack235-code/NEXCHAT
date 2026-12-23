#![cfg_attr(target_arch = "wasm32", no_std)]

#[cfg(target_arch = "wasm32")]
#[panic_handler]
fn panic_handler(_info: &core::panic::PanicInfo) -> ! {
    loop {}
}

#[derive(Clone, Copy)]
struct SpringState {
    pos: f32,
    vel: f32,
    target: f32,
    stiffness: f32,
    damping: f32,
}

impl SpringState {
    const fn new() -> Self {
        Self {
            pos: 0.0,
            vel: 0.0,
            target: 0.0,
            stiffness: 340.0,
            damping: 28.0,
        }
    }
}

const MAX_SLOTS: usize = 8;
static mut SPRINGS: [SpringState; MAX_SLOTS] = [SpringState::new(); MAX_SLOTS];

// 32 KB zero-GC scratch buffer: [0..16384] input A, [16384..32768] input B / output
const SCRATCH_HALF: usize = 16384;
const SCRATCH_SIZE: usize = SCRATCH_HALF * 2;
static mut SCRATCH_BUF: [u8; SCRATCH_SIZE] = [0u8; SCRATCH_SIZE];

#[inline(always)]
fn clamp_f32(v: f32, min_v: f32, max_v: f32) -> f32 {
    if v < min_v {
        min_v
    } else if v > max_v {
        max_v
    } else {
        v
    }
}

#[inline(always)]
fn abs_f32(v: f32) -> f32 {
    if v < 0.0 { -v } else { v }
}

#[inline(always)]
fn to_ascii_lower(b: u8) -> u8 {
    if b >= b'A' && b <= b'Z' { b + 32 } else { b }
}

/// ABI version tag so JS/telemetry can confirm live Rust WASM execution.
#[no_mangle]
pub extern "C" fn nex_physics_abi_version() -> u32 {
    101
}

#[no_mangle]
pub extern "C" fn wasm_scratch_ptr() -> *mut u8 {
    unsafe { (&raw mut SCRATCH_BUF).cast::<u8>() }
}

#[no_mangle]
pub extern "C" fn wasm_scratch_len() -> u32 {
    SCRATCH_SIZE as u32
}

/// Smooth hyperbolic rubber-band curve approaching `max_pull` without overshoot.
#[no_mangle]
pub extern "C" fn rubber_band_offset(dx: f32, max_pull: f32, knee: f32) -> f32 {
    if dx <= 0.0 || max_pull <= 0.0 {
        return 0.0;
    }
    let k = if knee > 1.0 { knee } else { 54.0 };
    let raw = (max_pull * dx) / (dx + k);
    clamp_f32(raw, 0.0, max_pull)
}

/// Exponential moving-average pointer velocity in px/ms.
#[no_mangle]
pub extern "C" fn velocity_ema(prev_vel: f32, delta_px: f32, dt_ms: f32) -> f32 {
    let dt = if dt_ms > 4.0 { dt_ms } else { 4.0 };
    let inst = delta_px / dt;
    prev_vel * 0.35 + inst * 0.65
}

/// Project natural flick deceleration target after finger lift.
#[no_mangle]
pub extern "C" fn momentum_project(pos: f32, vel_px_ms: f32, decel_rate: f32) -> f32 {
    let rate = if decel_rate > 0.90 && decel_rate < 0.9999 {
        decel_rate
    } else {
        0.994
    };
    let factor = rate / (1.0 - rate);
    pos + (vel_px_ms * 16.667) * (factor * 0.06)
}

/// Configure one of the 8 fixed-memory spring channels.
#[no_mangle]
pub extern "C" fn spring_slot_set(
    slot: u32,
    pos: f32,
    vel: f32,
    target: f32,
    stiffness: f32,
    damping: f32,
) {
    let idx = (slot as usize).min(MAX_SLOTS - 1);
    let safe_stiff = clamp_f32(stiffness, 40.0, 1800.0);
    let safe_damp = clamp_f32(damping, 4.0, 160.0);
    unsafe {
        SPRINGS[idx] = SpringState {
            pos,
            vel,
            target,
            stiffness: safe_stiff,
            damping: safe_damp,
        };
    }
}

/// Update only target/velocity while preserving current spring position for continuous gesture handoff.
#[no_mangle]
pub extern "C" fn spring_slot_retarget(slot: u32, target: f32, add_vel: f32) {
    let idx = (slot as usize).min(MAX_SLOTS - 1);
    unsafe {
        SPRINGS[idx].target = target;
        SPRINGS[idx].vel += add_vel;
    }
}

/// Sub-stepped (4x) semi-implicit Euler harmonic spring step; returns updated position.
#[no_mangle]
pub extern "C" fn spring_slot_step(slot: u32, dt_sec: f32) -> f32 {
    let idx = (slot as usize).min(MAX_SLOTS - 1);
    let clamped_dt = clamp_f32(dt_sec, 0.001, 0.05);
    let sub_dt = clamped_dt * 0.25;
    unsafe {
        let s = &mut SPRINGS[idx];
        for _ in 0..4 {
            let force = (s.target - s.pos) * s.stiffness;
            let drag = s.vel * s.damping;
            s.vel += (force - drag) * sub_dt;
            s.pos += s.vel * sub_dt;
        }
        s.pos
    }
}

#[no_mangle]
pub extern "C" fn spring_slot_vel(slot: u32) -> f32 {
    let idx = (slot as usize).min(MAX_SLOTS - 1);
    unsafe { SPRINGS[idx].vel }
}

#[no_mangle]
pub extern "C" fn spring_slot_is_settled(slot: u32, pos_eps: f32, vel_eps: f32) -> i32 {
    let idx = (slot as usize).min(MAX_SLOTS - 1);
    let p_eps = if pos_eps > 0.0 { pos_eps } else { 0.35 };
    let v_eps = if vel_eps > 0.0 { vel_eps } else { 2.5 };
    unsafe {
        let s = SPRINGS[idx];
        if abs_f32(s.target - s.pos) <= p_eps && abs_f32(s.vel) <= v_eps {
            1
        } else {
            0
        }
    }
}

/// Resolve sticker drawer release height: returns -1.0 to close, max_h on upward flick, or free clamped height.
#[no_mangle]
pub extern "C" fn snap_sheet_target(
    current_h: f32,
    min_h: f32,
    max_h: f32,
    close_threshold: f32,
    vel_y: f32,
    dy: f32,
) -> f32 {
    if current_h < close_threshold || (vel_y < -0.95 && dy < -30.0) {
        return -1.0;
    }
    if vel_y > 0.95 && dy > 30.0 {
        return max_h;
    }
    clamp_f32(current_h, min_h, max_h)
}

/// Deterministic bidirectional chat message window start index.
#[no_mangle]
pub extern "C" fn compute_window_start(
    total: i32,
    window_size: i32,
    anchor_idx: i32,
    at_bottom: i32,
    extra_before: i32,
    extra_after: i32,
) -> i32 {
    if total <= 0 {
        return 0;
    }
    let w = if window_size > 1 { window_size } else { 50 };
    let eb = if extra_before > 0 { extra_before } else { 0 };
    let ea = if extra_after > 0 { extra_after } else { 0 };
    if total <= w + eb + ea {
        return 0;
    }
    if at_bottom != 0 || anchor_idx < 0 || anchor_idx >= total {
        let s = total - (w + eb);
        return if s > 0 { s } else { 0 };
    }
    let half_before = (w * 6) / 10;
    let half_after = w - half_before;
    let mut start = anchor_idx - half_before - eb;
    if start < 0 {
        start = 0;
    }
    let mut end = anchor_idx + half_after + ea;
    if end > total {
        end = total;
    }
    if end - start < w && start > 0 {
        start = end - (w + eb);
        if start < 0 {
            start = 0;
        }
    }
    start
}

/// Deterministic bidirectional chat message window end index (exclusive).
#[no_mangle]
pub extern "C" fn compute_window_end(
    total: i32,
    window_size: i32,
    anchor_idx: i32,
    at_bottom: i32,
    extra_before: i32,
    extra_after: i32,
) -> i32 {
    if total <= 0 {
        return 0;
    }
    let w = if window_size > 1 { window_size } else { 50 };
    let eb = if extra_before > 0 { extra_before } else { 0 };
    let ea = if extra_after > 0 { extra_after } else { 0 };
    if total <= w + eb + ea {
        return total;
    }
    if at_bottom != 0 || anchor_idx < 0 || anchor_idx >= total {
        return total;
    }
    let half_before = (w * 6) / 10;
    let half_after = w - half_before;
    let mut start = anchor_idx - half_before - eb;
    if start < 0 {
        start = 0;
    }
    let mut end = anchor_idx + half_after + ea;
    if end > total {
        end = total;
    }
    if end - start < w && start == 0 {
        end = w + ea;
        if end > total {
            end = total;
        }
    }
    end
}

/// Fast zero-alloc 32-bit FNV-1a hash of `[0..len]` bytes in `SCRATCH_BUF`.
#[no_mangle]
pub extern "C" fn fnv1a_hash32(len: u32) -> u32 {
    let n = (len as usize).min(SCRATCH_HALF);
    let mut hash: u32 = 0x811c9dc5;
    let mut i = 0;
    while i < n {
        let b = unsafe { SCRATCH_BUF[i] };
        hash ^= b as u32;
        hash = hash.wrapping_mul(0x01000193);
        i += 1;
    }
    hash
}

/// Zero-alloc UTF-8 case-insensitive match scorer:
/// haystack `[0..hay_len]`, needle `[SCRATCH_HALF..SCRATCH_HALF+needle_len]`.
/// Returns 100 (exact), 85 (prefix), 60 (substring), 30 (subsequence), or 0.
#[no_mangle]
pub extern "C" fn score_query_match_utf8(hay_len: u32, needle_len: u32) -> i32 {
    let hl = (hay_len as usize).min(SCRATCH_HALF);
    let nl = (needle_len as usize).min(SCRATCH_HALF);
    if nl == 0 {
        return 100;
    }
    if nl > hl {
        return 0;
    }

    unsafe {
        if hl == nl {
            let mut eq = true;
            let mut i = 0;
            while i < nl {
                if to_ascii_lower(SCRATCH_BUF[i]) != to_ascii_lower(SCRATCH_BUF[SCRATCH_HALF + i]) {
                    eq = false;
                    break;
                }
                i += 1;
            }
            if eq {
                return 100;
            }
        }

        let mut prefix = true;
        let mut i = 0;
        while i < nl {
            if to_ascii_lower(SCRATCH_BUF[i]) != to_ascii_lower(SCRATCH_BUF[SCRATCH_HALF + i]) {
                prefix = false;
                break;
            }
            i += 1;
        }
        if prefix {
            return 85;
        }

        let max_start = hl - nl;
        let mut start = 1;
        while start <= max_start {
            let mut matched = true;
            let mut j = 0;
            while j < nl {
                if to_ascii_lower(SCRATCH_BUF[start + j]) != to_ascii_lower(SCRATCH_BUF[SCRATCH_HALF + j]) {
                    matched = false;
                    break;
                }
                j += 1;
            }
            if matched {
                return 60;
            }
            start += 1;
        }

        let mut ni = 0;
        let mut hi = 0;
        while hi < hl && ni < nl {
            if to_ascii_lower(SCRATCH_BUF[hi]) == to_ascii_lower(SCRATCH_BUF[SCRATCH_HALF + ni]) {
                ni += 1;
            }
            hi += 1;
        }
        if ni == nl { 30 } else { 0 }
    }
}

/// Downsample up to 4096 f32 audio samples stored at `SCRATCH_BUF[0..]` into `bar_count` (<= 256)
/// quantized peak heights (12..100 u8) written to `SCRATCH_BUF[SCRATCH_HALF..]`.
#[no_mangle]
pub extern "C" fn downsample_waveform_peaks(sample_count: u32, bar_count: u32) -> u32 {
    let max_samples = SCRATCH_HALF / 4;
    let sc = (sample_count as usize).min(max_samples);
    let bc = (bar_count as usize).clamp(1, 256);
    if sc == 0 {
        let mut b = 0;
        while b < bc {
            unsafe { SCRATCH_BUF[SCRATCH_HALF + b] = 16; }
            b += 1;
        }
        return bc as u32;
    }

    let ptr_f32 = unsafe { (&raw const SCRATCH_BUF).cast::<f32>() };
    let mut b = 0;
    while b < bc {
        let s0 = (b * sc) / bc;
        let mut s1 = ((b + 1) * sc) / bc;
        if s1 <= s0 {
            s1 = (s0 + 1).min(sc);
        }
        let mut peak = 0.0_f32;
        let mut i = s0;
        while i < s1 {
            let v = abs_f32(unsafe { *ptr_f32.add(i) });
            if v > peak {
                peak = v;
            }
            i += 1;
        }
        let scaled = (clamp_f32(peak, 0.0, 1.0) * 88.0 + 12.0) as u8;
        unsafe { SCRATCH_BUF[SCRATCH_HALF + b] = scaled; }
        b += 1;
    }
    bc as u32
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_rubber_band_and_window() {
        assert_eq!(rubber_band_offset(-5.0, 72.0, 54.0), 0.0);
        let mid = rubber_band_offset(54.0, 72.0, 54.0);
        assert!(mid > 35.0 && mid < 37.0);
        assert_eq!(compute_window_start(120, 50, 70, 0, 0, 0), 40);
        assert_eq!(compute_window_end(120, 50, 70, 0, 0, 0), 90);
    }

    #[test]
    fn test_spring_converges_cleanly() {
        spring_slot_set(0, 60.0, 0.0, 0.0, 360.0, 30.0);
        for _ in 0..90 {
            spring_slot_step(0, 1.0 / 60.0);
        }
        assert_eq!(spring_slot_is_settled(0, 0.5, 3.0), 1);
    }
}

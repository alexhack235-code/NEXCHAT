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
    104
}

#[no_mangle]
pub extern "C" fn wasm_scratch_ptr() -> *mut u8 {
    (&raw mut SCRATCH_BUF).cast::<u8>()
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

    let ptr_f32 = (&raw const SCRATCH_BUF).cast::<f32>();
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

// ─── Zero-GC Packed CSR + Prefix Binary-Search Index (25k–50k+ Stickers) ───
const MAX_STICKER_POSTINGS: usize = 262_144;
const CSR_BUCKETS: usize = 36 * 36; // [a-z0-9] x [a-z0-9] + fallback bucket 1296
const CSR_TOTAL: usize = CSR_BUCKETS + 1;

static mut POSTING_KEYS: [u64; MAX_STICKER_POSTINGS] = [0u64; MAX_STICKER_POSTINGS];
static mut POSTING_RANKS: [u32; MAX_STICKER_POSTINGS] = [0u32; MAX_STICKER_POSTINGS];
static mut POSTING_SLOTS: [u16; MAX_STICKER_POSTINGS] = [0u16; MAX_STICKER_POSTINGS];
static mut CSR_START: [u32; CSR_TOTAL] = [0u32; CSR_TOTAL];
static mut CSR_END: [u32; CSR_TOTAL] = [0u32; CSR_TOTAL];
static mut PREFIX_COUNT: usize = 0;
static mut PREFIX_SORTED: bool = false;

#[inline(always)]
fn char_bucket_36(b: u8) -> usize {
    if b >= b'a' && b <= b'z' {
        (b - b'a') as usize
    } else if b >= b'A' && b <= b'Z' {
        (b - b'A') as usize
    } else if b >= b'0' && b <= b'9' {
        26 + (b - b'0') as usize
    } else {
        36
    }
}

#[inline(always)]
fn csr_bucket_for_key(key: u64) -> usize {
    let c0 = char_bucket_36(((key >> 56) & 0xff) as u8);
    let c1 = char_bucket_36(((key >> 48) & 0xff) as u8);
    if c0 < 36 && c1 < 36 {
        c0 * 36 + c1
    } else {
        CSR_BUCKETS
    }
}

#[inline(always)]
fn pack_lower_prefix_u64(ptr: *const u8, len: usize) -> u64 {
    let n = len.min(8);
    let mut acc: u64 = 0;
    let mut i = 0;
    while i < n {
        let b = to_ascii_lower(unsafe { *ptr.add(i) });
        acc |= (b as u64) << ((7 - i) * 8);
        i += 1;
    }
    acc
}

#[inline(always)]
unsafe fn posting_less_at(i: usize, j_key: u64, j_rank: u32, j_slot: u16) -> bool {
    let ki = POSTING_KEYS[i];
    if ki != j_key {
        return ki < j_key;
    }
    let ri = POSTING_RANKS[i];
    if ri != j_rank {
        return ri > j_rank;
    }
    POSTING_SLOTS[i] < j_slot
}

#[inline(always)]
unsafe fn posting_swap(a: usize, b: usize) {
    if a == b {
        return;
    }
    let tk = POSTING_KEYS[a];
    let tr = POSTING_RANKS[a];
    let ts = POSTING_SLOTS[a];
    POSTING_KEYS[a] = POSTING_KEYS[b];
    POSTING_RANKS[a] = POSTING_RANKS[b];
    POSTING_SLOTS[a] = POSTING_SLOTS[b];
    POSTING_KEYS[b] = tk;
    POSTING_RANKS[b] = tr;
    POSTING_SLOTS[b] = ts;
}

unsafe fn sift_down(mut root: usize, end: usize) {
    loop {
        let child = root * 2 + 1;
        if child >= end {
            break;
        }
        let mut max_idx = root;
        if posting_less_at(max_idx, POSTING_KEYS[child], POSTING_RANKS[child], POSTING_SLOTS[child]) {
            max_idx = child;
        }
        let right = child + 1;
        if right < end
            && posting_less_at(max_idx, POSTING_KEYS[right], POSTING_RANKS[right], POSTING_SLOTS[right])
        {
            max_idx = right;
        }
        if max_idx == root {
            break;
        }
        posting_swap(root, max_idx);
        root = max_idx;
    }
}

unsafe fn sort_range_heapsort(n: usize) {
    if n <= 1 {
        return;
    }
    let mut start = n / 2;
    while start > 0 {
        start -= 1;
        sift_down(start, n);
    }
    let mut end = n;
    while end > 1 {
        end -= 1;
        posting_swap(0, end);
        sift_down(0, end);
    }
}

#[no_mangle]
pub extern "C" fn sticker_index_reset() {
    unsafe {
        PREFIX_COUNT = 0;
        PREFIX_SORTED = false;
        let mut b = 0usize;
        while b < CSR_TOTAL {
            CSR_START[b] = 0;
            CSR_END[b] = 0;
            b += 1;
        }
    }
}

/// Indexes all words (`len >= 2`, prefixes `2..=8`) from UTF-8 tags stored in `SCRATCH_BUF[0..tags_len]`.
#[no_mangle]
pub extern "C" fn sticker_index_add(slot: u32, is_fav: u32, recent_score: u32, tags_len: u32) -> u32 {
    let tl = (tags_len as usize).min(SCRATCH_HALF);
    if slot >= 65535 || tl < 2 {
        return unsafe { PREFIX_COUNT as u32 };
    }
    let mut local_keys = [0u64; 32];
    let mut local_n = 0usize;

    let mut i = 0usize;
    while i < tl {
        let b = unsafe { to_ascii_lower(SCRATCH_BUF[i]) };
        let is_tok = (b >= b'a' && b <= b'z') || (b >= b'0' && b <= b'9') || b == b'_' || b == b'-';
        if !is_tok {
            i += 1;
            continue;
        }
        let start = i;
        while i < tl {
            let c = unsafe { to_ascii_lower(SCRATCH_BUF[i]) };
            let ok = (c >= b'a' && c <= b'z') || (c >= b'0' && c <= b'9') || c == b'_' || c == b'-';
            if !ok {
                break;
            }
            i += 1;
        }
        let tok_len = i - start;
        if tok_len >= 2 {
            let max_end = tok_len.min(8);
            let mut end = 2usize;
            while end <= max_end {
                let mut k: u64 = 0;
                let mut j = 0usize;
                while j < end {
                    let ch = unsafe { to_ascii_lower(SCRATCH_BUF[start + j]) };
                    k |= (ch as u64) << ((7 - j) * 8);
                    j += 1;
                }
                let mut dup = false;
                let mut d = 0usize;
                while d < local_n {
                    if local_keys[d] == k {
                        dup = true;
                        break;
                    }
                    d += 1;
                }
                if !dup {
                    if local_n < local_keys.len() {
                        local_keys[local_n] = k;
                        local_n += 1;
                    }
                    unsafe {
                        if PREFIX_COUNT < MAX_STICKER_POSTINGS {
                            let exact_bonus = if end == tok_len { 40u32 } else { (end as u32) * 3 };
                            let fav_bits = if is_fav != 0 { 1u32 << 28 } else { 0 };
                            let rec_bits = (recent_score.min(4095)) << 16;
                            POSTING_KEYS[PREFIX_COUNT] = k;
                            POSTING_RANKS[PREFIX_COUNT] = fav_bits | rec_bits | exact_bonus;
                            POSTING_SLOTS[PREFIX_COUNT] = slot as u16;
                            PREFIX_COUNT += 1;
                            PREFIX_SORTED = false;
                        }
                    }
                }
                end += 1;
            }
        }
    }
    unsafe { PREFIX_COUNT as u32 }
}

fn ensure_prefix_sorted() {
    unsafe {
        if PREFIX_SORTED {
            return;
        }
        let n = PREFIX_COUNT;
        let mut b = 0usize;
        while b < CSR_TOTAL {
            CSR_START[b] = 0;
            CSR_END[b] = 0;
            b += 1;
        }
        if n > 1 {
            sort_range_heapsort(n);
        }
        // Build O(1) 2-char CSR directory across sorted array
        let mut idx = 0usize;
        while idx < n {
            let bucket = csr_bucket_for_key(POSTING_KEYS[idx]);
            let start = idx as u32;
            let k2 = POSTING_KEYS[idx] >> 48;
            while idx < n && (POSTING_KEYS[idx] >> 48) == k2 && csr_bucket_for_key(POSTING_KEYS[idx]) == bucket {
                idx += 1;
            }
            if bucket < CSR_BUCKETS {
                CSR_START[bucket] = start;
                CSR_END[bucket] = idx as u32;
            } else {
                if CSR_END[CSR_BUCKETS] == 0 {
                    CSR_START[CSR_BUCKETS] = start;
                }
                CSR_END[CSR_BUCKETS] = idx as u32;
            }
        }
        PREFIX_SORTED = true;
    }
}

#[no_mangle]
pub extern "C" fn sticker_index_commit() -> u32 {
    ensure_prefix_sorted();
    unsafe { PREFIX_COUNT as u32 }
}

/// Queries packed prefix in `SCRATCH_BUF[0..prefix_len]` via O(1) CSR 2-char bucket + O(log K) binary search.
#[no_mangle]
pub extern "C" fn sticker_index_query(prefix_len: u32, offset: u32, limit: u32) -> u32 {
    let plen = (prefix_len as usize).min(16);
    if plen < 2 {
        return 0;
    }
    ensure_prefix_sorted();
    let capped = plen.min(8);
    let key = pack_lower_prefix_u64((&raw const SCRATCH_BUF).cast::<u8>(), capped);

    let bucket = csr_bucket_for_key(key);
    let (mut lo, mut hi) = if bucket < CSR_BUCKETS {
        unsafe { (CSR_START[bucket] as usize, CSR_END[bucket] as usize) }
    } else {
        unsafe { (0usize, PREFIX_COUNT) }
    };
    if lo >= hi {
        return 0;
    }

    let bucket_end = hi;
    while lo < hi {
        let mid = lo + ((hi - lo) >> 1);
        let mk = unsafe { POSTING_KEYS[mid] };
        if mk < key {
            lo = mid + 1;
        } else {
            hi = mid;
        }
    }

    let lim = (limit as usize).clamp(1, 30);
    let mut cursor = lo.saturating_add(offset as usize);
    let mut written = 0usize;
    let out_u16 = unsafe { (&raw mut SCRATCH_BUF).cast::<u8>().add(SCRATCH_HALF).cast::<u16>() };
    while cursor < bucket_end && written < lim {
        let mk = unsafe { POSTING_KEYS[cursor] };
        if mk != key {
            break;
        }
        unsafe {
            *out_u16.add(written) = POSTING_SLOTS[cursor];
        }
        written += 1;
        cursor += 1;
    }
    written as u32
}

/// Exponential-decay inertial velocity step for smooth low-end scroll coasting.
#[no_mangle]
pub extern "C" fn step_scroll_inertial_frame(vel: f32, dt_sec: f32, friction: f32) -> f32 {
    let dt = clamp_f32(dt_sec, 0.001, 0.05);
    let damp = clamp_f32(1.0 - friction * dt, 0.0, 0.999);
    let next = vel * damp;
    if abs_f32(next) < 0.02 { 0.0 } else { next }
}

/// Zero-allocation O(1) fixed-height virtual windowing slice written to SCRATCH_BUF[SCRATCH_HALF..] as [start, end, top_px, bottom_px].
#[no_mangle]
pub extern "C" fn compute_virtual_slice_px(
    scroll_top: f32,
    viewport_h: f32,
    item_h: f32,
    total_items: u32,
    overscan: u32,
) -> u32 {
    let out_u32 = unsafe { (&raw mut SCRATCH_BUF).cast::<u8>().add(SCRATCH_HALF).cast::<u32>() };
    if total_items == 0 || item_h <= 1.0 || viewport_h <= 0.0 {
        unsafe {
            *out_u32 = 0;
            *out_u32.add(1) = 0;
            *out_u32.add(2) = 0;
            *out_u32.add(3) = 0;
        }
        return 0;
    }
    let st = if scroll_top < 0.0 { 0.0 } else { scroll_top };
    let first_vis = (st / item_h) as u32;
    let vis_count = ((viewport_h / item_h) as u32).saturating_add(2);
    let start = first_vis.saturating_sub(overscan).min(total_items);
    let end = first_vis.saturating_add(vis_count).saturating_add(overscan).min(total_items);
    let item_u = item_h as u32;
    let top_px = start.saturating_mul(item_u);
    let bottom_px = total_items.saturating_sub(end).saturating_mul(item_u);
    unsafe {
        *out_u32 = start;
        *out_u32.add(1) = end;
        *out_u32.add(2) = top_px;
        *out_u32.add(3) = bottom_px;
    }
    end.saturating_sub(start)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_packed_sticker_prefix_and_25k_scale() {
        // Run sequentially in one test since linear-memory SCRATCH_BUF is single-threaded in WASM
        sticker_index_reset();
        let tags0 = b"smile happy yellow";
        let tags1 = b"smirk cool sunglasses";
        let tags2 = b"fire lit hot";
        unsafe {
            SCRATCH_BUF[..tags0.len()].copy_from_slice(tags0);
            sticker_index_add(10, 0, 2, tags0.len() as u32);
            SCRATCH_BUF[..tags1.len()].copy_from_slice(tags1);
            sticker_index_add(11, 1, 1, tags1.len() as u32);
            SCRATCH_BUF[..tags2.len()].copy_from_slice(tags2);
            sticker_index_add(12, 0, 9, tags2.len() as u32);
        }
        sticker_index_commit();
        let q = b"smi";
        unsafe { SCRATCH_BUF[..q.len()].copy_from_slice(q); }
        let cnt = sticker_index_query(q.len() as u32, 0, 15);
        assert_eq!(cnt, 2);
        let s0 = unsafe { *((&raw const SCRATCH_BUF[SCRATCH_HALF]).cast::<u16>()) };
        let s1 = unsafe { *((&raw const SCRATCH_BUF[SCRATCH_HALF]).cast::<u16>().add(1)) };
        assert_eq!(s0, 11);
        assert_eq!(s1, 10);

        sticker_index_reset();
        for i in 0..25_000u32 {
            let tag: &[u8] = match i % 5 {
                0 => b"smile happy joy",
                1 => b"smirk cool swag",
                2 => b"fire lit hot",
                3 => b"love heart adore",
                _ => b"lol haha funny",
            };
            unsafe { SCRATCH_BUF[..tag.len()].copy_from_slice(tag); }
            sticker_index_add(i, if i == 24_995 { 1 } else { 0 }, i % 30, tag.len() as u32);
        }
        let postings = sticker_index_commit();
        assert!(postings >= 150_000);
        unsafe { SCRATCH_BUF[..q.len()].copy_from_slice(q); }
        let page0 = sticker_index_query(q.len() as u32, 0, 20);
        let first_slot = unsafe { *((&raw const SCRATCH_BUF[SCRATCH_HALF]).cast::<u16>()) };
        assert_eq!(page0, 20);
        assert_eq!(first_slot, 24_995);

        let page1 = sticker_index_query(q.len() as u32, 20, 15);
        let page1_first = unsafe { *((&raw const SCRATCH_BUF[SCRATCH_HALF]).cast::<u16>()) };
        assert_eq!(page1, 15);
        assert_eq!(page1_first, 596);
    }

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

    #[test]
    fn test_virtual_slice_px_and_inertial() {
        let count = compute_virtual_slice_px(740.0, 600.0, 74.0, 120, 4);
        let out = unsafe { core::slice::from_raw_parts((&raw const SCRATCH_BUF[SCRATCH_HALF]).cast::<u32>(), 4) };
        assert_eq!(out[0], 6);
        assert_eq!(out[1], 24);
        assert_eq!(count, 18);
        assert_eq!(out[2], 6 * 74);
        assert_eq!(out[3], (120 - 24) * 74);
        assert!(step_scroll_inertial_frame(12.0, 0.016, 4.0) < 12.0);
        assert_eq!(step_scroll_inertial_frame(0.01, 0.016, 4.0), 0.0);
    }
}

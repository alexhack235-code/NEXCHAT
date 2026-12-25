use std::ffi::{CStr, CString};
use std::os::raw::{c_char, c_float, c_int, c_longlong, c_uint, c_ulonglong};

use crate::{abi, crypto, hal_gpu, journal, layout, power, sticker_trie, text};

fn cstr_to_str<'a>(ptr: *const c_char) -> &'a str {
    if ptr.is_null() {
        return "";
    }
    unsafe { CStr::from_ptr(ptr).to_str().unwrap_or("") }
}

fn into_c_string(s: &str) -> *mut c_char {
    let clean = if s.as_bytes().contains(&0) {
        s.replace('\0', "")
    } else {
        s.to_string()
    };
    CString::new(clean)
        .unwrap_or_else(|_| CString::new("").unwrap())
        .into_raw()
}

#[no_mangle]
pub extern "C" fn nexium_engine_version() -> *mut c_char {
    into_c_string("NEXIUM-ENGINE-1.0.0")
}

#[no_mangle]
pub unsafe extern "C" fn nexium_free_string(ptr: *mut c_char) {
    if !ptr.is_null() {
        drop(CString::from_raw(ptr));
    }
}

#[no_mangle]
pub extern "C" fn nexium_sha256_hex(input: *const c_char) -> *mut c_char {
    let s = cstr_to_str(input);
    let digest = crypto::sha256_bytes(s.as_bytes());
    into_c_string(&crypto::hex_encode(&digest))
}

#[no_mangle]
pub extern "C" fn nexium_seal_envelope(
    plaintext: *const c_char,
    key_hex: *const c_char,
    aad: *const c_char,
) -> *mut c_char {
    let sealed = crypto::seal_hex(cstr_to_str(plaintext), cstr_to_str(key_hex), cstr_to_str(aad));
    into_c_string(&sealed)
}

#[no_mangle]
pub extern "C" fn nexium_open_envelope(
    packet_hex: *const c_char,
    key_hex: *const c_char,
    aad: *const c_char,
) -> *mut c_char {
    match crypto::open_hex(cstr_to_str(packet_hex), cstr_to_str(key_hex), cstr_to_str(aad)) {
        Ok(pt) => into_c_string(&pt),
        Err(err) => into_c_string(err),
    }
}

#[no_mangle]
pub extern "C" fn nexium_journal_init(vault_dir: *const c_char) -> c_int {
    journal::init(cstr_to_str(vault_dir))
}

#[no_mangle]
pub extern "C" fn nexium_journal_append(
    vault_dir: *const c_char,
    chat_id: *const c_char,
    msg_id: *const c_char,
    payload_json: *const c_char,
    ttl_ms: c_longlong,
) -> c_int {
    journal::append(
        cstr_to_str(vault_dir),
        cstr_to_str(chat_id),
        cstr_to_str(msg_id),
        cstr_to_str(payload_json),
        ttl_ms as i64,
    )
}

#[no_mangle]
pub extern "C" fn nexium_journal_read_window_json(
    vault_dir: *const c_char,
    chat_id: *const c_char,
    limit: c_int,
) -> *mut c_char {
    let json = journal::read_window_json(cstr_to_str(vault_dir), cstr_to_str(chat_id), limit);
    into_c_string(&json)
}

#[no_mangle]
pub extern "C" fn nexium_journal_delete_message(
    vault_dir: *const c_char,
    chat_id: *const c_char,
    msg_id: *const c_char,
) -> c_int {
    journal::delete_message(cstr_to_str(vault_dir), cstr_to_str(chat_id), cstr_to_str(msg_id))
}

#[no_mangle]
pub extern "C" fn nexium_journal_purge_expired(vault_dir: *const c_char) -> c_int {
    journal::purge_expired(cstr_to_str(vault_dir))
}

#[no_mangle]
pub extern "C" fn nexium_journal_wipe_all(vault_dir: *const c_char) -> c_int {
    journal::wipe_all(cstr_to_str(vault_dir))
}

#[no_mangle]
pub extern "C" fn nexium_sticker_trie_clear() {
    sticker_trie::with_global_trie(|t| t.clear());
}

#[no_mangle]
pub extern "C" fn nexium_sticker_trie_insert(
    id: *const c_char,
    tags_csv: *const c_char,
    is_fav: c_int,
    recent_score: c_int,
) {
    sticker_trie::with_global_trie(|t| {
        t.insert(
            cstr_to_str(id),
            cstr_to_str(tags_csv),
            is_fav != 0,
            recent_score.max(0) as u32,
        );
    });
}

#[no_mangle]
pub extern "C" fn nexium_sticker_trie_query_json(
    prefix: *const c_char,
    offset: c_int,
    limit: c_int,
) -> *mut c_char {
    let json = sticker_trie::with_global_trie(|t| {
        let ids = t.query_prefix(cstr_to_str(prefix), offset.max(0) as usize, limit.max(1) as usize);
        let mut out = String::from("[");
        for (i, id) in ids.iter().enumerate() {
            if i > 0 {
                out.push(',');
            }
            out.push('"');
            out.push_str(&id.replace('\\', "\\\\").replace('"', "\\\""));
            out.push('"');
        }
        out.push(']');
        out
    });
    into_c_string(&json)
}

#[no_mangle]
pub extern "C" fn nexium_eval_power_policy_json(
    ac_online: c_int,
    battery_pct: c_int,
    temp_deci_c: c_int,
    vault_dir: *const c_char,
) -> *mut c_char {
    let pct = battery_pct.clamp(0, 255) as u8;
    let d = power::evaluate_and_maintain(cstr_to_str(vault_dir), ac_online != 0, pct, temp_deci_c);
    into_c_string(&power::policy_to_json(&d, "nexium-c-ffi"))
}

#[no_mangle]
pub extern "C" fn nexium_abi_version() -> c_uint {
    abi::NEXIUM_ABI_VERSION
}

#[no_mangle]
pub extern "C" fn nexium_gpu_step_vsync_json(
    vsync_ns: c_ulonglong,
    hardware_hz: c_int,
    ac_online: c_int,
    battery_pct: c_int,
    temp_deci_c: c_int,
) -> *mut c_char {
    let pct = battery_pct.clamp(0, 255) as u8;
    let pwr = power::evaluate_policy(ac_online != 0, pct, temp_deci_c);
    let mut pacer = hal_gpu::VsyncPacer::new(hardware_hz.clamp(24, 240) as u32, 30, 120);
    let decision = pacer.begin_vsync(
        vsync_ns,
        hal_gpu::PowerBudgetHint {
            recommended_fps_cap: pwr.recommended_fps_cap,
            throttle_heavy_media: pwr.throttle_heavy_media,
            cool_charge_mode: pwr.cool_charge_mode,
        },
    );
    let backend = hal_gpu::GpuBackendKind::default_for_host().name();
    let vsync = hal_gpu::VSyncSignalKind::default_for_host().name();
    let json = format!(
        "{{\"backend\":\"{}\",\"vsyncSignal\":\"{}\",\"effectiveHz\":{},\"frameBudgetNs\":{},\"nextDeadlineNs\":{},\"allowBlurPasses\":{}}}",
        backend,
        vsync,
        decision.effective_hz,
        decision.frame_budget_ns,
        decision.next_deadline_ns,
        decision.allow_blur_passes
    );
    into_c_string(&json)
}

#[no_mangle]
pub extern "C" fn nexium_text_shape_paragraph_json(
    input_ptr: *const c_char,
    max_width_px: c_float,
    font_size_px: c_float,
    rtl_base: c_int,
) -> *mut c_char {
    let fs = if font_size_px > 4.0 { font_size_px } else { 15.0 };
    let metrics = text::FontMetrics {
        font_size_px: fs,
        line_height_px: (fs * 1.35).round(),
        ascent_px: (fs * 0.92).round(),
    };
    let dir = if rtl_base != 0 {
        text::ScriptDirection::Rtl
    } else {
        text::ScriptDirection::Ltr
    };
    let shaped = text::shape_and_wrap_paragraph(cstr_to_str(input_ptr), max_width_px, metrics, dir);
    let glyph_count: usize = shaped.lines.iter().map(|l| l.glyphs.len()).sum();
    let json = format!(
        "{{\"lineCount\":{},\"glyphCount\":{},\"maxWidthPx\":{:.2},\"totalHeightPx\":{:.2}}}",
        shaped.lines.len(),
        glyph_count,
        shaped.max_width_px,
        shaped.total_height_px
    );
    into_c_string(&json)
}

#[no_mangle]
pub extern "C" fn nexium_layout_virtual_slice_json(
    item_count: c_int,
    item_height_px: c_float,
    scroll_y: c_float,
    viewport_h: c_float,
    overscan_px: c_float,
) -> *mut c_char {
    let n = item_count.clamp(0, 100_000) as usize;
    let h = if item_height_px > 1.0 { item_height_px } else { 64.0 };
    let heights = vec![h; n];
    let slice = layout::compute_virtual_slots(&heights, scroll_y, viewport_h, overscan_px);
    let json = format!(
        "{{\"startIndex\":{},\"endIndex\":{},\"visibleCount\":{},\"totalContentHeight\":{:.2}}}",
        slice.start_index,
        slice.end_index,
        slice.visible_items.len(),
        slice.total_content_height
    );
    into_c_string(&json)
}

use std::ffi::{CStr, CString};
use std::os::raw::{c_char, c_int, c_longlong};

use crate::{crypto, journal, power, sticker_trie};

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

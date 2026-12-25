#![allow(non_snake_case)]

use std::ffi::{CStr, CString};
use std::os::raw::{c_char, c_int, c_long, c_void};

use nexium_engine::{crypto, journal, power};

// ============================================================================
// Minimal Zero-Dependency Android JNI FFI Layer (matches NDK jni.h vtable)
// ============================================================================
type JInt = i32;
type JLong = i64;
type JBoolean = u8;
type JObject = *mut c_void;
type JClass = JObject;
type JString = JObject;

#[repr(C)]
pub struct JNINativeInterface {
    reserved0: *const c_void,
    reserved1: *const c_void,
    reserved2: *const c_void,
    reserved3: *const c_void,
    _pad: [*const c_void; 163],
    new_string_utf: unsafe extern "C" fn(*mut *const JNINativeInterface, *const c_char) -> JString,
    _pad2: [*const c_void; 1],
    get_string_utf_chars: unsafe extern "C" fn(*mut *const JNINativeInterface, JString, *mut JBoolean) -> *const c_char,
    release_string_utf_chars: unsafe extern "C" fn(*mut *const JNINativeInterface, JString, *const c_char),
}

type JNIEnv = *mut *const JNINativeInterface;

unsafe fn jstring_to_string(env: JNIEnv, js: JString) -> Option<String> {
    if env.is_null() || js.is_null() {
        return None;
    }
    let funcs = &**env;
    let ptr = (funcs.get_string_utf_chars)(env, js, std::ptr::null_mut());
    if ptr.is_null() {
        return None;
    }
    let out = CStr::from_ptr(ptr).to_string_lossy().into_owned();
    (funcs.release_string_utf_chars)(env, js, ptr);
    Some(out)
}

unsafe fn string_to_jstring(env: JNIEnv, s: &str) -> JString {
    if env.is_null() {
        return std::ptr::null_mut();
    }
    let funcs = &**env;
    let sanitized = if s.as_bytes().contains(&0) {
        s.replace('\0', "")
    } else {
        s.to_string()
    };
    let cstr = CString::new(sanitized).unwrap_or_else(|_| CString::new("").unwrap());
    (funcs.new_string_utf)(env, cstr.as_ptr())
}

// ============================================================================
// JNI Exports for com.nexchat.app.NexNativeCorePlugin -> crates/nexium_engine
// ============================================================================
#[no_mangle]
pub unsafe extern "C" fn Java_com_nexchat_app_NexNativeCorePlugin_nativeGetRustCoreVersion(
    env: JNIEnv,
    _clazz: JClass,
) -> JString {
    string_to_jstring(env, "NEXIUM-RUST-ANDROID-1.1.0-SHARED")
}

#[no_mangle]
pub unsafe extern "C" fn Java_com_nexchat_app_NexNativeCorePlugin_nativeSha256Hex(
    env: JNIEnv,
    _clazz: JClass,
    j_input: JString,
) -> JString {
    let input = jstring_to_string(env, j_input).unwrap_or_default();
    let digest = crypto::sha256_bytes(input.as_bytes());
    string_to_jstring(env, &crypto::hex_encode(&digest))
}

#[no_mangle]
pub unsafe extern "C" fn Java_com_nexchat_app_NexNativeCorePlugin_nativeSealLocalEnvelope(
    env: JNIEnv,
    _clazz: JClass,
    j_plaintext: JString,
    j_key_hex: JString,
    j_aad: JString,
) -> JString {
    let pt = jstring_to_string(env, j_plaintext).unwrap_or_default();
    let key_hex = jstring_to_string(env, j_key_hex).unwrap_or_default();
    let aad = jstring_to_string(env, j_aad).unwrap_or_default();
    let sealed = crypto::seal_hex(&pt, &key_hex, &aad);
    string_to_jstring(env, &sealed)
}

#[no_mangle]
pub unsafe extern "C" fn Java_com_nexchat_app_NexNativeCorePlugin_nativeOpenLocalEnvelope(
    env: JNIEnv,
    _clazz: JClass,
    j_packet_hex: JString,
    j_key_hex: JString,
    j_aad: JString,
) -> JString {
    let pkt_hex = jstring_to_string(env, j_packet_hex).unwrap_or_default();
    let key_hex = jstring_to_string(env, j_key_hex).unwrap_or_default();
    let aad = jstring_to_string(env, j_aad).unwrap_or_default();
    match crypto::open_hex(&pkt_hex, &key_hex, &aad) {
        Ok(pt) => string_to_jstring(env, &pt),
        Err(err) => string_to_jstring(env, err),
    }
}

#[no_mangle]
pub unsafe extern "C" fn Java_com_nexchat_app_NexNativeCorePlugin_nativeJournalInit(
    env: JNIEnv,
    _clazz: JClass,
    j_vault_dir: JString,
) -> JInt {
    let dir = jstring_to_string(env, j_vault_dir).unwrap_or_default();
    journal::init(&dir)
}

#[no_mangle]
pub unsafe extern "C" fn Java_com_nexchat_app_NexNativeCorePlugin_nativeJournalAppend(
    env: JNIEnv,
    _clazz: JClass,
    j_vault_dir: JString,
    j_chat_id: JString,
    j_msg_id: JString,
    j_payload_json: JString,
    j_ttl_ms: JLong,
) -> JInt {
    let dir = jstring_to_string(env, j_vault_dir).unwrap_or_default();
    let chat_id = jstring_to_string(env, j_chat_id).unwrap_or_default();
    let msg_id = jstring_to_string(env, j_msg_id).unwrap_or_default();
    let payload = jstring_to_string(env, j_payload_json).unwrap_or_default();
    journal::append(&dir, &chat_id, &msg_id, &payload, j_ttl_ms)
}

#[no_mangle]
pub unsafe extern "C" fn Java_com_nexchat_app_NexNativeCorePlugin_nativeJournalReadWindowJson(
    env: JNIEnv,
    _clazz: JClass,
    j_vault_dir: JString,
    j_chat_id: JString,
    j_limit: JInt,
) -> JString {
    let dir = jstring_to_string(env, j_vault_dir).unwrap_or_default();
    let chat_id = jstring_to_string(env, j_chat_id).unwrap_or_default();
    let out = journal::read_window_json(&dir, &chat_id, j_limit);
    string_to_jstring(env, &out)
}

#[no_mangle]
pub unsafe extern "C" fn Java_com_nexchat_app_NexNativeCorePlugin_nativeJournalDeleteMessage(
    env: JNIEnv,
    _clazz: JClass,
    j_vault_dir: JString,
    j_chat_id: JString,
    j_msg_id: JString,
) -> JInt {
    let dir = jstring_to_string(env, j_vault_dir).unwrap_or_default();
    let chat_id = jstring_to_string(env, j_chat_id).unwrap_or_default();
    let msg_id = jstring_to_string(env, j_msg_id).unwrap_or_default();
    journal::delete_message(&dir, &chat_id, &msg_id)
}

#[no_mangle]
pub unsafe extern "C" fn Java_com_nexchat_app_NexNativeCorePlugin_nativeJournalPurgeExpired(
    env: JNIEnv,
    _clazz: JClass,
    j_vault_dir: JString,
) -> JInt {
    let dir = jstring_to_string(env, j_vault_dir).unwrap_or_default();
    journal::purge_expired(&dir)
}

#[no_mangle]
pub unsafe extern "C" fn Java_com_nexchat_app_NexNativeCorePlugin_nativeJournalWipeAll(
    env: JNIEnv,
    _clazz: JClass,
    j_vault_dir: JString,
) -> JInt {
    let dir = jstring_to_string(env, j_vault_dir).unwrap_or_default();
    journal::wipe_all(&dir)
}

#[no_mangle]
pub unsafe extern "C" fn Java_com_nexchat_app_NexNativeCorePlugin_nativeEvaluatePowerAndMaintain(
    env: JNIEnv,
    _clazz: JClass,
    j_vault_dir: JString,
    j_ac_online: JInt,
    j_battery_pct: JInt,
    j_temp_deci_c: JInt,
) -> JString {
    let dir = jstring_to_string(env, j_vault_dir).unwrap_or_default();
    let pct = j_battery_pct.clamp(0, 255) as u8;
    let d = power::evaluate_and_maintain(&dir, j_ac_online != 0, pct, j_temp_deci_c);
    string_to_jstring(env, &power::policy_to_json(&d, "android-rust-arm64"))
}

const _: Option<c_int> = None;
const _: Option<c_long> = None;

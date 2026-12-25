use std::env;
use std::fs;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Component, Path, PathBuf};
use std::sync::{mpsc, Arc, Mutex};
use std::thread;
use std::time::Duration;

use crate::{abi, crypto, hal_gpu, journal, power, sticker_trie};

fn ct_eq(a: &str, b: &str) -> bool {
    let ab = a.as_bytes();
    let bb = b.as_bytes();
    if ab.len() != bb.len() || ab.is_empty() {
        return false;
    }
    let mut diff = 0u8;
    for i in 0..ab.len() {
        diff |= ab[i] ^ bb[i];
    }
    diff == 0
}

fn load_active_manifest() -> abi::EngineManifestConfig {
    if let Ok(raw) = fs::read_to_string("nexium.toml") {
        return abi::EngineManifestConfig::parse_toml_subset(&raw);
    }
    abi::EngineManifestConfig::nexchat_default()
}

fn is_allowed_origin(manifest: &abi::EngineManifestConfig, origin: &str, port: u16) -> bool {
    manifest.allows_origin(origin, port)
}

fn inject_token_meta(html_bytes: &[u8], token: &str) -> Vec<u8> {
    let html = String::from_utf8_lossy(html_bytes);
    let meta = format!("<meta name=\"nex-native-token\" content=\"{}\">", token);
    if let Some(pos) = html.find("<head>") {
        let mut out = String::with_capacity(html.len() + meta.len() + 8);
        out.push_str(&html[..pos + 6]);
        out.push_str(&meta);
        out.push_str(&html[pos + 6..]);
        return out.into_bytes();
    }
    if let Some(pos) = html.find("<HEAD>") {
        let mut out = String::with_capacity(html.len() + meta.len() + 8);
        out.push_str(&html[..pos + 6]);
        out.push_str(&meta);
        out.push_str(&html[pos + 6..]);
        return out.into_bytes();
    }
    let mut out = meta.into_bytes();
    out.extend_from_slice(html_bytes);
    out
}

pub struct CpuHardwareSnapshot {
    pub arch: &'static str,
    pub pid: u32,
    pub cpu_cores: u32,
    pub sse2: bool,
    pub neon: bool,
    pub aes_ni: bool,
    pub avx: bool,
    pub avx2: bool,
    pub total_ram_mb: u64,
    pub avail_ram_mb: u64,
    pub memory_load_pct: u32,
    pub page_size_bytes: u32,
    pub rdtsc: u64,
    pub tier: &'static str,
    pub recommended_low_end: bool,
}

pub trait HostBridge: Send + Sync + 'static {
    fn platform_name(&self) -> &'static str;
    fn rust_core_version(&self) -> &'static str;
    fn c_core_version(&self) -> &'static str;
    fn audit_tag(&self) -> &'static str;
    fn vault_dir(&self) -> String;
    fn query_cpu_profile(&self) -> CpuHardwareSnapshot;
    fn set_foreground_boost(&self, active: bool) -> i32;
    fn trim_working_set(&self) -> bool;
    fn compute_waveform_peaks(&self, samples: &[f32], bar_count: usize) -> Vec<i32>;
    fn query_power_status(&self) -> power::PowerStatusSnapshot;
    fn launch_app_window(&self, url: &str, vault_dir: &str);
}

pub fn classify_tier(total_ram_mb: u64, cpu_cores: u32) -> (&'static str, bool) {
    if (total_ram_mb > 0 && total_ram_mb <= 6144) || cpu_cores <= 4 {
        ("low", true)
    } else if total_ram_mb >= 14000 && cpu_cores >= 8 {
        ("flagship", false)
    } else {
        ("mid", false)
    }
}

pub fn resolve_dist_dir(explicit: Option<&str>) -> Option<PathBuf> {
    if let Some(p) = explicit {
        let d = PathBuf::from(p);
        if d.join("index.html").exists() {
            return Some(d);
        }
    }
    if let Ok(exe) = env::current_exe() {
        if let Some(dir) = exe.parent() {
            let sibling_dist = dir.join("dist");
            if sibling_dist.join("index.html").exists() {
                return Some(sibling_dist);
            }
            if let Some(parent2) = dir.parent().and_then(|p| p.parent()) {
                let p_dist = parent2.join("dist");
                if p_dist.join("index.html").exists() {
                    return Some(p_dist);
                }
            }
        }
    }
    if let Ok(cwd) = env::current_dir() {
        let d = cwd.join("dist");
        if d.join("index.html").exists() {
            return Some(d);
        }
    }
    None
}

pub fn mime_for_path(p: &Path) -> &'static str {
    match p.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase().as_str() {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "wasm" => "application/wasm",
        "json" | "webmanifest" => "application/json; charset=utf-8",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "ico" => "image/x-icon",
        "woff2" => "font/woff2",
        "mp3" => "audio/mpeg",
        "ogg" | "opus" => "audio/ogg",
        "mp4" => "video/mp4",
        _ => "application/octet-stream",
    }
}

pub fn sanitize_rel_path(url_path: &str) -> Option<PathBuf> {
    let raw = url_path.split('?').next().unwrap_or("/");
    let trimmed = if raw == "/" { "index.html" } else { raw.trim_start_matches('/') };
    let mut out = PathBuf::new();
    for comp in Path::new(trimmed).components() {
        match comp {
            Component::Normal(seg) => out.push(seg),
            Component::CurDir => {}
            _ => return None,
        }
    }
    Some(out)
}

pub fn json_escape(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 8);
    for ch in s.chars() {
        match ch {
            '\\' => out.push_str("\\\\"),
            '"' => out.push_str("\\\""),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => {}
            c => out.push(c),
        }
    }
    out
}

fn find_top_level_key(body: &str, key: &str) -> Option<usize> {
    let bytes = body.as_bytes();
    let needle = key.as_bytes();
    let mut i = 0usize;
    let mut depth = 0i32;
    let mut in_str = false;
    let mut escape = false;
    while i < bytes.len() {
        let b = bytes[i];
        if in_str {
            if escape {
                escape = false;
            } else if b == b'\\' {
                escape = true;
            } else if b == b'"' {
                in_str = false;
            }
            i += 1;
            continue;
        }
        match b {
            b'{' | b'[' => {
                depth += 1;
                i += 1;
            }
            b'}' | b']' => {
                depth -= 1;
                i += 1;
            }
            b'"' => {
                if depth == 1 {
                    let start = i + 1;
                    let end = start + needle.len();
                    if end < bytes.len()
                        && &bytes[start..end] == needle
                        && bytes[end] == b'"'
                    {
                        let mut j = end + 1;
                        while j < bytes.len() && bytes[j].is_ascii_whitespace() {
                            j += 1;
                        }
                        if j < bytes.len() && bytes[j] == b':' {
                            return Some(j + 1);
                        }
                    }
                }
                in_str = true;
                i += 1;
            }
            _ => i += 1,
        }
    }
    None
}

pub fn extract_json_str(body: &str, key: &str) -> Option<String> {
    let val_start = find_top_level_key(body, key)?;
    let after = body[val_start..].trim_start();
    if !after.starts_with('"') {
        return None;
    }
    let mut chars = after[1..].chars();
    let mut out = String::new();
    while let Some(c) = chars.next() {
        if c == '"' {
            return Some(out);
        }
        if c == '\\' {
            if let Some(esc) = chars.next() {
                match esc {
                    'n' => out.push('\n'),
                    'r' => out.push('\r'),
                    't' => out.push('\t'),
                    '"' => out.push('"'),
                    '\\' => out.push('\\'),
                    '/' => out.push('/'),
                    'u' => {
                        let hex: String = chars.by_ref().take(4).collect();
                        if hex.len() == 4 {
                            if let Ok(code) = u32::from_str_radix(&hex, 16) {
                                if let Some(ch) = char::from_u32(code) {
                                    out.push(ch);
                                }
                            }
                        }
                    }
                    other => out.push(other),
                }
            }
        } else {
            out.push(c);
        }
    }
    None
}

pub fn extract_json_i64(body: &str, key: &str) -> Option<i64> {
    let val_start = find_top_level_key(body, key)?;
    let after = body[val_start..].trim_start();
    let digits: String = after
        .chars()
        .take_while(|c| c.is_ascii_digit() || *c == '-')
        .collect();
    digits.parse::<i64>().ok()
}

pub fn extract_json_bool(body: &str, key: &str) -> Option<bool> {
    let val_start = find_top_level_key(body, key)?;
    let after = body[val_start..].trim_start();
    if after.starts_with("true") {
        Some(true)
    } else if after.starts_with("false") {
        Some(false)
    } else {
        None
    }
}

pub fn extract_json_f32_array(body: &str, key: &str) -> Vec<f32> {
    let Some(val_start) = find_top_level_key(body, key) else { return Vec::new(); };
    let after = body[val_start..].trim_start();
    let Some(start) = after.find('[') else { return Vec::new(); };
    let Some(end) = after[start..].find(']') else { return Vec::new(); };
    let inner = &after[start + 1..start + end];
    inner
        .split(',')
        .take(4096)
        .filter_map(|s| s.trim().parse::<f32>().ok())
        .collect()
}

fn send_response(
    stream: &mut TcpStream,
    status: &str,
    content_type: &str,
    body: &[u8],
    cors_origin: Option<&str>,
) {
    let cors_hdr = if let Some(origin) = cors_origin {
        format!(
            "Access-Control-Allow-Origin: {}\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type, X-Nex-Native-Token\r\nVary: Origin\r\n",
            origin
        )
    } else {
        "Vary: Origin\r\n".to_string()
    };
    let hdr = format!(
        "HTTP/1.1 {}\r\nContent-Type: {}\r\nContent-Length: {}\r\n{}X-Content-Type-Options: nosniff\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n",
        status,
        content_type,
        body.len(),
        cors_hdr
    );
    let _ = stream.write_all(hdr.as_bytes());
    let _ = stream.write_all(body);
}

pub fn handle_native_api(
    bridge: &dyn HostBridge,
    path: &str,
    body: &str,
    vault_dir: &str,
    cached_sse2: bool,
    cached_neon: bool,
) -> (&'static str, String) {
    match path {
        "/__nex_native/capabilities" => {
            let cpu = bridge.query_cpu_profile();
            let json = format!(
                "{{\"ready\":true,\"platform\":\"{}\",\"cCoreLoaded\":true,\"rustCoreLoaded\":true,\"asmLoaded\":true,\"neonEnabled\":{},\"sse2Enabled\":{},\"avx2Enabled\":{},\"aesNiEnabled\":{},\"rustCoreVersion\":\"{}\",\"cCoreVersion\":\"{}\",\"vaultDir\":\"{}\",\"telemetry\":{{\"arch\":\"{}\",\"pid\":{},\"cpuCores\":{},\"totalRamMb\":{},\"availRamMb\":{},\"memoryLoadPct\":{},\"pageSizeBytes\":{},\"tier\":\"{}\",\"recommendedLowEnd\":{}}}}}",
                bridge.platform_name(),
                cpu.neon,
                cpu.sse2,
                cpu.avx2,
                cpu.aes_ni,
                bridge.rust_core_version(),
                bridge.c_core_version(),
                json_escape(vault_dir),
                cpu.arch,
                cpu.pid,
                cpu.cpu_cores,
                cpu.total_ram_mb,
                cpu.avail_ram_mb,
                cpu.memory_load_pct,
                cpu.page_size_bytes,
                cpu.tier,
                cpu.recommended_low_end
            );
            ("200 OK", json)
        }
        "/__nex_native/cpu-profile" | "/__nex_native/telemetry" => {
            let cpu = bridge.query_cpu_profile();
            let json = format!(
                "{{\"arch\":\"{}\",\"pid\":{},\"cpuCores\":{},\"sse2\":{},\"neon\":{},\"aesNi\":{},\"avx\":{},\"avx2\":{},\"totalRamMb\":{},\"availRamMb\":{},\"memoryLoadPct\":{},\"pageSizeBytes\":{},\"rdtsc\":{},\"tier\":\"{}\",\"recommendedLowEnd\":{}}}",
                cpu.arch,
                cpu.pid,
                cpu.cpu_cores,
                cpu.sse2,
                cpu.neon,
                cpu.aes_ni,
                cpu.avx,
                cpu.avx2,
                cpu.total_ram_mb,
                cpu.avail_ram_mb,
                cpu.memory_load_pct,
                cpu.page_size_bytes,
                cpu.rdtsc,
                cpu.tier,
                cpu.recommended_low_end
            );
            ("200 OK", json)
        }
        "/__nex_native/boost-priority" => {
            let active = extract_json_bool(body, "active").unwrap_or(true);
            let cls = bridge.set_foreground_boost(active);
            ("200 OK", format!("{{\"appliedClass\":{},\"active\":{}}}", cls, active))
        }
        "/__nex_native/trim-memory" => {
            let trimmed = bridge.trim_working_set();
            let purged = journal::purge_expired(vault_dir);
            ("200 OK", format!("{{\"trimmed\":{},\"purged\":{}}}", trimmed, purged))
        }
        "/__nex_native/power-status" => {
            let snap = bridge.query_power_status();
            let decision = power::evaluate_and_maintain(
                vault_dir,
                snap.charging,
                snap.battery_pct,
                snap.temp_deci_c,
            );
            if decision.allow_maintenance {
                let _ = bridge.trim_working_set();
            }
            ("200 OK", power::policy_to_json(&decision, snap.source))
        }
        "/__nex_native/sha256" => {
            let input = extract_json_str(body, "input").unwrap_or_default();
            let hash = crypto::hex_encode(&crypto::sha256_bytes(input.as_bytes()));
            ("200 OK", format!("{{\"hash\":\"{}\"}}", hash))
        }
        "/__nex_native/seal" => {
            let pt = extract_json_str(body, "plaintext").unwrap_or_default();
            let key_hex = extract_json_str(body, "keyHex").unwrap_or_default();
            let aad = extract_json_str(body, "aad").unwrap_or_else(|| "nexchat-v1".to_string());
            if key_hex.is_empty() {
                return ("400 Bad Request", "{\"error\":\"keyHex required\"}".to_string());
            }
            let pkt = crypto::seal_hex(&pt, &key_hex, &aad);
            ("200 OK", format!("{{\"packetHex\":\"{}\"}}", pkt))
        }
        "/__nex_native/open" => {
            let pkt = extract_json_str(body, "packetHex").unwrap_or_default();
            let key_hex = extract_json_str(body, "keyHex").unwrap_or_default();
            let aad = extract_json_str(body, "aad").unwrap_or_else(|| "nexchat-v1".to_string());
            match crypto::open_hex(&pkt, &key_hex, &aad) {
                Ok(pt) => ("200 OK", format!("{{\"plaintext\":\"{}\"}}", json_escape(&pt))),
                Err(e) => ("400 Bad Request", format!("{{\"error\":\"{}\"}}", e)),
            }
        }
        "/__nex_native/journal/append" => {
            let chat_id = extract_json_str(body, "chatId").unwrap_or_default();
            let msg_id = extract_json_str(body, "msgId").unwrap_or_default();
            let payload = extract_json_str(body, "payloadJson").unwrap_or_else(|| "{}".to_string());
            let ttl_ms = extract_json_i64(body, "ttlMs").unwrap_or(7 * 24 * 3600 * 1000);
            let ok = journal::append(vault_dir, &chat_id, &msg_id, &payload, ttl_ms) >= 0;
            ("200 OK", format!("{{\"ok\":{}}}", ok))
        }
        "/__nex_native/journal/read" => {
            let chat_id = extract_json_str(body, "chatId").unwrap_or_default();
            let limit = extract_json_i64(body, "limit").unwrap_or(50) as i32;
            let items = journal::read_window_json(vault_dir, &chat_id, limit);
            ("200 OK", format!("{{\"items\":{}}}", items))
        }
        "/__nex_native/journal/delete" => {
            let chat_id = extract_json_str(body, "chatId").unwrap_or_default();
            let msg_id = extract_json_str(body, "msgId").unwrap_or_default();
            let removed = journal::delete_message(vault_dir, &chat_id, &msg_id);
            ("200 OK", format!("{{\"removed\":{}}}", removed))
        }
        "/__nex_native/journal/purge" => {
            let purged = journal::purge_expired(vault_dir);
            ("200 OK", format!("{{\"purged\":{}}}", purged))
        }
        "/__nex_native/journal/wipe" => {
            let wiped = journal::wipe_all(vault_dir) == 1;
            ("200 OK", format!("{{\"wiped\":{}}}", wiped))
        }
        "/__nex_native/waveform-peaks" => {
            let samples = extract_json_f32_array(body, "samples");
            let bars_n = extract_json_i64(body, "barCount").unwrap_or(40) as usize;
            let bars = bridge.compute_waveform_peaks(&samples, bars_n);
            let list: Vec<String> = bars.into_iter().map(|v| v.to_string()).collect();
            (
                "200 OK",
                format!(
                    "{{\"bars\":[{}],\"sse2Enabled\":{},\"neonEnabled\":{}}}",
                    list.join(","),
                    cached_sse2,
                    cached_neon
                ),
            )
        }
        "/__nex_native/sticker-trie/clear" => {
            sticker_trie::with_global_trie(|t| t.clear());
            ("200 OK", "{\"ok\":true}".to_string())
        }
        "/__nex_native/sticker-trie/insert" => {
            let id = extract_json_str(body, "id").unwrap_or_default();
            let tags = extract_json_str(body, "tagsCsv").unwrap_or_default();
            let is_fav = extract_json_bool(body, "isFav").unwrap_or(false);
            let score = extract_json_i64(body, "recentScore").unwrap_or(0).max(0) as u32;
            sticker_trie::with_global_trie(|t| t.insert(&id, &tags, is_fav, score));
            ("200 OK", "{\"ok\":true}".to_string())
        }
        "/__nex_native/sticker-trie/insert-batch" => {
            let tsv = extract_json_str(body, "tsv").unwrap_or_default();
            let mut inserted = 0usize;
            sticker_trie::with_global_trie(|t| {
                for line in tsv.lines() {
                    let mut cols = line.splitn(4, '\t');
                    let id = cols.next().unwrap_or("").trim();
                    if id.is_empty() {
                        continue;
                    }
                    let is_fav = cols.next().unwrap_or("0") == "1";
                    let score = cols.next().unwrap_or("0").parse::<u32>().unwrap_or(0);
                    let tags = cols.next().unwrap_or("");
                    t.insert(id, tags, is_fav, score);
                    inserted += 1;
                }
            });
            ("200 OK", format!("{{\"ok\":true,\"inserted\":{}}}", inserted))
        }
        "/__nex_native/sticker-trie/query" => {
            let prefix = extract_json_str(body, "prefix").unwrap_or_default();
            let offset = extract_json_i64(body, "offset").unwrap_or(0).max(0) as usize;
            let limit = extract_json_i64(body, "limit").unwrap_or(20).max(1) as usize;
            let ids_json = sticker_trie::with_global_trie(|t| {
                let ids = t.query_prefix(&prefix, offset, limit);
                let quoted: Vec<String> = ids.into_iter().map(|s| format!("\"{}\"", json_escape(s))).collect();
                format!("[{}]", quoted.join(","))
            });
            ("200 OK", format!("{{\"ids\":{}}}", ids_json))
        }
        "/__nex_native/pixel/info" => {
            let manifest = load_active_manifest();
            let reg = abi::CapabilityRegistry::from_manifest(&manifest);
            let caps_json: Vec<String> = reg
                .enabled_names()
                .into_iter()
                .map(|c| format!("\"{}\"", c))
                .collect();
            let backend = hal_gpu::GpuBackendKind::default_for_host().name();
            let vsync = hal_gpu::VSyncSignalKind::default_for_host().name();
            (
                "200 OK",
                format!(
                    "{{\"abiVersion\":{},\"appName\":\"{}\",\"appId\":\"{}\",\"gpuBackend\":\"{}\",\"vsyncSignal\":\"{}\",\"capabilities\":[{}]}}",
                    abi::NEXIUM_ABI_VERSION,
                    json_escape(&manifest.app_name),
                    json_escape(&manifest.app_id),
                    backend,
                    vsync,
                    caps_json.join(",")
                ),
            )
        }
        _ => ("404 Not Found", "{\"error\":\"Unknown native endpoint\"}".to_string()),
    }
}

fn handle_client(
    mut stream: TcpStream,
    bridge: &dyn HostBridge,
    manifest: &abi::EngineManifestConfig,
    dist_dir: &Path,
    vault_dir: &str,
    native_token: &str,
    bound_port: u16,
    cached_sse2: bool,
    cached_neon: bool,
) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
    let mut buf = Vec::with_capacity(8192);
    let mut tmp = [0u8; 4096];
    let mut header_end = None;
    loop {
        match stream.read(&mut tmp) {
            Ok(0) => break,
            Ok(n) => {
                buf.extend_from_slice(&tmp[..n]);
                if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                    header_end = Some(pos + 4);
                    break;
                }
                if buf.len() > 131072 {
                    break;
                }
            }
            Err(_) => break,
        }
    }

    let Some(hdr_end) = header_end else { return; };
    let hdr_str = String::from_utf8_lossy(&buf[..hdr_end]);
    let mut lines = hdr_str.lines();
    let req_line = lines.next().unwrap_or("");
    let mut parts = req_line.split_whitespace();
    let method = parts.next().unwrap_or("GET");
    let full_url = parts.next().unwrap_or("/");
    let path_only = full_url.split('?').next().unwrap_or("/");

    let mut content_len = 0usize;
    let mut req_origin: Option<String> = None;
    let mut req_token: Option<String> = None;
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            if k.eq_ignore_ascii_case("Content-Length") {
                content_len = v.trim().parse::<usize>().unwrap_or(0).min(1024 * 1024);
            } else if k.eq_ignore_ascii_case("Origin") {
                req_origin = Some(v.trim().to_string());
            } else if k.eq_ignore_ascii_case("X-Nex-Native-Token") {
                req_token = Some(v.trim().to_string());
            }
        }
    }

    let allowed_origin = req_origin
        .as_deref()
        .filter(|o| is_allowed_origin(manifest, o, bound_port));

    if method == "OPTIONS" {
        if req_origin.is_some() && allowed_origin.is_none() {
            send_response(&mut stream, "403 Forbidden", "text/plain", b"CORS Forbidden", None);
            return;
        }
        send_response(&mut stream, "204 No Content", "text/plain", b"", allowed_origin);
        return;
    }

    let mut body_bytes = buf[hdr_end..].to_vec();
    while body_bytes.len() < content_len {
        let mut chunk = [0u8; 4096];
        match stream.read(&mut chunk) {
            Ok(0) | Err(_) => break,
            Ok(n) => body_bytes.extend_from_slice(&chunk[..n]),
        }
    }

    if path_only.starts_with("/__nex_native/") {
        if req_origin.is_some() && allowed_origin.is_none() {
            send_response(
                &mut stream,
                "403 Forbidden",
                "application/json; charset=utf-8",
                b"{\"error\":\"Disallowed origin\"}",
                None,
            );
            return;
        }
        let provided = req_token.as_deref().unwrap_or("");
        if !ct_eq(provided, native_token) {
            send_response(
                &mut stream,
                "401 Unauthorized",
                "application/json; charset=utf-8",
                b"{\"error\":\"Missing or invalid X-Nex-Native-Token\"}",
                allowed_origin,
            );
            return;
        }
        let body_str = String::from_utf8_lossy(&body_bytes);
        let (status, resp_json) = handle_native_api(
            bridge,
            path_only,
            &body_str,
            vault_dir,
            cached_sse2,
            cached_neon,
        );
        send_response(
            &mut stream,
            status,
            "application/json; charset=utf-8",
            resp_json.as_bytes(),
            allowed_origin,
        );
        return;
    }

    let Some(rel) = sanitize_rel_path(path_only) else {
        send_response(&mut stream, "403 Forbidden", "text/plain", b"Forbidden", allowed_origin);
        return;
    };

    let mut target = dist_dir.join(&rel);
    if target.is_dir() {
        target = target.join("index.html");
    }
    if !target.exists() && target.extension().is_none() {
        let html_fallback = dist_dir.join(format!("{}.html", rel.display()));
        if html_fallback.exists() {
            target = html_fallback;
        }
    }

    match fs::read(&target) {
        Ok(bytes) => {
            let mime = mime_for_path(&target);
            let payload = if mime.starts_with("text/html") {
                inject_token_meta(&bytes, native_token)
            } else {
                bytes
            };
            send_response(&mut stream, "200 OK", mime, &payload, allowed_origin);
        }
        Err(_) => {
            send_response(&mut stream, "404 Not Found", "text/plain", b"Not Found", allowed_origin);
        }
    }
}

pub fn run_audit(bridge: &dyn HostBridge, vault_dir: &str) -> i32 {
    let tag = bridge.audit_tag();
    let cpu = bridge.query_cpu_profile();
    let boost = bridge.set_foreground_boost(true);
    let test_samples = [0.1f32, -0.85, 0.4, 0.92, -0.2, 0.5, 0.1, -0.3];
    let bars = bridge.compute_waveform_peaks(&test_samples, 4);
    let pkt = crypto::seal_hex(
        "NEXCHAT-DESKTOP-AUDIT",
        "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
        tag,
    );
    let opened = crypto::open_hex(
        &pkt,
        "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
        tag,
    )
    .unwrap_or_default();

    sticker_trie::with_global_trie(|t| {
        t.clear();
        t.insert("stk_smile_1", "smile happy yellow", false, 5);
        t.insert("stk_smirk_1", "smirk cool", true, 1);
    });
    let hits = sticker_trie::with_global_trie(|t| {
        t.query_prefix("smi", 0, 15).into_iter().map(|s| s.to_string()).collect::<Vec<_>>()
    });

    println!(
        "{}_ASM_CPU={{arch:{},cores:{},ramMb:{},sse2:{},neon:{},aes:{},avx2:{},boost:0x{:x},rdtsc:{}}}",
        tag, cpu.arch, cpu.cpu_cores, cpu.total_ram_mb, cpu.sse2, cpu.neon, cpu.aes_ni, cpu.avx2, boost, cpu.rdtsc
    );
    println!("{}_SIMD_PEAKS={:?}", tag, bars);
    println!("{}_RUST_AEAD_OK={}", tag, opened == "NEXCHAT-DESKTOP-AUDIT");
    println!("{}_TRIE_SMI={:?}", tag, hits);
    let pwr = bridge.query_power_status();
    let pwr_decision = power::evaluate_and_maintain(vault_dir, pwr.charging, pwr.battery_pct, pwr.temp_deci_c);
    println!(
        "{}_POWER_POLICY={{charging:{},pct:{},cool:{},maint:{},fps:{},src:{}}}",
        tag, pwr_decision.charging, pwr_decision.battery_pct, pwr_decision.cool_charge_mode, pwr_decision.allow_maintenance, pwr_decision.recommended_fps_cap, pwr.source
    );
    println!("{}_VAULT_PURGED={}", tag, journal::purge_expired(vault_dir));
    0
}

pub fn run_cli_host<B: HostBridge>(bridge: Arc<B>, default_port: u16) -> ! {
    let args: Vec<String> = env::args().collect();
    let vault_dir = bridge.vault_dir();
    journal::init(&vault_dir);
    journal::purge_expired(&vault_dir);

    if args.iter().any(|a| a == "--audit" || a == "--diagnose") {
        std::process::exit(run_audit(bridge.as_ref(), &vault_dir));
    }

    bridge.set_foreground_boost(true);
    let initial_cpu = bridge.query_cpu_profile();
    let native_token = crypto::hex_encode(&crypto::random_bytes_32());

    let explicit_dist = args
        .iter()
        .position(|a| a == "--dist")
        .and_then(|i| args.get(i + 1))
        .map(|s| s.as_str());
    let Some(dist_dir) = resolve_dist_dir(explicit_dist) else {
        eprintln!("[NEXIUM Desktop] Could not find dist/index.html. Run npm run build first.");
        std::process::exit(1);
    };

    let port: u16 = args
        .iter()
        .position(|a| a == "--port")
        .and_then(|i| args.get(i + 1))
        .and_then(|s| s.parse::<u16>().ok())
        .unwrap_or(default_port);

    let addr = format!("127.0.0.1:{}", port);
    let listener = TcpListener::bind(&addr).unwrap_or_else(|_| {
        TcpListener::bind("127.0.0.1:0").expect("Failed binding local desktop HTTP port")
    });
    let bound_port = listener.local_addr().map(|a| a.port()).unwrap_or(port);

    let edition = args
        .iter()
        .position(|a| a == "--edition")
        .and_then(|i| args.get(i + 1))
        .map(|s| s.to_ascii_uppercase());
    let query = match edition.as_deref() {
        Some("ULTRA") | Some("SUPER") => format!("?edition={}", edition.as_deref().unwrap()),
        _ => String::new(),
    };
    let url = format!("http://127.0.0.1:{}/index.html{}", bound_port, query);
    println!("[NEXIUM Desktop] Serving {} at {}", dist_dir.display(), url);

    let headless = args.iter().any(|a| a == "--headless" || a == "--serve-only");
    if !headless {
        bridge.launch_app_window(&url, &vault_dir);
    }

    let manifest_arc = Arc::new(load_active_manifest());
    let dist_arc = Arc::new(dist_dir);
    let vault_arc = Arc::new(vault_dir);
    let token_arc = Arc::new(native_token);
    let (tx, rx) = mpsc::sync_channel::<TcpStream>(128);
    let rx_shared = Arc::new(Mutex::new(rx));

    for _ in 0..6 {
        let b = Arc::clone(&bridge);
        let m = Arc::clone(&manifest_arc);
        let d = Arc::clone(&dist_arc);
        let v = Arc::clone(&vault_arc);
        let t = Arc::clone(&token_arc);
        let r_arc = Arc::clone(&rx_shared);
        let sse2_flag = initial_cpu.sse2;
        let neon_flag = initial_cpu.neon;
        thread::spawn(move || loop {
            let stream = {
                let guard = r_arc.lock().unwrap_or_else(|e| e.into_inner());
                guard.recv()
            };
            let Ok(stream) = stream else { break; };
            handle_client(
                stream,
                b.as_ref(),
                &m,
                &d,
                &v,
                &t,
                bound_port,
                sse2_flag,
                neon_flag,
            );
        });
    }

    for stream in listener.incoming().flatten() {
        let _ = tx.try_send(stream);
    }
    std::process::exit(0);
}

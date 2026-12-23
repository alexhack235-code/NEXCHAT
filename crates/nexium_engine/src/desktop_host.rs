use std::env;
use std::fs;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Component, Path, PathBuf};
use std::sync::Arc;
use std::thread;
use std::time::Duration;

use crate::{crypto, journal, sticker_trie};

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

pub fn extract_json_str(body: &str, key: &str) -> Option<String> {
    let needle = format!("\"{}\"", key);
    let idx = body.find(&needle)?;
    let rest = &body[idx + needle.len()..];
    let colon = rest.find(':')?;
    let after = rest[colon + 1..].trim_start();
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
    let needle = format!("\"{}\"", key);
    let idx = body.find(&needle)?;
    let rest = &body[idx + needle.len()..];
    let colon = rest.find(':')?;
    let after = rest[colon + 1..].trim_start();
    let digits: String = after
        .chars()
        .take_while(|c| c.is_ascii_digit() || *c == '-')
        .collect();
    digits.parse::<i64>().ok()
}

pub fn extract_json_bool(body: &str, key: &str) -> Option<bool> {
    let needle = format!("\"{}\"", key);
    let idx = body.find(&needle)?;
    let rest = &body[idx + needle.len()..];
    let colon = rest.find(':')?;
    let after = rest[colon + 1..].trim_start();
    if after.starts_with("true") {
        Some(true)
    } else if after.starts_with("false") {
        Some(false)
    } else {
        None
    }
}

pub fn extract_json_f32_array(body: &str, key: &str) -> Vec<f32> {
    let needle = format!("\"{}\"", key);
    let Some(idx) = body.find(&needle) else { return Vec::new(); };
    let rest = &body[idx + needle.len()..];
    let Some(colon) = rest.find(':') else { return Vec::new(); };
    let after = rest[colon + 1..].trim_start();
    let Some(start) = after.find('[') else { return Vec::new(); };
    let Some(end) = after[start..].find(']') else { return Vec::new(); };
    let inner = &after[start + 1..start + end];
    inner
        .split(',')
        .take(4096)
        .filter_map(|s| s.trim().parse::<f32>().ok())
        .collect()
}

fn send_response(stream: &mut TcpStream, status: &str, content_type: &str, body: &[u8]) {
    let hdr = format!(
        "HTTP/1.1 {}\r\nContent-Type: {}\r\nContent-Length: {}\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n",
        status,
        content_type,
        body.len()
    );
    let _ = stream.write_all(hdr.as_bytes());
    let _ = stream.write_all(body);
}

pub fn handle_native_api(
    bridge: &dyn HostBridge,
    path: &str,
    body: &str,
    vault_dir: &str,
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
            let cpu = bridge.query_cpu_profile();
            let samples = extract_json_f32_array(body, "samples");
            let bars_n = extract_json_i64(body, "barCount").unwrap_or(40) as usize;
            let bars = bridge.compute_waveform_peaks(&samples, bars_n);
            let list: Vec<String> = bars.into_iter().map(|v| v.to_string()).collect();
            (
                "200 OK",
                format!(
                    "{{\"bars\":[{}],\"sse2Enabled\":{},\"neonEnabled\":{}}}",
                    list.join(","),
                    cpu.sse2,
                    cpu.neon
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
        _ => ("404 Not Found", "{\"error\":\"Unknown native endpoint\"}".to_string()),
    }
}

fn handle_client(mut stream: TcpStream, bridge: &dyn HostBridge, dist_dir: &Path, vault_dir: &str) {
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

    if method == "OPTIONS" {
        send_response(&mut stream, "204 No Content", "text/plain", b"");
        return;
    }

    let mut content_len = 0usize;
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            if k.eq_ignore_ascii_case("Content-Length") {
                content_len = v.trim().parse::<usize>().unwrap_or(0).min(1024 * 1024);
            }
        }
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
        let body_str = String::from_utf8_lossy(&body_bytes);
        let (status, resp_json) = handle_native_api(bridge, path_only, &body_str, vault_dir);
        send_response(&mut stream, status, "application/json; charset=utf-8", resp_json.as_bytes());
        return;
    }

    let Some(rel) = sanitize_rel_path(path_only) else {
        send_response(&mut stream, "403 Forbidden", "text/plain", b"Forbidden");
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
            send_response(&mut stream, "200 OK", mime_for_path(&target), &bytes);
        }
        Err(_) => {
            send_response(&mut stream, "404 Not Found", "text/plain", b"Not Found");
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
    println!("{}_VAULT_PURGED={}", tag, journal::purge_expired(vault_dir));
    0
}

pub fn run_cli_host<B: HostBridge>(bridge: Arc<B>, default_port: u16) -> ! {
    let args: Vec<String> = env::args().collect();
    let vault_dir = bridge.vault_dir();
    journal::init(&vault_dir);
    journal::purge_expired(&vault_dir);
    bridge.set_foreground_boost(true);

    if args.iter().any(|a| a == "--audit" || a == "--diagnose") {
        std::process::exit(run_audit(bridge.as_ref(), &vault_dir));
    }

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

    let dist_arc = Arc::new(dist_dir);
    let vault_arc = Arc::new(vault_dir);
    for stream in listener.incoming().flatten() {
        let b = Arc::clone(&bridge);
        let d = Arc::clone(&dist_arc);
        let v = Arc::clone(&vault_arc);
        thread::spawn(move || handle_client(stream, b.as_ref(), &d, &v));
    }
    std::process::exit(0);
}

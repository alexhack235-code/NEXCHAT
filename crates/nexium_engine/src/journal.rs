use std::fs::{self, File, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

static JOURNAL_LOCK: Mutex<()> = Mutex::new(());

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn sanitize_id(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '-' { c } else { '_' })
        .take(96)
        .collect();
    if cleaned.is_empty() { "default".to_string() } else { cleaned }
}

fn chat_journal_path(vault_dir: &str, chat_id: &str) -> PathBuf {
    let base = Path::new(vault_dir).join("nexium_vault");
    let _ = fs::create_dir_all(&base);
    base.join(format!("{}.njl", sanitize_id(chat_id)))
}

#[derive(Clone)]
struct JournalRow {
    ts: u64,
    expires_at: u64,
    msg_id: String,
    payload: String,
}

fn read_valid_rows(path: &Path, current_ms: u64) -> (Vec<JournalRow>, usize) {
    let file = match File::open(path) {
        Ok(f) => f,
        Err(_) => return (Vec::new(), 0),
    };
    let reader = BufReader::new(file);
    let mut rows = Vec::new();
    let mut purged = 0usize;
    for line in reader.lines().flatten() {
        if line.is_empty() { continue; }
        let mut parts = line.splitn(4, '\t');
        let ts = parts.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
        let exp = parts.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
        let mid = parts.next().unwrap_or("");
        let payload = parts.next().unwrap_or("");
        if exp > 0 && exp <= current_ms {
            purged += 1;
            continue;
        }
        rows.push(JournalRow {
            ts,
            expires_at: exp,
            msg_id: mid.to_string(),
            payload: payload.to_string(),
        });
    }
    (rows, purged)
}

fn write_rows(path: &Path, rows: &[JournalRow]) -> bool {
    if rows.is_empty() {
        let _ = fs::remove_file(path);
        return true;
    }
    let tmp = path.with_extension("njl.tmp");
    let Ok(mut f) = File::create(&tmp) else { return false; };
    for r in rows {
        if writeln!(f, "{}\t{}\t{}\t{}", r.ts, r.expires_at, r.msg_id, r.payload).is_err() {
            return false;
        }
    }
    let _ = f.sync_all();
    fs::rename(&tmp, path).is_ok()
}

pub fn init(vault_dir: &str) -> i32 {
    if vault_dir.is_empty() {
        return -1;
    }
    let vault = Path::new(vault_dir).join("nexium_vault");
    if fs::create_dir_all(&vault).is_ok() { 1 } else { -1 }
}

pub fn append(vault_dir: &str, chat_id: &str, msg_id_raw: &str, payload_raw: &str, ttl_ms: i64) -> i32 {
    if vault_dir.is_empty() || chat_id.is_empty() {
        return -1;
    }
    let msg_id = sanitize_id(msg_id_raw).replace('\t', "_");
    let payload = payload_raw.replace(['\r', '\n', '\t'], " ");
    let _guard = JOURNAL_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let path = chat_journal_path(vault_dir, chat_id);
    let ts = now_ms();
    let exp = if ttl_ms > 0 { ts.saturating_add(ttl_ms as u64) } else { 0 };
    let Ok(mut f) = OpenOptions::new().create(true).append(true).open(&path) else {
        return -1;
    };
    if writeln!(f, "{}\t{}\t{}\t{}", ts, exp, msg_id, payload).is_ok() { 1 } else { -1 }
}

pub fn read_window_json(vault_dir: &str, chat_id: &str, limit: i32) -> String {
    if vault_dir.is_empty() || chat_id.is_empty() {
        return "[]".to_string();
    }
    let _guard = JOURNAL_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let path = chat_journal_path(vault_dir, chat_id);
    let t = now_ms();
    let (mut rows, purged) = read_valid_rows(&path, t);
    if purged > 0 {
        let _ = write_rows(&path, &rows);
    }
    let lim = (limit.max(1) as usize).min(200);
    let start = rows.len().saturating_sub(lim);
    let slice = rows.split_off(start);
    let mut out = String::from("[");
    for (idx, r) in slice.iter().enumerate() {
        if idx > 0 { out.push(','); }
        let p = r.payload.trim();
        if p.starts_with('{') && p.ends_with('}') {
            out.push_str(p);
        } else {
            out.push_str(&format!(
                "{{\"id\":\"{}\",\"ts\":{},\"raw\":\"{}\"}}",
                r.msg_id,
                r.ts,
                p.replace('\\', "\\\\").replace('"', "\\\"")
            ));
        }
    }
    out.push(']');
    out
}

pub fn delete_message(vault_dir: &str, chat_id: &str, msg_id_raw: &str) -> i32 {
    let msg_id = sanitize_id(msg_id_raw);
    if vault_dir.is_empty() || chat_id.is_empty() || msg_id.is_empty() {
        return 0;
    }
    let _guard = JOURNAL_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let path = chat_journal_path(vault_dir, chat_id);
    let (rows, _) = read_valid_rows(&path, now_ms());
    let before = rows.len();
    let kept: Vec<JournalRow> = rows.into_iter().filter(|r| r.msg_id != msg_id).collect();
    let removed = (before - kept.len()) as i32;
    if removed > 0 {
        let _ = write_rows(&path, &kept);
    }
    removed
}

pub fn purge_expired(vault_dir: &str) -> i32 {
    if vault_dir.is_empty() {
        return 0;
    }
    let _guard = JOURNAL_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let base = Path::new(vault_dir).join("nexium_vault");
    let Ok(entries) = fs::read_dir(&base) else { return 0; };
    let t = now_ms();
    let mut total_purged = 0i32;
    for entry in entries.flatten() {
        let p = entry.path();
        if p.extension().and_then(|e| e.to_str()) == Some("njl") {
            let (rows, purged) = read_valid_rows(&p, t);
            if purged > 0 {
                total_purged += purged as i32;
                let _ = write_rows(&p, &rows);
            }
        }
    }
    total_purged
}

pub fn wipe_all(vault_dir: &str) -> i32 {
    if vault_dir.is_empty() {
        return 0;
    }
    let _guard = JOURNAL_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let base = Path::new(vault_dir).join("nexium_vault");
    if base.exists() && fs::remove_dir_all(&base).is_ok() { 1 } else { 0 }
}

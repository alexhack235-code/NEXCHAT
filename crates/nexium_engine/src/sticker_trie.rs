use std::collections::{HashMap, HashSet};
use std::sync::Mutex;

#[derive(Clone)]
struct StickerEntry {
    id: String,
    is_fav: bool,
    recent_score: u32,
}

#[derive(Clone, Copy)]
struct FastPrefixPosting {
    key64: u64,
    entry_idx: usize,
}

#[inline]
fn pack_lower_u64(bytes: &[u8]) -> u64 {
    let n = bytes.len().min(8);
    let mut acc: u64 = 0;
    let mut i = 0;
    while i < n {
        let mut b = bytes[i];
        if b >= b'A' && b <= b'Z' {
            b += 32;
        }
        acc |= (b as u64) << (i * 8);
        i += 1;
    }
    acc
}

pub struct StickerTrie {
    entries: Vec<StickerEntry>,
    fast_u64: Vec<FastPrefixPosting>,
    long_prefixes: HashMap<String, Vec<usize>>,
    dirty_sort: bool,
}

impl StickerTrie {
    pub fn new() -> Self {
        Self {
            entries: Vec::new(),
            fast_u64: Vec::new(),
            long_prefixes: HashMap::new(),
            dirty_sort: false,
        }
    }

    pub fn clear(&mut self) {
        self.entries.clear();
        self.fast_u64.clear();
        self.long_prefixes.clear();
        self.dirty_sort = false;
    }

    pub fn insert(&mut self, id: &str, tags_csv: &str, is_fav: bool, recent_score: u32) {
        if id.is_empty() {
            return;
        }
        let idx = self.entries.len();
        self.entries.push(StickerEntry {
            id: id.to_string(),
            is_fav,
            recent_score,
        });

        let mut seen_short: HashSet<u64> = HashSet::new();
        let mut seen_long: HashSet<String> = HashSet::new();
        for token in tags_csv
            .split(|c: char| !c.is_alphanumeric() && c != '_' && c != '-')
            .filter(|t| t.len() >= 2)
        {
            let lower = token.to_ascii_lowercase();
            let bytes = lower.as_bytes();
            let max_len = bytes.len().min(12);
            for end in 2..=max_len {
                if end <= 8 {
                    let k = pack_lower_u64(&bytes[..end]);
                    if seen_short.insert(k) {
                        self.fast_u64.push(FastPrefixPosting { key64: k, entry_idx: idx });
                    }
                } else if let Ok(pref) = std::str::from_utf8(&bytes[..end]) {
                    if seen_long.insert(pref.to_string()) {
                        self.long_prefixes.entry(pref.to_string()).or_default().push(idx);
                    }
                }
            }
        }
        self.dirty_sort = true;
    }

    fn ensure_sorted(&mut self) {
        if !self.dirty_sort {
            return;
        }
        let entries = &self.entries;
        self.fast_u64.sort_by(|a, b| {
            a.key64.cmp(&b.key64).then_with(|| {
                let ea = &entries[a.entry_idx];
                let eb = &entries[b.entry_idx];
                eb.is_fav
                    .cmp(&ea.is_fav)
                    .then_with(|| eb.recent_score.cmp(&ea.recent_score))
                    .then_with(|| a.entry_idx.cmp(&b.entry_idx))
            })
        });
        for bucket in self.long_prefixes.values_mut() {
            bucket.sort_by(|&a, &b| {
                let ea = &entries[a];
                let eb = &entries[b];
                eb.is_fav
                    .cmp(&ea.is_fav)
                    .then_with(|| eb.recent_score.cmp(&ea.recent_score))
                    .then_with(|| a.cmp(&b))
            });
        }
        self.dirty_sort = false;
    }

    pub fn query_prefix(&mut self, prefix_raw: &str, offset: usize, limit: usize) -> Vec<&str> {
        let p = prefix_raw.trim();
        let bytes = p.as_bytes();
        if bytes.len() < 2 {
            return Vec::new();
        }
        self.ensure_sorted();

        let lim = limit.clamp(1, 30);
        if bytes.len() <= 8 {
            let key = pack_lower_u64(bytes);
            let start = self.fast_u64.partition_point(|item| item.key64 < key);
            let mut out = Vec::with_capacity(lim);
            let mut cursor = start + offset;
            while cursor < self.fast_u64.len() && self.fast_u64[cursor].key64 == key && out.len() < lim {
                let idx = self.fast_u64[cursor].entry_idx;
                if let Some(entry) = self.entries.get(idx) {
                    out.push(entry.id.as_str());
                }
                cursor += 1;
            }
            return out;
        }

        let lower = p.to_ascii_lowercase();
        let capped_key = if lower.len() > 12 { &lower[..12] } else { lower.as_str() };
        let Some(indices) = self.long_prefixes.get(capped_key) else {
            return Vec::new();
        };
        indices
            .iter()
            .skip(offset)
            .take(lim)
            .filter_map(|&i| self.entries.get(i).map(|e| e.id.as_str()))
            .collect()
    }
}

static GLOBAL_TRIE: Mutex<Option<StickerTrie>> = Mutex::new(None);

pub fn with_global_trie<R>(f: impl FnOnce(&mut StickerTrie) -> R) -> R {
    let mut guard = GLOBAL_TRIE.lock().unwrap();
    let trie = guard.get_or_insert_with(StickerTrie::new);
    f(trie)
}

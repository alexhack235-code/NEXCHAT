# NEXCHAT 10,000–100,000+ Sticker Auto-Suggest Scale Blueprint (`STICKER_CATALOG_SPEC.md`)

> **Status:** Architecture & Capacity Spec (Companion to [ENGINE_AND_STICKER_SPEC.md](ENGINE_AND_STICKER_SPEC.md), `backend/rust_physics_wasm/src/lib.rs`, `crates/nexium_engine/src/sticker_trie.rs`, and `src/js/nex-sticker-suggest.js`)

---

## 1. Current Baseline (Verified Live Today)
- **WASM Index (`backend/rust_physics_wasm/src/lib.rs`, ABI `102`):** `MAX_STICKER_POSTINGS = 16384` — holds roughly **800–1,000** multi-tagged stickers (`4,056` postings benchmarked at **`~0.000514 ms`** per query).
- **UI Rendering (`src/js/nex-sticker-suggest.js`):** Renders **20** items initially and appends **+15** on horizontal scroll (`content-visibility: auto`, zero network calls while typing).

---

## 2. How Many Thousands Should NEXCHAT Support?

| Scale Target | Recommended Role | Index RAM / Disk | Lookup Latency | Media Storage Strategy |
| :--- | :--- | :--- | :--- | :--- |
| **5,000 stickers** | **Built-In Offline Core** (instant on fresh install, 0 internet) | `~240 KB` index + `~150 KB` SVG/glyph recipe table | `< 0.002 ms` | Parametric SVG combinator (faces, eyes, mouths, cyber borders, captions, badges) generated on-the-fly (`data:image/svg+xml`) only for the **20 visible tiles**. |
| **25,000–50,000 stickers** | **Full Production Library** (WhatsApp/Telegram-class richness) | `~1.2–2.4 MB` packed CSR binary index | `< 0.005 ms` | Compressed keyword manifest (`nex_catalog_v1.bin`) + on-demand `.webp`/`.webm` decode + LRU cache in IndexedDB / native `.njl` vault. |
| **100,000+ stickers** | **Cloud + Local Hybrid (TikTok Scale)** | `~5–8 MB` sharded 2-letter CSR buckets (`aa`..`zz`) | `< 0.01 ms` | 2-char bucket lazy-paging: only load the ~100 KB bucket matching the user's active prefix (e.g., `"sm"`), never the whole 100k dataset in RAM. |

> **Why Not Bundle 50,000 Raw `.webp` Files in the APK?**
> At ~25 KB per `.webp`, `50,000` bundled image files = **~1.25 GB APK**, exceeding mobile install limits and bloating low-end RAM. Indexing **metadata + keywords** locally while generating/hydrating only the **15–30 visible thumbnails** gives users tens of thousands of instant matches inside `< 5 MB` RAM.

---

## 3. Recommended Target: **25,000 Stickers (5,000 Offline + 20,000 On-Demand Packs)**

### Layer A — 5,000 Instant Offline Vector Stickers (`< 150 KB` Bundle Cost)
Instead of writing 5,000 separate multi-KB SVG files:
1. Build a compact **Parametric Vector Matrix** inside JS/Rust (`src/js/nex-sticker-matrix.js` or `crates/nexium_engine`):
   - **~40 base silhouettes** (shapes, badges, cyber frames, meme stamps, chat bubbles, hearts, animals, flames)
   - **~25 palettes / styles** (obsidian, emerald neon, gold, ruby, ice, gradient-free 2027 clean matte)
   - **~50 expressions & semantic captions** (`SMILE`, `SMIRK`, `LOL`, `BRUH`, `LGTM`, `HYPE`, `GG`, `LOVE`, `SAD`, `SUS`, `100%`, `OK`, `FIRE`, `ZAP`, `COOL`, etc.)
   - **Total combinations:** `40 × 25 × 5+` = **5,000+ unique stickers**, synthesized cleanly as crisp `<svg>` data URLs **only for the 20 slots currently rendered** in `#nexStickerSuggestStrip`.
2. Works **100% offline**, looks crisp at any DPI, adds almost zero bytes to `dist/` or `NEXCHAT-release.apk`, and avoids GPU decode stutter on low-end Android devices.

### Layer B — 20,000+ Imported & Curated Static/Video Stickers (Lazy WebP/WebM Hydration)
1. **Curated Pack Catalogs + WA/TG Imports:** Store pack metadata (`id`, `tagsCsv`, `packId`, `mediaUrl` or `idbKey`, `isAnimated`, `hasAudio`) in IndexedDB / native `.njl` journal.
2. **Paged Hydration:** Only fetch/decode `.webp` or `<video>` `Blob` URLs when a sticker tile is in the active `[0..20]` slice (or enters the `IntersectionObserver` scroll window), and revoke offscreen `objectURL`s on `onTrimMemory` / `trim-memory`.

---

## 4. Engine Upgrade Path (Zero-Lag at 25k–100k Stickers)

### Option 1 — Rust WASM CSR Shard Architecture (Web + Mobile WebView)
Upgrade `backend/rust_physics_wasm/src/lib.rs`:
1. Replace the fixed `16,384`-posting array with a **Compressed Sparse Row (CSR) 2-Char Prefix Table**:
   - **Header Table (`36 × 36 = 1,296` entries × 8 bytes = `10.3 KB`):** Maps every 2-char prefix (`[a-z0-9]`, e.g., `"sm"`) directly to `(bucket_offset, bucket_len)`.
   - **Sorted Postings (`u32 sticker_id` + `u64 key64` + `u32 rank_desc`):** Partitioned into `26–64` compact shards or streamed into WASM scratch memory per active 2-char prefix.
2. **Why it stays `< 0.01 ms`:** Typing `"smi"` narrows the search space in **O(1)** via the `10.3 KB` 2-char table (`sm`), then binary-searches only that tiny slice instead of scanning all 25k–100k stickers.

### Option 2 — Shared Native Trie (`crates/nexium_engine/src/sticker_trie.rs` for Android / iOS / Desktop)
1. Persist a pre-built binary file `stickers_v1.nxst` (`magic + header + u64 packed keys + u32 ranks + string table`) inside app-private storage (`getFilesDir()` / `Application Support` / `%LOCALAPPDATA%` / `$XDG_DATA_HOME`).
2. Load only when sticker packs change (`rebuild` once in background worker thread at `nice(5)`), then query with zero allocations using the existing `u64` `partition_point` lookup.

---

## 5. Implementation Roadmap (When Ready to Build)

1. **Step 5A — Expand Rust WASM CSR Capacity:** Move from `16,384` postings (`~1k` stickers) to sharded 2-letter CSR indexing supporting `25,000+` stickers while keeping `nexium_physics.wasm` under `12 KB`.
2. **Step 5B — Build 5,000-Sticker Parametric Vector Pack Generator:** Generate lazy `<svg>` data URLs on render (never pre-rendered into DOM) so typing any common mood/slang/reaction word returns `20–30+` crisp stickers out of the box.
3. **Step 5C — External Pack Manifest Hydrator + Auto-Tagging:** Map Unicode emojis, filename tokens, Telegram emoji tags, and multilingual synonyms (`smile`, `grin`, `feliz`, `haha`, etc.) into the CSR index with `IntersectionObserver` + `objectURL` LRU eviction (`max 60 active decoded blobs` on low-end phones).
4. **Step 5D — Parity Tests & Benchmarks:** Add a `25,000`-sticker benchmark in `backend/rust_physics_wasm` and `crates/nexium_engine` verifying `< 0.02 ms` query time and `< 5 MB` index RAM before rebuilding APKs/desktop binaries.

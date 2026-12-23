# NEXCHAT CPU Native Engine & TikTok-Style Prefix Sticker Spec

## 1. Current Compiled Native & WebAssembly Engine Stack (Active in Repo)

NEXCHAT runs a **zero-Python, zero-GC native CPU core** inside Android WebView (`nexotech.nexapp`) paired with Rust WebAssembly:

| Layer | Binary / Source | What Runs Directly on Hardware |
| :--- | :--- | :--- |
| **ARM64 (AArch64) Assembly** | `android/app/src/main/cpp/nexium_asm_arm64.S` (`libnexium_c_core.so`) | `nex_arm64_read_cntvct` (`mrs x0, cntvct_el0`), `nex_arm64_read_cntfrq`, `nex_arm64_neon_peak_abs_f32` (`prfm pldl1keep` L1 prefetch + 4-lane NEON vector ops), `nex_arm64_neon_xor_bytes` (16-byte SIMD loop). |
| **C NDK Kernel & Scheduler Core** | `android/app/src/main/cpp/nexium_c_core.c` (`CMakeLists.txt`) | `nativeBoostThreadPriority` (`setpriority(PRIO_PROCESS, 0, -4)`), `nativeGetCpuProfileJson` (`/proc/meminfo`, `/sys/devices/system/cpu/*/cpufreq/cpuinfo_max_freq`, `sched_getcpu()`), `nativeGetKernelTelemetryJson` (`/proc/self/statm`, `sysinfo`), `nativeComputeWaveformPeaksNeon`. |
| **Rust Android Native Vault** | `backend/rust_android_core/src/lib.rs` (`libnexium_rust_android.so`) | RFC 8439 ChaCha20-Poly1305 AEAD, SHA-256, and app-private ephemeral `.njl` binary journal (`journalAppend`, `journalReadWindow`, `journalDeleteMessage`, `journalPurgeExpired`, `journalWipeAll`). |
| **Rust WebAssembly Physics & Speed** | `backend/rust_physics_wasm/src/lib.rs` (`public/wasm/nexium_physics.wasm`) | 4x sub-stepped harmonic spring integrator, rubber-band swipe damping, bidirectional 50-message windowing, FNV-1a hashing, and UTF-8 prefix/fuzzy scoring (`score_query_match_utf8`). |
| **Capacitor & JS Bridge** | `NexNativeCorePlugin.java`, `src/js/nex-native-core.js`, `src/js/nex-cache-engine.js` | Native `ComponentCallbacks2.onTrimMemory` flush, CPU tier flagging (`flagship`/`mid`/`low`), and native journal recovery/wipe. |

### Architectural Notes (Honest Hardware Boundaries & Next CPU Steps)
- **Why Rust + C + ARM64 ASM instead of Go on Android `.so`:** Go bundles a garbage-collected runtime (~2–4 MB per ABI); Rust + C + ARM64 ASM has zero GC pauses and keeps `.so` size tiny (`libnexium_c_core.so` + `libnexium_rust_android.so`). Go (`go.exe`) is best reserved for optional standalone backend relay services.
- **Why Chromium Still Renders the DOM:** Capacitor runs UI inside Android `WebView` (Blink/Skia). Native `.so` libraries cannot paint HTML pixels directly without rewriting the UI in Flutter/Jetpack Compose/Vulkan; instead, moving crypto, storage I/O, audio/image math, and prefix indexing to `.so`/`.wasm` removes JS heap pressure so Chromium renders at 60/120fps even on low-end devices.
- **Next Native Upgrades (When Ready):**
  1. Move 7-photo burst downscaling / WebP transcoding into `nexium_c_core.c` via Android NDK `<android/bitmap.h>` (`jnigraphics`) + worker pthreads (`nice(-4)`).
  2. Replace remaining JS `localStorage`/`IndexedDB` chat-search scans with a Rust native inverted index in `libnexium_rust_android.so`.
  3. Rebuild `Ultra` and `Super` APKs after finalizing C+ASM edits (`gradlew :app:assembleMainEditionRelease :app:assembleUltraRelease :app:assembleSuperEditionRelease`).

---

## 2. TikTok-Style Prefix Sticker Auto-Suggest Spec (`smi` -> `smile`)

### Goal
When typing any word prefix (`>= 2` chars, e.g. `smi`), instantly surface matching stickers (`smile`, `smirk`, `smiley`, etc.) in a clean horizontal suggestion strip above the composer—loading only **15–30 stickers at a time** with **<1ms** lookup latency, zero typing stutter, **100% local-first** storage, and per-surface **ON/OFF toggles**.

### Clean Fast Architecture
1. **Prefix / Trie Index (Built Once on Pack Load/Import):**
   - Index each local sticker by lowercase keyword tokens from tags, emoji aliases, and pack titles (`smile`, `happy`, `laugh`, `fire`, `love`, `sad`, etc.).
   - Populate a compact in-memory `Map<string, Set<stickerId>>` over prefixes of length `2..12` (`sm`, `smi`, `smil`, `smile`) plus fallback to Rust WASM `score_query_match_utf8` (`prefix=85`, `substring=60`) for partial/fuzzy hits.
2. **Paged 15–30 Rendering (Zero DOM Bloat):**
   - Query returns **all** matching IDs sorted by `isFavourite > recentScore > prefixScore`, then slices `pageSize = 20` initially.
   - Render inside a compact horizontal bar directly above `#message-input` (and equivalent Global Drop / Group / Reels composers) using `content-visibility: auto` and `IntersectionObserver` (`rootMargin: '120px'`) so offscreen stickers/video thumbnails don't decode until scrolled into view.
   - Scrolling near the right edge appends the next `+15` slice from memory (`0` network calls).
3. **Typing Pipeline Safeguards:**
   - Extract only the active trailing token before the caret; abort immediately if token length `< 2`, starts with `/` (slash command), or is a URL.
   - Debounce lookup (`80–120ms` via `rafThrottle`/timer) and skip completely if master/surface toggle is **OFF**.
4. **ON / OFF Settings Contract (`nexchat_settings.stickerSuggest`):**
   ```json
   {
     "enabled": true,
     "directChat": true,
     "groupChat": true,
     "globalDrop": true,
     "reels": true
   }
   ```
   - Exposed cleanly in **Settings -> Appearance / Stickers** with a master switch + per-surface switches (`User-to-User`, `Group Chat`, `Global Drop`, `Reels`).
   - *(Note: `reels.html` stays locked under `#reelsUnderDevLock` for public users per existing rules; the Reels toggle prepares the comment composer cleanly for admin preview and public launch.)*
5. **Local-First Compliance:**
   - Sticker packs, prefix buckets, Favourites, and usage recency live strictly in IndexedDB / `localStorage` (`nex_sticker_suggest_*`) — zero Firestore/Supabase writes or telemetry calls on keystrokes.

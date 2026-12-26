# NEXCHAT

**NEXCHAT** (`1.0.0`, Android/iOS package ID `nexotech.nexapp`) is a local-first messaging, voice/video, and media application built around a single web UI (`Vite` + vanilla JS/CSS modules), a shared **Rust + C + Assembly** native engine (**NEXIUM**), a **Rust WebAssembly** core (`nexium_physics.wasm`), and a multi-layer client/edge defense pipeline (**Fortress**).

This document explains how the codebase actually works today—including the real architectural trade-offs, scrolling & physics optimizations, unit economics, measured benchmark timings, and current platform limits—without marketing exaggeration or exposed secrets.

---

## Executive Summary (For Developers & Investors)

- **Write UI Once, Accelerate Everywhere:** One HTML/CSS/JS frontend (`Vite`) paired with one shared **Rust + C + Assembly** native engine (`crates/nexium_engine`) and an **`8,897`-byte** `no_std` Rust WebAssembly physics/index binary (`nexium_physics.wasm`) targets **Web, Android, iOS, Windows, and Linux**.
- **Near-Zero Cloud Storage Burn (Local-First Ephemeral Relay):** Unlike traditional cloud messengers that store years of user chat history, voice notes, and stickers on centralized databases, NEXCHAT's cloud relays keep items transient (delete-on-delivery where supported, max `7`-day message TTL, `24`-hour Status TTL). Long-term state stays encrypted on the user's device, keeping server storage costs flat as users scale.
- **~`619 KB` Windows Desktop Runtime vs. ~`150 MB+` Electron:** Desktop targets reuse the OS browser shell over a `127.0.0.1` native Rust/Win32/ASM host (`NEXCHAT_Desktop.exe` `392,704` B + `nexium_engine.dll` `226,304` B) instead of bundling V8, Node.js, and a second Chromium binary.
- **Built for Emerging / Low-End Mobile Hardware:** Defaults to `nex-low-end` render rules out of the box, caps mounted chat history to ~50 bidirectional messages, strips scroll-time blurs on mobile, and keeps `5,050` built-in stickers indexed in `< 0.001 ms` lookup latency without bloating the APK.

## Why NEXCHAT Is Different

Most messaging apps pick one of two painful compromises: either a sluggish pure-JS wrapper with zero OS awareness, or four completely separate native apps plus massive cloud databases storing years of user history. NEXCHAT threads the needle:

1. **Zero-Server-History Economics & Privacy:** Cloud relays (`Supabase Realtime` + dual `Cloud Firestore`) handle transient delivery only (delete-on-delivery where permitted, `7`-day message TTL, `24`-hour Status TTL). Long-term state lives on the user's device via WebCrypto `ECDH P-256 + AES-256-GCM` (`src/js/e2ee-crypto-vault.js`) and native Rust `ChaCha20-Poly1305` + `.njl` binary TTL journals—keeping infrastructure bills flat while giving privacy-first communities real ownership.
2. **Real Hardware-Tier Performance Without Rewriting UI 4×:** Heavy math—harmonic gesture springs, swipe rubber-banding, 50-message chat windowing, 25k+ CSR sticker lookup, SSE2/NEON audio waveforms, and ChaCha20-Poly1305 storage—runs inside compiled `nexium_physics.wasm` (`8,897` B) and `crates/nexium_engine`, freeing the WebView UI thread to scroll cleanly even on budget Android phones.
3. **Desktop Without Electron Bloat:** Instead of shipping ~`150 MB+` of duplicate Node + Chromium runtime, Windows (`NEXCHAT_Desktop.exe` `392,704` B + `nexium_engine.dll` `226,304` B) and Linux (`nexium_desktop_linux`) launch a native Rust + C + ASM host that serves `dist/` locally and handles `/__nex_native/*` crypto, CPU QoS priority, working-set RAM trims, and sticker indexing directly on hardware.
4. **Offline-First Language & Sticker Intelligence:** Local n-gram/slip correction + dedicated `dictionary-pidgin.js` (`169 KB`), Swahili, Hinglish, Arabic, and Tagalog lexicons (`src/js/autocorrect/`) help users type seamlessly offline, while `NexStickerMatrix` delivers **5,050** instant built-in stickers lazily rendered on demand without swelling app downloads.
5. **Two-Sided Fortress Defense (`v13.0.0`):** Combines on-device pre-dispatch sanitization (`src/js/security-shield.js`) with edge rate limiting, progressive IP strike jails, constant-time token checks, and binary heuristic inspection (`api/_security.js`).

---

## Complete Application Interface & Product Capabilities

Below is the actual implemented feature surface across NEXCHAT (`chat.html`, `index.html`, `reels.html`, `vault.html`, `link-device.html`, `terminal.html`, `admin-dashboard.html`, and modular `src/js/*` suites), so engineers or reviewers evaluating the app can see the complete architecture rather than assuming a minimal chat shell:

### 1. Messaging, Groups & Broadcast Surfaces
- **Direct & Group Messaging (`chat.js`, `src/js/supabase-chat.js`, `src/js/smart-threads-engine.js`):** Real-time dual-engine transport (Supabase Realtime + Firestore relay), swipe-to-reply (`translate3d` rubber-band damping), multi-select message actions (`nex-multi-select.js`), scheduled messages & vanish timers (`scheduled-messages.js`, `chat-vanish-engine.js`, `scheduled-burn.js`), threaded replies, and reaction bars.
- **Group Engagement & Moderation (`src/js/nex-group-farming.js`, `nex-group-achievements.js`, `nex-group-prank-fx.js`, `broadcast-channels.js`):** Group farming economy & leaderboards, achievement badges, slow-mode/anti-spam rules, admin prank/mute effects (`/mute` sticker-swarm feedback), and one-to-many Broadcast Channels.
- **Global Drop & Feeds (`src/js/global-drop-engine.js`, `global-drop-studio.js`, `global-drop-algo.js`):** Social micro-feed composer supporting up to 4 media crops/spoilers, polls, code snippets, voice drops, `@mention` lookup, and geolocation discovery.
- **Ephemeral 24h Status Vault (`src/js/status-vault.js`, `nex-status-audio-studio.js`, `nex-status-trimmer.js`, `status-music-picker.js`, `mood-ripple-status.js`):** Photo, video-trimmed, and audio-backed 24-hour Status stories with auto-expiring Firestore rules (`firestore2.rules`).
- **CamShot Reels (`reels.html`, `reels.js`, `src/js/reels-*.js`):** Short-form video studio with audio DSP/EQ, greenscreen, comment replies, creator profiles, and algorithm telemetry — *intentionally gated behind `#reelsUnderDevLock` for public users until full launch.*

### 2. Privacy Vaults, Client E2EE & Peer-to-Peer Transfer
- **On-Device Encryption (`src/js/e2ee-crypto-vault.js`, `nex-crypto-master-vault.js`, `elite-safety-numbers.js`, `zk-delivery-receipts.js`):** WebCrypto `ECDH P-256` key agreement + `AES-256-GCM` (`96`-bit IVs) envelope encryption paired with Rust `ChaCha20-Poly1305` local vault storage.
- **Stealth, Locks & Access Controls (`src/js/locked-chats-manager.js`, `archived-chats-engine.js`, `chat-passcode-gate.js`, `calculator-lock.js`, `biometric-lock.js`, `decoy-vault.js`, `ghost-panic-lock.js`):** Per-chat locks, calculator disguise gate, biometric unlock, decoy vault profiles, panic lock, anti-peeker sensor (`perimeter-peeker-sentinel.js`), and shredder/anti-forensic helpers (`shredder-core.js`, `anti-forensic-watermark.js`).
- **P2P & Local Sync (`src/js/p2p-airdrop-engine.js`, `p2p-beam.js`, `p2p-file-swarm.js`, `offline-mesh-sync.js`, `link-device.js`, `qr-pairing.js`):** QR multi-device linking, local file/airdrop radar, and resilient offline/mesh sync queues.

### 3. Voice, Video Calls, Audio DSP & Creation Tools
- **Live Calls & Spatial Rooms (`src/js/webrtc-call.js`, `livekit-call.js`, `audio-spaces.js`, `group-audio-stage.js`, `screen-share-pip.js`, `watch-together.js`):** 1:1 WebRTC calls, LiveKit rooms, audio stages, PiP screen share, and synchronized Watch Together sessions.
- **Voice Processing & Waveform Engine (`src/js/voice-recorder.js`, `voice-waveform-engine.js`, `voice-transcriber.js`, `cyber-audio-dsp.js`, `chronex-live-vc-dsp.js`, `quantum-stegano-voice.js`):** ARM64 NEON / x64 SSE2 / WASM peak waveform computation, real-time voice DSP filters, steganography audio synthesis, and speech-to-text transcription.
- **Creative & Utility Drawers (`src/js/image-annotator.js`, `nex-nano-canvas.js`, `kanban-board.js`, `code-sandbox.js`, `github-developer-portfolio.js`, `chronex-smart-escrow.js`, `terminal.html`):** Built-in photo markup studio, mini code sandbox, Kanban board, escrow utilities, and developer diagnostics terminal.

### 4. Stickers, Offline Typing Intelligence & Lazy Loading
- **Unified Sticker Hub & 25k+ Index (`src/js/sticker-store.js`, `sticker-hub-drawer.js`, `external-sticker-importer.js`, `nex-sticker-matrix.js`, `nex-sticker-suggest.js`):**
  - Free-height draggable keyboard-replacement drawer (`Emoji | GIF | Sticker`) with tap-to-inspect preview sheet and Die-Cut Sticker Studio.
  - WhatsApp (`.wastickers`, `.zip`, `.webp`) and Telegram (`t.me/addstickers/...`) importer into IndexedDB.
  - Built-in **5,050** offline parametric stickers + **25,000+ capacity** WASM CSR lookup (`0.000579 ms`) across Direct Chat, Group Chat, Global Drop, and Reels comments with per-surface ON/OFF toggles in Settings.
- **Offline Autocorrect & Pidgin/Multilingual Lexicons (`src/js/autocorrect/`, `src/js/i18n.js`, `fast-translator-core.js`, `predictive-input.js`):** Local `autocorrect-engine.js`, n-gram context, layout-slip corrector, fuzzy matcher, personal vocab, and split dictionaries (`dictionary-pidgin.js`, `dictionary-swahili.js`, `dictionary-hinglish.js`, `dictionary-arabic.js`, `dictionary-tagalog.js`, `dictionary-indonesian.js`, `dictionary-ru.js`, etc.) + `NexOnDemandLoader` so heavy suites only load when opened.

---

## 1. Why Web + WebAssembly + Native Hosts (Instead of 4 Separate Apps)

Building separate UIs in Kotlin/Jetpack Compose, SwiftUI, WinUI, and GTK for every chat screen, sticker picker, swipe gesture, and encryption flow creates 4× the bugs and feature drift.

NEXCHAT takes a split approach:
1. **One UI Codebase (`dist/`):** Vite builds the HTML/CSS/JS bundles (`chat.html`, `index.html`, `reels.html`, etc.) and `scripts/prepare_dist.js` prepares static assets and stamps per-deploy build IDs (`version.json` + `sw.js`).
2. **One Portable Native Math/Index Core (`public/wasm/nexium_physics.wasm`, `8,897` bytes):** Compiled from `backend/rust_physics_wasm` (`no_std` Rust). Every platform—browser, Android, iOS, Windows, and Linux—runs the exact same zero-GC physics springs, 50-message chat windowing math, and 25k+ sticker prefix binary search.
3. **Thin OS-Native Hosts (`crates/nexium_*`, `android/`, `ios/`):** Instead of shipping a ~150+ MB Electron + Node.js bundle on desktop or doing crypto/storage inside JavaScript on mobile, each OS host provides direct access to CPU instructions, kernel scheduler priorities, OS memory pressure callbacks, and native local vaults:

| Target | Shell / WebView | Native Engine Layer | Binary Footprint / Status |
| :--- | :--- | :--- | :--- |
| **Web / PWA** | Browser (Chromium / Safari / Firefox) | `nexium_physics.wasm` + IndexedDB + `sw.js` | Deployed via Vercel / Firebase Hosting |
| **Android** | Capacitor 8 WebView (`MainActivity.java`) | `libnexium_c_core.so` (C + ARM64 ASM) + `libnexium_rust_android.so` (`352,960` B) | Signed ARM64 APKs (`mainEdition`, `ultra`, `superEdition`) |
| **iOS** | Capacitor 8 `WKWebView` + Swift (`CapApp-SPM`) | `NexNativeCorePlugin.swift` + `nexium_ios_core.c` + ARM64 NEON ASM + `libnexium_engine.a` | Scaffolded (`ios/`); compiled on macOS / GitHub `macos-latest` |
| **Windows** | Edge / Chrome `--app` loopback host (no Electron) | `NEXCHAT_Desktop.exe` (`392,704` B) + `nexium_engine.dll` (`226,304` B) + MS x64 ASM | Built & audited locally via `npm run win:desktop` |
| **Linux** | Chromium / Chrome / Brave / `xdg-open` loopback host | `nexium_desktop_linux` (Rust + POSIX C + x86_64/AArch64 ASM) | Cross-assembled cleanly; ELF linked on Linux / `ubuntu-latest` |

### Honest Architectural Limits
- **Rendering is still DOM/WebView:** C, Rust, and Assembly speed up cryptography, disk I/O, audio peaks, physics stepping, and sticker indexing, which takes load off the JS thread—**but Blink (`WebView`) / `WebKit` still paints HTML & CSS**. If a screen leaves expensive CSS blurs, oversized unwindowed DOM lists, or heavy background timers running, WebView will still drop frames. That is why the native engine is paired with DOM windowing and mobile GPU CSS rules (Section 4).
- **Bundle Size Still Matters:** `dist/chat.js` is now `791.18 kB` (`dist/chunk-chunk-chat-secondary-*.js` `620.70 kB`, `dist/chunk-multilingual-dictionary-*.js` split per locale), with heavy modules split onto on-demand loaders (`window.NexOnDemandLoader` & `window.NexPluginHost`).
- **CamShot Reels Lock:** `reels.html` remains gated behind `#reelsUnderDevLock` for public users while under active development.

---

## 2. How the NEXIUM Engine Works

The native architecture centers on one shared Rust library (`crates/nexium_engine`) plus target-specific C, Assembly, and WASM modules unified in JavaScript by [src/js/nex-native-core.js](src/js/nex-native-core.js) and [src/js/nex-rust-physics.js](src/js/nex-rust-physics.js).

```text
  JavaScript UI (chat.js / nex-cache-engine.js / nex-sticker-suggest.js)
         │
         ├──► src/js/nex-rust-physics.js ──► public/wasm/nexium_physics.wasm (8.9 KB)
         │      • 4x harmonic spring physics, rubber-band swipe damping
         │      • 50-message bidirectional window bounds
         │      • 262,144-posting O(1)+O(log K) CSR prefix sticker index
         │
         └──► src/js/nex-native-core.js
                ├── Android (Capacitor JNI) ──► libnexium_c_core.so + libnexium_rust_android.so
                ├── iOS (Capacitor Swift)   ──► NexNativeCorePlugin.swift + nexium_ios_core.c/.S
                └── Windows / Linux Desktop ──► http://127.0.0.1:<port>/__nex_native/*
                                                  └── crates/nexium_engine + Win32/POSIX + ASM
```

### A. Shared Rust Core (`crates/nexium_engine`)
- **`crypto.rs`:** RFC 8439 ChaCha20-Poly1305 AEAD envelope sealing/opening (`seal_hex` / `open_hex`) and SHA-256 hashing.
- **`journal.rs`:** App-private binary `.njl` local ephemeral TTL journal (`append`, `read_window`, `delete_message`, `purge_expired`, `wipe_all`). Keeps local chat buffers self-expiring instead of growing unbounded.
- **`sticker_trie.rs`:** Packed `u64` prefix index (`partition_point` lookup) sorted by `favourite > recentScore` for native Android/iOS/Desktop queries.
- **`desktop_host.rs`:** Shared single-port static `dist/` HTTP server + `/__nex_native/*` JSON-RPC bridge (`capabilities`, `cpu-profile`, `telemetry`, `boost-priority`, `trim-memory`, `sha256`, `seal`, `open`, `journal/*`, `waveform-peaks`, `sticker-trie/*`) with path-traversal sanitization and `--audit` self-test.
- **`ffi.rs` + `include/nexium_engine.h`:** C ABI (`nexium_*`) consumed by both Android JNI (`backend/rust_android_core`) and iOS Swift (`ios/App/App/NexNativeBridge.h`).

### B. Rust WebAssembly Core (`backend/rust_physics_wasm/src/lib.rs`, ABI `103`)
- Uses a fixed **32 KB zero-GC scratch buffer** (`SCRATCH_BUF`) and static linear-memory tables (zero runtime heap allocator, zero GC pauses):
  - **Spring Channels (`MAX_SLOTS = 8`):** 4× sub-stepped semi-implicit Euler harmonic springs (`spring_slot_set`, `spring_slot_step`, `snap_sheet_target`).
  - **Bidirectional Chat Windowing:** `compute_window_start` / `compute_window_end` slices long conversations to ~50 messages around the anchor/read cursor.
  - **25,000–50,000+ Sticker Prefix Index:** Stores up to `262,144` postings in Structure-of-Arrays layout (`POSTING_KEYS`, `POSTING_RANKS`, `POSTING_SLOTS`) using big-endian packed `u64` prefixes (`2..=8` chars), sorted with deterministic Heap Sort (`sort_range_heapsort`) and indexed by a **`36 × 36` (`1,296` buckets) 2-char CSR directory** (`CSR_START`, `CSR_END`).
  - Because `POSTING_*` live in `.bss` (zero-initialized static memory), expanding capacity to `25k–50k` stickers adds `0` bytes of raw tables to `nexium_physics.wasm` on disk (`8,897` bytes total).

### C. OS-Specific C & Assembly Layers
- **Android (`android/app/src/main/cpp/`):**
  - `nexium_asm_arm64.S`: Reads ARM64 hardware timer (`mrs x0, cntvct_el0` / `cntfrq_el0`), prefetches cache lines (`prfm pldl1keep`), and executes 4-lane NEON SIMD `fabs`/`fmaxnmv` waveform peak detection + 16-byte NEON XOR.
  - `nexium_c_core.c`: Reads `/proc/self/statm`, `/proc/meminfo`, CPU max frequencies, and `sysinfo` for hardware tier classification, applies `setpriority(PRIO_PROCESS, 0, -4)` on active threads, and ties into Android `ComponentCallbacks2.onTrimMemory` inside `NexNativeCorePlugin.java`.
- **Windows (`crates/nexium_desktop_win/`):**
  - `asm/nexium_win_asm.S`: MS x64 ABI assembly reading `rdtsc`, checking `cpuid` flags (`SSE2`, `AES-NI`, `AVX`, `AVX2`), and computing 4-lane SSE2 waveform peaks with `prefetcht0`.
  - `src/win32_cpu.rs`: Calls `kernel32.dll` (`GetSystemInfo`, `GlobalMemoryStatusEx`, `SetPriorityClass` `0x8000` when active / `0x4000` backgrounded, `SetProcessWorkingSetSizeEx` on tab hide) without needing heavy SDK libraries.
- **Linux (`crates/nexium_desktop_linux/`):**
  - `asm/nexium_linux_asm.S`: Multi-arch System V `x86_64` (`rdtsc`, `cpuid`, SSE2 peaks) and `aarch64` (`cntvct_el0`, NEON peaks) assembly.
  - `c/nexium_linux_sys.c`: POSIX `sysinfo`, `/proc/meminfo`, `sysconf`, `setpriority`, and glibc `malloc_trim(0)`.
- **iOS (`crates/nexium_ios/` + `ios/App/App/`):**
  - `asm/nexium_ios_arm64.S`: Mach-O ARM64 NEON assembly (`_nex_ios_arm64_cntvct`, `_nex_ios_arm64_peak_abs_f32`, `_nex_ios_arm64_xor_bytes`) plus `x86_64` simulator fallback.
  - `c/nexium_ios_core.c`: `sysctlbyname`, `os_proc_available_memory()`, Mach `task_info(TASK_VM_INFO)`, and `pthread_set_qos_class_self_np(QOS_CLASS_USER_INTERACTIVE)`.
  - `NexNativeCorePlugin.swift` + `NexiumBridgeViewController.swift`: Registers `NexNativeCore` in Capacitor 8, excludes the `.njl` vault (`Application Support/NEXCHAT`) from iCloud backup, and hooks `UIApplication.didReceiveMemoryWarningNotification`.

---

## 3. Physics, Scrolling & Low-End Speed Engine (`NexRustPhysics` + GPU Compositing)

Standard messaging web apps lag on budget Android phones because scroll listeners allocate GC objects on every frame, long threads dump thousands of DOM nodes at once, and CSS `backdrop-filter: blur(...)` forces full-screen GPU re-rasterization per scroll pixel.

NEXCHAT replaces that with a coordinated **Rust WASM Physics Engine + Windowed DOM + GPU Compositor** pipeline:

### A. Zero-GC Rust WASM Physics & Motion (`backend/rust_physics_wasm/src/lib.rs`, `src/js/nex-rust-physics.js`)
Instead of allocating JS animation objects during touch drags, physics state lives in fixed static arrays (`MAX_SLOTS = 8` spring channels + `32 KB` `SCRATCH_BUF` in linear WASM memory):
- **4× Sub-Stepped Harmonic Springs (`spring_slot_set`, `spring_slot_step`, `spring_slot_retarget`):** Integrates semi-implicit Euler springs at `dt * 0.25` sub-steps (`stiffness` `40..1800`, `damping` `4..160`) with continuous velocity handoff (`spring_slot_retarget`) so interrupted swipes never snap abruptly. Used by chat bubble swipe-to-reply snapback (`chat.js`).
- **Hyperbolic Rubber-Band Damping (`rubber_band_offset`):** Computes `(max_pull * dx) / (dx + knee)` (`72px` max pull, `54px` knee) inside `requestAnimationFrame` for the delegated swipe-to-reply gesture (`translate3d(dampedX, 0, 0)`), giving progressive resistance instead of linear or jittery clamping.
- **Flick Momentum & Sheet Snap Physics (`velocity_ema`, `momentum_project`, `snap_sheet_target`):** Smooths pointer velocity via EMA (`prev * 0.35 + inst * 0.65`) during free-height dragging of the keyboard-replacement Sticker Hub (`src/js/sticker-hub-drawer.js`), classifying upward expand, custom free height, or dismiss threshold (`vel_y < -0.95 && dy < -30`) without layout thrashing. All `setPointerCapture` drags attach `pointercancel` and `lostpointercapture` cleanup so interrupted touches never freeze the UI.

### B. Deterministic Scroll Windowing & DOM Hygiene (`chat.js`, `chat.css`)
- **50-Message Bidirectional Chat Window (`_computeChatMessageWindow` + WASM `compute_window_start` / `compute_window_end`):** Even in multi-thousand-message threads, NEXCHAT mounts only a ~50-message slice (`60%` above, `40%` below the `lastReadMessageId` scroll anchor) and streams adjacent chunks as the user scrolls up or down.
- **Scroll Position Deduplication (`_persistActiveChatScrollState`):** Suppresses redundant scroll writes unless scroll delta exceeds `12px` or visible message anchor changes, and debounces IndexedDB cache flushes (`_debouncedSaveMessagesToCache`).
- **Row Containment & Offscreen Deferral:** Message rows use `contain: layout style paint` and `content-visibility: auto`; offscreen voice notes use `preload="none"` and hydrate lazily via a shared `IntersectionObserver` (`180px` rootMargin).
- **Smooth Scroll Coordination:** Desktop smooth scrolling uses `Lenis` (`window.lenis`) paired with automatic pause/resume hooks in `nex-battery-lifecycle.js` when backgrounded.
- **Zero Scroll Blur on Mobile (`@media (max-width: 768px)`):** Disables heavy `backdrop-filter: blur(...)` inside mobile scrollable message lists, headers, and bottom sheets while moving sheet transitions exclusively onto GPU `translate3d` and `opacity`.

### C. Low-End Hardware Tiering, Sticker Matrix & Battery Lifecycle
1. **Default Lightweight Mode (`src/js/low-end-perf.js`):**
   - If `nex_low_end_mode` has not been customized, it defaults to `nex-low-end` (`active: true`) rather than turning on heavy effects everywhere. Flagship profiles (`>= 14 GB` RAM + `>= 8` cores) or explicit user opt-in in Settings (`nex_liquid_glass_fx`, `nex_120hz_motion`) can unlock richer visual modes.
2. **Zero-Bloat 5,050+ Sticker Auto-Suggest (`src/js/nex-sticker-matrix.js`, `src/js/nex-sticker-suggest.js`):**
   - Instead of packing 5,000+ `.webp` files (~125+ MB), `NexStickerMatrix` stores lightweight metadata for **5,050 parametric vector stickers** (101 moods × 10 shapes × 5 palettes) plus user-imported WhatsApp/Telegram packs.
   - When typing a word prefix (`>= 2` chars like `smi`), `nexium_physics.wasm` O(1) CSR + O(log K) binary search returns matching slot IDs in **`~0.000579 ms`**, and `<svg>` data URLs are generated **only for the 20 visible horizontal strip tiles** (+15 on scroll) behind a `120`-entry LRU cache that purges automatically on `nex:native-trim-memory`.
3. **Battery & Background Sleep Lifecycle (`src/js/nex-battery-lifecycle.js`):**
   - Coordinates `@capacitor/app` `appStateChange`, `visibilitychange`, `pagehide`/`pageshow`, and `online`/`offline`.
   - When backgrounded (unless media/call playback is active), it pauses `gsap.globalTimeline`, stops `Lenis`, suspends idle Web `AudioContext`s, lowers native thread priority, trims desktop working sets / purges expired `.njl` journal items, and stops unnecessary typing-indicator network writes.
   - We intentionally **do not** request `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` or `MANAGE_EXTERNAL_STORAGE` in [AndroidManifest.xml](android/app/src/main/AndroidManifest.xml), keeping background battery usage friendly and Play Store compliant while using app-private internal storage (direct POSIX I/O without Scoped Storage FUSE overhead).

---

## 4. How the Offline & Local-First Engine Works

NEXCHAT operates under a strict **Local-First Privacy Model**: cloud backends act as ephemeral relays (delete-on-delivery where permitted, 7-day max relay TTL for messages, 24-hour TTL for Status), while the user's device holds local state and cleans it on uninstall.

1. **Quota-Safe Storage & Fetch Guard (`src/js/nex-offline-bootstrap.js`):**
   - Wraps `Storage.prototype.setItem` globally: if `localStorage` hits `QuotaExceededError`, it automatically evicts `nex_vcache_*`, old media cache keys, and compacts oversized `nexchat_messages_*` snapshots (stripping `data:` URIs > 2 KB) instead of crashing the UI.
   - Intercepts relative `/api/*` `fetch()` calls when running inside Capacitor (`capacitor://`, `ionic://`, `file://`) or the desktop loopback shell (`127.0.0.1:18492..18549`) to route cleanly to the live API origin, and fails fast with synthetic HTTP `503` JSON when `navigator.onLine === false`.
2. **Cache-First Engine + Native `.njl` Mirror (`src/js/nex-cache-engine.js`, `src/js/offline-queue.js`):**
   - **IndexedDB (`NEXCHATCacheEngineDB` v2 + `nexchat_offline_db`):** Stores `chatsCache`, `messagesCache`, `mediaBlobs`, `scrollState`, `callLogs`, and the outbound `offline_queue`.
   - **Native Journal:** On Android/iOS/Desktop, `nex-cache-engine.js` mirrors transient records into `crates/nexium_engine`'s binary `.njl` vault with TTL auto-purge.
   - **Reconnect Flush:** `OfflineQueueEngine` tracks `online`/`offline` beacons and automatically flushes queued outbound payloads in timestamp order when connectivity returns.
3. **Service Worker Strategy (`sw.js`):**
   - Only handles lightweight same-origin static assets (`STATIC_FILES`).
   - Strictly bypasses cross-origin CDNs/SDKs (to avoid tripping strict `connect-src` CSP), HTML page navigations, `/__/auth/*`, `/api/*`, `version.json`, and core JS/CSS bundles so users always receive fresh code updates.

---

## 5. How Fortress Security Works (Client + Server Edge)

Fortress runs as a two-sided defense: fast pre-checks on-device + authoritative enforcement on Vercel/Node serverless handlers.

### Client Shield (`src/js/security-shield.js` — v13.0.0)
- Runs locally in both online and `offline_only` modes before outbound messages, Global Drops, or Reels comments are dispatched.
- Scans inputs against **XSS** (`<script>`, event attributes, `javascript:` URIs), **SQLi** (`UNION SELECT`, boolean tautologies), shell/Node execution patterns, **prompt-injection**, and accidental **secret leaks**.
- Collects lightweight interaction signals (keystroke timing intervals, paste detection, touch/mouse presence) without sending raw keystroke logs over the network.

### Server-Side Edge Engine (`api/_security.js` + `api/_fortress/*` — Layers 1–66)
All API endpoints run through shared security middleware:
- **Multi-Origin CORS & Security Headers (`applySecurityHeaders`, `handleCors`):** Permits web production hosts alongside Capacitor mobile schemes (`capacitor://localhost`, `ionic://localhost`, `https://localhost`).
- **Authentication & Constant-Time Checks:** Verifies Firebase ID tokens and HMAC/secret comparisons via `constantTimeEqual` to eliminate timing leaks.
- **Sliding-Window Rate Limit + Strike Escalation:** Caps bursts at `60` requests/minute per IP; repeated violations trigger progressive auto-jail (`5 min` → `30 min` → `24 hr`, with a human-review appeal record).
- **Binary / Shellcode Heuristics (`simdScan` & `inspectBytes`):** Inspects suspicious hex/binary payloads for NOP sleds (`0x90`), register-zeroing sequences (`0x31 0xc0`), syscall opcodes, and `/bin/sh` markers, returning deterministic risk scores without executing untrusted payloads.

---

## 6. How the Backend & Serverless API Work (`api/`)

NEXCHAT uses a hybrid serverless + BaaS architecture (zero long-running stateful chat DB storing permanent history):

| Layer / File | Role |
| :--- | :--- |
| **Real-Time Messaging & Sync** | **Supabase Realtime** (WebSockets + Postgres channels) paired with **Dual Cloud Firestore** (`firestore.rules` primary + `firestore2.rules` secondary shard) with strict TTLs and recipient delete-after-delivery enforcement. |
| **Native OAuth (`nexotech.nexapp`)** | Release-signed Android Google Credential Manager + Chrome Custom Tabs OAuth for GitHub (`/__/auth/handler`) via `@capacitor-firebase/authentication`. |
| **`api/chat.js`** | ChronEX AI chat, summarization, translation (`_translate.js`), and TTS (`_tts.js`) proxy with server-side quota enforcement. |
| **`api/transcribe.js`** | Audio voice-note speech-to-text transcription. |
| **`api/upload.js`, `api/serve-blob.js`, `api/imagekit-auth.js`** | Ephemeral media upload signing and delivery across Vercel Blob, Cloudinary, ImageKit, and `/api/telegram-stickers` (official Bot API sticker pack proxy, keeping bot tokens off the client). |
| **`api/send-email-alert.js`** | Split SMTP email routing with per-recipient rate limits (`5 / 15 min`) and HTML templates: routes registration welcomes, badges, moderation/spam warnings, and Reels waitlist alerts through `nexchatlab@gmail.com` while keeping operational resets/alerts isolated via server env vars. |
| **`api/heal.js` & `api/health.js`** | Auto-heal diagnostics, push notification dispatch (`_notify.js`), LiveKit WebRTC room tokens (`_livekit-token.js`), cloud defense status, CDN ping, and registration abuse guard (`_register-guard.js`). |
| **`api/reels.js`** | Reels metadata/admin verification (`verifyReelsAdmin`). |
| **`vite.config.js` (`vercelApiDevPlugin`)** | Executes `api/*.js` routes directly inside `npm run dev` so local development mirrors Vercel production endpoints. |

> **Security Hygiene:** All API keys, SMTP App Passwords, Firebase Admin keys, Android release keystore credentials (`android/keystore.properties`), `android/app/google-services.json`, and `email-config.json` are excluded from git and client bundles via `.gitignore` and configured solely via environment variables / local private files.

---

## 7. Measured Timings & Binary Sizes (Observed in Repo Builds)

All values below were directly measured from the compiled artifacts in this repository:

| Metric / Artifact | Measured Result | Context / Command |
| :--- | :--- | :--- |
| **Rust WASM Sticker Lookup (`25,000` stickers)** | **`0.000579 ms`** (~579 ns/query) | Average across 10,000 `"smi"` queries over `235,000` CSR postings in `dist/wasm/nexium_physics.wasm` (ABI `103`); index commit `172.76 ms`. |
| **Parametric Matrix Catalog** | **`5,050` offline stickers** | `src/js/nex-sticker-matrix.js`; `881` bytes SVG on first render, lazy-rendered per visible tile. |
| **`public/wasm/nexium_physics.wasm`** | **`8,897` bytes** | `scripts/build-rust-wasm.ps1` (`wasm32-unknown-unknown --release`, zero-GC `no_std`). |
| **Windows Native Host** | **`392,704` B + `226,304` B** | `dist-desktop/NEXCHAT_Desktop.exe` + `dist-desktop/nexium_engine.dll` (`scripts/build-win-desktop.ps1`, `--audit` exit `0`). |
| **Android Rust Core (ARM64)** | **`352,960` bytes** | `android/app/src/main/jniLibs/arm64-v8a/libnexium_rust_android.so` (`scripts/build-rust-android.ps1`). |
| **Rust Unit Tests** | **`3/3` WASM + `4/4` Engine pass** | `cargo test` on `backend/rust_physics_wasm` and `crates/nexium_engine` (including 25k scale tests). |
| **Vite Production Bundle** | **`19.15 s` build** (`dist/chat.js` `1,111.34 kB`) | `npm run build` (`vite build && node scripts/prepare_dist.js`). |

*(Note: Hardware timings reflect this Windows development machine — 8 cores, ~16 GB RAM — and real-world Android/iOS timings vary by device SoC. No code claims microsecond sub-clock fantasies; `~579 ns` lookup means keystroke matching stays far below a `16.6 ms` 60Hz frame budget.)*

---

## 8. Building & Running Locally

### Prerequisites
- **Node.js `22+`** & `npm` (`.npmrc` sets `legacy-peer-deps=true` for Firebase v9 + Capacitor 8 compatibility)
- **Rust (`rustup` + `cargo`)** with targets `wasm32-unknown-unknown`, `aarch64-linux-android`, `x86_64-pc-windows-msvc` (plus `aarch64-apple-ios`, `aarch64-apple-ios-sim` for iOS)
- **LLVM / Clang**, **Android SDK + NDK `28.2.13676358` + JDK 17/21** (Android), **MSVC Build Tools** (Windows native desktop), and **Xcode on macOS** (for iOS `.ipa` linking)

### Core Commands

```bash
# 1. Install dependencies & run local dev server (with live /api/* dev plugin)
npm install
npm run dev

# 2. Rebuild Rust WebAssembly core (public/wasm/nexium_physics.wasm)
npm run wasm:build

# 3. Build production web bundle (dist/)
npm run build

# 4. Build & audit zero-bloat Windows native desktop host (dist-desktop/NEXCHAT_Desktop.exe)
npm run win:desktop

# 5. Build Linux native host (run on Linux / Ubuntu CI)
npm run linux:desktop

# 6. Rebuild Android Rust .so + sync Capacitor + assemble APKs
npm run rust:android
npm run android:sync
npm run android:build

# 7. Build iOS native Rust/C/ARM64 XCFramework + sync (run on macOS / CI)
npm run rust:ios
npm run ios:sync
```

### 5. Modular Feature Plugin Architecture (`NexPluginHost` + `src/features/registry.js`)
New chat or UI capabilities must attach externally instead of bloating `chat.js` (`26,531` lines) or `chat2.js` (`17,010` lines), and must **not** introduce a `chat3.js`:
1. **Isolated Feature Module (`src/features/<feature-name>/index.js`):** Export `init(host, context)` (and optional `open(host, context)`). Vite code-splits each module into its own `dist/chunk-*.js` with zero boot parse cost on low-end phones.
2. **Single Lazy Registry (`src/features/registry.js`):** Add one descriptor (`{ id, slot, label, icon, load: () => import('./<feature-name>/index.js') }`) to `FEATURE_PLUGINS`. Supported slots: `chatHeader`, `composerAttach`, `messageMenu`, `updatesTab`, `settingsSection`.
3. **Host Contract (`src/features/plugin-host.js` / `window.NexPluginHost`):** Subscribe via `host.on('app:pluginsReady' | 'nav:change' | 'chat:open', fn)` and call `host.api` (`getMyUID()`, `getMyUsername()`, `getMyProfilePic()`, `getCurrentChat()`, `showNotif()`, `loadLazyFeature()`, `openChat()`, `navigate()`).

### Related Engineering Docs in Repo
- [AGENTS.md](AGENTS.md) — Workspace engineering rules enforced across every agent session (includes the Plugin Architecture rule).
- [ready.md](ready.md) — Pre-launch QA checklist, device verification items, and remaining deploy blockers.
- [ENGINE_AND_STICKER_SPEC.md](ENGINE_AND_STICKER_SPEC.md) — Low-level CPU engine inventory & TikTok-style prefix sticker spec.
- [STICKER_CATALOG_SPEC.md](STICKER_CATALOG_SPEC.md) — 25k–100k+ CSR sticker scale architecture.
- [clean-up.md](clean-up.md) — Phased workspace cleanup runbook for developers and coding agents.

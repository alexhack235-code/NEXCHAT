# NEXCHAT Low-End Performance & Reverse Analysis Report

**Status**: Milestone 4 Post-Optimization Verification Complete (**All Gate 1 Checks Passed**)  
**Baseline Artifact**: `docs/perf-baseline.json`  
**Post-Optimization Artifact**: `docs/perf-post.json`  
**Automated Harness**: `scripts/profile_low_end_cdp.py`  
**Targets Covered**: Web / PWA (`dist/`, `vercel.json`), Capacitor Android (`android/`, `capacitor.config.json`), Windows Desktop & Native Binaries (`scripts/NexChatDesktopHost.cs`, `dist-desktop/`, `native/`)

---

## 1. Executive Summary

Low-end device lag in NEXCHAT is **not** caused by native C/Rust/Win32 security layers (`fortress_native.dll`, `nexium_core.dll`, or the W^X/RDTSC sandbox host). Native benchmarks execute in sub-20ms bursts with zero heap leaks (`ProcessHeap Busy Delta: 0 bytes` across 10,000 iterations).

Instead, severe lag on constrained devices is caused by **five compounding web/WebView bottlenecks**:
1. **Unconditional Boot Script & Stylesheet Flood**: `chat.html` (818 KB, 12,431 lines, ~30,900 DOM nodes) loads 32+ stylesheets and ~45 eager scripts, plus a post-load queue of **91 additional scripts** (`autocorrectQueue` 21 files + `secondarySuites` 70 files) that auto-execute even when `nex-low-end` is active. Static top-level imports in `chat2.js` (`global-drop-engine.js`, 274.8 KB) and `src/js/fast-translator-core.js` (`languages/index.js`, 556.3 KB) force ~831 KB of non-critical JS to parse and compile on every cold start.
2. **High-End / Heavy Default Configuration**: On desktop/laptop/high-DPR devices (`deviceMemory > 4` or `cores > 4`), NEXCHAT boots with `isLowEnd = false`, writes `nex_liquid_glass_fx = "true"` during `applyBubbleTheme('telegram-glass')`, enables `motion-120hz` by default (`!== 'false'`), and only falls back after a 1.4s slow-frame probe—leaving contradictory flags active (`chk120HzChecked=true`, `chkLiquidGlassChecked=true`) while paying 215 `backdrop-filter` rules and 62 `infinite` CSS animations during initial paint.
3. **Uncached Serving (`no-store`)**: Both `vercel.json` (`.html`, `.css`, `.js`, `/src/js/*`) and `scripts/NexChatDesktopHost.cs` (line 347, every loopback response) send `Cache-Control: no-cache, no-store, must-revalidate`, disabling Chromium's HTTP disk cache and V8 bytecode cache and forcing ~8.7 MB across 113–131 same-origin requests to be re-parsed on every launch.
4. **Android WebView Overdraw Layering**: `MainActivity.java:39` forces `webView.setLayerType(View.LAYER_TYPE_HARDWARE, null)` on top of `android:hardwareAccelerated="true"`, allocating an extra offscreen FBO layer alongside CSS `backdrop-filter` compositing on budget Mali/Adreno GPUs, while `capacitor.config.json` holds the splash screen for `2000ms` with `showSpinner: true`.
5. **R3 Hydration TDZ Defect in `chat.js`**: Synchronous boot execution at `chat.js:20534` calls `_hydrateContactListFromLocalCacheSync()` before `let _preWarmIdleToken` (`chat.js:29203`), `const _volatileChatPreviewCipherCache` (`chat.js:29368`), and `const CHAT_LIST_INITIAL_PAGE_SIZE` (`chat.js:29766`) are initialized, throwing a Temporal Dead Zone `ReferenceError` that is silently caught at line `29902` and leaves `#contactList` unhydrated (`0/25` contacts).

---

## 2. Baseline Low-End Profiling Methodology

All baseline telemetry was captured **prior to any application source edits** via `scripts/profile_low_end_cdp.py --mode baseline` serving `dist/` (`Cache-Control: no-cache, no-store, must-revalidate`) over `127.0.0.1` to headless Microsoft Edge (`--headless=new`) with isolated `Target.createBrowserContext` incognito profiles per scenario.

### Constrained Hardware Simulation Profiles
- **Profile A — Low-End Mobile WebView Sim**: `360x780`, `deviceScaleFactor: 2`, `mobile: true`, Android 11 WebView UA (`SM-A125F`), `Emulation.setCPUThrottlingRate({ rate: 4 })`.
- **Profile B — Low-End Desktop App Sim**: `1280x820`, `deviceScaleFactor: 1`, `mobile: false`, `Emulation.setCPUThrottlingRate({ rate: 4 })`.

### Scenarios Tested
1. **Scenario 1 — Cold Unauthenticated `index.html`**: Clean `localStorage`, measuring load timing, TBT, Long Tasks, Script/Layout/RecalcStyle duration, DOM nodes, and `#nexshotFusionOverlay` / snow state.
2. **Scenario 2 — `index.html -> chat.html` Fast-Splash Redirect**: `auth_uid` seeded in `localStorage`, verifying non-stalling redirect into `chat.html`.
3. **Scenario 3a — Authenticated `chat.html?test_auth=true` (Clean Default `localStorage`)**: Verifies out-of-the-box tier classes (`nex-low-end`, `nex-liquid-glass`, `motion-120hz`), boot CPU/memory/network cost, and 45-frame `rAF` scroll jitter.
4. **Scenario 3b — Authenticated `chat.html?test_auth=true` (Seeded 25 Contacts + E2EE Preview Rows + IndexedDB History)**: Verifies instant `#contactList` hydration, progressive pagination, chat open + `.nex-msg-translate-btn` 8px `#00FFC6` styling, `messageInput` alias, E2EE `skipReplayTrack`, and `#chkLowEndFastMode` toggle persistence.

---

## 3. Measured Baseline Performance Hotspots (`docs/perf-baseline.json`)

### 3.1 Profile A — Low-End Mobile WebView Sim (360x780, dpr=2, 4x CPU)

| Metric | Scenario 1 (`index.html`) | Scenario 2 (Fast-Splash) | Scenario 3a (`chat.html` Clean) | Scenario 3b (`chat.html` Seeded 25) |
|---|---:|---:|---:|---:|
| `domContentLoadedMs` | 37,973 ms | 8,641 ms | 9,742 ms | 8,237 ms |
| `loadEventMs` | 38,094 ms | 9,669 ms | 11,158 ms | 9,522 ms |
| `totalBlockingTimeMs` (TBT) | 1,720 ms | 5,367 ms | **6,747 ms** | **5,890 ms** |
| `longTaskCount` (>=50ms) | 9 | 22 | **26** | **28** |
| `maxTaskDurationMs` | 935 ms | 2,184 ms | **2,434 ms** | **2,288 ms** |
| `scriptDurationMs` | 1,712.64 ms | 3,560.08 ms | **4,060.91 ms** | **4,033.45 ms** |
| `layoutDurationMs` | 2,289.10 ms | 983.99 ms | 1,195.12 ms | 1,112.38 ms |
| `recalcStyleDurationMs` | 517.74 ms | 1,572.99 ms | **1,792.94 ms** | **1,513.13 ms** |
| `jsHeapUsedMB` | 5.20 MB | 8.32 MB | 11.37 MB | 19.69 MB |
| `domNodeCount` | 921 | 30,624 | **30,926** | **30,961** |
| `sameOriginRequestCount` | 14 | 114 | **113** | **127** |
| `sameOriginTransferBytes` | 1.99 MB | 10.70 MB | **8.71 MB** | **8.71 MB** |
| `totalRequestCount` / `Bytes` | 28 / 2.49 MB | 128 / 11.15 MB | 131 / 9.21 MB | 149 / 9.20 MB |
| Scroll `p95FrameMs` / `maxFrameMs` | — | — | 30.2 ms / 89.7 ms | **42.6 ms / 79.0 ms** |
| Scroll dropped (>33ms / >50ms) | — | — | 2 / 1 | 4 / 2 |
| `uncaughtErrors` | 0 | 0 | 0 | 0 |

### 3.2 Profile B — Low-End Desktop App Sim (1280x820, dpr=1, 4x CPU)

| Metric | Scenario 1 (`index.html`) | Scenario 2 (Fast-Splash) | Scenario 3a (`chat.html` Clean) | Scenario 3b (`chat.html` Seeded 25) |
|---|---:|---:|---:|---:|
| `domContentLoadedMs` | 4,491 ms | 8,113 ms | 8,569 ms | 8,425 ms |
| `loadEventMs` | 4,631 ms | 9,473 ms | 10,112 ms | 9,870 ms |
| `totalBlockingTimeMs` (TBT) | 1,079 ms | 5,525 ms | **5,784 ms** | **6,714 ms** |
| `longTaskCount` (>=50ms) | 6 | 20 | **29** | **33** |
| `maxTaskDurationMs` | 980 ms | 2,445 ms | **2,474 ms** | **2,510 ms** |
| `scriptDurationMs` | 1,363.98 ms | 3,236.78 ms | **3,911.49 ms** | **4,964.23 ms** |
| `layoutDurationMs` | 1,962.98 ms | 1,194.03 ms | 1,186.98 ms | 1,264.49 ms |
| `recalcStyleDurationMs` | 584.35 ms | 1,791.74 ms | **1,768.96 ms** | **1,803.32 ms** |
| `jsHeapUsedMB` | 5.12 MB | 10.62 MB | 11.22 MB | 21.03 MB |
| `domNodeCount` | 911 | 30,824 | **30,935** | **34,141** |
| `sameOriginRequestCount` | 14 | 115 | **131** | **150** |
| `sameOriginTransferBytes` | 1.99 MB | 10.70 MB | **8.70 MB** | **8.71 MB** |
| `totalRequestCount` / `Bytes` | 24 / 2.45 MB | 129 / 11.15 MB | 148 / 9.15 MB | 173 / 9.32 MB |
| Scroll `p95FrameMs` / `maxFrameMs` | — | — | **80.9 ms / 91.8 ms** | **97.6 ms / 613.6 ms** |
| Scroll dropped (>33ms / >50ms) | — | — | **6 / 4** | **5 / 4** |
| `uncaughtErrors` | 0 | 0 | 0 | 0 |

### 3.3 Baseline Default-Behavior & Functional Observations
- **Profile B Default Tier Failure (`Scenario 3a`)**: `window.__NEX_PREPAINT_STATE__` booted with `isLowEnd: false` (`reason: "high-end"`), `glassActive: true`, `noRim: false`. `chat.js` `applyBubbleTheme('telegram-glass')` persisted `nex_liquid_glass_fx = "true"`, and `chk120HzProMotion` enabled `motion-120hz` (`chk120HzChecked: true`). Only after the 1.4s slow-frame probe did `nex-low-end` flip on (`lowEndReason: "slow-frame-probe"`), leaving `motion-120hz: true`, `chkLowEndChecked: false`, and `chkLiquidGlassChecked: true` in an inconsistent state.
- **Scenario 3b R3 Hydration Failure**: `firstHydrationCount = 0`, `paginatedRenderedCount = 0`, `openedChatBubbles = 0`, `translateBtnFound = false` across both profiles (root cause analyzed in Section 7).
- **Verified Baseline Invariants**: `messageInputAliasOk = true`, `e2eeSkipReplayOk = true`, `#chkLowEndFastMode` persistence `persistOk = true`, `Scenario 2` fast-splash redirect `redirectedToChat = true`.

### 3.4 Asset, CSS & `dist/` Footprint Breakdown
- **`dist/` Total Footprint**: **679 files, 86,141,262 bytes (82.15 MiB)**:
  - `assets/`: 175 files, 50.94 MB (`.jpg` wallpapers/media 34.39 MB, `.glb` 3D models 12.43 MB, `.png` textures 12.45 MB)
  - `(root)`: 186 files, 21.58 MB (`chat.js` 1.15 MB, two `chunk-chunk-chronex-*.js` bundles 1.14 MB each, `chat.css` 1.03 MB)
  - `src/`: 266 files, 6.91 MB (`languages/index.js` 556.3 KB, `global-drop-engine.js` 274.8 KB, `chat-professional-suite.js` 197.5 KB, `nex-mobile-audit-runtime.js` 59.0 KB)
  - `js/`: 14 files, 1.17 MB; `css/`: 30 files, 1.10 MB
- **CSS Heavy Selector Density**:
  - `chat.css`: 591,881 bytes, **155** `backdrop-filter` rules, **84** `@keyframes`, **35** `infinite` loops
  - `chat2.css`: 244,355 bytes, **42** `backdrop-filter` rules, **28** `@keyframes`, **21** `infinite` loops
  - `css/layout-declutter.css`: 249,032 bytes, **18** `backdrop-filter` rules, **2** `@keyframes`, **6** `infinite` loops
  - Total across core 3 stylesheets: **215 `backdrop-filter` rules** and **62 `infinite` animation declarations**, plus `chat.html` inline `chronex-neural-dot` / `token-balance-skeleton` / `wavePulse` animations and blocking links (`status-elite-suite.css`, `chat-experience-studio.css`, `nex-status-audio.css`).
- **Main-Thread Hot Paths (`chat.js` & Runtime Monitors)**:
  - `chat.js`: 11 `setInterval` loops (including 250ms `_slowModeTimerInterval` and 10s `_realtimePollInterval`), 7 `MutationObserver` instances, 34 `requestAnimationFrame` sites.
  - `src/js/nex-mobile-audit-runtime.js`: `MutationObserver` querying `[class*="-modal"]` over a **30,926-node** DOM (`recalcStyleDurationMs` ~1.79s per load).
  - Unconditional boot scripts: 21 `autocorrectQueue` dictionaries (>1.1 MB) + 70 `secondarySuites` scripts auto-queued via `loadScriptsSequentially` after `window.load` regardless of `nex-low-end`, causing **113–131 same-origin requests** on an idle clean load.

---

## 4. Windows Desktop Host & Native / x64dbg / x32dbg / PDB Reverse Analysis

### 4.1 `scripts/NexChatDesktopHost.cs` Analysis
- Compiled into 4 host binaries: `NEXCHAT.exe` (MAIN), `NEXCHAT_Super.exe`, `NEXCHAT_Ultra.exe`, and `NEXCHAT_x32.exe` (`-platform:x86`).
- On startup, `RunSandboxDiagnosticCheck()` executes a 4 KB `VirtualAlloc(MEM_COMMIT | MEM_RESERVE, PAGE_READWRITE)` -> canary `90 90 90 C3` -> `VirtualProtect(PAGE_EXECUTE_READ)` -> `FlushInstructionCache` -> `VirtualFree`, checks `IsDebuggerPresent()` / `CheckRemoteDebuggerPresent()`, binds `HttpListener` on `127.0.0.1:18492..18549`, and spawns `msedge.exe --app=...` (or Chrome fallback).
- **Measured Bottleneck (`NexChatDesktopHost.cs:347`)**: Unconditionally sets:
  ```csharp
  ctx.Response.Headers["Cache-Control"] = "no-cache, no-store, must-revalidate";
  ```
  on every file extension (`.html`, `.js`, `.css`, `.png`, `.jpg`, `.woff2`), providing **zero `ETag` / `Last-Modified` / `304 Not Modified`** handling and forcing Edge App Mode to re-read and re-compile all 100+ assets from disk on every launch.

### 4.2 Native Binary Audits (Non-Blocking CLI Execution)
All native audits were executed directly and exited cleanly (`0`):
- **`.\dist-desktop\NEXCHAT.exe --audit`**: Exit `0` (`[NEXCHAT SANDBOX] Diagnostic audit completed successfully.`).
- **`.\dist-desktop\NEXCHAT_Native_x64.exe --audit --nopause`**: Exit `0`.
  - Stage 1 (PEB `GS:[0x60]`): `BeingDebugged=0`, `NtGlobalFlag=0x0`, `RDTSC=78,239 cycles`.
  - Stage 2 (Native DLLs): `fortress_native.dll` (`32/32` exports), `nexium_core.dll` (`15/15` exports), `RDTSC=4,160,565 cycles`.
  - Stage 3 (Benchmarks): `AVX2 SIMD Scan x10,000 = 27,110,779 cycles (18,097 us)`, `ChaCha20-256B x5,000 = 16,476,894 cycles (11,002 us)`, `Kyber NTT+iNTT x1,000 = 11,608,424 cycles (7,751 us)`, `Rust Core = 381,476 cycles (sim_accum=1989, rc=1)`.
  - Stage 4 (Arenas & Heap): `MemoryArena 512 KB (43 KB used, 481 KB slack)`, `SPSC Ring 327 KB (960/1024 idle)`, `W^X PAGE_EXECUTE_READ OK (ret=42)`, `Active Win32 Heaps: 3`.
  - Stage 5 (`dist/` scan): **679 files, 86,141,262 bytes (82 MB)**.
- **`.\dist-desktop\NEXCHAT_Native_x32.exe --audit --nopause`**: Exit `0`. WOW64 (`IsWow64Process=1`), `FS:[0x18]`/`FS:[0x30]`, 32-bit `HeapAlloc(4096)` + W^X `VirtualAlloc` (`211,762 cycles`), `Edge Guard Checks: 6/6 passed`.
- **`.\dist-desktop\NEXCHAT_x64_BugProbe.exe --nopause`**: Exit `0`. `BUGPROBE SUMMARY: passes=20 bugs_confirmed=0 isolated_faults=3`, `ProcessHeap Busy Delta: 0 bytes`, `VM Private Commit Delta: 0 bytes` across 10,000 iterations.

### 4.3 CodeView PDB Symbol & Probe Script Verification
All CodeView PDBs exist alongside binaries in `dist-desktop/` and contain every symbolic breakpoint target referenced in `dist-desktop\nexchat_x64dbg_probe.txt` and `dist-desktop\nexchat_x32dbg_probe.txt`:
- `dist-desktop/NEXCHAT_Native_x64.pdb` (139,264 B): `5/5` stage symbols (`nex_stage_peb_and_debugger_probe`, `nex_stage_load_native_dlls`, `nex_stage_bench_fortress_and_rust`, `nex_stage_container_and_heap_audit`, `nex_stage_scan_dist_bundle_footprint`).
- `dist-desktop/fortress_native.pdb` (159,744 B): `2/2` (`fortress_simd_scan`, `fortress_vault_chacha20_stream`).
- `dist-desktop/nexium_core.pdb` (516,096 B): `1/1` (`nexium_cosine_similarity`).
- `dist-desktop/NEXCHAT_Native_x32.pdb` (118,784 B): `6/6` (`_main`, `_nex_x32_stage_peb_wow64_probe`, `_nex_x32_stage_pointer_width_checks`, `_nex_x32_stage_heap_and_wx_probe`, `_nex_x32_stage_arena_edge_checks`, `_nex_x32_stage_scan_dist_footprint`).
- `dist-desktop/NEXCHAT.pdb` (22,016 B): `2/2` (`NexChatDesktopHost`, `RunSandboxDiagnosticCheck`).

### 4.4 Provenance of Desktop Diagnostic Logs
- `C:\Users\USER\Desktop\Fortress_x64dbg_diagnostic.log` (2026-12-05 04:53:44 UTC, PID `24596`, Base `0x4A0000`, `Module File Path: C:\Users\USER\Desktop\ai-security-scanner\sandbox\Fortress_ASM_Sandbox_Harness.exe`) and `C:\Users\USER\Desktop\x64dbg_diagnostic.log` (2026-11-14 12:10:07 UTC, PID `22128`, Base `0x4D0000`, `Module File Path: C:\Users\USER\Desktop\Fortress_ASM_Sandbox_Harness.exe`) were generated by external `Fortress_ASM_Sandbox_Harness.exe` binaries (Fortress L1–L66 ASM harness sharing W^X `PAGE_READWRITE -> PAGE_EXECUTE_READ`, monotonic RDTSC, and PEB+0x30 / Anti-ScyllaHide syscall verification with NEXCHAT's `fortress_native.dll` & `NexChatDesktopHost.cs`).
- Both logs report `0` errors/faults, confirming the native Fortress W^X / RDTSC security path is healthy and does **not** cause NEXCHAT UI lag.

---

## 5. Web/PWA Caching & Capacitor Android WebView Analysis

### 5.1 Web/PWA (`vercel.json`)
- Lines 69–111 of `vercel.json` apply `Cache-Control: no-cache, no-store, must-revalidate, max-age=0` to `/.*\.html`, `/.*\.css`, `/.*\.js`, and `/src/js/(.*)`.
- Removing `no-store` from `.css`, `.js`, and `/src/js/(.*)` (replacing with `public, max-age=0, must-revalidate`) enables browser disk and V8 bytecode caching while preserving deploy-time ETag revalidation.

### 5.2 Capacitor Android (`MainActivity.java`, `AndroidManifest.xml`, `capacitor.config.json`)
- `AndroidManifest.xml` already sets `android:hardwareAccelerated="true"` and `android:largeHeap="true"`.
- `MainActivity.java:39` additionally calls `webView.setLayerType(View.LAYER_TYPE_HARDWARE, null)`, forcing a redundant full-WebView hardware FBO layer on top of hardware-accelerated window compositing. On low-end Mali/Adreno GPUs, combining a full-screen `LAYER_TYPE_HARDWARE` backing store with 215 CSS `backdrop-filter` layers multiplies GPU tile memory pressure and frame drops (`p95 = 42.6ms` under 4x CPU load). Changing line 39 to `View.LAYER_TYPE_NONE` (while preserving `NexAndroidEdition` and all `WebSettings`) removes the redundant offscreen surface.
- `capacitor.config.json` sets `SplashScreen.launchShowDuration: 2000` and `showSpinner: true`, adding ~1.6s of artificial splash hold on top of WebView startup.

---

## 6. R3 Continuity Assessment & Actionable Findings

All 7 uncommitted files (`index.html`, `chat.js`, `chat2.js`, `chat.css`, `chat2.css`, `css/layout-declutter.css`, `src/js/e2ee-crypto-vault.js`) were audited against Scenario 3b telemetry:
1. **Critical TDZ Bug Blocking Instant Hydration (`chat.js`)**:
   - `chat.js:20534` invokes `setupInitialization()` -> `_hydrateContactListFromLocalCacheSync()` synchronously during ES module evaluation (`document.readyState === 'interactive'`).
   - `_hydrateContactListFromLocalCacheSync()` calls `preWarmRecentChatsFromIndexedDB` (`chat.js:29839`), which accesses `let _preWarmIdleToken` (`chat.js:29203`), `_volatileChatPreviewCipherCache` (`chat.js:29368`), and `CHAT_LIST_INITIAL_PAGE_SIZE` / `CHAT_LIST_CHUNK_SIZE` (`chat.js:29766-29767`).
   - All four `let`/`const` bindings sit 8,600–9,200 lines **below** `setupInitialization()`, throwing a Temporal Dead Zone `ReferenceError` that is silently caught by `try { ... } catch (_) {}` (`chat.js:29902`). **Milestone 3 must hoist those declarations above `setupInitialization()`.**
2. **`preWarmRecentChatsFromIndexedDB` Boot Cap**: Once TDZ is fixed, in `isLowEndMode()` `preWarmRecentChatsFromIndexedDB` should be deferred via idle callback (`>= 1500ms` after `#contactList` paint) and capped to `slice(0, 5)` instead of 20.
3. **8px `#00FFC6` Translate Icon (`chat2.js`, `chat.css`, `chat2.css`, `css/layout-declutter.css`)**: Must be preserved verbatim; low-end CSS rules must not expand button dimensions (`min-height: 44px` override stays intact) or drop the `#00FFC6` color.
4. **E2EE `skipReplayTrack` (`src/js/e2ee-crypto-vault.js`)**: Verified working (`e2eeSkipReplayOk: true` in Scenario 3b); security invariant preserved.
5. **`messageInput` Alias (`chat.js:18`)**: Verified working (`messageInputAliasOk: true`); must be preserved.

---

## 7. Post-Optimization Comparison & Gate 1 Verification (`docs/perf-post.json`)

Post-optimization telemetry was captured on the final tree after `npm run build`, `npm run android:sync`, and verification of all 4 `NEXCHAT*.exe` desktop host binaries via `scripts/profile_low_end_cdp.py --mode post` (`timestampUtc: 2026-12-15T20:10:09.480226+00:00`, exited **`0`**, **`[GATE PASS]`**).

### 7.1 Before-and-After Performance Comparison

| Target / Scenario / Metric | Baseline (Pre-Fix) | Post-Optimization (`perf-post.json`) | Delta / Status |
|---|---:|---:|---|
| **Profile A (Mobile WebView 4x CPU)** — Scenario 1 `index.html` DCL / Load | 37,973 ms / 38,094 ms | **4,354 ms / 9,135 ms** | **-88.5% / -76.0%** |
| Profile A — Scenario 1 `index.html` TBT / Long Tasks | 1,720 ms / 9 | **1,256 ms / 7** | **-27.0% / -22.2%** |
| Profile A — Scenario 1 `index.html` Script Duration | 1,712.64 ms | **857.54 ms** | **-49.9%** |
| Profile A — Scenario 1 `index.html` Same-Origin Reqs / Bytes | 14 / 1.99 MB | **11 / 0.85 MB** | **-21.4% / -57.0%** |
| Profile A — Scenario 2 `index.html -> chat.html` Fast-Splash | `redirected=true` (12,484 ms) | **`redirected=true` (8,672 ms)** | **-30.5%** (preserved) |
| Profile A — Scenario 3a `chat.html` `isLowEnd` Reason | `android-budget-screen` | **`default-lightweight`** | Consistent default |
| Profile A — Scenario 3a `chat.html` DCL / Load | 9,742 ms / 11,158 ms | **5,737 ms / 6,348 ms** | **-41.1% / -43.1%** |
| Profile A — Scenario 3a `chat.html` TBT / Long Tasks | 6,747 ms / 26 | **3,922 ms / 17** | **-41.9% / -34.6%** |
| Profile A — Scenario 3a `chat.html` Script Duration | 4,060.91 ms | **2,122.76 ms** | **-47.7%** |
| Profile A — Scenario 3a `chat.html` JS Heap Used / DOM Nodes | 11.37 MB / 30,926 | **4.34 MB / 26,444** | **-61.8% / -14.5%** |
| Profile A — Scenario 3a `chat.html` Same-Origin Reqs / Bytes | 113 / 8.71 MB | **55 / 5.24 MB** | **-51.3% / -39.9%** |
| Profile A — Scenario 3a `globalDropLoadedAtBoot` | — | **`false`** (`[]`, `globalDropEnginePresent=false`) | **PASS** (deferred) |
| Profile A — Scenario 3a Scroll `p95FrameMs` / Dropped (>33ms / >50ms) | 30.2 ms (2 / 1) | **17.4 ms (1 / 0)** | **-42.4% (0 >50ms drops)** |
| **Profile B (Desktop App 4x CPU)** — Scenario 1 `index.html` DCL / Load | 4,491 ms / 4,631 ms | **2,329 ms / 3,455 ms** | **-48.1% / -25.4%** |
| Profile B — Scenario 1 `index.html` TBT / Long Tasks | 1,079 ms / 6 | **248 ms / 4** | **-77.0% / -33.3%** |
| Profile B — Scenario 1 `index.html` Script Duration | 1,363.98 ms | **203.54 ms** | **-85.1%** |
| Profile B — Scenario 2 `index.html -> chat.html` Fast-Splash | `redirected=true` (12,172 ms) | **`redirected=true` (7,312 ms)** | **-39.9%** (preserved) |
| Profile B — Scenario 3a `chat.html` `isLowEnd` Pre-Paint Default | `false` (`high-end`, probe flip) | **`true` (`default-lightweight`)** | **Fixed (out-of-box)** |
| Profile B — Scenario 3a `nex-liquid-glass` / `motion-120hz` Default | `glass=true` (boot), `120hz=true` | **`false` / `false`** | **Opt-in only** |
| Profile B — Scenario 3a `chat.html` DCL / Load | 8,569 ms / 10,112 ms | **5,193 ms / 5,724 ms** | **-39.4% / -43.4%** |
| Profile B — Scenario 3a `chat.html` TBT / Long Tasks | 5,784 ms / 29 | **2,680 ms / 13** | **-53.7% / -55.2%** |
| Profile B — Scenario 3a `chat.html` Script Duration | 3,911.49 ms | **1,544.23 ms** | **-60.5%** |
| Profile B — Scenario 3a `chat.html` JS Heap Used / DOM Nodes | 11.22 MB / 30,935 | **3.58 MB / 26,424** | **-68.1% / -14.6%** |
| Profile B — Scenario 3a `chat.html` Same-Origin Reqs / Bytes | 131 / 8.70 MB | **55 / 5.24 MB** | **-58.0% / -39.8%** |
| Profile B — Scenario 3a `globalDropLoadedAtBoot` | — | **`false`** (`[]`, `globalDropEnginePresent=false`) | **PASS** (deferred) |
| Profile B — Scenario 3a Scroll `p95FrameMs` / Dropped (>33ms / >50ms) | 80.9 ms (6 / 4) | **17.1 ms (0 / 0)** | **-78.9% (0 drops)** |
| Profile A / B — Scenario 3b Instant `#contactList` Hydration (25 seeded) | 0 / 0 (TDZ bug) | **25 / 25** (`7,860 ms` / `5,875 ms`) | **TDZ fixed** |
| Profile A / B — Scenario 3b Scroll `p95FrameMs` (Seeded 25) | 42.6 ms / 97.6 ms | **18.1 ms / 17.2 ms** | **-57.5% / -82.4%** |
| Profile A / B — Scenario 3b JS Heap Used | 19.69 MB / 21.03 MB | **5.52 MB / 4.69 MB** | **-72.0% / -77.7%** |
| R3 `.nex-msg-translate-btn` (`8px`, `rgb(0, 255, 198)`, `<24px` height) | Not reached (`false`) | **Verified (`8px`, `8px` box, `rgb(0, 255, 198)`)** | **Restored & verified** |
| R3 `messageInput` Alias / E2EE `skipReplayTrack` / `#chkLowEndFastMode` Persist | `true` / `true` / `true` | **`true` / `true` / `true`** | **Preserved** |
| Uncaught Runtime Errors (All Scenarios, Profiles A & B) | 0 | **0** | **0 errors** |

### 7.2 Gate 2 C1–C6 Static & Runtime Regression Checks
All C1–C6 static and runtime checks passed across both Profile A and Profile B (`retriedForExternalCdn: false`, `uncaughtErrors: 0`):
- **`C1` (`toggleCyberHubModal`)**: `cyberHubOpenOk=true` (`display=flex`), `cyberHubCloseOk=true` (`display=none`) in both Profile A and Profile B.
- **`C2` (`vite.config.js` chunk & `modulepreload` split)**: Shared upload/link helpers (`media-upload.js`, `imagekit-vault.js`, `storage-api-client.js`, `nex-public-links.js`) split into `chunk-chunk-media-shared-8efacb42.js` (`34.75 kB`), `distChatGlobalDropModulepreload=false`, and `globalDropLoadedAtBoot=false` (`[]`, `globalDropEnginePresent=false`) across both profiles.
- **`C3` (`NexOnDemandLoader` & `chat2.js` on-demand CSS)**: All 8 tested on-demand triggers (`hubActionPoll`, `hubActionArcade`, `hubActionKanban`, `hubActionMoodRipple`, `sheetDailyStreak`, `sheetAmbassador`, `btnVaultBackup`, `btnOpenUserActivityLog`) returned **`true`** in both profiles; `fastTranslateAsyncOk=true` and `noNexTranslatorBootCollision=true`.
- **`C4` (`vercel.json`)**: `vercelSwAfterGenericJs=true` (`no-cache, no-store, must-revalidate, max-age=0`), `vercelChunkImmutableAfterGenericJs=true`.
- **`C5` (`#chk120HzProMotion`)**: `proMotion120HzCheck.consistentOk=true` across toggle and reload (`localLowEnd="false"`, `local120Hz="true"`, `chkLowChecked=false`, `chk120Checked=true`, `bodyHasLowEnd=false`, `bodyHas120Hz=true`) in both profiles.
- **`C6` (`scripts/NexChatDesktopHost.cs`)**: `HEAD` skips `fs.CopyTo` body write; all 4 `dist-desktop/NEXCHAT*.exe` binaries are newer than `NexChatDesktopHost.cs` and exit `0` under `--audit`.

### 7.3 Build, Syntax, Native & Android Gate Summary
- **Production Build & Android Sync**: `npm run build` (`vite build` + `prepare_dist.js`) and `npm run android:sync` completed with exit `0`.
- **Syntax & Compilation Checks**:
  - `node --check` passed (exit `0`) across all 17 modified `.js` files (`vite.config.js`, `scripts/prepare_dist.js`, `auth.js`, `chat.js`, `chat2.js`, `src/js/low-end-perf.js`, `src/js/christmas-snow.js`, `src/js/fast-translator-core.js`, `src/js/multilingual-dictionary.js`, `src/js/e2ee-crypto-vault.js`, `src/js/nex-mobile-audit-runtime.js`, `src/js/nex-sentinel.js`, `src/js/nexchat-auto-heal-client.js`, `src/js/chat-experience-studio.js`, `src/js/chat-professional-suite.js`, `src/js/anti-forensic-watermark.js`, `src/js/report-activity-monitor.js`).
  - Inline `<script>` `vm.Script` / `vm.SourceTextModule` verification passed with `0` errors across `index.html` (7 blocks), `chat.html` (10 blocks), `dist/index.html` (7 blocks), and `dist/chat.html` (10 blocks).
  - *Note*: `node check_js_errors.cjs` exits `1` (`ENOENT: no such file or directory, scandir 'Canada'`), unrelated to NEXCHAT entrypoints.
- **Desktop Host & Native / PDB Audits**: All 7 binaries passed with exit `0`:
  - `NEXCHAT.exe --audit`, `NEXCHAT_Super.exe --audit`, `NEXCHAT_Ultra.exe --audit`, `NEXCHAT_x32.exe --audit` -> Exit `0`
  - `NEXCHAT_Native_x64.exe --audit --nopause` -> Exit `0` (`fortress_native.dll` 32/32, `nexium_core.dll` 15/15, `dist/` = **715 files / 89,478,057 bytes (85 MB)**)
  - `NEXCHAT_Native_x32.exe --audit --nopause` -> Exit `0` (`Edge Guard Checks: 6/6 passed`, `dist/` = **715 files / 89,478,057 bytes**)
  - `NEXCHAT_x64_BugProbe.exe --nopause` -> Exit `0` (`passes=20 bugs_confirmed=0 isolated_faults=3`, `ProcessHeap Busy Delta: 0 bytes`, `VM Private Commit Delta: 0 bytes`).

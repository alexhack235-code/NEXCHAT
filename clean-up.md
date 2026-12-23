# NEXCHAT Workspace Clean-Up Runbook (`clean-up.md`)

This runbook lists dead weight, stale build caches, one-off patch/debug scripts, browser profiles, and unrelated project files currently inside `NEXCHAT-main`, structured into safe **agent-executable phases** with explicit **"DO NOT DELETE"** guardrails and post-cleanup verification commands.

> **Important Agent Rule:** Always verify `git status` before deleting git-tracked files, work phase-by-phase, and run **Section 5 (Verification)** after cleanup to prove nothing in the Web, Windows, Linux, Android, or iOS pipelines broke.

---

## 0. Protected Files & Folders — DO NOT DELETE

These files and folders are actively required by production, builds, or signing:

| Path | Why Required |
| :--- | :--- |
| `crates/nexium_engine/`, `crates/nexium_desktop_win/`, `crates/nexium_desktop_linux/`, `crates/nexium_ios/` | Active shared Rust/C/ASM core + Windows/Linux/iOS native bridges. |
| `backend/rust_core/.win_libs/` | **Critical on Windows:** Holds `kernel32.lib`, `ucrt.lib`, `libucrt.lib`, `msvcrt.lib`, etc. used by `scripts/build-win-desktop.ps1` when MSVC links `nexium_engine` & `nexium_desktop_win` without the Windows 10 SDK. *(Only delete if moved and `LIB` paths are updated first.)* |
| `backend/rust_android_core/`, `backend/rust_physics_wasm/` | Compiled into `android/app/src/main/jniLibs/arm64-v8a/libnexium_rust_android.so` and `public/wasm/nexium_physics.wasm`. |
| `android/`, `ios/` *(excluding `ios/App/App/public/`, `ios/App/NativeLibs/`, `ios/App/build-ios-*`)* | Native mobile Capacitor targets. *(Also keep `android/keystore.properties`, `android/app/nexchat-release.keystore`, `android/app/google-services.json`, and `email-config.json` strictly local / untracked.)* |
| `chat2.css`, `chat2.js` | Actively loaded by `chat.html` (`<link rel="stylesheet" href="chat2.css">` & `<script type="module" src="chat2.js">`). |
| `scripts/prepare_dist.js` | Required by `npm run build` (`vite build && node scripts/prepare_dist.js`). |
| `scripts/prepare_dist.py` | Still invoked by `.github/workflows/build-android-apk.yml` (line 49). *(Remove only if updating that workflow to `node scripts/prepare_dist.js`.)* |
| `scripts/build-rust-wasm.ps1`, `scripts/build-rust-android.ps1`, `scripts/build-win-desktop.ps1`, `scripts/build-linux-desktop.sh`, `scripts/build-rust-ios.sh`, `scripts/build-android-apk.bat`, `scripts/build-android-apk.ps1`, `scripts/generate_android_icons.ps1`, `scripts/supabase-health-check.mjs` | Referenced by `package.json` scripts and `.github/workflows/`. |
| `.env`, `.env.local`, `.firebaserc`, `.npmrc`, `vercel.json`, `.vercelignore`, `firebase.json`, `firebase.secondary.json`, `firestore.rules`, `firestore2.rules`, `storage.rules` | Core env, Firebase rules/config, npm ERESOLVE fix, and Vercel deploy config. |
| `logo.jpg`, `logo.png`, `nex-logo.png`, `favicon.ico`, `favicon.png`, `favicons/`, `public/`, `assets/` | App brand icons and static web/manifest assets. |

---

## Phase 1 — Zero-Risk Huge Caches, Scan Dumps, Logs & Tunnels (~530 MB Reclaimed)

Safe to delete immediately (all untracked / local diagnostics / regenerable dumps):

- [ ] `scripts/scan-report.json` (`~403.8 MB` JSON dump)
- [ ] `cloudflared.exe` (`~55.4 MB`), `cloudflared_err.log`, `cloudflared_out.log`, `tunnel_url.txt`
- [ ] Root logs & old reports: `build.log`, `launch_gui.log`, `lhr_err.log`, `lhr_out.log`, `swarm-report.txt`, `NEXCHAT_BUG_HUNT_REPORT.txt`
- [ ] Script logs & dummy probes: `scripts/ghost.log`, `scripts/probe.log`, `scripts/search_results.txt`, `scripts/dummy_diag.png`, `scripts/dummy_ghost.png`, `scripts/dummy_probe.png`
- [ ] `training/` (`training/logs.json`), `.nexium/` (`memory.json`), `scratch/`
- [ ] Regenerable Rust build caches (`**/target/`): `backend/rust_core/target/`, `crates/**/target/`, `backend/**/target/` *(rebuilt on demand by `cargo build`)*

```powershell
# Phase 1 — Safe PowerShell cleanup (Windows)
Remove-Item -Force -ErrorAction SilentlyContinue `
  "scripts/scan-report.json","cloudflared.exe","cloudflared_err.log","cloudflared_out.log", `
  "tunnel_url.txt","build.log","launch_gui.log","lhr_err.log","lhr_out.log", `
  "swarm-report.txt","NEXCHAT_BUG_HUNT_REPORT.txt", `
  "scripts/ghost.log","scripts/probe.log","scripts/search_results.txt", `
  "scripts/dummy_diag.png","scripts/dummy_ghost.png","scripts/dummy_probe.png"
Remove-Item -Recurse -Force -ErrorAction SilentlyContinue "training",".nexium","scratch","backend/rust_core/target"
```

---

## Phase 2 — Chrome Test Profiles & Debug Screenshots (~520 MB Reclaimed)

All Playwright/Chrome test profiles and one-off screenshot PNGs (`*.png` outside `assets/`, `favicons/`, `public/`, `android/`, `ios/`):

- [ ] Browser profiles (`~513 MB` combined):
  - `chrome_test_profile_fixes/` (`~252.6 MB`)
  - `chrome_test_profile_cyber/` (`~74.9 MB`)
  - `chrome_test_profile_cyber_v3/` (`~70.9 MB`)
  - `chrome_test_profile_auto_translate/` (`~47.1 MB`)
  - `chrome_test_profile_geo_vpn/` (`~26.6 MB`)
  - `chrome_test_profile_diag/` (`~25.0 MB`)
  - `chrome_test_profile_ext/` (`~10.7 MB`)
  - `chrome_test_profile_adv/` (`~6.4 MB`)
- [ ] Root debug screenshots / UI crops (check git tracking first with `git rm` if tracked):
  - `android_preview_final.png`, `android_preview_verified.png`
  - `b1.png`, `b2.png`, `b3.png`
  - `cluster_0.png`, `cluster_1.png`, `cluster_2.png`, `cluster_3.png`
  - `crop1.png`, `crop2.png`
  - `desktop_day.png`, `desktop_day_v2.png`, `mobile_day.png`, `mobile_day_v2.png`
  - `fix_test_1_dropdown.png`, `fix_test_2_more_sheet.png`, `fix_test_3_status_vault.png`
  - `full_test.png`, `screenshot.png`, `shot1.png`
  - `logo_legacy_backup_old.jpg`

```powershell
# Phase 2 — Remove test profiles & debug images
Get-ChildItem -Directory -Filter "chrome_test_profile*" | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
Remove-Item -Force -ErrorAction SilentlyContinue `
  "android_preview_final.png","android_preview_verified.png", `
  "b1.png","b2.png","b3.png", `
  "cluster_0.png","cluster_1.png","cluster_2.png","cluster_3.png", `
  "crop1.png","crop2.png","desktop_day.png","desktop_day_v2.png", `
  "mobile_day.png","mobile_day_v2.png","fix_test_1_dropdown.png", `
  "fix_test_2_more_sheet.png","fix_test_3_status_vault.png", `
  "full_test.png","screenshot.png","shot1.png","logo_legacy_backup_old.jpg"
```

---

## Phase 3 — Legacy Desktop Stubs & One-Off Audit/Patch Scripts

### 3A. Superseded Windows C# Host & KeepAlive Binaries
Replaced by `crates/nexium_desktop_win` (`NEXCHAT_Desktop.exe`) and `npm run win:desktop`:
- [ ] `scripts/NexChatDesktopHost.cs`
- [ ] `scripts/KeepAlive.bat`, `scripts/KeepAlive.cs`, `scripts/KeepAlive.exe`, `scripts/KeepAlive.ps1`
- [ ] `start-nexium.bat`, `start-nexium.ps1` *(verify whether still desired as shortcuts for `dist-desktop/NEXCHAT_Desktop.exe` before deleting)*

### 3B. One-Off Inspection, Patch & Training Scripts
Safe to archive or delete once you no longer need the historical patchers:
- [ ] `scripts/find_*.py` (`find_audio_player_elem.py`, `find_chat_audiobtns.py`, `find_chat_audioplayer.py`, `find_chat_displaymessage.py`, `find_chat_mic_html.py`, `find_chat_voicerecord.py`, `find_load_messages.py`, `find_render_attachment.py`, `find_steg_synth.py`, `find_voicemask_usages.py`, `find_voice_audio.py`, `find_voice_targeted.py`)
- [ ] `scripts/check_*.py` / `scripts/check_*.cjs` (`check_audio_keywords.py`, `check_dsp_hooks.py`, `check_dsp_storage.py`, `check_e2ee_audio.py`, `check_steg_in_chat.py`, `check_chat_layout.cjs`, `check_extra.cjs`, `check_js_errors.cjs`)
- [ ] `scripts/patch_*.cjs` / `scripts/patch_*.py` (`patch_admin_crashlytics.cjs`, `patch_chat_alerts.cjs`, `patch_chat_audio.py`, `patch_messaging_features.py`, `patch_prelaunch_countdown.cjs`, `patch_reels.cjs`, `patch_steg_decode.py`, `patch_wallpaper.cjs`)
- [ ] `scripts/run_10m_loops.py`, `scripts/run_autonomous_thinking.py`, `scripts/run_code_factory.py`, `scripts/run_continuous_learning.py`, `scripts/run_overnight_training.py`, `scripts/train_coding_expert.py`, `scripts/train_heavy_code.py`, `scripts/filter_results.py`, `scripts/inspect_wallpapers.py`, `scripts/fast_classify.py`, `scripts/classify_wallpapers.py`, `scripts/test_*.py`
- [ ] Root one-off scripts: `fix_all_syntax_errors.py`, `run_cloudflare_tunnel.py`, `test-emailer.cjs`, `test_token_system.py`

---

## Phase 4 — Unrelated Game Project (`AstroShift`) & Legacy Prototype Folders (~2.4 GB Reclaimed)

> **User Confirmation Recommended Before Running Phase 4:** Confirm you do not want the separate Unity / AstroShift / Canadian prototype files archived elsewhere first.

1. **Unity / AstroShift Game Assets (`~2,359 MB`):**
   - `unity/` (`unity/AstroShiftBeyondEarth` — `~2,338 MB`)
   - `Assembly-CSharp.csproj`, `Assembly-CSharp-Editor.csproj`, `NEXCHAT-main.slnx`
   - `tools/blender_astroshift/` (`~20.7 MB`)
   - `frontend/` (`frontend/assets/luxury_fps/` + isolated template `frontend/package.json` — `~14.4 MB`)
2. **Legacy Prototype Scripts / Markdowns (not imported by `vite.config.js` or `chat.html`):**
   - `implement_canadian_coldness.py`, `implement_next_level_features.py`, `implement_regional_aviation.py`, `populate_calgary.py`, `populate_provinces.py`, `validate_realms.py`, `province.md`
   - `Canada/` *(check if anything in `chat.js` / `reels.js` fetches `/Canada/*` before deleting; listed in `scripts/prepare_dist.js` line 51)*
3. **Superseded `native/` & Old `backend/` Experimental Folders:**
   - `native/` (`fortress_cloud_shield.node`, `fortress_native.dll`, `nexchat_x32_host.c`, `nexchat_x64_host.c` — superseded by `crates/nexium_desktop_win`; verify `code-healer` or Node scripts aren't calling `fortress_native.dll` first)
   - `backend/emotion_core/`, `backend/micro_core/`, `backend/neural_core/`, `backend/supercomputer_core/`, `backend/generated_code/`, `backend/Source/` *(not used by web, Vite, Android, iOS, or desktop Rust binaries)*
   - `backend/rust_core/src/` *(legacy prototype superseded by `crates/nexium_engine` — keep `backend/rust_core/.win_libs/` or relocate `.win_libs/` first!)*
4. **Build Outputs (`dist-apk/`, `dist-desktop/`, `dist/`):**
   - Do **not** delete permanently unless rebuilding immediately afterwards; keep out of Git via `.gitignore`. Delete stale APK copies manually when cutting a fresh release.

---

## 5. Verification Checklist After Cleanup (Run Every Time)

Any coding agent executing cleanup MUST run all checks below afterwards and report any failure:

```powershell
# 1. Core JS / HTML / Vite web build + asset staging
npm run build

# 2. Rust engine unit tests + WASM tests
cargo test --manifest-path crates/nexium_engine/Cargo.toml
cargo test --manifest-path backend/rust_physics_wasm/Cargo.toml

# 3. Rebuild Windows desktop host & audit (requires MSVC/win_libs env)
npm run win:desktop

# 4. Sync Capacitor platforms (ensures Android & iOS web bundles stay valid)
npm run android:sync
npm run ios:sync

# 5. Check git status to make sure no active source or config files were removed
git status -s
```

# NEXCHAT Launch Readiness & Remaining Work (`ready.md`)

**Package ID:** `nexotech.nexapp` | **Version:** `1.0.0-rc.1-main` (`versionCode 2` in `android/app/build.gradle`, `"version": "1.0.0-rc.1"` in `package.json`)  
**Signed Release APK:** `android/app/build/outputs/apk/mainEdition/release/app-mainEdition-release.apk` & `dist-apk/NEXCHAT-release.apk` (`75,133,001` bytes / `71.65 MB`, signed v2, SHA-256 `801d20eda19d05efb4c9712128b37a6d9859db285cd88c0bfa0b47998689bdcb`, includes `libnexium_c_core.so`, `libnexium_rust_android.so`, and `nexium_physics.wasm`)

---

## P0 — Immediate Verification & Deploy Blockers (Before Opening to Users)

- [ ] **Install & Test Newly Signed APK (`1.0.0-rc.1`, `versionCode 2`) on Physical Android Phone**
  - Install `dist-apk/NEXCHAT-release.apk` cleanly (do **not** test debug/unsigned APKs—only release SHA-1 `e53fc32ed1dd6746b7e220314492035f5f1e3343` and `b48b631da10653621182ce99e403d96552157ff9` are registered in `android/app/google-services.json`).
  - Tap **Continue with Google** (`auth.js` -> `FirebaseAuthentication.signInWithGoogle`) and verify native Credential Manager account sheet signs in without `DEVELOPER_ERROR` (`10`) or blank white page.
  - Tap **Sign in with GitHub** (`auth.js` -> `FirebaseAuthentication.signInWithGithub`) and verify Chrome Custom Tabs opens `https://nexchat-47326.firebaseapp.com/__/auth/handler`, returns to the app, and grants `DEV_GITHUB_FORGE`.
  - Test **Settings -> Link GitHub** (`chat.js` -> `linkWithCredential`) and **Logout** (`syncNativeSignOut` + `signOut(auth)`) across Google and GitHub accounts.
  - Verify **Android Back Button** and **Sticker Hub free-height drag** on-device across login (`auth.js`), active chats, modals, and tabs.
  - Re-test **Status photo/video upload** on Android with the signed APK (`firestore.rules` + `firestore2.rules` hardened).

- [ ] **Deploy Updated Firestore Rules, Hosting & Fix Static CORS Header**
  - Deploy updated `firestore.rules` (recipient delete-after-delivery/expiry) and `firestore2.rules` (status initial bounds parity) via Firebase CLI (`firebase deploy --only firestore` against `nexchat-47326` and `nexo-tech-2402c`).
  - Verify **Google** and **GitHub** providers are enabled in Firebase Console (`nexchat-47326` -> Authentication -> Sign-in method) and GitHub OAuth App callback URL matches `https://nexchat-47326.firebaseapp.com/__/auth/handler`.
  - Fix static `Access-Control-Allow-Origin: https://nexchat-drab.vercel.app` on `/(.*)` in `vercel.json:32-35` so it does not override dynamic multi-origin CORS (`capacitor://localhost`, `ionic://localhost`, `https://localhost`, `nexchat-47326.web.app`) in `api/_security.js`, and check Firebase Hosting `/api/**` parity (`firebase.json`).
  - Deploy updated `dist/` build to Vercel/Hosting and confirm env vars for `nexchatlab@gmail.com` + primary sender on `/api/send-email-alert`.
  - *(Optional if shipping `ultra` / `superEdition` flavors)* Register `nexotech.nexapp.ultra` and `nexotech.nexapp.super` with SHA-1/SHA-256 in Firebase Console and re-download `google-services.json`.

- [x] **Version Bump for Upgrade Installs**
  - Updated `package.json` (`1.0.0-rc.1`) and `android/app/build.gradle` (`versionCode 2`, `versionName "1.0.0-rc.1"`). *(Bump to `"1.0.0"` / `versionCode 3` or `"1.1.0"` when tagging final public store launch.)*

---

## P1 — Android Hardware Back-Button & Navigation Stack *(Implemented & E2E Verified; Pending Phone Confirm)*

- [x] **Fixed Unwanted App Exits in `handleWhatsAppBackAction()` (`chat.js`)**
  - Replaced fragile inline style checks with `_isBackTargetVisuallyOpen()` (`getComputedStyle` + dimensions/active classes) across modals, lightboxes, drawers, active chats, and tabs.
  - Added full priority stack (Broadcast modals -> Lightboxes -> Sticker drawer/inspect/hub/options -> Modals/sheets/search -> Multi-select/Reply -> Active chat -> Embedded/sub-tab -> 2200ms double-tap exit toast).
  - Deduplicated `popstate` and Capacitor `App.addListener('backButton')` via `_dispatchHardwareBackAction()` (`250ms` post-`finally` cooldown + `delta >= 250 && delta < 2200` double-tap exit floor).
- [x] **Added Back-Button Guard on Auth Pages (`auth.js`)**
  - Added `initAuthBackButtonGuard()` / `handleAuthBackButton()` dismissing `#nexshotFusionOverlay`, `#loginLoaderOverlay` / OAuth pending state, `history.back()` on subpages, and double-tap exit on root.
- [x] **Configured `AndroidManifest.xml` & `MainActivity.java`**
  - Set `android:enableOnBackInvokedCallback="false"`, `android:allowBackup="false"`, and `android:fullBackupContent="false"` in `AndroidManifest.xml`, plus defensive `Bridge` null checks in `MainActivity.java`.
- [ ] **Physical Device Predictive-Back Confirmation**
  - Confirm edge-swipe back and 3-button back on Android 13+ hardware never exit prematurely.

---

## P2 — Smoothness, Gesture Physics & Rust Engine

- [x] **Sticker Hub Free-Height Draggable Sheet (`src/js/sticker-hub-drawer.js`)**
  - Enabled free-height dragging from both `#nexHubDragZone` and `.nex-hub-control-row` / `.nex-hub-segmented-pill` using rAF-throttled `translate3d`, velocity-only snap thresholds, and `lostpointercapture`/`pointercancel` cleanup.
- [x] **GPU-Only Transitions, Swipe-to-Reply & Row Containment (`chat.js`, `chat.css`)**
  - Replaced `all` / `max-height` transitions with GPU-composited `translate3d`/`opacity` transforms, added rubber-band GPU `translate3d` swipe-to-reply (`initNexDelegatedSwipeReply`), added `contain: layout style paint` + `content-visibility: auto` on `.chat-row`/`.chat-item`/`.chat-list-item`, and added `360px`–`430px` horizontal overflow guards.
- [x] **Windowed Bidirectional Chat List Rendering (`chat.js`)**
  - Implemented `_computeChatMessageWindow()` 50-message bidirectional windowing around `lastReadMessageId` with upward/downward chunk loading (`renderCachedGroupChatHistory` & direct chat).
- [x] **Rust WebAssembly (`wasm32-unknown-unknown`) Physics & Speed Core**
  - Built `backend/rust_physics_wasm` (`Cargo.toml`, `src/lib.rs`, `README.md`) to `public/wasm/nexium_physics.wasm` (`5,481` bytes; zero-GC 4x sub-stepped harmonic spring integrator, rubber-band swipe damping, bidirectional chat windowing, FNV-1a hash, fuzzy query scorer, and waveform peak downsampling) and wired it into `chat.js` and `src/js/sticker-hub-drawer.js` via `src/js/nex-rust-physics.js` (`npm run wasm:build`).
- [x] **Android Native Rust + C / ARM64 NEON Core (`NexNativeCore`)**
  - **C NDK + ARM64 NEON (`android/app/src/main/cpp/nexium_c_core.c`, `CMakeLists.txt`):** Compiled `lib/arm64-v8a/libnexium_c_core.so` (`7,088` bytes) with `/proc/self/statm` & `sysinfo` telemetry + `vabsq_f32`/`vmaxq_f32` NEON audio waveform peak vectorization.
  - **Rust Android Core (`backend/rust_android_core/src/lib.rs`, `scripts/build-rust-android.ps1`):** Compiled `lib/arm64-v8a/libnexium_rust_android.so` (`318,824` bytes in APK) providing pure-Rust RFC 8439 ChaCha20-Poly1305 AEAD, SHA-256, and app-private ephemeral TTL journal (`npm run rust:android`).
  - **Capacitor Plugin & Kernel Memory Pressure Bridge (`NexNativeCorePlugin.java`, `MainActivity.java`, `src/js/nex-native-core.js`, `chat.js`):** Registered `NexNativeCore` + Android `ComponentCallbacks2.onTrimMemory` listener driving flush & expired-journal purge on real OS memory pressure.
- [ ] **Long-Session Device Tap Check**
  - Confirm biometric/peeker/pocket-blackout sensors do not falsely block screen taps during extended mobile use.

---

## P3 — Android Battery Optimization & Bundle Slimming

- [x] **Background Sleep & Foreground Resume Lifecycle (`src/js/nex-battery-lifecycle.js`, `chat.js`)**
  - Wired deduplicated `appStateChange`, `visibilitychange`, `pagehide`/`pageshow`, and `online`/`offline` lifecycle hooks pausing GSAP, Lenis, idle audio contexts, polling/presence timers, and un-needed background `_onAppPause` typing writes.
- [x] **Removed Mobile Scroll `backdrop-filter: blur` GPU Burners (`chat.css`)**
  - Disabled heavy mobile `backdrop-filter: blur(...)` inside `@media (max-width: 768px)` scrollable containers/headers/nav/sheets cleanly.
- [x] **Batched Local I/O & Deferred Offscreen Voice Notes (`chat.js`)**
  - Debounced scroll persistence (`lastReadMessageId`) and Firestore snapshot IDB writes (`_debouncedSaveMessagesToCache`); added `preload="none"` + shared `IntersectionObserver` (`rootMargin: '180px'`) for offscreen voice-note `<audio>` hydration.
- [ ] **FCM Push Wakeups & Further Bundle Splitting (`dist/chat.js` ~1.28 MB)**
  - Added lazy dynamic `import()` loaders (`githubPortfolio`, `creatorMarket`, `multilingualDict`, `voiceWaveformEngine`, `nexEditionHubModal`), though `dist/chat.js` remains `~1,284 kB` and `chunk-multilingual-dictionary` is `~845 kB`—further extraction of large `chat.js` modules can slim cold start more if needed.
  - Ensure native FCM push handles background wakeups reliably when WebView is suspended by Android Doze.

---

## P4 — Full Pre-Launch QA Checklist (Local-First Law + Core Flows)

- [x] **Firestore Rules Ephemeral Recipient Delete & Status Bounds (`firestore.rules`, `firestore2.rules`)**
  - Updated `match /messages/{messageId}` and `match /chats/{chatId}/messages/{messageId}` in `firestore.rules` so recipients can delete delivered/expired DMs; added `isValidStatusInitialBounds` parity in `firestore2.rules`.
- [ ] **Client-Side Ephemeral Server Cleanup & TTL Index Policies**
  - Update `chat.js` so recipients delete collected DM docs right after local save (`chat.js:14165`), add `gatewayExpiresAtMs`/delete-after-delivery lifecycle to `groupMessages`, hook delete-for-everyone media cleanup to CDN storage where supported, and add Firestore TTL `fieldOverrides` (`"ttl": true` on `timestamp` fields like `statuses.expiresAt` and `messages.gatewayExpiresAt`) in `firestore.indexes.json` / `firestore2.indexes.json`.
  - Audit `storage.rules` cross-user `allow delete: if isAuthenticated()` rules before enabling Firebase Storage.
- [ ] **Physical Device 7-Test Local-First Suite**
  1. **Airplane Mode:** `<500ms` local load of chats, messages, call logs, contacts, stickers, settings.
  2. **Delete App / Fresh Reinstall Test:** Uninstall, reinstall (`allowBackup="false"` now set) -> chats/messages/call logs start empty.
  3. **Server DB Purge & Expiry:** Delivered DMs/VNs/stickers/profile pics deleted after collection; undelivered expire in 7d; Statuses in 24h.
  4. **Delete for Everyone (VN / Media):** Deletes receiver's local cached file permanently.
  5. **Scroll Restoration:** Mid-chat position (`lastReadMessageId`) restores accurately after force-close.
  6. **1:1 & Group UI Polish:** Reactions, media/sticker uploads, `/all`, `/mute` swarm effects on live devices.
  7. **Reels Public Unlock:** Remove admin-only lock and send `reels_waitlist` announcements from `nexchatlab@gmail.com` when ready.

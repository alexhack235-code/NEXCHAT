# NEXCHAT Engineering Handoff & Current State

> **Purpose:** Complete context for the next Antigravity account/session continuing directly on `c:\Users\USER\Desktop\NEXCHAT-main`.

---

## 1. Current Verified Workspace & Git State

- **Active branch & remote sync:** `main` and `master` cleanly tracked at `origin` (`https://github.com/alexhack235-code/NEXCHAT.git`).
- **Chat file consolidation completed:** Reverted the experimental `chat.js` -> `chat2.js` + `chat3.js` split (which caused partial/disordered chat list rendering because top-level `setupInitialization()` ran before `window.__nexChatRuntime` initialized).
  - `chat.js` is back to its full single-file structure (`~31.5k` lines), with `chat2.js` (`4,589` lines) untouched from pre-split `ee6f405` and `chat3.js` deleted.
  - `src/features/group/components/message-bubble.js` was restored to `ee6f405`, and `src/js/nex-lazy-media-window.js` was removed.
- **Untracked third-party/unrelated folders (DO NOT stage or delete):** `unity/`, `tools/`, `assets/astroshift/`, `js/astroshift/`, `tests/astroshift/`, `scripts/scan-report.json`.

---

## 2. Preserved Production Fixes Now in Workspace

All non-split fixes remain active and preserved across web + APK:

1. **Session-Free Storage + Cache Architecture (Replaces Session Veil):**
   - [index.html](index.html) & [auth.js](auth.js): Restored clean cache-first startup (`2d59832`) with zero `#nexFastSessionVeil` or `sessionStorage`-gated auth wipes.
   - [src/js/nex-device-storage.js](src/js/nex-device-storage.js): Persists heavy media (images, videos, PDFs, voice notes) to device storage (`@capacitor/filesystem` `Directory.Data` + IndexedDB vault) while keeping chats, groups, and messages in `localStorage` + IndexedDB for instant startup.
2. **Disappearing Chat List & Groups Restoration:**
   - [chat.js](chat.js): Added persistent group list cache (`nex_cached_groups_${uid}`), early cache hydration of both direct contacts and groups inside `_runLoadContactsImpl()`, concurrency protection in `loadContacts()`, and merged `members` + `creatorId` queries inside `appendGroupsToContactList()` so groups never vanish behind `Chronex AI`.
3. **WhatsApp-Style Inline Media Sending & Global Drop Swipe Navigation:**
   - [chat.js](chat.js) & [src/features/group/components/message-bubble.js](src/features/group/components/message-bubble.js): Replaced fullscreen `#uploadProgressModal` blocking overlays with instant `0ms` optimistic bubbles showing `.nex-inline-upload-overlay` circular progress rings in both DMs and Groups.
   - [chat.js](chat.js) & [chat2.js](chat2.js): Wired `case 'global-drop':` into `handleNavigation()` (`window.showGlobalDropView` / `window.hideGlobalDrop`) so swiping to Global Drop renders immediately without a black screen.
4. **FAB Group Creation, Unique Group Invite URLs & Continuous Back History:**
   - [chat.html](chat.html), [chat.js](chat.js), & [src/features/group/group-service.js](src/features/group/group-service.js): Added **New Group** (`#fabSheetNewGroup`) to the `+` action sheet, generated cryptographic `nexgrp_...` invite codes + `groupInvites/{code}` public share URLs (`https://nex-chat-nine.vercel.app/chat.html?joinGroup=...&code=...`), fixed open auto-join in `submitGroupJoinRequest()`, and expanded `handleWhatsAppBackAction()` with `_nexNavViewStack`, modal dismissal, and double-back root exit prompt.
5. **Global Drop & Status Upload Permissions + Routing:**
   - [src/js/global-drop-engine.js](src/js/global-drop-engine.js): Added `ensureAuthenticatedUid` + automatic ID-token force-refresh retry on `permission-denied` during Global Drop profile edits/uploads.
   - [src/js/status-vault.js](src/js/status-vault.js) & [src/js/media-upload.js](src/js/media-upload.js): ImageKit-first routing for Status images and oversize (>700KB) base64 non-image inlining guard.
6. **Group Chat Composer & Header Declutter:**
   - [css/layout-declutter.css](css/layout-declutter.css), [chat.css](chat.css), [css/mobile-ux-audit-fixes.css](css/mobile-ux-audit-fixes.css), and `syncComposerIconsState()` in [chat.js](chat.js): Hides `#gcAutocorrectBtn` (`AB`) and `#camera-btn` so only `#btnToggleAttachmentHub` (paperclip) and `#sticker-btn` remain cleanly aligned, while compacting mobile group header/meta pill heights.
7. **APK Web Audio & Status Background Music Playback:**
   - [android/app/src/main/java/com/nexchat/app/MainActivity.java](android/app/src/main/java/com/nexchat/app/MainActivity.java): Enabled `WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE`.
   - [chat.js](chat.js) & [src/js/status-music-picker.js](src/js/status-music-picker.js): Added global user-gesture Web Audio unlock listener (`__nexAudioGestureUnlocked` + `canActivateWebAudio()`), synchronous AudioContext synth warmup in `viewStatusGroup()`, explicit `musicAudio.load()`, `420ms` fallback check timeout, and `_nexPendingPlay` race guard.
8. **Both Live Firestore Rulesets Compacted & Deployed:**
   - [firestore.rules](firestore.rules) (primary project `nexchat-47326`) and [firestore2.rules](firestore2.rules) (secondary project `nexo-tech-2402c`) were both compacted below Cloud Firestore's `256,000`-byte compiled CEL limit and released live via `firebase deploy --only firestore:rules` (NOTE: always delegate any `.rules` edits to the `firestore-rules-author` subagent; never edit `.rules` directly in main agent). All upload/read rules for `users`, `statuses`/`status`/`status_updates`, `global_drops`, `chats`, `groups`, and `reels` are intact.

---

## 3. Open User Requests / Next Tasks to Continue

1. **NEXCHAT External Translation Engine (Hugging Face API Replacement):**
   - **What is currently in the repo:** [lib/translator.js](lib/translator.js) (`/api/translate` via [api/_translate.js](api/_translate.js) & [api/chat.js](api/chat.js)) currently rotates OrcaRouter/Groq/Gemini keys and falls back to Google GTX (`translate.googleapis.com/translate_a/single`), while [src/js/fast-translator-core.js](src/js/fast-translator-core.js) uses an inbuilt LRU/lexicon + Google GTX / MyMemory + `/api/translate`.
   - **What the user wants next:** Do **NOT** use Google API fallback keys for external translation; wire NEXCHAT's proprietary external translation engine hosted on **Hugging Face** once the user provides the Hugging Face Space/inference URL and token (neither is stored in `.env` / `.env.example` / `.env.local` yet).
2. **Optional Safe Media Optimization (Only If Requested Again):**
   - If the user re-requests WhatsApp-style two-tier chat list avatar lazy loading later, keep `chat.js` as a single module (do **not** split out `setupInitialization` state across async modules) and only paginate/virtualize avatars inside `#contactList` / `#groupsList` cleanly.

---

## 4. Build, Verification & Native Diagnostic Commands

- **Web bundle (Windows Node pipeline — avoid `prepare_dist.py` because `python` is absent on PATH):**
  ```powershell
  node --check auth.js; node --check chat.js; node --check chat2.js
  npm run build
  ```
- **Android APK (`dist-apk\NEXCHAT-debug.apk`):**
  ```powershell
  npx cap sync android
  pushd android; .\gradlew.bat assembleDebug; popd
  Copy-Item android\app\build\outputs\apk\debug\app-debug.apk dist-apk\NEXCHAT-debug.apk -Force
  ```
- **Native Reverse Analysis / `x64dbg` & `x32dbg` Stress Probes:**
  ```powershell
  .\dist-desktop\NEXCHAT_Native_x64.exe --audit --nopause
  .\dist-desktop\NEXCHAT_Native_x32.exe --audit --nopause
  .\dist-desktop\NEXCHAT_x64_BugProbe.exe --nopause
  ```
- **Firebase Rules Deployments (strictly separate projects):**
  ```powershell
  npx -y firebase-tools@latest deploy --only firestore:rules --project nexchat-47326 --non-interactive
  npx -y firebase-tools@latest deploy --only firestore:rules --project nexo-tech-2402c --config firebase.secondary.json --non-interactive
  ```

# NEXCHAT Diagnostic & Fix Blueprint (`file.md`)

This blueprint diagnoses every failure observed in the live console log (`v1.0.0`), explains why video uploads currently check MB size instead of duration in seconds, explains why raw NEXCHAT files are visible in the browser unlike WhatsApp Web, and lays out the exact fixes to apply next.

> **Status:** Diagnostic & Planning Blueprint only — **no production code has been modified yet**.

---

## 1. Root-Cause Summary (Observed Console Errors)

| Console Error / Symptom | Root Cause in Codebase | Priority |
|---|---|---|
| `[GLOBAL DROP] Media upload timed out` / `Media vault error` / `Transmission error` (`src/js/global-drop-engine.js:1451-1505`) | Every upload provider (`cloudinary.js:199`, `imagekit-vault.js:181`, `media-upload.js:267`, `status-vault.js:211`, `storage-api-client.js:46`) hard-clamps `xhr.timeout` to **15 seconds max** (`Math.min(15000, ...)`), while `global-drop-engine.js:1451` races the entire 4-provider cascade under a **30s** `Promise.race`. In addition, `/api/upload` (`vercel.json:317` `maxDuration: 10`, Vercel serverless **4.5 MB** body limit) and `NEX-STORAGE-API` (`3.2 MB` JSON base64 ceiling in `storage-api-client.js:89`) reject any video larger than a few megabytes. | **P0** |
| Failed / broken media downloads | 1) Private/Status/Reels blobs served via `/api/serve-blob` (`api/serve-blob.js:138-151`) require `Authorization: Bearer <Firebase ID Token>`, which `<img src>`, `<video src>`, `<a href>`, and `fetch(url, { mode: 'cors' })` in `downloadMediaAttachment` (`chat.js:34150-34167`) do not attach — triggering `401 PRIVATE_BLOB_AUTH_REQUIRED`.<br>2) `src/js/global-drop-engine.js:2904` renders `<video ... controlsList="nodownload">`.<br>3) Cross-origin `fetch(url, { mode: 'cors' })` buffers full video blobs in JS memory and falls back to `window.open(...)`, which WebViews/popup blockers frequently block. | **P0** |
| `5 [STATUS] Publish error: FirebaseError: Missing or insufficient permissions.` (`chat.js:29704`) | 1) In `firestore.rules:27` (`isSuperAdmin()`), when `request.auth.token.email_verified` is `false` (observed in console: `emailVerified: false`), Firestore evaluates `request.auth.token.admin == true` before checking `request.auth.uid in [...]`. Accessing `.admin` without `'admin' in request.auth.token` throws a CEL property-not-found error and fails `isSuperAdmin()` even for super-admin UID `ZhvqSK7NNtQUP1sqszYfo1kzXSb2`.<br>2) `firestore.rules` was modified in commit `f6d2c5f` (refactoring `isValidStatusStoryCreate` + adding `isValidStatusInitialBounds`), and live rules deployment parity + `statuses` payload checks (`chat.js:29599-29694` vs `chat.js:26859-26879`) must be verified/deployed. | **P1** |
| `POST https://fcmregistrations.googleapis.com/.../registrations 401 (Unauthorized)` (`chat.js:3017-3034`, `messaging/token-subscribe-failed`) | `chat.js:3017` falls back to a generic public demo VAPID key (`window.VAPID_KEY \|\| 'BEl62iUYgUivx...'`) that is not the Web Push certificate key generated for Firebase project `nexchat-47326` (`messagingSenderId: 327330605104`), causing Google's FCM registration endpoint to reject subscription with `401 Unauthorized`. | **P1** |
| Raw NEXCHAT source files browsable in browser DevTools/URLs | `vite.config.js:225-238` disables sourcemaps (`sourcemap: false`) and minifies bundles, **but** `scripts/prepare_dist.js:51-65` recursively copies the entire unminified `src/` directory into `dist/src/` (**283 raw files**, including `dist/src/js/email-dispatcher.cjs` and `dist/src/js/fortress-native-engine.cjs`!). `vercel.json:243-245` also keeps `/src/(.*)` publicly routable. | **P0 (Security Hygiene)** |

---

## 2. Why Video Limits Check File Size Instead of Video Length (And How to Fix Both)

### Why the codebase currently checks size (`100MB`, `50MB`, `3.2MB`)
- `src/js/global-drop-engine.js:638` blocks files over `100 * 1024 * 1024` (100 MB) without inspecting duration in seconds.
- Only `validateStatusMediaDuration` (`chat.js:27003-27046`, 120s status cap) and `src/js/reels-vault.js:187-192` (`maxDuration = 90`, warning only — does not reject!) read `<video>` metadata duration.
- **Why length-only (seconds) alone is not enough:** A modern phone records 1080p/4K video at 20–60 Mbps. A **15-second 4K clip can be 50–110 MB**, which still hits:
  1. Vercel Serverless Function **4.5 MB** hard request body limit (`api/upload.js` + `vercel.json:317` 10s execution limit).
  2. `NEX-STORAGE-API` **3.2 MB** JSON Base64 limit (`src/js/storage-api-client.js:89`).
  3. The **15-second** per-XHR timeout clamped across `cloudinary.js:199`, `imagekit-vault.js:181`, `media-upload.js:267`, and `status-vault.js:211`.

### Fix Blueprint: Duration-First Validation + Adaptive Compression + Direct CDN Upload
1. **Enforce video duration in seconds in Global Drop, Status, Chat, and Reels:**
   - Extract shared helper `validateVideoDuration(file, maxSeconds)` using `<video preload="metadata">` (`loadedmetadata` + `URL.revokeObjectURL` cleanup).
   - Recommended caps: **Status:** `120s` (or auto-split via `NexTransmitterTrimmer`), **Reels:** `90s` (hard reject/trim instead of `console.warn` at `src/js/reels-vault.js:191`), **Global Drop:** `120s`–`180s`, **Direct/Group Chat:** `180s`–`300s`.
2. **Pre-upload bitrate/resolution guard (client-side transcode/scale when oversized):**
   - If a valid-duration clip exceeds ~25–30 MB (high-bitrate camera 4K), downscale/re-encode or prompt trim before upload so normal mobile connections complete reliably within timeout.
3. **Remove the broken 15s XHR clamp and stop routing large videos through Vercel Serverless:**
   - Raise video XHR timeouts in `src/js/cloudinary.js:199`, `src/js/imagekit-vault.js:181`, `src/js/media-upload.js:267`, and `src/js/status-vault.js:211` from `Math.min(15000, ...)` to activity-based / larger timeouts (e.g., `120000ms` for video, or **stalled-progress timeout** that only aborts if `onprogress` stops advancing for 20s).
   - Increase `global-drop-engine.js:1451` `timeoutDuration` for video from `30000` to `120000` (with stall detection) and prevent `encodeLocalFallback()` from silently hiding vault errors for video (`isVideo`).
   - **Stop sending files > 3 MB to `/api/upload` or `NEX-STORAGE-API`:** Either skip those serverless gateways immediately when `file.size > 3 * 1024 * 1024`, or implement **Vercel Blob client-token uploads** (`@vercel/blob/client` `handleUpload`) + **Cloudinary chunked uploads** (`/v1_1/<cloud>/video/upload` with `X-Unique-Upload-Id` & `Content-Range`, 5–6 MB chunks) so large videos never touch Vercel's 4.5 MB body cap or 10s timeout.

---

## 3. Fix Media Downloads & Private Playback (`401` / CORS / `nodownload`)

1. **Fix `/api/serve-blob` authentication for browser `<img>`, `<video>`, and downloads:**
   - `api/serve-blob.js:138-151` checks `verifyFirebaseIdToken(req)` (Bearer header), which standard media tags and `<a>` downloads cannot send, causing `401 PRIVATE_BLOB_AUTH_REQUIRED`.
   - **Fix options (pick one):**
     - Mint short-lived HMAC-signed URLs (`?pathname=...&exp=...&sig=...` signed with `NEXCHAT_SECRET` or server key) in `/api/upload` / `/api/serve-blob-token` so `<video src>`, `<img src>`, and direct downloads authenticate without leaking a permanent token; **or** pass `Authorization` via an authenticated Service Worker / `fetch` -> `Blob` URL for small items while using short-lived signed URLs for streaming `<video>` + downloads.
2. **Fix `downloadMediaAttachment` (`chat.js:34150-34167`) & Global Drop downloads:**
   - Remove `controlsList="nodownload"` in `src/js/global-drop-engine.js:2904` (where downloads are allowed) and add explicit download triggers that preserve filename/extension.
   - For Cloudinary URLs, inject `fl_attachment:<clean_filename>` transformation flag so the CDN returns `Content-Disposition: attachment` directly (zero JS memory buffering, avoids CORS `fetch` crashes on 50 MB videos).
   - For ImageKit URLs, append `?ik-attachment=true` so ImageKit CDN forces native browser download.
   - On Capacitor Android/iOS, route downloads through native filesystem/downloader or signed `Content-Disposition: attachment` URLs rather than `window.open(...)`.

---

## 4. Fix `[STATUS] Publish error: Missing or insufficient permissions`

1. **Fix `isSuperAdmin()` CEL runtime error in `firestore.rules` (and `firestore2.rules` if mirrored):**
   - **File:** `firestore.rules:23-33`
   - **Bug:** `request.auth.token.admin == true` throws a runtime error in Firestore Rules whenever a user has no `admin` custom claim and `email_verified == false` (`ALEXANDER`'s token has `emailVerified: false`).
   - **Fix:** Guard every optional `token` claim with `'admin' in request.auth.token && request.auth.token.admin == true` and `'email_verified' in request.auth.token && request.auth.token.email_verified == true && 'email' in request.auth.token && ...`.
2. **Unify the duplicate Status publish paths & enforce schema parity:**
   - `chat.js:26822-26900` (`postStatus`) and `chat.js:29444-29714` (`publishStatusBtn` handler) construct two different payloads (`statusData` vs `statusDoc`). Unify them into one helper that only attaches fields allowed by `isValidStatusStoryCreate` and `isValidStatusInitialBounds` (`firestore.rules:749-818`).
   - Verify `NexTransmitterTrimmer.getTrimmingPayload()` (`src/js/nex-status-trimmer.js:1080-1099`) always outputs `duration >= 1 && duration <= 86400`, `startTime >= 0`, `endTime >= startTime`, and never produces `NaN`.
3. **Deploy updated Firestore rules to Firebase:**
   - Run `firebase deploy --only firestore:rules --project nexchat-47326` (and secondary project if applicable) so live rules match the fixed `firestore.rules`.

---

## 5. Fix FCM Web Push `401 (Unauthorized)`

- **File:** `chat.js:3017` + `firebase-messaging-sw.js`
- **Root Cause:** `const vapidKey = window.VAPID_KEY || 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuYkr3qBUYIHBQFLXYp5Nksh8U';` uses Google's sample tutorial VAPID key, which does not match Firebase project `nexchat-47326`. Consequently `fcmregistrations.googleapis.com/v1/projects/nexchat-47326/registrations` returns `401 Unauthorized`.
- **Fix:**
  1. Generate/copy the real **Web Push certificate key pair (VAPID public key)** from **Firebase Console -> Project Settings -> Cloud Messaging -> Web Push certificates** for `nexchat-47326`.
  2. Verify **Firebase Cloud Messaging API (V1)** and **FCM Registration API** are enabled in Google Cloud Console for project `327330605104` and that the browser API key (`firebase-public-config.js`) allows those APIs / referrer origins (`https://nexchat-drab.vercel.app/*`).
  3. Set `window.VAPID_KEY` / `firebase-public-config.js` to the real `nexchat-47326` VAPID public key, and delete the tutorial placeholder key (skip `getToken` gracefully if `vapidKey` is unset).

---

## 6. Source Code Visibility vs. WhatsApp (Security Audit & Lockdown)

### Is seeing files in the browser normal? Why is NEXCHAT worse than WhatsApp?
- **Normal web reality:** Every web app (including WhatsApp Web) sends HTML, CSS, and JavaScript to the browser, so **minified/compiled client JS is always inspectable** in DevTools Sources/Network tabs.
- **What is WRONG in NEXCHAT right now:**
  1. **`scripts/prepare_dist.js:51-65` copies the entire unminified `src/` tree into `dist/src/` (283 files!)**, and `vercel.json:243-245` serves `/src/(.*)` publicly. Even backend/Node scripts like **`dist/src/js/email-dispatcher.cjs`** and **`dist/src/js/fortress-native-engine.cjs`** are shipped into `dist/src/js/` and served live on Vercel!
  2. **Why WhatsApp looks different:** WhatsApp Web ships **only hashed, bundled, minified, tree-shaken chunks** (no raw `src/` directory, no `.cjs` backend files, no comments, no internal module filenames/docstrings explaining security shields or vault counts).
  3. **Server-side credential hygiene:** `api/imagekit-auth.js:19-32` contains fallback `privateKey` literals (`VERIFIED_REGIONAL_VAULTS`) in git history/server files. Even though `api/` is not served publicly to browsers, all private keys must live strictly in Vercel environment variables (`IMAGEKIT_PRIVATE_KEY_1..30`) and the exposed fallback keys should be rotated.

### Fix Blueprint: Lock Down `dist/` & Vite Build Pipeline
1. **Stop copying raw `src/` into `dist/src/` (`scripts/prepare_dist.js`):**
   - Convert all remaining `<script src="src/js/...">` and dynamic `lazyFeature` imports in `chat.html`, `index.html`, `reels.html`, `admin-dashboard.html`, `link-device.html`, `profile-upload.html`, `share.html`, `terminal.html`, `cart.html`, `advertisement.html` into **Vite-bundled entry/lazy chunks** (`vite.config.js`), so **100% of shipped browser JS is minified & content-hashed** (`chunk-[name]-[hash].js`) with `sourcemap: false`.
   - Remove `'src'` from `folders` in `scripts/prepare_dist.js:51` (or temporarily copy **strictly** an explicit allowlist of non-bundled static assets, **never** `*.cjs`, `api/`, `lib/`, `server/`, or Vite-bundled modules).
   - Remove the `/src/(.*)` rewrite/header passthrough from `vercel.json:71-82,243-245`, and add `src/**/*.cjs` and `*.cjs` to `.vercelignore` + `vercel.json` ignore rules just like `firebase.json:36-37`.
2. **Minify / bundle remaining unbundled root scripts:**
   - Bundle `auth.js` (respecting the `AGENTS.md` Capacitor/CDN constraint or keeping CDN imports while minifying output via esbuild in `prepare_dist.js`) and `nex-offline-bootstrap.js` instead of shipping raw unminified comments/files.
3. **Rotate & move ImageKit fallback private keys out of source (`api/imagekit-auth.js:19-32`):**
   - Remove `VERIFIED_REGIONAL_VAULTS` hardcoded `privateKey` values from `api/imagekit-auth.js`, rely exclusively on `process.env.IMAGEKIT_PRIVATE_KEY_*`, and rotate those 12 ImageKit private keys in the ImageKit dashboard.

---

## 7. Recommended Execution Order

1. **Phase 1 — Quick Security & Permissions Fixes (Low Risk):**
   - Fix `isSuperAdmin()` missing-key check in `firestore.rules` (and `firestore2.rules`) and deploy rules (`firebase deploy --only firestore:rules`).
   - Replace placeholder VAPID key in `chat.js:3017` once real `nexchat-47326` Web Push VAPID key is supplied.
   - Block `.cjs` and backend files from `dist/src/` in `scripts/prepare_dist.js` + `vercel.json` immediately, and remove hardcoded `privateKey` pool from `api/imagekit-auth.js`.
2. **Phase 2 — Video Duration-First Upload & Download Pipeline (Core Fix):**
   - Add shared video duration check (`seconds`) + bitrate/resolution pre-compression helper.
   - Remove 15s `Math.min(15000, ...)` XHR clamp, increase video timeouts / add progress-stall detection, and route videos > 3 MB directly to Cloudinary/ImageKit (or Vercel Blob client-token upload) without hitting `/api/upload` 4.5 MB limit.
   - Fix `/api/serve-blob` signed URLs + CDN `fl_attachment` / `?ik-attachment=true` downloads and remove `controlsList="nodownload"` where downloads belong.
3. **Phase 3 — Full Source-Tree Lockdown (Bundle Hygiene):**
   - Migrate remaining `<script src="src/js/...">` and dynamic loaders in `chat.html` / secondary HTMLs to Vite chunks so `dist/src/` can be deleted completely, matching WhatsApp Web's opaque minified bundle output.
4. **Phase 4 — Verification:**
   - Live browser test: publish photo/text/video status (verify 0 `Missing or insufficient permissions`), upload a 10–30s video in Global Drop (verify completion without 30s timeout), download photo/video/document (verify clean save without `401`), confirm `fcmregistrations` returns `200`, and verify `/src/js/email-dispatcher.cjs` and `/src/js/security-shield.js` return `404` on deployed `dist/`.

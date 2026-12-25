# NEXCHAT Heavy Subsystems & Modular Split Blueprint (`heavy.md`)

> Practical architecture guide for balancing oversized client scripts, reducing bundle weight, and keeping WebView/mobile memory flat on low-end devices.

---

## 1. Current Heavyweight Inventory (Measured on Disk)

| File / Chunk | Observed Size / Lines | Role & Why It Is Heavy |
|---|---:|---|
| [chat.js](chat.js) | **36,080 lines** (`1,104.4 KB` built) | Holds core auth/bootstrap, Firebase RTDB/Firestore listeners, message bubble DOM builder, edit/delete/reaction handlers, Status Vault, `NexVault`, and UI glue in one monolithic script. |
| [chat2.js](chat2.js) | **4,777 lines** | Extracted secondary features (contact picker, persistence helpers, shortcuts) that still rely on `window.*` bridges back into `chat.js`. |
| `dist/chunk-chunk-chronex-*.js` | **1,171.8 KB** | ChronEX AI engines, briefing tools, voice personas, and model prompts bundled into one large chunk. |
| `dist/chunk-multilingual-dictionary-*.js` | **959.0 KB** | Static multilingual translation dictionary shipped together instead of loaded per-language on demand. |
| `dist/chat3.js` / `dist/chunk-chat3-*.js` | **643.1 KB** / **405.2 KB** | Tertiary chat studio and extended modules loaded eagerly/bundled across chat views. |
| `dist/chunk-vendor-motion-*.js` | **629.1 KB** | Heavy motion/3D vendor libraries (`framer-motion`, `gsap`, `three`, `lenis`) pooled into one vendor chunk. |
| `dist/chunk-chunk-global-drop-*.js` | **~257.9 KB** | Global Drop composer, feed, and media transmission engine. |
| Stale `dist/` chunk accumulation | Multiple hashes per chunk | Without cleaning stale hashed files in `dist/` between builds, older `chunk-chunk-chronex-*.js` and `chunk-chunk-global-drop-*.js` copies remain in `dist/` and get copied into Android/iOS/Desktop builds. |

---

## 2. Clean Refactor & Split Plan

### A. Break Up `chat.js` Into 5 Focused ES Modules
Keep `chat.js` as a thin bootstrap coordinator (`< 1,500` lines) that mounts event handlers and imports pure modules instead of storing everything inline or patching `window.*`:

1. **`src/js/chat-state-sync.js`**
   - Firebase Auth listener, Firestore/Supabase message subscriptions, presence, offline queue flush, and contact-list unread aggregation.
2. **`src/js/chat-message-renderer.js`**
   - Virtualized 50-message windowing, bubble template creation, attachment/poll mounting, reaction tray rendering, and context/long-press actions.
   - *Rule:* Never inject internal server TTL or relay-countdown clocks into user message bubbles.
3. **`src/js/chat-composer-pipeline.js`**
   - Text/media/sticker/voice send path, upload dispatchers, optimistic bubble insertion, edit/delete sync, and `NexRustPhysics` auto-suggest hooks.
4. **`src/js/chat-nexvault.js`**
   - Self-chat (`NexVault`) local-first storage, search harvesting, edit/delete, and empty-state rendering.
5. **`src/js/chat-status-vault.js`**
   - 24-hour Status Vault loading, viewer modal, upload flow, and expiry sweep.

### B. Invert the `chat2.js` Bridge Pattern
- Today, `chat2.js` calls `window.openChat`, `window.showNotif`, and `window.getAudioContext` because `chat.js` owns those symbols.
- Extract shared UI primitives (`showNotif`, `getAudioContext`, `openChat`, `escapeHtml`) into `src/js/chat-shared-ui.js` so `chat.js`, `chat2.js`, and feature modules import them directly without circular globals.

### C. Shrink Oversized Rollup Chunks
1. **Dynamic Language Packs (`chunk-multilingual-dictionary` ~959 KB -> `< 40 KB` initial):**
   - Split per-language JSON/JS dictionaries under `public/i18n/<lang>.json` (or dynamic `import()`) and fetch only the user's selected locale + English fallback.
2. **Defer Heavy Motion / 3D Vendors (`chunk-vendor-motion` ~629 KB):**
   - Keep `three`, `framer-motion`, and `gsap` inside dynamic `import()` paths used only when Reels, 3D Studio, or Cyber Suite opens; chat list scrolling uses CSS transforms + `NexRustPhysics`.
3. **Sub-Split ChronEX AI (`chunk-chunk-chronex` ~1,171.8 KB):**
   - Separate lightweight chat completion from heavy briefing/transcribe/voice-persona panels so opening a normal DM does not parse >1 MB of AI UI code.
4. **Prevent Duplicate Hash Bloat in `dist/`:**
   - Enable clean `dist/` output before `npm run build` (`vite.config.js` `build.emptyOutDir: true`) so `scripts/prepare_dist.js` and Capacitor `sync` only package current chunks for Android APKs, iOS, Windows, and Linux.

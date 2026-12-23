# NEXCHAT Unclickable / Frozen Tap Audit (`click.md`)

Audit of verified code paths in `NEXCHAT-main` that can block, swallow, or permanently disable clicks/taps after using the app for a period of time. **No app code was modified during this audit.**

---

## 1. Modal Coordinator (`inert` + `style.display = 'none'` Locks on Class-Toggled Overlays)
- **Files:** `src/js/nex-mobile-audit-runtime.js` (`lines 476-528, 581-628, 799-883`), `chat.js` (`lines 7227-7233, 16633-16641, 21013-21061`)
- **What happens:**
  1. `NexMobileAuditRuntime.markModalClosed(el)` (`nex-mobile-audit-runtime.js:516-527`) enforces `el.inert = true`, `el.setAttribute('inert', '')`, removes `.open/.active/.show`, and forces `el.style.display = 'none'` on every modal root / `[role="dialog"]` / `[aria-modal="true"]`.
  2. When a user presses Back in `handleWhatsAppBackAction()` (`chat.js:21042-21061`), it unconditionally sets `el.style.display = 'none'` and removes `.open` on entries in `openModals` (including `mobileMoreSheet` at line `21027`).
  3. Re-opening `#mobileMoreSheet` in `chat.js:7228-7232` and `chat.js:16634-16640` only adds `.open` (and clears `inert` in line `16637`, **not** in line `7228`), and **never clears `style.display = 'none'`** — CSS `.mobile-more-sheet.open` (`chat.css:4010-4013`) sets `visibility: visible` and `pointer-events: auto`, which cannot override inline `display: none`. After pressing Back once, the "More" sheet stops opening.
  4. In `nex-mobile-audit-runtime.js:846-848`, the `MutationObserver` skips attribute changes unless `targetClass.includes('-modal')`, matches `MODAL_ROOT_SELECTOR`, or has `aria-modal="true"`. Any overlay marked `inert` by `sweepAllModals()` whose class opener doesn't match that fast filter can stay `inert = true` (making every button inside it unclickable).

## 2. Orphaned Fullscreen Backdrops & High Z-Index Overlays
- **Files:** `src/js/nex-mobile-audit-runtime.js` (`lines 1304-1360, 1443-1464`), `chat.css` (`lines 4001-4028, 12790-12897, 18709-18736`)
- **What happens:**
  1. `#chatOptionsBackdrop` (`nex-mobile-audit-runtime.js:1443-1464`) toggles `.open` based on `MutationObserver` watching `#chatOptionsMenu` (`style`, `class`, `hidden` attributes). If `#chatDetailView` hides or a parent resets without mutating `#chatOptionsMenu` directly, `#chatOptionsBackdrop` can remain `.open` above underlying controls until explicitly clicked/closed.
  2. `.mobile-more-sheet` (`chat.css:4001-4028`) sits at `z-index: 10000 !important` with `.more-sheet-backdrop` switching to `pointer-events: auto` whenever `.open` is present.
  3. **Sensor / Idle Overlays:**
     - `src/js/biometric-lock.js` (`lines 18, 50-100`) runs a default `120` second (`2 min`) inactivity timer (`nexchat_biometric_timeout_sec`) that raises `#biometricLockOverlay` if biometric lock is enabled.
     - `src/js/stealth-hardware-sensors.js` (`lines 497-520`) + `chat.css:12879-12897` mounts `.pocket-blackout-overlay.active` at `z-index: 2147483647 !important` (`pointer-events: auto !important`), and `src/js/perimeter-peeker-sentinel.js` (`lines 114, 317`) + `chat.css:12790-12809` mounts `.peeker-shield-overlay.visible` at `z-index: 198000 !important` (`pointer-events: auto !important`). On mobile devices where orientation/tilt/proximity or camera-peeker heuristics trigger after normal use, these overlays intercept all screen taps.

## 3. Global Capture-Phase Event Listeners Swallowing or Racing Taps
- **Files:** `src/js/nex-mobile-audit-runtime.js` (`lines 938-1015`), `src/js/quantum-airgap.js` (`lines 310-353`), `src/js/quantum-stegano-voice-ui.js` (`lines 46-77`)
- **What happens:**
  1. `quantum-airgap.js:311-348` binds a `520ms` long-press timer on `.chat-list-item` (`#contactList`) and sets `this._suppressNextClickUntil = Date.now() + 650`. Its `click` capture handler (`onClickCapture`, line `335`, `capture: true`) calls `e.preventDefault()` and `e.stopPropagation()` whenever `Date.now() < _suppressNextClickUntil` — eating the next tap on chat rows if a finger lingers slightly before scrolling or releasing.
  2. Simultaneously, `nex-mobile-audit-runtime.js:938-1015` attaches capture-phase `pointerdown`, `touchstart`, `pointerup`, `touchend`, and `click` listeners on `window`/`document` for `.bottom-nav .nav-item`, `.chat-item`, `.chat-list-item`, `#mobileMenuBtn`, `#nav-calls`, etc., firing a synthetic `MouseEvent('click')` after `95ms` if no bubble click reached `document`. On fast consecutive taps or when another capture listener (`quantum-airgap.js` or `quantum-stegano-voice-ui.js:67-69`) stops propagation, buttons can double-toggle (open then immediately close) or misfire.

## 4. `setPointerCapture` Drag & `body.style.overflow = 'hidden'` State Leaks
- **Files:** `src/js/sticker-hub-drawer.js` (`lines 470-555, 1351-1376`), `chat.js` (`lines 3866-3881`), `src/js/nex-sentinel.js` (`lines 187-192`)
- **What happens:**
  1. `sticker-hub-drawer.js:493` (`zone.setPointerCapture(e.pointerId)`) and `1360` (`dragZone.setPointerCapture(e.pointerId)`) capture pointer events onto the drag bar during touch drags without a `lostpointercapture` cleanup handler. If a modal/sheet closes, detaches, or Android WebView interrupts the gesture without dispatching `pointerup`/`pointercancel`, `dragging` / `is-dragging` remains active until the next pointer lifecycle resets it.
  2. `applyMaximizedView()` (`chat.js:3866-3873`) sets `document.body.style.overflow = 'hidden'` (`nex-sentinel.js:189` attempts to clear stuck scroll locks when no `.modal-overlay` or `.search-overlay` is open).

## 5. `disabled = true` & `pointerEvents = 'none'` Locks on Composer Controls
- **Files:** `chat.js` (`lines 4150-4217, 8868-8887`), `src/js/nex-sentinel.js` (`lines 203-207`)
- **What happens:**
  1. Switching into an admin-restricted group (`whoCanSend === 'admins'`) calls `applyGroupChatRestrictions` (`chat.js:4160-4166`), setting `messageInput.disabled = true`, `sendBtn.disabled = true`, and `audioBtn.style.pointerEvents = 'none'`. If switching out to another view/chat bypasses `clearGroupChatRestrictions()` (`chat.js:4183-4217`), composer inputs stay disabled.
  2. `sendMessage()` (`chat.js:8869-8887`) disables `#sendBtn` and sets `pointerEvents = 'none'` with an `80ms` `setTimeout` reset.
  3. `nex-sentinel.js:204-207` only auto-re-enables disabled buttons that carry `data-auto-recover="true"`, so any button left disabled without that attribute or a guaranteed `finally` reset stays unclickable.

## 6. Recommended Next Fixes (Pending Confirmation)
1. **Fix `click` / tap reliability:**
   - Stop setting `el.style.display = 'none'` on class-driven sheets like `#mobileMoreSheet` in `handleWhatsAppBackAction()`, and always clear both `inert` and inline `display` when opening any sheet/modal.
   - Ensure `#chatOptionsBackdrop` closes whenever `#chatDetailView` hides or tabs switch (`handleNavigation`).
   - Add a `lostpointercapture` cleanup listener alongside `pointerup`/`pointercancel` on all `setPointerCapture` drag handles (`sticker-hub-drawer.js`, etc.) and clear stuck `pointer-events: none` / `disabled` states on navigation.
   - Guard `nex-mobile-audit-runtime.js` `installFirstTapCoordinator` vs `quantum-airgap.js` click suppression so quick taps never get double-fired or dropped.
2. **Fix Sticker Drawer free-height dragging** (`src/js/sticker-hub-drawer.js`) to support dragging from both `#nexHubDragZone` and the segmented middle bar, keeping custom heights between compact and max without forced snapping.
3. **Fix Android Back button exit** (`package.json` + `chat.js` + Capacitor Android) by installing `@capacitor/app` / bridging Android `OnBackPressed` directly to `handleWhatsAppBackAction()`, and adding `#stickerInspectSheet` and `#nexStickerHubDrawer` to the back-dismissal stack.

---

## 7. Verified Fixes Applied

### Code Changes Inspected
- **`src/js/nex-mobile-audit-runtime.js`**
  - `MODAL_ROOT_SELECTOR` (`L75-L81`), `isClassDrivenSheet` / `hasModalOpenClass` / `clearClosedModalFlags` (`L378-L426`), `isModalVisuallyOpen` / `isModalAlreadyClosed` / `markModalClosed` / `markModalOpen` (`L466-L606`), `didMutationOpenModal` / `didMutationCloseModal` (`L676-L710`), and `installModalCoordinator` (`L804-L934`): class-driven sheets (`#mobileMoreSheet`, `.mobile-more-sheet`, `.fab-action-sheet-overlay`, `#fabActionSheet`, `[role="dialog"]`, `[aria-modal="true"]`) no longer get trapped with inline `style.display = 'none'` on close or open, and stale `inert`, `hidden`, `aria-hidden`, `data-nex-modal-closed`, and `display: none` are cleared synchronously on open.
  - `installFirstTapCoordinator` (`L997-L1118`): guards `startTap`, `finishTap`, and the `95ms` synthetic fallback against `e.defaultPrevented`, disabled / `aria-disabled="true"` / `[inert]` targets, and active AirGap peek/suppression; cancels `activeTap` on `pointercancel`, `touchcancel`, and `scroll`.
  - `closeChatOptionsBackdrop`, `installChatOptionsEnhancer`, and `ensureChatOptionsBackdrop` (`L1407-L1546`, `L1616-L1638`): removes `.open` from `#chatOptionsBackdrop` and closes `#chatOptionsMenu` when `#chatOptionsMenu` is hidden/disconnected, `#chatDetailView` hides/closes, or navigation occurs (`handleNavigation`, `popstate`, `hashchange`).
- **`src/js/quantum-airgap.js`**
  - `bindChatListLongPressDelegation` (`L296-L379`) and constructor suppression state (`L21-L27`): adds `resetPendingPress`, resets `longPressTimer`, `_suppressNextClickUntil`, and `_suppressClickTarget` on `pointerstart`/`touchstart`/`pointercancel`/`touchcancel`/`touchend`/`scroll`/`mouseup` (when peek did not trigger) and on `dismissAirGapLens()`, and restricts `onClickCapture` (`L349-L366`) to suppress only the specific peeked item within `650ms`.
- **`src/js/nex-sentinel.js`**
  - `autoHeal()` (`L174-L281`): clears stale `.nex-chat-options-backdrop.open` when `#chatOptionsMenu` is not visibly open (or `#chatDetailView` is hidden), clears stuck `inert` / `data-nex-modal-closed` / `aria-hidden="true"` (and stale `display: none` on class-driven sheets) on visibly open modals/sheets, and clears stale `overflow: hidden` on `body`/`documentElement` when no modal/overlay is open and `.app[data-maximized="true"]` is inactive.
- **`chat.js`**
  - `openMobileMoreSheet()`, `closeMobileMoreSheet()`, `closeChatOptionsMenu()`, and `showChatListView()` (`L6572-L6635`), plus `handleNavigation()` (`L7049-L7080`), `bindBottomNavItems()` (`L16674-L16708`), `handleWhatsAppBackAction()` (`L21064-L21116`), and `closeMoreSheet` (`L30623-L30634`): centralizes `#mobileMoreSheet` open/close without setting inline `display: none`, dismisses `#stickerInspectSheet` / `#nexStickerHubDrawer` on Back and navigation, closes `#chatOptionsMenu` + `#chatOptionsBackdrop.open`, and invokes `clearGroupChatRestrictions()` (`L4183-L4219`, also clearing `#sendBtn` inline `pointer-events`/`opacity`) when leaving chat or switching tabs.
  - `_resetSendButtonThrottle()` & `sendMessage()` (`L8850-L8942`, `L9636-L9642`): guarantees `#sendBtn` (`disabled`, `pointerEvents`, `opacity`) and `window._sendThrottled` reset in `finally` if anything throws before the `80ms` timer is scheduled.
  - `btn.disabled = true` `try/finally` hardening: `transferTokens()` (`L18181-L18293`), `claimStarterTokenGrant()` (`L18726-L18769`), `setupAiDefenseListeners()` (`L20075-L20137`), `loadBlockedUsersList()` `.unblock-btn` (`L21420-L21439`), and `submitGroupJoinRequest()` (`L25546-L25660`).
- **`src/js/sticker-hub-drawer.js`**
  - `setupDragResize()` (`L470-L583`) & `closeStickerHubDrawer()` (`L1257-L1278`): adds `resetHubDrag` / `drawer._resetHubDrag`, `pointercancel`, and `lostpointercapture` cleanup + pointer capture release so interrupted drags never leave `dragging = true` or `.is-dragging` active.
  - `bindInspectSheetEvents()` `#stickerInspectDragZone` (`L1381-L1434`) & `closeStickerInspectModal()` (`L1648-L1655`): adds `resetInspectDrag` / `sheet._resetInspectDrag` and `lostpointercapture` cleanup, closing only on completed `pointerup` with `deltaY > 90`.
- **`chat.css`**
  - `.more-sheet-panel` (`L4034-L4040`): sets `z-index: 2;` above `.more-sheet-backdrop` (`z-index: 1 !important`).

### Verification Results
- `node --check` on `src/js/nex-mobile-audit-runtime.js`, `src/js/quantum-airgap.js`, `src/js/nex-sentinel.js`, `src/js/sticker-hub-drawer.js`, and `chat.js`: **all passed (exit 0)**.
- `npm run build`: **passed (exit 0)** (`vite build` + `prepare_dist.js`).
- `node tests/gate2_regression_probes.mjs` (against `vite preview` on `http://127.0.0.1:5176`): **8 passed, 0 failed** (`R2.1`, `R2.2`, `R2.4`, `R5.1`, `R2.3`, `R3.1`, `R3.2`, `R4.1`).
- `BASE_URL=http://127.0.0.1:5176 node tests/ui_refinement_e2e.mjs`: **10 passed, 0 failed** (`1a`, `2`, `5b`, `6`, `1b`, `4`, `5a`, `3a-nav`, `3a`, `3b`). *(Note: cold default Vite dev run on `127.0.0.1:5179` hit the 60s `page.goto` timeout during initial dev transform before testing against the built preview server.)*
- Targeted Playwright click-flow probes against `http://127.0.0.1:5176/chat.html?test_auth=true` (with `NexOnDemandLoader.load('nexSentinel')` for the sentinel check): **4 passed, 0 failed** (`C1` `#mobileMoreSheet` open -> Back close -> reopen & hit-test; `C2` `#chatOptionsMenu` + `#chatOptionsBackdrop` cleanup on navigation and `#chatDetailView` hide; `C3` `#nexHubDragZone` + `#stickerInspectDragZone` `lostpointercapture` cleanup; `C4` `adminOnly` group restrictions cleared on `showChatListView` + `NexSentinel.autoHeal()` backdrop/inert recovery).

/**
 * =============================================================================
 * NEXCHAT MOBILE UI/UX AUDIT RUNTIME COORDINATOR (v1.0)
 * =============================================================================
 * Self-initializing runtime loaded by chat.html. Coordinates:
 *   1. Single-modal stacking & strict closed-state inert/aria-hidden/focus guard
 *   2. First-tap reliability (<8px touch/pointer) on nav, chat rows, & menu items
 *   3. Dispatches / Alerts 4s timeout watchdog -> offline + Retry Sync + wrapping
 *   4. Three-dot #chatOptionsMenu categorized sections, live filter & backdrop
 *   5. Status Studio inline unsaved-draft guard & Ghost/Aegis toggle state sync
 *
 * STRICTLY 0 UNICODE EMOJIS. Pure Windows CRLF safe ES module.
 * =============================================================================
 */

import './low-end-perf.js';

const MODAL_ROOT_SELECTOR = [
  '.modal',
  '.cyber-hub-modal',
  '.cyber-modal-backdrop',
  '.nextgen-modal-overlay',
  '.nex-ext-modal-backdrop',
  '.channels-modal-overlay',
  '.whatsapp-channel-route',
  '.vc-modal-backdrop',
  '.nex-bc-modal-backdrop',
  '.nex-cr-modal-backdrop',
  '.nex-poll-modal',
  '.nex-mood-modal-backdrop',
  '.nex-gv-picker-backdrop',
  '.calls-modal-backdrop',
  '.chronex-brief-modal-backdrop',
  '.cipher-modal-backdrop',
  '.cipher-vault-modal-backdrop',
  '.cyberdrop-modal-backdrop',
  '.live-vc-transcript-modal-backdrop',
  '.nexbot-modal-backdrop',
  '.radar-modal-backdrop',
  '.spaces-modal-backdrop',
  '.streak-modal-backdrop',
  '.ghost-vault-modal',
  '.media-lightbox-modal',
  '.search-modal',
  '.photo-composer-modal',
  '.status-music-picker-modal',
  '.status-viewer-modal',
  '.cyber-drop-modal',
  '.cyber-streak-modal',
  '.neural-radar-modal',
  '.nexbot-studio-modal',
  '.audio-spaces-modal',
  '.cipher-vault-modal',
  '#nexExtensionHubModal',
  '#nexConsentModal',
  '#extensionsDrawer',
  '#createStatusModal',
  '#statusMusicPickerModal',
  '#nexCyberHubModal',
  '#cyberHubModal',
  '#settingsModal',
  '#nexbotStudioModal',
  '#neuralRadarModal',
  '#cipherPinModal',
  '#streakStatusModal',
  '#cyberLootboxModal',
  '#cyberStreakModal',
  '#nexDailyStreakModal',
  '#channelsExploreModal',
  '#createChannelModal',
  '#channelFeedModal',
  '#chronexGhostSettingsModal',
  '#chronexGhostBriefingModal',
  '#globalDropComposerModal',
  '#globalDropRepliesDrawer',
  '#globalDropUserProfileModal',
  '#stickerStoreModal',
  '#stickerStudioModal',
  '.sticker-store-modal',
  '.sticker-studio-modal',
  '.mobile-more-sheet',
  '#mobileMoreSheet',
  '.fab-action-sheet-overlay',
  '#fabActionSheet'
].join(', ');

const NON_MODAL_TAGS = new Set([
  'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'A', 'SPAN', 'I', 'SVG', 'PATH',
  'LABEL', 'IMG', 'VIDEO', 'AUDIO', 'SMALL', 'STRONG', 'P', 'H1', 'H2', 'H3', 'H4'
]);

const IGNORED_MODAL_CLASSES = [
  'modal-content', 'modal-body', 'modal-header', 'modal-footer', 'modal-dialog',
  'close-modal', 'modal-close', 'cyber-modal-window', 'cyber-modal-close',
  'nex-ext-modal-window', 'channels-modal-card', 'nextgen-modal-card',
  'nextgen-modal-header', 'nextgen-modal-close', 'status-studio-card',
  'vc-modal-card', 'vc-modal-header', 'vc-modal-title', 'vc-modal-body',
  'nex-bc-modal', 'nex-bc-modal-header', 'nex-bc-modal-body',
  'nex-cr-modal-window', 'nex-cr-modal-header', 'nex-cr-modal-close', 'nex-cr-modal-body',
  'nex-poll-modal-backdrop', 'nex-poll-modal-content', 'nex-poll-modal-header',
  'nex-poll-modal-close', 'nex-poll-modal-body', 'nex-poll-modal-footer',
  'nex-mood-composer-shell', 'nex-mood-player-shell',
  'nex-gv-picker-card', 'nex-gv-picker-header',
  'sticker-store-card', 'sticker-studio-card'
];

const MODAL_ROOT_IDS = new Set([
  'nexExtensionHubModal',
  'nexConsentModal',
  'extensionsDrawer',
  'createStatusModal',
  'statusMusicPickerModal',
  'nexCyberHubModal',
  'cyberHubModal',
  'settingsModal',
  'nexbotStudioModal',
  'neuralRadarModal',
  'cipherPinModal',
  'streakStatusModal',
  'cyberLootboxModal',
  'cyberStreakModal',
  'nexDailyStreakModal',
  'channelsExploreModal',
  'createChannelModal',
  'channelFeedModal',
  'chronexGhostSettingsModal',
  'chronexGhostBriefingModal',
  'globalDropComposerModal',
  'globalDropRepliesDrawer',
  'globalDropUserProfileModal',
  'stickerStoreModal',
  'stickerStudioModal',
  'mobileMoreSheet',
  'fabActionSheet',
  'nexGroupFarmModal',
  'nexMoodRippleComposerModal',
  'nexMoodRipplePlayerModal',
  'nexMyStatusDetailsOverlay',
  'statusViewerModal'
]);

const IGNORED_MODAL_IDS = new Set([
  'chatOptionsMenu',
  'chatOptionsBackdrop',
  'mobileDropdownMenu',
  'statusUnsavedConfirmBar'
]);

const CHAT_OPTION_GROUPS = [
  {
    key: 'media',
    label: 'Media & Search',
    ids: new Set([
      'callBtn', 'videoCallBtn', 'menuSearchInChatBtn', 'menuWallpaperBtn',
      'menuP2PTransferBtn', 'menuTacticalScreenBtn', 'menuGroupStageBtn',
      'menuNanoCanvasBtn', 'groupAdminBtn', 'groupInviteQrBtn'
    ])
  },
  {
    key: 'ai',
    label: 'AI & Tools',
    ids: new Set([
      'toggleChatAutoTranslateBtn', 'openTranslationHubOptionBtn',
      'menuChronexxSummaryBtn', 'menuChronexxAllSummaryBtn',
      'menuCompanionToggleBtn', 'menuTrackRecordBtn',
      'menuProbingBtn', 'menuVoicePersonasBtn'
    ])
  },
  {
    key: 'privacy',
    label: 'Privacy & Safety',
    ids: new Set([
      'hideChatInGhostVaultBtn', 'menuDeadDropBtn', 'menuSleepProtocolBtn',
      'menuZenShieldBtn', 'blockBtn', 'unblockBtn', 'groupLeaveBtn',
      'reportBtn', 'deleteBtn'
    ])
  }
];

class NexMobileAuditRuntimeController {
  constructor() {
    this.isBooted = false;
    this.isCoordinatingModals = false;
    this._modalObserver = null;
    this._modalObserverConfig = null;
    this.suspendedStatusParent = false;
    this.previouslyFocusedByModal = new WeakMap();
    this.openModalOrder = [];
    this.dispatchTimeoutId = null;
    this.chatOptionsBackdrop = null;
    this.lastGhostState = null;
  }

  init() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    if (this.isBooted) return;
    this.isBooted = true;

    this.injectRuntimeStyles();
    this.installModalCoordinator();
    this.installFirstTapCoordinator();
    this.installDispatchesWatchdog();
    this.installChatOptionsEnhancer();
    this.installStatusUnsavedGuard();
    this.installGhostToggleSync();
    this.patchCyberHubMismatch();
  }

  // ---------------------------------------------------------------------------
  // 0. SHARED RUNTIME STYLES
  // ---------------------------------------------------------------------------
  injectRuntimeStyles() {
    if (document.getElementById('nexMobileAuditRuntimeStyles')) return;
    const style = document.createElement('style');
    style.id = 'nexMobileAuditRuntimeStyles';
    style.textContent = `
      /* Enforce non-interactive hidden state on closed modals */
      [data-nex-modal-closed="true"] {
        display: none !important;
        visibility: hidden !important;
        pointer-events: none !important;
      }

      /* Mobile & Dispatches dropdown wrapping + full labels */
      #mobileDropdownMenu {
        min-width: min(260px, 88vw) !important;
        max-width: calc(100vw - 24px) !important;
      }
      #mobileDropdownMenu .mobile-menu-item,
      .mobile-dropdown-menu .mobile-menu-item {
        white-space: normal !important;
        word-break: break-word !important;
        overflow-wrap: anywhere !important;
        line-height: 1.3 !important;
        height: auto !important;
        min-height: 42px !important;
        padding-top: 9px !important;
        padding-bottom: 9px !important;
        text-align: left !important;
      }
      #announcementLangSelect,
      #announcementsContainer select {
        max-width: 100% !important;
        min-height: 36px;
        height: auto;
        white-space: normal;
        text-overflow: clip;
      }

      /* Dispatches timeout card */
      .nex-dispatch-timeout-card {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 10px;
        padding: 24px 18px;
        margin: 12px 0;
        border-radius: 14px;
        background: rgba(15, 23, 42, 0.9);
        border: 1px solid rgba(245, 158, 11, 0.42);
        text-align: center;
        color: #f8fafc;
      }
      .nex-dispatch-retry-btn {
        padding: 9px 18px;
        min-height: 44px;
        border-radius: 999px;
        border: 1px solid rgba(0, 242, 255, 0.55);
        background: rgba(0, 242, 255, 0.16);
        color: #67e8f9;
        font-size: 13px;
        font-weight: 800;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 7px;
      }

      /* Three-dot #chatOptionsMenu search, groups & backdrop */
      .nex-chat-options-backdrop {
        position: fixed;
        inset: 0;
        background: rgba(2, 6, 23, 0.48);
        backdrop-filter: blur(2px);
        z-index: 10001;
        display: none;
      }
      .nex-chat-options-backdrop.open {
        display: block;
      }
      #chatOptionsMenu {
        z-index: 10002 !important;
        max-height: min(76vh, 540px);
        overflow-y: auto;
      }
      .nex-chat-options-search-wrap {
        position: sticky;
        top: 0;
        z-index: 2;
        padding: 8px 10px;
        background: rgba(10, 15, 28, 0.98);
        border-bottom: 1px solid rgba(148, 163, 184, 0.18);
        display: flex;
        align-items: center;
        gap: 8px;
      }
      #chatOptionsFilterInput {
        width: 100%;
        background: rgba(30, 41, 59, 0.85);
        border: 1px solid rgba(148, 163, 184, 0.28);
        border-radius: 8px;
        color: #f8fafc;
        font-size: 12.5px;
        padding: 6px 10px;
        outline: none;
      }
      #chatOptionsFilterInput:focus {
        border-color: #00f2ff;
      }
      .nex-chat-options-group-header {
        padding: 8px 12px 4px;
        font-size: 10.5px;
        font-weight: 800;
        letter-spacing: 0.7px;
        text-transform: uppercase;
        color: #38bdf8;
        border-top: 1px solid rgba(148, 163, 184, 0.14);
        margin-top: 4px;
      }
      .nex-chat-options-group:first-of-type .nex-chat-options-group-header {
        border-top: none;
        margin-top: 0;
      }
      .nex-menu-filter-hidden,
      .nex-chat-options-group.nex-menu-filter-hidden {
        display: none !important;
      }

      /* Inline Status Studio discard confirmation bar */
      .nex-status-unsaved-bar {
        display: none;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 10px;
        padding: 10px 14px;
        margin: 8px 0 0;
        border-radius: 10px;
        background: rgba(127, 29, 29, 0.28);
        border: 1px solid rgba(248, 113, 113, 0.55);
        color: #fee2e2;
        font-size: 12.5px;
        font-weight: 700;
      }
      .nex-status-unsaved-bar.visible {
        display: flex;
      }
      .nex-status-unsaved-actions {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        margin-left: auto;
      }
      .nex-status-keep-btn,
      .nex-status-discard-btn {
        border-radius: 8px;
        padding: 6px 12px;
        font-size: 12px;
        font-weight: 800;
        cursor: pointer;
        border: 1px solid transparent;
      }
      .nex-status-keep-btn {
        background: rgba(15, 23, 42, 0.9);
        border-color: rgba(148, 163, 184, 0.4);
        color: #e2e8f0;
      }
      .nex-status-discard-btn {
        background: rgba(239, 68, 68, 0.24);
        border-color: rgba(248, 113, 113, 0.7);
        color: #fecaca;
      }

      /* Stealth Ghost toggle active badge + glow */
      #stealthGhostToggleBtn.ghost-active,
      #stealthGhostBtnMobile.ghost-active {
        color: #00f2ff !important;
        border-color: rgba(0, 242, 255, 0.72) !important;
        background: rgba(0, 242, 255, 0.16) !important;
        box-shadow: 0 0 14px rgba(0, 242, 255, 0.42), inset 0 0 8px rgba(0, 242, 255, 0.2) !important;
        position: relative;
      }
      .nex-ghost-state-pill {
        display: inline-flex;
        align-items: center;
        padding: 1px 5px;
        margin-left: 5px;
        border-radius: 999px;
        font-size: 8.5px;
        font-weight: 800;
        background: rgba(0, 242, 255, 0.22);
        border: 1px solid rgba(0, 242, 255, 0.75);
        color: #00f2ff;
        line-height: 1.1;
        pointer-events: none;
      }
      .nex-ghost-state-pill[data-state="off"] {
        display: none !important;
      }
    `;
    document.head.appendChild(style);
  }

  // ---------------------------------------------------------------------------
  // 1. MUTATION OBSERVER & SINGLE-MODAL STACKING COORDINATOR
  // ---------------------------------------------------------------------------
  isClassDrivenSheet(el) {
    return Boolean(
      el && (
        el.id === 'mobileMoreSheet' ||
        el.id === 'fabActionSheet' ||
        el.id === 'nexGroupFarmModal' ||
        el.classList?.contains('mobile-more-sheet') ||
        el.classList?.contains('fab-action-sheet-overlay')
      )
    );
  }

  hasModalOpenClass(el) {
    return Boolean(
      el && (
        el.classList?.contains('open') ||
        el.classList?.contains('is-open') ||
        el.classList?.contains('active') ||
        el.classList?.contains('show') ||
        el.classList?.contains('is-active')
      )
    );
  }

  hasModalHint(el) {
    if (!el || el.nodeType !== 1) return false;
    if (NON_MODAL_TAGS.has(el.tagName)) return false;
    const id = el.id || '';
    if (id) {
      if (IGNORED_MODAL_IDS.has(id)) return false;
      if (MODAL_ROOT_IDS.has(id)) return true;
    }
    const cls = typeof el.className === 'string' ? el.className : '';
    if (cls && (
      cls.includes('modal') ||
      cls.includes('backdrop') ||
      cls.includes('overlay') ||
      cls.includes('sheet') ||
      cls.includes('whatsapp-channel-route')
    )) {
      return true;
    }
    const role = el.getAttribute?.('role');
    if (role === 'dialog') return true;
    return el.getAttribute?.('aria-modal') === 'true';
  }

  clearClosedModalFlags(el, clearDisplayNone = false) {
    if (!el) return;
    if (el.hasAttribute('data-nex-modal-closed')) {
      el.removeAttribute('data-nex-modal-closed');
    }
    if (el.hidden) {
      el.hidden = false;
    }
    if (el.hasAttribute('hidden')) {
      el.removeAttribute('hidden');
    }
    if (el.inert) {
      el.inert = false;
    }
    if (el.hasAttribute('inert')) {
      el.removeAttribute('inert');
    }
    if (el.getAttribute('aria-hidden') !== 'false') {
      el.setAttribute('aria-hidden', 'false');
    }
    if (clearDisplayNone && (el.style.display || '').toLowerCase() === 'none') {
      if (this.isClassDrivenSheet(el)) {
        el.style.removeProperty('display');
      } else {
        el.style.display = 'flex';
      }
    }
  }

  isModalRoot(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el === document.body || el === document.documentElement) return false;
    if (NON_MODAL_TAGS.has(el.tagName)) return false;
    if (IGNORED_MODAL_IDS.has(el.id)) return false;
    if (
      el.id === 'nexEmbeddedRouteHost' ||
      el.id === 'chatListView' ||
      el.id === 'chatDetailView' ||
      el.classList.contains('app') ||
      el.classList.contains('chat-main') ||
      el.classList.contains('bottom-nav') ||
      el.classList.contains('top-header') ||
      el.classList.contains('nex-embedded-route-pane') ||
      el.classList.contains('nex-embedded-route-frame')
    ) {
      return false;
    }
    if (el.getAttribute('role') === 'tooltip') return false;

    for (const cls of IGNORED_MODAL_CLASSES) {
      if (el.classList.contains(cls)) return false;
    }

    if (!this.hasModalHint(el)) return false;
    const matchesKnown = el.matches(MODAL_ROOT_SELECTOR);
    if (!matchesKnown && el.getAttribute('aria-modal') !== 'true' && el.getAttribute('role') !== 'dialog') return false;

    // Exclude decorative/non-overlay sub-elements inside another modal
    const parentModal = el.parentElement?.closest(
      '.modal, .cyber-hub-modal, .nextgen-modal-overlay, .nex-ext-modal-backdrop, .channels-modal-overlay, ' +
      '.vc-modal-backdrop, .nex-bc-modal-backdrop, .nex-cr-modal-backdrop, .nex-poll-modal, .nex-mood-modal-backdrop, .nex-gv-picker-backdrop, .sticker-store-modal, .sticker-studio-modal'
    );
    if (parentModal && parentModal !== el && el.id !== 'statusMusicPickerModal') {
      return false;
    }
    return true;
  }

  isModalVisuallyOpen(el) {
    if (!el || !el.isConnected) return false;

    const classDriven = this.isClassDrivenSheet(el);
    const hasOpenClass = this.hasModalOpenClass(el);
    const inlineDisplay = (el.style.display || '').toLowerCase();

    if (classDriven && hasOpenClass) {
      return true;
    }
    if (inlineDisplay === 'none') return false;
    if (el.style.opacity === '0' && el.style.pointerEvents === 'none') return false;

    // Explicit open class or explicit inline non-'none' display wins over stale closed attributes
    // set by markModalClosed(), allowing legacy `modal.style.display = 'flex'` openers to open cleanly.
    if (hasOpenClass) {
      return true;
    }

    if (inlineDisplay && inlineDisplay !== 'none') {
      return true;
    }

    if (el.hidden || el.getAttribute('hidden') !== null) return false;
    if (el.getAttribute('aria-hidden') === 'true') return false;

    // Fast bailout: closed/hidden modals marked by coordinator skip expensive getComputedStyle()
    if (el.dataset?.nexModalClosed === 'true' || el.getAttribute('aria-hidden') === 'true' || el.inert || el.hidden) {
      return false;
    }

    if (typeof window.getComputedStyle === 'function') {
      try {
        const cs = window.getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden') return false;
        if (cs.opacity === '0' && cs.pointerEvents === 'none') return false;
        return cs.display !== 'none';
      } catch (_) { }
    }
    return false;
  }

  isModalAlreadyClosed(el) {
    if (!el) return true;
    const displayClosed = this.isClassDrivenSheet(el)
      ? !el.style.display
      : el.style.display === 'none';
    return (
      el.dataset?.nexModalClosed === 'true' &&
      el.getAttribute('aria-hidden') === 'true' &&
      !el.hidden &&
      !el.hasAttribute('hidden') &&
      el.inert === true &&
      !this.hasModalOpenClass(el) &&
      displayClosed
    );
  }

  runWithModalCoordination(fn) {
    if (this.isCoordinatingModals) return;
    this.isCoordinatingModals = true;
    try {
      fn();
    } finally {
      if (this._modalObserver) {
        try { this._modalObserver.takeRecords(); } catch (_) { }
      }
      this.isCoordinatingModals = false;
    }
  }

  markModalClosed(el) {
    if (!el || !el.isConnected) return;
    const activeEl = document.activeElement;
    if (activeEl && el.contains(activeEl)) {
      try { activeEl.blur(); } catch (_) { }
      const restore = this.previouslyFocusedByModal.get(el);
      if (restore && restore.isConnected && !el.contains(restore)) {
        try { restore.focus({ preventScroll: true }); } catch (_) { }
      }
    }

    if (this.openModalOrder.includes(el)) {
      this.openModalOrder = this.openModalOrder.filter((m) => m !== el);
    }

    if (this.isModalAlreadyClosed(el)) {
      return;
    }

    if (el.dataset?.nexModalClosed !== 'true') {
      el.setAttribute('data-nex-modal-closed', 'true');
    }
    if (el.getAttribute('aria-hidden') !== 'true') {
      el.setAttribute('aria-hidden', 'true');
    }
    // Clear any stray [hidden] attribute from older sessions; display:none + aria-hidden + inert cleanly hides closed modals
    // without causing UA `[hidden] { display: none !important }` to block imperative `el.style.display = 'flex'` opens.
    if (el.hidden) {
      el.hidden = false;
    }
    if (el.hasAttribute('hidden')) {
      el.removeAttribute('hidden');
    }
    if (
      !el ||
      !el.isConnected ||
      !this.isModalRoot(el)
    ) {
      return;
    }
    if (!el.inert) {
      el.inert = true;
    }
    if (!el.hasAttribute('inert')) {
      el.setAttribute('inert', '');
    }
    if (this.hasModalOpenClass(el)) {
      el.classList.remove('open', 'active', 'show', 'is-active');
    }
    if (this.isClassDrivenSheet(el)) {
      // Never trap class-driven sheets with inline `display: none` so later `.open`/`.active` opens cleanly
      if (el.style.display) {
        el.style.removeProperty('display');
      }
    } else if (el.style.display !== 'none') {
      el.style.display = 'none';
    }
  }

  markModalOpen(el) {
    if (!el || !el.isConnected) return;
    const prev = document.activeElement;
    if (prev && !el.contains(prev) && typeof prev.focus === 'function') {
      this.previouslyFocusedByModal.set(el, prev);
    }

    this.clearClosedModalFlags(el, true);
    this.openModalOrder = this.openModalOrder.filter((m) => m !== el);
    this.openModalOrder.push(el);
  }

  collectModalCandidates(root = document) {
    const out = new Set();
    if (!root || typeof root.querySelectorAll !== 'function') return out;
    const matched = root.querySelectorAll(MODAL_ROOT_SELECTOR);
    for (let i = 0; i < matched.length; i++) {
      out.add(matched[i]);
    }
    if (root === document && document.body) {
      const topChildren = document.body.children;
      for (let i = 0; i < topChildren.length; i++) {
        const child = topChildren[i];
        if (child && !out.has(child) && (child.getAttribute?.('aria-modal') === 'true' || child.getAttribute?.('role') === 'dialog' || child.matches?.(MODAL_ROOT_SELECTOR))) {
          out.add(child);
        }
      }
    }
    return out;
  }

  enforceSingleModalFor(activeModal) {
    if (!activeModal || this.isCoordinatingModals) return;
    this.runWithModalCoordination(() => {
      // Nested Status Music Picker pauses Create Status without wiping draft
      if (activeModal.id === 'statusMusicPickerModal') {
        const statusModal = document.getElementById('createStatusModal');
        if (statusModal && this.isModalVisuallyOpen(statusModal)) {
          this.suspendedStatusParent = true;
          this.markModalClosed(statusModal);
        }
      }

      this.collectModalCandidates(document).forEach((candidate) => {
        if (!this.isModalRoot(candidate) || candidate === activeModal) return;
        if (activeModal.contains(candidate) || candidate.contains(activeModal)) return;
        if (activeModal.id === 'nexMyStatusDetailsOverlay' && candidate.id === 'statusViewerModal') return;
        if (this.isModalVisuallyOpen(candidate)) {
          this.markModalClosed(candidate);
        }
      });

      this.markModalOpen(activeModal);
    });
  }

  sweepAllModals() {
    if (this.isCoordinatingModals) return;
    this.runWithModalCoordination(() => {
      const openModals = [];
      this.collectModalCandidates(document).forEach((el) => {
        if (!this.isModalRoot(el)) return;
        if (this.isModalVisuallyOpen(el)) {
          openModals.push(el);
        } else {
          this.markModalClosed(el);
        }
      });

      // Keep only top-most active modal open
      if (openModals.length > 1) {
        let winner = openModals[openModals.length - 1];
        if (winner.id === 'statusViewerModal') {
          const detailsOverlay = openModals.find((m) => m.id === 'nexMyStatusDetailsOverlay');
          if (detailsOverlay) winner = detailsOverlay;
        }
        openModals.forEach((m) => {
          if (m !== winner && !winner.contains(m) && !m.contains(winner)) {
            if (winner.id === 'nexMyStatusDetailsOverlay' && m.id === 'statusViewerModal') return;
            this.markModalClosed(m);
          }
        });
      }
    });
  }

  didMutationOpenModal(el, mutation) {
    const inlineDisp = (el.style.display || '').toLowerCase();
    const hasOpenClass = this.hasModalOpenClass(el);
    const wasMarkedClosed = el.dataset?.nexModalClosed === 'true' || !this.openModalOrder.includes(el);

    if (mutation.attributeName === 'style') {
      if (wasMarkedClosed && inlineDisp && inlineDisp !== 'none') return true;
    }
    if (mutation.attributeName === 'class') {
      if (hasOpenClass && (wasMarkedClosed || (this.isClassDrivenSheet(el) && inlineDisp === 'none'))) return true;
    }
    if (mutation.attributeName === 'hidden' && !el.hidden && el.getAttribute('hidden') === null && (inlineDisp !== 'none' || (this.isClassDrivenSheet(el) && hasOpenClass))) {
      return hasOpenClass || Boolean(inlineDisp);
    }
    if (mutation.attributeName === 'aria-hidden' && el.getAttribute('aria-hidden') === 'false' && (inlineDisp !== 'none' || (this.isClassDrivenSheet(el) && hasOpenClass))) {
      return hasOpenClass || Boolean(inlineDisp);
    }
    return false;
  }

  didMutationCloseModal(el, mutation) {
    const inlineDisp = (el.style.display || '').toLowerCase();
    const hasOpenClass = this.hasModalOpenClass(el);
    const hasOpenStyle = Boolean(inlineDisp && inlineDisp !== 'none');

    if (mutation.attributeName === 'style') {
      if (inlineDisp === 'none' && !(this.isClassDrivenSheet(el) && hasOpenClass)) return true;
      if (el.style.opacity === '0' && el.style.pointerEvents === 'none') return true;
    }
    if (mutation.attributeName === 'class') {
      if (!hasOpenClass && !hasOpenStyle && (this.openModalOrder.includes(el) || this.isClassDrivenSheet(el))) return true;
    }
    if (mutation.attributeName === 'hidden' && (el.hidden || el.getAttribute('hidden') !== null)) {
      return true;
    }
    if (mutation.attributeName === 'aria-hidden' && el.getAttribute('aria-hidden') === 'true') {
      return true;
    }
    return false;
  }

  installModalCoordinator() {
    const isLowEnd = () => Boolean(
      window.NexLowEndPerf?.isLowEndMode?.() ||
      document.documentElement?.classList.contains('nex-low-end')
    );
    const runSweepIfQuiet = () => {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const lastTap = (typeof window !== 'undefined' && window.__nexLastTapAt) ? window.__nexLastTapAt : 0;
      if (lastTap && (now - lastTap) < 900) {
        setTimeout(runSweepIfQuiet, 650);
        return;
      }
      this.sweepAllModals();
    };
    if (isLowEnd()) {
      if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(runSweepIfQuiet, { timeout: 1200 });
      } else {
        setTimeout(runSweepIfQuiet, 180);
      }
    } else if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(runSweepIfQuiet, { timeout: 1200 });
    } else {
      this.sweepAllModals();
    }

    const FAST_IGNORE_NODE_SELECTOR = '#messages-area, #chatMessagesContainer, #messages, #contactList, #groupsList, #archivedList, #globalDropStreamList, #announcementsFeed, #statusTray, #statusTrayScroll, #statusHorizontalFeed, #nexMoodRippleStrip, #statusRecentList, #statusViewedList, #statusUpdatesFeed, #nexMoodUpdatesStrip, #callHistoryFeed';
    const FAST_IGNORE_IDS = new Set([
      'messages-area', 'chatMessagesContainer', 'messages', 'contactList',
      'groupsList', 'archivedList', 'globalDropStreamList', 'announcementsFeed',
      'statusTray', 'statusTrayScroll', 'statusHorizontalFeed', 'nexMoodRippleStrip',
      'statusRecentList', 'statusViewedList', 'statusUpdatesFeed', 'nexMoodUpdatesStrip',
      'callHistoryFeed'
    ]);
    const ignoredContainerCache = new WeakSet();
    const isIgnoredTarget = (target) => {
      if (!target || target.nodeType !== 1) return false;
      if (ignoredContainerCache.has(target)) return true;
      if (target.id && FAST_IGNORE_IDS.has(target.id)) {
        ignoredContainerCache.add(target);
        return true;
      }
      const cls = typeof target.className === 'string' ? target.className : '';
      if (cls && (
        cls.includes('status-horizontal-feed') ||
        cls.includes('nex-mood-updates-strip') ||
        cls.includes('nex-mood-strip-card') ||
        cls.includes('chat-list-item') ||
        cls.includes('message-wrapper') ||
        cls.includes('message-bubble')
      )) {
        ignoredContainerCache.add(target);
        return true;
      }
      if (target.closest && target.closest(FAST_IGNORE_NODE_SELECTOR) && !this.isModalRoot(target)) {
        ignoredContainerCache.add(target);
        return true;
      }
      return false;
    };
    const pendingSubtreeNodes = new Set();
    const pendingAttrTargets = new Map();
    let flushRafId = 0;
    let subtreeDebounceTimer = 0;

    const handleModalCandidate = (modalEl) => {
      if (!modalEl || !modalEl.isConnected || this.isModalAlreadyClosed(modalEl) || !this.isModalRoot(modalEl)) return;
      if (this.isModalVisuallyOpen(modalEl)) {
        this.enforceSingleModalFor(modalEl);
      } else {
        this.runWithModalCoordination(() => this.markModalClosed(modalEl));
      }
    };

    const flushPendingModalMutations = () => {
      flushRafId = 0;
      if (subtreeDebounceTimer) {
        clearTimeout(subtreeDebounceTimer);
        subtreeDebounceTimer = 0;
      }
      if (this.isCoordinatingModals) {
        pendingSubtreeNodes.clear();
        pendingAttrTargets.clear();
        return;
      }

      if (pendingSubtreeNodes.size > 0) {
        const nodes = Array.from(pendingSubtreeNodes);
        pendingSubtreeNodes.clear();
        const lowEndActive = isLowEnd();
        for (let i = 0; i < nodes.length; i++) {
          const node = nodes[i];
          if (!node || !node.isConnected || node.nodeType !== 1) continue;
          if (this.isModalRoot(node)) {
            handleModalCandidate(node);
            continue;
          }
          if (!node.firstElementChild) continue;
          if (lowEndActive) {
            const kids = node.children;
            for (let j = 0; j < kids.length; j++) {
              if (this.isModalRoot(kids[j])) handleModalCandidate(kids[j]);
            }
            continue;
          }
          const nested = node.querySelectorAll(MODAL_ROOT_SELECTOR);
          for (let j = 0; j < nested.length; j++) {
            handleModalCandidate(nested[j]);
          }
        }
      }

      if (pendingAttrTargets.size > 0) {
        const entries = Array.from(pendingAttrTargets.entries());
        pendingAttrTargets.clear();
        for (let i = 0; i < entries.length; i++) {
          const [el, mutation] = entries[i];
          if (!el || !el.isConnected || !this.isModalRoot(el)) continue;
          const classDriven = this.isClassDrivenSheet(el);
          const hasOpenClass = this.hasModalOpenClass(el);
          const inlineDisp = (el.style.display || '').toLowerCase();
          const hasOpenStyle = Boolean(inlineDisp && inlineDisp !== 'none');
          if ((hasOpenClass || hasOpenStyle || this.didMutationOpenModal(el, mutation)) && !this.didMutationCloseModal(el, mutation)) {
            this.enforceSingleModalFor(el);
          } else if (this.didMutationCloseModal(el, mutation) || (!hasOpenClass && (inlineDisp === 'none' || classDriven))) {
            if (!this.isModalAlreadyClosed(el)) {
              this.runWithModalCoordination(() => this.markModalClosed(el));
            }
            if (el.id === 'statusMusicPickerModal' && this.suspendedStatusParent) {
              this.suspendedStatusParent = false;
              const statusModal = document.getElementById('createStatusModal');
              if (statusModal) this.enforceSingleModalFor(statusModal);
            }
          }
        }
      }
    };

    const scheduleFlush = (attrChanged = false) => {
      if (attrChanged) {
        if (flushRafId) return;
        flushRafId = requestAnimationFrame(flushPendingModalMutations);
        return;
      }
      if (flushRafId || subtreeDebounceTimer) return;
      const delayMs = isLowEnd() ? 180 : 60;
      subtreeDebounceTimer = setTimeout(() => {
        subtreeDebounceTimer = 0;
        if (!flushRafId) {
          flushRafId = requestAnimationFrame(flushPendingModalMutations);
        }
      }, delayMs);
    };

    const observer = new MutationObserver((mutations) => {
      if (this.isCoordinatingModals) return;
      let needsSubtreeFlush = false;
      let needsAttrFlush = false;

      for (let i = 0; i < mutations.length; i++) {
        const m = mutations[i];
        const target = m.target;

        if (m.type === 'childList') {
          const added = m.addedNodes;
          if (added.length > 0 && !(target && target.nodeType === 1 && (ignoredContainerCache.has(target) || (target.id && FAST_IGNORE_IDS.has(target.id))))) {
            let targetIgnored = null;
            for (let j = 0; j < added.length; j++) {
              const node = added[j];
              if (!node || node.nodeType !== 1) continue;
              if (NON_MODAL_TAGS.has(node.tagName)) continue;
              if ((node.id && FAST_IGNORE_IDS.has(node.id)) || ignoredContainerCache.has(node)) continue;
              if (targetIgnored === null) {
                targetIgnored = isIgnoredTarget(target);
              }
              if (targetIgnored) break;
              if (this.hasModalHint(node) && this.isModalRoot(node)) {
                handleModalCandidate(node);
              } else if (document.readyState !== 'loading' && node.firstElementChild) {
                const nCls = typeof node.className === 'string' ? node.className : '';
                if (nCls && (nCls.includes('chat-list-item') || nCls.includes('message-wrapper') || nCls.includes('nex-mood-strip-card') || nCls.includes('status-row-item'))) {
                  continue;
                }
                pendingSubtreeNodes.add(node);
                needsSubtreeFlush = true;
              }
            }
          }
          if (this.suspendedStatusParent) {
            const removed = m.removedNodes;
            for (let j = 0; j < removed.length; j++) {
              const node = removed[j];
              if (node && node.nodeType === 1 && node.id === 'statusMusicPickerModal') {
                this.suspendedStatusParent = false;
                const statusModal = document.getElementById('createStatusModal');
                if (statusModal) this.enforceSingleModalFor(statusModal);
                break;
              }
            }
          }
          continue;
        }

        if (m.type === 'attributes') {
          if (!target || target.nodeType !== 1 || NON_MODAL_TAGS.has(target.tagName)) continue;
          if (ignoredContainerCache.has(target) || (target.id && FAST_IGNORE_IDS.has(target.id))) continue;
          // Fast-path skip before running the 45-selector MODAL_ROOT_SELECTOR.matches()
          if (!this.hasModalHint(target)) continue;
          if (isIgnoredTarget(target)) continue;
          if (!this.isModalRoot(target)) continue;
          const el = target;
          // Immediately clear inert/hidden/aria-hidden (and stale display:none on class-driven sheets) on open
          const classDriven = this.isClassDrivenSheet(el);
          const hasOpenClass = this.hasModalOpenClass(el);
          const inlineDisp = (el.style.display || '').toLowerCase();
          const openNow = (classDriven && hasOpenClass) || hasOpenClass || Boolean(inlineDisp && inlineDisp !== 'none');
          const hasStaleClosedState =
            el.inert ||
            el.hasAttribute('inert') ||
            el.hidden ||
            el.hasAttribute('hidden') ||
            el.getAttribute('aria-hidden') === 'true' ||
            el.hasAttribute('data-nex-modal-closed') ||
            (classDriven && hasOpenClass && inlineDisp === 'none');
          if (openNow && hasStaleClosedState) {
            this.runWithModalCoordination(() => {
              this.clearClosedModalFlags(el, classDriven && hasOpenClass);
            });
          }
          pendingAttrTargets.set(el, m);
          needsAttrFlush = true;
        }
      }

      if (needsAttrFlush) {
        scheduleFlush(true);
      } else if (needsSubtreeFlush) {
        scheduleFlush(false);
      }
    });

    this._modalObserver = observer;
    this._modalObserverConfig = {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['style', 'class', 'hidden', 'aria-hidden']
    };
    observer.observe(document.body, this._modalObserverConfig);

    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      const studioOverlay = document.getElementById('globalDropPhotoStudio');
      const lightboxOverlay = document.getElementById('globalDropLightbox');
      if ((studioOverlay && studioOverlay.style.display && studioOverlay.style.display !== 'none') ||
          (lightboxOverlay && lightboxOverlay.style.display && lightboxOverlay.style.display !== 'none')) {
        return;
      }
      const chatMenu = document.getElementById('chatOptionsMenu');
      if (chatMenu && chatMenu.style.display && chatMenu.style.display !== 'none' && !chatMenu.hidden) {
        if (typeof window.closeChatOptionsMenu === 'function') window.closeChatOptionsMenu();
        return;
      }
      const topModal = [...this.openModalOrder].reverse().find((m) => this.isModalVisuallyOpen(m));
      const detailsOverlay = document.getElementById('nexMyStatusDetailsOverlay');
      if (
        detailsOverlay &&
        this.isModalVisuallyOpen(detailsOverlay) &&
        (!topModal || topModal.id === 'nexMyStatusDetailsOverlay' || topModal.id === 'statusViewerModal')
      ) {
        if (typeof window.closeMyStatusDetailsModal === 'function') {
          window.closeMyStatusDetailsModal();
        } else if (window.NexMyStatusDetails && typeof window.NexMyStatusDetails.close === 'function') {
          window.NexMyStatusDetails.close({ resumeViewer: true });
        } else {
          this.runWithModalCoordination(() => this.markModalClosed(detailsOverlay));
        }
        return;
      }
      if (!topModal) return;
      if (topModal.id === 'createStatusModal' && typeof window.closeCreateStatusModal === 'function') {
        window.closeCreateStatusModal();
      } else {
        this.runWithModalCoordination(() => this.markModalClosed(topModal));
      }
    });
  }

  patchCyberHubMismatch() {
    const attemptPatch = () => {
      const fn = window.toggleCyberHubModal;
      if (typeof fn !== 'function' || fn._nexPatched) return;
      const orig = fn;
      const wrapped = (...args) => {
        const res = orig.apply(window, args);
        const hub = document.getElementById('nexCyberHubModal') || document.getElementById('cyberHubModal');
        if (hub) {
          const forceState = typeof args[0] === 'boolean' ? args[0] : null;
          const isOpen = forceState !== null ? forceState : this.isModalVisuallyOpen(hub);
          if (isOpen) {
            this.enforceSingleModalFor(hub);
          } else {
            this.runWithModalCoordination(() => this.markModalClosed(hub));
          }
        }
        return res;
      };
      wrapped._nexPatched = true;
      wrapped._nexHandlesForceState = Boolean(orig._nexHandlesForceState);
      window.toggleCyberHubModal = wrapped;
    };

    attemptPatch();
    setTimeout(attemptPatch, 400);
  }

  // ---------------------------------------------------------------------------
  // 2. FIRST-TAP RELIABILITY (<8px MOVE ON NAV, CHAT ROWS & MENU ITEMS)
  // ---------------------------------------------------------------------------
  installFirstTapCoordinator() {
    const TARGET_SELECTOR = [
      '#nav-calls',
      '.bottom-nav .nav-item',
      '.chat-item',
      '.chat-list-item',
      '#mobileMenuBtn',
      '.mobile-menu-item',
      '#dailyStreakDropBtnHeader',
      '#cyberStreakBtn',
      '#cyberStreakBtnHeader',
      '#mobileStreakBtn',
      '.chat-menu-btn'
    ].join(', ');

    let activeTap = null;
    let sawBubbleClickOnTarget = null;
    let suppressedClickOnTarget = null;
    let syntheticInProgress = false;

    const getCoords = (e) => {
      if (e.changedTouches && e.changedTouches[0]) {
        return { x: e.changedTouches[0].clientX, y: e.changedTouches[0].clientY };
      }
      return { x: e.clientX || 0, y: e.clientY || 0 };
    };

    const isUnavailableTarget = (el) => Boolean(
      !el ||
      !el.isConnected ||
      el.disabled ||
      el.getAttribute?.('aria-disabled') === 'true' ||
      el.closest?.('[inert]')
    );

    const isHoldOrPeekSuppressed = (el) => {
      if (suppressedClickOnTarget === el) return true;
      const airGap = window.quantumAirGap || window.NexStealthPrivacy?.AirGap;
      if (!airGap) return false;
      if (airGap.isPeeking) return true;
      const withinWindow = Date.now() < (airGap._suppressNextClickUntil || 0);
      const matchesTarget = !airGap._suppressClickTarget ||
        airGap._suppressClickTarget === el ||
        Boolean(airGap._suppressClickTarget.contains?.(el));
      if (withinWindow && matchesTarget) return true;
      return Boolean(
        airGap._lastSuppressedClickTarget === el &&
        Date.now() - (airGap._lastSuppressedClickAt || 0) < 300
      );
    };

    const startTap = (e) => {
      if (e.defaultPrevented || (e.button && e.button !== 0)) return;
      const el = e.target?.closest?.(TARGET_SELECTOR);
      if (isUnavailableTarget(el)) return;
      const pt = getCoords(e);
      activeTap = { el, x: pt.x, y: pt.y, startedAt: Date.now() };
      sawBubbleClickOnTarget = null;
      suppressedClickOnTarget = null;
    };

    const cancelTap = () => {
      activeTap = null;
    };

    const finishTap = (e) => {
      if (!activeTap) return;
      const tap = activeTap;
      activeTap = null;
      if (e.defaultPrevented) return;
      const pt = getCoords(e);
      const dist = Math.hypot(pt.x - tap.x, pt.y - tap.y);
      const elapsed = Date.now() - tap.startedAt;
      if (dist >= 8 || elapsed > 650 || isUnavailableTarget(tap.el) || isHoldOrPeekSuppressed(tap.el)) return;

      // Lift AirGap / swipe suppression flags if a genuine tap landed
      window._nexLastCleanTapAt = Date.now();

      setTimeout(() => {
        if (isUnavailableTarget(tap.el)) return;
        if (sawBubbleClickOnTarget === tap.el || isHoldOrPeekSuppressed(tap.el)) return;
        if (syntheticInProgress) return;
        syntheticInProgress = true;
        try {
          tap.el.dispatchEvent(new MouseEvent('click', {
            bubbles: true,
            cancelable: true,
            view: window
          }));
        } finally {
          syntheticInProgress = false;
        }
      }, 95);
    };

    window.addEventListener('pointerdown', startTap, { capture: true, passive: true });
    window.addEventListener('touchstart', startTap, { capture: true, passive: true });
    window.addEventListener('pointerup', finishTap, { capture: true, passive: true });
    window.addEventListener('touchend', finishTap, { capture: true, passive: true });
    window.addEventListener('pointercancel', cancelTap, { capture: true, passive: true });
    window.addEventListener('touchcancel', cancelTap, { capture: true, passive: true });
    window.addEventListener('scroll', cancelTap, { capture: true, passive: true });

    // Capture phase ensures genuine clicks that call e.stopPropagation() (like #mobileMenuBtn)
    // still cancel the 95ms fallback tap instead of double-toggling the button closed.
    document.addEventListener('click', (e) => {
      const matched = e.target?.closest?.(TARGET_SELECTOR);
      if (!matched) return;
      if (e.defaultPrevented) {
        suppressedClickOnTarget = matched;
      } else {
        sawBubbleClickOnTarget = matched;
      }
    }, true);
    document.addEventListener('click', (e) => {
      if (!e.defaultPrevented) return;
      const matched = e.target?.closest?.(TARGET_SELECTOR);
      if (matched) {
        suppressedClickOnTarget = matched;
      }
    }, false);
  }

  // ---------------------------------------------------------------------------
  // 3. ALERTS / DISPATCHES 4s TIMEOUT & RETRY SYNC
  // ---------------------------------------------------------------------------
  installDispatchesWatchdog() {
    const DISPATCH_CARD_SELECTOR = '.announcement-item, .dynamic-announcement, .announcement-card, .dispatch-card, [data-announcement-id]';

    const isContainerVisible = (el) => {
      if (!el || el.isConnected === false) return false;
      let cur = el;
      while (cur && cur.nodeType === 1) {
        if (cur.hidden || cur.getAttribute?.('hidden') !== null || cur.classList?.contains('hidden')) return false;
        const inlineDisplay = (cur.style?.display || '').toLowerCase().trim();
        if (inlineDisplay === 'none') return false;
        if (typeof window.getComputedStyle === 'function') {
          try {
            const cs = window.getComputedStyle(cur);
            if (!cs || cs.display === 'none' || cs.visibility === 'hidden') return false;
          } catch (_) {
            return false;
          }
        }
        cur = cur.parentElement;
      }
      return true;
    };

    const clearDispatchTimer = () => {
      if (this.dispatchTimeoutId) {
        clearTimeout(this.dispatchTimeoutId);
        this.dispatchTimeoutId = null;
      }
    };

    const restoreBeaconForLoadedCards = (container) => {
      const beaconLabel = container?.querySelector('.announcements-live-beacon .beacon-label');
      if (!beaconLabel) return;
      const current = (beaconLabel.textContent || '').trim();
      if (current !== 'LIVE SYNC' && current !== 'LOCAL SYNC') {
        beaconLabel.textContent = 'LIVE SYNC';
      }
    };

    const handleLoadedCards = (container, feed, emptyState) => {
      clearDispatchTimer();
      restoreBeaconForLoadedCards(container);
      if (emptyState && emptyState.parentElement === feed) {
        emptyState.remove();
      }
      container.querySelectorAll('.nex-dispatch-timeout-card').forEach((el) => el.remove());
    };

    const isWaitingOnNetwork = (feed, emptyState) => {
      const statusText = ((emptyState ? emptyState.textContent : '') || (feed ? feed.textContent : '') || '').trim();
      return /Connecting to NEX Protocol Network/i.test(statusText);
    };

    const renderConnectingState = (container, feed, emptyState) => {
      const beaconLabel = container?.querySelector('.announcements-live-beacon .beacon-label');
      if (beaconLabel && (beaconLabel.textContent || '').trim() !== 'SYNCING') {
        beaconLabel.textContent = 'SYNCING';
      }
      const connectingMarkup = `
        <div style="padding:24px 16px;text-align:center;color:#94a3b8;">
          <i class="fa-solid fa-spinner fa-spin" style="font-size:20px;color:#00f2ff;margin-bottom:8px;"></i>
          <div>Connecting to NEX Protocol Network...</div>
        </div>
      `;
      if (emptyState && emptyState.isConnected !== false) {
        emptyState.innerHTML = connectingMarkup;
      } else if (feed) {
        feed.innerHTML = `<div class="announcements-empty-state" id="announcementsEmptyState">${connectingMarkup}</div>`;
      }
    };

    const triggerFallbackIfEmpty = () => {
      const liveFeed = document.getElementById('announcementsFeed');
      if (!liveFeed || liveFeed.querySelector(DISPATCH_CARD_SELECTOR)) return;
      if (typeof window.loadAnnouncementsFallback === 'function') {
        try { window.loadAnnouncementsFallback(liveFeed); } catch (_) { }
      }
      if (!liveFeed.querySelector(DISPATCH_CARD_SELECTOR) && window.NexTranslator && typeof window.NexTranslator.renderSeedDispatches === 'function') {
        try { window.NexTranslator.renderSeedDispatches(liveFeed); } catch (_) { }
      }
    };

    let isCheckingDispatches = false;
    let obs = null;

    const checkDispatchesState = () => {
      if (isCheckingDispatches) return;
      isCheckingDispatches = true;
      try {
        const container = document.getElementById('announcementsContainer');
        if (!container) {
          clearDispatchTimer();
          return;
        }
        const feed = document.getElementById('announcementsFeed');
        const emptyState = document.getElementById('announcementsEmptyState');
        const cardCount = feed ? feed.querySelectorAll(DISPATCH_CARD_SELECTOR).length : 0;

        if (cardCount > 0) {
          handleLoadedCards(container, feed, emptyState);
          return;
        }

        // Do not start or fire the 4s offline/retry countdown while Dispatches is hidden
        if (!isContainerVisible(container)) {
          clearDispatchTimer();
          return;
        }

        if (!isWaitingOnNetwork(feed, emptyState)) {
          clearDispatchTimer();
          return;
        }

        const beaconLabel = container.querySelector('.announcements-live-beacon .beacon-label');
        if (beaconLabel && (beaconLabel.textContent || '').trim() === 'OFFLINE') {
          beaconLabel.textContent = 'LIVE SYNC';
        }

        if (this.dispatchTimeoutId) return;

        this.dispatchTimeoutId = setTimeout(() => {
          this.dispatchTimeoutId = null;
          const liveContainer = document.getElementById('announcementsContainer');
          const liveFeed = document.getElementById('announcementsFeed');
          const liveEmpty = document.getElementById('announcementsEmptyState');
          if (!liveContainer || !isContainerVisible(liveContainer)) return;

          const liveCardCount = liveFeed ? liveFeed.querySelectorAll(DISPATCH_CARD_SELECTOR).length : 0;
          if (liveCardCount > 0) {
            handleLoadedCards(liveContainer, liveFeed, liveEmpty);
            return;
          }

          if (!isWaitingOnNetwork(liveFeed, liveEmpty)) return;

          const liveBeacon = liveContainer.querySelector('.announcements-live-beacon .beacon-label');
          if (liveBeacon && (liveBeacon.textContent || '').trim() !== 'OFFLINE') {
            liveBeacon.textContent = 'OFFLINE';
          }

          const timeoutMarkup = `
            <div class="nex-dispatch-timeout-card" role="status" aria-live="polite">
              <i class="fa-solid fa-satellite-dish" style="font-size:24px;color:#fbbf24;"></i>
              <div style="font-size:15px;font-weight:800;color:#ffffff;">Protocol sync paused or offline</div>
              <div style="font-size:12.5px;color:#94a3b8;max-width:300px;line-height:1.45;">
                Dispatches could not connect within 4 seconds. Check your connection and try syncing again.
              </div>
              <button type="button" id="retryAnnouncementsSyncBtn" class="nex-dispatch-retry-btn">
                <i class="fa-solid fa-rotate-right"></i> Retry Sync
              </button>
            </div>
          `;

          if (liveEmpty && liveEmpty.isConnected !== false) {
            liveEmpty.innerHTML = timeoutMarkup;
          } else if (liveFeed) {
            liveFeed.innerHTML = `<div class="announcements-empty-state" id="announcementsEmptyState">${timeoutMarkup}</div>`;
          }
        }, 4000);
      } finally {
        if (obs) {
          try { obs.takeRecords(); } catch (_) { }
        }
        isCheckingDispatches = false;
      }
    };

    const triggerRetryLoad = () => {
      const container = document.getElementById('announcementsContainer');
      const feed = document.getElementById('announcementsFeed');
      const emptyState = document.getElementById('announcementsEmptyState');
      if (!container) return;

      clearDispatchTimer();
      renderConnectingState(container, feed, emptyState);

      if (typeof window.loadAnnouncements === 'function') {
        try {
          const maybePromise = window.loadAnnouncements(true);
          if (maybePromise && typeof maybePromise.catch === 'function') {
            maybePromise.catch(() => triggerFallbackIfEmpty());
          }
        } catch (_) {
          triggerFallbackIfEmpty();
        }
      } else if (typeof window.loadAnnouncementsFallback === 'function') {
        try { window.loadAnnouncementsFallback(feed); } catch (_) { triggerFallbackIfEmpty(); }
      } else {
        document.getElementById('refreshAnnouncementsBtn')?.click();
        setTimeout(() => {
          const liveFeed = document.getElementById('announcementsFeed');
          if (liveFeed && !liveFeed.querySelector(DISPATCH_CARD_SELECTOR) && typeof window.loadAnnouncements !== 'function') {
            triggerFallbackIfEmpty();
          }
        }, 50);
      }

      checkDispatchesState();
    };

    let checkDispatchesTimer = 0;
    let checkDispatchesRaf = 0;
    let observingContainerOnly = false;

    const bindDispatchesObservers = () => {
      if (!obs) return;
      const containerEl = document.getElementById('announcementsContainer');
      if (containerEl && !observingContainerOnly) {
        observingContainerOnly = true;
        try { obs.disconnect(); } catch (_) {}
        obs.observe(containerEl, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['style', 'class', 'hidden']
        });
        if (document.body) {
          obs.observe(document.body, {
            attributes: true,
            attributeFilter: ['data-active-section', 'class', 'style']
          });
        }
        const appShell = document.querySelector('.app');
        if (appShell && appShell !== document.body && appShell !== containerEl) {
          obs.observe(appShell, {
            attributes: true,
            attributeFilter: ['data-active-section', 'class', 'style']
          });
        }
      } else if (!containerEl && document.body && !observingContainerOnly) {
        obs.observe(document.body, {
          childList: true
        });
      }
    };

    const scheduleDispatchesCheck = () => {
      if (!observingContainerOnly && document.getElementById('announcementsContainer')) {
        bindDispatchesObservers();
      }
      if (checkDispatchesTimer || checkDispatchesRaf) return;
      checkDispatchesTimer = setTimeout(() => {
        checkDispatchesTimer = 0;
        if (checkDispatchesRaf) return;
        checkDispatchesRaf = requestAnimationFrame(() => {
          checkDispatchesRaf = 0;
          checkDispatchesState();
        });
      }, 60);
    };

    this._checkDispatchesState = checkDispatchesState;
    checkDispatchesState();

    obs = new MutationObserver(scheduleDispatchesCheck);
    bindDispatchesObservers();

    if (!this._dispatchesClickDelegated) {
      this._dispatchesClickDelegated = true;
      document.addEventListener('click', (e) => {
        if (e.target?.closest?.('#retryAnnouncementsSyncBtn')) {
          e.preventDefault();
          triggerRetryLoad();
          return;
        }
        if (e.target?.closest?.('#refreshAnnouncementsBtn')) {
          const container = document.getElementById('announcementsContainer');
          const feed = document.getElementById('announcementsFeed');
          const emptyState = document.getElementById('announcementsEmptyState');
          const cardCount = feed ? feed.querySelectorAll(DISPATCH_CARD_SELECTOR).length : 0;
          if (container && cardCount === 0 && (container.querySelector('.nex-dispatch-timeout-card') || /Protocol sync paused/i.test(emptyState?.textContent || ''))) {
            clearDispatchTimer();
            renderConnectingState(container, feed, emptyState);
          }
          setTimeout(checkDispatchesState, 50);
        }
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 4. THREE-DOT #chatOptionsMenu GROUPING, FILTER & BACKDROP
  // ---------------------------------------------------------------------------
  closeChatOptionsBackdrop() {
    const backdrop = this.chatOptionsBackdrop || document.getElementById('chatOptionsBackdrop');
    if (backdrop) {
      backdrop.classList.remove('open');
    }
  }

  installChatOptionsEnhancer() {
    const menu = document.getElementById('chatOptionsMenu');
    if (!menu) return;

    this.organizeChatOptionsMenu(menu);
    this.ensureChatOptionsBackdrop(menu);

    const isChatDetailVisible = () => {
      const detailView = document.getElementById('chatDetailView');
      if (!detailView) return true;
      if (!detailView.isConnected || detailView.hidden || detailView.hasAttribute('hidden') || detailView.classList.contains('hidden')) {
        return false;
      }
      if ((detailView.style.display || '').toLowerCase() === 'none') return false;
      if (typeof window.getComputedStyle === 'function') {
        try {
          const cs = window.getComputedStyle(detailView);
          if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return false;
        } catch (_) { }
      }
      return true;
    };

    let isSyncingMenu = false;
    let menuObs = null;
    const syncMenuState = () => {
      if (isSyncingMenu) return;
      isSyncingMenu = true;
      try {
        const detailVisible = isChatDetailVisible();
        const menuDisplay = (menu.style.display || '').toLowerCase();
        const isOpen =
          menu.isConnected &&
          detailVisible &&
          Boolean(menuDisplay && menuDisplay !== 'none' && !menu.hidden && !menu.classList.contains('hidden'));
        if (isOpen) {
          if (menu.hidden) menu.hidden = false;
          if (menu.hasAttribute('hidden')) menu.removeAttribute('hidden');
          if (menu.inert) menu.inert = false;
          if (menu.hasAttribute('inert')) menu.removeAttribute('inert');
          if (menu.getAttribute('aria-hidden') !== 'false') menu.setAttribute('aria-hidden', 'false');
          if (this.chatOptionsBackdrop) this.chatOptionsBackdrop.classList.add('open');
        } else {
          if (document.activeElement && menu.contains(document.activeElement)) {
            try { document.activeElement.blur(); } catch (_) { }
          }
          if (menu.isConnected && !detailVisible && menuDisplay && menuDisplay !== 'none') {
            menu.style.display = 'none';
          }
          if (menu.getAttribute('aria-hidden') !== 'true') menu.setAttribute('aria-hidden', 'true');
          if (!menu.inert) menu.inert = true;
          if (!menu.hasAttribute('inert')) menu.setAttribute('inert', '');
          this.closeChatOptionsBackdrop();
          const filterInput = document.getElementById('chatOptionsFilterInput');
          if (filterInput && filterInput.value) {
            filterInput.value = '';
            this.filterChatOptions(menu, '');
          }
        }
      } finally {
        if (menuObs) {
          try { menuObs.takeRecords(); } catch (_) { }
        }
        isSyncingMenu = false;
      }
    };

    const forceCloseOptions = () => {
      if (menu.isConnected && menu.style.display !== 'none') {
        menu.style.display = 'none';
      }
      syncMenuState();
    };

    syncMenuState();

    menuObs = new MutationObserver(syncMenuState);
    menuObs.observe(menu, { attributes: true, attributeFilter: ['style', 'class', 'hidden'] });

    const detailView = document.getElementById('chatDetailView');
    if (detailView) {
      const detailObs = new MutationObserver(syncMenuState);
      detailObs.observe(detailView, { attributes: true, attributeFilter: ['style', 'class', 'hidden', 'aria-hidden'] });
    }

    const parentContainer = menu.parentElement || document.body;
    if (parentContainer) {
      const disconnectObs = new MutationObserver(() => {
        if (!menu.isConnected) {
          this.closeChatOptionsBackdrop();
        }
      });
      disconnectObs.observe(parentContainer, { childList: true });
    }

    const wrapNavClose = () => {
      if (typeof window.handleNavigation === 'function' && !window.handleNavigation._nexChatOptWrapped) {
        const origNav = window.handleNavigation;
        const wrappedNav = (...args) => {
          forceCloseOptions();
          return origNav.apply(window, args);
        };
        wrappedNav._nexChatOptWrapped = true;
        window.handleNavigation = wrappedNav;
      }
    };
    wrapNavClose();
    setTimeout(wrapNavClose, 400);
    window.addEventListener('popstate', forceCloseOptions);
    window.addEventListener('hashchange', forceCloseOptions);

    if (typeof window.closeChatOptionsMenu === 'function' && !window.closeChatOptionsMenu._nexAuditWrapped) {
      const origClose = window.closeChatOptionsMenu;
      const wrappedClose = (...args) => {
        const res = origClose.apply(window, args);
        syncMenuState();
        return res;
      };
      wrappedClose._nexAuditWrapped = true;
      window.closeChatOptionsMenu = wrappedClose;
    }

    if (typeof window.toggleChatOptionsMenu === 'function' && !window.toggleChatOptionsMenu._nexAuditWrapped) {
      const origToggle = window.toggleChatOptionsMenu;
      const wrappedToggle = (...args) => {
        const res = origToggle.apply(window, args);
        requestAnimationFrame(syncMenuState);
        return res;
      };
      wrappedToggle._nexAuditWrapped = true;
      window.toggleChatOptionsMenu = wrappedToggle;
    }
  }

  organizeChatOptionsMenu(menu) {
    if (menu.dataset.nexGrouped === '1') return;
    menu.dataset.nexGrouped = '1';

    const existingItems = Array.from(menu.querySelectorAll('.option-item'));
    if (!existingItems.length) return;

    // Remove legacy plain dividers so grouped headers keep layout clean
    menu.querySelectorAll('.dropdown-divider').forEach((d) => d.remove());

    const searchWrap = document.createElement('div');
    searchWrap.className = 'nex-chat-options-search-wrap';
    searchWrap.innerHTML = `
      <i class="fa-solid fa-magnifying-glass" style="color:#64748b;font-size:12px;"></i>
      <input type="search" id="chatOptionsFilterInput" placeholder="Filter chat options..." aria-label="Filter chat options">
    `;

    const headerEl = menu.querySelector('.dropdown-header');
    if (headerEl) {
      headerEl.insertAdjacentElement('afterend', searchWrap);
    } else {
      menu.insertBefore(searchWrap, menu.firstChild);
    }

    const groupEls = {};
    for (const grp of CHAT_OPTION_GROUPS) {
      const wrapper = document.createElement('div');
      wrapper.className = 'nex-chat-options-group';
      wrapper.dataset.groupKey = grp.key;

      const title = document.createElement('div');
      title.className = 'nex-chat-options-group-header';
      title.textContent = grp.label;
      wrapper.appendChild(title);

      menu.appendChild(wrapper);
      groupEls[grp.key] = wrapper;
    }

    // Move existing DOM buttons preserving every listener attached by chat.js
    for (const btn of existingItems) {
      const targetGroup = CHAT_OPTION_GROUPS.find((g) => g.ids.has(btn.id)) || CHAT_OPTION_GROUPS[1];
      groupEls[targetGroup.key].appendChild(btn);
    }

    const filterInput = searchWrap.querySelector('#chatOptionsFilterInput');
    filterInput?.addEventListener('click', (e) => e.stopPropagation());
    filterInput?.addEventListener('input', (e) => {
      this.filterChatOptions(menu, e.target.value);
    });
  }

  filterChatOptions(menu, query) {
    const needle = String(query || '').trim().toLowerCase();
    menu.querySelectorAll('.nex-chat-options-group').forEach((grp) => {
      let visibleCount = 0;
      grp.querySelectorAll('.option-item').forEach((item) => {
        const text = (item.textContent || '').toLowerCase();
        const matches = !needle || text.includes(needle);
        item.classList.toggle('nex-menu-filter-hidden', !matches);
        if (matches && !item.hidden && !item.classList.contains('hidden') && item.style.display !== 'none') {
          visibleCount += 1;
        }
      });
      grp.classList.toggle('nex-menu-filter-hidden', Boolean(needle) && visibleCount === 0);
    });
  }

  ensureChatOptionsBackdrop(menu) {
    let backdrop = document.getElementById('chatOptionsBackdrop');
    if (!backdrop) {
      backdrop = document.createElement('div');
      backdrop.id = 'chatOptionsBackdrop';
      backdrop.className = 'nex-chat-options-backdrop';
      backdrop.setAttribute('aria-hidden', 'true');
      (menu.parentElement || document.body).insertBefore(backdrop, menu);
    }
    this.chatOptionsBackdrop = backdrop;

    if (!backdrop.dataset.nexBound) {
      backdrop.dataset.nexBound = '1';
      backdrop.addEventListener('click', () => {
        this.closeChatOptionsBackdrop();
        if (typeof window.closeChatOptionsMenu === 'function') {
          window.closeChatOptionsMenu();
        } else if (menu) {
          menu.style.display = 'none';
        }
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 5. STATUS STUDIO INLINE UNSAVED CONFIRMATION + GHOST/AEGIS SYNC
  // ---------------------------------------------------------------------------
  hasStatusUnsavedDraft() {
    const modal = document.getElementById('createStatusModal');
    if (!modal || !this.isModalVisuallyOpen(modal)) return false;

    const textInputs = [
      'statusTextStoryInput',
      'statusMediaCaptionInput',
      'statusAudioCaptionInput',
      'statusCodeStoryInput'
    ];
    for (const id of textInputs) {
      const el = document.getElementById(id);
      if (el && (el.value || '').trim().length > 0) return true;
    }

    const fileInput = document.getElementById('statusMediaModalFileInput');
    if (fileInput && fileInput.files && fileInput.files.length > 0) return true;
    return false;
  }

  clearStatusDraftFields() {
    ['statusTextStoryInput', 'statusMediaCaptionInput', 'statusAudioCaptionInput', 'statusCodeStoryInput'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        el.value = '';
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    const fileInput = document.getElementById('statusMediaModalFileInput');
    if (fileInput) {
      try { fileInput.value = ''; } catch (_) { }
    }
  }

  ensureStatusUnsavedBar() {
    const modal = document.getElementById('createStatusModal');
    if (!modal) return null;
    let bar = document.getElementById('statusUnsavedConfirmBar');
    if (bar) return bar;

    bar = document.createElement('div');
    bar.id = 'statusUnsavedConfirmBar';
    bar.className = 'nex-status-unsaved-bar';
    bar.setAttribute('role', 'alert');
    bar.innerHTML = `
      <span><i class="fa-solid fa-triangle-exclamation" style="color:#f87171;margin-right:6px;"></i>Discard unsaved status draft?</span>
      <div class="nex-status-unsaved-actions">
        <button type="button" id="statusConfirmKeepBtn" class="nex-status-keep-btn">Keep Editing</button>
        <button type="button" id="statusConfirmDiscardBtn" class="nex-status-discard-btn">Discard</button>
      </div>
    `;

    const footer = modal.querySelector('.status-studio-footer');
    const card = modal.querySelector('.status-studio-card');
    if (footer && footer.parentElement) {
      footer.parentElement.insertBefore(bar, footer);
    } else if (card) {
      card.appendChild(bar);
    } else {
      modal.appendChild(bar);
    }

    bar.querySelector('#statusConfirmKeepBtn')?.addEventListener('click', () => {
      bar.classList.remove('visible');
    });

    bar.querySelector('#statusConfirmDiscardBtn')?.addEventListener('click', () => {
      bar.classList.remove('visible');
      this.clearStatusDraftFields();
      if (typeof window._origCloseCreateStatusModal === 'function') {
        window._origCloseCreateStatusModal(true);
      } else {
        this.runWithModalCoordination(() => this.markModalClosed(modal));
      }
    });

    return bar;
  }

  installStatusUnsavedGuard() {
    const showConfirmOrClose = () => {
      const publishBtn = document.getElementById('publishStatusBtn');
      const isPublishing = Boolean(publishBtn && publishBtn.disabled);
      if (isPublishing || !this.hasStatusUnsavedDraft()) {
        return false;
      }
      const bar = this.ensureStatusUnsavedBar();
      if (bar) {
        bar.classList.add('visible');
        bar.querySelector('#statusConfirmDiscardBtn')?.focus?.({ preventScroll: true });
      }
      return true;
    };

    const wrapClose = () => {
      if (typeof window.closeCreateStatusModal !== 'function' || window.closeCreateStatusModal._nexGuardWrapped) return;
      const origClose = window.closeCreateStatusModal;
      window._origCloseCreateStatusModal = origClose;

      const guardedClose = (force = false, ...rest) => {
        if (force !== true && showConfirmOrClose()) return;
        document.getElementById('statusUnsavedConfirmBar')?.classList.remove('visible');
        return origClose.call(window, force, ...rest);
      };

      guardedClose._nexGuardWrapped = true;
      window.closeCreateStatusModal = guardedClose;
    };

    wrapClose();
    setTimeout(wrapClose, 350);

    // Intercept direct close/cancel clicks even if bound directly to pre-wrap closure
    document.addEventListener('click', (e) => {
      const closeBtn = e.target.closest('#closeCreateStatusModalBtn, #createStatusModal .status-cancel-btn');
      if (closeBtn && showConfirmOrClose()) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      if (e.target.closest('#createStatusBtn, #statusTabAddBtn')) {
        requestAnimationFrame(() => {
          window.NexTransmitterTrimmer?.enhanceStatusStudioTabs?.();
        });
      }
    }, true);
  }

  installGhostToggleSync() {
    const syncStealthButtons = (active, emitToast = false) => {
      const enabled = Boolean(active);
      ['stealthGhostToggleBtn', 'stealthGhostBtnMobile'].forEach((id) => {
        const btn = document.getElementById(id);
        if (!btn) return;
        btn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
        btn.classList.toggle('active', enabled);
        btn.classList.toggle('ghost-active', enabled);
        let pill = btn.querySelector('.nex-ghost-state-pill');
        if (!pill) {
          pill = document.createElement('span');
          pill.className = 'nex-ghost-state-pill';
          pill.setAttribute('aria-hidden', 'true');
          btn.appendChild(pill);
        }
        pill.setAttribute('data-state', enabled ? 'on' : 'off');
        pill.textContent = enabled ? 'ON' : '';
      });

      const toggleInput = document.getElementById('ghostModeToggle');
      if (toggleInput && toggleInput.checked !== enabled) {
        toggleInput.checked = enabled;
      }

      if (emitToast && this.lastGhostState !== enabled) {
        const msg = enabled ? 'Ghost Mode ON' : 'Ghost Mode OFF';
        if (typeof window.showNotif === 'function') {
          window.showNotif(msg, enabled ? 'success' : 'info', 2400);
        }
      }
      this.lastGhostState = enabled;
    };

    let initial = false;
    try {
      initial = localStorage.getItem('nexchat_stealth_ghost_mode') === 'true' ||
        localStorage.getItem('nex_stealth_mode') === 'true' ||
        document.getElementById('ghostModeToggle')?.checked === true;
    } catch (_) {
      initial = document.getElementById('ghostModeToggle')?.checked === true;
    }
    this.lastGhostState = initial;
    syncStealthButtons(initial, false);

    window.addEventListener('nex:stealth:state_change', (e) => {
      syncStealthButtons(Boolean(e?.detail?.active), true);
    });

    document.addEventListener('change', (e) => {
      if (e.target && e.target.id === 'ghostModeToggle') {
        syncStealthButtons(Boolean(e.target.checked), true);
      }
    });
  }
}

const runtimeInstance = new NexMobileAuditRuntimeController();
if (typeof window !== 'undefined') {
  window.NexMobileAuditRuntime = runtimeInstance;
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => runtimeInstance.init());
  } else {
    runtimeInstance.init();
  }
}

export default runtimeInstance;

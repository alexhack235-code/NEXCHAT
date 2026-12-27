/**
 * =============================================================================
 * NEXCHAT GLOBAL DROP ENGINE (src/js/global-drop-engine.js)
 * High-Performance Obsidian Cyber-Green Microblogging & Public Broadcast Matrix
 * =============================================================================
 */

import { auth, db } from '../../firebase-config.js';
import {
  collection,
  doc,
  addDoc,
  getDocs,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  serverTimestamp,
  increment,
  arrayUnion,
  arrayRemove,
  runTransaction
} from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-firestore.js';
import { uploadAnyMedia } from './media-upload.js';
import { buildNexPublicLink } from './nex-public-links.js';
import { globalDropAlgo } from './global-drop-algo.js';
import {
  validateVideoDuration,
  formatDurationSeconds,
  isVideoCandidate,
  resolveNormalizedVideoFile,
  isGenericOrEmptyMime,
  VIDEO_EXTENSIONS_RE
} from './video-pipeline.js';
import {
  GlobalDropPhotoStudio,
  GlobalDropLightbox,
  createDefaultStudioState,
  extractDropMediaEntries,
  isVideoMediaUrl,
  normalizePlayableVideoUrl,
  withVideoPosterHint,
  stopTouchSwipePropagation,
  getOfflineCyberGifCatalog,
  createOfflineGifFile,
  measureImageDimensions
} from './global-drop-studio.js';
import {
  GlobalDropVirtualList,
  GlobalDropFeedVideoController,
  buildFeedSkeletonHtml
} from './global-drop-virtual.js';
import { GlobalDropThreadManager } from './global-drop-threads.js';

function compressImageToDataUrl(file, maxDimension = 1200, quality = 0.72) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type || !file.type.startsWith('image/')) {
      return reject(new Error('File is not an image'));
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        let width = img.width;
        let height = img.height;
        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        canvas.width = 0;
        canvas.height = 0;
        resolve(dataUrl);
      };
      img.onerror = () => resolve(e.target.result);
      img.src = e.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

class GlobalDropEngine {
  constructor() {
    this.currentMode = 'radar'; // 'radar' | 'following' | 'local' | 'nodes'
    this.currentTopic = 'all';  // 'all' | 'tech' | 'cybersec' | etc.
    this.currentMediaFilter = 'all'; // 'all' | 'photos' | 'videos' | 'polls' | 'audio'
    this.unsubscribeFeed = null;
    this.selectedMediaItems = [];
    this.selectedMediaFiles = [];
    this.recordedVoiceBlob = null;
    this.codeSnippet = null;
    this.activePoll = null;
    this.isMediaSpoiler = false;
    this._revealedSpoilers = new Set();
    this.selectedTtl = 'permanent';
    this.currentReplyDrop = null;
    this.unsubscribeReplies = null;
    this.mediaRecorder = null;
    this.audioChunks = [];
    this.isRecordingVoice = false;
    this.cachedDrops = [];
    this.userLocation = null;
    this.activeDropLocation = null;
    this.selectedGeoFilter = null;
    this.currentProfileUid = null;
    this.currentProfileTab = 'drops';
    this.cachedProfileDrops = [];
    this.cachedProfileReposts = [];
    this._profileRepostsLoadedForUid = null;
    this._streamObserverMap = new Map();
    this._renderedLimit = 20;
    this._lastFilterSignature = '';
    this._historyRecordedIds = new Set();
    this._offlineGifCatalog = null;
    this._gifDrawerBound = false;
    this._pollBuilderBound = false;
    this._codeReaderZoom = 1.0;
    this._codeReaderWrapped = false;
    this._activeCodeReaderText = '';
    this._activeCodeReaderLang = 'code';
    this._codeReaderPushedHistory = false;
    this._codeBoxDelegatedBound = false;
    this._codeReaderListenersBound = false;
    this.photoStudio = new GlobalDropPhotoStudio({
      notify: (msg, type, duration) => {
        if (typeof window.showNotif === 'function') {
          window.showNotif(msg, type, duration);
        }
      }
    });
    this.mediaLightbox = new GlobalDropLightbox();
    this.virtualList = new GlobalDropVirtualList({
      buildCard: (drop) => this._buildFeedDropCard(drop, this.getUID()),
      patchCard: (card, drop) => this._patchFeedDropCard(card, drop, this.getUID()),
      onWindowRendered: (visibleDrops) => {
        const container = document.getElementById('globalDropStreamList');
        if (container) {
          this.feedVideoController?.refresh(container);
          globalDropAlgo.observeRenderedCards(container, visibleDrops);
        }
      }
    });
    this.feedVideoController = new GlobalDropFeedVideoController();
    this.threadManager = new GlobalDropThreadManager(this, {
      getDb: () => db,
      getAuth: () => auth,
      getUploadAnyMedia: () => uploadAnyMedia,
      getBuildNexPublicLink: () => buildNexPublicLink
    });
  }


  // ---------------------------------------------------------------------------
  // VAULT & TIMELINE PERSISTENCE (BOOKMARKS, HISTORY, RESHARES)
  // ---------------------------------------------------------------------------
  getBookmarkedDropIds() {
    try {
      const stored = localStorage.getItem('nex_bookmarked_drop_ids');
      return stored ? JSON.parse(stored) : [];
    } catch (_) {
      return [];
    }
  }

  isDropBookmarked(dropId) {
    if (!dropId) return false;
    const ids = this.getBookmarkedDropIds();
    return ids.includes(dropId);
  }

  toggleDropBookmark(dropId) {
    if (!dropId) return false;
    const ids = this.getBookmarkedDropIds();
    const idx = ids.indexOf(dropId);
    let isNow = false;
    if (idx >= 0) {
      ids.splice(idx, 1);
      isNow = false;
    } else {
      ids.unshift(dropId);
      isNow = true;
    }
    try {
      localStorage.setItem('nex_bookmarked_drop_ids', JSON.stringify(ids.slice(0, 500)));
    } catch (_) {}
    return isNow;
  }

  recordDropHistory(dropId) {
    if (!dropId) return;
    try {
      const stored = localStorage.getItem('nex_drop_history_ids');
      const ids = stored ? JSON.parse(stored) : [];
      const idx = ids.indexOf(dropId);
      if (idx >= 0) ids.splice(idx, 1);
      ids.unshift(dropId);
      localStorage.setItem('nex_drop_history_ids', JSON.stringify(ids.slice(0, 300)));
    } catch (_) {}
  }

  getHistoryDropIds() {
    try {
      const stored = localStorage.getItem('nex_drop_history_ids');
      return stored ? JSON.parse(stored) : [];
    } catch (_) {
      return [];
    }
  }

  getResharedDropIds() {
    try {
      const stored = localStorage.getItem('nex_reshared_drop_ids');
      return stored ? JSON.parse(stored) : [];
    } catch (_) {
      return [];
    }
  }

  toggleDropReshared(dropId) {
    if (!dropId) return false;
    try {
      const ids = this.getResharedDropIds();
      const idx = ids.indexOf(dropId);
      let isEchoed = false;
      if (idx >= 0) {
        ids.splice(idx, 1);
      } else {
        ids.unshift(dropId);
        isEchoed = true;
      }
      localStorage.setItem('nex_reshared_drop_ids', JSON.stringify(ids.slice(0, 300)));
      return isEchoed;
    } catch (_) {
      return false;
    }
  }

  // ---------------------------------------------------------------------------
  // INITIALIZATION & EVENT BINDINGS
  // ---------------------------------------------------------------------------
  init() {
    if (this._isInitialized) return;
    this._isInitialized = true;
    if (typeof window !== 'undefined' && (window.__NEX_DEBUG === true || window.localStorage?.getItem('nex_debug_logs') === '1')) {
      console.log('[GLOBAL DROP] Initializing Global Drop Microblogging Engine with Geo-Locator...');
    }
    this.searchQuery = '';
    this._directoryUsersCache = null;
    this._directoryUsersFetchedAt = 0;
    this.bindHeaderTabs();
    this.bindFeedFilterBar();
    this.bindSearchEngine();
    this.bindTopicChips();
    this.bindComposer();
    this.bindGifPicker();
    this.bindPollBuilder();
    this.bindSpoilerToggle();
    this.photoStudio.bind();
    this.mediaLightbox.bind();
    this.bindMentionTagging();
    this.bindRepliesDrawer();
    this.bindMobileFab();
    this.bindAccountDrawer();
    this.bindGlobalEvents();
    this.loadSideWidgets();
    this.initGeoLocator();
    this.initUserProfile();
    this.initHeaderAutoHide();
    this.syncTheme();
  }

  initHeaderAutoHide() {
    const container = document.getElementById('globalDropContainer');
    const mainEl = document.getElementById('globalDropMain');
    const timelineCol = document.querySelector('#globalDropContainer .x-timeline-col');
    const getTimelineHeader = () => document.querySelector('#globalDropContainer .x-timeline-header, .x-timeline-header');
    const getTopHeader = () => document.querySelector('.top-header');

    let lastScrollTop = 0;
    let anchorScrollTop = 0;
    let isHidden = false;
    let rafId = null;

    const setHeaderHidden = (hidden) => {
      const next = Boolean(hidden);
      const timelineHeader = getTimelineHeader();
      const topHeader = getTopHeader();
      if (isHidden === next) {
        if (!next) {
          timelineHeader?.classList.remove('is-header-hidden');
          topHeader?.classList.remove('header-hidden');
          document.body.classList.remove('drop-feed-scrolled-down');
        }
        return;
      }
      isHidden = next;
      timelineHeader?.classList.toggle('is-header-hidden', isHidden);
      topHeader?.classList.toggle('header-hidden', isHidden);
      document.body.classList.toggle('drop-feed-scrolled-down', isHidden);
    };

    this._resetHeaderAutoHide = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      lastScrollTop = 0;
      anchorScrollTop = 0;
      setHeaderHidden(false);
    };

    const getActiveScrollTop = () => Math.max(
      0,
      container?.scrollTop || 0,
      mainEl?.scrollTop || 0,
      timelineCol?.scrollTop || 0,
      window.scrollY || document.documentElement.scrollTop || 0
    );

    const evaluateScroll = () => {
      rafId = null;
      const app = document.querySelector('.app');
      const activeSection = app?.dataset?.activeSection || document.body?.dataset?.activeSection;
      if (activeSection !== 'global-drop') {
        lastScrollTop = 0;
        anchorScrollTop = 0;
        setHeaderHidden(false);
        return;
      }

      const scrollTop = getActiveScrollTop();
      if (scrollTop <= 24) {
        setHeaderHidden(false);
        anchorScrollTop = scrollTop;
        lastScrollTop = scrollTop;
        return;
      }

      if (scrollTop > lastScrollTop) {
        if (!isHidden && scrollTop < anchorScrollTop) {
          anchorScrollTop = scrollTop;
        }
        if (!isHidden && scrollTop > 48 && (scrollTop - anchorScrollTop) > 10) {
          setHeaderHidden(true);
          anchorScrollTop = scrollTop;
        } else if (isHidden && scrollTop > anchorScrollTop) {
          anchorScrollTop = scrollTop;
        }
      } else if (scrollTop < lastScrollTop) {
        if (isHidden && (anchorScrollTop - scrollTop) > 10) {
          setHeaderHidden(false);
          anchorScrollTop = scrollTop;
        } else if (!isHidden && scrollTop < anchorScrollTop) {
          anchorScrollTop = scrollTop;
        }
      }
      lastScrollTop = scrollTop;
    };

    const scheduleEval = () => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(evaluateScroll);
    };

    [container, mainEl, timelineCol].forEach((target) => {
      if (!target || target.dataset.headerAutoHideBound === 'true') return;
      target.dataset.headerAutoHideBound = 'true';
      target.addEventListener('scroll', scheduleEval, { passive: true });
    });

    if (!this._headerAutoHideWindowBound) {
      this._headerAutoHideWindowBound = true;
      window.addEventListener('scroll', scheduleEval, { passive: true });
    }
  }

  getUID() {
    return auth?.currentUser?.uid || window.myUID || localStorage.getItem('myUID') || localStorage.getItem('auth_uid') || '';
  }

  async ensureAuthenticatedUid(forceRefresh = false) {
    try {
      if (auth && !auth.currentUser && typeof auth.authStateReady === 'function') {
        await Promise.race([
          auth.authStateReady().catch(() => {}),
          new Promise((resolve) => setTimeout(resolve, 2500))
        ]);
      }
      if (forceRefresh && auth?.currentUser && typeof auth.currentUser.getIdToken === 'function') {
        await auth.currentUser.getIdToken(true).catch(() => {});
      }
    } catch (_) {}
    return auth?.currentUser?.uid || this.getUID();
  }

  getUsername() {
    return localStorage.getItem('nex_display_name') || auth?.currentUser?.displayName || window.myUsername || localStorage.getItem('myUsername') || 'Transmitter';
  }

  getHandle() {
    const stored = localStorage.getItem('nex_username');
    if (stored) return stored.replace(/^@/, '');
    return (this.getUsername() || 'user').toLowerCase().replace(/\s+/g, '_');
  }

  _sanitizeProfileMediaUrl(url, fallback = '') {
    if (typeof url !== 'string') return fallback;
    const trimmed = url.trim();
    if (!trimmed) return fallback;
    const state = this._editProfileState;
    if (trimmed.startsWith('blob:') && trimmed !== state?.avatarObjectUrl && trimmed !== state?.bannerObjectUrl) {
      return fallback;
    }
    return trimmed;
  }

  getAvatar() {
    const candidates = [
      localStorage.getItem('nex_global_drop_avatar'),
      localStorage.getItem('nex_profile_pic'),
      auth?.currentUser?.photoURL,
      window.myProfilePic,
      localStorage.getItem('myProfilePic'),
    ];
    for (const candidate of candidates) {
      const safeUrl = this._sanitizeProfileMediaUrl(candidate, '');
      if (safeUrl && safeUrl.length <= 280000) return safeUrl;
    }
    return 'logo.jpg';
  }

  _sanitizeLocationForFirestore(loc) {
    if (!loc) return null;
    if (typeof loc === 'string') {
      const s = loc.trim().slice(0, 200);
      return s || null;
    }
    if (typeof loc !== 'object') return null;
    const out = {};
    if (loc.city != null) out.city = String(loc.city).slice(0, 120);
    if (loc.country != null) out.country = String(loc.country).slice(0, 120);
    if (loc.countryCode != null) out.countryCode = String(loc.countryCode).slice(0, 16);
    if (loc.label != null) out.label = String(loc.label).slice(0, 200);
    if (loc.lat != null && Number.isFinite(Number(loc.lat))) {
      const lat = Number(loc.lat);
      if (lat >= -90 && lat <= 90) out.lat = lat;
    }
    if (loc.lng != null && Number.isFinite(Number(loc.lng))) {
      const lng = Number(loc.lng);
      if (lng >= -180 && lng <= 180) out.lng = lng;
    }
    if (loc.timestamp != null && Number.isFinite(Number(loc.timestamp))) {
      out.timestamp = Math.round(Number(loc.timestamp));
    }
    return Object.keys(out).length ? out : null;
  }

  // ---------------------------------------------------------------------------
  // 1. HEADER & MODE SWITCHING
  // ---------------------------------------------------------------------------
  // 1. HEADER & MODE SWITCHING
  // ---------------------------------------------------------------------------
  bindHeaderTabs() {
    const tabs = document.querySelectorAll('.x-tab-btn, .global-drop-mode-pill');
    tabs.forEach(tab => {
      tab.addEventListener('click', () => {
        const mode = tab.getAttribute('data-mode') || 'radar';
        this.switchFeedMode(mode);
      });
    });

    // Refresh feed button
    document.getElementById('globalDropRefreshBtn')?.addEventListener('click', () => {
      const icon = document.querySelector('#globalDropRefreshBtn i');
      if (icon) icon.classList.add('fa-spin');
      this.subscribeFeed();
      setTimeout(() => {
        if (icon) icon.classList.remove('fa-spin');
      }, 700);
    });
  }

  switchFeedMode(mode = 'radar') {
    const nextMode = mode || 'radar';
    this.currentMode = nextMode;
    document.querySelectorAll('.x-tab-btn, .global-drop-mode-pill').forEach(t => {
      const tMode = t.getAttribute('data-mode') || 'radar';
      t.classList.toggle('active', tMode === nextMode);
    });
    if (typeof this._resetHeaderAutoHide === 'function') {
      this._resetHeaderAutoHide();
    }
    if (nextMode === 'following' && !Array.isArray(window.myFollowing) && db) {
      const myUid = this.getUID();
      if (myUid && myUid !== 'guest' && !this._followingHydrating) {
        this._followingHydrating = true;
        getDoc(doc(db, 'users', myUid)).then((snap) => {
          if (snap.exists()) {
            const uData = snap.data() || {};
            window.myFollowing = Array.isArray(uData.following) ? uData.following : [];
            if (Array.isArray(uData.followers)) window.myFollowers = uData.followers;
          } else {
            window.myFollowing = [];
          }
          if (this.currentMode === 'following') {
            this.filterAndRenderCachedDrops();
          }
        }).catch(() => {}).finally(() => {
          this._followingHydrating = false;
        });
      }
    }
    if (nextMode === 'local' && !this.userLocation) {
      this.detectUserLocation(false).then(() => {
        this.filterAndRenderCachedDrops();
      });
    } else {
      this.filterAndRenderCachedDrops();
    }
  }

  bindTopicChips() {
    const chips = document.querySelectorAll('.x-topic-chip, .global-drop-topic-chip');
    chips.forEach(chip => {
      if (chip.dataset.topicChipBound === 'true') return;
      chip.dataset.topicChipBound = 'true';
      chip.addEventListener('click', () => {
        const topic = chip.getAttribute('data-topic') || 'all';
        this.switchTopic(topic);
      });
    });

    const filterTopicSelect = document.getElementById('globalDropFilterTopicSelect');
    if (filterTopicSelect && filterTopicSelect.dataset.topicFilterBound !== 'true') {
      filterTopicSelect.dataset.topicFilterBound = 'true';
      filterTopicSelect.addEventListener('change', (e) => {
        this.switchTopic(e.target.value || 'all');
      });
    }

    const composerTopicSelect = document.getElementById('globalDropTopicSelect');
    if (composerTopicSelect && composerTopicSelect.closest('#globalDropFilterBar') && composerTopicSelect.dataset.topicFilterBound !== 'true') {
      composerTopicSelect.dataset.topicFilterBound = 'true';
      composerTopicSelect.addEventListener('change', (e) => {
        this.switchTopic(e.target.value || 'all');
      });
    }
  }

  switchTopic(topic = 'all') {
    const nextTopic = String(topic || 'all').replace(/^#/, '').toLowerCase() || 'all';
    this.currentTopic = nextTopic;
    document.querySelectorAll('.x-topic-chip, .global-drop-topic-chip').forEach(c => {
      const cTopic = String(c.getAttribute('data-topic') || 'all').replace(/^#/, '').toLowerCase();
      c.classList.toggle('active', cTopic === nextTopic);
    });
    const filterTopicSelect = document.getElementById('globalDropFilterTopicSelect');
    if (filterTopicSelect && filterTopicSelect.value !== nextTopic) {
      const hasOption = Array.from(filterTopicSelect.options || []).some(opt => opt.value === nextTopic);
      if (hasOption) filterTopicSelect.value = nextTopic;
    }
    this.filterAndRenderCachedDrops();
  }

  bindFeedFilterBar() {
    const bar = document.getElementById('globalDropFilterBar');
    const toggleBtn = document.getElementById('globalDropFilterToggleBtn');

    if (toggleBtn && bar && toggleBtn.dataset.filterToggleBound !== 'true') {
      toggleBtn.dataset.filterToggleBound = 'true';
      toggleBtn.setAttribute('aria-expanded', bar.classList.contains('is-open') ? 'true' : 'false');
      toggleBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const isOpen = bar.classList.toggle('is-open');
        toggleBtn.classList.toggle('active', isOpen);
        toggleBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      });
    }

    if (!bar || bar.dataset.filterBarBound === 'true') return;
    bar.dataset.filterBarBound = 'true';
    stopTouchSwipePropagation(bar);

    const chips = bar.querySelectorAll('.x-feed-filter-chip');
    chips.forEach((chip) => {
      chip.addEventListener('click', (e) => {
        e.stopPropagation();
        const filterVal = chip.getAttribute('data-media-filter') || 'all';
        this.currentMediaFilter = filterVal;
        chips.forEach((c) => {
          const isAct = c === chip;
          c.classList.toggle('active', isAct);
          c.setAttribute('aria-selected', isAct ? 'true' : 'false');
        });
        this.filterAndRenderCachedDrops();
      });
    });

    const filterTopicSelect = document.getElementById('globalDropFilterTopicSelect');
    if (filterTopicSelect && filterTopicSelect.dataset.topicFilterBound !== 'true') {
      filterTopicSelect.dataset.topicFilterBound = 'true';
      filterTopicSelect.addEventListener('change', (e) => {
        this.switchTopic(e.target.value || 'all');
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 2. DISPATCH COMPOSER (NEW DROP)
  // ---------------------------------------------------------------------------
  _syncSelectedMediaFiles() {
    this.selectedMediaFiles = this.selectedMediaItems.map(item => item.file);
  }

  _reconcileExternalSelectedMediaFiles() {
    if (!Array.isArray(this.selectedMediaFiles)) {
      this.selectedMediaFiles = [];
    }
    const existingByFile = new Map(this.selectedMediaItems.map(item => [item.file, item]));
    const nextItems = [];
    for (const f of this.selectedMediaFiles.slice(0, 4)) {
      if (!f) continue;
      if (existingByFile.has(f)) {
        nextItems.push(existingByFile.get(f));
      } else {
        const isVideo = this._isVideoFile(f);
        const isGif = this._isGifFile(f);
        nextItems.push({
          id: `media_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          file: f,
          originalFile: f,
          previewUrl: URL.createObjectURL(f),
          isVideo,
          isGif,
          editState: createDefaultStudioState(),
          altText: '',
          isEdited: false
        });
      }
    }
    for (const oldItem of this.selectedMediaItems) {
      if (!nextItems.includes(oldItem) && oldItem.previewUrl) {
        try { URL.revokeObjectURL(oldItem.previewUrl); } catch (_) {}
      }
    }
    this.selectedMediaItems = nextItems;
    this._syncSelectedMediaFiles();
  }

  _hasValidComposerPoll() {
    const drawer = document.getElementById('globalDropPollDrawer');
    if (!drawer || drawer.style.display === 'none') return false;
    const opts = Array.from(drawer.querySelectorAll('.x-poll-option-input'))
      .map(inp => (inp.value || '').trim())
      .filter(Boolean);
    return opts.length >= 2;
  }

  _hasSubmittableComposerContent() {
    const textarea = document.getElementById('globalDropTextarea');
    const codeTextarea = document.getElementById('globalDropCodeTextarea');
    const hasText = Boolean(textarea?.value.trim());
    const hasCode = Boolean(this.codeSnippet || codeTextarea?.value.trim());
    return hasText || this.selectedMediaItems.length > 0 || hasCode || Boolean(this.recordedVoiceBlob) || this._hasValidComposerPoll();
  }

  _updateTransmitButtonState() {
    const canSubmit = this._hasSubmittableComposerContent();
    const transmitBtn = document.getElementById('globalDropTransmitBtn');
    const topPostBtn = document.getElementById('globalDropModalTopPostBtn');
    if (transmitBtn && !this.isTransmitting) {
      transmitBtn.disabled = !canSubmit;
    }
    if (topPostBtn && !this.isTransmitting) {
      topPostBtn.disabled = !canSubmit;
    }
  }

  bindComposer() {
    if (this._composerBound) return;
    this._composerBound = true;

    const textarea = document.getElementById('globalDropTextarea');
    const charRingProgress = document.getElementById('globalDropCharProgress');
    const transmitBtn = document.getElementById('globalDropTransmitBtn');
    const mediaInput = document.getElementById('globalDropMediaFileInput');
    const addMediaBtn = document.getElementById('globalDropAddMediaBtn');
    const addCodeBtn = document.getElementById('globalDropAddCodeBtn');
    const addVoiceBtn = document.getElementById('globalDropAddVoiceBtn');
    const codeDrawer = document.getElementById('globalDropCodeDrawer');
    const codeTextarea = document.getElementById('globalDropCodeTextarea');
    const voiceDrawer = document.getElementById('globalDropVoiceDrawer');
    const ttlSelect = document.getElementById('globalDropTtlSelect');

    // Update avatar on composer
    const userAvatar = document.getElementById('globalDropComposerAvatar');
    if (userAvatar) userAvatar.src = this.getAvatar();

    // Auto-grow textarea & character limit ring
    textarea?.addEventListener('input', () => {
      textarea.style.height = 'auto';
      textarea.style.height = Math.min(textarea.scrollHeight, 240) + 'px';

      const length = textarea.value.length;
      const max = 500;
      const radius = 10;
      const circumference = 2 * Math.PI * radius; // ~62.83
      const offset = circumference - (Math.min(length, max) / max) * circumference;

      if (charRingProgress) {
        charRingProgress.style.strokeDashoffset = offset;
        if (length > max) {
          charRingProgress.style.stroke = '#ef4444';
        } else if (length > max - 50) {
          charRingProgress.style.stroke = '#f59e0b';
        } else {
          charRingProgress.style.stroke = 'var(--drop-accent)';
        }
      }

      this._updateTransmitButtonState();
    });

    codeTextarea?.addEventListener('input', () => {
      this._updateTransmitButtonState();
    });

    // Media attachment triggers
    addMediaBtn?.addEventListener('click', () => mediaInput?.click());
    mediaInput?.addEventListener('change', (e) => this.handleMediaSelection(e));

    // Code snippet drawer toggle
    addCodeBtn?.addEventListener('click', () => {
      if (!codeDrawer) return;
      const isOpen = codeDrawer.style.display === 'flex';
      codeDrawer.style.display = isOpen ? 'none' : 'flex';
      addCodeBtn.classList.toggle('active', !isOpen);
      if (!isOpen) {
        document.getElementById('globalDropCodeTextarea')?.focus();
      }
      this._updateTransmitButtonState();
    });

    // Voice recording drawer toggle
    addVoiceBtn?.addEventListener('click', () => {
      if (!voiceDrawer) return;
      const isOpen = voiceDrawer.style.display === 'flex';
      voiceDrawer.style.display = isOpen ? 'none' : 'flex';
      addVoiceBtn.classList.toggle('active', !isOpen);
    });

    // Voice record button in composer
    const recBtn = document.getElementById('globalDropVoiceRecordBtn');
    recBtn?.addEventListener('click', () => this.toggleVoiceRecording());

    // TTL selector
    ttlSelect?.addEventListener('change', (e) => {
      this.selectedTtl = e.target.value || 'permanent';
    });

    // Transmit drop button
    transmitBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.transmitDrop();
    });
  }

  _isGifFile(file) {
    if (!file) return false;
    return Boolean(
      (file.type && file.type.toLowerCase() === 'image/gif') ||
      /\.gif$/i.test(file.name || '')
    );
  }

  attachMediaFiles(rawFiles) {
    const files = Array.from(rawFiles || []).filter(Boolean);
    if (!files.length) return false;

    this._reconcileExternalSelectedMediaFiles();
    const total = this.selectedMediaItems.length + files.length;
    if (total > 4) {
      if (window.showNotif) window.showNotif('Maximum 4 media attachments per Drop', 'warning');
      return false;
    }

    let added = 0;
    const videoOrSniffItems = [];
    files.forEach((f) => {
      const isVideo = this._isVideoFile(f);
      const isGif = !isVideo && this._isGifFile(f);
      const mightBeHeaderlessVideo = !isVideo && !isGif && isGenericOrEmptyMime(f.type) &&
        !/\.(jpe?g|png|gif|webp|avif|svg|bmp|heic|heif|ico|mp3|wav|m4a|aac|flac|opus)$/i.test(f.name || '');

      if (isVideo || mightBeHeaderlessVideo) {
        // Videos (and generic-MIME candidates pending 512B header sniff) are validated by duration, never byte size
      } else if (f.size > 25 * 1024 * 1024) {
        if (window.showNotif) window.showNotif(`File ${f.name} exceeds 25MB limit`, 'error');
        return;
      }
      const item = {
        id: `media_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        file: f,
        originalFile: f,
        previewUrl: URL.createObjectURL(f),
        isVideo,
        isGif,
        editState: createDefaultStudioState(),
        altText: '',
        isEdited: false
      };
      this.selectedMediaItems.push(item);
      if (isVideo || mightBeHeaderlessVideo) {
        videoOrSniffItems.push({ item, wasVideo: isVideo });
      }
      added++;
    });

    if (added > 0) {
      this._syncSelectedMediaFiles();
      this.renderComposerMediaPreviews();
      this._updateTransmitButtonState();
    }
    if (videoOrSniffItems.length > 0) {
      videoOrSniffItems.forEach(({ item, wasVideo }) => {
        const removeInvalidItem = (message) => {
          const idx = this.selectedMediaItems.findIndex((x) => x.id === item.id);
          if (idx !== -1) {
            this.selectedMediaItems.splice(idx, 1);
            try { if (item.previewUrl) URL.revokeObjectURL(item.previewUrl); } catch (_) {}
            this._syncSelectedMediaFiles();
            this.renderComposerMediaPreviews();
            this._updateTransmitButtonState();
          }
          if (message && window.showNotif) window.showNotif(message, 'error', 4500);
        };

        Promise.resolve(resolveNormalizedVideoFile(item.file))
          .then((resolved) => {
            const isConfirmedVideo = Boolean(wasVideo || resolved?.isVideo);
            if (!isConfirmedVideo) {
              if (item.file && item.file.size > 25 * 1024 * 1024) {
                removeInvalidItem(`File ${item.file.name || 'attachment'} exceeds 25MB limit`);
              }
              return null;
            }
            if (resolved?.file && resolved.file !== item.file) {
              item.file = resolved.file;
              item.originalFile = resolved.file;
              try { if (item.previewUrl) URL.revokeObjectURL(item.previewUrl); } catch (_) {}
              item.previewUrl = URL.createObjectURL(resolved.file);
            }
            if (!item.isVideo) {
              item.isVideo = true;
              item.isGif = false;
              this._syncSelectedMediaFiles();
              this.renderComposerMediaPreviews();
            } else if (resolved?.file) {
              this._syncSelectedMediaFiles();
            }
            return validateVideoDuration(item.file, { maxSeconds: 180, label: 'Drop video' });
          })
          .then((check) => {
            if (check && !check.ok) {
              removeInvalidItem(check.reason);
            }
          })
          .catch(() => {});
      });
    }
    return added > 0;
  }

  handleMediaSelection(e) {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    this.attachMediaFiles(files);
    e.target.value = '';
  }

  openMediaStudio(index, initialTab = 'crop') {
    const item = this.selectedMediaItems[index];
    if (!item || item.isVideo) return;
    this.photoStudio.open(item, ({ file, editState, altText, isEdited }) => {
      if (item.previewUrl) {
        try { URL.revokeObjectURL(item.previewUrl); } catch (_) {}
      }
      item.file = file;
      item.previewUrl = URL.createObjectURL(file);
      item.editState = editState;
      item.altText = altText || '';
      item.isEdited = Boolean(isEdited);
      item.isGif = false;
      this._syncSelectedMediaFiles();
      this.renderComposerMediaPreviews();
      this._updateTransmitButtonState();
    }).then(() => {
      if (initialTab && initialTab !== 'crop' && this.photoStudio.isOpen) {
        this.photoStudio.setActiveTab(initialTab);
      }
    });
  }

  renderComposerMediaPreviews() {
    const container = document.getElementById('globalDropMediaPreviews');
    if (!container) return;

    this._reconcileExternalSelectedMediaFiles();
    container.innerHTML = '';

    if (!this.selectedMediaItems.length) {
      container.classList.remove('is-spoiler-armed');
      container.style.display = 'none';
      return;
    }

    container.style.display = 'block';
    container.classList.toggle('is-spoiler-armed', Boolean(this.isMediaSpoiler));

    if (this.isMediaSpoiler) {
      const spoilerPill = document.createElement('div');
      spoilerPill.className = 'x-composer-spoiler-pill';
      spoilerPill.innerHTML = '<i class="fa-solid fa-eye-slash"></i> <span>Spoiler Blur Armed</span>';
      container.appendChild(spoilerPill);
    }

    const count = Math.min(this.selectedMediaItems.length, 4);
    const grid = document.createElement('div');
    grid.className = 'x-composer-media-grid';
    grid.setAttribute('data-count', String(count));

    this.selectedMediaItems.forEach((mediaItem, index) => {
      const item = document.createElement('div');
      item.className = `x-preview-item global-drop-media-preview-item${mediaItem.isVideo ? ' is-video-preview' : ''}`;
      item.dataset.mediaIndex = String(index);

      if (mediaItem.isVideo) {
        const vid = document.createElement('video');
        vid.src = mediaItem.previewUrl;
        vid.controls = true;
        vid.muted = true;
        vid.playsInline = true;
        vid.setAttribute('playsinline', '');
        vid.setAttribute('webkit-playsinline', '');
        vid.preload = 'metadata';
        vid.loop = true;
        stopTouchSwipePropagation(vid);
        item.appendChild(vid);
      } else {
        const img = document.createElement('img');
        img.src = mediaItem.previewUrl;
        img.alt = mediaItem.altText || 'Attached Media Preview';
        img.title = 'Click to edit in Picture Studio';
        img.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.openMediaStudio(index, 'crop');
        });
        item.appendChild(img);

        const actionsBar = document.createElement('div');
        actionsBar.className = 'x-composer-media-item-actions';

        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'x-composer-media-edit-btn';
        editBtn.setAttribute('data-media-index', String(index));
        editBtn.title = 'Customize in Picture Studio';
        editBtn.setAttribute('aria-label', 'Edit photo in Studio');
        editBtn.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles"></i> <span>Edit</span>';
        editBtn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.openMediaStudio(index, 'crop');
        });
        actionsBar.appendChild(editBtn);

        if (mediaItem.isEdited) {
          const editedBadge = document.createElement('span');
          editedBadge.className = 'x-composer-media-edited-badge';
          editedBadge.innerHTML = '<i class="fa-solid fa-check"></i> Edited';
          actionsBar.appendChild(editedBadge);
        } else if (mediaItem.isGif) {
          const gifBadge = document.createElement('span');
          gifBadge.className = 'x-composer-media-edited-badge';
          gifBadge.textContent = 'GIF';
          actionsBar.appendChild(gifBadge);
        }

        item.appendChild(actionsBar);

        if (mediaItem.altText) {
          const altBadge = document.createElement('button');
          altBadge.type = 'button';
          altBadge.className = 'x-composer-media-alt-badge';
          altBadge.textContent = 'ALT';
          altBadge.title = mediaItem.altText;
          altBadge.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.openMediaStudio(index, 'alt');
          });
          item.appendChild(altBadge);
        }
      }

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'x-composer-media-remove-btn global-drop-media-remove-btn';
      removeBtn.innerHTML = '<i class="fa-solid fa-xmark"></i>';
      removeBtn.title = 'Remove';
      removeBtn.setAttribute('aria-label', 'Remove media');
      removeBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const [removed] = this.selectedMediaItems.splice(index, 1);
        if (removed?.previewUrl) {
          try { URL.revokeObjectURL(removed.previewUrl); } catch (_) {}
        }
        this._syncSelectedMediaFiles();
        this.renderComposerMediaPreviews();
        this._updateTransmitButtonState();
      });

      item.appendChild(removeBtn);
      grid.appendChild(item);
    });

    container.appendChild(grid);
  }

  bindGifPicker() {
    if (this._gifDrawerBound) return;
    this._gifDrawerBound = true;

    const addBtn = document.getElementById('globalDropAddGifBtn');
    const drawer = document.getElementById('globalDropGifDrawer');
    const closeBtn = document.getElementById('globalDropCloseGifBtn');
    const searchInput = document.getElementById('globalDropGifSearch');
    const grid = document.getElementById('globalDropGifGrid');
    const uploadBtn = document.getElementById('globalDropGifUploadBtn');
    const fileInput = document.getElementById('globalDropGifFileInput');

    if (!drawer || !addBtn || !grid) return;
    stopTouchSwipePropagation(drawer);

    const renderCatalog = (queryText = '') => {
      if (!this._offlineGifCatalog) {
        this._offlineGifCatalog = getOfflineCyberGifCatalog();
      }
      const q = String(queryText || '').trim().toLowerCase();
      const items = this._offlineGifCatalog.filter((entry) => {
        if (!q) return true;
        return entry.label.toLowerCase().includes(q) || entry.keywords.toLowerCase().includes(q);
      });

      grid.innerHTML = '';
      if (!items.length) {
        grid.innerHTML = '<div class="x-gif-empty">No offline GIFs matched your search.</div>';
        return;
      }

      items.forEach((entry) => {
        const cardBtn = document.createElement('button');
        cardBtn.type = 'button';
        cardBtn.className = 'x-gif-item';
        cardBtn.setAttribute('role', 'listitem');
        cardBtn.setAttribute('data-gif-id', entry.id);
        cardBtn.innerHTML = `
          <img class="x-gif-item-thumb" src="${entry.dataUrl}" alt="${this.escapeHtml(entry.label)}" />
          <span class="x-gif-item-label">${this.escapeHtml(entry.label)}</span>
        `;
        cardBtn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const gifFile = createOfflineGifFile(entry);
          if (gifFile && this.attachMediaFiles([gifFile])) {
            drawer.style.display = 'none';
            addBtn.classList.remove('active');
            if (window.showNotif) window.showNotif(`Attached GIF: ${entry.label}`, 'success', 1800);
          }
        });
        grid.appendChild(cardBtn);
      });
    };

    addBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const willOpen = drawer.style.display === 'none' || !drawer.style.display;
      drawer.style.display = willOpen ? 'flex' : 'none';
      addBtn.classList.toggle('active', willOpen);
      if (willOpen) {
        renderCatalog(searchInput?.value || '');
        setTimeout(() => searchInput?.focus(), 40);
      }
    });

    closeBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      drawer.style.display = 'none';
      addBtn.classList.remove('active');
    });

    searchInput?.addEventListener('input', () => {
      renderCatalog(searchInput.value);
    });

    uploadBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      fileInput?.click();
    });

    fileInput?.addEventListener('change', (e) => {
      const files = Array.from(e.target.files || []);
      if (files.length && this.attachMediaFiles(files)) {
        drawer.style.display = 'none';
        addBtn.classList.remove('active');
      }
      e.target.value = '';
    });
  }

  bindPollBuilder() {
    if (this._pollBuilderBound) return;
    this._pollBuilderBound = true;

    const addPollBtn = document.getElementById('globalDropAddPollBtn');
    const drawer = document.getElementById('globalDropPollDrawer');
    const clearBtn = document.getElementById('globalDropPollClearBtn');
    const questionInput = document.getElementById('globalDropPollQuestionInput');
    const optionsList = document.getElementById('globalDropPollOptionsList');
    const addOptionBtn = document.getElementById('globalDropPollAddOptionBtn');

    if (!drawer || !addPollBtn || !optionsList) return;
    stopTouchSwipePropagation(drawer);

    const syncOptionRows = () => {
      const rows = Array.from(optionsList.querySelectorAll('.x-poll-option-row'));
      rows.forEach((row, idx) => {
        const inp = row.querySelector('.x-poll-option-input');
        const rem = row.querySelector('.x-poll-option-remove-btn');
        if (inp) {
          inp.setAttribute('data-option-index', String(idx));
          inp.placeholder = `Option ${idx + 1}`;
        }
        if (rem) {
          rem.disabled = rows.length <= 2;
          rem.style.opacity = rows.length <= 2 ? '0.35' : '';
        }
      });
      if (addOptionBtn) {
        addOptionBtn.disabled = rows.length >= 4;
      }
      this._updateTransmitButtonState();
    };

    const createOptionRow = (value = '') => {
      const row = document.createElement('div');
      row.className = 'x-poll-option-row';
      row.innerHTML = `
        <input type="text" class="x-poll-option-input" data-option-index="0" maxlength="80" placeholder="Option" autocomplete="off" />
        <button type="button" class="x-poll-option-remove-btn" aria-label="Remove option" title="Remove option">
          <i class="fa-solid fa-xmark"></i>
        </button>
      `;
      const inp = row.querySelector('.x-poll-option-input');
      if (inp) {
        inp.value = value;
        inp.addEventListener('input', () => this._updateTransmitButtonState());
      }
      row.querySelector('.x-poll-option-remove-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (optionsList.querySelectorAll('.x-poll-option-row').length > 2) {
          row.remove();
          syncOptionRows();
        }
      });
      return row;
    };

    const bindExistingRows = () => {
      optionsList.querySelectorAll('.x-poll-option-row').forEach((row) => {
        const inp = row.querySelector('.x-poll-option-input');
        const rem = row.querySelector('.x-poll-option-remove-btn');
        if (inp && inp.dataset.pollInputBound !== 'true') {
          inp.dataset.pollInputBound = 'true';
          inp.addEventListener('input', () => this._updateTransmitButtonState());
        }
        if (rem && rem.dataset.pollRemBound !== 'true') {
          rem.dataset.pollRemBound = 'true';
          rem.addEventListener('click', (e) => {
            e.stopPropagation();
            if (optionsList.querySelectorAll('.x-poll-option-row').length > 2) {
              row.remove();
              syncOptionRows();
            }
          });
        }
      });
      syncOptionRows();
    };

    bindExistingRows();

    this._resetPollBuilder = () => {
      if (questionInput) questionInput.value = '';
      optionsList.innerHTML = '';
      optionsList.appendChild(createOptionRow(''));
      optionsList.appendChild(createOptionRow(''));
      drawer.style.display = 'none';
      addPollBtn.classList.remove('active');
      syncOptionRows();
    };

    addPollBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const willOpen = drawer.style.display === 'none' || !drawer.style.display;
      drawer.style.display = willOpen ? 'flex' : 'none';
      addPollBtn.classList.toggle('active', willOpen);
      if (willOpen) {
        setTimeout(() => questionInput?.focus(), 40);
      }
      this._updateTransmitButtonState();
    });

    clearBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this._resetPollBuilder();
    });

    questionInput?.addEventListener('input', () => this._updateTransmitButtonState());

    addOptionBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (optionsList.querySelectorAll('.x-poll-option-row').length >= 4) return;
      const row = createOptionRow('');
      optionsList.appendChild(row);
      syncOptionRows();
      row.querySelector('.x-poll-option-input')?.focus();
    });
  }

  bindSpoilerToggle() {
    const btn = document.getElementById('globalDropSpoilerToggleBtn');
    if (!btn || btn.dataset.spoilerBound === 'true') return;
    btn.dataset.spoilerBound = 'true';
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.isMediaSpoiler = !this.isMediaSpoiler;
      btn.classList.toggle('active', this.isMediaSpoiler);
      btn.setAttribute('aria-pressed', this.isMediaSpoiler ? 'true' : 'false');
      this.renderComposerMediaPreviews();
    });
  }

  _buildComposerPollPayload(nowMs = Date.now()) {
    const drawer = document.getElementById('globalDropPollDrawer');
    if (!drawer || drawer.style.display === 'none') return null;

    const question = (document.getElementById('globalDropPollQuestionInput')?.value || '').trim().slice(0, 500);
    const options = Array.from(drawer.querySelectorAll('.x-poll-option-input'))
      .map(inp => String(inp.value || '').trim().slice(0, 80))
      .filter(Boolean)
      .slice(0, 4);

    if (options.length < 2) return null;

    // Strictly obeys firestore.rules isValidStatusPoll allowed keys:
    // ['question', 'options', 'votes', 'voters', 'totalVotes', 'pollId', 'status', 'title', 'counts']
    return {
      pollId: `poll_${nowMs}_${Math.random().toString(36).slice(2, 7)}`,
      question,
      options,
      votes: options.map(() => 0),
      counts: options.map(() => 0),
      voters: {},
      totalVotes: 0,
      status: 'open'
    };
  }

  // ---------------------------------------------------------------------------
  // VOICE RECORDING IN COMPOSER
  // ---------------------------------------------------------------------------
  async toggleVoiceRecording() {
    const btn = document.getElementById('globalDropVoiceRecordBtn');
    const timerText = document.getElementById('globalDropVoiceTimer');

    if (!this.isRecordingVoice) {
      // Start recording
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        this.mediaRecorder = new MediaRecorder(stream);
        this.audioChunks = [];

        this.mediaRecorder.ondataavailable = (e) => {
          if (e.data.size > 0) this.audioChunks.push(e.data);
        };

        this.mediaRecorder.onstop = () => {
          this.recordedVoiceBlob = new Blob(this.audioChunks, { type: 'audio/webm' });
          stream.getTracks().forEach(t => t.stop());
          if (btn) btn.classList.remove('recording');
          if (timerText) timerText.textContent = 'Voice Note Ready';
          const transmitBtn = document.getElementById('globalDropTransmitBtn');
          if (transmitBtn) transmitBtn.disabled = false;
        };

        this.mediaRecorder.start();
        this.isRecordingVoice = true;
        if (btn) btn.classList.add('recording');
        if (timerText) timerText.textContent = 'Recording... (Tap stop)';
      } catch (err) {
        console.error('[GLOBAL DROP] Microphone error:', err);
        if (window.showNotif) window.showNotif('Microphone access denied or unavailable', 'error');
      }
    } else {
      // Stop recording
      if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
        this.mediaRecorder.stop();
      }
      this.isRecordingVoice = false;
    }
  }

  // ---------------------------------------------------------------------------
  // 2B. GEO-LOCATOR & SECTOR DETECTION
  // ---------------------------------------------------------------------------
  initGeoLocator() {
    const addLocBtn = document.getElementById('globalDropAddLocationBtn');
    const removeLocBtn = document.getElementById('globalDropRemoveLocationBtn');
    const locRow = document.getElementById('globalDropComposerLocationRow');
    const locLabel = document.getElementById('globalDropLocationLabel');

    // Restore cached location from localStorage if fresh (< 12 hours)
    try {
      const cached = localStorage.getItem('nexchat_user_geo');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed && (Date.now() - (parsed.timestamp || 0) < 12 * 3600 * 1000)) {
          this.userLocation = parsed;
          this.updateLocalTabLabel();
        }
      }
    } catch (e) {
      console.warn('[GLOBAL DROP GEO] Cache read error:', e);
    }

    // Detect timezone-based local label quietly on passive boot; reserve network IP geo for explicit user actions
    if (!this.userLocation && window.location && !window.location.search.includes('test_auth=true')) {
      this.detectUserLocation(false);
    }

    // Tag location button in composer toolbar
    addLocBtn?.addEventListener('click', async () => {
      if (locRow) locRow.style.display = 'flex';
      if (locLabel) locLabel.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Detecting sector...';

      const loc = await this.detectUserLocation(true);
      if (loc) {
        this.activeDropLocation = loc;
        if (locLabel) locLabel.textContent = loc.label || `${loc.city}, ${loc.countryCode}`;
      } else {
        if (locLabel) locLabel.textContent = 'Global Matrix (Unknown)';
        this.activeDropLocation = { city: 'Global', country: 'Earth', countryCode: 'GL', label: 'Global Matrix' };
      }
    });

    // Remove location tag chip
    removeLocBtn?.addEventListener('click', () => {
      this.activeDropLocation = null;
      if (locRow) locRow.style.display = 'none';
      if (locLabel) locLabel.textContent = '';
    });
  }

  async detectUserLocation(interactive = false) {
    if (this.userLocation && !interactive) {
      return this.userLocation;
    }

    // 1. Try Browser HTML5 Geolocation
    const geoPromise = new Promise((resolve) => {
      if (!navigator.geolocation) {
        return resolve(null);
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          // Privacy rounding: 2 decimal places (~1.1 km accuracy)
          const lat = Math.round(pos.coords.latitude * 100) / 100;
          const lng = Math.round(pos.coords.longitude * 100) / 100;
          resolve({ lat, lng });
        },
        () => resolve(null),
        { timeout: 5000, maximumAge: 300000, enableHighAccuracy: false }
      );
    });

    try {
      const coords = await geoPromise;
      if (coords) {
        // Reverse geocode via free reverse geocoding API or fallback
        try {
          const resp = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${coords.lat}&longitude=${coords.lng}&localityLanguage=en`, { signal: AbortSignal.timeout(4000) });
          if (resp.ok) {
            const data = await resp.json();
            const city = data.city || data.locality || data.principalSubdivision || 'Local Sector';
            const country = data.countryName || 'Global';
            const countryCode = data.countryCode || '';
            const label = city + (countryCode ? `, ${countryCode}` : '');
            this.userLocation = {
              city,
              country,
              countryCode,
              label,
              lat: coords.lat,
              lng: coords.lng,
              timestamp: Date.now()
            };
            localStorage.setItem('nexchat_user_geo', JSON.stringify(this.userLocation));
            this.updateLocalTabLabel();
            return this.userLocation;
          }
        } catch (revErr) {
          console.warn('[GLOBAL DROP GEO] Reverse geocode error:', revErr);
        }
      }
    } catch (e) {
      console.warn('[GLOBAL DROP GEO] Geolocation error:', e);
    }

    // 2. Fallback to IP Geolocation only on interactive request (prevents background 429 rate-limit console noise)
    if (interactive) {
      const ipLoc = await this.fallbackIpLocation();
      if (ipLoc) {
        this.userLocation = ipLoc;
        localStorage.setItem('nexchat_user_geo', JSON.stringify(this.userLocation));
        this.updateLocalTabLabel();
        return this.userLocation;
      }
    }

    // 3. Fallback to Timezone inference
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
      const parts = tz.split('/');
      const city = parts[parts.length - 1]?.replace(/_/g, ' ') || 'Local';
      this.userLocation = {
        city,
        country: 'Global',
        countryCode: '',
        label: city,
        lat: null,
        lng: null,
        timestamp: Date.now()
      };
      this.updateLocalTabLabel();
      return this.userLocation;
    } catch (tzErr) {
      return null;
    }
  }

  async fallbackIpLocation() {
    const endpoints = ['https://ipwho.is/', 'https://ipapi.co/json/'];
    for (const url of endpoints) {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(3500) });
        if (!res.ok) continue;
        const data = await res.json();
        if (!data || data.success === false || !data.city) continue;
        const city = data.city || 'Local Sector';
        const countryCode = data.country_code || data.countryCode || '';
        const lat = data.latitude != null && data.latitude !== '' && Number.isFinite(Number(data.latitude))
          ? Math.round(Number(data.latitude) * 100) / 100
          : null;
        const lng = data.longitude != null && data.longitude !== '' && Number.isFinite(Number(data.longitude))
          ? Math.round(Number(data.longitude) * 100) / 100
          : null;
        return {
          city,
          country: data.country_name || data.country || '',
          countryCode,
          label: countryCode ? `${city}, ${countryCode}` : city,
          lat,
          lng,
          timestamp: Date.now()
        };
      } catch (_) {
        // try next CSP-allowed IP geo provider
      }
    }

    return null;
  }

  updateLocalTabLabel() {
    const labelSpan = document.getElementById('globalDropLocalTabLabel');
    if (!labelSpan) return;
    if (this.userLocation?.city) {
      labelSpan.innerHTML = `<i class="fa-solid fa-location-crosshairs"></i> Near ${this.userLocation.city}`;
    } else {
      labelSpan.innerHTML = `<i class="fa-solid fa-location-crosshairs"></i> Near you`;
    }
  }

  getRawDistanceKm(lat1, lon1, lat2, lon2) {
    if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) return Infinity;
    const R = 6371; // Earth radius in km
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  calculateDistanceKm(lat1, lon1, lat2, lon2) {
    const dist = this.getRawDistanceKm(lat1, lon1, lat2, lon2);
    if (!isFinite(dist)) return null;
    if (dist < 1) return '< 1 km away';
    if (dist < 10) return `${dist.toFixed(1)} km away`;
    return `${Math.round(dist)} km away`;
  }

  // ---------------------------------------------------------------------------
  // 3. TRANSMIT DROP (PUBLISH TO COLD-VAULT & FIRESTORE)
  // ---------------------------------------------------------------------------
  _readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => resolve(e.target.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  async transmitDrop() {
    if (this.isTransmitting) return;

    const textarea = document.getElementById('globalDropTextarea');
    const transmitBtn = document.getElementById('globalDropTransmitBtn');
    const topicSelect = document.getElementById('globalDropTopicSelect');
    const codeTextarea = document.getElementById('globalDropCodeTextarea');
    const codeLangSelect = document.getElementById('globalDropCodeLangSelect');

    this._reconcileExternalSelectedMediaFiles();

    const rawContent = textarea?.value.trim() || '';
    if (rawContent.length > 5000) {
      if (window.showNotif) window.showNotif('Drop text cannot exceed 5,000 characters', 'warning');
      return;
    }
    const content = rawContent.slice(0, 5000);

    let uid = await this.ensureAuthenticatedUid();
    if (!auth?.currentUser?.uid) {
      if (window.showNotif) window.showNotif('Please wait for sign-in session to finish connecting, then retry.', 'warning');
      return;
    }

    // Code snippet payload
    const rawCode = codeTextarea?.value.trim();
    if (rawCode) {
      this.codeSnippet = {
        code: rawCode.slice(0, 12000),
        language: codeLangSelect?.value || 'javascript'
      };
    } else {
      this.codeSnippet = null;
    }

    const now = Date.now();
    const pollPayload = this._buildComposerPollPayload(now);

    if (!content && !this.selectedMediaItems.length && !this.codeSnippet && !this.recordedVoiceBlob && !pollPayload) {
      if (window.showNotif) window.showNotif('Drop cannot be empty. Add text, media, poll, or code.', 'warning');
      return;
    }

    // Synchronously lock and disable button
    this.isTransmitting = true;
    if (transmitBtn) {
      transmitBtn.disabled = true;
      transmitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> <span>Posting...</span>';
    }

    try {
      // 1. Upload media files with bounded concurrency (up to 3 parallel uploads) + pre-compression
      const selectedItems = this.selectedMediaItems.slice(0, 4);
      const uploadedSlots = new Array(selectedItems.length).fill(null);
      let inlineDataBudgetBytes = 850000;
      const MAX_CONCURRENT_UPLOADS = 3;

      const processMediaItem = async (mediaItem, index) => {
        const file = mediaItem?.file;
        if (!file) return;
        let isVideo = Boolean(mediaItem.isVideo || this._isVideoFile(file));
        const isGif = Boolean(mediaItem.isGif || (!isVideo && this._isGifFile(file)));
        const altText = String(mediaItem.altText || '').trim().slice(0, 400);

        // Pre-compress photo client-side before uploading (skip tiny/already-compressed or non-raster images)
        let uploadSourceFile = file;
        if (isVideo || (!isGif && isGenericOrEmptyMime(file.type))) {
          try {
            const resolved = await resolveNormalizedVideoFile(file);
            if (resolved?.isVideo) {
              isVideo = true;
              mediaItem.isVideo = true;
              if (resolved.file) {
                uploadSourceFile = resolved.file;
                mediaItem.file = resolved.file;
              }
            }
          } catch (_) {}
        }
        let mediaWidth = 0;
        let mediaHeight = 0;
        let mediaDuration = 0;
        if (!isVideo && !isGif && file.type && file.type.startsWith('image/') && file.size > 160 * 1024) {
          try {
            if (typeof window.NexPhotoCache?.compressImageBeforeUpload === 'function') {
              uploadSourceFile = await window.NexPhotoCache.compressImageBeforeUpload(file, {
                maxDim: 1600,
                quality: 0.82,
                maxDirectBytes: 850 * 1024
              });
            } else {
              const compressedUrl = await compressImageToDataUrl(file, 1440, 0.82);
              const blobResp = await fetch(compressedUrl);
              const compressedBlob = await blobResp.blob();
              if (compressedBlob && compressedBlob.size > 0 && compressedBlob.size < file.size) {
                uploadSourceFile = new File([compressedBlob], (file.name || 'drop.jpg').replace(/\.[^/.]+$/, '') + '.jpg', {
                  type: 'image/jpeg',
                  lastModified: Date.now()
                });
              }
            }
          } catch (_) {
            uploadSourceFile = file;
          }
        }
        if (!isVideo) {
          const imgDims = await measureImageDimensions(uploadSourceFile).catch(() => ({ width: 0, height: 0 }));
          mediaWidth = imgDims.width || 0;
          mediaHeight = imgDims.height || 0;
        }

        const encodeLocalFallback = async () => {
          if (isGif) {
            const gifDataUrl = await this._readFileAsDataUrl(file);
            if (gifDataUrl && gifDataUrl.length <= inlineDataBudgetBytes) {
              inlineDataBudgetBytes -= gifDataUrl.length;
              return { url: gifDataUrl, downloadUrl: gifDataUrl };
            }
          }
          if (!isVideo && file.type && file.type.startsWith('image/')) {
            let fallbackUrl = await compressImageToDataUrl(file, 1100, 0.72);
            if (fallbackUrl.length > inlineDataBudgetBytes * 0.65) {
              fallbackUrl = await compressImageToDataUrl(file, 720, 0.56);
            }
            if (fallbackUrl && fallbackUrl.length <= inlineDataBudgetBytes) {
              inlineDataBudgetBytes -= fallbackUrl.length;
              return { url: fallbackUrl, downloadUrl: fallbackUrl };
            }
          }
          return null;
        };

        try {
          if (isVideo) {
            const durCheck = await validateVideoDuration(uploadSourceFile, { maxSeconds: 180, label: 'Drop video' });
            if (!durCheck.ok) {
              throw new Error(durCheck.reason);
            }
            mediaWidth = durCheck.width || 0;
            mediaHeight = durCheck.height || 0;
            mediaDuration = durCheck.duration ? Math.round(durCheck.duration) : 0;
          }
          const uploadController = typeof AbortController !== 'undefined' ? new AbortController() : null;
          let res;
          if (isVideo) {
            // Activity/stall-aware watchdog for videos of any size (resets whenever progress advances)
            const stallWatchMs = 120000;
            let stallTimer = null;
            let rejectStall = null;
            const resetVideoWatchdog = () => {
              if (stallTimer) clearTimeout(stallTimer);
              stallTimer = setTimeout(() => {
                try { uploadController?.abort(); } catch (_) {}
                if (rejectStall) rejectStall(new Error('Video upload stalled with no network progress. Please check your connection and retry.'));
              }, stallWatchMs);
            };
            const stallPromise = new Promise((_, reject) => {
              rejectStall = reject;
            });
            resetVideoWatchdog();
            const uploadPromise = uploadAnyMedia(uploadSourceFile, {
              folder: 'global_drops',
              uid,
              preferImageKit: false,
              preferCloudinary: true,
              signal: uploadController ? uploadController.signal : null,
              onProgress: () => {
                resetVideoWatchdog();
              }
            });
            try {
              res = await Promise.race([uploadPromise, stallPromise]);
            } finally {
              if (stallTimer) clearTimeout(stallTimer);
            }
          } else {
            const timeoutDuration = 35000;
            let timeoutId = null;
            const uploadPromise = uploadAnyMedia(uploadSourceFile, {
              folder: 'global_drops',
              uid,
              preferImageKit: true,
              preferCloudinary: false,
              timeoutMs: timeoutDuration,
              signal: uploadController ? uploadController.signal : null
            });
            const timeoutPromise = new Promise((_, reject) => {
              timeoutId = setTimeout(() => {
                try { uploadController?.abort(); } catch (_) {}
                reject(new Error('Media upload timed out'));
              }, timeoutDuration);
            });
            try {
              res = await Promise.race([uploadPromise, timeoutPromise]).catch(async (err) => {
                console.warn('[GLOBAL DROP] Media upload timed out or failed, using client fallback:', err);
                const fb = await encodeLocalFallback();
                if (fb) return fb;
                throw err;
              });
            } finally {
              if (timeoutId) clearTimeout(timeoutId);
            }
          }

          const url = res?.url || res?.downloadUrl;
          if (!url || url.startsWith('blob:') || (isVideo && url.startsWith('data:'))) {
            throw new Error(isVideo
              ? 'All cloud video vaults failed or are currently unreachable. Please check your connection/storage configuration and retry.'
              : 'Media upload returned an invalid temporary URL.');
          }
          uploadedSlots[index] = {
            url,
            type: isVideo ? 'video' : 'image',
            name: uploadSourceFile.name || file.name || (isVideo ? 'drop_video.mp4' : (isGif ? 'drop_anim.gif' : 'drop_image.jpg')),
            alt: altText,
            ...(mediaWidth > 0 && mediaHeight > 0 ? { width: mediaWidth, height: mediaHeight } : {}),
            ...(isVideo && mediaDuration > 0 ? { duration: mediaDuration } : {})
          };
        } catch (mErr) {
          console.error('[GLOBAL DROP] Media vault error:', mErr);
          const fb = !isVideo ? await encodeLocalFallback().catch(() => null) : null;
          if (fb?.url) {
            uploadedSlots[index] = {
              url: fb.url,
              type: 'image',
              name: file.name || (isGif ? 'drop_anim.gif' : 'drop_image.jpg'),
              alt: altText,
              ...(mediaWidth > 0 && mediaHeight > 0 ? { width: mediaWidth, height: mediaHeight } : {})
            };
          } else {
            throw new Error(mErr?.message || 'Could not upload media to vault. Please retry.');
          }
        }
      };

      let nextItemIndex = 0;
      const workerCount = Math.min(MAX_CONCURRENT_UPLOADS, selectedItems.length);
      const workerPromises = Array.from({ length: workerCount }, async () => {
        while (true) {
          const currentIndex = nextItemIndex++;
          if (currentIndex >= selectedItems.length) break;
          await processMediaItem(selectedItems[currentIndex], currentIndex);
        }
      });
      const workerResults = await Promise.allSettled(workerPromises);
      const firstRejected = workerResults.find(r => r.status === 'rejected');
      if (firstRejected) {
        throw firstRejected.reason;
      }

      const uploadedMediaItems = uploadedSlots.filter(Boolean);
      let detectedMediaType = uploadedMediaItems.some(m => m.type === 'video')
        ? 'video'
        : (uploadedMediaItems.length > 0 ? 'image' : 'none');

      // 2. Upload voice blob if present
      let voiceUrl = null;
      if (this.recordedVoiceBlob) {
        try {
          const voiceFile = new File([this.recordedVoiceBlob], `drop_voice_${Date.now()}.webm`, { type: 'audio/webm' });
          const vRes = await uploadAnyMedia(voiceFile, {
            folder: 'global_drops',
            uid,
            preferImageKit: false,
            preferCloudinary: true
          });
          const candidateVoice = vRes?.url || vRes?.downloadUrl || '';
          if (candidateVoice && !candidateVoice.startsWith('blob:') && (!candidateVoice.startsWith('data:') || candidateVoice.length <= 650000)) {
            voiceUrl = candidateVoice;
            if (detectedMediaType === 'none') detectedMediaType = 'voice';
          } else {
            throw new Error('Voice upload returned an invalid or oversized URL.');
          }
        } catch (vErr) {
          console.error('[GLOBAL DROP] Voice vault error:', vErr);
          throw new Error(vErr?.message || 'Failed to upload voice drop.');
        }
      }

      if (this.codeSnippet && detectedMediaType === 'none') {
        detectedMediaType = 'code';
      } else if (pollPayload && detectedMediaType === 'none') {
        detectedMediaType = 'poll';
      }

      // 3. Extract hashtags & @mentions (capped for firestore.rules)
      const hashtags = (content.match(/#[a-zA-Z0-9_]+/g) || []).map(h => h.toLowerCase()).slice(0, 50);
      const mentions = Array.from(new Set(
        Array.from(content.matchAll(/(?:^|[\s(\[\"'])@([a-zA-Z0-9_.-]+)/g), m => '@' + m[1].toLowerCase())
      )).slice(0, 50);
      const selectedTopic = topicSelect?.value || 'general';

      // 4. Calculate TTL
      let expiresAtMs = null;
      if (this.selectedTtl === '24h') expiresAtMs = now + 86400000;
      else if (this.selectedTtl === '48h') expiresAtMs = now + 172800000;
      else if (this.selectedTtl === '7d') expiresAtMs = now + 604800000;

      // Calculate author metadata (tenure, location, rank) strictly obeying firestore.rules
      const parsedJoinedAt = parseInt(localStorage.getItem('userCreatedAtMs') || localStorage.getItem('auth_time') || '', 10);
      const userJoinedAt = Number.isFinite(parsedJoinedAt) && parsedJoinedAt >= 0 ? parsedJoinedAt : Math.max(0, now - 86400000 * 90);
      const tenureInfo = this.calculateUserRankAndTenure(userJoinedAt);
      const cleanLocation = this._sanitizeLocationForFirestore(this.activeDropLocation);
      const rawAuthorLoc = cleanLocation?.city || cleanLocation?.label || this.userLocation?.city || null;
      const authorLoc = rawAuthorLoc ? String(rawAuthorLoc).slice(0, 200) : null;

      const sanitizedMediaItems = uploadedMediaItems
        .filter(m => m && typeof m.url === 'string' && m.url.length > 0 && m.url.length <= 1450000)
        .map(m => ({
          url: m.url,
          type: String(m.type || 'image').slice(0, 32),
          name: String(m.name || 'media').slice(0, 255),
          alt: String(m.alt || '').slice(0, 500),
          ...(Number.isFinite(Number(m.width)) && Number(m.width) > 0 ? { width: Math.round(Number(m.width)) } : {}),
          ...(Number.isFinite(Number(m.height)) && Number(m.height) > 0 ? { height: Math.round(Number(m.height)) } : {}),
          ...(Number.isFinite(Number(m.duration)) && Number(m.duration) > 0 ? { duration: Math.round(Number(m.duration)) } : {})
        }))
        .slice(0, 20);
      const firstRemoteVideo = sanitizedMediaItems.find(m => m.type === 'video' && /^https?:\/\//i.test(m.url) && m.url.length <= 2048)?.url || null;
      const safeMediaUrls = sanitizedMediaItems.map(m => m.url).filter(Boolean).slice(0, 20);
      const safeAuthorPhoto = this.getAvatar();

      // Ensure fresh auth UID & token right before Firestore create
      if (auth?.currentUser && typeof auth.currentUser.getIdToken === 'function') {
        await auth.currentUser.getIdToken().catch(() => {});
        uid = auth.currentUser.uid || uid;
      }

      // 5. Build Drop Document Payload (strictly obeying firestore.rules isValidGlobalDropCreate)
      const dropDoc = {
        authorId: uid,
        userId: uid,
        authorName: String(this.getUsername() || 'Transmitter').slice(0, 100),
        authorHandle: String(this.getHandle() || 'user').slice(0, 100),
        authorPhoto: safeAuthorPhoto,
        authorVerified: true,
        authorLocation: authorLoc,
        authorTenure: String(tenureInfo.shortBadge || '').slice(0, 100),
        authorRank: String(tenureInfo.rank || '').slice(0, 100),
        authorJoinedAtMs: userJoinedAt,
        content: content,
        location: cleanLocation,
        videoUrl: firstRemoteVideo,
        mediaUrls: safeMediaUrls,
        mediaItems: sanitizedMediaItems,
        mediaType: String(detectedMediaType || 'none').slice(0, 50),
        mediaSpoiler: Boolean(this.isMediaSpoiler && safeMediaUrls.length > 0),
        voiceUrl: (typeof voiceUrl === 'string' && voiceUrl.length <= 1450000) ? voiceUrl : null,
        codeSnippet: this.codeSnippet ? {
          code: String(this.codeSnippet.code || '').slice(0, 20000),
          language: String(this.codeSnippet.language || 'javascript').slice(0, 50)
        } : null,
        poll: pollPayload,
        topic: String(selectedTopic || 'general').slice(0, 100),
        tags: hashtags,
        mentions: mentions,
        ttl: String(this.selectedTtl || 'permanent').slice(0, 32),
        expiresAtMs: (typeof expiresAtMs === 'number' && Number.isFinite(expiresAtMs) && expiresAtMs >= 0) ? expiresAtMs : null,
        signalsCount: 0,
        likesCount: 0,
        likes: [],
        echoesCount: 0,
        repostsCount: 0,
        echoes: [],
        repliesCount: 0,
        viewsCount: 1,
        pinned: false,
        createdAt: serverTimestamp(),
        createdAtMs: now
      };

      // 6. Write to Firestore (with automatic ID token refresh retry on permission-denied)
      if (db) {
        try {
          await addDoc(collection(db, 'global_drops'), dropDoc);
        } catch (dropErr) {
          const msg = String(dropErr?.message || '').toLowerCase();
          if (dropErr?.code === 'permission-denied' || msg.includes('permission')) {
            await this.ensureAuthenticatedUid(true);
            try {
              await addDoc(collection(db, 'global_drops'), dropDoc);
            } catch (retryErr) {
              const secDb = window.secondaryDb;
              if (secDb && secDb !== db && typeof window.ensureSecondaryAuth === 'function') {
                const secUser = await window.ensureSecondaryAuth().catch(() => null);
                if (secUser?.uid) {
                  await addDoc(collection(secDb, 'global_drops'), {
                    ...dropDoc,
                    authorId: secUser.uid,
                    userId: secUser.uid
                  });
                } else {
                  throw retryErr;
                }
              } else {
                throw retryErr;
              }
            }
          } else {
            throw dropErr;
          }
        }
      }

      // Reset composer cleanly
      if (textarea) {
        textarea.value = '';
        textarea.style.height = 'auto';
      }
      const charRingProgress = document.getElementById('globalDropCharProgress');
      if (charRingProgress) charRingProgress.style.strokeDashoffset = '62.83';
      if (codeTextarea) codeTextarea.value = '';
      const codeDrawer = document.getElementById('globalDropCodeDrawer');
      if (codeDrawer) codeDrawer.style.display = 'none';
      document.getElementById('globalDropAddCodeBtn')?.classList.remove('active');
      const voiceDrawer = document.getElementById('globalDropVoiceDrawer');
      if (voiceDrawer) voiceDrawer.style.display = 'none';
      document.getElementById('globalDropAddVoiceBtn')?.classList.remove('active');
      const gifDrawer = document.getElementById('globalDropGifDrawer');
      if (gifDrawer) gifDrawer.style.display = 'none';
      document.getElementById('globalDropAddGifBtn')?.classList.remove('active');

      for (const item of this.selectedMediaItems) {
        if (item?.previewUrl) {
          try { URL.revokeObjectURL(item.previewUrl); } catch (_) {}
        }
      }
      this.selectedMediaItems = [];
      this.selectedMediaFiles = [];
      this.recordedVoiceBlob = null;
      this.codeSnippet = null;
      this.activeDropLocation = null;
      this.isMediaSpoiler = false;
      const spoilerBtn = document.getElementById('globalDropSpoilerToggleBtn');
      if (spoilerBtn) {
        spoilerBtn.classList.remove('active');
        spoilerBtn.setAttribute('aria-pressed', 'false');
      }
      if (typeof this._resetPollBuilder === 'function') {
        this._resetPollBuilder();
      }
      const locRow = document.getElementById('globalDropComposerLocationRow');
      if (locRow) locRow.style.display = 'none';
      const locLabel = document.getElementById('globalDropLocationLabel');
      if (locLabel) locLabel.textContent = '';
      this.renderComposerMediaPreviews();
      this.closeComposerModal();

      if (window.showNotif) {
        window.showNotif('Global Drop transmitted to the network!', 'success', 3000);
      }
    } catch (err) {
      console.error('[GLOBAL DROP] Transmission error:', err);
      if (window.showNotif) {
        window.showNotif('Failed to transmit Drop: ' + (err.message || 'Unknown network error'), 'error');
      }
    } finally {
      setTimeout(() => {
        this.isTransmitting = false;
        if (transmitBtn) {
          transmitBtn.innerHTML = '<span>Post</span>';
        }
        this._updateTransmitButtonState();
      }, 600);
    }
  }

  // ---------------------------------------------------------------------------
  // 4. REAL-TIME FEED SUBSCRIPTION & KEYED INCREMENTAL RECONCILIATION
  // ---------------------------------------------------------------------------
  _recordDropHistoryOnce(dropId) {
    if (!dropId || this._historyRecordedIds.has(dropId)) return;
    this._historyRecordedIds.add(dropId);
    this.recordDropHistory(dropId);
  }

  _findDropById(dropId) {
    if (!dropId) return null;
    if (this.currentReplyDrop && this.currentReplyDrop.id === dropId) return this.currentReplyDrop;
    const pools = [this.cachedDrops, this.cachedProfileDrops, this.cachedProfileReposts];
    for (const pool of pools) {
      if (!Array.isArray(pool)) continue;
      const hit = pool.find(d => d && d.id === dropId);
      if (hit) return hit;
    }
    return null;
  }

  subscribeFeed() {
    if (!db) return;

    if (this.unsubscribeFeed) {
      this.unsubscribeFeed();
      this.unsubscribeFeed = null;
    }

    const streamContainer = document.getElementById('globalDropStreamList');
    if (streamContainer && !streamContainer.querySelector('.global-drop-card')) {
      streamContainer.innerHTML = buildFeedSkeletonHtml(4);
    }

    try {
      const dropsRef = collection(db, 'global_drops');
      const q = query(dropsRef, orderBy('createdAtMs', 'desc'), limit(50));

      this.unsubscribeFeed = onSnapshot(q, (snapshot) => {
        const drops = [];
        const now = Date.now();
        const seenDocIds = new Set();
        const seenDropSignatures = new Set();

        snapshot.forEach(docSnap => {
          if (seenDocIds.has(docSnap.id)) return;
          seenDocIds.add(docSnap.id);

          const data = docSnap.data();
          if (data.expiresAtMs && data.expiresAtMs < now) {
            return;
          }

          const sig = `${data.authorId || ''}_${(data.content || '').slice(0, 60)}_${Math.round((data.createdAtMs || 0) / 4000)}`;
          if (seenDropSignatures.has(sig)) {
            return;
          }
          seenDropSignatures.add(sig);

          drops.push({ id: docSnap.id, ...data });
        });

        this.cachedDrops = drops;
        this.filterAndRenderCachedDrops();
      }, (err) => {
        console.warn('[GLOBAL DROP] Feed listener notice:', err);
        if (streamContainer && !streamContainer.querySelector('.global-drop-card')) {
          const isPerm = err?.code === 'permission-denied' || String(err?.message || '').toLowerCase().includes('permission');
          const headline = isPerm ? 'Global Radar access denied' : 'Unable to sync Global Radar';
          const detail = isPerm
            ? 'Firestore permission was rejected. Sign in or refresh and tap Retry.'
            : (err?.message || 'Check your connection and retry.');
          streamContainer.innerHTML = `
            <div class="x-empty-stream-state" style="padding: 40px 20px; text-align: center; color: var(--drop-text-muted);">
              <i class="fa-solid fa-triangle-exclamation" style="font-size: 32px; color: #f59e0b; margin-bottom: 12px; display: block;"></i>
              <p style="font-weight: 600; margin-bottom: 6px;">${headline}</p>
              <span style="font-size: 13px; display: block; margin-bottom: 14px;">${detail}</span>
              <button type="button" onclick="window.globalDropEngine?.subscribeFeed?.()" style="padding: 8px 16px; border-radius: 999px; border: 1px solid rgba(0,255,136,0.45); background: rgba(0,255,136,0.12); color: #00ff88; font-weight: 700; cursor: pointer;">
                <i class="fa-solid fa-rotate-right"></i> Retry Radar
              </button>
            </div>
          `;
        }
      });
    } catch (err) {
      console.error('[GLOBAL DROP] Query error:', err);
    }
  }

  filterAndRenderCachedDrops() {
    const filterSig = `${this.currentMode}|${this.currentTopic}|${this.currentMediaFilter}|${this.searchQuery || ''}|${this.selectedGeoFilter || ''}`;
    if (this._lastFilterSignature !== filterSig) {
      this._lastFilterSignature = filterSig;
      this._renderedLimit = 20;
    }

    let list = [...this.cachedDrops];

    // Filter by mode
    if (this.currentMode === 'following') {
      const myUid = this.getUID();
      const followingSet = new Set(Array.isArray(window.myFollowing) ? window.myFollowing : []);
      list = list.filter(d => {
        const authorUid = d.authorId || d.userId;
        return Boolean(authorUid && (authorUid === myUid || followingSet.has(authorUid)));
      });
    } else if (this.currentMode === 'bookmarks') {
      const bookmarkedIds = this.getBookmarkedDropIds();
      list = list.filter(d => bookmarkedIds.includes(d.id));
    } else if (this.currentMode === 'loved') {
      const myUid = this.getUID();
      list = list.filter(d => Array.isArray(d.likes) && d.likes.includes(myUid));
    } else if (this.currentMode === 'reshared') {
      const resharedIds = this.getResharedDropIds();
      const myUid = this.getUID();
      list = list.filter(d => resharedIds.includes(d.id) || (Array.isArray(d.echoes) && d.echoes.includes(myUid)));
    } else if (this.currentMode === 'history') {
      const historyIds = this.getHistoryDropIds();
      list = list.filter(d => historyIds.includes(d.id));
    } else if (this.currentMode === 'local') {
      if (this.selectedGeoFilter) {
        const filterLower = this.selectedGeoFilter.toLowerCase();
        list = list.filter(d => d.location && (
          (d.location.city && d.location.city.toLowerCase() === filterLower) ||
          (d.location.countryCode && d.location.countryCode.toLowerCase() === filterLower) ||
          (d.location.label && d.location.label.toLowerCase().includes(filterLower))
        ));
      } else if (this.userLocation) {
        const uLat = this.userLocation.lat;
        const uLng = this.userLocation.lng;
        const uCity = (this.userLocation.city || '').toLowerCase();
        const uCountry = (this.userLocation.countryCode || '').toLowerCase();

        list = list.filter(d => {
          if (!d.location) return false;
          if (uCity && d.location.city && d.location.city.toLowerCase() === uCity) return true;
          if (uCountry && d.location.countryCode && d.location.countryCode.toLowerCase() === uCountry) return true;
          if (uLat != null && uLng != null && d.location.lat != null && d.location.lng != null) {
            const dist = this.getRawDistanceKm(uLat, uLng, d.location.lat, d.location.lng);
            return dist <= 500;
          }
          return false;
        });
      } else {
        list = list.filter(d => Boolean(d.location));
      }
    } else if (this.selectedGeoFilter) {
      const filterLower = this.selectedGeoFilter.toLowerCase();
      list = list.filter(d => d.location && (
        (d.location.city && d.location.city.toLowerCase() === filterLower) ||
        (d.location.countryCode && d.location.countryCode.toLowerCase() === filterLower) ||
        (d.location.label && d.location.label.toLowerCase().includes(filterLower))
      ));
    }

    // Filter by topic
    if (this.currentTopic && this.currentTopic !== 'all') {
      const topicTag = '#' + this.currentTopic.replace('#', '').toLowerCase();
      list = list.filter(d => {
        const hasTopic = (d.topic && d.topic.toLowerCase() === this.currentTopic.toLowerCase());
        const hasTag = (Array.isArray(d.tags) && d.tags.some(t => t.toLowerCase() === topicTag));
        return hasTopic || hasTag;
      });
    }

    // Filter by media filter chip (All / Photos / Videos / Polls / Audio)
    if (this.currentMediaFilter && this.currentMediaFilter !== 'all') {
      const mf = this.currentMediaFilter;
      list = list.filter(d => {
        if (mf === 'photos') {
          return extractDropMediaEntries(d).some(m => m.type === 'image');
        }
        if (mf === 'videos') {
          return extractDropMediaEntries(d).some(m => m.type === 'video');
        }
        if (mf === 'polls') {
          return Boolean(d.poll && Array.isArray(d.poll.options) && d.poll.options.length >= 2);
        }
        if (mf === 'audio') {
          return Boolean(d.voiceUrl || d.audioUrl || d.mediaType === 'voice' || d.mediaType === 'audio');
        }
        return true;
      });
    }

    // Filter by live username/content search query
    if (this.searchQuery && this.searchQuery.trim()) {
      const qLower = this.searchQuery.trim().toLowerCase();
      const qNoAt = qLower.replace(/^@/, '');
      list = list.filter(d => {
        const name = String(d.authorName || '').toLowerCase();
        const handle = String(d.authorHandle || '').toLowerCase().replace(/^@/, '');
        const body = String(d.content || '').toLowerCase();
        const topic = String(d.topic || '').toLowerCase();
        const tagsStr = Array.isArray(d.tags) ? d.tags.join(' ').toLowerCase() : '';
        const mentionsStr = Array.isArray(d.mentions) ? d.mentions.join(' ').toLowerCase() : '';
        return name.includes(qNoAt) || handle.includes(qNoAt) || body.includes(qLower) || body.includes(qNoAt) || topic.includes(qNoAt) || tagsStr.includes(qLower) || mentionsStr.includes(qNoAt);
      });
    }

    // Local-first dwell-time ranking for discovery feeds (strictly on-device, zero Firestore writes)
    const cronOnlyModes = new Set(['bookmarks', 'loved', 'reshared', 'history', 'following']);
    if (!cronOnlyModes.has(this.currentMode) && !(this.searchQuery && this.searchQuery.trim())) {
      list = globalDropAlgo.rankDrops(list);
    }

    this.renderDrops(list);
  }

  // ---------------------------------------------------------------------------
  // 5. DROP CARDS RENDERING (KEYED INCREMENTAL STREAM RECONCILIATION)
  // ---------------------------------------------------------------------------
  _disconnectStreamObserver(container) {
    const prevState = this._streamObserverMap?.get(container);
    if (prevState?.observer) {
      try { prevState.observer.disconnect(); } catch (_) {}
      prevState.observer = null;
    }
  }

  _buildEmptyFeedMarkup() {
    if (this.currentMode === 'following') {
      return `
        <div style="padding: 60px 20px; text-align: center; color: var(--x-text-secondary); border-bottom: 1px solid var(--x-border);">
          <i class="fa-solid fa-user-plus" style="font-size: 38px; color: var(--x-green); margin-bottom: 14px; display: block; opacity: 0.85;"></i>
          <h3 style="font-size: 19px; font-weight: 800; color: #ffffff; margin-bottom: 6px;">Your Following feed is quiet</h3>
          <p style="font-size: 14px; color: var(--x-text-secondary); max-width: 380px; margin: 0 auto; line-height: 1.45;">Follow nodes in For you to see their latest Global Drops here.</p>
        </div>
      `;
    }
    if (this.currentMode === 'local') {
      const sectorName = this.userLocation?.city || 'your area';
      return `
        <div style="padding: 60px 20px; text-align: center; color: var(--x-text-secondary); border-bottom: 1px solid var(--x-border);">
          <i class="fa-solid fa-location-crosshairs" style="font-size: 38px; color: var(--x-green); margin-bottom: 14px; display: block; opacity: 0.85; filter: drop-shadow(0 0 14px var(--x-green-glow));"></i>
          <h3 style="font-size: 19px; font-weight: 800; color: #ffffff; margin-bottom: 6px;">No drops in your sector yet</h3>
          <p style="font-size: 14px; color: var(--x-text-secondary); max-width: 400px; margin: 0 auto; line-height: 1.45;">
            Be the pioneer to transmit the first Global Drop from ${this.escapeHtml(sectorName)}! Tag your sector with the location pin above to light up the radar.
          </p>
        </div>
      `;
    }
    if (this.currentMode === 'bookmarks') {
      return `
        <div style="padding: 60px 20px; text-align: center; color: var(--x-text-secondary); border-bottom: 1px solid var(--x-border);">
          <i class="fa-regular fa-bookmark" style="font-size: 38px; color: var(--x-green); margin-bottom: 14px; display: block; opacity: 0.85; filter: drop-shadow(0 0 14px var(--x-green-glow));"></i>
          <h3 style="font-size: 19px; font-weight: 800; color: #ffffff; margin-bottom: 6px;">Save Drops for later</h3>
          <p style="font-size: 14px; color: var(--x-text-secondary); max-width: 380px; margin: 0 auto; line-height: 1.45;">Don't let the good ones fly away! Bookmark Drops to easily find them again in the future.</p>
        </div>
      `;
    }
    if (this.currentMode === 'loved') {
      return `
        <div style="padding: 60px 20px; text-align: center; color: var(--x-text-secondary); border-bottom: 1px solid var(--x-border);">
          <i class="fa-regular fa-heart" style="font-size: 38px; color: var(--x-green); margin-bottom: 14px; display: block; opacity: 0.85; filter: drop-shadow(0 0 14px var(--x-green-glow));"></i>
          <h3 style="font-size: 19px; font-weight: 800; color: #ffffff; margin-bottom: 6px;">You haven't loved any Drops yet</h3>
          <p style="font-size: 14px; color: var(--x-text-secondary); max-width: 380px; margin: 0 auto; line-height: 1.45;">When you like a Drop, it will appear here.</p>
        </div>
      `;
    }
    if (this.currentMode === 'reshared') {
      return `
        <div style="padding: 60px 20px; text-align: center; color: var(--x-text-secondary); border-bottom: 1px solid var(--x-border);">
          <i class="fa-solid fa-retweet" style="font-size: 38px; color: var(--x-green); margin-bottom: 14px; display: block; opacity: 0.85; filter: drop-shadow(0 0 14px var(--x-green-glow));"></i>
          <h3 style="font-size: 19px; font-weight: 800; color: #ffffff; margin-bottom: 6px;">No reshared Drops</h3>
          <p style="font-size: 14px; color: var(--x-text-secondary); max-width: 380px; margin: 0 auto; line-height: 1.45;">Drops you reshare to your network will appear here.</p>
        </div>
      `;
    }
    if (this.currentMode === 'history') {
      return `
        <div style="padding: 60px 20px; text-align: center; color: var(--x-text-secondary); border-bottom: 1px solid var(--x-border);">
          <i class="fa-solid fa-clock-rotate-left" style="font-size: 38px; color: var(--x-green); margin-bottom: 14px; display: block; opacity: 0.85; filter: drop-shadow(0 0 14px var(--x-green-glow));"></i>
          <h3 style="font-size: 19px; font-weight: 800; color: #ffffff; margin-bottom: 6px;">No watch history</h3>
          <p style="font-size: 14px; color: var(--x-text-secondary); max-width: 380px; margin: 0 auto; line-height: 1.45;">Drops you view in your stream will be recorded here.</p>
        </div>
      `;
    }
    if (this.currentMediaFilter && this.currentMediaFilter !== 'all') {
      return `
        <div style="padding: 60px 20px; text-align: center; color: var(--x-text-secondary); border-bottom: 1px solid var(--x-border);">
          <i class="fa-solid fa-filter" style="font-size: 36px; color: var(--x-green); margin-bottom: 14px; display: block; opacity: 0.85;"></i>
          <h3 style="font-size: 19px; font-weight: 800; color: #ffffff; margin-bottom: 6px;">No ${this.escapeHtml(this.currentMediaFilter)} drops matched</h3>
          <p style="font-size: 14px; color: var(--x-text-secondary); max-width: 380px; margin: 0 auto; line-height: 1.45;">Try switching the feed filter back to All or transmit a new drop above.</p>
        </div>
      `;
    }
    return `
      <div style="padding: 60px 20px; text-align: center; color: var(--x-text-secondary); border-bottom: 1px solid var(--x-border);">
        <i class="fa-solid fa-earth-americas" style="font-size: 38px; color: var(--x-green); margin-bottom: 14px; display: block; opacity: 0.85; filter: drop-shadow(0 0 14px var(--x-green-glow));"></i>
        <h3 style="font-size: 19px; font-weight: 800; color: #ffffff; margin-bottom: 6px;">Welcome to Global Drop!</h3>
        <p style="font-size: 14px; color: var(--x-text-secondary); max-width: 380px; margin: 0 auto; line-height: 1.45;">This is the best place to see what is happening in the cyber matrix right now. Transmit your first drop above!</p>
      </div>
    `;
  }

  renderDrops(drops) {
    if (!Array.isArray(drops)) {
      this.filterAndRenderCachedDrops();
      return;
    }

    const container = document.getElementById('globalDropStreamList');
    if (!container) return;

    const myUid = this.getUID();
    this._disconnectStreamObserver(container);

    // Clear any initial loading placeholder / skeleton rows
    container.querySelectorAll('.x-stream-sync-placeholder, .x-drop-skeleton-row').forEach(el => el.remove());

    // Reconcile geo filter banner without wiping cards
    let geoBanner = container.querySelector('.x-geo-filter-banner');
    if (this.selectedGeoFilter) {
      if (!geoBanner) {
        geoBanner = document.createElement('div');
        geoBanner.className = 'x-geo-filter-banner';
        geoBanner.style.cssText = 'display: flex; align-items: center; justify-content: space-between; padding: 10px 16px; background: rgba(0, 255, 136, 0.08); border-bottom: 1px solid rgba(0, 255, 136, 0.2); font-size: 13px; color: var(--x-green);';
        geoBanner.innerHTML = `
          <span style="display: flex; align-items: center; gap: 8px;">
            <i class="fa-solid fa-location-dot"></i>
            <span>Filtered sector: <strong class="x-geo-banner-city"></strong></span>
          </span>
          <button type="button" id="globalDropClearGeoFilterBtn" style="background: transparent; border: none; color: #ffffff; cursor: pointer; font-size: 12px; font-weight: 600; text-decoration: underline;">
            Clear filter
          </button>
        `;
        geoBanner.querySelector('#globalDropClearGeoFilterBtn')?.addEventListener('click', () => {
          this.selectedGeoFilter = null;
          this.filterAndRenderCachedDrops();
        });
        container.prepend(geoBanner);
      }
      const cityEl = geoBanner.querySelector('.x-geo-banner-city');
      if (cityEl) cityEl.textContent = this.selectedGeoFilter;
    } else if (geoBanner) {
      geoBanner.remove();
    }

    if (!drops.length) {
      this.virtualList?.clear();
      container.querySelectorAll('.global-drop-card, .x-stream-load-more-wrap, .x-virtual-spacer').forEach(el => el.remove());
      let emptyEl = container.querySelector('.x-empty-stream-state');
      if (!emptyEl) {
        emptyEl = document.createElement('div');
        emptyEl.className = 'x-empty-stream-state';
        container.appendChild(emptyEl);
      }
      emptyEl.innerHTML = this._buildEmptyFeedMarkup();
      return;
    }

    container.querySelectorAll('.x-empty-stream-state').forEach(el => el.remove());

    const visibleLimit = Math.max(20, this._renderedLimit || 20);
    const visibleDrops = drops.slice(0, visibleLimit);

    // Manage persistent Load More sentinel at bottom
    const remaining = drops.length - visibleDrops.length;
    let sentinel = container.querySelector(':scope > .x-stream-load-more-wrap');
    if (remaining > 0) {
      if (!sentinel) {
        sentinel = document.createElement('div');
        sentinel.className = 'x-stream-load-more-wrap';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'x-stream-load-more-btn';
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          this._renderedLimit = (this._renderedLimit || 20) + 20;
          this.filterAndRenderCachedDrops();
        });
        sentinel.appendChild(btn);
        container.appendChild(sentinel);
      }
      const loadBtn = sentinel.querySelector('.x-stream-load-more-btn');
      if (loadBtn) loadBtn.textContent = `Show more drops (${remaining} more)`;
    } else if (sentinel) {
      sentinel.remove();
      sentinel = null;
    }

    const scrollParent = document.getElementById('globalDropContainer');
    this.feedVideoController?.setScrollRoot(scrollParent || null);
    this.virtualList.setTargets(container, scrollParent || null);
    this.virtualList.setItems(visibleDrops, { patchExisting: true });

    if (remaining > 0 && sentinel && typeof IntersectionObserver === 'function') {
      const generation = (this._streamObserverMap?.get(container)?.generation || 0) + 1;
      const observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            this._renderedLimit = (this._renderedLimit || 20) + 20;
            this.filterAndRenderCachedDrops();
            break;
          }
        }
      }, {
        root: scrollParent || null,
        rootMargin: '240px 0px',
        threshold: 0.01
      });
      this._streamObserverMap?.set(container, { observer, generation });
      observer.observe(sentinel);
    }

    // Track visible dwell seconds locally for on-device feed ranking & single video evaluation
    globalDropAlgo.observeRenderedCards(container, visibleDrops);
    this.feedVideoController?.refresh(container);
  }

  /**
   * Batch DOM insertion with DocumentFragment in chunks of 20 cards using an
   * IntersectionObserver sentinel and manual "Show more drops" fallback.
   */
  _renderChunkedStream(container, items, buildCardFn, options = {}) {
    if (!container) return;
    const chunkSize = options.chunkSize || 20;
    if (options.clearContainer !== false) {
      container.innerHTML = '';
    }

    const prevState = this._streamObserverMap?.get(container);
    if (prevState?.observer) {
      try { prevState.observer.disconnect(); } catch (_) {}
    }

    const generation = (prevState?.generation || 0) + 1;
    const state = { observer: null, generation };
    this._streamObserverMap?.set(container, state);

    if (!Array.isArray(items) || !items.length) return;

    let offset = 0;
    const sentinel = document.createElement('div');
    sentinel.className = 'x-stream-load-more-wrap';
    const loadMoreBtn = document.createElement('button');
    loadMoreBtn.type = 'button';
    loadMoreBtn.className = 'x-stream-load-more-btn';
    loadMoreBtn.textContent = 'Show more drops';
    sentinel.appendChild(loadMoreBtn);

    const cleanup = () => {
      if (state.observer) {
        try { state.observer.disconnect(); } catch (_) {}
        state.observer = null;
      }
      if (sentinel.parentNode) sentinel.remove();
    };

    const appendNextChunk = () => {
      const current = this._streamObserverMap?.get(container);
      if (!current || current.generation !== generation) {
        cleanup();
        return;
      }
      if (offset >= items.length) {
        cleanup();
        return;
      }
      if (sentinel.parentNode === container) {
        container.removeChild(sentinel);
      }
      const end = Math.min(offset + chunkSize, items.length);
      const frag = document.createDocumentFragment();
      for (let i = offset; i < end; i++) {
        const card = buildCardFn(items[i]);
        if (card) frag.appendChild(card);
      }
      container.appendChild(frag);
      offset = end;

      const remaining = items.length - offset;
      if (remaining > 0) {
        loadMoreBtn.textContent = `Show more drops (${remaining} more)`;
        container.appendChild(sentinel);
      } else {
        cleanup();
      }
    };

    loadMoreBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      appendNextChunk();
    });

    appendNextChunk();

    if (offset < items.length && typeof IntersectionObserver === 'function') {
      const scrollRoot = container.closest('.x-profile-scrollable') || null;
      const observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            appendNextChunk();
            break;
          }
        }
      }, {
        root: scrollRoot,
        rootMargin: '240px 0px',
        threshold: 0.01
      });
      state.observer = observer;
      observer.observe(sentinel);
    }
  }

  _computeDropMediaSignature(drop) {
    if (!drop) return '';
    const media = extractDropMediaEntries(drop).map(m => `${m.rawUrl}|${m.type}|${m.alt}`);
    return JSON.stringify({
      media,
      spoiler: Boolean(drop.mediaSpoiler),
      voice: drop.voiceUrl || '',
      code: drop.codeSnippet ? `${drop.codeSnippet.language}:${drop.codeSnippet.code}` : ''
    });
  }

  _patchFeedDropCard(card, drop, myUid) {
    if (!card || !drop) return;

    const timeEl = card.querySelector('.x-drop-time');
    if (timeEl) {
      timeEl.textContent = this.formatRelativeTime(drop.createdAtMs || (drop.createdAt?.seconds ? drop.createdAt.seconds * 1000 : Date.now()));
    }

    const isSignaled = Array.isArray(drop.likes) && drop.likes.includes(myUid);
    const isEchoed = Array.isArray(drop.echoes) && drop.echoes.includes(myUid);
    const isBookmarked = this.isDropBookmarked(drop.id);
    const likesCount = drop.signalsCount || drop.likesCount || (Array.isArray(drop.likes) ? drop.likes.length : 0);
    const echoesCount = drop.echoesCount || drop.repostsCount || (Array.isArray(drop.echoes) ? drop.echoes.length : 0);
    const repliesCount = drop.repliesCount || 0;
    const viewsCount = drop.viewsCount || (drop.likesCount ? drop.likesCount * 4 + 18 : 84);

    const replyBtn = card.querySelector('.global-drop-action-btn.discuss');
    if (replyBtn) {
      replyBtn.setAttribute('aria-label', `Replies: ${repliesCount}`);
      const rc = replyBtn.querySelector('.reply-count');
      if (rc) rc.textContent = String(repliesCount);
    }

    const echoBtn = card.querySelector('.global-drop-action-btn.echo');
    if (echoBtn) {
      echoBtn.classList.toggle('active', isEchoed);
      echoBtn.setAttribute('aria-pressed', isEchoed ? 'true' : 'false');
      echoBtn.setAttribute('aria-label', `Reposts: ${echoesCount}`);
      const ec = echoBtn.querySelector('.echo-count');
      if (ec) ec.textContent = String(echoesCount);
    }

    const likeBtn = card.querySelector('.global-drop-action-btn.signal');
    if (likeBtn) {
      likeBtn.classList.toggle('active', isSignaled);
      likeBtn.setAttribute('aria-pressed', isSignaled ? 'true' : 'false');
      likeBtn.setAttribute('aria-label', `Likes: ${likesCount}`);
      const li = likeBtn.querySelector('i');
      if (li) li.className = isSignaled ? 'fa-solid fa-heart' : 'fa-regular fa-heart';
      const sc = likeBtn.querySelector('.signal-count');
      if (sc) sc.textContent = String(likesCount);
    }

    const viewsBtn = card.querySelector('.x-action-views');
    if (viewsBtn) {
      viewsBtn.setAttribute('aria-label', `Views: ${viewsCount}`);
      const vc = viewsBtn.querySelector('.x-action-count');
      if (vc) vc.textContent = String(viewsCount);
    }

    const bmBtn = card.querySelector('.global-drop-action-btn.bookmark');
    if (bmBtn) {
      bmBtn.classList.toggle('active', isBookmarked);
      bmBtn.setAttribute('aria-pressed', isBookmarked ? 'true' : 'false');
      const bi = bmBtn.querySelector('i');
      if (bi) bi.className = isBookmarked ? 'fa-solid fa-bookmark' : 'fa-regular fa-bookmark';
    }

    // Patch poll in place without rebuilding media
    this._syncPollOnCard(card, drop, myUid);

    // Only touch media DOM if media signature truly changed (and never tear down actively playing video)
    const nextMediaSig = this._computeDropMediaSignature(drop);
    if (card.dataset.mediaSig !== nextMediaSig) {
      const playingVid = Array.from(card.querySelectorAll('video')).some(v => !v.paused && !v.ended);
      if (!playingVid) {
        const mainCol = card.querySelector('.x-drop-main-col');
        const oldGrid = card.querySelector('.x-media-grid');
        const nextMediaHtml = this.buildMediaGridHtml(drop);
        if (oldGrid) oldGrid.remove();
        if (nextMediaHtml && mainCol) {
          const anchor = mainCol.querySelector('.x-poll-card, .x-drop-code-box, .x-drop-voice-player, .x-action-row');
          const tmp = document.createElement('div');
          tmp.innerHTML = nextMediaHtml;
          const newGrid = tmp.firstElementChild;
          if (newGrid) {
            if (anchor) mainCol.insertBefore(newGrid, anchor);
            else mainCol.appendChild(newGrid);
          }
        }
        card.dataset.mediaSig = nextMediaSig;
        this.hydrateDropMedia(card);
        this.bindSpoilerActions(card, drop);
      }
    }
  }

  _buildFeedDropCard(drop, myUid) {
    const card = document.createElement('article');
    card.className = 'x-drop-row global-drop-card';
    card.id = `drop-card-${drop.id}`;
    card.dataset.dropId = drop.id;
    card.dataset.mediaSig = this._computeDropMediaSignature(drop);

    const timeStr = this.formatRelativeTime(drop.createdAtMs || (drop.createdAt?.seconds ? drop.createdAt.seconds * 1000 : Date.now()));
    const safeAuthor = this.escapeHtml(drop.authorName || 'Transmitter');
    const safeHandle = this.escapeHtml(drop.authorHandle || (drop.authorName ? drop.authorName.toLowerCase().replace(/\s+/g, '_') : 'node'));
    const safeAvatar = this._sanitizeProfileMediaUrl(drop.authorPhoto, 'logo.jpg');
    const isSignaled = Array.isArray(drop.likes) && drop.likes.includes(myUid);
    const isEchoed = Array.isArray(drop.echoes) && drop.echoes.includes(myUid);
    const isBookmarked = this.isDropBookmarked(drop.id);

    let ttlBadge = '';
    if (drop.ttl && drop.ttl !== 'permanent') {
      const safeTtl = this.escapeHtml(String(drop.ttl));
      ttlBadge = `<span class="x-drop-ttl-badge" title="Auto-purges after ${safeTtl}"><i class="fa-regular fa-clock"></i> ${safeTtl}</span>`;
    }

    let geoBadgeHtml = '';
    if (drop.location && (drop.location.city || drop.location.label)) {
      const locLabel = this.escapeHtml(drop.location.city || drop.location.label);
      let distBadge = '';
      if (this.userLocation?.lat != null && this.userLocation?.lng != null && drop.location.lat != null && drop.location.lng != null) {
        const distStr = this.calculateDistanceKm(this.userLocation.lat, this.userLocation.lng, drop.location.lat, drop.location.lng);
        if (distStr) {
          distBadge = `<span class="x-drop-distance">&middot; ${distStr}</span>`;
        }
      }
      geoBadgeHtml = `
        <button type="button" class="x-drop-geo-badge" data-geo-city="${locLabel}" title="Filter stream by ${locLabel}">
          <i class="fa-solid fa-location-dot"></i>
          <span>${locLabel}</span>
          ${distBadge}
        </button>
      `;
    }

    const formattedContent = this.formatDropText(drop.content || '');
    const mediaHtml = this.buildMediaGridHtml(drop);
    const pollHtml = this.buildPollHtml(drop, myUid);
    const codeHtml = this.buildCodeBoxHtml(drop.codeSnippet);

    const voiceHtml = drop.voiceUrl ? `
      <div class="x-drop-voice-player global-drop-voice-player">
        <button type="button" class="x-drop-voice-play-btn global-drop-voice-play-btn" data-url="${this.escapeHtml(drop.voiceUrl)}">
          <i class="fa-solid fa-play"></i>
        </button>
        <div class="x-drop-voice-wave-bars global-drop-voice-wave-bars">
          ${Array.from({ length: 28 }).map((_, i) => `<div class="x-drop-voice-wave-bar" style="height: ${4 + (i % 7) * 3}px;"></div>`).join('')}
        </div>
        <span style="font-size: 11px; color: var(--x-text-secondary); font-family: var(--x-mono); letter-spacing: 0.5px;">AUDIO DROP</span>
      </div>
    ` : '';

    const liveTenure = drop.authorJoinedAtMs ? this.calculateUserRankAndTenure(drop.authorJoinedAtMs) : null;
    const tenureBadgeLabel = (liveTenure && liveTenure.shortBadge) || drop.authorTenure || '';
    const tenureTierClass = (liveTenure && liveTenure.tenureClass) || (drop.authorTenure && /^([5-9]|\d{2})Y/i.test(drop.authorTenure) ? 'tenure-tier-5y-plus' : /^4Y/i.test(drop.authorTenure || '') ? 'tenure-tier-4y' : /^3Y/i.test(drop.authorTenure || '') ? 'tenure-tier-3y' : /^2Y/i.test(drop.authorTenure || '') ? 'tenure-tier-2y' : /^1Y/i.test(drop.authorTenure || '') ? 'tenure-tier-1y' : '');
    const tenureBadgeIcon = (liveTenure && liveTenure.badgeIcon) || 'fa-shield-halved';
    const authorTenureBadge = tenureBadgeLabel ? `<span class="x-drop-tenure-chip ${tenureTierClass}" title="NEXCHAT Member Tenure"><i class="fa-solid ${tenureBadgeIcon}"></i> ${this.escapeHtml(tenureBadgeLabel)}</span>` : '';
    const authorLocationBadge = (!geoBadgeHtml && drop.authorLocation) ? `<span class="x-drop-location-chip" title="Location"><i class="fa-solid fa-location-dot"></i> ${this.escapeHtml(drop.authorLocation)}</span>` : '';

    const safeDropId = this.escapeHtml(String(drop.id ?? ''));
    const safeRepliesCount = this.escapeHtml(String(drop.repliesCount || 0));
    const safeEchoesCount = this.escapeHtml(String(drop.echoesCount || drop.repostsCount || (Array.isArray(drop.echoes) ? drop.echoes.length : 0)));
    const safeLikesCount = this.escapeHtml(String(drop.signalsCount || drop.likesCount || (Array.isArray(drop.likes) ? drop.likes.length : 0)));
    const safeViewsCount = this.escapeHtml(String(drop.viewsCount || (drop.likesCount ? drop.likesCount * 4 + 18 : '84')));
    const metaBadgesHtml = (authorTenureBadge || authorLocationBadge || ttlBadge || geoBadgeHtml)
      ? `<div class="x-drop-meta-badges">${authorTenureBadge}${authorLocationBadge}${ttlBadge}${geoBadgeHtml}</div>`
      : '';

    card.innerHTML = `
      <div class="x-drop-avatar-col">
        <div class="x-avatar-wrap">
          <img src="${safeAvatar}" alt="${safeAuthor}" class="x-drop-avatar" loading="lazy" decoding="async" onerror="this.src='logo.jpg'" />
          <div class="x-avatar-status-beacon"></div>
        </div>
      </div>

      <div class="x-drop-main-col">
        <div class="x-drop-header">
          <div class="x-drop-author-info">
            <span class="x-drop-author-name">${safeAuthor}</span>
            <i class="fa-solid fa-circle-check x-drop-verified" title="Verified Cyber Node"></i>
            <span class="x-drop-author-handle">@${safeHandle}</span>
            <span class="x-drop-dot">&middot;</span>
            <span class="x-drop-time">${timeStr}</span>
          </div>
          <button type="button" class="x-drop-more-btn global-drop-card-more-btn" data-drop-id="${safeDropId}" title="More options" aria-label="More options">
            <i class="fa-solid fa-ellipsis"></i>
          </button>
        </div>
        ${metaBadgesHtml}

        ${formattedContent ? `<div class="x-drop-text">${formattedContent}</div>` : ''}
        ${mediaHtml}
        ${pollHtml}
        ${codeHtml}
        ${voiceHtml}

        <!-- X Action Row (Comment, Retweet, Like, Views, Bookmark, Share) -->
        <div class="x-action-row x-drop-actions">
          <button type="button" class="x-action-btn x-action-reply global-drop-action-btn discuss" data-drop-id="${safeDropId}" title="Replies" aria-label="Replies: ${safeRepliesCount}">
            <div class="x-action-icon-circle">
              <i class="fa-regular fa-comment"></i>
            </div>
            <span class="x-action-count reply-count">${safeRepliesCount}</span>
          </button>

          <button type="button" class="x-action-btn x-action-echo global-drop-action-btn echo ${isEchoed ? 'active' : ''}" data-drop-id="${safeDropId}" title="Reposts" aria-pressed="${isEchoed ? 'true' : 'false'}" aria-label="Reposts: ${safeEchoesCount}">
            <div class="x-action-icon-circle">
              <i class="fa-solid fa-retweet"></i>
            </div>
            <span class="x-action-count echo-count">${safeEchoesCount}</span>
          </button>

          <button type="button" class="x-action-btn x-action-like global-drop-action-btn signal ${isSignaled ? 'active' : ''}" data-drop-id="${safeDropId}" title="Likes" aria-pressed="${isSignaled ? 'true' : 'false'}" aria-label="Likes: ${safeLikesCount}">
            <div class="x-action-icon-circle">
              <i class="${isSignaled ? 'fa-solid fa-heart' : 'fa-regular fa-heart'}"></i>
            </div>
            <span class="x-action-count signal-count">${safeLikesCount}</span>
          </button>

          <button type="button" class="x-action-btn x-action-views" data-drop-id="${safeDropId}" title="Views" aria-label="Views: ${safeViewsCount}">
            <div class="x-action-icon-circle">
              <i class="fa-solid fa-chart-simple"></i>
            </div>
            <span class="x-action-count">${safeViewsCount}</span>
          </button>

          <div class="x-action-group-right">
            <button type="button" class="x-action-btn x-action-bookmark global-drop-action-btn bookmark ${isBookmarked ? 'active' : ''}" data-drop-id="${safeDropId}" title="Bookmark" aria-pressed="${isBookmarked ? 'true' : 'false'}" aria-label="Bookmark">
              <div class="x-action-icon-circle">
                <i class="${isBookmarked ? 'fa-solid fa-bookmark' : 'fa-regular fa-bookmark'}"></i>
              </div>
            </button>
            <button type="button" class="x-action-btn x-action-share global-drop-action-btn forward" data-drop-id="${safeDropId}" title="Share" aria-label="Share">
              <div class="x-action-icon-circle">
                <i class="fa-solid fa-arrow-up-from-bracket"></i>
              </div>
            </button>
          </div>
        </div>
      </div>
    `;

    card.querySelector('.x-drop-avatar-col')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.openUserProfile(drop.authorId || drop.userId, {
        name: drop.authorName,
        handle: drop.authorHandle,
        photo: drop.authorPhoto
      });
    });
    card.querySelector('.x-drop-author-name')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.openUserProfile(drop.authorId || drop.userId, {
        name: drop.authorName,
        handle: drop.authorHandle,
        photo: drop.authorPhoto
      });
    });
    card.querySelector('.x-drop-author-handle')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.openUserProfile(drop.authorId || drop.userId, {
        name: drop.authorName,
        handle: drop.authorHandle,
        photo: drop.authorPhoto
      });
    });

    card.style.cursor = 'pointer';
    card.addEventListener('click', (e) => {
      if (e.target.closest('button, a, video, audio, input, textarea, select, .x-action-btn, .x-drop-geo-badge, .global-drop-card-more-btn, .x-drop-code-box, .x-drop-code-expand-btn, .x-drop-code-copy-btn, .x-media-cell, .x-media-grid, .x-poll-card, .x-spoiler-overlay, .x-spoiler-reveal-btn, .x-spoiler-hide-btn, .x-media-error-fallback, .x-video-error-fallback, .x-media-expand-btn, .x-media-alt-badge')) {
        return;
      }
      this._recordDropHistoryOnce(drop.id);
      this.openRepliesDrawer(drop);
    });

    this.bindCardActions(card, drop);
    this.hydrateDropMedia(card);
    return card;
  }

  _isVideoFile(file) {
    if (!file) return false;
    const mime = String(file.type || '').trim().toLowerCase();
    const name = String(file.name || '').trim();
    return Boolean(
      mime.startsWith('video/') ||
      mime === 'application/mp4' ||
      mime === 'application/x-mpegurl' ||
      mime === 'application/vnd.apple.mpegurl' ||
      VIDEO_EXTENSIONS_RE.test(name) ||
      isVideoCandidate(file)
    );
  }

  _isVideoMediaUrl(url, item, drop) {
    return isVideoMediaUrl(url, item, drop);
  }

  _withVideoPosterHint(url) {
    return withVideoPosterHint(url);
  }

  ensureAuditPolishStyles() {
    // Handled cleanly by css/global-drop.css (no conflicting inline style injection)
  }

  renderImageFallbackCard(cell, img, rawUrl) {
    if (!cell || cell.querySelector('.x-media-error-fallback')) return;
    cell.classList.remove('is-loading');
    if (img) img.style.display = 'none';

    const errBox = document.createElement('div');
    errBox.className = 'x-media-error-fallback';
    errBox.setAttribute('role', 'status');
    errBox.innerHTML = `
      <div class="x-video-fallback-icon"><i class="fa-regular fa-image"></i></div>
      <div class="x-video-fallback-copy">
        <strong>Image Unavailable</strong>
        <span>Could not load attachment.</span>
      </div>
      <button type="button" class="x-media-retry-btn">
        <i class="fa-solid fa-rotate-right"></i> Retry Image
      </button>
    `;

    errBox.querySelector('.x-media-retry-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      errBox.remove();
      if (img) {
        cell.classList.add('is-loading');
        img.style.display = '';
        const src = rawUrl || img.getAttribute('data-orig-src') || img.src;
        if (/^https?:\/\//i.test(src)) {
          const sep = src.includes('?') ? '&' : '?';
          img.src = `${src}${sep}_r=${Date.now()}`;
        } else {
          img.src = src;
        }
      }
    });

    cell.appendChild(errBox);
  }

  renderVideoFallbackCard(cell, video, playOverlay, titleText = 'Stream Unavailable', startStallTimer = null) {
    if (!cell) return;
    if (playOverlay) playOverlay.style.display = 'none';
    const buffBadge = cell.querySelector('.x-video-buffering-badge');
    if (buffBadge) buffBadge.style.display = 'none';
    if (video) video.style.display = 'none';

    if (cell.querySelector('.x-video-error-fallback')) return;

    const errBox = document.createElement('div');
    errBox.className = 'x-video-error-fallback';
    errBox.setAttribute('role', 'status');
    errBox.innerHTML = `
      <div class="x-video-fallback-icon"><i class="fa-solid fa-film"></i></div>
      <div class="x-video-fallback-copy">
        <strong>${this.escapeHtml(titleText)}</strong>
        <span>Video stream unavailable or network interrupted.</span>
      </div>
      <button type="button" class="x-video-retry-btn">
        <i class="fa-solid fa-rotate-right"></i> Retry Stream
      </button>
    `;

    errBox.querySelector('.x-video-retry-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      errBox.remove();
      if (playOverlay) playOverlay.style.display = '';
      if (video) {
        video.style.display = '';
        if (typeof startStallTimer === 'function') startStallTimer();
        try {
          video.load();
          video.play().catch(() => {});
        } catch (_) {}
      }
    });

    cell.appendChild(errBox);
  }

  _pauseOtherFeedVideos(activeVideo) {
    document.querySelectorAll('#globalDropStreamList video, #globalDropThreadParent video, #globalDropProfileStream video').forEach((v) => {
      if (v && v !== activeVideo && !v.paused) {
        try { v.pause(); } catch (_) {}
      }
    });
    if (this.currentAudio && !this.currentAudio.paused) {
      try {
        this.currentAudio.pause();
        if (this.currentAudioBtn) this.currentAudioBtn.innerHTML = '<i class="fa-solid fa-play"></i>';
      } catch (_) {}
    }
  }

  _openDropLightboxForCell(cell) {
    if (!cell) return;
    const grid = cell.closest('.x-media-grid');
    if (grid && grid.classList.contains('is-spoiler') && grid.dataset.spoilerRevealed === 'false') {
      return;
    }
    const dropId = cell.getAttribute('data-drop-id') || cell.closest('.global-drop-card')?.dataset?.dropId;
    const drop = this._findDropById(dropId);
    const startIndex = Math.max(0, parseInt(cell.getAttribute('data-media-index') || '0', 10) || 0);

    let items = [];
    if (drop) {
      items = extractDropMediaEntries(drop);
      this._recordDropHistoryOnce(drop.id);
    } else if (grid) {
      items = Array.from(grid.querySelectorAll('.x-media-cell')).map((c) => ({
        url: c.getAttribute('data-media-url') || '',
        rawUrl: c.getAttribute('data-raw-url') || c.getAttribute('data-media-url') || '',
        type: c.classList.contains('is-video-cell') ? 'video' : 'image',
        alt: c.querySelector('img')?.getAttribute('alt') || ''
      })).filter(m => m.url);
    }

    if (!items.length) return;
    this.mediaLightbox.open({
      items,
      startIndex,
      author: drop ? `${drop.authorName || 'Transmitter'} (@${drop.authorHandle || 'node'})` : 'Global Drop Media',
      caption: drop?.content || ''
    });
  }

  hydrateDropVideos(rootEl) {
    this.hydrateDropMedia(rootEl);
  }

  hydrateDropMedia(rootEl) {
    if (!rootEl) return;

    // 1. Hydrate Images (loading shimmer -> smooth reveal + retry fallback + lightbox click)
    rootEl.querySelectorAll('.x-media-cell:not(.is-video-cell)').forEach((cell) => {
      stopTouchSwipePropagation(cell);
      const img = cell.querySelector('img');
      if (!img || cell.dataset.nexDropImageBound === 'true') return;
      cell.dataset.nexDropImageBound = 'true';

      const origSrc = cell.getAttribute('data-media-url') || img.getAttribute('src') || '';
      img.setAttribute('data-orig-src', origSrc);

      const markImageLoaded = () => {
        cell.classList.remove('is-loading');
        cell.classList.add('is-loaded');
        cell.querySelector('.x-media-error-fallback')?.remove();
        if (img.style.display === 'none') img.style.display = '';
      };

      if (img.complete) {
        if (img.naturalWidth > 0) {
          markImageLoaded();
        } else {
          this.renderImageFallbackCard(cell, img, origSrc);
        }
      }

      img.addEventListener('load', markImageLoaded);
      img.addEventListener('error', () => {
        this.renderImageFallbackCard(cell, img, origSrc);
      });

      cell.querySelector('.x-media-alt-badge')?.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this._openDropLightboxForCell(cell);
      });

      cell.addEventListener('click', (e) => {
        if (e.target.closest('button, .x-media-error-fallback, .x-spoiler-overlay')) return;
        const grid = cell.closest('.x-media-grid');
        if (grid && grid.classList.contains('is-spoiler') && grid.dataset.spoilerRevealed === 'false') {
          return;
        }
        e.stopPropagation();
        this._openDropLightboxForCell(cell);
      });
    });

    // 2. Hydrate Videos (feed muted loop via single-video IntersectionObserver; detail keeps controls)
    rootEl.querySelectorAll('.x-media-cell.is-video-cell').forEach((cell) => {
      stopTouchSwipePropagation(cell);
      const video = cell.querySelector('video');
      const playOverlay = cell.querySelector('.x-video-play-overlay-btn');
      const buffBadge = cell.querySelector('.x-video-buffering-badge');
      const expandBtn = cell.querySelector('.x-media-expand-btn');
      const muteBtn = cell.querySelector('.x-video-mute-btn');
      const durationPill = cell.querySelector('.x-video-duration-pill');
      const isFeedVideo = cell.classList.contains('is-feed-video') || video?.classList.contains('x-feed-video-player');
      if (!video || video.dataset.nexDropVideoBound === 'true') return;
      video.dataset.nexDropVideoBound = 'true';
      stopTouchSwipePropagation(video);

      const rawUrl = cell.getAttribute('data-raw-url') || '';
      const dropId = cell.getAttribute('data-drop-id') || '';
      let triedRawFallback = false;
      let stallTimer = null;

      const clearStallTimer = () => {
        if (stallTimer) {
          clearTimeout(stallTimer);
          stallTimer = null;
        }
      };

      const startPlaybackStallTimer = () => {
        clearStallTimer();
        stallTimer = setTimeout(() => {
          if (!video.isConnected || video.paused || video.ended) return;
          if (video.readyState < 2 && video.networkState === 3) {
            this.renderVideoFallbackCard(cell, video, playOverlay, 'Stream Unavailable', startPlaybackStallTimer);
          }
        }, 15000);
      };

      const syncOverlay = () => {
        if (playOverlay) {
          playOverlay.classList.toggle('is-hidden', !video.paused && !video.ended);
        }
      };

      const syncMuteIcon = () => {
        if (!muteBtn) return;
        const ic = muteBtn.querySelector('i');
        if (ic) ic.className = video.muted ? 'fa-solid fa-volume-xmark' : 'fa-solid fa-volume-high';
        muteBtn.setAttribute('aria-pressed', video.muted ? 'false' : 'true');
        muteBtn.title = video.muted ? 'Unmute video' : 'Mute video';
      };

      const togglePlay = () => {
        if (video.paused || video.ended) {
          this._pauseOtherFeedVideos(video);
          this.feedVideoController?.markUserPaused(video, false);
          const p = video.play();
          if (p && typeof p.then === 'function') {
            p.then(syncOverlay).catch(() => {
              video.muted = true;
              syncMuteIcon();
              video.play().then(syncOverlay).catch(() => {});
            });
          } else {
            syncOverlay();
          }
        } else {
          this.feedVideoController?.markUserPaused(video, true);
          video.pause();
          syncOverlay();
        }
      };

      muteBtn?.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        video.muted = !video.muted;
        syncMuteIcon();
        if (!video.muted) {
          this._pauseOtherFeedVideos(video);
          if (video.paused) video.play().catch(() => {});
        }
      });

      video.addEventListener('click', (e) => {
        e.stopPropagation();
        if (isFeedVideo) {
          this._openDropLightboxForCell(cell);
        }
      });

      playOverlay?.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        togglePlay();
      });

      expandBtn?.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this._openDropLightboxForCell(cell);
      });

      cell.querySelector('.x-media-alt-badge')?.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this._openDropLightboxForCell(cell);
      });

      cell.addEventListener('click', (e) => {
        if (e.target.closest('button, .x-video-error-fallback, .x-spoiler-overlay')) return;
        if (isFeedVideo) {
          e.stopPropagation();
          this._openDropLightboxForCell(cell);
          return;
        }
        if (e.target.closest('video')) return;
        const rect = cell.getBoundingClientRect();
        if (e.clientY > rect.bottom - 52) {
          e.stopPropagation();
          return;
        }
        e.stopPropagation();
        togglePlay();
      });

      const markHealthy = () => {
        clearStallTimer();
        if (buffBadge) buffBadge.style.display = 'none';
        cell.querySelector('.x-video-error-fallback')?.remove();
        if (video.style.display === 'none') video.style.display = '';
        if (playOverlay && playOverlay.style.display === 'none') playOverlay.style.display = '';
        syncOverlay();
      };

      video.addEventListener('loadedmetadata', () => {
        clearStallTimer();
        if (durationPill && Number.isFinite(video.duration) && video.duration > 0) {
          durationPill.textContent = formatDurationSeconds(video.duration);
          durationPill.style.display = '';
        }
        if (!cell.style.aspectRatio && !cell.closest('.grid-2, .grid-3, .grid-4') && video.videoWidth > 0 && video.videoHeight > 0) {
          cell.style.aspectRatio = `${video.videoWidth} / ${video.videoHeight}`;
        }
      });
      video.addEventListener('loadeddata', markHealthy);
      video.addEventListener('canplay', markHealthy);
      video.addEventListener('play', () => {
        this._pauseOtherFeedVideos(video);
        if (dropId) this._recordDropHistoryOnce(dropId);
        syncOverlay();
      });
      video.addEventListener('playing', markHealthy);
      video.addEventListener('waiting', () => {
        if (!video.paused && buffBadge) {
          buffBadge.style.display = 'inline-flex';
        }
        if (!video.paused) startPlaybackStallTimer();
      });
      video.addEventListener('pause', () => {
        clearStallTimer();
        if (buffBadge) buffBadge.style.display = 'none';
        syncOverlay();
      });
      video.addEventListener('ended', () => {
        clearStallTimer();
        if (buffBadge) buffBadge.style.display = 'none';
        syncOverlay();
      });
      video.addEventListener('error', () => {
        clearStallTimer();
        if (buffBadge) buffBadge.style.display = 'none';
        if (!triedRawFallback && rawUrl && video.src && !video.src.startsWith(rawUrl)) {
          triedRawFallback = true;
          video.src = withVideoPosterHint(rawUrl);
          return;
        }
        this.renderVideoFallbackCard(cell, video, playOverlay, 'Stream Unavailable', startPlaybackStallTimer);
      });

      if (isFeedVideo) {
        syncMuteIcon();
        this.feedVideoController?.observeVideo(video);
      }

      if (!video.getAttribute('src')) {
        this.renderVideoFallbackCard(cell, video, playOverlay, 'Stream Unavailable', startPlaybackStallTimer);
      }
    });
  }

  buildMediaGridHtml(drop, options = {}) {
    const entries = extractDropMediaEntries(drop).filter(
      entry => entry && typeof entry.url === 'string' && !entry.url.trim().startsWith('blob:')
    );
    if (!entries.length) return '';

    const inFeed = options.inFeed !== false;
    const count = Math.min(entries.length, 4);
    const gridClass = `grid-${count}`;
    const safeDropId = this.escapeHtml(drop.id || '');
    const isSpoiler = Boolean(drop.mediaSpoiler);
    const isRevealed = isSpoiler && this._revealedSpoilers.has(drop.id);

    const cellsHtml = entries.slice(0, 4).map((entry, idx) => {
      const safeAlt = this.escapeHtml(entry.alt || 'Drop Attachment');
      const altBadgeHtml = entry.alt
        ? `<button type="button" class="x-media-alt-badge" title="${safeAlt}" aria-label="Image description: ${safeAlt}">ALT</button>`
        : '';

      let aspectW = entry.width;
      let aspectH = entry.height;
      if (count === 2) {
        aspectW = 4;
        aspectH = 5;
      } else if (!aspectW || !aspectH) {
        if (count === 1) {
          aspectW = entry.type === 'video' ? 16 : 4;
          aspectH = entry.type === 'video' ? 9 : 3;
        } else {
          aspectW = 16;
          aspectH = 9;
        }
      }
      const ratioStyle = `aspect-ratio: ${aspectW} / ${aspectH};`;
      const dimAttrs = (entry.width && entry.height) ? ` width="${entry.width}" height="${entry.height}"` : '';

      if (entry.type === 'video') {
        const safeUrl = this.escapeHtml(entry.url);
        const safeRaw = this.escapeHtml(entry.rawUrl);
        const videoSrc = this.escapeHtml(withVideoPosterHint(entry.url));
        if (inFeed) {
          const durationLabel = entry.duration ? formatDurationSeconds(entry.duration) : '';
          return `
            <div class="x-media-cell global-drop-media-cell is-video-cell is-feed-video" style="${ratioStyle}" data-media-url="${safeUrl}" data-raw-url="${safeRaw}" data-media-index="${idx}" data-drop-id="${safeDropId}">
              <video class="x-feed-video-player" src="${videoSrc}" muted loop playsinline webkit-playsinline preload="metadata"${dimAttrs}></video>
              <span class="x-video-duration-pill"${durationLabel ? '' : ' style="display: none;"'}>${this.escapeHtml(durationLabel)}</span>
              <button type="button" class="x-video-mute-btn" aria-label="Mute or unmute video" aria-pressed="false" title="Unmute video">
                <i class="fa-solid fa-volume-xmark"></i>
              </button>
              <div class="x-video-buffering-badge" style="display: none;">
                <i class="fa-solid fa-circle-notch fa-spin"></i>
                <span>Buffering...</span>
              </div>
              ${altBadgeHtml}
            </div>
          `;
        }
        return `
          <div class="x-media-cell global-drop-media-cell is-video-cell" style="${ratioStyle}" data-media-url="${safeUrl}" data-raw-url="${safeRaw}" data-media-index="${idx}" data-drop-id="${safeDropId}">
            <video src="${videoSrc}" controls preload="metadata" playsinline webkit-playsinline${dimAttrs}></video>
            <button type="button" class="x-video-play-overlay-btn" aria-label="Play video" title="Play video">
              <i class="fa-solid fa-play"></i>
            </button>
            <div class="x-video-buffering-badge" style="display: none;">
              <i class="fa-solid fa-circle-notch fa-spin"></i>
              <span>Buffering...</span>
            </div>
            <button type="button" class="x-media-expand-btn" aria-label="Expand video" title="Expand in Lightbox">
              <i class="fa-solid fa-expand"></i>
            </button>
            ${altBadgeHtml}
          </div>
        `;
      }

      const safeImgUrl = this.escapeHtml(entry.url);
      return `
        <div class="x-media-cell global-drop-media-cell is-loading" style="${ratioStyle}" data-media-url="${safeImgUrl}" data-raw-url="${safeImgUrl}" data-media-index="${idx}" data-drop-id="${safeDropId}">
          <img class="x-media-thumb-poster" src="${safeImgUrl}" alt="${safeAlt}" loading="lazy" decoding="async"${dimAttrs} />
          ${altBadgeHtml}
        </div>
      `;
    }).join('');

    const spoilerClass = isSpoiler ? ' is-spoiler' : '';
    const spoilerAttr = isSpoiler ? ` data-spoiler-revealed="${isRevealed ? 'true' : 'false'}"` : '';
    const spoilerControls = isSpoiler ? `
      <div class="x-spoiler-overlay">
        <div class="x-spoiler-badge-copy">
          <i class="fa-solid fa-eye-slash"></i>
          <span>Spoiler / Sensitive Media</span>
        </div>
        <button type="button" class="x-spoiler-reveal-btn" data-drop-id="${safeDropId}">
          <i class="fa-regular fa-eye"></i>
          <span>Reveal Media</span>
        </button>
      </div>
      <button type="button" class="x-spoiler-hide-btn" data-drop-id="${safeDropId}" title="Blur media again">
        <i class="fa-solid fa-eye-slash"></i>
        <span>Hide</span>
      </button>
    ` : '';

    return `<div class="x-media-grid global-drop-media-grid ${gridClass}${spoilerClass}"${spoilerAttr}>${cellsHtml}${spoilerControls}</div>`;
  }

  _normalizePollViewModel(poll, myUid) {
    if (!poll || !Array.isArray(poll.options) || poll.options.length < 2) return null;
    const options = poll.options.map((opt) => (typeof opt === 'string' ? opt : (opt?.text || opt?.label || String(opt || '')))).slice(0, 20);
    const rawVotes = Array.isArray(poll.votes) ? poll.votes : (Array.isArray(poll.counts) ? poll.counts : []);
    const votes = options.map((opt, idx) => {
      const fromArr = Number(rawVotes[idx]);
      if (Number.isFinite(fromArr) && fromArr >= 0) return fromArr;
      if (typeof poll.options[idx] === 'object' && Number.isFinite(Number(poll.options[idx].votes))) {
        return Math.max(0, Number(poll.options[idx].votes));
      }
      return 0;
    });
    const sumVotes = votes.reduce((a, b) => a + b, 0);
    const totalVotes = Math.max(sumVotes, Number(poll.totalVotes) || 0);
    const safeVoterKey = myUid ? String(myUid).replace(/[./[\]*~]/g, '_') : '';
    let myVoteIndex = null;
    if (poll.voters && typeof poll.voters === 'object' && !Array.isArray(poll.voters)) {
      if (safeVoterKey && poll.voters[safeVoterKey] !== undefined) {
        myVoteIndex = Number(poll.voters[safeVoterKey]);
      } else if (myUid && poll.voters[myUid] !== undefined) {
        myVoteIndex = Number(poll.voters[myUid]);
      }
    }
    if (!Number.isInteger(myVoteIndex) || myVoteIndex < 0 || myVoteIndex >= options.length) {
      myVoteIndex = null;
    }
    const maxVotes = votes.length ? Math.max(...votes) : 0;
    return {
      question: String(poll.question || poll.title || '').trim(),
      options,
      votes,
      totalVotes,
      myVoteIndex,
      maxVotes,
      status: String(poll.status || 'open')
    };
  }

  buildPollHtml(drop, myUid) {
    const vm = this._normalizePollViewModel(drop?.poll, myUid);
    if (!vm) return '';
    const showResults = vm.myVoteIndex !== null || vm.status === 'closed';
    const safeDropId = this.escapeHtml(drop.id || '');
    const questionHtml = vm.question ? `<div class="x-poll-question">${this.escapeHtml(vm.question)}</div>` : '';

    const optionsHtml = vm.options.map((label, idx) => {
      const count = vm.votes[idx] || 0;
      const pct = vm.totalVotes > 0 ? Math.round((count / vm.totalVotes) * 100) : 0;
      const isVoted = vm.myVoteIndex === idx;
      const isWinning = showResults && vm.maxVotes > 0 && count === vm.maxVotes;
      const cls = `x-poll-option-btn${isVoted ? ' is-voted' : ''}${isWinning ? ' is-winning' : ''}`;
      const fillWidth = showResults ? pct : 0;
      const checkIcon = isVoted ? '<i class="fa-solid fa-circle-check"></i>' : '';
      const pctStr = showResults ? `${pct}%` : '';
      return `
        <button type="button" class="${cls}" data-drop-id="${safeDropId}" data-option-index="${idx}" aria-pressed="${isVoted ? 'true' : 'false'}">
          <div class="x-poll-option-fill" style="--poll-pct: ${fillWidth / 100}; width: ${fillWidth}%;"></div>
          <span class="x-poll-option-label">${checkIcon}<span>${this.escapeHtml(label)}</span></span>
          <span class="x-poll-option-pct">${pctStr}</span>
        </button>
      `;
    }).join('');

    const voteLabel = vm.totalVotes === 1 ? '1 vote' : `${this.formatCompactNumber(vm.totalVotes)} votes`;
    const hintLabel = vm.myVoteIndex !== null ? 'Tap another option to change vote' : 'Tap an option to vote';

    return `
      <div class="x-poll-card" data-drop-id="${safeDropId}">
        ${questionHtml}
        <div class="x-poll-options">${optionsHtml}</div>
        <div class="x-poll-footer">
          <span class="x-poll-total">${voteLabel}</span>
          <span>${hintLabel}</span>
        </div>
      </div>
    `;
  }

  _patchPollElement(pollCardEl, drop, myUid) {
    if (!pollCardEl || !drop?.poll) return;
    const vm = this._normalizePollViewModel(drop.poll, myUid);
    if (!vm) return;
    const showResults = vm.myVoteIndex !== null || vm.status === 'closed';
    const optionBtns = pollCardEl.querySelectorAll('.x-poll-option-btn');
    if (optionBtns.length !== vm.options.length) {
      const tmp = document.createElement('div');
      tmp.innerHTML = this.buildPollHtml(drop, myUid);
      const nextCard = tmp.firstElementChild;
      if (nextCard) {
        pollCardEl.replaceWith(nextCard);
        this.bindPollActions(nextCard.parentElement, drop);
      }
      return;
    }

    optionBtns.forEach((btn, idx) => {
      const count = vm.votes[idx] || 0;
      const pct = vm.totalVotes > 0 ? Math.round((count / vm.totalVotes) * 100) : 0;
      const isVoted = vm.myVoteIndex === idx;
      const isWinning = showResults && vm.maxVotes > 0 && count === vm.maxVotes;
      btn.classList.toggle('is-voted', isVoted);
      btn.classList.toggle('is-winning', isWinning);
      btn.setAttribute('aria-pressed', isVoted ? 'true' : 'false');

      const fill = btn.querySelector('.x-poll-option-fill');
      if (fill) {
        const nextPct = showResults ? pct : 0;
        fill.style.setProperty('--poll-pct', String(nextPct / 100));
        fill.style.width = `${nextPct}%`;
      }

      const pctEl = btn.querySelector('.x-poll-option-pct');
      if (pctEl) pctEl.textContent = showResults ? `${pct}%` : '';

      const labelWrap = btn.querySelector('.x-poll-option-label');
      if (labelWrap) {
        const existingIcon = labelWrap.querySelector('i');
        if (isVoted && !existingIcon) {
          const ic = document.createElement('i');
          ic.className = 'fa-solid fa-circle-check';
          labelWrap.prepend(ic);
        } else if (!isVoted && existingIcon) {
          existingIcon.remove();
        }
      }
    });

    const totalEl = pollCardEl.querySelector('.x-poll-total');
    if (totalEl) {
      totalEl.textContent = vm.totalVotes === 1 ? '1 vote' : `${this.formatCompactNumber(vm.totalVotes)} votes`;
    }
    const hintEl = pollCardEl.querySelector('.x-poll-footer > span:last-child');
    if (hintEl) {
      hintEl.textContent = vm.myVoteIndex !== null ? 'Tap another option to change vote' : 'Tap an option to vote';
    }
  }

  _syncPollOnCard(card, drop, myUid) {
    if (!card || !drop) return;
    const pollCard = card.querySelector('.x-poll-card');
    const hasPoll = Boolean(drop.poll && Array.isArray(drop.poll.options) && drop.poll.options.length >= 2);
    if (pollCard && hasPoll) {
      this._patchPollElement(pollCard, drop, myUid);
    } else if (!pollCard && hasPoll) {
      const mainCol = card.querySelector('.x-drop-main-col');
      const tmp = document.createElement('div');
      tmp.innerHTML = this.buildPollHtml(drop, myUid);
      const nextPoll = tmp.firstElementChild;
      if (nextPoll && mainCol) {
        const anchor = mainCol.querySelector('.x-drop-code-box, .x-drop-voice-player, .x-action-row');
        if (anchor) mainCol.insertBefore(nextPoll, anchor);
        else mainCol.appendChild(nextPoll);
        this.bindPollActions(card, drop);
      }
    } else if (pollCard && !hasPoll) {
      pollCard.remove();
    }
  }

  bindPollActions(rootEl, drop) {
    if (!rootEl || !drop) return;
    const pollCard = rootEl.querySelector('.x-poll-card');
    if (!pollCard) return;
    stopTouchSwipePropagation(pollCard);

    pollCard.querySelectorAll('.x-poll-option-btn').forEach((btn) => {
      if (btn.dataset.pollVoteBound === 'true') return;
      btn.dataset.pollVoteBound = 'true';
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const optIdx = parseInt(btn.getAttribute('data-option-index') || '0', 10);
        const dropId = btn.getAttribute('data-drop-id') || drop.id;
        this.voteOnDropPoll(dropId, optIdx);
      });
    });
  }

  bindSpoilerActions(rootEl, drop) {
    if (!rootEl || !drop) return;
    const grid = rootEl.querySelector('.x-media-grid.is-spoiler');
    if (!grid) return;

    const applyRevealState = (revealed) => {
      if (revealed) this._revealedSpoilers.add(drop.id);
      else this._revealedSpoilers.delete(drop.id);

      document.querySelectorAll(`[data-drop-id="${drop.id}"] .x-media-grid.is-spoiler, #globalDropThreadParent .x-media-grid.is-spoiler`).forEach((g) => {
        g.setAttribute('data-spoiler-revealed', revealed ? 'true' : 'false');
      });
    };

    const revBtn = grid.querySelector('.x-spoiler-reveal-btn');
    if (revBtn && revBtn.dataset.spoilerBtnBound !== 'true') {
      revBtn.dataset.spoilerBtnBound = 'true';
      revBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        applyRevealState(true);
      });
    }

    const hideBtn = grid.querySelector('.x-spoiler-hide-btn');
    if (hideBtn && hideBtn.dataset.spoilerBtnBound !== 'true') {
      hideBtn.dataset.spoilerBtnBound = 'true';
      hideBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        applyRevealState(false);
      });
    }
  }

  async voteOnDropPoll(dropId, optionIndex) {
    if (!dropId || !Number.isInteger(optionIndex) || optionIndex < 0) return;
    let uid = await this.ensureAuthenticatedUid();
    if (!auth?.currentUser?.uid) {
      if (window.showNotif) window.showNotif('Please wait for sign-in session to finish connecting, then retry.', 'warning');
      return;
    }
    const safeVoterKey = String(uid).replace(/[./[\]*~]/g, '_');
    const drop = this._findDropById(dropId);
    if (!drop || !drop.poll || !Array.isArray(drop.poll.options)) return;
    if (optionIndex >= drop.poll.options.length) return;

    this._recordDropHistoryOnce(dropId);

    const buildSanitizedNextPoll = (sourcePoll) => {
      const options = sourcePoll.options.map(o => (typeof o === 'string' ? o : (o?.text || o?.label || String(o || '')))).slice(0, 20);
      const baseVotes = Array.isArray(sourcePoll.votes)
        ? sourcePoll.votes
        : (Array.isArray(sourcePoll.counts) ? sourcePoll.counts : []);
      const votes = options.map((_, i) => Math.max(0, Number(baseVotes[i]) || 0));
      const voters = (sourcePoll.voters && typeof sourcePoll.voters === 'object' && !Array.isArray(sourcePoll.voters))
        ? { ...sourcePoll.voters }
        : {};
      const prevVote = voters[safeVoterKey] !== undefined ? Number(voters[safeVoterKey]) : null;
      if (prevVote !== null && Number.isInteger(prevVote) && prevVote >= 0 && prevVote < votes.length) {
        if (prevVote === optionIndex) {
          return null; // Already voted for this option
        }
        votes[prevVote] = Math.max(0, votes[prevVote] - 1);
      }
      votes[optionIndex] = (votes[optionIndex] || 0) + 1;
      voters[safeVoterKey] = optionIndex;
      const totalVotes = votes.reduce((a, b) => a + b, 0);

      // Strictly only allowed keys per firestore.rules isValidStatusPoll
      const sanitized = {
        pollId: String(sourcePoll.pollId || `poll_${dropId}`).slice(0, 128),
        question: String(sourcePoll.question || sourcePoll.title || '').slice(0, 500),
        options,
        votes,
        counts: [...votes],
        voters,
        totalVotes,
        status: String(sourcePoll.status || 'open').slice(0, 50)
      };
      if (sourcePoll.title) sanitized.title = String(sourcePoll.title).slice(0, 500);
      return sanitized;
    };

    const previousPoll = JSON.parse(JSON.stringify(drop.poll));
    const optimisticPoll = buildSanitizedNextPoll(previousPoll);
    if (!optimisticPoll) {
      if (window.showNotif) window.showNotif('Vote recorded for this option', 'info', 1400);
      return;
    }

    const applyPollLocally = (nextPollObj) => {
      [this.cachedDrops, this.cachedProfileDrops, this.cachedProfileReposts].forEach((pool) => {
        if (!Array.isArray(pool)) return;
        const item = pool.find(d => d && d.id === dropId);
        if (item) item.poll = nextPollObj;
      });
      if (this.currentReplyDrop && this.currentReplyDrop.id === dropId) {
        this.currentReplyDrop.poll = nextPollObj;
      }
      const myUid = this.getUID() || uid;
      document.querySelectorAll(`.x-poll-card[data-drop-id="${dropId}"]`).forEach((pollEl) => {
        this._patchPollElement(pollEl, { id: dropId, poll: nextPollObj }, myUid);
      });
    };

    applyPollLocally(optimisticPoll);

    if (!db) return;
    try {
      const dropRef = doc(db, 'global_drops', dropId);
      const committedPoll = await runTransaction(db, async (tx) => {
        const snap = await tx.get(dropRef);
        if (!snap.exists()) return optimisticPoll;
        const liveData = snap.data() || {};
        if (!liveData.poll || !Array.isArray(liveData.poll.options)) return optimisticPoll;
        const nextPoll = buildSanitizedNextPoll(liveData.poll);
        if (!nextPoll) return liveData.poll;
        tx.update(dropRef, { poll: nextPoll });
        return nextPoll;
      });
      if (committedPoll) {
        applyPollLocally(committedPoll);
      }
    } catch (err) {
      console.warn('[GLOBAL DROP] Poll transaction notice:', err);
      if (err?.code === 'permission-denied') {
        applyPollLocally(previousPoll);
        if (window.showNotif) window.showNotif('Unable to submit poll vote right now', 'error');
      }
    }
  }

  _decodeCodeUri(encoded) {
    if (!encoded) return '';
    try {
      return decodeURIComponent(encoded);
    } catch (_) {
      return String(encoded);
    }
  }

  async _copyTextToClipboard(text) {
    const value = String(text ?? '');
    if (!value) return false;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(value);
        return true;
      } catch (_) {}
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = value;
      ta.setAttribute('readonly', 'true');
      ta.style.position = 'fixed';
      ta.style.top = '-9999px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const copied = document.execCommand('copy');
      ta.remove();
      return Boolean(copied);
    } catch (_) {
      return false;
    }
  }

  _isCodeReaderOpen() {
    const modal = document.getElementById('globalDropCodeReaderModal');
    if (!modal || !modal.isConnected) return false;
    if (modal.hidden || modal.hasAttribute('inert') || modal.getAttribute('aria-hidden') === 'true') return false;
    if (modal.style.display === 'none') return false;
    return modal.classList.contains('is-open') || modal.style.display === 'flex';
  }

  _syncCodeReaderTheme(modal) {
    if (!modal) return;
    const container = document.getElementById('globalDropContainer');
    const isLight = Boolean(
      document.body.classList.contains('light-mode') ||
      document.body.classList.contains('light-theme') ||
      container?.classList.contains('light-mode') ||
      container?.classList.contains('light-theme')
    );
    modal.classList.toggle('light-mode', isLight);
    modal.classList.toggle('light-theme', isLight);
    modal.classList.toggle('dark-mode', !isLight);
    modal.classList.toggle('dark-theme', !isLight);
  }

  _setCodeReaderZoom(nextZoom) {
    const clamped = Math.min(2.4, Math.max(0.8, Math.round(Number(nextZoom || 1) * 100) / 100));
    this._codeReaderZoom = clamped;
    const surface = document.getElementById('gdCodeReaderSurface');
    const zoomOutBtn = document.getElementById('gdCodeReaderZoomOutBtn');
    const zoomInBtn = document.getElementById('gdCodeReaderZoomInBtn');
    const zoomResetBtn = document.getElementById('gdCodeReaderZoomResetBtn');
    if (surface) {
      surface.style.setProperty('--gd-code-zoom', String(clamped));
    }
    if (zoomResetBtn) {
      zoomResetBtn.textContent = `${clamped.toFixed(1)}x`;
      zoomResetBtn.setAttribute('aria-label', `Reset zoom, currently ${clamped.toFixed(1)}x`);
    }
    if (zoomOutBtn) zoomOutBtn.disabled = clamped <= 0.805;
    if (zoomInBtn) zoomInBtn.disabled = clamped >= 2.395;
  }

  _toggleCodeReaderWrap(forceState) {
    const next = typeof forceState === 'boolean' ? forceState : !this._codeReaderWrapped;
    this._codeReaderWrapped = next;
    const viewport = document.getElementById('gdCodeReaderViewport');
    const wrapBtn = document.getElementById('gdCodeReaderWrapBtn');
    if (viewport) viewport.classList.toggle('is-wrapped', next);
    if (wrapBtn) {
      wrapBtn.classList.toggle('active', next);
      wrapBtn.setAttribute('aria-pressed', next ? 'true' : 'false');
    }
  }

  _renderCodeReaderLines(codeText) {
    const surface = document.getElementById('gdCodeReaderSurface');
    if (!surface) return;
    const lines = String(codeText || '').replace(/\r\n/g, '\n').split('\n');
    const digits = Math.max(2, String(lines.length).length);
    surface.style.setProperty('--gd-ln-width', `${digits + 1.4}ch`);

    const frag = document.createDocumentFragment();
    for (let i = 0; i < lines.length; i++) {
      const row = document.createElement('div');
      row.className = 'x-code-reader-line';
      const ln = document.createElement('span');
      ln.className = 'x-code-reader-ln';
      ln.textContent = String(i + 1);
      const codeEl = document.createElement('span');
      codeEl.className = 'x-code-reader-code';
      codeEl.textContent = lines[i].length ? lines[i] : ' ';
      row.appendChild(ln);
      row.appendChild(codeEl);
      frag.appendChild(row);
    }
    surface.textContent = '';
    surface.appendChild(frag);
    return lines.length;
  }

  ensureCodeReaderModal() {
    let modal = document.getElementById('globalDropCodeReaderModal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'globalDropCodeReaderModal';
      modal.className = 'x-code-reader-overlay';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-labelledby', 'gdCodeReaderTitle');
      modal.setAttribute('aria-hidden', 'true');
      modal.style.display = 'none';
      modal.innerHTML = `
        <div class="x-code-reader-backdrop" id="gdCodeReaderBackdrop"></div>
        <div class="x-code-reader-sheet">
          <div class="x-code-reader-header">
            <div class="x-code-reader-title-wrap">
              <div class="x-code-reader-badge-icon" aria-hidden="true">
                <i class="fa-solid fa-code"></i>
              </div>
              <div class="x-code-reader-meta-col">
                <h3 class="x-code-reader-title" id="gdCodeReaderTitle">Code Reader</h3>
                <span class="x-code-reader-subtitle" id="gdCodeReaderSubtitle">0 lines</span>
              </div>
            </div>
            <div class="x-code-reader-header-actions">
              <button type="button" class="x-code-reader-tool-btn" id="gdCodeReaderCopyBtn" title="Copy code snippet" aria-label="Copy code snippet">
                <i class="fa-regular fa-copy"></i>
                <span>Copy</span>
              </button>
              <button type="button" class="x-code-reader-tool-btn x-code-reader-close-btn" id="gdCodeReaderCloseBtn" title="Close Code Reader" aria-label="Close Code Reader">
                <i class="fa-solid fa-xmark"></i>
              </button>
            </div>
          </div>
          <div class="x-code-reader-toolbar">
            <div class="x-code-reader-zoom-group" role="group" aria-label="Code zoom controls">
              <button type="button" class="x-code-reader-tool-btn" id="gdCodeReaderZoomOutBtn" title="Zoom out" aria-label="Zoom out">
                <i class="fa-solid fa-minus"></i>
              </button>
              <button type="button" class="x-code-reader-tool-btn x-code-reader-zoom-label" id="gdCodeReaderZoomResetBtn" title="Reset zoom to 1.0x" aria-label="Reset zoom, currently 1.0x">1.0x</button>
              <button type="button" class="x-code-reader-tool-btn" id="gdCodeReaderZoomInBtn" title="Zoom in" aria-label="Zoom in">
                <i class="fa-solid fa-plus"></i>
              </button>
            </div>
            <span class="x-code-reader-hint">Pinch or double-tap to zoom</span>
            <button type="button" class="x-code-reader-tool-btn" id="gdCodeReaderWrapBtn" aria-pressed="false" title="Toggle word wrap" aria-label="Toggle word wrap">
              <i class="fa-solid fa-align-left"></i>
              <span>Wrap</span>
            </button>
          </div>
          <div class="x-code-reader-viewport" id="gdCodeReaderViewport">
            <div class="x-code-reader-surface" id="gdCodeReaderSurface"></div>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
    }

    if (modal.dataset.gdCodeReaderBound !== 'true') {
      modal.dataset.gdCodeReaderBound = 'true';
      stopTouchSwipePropagation(modal);

      const backdrop = modal.querySelector('#gdCodeReaderBackdrop');
      const closeBtn = modal.querySelector('#gdCodeReaderCloseBtn');
      const copyBtn = modal.querySelector('#gdCodeReaderCopyBtn');
      const zoomOutBtn = modal.querySelector('#gdCodeReaderZoomOutBtn');
      const zoomInBtn = modal.querySelector('#gdCodeReaderZoomInBtn');
      const zoomResetBtn = modal.querySelector('#gdCodeReaderZoomResetBtn');
      const wrapBtn = modal.querySelector('#gdCodeReaderWrapBtn');
      const viewport = modal.querySelector('#gdCodeReaderViewport');

      backdrop?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.closeCodeReader();
      });
      closeBtn?.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.closeCodeReader();
      });
      zoomOutBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        this._setCodeReaderZoom((this._codeReaderZoom || 1) - 0.2);
      });
      zoomInBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        this._setCodeReaderZoom((this._codeReaderZoom || 1) + 0.2);
      });
      zoomResetBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        this._setCodeReaderZoom(1.0);
      });
      wrapBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        this._toggleCodeReaderWrap();
      });
      copyBtn?.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        const ok = await this._copyTextToClipboard(this._activeCodeReaderText);
        if (ok) {
          copyBtn.classList.add('is-copied');
          copyBtn.innerHTML = '<i class="fa-solid fa-check"></i> <span>Copied</span>';
          if (window.showNotif) window.showNotif('Code snippet copied to clipboard', 'success');
          setTimeout(() => {
            if (!copyBtn.isConnected) return;
            copyBtn.classList.remove('is-copied');
            copyBtn.innerHTML = '<i class="fa-regular fa-copy"></i> <span>Copy</span>';
          }, 1600);
        }
      });

      if (viewport) {
        let pinchStartDist = 0;
        let pinchStartZoom = 1;
        let isPinching = false;
        let lastTapTime = 0;
        let lastTapX = 0;
        let lastTapY = 0;
        let touchStartX = 0;
        let touchStartY = 0;
        let touchMoved = false;

        viewport.addEventListener('dblclick', (e) => {
          e.stopPropagation();
          const targetZoom = (this._codeReaderZoom || 1) < 1.35 ? 1.6 : 1.0;
          this._setCodeReaderZoom(targetZoom);
        });

        viewport.addEventListener('wheel', (e) => {
          if (!e.ctrlKey) return;
          e.preventDefault();
          const delta = -e.deltaY * 0.0025;
          this._setCodeReaderZoom((this._codeReaderZoom || 1) + delta);
        }, { passive: false });

        viewport.addEventListener('touchstart', (e) => {
          if (e.touches.length === 2) {
            isPinching = true;
            touchMoved = true;
            const dx = e.touches[0].clientX - e.touches[1].clientX;
            const dy = e.touches[0].clientY - e.touches[1].clientY;
            pinchStartDist = Math.hypot(dx, dy) || 1;
            pinchStartZoom = this._codeReaderZoom || 1;
          } else if (e.touches.length === 1) {
            isPinching = false;
            touchMoved = false;
            touchStartX = e.touches[0].clientX;
            touchStartY = e.touches[0].clientY;
          }
        }, { passive: true });

        viewport.addEventListener('touchmove', (e) => {
          if (e.touches.length === 2 && pinchStartDist > 0) {
            e.preventDefault();
            isPinching = true;
            const dx = e.touches[0].clientX - e.touches[1].clientX;
            const dy = e.touches[0].clientY - e.touches[1].clientY;
            const dist = Math.hypot(dx, dy) || pinchStartDist;
            this._setCodeReaderZoom(pinchStartZoom * (dist / pinchStartDist));
          } else if (e.touches.length === 1 && !isPinching) {
            const dx = Math.abs(e.touches[0].clientX - touchStartX);
            const dy = Math.abs(e.touches[0].clientY - touchStartY);
            if (dx > 14 || dy > 14) touchMoved = true;
          }
        }, { passive: false });

        viewport.addEventListener('touchend', (e) => {
          if (e.touches.length < 2) {
            pinchStartDist = 0;
          }
          if (isPinching) {
            if (e.touches.length === 0) isPinching = false;
            lastTapTime = 0;
            return;
          }
          if (e.changedTouches.length === 1 && !touchMoved) {
            const now = Date.now();
            const tx = e.changedTouches[0].clientX;
            const ty = e.changedTouches[0].clientY;
            if (now - lastTapTime < 300 && Math.hypot(tx - lastTapX, ty - lastTapY) < 32) {
              lastTapTime = 0;
              const targetZoom = (this._codeReaderZoom || 1) < 1.35 ? 1.6 : 1.0;
              this._setCodeReaderZoom(targetZoom);
            } else {
              lastTapTime = now;
              lastTapX = tx;
              lastTapY = ty;
            }
          }
        }, { passive: true });

        viewport.addEventListener('touchcancel', () => {
          pinchStartDist = 0;
          isPinching = false;
          touchMoved = false;
        }, { passive: true });
      }
    }

    return modal;
  }

  openCodeReader({ code = '', language = 'code' } = {}) {
    const rawCode = String(code ?? '');
    if (!rawCode) return;
    this._bindCodeBoxInteractions();
    const modal = this.ensureCodeReaderModal();
    if (!modal) return;

    this._activeCodeReaderText = rawCode;
    this._activeCodeReaderLang = String(language || 'code').trim() || 'code';

    const titleEl = document.getElementById('gdCodeReaderTitle');
    const subEl = document.getElementById('gdCodeReaderSubtitle');
    const viewport = document.getElementById('gdCodeReaderViewport');

    const lineCount = this._renderCodeReaderLines(rawCode) || 1;
    if (titleEl) titleEl.textContent = `${this._activeCodeReaderLang.toUpperCase()} Snippet`;
    if (subEl) subEl.textContent = `${lineCount} ${lineCount === 1 ? 'line' : 'lines'} | ${rawCode.length} chars`;

    this._setCodeReaderZoom(1.0);
    this._toggleCodeReaderWrap(false);
    this._syncCodeReaderTheme(modal);

    modal.removeAttribute('inert');
    modal.removeAttribute('hidden');
    modal.removeAttribute('aria-hidden');
    delete modal.dataset.nexModalClosed;
    modal.style.display = 'flex';
    modal.classList.add('is-open', 'open');
    if (viewport) {
      viewport.scrollTop = 0;
      viewport.scrollLeft = 0;
    }

    if (typeof window !== 'undefined' && window.history?.pushState && !window.history.state?.nexCodeReader) {
      try {
        window.history.pushState({ nexCodeReader: true }, '');
        this._codeReaderPushedHistory = true;
      } catch (_) {}
    }
  }

  closeCodeReader(options = {}) {
    const modal = document.getElementById('globalDropCodeReaderModal');
    if (modal) {
      modal.dataset.nexModalClosed = 'true';
      modal.classList.remove('is-open', 'open');
      modal.setAttribute('aria-hidden', 'true');
      modal.style.display = 'none';
    }
    const shouldPopHistory = Boolean(
      !options.fromPopstate &&
      this._codeReaderPushedHistory &&
      typeof window !== 'undefined' &&
      window.history?.state?.nexCodeReader
    );
    this._codeReaderPushedHistory = false;
    if (shouldPopHistory) {
      window._nexIgnoreNextViewerPopstate = (window._nexIgnoreNextViewerPopstate || 0) + 1;
      window._nexIgnoreNextThreadPopstate = (window._nexIgnoreNextThreadPopstate || 0) + 1;
      try { window.history.back(); } catch (_) {}
    }
  }

  _bindCodeBoxInteractions() {
    if (!this._codeBoxDelegatedBound && typeof document !== 'undefined') {
      this._codeBoxDelegatedBound = true;

      document.addEventListener('click', async (e) => {
        const copyBtn = e.target.closest('.x-drop-code-copy-btn');
        if (copyBtn) {
          const box = copyBtn.closest('.x-drop-code-box');
          if (!box) return;
          e.preventDefault();
          e.stopPropagation();
          const codeText = box.dataset.codeUri
            ? this._decodeCodeUri(box.dataset.codeUri)
            : (box.querySelector('.x-drop-code-pre code')?.textContent || '');
          const ok = await this._copyTextToClipboard(codeText);
          if (ok) {
            copyBtn.classList.add('is-copied');
            copyBtn.innerHTML = '<i class="fa-solid fa-check"></i> <span>Copied</span>';
            if (window.showNotif) window.showNotif('Code snippet copied to clipboard', 'success');
            setTimeout(() => {
              if (!copyBtn.isConnected) return;
              copyBtn.classList.remove('is-copied');
              copyBtn.innerHTML = '<i class="fa-regular fa-copy"></i> <span>Copy</span>';
            }, 1500);
          }
          return;
        }

        const codeBox = e.target.closest('.x-drop-code-box');
        if (codeBox) {
          e.preventDefault();
          e.stopPropagation();
          const codeText = codeBox.dataset.codeUri
            ? this._decodeCodeUri(codeBox.dataset.codeUri)
            : (codeBox.querySelector('.x-drop-code-pre code')?.textContent || '');
          const lang = codeBox.dataset.codeLang || codeBox.querySelector('.x-drop-code-lang')?.textContent || 'code';
          this.openCodeReader({ code: codeText, language: lang });
        }
      });

      document.addEventListener('keydown', (e) => {
        if (this._isCodeReaderOpen()) {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            this.closeCodeReader();
            return;
          }
          if (e.key === '+' || e.key === '=') {
            e.preventDefault();
            this._setCodeReaderZoom((this._codeReaderZoom || 1) + 0.2);
            return;
          }
          if (e.key === '-' || e.key === '_') {
            e.preventDefault();
            this._setCodeReaderZoom((this._codeReaderZoom || 1) - 0.2);
            return;
          }
          if (e.key === '0') {
            e.preventDefault();
            this._setCodeReaderZoom(1.0);
            return;
          }
        }

        const codeBody = e.target?.closest?.('.x-drop-code-body');
        if (codeBody && (e.key === 'Enter' || e.key === ' ')) {
          const box = codeBody.closest('.x-drop-code-box');
          if (!box) return;
          e.preventDefault();
          e.stopPropagation();
          const codeText = box.dataset.codeUri
            ? this._decodeCodeUri(box.dataset.codeUri)
            : (box.querySelector('.x-drop-code-pre code')?.textContent || '');
          const lang = box.dataset.codeLang || box.querySelector('.x-drop-code-lang')?.textContent || 'code';
          this.openCodeReader({ code: codeText, language: lang });
        }
      });
    }

    if (!this._codeReaderListenersBound && typeof window !== 'undefined') {
      this._codeReaderListenersBound = true;
      window.addEventListener('popstate', () => {
        if (this._isCodeReaderOpen()) {
          window._nexIgnoreNextViewerPopstate = (window._nexIgnoreNextViewerPopstate || 0) + 1;
          window._nexIgnoreNextThreadPopstate = (window._nexIgnoreNextThreadPopstate || 0) + 1;
          this.closeCodeReader({ fromPopstate: true });
        }
      }, true);
    }
  }

  buildCodeBoxHtml(codeSnippet) {
    if (!codeSnippet || !codeSnippet.code) return '';
    const rawCode = String(codeSnippet.code || '');
    const normalizedLines = rawCode.replace(/\r\n/g, '\n').split('\n');
    const lineCount = normalizedLines.length;
    const previewText = normalizedLines.slice(0, 12).join('\n');
    const isClamped = lineCount > 5 || rawCode.length > 220;
    const safeCode = this.escapeHtml(previewText);
    const rawLang = String(codeSnippet.language || 'code').trim() || 'code';
    const lang = this.escapeHtml(rawLang);
    const encodedCode = encodeURIComponent(rawCode).replace(/'/g, '%27');
    const lineBadge = `${lineCount} ${lineCount === 1 ? 'line' : 'lines'}`;

    return `
      <div class="x-drop-code-box global-drop-code-box${isClamped ? ' is-clamped' : ''}" data-code-lang="${lang}" data-code-uri="${encodedCode}" data-code-lines="${lineCount}" role="region" aria-label="${lang} code snippet (${lineBadge})">
        <div class="x-drop-code-header">
          <div class="x-drop-code-title-group">
            <div class="x-drop-code-dots" aria-hidden="true">
              <span class="x-dot-r"></span>
              <span class="x-dot-y"></span>
              <span class="x-dot-g"></span>
            </div>
            <span class="x-drop-code-lang">${lang}</span>
            <span class="x-drop-code-lines">${lineBadge}</span>
          </div>
          <div class="x-drop-code-meta">
            <button type="button" class="x-drop-code-expand-btn" title="Expand and zoom code reader" aria-label="Expand and zoom ${lang} code">
              <i class="fa-solid fa-magnifying-glass-plus"></i>
              <span>Expand / Zoom</span>
            </button>
            <button type="button" class="x-drop-code-copy-btn" title="Copy code snippet" aria-label="Copy ${lang} code">
              <i class="fa-regular fa-copy"></i>
              <span>Copy</span>
            </button>
          </div>
        </div>
        <div class="x-drop-code-body" role="button" tabindex="0" title="Tap to open Zoom Code Reader" aria-label="Open ${lang} code in zoom reader">
          <pre class="x-drop-code-pre"><code>${safeCode}</code></pre>
          <div class="x-drop-code-fade" aria-hidden="true"></div>
        </div>
      </div>
    `;
  }

  bindCardActions(card, drop) {
    this.bindPollActions(card, drop);
    this.bindSpoilerActions(card, drop);

    // 1. Signal / Like
    card.querySelector('.global-drop-action-btn.signal')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this._recordDropHistoryOnce(drop.id);
      this.toggleSignal(drop.id, card);
    });

    // 2. Echo / Retransmit
    card.querySelector('.global-drop-action-btn.echo')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this._recordDropHistoryOnce(drop.id);
      this.toggleEcho(drop.id, card);
    });

    // 3. Discussion / Reply
    card.querySelector('.global-drop-action-btn.discuss')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this._recordDropHistoryOnce(drop.id);
      this.openRepliesDrawer(drop);
    });

    // 4. Forward to Chat
    card.querySelector('.global-drop-action-btn.forward')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this._recordDropHistoryOnce(drop.id);
      this.shareDropToChat(drop);
    });

    // 5. Bookmark
    card.querySelector('.global-drop-action-btn.bookmark')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this._recordDropHistoryOnce(drop.id);
      const btn = card.querySelector('.global-drop-action-btn.bookmark');
      const isNow = this.toggleDropBookmark(drop.id);
      btn.classList.toggle('active', isNow);
      btn.setAttribute('aria-pressed', isNow ? 'true' : 'false');
      const icon = btn.querySelector('i');
      if (icon) {
        icon.className = isNow ? 'fa-solid fa-bookmark' : 'fa-regular fa-bookmark';
      }
      if (window.showNotif) window.showNotif(isNow ? 'Drop saved to Bookmarks' : 'Removed from Bookmarks', 'success');
      if (this.currentMode === 'bookmarks') {
        this.filterAndRenderCachedDrops();
      }
    });

    // 6. Voice playback trigger
    const voiceBtn = card.querySelector('.global-drop-voice-play-btn');
    if (voiceBtn) {
      voiceBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this._recordDropHistoryOnce(drop.id);
        this.playVoiceAudio(voiceBtn, voiceBtn.getAttribute('data-url'));
      });
    }

    // 7. More options (Delete if owner)
    card.querySelector('.global-drop-card-more-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.openDropOptionsMenu(drop);
    });

    // 8. Geo location badge filter click
    card.querySelector('.x-drop-geo-badge')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const city = e.currentTarget.dataset.geoCity;
      if (city) {
        if (this.selectedGeoFilter === city) {
          this.selectedGeoFilter = null;
          if (window.showNotif) window.showNotif('Showing all drops', 'info');
        } else {
          this.selectedGeoFilter = city;
          if (window.showNotif) window.showNotif(`Filtering stream to sector: ${city}`, 'success');
        }
        this.filterAndRenderCachedDrops();
      }
    });
  }

  // ---------------------------------------------------------------------------
  // 6. INTERACTIVE ACTIONS (SIGNAL, ECHO, SHARE)
  // ---------------------------------------------------------------------------
  async toggleSignal(dropId, card) {
    const uid = this.getUID();
    if (!uid) {
      if (window.showNotif) window.showNotif('Please sign in to pulse signals', 'warning');
      return;
    }

    const btn = card.querySelector('.global-drop-action-btn.signal');
    const countEl = btn?.querySelector('.signal-count');
    const icon = btn?.querySelector('i');
    const isActive = btn?.classList.contains('active');
    const existingDrop = this._findDropById(dropId);
    const prevLikesCount = Math.max(0, Number(existingDrop?.likesCount ?? existingDrop?.signalsCount ?? (parseInt(countEl?.textContent || '0', 10) || 0)));

    // Optimistic UI
    const nextActive = !isActive;
    const curCount = countEl ? (parseInt(countEl.textContent || '0', 10) || 0) : prevLikesCount;
    const nextCount = nextActive ? curCount + 1 : Math.max(0, curCount - 1);

    const syncSignalButton = (targetBtn) => {
      if (!targetBtn) return;
      targetBtn.classList.toggle('active', nextActive);
      targetBtn.setAttribute('aria-pressed', nextActive ? 'true' : 'false');
      targetBtn.setAttribute('aria-label', `Likes: ${nextCount}`);
      const targetIcon = targetBtn.querySelector('i');
      if (targetIcon) targetIcon.className = nextActive ? 'fa-solid fa-heart' : 'fa-regular fa-heart';
      const targetCountEl = targetBtn.querySelector('.signal-count, .x-action-count');
      if (targetCountEl) targetCountEl.textContent = String(nextCount);
    };

    syncSignalButton(btn);
    if (dropId) {
      document.querySelectorAll(`.global-drop-card[data-drop-id="${dropId}"] .global-drop-action-btn.signal`).forEach((b) => {
        if (b !== btn) syncSignalButton(b);
      });
    }
    if (this.currentReplyDrop && this.currentReplyDrop.id === dropId) {
      const parentLikeBtn = document.getElementById('threadParentLikeBtn') || document.querySelector('#globalDropThreadParent .global-drop-action-btn.signal');
      if (parentLikeBtn && parentLikeBtn !== btn) syncSignalButton(parentLikeBtn);
      const threadLikesEl = document.getElementById('threadParentLikesCount');
      if (threadLikesEl) threadLikesEl.textContent = String(nextCount);
    }

    [this.cachedDrops, this.cachedProfileDrops, this.cachedProfileReposts].forEach((pool) => {
      if (!Array.isArray(pool)) return;
      const item = pool.find(d => d && d.id === dropId);
      if (!item) return;
      const likesArr = Array.isArray(item.likes) ? [...item.likes] : [];
      if (nextActive && !likesArr.includes(uid)) likesArr.push(uid);
      if (!nextActive) {
        const idx = likesArr.indexOf(uid);
        if (idx >= 0) likesArr.splice(idx, 1);
      }
      item.likes = likesArr;
      item.likesCount = nextCount || likesArr.length;
      item.signalsCount = item.likesCount;
      globalDropAlgo.recordEngagement(item, nextActive ? 'like' : 'unlike');
    });

    try {
      const dropRef = doc(db, 'global_drops', dropId);
      if (!isActive) {
        await updateDoc(dropRef, {
          likes: arrayUnion(uid),
          signalsCount: increment(1),
          likesCount: increment(1)
        });
      } else {
        const patch = { likes: arrayRemove(uid) };
        if (prevLikesCount > 0) {
          patch.signalsCount = increment(-1);
          patch.likesCount = increment(-1);
        } else {
          patch.signalsCount = 0;
          patch.likesCount = 0;
        }
        await updateDoc(dropRef, patch);
      }
    } catch (err) {
      console.error('[GLOBAL DROP] Signal error:', err);
    }
  }

  async toggleEcho(dropId, card) {
    const uid = this.getUID();
    if (!uid) return;

    const btn = card.querySelector('.global-drop-action-btn.echo');
    const countEl = btn?.querySelector('.echo-count');
    const isActive = btn?.classList.contains('active');
    const existingDrop = this._findDropById(dropId);
    const prevEchoCount = Math.max(0, Number(existingDrop?.echoesCount ?? existingDrop?.repostsCount ?? (parseInt(countEl?.textContent || '0', 10) || 0)));

    const nextEchoActive = !isActive;
    if (existingDrop) {
      globalDropAlgo.recordEngagement(existingDrop, nextEchoActive ? 'echo' : 'unecho');
    }
    const curCount = countEl ? (parseInt(countEl.textContent || '0', 10) || 0) : prevEchoCount;
    const nextCount = nextEchoActive ? curCount + 1 : Math.max(0, curCount - 1);

    const syncEchoButton = (targetBtn) => {
      if (!targetBtn) return;
      targetBtn.classList.toggle('active', nextEchoActive);
      targetBtn.setAttribute('aria-pressed', nextEchoActive ? 'true' : 'false');
      targetBtn.setAttribute('aria-label', `Reposts: ${nextCount}`);
      const targetCountEl = targetBtn.querySelector('.echo-count, .x-action-count');
      if (targetCountEl) targetCountEl.textContent = String(nextCount);
    };

    syncEchoButton(btn);
    if (dropId) {
      document.querySelectorAll(`.global-drop-card[data-drop-id="${dropId}"] .global-drop-action-btn.echo`).forEach((b) => {
        if (b !== btn) syncEchoButton(b);
      });
    }
    if (this.currentReplyDrop && this.currentReplyDrop.id === dropId) {
      const parentEchoBtn = document.querySelector('#globalDropThreadParent .global-drop-action-btn.echo');
      if (parentEchoBtn && parentEchoBtn !== btn) syncEchoButton(parentEchoBtn);
      const threadEchoesEl = document.getElementById('threadParentEchoesCount');
      if (threadEchoesEl) threadEchoesEl.textContent = String(nextCount);
    }

    const resharedIds = this.getResharedDropIds();
    const hasLocalReshare = resharedIds.includes(dropId);
    if (nextEchoActive !== hasLocalReshare) {
      this.toggleDropReshared(dropId);
    }
    [this.cachedDrops, this.cachedProfileDrops, this.cachedProfileReposts].forEach((pool) => {
      if (!Array.isArray(pool)) return;
      const item = pool.find(d => d && d.id === dropId);
      if (!item) return;
      const echoesArr = Array.isArray(item.echoes) ? [...item.echoes] : [];
      if (nextEchoActive && !echoesArr.includes(uid)) echoesArr.push(uid);
      if (!nextEchoActive) {
        const idx = echoesArr.indexOf(uid);
        if (idx >= 0) echoesArr.splice(idx, 1);
      }
      item.echoes = echoesArr;
      item.echoesCount = nextCount || echoesArr.length;
      item.repostsCount = item.echoesCount;
    });

    try {
      const dropRef = doc(db, 'global_drops', dropId);
      if (!isActive) {
        await updateDoc(dropRef, {
          echoes: arrayUnion(uid),
          echoesCount: increment(1),
          repostsCount: increment(1)
        });
        if (window.showNotif) window.showNotif('Echoed to your network transmitters!', 'success');
      } else {
        const patch = { echoes: arrayRemove(uid) };
        if (prevEchoCount > 0) {
          patch.echoesCount = increment(-1);
          patch.repostsCount = increment(-1);
        } else {
          patch.echoesCount = 0;
          patch.repostsCount = 0;
        }
        await updateDoc(dropRef, patch);
      }
    } catch (err) {
      console.error('[GLOBAL DROP] Echo error:', err);
    }
  }

  shareDropToChat(drop) {
    const link = buildNexPublicLink({
      type: 'drop',
      id: drop.id,
      name: drop.authorName || 'Global Drop',
      handle: drop.authorHandle || '',
      text: drop.text || '',
      verified: Boolean(drop.authorVerified),
      count: Number(drop.likesCount || 0),
      avatar: drop.authorAvatar || ''
    });
    if (navigator.clipboard) {
      navigator.clipboard.writeText(link);
      if (window.showNotif) window.showNotif('Independent Drop link copied! Share anywhere.', 'success');
    }
  }

  playVoiceAudio(btn, url) {
    if (!url) return;
    if (this.currentAudio && this.currentAudioBtn === btn) {
      if (this.currentAudio.paused) {
        this.currentAudio.play();
        btn.innerHTML = '<i class="fa-solid fa-pause"></i>';
      } else {
        this.currentAudio.pause();
        btn.innerHTML = '<i class="fa-solid fa-play"></i>';
      }
      return;
    }

    if (this.currentAudio) {
      this.currentAudio.pause();
      if (this.currentAudioBtn) this.currentAudioBtn.innerHTML = '<i class="fa-solid fa-play"></i>';
    }

    const audio = new Audio(url);
    this.currentAudio = audio;
    this.currentAudioBtn = btn;
    btn.innerHTML = '<i class="fa-solid fa-pause"></i>';

    audio.onended = () => {
      btn.innerHTML = '<i class="fa-solid fa-play"></i>';
      this.currentAudio = null;
      this.currentAudioBtn = null;
    };

    audio.play().catch(e => console.warn('[GLOBAL DROP] Audio play block:', e));
  }

  openDropOptionsMenu(drop) {
    const myUid = this.getUID();
    const isOwner = (drop.authorId === myUid || drop.userId === myUid);

    const action = confirm(isOwner ? 'Delete this Global Drop from the network?' : 'Copy link to this Drop?');
    if (!action) return;

    if (isOwner) {
      deleteDoc(doc(db, 'global_drops', drop.id))
        .then(() => {
          if (window.showNotif) window.showNotif('Drop purged from the network', 'success');
        })
        .catch(err => console.error('[GLOBAL DROP] Delete error:', err));
    } else {
      const dropLink = buildNexPublicLink({
        type: 'drop',
        id: drop.id,
        name: drop.authorName || 'Global Drop',
        handle: drop.authorHandle || '',
        text: drop.text || '',
        verified: Boolean(drop.authorVerified),
        count: Number(drop.likesCount || 0),
        avatar: drop.authorAvatar || ''
      });
      navigator.clipboard.writeText(dropLink);
      if (window.showNotif) window.showNotif('Drop link copied to clipboard', 'success');
    }
  }

  formatFullTimestamp(ms) {
    if (!ms) return '';
    const date = new Date(ms);
    const time = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true });
    const month = date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
    return `${time} · ${month}`;
  }

  // ---------------------------------------------------------------------------
  // 7. REPLIES & DISCUSSIONS DRAWER (OFFICIAL X THREAD SPECIFICATION)
  // ---------------------------------------------------------------------------
  bindRepliesDrawer() {
    this.threadManager.bind();
    this._repliesDrawerBound = true;
  }

  openRepliesDrawer(drop, focusedReplyId = null, options = {}) {
    if (!drop || !drop.id) return;
    this.currentReplyDrop = drop;
    this._recordDropHistoryOnce(drop?.id);
    this.threadManager.openLayer(drop, focusedReplyId, options);
  }

  closeRepliesDrawer() {
    if (this.threadManager?.isOpen()) {
      this.threadManager.closeDrawer();
      return true;
    }
    return false;
  }

  popThreadLayer() {
    if (this._isCodeReaderOpen()) {
      this.closeCodeReader();
      return true;
    }
    if (this.threadManager?.isOpen()) {
      this.threadManager.popOrClose();
      return true;
    }
    return false;
  }

  // ---------------------------------------------------------------------------
  // 8. MOBILE CYBER-FAB & COMPOSER MODAL SHEET
  // ---------------------------------------------------------------------------
  bindMobileFab() {
    const fab = document.getElementById('globalDropMobileFab');
    const closeBtn = document.getElementById('globalDropCloseComposerBtn');
    const topPostBtn = document.getElementById('globalDropModalTopPostBtn');

    fab?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.openComposerModal();
    });

    closeBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.closeComposerModal();
    });

    topPostBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.transmitDrop();
    });
  }

  openComposerModal() {
    const composer = document.getElementById('globalDropComposer') || document.querySelector('.x-composer');
    if (composer) {
      composer.classList.add('mobile-modal-open');
      const textarea = document.getElementById('globalDropTextarea');
      if (textarea) {
        setTimeout(() => textarea.focus(), 150);
      }
    }
  }

  closeComposerModal() {
    const composer = document.getElementById('globalDropComposer') || document.querySelector('.x-composer');
    if (composer) {
      composer.classList.remove('mobile-modal-open');
    }
  }

  // ---------------------------------------------------------------------------
  // 8B. PROFILE NAVIGATION SIDE DRAWER (EXACT REPLICA FROM IMAGE 2)
  // ---------------------------------------------------------------------------
  bindAccountDrawer() {
    const mobileAvatar = document.getElementById('globalDropMobileHeaderAvatar');
    const mobileAvatarWrap = document.getElementById('globalDropMobileHeaderAvatarWrap') || document.querySelector('.x-mobile-header-avatar');
    const drawer = document.getElementById('globalDropDrawer');
    const overlay = document.getElementById('globalDropDrawerOverlay');
    if (!drawer || !overlay) return;

    // Ensure hidden initially to avoid blocking touch/scroll events
    overlay.style.display = 'none';
    drawer.style.display = 'none';

    // Mount drawer and overlay directly to body to prevent clipping by parent scroll/overflow containers
    if (drawer.parentElement && drawer.parentElement !== document.body) {
      document.body.appendChild(overlay);
      document.body.appendChild(drawer);
    }

    const openDrawer = (e) => {
      if (e) {
        e.preventDefault?.();
        e.stopPropagation?.();
      }
      this.syncDrawerProfile();
      overlay.style.display = 'block';
      drawer.style.display = 'flex';
      drawer.style.visibility = 'visible';
      requestAnimationFrame(() => {
        overlay.classList.add('active');
        drawer.classList.add('open');
      });
    };

    const closeDrawer = (e) => {
      if (e) {
        e.preventDefault?.();
        e.stopPropagation?.();
      }
      overlay.classList.remove('active');
      drawer.classList.remove('open');
      setTimeout(() => {
        if (!drawer.classList.contains('open')) {
          overlay.style.display = 'none';
          drawer.style.display = 'none';
        }
      }, 260);
    };

    // Expose globally for both inline and external invocation
    window.globalDropOpenDrawer = openDrawer;
    window.globalDropCloseDrawer = closeDrawer;
    this.openAccountDrawer = openDrawer;
    this.closeAccountDrawer = closeDrawer;

    // Bind triggers to avatar image and wrapper container (handling click, touchend, pointerup)
    const avatarElements = [mobileAvatar, mobileAvatarWrap].filter(Boolean);
    avatarElements.forEach(el => {
      el.style.cursor = 'pointer';
      el.addEventListener('click', (e) => openDrawer(e));
      el.addEventListener('touchend', (e) => openDrawer(e), { passive: false });
    });

    overlay.addEventListener('click', (e) => closeDrawer(e));
    overlay.addEventListener('touchend', (e) => closeDrawer(e), { passive: false });

    // Header dots button in drawer
    document.getElementById('globalDropDrawerDotsBtn')?.addEventListener('click', () => {
      if (window.showNotif) window.showNotif('Node Identity: Genesis Tier 1 Verified', 'info');
    });

    // Wire drawer navigation items
    document.getElementById('globalDropDrawerProfileLink')?.addEventListener('click', () => {
      closeDrawer();
      this.openUserProfile(this.getUID());
    });

    document.getElementById('globalDropDrawerPremiumLink')?.addEventListener('click', () => {
      closeDrawer();
      if (window.showNotif) window.showNotif('Genesis Tier Active — 100% Unlocked', 'success');
      this.openUserProfile(this.getUID());
    });

    document.getElementById('globalDropDrawerCommunitiesLink')?.addEventListener('click', () => {
      closeDrawer();
      if (typeof window.handleNavigation === 'function') {
        window.handleNavigation('groups');
      }
    });

    document.getElementById('globalDropDrawerBookmarksLink')?.addEventListener('click', () => {
      closeDrawer();
      this.setFeedFilter('bookmarks');
    });

    document.getElementById('globalDropDrawerLovedLink')?.addEventListener('click', () => {
      closeDrawer();
      this.setFeedFilter('loved');
    });

    document.getElementById('globalDropDrawerResharedLink')?.addEventListener('click', () => {
      closeDrawer();
      this.setFeedFilter('reshared');
    });

    document.getElementById('globalDropDrawerHistoryLink')?.addEventListener('click', () => {
      closeDrawer();
      this.setFeedFilter('history');
    });

    document.getElementById('globalDropDrawerListsLink')?.addEventListener('click', () => {
      closeDrawer();
      if (window.broadcastChannelsEngine?.openModal) {
        window.broadcastChannelsEngine.openModal();
      } else if (window.showNotif) {
        window.showNotif('Frequency Channels Active', 'info');
      }
    });

    document.getElementById('globalDropDrawerSpacesLink')?.addEventListener('click', () => {
      closeDrawer();
      if (window.CyberFeatures?.audioSpaces?.show) {
        window.CyberFeatures.audioSpaces.show();
      } else if (window.showNotif) {
        window.showNotif('Quantum Voice Stages Initialized', 'info');
      }
    });

    document.getElementById('globalDropDrawerStudioLink')?.addEventListener('click', () => {
      closeDrawer();
      if (window.cyberFeatureMatrix?.openModal) {
        window.cyberFeatureMatrix.openModal();
      } else if (window.showNotif) {
        window.showNotif('Cyber Matrix Studio Matrix Active', 'info');
      }
    });

    document.getElementById('globalDropDrawerAutomateLink')?.addEventListener('click', () => {
      closeDrawer();
      if (typeof window.openChronexAI === 'function') {
        window.openChronexAI();
      } else if (window.showNotif) {
        window.showNotif('ChronEX Swarm v4.2 Online', 'info');
      }
    });

    document.getElementById('globalDropDrawerSettingsLink')?.addEventListener('click', () => {
      closeDrawer();
      const fab = document.getElementById('globalDropMobileFab');
      if (fab) {
        fab.style.setProperty('display', 'none', 'important');
        fab.classList.add('hidden');
      }
      if (typeof window.openSettingsModal === 'function') {
        window.openSettingsModal();
      } else {
        const m = document.getElementById('settingsModal');
        if (m) m.style.display = 'flex';
      }
    });

    document.getElementById('globalDropDrawerHelpLink')?.addEventListener('click', () => {
      closeDrawer();
      if (window.showNotif) window.showNotif('Protocol Matrix & Docs Loaded', 'info');
    });

    document.getElementById('globalDropDrawerThemeBtn')?.addEventListener('click', (e) => {
      e?.preventDefault?.();
      e?.stopPropagation?.();
      this.toggleTheme();
    });

    document.getElementById('globalDropDrawerFollowingWrap')?.addEventListener('click', () => {
      closeDrawer();
      this.openFollowListModal(this.getUID(), 'following');
    });

    document.getElementById('globalDropDrawerFollowersWrap')?.addEventListener('click', () => {
      closeDrawer();
      this.openFollowListModal(this.getUID(), 'followers');
    });

    // Initial theme sync
    this.syncTheme();
  }

  toggleTheme() {
    const currentTheme = localStorage.getItem('global_drop_theme') || 'dark';
    const nextTheme = currentTheme === 'dark' ? 'light' : 'dark';
    try {
      localStorage.setItem('global_drop_theme', nextTheme);
    } catch (_) {}
    this.syncTheme();
    if (typeof window.showNotif === 'function') {
      window.showNotif(`GlobalDrop ${nextTheme === 'dark' ? 'Dark' : 'Light'} Mode Activated`, 'info', 1800);
    }
  }

  syncTheme() {
    const savedTheme = localStorage.getItem('global_drop_theme') || 'dark';
    const isLight = savedTheme === 'light';
    const drawer = document.getElementById('globalDropDrawer');
    const container = document.getElementById('globalDropContainer');
    const themeBtn = document.getElementById('globalDropDrawerThemeBtn');
    const codeReaderModal = document.getElementById('globalDropCodeReaderModal');

    if (codeReaderModal) {
      this._syncCodeReaderTheme(codeReaderModal);
    }

    if (drawer) {
      drawer.classList.toggle('light-theme', isLight);
      drawer.classList.toggle('light-mode', isLight);
      drawer.classList.toggle('dark-theme', !isLight);
      drawer.classList.toggle('dark-mode', !isLight);
    }
    if (container) {
      container.classList.toggle('light-theme', isLight);
      container.classList.toggle('light-mode', isLight);
      container.classList.toggle('dark-theme', !isLight);
      container.classList.toggle('dark-mode', !isLight);
    }
    if (themeBtn) {
      const icon = themeBtn.querySelector('i');
      if (icon) {
        icon.className = isLight ? 'fa-solid fa-sun' : 'fa-regular fa-moon';
        icon.style.color = isLight ? '#f59e0b' : '#ffd700';
      }
      themeBtn.title = isLight ? 'Switch GlobalDrop to Dark Mode' : 'Switch GlobalDrop to Light Mode';
    }
  }

  syncDrawerProfile() {
    const avatar = document.getElementById('globalDropDrawerAvatar');
    const nameEl = document.getElementById('globalDropDrawerName');
    const handleEl = document.getElementById('globalDropDrawerHandle');
    const followingEl = document.getElementById('globalDropDrawerFollowingCount');
    const followersEl = document.getElementById('globalDropDrawerFollowersCount');

    const currentUser = (typeof auth !== 'undefined' && auth?.currentUser) ? auth.currentUser : null;
    const myUid = this.getUID();
    const myName = localStorage.getItem('nex_display_name') || currentUser?.displayName || this.getUsername() || 'User';
    const myAvatar = this.getAvatar();
    const storedHandle = localStorage.getItem('nex_username');
    const myHandle = '@' + (storedHandle || (currentUser?.email ? currentUser.email.split('@')[0] : 'user_' + (myUid ? myUid.slice(0, 5) : 'node')));

    if (avatar) avatar.src = myAvatar;
    if (nameEl) nameEl.textContent = myName;
    if (handleEl) handleEl.textContent = myHandle;

    const cachedFollowing = Array.isArray(window.myFollowing) ? String(window.myFollowing.length) : (localStorage.getItem('nex_following_count') || '0');
    const cachedFollowers = Array.isArray(window.myFollowers) ? String(window.myFollowers.length) : (localStorage.getItem('nex_followers_count') || '0');
    if (followingEl) followingEl.textContent = cachedFollowing;
    if (followersEl) followersEl.textContent = cachedFollowers;
    if (db && myUid && myUid !== 'guest') {
      getDoc(doc(db, 'users', myUid)).then((snap) => {
        if (!snap.exists()) return;
        const uData = snap.data() || {};
        const fIng = Array.isArray(uData.following) ? uData.following : [];
        const fErs = Array.isArray(uData.followers) ? uData.followers : [];
        window.myFollowing = fIng;
        window.myFollowers = fErs;
        try {
          localStorage.setItem('nex_following_count', String(fIng.length));
          localStorage.setItem('nex_followers_count', String(fErs.length));
        } catch (_) {}
        if (followingEl) followingEl.textContent = this.formatCompactNumber(fIng.length);
        if (followersEl) followersEl.textContent = this.formatCompactNumber(fErs.length);
      }).catch(() => {});
    }

    this.syncTheme();
  }

  setFeedFilter(mode) {
    this.currentMode = mode;
    document.querySelectorAll('.x-timeline-tabs .x-tab-btn').forEach(btn => btn.classList.remove('active'));
    if (typeof this._resetHeaderAutoHide === 'function') {
      this._resetHeaderAutoHide();
    }
    this.filterAndRenderCachedDrops();
    const container = document.getElementById('globalDropContainer') || document.querySelector('.x-timeline-col');
    if (container) container.scrollTop = 0;
  }

  // ---------------------------------------------------------------------------
  // 9. SIDEBAR MODULES (TRENDING & WHO TO FOLLOW)
  // ---------------------------------------------------------------------------
  loadSideWidgets() {
    // 1. Trending Topics (What's happening)
    const trendingList = document.getElementById('globalDropTrendingList');
    if (trendingList) {
      const trendingItems = [
        { category: 'Technology · Trending', tag: '#ChronexAI', count: '48.2K Drops' },
        { category: 'Cyber Security · Trending', tag: '#E2EEProtocol', count: '29.5K Drops' },
        { category: 'Web3 & Quantum · Trending', tag: '#QuantumVault', count: '18.1K Drops' },
        { category: 'Development · Trending', tag: '#ViteArchitecture', count: '14.3K Drops' },
        { category: 'Gaming Hub · Trending', tag: '#CyberCombat', count: '10.8K Drops' }
      ];

      trendingList.innerHTML = trendingItems.map(item => `
        <div class="x-trending-item global-drop-trending-item" data-tag="${item.tag}">
          <span class="x-trending-category">${item.category}</span>
          <span class="x-trending-tag">${item.tag}</span>
          <span class="x-trending-count">${item.count}</span>
        </div>
      `).join('');

      trendingList.querySelectorAll('.x-trending-item').forEach(el => {
        el.addEventListener('click', () => {
          const tag = el.getAttribute('data-tag');
          if (tag) {
            this.currentTopic = tag.replace('#', '').toLowerCase();
            const chip = document.querySelector(`.x-topic-chip[data-topic="${this.currentTopic}"], .global-drop-topic-chip[data-topic="${this.currentTopic}"]`);
            if (chip) chip.click();
            else this.filterAndRenderCachedDrops();
          }
        });
      });
    }

    // 2. Who to follow widget
    const followList = document.getElementById('globalDropFollowList');
    if (followList) {
      const followRecs = [
        { name: 'Chronex AI', handle: 'chronex_ai', avatar: 'logo.jpg' },
        { name: 'NEX Core Enclave', handle: 'nex_core', avatar: 'logo.jpg' },
        { name: 'Sentinel Protocol', handle: 'sentinel_shield', avatar: 'logo.jpg' }
      ];

      followList.innerHTML = followRecs.map(rec => `
        <div class="x-follow-item">
          <div class="x-follow-user-left">
            <img src="${rec.avatar}" alt="${rec.name}" class="x-follow-avatar" onerror="this.src='logo.jpg'" />
            <div class="x-follow-names">
              <span class="x-follow-display-name">${rec.name}</span>
              <span class="x-follow-handle">@${rec.handle}</span>
            </div>
          </div>
          <button type="button" class="x-follow-btn" onclick="this.textContent = this.textContent === 'Follow' ? 'Following' : 'Follow'; if(window.showNotif) window.showNotif('Following @${rec.handle}', 'success');">Follow</button>
        </div>
      `).join('');
    }

    // 3. User rail info update
    this.updateUserRailPill();
  }

  updateUserRailPill() {
    const name = this.getUsername();
    const storedHandle = localStorage.getItem('nex_username');
    const handle = '@' + (storedHandle || name.toLowerCase().replace(/\s+/g, '_'));
    const avatar = this.getAvatar();

    const nameEl = document.getElementById('globalDropNavUserName');
    if (nameEl) nameEl.textContent = name;

    const handleEl = document.getElementById('globalDropNavUserHandle');
    if (handleEl) handleEl.textContent = handle;

    const avatarEl = document.getElementById('globalDropNavUserAvatar');
    if (avatarEl) avatarEl.src = avatar;

    const mobileAvatarEl = document.getElementById('globalDropMobileHeaderAvatar');
    if (mobileAvatarEl) mobileAvatarEl.src = avatar;
  }

  _refreshProfileSurfaces() {
    this.syncDrawerProfile();
    this.updateUserRailPill();
    const avatar = this.getAvatar();
    const composerAvatar = document.getElementById('globalDropComposerAvatar');
    if (composerAvatar) composerAvatar.src = avatar;
    const threadComposerAvatar = document.getElementById('globalDropThreadComposerAvatar');
    if (threadComposerAvatar) threadComposerAvatar.src = avatar;
  }

  bindGlobalEvents() {
    this.mediaLightbox?.bind();
    this.photoStudio?.bind();
    this._bindCodeBoxInteractions();
  }

  // ---------------------------------------------------------------------------
  // HELPERS
  // ---------------------------------------------------------------------------
  formatRelativeTime(ms) {
    if (!ms) return 'now';
    const diff = Math.floor((Date.now() - ms) / 1000);
    if (diff < 60) return 'Just now';
    if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
    return `${Math.floor(diff / 86400)}d ago`;
  }

  formatDropText(text) {
    if (!text) return '';
    let escaped = this.escapeHtml(text);
    // Replace hashtags with links
    escaped = escaped.replace(/(^|\s)(#[a-zA-Z0-9_]+)/g, '$1<a href="javascript:void(0)" class="drop-hashtag" data-hashtag="$2">$2</a>');
    // Replace @mentions with links
    escaped = escaped.replace(/(^|[\s(\[\"'.,!?])@([a-zA-Z0-9_.-]+)/g, '$1<a href="javascript:void(0)" class="drop-mention" data-mention="$2">@$2</a>');
    return escaped;
  }

  escapeHtml(str) {
    if (!str) return '';
    const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' };
    return String(str).replace(/[&<>"']/g, m => map[m]);
  }

  // ---------------------------------------------------------------------------
  // 10. USER-TO-USER PROFILE (OFFICIAL X SPECIFICATION)
  // ---------------------------------------------------------------------------
  initUserProfile() {
    const modal = document.getElementById('globalDropUserProfileModal');
    const backBtn = document.getElementById('globalDropProfileBackBtn');
    const shareBtn = document.getElementById('globalDropProfileShareBtn');
    const tabs = document.querySelectorAll('.x-profile-tab');

    if (!this._mentionDelegatedBound) {
      this._mentionDelegatedBound = true;
      document.addEventListener('click', (ev) => {
        const mentionEl = ev.target?.closest ? ev.target.closest('.drop-mention') : null;
        if (mentionEl) {
          ev.preventDefault();
          ev.stopPropagation();
          const rawHandle = mentionEl.dataset.mention || mentionEl.textContent || '';
          this.openProfileByHandle(rawHandle);
          return;
        }
        const hashEl = ev.target?.closest ? ev.target.closest('.drop-hashtag') : null;
        if (hashEl) {
          ev.preventDefault();
          ev.stopPropagation();
          const tag = (hashEl.dataset.hashtag || hashEl.textContent || '').trim();
          if (tag && typeof this.filterByTopic === 'function') {
            this.filterByTopic(tag);
          } else if (tag) {
            this.switchTopic(tag);
          }
        }
      }, true);
    }

    const closeModal = () => {
      if (modal) modal.style.display = 'none';
      this.currentProfileUid = null;
    };

    backBtn?.addEventListener('click', closeModal);

    modal?.addEventListener('click', (e) => {
      if (e.target === modal) closeModal();
    });

    shareBtn?.addEventListener('click', () => {
      if (!this.currentProfileUid) return;
      const nameEl = document.getElementById('globalDropProfileName');
      const handleEl = document.getElementById('globalDropProfileHandle');
      const url = buildNexPublicLink({
        type: 'profile',
        id: this.currentProfileUid,
        name: nameEl?.textContent || 'Creator',
        handle: handleEl?.textContent || ''
      });
      if (navigator.clipboard) {
        navigator.clipboard.writeText(url);
        if (window.showNotif) window.showNotif('Profile link copied to clipboard', 'success');
      }
    });

    tabs.forEach(tab => {
      tab.addEventListener('click', () => {
        tabs.forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        this.currentProfileTab = tab.getAttribute('data-tab') || 'drops';
        this.renderProfileFilteredDrops();
      });
    });

    const profFollowingWrap = document.getElementById('globalDropProfileFollowingCount')?.closest('.x-profile-stat-item');
    const profFollowersWrap = document.getElementById('globalDropProfileFollowersCount')?.closest('.x-profile-stat-item');
    if (profFollowingWrap) {
      profFollowingWrap.classList.add('is-clickable');
      profFollowingWrap.title = 'View Following list';
      profFollowingWrap.addEventListener('click', () => {
        this.openFollowListModal(this.currentProfileUid || this.getUID(), 'following');
      });
    }
    if (profFollowersWrap) {
      profFollowersWrap.classList.add('is-clickable');
      profFollowersWrap.title = 'View Followers list';
      profFollowersWrap.addEventListener('click', () => {
        this.openFollowListModal(this.currentProfileUid || this.getUID(), 'followers');
      });
    }

    // Profile navigation triggers
    document.getElementById('globalDropNavUserPill')?.addEventListener('click', () => {
      this.openUserProfile(this.getUID());
    });
    // Note: globalDropMobileHeaderAvatar is bound in bindAccountDrawer() to open the navigation drawer
  }

  formatCompactNumber(num) {
    if (!num) return '0';
    if (num >= 1000000) return (num / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
    if (num >= 1000) return (num / 1000).toFixed(1).replace(/\.0$/, '') + 'K';
    return String(num);
  }

  calculateUserRankAndTenure(ms) {
    if (!ms) {
      return {
        tenureText: 'Joined Recently',
        tenureYears: '0',
        rank: 'Novice Operative',
        shortBadge: '< 1mo',
        tenureClass: '',
        badgeIcon: 'fa-shield-halved'
      };
    }
    const diffMs = Date.now() - ms;
    const diffYears = diffMs / (1000 * 60 * 60 * 24 * 365.25);
    const diffMonths = diffMs / (1000 * 60 * 60 * 24 * 30.44);

    let tenureText = '';
    let rank = 'Cyber Operative';
    let shortBadge = '';
    let tenureClass = '';
    let badgeIcon = 'fa-shield-halved';

    if (diffYears >= 5) {
      const y = Math.floor(diffYears);
      tenureText = `${y} yrs on NEXCHAT`;
      rank = `Sovereign Legend (${y}+ Yrs)`;
      shortBadge = `${y}Y+ LEGEND`;
      tenureClass = 'tenure-tier-5y-plus';
      badgeIcon = 'fa-crown';
    } else if (diffYears >= 4) {
      tenureText = `4 yrs on NEXCHAT`;
      rank = `Celestial Elder (4 Yrs)`;
      shortBadge = `4Y CELESTIAL`;
      tenureClass = 'tenure-tier-4y';
      badgeIcon = 'fa-gem';
    } else if (diffYears >= 3) {
      tenureText = `3 yrs on NEXCHAT`;
      rank = `Solar Luminary (3 Yrs)`;
      shortBadge = `3Y LUMINARY`;
      tenureClass = 'tenure-tier-3y';
      badgeIcon = 'fa-sun';
    } else if (diffYears >= 2) {
      tenureText = `2 yrs on NEXCHAT`;
      rank = `Vanguard Pioneer (2 Yrs)`;
      shortBadge = `2Y VANGUARD`;
      tenureClass = 'tenure-tier-2y';
      badgeIcon = 'fa-shield-halved';
    } else if (diffYears >= 1) {
      tenureText = `1 yr on NEXCHAT`;
      rank = `Verified Pioneer (1+ Yr)`;
      shortBadge = `1Y VERIFIED`;
      tenureClass = 'tenure-tier-1y';
      badgeIcon = 'fa-bolt';
    } else if (diffMonths >= 6) {
      const m = Math.floor(diffMonths);
      tenureText = `${m} mos on NEXCHAT`;
      rank = `Senior Transmitter (${m} Mos)`;
      shortBadge = `${m}mo`;
    } else if (diffMonths >= 1) {
      const m = Math.floor(diffMonths);
      tenureText = `${m} mo${m > 1 ? 's' : ''} on NEXCHAT`;
      rank = `Active Transmitter (${m} Mos)`;
      shortBadge = `${m}mo`;
    } else {
      tenureText = 'Joined this month';
      rank = 'New Node Operative';
      shortBadge = '< 1mo';
    }

    const date = new Date(ms);
    const monthYear = date.toLocaleDateString([], { month: 'short', year: 'numeric' });

    return {
      monthYear,
      tenureText: `Joined ${monthYear} \u00B7 ${tenureText}`,
      tenureYears: diffYears.toFixed(1),
      rank,
      shortBadge,
      tenureClass,
      badgeIcon
    };
  }

  formatJoinDateAndTenure(ms) {
    return this.calculateUserRankAndTenure(ms).tenureText;
  }

  async openProfileByHandle(rawHandle) {
    const cleanHandle = String(rawHandle || '').replace(/^@/, '').trim();
    if (!cleanHandle) return;
    const norm = (val) => String(val || '').replace(/^@/, '').trim().toLowerCase().replace(/\s+/g, '_');
    const lowerTarget = norm(cleanHandle);
    const rawLower = cleanHandle.toLowerCase();

    const matchesTarget = (...candidates) => {
      for (const c of candidates) {
        if (!c) continue;
        const s = String(c).replace(/^@/, '').trim().toLowerCase();
        if (s === rawLower || norm(s) === lowerTarget) return true;
      }
      return false;
    };

    // 1. Fast check in loaded drops, profile drops, active thread parent & replies
    const pools = [
      ...(this.currentReplyDrop ? [this.currentReplyDrop] : []),
      ...(Array.isArray(this.currentThreadReplies) ? this.currentThreadReplies : []),
      ...(Array.isArray(this.cachedDrops) ? this.cachedDrops : []),
      ...(Array.isArray(this.cachedProfileDrops) ? this.cachedProfileDrops : []),
      ...(Array.isArray(this.drops) ? this.drops : []),
      ...(Array.isArray(this.allDrops) ? this.allDrops : [])
    ];
    for (const d of pools) {
      const uid = d?.authorId || d?.userId;
      if (uid && matchesTarget(d.authorHandle, d.authorName, d.username, uid)) {
        return this.openUserProfile(uid, {
          name: d.authorName,
          handle: d.authorHandle || cleanHandle,
          photo: d.authorPhoto
        });
      }
    }

    // 1b. Check cached directory / friends list
    if (Array.isArray(this._directoryUsersCache)) {
      for (const u of this._directoryUsersCache) {
        if (u?.uid && matchesTarget(u.handle, u.name, u.uid)) {
          return this.openUserProfile(u.uid, {
            name: u.name || cleanHandle,
            handle: u.handle || cleanHandle,
            photo: u.avatar
          });
        }
      }
    }

    // 2. Check in-memory cached user/contact lists if available
    if (Array.isArray(window.allUsers)) {
      for (const u of window.allUsers) {
        const uid = u?.uid || u?.id;
        if (uid && matchesTarget(u.username, u.displayName, u.name, u.githubUsername, uid)) {
          return this.openUserProfile(uid, {
            name: u.displayName || u.name || u.username || cleanHandle,
            handle: u.username || norm(u.displayName || u.name) || cleanHandle,
            photo: u.profilePic || u.profilePicUrl || u.photoURL
          });
        }
      }
    }

    // 3. Lookup in Firestore — users collection & global_drops & thread replies
    if (db) {
      // 3a. Exact index-free equality checks on users
      const userQueries = [
        query(collection(db, 'users'), where('username', '==', cleanHandle), limit(1)),
        query(collection(db, 'users'), where('username', '==', lowerTarget), limit(1)),
        query(collection(db, 'users'), where('displayName', '==', cleanHandle), limit(1))
      ];
      for (const q of userQueries) {
        try {
          const snap = await getDocs(q);
          if (snap && !snap.empty) {
            const docSnap = snap.docs[0];
            const data = docSnap.data() || {};
            const uid = data.uid || docSnap.id;
            return this.openUserProfile(uid, {
              name: data.displayName || data.name || data.username || cleanHandle,
              handle: data.username || norm(data.displayName || data.name) || cleanHandle,
              photo: data.profilePic || data.profilePicUrl || data.photoURL
            });
          }
        } catch (err) {
          console.warn('[GLOBAL DROP] User query failed:', err?.message || err);
        }
      }

      // 3b. Case-insensitive / underscore-normalized scan on users collection
      try {
        const usersSnap = await getDocs(query(collection(db, 'users'), limit(250)));
        for (const uSnap of usersSnap.docs) {
          const data = uSnap.data() || {};
          const emailPrefix = typeof data.email === 'string' ? data.email.split('@')[0] : '';
          if (matchesTarget(data.username, data.displayName, data.name, data.githubUsername, emailPrefix, uSnap.id)) {
            const uid = data.uid || uSnap.id;
            return this.openUserProfile(uid, {
              name: data.displayName || data.name || data.username || cleanHandle,
              handle: data.username || norm(data.displayName || data.name) || cleanHandle,
              photo: data.profilePic || data.profilePicUrl || data.photoURL
            });
          }
        }
      } catch (err) {
        console.warn('[GLOBAL DROP] Users directory scan failed:', err?.message || err);
      }

      // 3c. global_drops collection: equality queries + createdAtMs/unordered scan
      const dropQueries = [
        query(collection(db, 'global_drops'), where('authorHandle', '==', cleanHandle), limit(1)),
        query(collection(db, 'global_drops'), where('authorHandle', '==', lowerTarget), limit(1)),
        query(collection(db, 'global_drops'), where('authorHandle', '==', '@' + cleanHandle), limit(1))
      ];
      for (const q of dropQueries) {
        try {
          const snap = await getDocs(q);
          if (snap && !snap.empty) {
            const docSnap = snap.docs[0];
            const data = docSnap.data() || {};
            const uid = data.authorId || data.userId;
            if (uid) {
              return this.openUserProfile(uid, {
                name: data.authorName || cleanHandle,
                handle: data.authorHandle || cleanHandle,
                photo: data.authorPhoto
              });
            }
          }
        } catch (err) {
          console.warn('[GLOBAL DROP] Drop query failed:', err?.message || err);
        }
      }

      try {
        const allDropsSnap = await getDocs(query(
          collection(db, 'global_drops'),
          orderBy('createdAtMs', 'desc'),
          limit(100)
        )).catch(() => getDocs(query(collection(db, 'global_drops'), limit(100))));
        for (const dSnap of allDropsSnap.docs) {
          const data = dSnap.data() || {};
          const uid = data.authorId || data.userId;
          if (uid && matchesTarget(data.authorHandle, data.authorName)) {
            return this.openUserProfile(uid, {
              name: data.authorName,
              handle: data.authorHandle || cleanHandle,
              photo: data.authorPhoto
            });
          }
        }
      } catch (err) {
        console.warn('[GLOBAL DROP] Fallback drops scan failed:', err?.message || err);
      }
    }

    if (typeof window.showNotif === 'function') {
      window.showNotif(`User @${cleanHandle} profile not found`, 'info');
    }
  }

  async openUserProfile(targetUid, authorData = {}) {
    if (!targetUid) targetUid = this.getUID();
    this.currentProfileUid = targetUid;
    this.currentProfileTab = 'drops';
    this.cachedProfileReposts = [];
    this._profileRepostsLoadedForUid = null;

    document.querySelectorAll('#globalDropUserProfileModal .x-profile-tab').forEach(tab => {
      tab.classList.toggle('active', tab.getAttribute('data-tab') === 'drops');
    });

    const modal = document.getElementById('globalDropUserProfileModal');
    const headerName = document.getElementById('globalDropProfileHeaderName');
    const headerDropsCount = document.getElementById('globalDropProfileHeaderDropsCount');
    const avatar = document.getElementById('globalDropProfileAvatar');
    const displayName = document.getElementById('globalDropProfileDisplayName');
    const rankChip = document.getElementById('globalDropProfileRankChip');
    const handle = document.getElementById('globalDropProfileHandle');
    const bio = document.getElementById('globalDropProfileBio');
    const joinDate = document.getElementById('globalDropProfileJoinDate');
    const locItem = document.getElementById('globalDropProfileLocation');
    const viewsItem = document.getElementById('globalDropProfileViews');
    const nodeIdItem = document.getElementById('globalDropProfileNodeId');
    const followingCount = document.getElementById('globalDropProfileFollowingCount');
    const followersCount = document.getElementById('globalDropProfileFollowersCount');
    const totalViewsCount = document.getElementById('globalDropProfileTotalViewsCount');
    const totalDropsCount = document.getElementById('globalDropProfileTotalDropsCount');
    const ctaButtons = document.getElementById('globalDropProfileCtaButtons');
    const stream = document.getElementById('globalDropProfileStream');

    if (!modal) return;

    if (stream) {
      stream.innerHTML = `
        <div style="padding: 40px; text-align: center; color: var(--x-text-secondary);">
          <i class="fa-solid fa-spinner fa-spin" style="font-size: 24px; color: var(--x-green); margin-bottom: 8px; display: block;"></i>
          <span>Retrieving node profile...</span>
        </div>
      `;
    }

    const myUid = this.getUID();
    const isMe = (targetUid === myUid);
    const initialName = authorData.name || (isMe ? this.getUsername() : 'Transmitter');
    const initialHandle = authorData.handle || (isMe ? (localStorage.getItem('nex_username') || '') : '') || (initialName ? initialName.toLowerCase().replace(/\s+/g, '_') : 'node');
    const initialAvatar = this._sanitizeProfileMediaUrl(authorData.photo, '') || (isMe ? this.getAvatar() : 'logo.jpg');
    const initialBanner = isMe ? this._sanitizeProfileMediaUrl(localStorage.getItem('nex_global_drop_banner') || '', '') : '';

    this._renderProfileBanner(
      initialBanner,
      isMe ? (localStorage.getItem('nex_global_drop_banner_pos') || 50) : 50,
      initialName
    );

    if (headerName) headerName.textContent = initialName;
    if (displayName) displayName.innerHTML = `${this.escapeHtml(initialName)} <i class="fa-solid fa-circle-check x-drop-verified" title="Verified Cyber Node"></i>`;
    if (handle) handle.textContent = `@${String(initialHandle).replace(/^@/, '')}`;
    if (avatar) avatar.src = initialAvatar;

    const devHostInit = document.getElementById('globalDropProfileDevSection');
    if (devHostInit) {
      devHostInit.innerHTML = '';
      devHostInit.style.display = 'none';
    }

    modal.style.display = 'flex';

    // 1. Fetch user doc from Firestore
    let userData = {};
    if (db) {
      try {
        const uSnap = await getDoc(doc(db, 'users', targetUid));
        if (uSnap.exists()) {
          userData = uSnap.data();
        }
      } catch (err) {
        console.warn('[GLOBAL DROP PROFILE] User doc fetch error:', err);
      }
    }

    const finalName = userData.displayName || userData.name || userData.username || initialName;
    const finalHandle = String(userData.username || (isMe ? localStorage.getItem('nex_username') : '') || (finalName ? finalName.toLowerCase().replace(/\s+/g, '_') : initialHandle)).replace(/^@/, '');
    const finalAvatar =
      this._sanitizeProfileMediaUrl(userData.globalDropAvatar, '') ||
      this._sanitizeProfileMediaUrl(userData.profilePic, '') ||
      this._sanitizeProfileMediaUrl(userData.photoURL, '') ||
      initialAvatar;
    const finalBio = userData.globalDropBio || userData.bio || userData.status || (isMe ? localStorage.getItem('nex_global_drop_bio') : '') || 'NEX Cyber Node Operative \u00B7 Transmitting on Global Drop.';
    const finalLocation = userData.globalDropLocation || userData.location || (isMe ? localStorage.getItem('nex_global_drop_location') : '') || (this.userLocation?.city ? `${this.userLocation.city}, ${this.userLocation.countryCode}` : 'Global Matrix');
    const joinedAt = userData.createdAtMs || userData.createdAt?.seconds * 1000 || userData.timestamp || (Date.now() - 365 * 86400000);
    const hasBannerProp = Object.prototype.hasOwnProperty.call(userData, 'globalDropBanner') || Object.prototype.hasOwnProperty.call(userData, 'bannerUrl');
    const finalBanner =
      this._sanitizeProfileMediaUrl(userData.globalDropBanner, '') ||
      this._sanitizeProfileMediaUrl(userData.bannerUrl, '') ||
      (!hasBannerProp && isMe ? this._sanitizeProfileMediaUrl(localStorage.getItem('nex_global_drop_banner') || '', '') : '');
    const finalBannerPos = userData.globalDropBannerPos ?? (isMe ? (localStorage.getItem('nex_global_drop_banner_pos') ?? 50) : 50);

    this._renderProfileBanner(finalBanner, finalBannerPos, finalName);

    if (headerName) headerName.textContent = finalName;
    if (displayName) displayName.innerHTML = `${this.escapeHtml(finalName)} <i class="fa-solid fa-circle-check x-drop-verified" title="Verified Cyber Node"></i>`;
    if (handle) handle.textContent = `@${finalHandle}`;
    if (avatar) avatar.src = finalAvatar;
    if (bio) bio.textContent = finalBio;

    // Tenure & rank calculation
    const tenureData = this.calculateUserRankAndTenure(joinedAt);
    if (rankChip) {
      rankChip.innerHTML = `<i class="fa-solid fa-shield-halved"></i> <span>${this.escapeHtml(tenureData.rank)}</span>`;
    }
    if (joinDate) {
      joinDate.innerHTML = `<i class="fa-regular fa-calendar"></i> <span>${this.escapeHtml(tenureData.tenureText)}</span>`;
    }

    // Location
    if (locItem) {
      locItem.innerHTML = `<i class="fa-solid fa-location-dot"></i> <span>${this.escapeHtml(finalLocation)}</span>`;
    }

    // X-Style Website Links List
    let rawLinks = [];
    if (Array.isArray(userData.globalDropLinks) && userData.globalDropLinks.length > 0) {
      rawLinks = userData.globalDropLinks;
    } else if (userData.website) {
      rawLinks = [userData.website];
    } else if (isMe) {
      try {
        const storedLinks = JSON.parse(localStorage.getItem('nex_global_drop_links') || '[]');
        if (Array.isArray(storedLinks)) rawLinks = storedLinks;
      } catch (_) {}
    }
    this._renderProfileLinks(rawLinks);

    // Node Fingerprint
    if (nodeIdItem) {
      nodeIdItem.innerHTML = `<i class="fa-solid fa-fingerprint"></i> <span>NEX-${targetUid.slice(0, 8).toUpperCase()}</span>`;
    }

    // Developer GitHub Portfolio (if user signed in with GitHub Developer option)
    const devHost = document.getElementById('globalDropProfileDevSection');
    if (devHost && typeof window.NexGitHubPortfolio?.renderInto === 'function') {
      window.NexGitHubPortfolio.renderInto(devHost, userData, { compact: true, liveHydrate: true });
    }

    // Following & Followers (real Firestore arrays)
    this.currentProfileUserData = userData;
    const followingArr = Array.isArray(userData.following) ? userData.following : [];
    const followersArr = Array.isArray(userData.followers) ? userData.followers : [];
    if (followingCount) followingCount.textContent = this.formatCompactNumber(followingArr.length);
    if (followersCount) followersCount.textContent = this.formatCompactNumber(followersArr.length);

    // CTA Buttons
    if (ctaButtons) {
      ctaButtons.innerHTML = '';
      if (isMe) {
        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'x-profile-edit-btn wide';
        editBtn.textContent = 'Edit profile';
        editBtn.addEventListener('click', () => {
          this.openEditProfileModal();
        });
        ctaButtons.appendChild(editBtn);
      } else {
        const myFollowingList = Array.isArray(window.myFollowing) ? window.myFollowing : [];
        let isFollowing = myFollowingList.includes(targetUid);

        const followBtn = document.createElement('button');
        followBtn.type = 'button';
        followBtn.className = `x-profile-follow-btn ${isFollowing ? 'following' : ''}`;
        followBtn.textContent = isFollowing ? 'Following' : 'Follow';

        followBtn.addEventListener('click', async () => {
          isFollowing = !isFollowing;
          followBtn.className = `x-profile-follow-btn ${isFollowing ? 'following' : ''}`;
          followBtn.textContent = isFollowing ? 'Following' : 'Follow';

          if (db && myUid) {
            try {
              const myRef = doc(db, 'users', myUid);
              const targetRef = doc(db, 'users', targetUid);
              await this._applyFollowMutation(myUid, targetUid, isFollowing, finalHandle);
              if (followersCount) {
                const cur = parseInt(String(followersCount.textContent || '0').replace(/[^0-9]/g, ''), 10) || 0;
                followersCount.textContent = this.formatCompactNumber(Math.max(0, cur + (isFollowing ? 1 : -1)));
              }
            } catch (err) {
              console.warn('[GLOBAL DROP PROFILE] Follow toggle error:', err);
            }
          }
        });
        ctaButtons.appendChild(followBtn);

        const dmBtn = document.createElement('button');
        dmBtn.type = 'button';
        dmBtn.className = 'x-profile-dm-btn';
        dmBtn.title = 'Send Direct Message';
        dmBtn.innerHTML = '<i class="fa-regular fa-envelope"></i>';
        dmBtn.addEventListener('click', () => {
          modal.style.display = 'none';
          if (typeof window.openChat === 'function') {
            window.openChat(targetUid, finalName, finalAvatar, 'direct');
            if (typeof window.showChatDetailView === 'function') window.showChatDetailView();
          } else if (typeof window.startDirectChat === 'function') {
            window.startDirectChat(targetUid, finalName);
          } else if (typeof window.handleNavigation === 'function') {
            window.handleNavigation('chats');
          }
        });
        ctaButtons.appendChild(dmBtn);
      }
    }

    // 2. Query user drops
    try {
      const dropsRef = collection(db, 'global_drops');
      const q = query(dropsRef, where('authorId', '==', targetUid), orderBy('createdAtMs', 'desc'), limit(50));
      const dropSnaps = await getDocs(q);
      const userDrops = [];
      dropSnaps.forEach(dSnap => {
        userDrops.push({ id: dSnap.id, ...dSnap.data() });
      });

      this.cachedProfileDrops = userDrops;
      if (headerDropsCount) headerDropsCount.textContent = `${userDrops.length} Drops`;

      const videoDrops = userDrops.filter(d => extractDropMediaEntries(d).some(m => m.type === 'video'));
      const videosCountEl = document.getElementById('globalDropProfileVideosCount');
      const videosBadgeEl = document.getElementById('globalDropProfileVideosCountBadge');
      if (videosCountEl) videosCountEl.textContent = this.formatCompactNumber(videoDrops.length);
      if (videosBadgeEl) videosBadgeEl.textContent = this.formatCompactNumber(videoDrops.length);

      const totalViews = userDrops.reduce((acc, d) => acc + (d.viewsCount || 1), 0);
      if (viewsItem) {
        viewsItem.innerHTML = `<i class="fa-solid fa-chart-simple"></i> <span><strong>${this.formatCompactNumber(totalViews)}</strong> Drop Views</span>`;
      }
      if (totalViewsCount) totalViewsCount.textContent = this.formatCompactNumber(totalViews);
      if (totalDropsCount) totalDropsCount.textContent = this.formatCompactNumber(userDrops.length);

      this.renderProfileFilteredDrops();
    } catch (err) {
      console.warn('[GLOBAL DROP PROFILE] Drops query fallback:', err);
      const filtered = this.cachedDrops.filter(d => d.authorId === targetUid || d.userId === targetUid);
      this.cachedProfileDrops = filtered;
      if (headerDropsCount) headerDropsCount.textContent = `${filtered.length} Drops`;
      const fallbackViews = filtered.reduce((acc, d) => acc + (d.viewsCount || 1), 0);
      const videoDrops = filtered.filter(d => extractDropMediaEntries(d).some(m => m.type === 'video'));
      const videosCountEl = document.getElementById('globalDropProfileVideosCount');
      const videosBadgeEl = document.getElementById('globalDropProfileVideosCountBadge');
      if (videosCountEl) videosCountEl.textContent = this.formatCompactNumber(videoDrops.length);
      if (videosBadgeEl) videosBadgeEl.textContent = this.formatCompactNumber(videoDrops.length);

      if (viewsItem) {
        viewsItem.innerHTML = `<i class="fa-solid fa-chart-simple"></i> <span><strong>${this.formatCompactNumber(fallbackViews)}</strong> Drop Views</span>`;
      }
      if (totalViewsCount) totalViewsCount.textContent = this.formatCompactNumber(fallbackViews);
      if (totalDropsCount) totalDropsCount.textContent = this.formatCompactNumber(filtered.length);
      this.renderProfileFilteredDrops();
    }
  }

  _renderProfileBanner(bannerUrl, posY = 50, altName = 'Profile') {
    const bannerEl = document.getElementById('globalDropProfileBanner');
    if (!bannerEl) return;
    const prevImg = bannerEl.querySelector('.x-profile-banner-img');
    if (prevImg) prevImg.remove();
    const safeBannerUrl = this._sanitizeProfileMediaUrl(bannerUrl, '');
    if (!safeBannerUrl) return;
    const img = document.createElement('img');
    img.className = 'x-profile-banner-img';
    img.src = safeBannerUrl;
    img.alt = `${altName} banner`;
    img.loading = 'lazy';
    img.decoding = 'async';
    const safePos = Number.isFinite(Number(posY)) ? Math.max(0, Math.min(100, Number(posY))) : 50;
    img.style.objectPosition = `center ${safePos}%`;
    img.addEventListener('error', () => img.remove());
    bannerEl.prepend(img);
  }

  _ensureEditProfileModal() {
    let modal = document.getElementById('globalDropEditProfileModal');
    if (modal) return modal;

    modal = document.createElement('div');
    modal.id = 'globalDropEditProfileModal';
    modal.className = 'x-edit-profile-modal-overlay';
    modal.style.display = 'none';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', 'Edit profile');
    modal.innerHTML = `
      <div class="x-edit-profile-card">
        <header class="x-edit-profile-header">
          <button type="button" id="globalDropEditCloseBtn" class="x-thread-back-btn" title="Close" aria-label="Close">
            <i class="fa-solid fa-xmark"></i>
          </button>
          <span class="x-edit-profile-title">Edit profile</span>
          <button type="button" id="globalDropEditSaveBtn" class="x-edit-profile-save-btn">Save</button>
        </header>
        <div class="x-edit-profile-body">
          <div class="x-edit-profile-banner-preview" id="globalDropEditBannerPreview">
            <img id="globalDropEditBannerImg" class="x-edit-profile-banner-img" alt="Banner preview" style="display: none;" />
            <div class="x-profile-banner-grid-overlay"></div>
            <div class="x-edit-profile-banner-actions">
              <button type="button" id="globalDropEditBannerUploadBtn" class="x-edit-profile-media-btn" title="Upload banner image" aria-label="Upload banner image">
                <i class="fa-solid fa-camera"></i>
              </button>
              <button type="button" id="globalDropEditBannerRemoveBtn" class="x-edit-profile-media-btn is-danger" title="Remove Banner" aria-label="Remove Banner" style="display: none;">
                <i class="fa-solid fa-xmark"></i>
              </button>
            </div>
            <input type="file" id="globalDropEditBannerInput" accept="image/*" style="display: none;" />
          </div>

          <div class="x-edit-profile-banner-pos-row" id="globalDropEditBannerPosRow">
            <label for="globalDropEditBannerPosInput" class="x-edit-profile-pos-label">
              <span>Banner focal position</span>
              <span id="globalDropEditBannerPosVal">50%</span>
            </label>
            <input type="range" id="globalDropEditBannerPosInput" class="x-edit-profile-pos-slider" min="0" max="100" value="50" />
          </div>

          <div class="x-edit-profile-avatar-row">
            <div class="x-edit-profile-avatar-wrap">
              <img id="globalDropEditAvatarImg" class="x-edit-profile-avatar-img" src="logo.jpg" alt="Profile avatar preview" />
              <button type="button" id="globalDropEditAvatarUploadBtn" class="x-edit-profile-media-btn x-edit-profile-avatar-btn" title="Upload profile photo" aria-label="Upload profile photo">
                <i class="fa-solid fa-camera"></i>
              </button>
              <input type="file" id="globalDropEditAvatarInput" accept="image/*" style="display: none;" />
            </div>
          </div>

          <div class="x-edit-profile-fields">
            <div class="x-edit-field-group">
              <label for="globalDropEditNameInput" class="x-edit-field-label">Display Name</label>
              <input type="text" id="globalDropEditNameInput" class="x-edit-field-input" maxlength="50" placeholder="Your display name" autocomplete="off" />
            </div>

            <div class="x-edit-field-group">
              <label for="globalDropEditHandleInput" class="x-edit-field-label">Handle</label>
              <div class="x-edit-handle-wrap">
                <span class="x-edit-handle-prefix">@</span>
                <input type="text" id="globalDropEditHandleInput" class="x-edit-field-input is-handle" maxlength="30" placeholder="username" autocomplete="off" />
              </div>
            </div>

            <div class="x-edit-field-group">
              <div class="x-edit-field-label-row">
                <label for="globalDropEditBioInput" class="x-edit-field-label">Bio</label>
                <span id="globalDropEditBioCount" class="x-edit-field-counter">0 / 160</span>
              </div>
              <textarea id="globalDropEditBioInput" class="x-edit-field-textarea" maxlength="160" rows="3" placeholder="Tell the matrix about your node..."></textarea>
            </div>

            <div class="x-edit-field-group">
              <label for="globalDropEditLocationInput" class="x-edit-field-label">Location</label>
              <input type="text" id="globalDropEditLocationInput" class="x-edit-field-input" maxlength="60" placeholder="City, Sector, or Orbit" autocomplete="off" />
            </div>

            <div class="x-edit-field-group">
              <div class="x-edit-field-label-row">
                <span class="x-edit-field-label">Websites &amp; Links</span>
                <button type="button" id="globalDropEditAddLinkBtn" class="x-edit-add-link-btn">
                  <i class="fa-solid fa-plus"></i> Add website
                </button>
              </div>
              <div id="globalDropEditLinksList" class="x-edit-links-list"></div>
              <span class="x-edit-field-hint">Paste up to 5 website URLs (shown on your Global Drop profile).</span>
            </div>
          </div>
        </div>
      </div>`;

    document.body.appendChild(modal);

    const closeModal = () => {
      if (this._editProfileState?.bannerObjectUrl) {
        try { URL.revokeObjectURL(this._editProfileState.bannerObjectUrl); } catch (_) {}
      }
      if (this._editProfileState?.avatarObjectUrl) {
        try { URL.revokeObjectURL(this._editProfileState.avatarObjectUrl); } catch (_) {}
      }
      modal.style.display = 'none';
    };

    modal.querySelector('#globalDropEditCloseBtn')?.addEventListener('click', closeModal);
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal();
    });
    modal.querySelector('#globalDropEditSaveBtn')?.addEventListener('click', () => {
      this._saveEditedProfile();
    });

    const bannerInput = modal.querySelector('#globalDropEditBannerInput');
    const bannerImg = modal.querySelector('#globalDropEditBannerImg');
    const bannerRemoveBtn = modal.querySelector('#globalDropEditBannerRemoveBtn');
    const bannerPosInput = modal.querySelector('#globalDropEditBannerPosInput');
    const bannerPosVal = modal.querySelector('#globalDropEditBannerPosVal');
    const bannerPosRow = modal.querySelector('#globalDropEditBannerPosRow');

    modal.querySelector('#globalDropEditBannerUploadBtn')?.addEventListener('click', () => {
      bannerInput?.click();
    });

    bannerInput?.addEventListener('change', (e) => {
      const file = e.target?.files?.[0];
      if (!file) return;
      if (!file.type || !file.type.startsWith('image/')) {
        if (window.showNotif) window.showNotif('Please choose an image file for your banner', 'warning');
        return;
      }
      if (!this._editProfileState) this._editProfileState = {};
      if (this._editProfileState.bannerObjectUrl) {
        try { URL.revokeObjectURL(this._editProfileState.bannerObjectUrl); } catch (_) {}
      }
      const previewUrl = URL.createObjectURL(file);
      this._editProfileState.bannerFile = file;
      this._editProfileState.bannerRemoved = false;
      this._editProfileState.bannerObjectUrl = previewUrl;
      if (bannerImg) {
        bannerImg.src = previewUrl;
        bannerImg.style.display = 'block';
        bannerImg.style.objectPosition = `center ${bannerPosInput?.value || 50}%`;
      }
      if (bannerRemoveBtn) bannerRemoveBtn.style.display = 'inline-flex';
      if (bannerPosRow) bannerPosRow.classList.remove('is-disabled');
    });

    bannerRemoveBtn?.addEventListener('click', () => {
      if (!this._editProfileState) this._editProfileState = {};
      if (this._editProfileState.bannerObjectUrl) {
        try { URL.revokeObjectURL(this._editProfileState.bannerObjectUrl); } catch (_) {}
      }
      this._editProfileState.bannerFile = null;
      this._editProfileState.bannerObjectUrl = null;
      this._editProfileState.bannerRemoved = true;
      this._editProfileState.bannerUrl = '';
      if (bannerInput) bannerInput.value = '';
      if (bannerImg) {
        bannerImg.removeAttribute('src');
        bannerImg.style.display = 'none';
      }
      bannerRemoveBtn.style.display = 'none';
      if (bannerPosRow) bannerPosRow.classList.add('is-disabled');
    });

    bannerPosInput?.addEventListener('input', () => {
      const val = Math.max(0, Math.min(100, Number(bannerPosInput.value) || 50));
      if (this._editProfileState) this._editProfileState.bannerPos = val;
      if (bannerPosVal) bannerPosVal.textContent = `${val}%`;
      if (bannerImg) bannerImg.style.objectPosition = `center ${val}%`;
    });

    const avatarInput = modal.querySelector('#globalDropEditAvatarInput');
    const avatarImg = modal.querySelector('#globalDropEditAvatarImg');

    modal.querySelector('#globalDropEditAvatarUploadBtn')?.addEventListener('click', () => {
      avatarInput?.click();
    });

    avatarInput?.addEventListener('change', (e) => {
      const file = e.target?.files?.[0];
      if (!file) return;
      if (!file.type || !file.type.startsWith('image/')) {
        if (window.showNotif) window.showNotif('Please choose an image file for your avatar', 'warning');
        return;
      }
      if (!this._editProfileState) this._editProfileState = {};
      if (this._editProfileState.avatarObjectUrl) {
        try { URL.revokeObjectURL(this._editProfileState.avatarObjectUrl); } catch (_) {}
      }
      const previewUrl = URL.createObjectURL(file);
      this._editProfileState.avatarFile = file;
      this._editProfileState.avatarObjectUrl = previewUrl;
      if (avatarImg) avatarImg.src = previewUrl;
    });

    const bioInput = modal.querySelector('#globalDropEditBioInput');
    const bioCount = modal.querySelector('#globalDropEditBioCount');
    bioInput?.addEventListener('input', () => {
      if (bioCount) bioCount.textContent = `${bioInput.value.length} / 160`;
    });

    modal.querySelector('#globalDropEditAddLinkBtn')?.addEventListener('click', () => {
      this._appendEditLinkRow('');
    });

    return modal;
  }

  _normalizeWebsiteUrl(raw) {
    let val = String(raw || '').trim();
    if (!val) return '';
    if (/^(javascript|data|vbscript|file):/i.test(val)) return '';
    if (!/^https?:\/\//i.test(val)) {
      if (!/^[a-z0-9.-]+\.[a-z]{2,}(?:[\/?#:]|$)/i.test(val)) return '';
      val = `https://${val}`;
    }
    try {
      const parsed = new URL(val);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
      return parsed.href.slice(0, 300);
    } catch (_) {
      return '';
    }
  }

  _formatWebsiteDisplay(url) {
    try {
      const parsed = new URL(url);
      const host = parsed.hostname.replace(/^www\./i, '');
      const path = (parsed.pathname && parsed.pathname !== '/') ? parsed.pathname : '';
      const full = `${host}${path}`;
      return full.length > 36 ? `${full.slice(0, 33)}...` : full;
    } catch (_) {
      return String(url || '').replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '').slice(0, 36);
    }
  }

  _renderProfileLinks(rawLinks) {
    const container = document.getElementById('globalDropProfileLinks');
    if (!container) return;
    const unique = [];
    const seen = new Set();
    for (const item of (Array.isArray(rawLinks) ? rawLinks : [])) {
      const normalized = this._normalizeWebsiteUrl(item);
      if (normalized && !seen.has(normalized)) {
        seen.add(normalized);
        unique.push(normalized);
      }
      if (unique.length >= 5) break;
    }
    if (unique.length === 0) {
      container.innerHTML = '';
      container.style.display = 'none';
      return;
    }
    container.innerHTML = unique.map((url) => `
      <a class="x-profile-link-chip" href="${this.escapeHtml(url)}" target="_blank" rel="noopener noreferrer" title="${this.escapeHtml(url)}">
        <i class="fa-solid fa-link"></i>
        <span>${this.escapeHtml(this._formatWebsiteDisplay(url))}</span>
      </a>
    `).join('');
    container.style.display = 'flex';
  }

  _syncAddLinkButtonState() {
    const listEl = document.getElementById('globalDropEditLinksList');
    const addBtn = document.getElementById('globalDropEditAddLinkBtn');
    if (!listEl || !addBtn) return;
    const count = listEl.querySelectorAll('.x-edit-link-row').length;
    addBtn.disabled = count >= 5;
  }

  _appendEditLinkRow(initialUrl = '') {
    const listEl = document.getElementById('globalDropEditLinksList');
    if (!listEl) return null;
    if (listEl.querySelectorAll('.x-edit-link-row').length >= 5) {
      if (window.showNotif) window.showNotif('Maximum 5 website links supported', 'info');
      return null;
    }
    const row = document.createElement('div');
    row.className = 'x-edit-link-row';
    row.innerHTML = `
      <div class="x-edit-link-input-wrap">
        <i class="fa-solid fa-link"></i>
        <input type="url" class="x-edit-field-input x-edit-link-input" maxlength="300" placeholder="https://yourwebsite.com" autocomplete="url" />
      </div>
      <button type="button" class="x-edit-remove-link-btn" title="Remove link" aria-label="Remove link">
        <i class="fa-solid fa-xmark"></i>
      </button>
    `;
    const input = row.querySelector('.x-edit-link-input');
    if (input) {
      input.value = String(initialUrl || '');
      input.addEventListener('paste', (e) => {
        const pasted = (e.clipboardData || window.clipboardData)?.getData('text') || '';
        const parts = pasted.split(/[\s,]+/).map(s => s.trim()).filter(Boolean);
        if (parts.length > 1) {
          e.preventDefault();
          input.value = parts[0];
          for (let i = 1; i < parts.length && listEl.querySelectorAll('.x-edit-link-row').length < 5; i++) {
            this._appendEditLinkRow(parts[i]);
          }
        }
      });
    }
    row.querySelector('.x-edit-remove-link-btn')?.addEventListener('click', () => {
      row.remove();
      if (listEl.querySelectorAll('.x-edit-link-row').length === 0) {
        this._appendEditLinkRow('');
      }
      this._syncAddLinkButtonState();
    });
    listEl.appendChild(row);
    this._syncAddLinkButtonState();
    return row;
  }

  openEditProfileModal() {
    const myUid = this.getUID();
    if (!myUid) {
      if (window.showNotif) window.showNotif('Please sign in to edit your profile', 'warning');
      return;
    }

    const modal = this._ensureEditProfileModal();
    const userData = (this.currentProfileUid === myUid && this.currentProfileUserData) ? this.currentProfileUserData : {};

    const nameVal = userData.displayName || userData.name || localStorage.getItem('nex_display_name') || this.getUsername() || '';
    const handleVal = String(userData.username || localStorage.getItem('nex_username') || nameVal.toLowerCase().replace(/\s+/g, '_') || 'node').replace(/^@/, '').slice(0, 30);
    const bioVal = userData.globalDropBio || userData.bio || localStorage.getItem('nex_global_drop_bio') || '';
    const locVal = userData.globalDropLocation || userData.location || localStorage.getItem('nex_global_drop_location') || '';
    const hasBannerProp = Object.prototype.hasOwnProperty.call(userData, 'globalDropBanner') || Object.prototype.hasOwnProperty.call(userData, 'bannerUrl');
    const bannerUrl =
      this._sanitizeProfileMediaUrl(userData.globalDropBanner, '') ||
      this._sanitizeProfileMediaUrl(userData.bannerUrl, '') ||
      (!hasBannerProp ? this._sanitizeProfileMediaUrl(localStorage.getItem('nex_global_drop_banner') || '', '') : '');
    const bannerPosRaw = userData.globalDropBannerPos ?? localStorage.getItem('nex_global_drop_banner_pos') ?? 50;
    const bannerPos = Number.isFinite(Number(bannerPosRaw)) ? Math.max(0, Math.min(100, Number(bannerPosRaw))) : 50;
    const avatarUrl =
      this._sanitizeProfileMediaUrl(userData.globalDropAvatar, '') ||
      this._sanitizeProfileMediaUrl(userData.profilePic, '') ||
      this._sanitizeProfileMediaUrl(userData.photoURL, '') ||
      this.getAvatar();

    this._editProfileState = {
      bannerFile: null,
      avatarFile: null,
      bannerObjectUrl: null,
      avatarObjectUrl: null,
      bannerRemoved: false,
      bannerUrl,
      bannerPos,
      avatarUrl
    };

    const bannerInput = modal.querySelector('#globalDropEditBannerInput');
    const avatarInput = modal.querySelector('#globalDropEditAvatarInput');
    if (bannerInput) bannerInput.value = '';
    if (avatarInput) avatarInput.value = '';

    const bannerImg = modal.querySelector('#globalDropEditBannerImg');
    const bannerRemoveBtn = modal.querySelector('#globalDropEditBannerRemoveBtn');
    const bannerPosInput = modal.querySelector('#globalDropEditBannerPosInput');
    const bannerPosVal = modal.querySelector('#globalDropEditBannerPosVal');
    const bannerPosRow = modal.querySelector('#globalDropEditBannerPosRow');

    if (bannerImg) {
      if (bannerUrl) {
        bannerImg.src = bannerUrl;
        bannerImg.style.display = 'block';
        bannerImg.style.objectPosition = `center ${bannerPos}%`;
      } else {
        bannerImg.removeAttribute('src');
        bannerImg.style.display = 'none';
      }
    }
    if (bannerRemoveBtn) bannerRemoveBtn.style.display = bannerUrl ? 'inline-flex' : 'none';
    if (bannerPosInput) bannerPosInput.value = String(bannerPos);
    if (bannerPosVal) bannerPosVal.textContent = `${bannerPos}%`;
    if (bannerPosRow) bannerPosRow.classList.toggle('is-disabled', !bannerUrl);

    const avatarImg = modal.querySelector('#globalDropEditAvatarImg');
    if (avatarImg) avatarImg.src = avatarUrl || 'logo.jpg';

    const nameInput = modal.querySelector('#globalDropEditNameInput');
    const handleInput = modal.querySelector('#globalDropEditHandleInput');
    const bioInput = modal.querySelector('#globalDropEditBioInput');
    const bioCount = modal.querySelector('#globalDropEditBioCount');
    const locInput = modal.querySelector('#globalDropEditLocationInput');

    if (nameInput) nameInput.value = String(nameVal).slice(0, 50);
    if (handleInput) handleInput.value = handleVal;
    if (bioInput) bioInput.value = String(bioVal).slice(0, 160);
    if (bioCount) bioCount.textContent = `${String(bioVal).slice(0, 160).length} / 160`;
    if (locInput) locInput.value = String(locVal).slice(0, 60);

    const linksListEl = modal.querySelector('#globalDropEditLinksList');
    if (linksListEl) {
      linksListEl.innerHTML = '';
      let existingLinks = [];
      if (Array.isArray(userData.globalDropLinks) && userData.globalDropLinks.length > 0) {
        existingLinks = userData.globalDropLinks;
      } else if (userData.website) {
        existingLinks = [userData.website];
      } else {
        try {
          const savedLinks = JSON.parse(localStorage.getItem('nex_global_drop_links') || '[]');
          if (Array.isArray(savedLinks)) existingLinks = savedLinks;
        } catch (_) {}
      }
      const validLinks = existingLinks.map(u => this._normalizeWebsiteUrl(u)).filter(Boolean).slice(0, 5);
      if (validLinks.length === 0) {
        this._appendEditLinkRow('');
      } else {
        validLinks.forEach(u => this._appendEditLinkRow(u));
      }
    }

    modal.style.display = 'flex';
  }

  async _uploadProfileImage(file, uid, maxDimension = 1200) {
    if (!file) return '';
    const MAX_INLINE_DATA_URL_CHARS = 260000;
    let timeoutId = null;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    try {
      const uploadPromise = uploadAnyMedia(file, {
        folder: 'global_drops_profiles',
        uid,
        preferImageKit: true,
        timeoutMs: 14000,
        signal: controller ? controller.signal : null
      });
      const timeoutPromise = new Promise((_, reject) => {
        timeoutId = setTimeout(() => {
          try { controller?.abort(); } catch (_) {}
          reject(new Error('Profile media upload timed out'));
        }, 14000);
      });
      const res = await Promise.race([uploadPromise, timeoutPromise]);
      const url = res?.url || res?.downloadUrl;
      if (url && !url.startsWith('blob:') && (!url.startsWith('data:') || url.length <= MAX_INLINE_DATA_URL_CHARS)) {
        return url;
      }
    } catch (err) {
      console.warn('[GLOBAL DROP PROFILE] Cloud upload failed, using compressed image fallback:', err);
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }

    const baseDim = Math.max(240, Number(maxDimension) || 1200);
    const compressionSteps = [
      [baseDim, 0.78],
      [Math.min(baseDim, 1000), 0.64],
      [Math.min(baseDim, 760), 0.54],
      [Math.min(baseDim, 540), 0.46],
      [Math.min(baseDim, 360), 0.38],
      [240, 0.3]
    ];
    let lastDataUrl = '';
    for (const [dim, quality] of compressionSteps) {
      lastDataUrl = await compressImageToDataUrl(file, dim, quality);
      if (typeof lastDataUrl === 'string' && lastDataUrl.length <= MAX_INLINE_DATA_URL_CHARS) {
        return lastDataUrl;
      }
    }
    throw new Error('Profile image exceeds inline fallback limit while cloud storage is unavailable.');
  }

  async _saveEditedProfile() {
    const modal = document.getElementById('globalDropEditProfileModal');
    if (!modal) return;
    const myUid = await this.ensureAuthenticatedUid();
    if (!myUid || !auth?.currentUser?.uid) {
      if (window.showNotif) window.showNotif('Please wait for sign-in session before saving profile.', 'warning');
      return;
    }

    const nameInput = modal.querySelector('#globalDropEditNameInput');
    const handleInput = modal.querySelector('#globalDropEditHandleInput');
    const bioInput = modal.querySelector('#globalDropEditBioInput');
    const locInput = modal.querySelector('#globalDropEditLocationInput');
    const posInput = modal.querySelector('#globalDropEditBannerPosInput');
    const saveBtn = modal.querySelector('#globalDropEditSaveBtn');

    const rawName = (nameInput?.value || '').trim().slice(0, 50);
    if (!rawName) {
      if (window.showNotif) window.showNotif('Display name cannot be empty', 'warning');
      nameInput?.focus();
      return;
    }

    const cleanedHandle = (handleInput?.value || '')
      .trim()
      .replace(/^@+/, '')
      .replace(/[^a-zA-Z0-9_.-]/g, '')
      .slice(0, 30);
    const finalHandle = cleanedHandle || rawName.toLowerCase().replace(/[^a-z0-9_.-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30) || 'node';
    const rawBio = (bioInput?.value || '').trim().slice(0, 160);
    const rawLocation = (locInput?.value || '').trim().slice(0, 60);
    const bannerPos = Math.max(0, Math.min(100, Number(posInput?.value ?? this._editProfileState?.bannerPos ?? 50) || 50));

    const linkInputs = Array.from(modal.querySelectorAll('#globalDropEditLinksList .x-edit-link-input'));
    const cleanedLinks = [];
    const seenLinks = new Set();
    for (const inp of linkInputs) {
      const rawVal = (inp.value || '').trim();
      if (!rawVal) continue;
      const normalized = this._normalizeWebsiteUrl(rawVal);
      if (!normalized) {
        if (window.showNotif) window.showNotif(`Invalid website URL: ${rawVal.slice(0, 40)}`, 'warning');
        inp.focus();
        return;
      }
      if (!seenLinks.has(normalized)) {
        seenLinks.add(normalized);
        cleanedLinks.push(normalized);
      }
      if (cleanedLinks.length >= 5) break;
    }

    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Saving';
    }

    try {
      const state = this._editProfileState || {};
      let finalBannerUrl = state.bannerRemoved ? '' : this._sanitizeProfileMediaUrl(state.bannerUrl || '', '');
      if (state.bannerFile && !state.bannerRemoved) {
        finalBannerUrl = await this._uploadProfileImage(state.bannerFile, myUid, 1500);
      }

      let finalAvatarUrl = this._sanitizeProfileMediaUrl(state.avatarUrl || '', '') || this.getAvatar();
      if (state.avatarFile) {
        finalAvatarUrl = await this._uploadProfileImage(state.avatarFile, myUid, 600);
      }
      finalBannerUrl = this._sanitizeProfileMediaUrl(finalBannerUrl, '');
      finalAvatarUrl = this._sanitizeProfileMediaUrl(finalAvatarUrl, 'logo.jpg');

      const payload = {
        uid: myUid,
        displayName: rawName,
        name: rawName,
        username: finalHandle,
        bio: rawBio,
        globalDropBio: rawBio,
        location: rawLocation,
        globalDropLocation: rawLocation,
        website: cleanedLinks[0] || '',
        globalDropLinks: cleanedLinks,
        globalDropBanner: finalBannerUrl,
        bannerUrl: finalBannerUrl,
        globalDropBannerPos: bannerPos,
        updatedAtMs: Date.now()
      };

      if (finalAvatarUrl && finalAvatarUrl !== 'logo.jpg') {
        payload.globalDropAvatar = finalAvatarUrl;
        payload.profilePic = finalAvatarUrl;
        payload.photoURL = finalAvatarUrl;
      }

      if (db && myUid !== 'guest') {
        try {
          await setDoc(doc(db, 'users', myUid), payload, { merge: true });
        } catch (profErr) {
          const msg = String(profErr?.message || '').toLowerCase();
          if (profErr?.code === 'permission-denied' || msg.includes('permission')) {
            await this.ensureAuthenticatedUid(true);
            await setDoc(doc(db, 'users', myUid), payload, { merge: true });
          } else {
            throw profErr;
          }
        }
      }

      try {
        localStorage.setItem('nex_display_name', rawName);
        localStorage.setItem('nex_username', finalHandle);
        localStorage.setItem('nex_global_drop_bio', rawBio);
        localStorage.setItem('nex_global_drop_location', rawLocation);
        localStorage.setItem('nex_global_drop_links', JSON.stringify(cleanedLinks));
        localStorage.setItem('nex_global_drop_banner', finalBannerUrl || '');
        localStorage.setItem('nex_global_drop_banner_pos', String(bannerPos));
        if (finalAvatarUrl && finalAvatarUrl !== 'logo.jpg') {
          localStorage.setItem('nex_global_drop_avatar', finalAvatarUrl);
          localStorage.setItem('nex_profile_pic', finalAvatarUrl);
          localStorage.setItem('profilePic', finalAvatarUrl);
          localStorage.setItem('myProfilePic', finalAvatarUrl);
          if (typeof window !== 'undefined') window.myProfilePic = finalAvatarUrl;
          if (!finalAvatarUrl.startsWith('data:')) {
            localStorage.setItem('auth_photo', finalAvatarUrl);
            localStorage.setItem('photoURL', finalAvatarUrl);
          }
        }
      } catch (_) {}

      this._directoryUsersCache = null;
      this._directoryUsersFetchedAt = 0;
      this.currentProfileUserData = { ...(this.currentProfileUserData || {}), ...payload };

      this._refreshProfileSurfaces();

      if (state.bannerObjectUrl) {
        try { URL.revokeObjectURL(state.bannerObjectUrl); } catch (_) {}
      }
      if (state.avatarObjectUrl) {
        try { URL.revokeObjectURL(state.avatarObjectUrl); } catch (_) {}
      }
      modal.style.display = 'none';

      if (window.showNotif) window.showNotif('Global Drop profile updated', 'success');
      await this.openUserProfile(myUid, { name: rawName, handle: finalHandle, photo: finalAvatarUrl });
    } catch (err) {
      console.error('[GLOBAL DROP PROFILE] Save failed:', err);
      if (window.showNotif) window.showNotif(err?.message || 'Failed to save profile', 'error');
    } finally {
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Save';
      }
    }
  }

  async _loadProfileReposts(targetUid) {
    if (!targetUid) return [];
    const merged = new Map();
    if (db) {
      try {
        const dropsRef = collection(db, 'global_drops');
        let snaps = null;
        try {
          snaps = await getDocs(query(
            dropsRef,
            where('echoes', 'array-contains', targetUid),
            orderBy('createdAtMs', 'desc'),
            limit(50)
          ));
        } catch (_) {
          snaps = await getDocs(query(
            dropsRef,
            where('echoes', 'array-contains', targetUid),
            limit(50)
          ));
        }
        snaps?.forEach((dSnap) => {
          merged.set(dSnap.id, { id: dSnap.id, ...dSnap.data() });
        });
      } catch (err) {
        console.warn('[GLOBAL DROP PROFILE] Reposts query fallback:', err);
      }
    }
    this.cachedProfileReposts = Array.from(merged.values());
    this._profileRepostsLoadedForUid = targetUid;
    return this._mergeProfileReposts(targetUid);
  }

  _mergeProfileReposts(targetUid) {
    const merged = new Map();
    const myUid = this.getUID();
    const isSelf = (targetUid === myUid);
    const resharedIds = isSelf ? new Set(this.getResharedDropIds()) : new Set();

    const addItem = (d) => {
      if (!d || !d.id) return;
      merged.set(d.id, d);
    };

    if (Array.isArray(this.cachedProfileReposts)) {
      this.cachedProfileReposts.forEach(addItem);
    }
    if (Array.isArray(this.cachedDrops)) {
      this.cachedDrops.forEach((d) => {
        if (!d?.id) return;
        const isEchoedByTarget = Array.isArray(d.echoes) && d.echoes.includes(targetUid);
        const isLocalReshare = isSelf && resharedIds.has(d.id);
        if (isEchoedByTarget || isLocalReshare) {
          addItem(d);
        }
      });
    }
    if (isSelf && Array.isArray(this.cachedProfileDrops)) {
      this.cachedProfileDrops.forEach((d) => {
        if (d?.id && (resharedIds.has(d.id) || (Array.isArray(d.echoes) && d.echoes.includes(targetUid)))) {
          addItem(d);
        }
      });
    }

    const list = Array.from(merged.values());
    list.sort((a, b) => {
      const aMs = a.createdAtMs || (a.createdAt?.seconds ? a.createdAt.seconds * 1000 : 0);
      const bMs = b.createdAtMs || (b.createdAt?.seconds ? b.createdAt.seconds * 1000 : 0);
      return bMs - aMs;
    });
    return list;
  }

  _buildProfileStreamCard(drop, { myUid, isRepost = false } = {}) {
    const card = document.createElement('article');
    card.className = `x-drop-row global-drop-card${isRepost ? ' is-repost' : ''}`;
    card.id = `profile-drop-card-${drop.id}`;
    card.dataset.dropId = drop.id;

    const timeStr = this.formatRelativeTime(drop.createdAtMs || (drop.createdAt?.seconds ? drop.createdAt.seconds * 1000 : Date.now()));
    const safeAuthor = this.escapeHtml(drop.authorName || 'Transmitter');
    const safeHandle = this.escapeHtml(drop.authorHandle || (drop.authorName ? drop.authorName.toLowerCase().replace(/\s+/g, '_') : 'node'));
    const safeAvatar = this._sanitizeProfileMediaUrl(drop.authorPhoto, 'logo.jpg');
    const isSignaled = Array.isArray(drop.likes) && drop.likes.includes(myUid);
    const isEchoed = (Array.isArray(drop.echoes) && drop.echoes.includes(myUid)) || (myUid && this.getResharedDropIds().includes(drop.id));
    const likesCount = drop.signalsCount || drop.likesCount || (Array.isArray(drop.likes) ? drop.likes.length : 0);
    const echoesCount = drop.echoesCount || drop.repostsCount || (Array.isArray(drop.echoes) ? drop.echoes.length : 0);
    const safeDropId = this.escapeHtml(String(drop.id ?? ''));
    const safeRepliesCount = this.escapeHtml(String(drop.repliesCount || 0));
    const safeEchoesCount = this.escapeHtml(String(echoesCount));
    const safeLikesCount = this.escapeHtml(String(likesCount));
    const safeViewsCount = this.escapeHtml(String(drop.viewsCount || 42));

    const formattedContent = this.formatDropText(drop.content || '');
    const mediaHtml = this.buildMediaGridHtml(drop);
    const pollHtml = this.buildPollHtml(drop, myUid);
    const codeHtml = this.buildCodeBoxHtml(drop.codeSnippet);
    const repostLabelHtml = isRepost
      ? '<div class="x-reposted-label"><i class="fa-solid fa-retweet"></i> <span>Reposted</span></div>'
      : '';

    card.innerHTML = `
      <div class="x-drop-avatar-col">
        <div class="x-avatar-wrap">
          <img src="${safeAvatar}" alt="${safeAuthor}" class="x-drop-avatar" loading="lazy" decoding="async" onerror="this.src='logo.jpg'" />
        </div>
      </div>
      <div class="x-drop-main-col">
        ${repostLabelHtml}
        <div class="x-drop-header">
          <div class="x-drop-author-info">
            <span class="x-drop-author-name">${safeAuthor}</span>
            <i class="fa-solid fa-circle-check x-drop-verified"></i>
            <span class="x-drop-author-handle">@${safeHandle}</span>
            <span class="x-drop-dot">&middot;</span>
            <span class="x-drop-time">${timeStr}</span>
          </div>
          <button type="button" class="x-drop-more-btn global-drop-card-more-btn" data-drop-id="${safeDropId}" title="More options" aria-label="More options">
            <i class="fa-solid fa-ellipsis"></i>
          </button>
        </div>
        ${formattedContent ? `<div class="x-drop-text">${formattedContent}</div>` : ''}
        ${mediaHtml}
        ${pollHtml}
        ${codeHtml}
        <div class="x-action-row x-drop-actions">
          <button type="button" class="x-action-btn x-action-reply global-drop-action-btn discuss" data-drop-id="${safeDropId}" title="Replies" aria-label="Replies: ${safeRepliesCount}">
            <div class="x-action-icon-circle"><i class="fa-regular fa-comment"></i></div>
            <span class="x-action-count reply-count">${safeRepliesCount}</span>
          </button>
          <button type="button" class="x-action-btn x-action-echo global-drop-action-btn echo ${isEchoed ? 'active' : ''}" data-drop-id="${safeDropId}" title="Reposts" aria-pressed="${isEchoed ? 'true' : 'false'}" aria-label="Reposts: ${safeEchoesCount}">
            <div class="x-action-icon-circle"><i class="fa-solid fa-retweet"></i></div>
            <span class="x-action-count echo-count">${safeEchoesCount}</span>
          </button>
          <button type="button" class="x-action-btn x-action-like global-drop-action-btn signal ${isSignaled ? 'active' : ''}" data-drop-id="${safeDropId}" title="Likes" aria-pressed="${isSignaled ? 'true' : 'false'}" aria-label="Likes: ${safeLikesCount}">
            <div class="x-action-icon-circle"><i class="${isSignaled ? 'fa-solid fa-heart' : 'fa-regular fa-heart'}"></i></div>
            <span class="x-action-count signal-count">${safeLikesCount}</span>
          </button>
          <button type="button" class="x-action-btn x-action-views" data-drop-id="${safeDropId}" title="Views" aria-label="Views: ${safeViewsCount}">
            <div class="x-action-icon-circle"><i class="fa-solid fa-chart-simple"></i></div>
            <span class="x-action-count">${safeViewsCount}</span>
          </button>
        </div>
      </div>
    `;

    const authorUid = drop.authorId || drop.userId;
    if (authorUid && authorUid !== this.currentProfileUid) {
      const openAuthor = (e) => {
        e.stopPropagation();
        this.openUserProfile(authorUid, {
          name: drop.authorName,
          handle: drop.authorHandle,
          photo: drop.authorPhoto
        });
      };
      card.querySelector('.x-drop-avatar-col')?.addEventListener('click', openAuthor);
      card.querySelector('.x-drop-author-name')?.addEventListener('click', openAuthor);
      card.querySelector('.x-drop-author-handle')?.addEventListener('click', openAuthor);
    }

    card.querySelector('.global-drop-action-btn.discuss')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.openRepliesDrawer(drop);
    });
    card.querySelector('.global-drop-action-btn.echo')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleEcho(drop.id, card);
    });
    card.querySelector('.global-drop-action-btn.signal')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleSignal(drop.id, card);
    });
    card.querySelector('.global-drop-card-more-btn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.openDropOptionsMenu(drop);
    });

    card.style.cursor = 'pointer';
    card.addEventListener('click', (e) => {
      if (e.target.closest('button, a, video, audio, .x-action-btn, .x-drop-code-box, .x-drop-code-expand-btn, .x-drop-code-copy-btn, .x-media-cell, .x-media-grid, .x-poll-card, .x-spoiler-overlay, .x-spoiler-reveal-btn, .x-spoiler-hide-btn, .x-media-error-fallback, .x-video-error-fallback, .x-media-expand-btn, .x-media-alt-badge')) return;
      this.openRepliesDrawer(drop);
    });

    this.bindPollActions(card, drop);
    this.bindSpoilerActions(card, drop);
    this.hydrateDropMedia(card);
    return card;
  }

  async renderProfileFilteredDrops() {
    const stream = document.getElementById('globalDropProfileStream');
    if (!stream) return;

    let drops = [...this.cachedProfileDrops];

    if (this.currentProfileTab === 'videos') {
      const videoDrops = drops.filter(d => extractDropMediaEntries(d).some(m => m.type === 'video'));
      if (!videoDrops.length) {
        stream.innerHTML = `
          <div style="padding: 48px 20px; text-align: center; color: var(--x-text-secondary);">
            <i class="fa-solid fa-video-slash" style="font-size: 32px; color: var(--x-green); opacity: 0.8; margin-bottom: 12px; display: block;"></i>
            <h3 style="font-size: 18px; font-weight: 800; color: #ffffff; margin-bottom: 4px;">No videos uploaded yet</h3>
            <p style="font-size: 13.5px; max-width: 320px; margin: 0 auto; line-height: 1.4;">When this user posts video clips or reels on Global Drop, they will be showcased here.</p>
          </div>
        `;
        return;
      }

      stream.innerHTML = '<div class="x-profile-videos-grid"></div>';
      const grid = stream.querySelector('.x-profile-videos-grid');
      const frag = document.createDocumentFragment();
      videoDrops.forEach(drop => {
        const videoEntry = extractDropMediaEntries(drop).find(m => m.type === 'video');
        if (!videoEntry) return;
        const vUrl = withVideoPosterHint(videoEntry.url);
        const card = document.createElement('div');
        card.className = 'x-profile-video-card';
        card.innerHTML = `
          <video src="${this.escapeHtml(vUrl)}" preload="metadata" muted playsinline></video>
          <div class="x-profile-video-card-overlay">
            <span class="x-profile-video-play-tag"><i class="fa-solid fa-play"></i> VIDEO</span>
            <div class="x-profile-video-footer-block">
              <div class="x-profile-video-caption">${this.escapeHtml(drop.content || 'Video drop')}</div>
              <div class="x-profile-video-footer">
                <span><i class="fa-regular fa-heart"></i> ${this.escapeHtml(String(drop.likesCount || 0))} Likes</span>
                <span><i class="fa-solid fa-chart-simple"></i> ${this.escapeHtml(String(this.formatCompactNumber(drop.viewsCount || 1)))} Views</span>
              </div>
            </div>
          </div>
        `;
        const profVideo = card.querySelector('video');
        let triedRaw = false;
        profVideo?.addEventListener('error', () => {
          if (!triedRaw && videoEntry.rawUrl && profVideo.src && !profVideo.src.startsWith(videoEntry.rawUrl)) {
            triedRaw = true;
            profVideo.src = withVideoPosterHint(videoEntry.rawUrl);
            return;
          }
          this.renderVideoFallbackCard(card, profVideo, null, 'Video Preview Unavailable');
        });
        card.addEventListener('click', (e) => {
          if (e.target.closest('.x-video-retry-btn')) return;
          this.openRepliesDrawer(drop);
        });
        frag.appendChild(card);
      });
      grid.appendChild(frag);
      return;
    } else if (this.currentProfileTab === 'media') {
      drops = drops.filter(d => extractDropMediaEntries(d).length > 0);
    } else if (this.currentProfileTab === 'likes') {
      drops = this.cachedDrops.filter(d => Array.isArray(d.likes) && d.likes.includes(this.currentProfileUid));
    } else if (this.currentProfileTab === 'replies') {
      drops = drops.filter(d => (d.repliesCount || 0) > 0 || d.replyToDropId);
    } else if (this.currentProfileTab === 'reposts') {
      const targetUid = this.currentProfileUid;
      if (targetUid && this._profileRepostsLoadedForUid !== targetUid) {
        stream.innerHTML = `
          <div style="padding: 40px; text-align: center; color: var(--x-text-secondary);">
            <i class="fa-solid fa-spinner fa-spin" style="font-size: 22px; color: var(--x-green); margin-bottom: 8px; display: block;"></i>
            <span>Loading reposts...</span>
          </div>
        `;
        await this._loadProfileReposts(targetUid);
        if (this.currentProfileUid !== targetUid || this.currentProfileTab !== 'reposts') return;
      }
      drops = targetUid ? this._mergeProfileReposts(targetUid) : [];
    }

    if (!drops.length) {
      const isReposts = this.currentProfileTab === 'reposts';
      stream.innerHTML = `
        <div style="padding: 48px 20px; text-align: center; color: var(--x-text-secondary);">
          <i class="${isReposts ? 'fa-solid fa-retweet' : 'fa-regular fa-folder-open'}" style="font-size: 32px; color: var(--x-green); opacity: 0.8; margin-bottom: 12px; display: block;"></i>
          <h3 style="font-size: 18px; font-weight: 800; color: #ffffff; margin-bottom: 4px;">No ${this.currentProfileTab} yet</h3>
          <p style="font-size: 13.5px; max-width: 320px; margin: 0 auto; line-height: 1.4;">${isReposts ? 'When this transmitter reposts drops, they will appear here.' : `When this transmitter posts ${this.currentProfileTab}, they will appear here.`}</p>
        </div>
      `;
      return;
    }

    const myUid = this.getUID();
    const isRepostTab = (this.currentProfileTab === 'reposts');
    this._renderChunkedStream(
      stream,
      drops,
      (drop) => this._buildProfileStreamCard(drop, { myUid, isRepost: isRepostTab }),
      { chunkSize: 20 }
    );
  }

  async _loadTaggableUsers(force = false) {
    const now = Date.now();
    if (!force && Array.isArray(this._directoryUsersCache) && (now - (this._directoryUsersFetchedAt || 0) < 45000)) {
      return this._directoryUsersCache;
    }
    const myUid = this.getUID();
    const map = new Map();
    const friendUids = new Set();
    const followingUids = new Set(Array.isArray(window.myFollowing) ? window.myFollowing : []);

    const upsert = (uid, name, handle, avatar, flags = {}) => {
      const cleanUid = String(uid || '').trim();
      const rawName = String(name || handle || '').trim();
      const normHandle = String(handle || rawName.toLowerCase().replace(/\s+/g, '_')).replace(/^@/, '').trim();
      if (!cleanUid && !normHandle) return;
      const key = cleanUid || ('handle:' + normHandle.toLowerCase());
      const safeAvatar = this._sanitizeProfileMediaUrl(avatar, '');
      const prev = map.get(key) || { uid: cleanUid, name: rawName || normHandle, handle: normHandle, avatar: safeAvatar || 'logo.jpg', isFriend: false, isFollowing: false };
      map.set(key, {
        uid: cleanUid || prev.uid,
        name: rawName || prev.name || normHandle,
        handle: normHandle || prev.handle,
        avatar: (safeAvatar && safeAvatar !== 'logo.jpg') ? safeAvatar : (prev.avatar || 'logo.jpg'),
        isFriend: Boolean(prev.isFriend || flags.isFriend || (cleanUid && friendUids.has(cleanUid))),
        isFollowing: Boolean(prev.isFollowing || flags.isFollowing || (cleanUid && followingUids.has(cleanUid)))
      });
    };

    // 1. In-memory chat contacts / users (actual friends)
    if (Array.isArray(window.allUsers)) {
      window.allUsers.forEach(u => {
        const uid = u?.uid || u?.id;
        if (uid) friendUids.add(uid);
        upsert(uid, u?.displayName || u?.name || u?.username, u?.username || u?.handle, u?.profilePic || u?.profilePicUrl || u?.photoURL, { isFriend: true });
      });
    }
    if (Array.isArray(window.contacts)) {
      window.contacts.forEach(c => {
        const uid = c?.uid || c?.id || c?.contactId;
        if (uid) friendUids.add(uid);
        upsert(uid, c?.displayName || c?.name || c?.nickname || c?.username, c?.username || c?.handle, c?.profilePic || c?.photoURL, { isFriend: true });
      });
    }

    // 2. Firestore: own user contacts/approvedChatUsers/following + directory users
    if (db) {
      if (myUid && myUid !== 'guest') {
        try {
          const [mySnap, subContactsSnap] = await Promise.all([
            getDoc(doc(db, 'users', myUid)).catch(() => null),
            getDocs(query(collection(db, 'users', myUid, 'contacts'), limit(150))).catch(() => null)
          ]);
          if (mySnap && mySnap.exists()) {
            const me = mySnap.data() || {};
            (Array.isArray(me.contacts) ? me.contacts : []).forEach(id => id && friendUids.add(id));
            (Array.isArray(me.approvedChatUsers) ? me.approvedChatUsers : []).forEach(id => id && friendUids.add(id));
            (Array.isArray(me.following) ? me.following : []).forEach(id => { if (id) { followingUids.add(id); friendUids.add(id); } });
            (Array.isArray(me.followers) ? me.followers : []).forEach(id => id && friendUids.add(id));
          }
          if (subContactsSnap) {
            subContactsSnap.forEach(d => {
              const c = d.data() || {};
              const uid = c.uid || c.contactUid || d.id;
              if (uid) friendUids.add(uid);
              upsert(uid, c.displayName || c.name || c.nickname || c.username, c.username || c.handle, c.profilePic || c.photoURL, { isFriend: true });
            });
          }
        } catch (_) {}
      }
      try {
        const usersSnap = await getDocs(query(collection(db, 'users'), limit(300)));
        usersSnap.forEach(d => {
          const u = d.data() || {};
          const uid = u.uid || d.id;
          const emailPrefix = typeof u.email === 'string' ? u.email.split('@')[0] : '';
          const name = u.displayName || u.name || u.username || emailPrefix || ('User ' + uid.slice(0, 5));
          const handle = u.username || emailPrefix || name.toLowerCase().replace(/\s+/g, '_');
          upsert(uid, name, handle, u.profilePic || u.profilePicUrl || u.photoURL);
        });
      } catch (err) {
        console.warn('[GLOBAL DROP] Directory users load failed:', err?.message || err);
      }
    }

    // 3. Merge Global Drop authors
    if (Array.isArray(this.cachedDrops)) {
      this.cachedDrops.forEach(d => {
        const uid = d?.authorId || d?.userId;
        if (uid || d?.authorHandle) {
          upsert(uid, d.authorName, d.authorHandle, d.authorPhoto);
        }
      });
    }

    // Re-evaluate friend/following flags and sort Friends first, then Following, then Alphabetical
    const list = Array.from(map.values()).map(u => ({
      ...u,
      isFriend: Boolean(u.isFriend || (u.uid && friendUids.has(u.uid))),
      isFollowing: Boolean(u.isFollowing || (u.uid && followingUids.has(u.uid)))
    })).filter(u => !myUid || u.uid !== myUid || u.handle);

    list.sort((a, b) => {
      if (a.isFriend !== b.isFriend) return a.isFriend ? -1 : 1;
      if (a.isFollowing !== b.isFollowing) return a.isFollowing ? -1 : 1;
      return String(a.name || a.handle).localeCompare(String(b.name || b.handle));
    });

    this._directoryUsersCache = list;
    this._directoryUsersFetchedAt = now;
    return list;
  }

  bindMentionTagging() {
    const setupField = (textareaId, triggerBtnId, suggestBoxId) => {
      const textarea = document.getElementById(textareaId);
      const triggerBtn = document.getElementById(triggerBtnId);
      const suggestBox = document.getElementById(suggestBoxId);
      if (!textarea || !suggestBox) return;

      let activeRange = null;
      let activeIndex = 0;
      let currentItems = [];

      const hideBox = () => {
        suggestBox.style.display = 'none';
        suggestBox.innerHTML = '';
        activeRange = null;
        currentItems = [];
      };

      const insertMention = (handleRaw) => {
        const clean = String(handleRaw || '').replace(/^@/, '').trim().replace(/\s+/g, '_').replace(/[^a-zA-Z0-9_.-]/g, '');
        if (!clean) return hideBox();
        const val = textarea.value || '';
        const start = activeRange ? activeRange.start : (textarea.selectionStart ?? val.length);
        const end = activeRange ? activeRange.end : (textarea.selectionEnd ?? val.length);
        const prefixChar = (start > 0 && !/[\s(\[\"']/.test(val.charAt(start - 1))) ? ' ' : '';
        const inserted = prefixChar + '@' + clean + ' ';
        textarea.value = val.slice(0, start) + inserted + val.slice(end);
        const nextCursor = start + inserted.length;
        textarea.focus();
        try { textarea.setSelectionRange(nextCursor, nextCursor); } catch (_) {}
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
        hideBox();
      };

      const renderSuggestions = async (queryText, range) => {
        activeRange = range;
        const users = await this._loadTaggableUsers();
        const q = String(queryText || '').trim().toLowerCase();
        const qNoSpace = q.replace(/\s+/g, '_');
        let matches = users.filter(u => {
          if (!q) return true;
          const n = String(u.name || '').toLowerCase();
          const h = String(u.handle || '').toLowerCase();
          return n.includes(q) || h.includes(q) || h.includes(qNoSpace);
        }).slice(0, 8);

        const items = [...matches];
        if (q) {
          const customHandle = q.replace(/\s+/g, '_').replace(/[^a-zA-Z0-9_.-]/g, '');
          if (customHandle && !items.some(i => i.handle.toLowerCase() === customHandle.toLowerCase())) {
            items.push({ uid: '', name: 'Tag friend @' + customHandle, handle: customHandle, avatar: 'logo.jpg', isCustom: true });
          }
        }

        if (!items.length) {
          suggestBox.innerHTML = '<div class="x-mention-empty">Type any friend username after @ to tag them</div>';
          suggestBox.style.display = 'block';
          currentItems = [];
          return;
        }

        currentItems = items;
        activeIndex = 0;
        suggestBox.innerHTML = items.map((u, idx) => {
          const badge = u.isCustom ? '<span class="x-mention-badge custom">Custom Tag</span>' : (u.isFriend ? '<span class="x-mention-badge friend">Friend</span>' : (u.isFollowing ? '<span class="x-mention-badge">Following</span>' : ''));
          return `
            <button type="button" class="x-mention-suggest-item ${idx === 0 ? 'active' : ''}" data-mention-handle="${this.escapeHtml(u.handle)}">
              <img class="x-mention-avatar" src="${this.escapeHtml(u.avatar || 'logo.jpg')}" alt="" onerror="this.src='logo.jpg'" />
              <div class="x-mention-meta">
                <div class="x-mention-name-row">
                  <span class="x-mention-name">${this.escapeHtml(u.name || u.handle)}</span>
                  ${badge}
                </div>
                <span class="x-mention-handle">@${this.escapeHtml(u.handle)}</span>
              </div>
            </button>`;
        }).join('');
        suggestBox.style.display = 'block';

        suggestBox.querySelectorAll('.x-mention-suggest-item').forEach(btn => {
          btn.addEventListener('mousedown', (ev) => {
            ev.preventDefault();
            insertMention(btn.getAttribute('data-mention-handle'));
          });
        });
      };

      const checkAtTrigger = () => {
        const pos = textarea.selectionStart ?? (textarea.value || '').length;
        const before = (textarea.value || '').slice(0, pos);
        const match = before.match(/(?:^|[\s(\[\"'])@([a-zA-Z0-9_ .-]{0,32})$/);
        if (!match) {
          hideBox();
          return;
        }
        const typed = match[1] || '';
        if (typed.split(' ').length > 2) {
          hideBox();
          return;
        }
        const atIdx = before.lastIndexOf('@');
        renderSuggestions(typed, { start: atIdx, end: pos });
      };

      textarea.addEventListener('input', checkAtTrigger);
      textarea.addEventListener('click', checkAtTrigger);
      textarea.addEventListener('keydown', (e) => {
        if (suggestBox.style.display === 'none' || !currentItems.length) return;
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          activeIndex = (activeIndex + 1) % currentItems.length;
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          activeIndex = (activeIndex - 1 + currentItems.length) % currentItems.length;
        } else if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault();
          const picked = currentItems[activeIndex];
          if (picked) insertMention(picked.handle);
          return;
        } else if (e.key === 'Escape') {
          e.preventDefault();
          hideBox();
          return;
        } else {
          return;
        }
        suggestBox.querySelectorAll('.x-mention-suggest-item').forEach((el, i) => {
          el.classList.toggle('active', i === activeIndex);
        });
      });

      triggerBtn?.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const pos = textarea.selectionStart ?? (textarea.value || '').length;
        const val = textarea.value || '';
        const before = val.slice(0, pos);
        const existingMatch = before.match(/(?:^|[\s(\[\"'])@([a-zA-Z0-9_.-]{0,32})$/);
        if (!existingMatch) {
          const needSpace = pos > 0 && !/[\s(\[\"']/.test(val.charAt(pos - 1));
          const addStr = (needSpace ? ' ' : '') + '@';
          textarea.value = before + addStr + val.slice(pos);
          const nextPos = pos + addStr.length;
          textarea.focus();
          try { textarea.setSelectionRange(nextPos, nextPos); } catch (_) {}
          textarea.dispatchEvent(new Event('input', { bubbles: true }));
        } else {
          textarea.focus();
          checkAtTrigger();
        }
      });

      document.addEventListener('click', (ev) => {
        if (!ev.target.closest('#' + suggestBoxId) && ev.target !== textarea && ev.target !== triggerBtn && !triggerBtn?.contains(ev.target)) {
          hideBox();
        }
      });
    };

    setupField('globalDropTextarea', 'globalDropAddMentionBtn', 'globalDropMentionSuggest');
    setupField('globalDropReplyInput', 'globalDropThreadAddMentionBtn', 'globalDropThreadMentionSuggest');
  }

  bindSearchEngine() {
    const toggleBtn = document.getElementById('globalDropSearchToggleBtn');
    const headerBar = document.getElementById('globalDropHeaderSearchBar');
    const headerInput = document.getElementById('globalDropHeaderSearchInput');
    const headerClear = document.getElementById('globalDropHeaderSearchClearBtn');
    const headerResults = document.getElementById('globalDropSearchUserResults');
    const desktopInput = document.getElementById('globalDropSearchInput');
    const desktopClear = document.getElementById('globalDropDesktopSearchClearBtn');
    const desktopResults = document.getElementById('globalDropDesktopSearchUserResults');

    const renderUserMatches = async (rawQuery, resultsEl) => {
      if (!resultsEl) return;
      const q = String(rawQuery || '').trim().toLowerCase().replace(/^@/, '');
      if (!q) {
        resultsEl.style.display = 'none';
        resultsEl.innerHTML = '';
        return;
      }
      const users = await this._loadTaggableUsers();
      const matches = users.filter(u => {
        const n = String(u.name || '').toLowerCase();
        const h = String(u.handle || '').toLowerCase();
        return n.includes(q) || h.includes(q);
      }).slice(0, 8);

      if (!matches.length) {
        resultsEl.innerHTML = `<div class="x-search-user-empty">No user matching "@${this.escapeHtml(q)}" — showing matching drops below</div>`;
        resultsEl.style.display = 'block';
        return;
      }

      const myUid = this.getUID();
      const myFollowingSet = new Set(Array.isArray(window.myFollowing) ? window.myFollowing : []);
      resultsEl.innerHTML = '';
      const heading = document.createElement('div');
      heading.className = 'x-search-results-heading';
      heading.textContent = 'People & Friends';
      resultsEl.appendChild(heading);

      matches.forEach(u => {
        const row = document.createElement('div');
        row.className = 'x-search-user-row';
        const isSelf = u.uid && u.uid === myUid;
        let isFollowing = Boolean(u.uid && myFollowingSet.has(u.uid));
        const badgeHtml = u.isFriend ? '<span class="x-mention-badge friend">Friend</span>' : '';
        row.innerHTML = `
          <img class="x-search-user-avatar" src="${this.escapeHtml(u.avatar || 'logo.jpg')}" alt="" onerror="this.src='logo.jpg'" />
          <div class="x-search-user-info">
            <div class="x-mention-name-row">
              <strong class="x-search-user-name">${this.escapeHtml(u.name)}</strong>
              ${badgeHtml}
            </div>
            <span class="x-search-user-handle">@${this.escapeHtml(u.handle)}</span>
          </div>`;
        row.addEventListener('click', (ev) => {
          if (ev.target?.closest('.x-follow-action-btn')) return;
          resultsEl.style.display = 'none';
          if (u.uid) {
            this.openUserProfile(u.uid, { name: u.name, handle: u.handle, photo: u.avatar });
          } else {
            this.openProfileByHandle(u.handle);
          }
        });
        if (!isSelf && u.uid) {
          const fBtn = document.createElement('button');
          fBtn.type = 'button';
          fBtn.className = `x-follow-action-btn ${isFollowing ? 'following' : ''}`;
          fBtn.textContent = isFollowing ? 'Following' : 'Follow';
          fBtn.addEventListener('click', async (ev) => {
            ev.stopPropagation();
            isFollowing = !isFollowing;
            fBtn.className = `x-follow-action-btn ${isFollowing ? 'following' : ''}`;
            fBtn.textContent = isFollowing ? 'Following' : 'Follow';
            await this._applyFollowMutation(myUid, u.uid, isFollowing, u.handle).catch(() => {});
          });
          row.appendChild(fBtn);
        }
        resultsEl.appendChild(row);
      });
      resultsEl.style.display = 'block';
    };

    let searchTimer = null;
    const applySearch = (val, source) => {
      this.searchQuery = String(val || '');
      if (source !== 'header' && headerInput && headerInput.value !== this.searchQuery) headerInput.value = this.searchQuery;
      if (source !== 'desktop' && desktopInput && desktopInput.value !== this.searchQuery) desktopInput.value = this.searchQuery;
      if (headerClear) headerClear.style.display = this.searchQuery ? 'inline-flex' : 'none';
      if (desktopClear) desktopClear.style.display = this.searchQuery ? 'inline-flex' : 'none';
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        this.filterAndRenderCachedDrops();
        if (headerBar && headerBar.style.display !== 'none') renderUserMatches(this.searchQuery, headerResults);
        if (desktopInput && document.activeElement === desktopInput) renderUserMatches(this.searchQuery, desktopResults);
        else if (!this.searchQuery && desktopResults) desktopResults.style.display = 'none';
      }, 140);
    };

    toggleBtn?.addEventListener('click', () => {
      if (!headerBar) return;
      const willOpen = headerBar.style.display === 'none' || !headerBar.style.display;
      headerBar.style.display = willOpen ? 'block' : 'none';
      toggleBtn.classList.toggle('active', willOpen);
      if (willOpen) {
        this._loadTaggableUsers();
        setTimeout(() => headerInput?.focus(), 40);
      } else if (headerResults) {
        headerResults.style.display = 'none';
      }
    });

    headerInput?.addEventListener('input', (e) => applySearch(e.target.value, 'header'));
    desktopInput?.addEventListener('input', (e) => applySearch(e.target.value, 'desktop'));
    headerInput?.addEventListener('focus', () => { if (headerInput.value) renderUserMatches(headerInput.value, headerResults); });
    desktopInput?.addEventListener('focus', () => { if (desktopInput.value) renderUserMatches(desktopInput.value, desktopResults); });

    const clearAll = () => {
      applySearch('', 'clear');
      if (headerResults) headerResults.style.display = 'none';
      if (desktopResults) desktopResults.style.display = 'none';
    };
    headerClear?.addEventListener('click', clearAll);
    desktopClear?.addEventListener('click', clearAll);

    document.addEventListener('click', (ev) => {
      if (desktopResults && !ev.target.closest('.x-search-box-wrap')) desktopResults.style.display = 'none';
    });
  }

  async _applyFollowMutation(myUid, targetUid, shouldFollow, handleHint = 'user') {
    if (!db || !myUid || !targetUid || myUid === targetUid) return false;
    const myRef = doc(db, 'users', myUid);
    const targetRef = doc(db, 'users', targetUid);
    if (!Array.isArray(window.myFollowing)) window.myFollowing = [];
    if (shouldFollow) {
      if (!window.myFollowing.includes(targetUid)) window.myFollowing.push(targetUid);
      await updateDoc(myRef, { following: arrayUnion(targetUid) });
      await updateDoc(targetRef, { followers: arrayUnion(myUid) }).catch(() => {});
      if (window.showNotif) window.showNotif(`Now following @${handleHint}`, 'success');
    } else {
      window.myFollowing = window.myFollowing.filter(id => id !== targetUid);
      await updateDoc(myRef, { following: arrayRemove(targetUid) });
      await updateDoc(targetRef, { followers: arrayRemove(myUid) }).catch(() => {});
      if (window.showNotif) window.showNotif(`Unfollowed @${handleHint}`, 'info');
    }
    try {
      localStorage.setItem('nex_following_count', String(window.myFollowing.length));
    } catch (_) {}
    const drawerFollowing = document.getElementById('globalDropDrawerFollowingCount');
    if (drawerFollowing) drawerFollowing.textContent = this.formatCompactNumber(window.myFollowing.length);
    return true;
  }

  _ensureFollowListModal() {
    let modal = document.getElementById('globalDropFollowListModal');
    if (modal) return modal;
    modal = document.createElement('div');
    modal.id = 'globalDropFollowListModal';
    modal.className = 'x-follow-modal-overlay';
    modal.style.display = 'none';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.innerHTML = `
      <div class="x-follow-modal-card">
        <header class="x-follow-modal-header">
          <button type="button" id="globalDropFollowCloseBtn" class="x-thread-back-btn" title="Back" aria-label="Back">
            <i class="fa-solid fa-arrow-left"></i>
          </button>
          <div class="x-follow-modal-title-wrap">
            <span id="globalDropFollowModalTitle" class="x-follow-modal-title">Connections</span>
            <span id="globalDropFollowModalSub" class="x-follow-modal-sub">@node</span>
          </div>
        </header>
        <div class="x-follow-modal-tabs">
          <button type="button" class="x-follow-tab-btn" data-follow-mode="followers" id="globalDropFollowTabFollowers">
            <span>Followers</span>
            <span class="x-follow-tab-count" id="globalDropFollowTabFollowersCount">0</span>
          </button>
          <button type="button" class="x-follow-tab-btn" data-follow-mode="following" id="globalDropFollowTabFollowing">
            <span>Following</span>
            <span class="x-follow-tab-count" id="globalDropFollowTabFollowingCount">0</span>
          </button>
        </div>
        <div id="globalDropFollowListBody" class="x-follow-modal-body"></div>
      </div>`;
    document.body.appendChild(modal);

    const closeFn = () => { modal.style.display = 'none'; };
    modal.querySelector('#globalDropFollowCloseBtn')?.addEventListener('click', closeFn);
    modal.addEventListener('click', (e) => { if (e.target === modal) closeFn(); });
    modal.querySelectorAll('.x-follow-tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const nextMode = btn.getAttribute('data-follow-mode') || 'followers';
        if (this._followModalUid) this.openFollowListModal(this._followModalUid, nextMode);
      });
    });
    return modal;
  }

  async openFollowListModal(targetUid, mode = 'followers') {
    const uid = targetUid || this.getUID();
    if (!uid) return;
    this._followModalUid = uid;
    this._followModalMode = mode === 'following' ? 'following' : 'followers';

    const modal = this._ensureFollowListModal();
    const titleEl = modal.querySelector('#globalDropFollowModalTitle');
    const subEl = modal.querySelector('#globalDropFollowModalSub');
    const bodyEl = modal.querySelector('#globalDropFollowListBody');
    const tabFollowers = modal.querySelector('#globalDropFollowTabFollowers');
    const tabFollowing = modal.querySelector('#globalDropFollowTabFollowing');
    const tabFollowersCount = modal.querySelector('#globalDropFollowTabFollowersCount');
    const tabFollowingCount = modal.querySelector('#globalDropFollowTabFollowingCount');

    tabFollowers?.classList.toggle('active', this._followModalMode === 'followers');
    tabFollowing?.classList.toggle('active', this._followModalMode === 'following');
    modal.style.display = 'flex';

    if (bodyEl) {
      bodyEl.innerHTML = `
        <div class="x-follow-empty">
          <i class="fa-solid fa-spinner fa-spin" style="color: var(--x-green); font-size: 20px; margin-bottom: 8px;"></i>
          <span>Loading ${this._followModalMode}...</span>
        </div>`;
    }

    const myUid = this.getUID();
    let targetData = (this.currentProfileUid === uid && this.currentProfileUserData) ? { ...this.currentProfileUserData } : {};
    let followersIds = Array.isArray(targetData.followers) ? [...targetData.followers] : [];
    let followingIds = Array.isArray(targetData.following) ? [...targetData.following] : [];

    if (db) {
      try {
        const uSnap = await getDoc(doc(db, 'users', uid));
        if (uSnap.exists()) {
          targetData = uSnap.data() || {};
          followersIds = Array.isArray(targetData.followers) ? [...targetData.followers] : [];
          followingIds = Array.isArray(targetData.following) ? [...targetData.following] : [];
        }
        // Reconcile any users whose following array contains target uid
        const reverseSnap = await getDocs(query(collection(db, 'users'), where('following', 'array-contains', uid), limit(100))).catch(() => null);
        if (reverseSnap) {
          const fSet = new Set(followersIds);
          reverseSnap.forEach(d => fSet.add(d.id));
          followersIds = Array.from(fSet);
        }
        // Sync own myFollowing / myFollowers state if viewing self
        if (uid === myUid) {
          window.myFollowing = followingIds;
          window.myFollowers = followersIds;
          try {
            localStorage.setItem('nex_following_count', String(followingIds.length));
            localStorage.setItem('nex_followers_count', String(followersIds.length));
          } catch (_) {}
        }
      } catch (err) {
        console.warn('[GLOBAL DROP FOLLOW LIST] Fetch error:', err);
      }
    }

    const tName = targetData.displayName || targetData.username || targetData.name || (uid === myUid ? this.getUsername() : 'Transmitter');
    const tHandle = (targetData.username || tName.toLowerCase().replace(/\s+/g, '_')).replace(/^@/, '');
    if (titleEl) titleEl.textContent = tName;
    if (subEl) subEl.textContent = '@' + tHandle;
    if (tabFollowersCount) tabFollowersCount.textContent = this.formatCompactNumber(followersIds.length);
    if (tabFollowingCount) tabFollowingCount.textContent = this.formatCompactNumber(followingIds.length);

    const activeIds = (this._followModalMode === 'following' ? followingIds : followersIds).filter(Boolean);
    if (!activeIds.length) {
      if (bodyEl) {
        bodyEl.innerHTML = `
          <div class="x-follow-empty">
            <i class="fa-solid fa-user-group" style="font-size: 24px; opacity: 0.5; margin-bottom: 10px;"></i>
            <strong>${this._followModalMode === 'followers' ? 'No followers yet' : 'Not following anyone yet'}</strong>
            <span>${this._followModalMode === 'followers' ? 'When nodes follow @' + this.escapeHtml(tHandle) + ', they will appear here.' : 'Follow voices in Global Drop to see them here.'}</span>
          </div>`;
      }
      return;
    }

    const myFollowingSet = new Set(Array.isArray(window.myFollowing) ? window.myFollowing : (uid === myUid ? followingIds : []));
    const myFollowersSet = new Set(Array.isArray(window.myFollowers) ? window.myFollowers : (uid === myUid ? followersIds : []));

    // Hydrate user cards in parallel (capped to 60 at a time)
    const profiles = await Promise.all(activeIds.slice(0, 60).map(async (peerUid) => {
      let pData = null;
      if (Array.isArray(window.allUsers)) {
        pData = window.allUsers.find(u => (u?.uid || u?.id) === peerUid) || null;
      }
      if (!pData && db) {
        try {
          const snap = await getDoc(doc(db, 'users', peerUid));
          if (snap.exists()) pData = snap.data();
        } catch (_) {}
      }
      if (!pData && Array.isArray(this.cachedDrops)) {
        const d = this.cachedDrops.find(item => (item?.authorId || item?.userId) === peerUid);
        if (d) {
          pData = { displayName: d.authorName, username: d.authorHandle, profilePic: d.authorPhoto };
        }
      }
      const name = pData?.displayName || pData?.username || pData?.name || ('Node ' + peerUid.slice(0, 6));
      const handle = String(pData?.username || name.toLowerCase().replace(/\s+/g, '_')).replace(/^@/, '');
      const avatar =
        this._sanitizeProfileMediaUrl(pData?.profilePic, '') ||
        this._sanitizeProfileMediaUrl(pData?.photoURL, '') ||
        this._sanitizeProfileMediaUrl(pData?.profilePicUrl, '') ||
        'logo.jpg';
      const bio = pData?.bio || pData?.status || '';
      return { uid: peerUid, name, handle, avatar, bio };
    }));

    if (!bodyEl) return;
    bodyEl.innerHTML = '';
    profiles.forEach(user => {
      const row = document.createElement('div');
      row.className = 'x-follow-user-row';
      const isSelf = user.uid === myUid;
      let isFollowing = myFollowingSet.has(user.uid);
      const followsMe = myFollowersSet.has(user.uid) || (uid === myUid && this._followModalMode === 'followers');
      const btnLabel = isFollowing ? 'Following' : (followsMe ? 'Follow back' : 'Follow');

      row.innerHTML = `
        <img class="x-follow-user-avatar" src="${this.escapeHtml(user.avatar)}" alt="${this.escapeHtml(user.name)}" onerror="this.src='logo.jpg'" />
        <div class="x-follow-user-info">
          <div class="x-follow-user-name-line">
            <strong class="x-follow-user-name">${this.escapeHtml(user.name)}</strong>
            ${followsMe && !isSelf ? '<span class="x-follow-badge">Follows you</span>' : ''}
          </div>
          <span class="x-follow-user-handle">@${this.escapeHtml(user.handle)}</span>
          ${user.bio ? `<p class="x-follow-user-bio">${this.escapeHtml(user.bio)}</p>` : ''}
        </div>`;

      row.addEventListener('click', (ev) => {
        if (ev.target?.closest('.x-follow-action-btn')) return;
        modal.style.display = 'none';
        this.openUserProfile(user.uid, { name: user.name, handle: user.handle, photo: user.avatar });
      });

      if (!isSelf) {
        const actionBtn = document.createElement('button');
        actionBtn.type = 'button';
        actionBtn.className = `x-follow-action-btn ${isFollowing ? 'following' : ''}`;
        actionBtn.textContent = btnLabel;
        actionBtn.addEventListener('click', async (ev) => {
          ev.stopPropagation();
          isFollowing = !isFollowing;
          actionBtn.className = `x-follow-action-btn ${isFollowing ? 'following' : ''}`;
          actionBtn.textContent = isFollowing ? 'Following' : (followsMe ? 'Follow back' : 'Follow');
          try {
            await this._applyFollowMutation(myUid, user.uid, isFollowing, user.handle);
            if (uid === myUid && tabFollowingCount) {
              tabFollowingCount.textContent = this.formatCompactNumber(Array.isArray(window.myFollowing) ? window.myFollowing.length : 0);
            }
          } catch (err) {
            console.warn('[GLOBAL DROP FOLLOW LIST] Toggle failed:', err);
          }
        });
        row.appendChild(actionBtn);
      }
      bodyEl.appendChild(row);
    });
  }
}

// Global Singleton
const globalDropEngine = new GlobalDropEngine();
if (typeof window !== 'undefined') {
  window.globalDropEngine = globalDropEngine;
}
window.openGlobalDropUserProfile = (uid, data) => globalDropEngine.openUserProfile(uid, data);

export function initGlobalDropEngine() {
  globalDropEngine.init();
  globalDropEngine.subscribeFeed();
}

export { globalDropEngine };

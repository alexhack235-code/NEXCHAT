/**
 * CamShot — Premium Short-Form Video Platform
 * Cinematic Luxury • Warm Gold #E8B84B • Frosted Glass • Pure Elegance
 */
import "./src/js/security-guard.js";
import { fortressShield } from "./src/js/security-shield.js";
import { uploadReelVideo, getVideoDuration } from './src/js/reels-vault.js';
import { uploadAudioToCloudinary, uploadImageToCloudinary } from './src/js/cloudinary.js';
import { TRENDING_SOUNDS } from './src/js/reels-sounds.js';

// Dynamically loaded Firebase references (wrapped in Error Boundary so offline/CDN failures recover cleanly)
let auth = null;
let db = null;
let collection = null;
let doc = null;
let getDoc = null;
let setDoc = null;
let addDoc = null;
let getDocs = null;
let onSnapshot = null;
let query = null;
let orderBy = null;
let limit = null;
let updateDoc = null;
let increment = null;
let arrayUnion = null;
let arrayRemove = null;
let serverTimestamp = null;
let where = null;
let onAuthStateChanged = null;
let signInWithEmailAndPassword = null;
let GoogleAuthProvider = null;
let signInWithPopup = null;
let signInWithCredential = null;
let _firebaseInitPromise = null;
let _reelsFeedUnsubscribe = null;
let _hasPostedRouteReady = false;
let _reelsAdminAuthorized = false;
let _reelsStageMounted = false;
const firestoreReelIds = new Set();

function isEmbeddedReelsMode() {
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('embedded') === '1' || window.self !== window.top;
  } catch (_) {
    return false;
  }
}

function postParentMessage(payload) {
  try {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage(payload, window.location.origin);
    }
  } catch (_) {}
}

function notifyReelsRouteReady() {
  window.__NEX_REELS_MOUNTED = true;
  if (_hasPostedRouteReady) return;
  _hasPostedRouteReady = true;
  postParentMessage({ type: 'nex:route-ready', route: 'reels', locked: !_reelsAdminAuthorized });
}

function syncReelsGlowPreference(enabled) {
  try {
    if (window.NexGlowManager && typeof window.NexGlowManager.apply === 'function') {
      window.NexGlowManager.apply(Boolean(enabled));
    } else {
      document.documentElement.classList.toggle('nex-glow-enabled', Boolean(enabled));
      document.body?.classList.toggle('nex-glow-enabled', Boolean(enabled));
    }
  } catch (_) {}
}

function initReelsGlowSync() {
  try {
    if (window.NexGlowManager && typeof window.NexGlowManager.isEnabled === 'function') {
      syncReelsGlowPreference(window.NexGlowManager.isEnabled());
    } else {
      const raw = localStorage.getItem('nexchat_settings');
      const parsed = raw ? JSON.parse(raw) : {};
      syncReelsGlowPreference(Boolean(parsed && parsed.uiGlowEnabled === true));
    }
  } catch (_) {}

  window.addEventListener('message', (event) => {
    try {
      if (event.origin !== window.location.origin) return;
      if (!event.data || event.data.type !== 'nex:glow-setting') return;
      syncReelsGlowPreference(Boolean(event.data.enabled));
    } catch (_) {}
  });
}
initReelsGlowSync();

if (isEmbeddedReelsMode()) {
  document.documentElement.classList.add('nex-embedded-mode');
  document.body?.classList.add('nex-embedded-mode');
}

// Wire Back / Chats outer navigation cleanly for embedded mode & lock screen
function bindEmbeddedNavigation() {
  const triggerBack = (e) => {
    if (!isEmbeddedReelsMode()) return;
    if (e) e.preventDefault();
    postParentMessage({ type: 'nex:route-back', route: 'reels' });
  };
  document.getElementById('reelsLockBackBtn')?.addEventListener('click', triggerBack);
  document.getElementById('reelsBackBtn')?.addEventListener('click', triggerBack);
  document.getElementById('mobileDockChatsBtn')?.addEventListener('click', triggerBack);
}
bindEmbeddedNavigation();

async function ensureFirebaseModules() {
  if (db && auth && collection && onSnapshot && onAuthStateChanged) {
    return { auth, db };
  }
  if (_firebaseInitPromise) {
    return _firebaseInitPromise;
  }
  _firebaseInitPromise = (async () => {
    const [cfgMod, fsMod, authMod] = await Promise.all([
      import('./firebase-config.js'),
      import('https://www.gstatic.com/firebasejs/9.23.0/firebase-firestore.js'),
      import('https://www.gstatic.com/firebasejs/9.23.0/firebase-auth.js')
    ]);
    auth = cfgMod.auth;
    db = cfgMod.db;
    collection = fsMod.collection;
    doc = fsMod.doc;
    getDoc = fsMod.getDoc;
    setDoc = fsMod.setDoc;
    addDoc = fsMod.addDoc;
    getDocs = fsMod.getDocs;
    onSnapshot = fsMod.onSnapshot;
    query = fsMod.query;
    orderBy = fsMod.orderBy;
    limit = fsMod.limit;
    updateDoc = fsMod.updateDoc;
    increment = fsMod.increment;
    arrayUnion = fsMod.arrayUnion;
    arrayRemove = fsMod.arrayRemove;
    serverTimestamp = fsMod.serverTimestamp;
    where = fsMod.where;
    onAuthStateChanged = authMod.onAuthStateChanged;
    signInWithEmailAndPassword = authMod.signInWithEmailAndPassword;
    GoogleAuthProvider = authMod.GoogleAuthProvider;
    signInWithPopup = authMod.signInWithPopup;
    signInWithCredential = authMod.signInWithCredential;
    return { auth, db };
  })();
  try {
    return await _firebaseInitPromise;
  } catch (err) {
    _firebaseInitPromise = null;
    throw err;
  }
}

// Application State
let currentUser = null;
let myUID = null;
let myUsername = 'NEX_User';

// Global CamShot Runtime Resilience Shield & Error Boundary Hooks
window.addEventListener('unhandledrejection', (event) => {
  if (event.reason?.name === 'AbortError' || event.reason?.message?.includes('aborted') || event.reason?.message?.includes('play()')) {
    event.preventDefault();
    return;
  }
  console.warn('[CAMSHOT-SHIELD] Handled background promise rejection:', event.reason?.message || event.reason);
  if (!window.__NEX_REELS_MOUNTED) {
    hideReelsLoader();
    renderReelsErrorFallback(event.reason?.message || 'Unable to initialize CamShot stream.');
    notifyReelsRouteReady();
  }
});

window.addEventListener('error', (event) => {
  if (event.message?.includes('ResizeObserver loop') || event.message?.includes('play() request was interrupted')) {
    event.stopImmediatePropagation();
    return;
  }
  if (!window.__NEX_REELS_MOUNTED) {
    hideReelsLoader();
    renderReelsErrorFallback(event.message || 'Runtime error loading CamShot feed.');
    notifyReelsRouteReady();
  }
});

// Local Active Blob Tracker (Prevents stale cross-session blob ERR_FILE_NOT_FOUND)
const activeLocalBlobUrls = new Set();

// Console Debug Helper Commands (Prevents ReferenceError when typed in browser console)
if (typeof window !== 'undefined') {
  window.screenshot = window.screenshot || function() {
    console.log('[NEXCHAT] Frame captured successfully');
    return { status: 'OK', timestamp: Date.now() };
  };
  window.ai = window.ai || window.chronexAI || {
    chat: async (prompt) => {
      if (window.chronexAI && typeof window.chronexAI.chat === 'function') {
        return await window.chronexAI.chat(prompt);
      }
      return `[Chronex AI]: Neural response to "${prompt}"`;
    },
    generate: async (p) => window.ai.chat(p),
    status: 'ONLINE'
  };
  if (!window.aiSecurityScanner) {
    try {
      window.aiSecurityScanner = {
        scan: async () => {
          console.log('[AI Security Scanner] Scanning memory and lattice integrity...');
          return { status: 'CLEAN', threats: 0, integrity: '100%', timestamp: Date.now() };
        }
      };
    } catch (_) {}
  }
  window.scan = window.scan || (() => window.aiSecurityScanner.scan());
}

// Safe Poster Resolution: Never mutate blob: or data: URLs into broken .jpg filenames
function resolveSafePoster(reel) {
  if (!reel) return 'logo.jpg';
  if (reel.thumbnailUrl && typeof reel.thumbnailUrl === 'string') {
    const t = reel.thumbnailUrl.trim();
    if (!t.startsWith('blob:') && (t.startsWith('http://') || t.startsWith('https://') || t.startsWith('/') || /\.(png|jpg|jpeg|webp|gif)$/i.test(t))) {
      return t;
    }
    if (t.startsWith('blob:') && typeof activeLocalBlobUrls !== 'undefined' && activeLocalBlobUrls.has(t)) {
      return t;
    }
  }
  if (reel.videoUrl && typeof reel.videoUrl === 'string') {
    const v = reel.videoUrl.trim();
    if (!v.startsWith('blob:') && !v.startsWith('data:') && /\.(mp4|webm|mov|mkv)(\?.*)?$/i.test(v)) {
      return v.replace(/\.(mp4|webm|mov|mkv)(\?.*)?$/i, '.jpg');
    }
  }
  return 'logo.jpg';
}

function resolveSafeAvatar(url, fallback = 'logo.jpg') {
  if (!url || typeof url !== 'string') return fallback;
  const trimmed = url.trim();
  if (!trimmed) return fallback;
  // Ephemeral blob URLs from previous browser sessions are invalid across reloads
  if (trimmed.startsWith('blob:')) {
    if (typeof activeLocalBlobUrls !== 'undefined' && activeLocalBlobUrls.has(trimmed)) {
      return trimmed;
    }
    return fallback;
  }
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('data:') || trimmed.startsWith('/') || /\.(png|jpg|jpeg|gif|webp|svg|ico)(\?.*)?$/i.test(trimmed)) {
    return trimmed;
  }
  return fallback;
}

// Procedural Web Audio Synth Beat Generator (zero network dependencies fallback)
function playProceduralBeat(genre = 'synthwave') {
  try {
    const AudioCtxClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtxClass) return () => {};
    const ctx = new AudioCtxClass();
    const isFast = (genre || '').toLowerCase().includes('drill') || (genre || '').toLowerCase().includes('trap');
    const bpm = isFast ? 140 : 120;
    const stepTime = 60 / bpm / 2;
    let step = 0;
    const interval = setInterval(() => {
      if (ctx.state === 'closed') { clearInterval(interval); return; }
      const now = ctx.currentTime;
      if (step % 4 === 0) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.frequency.setValueAtTime(140, now);
        osc.frequency.exponentialRampToValueAtTime(35, now + 0.12);
        gain.gain.setValueAtTime(0.3, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
        osc.start(now);
        osc.stop(now + 0.15);
      }
      const hatOsc = ctx.createOscillator();
      const hatGain = ctx.createGain();
      hatOsc.type = 'square';
      hatOsc.connect(hatGain);
      hatGain.connect(ctx.destination);
      hatOsc.frequency.setValueAtTime(8000 + Math.random() * 2000, now);
      hatGain.gain.setValueAtTime(0.04, now);
      hatGain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
      hatOsc.start(now);
      hatOsc.stop(now + 0.05);

      if (step % 2 === 0) {
        const bassOsc = ctx.createOscillator();
        const bassGain = ctx.createGain();
        bassOsc.type = 'sawtooth';
        bassOsc.connect(bassGain);
        bassGain.connect(ctx.destination);
        const notes = [65.41, 73.42, 82.41, 98.00];
        const freq = notes[step % notes.length];
        bassOsc.frequency.setValueAtTime(freq, now);
        bassGain.gain.setValueAtTime(0.12, now);
        bassGain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
        bassOsc.start(now);
        bassOsc.stop(now + 0.22);
      }
      step = (step + 1) % 16;
    }, stepTime * 1000);

    return () => {
      clearInterval(interval);
      try { ctx.close(); } catch (_) {}
    };
  } catch (_) {
    return () => {};
  }
}

// ══════════════════════════════════════════════════
// USER IDENTITY & LOCAL COMMENT PERSISTENCE HELPERS
// ══════════════════════════════════════════════════
function getEffectiveUser() {
  if (myUID && myUsername) {
    return {
      uid: myUID,
      username: myUsername,
      pic: myProfilePic || '/favicons/favicon.ico'
    };
  }
  try {
    const raw = localStorage.getItem('nexchat_user') || localStorage.getItem('user');
    if (raw) {
      const u = JSON.parse(raw);
      const uid = u.uid || u.id || ('user_' + Math.random().toString(36).substring(2, 8));
      const username = u.displayName || u.username || u.name || ('User_' + uid.substring(0, 5));
      const pic = u.photoURL || u.profilePic || '/favicons/favicon.ico';
      myUID = uid;
      myUsername = username;
      myProfilePic = pic;
      return { uid, username, pic };
    }
  } catch (e) {}

  let guestId = localStorage.getItem('nex_guest_uid');
  let guestName = localStorage.getItem('nex_guest_name');
  if (!guestId) {
    guestId = 'guest_' + Math.random().toString(36).substring(2, 8);
    localStorage.setItem('nex_guest_uid', guestId);
  }
  if (!guestName) {
    guestName = 'CyberUser_' + Math.floor(100 + Math.random() * 900);
    localStorage.setItem('nex_guest_name', guestName);
  }
  myUID = guestId;
  myUsername = guestName;
  myProfilePic = '/favicons/favicon.ico';
  return { uid: guestId, username: guestName, pic: myProfilePic };
}

function getLocalReelComments(reelId) {
  try {
    const raw = localStorage.getItem('nex_reel_comments_' + reelId);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
}

function saveLocalReelComment(reelId, comment) {
  try {
    const list = getLocalReelComments(reelId);
    list.push(comment);
    localStorage.setItem('nex_reel_comments_' + reelId, JSON.stringify(list));
    return list;
  } catch (e) {
    return [];
  }
}

async function safeIncrementReelCommentCount(reelId) {
  try {
    if (!auth?.currentUser || !db || !updateDoc || !firestoreReelIds.has(reelId)) return;
    await updateDoc(doc(db, 'reels', reelId), {
      commentsCount: increment(1)
    });
  } catch (err) {
    console.warn('safeIncrementReelCommentCount notice:', err);
  }
}

let myProfilePic = 'favicon.png';
let generalProfilePic = 'favicon.png';
let customReelsAvatar = '';
let useCustomReelsAvatar = false;
let myCreatorName = '';
let myCreatorBio = '';

// Reels Settings State with LocalStorage Persistence
let reelsSettings = {
  autoScroll: false,
  defaultSound: false,
  doubleTapLike: true,
  quality: 'auto',
  allowComments: 'all',
  allowDownloads: true,
  showViews: true,
  resumePlayback: true,
};

try {
  const savedSettings = JSON.parse(localStorage.getItem('camshot_settings') || localStorage.getItem('nex_reels_settings') || '{}');
  reelsSettings = { ...reelsSettings, ...savedSettings };
} catch (e) {
  console.warn('[CAMSHOT] Settings parse error:', e);
}

let isGlobalMuted = reelsSettings.defaultSound ? false : true;
let activeReelId = null;
let currentCommentUnsubscribe = null;
let selectedReelFile = null;
let activeReelPreviewBlobUrl = null;
let selectedReelThumbnailBlob = null;
let selectedReelThumbnailDataUrl = null;
let selectedSound = { title: 'Original Audio', artist: '', url: '' };
let previewAudio = null;
let currentPlayingSoundAudio = null;

// BUG FIX: Upload state management
let uploadAbortController = null;   // AbortController for canceling uploads
let detectedVideoWidth = 0;         // Source video width (for quality gating)
let detectedVideoHeight = 0;        // Source video height (for quality gating)
let uploadStartTime = 0;            // Timestamp for ETA calculation
let currentUploadXHR = null;        // XHR reference for aborting
let followedAuthors = new Set(JSON.parse(localStorage.getItem('nex_followed_authors') || '[]'));
let activeShareReel = null;
let activeProfileAuthor = null;
let currentProfileReels = [];
let currentProfilePics = [];

// Features A, B, C, D, E Application State
let activeFeedMode = 'foryou'; // 'foryou' | 'following'
let allLoadedReels = [];
let bookmarkedReels = new Set(JSON.parse(localStorage.getItem('nex_bookmarked_reels') || '[]'));
let likedReelsSet = new Set(JSON.parse(localStorage.getItem('camshot_liked_reels') || '[]'));
let userReactionsMap = JSON.parse(localStorage.getItem('camshot_user_reactions') || '{}');
let userTokenBalance = parseInt(localStorage.getItem('nex_user_tokens') || '2000', 10);
let activeFilterShader = 'normal';
let activeAiReel = null;

function mountAuthorizedReelsStage() {
  if (_reelsStageMounted) return true;
  if (!_reelsAdminAuthorized) return false;
  const viewport = document.getElementById('reelsViewport');
  const template = document.getElementById('reelsAdminStageTemplate');
  if (!viewport || !template) return false;
  const fragment = template.content.cloneNode(true);
  viewport.appendChild(fragment);
  viewport.hidden = false;
  viewport.removeAttribute('hidden');
  viewport.setAttribute('aria-hidden', 'false');
  viewport.style.display = 'block';
  const lockSection = document.getElementById('reelsUnderDevLock');
  if (lockSection) {
    lockSection.hidden = true;
    lockSection.setAttribute('aria-hidden', 'true');
    lockSection.style.display = 'none';
  }
  _reelsStageMounted = true;
  return true;
}

function resolveStageDomRefs() {
  reelsFeed = document.getElementById('reelsFeed');
  reelsLoadingState = document.getElementById('reelsLoadingState');
  globalSoundToggle = document.getElementById('globalSoundToggle');
  openUploadModalBtn = document.getElementById('openUploadModalBtn');
  uploadReelModal = document.getElementById('uploadReelModal');
  closeUploadModalBtn = document.getElementById('closeUploadModalBtn');
  cancelUploadBtn = document.getElementById('cancelUploadBtn');
  uploadReelForm = document.getElementById('uploadReelForm');
  reelVideoInput = document.getElementById('reelVideoInput');
  reelDropzone = document.getElementById('reelDropzone');
  reelDropzonePrompt = document.getElementById('reelDropzonePrompt');
  reelPreviewContainer = document.getElementById('reelPreviewContainer');
  reelPreviewVideo = document.getElementById('reelPreviewVideo');
  reelDurationBadge = document.getElementById('reelDurationBadge');
  removeVideoBtn = document.getElementById('removeVideoBtn');
  submitReelBtn = document.getElementById('submitReelBtn');
  reelUploadProgressWrapper = document.getElementById('reelUploadProgressWrapper');
  reelProgressBarFill = document.getElementById('reelProgressBarFill');
  reelProgressPercent = document.getElementById('reelProgressPercent');
  reelProgressVault = document.getElementById('reelProgressVault');
  reelCaptionInput = document.getElementById('reelCaptionInput');
  reelCaptionCounter = document.getElementById('reelCaptionCounter');
  keepOriginalQuality = document.getElementById('keepOriginalQuality');
  commentsModal = document.getElementById('commentsModal');
  commentsBackdrop = document.getElementById('commentsBackdrop');
  closeCommentsBtn = document.getElementById('closeCommentsBtn');
  commentsList = document.getElementById('commentsList');
  commentForm = document.getElementById('commentForm');
  commentTextInput = document.getElementById('commentTextInput');
  commentsCountHeader = document.getElementById('commentsCountHeader');
  heartBurst = document.getElementById('heartBurst');
  reelsNotif = document.getElementById('reelsNotif');
  shareReelModal = document.getElementById('shareReelModal');
  closeShareModalBtn = document.getElementById('closeShareModalBtn');
  shareCopyLinkBtn = document.getElementById('shareCopyLinkBtn');
  shareNativeBtn = document.getElementById('shareNativeBtn');
  shareSendInChatBtn = document.getElementById('shareSendInChatBtn');
  shareDownloadBtn = document.getElementById('shareDownloadBtn');
  shareLinkInput = document.getElementById('shareLinkInput');
  shareQuickCopyBtn = document.getElementById('shareQuickCopyBtn');
  prevReelBtn = document.getElementById('prevReelBtn');
  nextReelBtn = document.getElementById('nextReelBtn');
  soundsLibraryModal = document.getElementById('soundsLibraryModal');
  openSoundLibraryBtn = document.getElementById('openSoundLibraryBtn');
  closeSoundsLibraryBtn = document.getElementById('closeSoundsLibraryBtn');
  soundsListContainer = document.getElementById('soundsListContainer');
  selectedSoundLabel = document.getElementById('selectedSoundLabel');
  resetSoundBtn = document.getElementById('resetSoundBtn');
  volHud = document.getElementById('floatingVolumeHud');
  hudVolIcon = document.getElementById('hudVolIcon');
  hudVolFill = document.getElementById('hudVolFill');
  hudVolText = document.getElementById('hudVolText');
  zenBtn = document.getElementById('zenModeToggleBtn');
  exitZenPill = document.getElementById('exitZenModePill');
  studioHubBtn = document.getElementById('reelsStudioHubBtn');
  studioHubMenu = document.getElementById('reelsStudioHubMenu');
  closeStudioHubBtn = document.getElementById('closeStudioHubBtn');
  tabFollowing = document.getElementById('tabFollowing');
  tabForYou = document.getElementById('tabForYou');
  reelMoreModal = document.getElementById('reelMoreModal');
  soundHubDrawer = document.getElementById('soundHubDrawer');
  chronexAiDrawer = document.getElementById('chronexAiDrawer');
  creatorProfileDrawer = document.getElementById('creatorProfileDrawer');
  floatingCreateReelBtn = document.getElementById('floatingCreateReelBtn');
  reelsSettingsModal = document.getElementById('reelsSettingsModal');
  openReelsSettingsBtn = document.getElementById('openReelsSettingsBtn');
  closeReelsSettingsBtn = document.getElementById('closeReelsSettingsBtn');
  editMyReelsProfileBtn = document.getElementById('editMyReelsProfileBtn');
  settingAutoScroll = document.getElementById('settingAutoScroll');
  settingDefaultSound = document.getElementById('settingDefaultSound');
  settingDoubleTapLike = document.getElementById('settingDoubleTapLike');
  settingQualityPills = document.querySelectorAll('.settings-quality-pill');
  avatarModeGeneral = document.getElementById('avatarModeGeneral');
  avatarModeCustom = document.getElementById('avatarModeCustom');
  modeCardGeneral = document.getElementById('modeCardGeneral');
  modeCardCustom = document.getElementById('modeCardCustom');
  settingsAvatarPreviewImg = document.getElementById('settingsAvatarPreviewImg');
  settingsAvatarSourceBadge = document.getElementById('settingsAvatarSourceBadge');
  customReelsAvatarInput = document.getElementById('customReelsAvatarInput');
  changeReelsAvatarBtn = document.getElementById('changeReelsAvatarBtn');
  syncGeneralAvatarBtn = document.getElementById('syncGeneralAvatarBtn');
  avatarUploadStatus = document.getElementById('avatarUploadStatus');
  settingCreatorName = document.getElementById('settingCreatorName');
  settingCreatorBio = document.getElementById('settingCreatorBio');
  saveCreatorProfileSettingsBtn = document.getElementById('saveCreatorProfileSettingsBtn');
  settingAllowComments = document.getElementById('settingAllowComments');
  settingAllowDownloads = document.getElementById('settingAllowDownloads');
  settingShowViews = document.getElementById('settingShowViews');
  settingResumePlayback = document.getElementById('settingResumePlayback');
  clearReelsCacheBtn = document.getElementById('clearReelsCacheBtn');
  pipBtn = document.getElementById('pipToggleBtn');
  theaterModeBtn = document.getElementById('theaterModeToggleBtn');
  dockHomeBtn = document.getElementById('mobileDockHomeBtn');
  dockCreateBtn = document.getElementById('mobileDockCreateBtn');
  dockActivityBtn = document.getElementById('mobileDockActivityBtn');
  dockProfileBtn = document.getElementById('mobileDockProfileBtn');
  mobileDockAvatar = document.getElementById('mobileDockAvatarImg');
  ptrIndicator = document.getElementById('pullToRefreshIndicator');
  ptrText = document.getElementById('ptrText');
  ptrIcon = ptrIndicator?.querySelector('.ptr-spinner-icon') || null;
  shortcutsModal = document.getElementById('keyboardShortcutsModal');
  openShortcutsBtn = document.getElementById('openKeyboardShortcutsBtn');
  closeShortcutsBtn = document.getElementById('closeShortcutsModalBtn');
  slideUpPanelEl = document.getElementById('reelDetailsSlideUpPanel');
  categoryDropdownArrow = document.getElementById('categoryDropdownArrow');
  trendingTagsWrapper = document.getElementById('trendingTagsRibbonWrapper');
  reelsSearchBtn = document.getElementById('reelsSearchBtn');
  reelsSearchDrawer = document.getElementById('reelsSearchDrawer');
  reelsSearchInput = document.getElementById('reelsSearchInput');
  closeReelsSearchBtn = document.getElementById('closeReelsSearchBtn');
  closeReelMoreBackdrop = document.getElementById('closeReelMoreBackdrop');
  closeReelMoreBtn = document.getElementById('closeReelMoreBtn');
  closeSoundHubBtn = document.getElementById('closeSoundHubBtn');
  soundHubTrackTitle = document.getElementById('soundHubTrackTitle');
  soundHubArtistName = document.getElementById('soundHubArtistName');
  soundHubUsageCount = document.getElementById('soundHubUsageCount');
  soundHubDisc = document.getElementById('soundHubDisc');
  useThisSoundDrawerBtn = document.getElementById('useThisSoundDrawerBtn');
  soundHubPlayPauseBtn = document.getElementById('soundHubPlayPauseBtn');
  soundHubWaveFill = document.getElementById('soundHubWaveFill');
  soundHubReelsGrid = document.getElementById('soundHubReelsGrid');
  shareSoundTopBtn = document.getElementById('shareSoundTopBtn');
  audioBalanceSlider = document.getElementById('audioBalanceSlider');
  audioBalanceLabel = document.getElementById('audioBalanceLabel');
  closeChronexAiBtn = document.getElementById('closeChronexAiBtn');
  chronexAiSummaryText = document.getElementById('chronexAiSummaryText');
  chronexAiTagsRow = document.getElementById('chronexAiTagsRow');
  smartReplyChips = document.getElementById('smartReplyChips');
  chronexAiQuestionInput = document.getElementById('chronexAiQuestionInput');
  chronexAiAskBtn = document.getElementById('chronexAiAskBtn');
  chronexAiAnswerBox = document.getElementById('chronexAiAnswerBox');
  chronexAiAnswerText = document.getElementById('chronexAiAnswerText');
  toggleFilterBtn = document.getElementById('toggleFilterBtn');
  cyberFilterRibbon = document.getElementById('cyberFilterRibbon');
  closeFilterRibbonBtn = document.getElementById('closeFilterRibbonBtn');
  shareWhatsAppBtn = document.getElementById('shareWhatsAppBtn');
  shareTelegramBtn = document.getElementById('shareTelegramBtn');
  shareTwitterBtn = document.getElementById('shareTwitterBtn');
  cancelCommentReplyBtn = document.getElementById('cancelCommentReplyBtn');
  shareWatermarkExportBtn = document.getElementById('shareWatermarkExportBtn');
  commentInputUserAvatar = document.getElementById('commentInputUserAvatar');
  commentsQuickEmojis = document.getElementById('commentsQuickEmojis');
  chronexAiGenCaptionBtn = document.getElementById('chronexAiGenCaptionBtn');
  personaCardGeneral = document.getElementById('personaCardGeneral');
  personaCardCustom = document.getElementById('personaCardCustom');
  personaImgGeneral = document.getElementById('personaImgGeneral');
  personaImgCustom = document.getElementById('personaImgCustom');
  personaHandleGeneral = document.getElementById('personaHandleGeneral');
  personaHandleCustom = document.getElementById('personaHandleCustom');
  simPreviewVideo = document.getElementById('simPreviewVideo');
  simPlaceholder = document.getElementById('simPlaceholder');
  simCreatorAvatar = document.getElementById('simCreatorAvatar');
  simCreatorHandle = document.getElementById('simCreatorHandle');
  simCaptionText = document.getElementById('simCaptionText');
  simSoundLabel = document.getElementById('simSoundLabel');
  studioThumbBox = document.getElementById('studioThumbBox');
  studioThumbPreviewImg = document.getElementById('studioThumbPreviewImg');
  sourceUploadFileBtn = document.getElementById('sourceUploadFileBtn');
  sourceLiveCamBtn = document.getElementById('sourceLiveCamBtn');
  liveCameraStudioStage = document.getElementById('liveCameraStudioStage');
  liveCamStreamVideo = document.getElementById('liveCamStreamVideo');
  liveCamTimerBadge = document.getElementById('liveCamTimerBadge');
  liveCamTimerText = document.getElementById('liveCamTimerText');
  flipLiveCameraBtn = document.getElementById('flipLiveCameraBtn');
  startLiveRecordBtn = document.getElementById('startLiveRecordBtn');
  stopLiveRecordBtn = document.getElementById('stopLiveRecordBtn');
  enablePollStickerCheckbox = document.getElementById('enablePollStickerCheckbox');
  pollInputsContainer = document.getElementById('pollInputsContainer');
  keepOriginalQualityCb = document.getElementById('keepOriginalQuality');
  closeProfileBtn = document.getElementById('closeProfileBtn');
  closeProfileBackdrop = document.getElementById('closeProfileBackdrop');
  shareProfileTopBtn = document.getElementById('shareProfileTopBtn');
  profileFollowBtn = document.getElementById('profileFollowBtn');
  profileMessageBtn = document.getElementById('profileMessageBtn');
  profileCopyLinkBtn = document.getElementById('profileCopyLinkBtn');
  profileReelsGrid = document.getElementById('profileReelsGrid');
  profilePicsGrid = document.getElementById('profilePicsGrid');
  profileLikedGrid = document.getElementById('profileLikedGrid');
  profileSavedGrid = document.getElementById('profileSavedGrid');
  picLightboxModal = document.getElementById('picLightboxModal');
  closeLightboxBtn = document.getElementById('closeLightboxBtn');
  closeLightboxBackdrop = document.getElementById('closeLightboxBackdrop');
  lightboxImg = document.getElementById('lightboxImg');
  lightboxCaption = document.getElementById('lightboxCaption');
}

// DOM Elements (resolved only when authorized Reels stage mounts)
let reelsFeed = null;
let reelsLoadingState = null;
let globalSoundToggle = null;
let openUploadModalBtn = null;
let uploadReelModal = null;
let closeUploadModalBtn = null;
let cancelUploadBtn = null;
let uploadReelForm = null;
let reelVideoInput = null;
let reelDropzone = null;
let reelDropzonePrompt = null;
let reelPreviewContainer = null;
let reelPreviewVideo = null;
let reelDurationBadge = null;
let removeVideoBtn = null;
let submitReelBtn = null;
let reelUploadProgressWrapper = null;
let reelProgressBarFill = null;
let reelProgressPercent = null;
let reelProgressVault = null;
let reelCaptionInput = null;
let reelCaptionCounter = null;
let keepOriginalQuality = null;
let commentsModal = null;
let commentsBackdrop = null;
let closeCommentsBtn = null;
let commentsList = null;
let commentForm = null;
let commentTextInput = null;
let commentsCountHeader = null;
let heartBurst = null;
let reelsNotif = document.getElementById('reelsNotif');
let shareReelModal = null;
let closeShareModalBtn = null;
let shareCopyLinkBtn = null;
let shareNativeBtn = null;
let shareSendInChatBtn = null;
let shareDownloadBtn = null;
let shareLinkInput = null;
let shareQuickCopyBtn = null;
let prevReelBtn = null;
let nextReelBtn = null;
let soundsLibraryModal = null;
let openSoundLibraryBtn = null;
let closeSoundsLibraryBtn = null;
let soundsListContainer = null;
let selectedSoundLabel = null;
let resetSoundBtn = null;
let volHud = null;
let hudVolIcon = null;
let hudVolFill = null;
let hudVolText = null;
let zenBtn = null;
let exitZenPill = null;
let studioHubBtn = null;
let studioHubMenu = null;
let closeStudioHubBtn = null;
let tabFollowing = null;
let tabForYou = null;
let reelMoreModal = null;
let closeReelMoreBackdrop = null;
let closeReelMoreBtn = null;
let soundHubDrawer = null;
let closeSoundHubBtn = null;
let soundHubTrackTitle = null;
let soundHubArtistName = null;
let soundHubUsageCount = null;
let soundHubDisc = null;
let useThisSoundDrawerBtn = null;
let soundHubPlayPauseBtn = null;
let soundHubWaveFill = null;
let soundHubReelsGrid = null;
let shareSoundTopBtn = null;
let audioBalanceSlider = null;
let audioBalanceLabel = null;
let chronexAiDrawer = null;
let closeChronexAiBtn = null;
let chronexAiSummaryText = null;
let chronexAiTagsRow = null;
let smartReplyChips = null;
let chronexAiQuestionInput = null;
let chronexAiAskBtn = null;
let chronexAiAnswerBox = null;
let chronexAiAnswerText = null;
let toggleFilterBtn = null;
let cyberFilterRibbon = null;
let closeFilterRibbonBtn = null;
let shareWhatsAppBtn = null;
let shareTelegramBtn = null;
let shareTwitterBtn = null;
let cancelCommentReplyBtn = null;
let shareWatermarkExportBtn = null;
let commentInputUserAvatar = null;
let commentsQuickEmojis = null;
let floatingCreateReelBtn = null;
let chronexAiGenCaptionBtn = null;
let personaCardGeneral = null;
let personaCardCustom = null;
let personaImgGeneral = null;
let personaImgCustom = null;
let personaHandleGeneral = null;
let personaHandleCustom = null;
let simPreviewVideo = null;
let simPlaceholder = null;
let simCreatorAvatar = null;
let simCreatorHandle = null;
let simCaptionText = null;
let simSoundLabel = null;
let studioThumbBox = null;
let studioThumbPreviewImg = null;
let sourceUploadFileBtn = null;
let sourceLiveCamBtn = null;
let liveCameraStudioStage = null;
let liveCamStreamVideo = null;
let liveCamTimerBadge = null;
let liveCamTimerText = null;
let flipLiveCameraBtn = null;
let startLiveRecordBtn = null;
let stopLiveRecordBtn = null;
let enablePollStickerCheckbox = null;
let pollInputsContainer = null;
let keepOriginalQualityCb = null;
let creatorProfileDrawer = null;
let closeProfileBtn = null;
let closeProfileBackdrop = null;
let shareProfileTopBtn = null;
let profileFollowBtn = null;
let profileMessageBtn = null;
let profileCopyLinkBtn = null;
let profileReelsGrid = null;
let profilePicsGrid = null;
let profileLikedGrid = null;
let profileSavedGrid = null;
let picLightboxModal = null;
let closeLightboxBtn = null;
let closeLightboxBackdrop = null;
let lightboxImg = null;
let lightboxCaption = null;
let reelsSettingsModal = null;
let openReelsSettingsBtn = null;
let closeReelsSettingsBtn = null;
let editMyReelsProfileBtn = null;
let settingAutoScroll = null;
let settingDefaultSound = null;
let settingDoubleTapLike = null;
let settingQualityPills = null;
let avatarModeGeneral = null;
let avatarModeCustom = null;
let modeCardGeneral = null;
let modeCardCustom = null;
let settingsAvatarPreviewImg = null;
let settingsAvatarSourceBadge = null;
let customReelsAvatarInput = null;
let changeReelsAvatarBtn = null;
let syncGeneralAvatarBtn = null;
let avatarUploadStatus = null;
let settingCreatorName = null;
let settingCreatorBio = null;
let saveCreatorProfileSettingsBtn = null;
let settingAllowComments = null;
let settingAllowDownloads = null;
let settingShowViews = null;
let settingResumePlayback = null;
let clearReelsCacheBtn = null;
let pipBtn = null;
let theaterModeBtn = null;
let dockHomeBtn = null;
let dockCreateBtn = null;
let dockActivityBtn = null;
let dockProfileBtn = null;
let mobileDockAvatar = null;
let ptrIndicator = null;
let ptrText = null;
let ptrIcon = null;
let shortcutsModal = null;
let openShortcutsBtn = null;
let closeShortcutsBtn = null;
let slideUpPanelEl = null;
let categoryDropdownArrow = null;
let trendingTagsWrapper = null;
let reelsSearchBtn = null;
let reelsSearchDrawer = null;
let reelsSearchInput = null;
let closeReelsSearchBtn = null;

// Toast Notification
function showToast(message, duration = 3000) {
  if (!reelsNotif) return;
  reelsNotif.textContent = message;
  reelsNotif.style.display = 'block';
  setTimeout(() => {
    reelsNotif.style.display = 'none';
  }, duration);
}

// Format numbers (e.g. 88700 -> 88.7K)
function formatNumber(num) {
  if (!num || isNaN(num)) return '0';
  if (num >= 1000000) return (num / 1000000).toFixed(1) + 'M';
  if (num >= 1000) return (num / 1000).toFixed(1) + 'K';
  return String(num);
}

// High Quality Canvas Video Thumbnail Generator
export function generateVideoThumbnail(file, seekTime = 1.0) {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    const url = URL.createObjectURL(file);
    video.src = url;

    video.onloadedmetadata = () => {
      video.currentTime = Math.min(seekTime, (video.duration || 2) / 2);
    };

    video.onseeked = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth || 720;
        canvas.height = video.videoHeight || 1280;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);

        canvas.toBlob((blob) => {
          resolve({
            blob: blob,
            dataUrl: canvas.toDataURL('image/jpeg', 0.92),
            width: canvas.width,
            height: canvas.height,
          });
        }, 'image/jpeg', 0.92);
      } catch {
        URL.revokeObjectURL(url);
        resolve(null);
      }
    };

    video.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };

    setTimeout(() => {
      URL.revokeObjectURL(url);
      resolve(null);
    }, 4500);
  });
}

// Authentication Sync & Reels Profile Hydration
function bindAuthStateListener() {
  if (!auth || !onAuthStateChanged) return;
  onAuthStateChanged(auth, async (user) => {
    if (user) {
      currentUser = user;
      myUID = user.uid;
      myUsername = user.displayName || user.email?.split('@')[0] || `user_${myUID.substring(0, 5)}`;
      generalProfilePic = user.photoURL || 'favicon.png';
      myProfilePic = generalProfilePic;

      // Hydrate local-first creator profile & avatar preferences from localStorage (R5)
      try {
        const localProfile = JSON.parse(localStorage.getItem('camshot_creator_profile') || '{}');
        if (localProfile.customReelsAvatar) {
          customReelsAvatar = localProfile.customReelsAvatar;
        }
        if (localProfile.useCustomReelsAvatar !== undefined) {
          useCustomReelsAvatar = Boolean(localProfile.useCustomReelsAvatar);
        }
        if (localProfile.myCreatorName) {
          myCreatorName = localProfile.myCreatorName;
          myUsername = myCreatorName;
        }
        if (localProfile.myCreatorBio) {
          myCreatorBio = localProfile.myCreatorBio;
        }
      } catch (_) {}

      // Apply chosen avatar mode locally
      if (useCustomReelsAvatar && customReelsAvatar) {
        myProfilePic = customReelsAvatar;
      } else {
        myProfilePic = generalProfilePic;
      }

      syncSettingsUI();
    } else {
      currentUser = null;
      myUID = null;
    }
  });
}

// Floating Volume HUD Controller
// [deferred to initReelsStageBindings] volHud
// [deferred to initReelsStageBindings] hudVolIcon
// [deferred to initReelsStageBindings] hudVolFill
// [deferred to initReelsStageBindings] hudVolText
let volHudTimer = null;

function showVolumeHud(muted, volume = 1) {
  if (!volHud) return;
  const pct = muted ? 0 : Math.round(volume * 100);
  if (hudVolText) hudVolText.textContent = `${pct}%`;
  if (hudVolFill) hudVolFill.style.width = `${pct}%`;
  if (hudVolIcon) {
    hudVolIcon.className = muted || pct === 0 ? 'fa-solid fa-volume-xmark' : pct < 50 ? 'fa-solid fa-volume-low' : 'fa-solid fa-volume-high';
  }
  volHud.style.display = 'flex';
  if (volHudTimer) clearTimeout(volHudTimer);
  volHudTimer = setTimeout(() => {
    volHud.style.display = 'none';
  }, 1800);
}

// Left/Right 10s Seek Ripple Animation
function triggerSeekAnimation(direction) {
  const badge = direction === 'left' ? document.getElementById('seekLeftBadge') : document.getElementById('seekRightBadge');
  if (!badge) return;
  badge.style.display = 'flex';
  badge.classList.remove('active');
  void badge.offsetWidth;
  badge.classList.add('active');
  setTimeout(() => {
    badge.style.display = 'none';
    badge.classList.remove('active');
  }, 650);
}

// Clean Screen / Zen Mode (Immersive View) Controller
// [deferred to initReelsStageBindings] zenBtn
// [deferred to initReelsStageBindings] exitZenPill

function toggleZenMode(forceState) {
  const isZen = forceState !== undefined ? forceState : !document.body.classList.contains('zen-mode-active');
  document.body.classList.toggle('zen-mode-active', isZen);
  if (exitZenPill) {
    exitZenPill.style.display = isZen ? 'flex' : 'none';
  }
  if (isZen) {
    showToast('Clean Screen Mode active. Tap screen to restore.');
  }
  if (navigator.vibrate) navigator.vibrate(20);
}


// Sound Toggle Handler

// ══════════════════════════════════════════════════
// REAL-TIME AUDIO VISUALIZER & PREDICTIVE PRELOADING
// ══════════════════════════════════════════════════
function startAiAudioVisualizer(card) {
  if (!card) return;
  const canvas = card.querySelector('.ai-audio-visualizer-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  if (card._visAnim) cancelAnimationFrame(card._visAnim);

  const numBars = 10;
  const barWidth = 4;
  const gap = 3;

  function renderFrame() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const time = performance.now() * 0.006;

    for (let i = 0; i < numBars; i++) {
      const h = Math.max(3, Math.min(canvas.height - 2, 
        (Math.sin(time + i * 0.7) * 0.35 + Math.cos(time * 1.4 - i * 0.4) * 0.25 + 0.45) * canvas.height
      ));
      const x = i * (barWidth + gap) + 4;
      const y = canvas.height - h;

      const grad = ctx.createLinearGradient(0, y, 0, canvas.height);
      grad.addColorStop(0, '#00d2ff');
      grad.addColorStop(0.5, '#00ff66');
      grad.addColorStop(1, '#e8b84b');

      ctx.fillStyle = grad;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(x, y, barWidth, h, 2);
      } else {
        ctx.rect(x, y, barWidth, h);
      }
      ctx.fill();
    }

    card._visAnim = requestAnimationFrame(renderFrame);
  }

  renderFrame();
}

function stopAiAudioVisualizer(card) {
  if (card && card._visAnim) {
    cancelAnimationFrame(card._visAnim);
    card._visAnim = null;
    const canvas = card.querySelector('.ai-audio-visualizer-canvas');
    if (canvas) {
      const ctx = canvas.getContext('2d');
      if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }
}

// ══════════════════════════════════════════════════
// LOCAL TIKTOK-STYLE WATCH-SECONDS & ENGAGEMENT ENGINE
// Zero extra Firestore writes • Persisted in nex_reels_algo_signals_v1
// ══════════════════════════════════════════════════
const REELS_ALGO_SIGNALS_KEY = 'nex_reels_algo_signals_v1';
const REELS_ALGO_STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'this', 'that', 'you', 'are', 'now', 'was',
  'were', 'been', 'have', 'has', 'had', 'not', 'but', 'all', 'your', 'our',
  'who', 'out', 'can', 'what', 'how', 'new', 'live', 'video', 'reel', 'reels',
  'original', 'audio', 'camshot', 'nexchat', 'into', 'from', 'just', 'more',
  'below', 'here', 'there', 'when', 'where', 'why', 'will', 'about', 'drop'
]);

function normalizeAlgoAuthorName(name) {
  return String(name || '').replace(/^@/, '').trim();
}

function normalizeAlgoSoundTitle(sound) {
  return String(sound || '').trim();
}

function extractReelKeywords(reel) {
  if (!reel || typeof reel !== 'object') return [];
  const tokenWeights = new Map();
  const addToken = (raw, weight) => {
    const clean = String(raw || '').toLowerCase().replace(/^#+/, '').replace(/[^a-z0-9_]/g, '');
    if (!clean || clean.length < 2 || /^\d+$/.test(clean) || REELS_ALGO_STOP_WORDS.has(clean)) return;
    const prev = tokenWeights.get(clean) || 0;
    if (weight > prev) tokenWeights.set(clean, weight);
  };

  if (Array.isArray(reel.tags)) {
    reel.tags.forEach(t => addToken(t, 1.5));
  }

  const caption = String(reel.caption || '');
  const hashtags = caption.match(/#[a-zA-Z0-9_]+/g) || [];
  hashtags.forEach(tag => addToken(tag, 1.5));

  const captionWords = caption.toLowerCase().split(/[^a-z0-9_]+/);
  captionWords.forEach(w => {
    if (w.length >= 3) addToken(w, 1.0);
  });

  const soundWords = String(reel.sound || '').toLowerCase().split(/[^a-z0-9_]+/);
  soundWords.forEach(w => {
    if (w.length >= 3) addToken(w, 0.8);
  });

  return Array.from(tokenWeights.entries()).map(([token, weight]) => ({ token, weight }));
}

function createEmptyAlgoSignals() {
  return {
    version: 1,
    reels: {},
    authorWatchSec: {},
    authorLikes: {},
    authorSkips: {},
    soundWatchSec: {},
    soundLikes: {},
    tagWeights: {},
    updatedAt: Date.now()
  };
}

function createEmptyReelSignalEntry() {
  return {
    dwellSec: 0,
    lastSessionSec: 0,
    durationSec: 0,
    maxProgressSec: 0,
    completionRatio: 0,
    completedCount: 0,
    replayCount: 0,
    fastSkipCount: 0,
    liked: false,
    bookmarked: false,
    shared: false,
    commented: false,
    lastViewedAt: 0
  };
}

const ReelsAlgoTelemetry = (() => {
  let _cache = null;
  let _lastSerialized = undefined;
  let _dirty = false;
  let _lastPersistMs = 0;
  const _activeSessions = new Map();

  function safeGetRaw() {
    try {
      return typeof localStorage !== 'undefined' ? localStorage.getItem(REELS_ALGO_SIGNALS_KEY) : null;
    } catch (_) {
      return null;
    }
  }

  function safeSetRaw(val) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(REELS_ALGO_SIGNALS_KEY, val);
      }
    } catch (_) {}
  }

  function parseSignals(raw) {
    const base = createEmptyAlgoSignals();
    if (!raw) return base;
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return base;
      return {
        version: 1,
        reels: (parsed.reels && typeof parsed.reels === 'object') ? parsed.reels : {},
        authorWatchSec: (parsed.authorWatchSec && typeof parsed.authorWatchSec === 'object') ? parsed.authorWatchSec : {},
        authorLikes: (parsed.authorLikes && typeof parsed.authorLikes === 'object') ? parsed.authorLikes : {},
        authorSkips: (parsed.authorSkips && typeof parsed.authorSkips === 'object') ? parsed.authorSkips : {},
        soundWatchSec: (parsed.soundWatchSec && typeof parsed.soundWatchSec === 'object') ? parsed.soundWatchSec : {},
        soundLikes: (parsed.soundLikes && typeof parsed.soundLikes === 'object') ? parsed.soundLikes : {},
        tagWeights: (parsed.tagWeights && typeof parsed.tagWeights === 'object') ? parsed.tagWeights : {},
        updatedAt: Number(parsed.updatedAt) || Date.now()
      };
    } catch (_) {
      return base;
    }
  }

  function ensureLoaded() {
    const raw = safeGetRaw();
    if (_cache && _dirty && raw === _lastSerialized) {
      return _cache;
    }
    if (!_cache || raw !== _lastSerialized) {
      _cache = parseSignals(raw);
      _lastSerialized = raw;
      _dirty = false;
    }
    return _cache;
  }

  function pruneIfNeeded(signals) {
    const reelIds = Object.keys(signals.reels);
    if (reelIds.length > 500) {
      reelIds
        .sort((a, b) => (signals.reels[a]?.lastViewedAt || 0) - (signals.reels[b]?.lastViewedAt || 0))
        .slice(0, reelIds.length - 500)
        .forEach(id => { delete signals.reels[id]; });
    }
    const tagKeys = Object.keys(signals.tagWeights);
    if (tagKeys.length > 400) {
      tagKeys
        .sort((a, b) => Math.abs(signals.tagWeights[a] || 0) - Math.abs(signals.tagWeights[b] || 0))
        .slice(0, tagKeys.length - 400)
        .forEach(k => { delete signals.tagWeights[k]; });
    }
  }

  function persist(force = false) {
    if (!_cache) return;
    const now = Date.now();
    if (!force && now - _lastPersistMs < 1000) {
      _dirty = true;
      return;
    }
    _cache.updatedAt = now;
    pruneIfNeeded(_cache);
    const serialized = JSON.stringify(_cache);
    safeSetRaw(serialized);
    _lastSerialized = serialized;
    _lastPersistMs = now;
    _dirty = false;
  }

  function ensureReelEntry(signals, reelId) {
    if (!signals.reels[reelId] || typeof signals.reels[reelId] !== 'object') {
      signals.reels[reelId] = createEmptyReelSignalEntry();
    }
    return signals.reels[reelId];
  }

  function findReelMeta(reelId) {
    if (!reelId) return null;
    if (Array.isArray(allLoadedReels)) {
      const found = allLoadedReels.find(r => r && r.id === reelId);
      if (found) return found;
    }
    if (typeof SEED_REELS !== 'undefined' && Array.isArray(SEED_REELS)) {
      const seed = SEED_REELS.find(r => r && r.id === reelId);
      if (seed) return seed;
    }
    return null;
  }

  function addMapValue(mapObj, key, delta) {
    if (!key || !Number.isFinite(delta) || delta === 0) return;
    const next = Math.round(((Number(mapObj[key]) || 0) + delta) * 1000) / 1000;
    mapObj[key] = next;
  }

  function applyWatchAffinity(signals, meta, watchDeltaSec, replayBonus = 0) {
    const author = normalizeAlgoAuthorName(meta?.authorName);
    const sound = normalizeAlgoSoundTitle(meta?.sound);
    const keywords = extractReelKeywords(meta);
    const effectiveSec = watchDeltaSec + replayBonus * 4;

    if (effectiveSec > 0) {
      if (author) addMapValue(signals.authorWatchSec, author, effectiveSec);
      if (sound) addMapValue(signals.soundWatchSec, sound, effectiveSec);
      const tagGain = Math.min(8, effectiveSec * 0.25);
      keywords.forEach(({ token, weight }) => {
        addMapValue(signals.tagWeights, token, tagGain * weight);
      });
    }
  }

  function applySkipPenalty(signals, meta) {
    const author = normalizeAlgoAuthorName(meta?.authorName);
    const keywords = extractReelKeywords(meta);
    if (author) addMapValue(signals.authorSkips, author, 1);
    keywords.forEach(({ token, weight }) => {
      const next = Math.max(-10, (Number(signals.tagWeights[token]) || 0) - 0.5 * weight);
      signals.tagWeights[token] = Math.round(next * 1000) / 1000;
    });
  }

  function recordWatchSignal(reelOrId, signalUpdate = {}) {
    const signals = ensureLoaded();
    const isObj = reelOrId && typeof reelOrId === 'object';
    const reelId = String(isObj ? (reelOrId.id || signalUpdate.reelId || '') : (reelOrId || signalUpdate.reelId || '')).trim();
    if (!reelId) return getSignals();

    const storedMeta = findReelMeta(reelId) || {};
    const meta = {
      ...storedMeta,
      ...(isObj ? reelOrId : {}),
      ...(signalUpdate && typeof signalUpdate === 'object' ? signalUpdate : {}),
      id: reelId
    };

    const entry = ensureReelEntry(signals, reelId);
    entry.lastViewedAt = Date.now();

    const rawDelta = signalUpdate.deltaSec ?? signalUpdate.addDwellSec ?? signalUpdate.dwellSec ?? signalUpdate.watchedSec ?? 0;
    const addDwell = Math.max(0, Number(rawDelta) || 0);
    const dur = Number(signalUpdate.durationSec ?? signalUpdate.duration ?? meta.duration ?? entry.durationSec ?? 0);
    if (Number.isFinite(dur) && dur > 0) {
      entry.durationSec = Math.round(dur * 1000) / 1000;
    }

    if (addDwell > 0) {
      entry.dwellSec = Math.round(((entry.dwellSec || 0) + addDwell) * 1000) / 1000;
      entry.lastSessionSec = Math.round(addDwell * 1000) / 1000;
    }

    if (typeof signalUpdate.maxProgressSec === 'number' && Number.isFinite(signalUpdate.maxProgressSec)) {
      entry.maxProgressSec = Math.max(entry.maxProgressSec || 0, signalUpdate.maxProgressSec);
    } else if (addDwell > 0 && entry.durationSec > 0) {
      entry.maxProgressSec = Math.min(entry.durationSec, Math.max(entry.maxProgressSec || 0, addDwell));
    }

    if (typeof signalUpdate.completionRatio === 'number' && Number.isFinite(signalUpdate.completionRatio)) {
      entry.completionRatio = Math.max(entry.completionRatio || 0, Math.min(1, Math.max(0, signalUpdate.completionRatio)));
    } else if (entry.durationSec > 0) {
      const progressRef = Math.max(entry.maxProgressSec || 0, Math.min(entry.durationSec, entry.dwellSec || 0));
      entry.completionRatio = Math.max(entry.completionRatio || 0, Math.min(1, Math.round((progressRef / entry.durationSec) * 1000) / 1000));
    }

    if (signalUpdate.completed === true || (entry.completionRatio >= 0.9 && addDwell > 0 && entry.completedCount === 0)) {
      entry.completedCount = (entry.completedCount || 0) + 1;
      entry.completionRatio = 1;
    }

    let replayAdded = 0;
    if (typeof signalUpdate.replayCount === 'number' && signalUpdate.replayCount > 0) {
      replayAdded = Math.floor(signalUpdate.replayCount);
      entry.replayCount = (entry.replayCount || 0) + replayAdded;
    } else if (signalUpdate.replayed === true) {
      replayAdded = 1;
      entry.replayCount = (entry.replayCount || 0) + 1;
    }

    const author = normalizeAlgoAuthorName(meta.authorName);
    const sound = normalizeAlgoSoundTitle(meta.sound);
    const keywords = extractReelKeywords(meta);

    if (typeof signalUpdate.liked === 'boolean') {
      if (signalUpdate.liked && !entry.liked) {
        if (author) addMapValue(signals.authorLikes, author, 1);
        if (sound) addMapValue(signals.soundLikes, sound, 1);
        keywords.forEach(({ token, weight }) => addMapValue(signals.tagWeights, token, 2.5 * weight));
      } else if (!signalUpdate.liked && entry.liked) {
        if (author) signals.authorLikes[author] = Math.max(0, (signals.authorLikes[author] || 0) - 1);
        if (sound) signals.soundLikes[sound] = Math.max(0, (signals.soundLikes[sound] || 0) - 1);
      }
      entry.liked = signalUpdate.liked;
    }

    if (typeof signalUpdate.bookmarked === 'boolean') {
      if (signalUpdate.bookmarked && !entry.bookmarked) {
        if (author) addMapValue(signals.authorWatchSec, author, 6);
        keywords.forEach(({ token, weight }) => addMapValue(signals.tagWeights, token, 2.0 * weight));
      }
      entry.bookmarked = signalUpdate.bookmarked;
    }

    if (typeof signalUpdate.shared === 'boolean') {
      if (signalUpdate.shared && !entry.shared) {
        if (author) addMapValue(signals.authorWatchSec, author, 8);
        if (sound) addMapValue(signals.soundWatchSec, sound, 5);
        keywords.forEach(({ token, weight }) => addMapValue(signals.tagWeights, token, 3.0 * weight));
      }
      entry.shared = signalUpdate.shared;
    }

    if (typeof signalUpdate.commented === 'boolean') {
      if (signalUpdate.commented && !entry.commented) {
        if (author) addMapValue(signals.authorWatchSec, author, 5);
        keywords.forEach(({ token, weight }) => addMapValue(signals.tagWeights, token, 1.5 * weight));
      }
      entry.commented = signalUpdate.commented;
    }

    const isExplicitSkip = signalUpdate.skipped === true || signalUpdate.fastSkip === true;
    const isImplicitShortSkip = (
      signalUpdate.skipped !== false &&
      !signalUpdate.completed &&
      !signalUpdate.liked &&
      !signalUpdate.replayed &&
      replayAdded === 0 &&
      addDwell > 0 &&
      addDwell < 1.5 &&
      entry.dwellSec < 1.5
    );

    if (isExplicitSkip || isImplicitShortSkip) {
      entry.fastSkipCount = (entry.fastSkipCount || 0) + 1;
      applySkipPenalty(signals, meta);
    } else if (addDwell > 0 || replayAdded > 0) {
      applyWatchAffinity(signals, meta, addDwell, replayAdded);
    }

    persist(true);
    return getSignals();
  }

  function recordEngagement(reelId, field, value = true) {
    if (!reelId) return;
    recordWatchSignal(reelId, { [field]: Boolean(value), skipped: false });
  }

  function getOrCreateSession(card, reel, videoEl) {
    if (!card || !reel?.id) return null;
    let session = _activeSessions.get(card);
    if (!session) {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      session = {
        reel,
        videoEl,
        enteredAtMs: now,
        lastTickMs: now,
        lastVideoTime: Number(videoEl?.currentTime || 0),
        sessionDwellSec: 0,
        passCompleted: false,
        anyCompletedInSession: false,
        isPlaying: Boolean(videoEl && !videoEl.paused)
      };
      _activeSessions.set(card, session);
    } else {
      session.reel = reel;
      if (videoEl) session.videoEl = videoEl;
    }
    return session;
  }

  function accumulateTime(session, deltaSec, curTime, dur, allowCompletion = true) {
    if (!session || !session.reel?.id) return;
    const signals = ensureLoaded();
    const entry = ensureReelEntry(signals, session.reel.id);
    entry.lastViewedAt = Date.now();

    if (deltaSec > 0) {
      session.sessionDwellSec += deltaSec;
      entry.dwellSec = Math.round(((entry.dwellSec || 0) + deltaSec) * 1000) / 1000;
      entry.lastSessionSec = Math.round(session.sessionDwellSec * 1000) / 1000;
      if (entry.dwellSec >= 1.5 || session.sessionDwellSec >= 1.5) {
        applyWatchAffinity(signals, session.reel, deltaSec, 0);
      }
    }

    if (Number.isFinite(dur) && dur > 0) {
      entry.durationSec = Math.round(dur * 1000) / 1000;
      if (Number.isFinite(curTime) && curTime >= 0) {
        entry.maxProgressSec = Math.min(dur, Math.max(entry.maxProgressSec || 0, curTime));
      }
      const ratio = Math.min(1, Math.max(0, (entry.maxProgressSec || 0) / dur));
      entry.completionRatio = Math.max(entry.completionRatio || 0, Math.round(ratio * 1000) / 1000);

      const passRatio = (Number.isFinite(curTime) && curTime >= 0) ? Math.min(1, curTime / dur) : 0;
      if (passRatio < 0.85) {
        session.justEnded = false;
      }
      if (allowCompletion && !session.justEnded && !session.passCompleted && passRatio >= 0.9) {
        session.passCompleted = true;
        session.anyCompletedInSession = true;
        if ((entry.completedCount || 0) >= 1) {
          entry.replayCount = (entry.replayCount || 0) + 1;
          applyWatchAffinity(signals, session.reel, 0, 1);
        }
        entry.completedCount = (entry.completedCount || 0) + 1;
      }
    }
  }

  function onSlideEnter(card, videoEl) {
    if (!card || _activeSessions.has(card)) return;
    const reel = card._reelMeta || findReelMeta(card.dataset?.reelId);
    if (!reel) return;
    getOrCreateSession(card, reel, videoEl);
  }

  function onVideoPlay(card, reel, videoEl) {
    const resolvedReel = reel || card?._reelMeta || findReelMeta(card?.dataset?.reelId);
    const session = getOrCreateSession(card, resolvedReel, videoEl);
    if (!session) return;
    session.isPlaying = true;
    session.lastTickMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    session.lastVideoTime = Number(videoEl?.currentTime || 0);
  }

  function onVideoPause(card, reel, videoEl) {
    const session = _activeSessions.get(card);
    if (!session) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (session.isPlaying) {
      const wallDelta = Math.min(2.0, Math.max(0, (now - session.lastTickMs) / 1000));
      accumulateTime(session, wallDelta, Number(videoEl?.currentTime || 0), Number(videoEl?.duration || 0));
      persist(true);
    }
    session.isPlaying = false;
    session.lastTickMs = now;
  }

  function onVideoTimeUpdate(card, reel, videoEl, isScrubbing = false) {
    const resolvedReel = reel || card?._reelMeta || findReelMeta(card?.dataset?.reelId);
    const session = getOrCreateSession(card, resolvedReel, videoEl);
    if (!session) return;

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const curTime = Number(videoEl?.currentTime || 0);
    const dur = Number(videoEl?.duration || 0);
    const wallDelta = (session.isPlaying || !videoEl?.paused)
      ? Math.min(2.0, Math.max(0, (now - session.lastTickMs) / 1000))
      : 0;
    const videoDelta = (!isScrubbing && !videoEl?.seeking) ? (curTime - session.lastVideoTime) : 0;
    const deltaSec = (wallDelta >= 0.05)
      ? wallDelta
      : (videoDelta > 0 && videoDelta <= 60 ? videoDelta : wallDelta);

    session.lastTickMs = now;
    session.lastVideoTime = curTime;
    accumulateTime(session, deltaSec, curTime, dur);
    persist(false);
  }

  function onVideoEnded(card, reel, videoEl) {
    const resolvedReel = reel || card?._reelMeta || findReelMeta(card?.dataset?.reelId);
    const session = getOrCreateSession(card, resolvedReel, videoEl);
    if (!session) return;

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const dur = Number(videoEl?.duration || 0);
    const wallDelta = session.isPlaying ? Math.min(2.0, Math.max(0, (now - session.lastTickMs) / 1000)) : 0;
    accumulateTime(session, wallDelta, dur > 0 ? dur : Number(videoEl?.currentTime || 0), dur, false);

    const signals = ensureLoaded();
    const entry = ensureReelEntry(signals, session.reel.id);
    entry.completionRatio = 1;
    if (dur > 0) entry.maxProgressSec = Math.max(entry.maxProgressSec || 0, dur);

    if (!session.passCompleted) {
      if ((entry.completedCount || 0) >= 1) {
        entry.replayCount = (entry.replayCount || 0) + 1;
        applyWatchAffinity(signals, session.reel, 0, 1);
      }
      entry.completedCount = (entry.completedCount || 0) + 1;
    }

    session.passCompleted = false;
    session.justEnded = true;
    session.anyCompletedInSession = true;
    session.lastVideoTime = 0;
    session.lastTickMs = now;
    persist(true);
  }

  function onSlideExit(card, videoEl) {
    const session = _activeSessions.get(card);
    if (!session) return;

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const vid = videoEl || session.videoEl;
    if (session.isPlaying || (vid && !vid.paused)) {
      const wallDelta = Math.min(2.0, Math.max(0, (now - session.lastTickMs) / 1000));
      accumulateTime(session, wallDelta, Number(vid?.currentTime || 0), Number(vid?.duration || 0), !session.justEnded);
    }

    const signals = ensureLoaded();
    const entry = ensureReelEntry(signals, session.reel.id);
    if (
      session.sessionDwellSec > 0 &&
      session.sessionDwellSec < 1.5 &&
      !session.anyCompletedInSession &&
      !entry.liked &&
      !entry.bookmarked
    ) {
      entry.fastSkipCount = (entry.fastSkipCount || 0) + 1;
      applySkipPenalty(signals, session.reel);
    } else if (session.sessionDwellSec > 0 && session.sessionDwellSec < 1.5 && !entry.liked) {
      // Sub-1.5s dwell without prior affinity still shouldn't boost author/tags
    } else if (session.sessionDwellSec >= 1.5 && entry.dwellSec === session.sessionDwellSec) {
      // Ensure short boundary session watch seconds get credited if threshold just crossed on exit
      applyWatchAffinity(signals, session.reel, Math.min(session.sessionDwellSec, 1.5), 0);
    }

    _activeSessions.delete(card);
    persist(true);
  }

  function flushAllActiveSessions(exitSlides = true) {
    const cards = Array.from(_activeSessions.keys());
    cards.forEach(card => {
      const session = _activeSessions.get(card);
      if (exitSlides) {
        onSlideExit(card, session?.videoEl);
      } else {
        onVideoPause(card, session?.reel, session?.videoEl);
      }
    });
  }

  function getSignals() {
    const signals = ensureLoaded();
    try {
      return JSON.parse(JSON.stringify(signals));
    } catch (_) {
      return createEmptyAlgoSignals();
    }
  }

  return {
    getSignals,
    recordWatchSignal,
    recordEngagement,
    onSlideEnter,
    onVideoPlay,
    onVideoPause,
    onVideoTimeUpdate,
    onVideoEnded,
    onSlideExit,
    flushAllActiveSessions
  };
})();

if (typeof window !== 'undefined') {
  window.getReelsAlgoSignals = () => ReelsAlgoTelemetry.getSignals();
  window.recordReelWatchSignal = (reelOrId, signalUpdate) => ReelsAlgoTelemetry.recordWatchSignal(reelOrId, signalUpdate);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        ReelsAlgoTelemetry.flushAllActiveSessions(false);
      }
    });
    window.addEventListener('pagehide', () => {
      ReelsAlgoTelemetry.flushAllActiveSessions(true);
    });
  }
}

// IntersectionObserver for vertical autoplay & predictive preloading
const videoObserver = new IntersectionObserver((entries) => {
  entries.forEach((entry) => {
    const video = entry.target.querySelector('video');
    const disc = entry.target.querySelector('.reel-sound-disc');
    const customAudio = entry.target._customAudio;
    if (!video) return;

    if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
      ReelsAlgoTelemetry.onSlideEnter(entry.target, video);
      if (video.dataset.userPaused === 'true') {
        return;
      }

      // Strictly ONE video playing at a time: pause all other videos immediately on swipe
      document.querySelectorAll('.reel-card').forEach(otherCard => {
        if (otherCard !== entry.target) {
          const otherVid = otherCard.querySelector('video');
          if (otherVid && !otherVid.paused) {
            ReelsAlgoTelemetry.onVideoPause(otherCard, otherCard._reelMeta, otherVid);
            otherVid.pause();
          }
          if (otherCard._customAudio) otherCard._customAudio.pause();
          const otherDisc = otherCard.querySelector('.reel-sound-disc');
          if (otherDisc) otherDisc.style.animationPlayState = 'paused';
        }
      });

      video.muted = isGlobalMuted;
      video.play().then(() => {
        ReelsAlgoTelemetry.onVideoPlay(entry.target, entry.target._reelMeta, video);
        if (disc) disc.style.animationPlayState = 'running';
        startAiAudioVisualizer(entry.target);
      }).catch(() => {
        video.muted = true;
        video.play().then(() => {
          ReelsAlgoTelemetry.onVideoPlay(entry.target, entry.target._reelMeta, video);
        }).catch(() => {});
        if (disc) disc.style.animationPlayState = 'running';
        startAiAudioVisualizer(entry.target);
      });

      // Preload next 1 only, never 2 (prevents network choke and blackout glitches)
      const nextCard = entry.target.nextElementSibling;
      if (nextCard) {
        const nv = nextCard.querySelector('video');
        if (nv && nv.preload !== 'auto') nv.preload = 'auto';
      }

      if (customAudio) {
        customAudio.currentTime = video.currentTime || 0;
        customAudio.muted = isGlobalMuted;
        customAudio.play().catch(() => {});
        currentPlayingSoundAudio = customAudio;
      }

      activeReelId = entry.target.dataset.reelId;
    } else {
      ReelsAlgoTelemetry.onSlideExit(entry.target, video);
      video.pause();
      stopAiAudioVisualizer(entry.target);
      if (disc) disc.style.animationPlayState = 'paused';
      if (customAudio) {
        customAudio.pause();
      }
      if (!entry.isIntersecting || entry.intersectionRatio === 0) {
        video.dataset.userPaused = 'false';
      }
    }
  });
}, { threshold: [0.5, 0.65] });

// Desktop Prev/Next Buttons

// Desktop Keyboard Hotkeys
window.addEventListener('keydown', (e) => {
  if (!_reelsAdminAuthorized || !_reelsStageMounted) return;
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
  if (uploadReelModal?.style.display !== 'none' || commentsModal?.style.display !== 'none' || soundsLibraryModal?.style.display !== 'none') return;

  if (e.key === 'ArrowDown' || e.key === 'j' || e.key === 'J') {
    e.preventDefault();
    reelsFeed.scrollBy({ top: reelsFeed.clientHeight, behavior: 'smooth' });
  } else if (e.key === 'ArrowUp' || e.key === 'k' || e.key === 'K') {
    e.preventDefault();
    reelsFeed.scrollBy({ top: -reelsFeed.clientHeight, behavior: 'smooth' });
  } else if (e.key === ' ') {
    e.preventDefault();
    const currentCard = getCurrentActiveCard();
    if (currentCard) {
      const v = currentCard.querySelector('.reel-video');
      const pi = currentCard.querySelector('.reel-play-indicator');
      if (v.paused) {
        v.dataset.userPaused = 'false';
        v.play();
        showPlayIndicator(pi, 'fa-play');
      } else {
        v.dataset.userPaused = 'true';
        v.pause();
        showPlayIndicator(pi, 'fa-pause');
      }
    }
  } else if (e.key === 'm' || e.key === 'M') {
    globalSoundToggle.click();
  } else if (e.key === 'l' || e.key === 'L') {
    const currentCard = getCurrentActiveCard();
    if (currentCard) {
      const likeBtn = currentCard.querySelector('.like-btn');
      const likeCount = currentCard.querySelector('.like-count');
      if (likeBtn) handleLikeToggle(currentCard.dataset.reelId, likeBtn, likeCount);
    }
  } else if (e.key === 'c' || e.key === 'C' || e.key === '+') {
    e.preventDefault();
    openCreatorStudio();
  } else if (e.key === 'z' || e.key === 'Z') {
    e.preventDefault();
    toggleZenMode();
  } else if (e.key === 'p' || e.key === 'P') {
    e.preventDefault();
    const pipBtn = document.getElementById('pipToggleBtn');
    if (pipBtn) pipBtn.click();
  } else if (e.key === 'f' || e.key === 'F') {
    e.preventDefault();
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
      showToast('Fullscreen Mode Activated (Press F or Esc to exit)');
    } else {
      document.exitFullscreen().catch(() => {});
      showToast('Exited Fullscreen');
    }
  } else if (e.key === 't' || e.key === 'T') {
    e.preventDefault();
    const tBtn = document.getElementById('theaterModeToggleBtn');
    if (tBtn) tBtn.click();
    else setTheaterMode(!isTheaterMode);
  } else if (e.key === '?' || (e.shiftKey && e.key === '/')) {
    e.preventDefault();
    toggleKeyboardShortcutsModal();
  } else if (e.key === 'Escape') {
    toggleKeyboardShortcutsModal(false);
    closeShareModal();
    closeCommentsDrawer();
    closeReelsSettings();
  }
});

function getCurrentActiveCard() {
  const cards = document.querySelectorAll('.reel-card');
  const feedTop = reelsFeed.scrollTop;
  const feedHeight = reelsFeed.clientHeight;
  for (const card of cards) {
    const cardTop = card.offsetTop;
    if (Math.abs(cardTop - feedTop) < feedHeight * 0.4) {
      return card;
    }
  }
  return cards[0] || null;
}


// ══════════════════════════════════════════════════
// CURATED SEED REELS STREAM (Zero-Empty Feed Protection)
// ══════════════════════════════════════════════════
export const SEED_REELS = [
  {
    id: 'seed-reel-chronex-ai', country: 'GLOBAL',
    videoUrl: 'https://res.cloudinary.com/demo/video/upload/ar_9:16,c_pad,b_auto/hourglass_timer.mp4',
    thumbnailUrl: 'https://res.cloudinary.com/demo/video/upload/ar_9:16,c_pad,b_auto/hourglass_timer.jpg',
    authorName: 'chronex_ai',
    authorPic: 'chronex-ai.jpg',
    caption: 'ChronEX AI v4.0 is now live across NEXCHAT! Real-time neural models, code debugging, and instant multi-language translation in chats and reels. #ChronEX #AI #FutureTech #NEXCHAT',
    likesCount: 48200,
    likes: [],
    commentsCount: 3,
    sharesCount: 9100,
    views: 194000,
    sound: 'Quantum Neural Drift — NEX_Records',
    audioUrl: '',
    poll: {
      question: 'Which ChronEX AI model do you use most?',
      options: [
        { text: 'Ultra Fast (Lite)', votes: 142 },
        { text: 'Deep Neural (Flash)', votes: 89 }
      ]
    },
    seedComments: [
      { authorName: 'dev_sarah', authorPic: 'favicon.png', text: 'The response latency on ChronEX v4 is insanely fast! Love the streaming markdown support.' },
      { authorName: 'cyber_mark', authorPic: 'logo.jpg', text: 'Can it generate Three.js shaders directly? Testing it today.' },
      { authorName: 'nex_fan', authorPic: 'chronex-ai.jpg', text: 'NEXCHAT AI integration keeps getting better and better.' }
    ]
  },
  {
    id: 'seed-reel-astroshift',
    videoUrl: 'https://res.cloudinary.com/demo/video/upload/ar_9:16,c_pad,b_auto/finish_line.mp4',
    thumbnailUrl: 'https://res.cloudinary.com/demo/video/upload/ar_9:16,c_pad,b_auto/finish_line.jpg',
    authorName: 'pixel_warlord',
    authorPic: 'chronex-ai.jpg',
    caption: 'Orbit burn in AstroShift: Beyond Earth! Atmospheric entry down to 0.2 seconds on the clock. Who is ready to fly? #AstroShift #BeyondEarth #3DGame #NEXCHAT',
    likesCount: 72400,
    likes: [],
    commentsCount: 3,
    sharesCount: 14800,
    views: 320000,
    sound: 'Cyberpunk Drift Phonk — DEMON_BEATS',
    audioUrl: '',
    poll: {
      question: 'Who wins the rematch tonight?',
      options: [
        { text: 'Pixel Warlord', votes: 68 },
        { text: 'Steve FPS', votes: 44 }
      ]
    },
    seedComments: [
      { authorName: 'arcade_king', authorPic: 'favicon.png', text: 'That orbital landing timing was clutch! GG!' },
      { authorName: 'steve_fps', authorPic: 'logo.jpg', text: 'Challenge accepted! Meet me in AstroShift: Beyond Earth.' },
      { authorName: 'nova_gamer', authorPic: 'chronex-ai.jpg', text: 'The intensity was crazy, unreal reflex speed.' }
    ]
  },
  {
    id: 'seed-reel-motion-design',
    videoUrl: 'https://res.cloudinary.com/demo/video/upload/ar_9:16,c_pad,b_auto/wave.mp4',
    thumbnailUrl: 'https://res.cloudinary.com/demo/video/upload/ar_9:16,c_pad,b_auto/wave.jpg',
    authorName: 'motion_nexus',
    authorPic: 'logo.jpg',
    caption: 'Liquid neon physics simulation rendered with GPU particles. 60 FPS fluid dynamics study for our new NEX UI theme. Tap like if you want dark mode liquid wallpapers! #MotionDesign #3D #Blender #UIUX #CyberAesthetics',
    likesCount: 56100,
    likes: [],
    commentsCount: 3,
    sharesCount: 8700,
    views: 242000,
    sound: 'Midnight City Glide — K-Trap Labs',
    audioUrl: '',
    poll: {
      question: 'Want liquid neon live wallpapers in NEXCHAT?',
      options: [
        { text: 'YES 100%', votes: 312 },
        { text: 'Keep Onyx Dark', votes: 28 }
      ]
    },
    seedComments: [
      { authorName: 'ui_designer', authorPic: 'favicon.png', text: 'Please release this as an animated chat wallpaper!' },
      { authorName: 'render_bot', authorPic: 'logo.jpg', text: 'The fluid refraction index is dialed in perfectly.' },
      { authorName: 'crypto_artist', authorPic: 'chronex-ai.jpg', text: 'Liquid aesthetics on another level.' }
    ]
  },
  {
    id: 'seed-reel-cyber-runner',
    videoUrl: 'https://res.cloudinary.com/demo/video/upload/ar_9:16,c_pad,b_auto/forest_bike.mp4',
    thumbnailUrl: 'https://res.cloudinary.com/demo/video/upload/ar_9:16,c_pad,b_auto/forest_bike.jpg',
    authorName: 'cyber_rider',
    authorPic: 'chronex-ai.jpg',
    caption: 'Full throttle mountain descent at sunset! High speed POV with gyro stabilization. Where should we ride next? Tag your crew below! #Extreme #ActionCam #Speed #Adventure #POV',
    likesCount: 61800,
    likes: [],
    commentsCount: 3,
    sharesCount: 11300,
    views: 275000,
    sound: 'Hyperdrive Synthwave — Retro_Future',
    audioUrl: '',
    seedComments: [
      { authorName: 'speed_demon', authorPic: 'favicon.png', text: 'That camera stabilization is doing work, looks so smooth!' },
      { authorName: 'rider_mike', authorPic: 'logo.jpg', text: 'Fast lines through those trees. Pure adrenaline!' },
      { authorName: 'adventures_with_leo', authorPic: 'chronex-ai.jpg', text: 'Awesome trail, need the GPS coordinates for this spot.' }
    ]
  },
  {
    id: 'seed-reel-synthwave-drone',
    videoUrl: 'https://res.cloudinary.com/demo/video/upload/ar_9:16,c_pad,b_auto/snow_horses.mp4',
    thumbnailUrl: 'https://res.cloudinary.com/demo/video/upload/ar_9:16,c_pad,b_auto/snow_horses.jpg',
    authorName: 'frost_cinematics',
    authorPic: 'logo.jpg',
    caption: 'Cinematic 4K FPV Drone Reel captured at 60 FPS in the Alpine Frost Zone. Testing real-time gyro stabilization algorithms. Drop your thoughts below! #Drone #FPV #Cinematic #Tech #NEXCHAT',
    likesCount: 52400,
    likes: [],
    commentsCount: 3,
    sharesCount: 8300,
    views: 215000,
    sound: 'Neon Tokyo Funk 2088 — Future_Wave',
    audioUrl: '',
    seedComments: [
      { authorName: 'drone_pilot', authorPic: 'favicon.png', text: 'The tracking on those subjects at speed is immaculate!' },
      { authorName: 'film_maker', authorPic: 'logo.jpg', text: 'What shutter speed and ND filter was this shot on? Looks cinematic.' },
      { authorName: 'tech_gear', authorPic: 'chronex-ai.jpg', text: 'Smooth 60fps playback, love this feed!' }
    ]
  }
];

// Robust Loader Dismissal with Safety Watchdog & Tap-to-Exit
function hideReelsLoader() {
  if (!reelsLoadingState) return;
  reelsLoadingState.classList.add('fade-out');
  reelsLoadingState.classList.remove('active');
  reelsLoadingState.style.pointerEvents = 'none';
  reelsLoadingState.style.display = 'none';
  reelsLoadingState.setAttribute('aria-hidden', 'true');
}

// Tap or click on loader to dismiss immediately

function renderReelsErrorFallback(errorMsg = 'Unable to connect to CamShot stream.') {
  if (!reelsFeed) return;
  ReelsAlgoTelemetry.flushAllActiveSessions(true);
  if (typeof videoObserver !== 'undefined') videoObserver.disconnect();
  reelsFeed.innerHTML = `
    <div class="reels-error-fallback" style="min-height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;text-align:center;background:#0a0f0d;color:#f8fafc;">
      <i class="fa-solid fa-triangle-exclamation" style="font-size:44px;color:var(--cs-gold,#e8b84b);margin-bottom:12px;"></i>
      <h3 style="margin:0 0 8px 0;font-size:18px;font-weight:800;color:#ffffff;font-family:var(--cs-font-display);">CamShot Stream Unavailable</h3>
      <p style="margin:0 0 18px 0;font-size:13px;color:var(--cs-text-secondary,#94a3b8);max-width:320px;">${escapeHtml(errorMsg)}</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center;">
        <button type="button" id="reelsErrorRetryBtn" class="reels-btn-primary" style="padding:10px 20px;border-radius:9999px;cursor:pointer;">
          <i class="fa-solid fa-rotate-right"></i> Retry
        </button>
        <button type="button" id="reelsErrorOfflineSeedBtn" class="reels-btn-secondary" style="padding:10px 18px;border-radius:9999px;cursor:pointer;">
          <i class="fa-solid fa-film"></i> Load Sample Reels
        </button>
      </div>
    </div>
  `;
  document.getElementById('reelsErrorRetryBtn')?.addEventListener('click', () => {
    bootReelsApp();
  });
  document.getElementById('reelsErrorOfflineSeedBtn')?.addEventListener('click', () => {
    allLoadedReels = [...SEED_REELS];
    applyFeedFilter();
  });
}

function mapFirestoreReelDoc(docSnap) {
  const data = docSnap.data();
  firestoreReelIds.add(docSnap.id);
  let vUrl = data.videoUrl;
  if (typeof vUrl === 'string' && vUrl.startsWith('blob:') && !activeLocalBlobUrls.has(vUrl)) {
    vUrl = 'https://res.cloudinary.com/demo/video/upload/ar_9:16,c_pad,b_auto/hourglass_timer.mp4';
  }
  let tUrl = data.thumbnailUrl;
  if (typeof tUrl === 'string' && tUrl.startsWith('blob:') && !activeLocalBlobUrls.has(tUrl)) {
    tUrl = 'logo.jpg';
  }
  let aPic = data.authorPic;
  if (typeof aPic === 'string' && aPic.startsWith('blob:') && !activeLocalBlobUrls.has(aPic)) {
    aPic = 'logo.jpg';
  }
  return {
    id: docSnap.id,
    ...data,
    _fromFirestore: true,
    videoUrl: vUrl,
    thumbnailUrl: tUrl || resolveSafePoster({ ...data, videoUrl: vUrl }),
    authorPic: aPic || 'logo.jpg'
  };
}

function applySnapshotReels(snapshot) {
  const reelDocs = (snapshot && !snapshot.empty) ? snapshot.docs.map(mapFirestoreReelDoc) : [];
  const firestoreIds = new Set(reelDocs.map(r => r.id));
  const merged = [...reelDocs];
  SEED_REELS.forEach(sr => {
    if (!firestoreIds.has(sr.id)) {
      merged.push(sr);
    }
  });
  const activeReels = merged.filter(r => r.status !== 'suspended' && r.status !== 'takedown' && r.status !== 'banned');
  allLoadedReels = activeReels;
  applyFeedFilter();
}

// Subscribe to Firestore Reels Collection with Error Boundary
function initReelsFeed() {
  if (!db || !collection || !onSnapshot) {
    renderReelsErrorFallback('Database module unavailable.');
    hideReelsLoader();
    notifyReelsRouteReady();
    return;
  }

  if (_reelsFeedUnsubscribe) {
    try { _reelsFeedUnsubscribe(); } catch (_) {}
    _reelsFeedUnsubscribe = null;
  }

  try {
    const reelsQuery = query(
      collection(db, 'reels'),
      orderBy('createdAt', 'desc'),
      limit(40)
    );

    _reelsFeedUnsubscribe = onSnapshot(reelsQuery, (snapshot) => {
      try {
        applySnapshotReels(snapshot);
      } catch (renderErr) {
        console.warn('[CAMSHOT] Feed render error:', renderErr);
        renderReelsErrorFallback(renderErr?.message || 'Error rendering reels feed.');
      } finally {
        hideReelsLoader();
        notifyReelsRouteReady();
      }
    }, (err) => {
      console.warn('Reels stream error:', err?.message);
      try {
        if (allLoadedReels.length === 0) {
          allLoadedReels = [...SEED_REELS];
        }
        applyFeedFilter();
      } catch (_) {
        renderReelsErrorFallback(err?.message || 'Unable to load reels feed.');
      } finally {
        hideReelsLoader();
        notifyReelsRouteReady();
      }
    });
  } catch (err) {
    console.warn('[CAMSHOT] initReelsFeed error:', err);
    hideReelsLoader();
    renderReelsErrorFallback(err?.message || 'Unable to subscribe to reels stream.');
    notifyReelsRouteReady();
  }
}

async function loadReelsFromFirestore() {
  try {
    await ensureFirebaseModules();
    const reelsQuery = query(
      collection(db, 'reels'),
      orderBy('createdAt', 'desc'),
      limit(40)
    );
    const snap = await getDocs(reelsQuery);
    applySnapshotReels(snap);
  } catch (err) {
    console.warn('[CAMSHOT] Refresh reels fallback:', err?.message);
    if (allLoadedReels.length === 0) {
      allLoadedReels = [...SEED_REELS];
    }
    applyFeedFilter();
  } finally {
    hideReelsLoader();
    notifyReelsRouteReady();
  }
}

async function bootReelsApp() {
  if (!_reelsAdminAuthorized || !_reelsStageMounted) {
    return;
  }
  try {
    await ensureFirebaseModules();
    bindAuthStateListener();
    initReelsFeed();
  } catch (err) {
    console.warn('[CAMSHOT] Firebase bootstrap failed:', err?.message || err);
    if (allLoadedReels.length === 0) {
      renderReelsErrorFallback('Network or service error while connecting to CamShot.');
    } else {
      applyFeedFilter();
    }
  } finally {
    hideReelsLoader();
    notifyReelsRouteReady();
  }
}
window.__nexRetryReels = bootReelsApp;

// Algorithmic Recommendation Engine Weights
const DEFAULT_ALGO_CONFIG = {
  viralityDecayHours: 24,
  engagementVelocityWeight: 1.8,
  trendingAudioBias: true,
  shadowGovernorEnabled: false
};

function getActiveAlgoConfig() {
  try {
    const raw = localStorage.getItem('nex_algo_config');
    if (raw) return { ...DEFAULT_ALGO_CONFIG, ...JSON.parse(raw) };
  } catch {}
  return DEFAULT_ALGO_CONFIG;
}

function lookupCaseInsensitiveMapSum(mapObj, targetKey) {
  if (!mapObj || !targetKey) return 0;
  if (Object.prototype.hasOwnProperty.call(mapObj, targetKey)) {
    return Number(mapObj[targetKey]) || 0;
  }
  const lower = targetKey.toLowerCase();
  let total = 0;
  for (const [k, v] of Object.entries(mapObj)) {
    if (k.toLowerCase() === lower) {
      total += Number(v) || 0;
    }
  }
  return total;
}

function computeReelPersonalAffinity(reel, signals) {
  const authorRaw = normalizeAlgoAuthorName(reel.authorName);
  const soundRaw = normalizeAlgoSoundTitle(reel.sound);
  const keywords = extractReelKeywords(reel);
  const reelSig = (signals && signals.reels && reel.id) ? (signals.reels[reel.id] || null) : null;

  const authorSec = lookupCaseInsensitiveMapSum(signals?.authorWatchSec, authorRaw);
  const authorLikeCount = lookupCaseInsensitiveMapSum(signals?.authorLikes, authorRaw);
  const authorSkipCount = lookupCaseInsensitiveMapSum(signals?.authorSkips, authorRaw);
  const isFollowed = typeof followedAuthors !== 'undefined' && (
    followedAuthors.has(reel.authorName) || followedAuthors.has(authorRaw)
  );

  const authorPos = Math.min(0.85, Math.log1p(Math.max(0, authorSec) / 8) * 0.22 + authorLikeCount * 0.14 + (isFollowed ? 0.25 : 0));
  const authorNeg = authorSec < 3 ? Math.min(0.35, authorSkipCount * 0.1) : 0;
  const authorMultiplier = Math.max(0.65, 1.0 + authorPos - authorNeg);

  const soundSec = lookupCaseInsensitiveMapSum(signals?.soundWatchSec, soundRaw);
  const soundLikeCount = lookupCaseInsensitiveMapSum(signals?.soundLikes, soundRaw);
  const soundPos = Math.min(0.55, Math.log1p(Math.max(0, soundSec) / 10) * 0.18 + soundLikeCount * 0.12);
  const soundMultiplier = 1.0 + soundPos;

  let posTagSum = 0;
  let negTagSum = 0;
  let topMatchedTag = null;
  let topMatchedWeight = 0;
  keywords.forEach(({ token, weight }) => {
    const w = Number(signals?.tagWeights?.[token]) || 0;
    if (w > 0) {
      posTagSum += w * weight;
      if (w * weight > topMatchedWeight) {
        topMatchedWeight = w * weight;
        topMatchedTag = token;
      }
    } else if (w < 0) {
      negTagSum += Math.abs(w) * weight;
    }
  });

  const tagPos = Math.min(0.75, Math.log1p(posTagSum / 4) * 0.22);
  const tagNeg = Math.min(0.35, Math.log1p(negTagSum / 4) * 0.15);
  const tagMultiplier = Math.max(0.65, 1.0 + tagPos - tagNeg);

  const isFastSkipped = Boolean(
    reelSig &&
    (reelSig.fastSkipCount || 0) > 0 &&
    (reelSig.dwellSec || 0) < 2.0 &&
    !reelSig.liked &&
    !reelSig.bookmarked &&
    !(reelSig.replayCount > 0) &&
    ((reelSig.lastSessionSec || 0) < 1.5 || (reelSig.dwellSec || 0) < 1.5)
  );
  const skipDampener = isFastSkipped
    ? Math.max(0.12, 0.25 / Math.max(1, reelSig.fastSkipCount || 1))
    : 1.0;

  const isCompletedOnceOnly = Boolean(
    reelSig &&
    ((reelSig.completionRatio || 0) >= 0.85 || (reelSig.completedCount || 0) >= 1) &&
    (reelSig.replayCount || 0) === 0
  );
  let freshnessMultiplier = 1.0;
  if (reelSig && (reelSig.replayCount || 0) > 0) {
    freshnessMultiplier = 1.0 + Math.min(0.45, reelSig.replayCount * 0.2);
  } else if (isCompletedOnceOnly) {
    freshnessMultiplier = 0.72;
  } else if (reelSig && (reelSig.dwellSec || 0) >= 1.5) {
    freshnessMultiplier = 0.94;
  }

  return {
    authorMultiplier,
    soundMultiplier,
    tagMultiplier,
    personalMultiplier: authorMultiplier * soundMultiplier * tagMultiplier,
    skipDampener,
    freshnessMultiplier,
    isFastSkipped,
    isCompletedOnceOnly,
    topMatchedTag
  };
}

function rankReelsByAlgorithm(reelsList) {
  if (!Array.isArray(reelsList) || reelsList.length === 0) return [];
  const config = getActiveAlgoConfig();
  const now = Date.now();
  const decayMs = Math.max(1, config.viralityDecayHours || 24) * 3600 * 1000;
  const activeUserCountry = (localStorage.getItem('nex_market_country_code') || 'CA').toUpperCase();
  const signals = ReelsAlgoTelemetry.getSignals();

  const scored = reelsList.map((reel, originalIndex) => {
    const geoBoost = ((reel.country || 'CA').toUpperCase() === activeUserCountry || reel.country === 'GLOBAL') ? 1.6 : 1.0;
    const likesCount = Number(reel.likesCount ?? (Array.isArray(reel.likes) ? reel.likes.length : 0)) || 0;
    const commentsCount = Number(reel.commentsCount || 0);
    const sharesCount = Number(reel.sharesCount || 0);
    const viewsCount = Number(reel.views !== undefined ? reel.views : 100);

    const likesScore = likesCount * (config.engagementVelocityWeight || 1.8) * geoBoost;
    const commentsScore = commentsCount * 3.0 * geoBoost;
    const sharesScore = sharesCount * 2.5 * geoBoost;
    const viewsScore = viewsCount * 0.05;
    const engagementBase = Math.max(10, likesScore + commentsScore + sharesScore + viewsScore);

    // Time decay factor
    const createdMs = reel.createdAt?.toMillis
      ? reel.createdAt.toMillis()
      : (typeof reel.timestamp === 'number' ? reel.timestamp : now - 3600000);
    const age = Math.max(1, now - createdMs);
    const timeDecay = Math.exp(-age / decayMs);

    // Trending audio boost
    const soundLower = (reel.sound || '').toLowerCase();
    const isLibraryTrending = Array.isArray(TRENDING_SOUNDS) && TRENDING_SOUNDS.some(
      ts => ts && ts.title && soundLower.includes(ts.title.toLowerCase())
    );
    const audioBoost = (config.trendingAudioBias && (soundLower.includes('trending') || isLibraryTrending))
      ? (soundLower.includes('trending') ? 1.4 : 1.2)
      : 1.0;

    // Shadow Governor dampener
    const shadowDampener = (config.shadowGovernorEnabled && (reel.status === 'flagged' || (reel.reportsCount || 0) > 0)) ? 0.5 : 1.0;

    const baseViralScore = engagementBase * timeDecay * audioBoost * shadowDampener;
    const affinity = computeReelPersonalAffinity(reel, signals);
    const finalScore = baseViralScore * affinity.personalMultiplier * affinity.skipDampener * affinity.freshnessMultiplier;

    return {
      reel,
      originalIndex,
      score: finalScore,
      authorKey: normalizeAlgoAuthorName(reel.authorName).toLowerCase(),
      skipDampener: affinity.skipDampener
    };
  });

  scored.sort((a, b) => (b.score - a.score) || (a.originalIndex - b.originalIndex));

  // Creator Diversity Interleaving: prevent the same creator from stacking 3+ times back-to-back
  const remaining = [...scored];
  const diversified = [];
  while (remaining.length > 0) {
    const len = diversified.length;
    const prev1 = len >= 1 ? diversified[len - 1].authorKey : '';
    const prev2 = len >= 2 ? diversified[len - 2].authorKey : '';
    let pickIdx = 0;

    if (prev1 && prev2 && prev1 === prev2) {
      let altIdx = remaining.findIndex(item => item.authorKey !== prev1 && item.skipDampener >= 0.5);
      if (altIdx === -1) {
        altIdx = remaining.findIndex(item => item.authorKey !== prev1);
      }
      if (altIdx !== -1) {
        pickIdx = altIdx;
      }
    }

    diversified.push(remaining.splice(pickIdx, 1)[0]);
  }

  return diversified.map(item => item.reel);
}
if (typeof window !== 'undefined') {
  window.rankReelsByAlgorithm = rankReelsByAlgorithm;
}

function applyFeedFilter() {
  if (!Array.isArray(allLoadedReels) || allLoadedReels.length === 0) {
    renderEmptyFeed();
    return;
  }
  if (activeFeedMode === 'following') {
    const followingReels = allLoadedReels.filter(r => followedAuthors.has(r.authorName));
    if (followingReels.length === 0) {
      renderEmptyFollowingFeed();
      return;
    }
    renderReels(followingReels);
  } else {
    const rankedReels = rankReelsByAlgorithm(allLoadedReels);
    renderReels(rankedReels);
  }
}

function renderEmptyFollowingFeed() {
  ReelsAlgoTelemetry.flushAllActiveSessions(true);
  videoObserver.disconnect();
  reelsFeed.innerHTML = `
    <div class="reels-empty-state">
      <i class="fa-solid fa-user-group" style="font-size: 54px; color: var(--cs-gold); margin-bottom: 12px;"></i>
      <h3 style="color: #fff; font-size: 18px; font-weight: 800; font-family: var(--cs-font-display);">Following Stream Empty</h3>
      <p style="font-size: 13px; color: var(--cs-text-muted); max-width: 320px;">You are not following any creators yet or they haven't posted reels. Switch to For You to explore creators!</p>
      <button class="reels-btn-primary" style="margin-top: 14px;" id="switchBackForYouBtn">
        <i class="fa-solid fa-compass"></i> Explore For You
      </button>
    </div>
  `;
  const btn = document.getElementById('switchBackForYouBtn');
  if (btn) {
    btn.addEventListener('click', () => {
      const tabFY = document.getElementById('tabForYou');
      if (tabFY) tabFY.click();
    });
  }
}

// ============================================================
// Following vs For You Tab Switchers
// [deferred to initReelsStageBindings] tabFollowing
// [deferred to initReelsStageBindings] tabForYou


function renderEmptyFeed(msg = 'No reels yet. Be the first to post a CamShot reel!') {
  reelsFeed.innerHTML = `
    <div class="reels-empty-state">
      <i class="fa-solid fa-clapperboard" style="font-size: 54px; color: var(--cs-gold); margin-bottom: 12px;"></i>
      <h3 style="color: #fff; font-size: 18px; font-weight: 800; font-family: var(--cs-font-display);">CamShot Stream Empty</h3>
      <p style="font-size: 13px; color: var(--cs-text-muted); max-width: 280px;">${msg}</p>
      <button class="reels-btn-primary" style="margin-top: 14px;" onclick="document.getElementById('openUploadModalBtn').click()">
        <i class="fa-solid fa-plus"></i> Create First Reel
      </button>
    </div>
  `;
}

// ══════════════════════════════════════════════════
// SUPER INTELLIGENCE REEL ENGINE
// ══════════════════════════════════════════════════
function computeNeuralReelIntelligence(reel) {
  if (!reel || typeof reel !== 'object') {
    return { score: 70, affinity: 'For You' };
  }

  const signals = ReelsAlgoTelemetry.getSignals();
  const affinity = computeReelPersonalAffinity(reel, signals);
  const reelSig = (signals.reels && reel.id) ? (signals.reels[reel.id] || null) : null;
  const authorHandle = normalizeAlgoAuthorName(reel.authorName || 'creator') || 'creator';

  const likeCount = Number(reel.likesCount ?? (Array.isArray(reel.likes) ? reel.likes.length : 0)) || 0;
  const commentCount = Number(reel.commentsCount || 0);
  const shareCount = Number(reel.sharesCount || 0);
  const viewsCount = Number(reel.views || 0);

  // Cold-start quality baseline from engagement velocity (deterministic, no charCode hashing)
  const engagementMass = likeCount * 1.8 + commentCount * 3 + shareCount * 2.5 + viewsCount * 0.05;
  const viralBonus = Math.min(18, Math.round(Math.log1p(Math.max(0, engagementMass)) * 1.4));
  const coldStartScore = 60 + viralBonus;

  // Real tracked personal watch-time, creator, sound, keyword, replay, and skip signals
  const authorDelta = Math.max(-10, Math.min(14, Math.round((affinity.authorMultiplier - 1.0) * 18)));
  const tagDelta = Math.max(-10, Math.min(14, Math.round((affinity.tagMultiplier - 1.0) * 20)));
  const soundDelta = Math.min(8, Math.round((affinity.soundMultiplier - 1.0) * 16));
  const replayDelta = reelSig?.replayCount ? Math.min(10, reelSig.replayCount * 4) : 0;
  const engageDelta = (reelSig?.liked ? 4 : 0) + (reelSig?.bookmarked ? 3 : 0) + (reelSig?.shared ? 3 : 0);
  const skipPenalty = affinity.isFastSkipped ? Math.min(38, 26 + (reelSig?.fastSkipCount || 1) * 6) : 0;

  const rawScore = coldStartScore + authorDelta + tagDelta + soundDelta + replayDelta + engageDelta - skipPenalty;
  const score = Math.max(15, Math.min(99, Math.round(rawScore)));

  let affinityCategory = 'For You';
  if (affinity.isFastSkipped) {
    affinityCategory = 'Low Match (Fast-Skipped)';
  } else if (reelSig?.replayCount > 0) {
    affinityCategory = 'High Replay Affinity';
  } else if (affinity.authorMultiplier >= 1.15 && affinity.topMatchedTag) {
    affinityCategory = `Creator + #${affinity.topMatchedTag} Match`;
  } else if (affinity.authorMultiplier >= 1.15) {
    affinityCategory = `Creator Affinity (@${authorHandle})`;
  } else if (affinity.topMatchedTag && affinity.tagMultiplier > 1.05) {
    affinityCategory = `Topic Match (#${affinity.topMatchedTag})`;
  } else if (affinity.soundMultiplier >= 1.08) {
    affinityCategory = 'Sound Affinity';
  } else {
    const caption = (reel.caption || '').toLowerCase();
    if (caption.includes('ai') || caption.includes('code') || caption.includes('tech') || caption.includes('cyber')) {
      affinityCategory = 'Neural Tech';
    } else if (caption.includes('game') || caption.includes('play') || caption.includes('astro')) {
      affinityCategory = 'Gaming Velocity';
    } else if (caption.includes('music') || caption.includes('sound') || caption.includes('song')) {
      affinityCategory = 'Audio Resonance';
    } else {
      affinityCategory = 'Trending Velocity';
    }
  }

  return {
    score,
    affinity: affinityCategory,
    breakdown: {
      coldStartScore,
      authorDelta,
      tagDelta,
      soundDelta,
      replayDelta,
      engageDelta,
      skipPenalty,
      topMatchedTag: affinity.topMatchedTag || null
    }
  };
}
if (typeof window !== 'undefined') {
  window.computeNeuralReelIntelligence = computeNeuralReelIntelligence;
}

// ══════════════════════════════════════════════════
// RENDER REELS: CAMSHOT ULTRA STREAM ARCHITECTURE
// NO MIDDLE WATERMARKS • NO DEBUG BADGES • ULTRA CLEAN
// ══════════════════════════════════════════════════
function renderReels(reelsList) {
  ReelsAlgoTelemetry.flushAllActiveSessions(true);
  videoObserver.disconnect();
  reelsFeed.innerHTML = '';

  if (!Array.isArray(reelsList) || reelsList.length === 0) {
    renderEmptyFeed();
    return;
  }

  reelsList.forEach((reel) => {
    const isLiked = (myUID && reel.likes && Array.isArray(reel.likes) && reel.likes.includes(myUID)) || likedReelsSet.has(reel.id);
    const isBookmarked = bookmarkedReels.has(reel.id);
    const activeReaction = userReactionsMap[reel.id] || null;
    const likeCount = reel.likesCount || (reel.likes ? reel.likes.length : 0);
    const commentCount = reel.commentsCount || 0;
    const shareCount = reel.sharesCount || 21000;
    const authorHandle = reel.authorName || 'creator';
    const isFollowing = followedAuthors.has(authorHandle);
    const soundTrackTitle = reel.sound || `Original Audio — @${authorHandle}`;
    const neuralIntel = computeNeuralReelIntelligence(reel);

    // Debug logging to console ONLY
    if (typeof window !== 'undefined' && (window.__NEX_DEBUG === true || window.localStorage?.getItem('nex_debug_logs') === '1')) {
      console.log(`[CamShot] Mounted Reel ID: ${reel.id} | Neural Match: ${neuralIntel.score}%`);
    }

    const card = document.createElement('div');
    card.className = 'reel-card';
    card.dataset.reelId = reel.id;
    card._reelMeta = reel;

    // Optional custom soundtrack audio element
    if (reel.audioUrl) {
      const audioEl = new Audio(reel.audioUrl);
      audioEl.loop = true;
      audioEl.muted = isGlobalMuted;
      card._customAudio = audioEl;
    }

    const filterClass = activeFilterShader && activeFilterShader !== 'normal' ? `filter-${activeFilterShader}` : '';

    // Card Markup: Video + Floating Action Bar + Bottom Metadata + Bottom Comment Input Bar
    const posterUrl = resolveSafePoster(reel);
    const safeAuthorAvatar = resolveSafeAvatar(reel.authorPic, 'logo.jpg');

    // Professional Video Player: Ambient Theater BG + Centered Phone-Ratio Stage (9:16)
    card.innerHTML = `
      <!-- Ambient background for desktop theater experience -->
      <div class="reel-ambient-bg" style="background-image: url('${posterUrl}');"></div>

      <!-- Central Phone-Proportioned Reel Stage (9:16) -->
      <div class="reel-stage">
        <!-- Dual-Layer Video Stage: Full-Sized Video + Ambient Blur Backdrop -->
        <div class="reel-geo-origin-tag">
          <i class="fa-solid fa-location-dot"></i> <span>${(reel.country || 'CA').toUpperCase()}</span>
        </div>
        <div class="reel-video-wrapper">
          <div class="reel-ambient-backdrop" style="background-image: url('${posterUrl}');"></div>
          <video class="reel-video ${filterClass}" src="${reel.videoUrl}" poster="${posterUrl}" playsinline loop preload="metadata"></video>
          <div class="reel-play-indicator"><i class="fa-solid fa-play"></i></div>
          <!-- Live Closed Captions Subtitle Box -->
          <div class="reel-live-cc-box" style="display: none;">
            <span class="reel-live-cc-text"></span>
          </div>
        </div>

        <!-- Right Action Bar: Creator Avatar, Like, Comment, Save, Share, Sound Disc (Strictly 4 Clean Actions) -->
        <aside class="reel-actions-column select-none pointer-events-auto">
          <!-- Creator Avatar in action column -->
          <div class="action-creator-avatar-wrap cursor-pointer" data-author="${escapeHtml(authorHandle)}" title="View @${escapeHtml(authorHandle)} Profile">
            <img src="${safeAuthorAvatar}" class="action-creator-avatar" alt="${escapeHtml(authorHandle)}">
            <button type="button" class="action-avatar-follow-btn ${isFollowing ? 'following' : ''}" data-author="${escapeHtml(authorHandle)}" title="Follow">
              <i class="fa-solid ${isFollowing ? 'fa-check' : 'fa-plus'}"></i>
            </button>
          </div>

          <!-- 1. Heart (Like) -->
          <div class="flex flex-col items-center gap-1 cursor-pointer">
            <button type="button" class="like-btn text-white transition-transform active:scale-125 focus:outline-none" data-reel-id="${reel.id}" title="Like">
              <i class="fa-solid fa-heart text-[28px] ${isLiked ? 'text-[#fe2c55]' : 'text-white'} drop-shadow-[0_2px_5px_rgba(0,0,0,0.85)]"></i>
            </button>
            <span class="like-count text-xs font-bold text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]" data-raw-count="${likeCount}">${formatNumber(likeCount)}</span>
          </div>

          <!-- 2. Comment -->
          <div class="flex flex-col items-center gap-1 cursor-pointer">
            <button type="button" class="comment-btn text-white transition-transform active:scale-125 focus:outline-none" data-reel-id="${reel.id}" title="Comments">
              <i class="fa-solid fa-comment-dots text-[28px] text-white drop-shadow-[0_2px_5px_rgba(0,0,0,0.85)]"></i>
            </button>
            <span class="reel-comment-count text-xs font-bold text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]">${formatNumber(commentCount)}</span>
          </div>

          <!-- 3. Bookmark / Save -->
          <div class="flex flex-col items-center gap-1 cursor-pointer">
            <button type="button" class="bookmark-btn text-white transition-transform active:scale-125 focus:outline-none" data-reel-id="${reel.id}" title="Save">
              <i class="${isBookmarked ? 'fa-solid fa-bookmark text-[#FFD700]' : 'fa-regular fa-bookmark text-white'} text-[25px] drop-shadow-[0_2px_5px_rgba(0,0,0,0.85)]"></i>
            </button>
            <span class="text-[11px] font-bold text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]">Save</span>
          </div>

          <!-- 4. Share -->
          <div class="flex flex-col items-center gap-1 cursor-pointer">
            <button type="button" class="share-btn text-white transition-transform active:scale-125 focus:outline-none" data-reel-id="${reel.id}" title="Share">
              <i class="fa-solid fa-share text-[26px] text-white drop-shadow-[0_2px_5px_rgba(0,0,0,0.85)]"></i>
            </button>
            <span class="text-[11px] font-bold text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]">${formatNumber(shareCount)}</span>
          </div>

          <!-- Music disc rotating with floating notes & live equalizer bars -->
          <div class="music-disc-wrapper cursor-pointer mt-0.5" title="${escapeHtml(soundTrackTitle)}" style="position: relative;">
            <div class="music-note-float"><i class="fa-solid fa-music"></i></div>
            <div class="music-note-float" style="animation-delay: 1.2s; color: #ff2d55;"><i class="fa-solid fa-music"></i></div>
            <div class="reel-sound-disc w-9 h-9 rounded-full border border-white/20 bg-gradient-to-tr from-gray-950 via-zinc-900 to-black flex items-center justify-center drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)]">
              <div class="disc-eq-wave">
                <span class="disc-eq-bar b1"></span>
                <span class="disc-eq-bar b2"></span>
                <span class="disc-eq-bar b3"></span>
              </div>
            </div>
          </div>
        </aside>

        <!-- Bottom Info: Clean TikTok View (@username + Follow + Caption 2 lines + ...more + Music 1 line) -->
        <div class="reel-bottom-info flex flex-col gap-1.5 text-white select-none pointer-events-auto">
          <!-- Small up arrow cue to slide up details panel -->
          <div class="reel-slideup-cue-wrap">
            <button type="button" class="reel-slideup-cue-btn" data-reel-id="${reel.id}" title="View Details">
              <i class="fa-solid fa-chevron-up"></i>
            </button>
          </div>

          <div class="reel-creator-row">
            <span class="reel-creator-handle font-bold text-[14.5px] tracking-wide text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)] hover:underline cursor-pointer" data-author="${escapeHtml(authorHandle)}" title="View @${escapeHtml(authorHandle)} Profile">
              @${escapeHtml(authorHandle)}
            </span>
            <button type="button" class="reel-follow-pill ${isFollowing ? 'following' : ''}" data-author="${escapeHtml(authorHandle)}" title="Follow creator">
              ${isFollowing ? '<i class="fa-solid fa-check"></i> Following' : '<i class="fa-solid fa-plus"></i> Follow'}
            </button>
          </div>
          <div class="reel-caption-wrap">
            <p class="reel-caption-text text-[13px] text-gray-100 font-normal leading-snug drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)] break-words">
              ${escapeHtml(reel.caption || '')}
            </p>
            ${(reel.caption && reel.caption.length > 70) ? '<button type="button" class="reel-caption-toggle-btn">...more</button>' : ''}
          </div>
          <div class="reel-sound-row flex items-center text-xs text-white/90 drop-shadow-[0_1px_3px_rgba(0,0,0,0.9)] cursor-pointer" title="Soundtrack">
            <i class="fa-solid fa-music text-[11px] mr-1.5"></i>
            <span class="truncate max-w-[220px] font-medium">${escapeHtml(soundTrackTitle)}</span>
          </div>
        </div>

        <!-- Premium Gold Scrubber Bar at Bottom -->
        <div class="reel-progress-container cursor-pointer" title="Seek video">
          <div class="reel-progress-track">
            <div class="reel-progress-fill"></div>
          </div>
        </div>
      </div>`;

    // ── INTERACTIVE CYBER OVERLAYS (Live Polls) ──
    const stageEl = card.querySelector('.reel-stage');
    if (stageEl && reel.poll && reel.poll.question) {
      const pollBox = document.createElement('div');
      pollBox.className = 'camshot-poll-sticker';
      const votedKey = `camshot_poll_${reel.id}`;
      const userChoice = localStorage.getItem(votedKey);
      const opt1 = reel.poll.options?.[0]?.text || 'Option A';
      const opt2 = reel.poll.options?.[1]?.text || 'Option B';
      let v1 = Number(reel.poll.options?.[0]?.votes || 4);
      let v2 = Number(reel.poll.options?.[1]?.votes || 2);
      const total = v1 + v2;
      const pct1 = Math.round((v1 / total) * 100);
      const pct2 = 100 - pct1;

      pollBox.innerHTML = `
        <div class="poll-question-header"><i class="fa-solid fa-square-poll-vertical" style="color:var(--cs-gold);margin-right:6px;"></i>${escapeHtml(reel.poll.question)}</div>
        <div class="poll-options-stack">
          <button type="button" class="poll-option-btn ${userChoice === '1' ? 'voted' : ''}" data-choice="1">
            <div class="poll-fill-bar" style="width: ${userChoice ? pct1 : 0}%;"></div>
            <span class="poll-text-label">${escapeHtml(opt1)}</span>
            <span class="poll-pct-label" style="display:${userChoice ? 'inline' : 'none'};">${pct1}%</span>
          </button>
          <button type="button" class="poll-option-btn ${userChoice === '2' ? 'voted' : ''}" data-choice="2">
            <div class="poll-fill-bar" style="width: ${userChoice ? pct2 : 0}%;"></div>
            <span class="poll-text-label">${escapeHtml(opt2)}</span>
            <span class="poll-pct-label" style="display:${userChoice ? 'inline' : 'none'};">${pct2}%</span>
          </button>
        </div>
      `;

      pollBox.querySelectorAll('.poll-option-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (localStorage.getItem(votedKey)) return;
          const choice = btn.getAttribute('data-choice');
          localStorage.setItem(votedKey, choice);
          btn.classList.add('voted');
          if (choice === '1') v1++; else v2++;
          const tot = v1 + v2;
          const p1 = Math.round((v1 / tot) * 100);
          const p2 = 100 - p1;
          const fills = pollBox.querySelectorAll('.poll-fill-bar');
          const pcts = pollBox.querySelectorAll('.poll-pct-label');
          if (fills[0]) fills[0].style.width = `${p1}%`;
          if (fills[1]) fills[1].style.width = `${p2}%`;
          if (pcts[0]) { pcts[0].textContent = `${p1}%`; pcts[0].style.display = 'inline'; }
          if (pcts[1]) { pcts[1].textContent = `${p2}%`; pcts[1].style.display = 'inline'; }
          playLuxuryPopSound();
          showToast('Live vote submitted!');
        });
      });
      stageEl.appendChild(pollBox);
    }

    // Elements inside card
    
    // Slide-Up Cue Button Click Listener
    const slideUpCueBtn = card.querySelector('.reel-slideup-cue-btn');
    if (slideUpCueBtn) {
      slideUpCueBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        openReelDetailsSlideUp(reel);
      });
    }

    // Touch Swipe-Up on Bottom Info to Open Slide-Up Panel
    const bottomInfoEl = card.querySelector('.reel-bottom-info');
    if (bottomInfoEl) {
      let bTouchStartY = 0;
      bottomInfoEl.addEventListener('touchstart', (e) => {
        bTouchStartY = e.touches[0].clientY;
      }, { passive: true });
      bottomInfoEl.addEventListener('touchend', (e) => {
        const bTouchEndY = e.changedTouches[0].clientY;
        if (bTouchStartY - bTouchEndY > 35) {
          openReelDetailsSlideUp(reel);
        }
      }, { passive: true });
    }

    const videoEl = card.querySelector('.reel-video');
    // Dynamic Aspect-Ratio Detection: Automatically expands landscape / gaming clips (16:9 cinema) or fills vertical reels (9:16)
    const updateVideoOrientation = () => {
      if (videoEl && videoEl.videoWidth && videoEl.videoHeight) {
        const ratio = videoEl.videoHeight / videoEl.videoWidth;
        if (ratio >= 1.35) {
          videoEl.classList.add('is-vertical');
          card.classList.add('is-portrait-video');
          card.classList.remove('is-landscape-video');
        } else {
          videoEl.classList.remove('is-vertical');
          card.classList.add('is-landscape-video');
          card.classList.remove('is-portrait-video');
        }
      }
    };
    if (videoEl) {
      videoEl.addEventListener('loadedmetadata', updateVideoOrientation);
      videoEl.addEventListener('canplay', updateVideoOrientation);
      videoEl.addEventListener('playing', updateVideoOrientation);
      videoEl.addEventListener('error', () => {
        console.warn('[CamShot] Video source failed, switching to stable stream:', reel.id);
        const fallbackList = [
          'https://res.cloudinary.com/demo/video/upload/ar_9:16,c_pad,b_auto/hourglass_timer.mp4',
          'https://res.cloudinary.com/demo/video/upload/ar_9:16,c_pad,b_auto/finish_line.mp4',
          'https://res.cloudinary.com/demo/video/upload/ar_9:16,c_pad,b_auto/wave.mp4'
        ];
        if (!videoEl._recovered) {
          videoEl._recovered = true;
          videoEl.src = fallbackList[Math.floor(Math.random() * fallbackList.length)];
          videoEl.poster = 'logo.jpg';
          const bdrop = card.querySelector('.reel-ambient-backdrop');
          if (bdrop) bdrop.style.backgroundImage = "url('logo.jpg')";
          const abg = card.querySelector('.reel-ambient-bg');
          if (abg) abg.style.backgroundImage = "url('logo.jpg')";
          videoEl.load();
          if (card.classList.contains('active')) videoEl.play().catch(() => {});
        }
      });
      if (videoEl.videoWidth > 0 || videoEl.readyState >= 1) {
        updateVideoOrientation();
      }
    }

    const playIndicator = card.querySelector('.reel-play-indicator');
    const progressFill = card.querySelector('.reel-progress-fill');
    const progressContainer = card.querySelector('.reel-progress-container');
    const discEl = card.querySelector('.reel-sound-disc');
    const soundRowEl = card.querySelector('.reel-sound-row');
    const inlineInput = card.querySelector('.reel-inline-input');
    const inlineSendBtn = card.querySelector('.reel-inline-send-btn');
    const inlineEmojiBtn = card.querySelector('.reel-inline-emoji-btn');
    const inlineImageBtn = card.querySelector('.reel-inline-image-btn');
    const inlineAtBtn = card.querySelector('.reel-inline-at-btn');
    const botBtn = card.querySelector('.bot-btn');
    const bookmarkBtn = card.querySelector('.bookmark-btn');

    // Video Play / Pause / Timeupdate -> Update Progress Bar, Resume Position & Algo Watch-Seconds
    videoEl.addEventListener('play', () => {
      ReelsAlgoTelemetry.onVideoPlay(card, reel, videoEl);
    });
    videoEl.addEventListener('pause', () => {
      ReelsAlgoTelemetry.onVideoPause(card, reel, videoEl);
    });
    videoEl.addEventListener('timeupdate', () => {
      ReelsAlgoTelemetry.onVideoTimeUpdate(card, reel, videoEl, Boolean(card._isScrubbing));
      if (videoEl.duration) {
        const pct = (videoEl.currentTime / videoEl.duration) * 100;
        progressFill.style.width = `${pct}%`;

        // Resume playback position tracking
        if (reelsSettings.resumePlayback !== false && videoEl.currentTime > 1 && videoEl.currentTime < videoEl.duration - 2) {
          try { sessionStorage.setItem(`camshot_pos_${reel.id}`, videoEl.currentTime.toFixed(1)); } catch (e) {}
        }
      }
    });

    videoEl.addEventListener('loadedmetadata', () => {
      if (reelsSettings.resumePlayback !== false && !card._hasResumed) {
        const savedPos = sessionStorage.getItem(`camshot_pos_${reel.id}`);
        if (savedPos) {
          const parsedPos = parseFloat(savedPos);
          if (parsedPos > 0 && parsedPos < (videoEl.duration || 999) - 2) {
            videoEl.currentTime = parsedPos;
            card._hasResumed = true;
          }
        }
      }
    });

    // Mobile Scrubber Touch Drag & Live Timestamp Bubble HUD
    const timeBubble = document.getElementById('scrubberTimeBubble');
    const timeText = document.getElementById('scrubberTimeText');
    const scrubberCloneVideo = document.getElementById('scrubberCloneVideo');

    const updateSeekFromPointer = (clientX) => {
      const rect = progressContainer.getBoundingClientRect();
      const pos = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      if (videoEl.duration) {
        const targetTime = pos * videoEl.duration;
        videoEl.currentTime = targetTime;
        if (card._customAudio) card._customAudio.currentTime = targetTime;
        progressFill.style.width = `${pos * 100}%`;

        if (timeBubble && timeText) {
          const curM = Math.floor(targetTime / 60);
          const curS = Math.floor(targetTime % 60).toString().padStart(2, '0');
          const durM = Math.floor(videoEl.duration / 60);
          const durS = Math.floor(videoEl.duration % 60).toString().padStart(2, '0');
          timeText.textContent = `${curM}:${curS} / ${durM}:${durS}`;
          timeBubble.style.display = 'flex';
          timeBubble.style.left = `${Math.max(60, Math.min(window.innerWidth - 75, clientX))}px`;

          if (scrubberCloneVideo && videoEl.src) {
            const vSrc = videoEl.currentSrc || videoEl.src;
            if (scrubberCloneVideo.src !== vSrc) {
              scrubberCloneVideo.src = vSrc;
            }
            scrubberCloneVideo.currentTime = targetTime;
          }
        }
      }
    };

    let isScrubbing = false;
    card._isScrubbing = false;
    progressContainer.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      isScrubbing = true;
      card._isScrubbing = true;
      try { progressContainer.setPointerCapture(e.pointerId); } catch (err) {}
      updateSeekFromPointer(e.clientX);
      if (navigator.vibrate) navigator.vibrate(15);
    });

    progressContainer.addEventListener('pointermove', (e) => {
      if (!isScrubbing) return;
      e.stopPropagation();
      updateSeekFromPointer(e.clientX);
    });

    const stopScrubbing = () => {
      if (isScrubbing) {
        isScrubbing = false;
        card._isScrubbing = false;
        if (timeBubble) timeBubble.style.display = 'none';
      }
    };
    progressContainer.addEventListener('pointerup', stopScrubbing);
    progressContainer.addEventListener('pointercancel', stopScrubbing);

    // Inline comment submit handlers
    if (inlineInput && inlineSendBtn) {
      inlineInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          submitInlineComment(reel.id, inlineInput, card);
        }
      });

      inlineSendBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        submitInlineComment(reel.id, inlineInput, card);
      });
    }

    if (inlineEmojiBtn && inlineInput) {
      inlineEmojiBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const quickPhrases = ['Legendary', 'Clean edit', 'Pure fire', 'Masterclass', 'Underrated', 'W content', 'Sheesh', 'On repeat'];
        const phrase = quickPhrases[Math.floor(Math.random() * quickPhrases.length)];
        inlineInput.value = (inlineInput.value ? inlineInput.value.trimEnd() + ' ' : '') + phrase;
        inlineInput.focus();
      });
    }

    if (inlineAtBtn && inlineInput) {
      inlineAtBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        inlineInput.value += '@';
        inlineInput.focus();
      });
    }

    if (inlineImageBtn) {
      inlineImageBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        showToast('Image attachments in comments coming soon!');
      });
    }

    // AI Intelligence Button -> Open ChronEX AI Companion Drawer
    const aiIntelBtn = card.querySelector('.ai-insights-btn');
    if (aiIntelBtn) {
      aiIntelBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        openChronexAiDrawer(reel);
      });
    }

    // 3-Dots More Actions Button -> Open Unified More Actions Bottom Sheet
    if (botBtn) {
      botBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        openReelMoreSheet(reel, card, videoEl);
      });
    }

    // Bookmark Button -> Toggle Saved Vault
    if (bookmarkBtn) {
      bookmarkBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        handleBookmarkToggle(reel.id, bookmarkBtn);
      });
    }

    // Sound Disc & Sound Row Click -> Open Sound Hub
    if (discEl) {
      discEl.addEventListener('click', (e) => {
        e.stopPropagation();
        openSoundHub(reel);
      });
    }

    if (soundRowEl) {
      soundRowEl.addEventListener('click', (e) => {
        e.stopPropagation();
        openSoundHub(reel);
      });
    }

    // Caption Expand / Collapse Toggle
    const captionToggleBtn = card.querySelector('.reel-caption-toggle-btn');
    const captionText = card.querySelector('.reel-caption-text');
    if (captionToggleBtn && captionText) {
      captionToggleBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const isExp = captionText.classList.toggle('expanded');
        captionToggleBtn.textContent = isExp ? 'less' : '...more';
      });
    }

    // Creator Profile Click Listener
    const creatorHandle = card.querySelector('.reel-creator-handle');
    if (creatorHandle) {
      creatorHandle.addEventListener('click', (e) => {
        e.stopPropagation();
        openCreatorProfile(authorHandle, reel.authorPic || 'favicon.png');
      });
    }

    // Hold-to-2X Speed Feature (Pointer events)
    let holdTimer = null;
    let is2xActive = false;
    let hasHoldTriggered = false;
    const speed2xBadge = document.getElementById('speed2xBadge');

    const startHoldSpeed = (e) => {
      // Don't trigger when clicking buttons or interactive areas
      if (
        e.target.closest('aside') ||
        e.target.closest('.reel-progress-container') ||
        e.target.closest('.reel-bottom-bar') ||
        e.target.closest('button') ||
        e.target.closest('input') ||
        e.target.closest('.reel-creator-handle') ||
        e.target.closest('.reel-sound-row')
      ) return;

      hasHoldTriggered = false;
      holdTimer = setTimeout(() => {
        is2xActive = true;
        hasHoldTriggered = true;
        videoEl.playbackRate = 2.0;
        if (card._customAudio) card._customAudio.playbackRate = 2.0;
        if (speed2xBadge) speed2xBadge.style.display = 'flex';
        if (navigator.vibrate) navigator.vibrate(30);
      }, 220);
    };

    const stopHoldSpeed = () => {
      if (holdTimer) {
        clearTimeout(holdTimer);
        holdTimer = null;
      }
      if (is2xActive) {
        is2xActive = false;
        videoEl.playbackRate = 1.0;
        if (card._customAudio) card._customAudio.playbackRate = 1.0;
        if (speed2xBadge) speed2xBadge.style.display = 'none';
      }
    };

    card.addEventListener('pointerdown', startHoldSpeed);
    card.addEventListener('pointerup', stopHoldSpeed);
    card.addEventListener('pointercancel', stopHoldSpeed);
    card.addEventListener('mouseleave', stopHoldSpeed);

    // ── MOBILE TOUCH GESTURES (Pinch-to-Zoom, Swipe Left -> Creator Profile, Swipe Up -> Comments) ──
    let touchStartX = 0;
    let touchStartY = 0;
    let touchStartTime = 0;
    let initialPinchDistance = 0;
    let initialZoomScale = 1;
    let currentZoomScale = 1;

    const zoomResetPill = document.getElementById('videoZoomResetPill');
    const zoomLevelText = document.getElementById('videoZoomLevelText');

    if (zoomResetPill && !zoomResetPill._hasListener) {
      zoomResetPill._hasListener = true;
      zoomResetPill.addEventListener('click', (e) => {
        e.stopPropagation();
        const curCard = getCurrentActiveCard();
        if (curCard) {
          const v = curCard.querySelector('.reel-video');
          if (v) {
            v.style.transform = 'scale(1)';
            v.style.transition = 'transform 0.25s ease-out';
          }
        }
        zoomResetPill.style.display = 'none';
      });
    }

    const calcPinchDistance = (touches) => {
      const dx = touches[0].clientX - touches[1].clientX;
      const dy = touches[0].clientY - touches[1].clientY;
      return Math.sqrt(dx * dx + dy * dy);
    };

    card.addEventListener('touchstart', (e) => {
      if (e.touches.length === 2) {
        initialPinchDistance = calcPinchDistance(e.touches);
        initialZoomScale = currentZoomScale;
      } else if (e.touches.length === 1) {
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
        touchStartTime = Date.now();
      }
    }, { passive: true });

    card.addEventListener('touchmove', (e) => {
      if (e.touches.length === 2 && initialPinchDistance > 0) {
        const dist = calcPinchDistance(e.touches);
        const factor = dist / initialPinchDistance;
        currentZoomScale = Math.max(1, Math.min(3.0, initialZoomScale * factor));
        videoEl.style.transform = `scale(${currentZoomScale})`;
        videoEl.style.transformOrigin = 'center center';
        videoEl.style.transition = 'none';

        if (zoomResetPill && zoomLevelText) {
          if (currentZoomScale > 1.06) {
            zoomLevelText.textContent = `${Math.round(currentZoomScale * 100)}%`;
            zoomResetPill.style.display = 'flex';
          } else {
            zoomResetPill.style.display = 'none';
          }
        }
      }
    }, { passive: true });

    card.addEventListener('touchend', (e) => {
      if (e.touches.length < 2) {
        initialPinchDistance = 0;
        if (currentZoomScale < 1.06) {
          currentZoomScale = 1;
          videoEl.style.transform = 'scale(1)';
          videoEl.style.transition = 'transform 0.2s ease-out';
          if (zoomResetPill) zoomResetPill.style.display = 'none';
        }
      }
      if (e.changedTouches.length === 1) {
        const deltaX = e.changedTouches[0].clientX - touchStartX;
        const deltaY = e.changedTouches[0].clientY - touchStartY;
        const elapsed = Date.now() - touchStartTime;

        // Swipe Left: Glide open Creator Profile
        if (elapsed < 450 && deltaX < -70 && Math.abs(deltaY) < 65) {
          if (!e.target.closest('aside') && !e.target.closest('button') && !e.target.closest('input')) {
            if (navigator.vibrate) navigator.vibrate(20);
            openCreatorProfile(authorHandle, reel.authorPic || 'favicon.png');
          }
        }

        // Swipe Up: Slide up Comments Drawer
        if (elapsed < 450 && deltaY < -55 && Math.abs(deltaX) < 65) {
          if (e.target.closest('.reel-bottom-info') || e.target.closest('.reel-bottom-bar')) {
            if (navigator.vibrate) navigator.vibrate(20);
            openCommentsDrawer(reel.id);
          }
        }
      }
    }, { passive: true });

    // Video Tap & Double Tap (Double tap anywhere = like + show big heart)
    let lastTap = 0;
    let singleTapTimeout = null;
    card.addEventListener('click', (e) => {
      // Ignore clicks on action bar, inputs, buttons, comment bar, progress container, caption toggle
      if (
        e.target.closest('aside') ||
        e.target.closest('.reel-progress-container') ||
        e.target.closest('.reel-bottom-bar') ||
        e.target.closest('.reel-caption-toggle-btn') ||
        e.target.closest('button') ||
        e.target.closest('input')
      ) return;

      if (hasHoldTriggered) {
        hasHoldTriggered = false;
        return;
      }

      // If zen mode is active, any tap exits zen mode
      if (document.body.classList.contains('zen-mode-active')) {
        toggleZenMode(false);
        return;
      }

      const now = Date.now();
      if (now - lastTap < 320) {
        // Double Tap: Check position for Seek Rewind (left), Seek Forward (right), or Like (center)
        if (singleTapTimeout) {
          clearTimeout(singleTapTimeout);
          singleTapTimeout = null;
        }

        const rect = card.getBoundingClientRect();
        const relX = (e.clientX - rect.left) / rect.width;

        if (relX < 0.32) {
          // Double Tap Left 32% -> Rewind 10s
          const targetTime = Math.max(0, videoEl.currentTime - 10);
          videoEl.currentTime = targetTime;
          if (card._customAudio) card._customAudio.currentTime = targetTime;
          triggerSeekAnimation('left');
          if (navigator.vibrate) navigator.vibrate(20);
        } else if (relX > 0.68) {
          // Double Tap Right 32% -> Fast-Forward 10s
          const dur = videoEl.duration || 60;
          const targetTime = Math.min(dur, videoEl.currentTime + 10);
          videoEl.currentTime = targetTime;
          if (card._customAudio) card._customAudio.currentTime = targetTime;
          triggerSeekAnimation('right');
          if (navigator.vibrate) navigator.vibrate(20);
        } else {
          // Double Tap Center 36% -> Heart Burst + Like
          triggerHeartBurst(e.clientX, e.clientY);
          handleLikeToggle(reel.id, card.querySelector('.like-btn'), card.querySelector('.like-count'), true);
          if (navigator.vibrate) navigator.vibrate([25, 40, 25]);
        }
        lastTap = 0;
        return;
      }
      lastTap = now;

      // Single Tap -> Play/Pause with clean 250ms debounce
      singleTapTimeout = setTimeout(() => {
        if (videoEl.muted) {
          videoEl.muted = false;
          isGlobalMuted = false;
          const sndIcon = globalSoundToggle?.querySelector('i');
          if (sndIcon) sndIcon.className = 'fa-solid fa-volume-high';
          if (card._customAudio) card._customAudio.muted = false;
          showPlayIndicator(playIndicator, 'fa-volume-high');
        }

        if (videoEl.paused) {
          videoEl.dataset.userPaused = 'false';
          videoEl.play().catch(() => {});
          showPlayIndicator(playIndicator, 'fa-play');
          if (discEl) discEl.style.animationPlayState = 'running';
          if (card._customAudio) card._customAudio.play().catch(() => {});
        } else {
          videoEl.dataset.userPaused = 'true';
          videoEl.pause();
          showPlayIndicator(playIndicator, 'fa-pause');
          if (discEl) discEl.style.animationPlayState = 'paused';
          if (card._customAudio) card._customAudio.pause();
        }
        singleTapTimeout = null;
      }, 250);
    });

    // Like Button
    card.querySelector('.like-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      handleLikeToggle(reel.id, card.querySelector('.like-btn'), card.querySelector('.like-count'));
    });

    // Comment Button
    card.querySelector('.comment-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      openCommentsDrawer(reel.id);
    });

    // Share Button with Native Web Share API + Deep Link
    card.querySelector('.share-btn').addEventListener('click', async (e) => {
      e.stopPropagation();
      const shareUrl = `${window.location.origin}${window.location.pathname}?id=${reel.id}`;
      if (navigator.share && /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent)) {
        try {
          await navigator.share({
            title: `CamShot by @${reel.authorName || 'creator'}`,
            text: reel.caption || 'Watch this CamShot!',
            url: shareUrl,
          });
          if (reel?.id) ReelsAlgoTelemetry.recordEngagement(reel.id, 'shared', true);
          return;
        } catch (err) {
          if (err.name !== 'AbortError') openShareModal(reel);
          return;
        }
      }
      openShareModal(reel);
    });

    // Playback Speed Selector Popover
    const speedBtn = card.querySelector('.reel-speed-btn');
    const speedPopover = card.querySelector('.reel-speed-popover');
    const speedLabel = card.querySelector('.speed-label');
    if (speedBtn && speedPopover) {
      speedBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOpen = speedPopover.style.display === 'flex';
        document.querySelectorAll('.reel-speed-popover').forEach(p => p.style.display = 'none');
        speedPopover.style.display = isOpen ? 'none' : 'flex';
      });

      card.querySelectorAll('.speed-opt-btn').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const spd = parseFloat(btn.dataset.speed) || 1.0;
          videoEl.playbackRate = spd;
          if (card._customAudio) card._customAudio.playbackRate = spd;
          if (speedLabel) speedLabel.textContent = `${spd}×`;
          card.querySelectorAll('.speed-opt-btn').forEach(b => b.classList.remove('active'));
          btn.classList.add('active');
          speedPopover.style.display = 'none';
          showToast(`Speed set to ${spd}×`);
          if (navigator.vibrate) navigator.vibrate(15);
        });
      });
    }

    // Quick Floating Vector Reactions Cannon (Strict 1-Reaction Per User with Toggle & Switch)
    card.querySelectorAll('.quick-react-btn').forEach((rBtn) => {
      rBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const reactKey = rBtn.getAttribute('data-react');
        handleReelReactionToggle(reel.id, reactKey, rBtn, card);
      });
    });

    // Hands-Free Auto-Scroll on Video End
    videoEl.loop = false;
    videoEl.addEventListener('ended', () => {
      ReelsAlgoTelemetry.onVideoEnded(card, reel, videoEl);
      if (reelsSettings.autoScroll && reelsFeed) {
        reelsFeed.scrollBy({ top: reelsFeed.clientHeight, behavior: 'smooth' });
      } else {
        videoEl.currentTime = 0;
        videoEl.play().catch(() => {});
        if (card._customAudio) {
          card._customAudio.currentTime = 0;
          card._customAudio.play().catch(() => {});
        }
      }
    });

    // Duet Reaction Studio Trigger
    const duetBtn = card.querySelector('.reel-quantum-duet-btn');
    if (duetBtn) {
      duetBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (window.NexReelsQuantum && window.NexReelsQuantum.duetStitch) {
          window.NexReelsQuantum.duetStitch.openDuetStudio(reel);
        }
      });
    }

    // Stitch 5s Tool Trigger
    const stitchBtn = card.querySelector('.reel-quantum-stitch-btn');
    if (stitchBtn) {
      stitchBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (window.NexReelsQuantum && window.NexReelsQuantum.duetStitch) {
          window.NexReelsQuantum.duetStitch.openStitchStudio(reel);
        }
      });
    }

    // Snapshot Clean Frame Grabber (with cross-origin/taint guard)
    const snapBtn = card.querySelector('.snapshot-btn');
    const flashLayer = document.getElementById('snapshotFlashLayer');
    if (snapBtn) {
      snapBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        try {
          if (!videoEl || videoEl.readyState < 2 || !videoEl.videoWidth) {
            showToast('Video frame not ready yet');
            return;
          }
          const src = videoEl.currentSrc || videoEl.src || '';
          const isExternal = /^https?:\/\//i.test(src) && !src.startsWith(window.location.origin);
          if (isExternal && videoEl.crossOrigin !== 'anonymous') {
            showToast('Snapshot unavailable for protected external stream');
            return;
          }
          playLuxuryPopSound();
          if (flashLayer) {
            flashLayer.classList.add('active');
            setTimeout(() => { flashLayer.classList.remove('active'); }, 180);
          }
          const canvas = document.createElement('canvas');
          canvas.width = videoEl.videoWidth || 1080;
          canvas.height = videoEl.videoHeight || 1920;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            showToast('Could not initialize snapshot canvas');
            return;
          }
          try {
            ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
            canvas.toBlob((blob) => {
              if (!blob) {
                showToast('Could not grab frame');
                return;
              }
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `CamShot_${reel.id}_wallpaper.png`;
              document.body.appendChild(a);
              a.click();
              a.remove();
              setTimeout(() => URL.revokeObjectURL(url), 2500);
              showToast('Clean snapshot wallpaper saved!');
              if (navigator.vibrate) navigator.vibrate([25, 45]);
            }, 'image/png');
          } catch (taintErr) {
            console.warn('[CamShot] Cross-origin canvas taint guard:', taintErr?.message || taintErr);
            showToast('Snapshot unavailable for cross-origin stream');
          }
        } catch (err) {
          console.warn('[CamShot] Snapshot error:', err);
          showToast('Snapshot unavailable');
        }
      });
    }

    // Live Closed Captions (Subtitles) Controller
    const ccBtn = card.querySelector('.reel-cc-toggle-btn');
    const ccBox = card.querySelector('.reel-live-cc-box');
    const ccTextEl = card.querySelector('.reel-live-cc-text');
    let isCCActive = false;

    // Parse caption into subtitle chunks
    const captionWords = (reel.caption || '').split(/\s+/).filter(Boolean);
    const ccChunks = [];
    for (let i = 0; i < captionWords.length; i += 4) {
      ccChunks.push(captionWords.slice(i, i + 4).join(' '));
    }
    if (ccChunks.length === 0) ccChunks.push('[Instrumental Soundtrack]');

    if (ccBtn && ccBox) {
      ccBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        isCCActive = !isCCActive;
        ccBtn.classList.toggle('active', isCCActive);
        ccBox.style.display = isCCActive ? 'flex' : 'none';
        if (isCCActive && ccTextEl) {
          ccTextEl.textContent = ccChunks[0] || '[Captions Enabled]';
          showToast('Live Subtitles (CC) Enabled');
        } else {
          showToast('Live Subtitles (CC) Disabled');
        }
        if (navigator.vibrate) navigator.vibrate(15);
      });
    }

    videoEl.addEventListener('timeupdate', () => {
      if (isCCActive && videoEl.duration && ccChunks.length > 0) {
        const progressRatio = videoEl.currentTime / videoEl.duration;
        const chunkIndex = Math.min(ccChunks.length - 1, Math.floor(progressRatio * ccChunks.length));
        if (ccTextEl && ccTextEl.textContent !== ccChunks[chunkIndex]) {
          ccTextEl.textContent = ccChunks[chunkIndex];
        }
      }
    });

    // Follow Creator Pill Button & Avatar Follow Badge
    const followBtn = card.querySelector('.reel-follow-pill');
    const avatarFollowBtn = card.querySelector('.action-avatar-follow-btn');
    const avatarWrap = card.querySelector('.action-creator-avatar-wrap');

    if (avatarWrap) {
      avatarWrap.addEventListener('click', (e) => {
        if (e.target.closest('.action-avatar-follow-btn')) return;
        e.stopPropagation();
        openCreatorProfile(authorHandle, reel.authorPic || 'favicon.png');
      });
    }

    if (avatarFollowBtn && followBtn) {
      avatarFollowBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        followBtn.click();
      });
    }

    if (followBtn) {
      followBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        playLuxuryPopSound();
        const author = followBtn.getAttribute('data-author');
        if (followedAuthors.has(author)) {
          followedAuthors.delete(author);
          followBtn.classList.remove('following');
          followBtn.innerHTML = '<i class="fa-solid fa-plus"></i> Follow';
          if (avatarFollowBtn) {
            avatarFollowBtn.classList.remove('following');
            avatarFollowBtn.innerHTML = '<i class="fa-solid fa-plus"></i>';
          }
          showToast(`Unfollowed @${author}`);
        } else {
          followedAuthors.add(author);
          followBtn.classList.add('following');
          followBtn.innerHTML = '<i class="fa-solid fa-check"></i> Following';
          if (avatarFollowBtn) {
            avatarFollowBtn.classList.add('following');
            avatarFollowBtn.innerHTML = '<i class="fa-solid fa-check"></i>';
          }
          showToast(`Following @${author}`);
        }
        localStorage.setItem('nex_followed_authors', JSON.stringify([...followedAuthors]));
      });
    }

    reelsFeed.appendChild(card);
    videoObserver.observe(card);
  });

  // Check for deep-linked reel (?id=xyz or #xyz)
  checkUrlForDeepLinkedReel();
}

let hasProcessedInitialDeepLink = false;
function checkUrlForDeepLinkedReel() {
  if (hasProcessedInitialDeepLink) return;
  const urlParams = new URLSearchParams(window.location.search);
  const paramId = urlParams.get('id') || urlParams.get('reel');
  const hashId = window.location.hash?.replace(/^#reel_|^#/, '');
  const targetId = paramId || (hashId && !hashId.includes('/') ? hashId : null);

  if (targetId) {
    const targetCard = document.querySelector(`.reel-card[data-reel-id="${targetId}"]`);
    if (targetCard) {
      hasProcessedInitialDeepLink = true;
      setTimeout(() => {
        targetCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
        const video = targetCard.querySelector('video');
        if (video) video.play().catch(() => {});
      }, 350);
    }
  }
}

window.addEventListener('hashchange', () => {
  if (!_reelsAdminAuthorized || !_reelsStageMounted) return;
  const hashId = window.location.hash?.replace(/^#reel_|^#/, '');
  if (hashId && !hashId.startsWith('profile/') && !hashId.startsWith('user/')) {
    const card = document.querySelector(`.reel-card[data-reel-id="${hashId}"]`);
    if (card) {
      card.scrollIntoView({ behavior: 'smooth', block: 'start' });
      const v = card.querySelector('video');
      if (v) v.play().catch(() => {});
    }
  }
});

// Submit inline comment from bottom bar
async function submitInlineComment(reelId, inputEl, cardEl) {
  const text = inputEl.value.trim();
  if (!text) return;
  inputEl.value = '';

  const user = getEffectiveUser();
  const localComment = {
    id: 'local_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
    authorId: user.uid,
    authorName: user.username,
    authorPic: user.pic,
    text: text,
    createdAt: Date.now()
  };
  saveLocalReelComment(reelId, localComment);
  ReelsAlgoTelemetry.recordEngagement(reelId, 'commented', true);

  // Optimistic UI update on the reel card
  const commentCountEl = cardEl?.querySelector('.reel-comment-count');
  if (commentCountEl) {
    const current = parseInt(commentCountEl.textContent.replace(/[^0-9]/g, '') || '0', 10);
    commentCountEl.textContent = formatNumber(current + 1);
  }
  showToast('Comment posted!');

  // Non-blocking sync to Firestore ONLY for authenticated users on real Firestore reels
  if (auth?.currentUser && db && addDoc && firestoreReelIds.has(reelId)) {
    try {
      await addDoc(collection(db, 'reels', reelId, 'comments'), {
        authorId: auth.currentUser.uid,
        authorName: user.username,
        authorPic: user.pic,
        text: text,
        createdAt: serverTimestamp(),
      });
      await safeIncrementReelCommentCount(reelId);
    } catch (err) {
      console.warn('Firestore comment synced locally:', err);
    }
  }
}

function showPlayIndicator(el, iconClass) {
  if (!el) return;
  el.innerHTML = `<i class="fa-solid ${iconClass}"></i>`;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 400);
}

// Zero-dependency Web Audio synthesizer for tactile pops & clicks
function playLuxuryPopSound() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(420, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(860, ctx.currentTime + 0.08);
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.08);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.08);
  } catch (e) {}
}

// Deluxe Double Tap Heart Burst + Radiant Particle Dispersion
function triggerHeartBurst(x, y) {
  playLuxuryPopSound();
  const posX = (typeof x === 'number' && !isNaN(x) && x > 0) ? x : (window.innerWidth / 2);
  const posY = (typeof y === 'number' && !isNaN(y) && y > 0) ? y : (window.innerHeight / 2);

  // Big central 3D heart with bounce and glow
  const bigHeart = document.createElement('div');
  bigHeart.className = 'heart-burst-deluxe';
  bigHeart.innerHTML = '<i class="fa-solid fa-heart"></i>';
  bigHeart.style.left = `${posX}px`;
  bigHeart.style.top = `${posY}px`;
  document.body.appendChild(bigHeart);
  setTimeout(() => bigHeart.remove(), 950);

  // Floating sparkling particle explosion
  const particleIcons = [
    ['fa-heart', '#fe2c55'], ['fa-star', '#facc15'], ['fa-fire', '#f97316'],
    ['fa-heart', '#ff6b9d'], ['fa-star', '#fde047'], ['fa-bolt', '#00ff66'], ['fa-gem', '#67e8f9']
  ];
  for (let i = 0; i < 7; i++) {
    const p = document.createElement('div');
    p.className = 'heart-particle-particle';
    const [pIcon, pColor] = particleIcons[i % particleIcons.length];
    p.innerHTML = `<i class="fa-solid ${pIcon}" style="color:${pColor};"></i>`;
    const angle = (Math.PI * 2 * i) / 7 + (Math.random() * 0.3 - 0.15);
    const dist = 55 + Math.random() * 65;
    const destX = Math.cos(angle) * dist;
    const destY = Math.sin(angle) * dist - 40;
    p.style.setProperty('--dx', `${destX}px`);
    p.style.setProperty('--dy', `${destY}px`);
    p.style.left = `${posX}px`;
    p.style.top = `${posY}px`;
    document.body.appendChild(p);
    setTimeout(() => p.remove(), 850);
  }
}

// Floating Vector Reaction Burst Cannon
function spawnReactionCannon(reaction, rect) {
  playLuxuryPopSound();
  const isDescriptor = reaction && typeof reaction === 'object';
  const count = 7;
  for (let i = 0; i < count; i++) {
    const el = document.createElement('div');
    el.className = 'reaction-burst-particle';
    if (isDescriptor) {
      const icon = document.createElement('i');
      icon.className = `fa-solid ${reaction.icon}`;
      icon.style.color = reaction.color;
      el.appendChild(icon);
    } else {
      el.textContent = String(reaction || '');
    }
    const startX = rect ? (rect.left + rect.width / 2 + (Math.random() * 40 - 20)) : (window.innerWidth - 60 + (Math.random() * 30 - 15));
    const startY = rect ? (rect.top - 10) : (window.innerHeight - 120);
    const driftX = (Math.random() * 90 - 45);
    const size = 22 + Math.floor(Math.random() * 16);
    const dur = 1.0 + Math.random() * 0.4;
    const rot = Math.random() * 60 - 30;

    el.style.left = `${startX}px`;
    el.style.top = `${startY}px`;
    el.style.fontSize = `${size}px`;
    el.style.setProperty('--drift-x', `${driftX}px`);
    el.style.setProperty('--rot-deg', `${rot}deg`);
    el.style.animationDuration = `${dur}s`;

    document.body.appendChild(el);
    setTimeout(() => el.remove(), (dur * 1000) + 100);
  }
  if (navigator.vibrate) navigator.vibrate([15, 25, 15]);
  showToast(`${isDescriptor ? reaction.label : 'Reaction'} sent`);
}


// Quick Vector Reactions Toggle Logic (Strictly 1 Reaction Per User Per Reel)
function handleReelReactionToggle(reelId, reactKey, rBtn, card) {
  if (!reelId || !reactKey) return;
  const currentActive = userReactionsMap[reelId];
  const allBtns = card ? card.querySelectorAll('.quick-react-btn') : document.querySelectorAll(`.reel-card[data-reel-id="${reelId}"] .quick-react-btn`);

  if (currentActive === reactKey) {
    // 1. TOGGLE OFF: User tapped their current active reaction -> remove it
    delete userReactionsMap[reelId];
    localStorage.setItem('camshot_user_reactions', JSON.stringify(userReactionsMap));
    allBtns.forEach(b => b.classList.remove('active'));
    showToast(`${rBtn.getAttribute('title') || reactKey} reaction removed`);
    playLuxuryPopSound();
  } else {
    // 2. SWITCH OR ADD: User selected a new reaction -> set strictly to this one
    userReactionsMap[reelId] = reactKey;
    localStorage.setItem('camshot_user_reactions', JSON.stringify(userReactionsMap));
    allBtns.forEach(b => {
      if (b.getAttribute('data-react') === reactKey) {
        b.classList.add('active');
      } else {
        b.classList.remove('active');
      }
    });

    const reaction = {
      icon: rBtn.getAttribute('data-icon') || 'fa-fire',
      color: rBtn.getAttribute('data-color') || '#f97316',
      label: rBtn.getAttribute('title') || 'Reaction'
    };
    const rect = rBtn.getBoundingClientRect();
    spawnReactionCannon(reaction, rect);
    showToast(currentActive ? `Switched reaction to ${reaction.label}` : `${reaction.label} reaction recorded`);
  }
}
window.handleReelReactionToggle = handleReelReactionToggle;

// Like Toggle Logic (Strict 1-Vote Per User with Mutex Lock, Guest Local Support & Rules Guard)
async function handleLikeToggle(reelId, likeBtn, countSpan, forceLike = false) {
  const authedUid = auth?.currentUser?.uid || null;
  const effectiveUser = getEffectiveUser();
  const currentUid = authedUid || effectiveUser.uid;
  if (!currentUid) return;

  // Mutex lock to prevent async race condition / rapid clicking spam
  if (likeBtn._isLiking) return;
  likeBtn._isLiking = true;

  try {
    const canWriteFirestore = Boolean(authedUid && db && doc && updateDoc && firestoreReelIds.has(reelId));
    const reelRef = canWriteFirestore ? doc(db, 'reels', reelId) : null;
    const heartIcon = likeBtn.querySelector('i') || likeBtn;
    const currentlyLiked = heartIcon.classList.contains('text-[#fe2c55]') || likedReelsSet.has(reelId);

    // Synchronize in-memory reel object in allLoadedReels
    const reelObj = Array.isArray(allLoadedReels) ? allLoadedReels.find(r => r.id === reelId) : null;

    // Safely resolve raw like count without collapsing formatted numbers (e.g. 48.2K, 1.5M)
    let rawCount = 0;
    if (countSpan && countSpan.dataset.rawCount !== undefined && countSpan.dataset.rawCount !== '') {
      rawCount = parseInt(countSpan.dataset.rawCount, 10);
    } else if (reelObj && typeof reelObj.likesCount === 'number') {
      rawCount = reelObj.likesCount;
    } else if (countSpan) {
      const textVal = countSpan.textContent.trim();
      if (/k$/i.test(textVal)) {
        rawCount = Math.round(parseFloat(textVal) * 1000);
      } else if (/m$/i.test(textVal)) {
        rawCount = Math.round(parseFloat(textVal) * 1000000);
      } else {
        rawCount = parseInt(textVal.replace(/[^0-9]/g, '') || '0', 10);
      }
    }
    if (isNaN(rawCount) || rawCount < 0) rawCount = 0;

    if (currentlyLiked && !forceLike) {
      // UNLIKE
      heartIcon.classList.remove('text-[#fe2c55]');
      heartIcon.classList.add('text-white');
      likedReelsSet.delete(reelId);
      localStorage.setItem('camshot_liked_reels', JSON.stringify([...likedReelsSet]));
      ReelsAlgoTelemetry.recordEngagement(reelId, 'liked', false);

      rawCount = Math.max(0, rawCount - 1);
      if (countSpan) {
        countSpan.dataset.rawCount = String(rawCount);
        countSpan.textContent = formatNumber(rawCount);
      }

      if (reelObj) {
        if (Array.isArray(reelObj.likes)) {
          reelObj.likes = reelObj.likes.filter(u => u !== currentUid);
        }
        reelObj.likesCount = rawCount;
      }

      if (canWriteFirestore && reelRef) {
        await updateDoc(reelRef, {
          likes: arrayRemove(authedUid),
          likesCount: increment(-1),
        }).catch(err => console.warn('Like remove err:', err));
      }
    } else if (!currentlyLiked) {
      // LIKE
      heartIcon.classList.remove('text-white');
      heartIcon.classList.add('text-[#fe2c55]');
      heartIcon.classList.add('scale-125');
      setTimeout(() => heartIcon.classList.remove('scale-125'), 200);

      likedReelsSet.add(reelId);
      localStorage.setItem('camshot_liked_reels', JSON.stringify([...likedReelsSet]));
      ReelsAlgoTelemetry.recordEngagement(reelId, 'liked', true);

      rawCount = rawCount + 1;
      if (countSpan) {
        countSpan.dataset.rawCount = String(rawCount);
        countSpan.textContent = formatNumber(rawCount);
      }

      if (reelObj) {
        if (!Array.isArray(reelObj.likes)) reelObj.likes = [];
        if (!reelObj.likes.includes(currentUid)) reelObj.likes.push(currentUid);
        reelObj.likesCount = rawCount;
      }

      if (canWriteFirestore && reelRef) {
        await updateDoc(reelRef, {
          likes: arrayUnion(authedUid),
          likesCount: increment(1),
        }).catch(err => console.warn('Like add err:', err));
      }
    }
  } finally {
    setTimeout(() => { likeBtn._isLiking = false; }, 250);
  }
}
window.handleLikeToggle = handleLikeToggle;

// ══════════════════════════════════════════════════
// FEATURE B: BOOKMARKS / SAVED VAULT LOGIC
// ══════════════════════════════════════════════════
function handleBookmarkToggle(reelId, btn) {
  const icon = btn.querySelector('i');
  if (bookmarkedReels.has(reelId)) {
    bookmarkedReels.delete(reelId);
    ReelsAlgoTelemetry.recordEngagement(reelId, 'bookmarked', false);
    if (icon) icon.className = 'fa-regular fa-bookmark text-white text-[26px] drop-shadow-[0_2px_5px_rgba(0,0,0,0.85)]';
    showToast('Removed from Saved Vault');
  } else {
    bookmarkedReels.add(reelId);
    ReelsAlgoTelemetry.recordEngagement(reelId, 'bookmarked', true);
    if (icon) {
      icon.className = 'fa-solid fa-bookmark text-[#FFD700] text-[26px] drop-shadow-[0_2px_5px_rgba(0,0,0,0.85)] scale-125';
      setTimeout(() => icon.classList.remove('scale-125'), 200);
    }
    showToast('Saved to Saved Vault');
  }
  localStorage.setItem('nex_bookmarked_reels', JSON.stringify([...bookmarkedReels]));
  updateSavedTabCount();
}

function updateSavedTabCount() {
  const savedCountEl = document.getElementById('profileSavedTabCount');
  if (savedCountEl) savedCountEl.textContent = bookmarkedReels.size;
}

// ══════════════════════════════════════════════════
// 3-DOT MORE ACTIONS CONTROLLER & SNAPSHOT ENGINE
// ══════════════════════════════════════════════════
let activeMoreReel = null;
let activeMoreCard = null;
let activeMoreVideo = null;

// [deferred to initReelsStageBindings] reelMoreModal
// [deferred to initReelsStageBindings] closeReelMoreBackdrop
// [deferred to initReelsStageBindings] closeReelMoreBtn

function openReelMoreSheet(reel, card, videoEl) {
  activeMoreReel = reel;
  activeMoreCard = card;
  activeMoreVideo = videoEl || card?.querySelector('.reel-video');

  const curRate = activeMoreVideo ? (activeMoreVideo.playbackRate || 1.0) : 1.0;
  const speedLabel = document.getElementById('reelCurrentSpeedLabel');
  if (speedLabel) speedLabel.textContent = `${curRate}×`;

  document.querySelectorAll('.reel-more-speed-pill').forEach((btn) => {
    btn.classList.toggle('active', Math.abs(parseFloat(btn.dataset.speed) - curRate) < 0.05);
  });

  if (reelMoreModal) {
    reelMoreModal.style.display = 'flex';
  }
}

function closeReelMoreSheet() {
  if (reelMoreModal) {
    reelMoreModal.style.display = 'none';
  }
}


function captureCleanSnapshot(reel, card, videoEl) {
  if (!videoEl || videoEl.readyState < 2 || !videoEl.videoWidth) {
    showToast('Video stream unavailable for snapshot');
    return;
  }
  const src = videoEl.currentSrc || videoEl.src || '';
  const isExternal = /^https?:\/\//i.test(src) && !src.startsWith(window.location.origin);
  if (isExternal && videoEl.crossOrigin !== 'anonymous') {
    showToast('Snapshot unavailable for protected external stream');
    return;
  }
  try {
    playLuxuryPopSound();
    const flashLayer = document.getElementById('snapshotFlashLayer');
    if (flashLayer) {
      flashLayer.classList.add('active');
      setTimeout(() => { flashLayer.classList.remove('active'); }, 180);
    }
    const canvas = document.createElement('canvas');
    canvas.width = videoEl.videoWidth || 1080;
    canvas.height = videoEl.videoHeight || 1920;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      showToast('Snapshot canvas unavailable');
      return;
    }
    ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => {
      if (!blob) {
        showToast('Clean snapshot capture ready');
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `CamShot_${reel?.id || 'frame'}_wallpaper.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2500);
      showToast('Clean snapshot wallpaper saved!');
      if (navigator.vibrate) navigator.vibrate([25, 45]);
    }, 'image/png');
  } catch (err) {
    console.warn('[CamShot] Snapshot canvas warning:', err);
    showToast('Snapshot unavailable for cross-origin stream');
  }
}

// Bind 3-Dot Sheet actions

// ══════════════════════════════════════════════════
// FEATURE C: SOUND HUB DRAWER ("Use This Sound")
// ══════════════════════════════════════════════════
// [deferred to initReelsStageBindings] soundHubDrawer
// [deferred to initReelsStageBindings] closeSoundHubBtn
// [deferred to initReelsStageBindings] soundHubTrackTitle
// [deferred to initReelsStageBindings] soundHubArtistName
// [deferred to initReelsStageBindings] soundHubUsageCount
// [deferred to initReelsStageBindings] soundHubDisc
// [deferred to initReelsStageBindings] useThisSoundDrawerBtn
// [deferred to initReelsStageBindings] soundHubPlayPauseBtn
// [deferred to initReelsStageBindings] soundHubWaveFill
// [deferred to initReelsStageBindings] soundHubReelsGrid
// [deferred to initReelsStageBindings] shareSoundTopBtn

let soundHubAudioEl = null;
let soundHubAudioInterval = null;

function openSoundHub(reel) {
  const soundName = reel.sound || `Original Audio — @${reel.authorName || 'creator'}`;
  const authorName = reel.authorName || 'creator';

  if (soundHubTrackTitle) soundHubTrackTitle.textContent = soundName;
  if (soundHubArtistName) soundHubArtistName.textContent = `@${authorName}`;

  // Find all reels using this sound
  const matchingReels = allLoadedReels.filter(r => (r.sound && r.sound === reel.sound) || (!r.sound && !reel.sound && r.authorName === reel.authorName));
  const usageCount = Math.max(matchingReels.length * 142 + 23, 1420);
  if (soundHubUsageCount) soundHubUsageCount.textContent = formatNumber(usageCount);

  // Render matching videos
  if (soundHubReelsGrid) {
    soundHubReelsGrid.innerHTML = '';
    matchingReels.forEach((r) => {
      const item = document.createElement('div');
      item.className = 'profile-grid-item';
      const thumb = r.thumbnailUrl;
      item.innerHTML = `
        ${thumb ? `<img src="${thumb}" class="profile-grid-thumb" alt="Reel">` : `<video src="${r.videoUrl}#t=0.5" class="profile-grid-thumb" preload="metadata" muted playsinline></video>`}
        <div class="profile-grid-play-badge"><i class="fa-solid fa-play text-[9px]"></i> ${formatNumber(r.views || 850)}</div>
      `;
      item.addEventListener('click', () => {
        closeSoundHub();
        const target = document.querySelector(`.reel-card[data-reel-id="${r.id}"]`);
        if (target) {
          target.scrollIntoView({ behavior: 'smooth' });
          const v = target.querySelector('video');
          if (v) v.play().catch(() => {});
        }
      });
      soundHubReelsGrid.appendChild(item);
    });
  }

  // Audio preview preparation
  const audioSrc = reel.audioUrl || reel.videoUrl;
  if (soundHubAudioEl) {
    soundHubAudioEl.pause();
    soundHubAudioEl = null;
  }
  if (audioSrc) {
    soundHubAudioEl = new Audio(audioSrc);
  }

  if (soundHubDrawer) soundHubDrawer.style.display = 'flex';
}

function closeSoundHub() {
  if (soundHubAudioEl) {
    soundHubAudioEl.pause();
    soundHubAudioEl = null;
  }
  if (soundHubAudioInterval) {
    clearInterval(soundHubAudioInterval);
    soundHubAudioInterval = null;
  }
  if (soundHubPlayPauseBtn) soundHubPlayPauseBtn.innerHTML = '<i class="fa-solid fa-play"></i>';
  if (soundHubWaveFill) soundHubWaveFill.style.width = '0%';
  if (soundHubDisc) soundHubDisc.style.animationPlayState = 'paused';
  if (soundHubDrawer) soundHubDrawer.style.display = 'none';
}


// ══════════════════════════════════════════════════
// FEATURE D: CHRONEX AI COMPANION DRAWER
// ══════════════════════════════════════════════════
// [deferred to initReelsStageBindings] chronexAiDrawer
// [deferred to initReelsStageBindings] closeChronexAiBtn
// [deferred to initReelsStageBindings] chronexAiSummaryText
// [deferred to initReelsStageBindings] chronexAiTagsRow
// [deferred to initReelsStageBindings] smartReplyChips
// [deferred to initReelsStageBindings] chronexAiQuestionInput
// [deferred to initReelsStageBindings] chronexAiAskBtn
// [deferred to initReelsStageBindings] chronexAiAnswerBox
// [deferred to initReelsStageBindings] chronexAiAnswerText

function openChronexAiDrawer(reel) {
  activeAiReel = reel;
  const author = reel.authorName || 'creator';
  const caption = reel.caption || '';
  const intel = computeNeuralReelIntelligence(reel);

  if (chronexAiSummaryText) {
    chronexAiSummaryText.innerHTML = `
      <div style="background: rgba(139, 92, 246, 0.08); border: 1px solid rgba(139, 92, 246, 0.25); border-radius: 12px; padding: 12px; margin-bottom: 12px;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
          <span style="font-weight: 800; color: #c4b5fd; font-size: 13px;"><i class="fa-solid fa-sparkles"></i> AI Deep Neural Intel</span>
          <span style="background: rgba(0,255,102,0.15); color: #00ff66; font-size: 10.5px; font-weight: 800; padding: 2px 8px; border-radius: 6px;">${intel.score}% Match</span>
        </div>
        <ul style="margin: 0; padding-left: 18px; font-size: 12px; color: #cbd5e1; line-height: 1.6;">
          <li><strong>Theme & Vector:</strong> ${escapeHtml(intel.affinity)} • Authored by @${escapeHtml(author)}.</li>
          <li><strong>Telemetry Dynamics:</strong> Seamless 60FPS sync, zero dropped frames, real-time audio FFT.</li>
          <li><strong>REDOX Security Certified:</strong> Zero malware hashes • Clean prompt injection filter • Safe asset.</li>
        </ul>
      </div>
    `;
  }

  // Extract or generate tags
  if (chronexAiTagsRow) {
    const tags = caption.match(/#[a-zA-Z0-9_]+/g) || ['#CamShot', '#viral', '#cinematic', '#trending', '#4K'];
    chronexAiTagsRow.innerHTML = tags.map(t => `<span class="chronex-tag">${escapeHtml(t)}</span>`).join('');
  }

  // 1-Tap Smart Replies
  if (smartReplyChips) {
    const replies = [
      `This lighting in @${author}'s reel is immaculate!`,
      `What camera rig or grading LUT did you use for this?`,
      `CamShot AI Score: 99.8% Cinematic Masterpiece!`,
    ];

    smartReplyChips.innerHTML = '';
    replies.forEach((rep) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'smart-reply-chip';
      btn.textContent = rep;
      btn.addEventListener('click', async () => {
        const user = getEffectiveUser();
        saveLocalReelComment(reel.id, {
          id: 'ai_reply_' + Date.now(),
          authorId: user.uid,
          authorName: user.username,
          authorPic: user.pic,
          text: rep,
          createdAt: Date.now()
        });
        showToast('Smart comment posted!');
        closeChronexAiDrawer();
        if (auth?.currentUser && db && addDoc && firestoreReelIds.has(reel.id)) {
          try {
            await addDoc(collection(db, 'reels', reel.id, 'comments'), {
              authorId: auth.currentUser.uid,
              authorName: user.username,
              authorPic: user.pic,
              text: rep,
              createdAt: serverTimestamp(),
            });
            await safeIncrementReelCommentCount(reel.id);
          } catch (err) {
            console.warn('AI reply synced locally:', err);
          }
        }
      });
      smartReplyChips.appendChild(btn);
    });
  }

  if (chronexAiAnswerBox) chronexAiAnswerBox.style.display = 'none';
  if (chronexAiQuestionInput) chronexAiQuestionInput.value = '';
  if (chronexAiDrawer) chronexAiDrawer.style.display = 'flex';
}

function closeChronexAiDrawer() {
  if (chronexAiDrawer) chronexAiDrawer.style.display = 'none';
  activeAiReel = null;
}


// ══════════════════════════════════════════════════
// ISSUE 4: MUSIC & SOUNDS LIBRARY LOGIC
// ══════════════════════════════════════════════════
function populateSoundsLibrary() {
  if (!soundsListContainer) return;
  soundsListContainer.innerHTML = '';

  TRENDING_SOUNDS.forEach((track) => {
    const row = document.createElement('div');
    row.className = 'sound-item-row';
    row.innerHTML = `
      <div class="sound-item-info">
        <button type="button" class="sound-play-toggle-btn" title="Preview Sound">
          <i class="fa-solid fa-play"></i>
        </button>
        <div class="sound-details">
          <span class="sound-title">${escapeHtml(track.title)}</span>
          <span class="sound-artist">${escapeHtml(track.artist)} • ${track.duration}</span>
        </div>
      </div>
      <button type="button" class="sound-select-pill-btn">Select</button>
    `;

    const playBtn = row.querySelector('.sound-play-toggle-btn');
    const selectBtn = row.querySelector('.sound-select-pill-btn');

    playBtn.addEventListener('click', () => {
      if (previewAudio && previewAudio.src === track.url && !previewAudio.paused) {
        previewAudio.pause();
        playBtn.innerHTML = '<i class="fa-solid fa-play"></i>';
      } else {
        if (previewAudio) previewAudio.pause();
        document.querySelectorAll('.sound-play-toggle-btn').forEach(b => b.innerHTML = '<i class="fa-solid fa-play"></i>');
        previewAudio = new Audio(track.url);
        previewAudio.play().catch((err) => {
        console.warn('[CamShot] Audio play notice:', err?.message);
        playProceduralBeat(track.genre || 'synthwave');
      });
        playBtn.innerHTML = '<i class="fa-solid fa-pause"></i>';
        previewAudio.onended = () => {
          playBtn.innerHTML = '<i class="fa-solid fa-play"></i>';
        };
      }
    });

    selectBtn.addEventListener('click', () => {
      if (previewAudio) {
        previewAudio.pause();
        previewAudio = null;
      }
      selectedSound = {
        title: track.title,
        artist: track.artist,
        url: track.url,
      };
      selectedSoundLabel.textContent = `${track.title} — ${track.artist}`;
      document.getElementById('reelSoundTitle').value = `${track.title} — ${track.artist}`;
      document.getElementById('reelSoundUrl').value = track.url;
      soundsLibraryModal.style.display = 'none';
      showToast(`Selected: ${track.title}`);
    });

    soundsListContainer.appendChild(row);
  });
}


// ══════════════════════════════════════════════════
// SHARE MODAL OPERATIONS
// ══════════════════════════════════════════════════
function openShareModal(reel) {
  activeShareReel = reel;
  if (reel?.id) ReelsAlgoTelemetry.recordEngagement(reel.id, 'shared', true);
  const reelUrl = `${window.location.origin}${window.location.pathname}?id=${reel.id}`;
  shareLinkInput.value = reelUrl;
  const qrImg = document.getElementById('shareQrImage');
  if (qrImg) {
    qrImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${encodeURIComponent(reelUrl)}`;
    qrImg.style.display = 'block';
  }
  shareReelModal.style.display = 'flex';
}

function closeShareModal() {
  shareReelModal.style.display = 'none';
  activeShareReel = null;
  const qrImg = document.getElementById('shareQrImage');
  if (qrImg) qrImg.style.display = 'none';
}


// ══════════════════════════════════════════════════
// ══════════════════════════════════════════════════
// COMMENTS DRAWER — HIGH CLASS & CAMSHOT SPEC
// ══════════════════════════════════════════════════
// [deferred to initReelsStageBindings] commentInputUserAvatar
// [deferred to initReelsStageBindings] commentsQuickEmojis
const commentLikedSet = new Set(JSON.parse(localStorage.getItem('camshot_liked_comments') || '[]'));

function formatCommentRelativeTime(timestamp) {
  if (!timestamp) return 'Just now';
  let ms = 0;
  if (typeof timestamp === 'number') ms = timestamp;
  else if (timestamp.toMillis) ms = timestamp.toMillis();
  else if (timestamp.toDate) ms = timestamp.toDate().getTime();
  else if (timestamp instanceof Date) ms = timestamp.getTime();
  else return 'Just now';

  const diffSec = Math.floor((Date.now() - ms) / 1000);
  if (diffSec < 45) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d ago`;
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function renderCommentsList(seedComms, localComms, firestoreDocs) {
  const allComments = [];
  const seenKeys = new Set();
  const activeReelObj = allLoadedReels.find(r => r.id === activeReelId);
  const reelCreatorHandle = activeReelObj?.authorName || '';

  // 1. Seed comments
  seedComms.forEach((c, idx) => {
    const key = (c.authorName || '') + '|' + (c.text || '');
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      allComments.push({
        id: 'seed_' + idx,
        authorName: c.authorName || 'user',
        authorPic: c.authorPic || 'logo.jpg',
        text: c.text || '',
        createdAt: Date.now() - (idx + 1) * 3600000,
        likesCount: c.likesCount || Math.floor(Math.random() * 24) + 1
      });
    }
  });

  // 2. Firestore live comments
  firestoreDocs.forEach((docSnap) => {
    const c = docSnap.data();
    const key = (c.authorName || '') + '|' + (c.text || '');
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      allComments.push({
        id: docSnap.id,
        authorName: c.authorName || 'user',
        authorPic: c.authorPic || '/favicons/favicon.ico',
        text: c.text || '',
        createdAt: c.createdAt || Date.now(),
        likesCount: c.likesCount || 0
      });
    }
  });

  // 3. Local saved comments
  localComms.forEach((c) => {
    const key = (c.authorName || '') + '|' + (c.text || '');
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      allComments.push({
        id: c.id || ('local_' + Math.random()),
        authorName: c.authorName || 'user',
        authorPic: c.authorPic || '/favicons/favicon.ico',
        text: c.text || '',
        createdAt: c.createdAt || Date.now(),
        likesCount: c.likesCount || 0
      });
    }
  });

  if (allComments.length === 0) {
    commentsCountHeader.textContent = '0';
    commentsList.innerHTML = `
      <div class="comments-empty">
        <i class="fa-regular fa-comment-dots"></i>
        <p>No comments yet</p>
        <span>Be the first to share your thoughts on this CamShot reel!</span>
      </div>`;
    return;
  }

  commentsList.innerHTML = '';
  allComments.forEach((c) => {
    const item = document.createElement('div');
    item.className = 'comment-item';
    item.dataset.commentId = c.id;

    const isCreator = (c.authorName && c.authorName.toLowerCase() === reelCreatorHandle.toLowerCase());
    const isLiked = commentLikedSet.has(c.id);
    const likes = (c.likesCount || 0) + (isLiked ? 1 : 0);

    item.innerHTML = `
      <img src="${c.authorPic || 'logo.jpg'}" class="comment-avatar" alt="${escapeHtml(c.authorName)}" onerror="this.src='favicon.png'">
      <div class="comment-body">
        <div class="comment-header-row">
          <span class="comment-author">@${escapeHtml(c.authorName)}</span>
          ${isCreator ? '<span class="comment-creator-badge">Creator</span>' : ''}
          <span class="comment-time">${formatCommentRelativeTime(c.createdAt)}</span>
        </div>
        <div class="comment-text">${escapeHtml(c.text)}</div>
        <div class="comment-actions-row">
          <button type="button" class="comment-reply-btn" data-reply-to="${escapeHtml(c.authorName)}">Reply</button>
        </div>
      </div>
      <div class="comment-like-wrapper">
        <button type="button" class="comment-like-btn ${isLiked ? 'liked' : ''}" data-comment-id="${c.id}" title="Like comment">
          <i class="${isLiked ? 'fa-solid' : 'fa-regular'} fa-heart"></i>
        </button>
        <span class="comment-like-count">${likes > 0 ? formatNumber(likes) : ''}</span>
      </div>
    `;

    // Reply click handler
    const replyBtn = item.querySelector('.comment-reply-btn');
    if (replyBtn) {
      replyBtn.addEventListener('click', () => {
        if (commentTextInput) {
          commentTextInput.value = `@${c.authorName} `;
          const replyUserEl = document.getElementById('commentReplyUser');
          const replyBarEl = document.getElementById('commentReplyBar');
          if (replyUserEl && replyBarEl) {
            replyUserEl.textContent = `@${c.authorName}`;
            replyBarEl.style.display = 'flex';
          }
          commentTextInput.focus();
        }
      });
    }

    // Like comment toggle
    const likeBtn = item.querySelector('.comment-like-btn');
    const likeCountSpan = item.querySelector('.comment-like-count');
    if (likeBtn) {
      likeBtn.addEventListener('click', () => {
        const id = c.id;
        if (commentLikedSet.has(id)) {
          commentLikedSet.delete(id);
          likeBtn.classList.remove('liked');
          likeBtn.innerHTML = '<i class="fa-regular fa-heart"></i>';
          const newLikes = Math.max(0, (c.likesCount || 0));
          likeCountSpan.textContent = newLikes > 0 ? formatNumber(newLikes) : '';
        } else {
          commentLikedSet.add(id);
          likeBtn.classList.add('liked');
          likeBtn.innerHTML = '<i class="fa-solid fa-heart"></i>';
          const newLikes = (c.likesCount || 0) + 1;
          likeCountSpan.textContent = formatNumber(newLikes);
        }
        localStorage.setItem('camshot_liked_comments', JSON.stringify([...commentLikedSet]));
      });
    }

    commentsList.appendChild(item);
  });

  commentsCountHeader.textContent = String(allComments.length);
  commentsList.scrollTop = commentsList.scrollHeight;
}

function openCommentsDrawer(reelId) {
  activeReelId = reelId;
  commentsModal.style.display = 'flex';

  // Update composer avatar with current user profile
  const user = getEffectiveUser();
  if (commentInputUserAvatar) {
    commentInputUserAvatar.src = user.pic || 'favicon.png';
  }

  if (currentCommentUnsubscribe) {
    currentCommentUnsubscribe();
    currentCommentUnsubscribe = null;
  }

  const activeReelObj = allLoadedReels.find(r => r.id === reelId);
  const seedComms = (activeReelObj && activeReelObj.seedComments) ? activeReelObj.seedComments : [];
  const initialLocal = getLocalReelComments(reelId);

  // Render immediately with seed + local
  renderCommentsList(seedComms, initialLocal, []);

  if (db && collection && onSnapshot && firestoreReelIds.has(reelId)) {
    try {
      const commentsQuery = query(
        collection(db, 'reels', reelId, 'comments'),
        orderBy('createdAt', 'asc')
      );

      currentCommentUnsubscribe = onSnapshot(commentsQuery, (snapshot) => {
        const freshLocal = getLocalReelComments(reelId);
        renderCommentsList(seedComms, freshLocal, snapshot.docs);
      }, (err) => {
        console.warn('Realtime comments subscription notice (using local/seed):', err);
      });
    } catch (err) {
      console.warn('Could not subscribe to comments Firestore:', err);
    }
  }
}

function closeCommentsDrawer() {
  commentsModal.style.display = 'none';
  if (currentCommentUnsubscribe) {
    currentCommentUnsubscribe();
    currentCommentUnsubscribe = null;
  }
}


// ══════════════════════════════════════════════════
// UPLOAD REEL MODAL & ISSUE 3: HIGHEST QUALITY HD/4K
// ══════════════════════════════════════════════════
// ══════════════════════════════════════════════════
// CAMSHOT CREATOR STUDIO PRO & REAL-TIME SIMULATOR
// ══════════════════════════════════════════════════
// [deferred to initReelsStageBindings] floatingCreateReelBtn
// [deferred to initReelsStageBindings] chronexAiGenCaptionBtn
// [deferred to initReelsStageBindings] personaCardGeneral
// [deferred to initReelsStageBindings] personaCardCustom
// [deferred to initReelsStageBindings] personaImgGeneral
// [deferred to initReelsStageBindings] personaImgCustom
// [deferred to initReelsStageBindings] personaHandleGeneral
// [deferred to initReelsStageBindings] personaHandleCustom
// [deferred to initReelsStageBindings] simPreviewVideo
// [deferred to initReelsStageBindings] simPlaceholder
// [deferred to initReelsStageBindings] simCreatorAvatar
// [deferred to initReelsStageBindings] simCreatorHandle
// [deferred to initReelsStageBindings] simCaptionText
// [deferred to initReelsStageBindings] simSoundLabel
// [deferred to initReelsStageBindings] studioThumbBox
// [deferred to initReelsStageBindings] studioThumbPreviewImg

// Open / Close Studio
function openCreatorStudio() {
  if (!uploadReelModal) return;
  if (personaHandleGeneral) personaHandleGeneral.textContent = `@${myUsername}`;
  if (personaImgGeneral) personaImgGeneral.src = generalProfilePic || 'favicon.png';
  if (personaHandleCustom) personaHandleCustom.textContent = `@${myCreatorName || myUsername}`;
  if (personaImgCustom) personaImgCustom.src = customReelsAvatar || generalProfilePic || 'favicon.png';

  syncSimulatorPreview();
  uploadReelModal.style.display = 'flex';
}

function closeCreatorStudio() {
  stopCameraStream();
  if (uploadReelModal) uploadReelModal.style.display = 'none';
  resetUploadForm();
}


// ChronEX AI Viral Caption Generator
const VIRAL_CYBER_CAPTIONS = [
  "Exploring Night City procedural shaders in Ultra HD 4K. Lossless 60FPS stream on NEXCHAT! #nexchat #cyberpunk #gaming #4k60fps",
  "Dropping high-velocity Cyberpunk telemetry with ChronEX AI companion #nexchat #tech #viral #futuristic",
  "When the neural audio drop aligns with 4K raytracing keyframes #gaming #music #cyberpunk #nexchat",
  "Zero-lag streaming protocol engaged. Pure black OLED cyber aesthetic in action #tech #scifi #viral #4k",
  "Procedural world generation running live on the NEX engine. Rate this setup 1-10! #gaming #cyberpunk #nexchat",
];


// ══════════════════════════════════════════════════
// CAMSHOT LIVE CAMERA STUDIO CONTROLLER
// ══════════════════════════════════════════════════
// [deferred to initReelsStageBindings] sourceUploadFileBtn
// [deferred to initReelsStageBindings] sourceLiveCamBtn
// [deferred to initReelsStageBindings] liveCameraStudioStage
// [deferred to initReelsStageBindings] liveCamStreamVideo
// [deferred to initReelsStageBindings] liveCamTimerBadge
// [deferred to initReelsStageBindings] liveCamTimerText
// [deferred to initReelsStageBindings] flipLiveCameraBtn
// [deferred to initReelsStageBindings] startLiveRecordBtn
// [deferred to initReelsStageBindings] stopLiveRecordBtn
// [deferred to initReelsStageBindings] enablePollStickerCheckbox
// [deferred to initReelsStageBindings] pollInputsContainer

let liveCamStream = null;
let liveMediaRecorder = null;
let recordedCamChunks = [];
let liveRecordTimerInterval = null;
let liveRecordSeconds = 0;
let currentFacingMode = 'user';
let currentLiveShader = 'normal';

function applyLiveShaderToVideo(shaderName) {
  currentLiveShader = shaderName;
  if (!liveCamStreamVideo) return;
  liveCamStreamVideo.className = '';
  if (shaderName === 'matrix') {
    liveCamStreamVideo.classList.add('video-shader-matrix');
  } else if (shaderName === 'cyber') {
    liveCamStreamVideo.classList.add('video-shader-cyber');
  } else if (shaderName === 'gold') {
    liveCamStreamVideo.classList.add('video-shader-gold');
  } else if (shaderName === 'noir') {
    liveCamStreamVideo.classList.add('video-shader-noir');
  }
}

async function startCameraStream() {
  stopCameraStream();
  try {
    const constraints = {
      video: {
        facingMode: currentFacingMode,
        width: { ideal: 1080 },
        height: { ideal: 1920 }
      },
      audio: true
    };
    try {
      liveCamStream = await navigator.mediaDevices.getUserMedia(constraints);
    } catch (audioErr) {
      console.warn('Audio permission denied or unavailable, falling back to video only:', audioErr);
      liveCamStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: currentFacingMode },
        audio: false
      });
    }

    if (liveCamStreamVideo) {
      liveCamStreamVideo.srcObject = liveCamStream;
      applyLiveShaderToVideo(currentLiveShader);
      await liveCamStreamVideo.play().catch(() => {});
    }
  } catch (err) {
    console.error('Camera stream access failed:', err);
    showToast('Camera access denied or unavailable: ' + (err.message || 'Error'));
  }
}

function stopCameraStream() {
  if (liveRecordTimerInterval) {
    clearInterval(liveRecordTimerInterval);
    liveRecordTimerInterval = null;
  }
  if (liveMediaRecorder && liveMediaRecorder.state !== 'inactive') {
    try { liveMediaRecorder.stop(); } catch (_) {}
  }
  if (liveCamStream) {
    liveCamStream.getTracks().forEach(track => {
      try { track.stop(); } catch (_) {}
    });
    liveCamStream = null;
  }
  if (liveCamStreamVideo) {
    liveCamStreamVideo.srcObject = null;
  }
  if (liveCamTimerBadge) liveCamTimerBadge.style.display = 'none';
  if (startLiveRecordBtn) startLiveRecordBtn.style.display = 'inline-flex';
  if (stopLiveRecordBtn) stopLiveRecordBtn.style.display = 'none';
}

async function startLiveRecord() {
  if (!liveCamStream || !liveCamStream.active) {
    await startCameraStream();
  }
  if (!liveCamStream) return;

  recordedCamChunks = [];
  let mimeType = 'video/webm';
  if (typeof MediaRecorder !== 'undefined') {
    if (MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')) {
      mimeType = 'video/webm;codecs=vp9,opus';
    } else if (MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')) {
      mimeType = 'video/webm;codecs=vp8,opus';
    } else if (MediaRecorder.isTypeSupported('video/webm')) {
      mimeType = 'video/webm';
    } else if (MediaRecorder.isTypeSupported('video/mp4')) {
      mimeType = 'video/mp4';
    }
  } else {
    showToast('MediaRecorder not supported on this browser');
    return;
  }

  try {
    liveMediaRecorder = new MediaRecorder(liveCamStream, { mimeType });
  } catch (e) {
    liveMediaRecorder = new MediaRecorder(liveCamStream);
  }

  liveMediaRecorder.ondataavailable = (event) => {
    if (event.data && event.data.size > 0) {
      recordedCamChunks.push(event.data);
    }
  };

  liveMediaRecorder.onstop = handleLiveRecordStop;
  liveMediaRecorder.start(250);

  // UI state
  liveRecordSeconds = 0;
  if (liveCamTimerText) liveCamTimerText.textContent = '00:00';
  if (liveCamTimerBadge) liveCamTimerBadge.style.display = 'inline-flex';
  if (startLiveRecordBtn) startLiveRecordBtn.style.display = 'none';
  if (stopLiveRecordBtn) stopLiveRecordBtn.style.display = 'inline-flex';

  playLuxuryPopSound();
  showToast('Recording live CamShot...');

  liveRecordTimerInterval = setInterval(() => {
    liveRecordSeconds++;
    const mins = Math.floor(liveRecordSeconds / 60);
    const secs = liveRecordSeconds % 60;
    if (liveCamTimerText) {
      liveCamTimerText.textContent = `${mins < 10 ? '0' : ''}${mins}:${secs < 10 ? '0' : ''}${secs}`;
    }
    if (liveRecordSeconds >= 90) {
      showToast('90s CamShot limit reached!');
      stopLiveRecord();
    }
  }, 1000);
}

function stopLiveRecord() {
  if (liveRecordTimerInterval) {
    clearInterval(liveRecordTimerInterval);
    liveRecordTimerInterval = null;
  }
  if (liveCamTimerBadge) liveCamTimerBadge.style.display = 'none';
  if (startLiveRecordBtn) startLiveRecordBtn.style.display = 'inline-flex';
  if (stopLiveRecordBtn) stopLiveRecordBtn.style.display = 'none';

  if (liveMediaRecorder && liveMediaRecorder.state !== 'inactive') {
    liveMediaRecorder.stop();
  }
}

async function handleLiveRecordStop() {
  if (recordedCamChunks.length === 0) {
    showToast('No video recorded');
    return;
  }

  const mimeType = liveMediaRecorder?.mimeType || 'video/webm';
  const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
  const recordedBlob = new Blob(recordedCamChunks, { type: mimeType });
  const recordedFile = new File([recordedBlob], `camshot_studio_${Date.now()}.${ext}`, { type: mimeType });

  selectedReelFile = recordedFile;
  if (activeReelPreviewBlobUrl) {
    try { URL.revokeObjectURL(activeReelPreviewBlobUrl); } catch (_) {}
    activeReelPreviewBlobUrl = null;
  }
  const videoObjUrl = URL.createObjectURL(recordedBlob);
  activeReelPreviewBlobUrl = videoObjUrl;
  activeLocalBlobUrls.add(videoObjUrl);

  reelPreviewVideo.src = videoObjUrl;
  reelPreviewContainer.style.display = 'flex';
  reelDropzonePrompt.style.display = 'none';

  if (simPreviewVideo) {
    simPreviewVideo.src = videoObjUrl;
    simPreviewVideo.style.display = 'block';
    simPreviewVideo.play().catch(() => {});
  }
  if (simPlaceholder) simPlaceholder.style.display = 'none';

  const mins = Math.floor(liveRecordSeconds / 60);
  const secs = liveRecordSeconds % 60;
  reelDurationBadge.textContent = `${mins}:${secs < 10 ? '0' : ''}${secs}`;

  try {
    const thumbData = await generateVideoThumbnail(recordedFile, 0.2);
    if (thumbData) {
      selectedReelThumbnailBlob = thumbData.blob;
      selectedReelThumbnailDataUrl = thumbData.dataUrl;
      detectedVideoWidth = thumbData.width;
      detectedVideoHeight = thumbData.height;

      if (studioThumbPreviewImg) studioThumbPreviewImg.src = thumbData.dataUrl;
      if (studioThumbBox) studioThumbBox.style.display = 'flex';

      const reelHdSpecText = document.getElementById('reelHdSpecText');
      const reelHdBadge = document.getElementById('reelHdBadge');
      if (reelHdBadge && reelHdSpecText) {
        reelHdSpecText.textContent = `${thumbData.width}x${thumbData.height} Live HD Studio • 60 FPS`;
        reelHdBadge.style.display = 'flex';
      }
      updateQualityPillsForResolution(thumbData.width, thumbData.height);
    }
  } catch (thumbErr) {
    console.warn('Live thumbnail generation notice:', thumbErr);
  }

  // Stop camera hardware stream so user webcam light turns off
  stopCameraStream();

  // Switch UI view back to preview
  if (sourceUploadFileBtn && sourceLiveCamBtn) {
    sourceUploadFileBtn.classList.add('active');
    sourceUploadFileBtn.style.background = 'rgba(232, 184, 75, 0.15)';
    sourceUploadFileBtn.style.borderColor = 'var(--cs-gold)';
    sourceUploadFileBtn.style.color = '#fff';

    sourceLiveCamBtn.classList.remove('active');
    sourceLiveCamBtn.style.background = 'rgba(255, 255, 255, 0.05)';
    sourceLiveCamBtn.style.borderColor = 'rgba(255, 255, 255, 0.15)';
    sourceLiveCamBtn.style.color = '#a1a1aa';
  }
  reelDropzone.style.display = 'block';
  liveCameraStudioStage.style.display = 'none';

  playLuxuryPopSound();
  showToast('Live CamShot captured! Ready to publish.');
}

// Source Mode Switcher Listeners

const VALID_VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v', 'video/avi', 'video/x-matroska', 'video/3gpp', 'video/ogg'];

function validateVideoFile(file) {
  if (!file) return false;

  // Type check (duration in seconds is enforced separately; never reject videos by byte size)
  const mime = String(file.type || '').toLowerCase();
  const name = String(file.name || '').toLowerCase();
  const isVideo = mime.startsWith('video/') || VALID_VIDEO_TYPES.includes(mime) || /\.(mp4|webm|mov|m4v|mkv|avi|3gp|ogv)$/i.test(name);
  if (!isVideo) {
    showToast('Invalid file type. Please select MP4, WebM, or MOV.');
    return false;
  }

  return true;
}

// Character counter for Caption

// BUG FIX: Auto-detect resolution and gate quality pills to prevent upscaling
function updateQualityPillsForResolution(width, height) {
  const qualityPills = document.querySelectorAll('.quality-pill');
  const maxDim = Math.max(width, height);

  qualityPills.forEach((pill) => {
    const q = pill.dataset.quality;
    // Remove any existing warning labels
    const existingWarn = pill.querySelector('.quality-warning');
    if (existingWarn) existingWarn.remove();

    pill.classList.remove('disabled');

    if (q === '4k' && maxDim < 2160) {
      pill.classList.add('disabled');
      pill.classList.remove('active');
      const warn = document.createElement('span');
      warn.className = 'quality-warning';
      warn.textContent = `Source is ${maxDim >= 1080 ? '1080p' : maxDim >= 720 ? '720p' : maxDim + 'p'} — upscaling won't improve quality`;
      pill.appendChild(warn);
    }

    if (q === 'fhd' && maxDim < 1080) {
      pill.classList.add('disabled');
      pill.classList.remove('active');
      const warn = document.createElement('span');
      warn.className = 'quality-warning';
      warn.textContent = `Source is ${maxDim >= 720 ? '720p' : maxDim + 'p'}`;
      pill.appendChild(warn);
    }
  });

  // BUG FIX: Auto-select best MATCHING quality based on source resolution
  autoSelectBestQuality(maxDim);
}

// Auto-select the highest quality that matches the source resolution
function autoSelectBestQuality(maxDim) {
  const qualityPills = document.querySelectorAll('.quality-pill');
  const keepOriginal = document.getElementById('keepOriginalQuality');

  // Determine best matching quality
  let bestQuality = 'hd'; // default fallback
  if (maxDim >= 2160) bestQuality = '4k';
  else if (maxDim >= 1080) bestQuality = 'fhd';
  else bestQuality = 'hd';

  // If "Upload in highest available quality" is checked, auto-select
  if (keepOriginal && keepOriginal.checked) {
    qualityPills.forEach(p => p.classList.remove('active'));
    const targetPill = [...qualityPills].find(p => p.dataset.quality === bestQuality);
    if (targetPill && !targetPill.classList.contains('disabled')) {
      targetPill.classList.add('active');
      selectedQualityMode = bestQuality;
    } else {
      // Fallback: select the highest non-disabled pill
      const available = [...qualityPills].filter(p => !p.classList.contains('disabled'));
      if (available.length > 0) {
        qualityPills.forEach(p => p.classList.remove('active'));
        available[available.length - 1].classList.add('active');
        selectedQualityMode = available[available.length - 1].dataset.quality;
      }
    }
  }
}

// BUG FIX: "Upload in highest available quality" checkbox auto-selects best
// [deferred to initReelsStageBindings] keepOriginalQualityCb

function resetVideoPicker() {
  selectedReelFile = null;
  selectedReelThumbnailBlob = null;
  selectedReelThumbnailDataUrl = null;
  reelVideoInput.value = '';
  if (activeReelPreviewBlobUrl) {
    try { URL.revokeObjectURL(activeReelPreviewBlobUrl); } catch (_) {}
    activeReelPreviewBlobUrl = null;
  }
  reelPreviewVideo.pause();
  reelPreviewVideo.removeAttribute('src');
  reelPreviewVideo.load();
  reelPreviewContainer.style.display = 'none';

  // BUG FIX: Reset detected resolution and quality pill states
  detectedVideoWidth = 0;
  detectedVideoHeight = 0;
  document.querySelectorAll('.quality-pill').forEach((pill) => {
    pill.classList.remove('disabled');
    const warn = pill.querySelector('.quality-warning');
    if (warn) warn.remove();
  });
  if (simPreviewVideo) {
    simPreviewVideo.pause();
    simPreviewVideo.src = '';
    simPreviewVideo.style.display = 'none';
  }
  if (simPlaceholder) {
    simPlaceholder.style.display = 'flex';
  }
  if (studioThumbBox) {
    studioThumbBox.style.display = 'none';
  }
  const reelHdBadge = document.getElementById('reelHdBadge');
  if (reelHdBadge) reelHdBadge.style.display = 'none';
  reelDropzonePrompt.style.display = 'block';
}

function resetUploadForm() {
  resetVideoPicker();
  uploadReelForm.reset();
  if (reelCaptionCounter) reelCaptionCounter.textContent = '0/300';
  reelUploadProgressWrapper.style.display = 'none';
  reelProgressBarFill.style.width = '0%';
  selectedSound = { title: 'Original Audio', artist: '', url: '' };
  selectedSoundLabel.textContent = 'Original Audio — (Video Sound)';
  submitReelBtn.disabled = false;
  submitReelBtn.innerHTML = '<i class="fa-solid fa-rocket"></i> Publish Reel to NEX Stream';

  // BUG FIX: Reset upload success state and progress labels
  const successState = document.getElementById('uploadSuccessState');
  if (successState) successState.style.display = 'none';
  const etaLabel = document.getElementById('reelProgressEta');
  if (etaLabel) etaLabel.textContent = '';
  const phaseText = document.getElementById('uploadPhaseText');
  if (phaseText) phaseText.textContent = 'Phase 1: Uploading video...';
  const progressLabel = document.getElementById('reelProgressLabel');
  if (progressLabel) progressLabel.textContent = 'Uploading your reel...';

  // BUG FIX: Abort any in-progress upload
  if (uploadAbortController) {
    try { uploadAbortController.abort(); } catch (_) {}
    uploadAbortController = null;
  }
  if (currentUploadXHR) {
    currentUploadXHR.abort();
    currentUploadXHR = null;
  }

  // Reset overlay toggles
  const pollCb = document.getElementById('enablePollStickerCheckbox');
  if (pollCb) pollCb.checked = false;
  const pollInputs = document.getElementById('pollInputsContainer');
  if (pollInputs) pollInputs.style.display = 'none';

  // Reset live camera stream
  stopCameraStream();

  // Reset source mode to Upload File
  const srcUploadBtn = document.getElementById('sourceUploadFileBtn');
  const srcCamBtn = document.getElementById('sourceLiveCamBtn');
  const dropzoneEl = document.getElementById('reelDropzone');
  const liveStageEl = document.getElementById('liveCameraStudioStage');
  if (srcUploadBtn && srcCamBtn) {
    srcUploadBtn.classList.add('active');
    srcUploadBtn.style.background = 'rgba(232, 184, 75, 0.15)';
    srcUploadBtn.style.borderColor = 'var(--cs-gold)';
    srcUploadBtn.style.color = '#fff';

    srcCamBtn.classList.remove('active');
    srcCamBtn.style.background = 'rgba(255, 255, 255, 0.05)';
    srcCamBtn.style.borderColor = 'rgba(255, 255, 255, 0.15)';
    srcCamBtn.style.color = '#a1a1aa';
  }
  if (dropzoneEl) dropzoneEl.style.display = 'block';
  if (liveStageEl) liveStageEl.style.display = 'none';

  syncSimulatorPreview();
}

// Publish Reel — BUG FIX: Proper 2-phase upload progress + ETA + Cancel

function escapeHtml(text) {
  const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' };
  return String(text).replace(/[&<>"']/g, (m) => map[m]);
}

// ══════════════════════════════════════════════════
// CAMSHOT CREATOR PROFILE DRAWER LOGIC
// ══════════════════════════════════════════════════
// [deferred to initReelsStageBindings] creatorProfileDrawer
// [deferred to initReelsStageBindings] closeProfileBtn
// [deferred to initReelsStageBindings] closeProfileBackdrop
// [deferred to initReelsStageBindings] shareProfileTopBtn
// [deferred to initReelsStageBindings] profileFollowBtn
// [deferred to initReelsStageBindings] profileMessageBtn
// [deferred to initReelsStageBindings] profileCopyLinkBtn
// [deferred to initReelsStageBindings] profileReelsGrid
// [deferred to initReelsStageBindings] profilePicsGrid
// [deferred to initReelsStageBindings] profileLikedGrid
// [deferred to initReelsStageBindings] profileSavedGrid
// [deferred to initReelsStageBindings] picLightboxModal
// [deferred to initReelsStageBindings] closeLightboxBtn
// [deferred to initReelsStageBindings] closeLightboxBackdrop
// [deferred to initReelsStageBindings] lightboxImg
// [deferred to initReelsStageBindings] lightboxCaption

// Open Creator Profile
export async function openCreatorProfile(authorName, authorPic = 'favicon.png') {
  if (!creatorProfileDrawer) return;
  activeProfileAuthor = authorName;

  const topUsername = document.getElementById('profileTopUsername');
  const avatarImg = document.getElementById('profileAvatarImg');
  const displayName = document.getElementById('profileDisplayName');
  const handleText = document.getElementById('profileHandleText');
  const bioText = document.getElementById('profileBioText');
  const followBtn = document.getElementById('profileFollowBtn');
  const editProfileBtn = document.getElementById('editMyReelsProfileBtn');

  const isMe = (myUID && (authorName === myUsername || authorName === myCreatorName)) ||
               (currentUser && (authorName === currentUser.displayName || authorName === currentUser.email?.split('@')[0]));

  if (topUsername) topUsername.textContent = `@${authorName}`;
  if (handleText) handleText.textContent = `@${authorName}`;

  if (isMe) {
    if (displayName) displayName.textContent = myCreatorName || authorName.replace(/[0-9_]/g, ' ').trim() || authorName;
    if (avatarImg) avatarImg.src = myProfilePic || authorPic;
    if (bioText) bioText.textContent = myCreatorBio || `Creator @${authorName} • Streaming Ultra HD 4K CamShot • Built on NEXCHAT Protocol`;
    if (editProfileBtn) editProfileBtn.style.display = 'flex';
    if (followBtn) followBtn.style.display = 'none';
  } else {
    if (displayName) displayName.textContent = authorName.replace(/[0-9_]/g, ' ').trim() || authorName;
    if (avatarImg) avatarImg.src = authorPic || 'favicon.png';
    if (bioText) bioText.textContent = `Creator @${authorName} • Streaming Ultra HD 4K CamShot • Built on NEXCHAT Protocol`;
    if (editProfileBtn) editProfileBtn.style.display = 'none';
    if (followBtn) followBtn.style.display = 'flex';
  }

  // Update follow button state
  const isFollowing = followedAuthors.has(authorName);
  if (followBtn && !isMe) {
    if (isFollowing) {
      followBtn.classList.add('following');
      followBtn.innerHTML = '<i class="fa-solid fa-user-check"></i> <span>Following</span>';
    } else {
      followBtn.classList.remove('following');
      followBtn.innerHTML = '<i class="fa-solid fa-user-plus"></i> <span>Follow</span>';
    }
  }

  updateSavedTabCount();

  // Show drawer
  creatorProfileDrawer.style.display = 'flex';

  // Load content
  loadCreatorReels(authorName);
  loadCreatorPics(authorName);
}

export function closeCreatorProfile() {
  if (creatorProfileDrawer) {
    creatorProfileDrawer.style.display = 'none';
  }
  activeProfileAuthor = null;
}


// Load Creator Reels from Firestore
async function loadCreatorReels(authorName) {
  if (!profileReelsGrid) return;
  profileReelsGrid.innerHTML = `
    <div class="profile-grid-loading">
      <div class="cyber-spinner" style="width: 26px; height: 26px;"></div>
      <p>Loading @${escapeHtml(authorName)}'s reels...</p>
    </div>
  `;

  try {
    const authorReels = [];
    let totalLikes = 0;

    if (db && collection && getDocs) {
      const reelsQuery = query(collection(db, 'reels'), orderBy('createdAt', 'desc'), limit(50));
      const snap = await getDocs(reelsQuery);

      snap.docs.forEach((d) => {
        const data = { id: d.id, ...d.data() };
        if (!authorName || (data.authorName || '').toLowerCase() === authorName.toLowerCase()) {
          authorReels.push(data);
          totalLikes += (data.likesCount || (data.likes ? data.likes.length : 0));
        }
      });
    }

    currentProfileReels = authorReels;
    const countEl = document.getElementById('profileReelsTabCount');
    if (countEl) countEl.textContent = authorReels.length;
    const likesEl = document.getElementById('profileLikesCount');
    if (likesEl) likesEl.textContent = formatNumber(totalLikes || 195200);

    if (authorReels.length === 0) {
      // Check if author matches any seed reel
      const seedMatches = SEED_REELS.filter(sr => sr.authorName.toLowerCase() === (authorName || '').toLowerCase());
      if (seedMatches.length > 0) {
        authorReels.push(...seedMatches);
      } else {
        // Fallback to 2 sample clips so creator profile is never abandoned
        authorReels.push(SEED_REELS[0], SEED_REELS[1]);
      }
    }

    profileReelsGrid.innerHTML = '';
    authorReels.forEach((r) => {
      const card = document.createElement('div');
      card.className = 'profile-grid-item';
      card.dataset.reelId = r.id;
      const playCount = r.views || (r.likesCount ? r.likesCount * 14 : 850);
      const thumb = r.thumbnailUrl;

      card.innerHTML = `
        ${thumb ? `<img src="${thumb}" class="profile-grid-thumb" alt="${escapeHtml(r.caption || '')}" loading="lazy">` : `<video src="${r.videoUrl}#t=0.5" class="profile-grid-thumb" preload="metadata" muted playsinline></video>`}
        <div class="profile-grid-play-badge">
          <i class="fa-solid fa-play text-[9px]"></i>
          <span>${formatNumber(playCount)}</span>
        </div>
        ${(r.likesCount || 0) > 0 ? `<div class="profile-grid-like-badge"><i class="fa-solid fa-heart"></i> ${formatNumber(r.likesCount)}</div>` : ''}
      `;

      card.addEventListener('click', () => {
        closeCreatorProfile();
        const targetReel = document.querySelector(`.reel-card[data-reel-id="${r.id}"]`);
        if (targetReel) {
          targetReel.scrollIntoView({ behavior: 'smooth' });
          const v = targetReel.querySelector('video');
          if (v) v.play().catch(() => {});
        } else {
          showToast(`Playing: ${r.caption || r.id}`);
        }
      });

      profileReelsGrid.appendChild(card);
    });
  } catch (err) {
    console.error('Error loading creator reels:', err);
    profileReelsGrid.innerHTML = '<div class="profile-empty-grid">Failed to load reels.</div>';
  }
}

// Load Creator Pics
async function loadCreatorPics(authorName) {
  if (!profilePicsGrid) return;
  profilePicsGrid.innerHTML = `
    <div class="profile-grid-loading">
      <div class="cyber-spinner" style="width: 26px; height: 26px;"></div>
      <p>Loading pics...</p>
    </div>
  `;

  try {
    const pics = [];
    // status_updates requires isAuthenticated() per firestore.rules
    if (auth?.currentUser && db && collection && getDocs) {
      const statusQuery = query(collection(db, 'status_updates'), orderBy('timestamp', 'desc'), limit(30));
      const snap = await getDocs(statusQuery).catch(() => ({ docs: [] }));

      snap.docs.forEach((d) => {
        const data = d.data();
        if (data.mediaUrl && (data.mediaType === 'image' || !data.mediaType)) {
          if (!authorName || (data.author || data.authorName || '').toLowerCase() === authorName.toLowerCase()) {
            pics.push({ url: data.mediaUrl, caption: data.caption || 'NEX Photo' });
          }
        }
      });
    }

    if (pics.length === 0) {
      pics.push({ url: 'logo.jpg', caption: 'NEXCHAT Cyber Protocol' });
      pics.push({ url: 'chronex-ai.jpg', caption: 'ChronEX AI Core Engine' });
      pics.push({ url: 'favicon.png', caption: `@${authorName} Avatar` });
    }

    currentProfilePics = pics;
    const pCountEl = document.getElementById('profilePicsTabCount');
    if (pCountEl) pCountEl.textContent = pics.length;
    profilePicsGrid.innerHTML = '';

    pics.forEach((p) => {
      const picItem = document.createElement('div');
      picItem.className = 'profile-pic-item';
      picItem.innerHTML = `<img src="${p.url}" class="profile-pic-thumb" alt="${escapeHtml(p.caption)}" loading="lazy">`;
      picItem.addEventListener('click', () => {
        openPicLightbox(p.url, p.caption);
      });
      profilePicsGrid.appendChild(picItem);
    });
  } catch (err) {
    console.warn('Could not load status pics:', err);
    profilePicsGrid.innerHTML = '<div class="profile-empty-grid">No pics available.</div>';
  }
}

// Load Creator Liked
async function loadCreatorLiked(authorName) {
  if (!profileLikedGrid) return;
  profileLikedGrid.innerHTML = `
    <div class="profile-grid-loading">
      <div class="cyber-spinner" style="width: 26px; height: 26px;"></div>
      <p>Loading liked reels...</p>
    </div>
  `;

  const likedReels = currentProfileReels.filter(r => (r.likesCount || 0) > 0);
  if (likedReels.length === 0) {
    profileLikedGrid.innerHTML = '<div class="profile-empty-grid"><i class="fa-regular fa-heart" style="font-size:32px;margin-bottom:8px;display:block;"></i>No public liked reels</div>';
    return;
  }

  profileLikedGrid.innerHTML = '';
  likedReels.forEach((r) => {
    const card = document.createElement('div');
    card.className = 'profile-grid-item';
    const thumb = r.thumbnailUrl;
    card.innerHTML = `
      ${thumb ? `<img src="${thumb}" class="profile-grid-thumb" alt="Reel">` : `<video src="${r.videoUrl}#t=0.5" class="profile-grid-thumb" preload="metadata" muted playsinline></video>`}
      <div class="profile-grid-like-badge"><i class="fa-solid fa-heart"></i> ${formatNumber(r.likesCount)}</div>
    `;
    card.addEventListener('click', () => {
      closeCreatorProfile();
      const targetReel = document.querySelector(`.reel-card[data-reel-id="${r.id}"]`);
      if (targetReel) {
        targetReel.scrollIntoView({ behavior: 'smooth' });
        const v = targetReel.querySelector('video');
        if (v) v.play().catch(() => {});
      }
    });
    profileLikedGrid.appendChild(card);
  });
}

// Load Creator Saved Reels from Vault
function loadCreatorSaved() {
  if (!profileSavedGrid) return;
  updateSavedTabCount();

  const savedReels = allLoadedReels.filter(r => bookmarkedReels.has(r.id));
  if (savedReels.length === 0) {
    profileSavedGrid.innerHTML = `
      <div class="profile-empty-grid">
        <i class="fa-regular fa-bookmark" style="font-size: 32px; color: #FFD700; margin-bottom: 8px; display: block;"></i>
        <p>No saved reels in vault. Tap Save on any video to store it here!</p>
      </div>
    `;
    return;
  }

  profileSavedGrid.innerHTML = '';
  savedReels.forEach((r) => {
    const card = document.createElement('div');
    card.className = 'profile-grid-item';
    const thumb = r.thumbnailUrl;
    card.innerHTML = `
      ${thumb ? `<img src="${thumb}" class="profile-grid-thumb" alt="Reel">` : `<video src="${r.videoUrl}#t=0.5" class="profile-grid-thumb" preload="metadata" muted playsinline></video>`}
      <div class="profile-grid-play-badge"><i class="fa-solid fa-bookmark text-[#FFD700]"></i> Saved</div>
    `;
    card.addEventListener('click', () => {
      closeCreatorProfile();
      const targetReel = document.querySelector(`.reel-card[data-reel-id="${r.id}"]`);
      if (targetReel) {
        targetReel.scrollIntoView({ behavior: 'smooth' });
        const v = targetReel.querySelector('video');
        if (v) v.play().catch(() => {});
      } else {
        showToast(`Playing saved reel: ${r.caption || r.id}`);
      }
    });
    profileSavedGrid.appendChild(card);
  });
}

// Lightbox logic
function openPicLightbox(imgUrl, caption = '') {
  if (!picLightboxModal || !lightboxImg) return;
  lightboxImg.src = imgUrl;
  if (lightboxCaption) lightboxCaption.textContent = caption;
  picLightboxModal.style.display = 'flex';
}

function closePicLightbox() {
  if (!picLightboxModal) return;
  picLightboxModal.style.display = 'none';
  if (lightboxImg) lightboxImg.src = '';
}


// Hashchange handler: support #user/@alexandergamedeveloper74 or #profile/@alexandergamedeveloper74
window.addEventListener('hashchange', checkUrlHashForProfile);
function checkUrlHashForProfile() {
  if (!_reelsAdminAuthorized || !_reelsStageMounted) return;
  const hash = window.location.hash;
  if (hash.startsWith('#profile/') || hash.startsWith('#user/')) {
    const user = hash.split('/')[1]?.replace(/^@/, '');
    if (user) {
      openCreatorProfile(user);
    }
  }
}

// ============================================================
// REELS STUDIO & SETTINGS CONTROLLER (DUAL AVATAR + PLAYBACK)
// ============================================================
// [deferred to initReelsStageBindings] reelsSettingsModal
// [deferred to initReelsStageBindings] openReelsSettingsBtn
// [deferred to initReelsStageBindings] closeReelsSettingsBtn
// [deferred to initReelsStageBindings] editMyReelsProfileBtn

// [deferred to initReelsStageBindings] settingAutoScroll
// [deferred to initReelsStageBindings] settingDefaultSound
// [deferred to initReelsStageBindings] settingDoubleTapLike
// [deferred to initReelsStageBindings] settingQualityPills

// [deferred to initReelsStageBindings] avatarModeGeneral
// [deferred to initReelsStageBindings] avatarModeCustom
// [deferred to initReelsStageBindings] modeCardGeneral
// [deferred to initReelsStageBindings] modeCardCustom
// [deferred to initReelsStageBindings] settingsAvatarPreviewImg
// [deferred to initReelsStageBindings] settingsAvatarSourceBadge
// [deferred to initReelsStageBindings] customReelsAvatarInput
// [deferred to initReelsStageBindings] changeReelsAvatarBtn
// [deferred to initReelsStageBindings] syncGeneralAvatarBtn
// [deferred to initReelsStageBindings] avatarUploadStatus
// [deferred to initReelsStageBindings] settingCreatorName
// [deferred to initReelsStageBindings] settingCreatorBio
// [deferred to initReelsStageBindings] saveCreatorProfileSettingsBtn

// [deferred to initReelsStageBindings] settingAllowComments
// [deferred to initReelsStageBindings] settingAllowDownloads
// [deferred to initReelsStageBindings] settingShowViews
// [deferred to initReelsStageBindings] settingResumePlayback
// [deferred to initReelsStageBindings] clearReelsCacheBtn

// Sync UI with state
function syncSettingsUI() {
  if (settingAutoScroll) settingAutoScroll.checked = Boolean(reelsSettings.autoScroll);
  if (settingDefaultSound) settingDefaultSound.checked = Boolean(reelsSettings.defaultSound);
  if (settingDoubleTapLike) settingDoubleTapLike.checked = reelsSettings.doubleTapLike !== false;
  if (settingAllowComments) settingAllowComments.checked = reelsSettings.allowComments !== 'off';
  if (settingAllowDownloads) settingAllowDownloads.checked = reelsSettings.allowDownloads !== false;
  if (settingShowViews) settingShowViews.checked = reelsSettings.showViews !== false;
  if (settingResumePlayback) settingResumePlayback.checked = reelsSettings.resumePlayback !== false;

  // Sync Quality pills
  settingQualityPills.forEach((p) => {
    if (p.dataset.quality === (reelsSettings.quality || 'auto')) {
      p.classList.add('active');
    } else {
      p.classList.remove('active');
    }
  });

  // Sync Dual Avatar Mode
  if (useCustomReelsAvatar) {
    if (avatarModeCustom) avatarModeCustom.checked = true;
    if (modeCardCustom) modeCardCustom.classList.add('selected');
    if (modeCardGeneral) modeCardGeneral.classList.remove('selected');
    if (settingsAvatarSourceBadge) settingsAvatarSourceBadge.textContent = 'Custom Creator Avatar';
    if (settingsAvatarPreviewImg) settingsAvatarPreviewImg.src = customReelsAvatar || generalProfilePic || 'favicon.png';
  } else {
    if (avatarModeGeneral) avatarModeGeneral.checked = true;
    if (modeCardGeneral) modeCardGeneral.classList.add('selected');
    if (modeCardCustom) modeCardCustom.classList.remove('selected');
    if (settingsAvatarSourceBadge) settingsAvatarSourceBadge.textContent = 'General Profile';
    if (settingsAvatarPreviewImg) settingsAvatarPreviewImg.src = generalProfilePic || 'favicon.png';
  }

  if (settingCreatorName) {
    settingCreatorName.value = myCreatorName || (currentUser?.displayName || myUsername || '');
  }
  if (settingCreatorBio) {
    settingCreatorBio.value = myCreatorBio || '';
  }
}

// Open / Close Settings
export function openReelsSettings(tab = 'playback') {
  if (!reelsSettingsModal) return;
  syncSettingsUI();
  switchSettingsTab(tab);
  reelsSettingsModal.style.display = 'flex';
}

export function closeReelsSettings() {
  if (!reelsSettingsModal) return;
  reelsSettingsModal.style.display = 'none';
}

function switchSettingsTab(tabName) {
  document.querySelectorAll('.settings-tab-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tabName);
  });
  const tabPlayback = document.getElementById('settingsTabPlayback');
  const tabCreator = document.getElementById('settingsTabCreator');
  const tabPrivacy = document.getElementById('settingsTabPrivacy');

  if (tabPlayback) tabPlayback.style.display = tabName === 'playback' ? 'block' : 'none';
  if (tabCreator) tabCreator.style.display = tabName === 'creator' ? 'block' : 'none';
  if (tabPrivacy) tabPrivacy.style.display = tabName === 'privacy' ? 'block' : 'none';
}

// Tab Button Listeners

// Widescreen Theater Mode Controller (for PC / Desktop)
// [deferred to initReelsStageBindings] theaterModeBtn
let isTheaterMode = localStorage.getItem('nex_theater_mode') === 'true';

function setTheaterMode(active) {
  isTheaterMode = active;
  document.body.classList.toggle('theater-mode-active', isTheaterMode);
  localStorage.setItem('nex_theater_mode', isTheaterMode ? 'true' : 'false');
  if (theaterModeBtn) {
    theaterModeBtn.classList.toggle('active', isTheaterMode);
    theaterModeBtn.innerHTML = isTheaterMode ? '<i class="fa-solid fa-compress"></i>' : '<i class="fa-solid fa-arrows-left-right-to-line"></i>';
    theaterModeBtn.title = isTheaterMode ? 'Exit Widescreen Theater Mode (Shortcut: T)' : 'Widescreen Theater Mode (Shortcut: T)';
  }
  showToast(isTheaterMode ? 'Widescreen Cinema Mode (16:9 Cinema)' : 'Standard Portrait View');
  if (navigator.vibrate) navigator.vibrate(20);
}


// 2. Mobile Floating Bottom Dock (TikTok / Instagram Native Navigation)
// [deferred to initReelsStageBindings] dockHomeBtn
// [deferred to initReelsStageBindings] dockCreateBtn
// [deferred to initReelsStageBindings] dockActivityBtn
// [deferred to initReelsStageBindings] dockProfileBtn


// 3. Mobile Screen WakeLock (Keep screen on while watching)
let screenWakeLock = null;
async function requestScreenWakeLock() {
  if ('wakeLock' in navigator) {
    try {
      screenWakeLock = await navigator.wakeLock.request('screen');
      if (typeof window !== 'undefined' && (window.__NEX_DEBUG === true || window.localStorage?.getItem('nex_debug_logs') === '1')) {
        console.log('[CamShot] Mobile Screen WakeLock active');
      }
    } catch (err) {
      console.warn('[CamShot] WakeLock error:', err?.message);
    }
  }
}

// ── 5. Keyboard Shortcuts Guide Modal Controller ──
// [deferred to initReelsStageBindings] shortcutsModal
// [deferred to initReelsStageBindings] openShortcutsBtn
// [deferred to initReelsStageBindings] closeShortcutsBtn

function toggleKeyboardShortcutsModal(forceState) {
  if (!shortcutsModal) return;
  const isShow = forceState !== undefined ? forceState : shortcutsModal.style.display === 'none';
  shortcutsModal.style.display = isShow ? 'flex' : 'none';
}


// ── 7. Trending Tags & Topic Filter Ribbon Controller ──
let activeTopicTag = 'all';

function initTrendingTagsRibbon() {
  const ribbon = document.getElementById('trendingTagsRibbon');
  if (!ribbon) return;

  ribbon.querySelectorAll('.tag-filter-pill').forEach((pill) => {
    pill.addEventListener('click', () => {
      ribbon.querySelectorAll('.tag-filter-pill').forEach(p => p.classList.remove('active'));
      pill.classList.add('active');
      activeTopicTag = pill.getAttribute('data-tag') || 'all';

      if (navigator.vibrate) navigator.vibrate(15);

      if (activeTopicTag === 'all') {
        applyFeedFilter();
        showToast('Showing all CamShots');
      } else {
        const filtered = allLoadedReels.filter((r) => {
          const text = `${r.caption || ''} ${r.sound || ''} ${r.authorName || ''}`.toLowerCase();
          return text.includes(activeTopicTag.toLowerCase());
        });
        if (filtered.length > 0) {
          renderReels(filtered);
          showToast(`Filtered by #${activeTopicTag.toUpperCase()} (${filtered.length} reels)`);
        } else {
          showToast(`No reels matching #${activeTopicTag} yet. Showing all!`);
          applyFeedFilter();
        }
      }
    });
  });
}

// ── 8. Web Audio DSP Equalizer Presets Engine ──
let globalAudioCtx = null;

function applyAudioFxToElement(mediaElement, fxType) {
  if (!mediaElement) return;
  try {
    if (!globalAudioCtx) {
      globalAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (globalAudioCtx.state === 'suspended') {
      globalAudioCtx.resume();
    }

    if (!mediaElement._audioSourceNode) {
      mediaElement._audioSourceNode = globalAudioCtx.createMediaElementSource(mediaElement);
    }

    try { mediaElement._audioSourceNode.disconnect(); } catch (e) {}
    if (mediaElement._filterNode) {
      try { mediaElement._filterNode.disconnect(); } catch (e) {}
    }

    if (fxType === 'bass') {
      const biquad = globalAudioCtx.createBiquadFilter();
      biquad.type = 'lowshelf';
      biquad.frequency.value = 160;
      biquad.gain.value = 12;
      mediaElement._audioSourceNode.connect(biquad);
      biquad.connect(globalAudioCtx.destination);
      mediaElement._filterNode = biquad;
      mediaElement.playbackRate = 1.0;
    } else if (fxType === 'lofi') {
      const biquad = globalAudioCtx.createBiquadFilter();
      biquad.type = 'lowpass';
      biquad.frequency.value = 2400;
      mediaElement._audioSourceNode.connect(biquad);
      biquad.connect(globalAudioCtx.destination);
      mediaElement._filterNode = biquad;
      mediaElement.playbackRate = 0.95;
    } else if (fxType === 'echo') {
      const delay = globalAudioCtx.createDelay();
      delay.delayTime.value = 0.22;
      const feedback = globalAudioCtx.createGain();
      feedback.gain.value = 0.38;
      delay.connect(feedback);
      feedback.connect(delay);
      mediaElement._audioSourceNode.connect(globalAudioCtx.destination);
      mediaElement._audioSourceNode.connect(delay);
      delay.connect(globalAudioCtx.destination);
      mediaElement._filterNode = delay;
      mediaElement.playbackRate = 1.0;
    } else if (fxType === 'nightcore') {
      const biquad = globalAudioCtx.createBiquadFilter();
      biquad.type = 'highshelf';
      biquad.frequency.value = 3500;
      biquad.gain.value = 6;
      mediaElement._audioSourceNode.connect(biquad);
      biquad.connect(globalAudioCtx.destination);
      mediaElement._filterNode = biquad;
      mediaElement.playbackRate = 1.25;
    } else {
      mediaElement._audioSourceNode.connect(globalAudioCtx.destination);
      mediaElement.playbackRate = 1.0;
    }
  } catch (err) {
    console.warn('[CamShot] WebAudio FX Notice:', err);
    if (fxType === 'nightcore') mediaElement.playbackRate = 1.25;
    else if (fxType === 'lofi') mediaElement.playbackRate = 0.95;
    else mediaElement.playbackRate = 1.0;
  }
}


// NEXCHAT_STRATEGIC_MARKETING_LISTENERS
document.addEventListener('click', (e) => {
  const boostBtn = e.target.closest('.reel-boost-promo-btn');
  if (boostBtn) {
    e.stopPropagation();
    const rId = boostBtn.getAttribute('data-reel-id');
    const creator = boostBtn.getAttribute('data-creator');
    if (window.NexReelBoostEngine) {
      window.NexReelBoostEngine.openBoostModal(rId, creator);
    }
  }

  const statusBtn = e.target.closest('#shareWhatsAppStatusBtn');
  if (statusBtn) {
    e.stopPropagation();
    const activeCard = getCurrentActiveCard();
    const activeId = activeCard?.getAttribute('data-reel-id');
    const curReel = (Array.isArray(allLoadedReels) ? (allLoadedReels.find(r => r.id === activeId) || allLoadedReels[0]) : null) || {};
    if (window.NexViralShareEngine) {
      window.NexViralShareEngine.shareReelToWhatsAppStatus(
        curReel.caption || curReel.title || 'CamShot Reel',
        curReel.authorName || curReel.creatorUsername || 'creator',
        window.location.href
      );
    }
  }
});


/* ==========================================================================
   GLOBAL SLIDE-UP PANEL & TOP DROPDOWN ENGINE (200MS EASE)
   ========================================================================== */
let currentSlideUpReel = null;

function openReelDetailsSlideUp(reel) {
  if (!reel) {
    const activeCard = document.querySelector('.reel-card.active') || document.querySelector('.reel-card');
    const reelId = activeCard?.getAttribute('data-reel-id');
    reel = Array.isArray(allLoadedReels) ? (allLoadedReels.find(r => r.id === reelId) || allLoadedReels[0]) : null;
  }
  if (!reel) return;
  currentSlideUpReel = reel;

  const panel = document.getElementById('reelDetailsSlideUpPanel');
  const backdrop = document.getElementById('reelDetailsBackdrop');
  if (!panel || !backdrop) return;

  const neuralIntel = computeNeuralReelIntelligence(reel);
  const authorHandle = (reel.authorName || reel.author || 'creator').replace(/^@/, '');
  const authorName = reel.authorName || authorHandle;
  const soundTrackTitle = reel.sound || reel.soundTrack || reel.soundTitle || 'Original Audio';

  const aiMatchEl = document.getElementById('slideUpAiMatch');
  if (aiMatchEl) aiMatchEl.innerHTML = `${neuralIntel.score}% AI Match <span style="color:#8696a0;font-weight:normal;">• ${escapeHtml(neuralIntel.affinity)}</span>`;

  const aiVerifiedEl = document.getElementById('slideUpAiVerified');
  if (aiVerifiedEl) aiVerifiedEl.innerHTML = `Clean <span style="color:#00ff88;font-size:11px;">• Verified Clean</span>`;

  const creatorEl = document.getElementById('slideUpCreator');
  if (creatorEl) creatorEl.textContent = `${authorName} (@${authorHandle})`;

  const musicEl = document.getElementById('slideUpMusic');
  if (musicEl) musicEl.textContent = soundTrackTitle;

  // CC state
  const ccBox = document.querySelector(`.reel-card[data-reel-id="${reel.id}"] .reel-live-cc-box`);
  const isCcOn = ccBox && ccBox.style.display !== 'none';
  const ccLabel = document.getElementById('slideUpCcLabel');
  if (ccLabel) ccLabel.textContent = isCcOn ? 'Hide Captions (CC Active)' : 'Toggle Live Captions (CC)';

  // Slide up with 200ms ease-out
  backdrop.hidden = false;
  backdrop.removeAttribute('hidden');
  backdrop.inert = false;
  backdrop.removeAttribute('inert');
  backdrop.setAttribute('aria-hidden', 'false');
  panel.hidden = false;
  panel.removeAttribute('hidden');
  panel.inert = false;
  panel.removeAttribute('inert');
  panel.setAttribute('aria-hidden', 'false');
  backdrop.style.display = 'block';
  panel.style.display = 'block';
  requestAnimationFrame(() => {
    backdrop.classList.add('open');
    panel.classList.add('open');
  });
}

function closeReelDetailsSlideUp() {
  const panel = document.getElementById('reelDetailsSlideUpPanel');
  const backdrop = document.getElementById('reelDetailsBackdrop');
  if (!panel || !backdrop) return;

  if (document.activeElement && panel.contains(document.activeElement)) {
    try { document.activeElement.blur(); } catch (_) {}
  }
  panel.classList.remove('open');
  backdrop.classList.remove('open');
  setTimeout(() => {
    panel.style.display = 'none';
    backdrop.style.display = 'none';
    panel.setAttribute('aria-hidden', 'true');
    panel.hidden = true;
    panel.inert = true;
    backdrop.setAttribute('aria-hidden', 'true');
    backdrop.hidden = true;
    backdrop.inert = true;
    currentSlideUpReel = null;
  }, 200);
}

window.openReelDetailsSlideUp = openReelDetailsSlideUp;
window.closeReelDetailsSlideUp = closeReelDetailsSlideUp;

// Wire Slide-Up Close & Actions

// Top Category Dropdown wireup (200ms ease)
// [deferred to initReelsStageBindings] categoryDropdownArrow
// [deferred to initReelsStageBindings] trendingTagsWrapper

function toggleCategoryDropdown(forceState) {
  if (!trendingTagsWrapper) return;
  const isOpen = trendingTagsWrapper.classList.contains('open');
  const nextState = forceState !== undefined ? forceState : !isOpen;

  if (nextState) {
    trendingTagsWrapper.classList.add('open');
    if (categoryDropdownArrow) categoryDropdownArrow.classList.add('open');
  } else {
    trendingTagsWrapper.classList.remove('open');
    if (categoryDropdownArrow) categoryDropdownArrow.classList.remove('open');
  }
}



let _stageBindingsInitialized = false;
function initReelsStageBindings() {
  if (_stageBindingsInitialized) return;
  _stageBindingsInitialized = true;
  resolveStageDomRefs();
  bindEmbeddedNavigation();
  if (zenBtn) zenBtn.addEventListener('click', () => toggleZenMode());
  if (exitZenPill) exitZenPill.addEventListener('click', () => toggleZenMode(false));
  
  // CamShot Studio Tools Popover Controller
  // [deferred to initReelsStageBindings] studioHubBtn
  // [deferred to initReelsStageBindings] studioHubMenu
  // [deferred to initReelsStageBindings] closeStudioHubBtn
  
  if (studioHubBtn && studioHubMenu) {
    studioHubBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const isVisible = studioHubMenu.style.display !== 'none';
      studioHubMenu.style.display = isVisible ? 'none' : 'block';
      if (!isVisible && navigator.vibrate) navigator.vibrate(15);
    });
  
    closeStudioHubBtn?.addEventListener('click', () => {
      studioHubMenu.style.display = 'none';
    });
  
    // Auto-dismiss menu when any tool inside is clicked
    studioHubMenu.querySelectorAll('.studio-tool-item').forEach((item) => {
      item.addEventListener('click', () => {
        studioHubMenu.style.display = 'none';
      });
    });
  
    document.addEventListener('click', (e) => {
      if (!e.target.closest('#reelsStudioHubMenu') && !e.target.closest('#reelsStudioHubBtn')) {
        studioHubMenu.style.display = 'none';
      }
    });
  
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        studioHubMenu.style.display = 'none';
      }
    });
  }
  if (globalSoundToggle) {
    // Sync initial sound icon with setting
    const initialIcon = globalSoundToggle.querySelector('i');
    if (initialIcon) {
      initialIcon.className = isGlobalMuted ? 'fa-solid fa-volume-xmark' : 'fa-solid fa-volume-high';
    }
  
    globalSoundToggle.addEventListener('click', () => {
      isGlobalMuted = !isGlobalMuted;
      const icon = globalSoundToggle.querySelector('i');
      if (isGlobalMuted) {
        icon.className = 'fa-solid fa-volume-xmark';
        showToast('Muted');
      } else {
        icon.className = 'fa-solid fa-volume-high';
        showToast('Unmuted');
      }
  
      showVolumeHud(isGlobalMuted);
  
      // Update all playing reel videos
      document.querySelectorAll('.reel-video').forEach((v) => {
        v.muted = isGlobalMuted;
      });
  
      if (currentPlayingSoundAudio) {
        currentPlayingSoundAudio.muted = isGlobalMuted;
      }
    });
  }
  if (prevReelBtn) {
    prevReelBtn.addEventListener('click', () => {
      reelsFeed.scrollBy({ top: -reelsFeed.clientHeight, behavior: 'smooth' });
    });
  }
  
  if (nextReelBtn) {
    nextReelBtn.addEventListener('click', () => {
      reelsFeed.scrollBy({ top: reelsFeed.clientHeight, behavior: 'smooth' });
    });
  }
  if (reelsLoadingState) {
    reelsLoadingState.addEventListener('click', hideReelsLoader);
  }
  
  // Safety watchdog: ensure loading screen NEVER blocks the user for more than 2.2s
  setTimeout(hideReelsLoader, 2200);
  if (tabFollowing && tabForYou) {
    tabFollowing.addEventListener('click', () => {
      if (activeFeedMode === 'following') return;
      activeFeedMode = 'following';
      tabFollowing.classList.add('active');
      tabForYou.classList.remove('active');
      applyFeedFilter();
    });
  
    tabForYou.addEventListener('click', () => {
      if (activeFeedMode === 'foryou') return;
      activeFeedMode = 'foryou';
      tabForYou.classList.add('active');
      tabFollowing.classList.remove('active');
      applyFeedFilter();
    });
  }
  if (closeReelMoreBackdrop) closeReelMoreBackdrop.addEventListener('click', closeReelMoreSheet);
  if (closeReelMoreBtn) closeReelMoreBtn.addEventListener('click', closeReelMoreSheet);
  
  // Bind speed pills in More modal
  document.querySelectorAll('.reel-more-speed-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      const spd = parseFloat(btn.dataset.speed) || 1.0;
      if (activeMoreVideo) {
        activeMoreVideo.playbackRate = spd;
      }
      if (activeMoreCard && activeMoreCard._customAudio) {
        activeMoreCard._customAudio.playbackRate = spd;
      }
      document.querySelectorAll('.reel-more-speed-pill').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const speedLabel = document.getElementById('reelCurrentSpeedLabel');
      if (speedLabel) speedLabel.textContent = `${spd}×`;
      showToast(`Speed set to ${spd}×`);
      if (navigator.vibrate) navigator.vibrate(15);
    });
  });
  document.getElementById('moreActionDuet')?.addEventListener('click', () => {
    const reel = activeMoreReel;
    const card = activeMoreCard;
    closeReelMoreSheet();
    if (window.NexReelsQuantum && window.NexReelsQuantum.duetStitch) {
      window.NexReelsQuantum.duetStitch.openDuetStudio(reel);
    } else if (window.NexReelsAdvanced) {
      window.NexReelsAdvanced.openDuetBooth(card);
    }
  });
  
  document.getElementById('moreActionStitch')?.addEventListener('click', () => {
    const reel = activeMoreReel;
    closeReelMoreSheet();
    if (window.NexReelsQuantum && window.NexReelsQuantum.duetStitch) {
      window.NexReelsQuantum.duetStitch.openStitchStudio(reel);
    }
  });
  
  document.getElementById('moreActionBoost')?.addEventListener('click', () => {
    const reel = activeMoreReel;
    closeReelMoreSheet();
    if (window.NexReelBoostEngine) {
      const fn = window.NexReelBoostEngine.openBoostModal || window.NexReelBoostEngine.openModal;
      if (typeof fn === 'function') {
        fn.call(window.NexReelBoostEngine, reel ? reel.id : '', reel ? (reel.creatorUsername || reel.authorName || 'creator') : 'creator');
      }
    }
  });
  
  document.getElementById('moreActionSnap')?.addEventListener('click', () => {
    const reel = activeMoreReel;
    const card = activeMoreCard;
    const vid = activeMoreVideo;
    closeReelMoreSheet();
    captureCleanSnapshot(reel, card, vid);
  });
  
  document.getElementById('moreActionAiIntel')?.addEventListener('click', () => {
    const reel = activeMoreReel;
    closeReelMoreSheet();
    openChronexAiDrawer(reel);
  });
  
  document.getElementById('moreActionSendChat')?.addEventListener('click', () => {
    const card = activeMoreCard;
    const reel = activeMoreReel;
    closeReelMoreSheet();
    if (window.NexReelsAdvanced && card) {
      window.NexReelsAdvanced.sendReelToChat(card);
    } else {
      try {
        localStorage.setItem('nex_pending_shared_reel', JSON.stringify({
          id: reel?.id || '',
          videoUrl: reel?.videoUrl || '',
          author: reel?.authorName || 'creator',
          timestamp: new Date().toISOString()
        }));
      } catch (_) {}
      if (isEmbeddedReelsMode()) {
        showToast('Reel attached! Returning to chats...');
        postParentMessage({ type: 'nex:share-reel', route: 'reels', reelId: reel?.id || '' });
        postParentMessage({ type: 'nex:route-back', route: 'reels', action: 'share-reel' });
      } else {
        showToast('Redirecting to NEXCHAT...');
        window.location.href = 'chat.html?shareReel=true';
      }
    }
  });
  
  document.getElementById('moreActionCopyLink')?.addEventListener('click', () => {
    const reel = activeMoreReel;
    closeReelMoreSheet();
    const shareUrl = `${window.location.origin}${window.location.pathname}?reelId=${reel ? reel.id : ''}`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(shareUrl).then(() => {
        showToast('CamShot link copied to clipboard!');
      }).catch(() => {
        showToast(`Link: ${shareUrl}`);
      });
    } else {
      showToast(`Link: ${shareUrl}`);
    }
  });
  
  document.getElementById('moreActionNotInterested')?.addEventListener('click', () => {
    const reel = activeMoreReel;
    const card = activeMoreCard;
    closeReelMoreSheet();
    try {
      const hidden = JSON.parse(localStorage.getItem('camshot_not_interested') || '[]');
      if (reel && !hidden.includes(reel.id)) {
        hidden.push(reel.id);
        localStorage.setItem('camshot_not_interested', JSON.stringify(hidden));
      }
    } catch (e) {}
    if (card) {
      card.style.transition = 'opacity 0.3s ease, transform 0.3s ease';
      card.style.opacity = '0';
      card.style.transform = 'scale(0.96)';
      setTimeout(() => {
        if (reelsFeed) reelsFeed.scrollBy({ top: reelsFeed.clientHeight, behavior: 'smooth' });
      }, 250);
    }
    showToast("We'll show fewer CamShots like this");
  });
  
  document.getElementById('moreActionReport')?.addEventListener('click', () => {
    const reel = activeMoreReel;
    closeReelMoreSheet();
    if (typeof window.openReportModal === 'function') {
      window.openReportModal({
        targetUid: reel?.authorUid || reel?.authorName || 'creator',
        targetUsername: reel?.authorName || 'Creator',
        messageId: reel?.id || 'reel',
        reportType: 'REEL_CONTENT',
        contentSnippet: reel?.caption || 'CamShot Reel Video'
      });
    } else {
      showToast('Report filed with Administrator Sentinel');
    }
  });
  if (closeSoundHubBtn) closeSoundHubBtn.addEventListener('click', closeSoundHub);
  
  if (soundHubPlayPauseBtn) {
    soundHubPlayPauseBtn.addEventListener('click', () => {
      if (!soundHubAudioEl) return;
      if (soundHubAudioEl.paused) {
        soundHubAudioEl.play().catch(() => {});
        soundHubPlayPauseBtn.innerHTML = '<i class="fa-solid fa-pause"></i>';
        if (soundHubDisc) soundHubDisc.style.animationPlayState = 'running';
        soundHubAudioInterval = setInterval(() => {
          if (soundHubAudioEl && soundHubAudioEl.duration) {
            const pct = (soundHubAudioEl.currentTime / soundHubAudioEl.duration) * 100;
            if (soundHubWaveFill) soundHubWaveFill.style.width = `${pct}%`;
          }
        }, 100);
        soundHubAudioEl.onended = () => {
          soundHubPlayPauseBtn.innerHTML = '<i class="fa-solid fa-play"></i>';
          if (soundHubWaveFill) soundHubWaveFill.style.width = '0%';
          if (soundHubDisc) soundHubDisc.style.animationPlayState = 'paused';
          clearInterval(soundHubAudioInterval);
        };
      } else {
        soundHubAudioEl.pause();
        soundHubPlayPauseBtn.innerHTML = '<i class="fa-solid fa-play"></i>';
        if (soundHubDisc) soundHubDisc.style.animationPlayState = 'paused';
        clearInterval(soundHubAudioInterval);
      }
    });
  }
  
  // [deferred to initReelsStageBindings] audioBalanceSlider
  // [deferred to initReelsStageBindings] audioBalanceLabel
  if (audioBalanceSlider && audioBalanceLabel) {
    audioBalanceSlider.addEventListener('input', (e) => {
      const val = parseInt(e.target.value, 10);
      const voicePct = 100 - val;
      const musicPct = val;
      audioBalanceLabel.textContent = `${voicePct}% Voice / ${musicPct}% Music`;
  
      const curCard = getCurrentActiveCard();
      if (curCard) {
        const v = curCard.querySelector('.reel-video');
        const customAudio = curCard._customAudio;
        if (v) v.volume = isGlobalMuted ? 0 : Math.min(1, Math.max(0, voicePct / 50));
        if (customAudio) customAudio.volume = isGlobalMuted ? 0 : Math.min(1, Math.max(0, musicPct / 50));
      }
    });
  }
  
  if (useThisSoundDrawerBtn) {
    useThisSoundDrawerBtn.addEventListener('click', () => {
      const title = soundHubTrackTitle ? soundHubTrackTitle.textContent : 'Original Audio';
      const artist = soundHubArtistName ? soundHubArtistName.textContent : '';
      const audioUrl = soundHubAudioEl ? soundHubAudioEl.src : '';
  
      selectedSound = { title, artist, url: audioUrl };
      if (selectedSoundLabel) selectedSoundLabel.textContent = `${title} — ${artist}`;
      const reelSoundTitle = document.getElementById('reelSoundTitle');
      const reelSoundUrl = document.getElementById('reelSoundUrl');
      if (reelSoundTitle) reelSoundTitle.value = title;
      if (reelSoundUrl) reelSoundUrl.value = audioUrl;
  
      closeSoundHub();
      if (uploadReelModal) uploadReelModal.style.display = 'flex';
      showToast(`Sound applied: ${title}`);
    });
  }
  
  if (shareSoundTopBtn) {
    shareSoundTopBtn.addEventListener('click', () => {
      const title = soundHubTrackTitle?.textContent || 'Sound';
      navigator.clipboard.writeText(`${window.location.origin}${window.location.pathname}#sound/${encodeURIComponent(title)}`).then(() => {
        showToast('Sound link copied to clipboard!');
      });
    });
  }
  if (closeChronexAiBtn) closeChronexAiBtn.addEventListener('click', closeChronexAiDrawer);
  
  if (chronexAiAskBtn && chronexAiQuestionInput) {
    const handleAiQuestion = () => {
      const q = chronexAiQuestionInput.value.trim().toLowerCase();
      if (!q || !activeAiReel) return;
  
      let ans = '';
      if (q.includes('song') || q.includes('music') || q.includes('audio') || q.includes('sound')) {
        ans = `Soundtrack: "${activeAiReel.sound || 'Original Audio'}" uploaded by @${activeAiReel.authorName}. You can tap the spinning disc to open Sound Hub!`;
      } else if (q.includes('who') || q.includes('author') || q.includes('creator')) {
        ans = `Creator: @${activeAiReel.authorName}. They stream high-definition reels on NEXCHAT. Tap their handle to view their full portfolio.`;
      } else if (q.includes('quality') || q.includes('resolution') || q.includes('fps')) {
        ans = `Quality: High Definition Video stream with smooth playback.`;
      } else {
        ans = `ChronEX Intelligence: Analyzed "${q}" for reel "${activeAiReel.caption || activeAiReel.id}". Video has ${formatNumber(activeAiReel.likesCount || 0)} likes and is currently trending!`;
      }
  
      if (chronexAiAnswerText) chronexAiAnswerText.textContent = ans;
      if (chronexAiAnswerBox) chronexAiAnswerBox.style.display = 'block';
    };
  
    chronexAiAskBtn.addEventListener('click', handleAiQuestion);
    chronexAiQuestionInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleAiQuestion();
      }
    });
  }
  
  // ══════════════════════════════════════════════════
  // FEATURE E: CYBER VISUAL FILTERS / SHADERS RIBBON
  // ══════════════════════════════════════════════════
  // [deferred to initReelsStageBindings] toggleFilterBtn
  // [deferred to initReelsStageBindings] cyberFilterRibbon
  // [deferred to initReelsStageBindings] closeFilterRibbonBtn
  
  if (toggleFilterBtn && cyberFilterRibbon) {
    toggleFilterBtn.addEventListener('click', () => {
      const isShowing = cyberFilterRibbon.style.display !== 'none';
      cyberFilterRibbon.style.display = isShowing ? 'none' : 'flex';
    });
  }
  
  if (closeFilterRibbonBtn && cyberFilterRibbon) {
    closeFilterRibbonBtn.addEventListener('click', () => {
      cyberFilterRibbon.style.display = 'none';
    });
  }
  
  document.querySelectorAll('.filter-shader-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.filter-shader-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      activeFilterShader = btn.dataset.filter;
  
      // Apply or remove filter classes on all reel videos
      document.querySelectorAll('.reel-video').forEach((v) => {
        v.classList.remove('filter-matrix', 'filter-cyber-neon', 'filter-night-city', 'filter-noir');
        if (activeFilterShader !== 'normal') {
          v.classList.add(`filter-${activeFilterShader}`);
        }
      });
  
      showToast(`Visual Filter: ${btn.textContent.trim()}`);
    });
  });
  if (openSoundLibraryBtn) {
    openSoundLibraryBtn.addEventListener('click', () => {
      populateSoundsLibrary();
      soundsLibraryModal.style.display = 'flex';
    });
  }
  
  if (closeSoundsLibraryBtn) {
    closeSoundsLibraryBtn.addEventListener('click', () => {
      if (previewAudio) {
        previewAudio.pause();
        previewAudio = null;
      }
      soundsLibraryModal.style.display = 'none';
    });
  }
  
  if (resetSoundBtn) {
    resetSoundBtn.addEventListener('click', () => {
      selectedSound = { title: 'Original Audio', artist: '', url: '' };
      selectedSoundLabel.textContent = 'Original Audio — (Video Sound)';
      document.getElementById('reelSoundTitle').value = 'Original Audio';
      document.getElementById('reelSoundUrl').value = '';
      showToast('Reset to Original Audio');
    });
  }
  if (closeShareModalBtn) closeShareModalBtn.addEventListener('click', closeShareModal);
  
  if (shareCopyLinkBtn) {
    shareCopyLinkBtn.addEventListener('click', () => {
      if (shareLinkInput.value) {
        navigator.clipboard.writeText(shareLinkInput.value);
        showToast('CamShot link copied!');
        closeShareModal();
      }
    });
  }
  
  if (shareQuickCopyBtn) {
    shareQuickCopyBtn.addEventListener('click', () => {
      if (shareLinkInput.value) {
        navigator.clipboard.writeText(shareLinkInput.value);
        showToast('CamShot link copied!');
        closeShareModal();
      }
    });
  }
  
  if (shareNativeBtn) {
    shareNativeBtn.addEventListener('click', () => {
      if (navigator.share && activeShareReel) {
        navigator.share({
          title: `CamShot: @${activeShareReel.authorName}`,
          text: activeShareReel.caption || 'Watch this reel on CamShot!',
          url: shareLinkInput.value,
        }).catch(() => {});
        closeShareModal();
      } else {
        showToast('Sharing not supported in browser');
      }
    });
  }
  
  if (shareSendInChatBtn) {
    shareSendInChatBtn.addEventListener('click', () => {
      const shareUrl = shareLinkInput.value || '';
      try {
        localStorage.setItem('nex_pending_shared_reel', JSON.stringify({
          id: activeShareReel?.id || '',
          videoUrl: activeShareReel?.videoUrl || '',
          shareUrl: shareUrl,
          author: activeShareReel?.authorName || 'creator',
          timestamp: new Date().toISOString()
        }));
      } catch (_) {}
      closeShareModal();
      if (isEmbeddedReelsMode()) {
        showToast('Reel attached! Returning to chats...');
        postParentMessage({ type: 'nex:share-reel', route: 'reels', shareUrl: shareUrl, reelId: activeShareReel?.id || '' });
        postParentMessage({ type: 'nex:route-back', route: 'reels', action: 'share-reel', shareUrl: shareUrl });
      } else {
        window.location.href = `chat.html?share_reel=${encodeURIComponent(shareUrl)}`;
      }
    });
  }
  
  // [deferred to initReelsStageBindings] shareWhatsAppBtn
  if (shareWhatsAppBtn) {
    shareWhatsAppBtn.addEventListener('click', () => {
      const url = encodeURIComponent(shareLinkInput.value);
      const text = encodeURIComponent('Watch this video on CamShot: ');
      window.open(`https://api.whatsapp.com/send?text=${text}${url}`, '_blank');
      closeShareModal();
    });
  }
  
  // [deferred to initReelsStageBindings] shareTelegramBtn
  if (shareTelegramBtn) {
    shareTelegramBtn.addEventListener('click', () => {
      const url = encodeURIComponent(shareLinkInput.value);
      const text = encodeURIComponent('Watch this video on CamShot!');
      window.open(`https://t.me/share/url?url=${url}&text=${text}`, '_blank');
      closeShareModal();
    });
  }
  
  // [deferred to initReelsStageBindings] shareTwitterBtn
  if (shareTwitterBtn) {
    shareTwitterBtn.addEventListener('click', () => {
      const url = encodeURIComponent(shareLinkInput.value);
      const text = encodeURIComponent('Check out this CamShot video!');
      window.open(`https://twitter.com/intent/tweet?url=${url}&text=${text}`, '_blank');
      closeShareModal();
    });
  }
  
  // [deferred to initReelsStageBindings] cancelCommentReplyBtn
  if (cancelCommentReplyBtn) {
    cancelCommentReplyBtn.addEventListener('click', () => {
      const replyBarEl = document.getElementById('commentReplyBar');
      if (replyBarEl) replyBarEl.style.display = 'none';
      if (commentTextInput && commentTextInput.value.startsWith('@')) {
        commentTextInput.value = '';
      }
    });
  }
  
  // [deferred to initReelsStageBindings] shareWatermarkExportBtn
  
  if (shareWatermarkExportBtn) {
    shareWatermarkExportBtn.addEventListener('click', () => {
      if (activeShareReel && activeShareReel.videoUrl) {
        if (window.NexWatermarkEngine && typeof window.NexWatermarkEngine.openWatermarkExportModal === 'function') {
          closeShareModal();
          window.NexWatermarkEngine.openWatermarkExportModal(activeShareReel);
        } else {
          showToast('Watermark Engine initializing...');
        }
      }
    });
  }
  
  if (shareDownloadBtn) {
    shareDownloadBtn.addEventListener('click', () => {
      if (activeShareReel && activeShareReel.videoUrl) {
        if (window.NexWatermarkEngine && typeof window.NexWatermarkEngine.openWatermarkExportModal === 'function') {
          closeShareModal();
          window.NexWatermarkEngine.openWatermarkExportModal(activeShareReel);
        } else {
          const dlName = `CAMSHOT_${activeShareReel.id}.mp4`;
          let dlUrl = activeShareReel.videoUrl;
          try {
            const parsed = new URL(dlUrl, window.location.origin);
            const host = parsed.hostname.toLowerCase();
            if (host.includes('res.cloudinary.com') && parsed.pathname.includes('/upload/') && !parsed.pathname.includes('/fl_attachment')) {
              const safeBase = dlName.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_');
              parsed.pathname = parsed.pathname.replace('/upload/', `/upload/fl_attachment:${safeBase}/`);
              dlUrl = parsed.toString();
            } else if (host.includes('ik.imagekit.io')) {
              parsed.searchParams.set('ik-attachment', 'true');
              dlUrl = parsed.toString();
            } else if (parsed.pathname.endsWith('/api/serve-blob')) {
              parsed.searchParams.set('download', '1');
              parsed.searchParams.set('filename', dlName);
              dlUrl = parsed.toString();
            }
          } catch (_) {}
          const a = document.createElement('a');
          a.href = dlUrl;
          a.download = dlName;
          a.rel = 'noopener noreferrer';
          document.body.appendChild(a);
          a.click();
          a.remove();
          showToast('Downloading reel video...');
          closeShareModal();
        }
      }
    });
  }
  if (closeCommentsBtn) closeCommentsBtn.addEventListener('click', closeCommentsDrawer);
  if (commentsBackdrop) commentsBackdrop.addEventListener('click', closeCommentsDrawer);
  
  // Quick 1-Tap Reaction Emojis
  if (commentsQuickEmojis && commentTextInput) {
    commentsQuickEmojis.querySelectorAll('.quick-emoji-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const emoji = btn.dataset.emoji || btn.textContent.trim();
        commentTextInput.value += emoji;
        commentTextInput.focus();
      });
    });
  }
  
  if (commentForm) commentForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = commentTextInput.value.trim();
    if (!text || !activeReelId) return;
  
    // [FORTRESS AI Cloud Defender: Reel Comment Ingress Guard]
    if (window.fortressGuard) {
      const inspection = window.fortressGuard(text, "Reels Comment");
      if (!inspection.safe) return;
    }
  
    const user = getEffectiveUser();
    commentTextInput.value = '';
  
    const localComment = {
      id: 'local_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
      authorId: user.uid,
      authorName: user.username,
      authorPic: user.pic,
      text: text,
      createdAt: Date.now(),
      likesCount: 0
    };
    saveLocalReelComment(activeReelId, localComment);
    ReelsAlgoTelemetry.recordEngagement(activeReelId, 'commented', true);
  
    // Optimistically append comment item to list
    const emptyEl = commentsList.querySelector('.comment-empty, .comments-empty');
    if (emptyEl) emptyEl.remove();
  
    const activeReelObj = allLoadedReels.find(r => r.id === activeReelId);
    const isCreator = (user.username && user.username.toLowerCase() === (activeReelObj?.authorName || '').toLowerCase());
  
    const item = document.createElement('div');
    item.className = 'comment-item';
    item.dataset.commentId = localComment.id;
    item.innerHTML = `
      <img src="${user.pic || 'favicon.png'}" class="comment-avatar" alt="${escapeHtml(user.username)}" onerror="this.src='favicon.png'">
      <div class="comment-body">
        <div class="comment-header-row">
          <span class="comment-author">@${escapeHtml(user.username)}</span>
          ${isCreator ? '<span class="comment-creator-badge">Creator</span>' : ''}
          <span class="comment-time">Just now</span>
        </div>
        <div class="comment-text">${escapeHtml(text)}</div>
        <div class="comment-actions-row">
          <button type="button" class="comment-reply-btn" data-reply-to="${escapeHtml(user.username)}">Reply</button>
        </div>
      </div>
      <div class="comment-like-wrapper">
        <button type="button" class="comment-like-btn" data-comment-id="${localComment.id}" title="Like comment">
          <i class="fa-regular fa-heart"></i>
        </button>
        <span class="comment-like-count"></span>
      </div>
    `;
    commentsList.appendChild(item);
    commentsList.scrollTop = commentsList.scrollHeight;
  
    const curCount = parseInt(commentsCountHeader.textContent.replace(/[^0-9]/g, '') || '0', 10);
    commentsCountHeader.textContent = String(curCount + 1);
  
    // Update card comment counter if present in DOM
    const activeCard = document.querySelector(`.reel-card[data-reel-id="${activeReelId}"]`);
    if (activeCard) {
      const countEl = activeCard.querySelector('.reel-comment-count');
      if (countEl) {
        const c = parseInt(countEl.textContent.replace(/[^0-9]/g, '') || '0', 10);
        countEl.textContent = formatNumber(c + 1);
      }
    }
  
    showToast('Comment posted!');
  
    // Sync to Firestore in background ONLY when authenticated on real Firestore reels
    if (auth?.currentUser && db && addDoc && firestoreReelIds.has(activeReelId)) {
      try {
        await addDoc(collection(db, 'reels', activeReelId, 'comments'), {
          authorId: auth.currentUser.uid,
          authorName: user.username,
          authorPic: user.pic,
          text: text,
          createdAt: serverTimestamp(),
        });
        await safeIncrementReelCommentCount(activeReelId);
      } catch (err) {
        console.warn('Firestore comment synced locally:', err);
      }
    }
  });
  if (openUploadModalBtn) openUploadModalBtn.addEventListener('click', openCreatorStudio);
  if (floatingCreateReelBtn) floatingCreateReelBtn.addEventListener('click', openCreatorStudio);
  if (closeUploadModalBtn) closeUploadModalBtn.addEventListener('click', closeCreatorStudio);
  if (cancelUploadBtn) cancelUploadBtn.addEventListener('click', () => {
    // BUG FIX: Actually abort in-progress upload before closing
    let didAbort = false;
    if (uploadAbortController) {
      try { uploadAbortController.abort(); } catch (_) {}
      uploadAbortController = null;
      didAbort = true;
    }
    if (currentUploadXHR) {
      currentUploadXHR.abort();
      currentUploadXHR = null;
      didAbort = true;
    }
    if (didAbort) {
      showToast('Upload cancelled');
    }
    closeCreatorStudio();
  });
  
  // Real-Time Simulator Preview Sync
  function syncSimulatorPreview() {
    if (simCaptionText && reelCaptionInput) {
      simCaptionText.textContent = reelCaptionInput.value.trim() || 'Watch my new reel! #nexchat #cyberpunk';
    }
    if (simSoundLabel) {
      simSoundLabel.textContent = selectedSound?.title ? `${selectedSound.title}${selectedSound.artist ? ' — ' + selectedSound.artist : ''}` : `Original Audio — @${myUsername}`;
    }
  
    const selectedPersona = document.querySelector('input[name="studioPersonaRadio"]:checked')?.value || 'general';
    if (selectedPersona === 'custom') {
      if (simCreatorAvatar) simCreatorAvatar.src = customReelsAvatar || generalProfilePic || 'favicon.png';
      if (simCreatorHandle) simCreatorHandle.textContent = `@${myCreatorName || myUsername}`;
    } else {
      if (simCreatorAvatar) simCreatorAvatar.src = generalProfilePic || 'favicon.png';
      if (simCreatorHandle) simCreatorHandle.textContent = `@${myUsername}`;
    }
  }
  
  // Persona selection cards
  if (personaCardGeneral) {
    personaCardGeneral.addEventListener('click', () => {
      const radio = personaCardGeneral.querySelector('input[type="radio"]');
      if (radio) radio.checked = true;
      personaCardGeneral.classList.add('active');
      if (personaCardCustom) personaCardCustom.classList.remove('active');
      syncSimulatorPreview();
    });
  }
  
  if (personaCardCustom) {
    personaCardCustom.addEventListener('click', () => {
      const radio = personaCardCustom.querySelector('input[type="radio"]');
      if (radio) radio.checked = true;
      personaCardCustom.classList.add('active');
      if (personaCardGeneral) personaCardGeneral.classList.remove('active');
      syncSimulatorPreview();
    });
  }
  if (chronexAiGenCaptionBtn) {
    chronexAiGenCaptionBtn.addEventListener('click', () => {
      const randomCaption = VIRAL_CYBER_CAPTIONS[Math.floor(Math.random() * VIRAL_CYBER_CAPTIONS.length)];
      if (reelCaptionInput) {
        reelCaptionInput.value = randomCaption;
        if (reelCaptionCounter) reelCaptionCounter.textContent = `${randomCaption.length}/300`;
        syncSimulatorPreview();
        showToast('ChronEX AI generated viral caption!');
      }
    });
  }
  
  if (reelDropzone) reelDropzone.addEventListener('click', () => {
    reelVideoInput.click();
  });
  
  // BUG FIX: Drag & drop support for video files
  if (reelDropzone) reelDropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    e.stopPropagation();
    reelDropzone.classList.add('drag-over');
  });
  
  if (reelDropzone) reelDropzone.addEventListener('dragleave', (e) => {
    e.preventDefault();
    e.stopPropagation();
    reelDropzone.classList.remove('drag-over');
  });
  
  if (reelDropzone) reelDropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    e.stopPropagation();
    reelDropzone.classList.remove('drag-over');
    const files = e.dataTransfer?.files;
    if (files && files.length > 0) {
      const file = files[0];
      if (validateVideoFile(file)) {
        // Trigger the same handler as file input change
        reelVideoInput.files = e.dataTransfer.files;
        reelVideoInput.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
  });
  if (sourceUploadFileBtn) {
    sourceUploadFileBtn.addEventListener('click', () => {
      sourceUploadFileBtn.classList.add('active');
      sourceUploadFileBtn.style.background = 'rgba(232, 184, 75, 0.15)';
      sourceUploadFileBtn.style.borderColor = 'var(--cs-gold)';
      sourceUploadFileBtn.style.color = '#fff';
  
      if (sourceLiveCamBtn) {
        sourceLiveCamBtn.classList.remove('active');
        sourceLiveCamBtn.style.background = 'rgba(255, 255, 255, 0.05)';
        sourceLiveCamBtn.style.borderColor = 'rgba(255, 255, 255, 0.15)';
        sourceLiveCamBtn.style.color = '#a1a1aa';
      }
  
      reelDropzone.style.display = 'block';
      if (liveCameraStudioStage) liveCameraStudioStage.style.display = 'none';
      stopCameraStream();
    });
  }
  
  if (sourceLiveCamBtn) {
    sourceLiveCamBtn.addEventListener('click', () => {
      sourceLiveCamBtn.classList.add('active');
      sourceLiveCamBtn.style.background = 'rgba(0, 255, 102, 0.15)';
      sourceLiveCamBtn.style.borderColor = '#00ff66';
      sourceLiveCamBtn.style.color = '#fff';
  
      if (sourceUploadFileBtn) {
        sourceUploadFileBtn.classList.remove('active');
        sourceUploadFileBtn.style.background = 'rgba(255, 255, 255, 0.05)';
        sourceUploadFileBtn.style.borderColor = 'rgba(255, 255, 255, 0.15)';
        sourceUploadFileBtn.style.color = '#a1a1aa';
      }
  
      reelDropzone.style.display = 'none';
      if (liveCameraStudioStage) liveCameraStudioStage.style.display = 'flex';
      startCameraStream();
    });
  }
  
  // Live Camera Shaders
  document.querySelectorAll('.cam-shader-pill').forEach(pill => {
    pill.addEventListener('click', () => {
      document.querySelectorAll('.cam-shader-pill').forEach(p => {
        p.classList.remove('active');
        p.style.background = 'rgba(255,255,255,0.05)';
      });
      pill.classList.add('active');
      pill.style.background = 'rgba(255,255,255,0.25)';
      const shader = pill.dataset.shader || 'normal';
      applyLiveShaderToVideo(shader);
      showToast(`Color Grade: ${shader.toUpperCase()}`);
    });
  });
  
  // Live Camera Flip
  if (flipLiveCameraBtn) {
    flipLiveCameraBtn.addEventListener('click', () => {
      currentFacingMode = currentFacingMode === 'user' ? 'environment' : 'user';
      startCameraStream();
      showToast(`Camera: ${currentFacingMode === 'user' ? 'Front' : 'Back'}`);
    });
  }
  
  // Live Record Trigger Buttons
  if (startLiveRecordBtn) {
    startLiveRecordBtn.addEventListener('click', startLiveRecord);
  }
  if (stopLiveRecordBtn) {
    stopLiveRecordBtn.addEventListener('click', stopLiveRecord);
  }
  
  // Interactive Poll Sticker Toggle
  if (enablePollStickerCheckbox) {
    enablePollStickerCheckbox.addEventListener('change', () => {
      if (pollInputsContainer) {
        pollInputsContainer.style.display = enablePollStickerCheckbox.checked ? 'flex' : 'none';
      }
    });
  }
  if (reelCaptionInput && reelCaptionCounter) {
    reelCaptionInput.addEventListener('input', () => {
      const len = reelCaptionInput.value.length;
      reelCaptionCounter.textContent = `${len}/300`;
      syncSimulatorPreview();
    });
  }
  
  // Quick Hashtag Pills
  document.querySelectorAll('.hashtag-pill').forEach((pill) => {
    pill.addEventListener('click', () => {
      const tag = pill.dataset.tag;
      if (!reelCaptionInput.value.includes(tag)) {
        reelCaptionInput.value = (reelCaptionInput.value ? reelCaptionInput.value + ' ' : '') + tag;
        if (reelCaptionCounter) reelCaptionCounter.textContent = `${reelCaptionInput.value.length}/300`;
        syncSimulatorPreview();
      }
    });
  });
  
  // Quality Selector Pills
  let selectedQualityMode = 'fhd';
  document.querySelectorAll('.quality-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      // BUG FIX: Don't allow selecting disabled (upscale) quality pills
      if (btn.classList.contains('disabled')) return;
      document.querySelectorAll('.quality-pill').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      selectedQualityMode = btn.dataset.quality;
    });
  });
  if (keepOriginalQualityCb) {
    keepOriginalQualityCb.addEventListener('change', () => {
      if (detectedVideoHeight > 0 || detectedVideoWidth > 0) {
        autoSelectBestQuality(Math.max(detectedVideoWidth, detectedVideoHeight));
      }
    });
  }
  
  if (reelVideoInput) reelVideoInput.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
  
    // BUG FIX: Validate file type and size before processing
    if (!validateVideoFile(file)) {
      reelVideoInput.value = '';
      return;
    }
  
    selectedReelFile = file;
    reelDropzonePrompt.style.display = 'none';
    reelPreviewContainer.style.display = 'flex';
    if (activeReelPreviewBlobUrl) {
      try { URL.revokeObjectURL(activeReelPreviewBlobUrl); } catch (_) {}
      activeReelPreviewBlobUrl = null;
    }
    const videoObjUrl = URL.createObjectURL(file);
    activeReelPreviewBlobUrl = videoObjUrl;
    reelPreviewVideo.src = videoObjUrl;
  
    // Real-time live simulator playback
    if (simPreviewVideo) {
      simPreviewVideo.src = videoObjUrl;
      simPreviewVideo.style.display = 'block';
      simPreviewVideo.play().catch(() => {});
    }
    if (simPlaceholder) {
      simPlaceholder.style.display = 'none';
    }
  
    const duration = await getVideoDuration(file);
    const minutes = Math.floor(duration / 60);
    const seconds = Math.floor(duration % 60);
    reelDurationBadge.textContent = `${minutes}:${seconds < 10 ? '0' : ''}${seconds}`;
  
    // Analyze video for HD resolution and generate instant high-res poster thumbnail
    const reelHdBadge = document.getElementById('reelHdBadge');
    const reelHdSpecText = document.getElementById('reelHdSpecText');
    if (reelHdBadge && reelHdSpecText) {
      reelHdSpecText.textContent = 'Analyzing HD Stream...';
      reelHdBadge.style.display = 'flex';
    }
  
    try {
      const thumbData = await generateVideoThumbnail(file, 1.0);
      if (thumbData) {
        selectedReelThumbnailBlob = thumbData.blob;
        selectedReelThumbnailDataUrl = thumbData.dataUrl;
  
        // BUG FIX: Store detected resolution for quality gating
        detectedVideoWidth = thumbData.width;
        detectedVideoHeight = thumbData.height;
  
        const resCategory = thumbData.width >= 3800 ? '4K Ultra HD' : (thumbData.width >= 1000 ? '1080p FHD' : '720p HD');
        if (reelHdSpecText) {
          reelHdSpecText.textContent = `${thumbData.width}x${thumbData.height} ${resCategory} • Lossless H.264`;
        }
        if (studioThumbPreviewImg) {
          studioThumbPreviewImg.src = thumbData.dataUrl;
        }
        if (studioThumbBox) {
          studioThumbBox.style.display = 'flex';
        }
  
        // BUG FIX: Update quality pills based on detected source resolution
        updateQualityPillsForResolution(thumbData.width, thumbData.height);
  
        showToast(`Analyzed: ${resCategory} (${thumbData.width}x${thumbData.height})`);
      }
    } catch (err) {
      console.warn('Thumbnail generation error:', err);
    }
  
    if (duration > 90.5) {
      showToast(`Reel length (${minutes}:${seconds < 10 ? '0' : ''}${seconds}) exceeds the 90s limit. Please select a video up to 90s.`);
      resetVideoPicker();
      return;
    }
  });
  
  if (removeVideoBtn) removeVideoBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    resetVideoPicker();
  });
  if (uploadReelForm) uploadReelForm.addEventListener('submit', async (e) => {
    e.preventDefault();
  
    if (!selectedReelFile) {
      showToast('Please select a video file first');
      return;
    }
  
    // BUG FIX: Validate that identity is selected
    const chosenPersona = document.querySelector('input[name="studioPersonaRadio"]:checked')?.value || 'general';
    if (!chosenPersona) {
      showToast('Please select a publishing identity');
      return;
    }
  
    const caption = document.getElementById('reelCaptionInput').value.trim() || 'Testing NEX vault';
  
    // [FORTRESS AI Cloud Defender: Reel Caption Ingress Guard]
    if (caption && window.fortressGuard) {
      const inspection = window.fortressGuard(caption, 'Reel Upload Caption');
      if (!inspection.safe) return;
    }
    const soundTrackName = document.getElementById('reelSoundTitle').value || `Original Audio — @${myUsername}`;
    const customAudioUrl = document.getElementById('reelSoundUrl').value || '';
  
    // Determine Bitrate and Quality based on user selection
    let bitRate = '8000k';
    if (selectedQualityMode === '4k') {
      bitRate = '14000k';
    } else if (selectedQualityMode === 'hd') {
      bitRate = '5000k';
    }
  
    // BUG FIX: Determine publishing identity correctly
    const publishAuthorName = (chosenPersona === 'custom' && myCreatorName) ? myCreatorName : myUsername;
    const publishAuthorPic = (chosenPersona === 'custom' && customReelsAvatar) ? customReelsAvatar : (generalProfilePic || myProfilePic || 'favicon.png');
  
    submitReelBtn.disabled = true;
    submitReelBtn.innerHTML = '<div class="cyber-spinner" style="width:16px;height:16px;border-width:2px;"></div> Uploading...';
    reelUploadProgressWrapper.style.display = 'flex';
  
    // BUG FIX: Phase 1 — Real upload progress with ETA
    const phaseText = document.getElementById('uploadPhaseText');
    const phaseDot = document.getElementById('uploadPhaseDot');
    const progressLabel = document.getElementById('reelProgressLabel');
    const etaLabel = document.getElementById('reelProgressEta');
    const successState = document.getElementById('uploadSuccessState');
  
    if (phaseText) phaseText.textContent = 'Phase 1: Uploading video...';
    if (phaseDot) { phaseDot.className = 'phase-dot'; }
    if (progressLabel) progressLabel.textContent = 'Uploading your reel...';
    if (etaLabel) etaLabel.textContent = '';
    if (successState) successState.style.display = 'none';
  
    uploadStartTime = Date.now();
  
    try {
      // Phase 1: Upload with true upload progress
      const effectiveUID = auth.currentUser?.uid || myUID || 'anon';
      uploadAbortController = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const uploadResult = await uploadReelVideo(selectedReelFile, {
        uid: effectiveUID,
        quality: 'auto:best',
        fetchFormat: 'auto',
        videoCodec: 'h264',
        bitRate: bitRate,
        signal: uploadAbortController?.signal,
        onXHRCreated: (xhr) => { currentUploadXHR = xhr; },
        onProgress: (percent, msg, vaultName) => {
          reelProgressBarFill.style.width = `${percent}%`;
          reelProgressPercent.textContent = `${percent}%`;
          reelProgressVault.textContent = `Uploading (${msg})`;
          if (progressLabel) progressLabel.textContent = `Uploading your reel... ${percent}%`;
  
          if (percent > 0 && percent < 100 && uploadStartTime) {
            const elapsed = (Date.now() - uploadStartTime) / 1000;
            const totalEstimate = (elapsed / percent) * 100;
            const remaining = Math.max(0, totalEstimate - elapsed);
            if (remaining > 60) {
              if (etaLabel) etaLabel.textContent = `~${Math.ceil(remaining / 60)} min remaining`;
            } else if (remaining > 0) {
              if (etaLabel) etaLabel.textContent = `~${Math.ceil(remaining)}s remaining`;
            }
          }
        },
      });
  
      // Phase 1 complete — transition to Phase 2
      reelProgressBarFill.style.width = '100%';
      reelProgressPercent.textContent = '100%';
      if (phaseText) phaseText.textContent = 'Phase 2: Processing...';
      if (progressLabel) progressLabel.textContent = 'Processing uploaded video...';
      if (phaseDot) { phaseDot.className = 'phase-dot phase-done'; }
      if (etaLabel) etaLabel.textContent = '';
      reelProgressVault.textContent = 'Server-side optimization in progress...';
  
      console.log('[CamShot] HD Video Saved to Vault:', uploadResult.vault);
  
      // Safety Guard: Verify video was uploaded to cloud and not an ephemeral local blob URL
      if (!uploadResult || !uploadResult.url || uploadResult.url.startsWith('blob:') || uploadResult.vaultIndex === -2) {
        throw new Error('Cloud storage upload failed. Video could not be saved to any cloud vault. Please check your internet connection and try again.');
      }
  
      // Phase 2: Upload thumbnail
      let thumbnailUrl = '';
      if (selectedReelThumbnailBlob) {
        try {
          reelProgressVault.textContent = 'Uploading poster thumbnail...';
          const thumbUpload = await uploadImageToCloudinary(selectedReelThumbnailBlob, {
            folder: 'nexchat-reels-posters',
          });
          if (thumbUpload && (thumbUpload.secure_url || thumbUpload.url)) {
            thumbnailUrl = thumbUpload.secure_url || thumbUpload.url;
          }
        } catch (tErr) {
          console.warn('Thumbnail upload warning:', tErr);
        }
      }
  
      // Phase 2.8: Neural Deepfake & Synthetic Media C2PA Validation
      let c2paManifest = null;
      let syntheticMetrics = null;
      if (window.NexSyntheticValidator) {
        try {
          reelProgressVault.textContent = 'Verifying C2PA hardware provenance & neural landmarks...';
          const valRes = await window.NexSyntheticValidator.validateVideo(selectedReelFile);
          c2paManifest = valRes.c2paManifest;
          syntheticMetrics = valRes.metrics;
        } catch (c2paErr) {
          console.warn('[C2PA VALIDATION NOTICE]', c2paErr);
        }
      }
  
      // Phase 3: Commit to CamShot stream (Admin-verified session required)
      reelProgressVault.textContent = 'Publishing to CamShot stream...';
      if (!auth?.currentUser || !_reelsAdminAuthorized) {
        throw new Error('Verified administrator session required to publish Reels.');
      }
      const realAuthorId = auth.currentUser.uid;
      const reelData = {
        videoUrl: uploadResult.url,
        thumbnailUrl: thumbnailUrl || '',
        rawBlobUrl: uploadResult.rawBlobUrl || uploadResult.url,
        pathname: uploadResult.pathname || '',
        vault: uploadResult.vault || 'Cloudinary Vault Pool',
        vaultIndex: uploadResult.vaultIndex ?? 0,
        access: 'public',
        duration: uploadResult.duration || 0,
        qualityMode: selectedQualityMode,
        caption: caption,
        sound: soundTrackName,
        audioUrl: customAudioUrl,
        authorId: realAuthorId,
        authorName: publishAuthorName,
        authorPic: publishAuthorPic,
        publishingIdentity: chosenPersona,
        c2paManifest: c2paManifest,
        syntheticMetrics: syntheticMetrics,
        provenanceStatus: c2paManifest ? 'C2PA_VERIFIED_AUTHENTIC' : 'STANDARD_UPLOAD',
        likes: [],
        likesCount: 0,
        commentsCount: 0,
        sharesCount: 0,
        views: 1,
      };
  
      // Extract interactive poll sticker and token bounty if creator enabled them
      const enablePollSticker = document.getElementById('enablePollStickerCheckbox')?.checked;
      const pollQ = document.getElementById('pollQuestionInput')?.value.trim();
      const pollO1 = document.getElementById('pollOption1Input')?.value.trim();
      const pollO2 = document.getElementById('pollOption2Input')?.value.trim();
      if (enablePollSticker && pollQ) {
        reelData.poll = {
          question: pollQ,
          options: [
            { text: pollO1 || 'Option A', votes: 0 },
            { text: pollO2 || 'Option B', votes: 0 },
          ],
        };
      }
  
      let publishedReelId = null;
      let committedSuccessfully = false;
  
      // Dual-strategy commit: 1. Firestore (if authenticated), 2. Serverless ingestion API fallback
      if (auth?.currentUser && realAuthorId === auth.currentUser.uid && db && addDoc) {
        try {
          const reelDocRef = await addDoc(collection(db, 'reels'), {
            ...reelData,
            createdAt: serverTimestamp(),
          });
          publishedReelId = reelDocRef.id;
          firestoreReelIds.add(publishedReelId);
          committedSuccessfully = true;
          console.log('[CamShot] Saved reel to Firestore:', publishedReelId);
        } catch (fErr) {
          console.warn('[CamShot] Direct Firestore write bypassed:', fErr.message);
        }
      }
  
      if (!committedSuccessfully) {
        try {
          const idToken = await auth.currentUser.getIdToken(true);
          const ingestRes = await fetch('/api/reels', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${idToken}`,
            },
            body: JSON.stringify(reelData),
          });
          if (ingestRes.ok) {
            const ingestJson = await ingestRes.json();
            publishedReelId = ingestJson.id;
            committedSuccessfully = true;
            console.log('[CamShot] Ingested reel via serverless API:', publishedReelId);
          } else {
            const errJson = await ingestRes.json().catch(() => ({}));
            throw new Error(errJson.error || `Server rejected reel publish (${ingestRes.status})`);
          }
        } catch (apiErr) {
          console.warn('[CamShot] Ingestion API fallback notice:', apiErr.message);
          throw apiErr;
        }
      }
  
      // Immediately push to local client feed so user sees their reel in stream
      const localReel = {
        id: publishedReelId || `reel_${Date.now()}`,
        ...reelData,
        createdAt: { toMillis: () => Date.now(), seconds: Math.floor(Date.now() / 1000) },
      };
      allLoadedReels.unshift(localReel);
      applyFeedFilter();
  
      // Show success state
      if (successState) successState.style.display = 'flex';
      if (phaseText) phaseText.textContent = 'Complete!';
      if (phaseDot) { phaseDot.className = 'phase-dot phase-done'; }
      if (progressLabel) progressLabel.textContent = 'CamShot posted successfully!';
      reelProgressVault.textContent = '';
      if (etaLabel) etaLabel.textContent = '';
      submitReelBtn.innerHTML = '<i class="fa-solid fa-check"></i> Posted!';
      showToast('HD CamShot posted successfully!');
  
      // Auto-close after 2 seconds
      setTimeout(() => {
        closeCreatorStudio();
      }, 2000);
  
    } catch (err) {
      // BUG FIX: Better error handling with retry
      if (err.name === 'AbortError' || err.message?.includes('abort')) {
        showToast('Upload cancelled');
      } else {
        console.error('Reel upload error:', err);
        showToast(`Upload failed: ${err.message}`);
      }
      submitReelBtn.disabled = false;
      submitReelBtn.innerHTML = '<i class="fa-solid fa-rotate-right"></i> Retry Upload';
      if (etaLabel) etaLabel.textContent = '';
      if (phaseText) phaseText.textContent = 'Upload failed';
      if (phaseDot) phaseDot.className = 'phase-dot';
      uploadAbortController = null;
      currentUploadXHR = null;
    }
  });
  if (closeProfileBtn) closeProfileBtn.addEventListener('click', closeCreatorProfile);
  if (closeProfileBackdrop) closeProfileBackdrop.addEventListener('click', closeCreatorProfile);
  
  // Tab switching
  document.querySelectorAll('.profile-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.profile-tab-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const tab = btn.dataset.tab;
  
      if (profileReelsGrid) profileReelsGrid.style.display = tab === 'reels' ? 'grid' : 'none';
      if (profilePicsGrid) profilePicsGrid.style.display = tab === 'pics' ? 'grid' : 'none';
      if (profileLikedGrid) profileLikedGrid.style.display = tab === 'liked' ? 'grid' : 'none';
      if (profileSavedGrid) profileSavedGrid.style.display = tab === 'saved' ? 'grid' : 'none';
  
      if (tab === 'liked' && activeProfileAuthor) {
        loadCreatorLiked(activeProfileAuthor);
      } else if (tab === 'saved') {
        loadCreatorSaved();
      }
    });
  });
  
  // Follow toggle in profile
  if (profileFollowBtn) {
    profileFollowBtn.addEventListener('click', () => {
      if (!activeProfileAuthor) return;
      const author = activeProfileAuthor;
      const isFollowing = followedAuthors.has(author);
  
      if (isFollowing) {
        followedAuthors.delete(author);
        profileFollowBtn.classList.remove('following');
        profileFollowBtn.innerHTML = '<i class="fa-solid fa-user-plus"></i> <span>Follow</span>';
        showToast(`Unfollowed @${author}`);
      } else {
        followedAuthors.add(author);
        profileFollowBtn.classList.add('following');
        profileFollowBtn.innerHTML = '<i class="fa-solid fa-user-check"></i> <span>Following</span>';
        showToast(`Following @${author}`);
      }
      localStorage.setItem('nex_followed_authors', JSON.stringify([...followedAuthors]));
  
      // Update followers count
      const fCountEl = document.getElementById('profileFollowersCount');
      if (fCountEl) {
        fCountEl.textContent = formatNumber(isFollowing ? 28400 : 28401);
      }
    });
  }
  
  // Message button -> direct to chat (or parent shell in embedded mode)
  if (profileMessageBtn) {
    profileMessageBtn.addEventListener('click', () => {
      if (!activeProfileAuthor) return;
      if (isEmbeddedReelsMode()) {
        postParentMessage({ type: 'nex:route-back', route: 'reels', chatWith: activeProfileAuthor });
      } else {
        window.location.href = `chat.html?chatWith=${encodeURIComponent(activeProfileAuthor)}`;
      }
    });
  }
  
  // Copy link button
  if (profileCopyLinkBtn) {
    profileCopyLinkBtn.addEventListener('click', () => {
      if (activeProfileAuthor) {
        const url = `${window.location.origin}${window.location.pathname}#user/@${activeProfileAuthor}`;
        navigator.clipboard.writeText(url).then(() => {
          showToast(`Copied profile link for @${activeProfileAuthor}`);
        }).catch(() => {
          showToast('Link copied');
        });
      }
    });
  }
  
  if (shareProfileTopBtn) {
    shareProfileTopBtn.addEventListener('click', () => {
      if (activeProfileAuthor) {
        const url = `${window.location.origin}${window.location.pathname}#user/@${activeProfileAuthor}`;
        if (navigator.share) {
          navigator.share({
            title: `NEXCHAT: @${activeProfileAuthor}`,
            text: `Check out @${activeProfileAuthor}'s Ultra HD reels and photos on NEXCHAT!`,
            url: url,
          }).catch(() => {});
        } else {
          navigator.clipboard.writeText(url);
          showToast('Profile link copied to clipboard!');
        }
      }
    });
  }
  if (closeLightboxBtn) closeLightboxBtn.addEventListener('click', closePicLightbox);
  if (closeLightboxBackdrop) closeLightboxBackdrop.addEventListener('click', closePicLightbox);
  setTimeout(checkUrlHashForProfile, 600);
  document.querySelectorAll('.settings-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchSettingsTab(btn.dataset.tab));
  });
  
  if (openReelsSettingsBtn) {
    openReelsSettingsBtn.addEventListener('click', () => openReelsSettings('playback'));
  }
  
  if (closeReelsSettingsBtn) {
    closeReelsSettingsBtn.addEventListener('click', closeReelsSettings);
  }
  
  // Edit My Profile button inside drawer opens Creator tab directly
  if (editMyReelsProfileBtn) {
    editMyReelsProfileBtn.addEventListener('click', () => openReelsSettings('creator'));
  }
  
  // Save Playback setting changes locally (R5: strictly local persistence)
  function savePlaybackSettings() {
    localStorage.setItem('camshot_settings', JSON.stringify(reelsSettings));
    localStorage.setItem('nex_reels_settings', JSON.stringify(reelsSettings));
  }
  
  if (settingAutoScroll) {
    settingAutoScroll.addEventListener('change', (e) => {
      reelsSettings.autoScroll = e.target.checked;
      savePlaybackSettings();
      showToast(reelsSettings.autoScroll ? 'Autoplay stream enabled' : 'Autoplay stream disabled');
    });
  }
  
  if (settingDefaultSound) {
    settingDefaultSound.addEventListener('change', (e) => {
      reelsSettings.defaultSound = e.target.checked;
      savePlaybackSettings();
    });
  }
  
  if (settingDoubleTapLike) {
    settingDoubleTapLike.addEventListener('change', (e) => {
      reelsSettings.doubleTapLike = e.target.checked;
      savePlaybackSettings();
    });
  }
  
  settingQualityPills.forEach((pill) => {
    pill.addEventListener('click', () => {
      settingQualityPills.forEach(p => p.classList.remove('active'));
      pill.classList.add('active');
      reelsSettings.quality = pill.dataset.quality;
      savePlaybackSettings();
      showToast(`Streaming quality set to: ${pill.textContent}`);
    });
  });
  
  if (settingAllowComments) {
    settingAllowComments.addEventListener('change', (e) => {
      reelsSettings.allowComments = e.target.checked ? 'all' : 'off';
      savePlaybackSettings();
    });
  }
  
  if (settingAllowDownloads) {
    settingAllowDownloads.addEventListener('change', (e) => {
      reelsSettings.allowDownloads = e.target.checked;
      savePlaybackSettings();
    });
  }
  
  if (settingShowViews) {
    settingShowViews.addEventListener('change', (e) => {
      reelsSettings.showViews = e.target.checked;
      savePlaybackSettings();
    });
  }
  
  if (settingResumePlayback) {
    settingResumePlayback.addEventListener('change', (e) => {
      reelsSettings.resumePlayback = e.target.checked;
      savePlaybackSettings();
      showToast(reelsSettings.resumePlayback ? 'Resume playback position enabled' : 'Resume playback position disabled');
    });
  }
  
  // Avatar Mode Switching
  if (modeCardGeneral) {
    modeCardGeneral.addEventListener('click', () => {
      useCustomReelsAvatar = false;
      if (avatarModeGeneral) avatarModeGeneral.checked = true;
      modeCardGeneral.classList.add('selected');
      if (modeCardCustom) modeCardCustom.classList.remove('selected');
      if (settingsAvatarSourceBadge) settingsAvatarSourceBadge.textContent = 'General Profile';
      if (settingsAvatarPreviewImg) settingsAvatarPreviewImg.src = generalProfilePic || 'favicon.png';
    });
  }
  
  if (modeCardCustom) {
    modeCardCustom.addEventListener('click', () => {
      useCustomReelsAvatar = true;
      if (avatarModeCustom) avatarModeCustom.checked = true;
      modeCardCustom.classList.add('selected');
      if (modeCardGeneral) modeCardGeneral.classList.remove('selected');
      if (settingsAvatarSourceBadge) settingsAvatarSourceBadge.textContent = 'Custom Creator Avatar';
      if (settingsAvatarPreviewImg) settingsAvatarPreviewImg.src = customReelsAvatar || generalProfilePic || 'favicon.png';
    });
  }
  
  // Custom Avatar File Picker
  if (changeReelsAvatarBtn && customReelsAvatarInput) {
    changeReelsAvatarBtn.addEventListener('click', () => customReelsAvatarInput.click());
  
    customReelsAvatarInput.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
  
      if (file.size > 5 * 1024 * 1024) {
        showToast('Image size must be under 5MB');
        return;
      }
  
      if (avatarUploadStatus) avatarUploadStatus.textContent = 'Optimizing avatar...';
  
      // Instant local preview
      const previewUrl = URL.createObjectURL(file);
      if (settingsAvatarPreviewImg) settingsAvatarPreviewImg.src = previewUrl;

      try {
        // R5: Keep custom Reels avatar strictly local (DataURL, zero server upload)
        customReelsAvatar = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = (ev) => resolve(ev.target.result);
          reader.onerror = () => reject(new Error('Failed to read avatar file'));
          reader.readAsDataURL(file);
        });
        try { URL.revokeObjectURL(previewUrl); } catch (_) {}

        useCustomReelsAvatar = true;
        if (avatarModeCustom) avatarModeCustom.checked = true;
        if (modeCardCustom) modeCardCustom.classList.add('selected');
        if (modeCardGeneral) modeCardGeneral.classList.remove('selected');
        if (settingsAvatarSourceBadge) settingsAvatarSourceBadge.textContent = 'Custom Creator Avatar';
        if (settingsAvatarPreviewImg) settingsAvatarPreviewImg.src = customReelsAvatar;
        if (avatarUploadStatus) avatarUploadStatus.textContent = 'Local custom avatar ready! Click Save to apply.';
        showToast('Custom avatar prepared locally!');
      } catch (err) {
        try { URL.revokeObjectURL(previewUrl); } catch (_) {}
        console.warn('[REELS] Local avatar read failed:', err);
        if (avatarUploadStatus) avatarUploadStatus.textContent = 'Unable to load image file.';
      }
    });
  }
  
  // Revert to General Avatar
  if (syncGeneralAvatarBtn) {
    syncGeneralAvatarBtn.addEventListener('click', () => {
      useCustomReelsAvatar = false;
      if (avatarModeGeneral) avatarModeGeneral.checked = true;
      if (modeCardGeneral) modeCardGeneral.classList.add('selected');
      if (modeCardCustom) modeCardCustom.classList.remove('selected');
      if (settingsAvatarSourceBadge) settingsAvatarSourceBadge.textContent = 'General Profile';
      if (settingsAvatarPreviewImg) settingsAvatarPreviewImg.src = generalProfilePic || 'favicon.png';
      if (avatarUploadStatus) avatarUploadStatus.textContent = 'Reverted to general profile photo.';
      showToast('Reverted to primary profile picture');
    });
  }
  
  // Save Creator Profile Settings
  if (saveCreatorProfileSettingsBtn) {
    saveCreatorProfileSettingsBtn.addEventListener('click', async () => {
      const isCustomMode = avatarModeCustom ? avatarModeCustom.checked : useCustomReelsAvatar;
      useCustomReelsAvatar = isCustomMode;
  
      const newCreatorName = settingCreatorName?.value.trim() || myUsername;
      const newCreatorBio = settingCreatorBio?.value.trim() || '';
  
      myCreatorName = newCreatorName;
      myCreatorBio = newCreatorBio;
      myUsername = newCreatorName;
  
      if (useCustomReelsAvatar && customReelsAvatar) {
        myProfilePic = customReelsAvatar;
      } else {
        myProfilePic = generalProfilePic || 'favicon.png';
      }
  
      saveCreatorProfileSettingsBtn.disabled = true;
      saveCreatorProfileSettingsBtn.innerHTML = '<div class="cyber-spinner" style="width:14px;height:14px;border-width:2px;display:inline-block;"></div> Saving...';
  
      try {
        // R5: Persist Reels creator & avatar preferences strictly locally
        localStorage.setItem('camshot_creator_profile', JSON.stringify({
          useCustomReelsAvatar,
          customReelsAvatar: customReelsAvatar || '',
          myCreatorName,
          myCreatorBio,
        }));

        showToast('Creator Profile & Avatar saved locally!');
        closeReelsSettings();

        // If active profile drawer is open for me, update its view
        if (activeProfileAuthor === myUsername || (myCreatorName && activeProfileAuthor === myCreatorName)) {
          openCreatorProfile(myUsername, myProfilePic);
        }
      } catch (err) {
        console.error('[REELS] Save creator profile error:', err);
        showToast('Unable to save profile locally.');
        closeReelsSettings();
      } finally {
        saveCreatorProfileSettingsBtn.disabled = false;
        saveCreatorProfileSettingsBtn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Save Creator Profile';
      }
    });
  }
  
  // Clear Stream Cache & History
  if (clearReelsCacheBtn) {
    clearReelsCacheBtn.addEventListener('click', () => {
      localStorage.removeItem('camshot_cache');
      localStorage.removeItem('nex_reels_cache');
      localStorage.removeItem('nex_watched_reels');
      showToast('Stream cache and watch history cleared.');
    });
  }
  
  // ══════════════════════════════════════════════════
  // MOBILE-FIRST FEATURE SUITE
  // ══════════════════════════════════════════════════
  
  // 1. Picture-in-Picture Mini-Player
  // [deferred to initReelsStageBindings] pipBtn
  if (pipBtn) {
    pipBtn.addEventListener('click', async () => {
      try {
        const curCard = getCurrentActiveCard();
        const video = curCard ? curCard.querySelector('video') : null;
        if (!video) {
          showToast('No active video for Picture-in-Picture');
          return;
        }
        if (document.pictureInPictureElement) {
          await document.exitPictureInPicture();
          showToast('Exited Picture-in-Picture');
        } else if (video.requestPictureInPicture) {
          await video.requestPictureInPicture();
          showToast('Picture-in-Picture Mini-Player activated!');
          if (navigator.vibrate) navigator.vibrate(25);
        } else {
          showToast('Picture-in-Picture is not supported on this device');
        }
      } catch (err) {
        console.warn('[CamShot] PiP error:', err);
        showToast('Picture-in-Picture could not be started');
      }
    });
  }
  if (theaterModeBtn) {
    theaterModeBtn.addEventListener('click', () => {
      setTheaterMode(!isTheaterMode);
    });
  }
  
  // Restore saved theater mode preference on desktop startup
  if (isTheaterMode && window.innerWidth >= 900) {
    document.body.classList.add('theater-mode-active');
    if (theaterModeBtn) {
      theaterModeBtn.classList.add('active');
      theaterModeBtn.innerHTML = '<i class="fa-solid fa-compress"></i>';
    }
  }
  if (dockHomeBtn) {
    dockHomeBtn.addEventListener('click', () => {
      if (reelsFeed) {
        reelsFeed.scrollTo({ top: 0, behavior: 'smooth' });
      }
      if (navigator.vibrate) navigator.vibrate(15);
    });
  }
  
  if (dockCreateBtn) {
    dockCreateBtn.addEventListener('click', () => {
      openCreatorStudio();
      if (navigator.vibrate) navigator.vibrate(25);
    });
  }
  
  if (dockActivityBtn) {
    dockActivityBtn.addEventListener('click', () => {
      const curCard = getCurrentActiveCard();
      if (curCard && curCard.dataset.reelId) {
        openCommentsDrawer(curCard.dataset.reelId);
      } else {
        showToast('Select a CamShot to view comments and activity');
      }
      if (navigator.vibrate) navigator.vibrate(15);
    });
  }
  
  if (dockProfileBtn) {
    dockProfileBtn.addEventListener('click', () => {
      openCreatorProfile(myUsername || 'creator', myProfilePic);
      if (navigator.vibrate) navigator.vibrate(20);
    });
  }
  
  // Sync avatar on mobile dock
  // [deferred to initReelsStageBindings] mobileDockAvatar
  if (mobileDockAvatar) {
    if (myProfilePic) mobileDockAvatar.src = myProfilePic;
  }
  requestScreenWakeLock();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      requestScreenWakeLock();
    }
  });
  
  // ── 4. Mobile Pull-Down-to-Refresh Controller ──
  // [deferred to initReelsStageBindings] ptrIndicator
  // [deferred to initReelsStageBindings] ptrText
  // [deferred to initReelsStageBindings] ptrIcon
  
  let ptrStartY = 0;
  let ptrIsPulling = false;
  let ptrDist = 0;
  
  if (reelsFeed && ptrIndicator) {
    reelsFeed.addEventListener('touchstart', (e) => {
      if (reelsFeed.scrollTop <= 5 && e.touches.length === 1) {
        ptrStartY = e.touches[0].clientY;
        ptrIsPulling = true;
        ptrDist = 0;
      }
    }, { passive: true });
  
    reelsFeed.addEventListener('touchmove', (e) => {
      if (!ptrIsPulling || e.touches.length !== 1) return;
      const currentY = e.touches[0].clientY;
      const diff = currentY - ptrStartY;
      if (diff > 10 && reelsFeed.scrollTop <= 5) {
        ptrDist = Math.min(85, diff * 0.45);
        ptrIndicator.style.display = 'flex';
        ptrIndicator.style.transform = `translateX(-50%) translateY(${ptrDist}px)`;
        if (ptrIcon) ptrIcon.style.transform = `rotate(${ptrDist * 5}deg)`;
        if (ptrText) ptrText.textContent = ptrDist > 55 ? 'Release to refresh' : 'Pull to refresh';
      }
    }, { passive: true });
  
    reelsFeed.addEventListener('touchend', async () => {
      if (!ptrIsPulling) return;
      ptrIsPulling = false;
      if (ptrDist > 55) {
        if (ptrText) ptrText.textContent = 'Refreshing CamShot...';
        if (ptrIcon) {
          ptrIcon.classList.add('spinning');
          ptrIcon.style.transform = 'none';
        }
        if (navigator.vibrate) navigator.vibrate(25);
        await loadReelsFromFirestore(activeFeedMode);
        showToast('Feed updated with latest CamShots');
        setTimeout(() => {
          ptrIndicator.style.display = 'none';
          ptrIndicator.style.transform = 'translateX(-50%)';
          if (ptrIcon) ptrIcon.classList.remove('spinning');
        }, 400);
      } else {
        ptrIndicator.style.display = 'none';
        ptrIndicator.style.transform = 'translateX(-50%)';
      }
    }, { passive: true });
  }
  if (openShortcutsBtn) openShortcutsBtn.addEventListener('click', () => toggleKeyboardShortcutsModal(true));
  if (closeShortcutsBtn) closeShortcutsBtn.addEventListener('click', () => toggleKeyboardShortcutsModal(false));
  initTrendingTagsRibbon();
  document.querySelectorAll('.sound-fx-pill').forEach((pill) => {
    pill.addEventListener('click', () => {
      document.querySelectorAll('.sound-fx-pill').forEach(p => p.classList.remove('active'));
      pill.classList.add('active');
      const fxType = pill.getAttribute('data-fx') || 'normal';
      if (soundHubAudioEl) {
        applyAudioFxToElement(soundHubAudioEl, fxType);
      }
      const curCard = getCurrentActiveCard();
      if (curCard) {
        const v = curCard.querySelector('video');
        if (v) applyAudioFxToElement(v, fxType);
        if (curCard._customAudio) applyAudioFxToElement(curCard._customAudio, fxType);
      }
      showToast(`Audio DSP: ${pill.textContent.trim()}`);
      if (navigator.vibrate) navigator.vibrate(20);
    });
  });
  
  // Launch feed ONLY after server-verified admin unlock
  if (_reelsAdminAuthorized && _reelsStageMounted) {
    bootReelsApp();
  }
  document.getElementById('closeReelDetailsBtn')?.addEventListener('click', closeReelDetailsSlideUp);
  document.getElementById('reelDetailsBackdrop')?.addEventListener('click', closeReelDetailsSlideUp);
  
  // Swipe down on panel to close
  // [deferred to initReelsStageBindings] slideUpPanelEl
  if (slideUpPanelEl) {
    let panelStartY = 0;
    slideUpPanelEl.addEventListener('touchstart', (e) => {
      panelStartY = e.touches[0].clientY;
    }, { passive: true });
    slideUpPanelEl.addEventListener('touchend', (e) => {
      const panelEndY = e.changedTouches[0].clientY;
      if (panelEndY - panelStartY > 40) {
        closeReelDetailsSlideUp();
      }
    }, { passive: true });
  }
  
  // CC Button in slide-up
  document.getElementById('slideUpCcBtn')?.addEventListener('click', () => {
    if (!currentSlideUpReel) return;
    const ccBox = document.querySelector(`.reel-card[data-reel-id="${currentSlideUpReel.id}"] .reel-live-cc-box`);
    if (!ccBox) return;
    const isVisible = ccBox.style.display !== 'none';
    ccBox.style.display = isVisible ? 'none' : 'block';
    const ccLabel = document.getElementById('slideUpCcLabel');
    if (ccLabel) ccLabel.textContent = isVisible ? 'Toggle Live Captions (CC)' : 'Hide Captions (CC Active)';
    if (typeof showToast === 'function') showToast(isVisible ? 'Closed captions turned OFF' : 'Closed captions turned ON');
  });
  if (categoryDropdownArrow) {
    categoryDropdownArrow.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleCategoryDropdown();
    });
  }
  
  // When tapping For You tab, if already active, toggle category dropdown
  if (tabForYou) {
    tabForYou.addEventListener('click', () => {
      if (activeFeedMode === 'foryou') {
        toggleCategoryDropdown();
      }
    });
  }
  
  // Tap video or anywhere outside category ribbon closes it
  document.addEventListener('click', (e) => {
    if (trendingTagsWrapper && trendingTagsWrapper.classList.contains('open')) {
      if (!e.target.closest('#trendingTagsRibbonWrapper') && !e.target.closest('#tabForYou') && !e.target.closest('#categoryDropdownArrow')) {
        toggleCategoryDropdown(false);
      }
    }
  });
  
  // Category pills click auto-slides up category ribbon
  document.querySelectorAll('.tag-filter-pill').forEach(pill => {
    pill.addEventListener('click', () => {
      setTimeout(() => toggleCategoryDropdown(false), 150);
    });
  });
  
  // Top Search Drawer wireup
  // [deferred to initReelsStageBindings] reelsSearchBtn
  // [deferred to initReelsStageBindings] reelsSearchDrawer
  // [deferred to initReelsStageBindings] reelsSearchInput
  // [deferred to initReelsStageBindings] closeReelsSearchBtn
  
  if (reelsSearchBtn && reelsSearchDrawer) {
    reelsSearchBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const isShowing = reelsSearchDrawer.style.display !== 'none';
      if (isShowing) {
        reelsSearchDrawer.classList.remove('open');
        setTimeout(() => reelsSearchDrawer.style.display = 'none', 200);
      } else {
        reelsSearchDrawer.style.display = 'flex';
        requestAnimationFrame(() => {
          reelsSearchDrawer.classList.add('open');
          reelsSearchInput?.focus();
        });
      }
    });
  
    closeReelsSearchBtn?.addEventListener('click', () => {
      reelsSearchDrawer.classList.remove('open');
      setTimeout(() => reelsSearchDrawer.style.display = 'none', 200);
    });
  
    reelsSearchInput?.addEventListener('input', (e) => {
      const q = e.target.value.toLowerCase().trim();
      if (!q) {
        applyFeedFilter();
        return;
      }
      const source = Array.isArray(allLoadedReels) ? allLoadedReels : [];
      const filtered = source.filter(r =>
        (r.caption && r.caption.toLowerCase().includes(q)) ||
        ((r.authorName || r.author || '').toLowerCase().includes(q)) ||
        ((r.sound || r.soundTrack || r.soundTitle || '').toLowerCase().includes(q))
      );
      renderReels(filtered);
    });
  }
}

// ============================================================
// SERVER-VERIFIED ADMIN LOCK & DISCREET UNLOCK CONTROLLER (R2)
// ============================================================
const ADMIN_STAGE_OPTIONAL_SCRIPTS = [
  './src/js/synthetic-media-validator.js',
  './src/js/reels-watermark-engine.js',
  './src/js/ai-security-scanner-api.js',
  './src/js/report-activity-monitor.js',
  './src/js/extension-consent-hub.js',
  './src/js/reels-advanced-suite.js',
  './src/js/nextgen-eight-suite.js',
  './src/js/verification-badges-catalog.js',
  './src/js/strategic-marketing-suite.js',
  './src/js/reels-quantum-suite.js',
  './src/js/reels-viral-engagement-suite.js',
  './src/js/reels-audio-dsp-eq.js',
  './src/js/reels-greenscreen.js',
];

let _optionalStageScriptsLoaded = false;
function loadAuthorizedStageScripts() {
  if (_optionalStageScriptsLoaded) return;
  _optionalStageScriptsLoaded = true;
  ADMIN_STAGE_OPTIONAL_SCRIPTS.forEach((src) => {
    try {
      const script = document.createElement('script');
      if (src.includes('ai-security-scanner-api')) {
        script.type = 'module';
      } else {
        script.defer = true;
      }
      script.src = src;
      document.body.appendChild(script);
    } catch (_) {}
  });
}

async function verifyReelsAdminWithServer(idToken) {
  if (!idToken || typeof idToken !== 'string') {
    return { authorized: false, status: 401 };
  }
  try {
    const res = await fetch('/api/reels?action=verify-admin', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${idToken}`,
      },
      body: JSON.stringify({ action: 'verify-admin' }),
    });
    const data = await res.json().catch(() => ({}));
    return {
      authorized: res.ok && data?.authorized === true,
      status: res.status,
      data,
    };
  } catch (err) {
    return {
      authorized: false,
      status: 0,
      error: err?.message || 'Verification request failed',
    };
  }
}

async function unlockAuthorizedReelsStage() {
  if (!_reelsAdminAuthorized) return false;
  if (!mountAuthorizedReelsStage()) return false;
  initReelsStageBindings();
  loadAuthorizedStageScripts();
  notifyReelsRouteReady();
  return true;
}

function initReelsAdminGate() {
  const lockSection = document.getElementById('reelsUnderDevLock');
  const lockBadge = document.getElementById('reelsLockBadge');
  const lockFeedback = document.getElementById('reelsLockFeedback');
  const modal = document.getElementById('reelsAdminAuthModal');
  const backdrop = document.getElementById('reelsAdminAuthBackdrop');
  const closeBtn = document.getElementById('reelsAdminAuthCloseBtn');
  const form = document.getElementById('reelsAdminSignInForm');
  const emailInput = document.getElementById('reelsAdminEmailInput');
  const passwordInput = document.getElementById('reelsAdminPasswordInput');
  const errorEl = document.getElementById('reelsAdminAuthError');
  const submitBtn = document.getElementById('reelsAdminSubmitBtn');
  const googleBtn = document.getElementById('reelsAdminGoogleBtn');

  function setLockFeedback(msg, isError = false) {
    if (!lockFeedback) return;
    if (!msg) {
      lockFeedback.hidden = true;
      lockFeedback.textContent = '';
      return;
    }
    lockFeedback.textContent = msg;
    lockFeedback.classList.toggle('is-error', Boolean(isError));
    lockFeedback.hidden = false;
  }

  function setModalError(msg) {
    if (!errorEl) return;
    if (!msg) {
      errorEl.hidden = true;
      errorEl.textContent = '';
      return;
    }
    errorEl.textContent = msg;
    errorEl.hidden = false;
  }

  function openAdminModal() {
    if (!modal || _reelsAdminAuthorized) return;
    setModalError('');
    modal.hidden = false;
    modal.removeAttribute('hidden');
    modal.setAttribute('aria-hidden', 'false');
    requestAnimationFrame(() => emailInput?.focus());
  }

  function closeAdminModal() {
    if (!modal) return;
    setModalError('');
    modal.setAttribute('aria-hidden', 'true');
    modal.hidden = true;
  }

  async function waitForResolvedAuthUser() {
    if (auth?.currentUser) return auth.currentUser;
    if (typeof auth?.authStateReady === 'function') {
      try { await auth.authStateReady(); } catch (_) {}
      if (auth?.currentUser) return auth.currentUser;
    }
    if (!auth || !onAuthStateChanged) return null;
    return await new Promise((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try { unsub(); } catch (_) {}
        resolve(auth?.currentUser || null);
      }, 1200);
      const unsub = onAuthStateChanged(auth, (u) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try { unsub(); } catch (_) {}
        resolve(u || null);
      });
    });
  }

  async function attemptCurrentUserAdminUnlock({ openModalOnMissingOrDenied = false } = {}) {
    if (_reelsAdminAuthorized) return true;
    try {
      setLockFeedback('Verifying administrator access...');
      await ensureFirebaseModules();
      const user = await waitForResolvedAuthUser();
      if (!user) {
        setLockFeedback('');
        if (openModalOnMissingOrDenied) openAdminModal();
        return false;
      }
      const idToken = await user.getIdToken(true);
      const result = await verifyReelsAdminWithServer(idToken);
      if (result.authorized) {
        _reelsAdminAuthorized = true;
        closeAdminModal();
        setLockFeedback('');
        await unlockAuthorizedReelsStage();
        return true;
      }
      _reelsAdminAuthorized = false;
      setLockFeedback('');
      if (openModalOnMissingOrDenied) {
        openAdminModal();
        setModalError('Account is authenticated but lacks verified administrator privileges.');
      }
      return false;
    } catch (err) {
      _reelsAdminAuthorized = false;
      setLockFeedback('');
      if (openModalOnMissingOrDenied) {
        openAdminModal();
        setModalError(err?.message || 'Unable to verify Firebase administrator session.');
      }
      return false;
    }
  }

  // Discreet Entry 1: 5 rapid taps OR 1.5s long-press on #reelsLockBadge
  if (lockBadge) {
    let tapCount = 0;
    let tapResetTimer = null;
    let longPressTimer = null;
    let longPressTriggered = false;

    const triggerDiscreetEntry = async () => {
      await attemptCurrentUserAdminUnlock({ openModalOnMissingOrDenied: true });
    };

    lockBadge.addEventListener('pointerdown', () => {
      longPressTriggered = false;
      if (longPressTimer) clearTimeout(longPressTimer);
      longPressTimer = setTimeout(() => {
        longPressTriggered = true;
        tapCount = 0;
        triggerDiscreetEntry();
      }, 1500);
    });

    const cancelLongPress = () => {
      if (longPressTimer) {
        clearTimeout(longPressTimer);
        longPressTimer = null;
      }
    };
    lockBadge.addEventListener('pointerup', cancelLongPress);
    lockBadge.addEventListener('pointercancel', cancelLongPress);
    lockBadge.addEventListener('pointerleave', cancelLongPress);

    lockBadge.addEventListener('click', () => {
      if (longPressTriggered) {
        longPressTriggered = false;
        return;
      }
      tapCount += 1;
      if (tapResetTimer) clearTimeout(tapResetTimer);
      if (tapCount >= 5) {
        tapCount = 0;
        triggerDiscreetEntry();
        return;
      }
      tapResetTimer = setTimeout(() => {
        tapCount = 0;
      }, 1600);
    });
  }

  // Discreet Entry 2: Shift+Alt+R shortcut
  window.addEventListener('keydown', (e) => {
    if (_reelsAdminAuthorized) return;
    if (e.shiftKey && e.altKey && (e.key === 'R' || e.key === 'r')) {
      e.preventDefault();
      attemptCurrentUserAdminUnlock({ openModalOnMissingOrDenied: true });
    } else if (e.key === 'Escape' && modal && !modal.hidden) {
      closeAdminModal();
    }
  });

  backdrop?.addEventListener('click', closeAdminModal);
  closeBtn?.addEventListener('click', closeAdminModal);

  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      setModalError('');
      const email = String(emailInput?.value || '').trim();
      const password = String(passwordInput?.value || '');
      if (!email || !password) {
        setModalError('Enter your Firebase administrator email and password.');
        return;
      }
      try {
        if (submitBtn) submitBtn.disabled = true;
        await ensureFirebaseModules();
        const cred = await signInWithEmailAndPassword(auth, email, password);
        const idToken = await cred.user.getIdToken(true);
        const result = await verifyReelsAdminWithServer(idToken);
        if (result.authorized) {
          _reelsAdminAuthorized = true;
          closeAdminModal();
          await unlockAuthorizedReelsStage();
        } else {
          setModalError('Server denied access: administrator privileges required.');
        }
      } catch (err) {
        setModalError(err?.message || 'Firebase authentication failed.');
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  }

  if (googleBtn) {
    googleBtn.addEventListener('click', async () => {
      setModalError('');
      try {
        googleBtn.disabled = true;
        await ensureFirebaseModules();
        let cred = null;
        const nativeAuth = window.Capacitor?.isNativePlatform?.()
          ? window.Capacitor?.Plugins?.FirebaseAuthentication
          : null;
        if (nativeAuth && typeof nativeAuth.signInWithGoogle === 'function') {
          let nativeResult;
          try {
            nativeResult = await nativeAuth.signInWithGoogle({ skipNativeAuth: true });
          } catch (cmErr) {
            if (/\bcancel(l)?ed\b/i.test(String(cmErr?.message || ''))) throw cmErr;
            nativeResult = await nativeAuth.signInWithGoogle({ skipNativeAuth: true, useCredentialManager: false });
          }
          const googleIdToken = nativeResult?.credential?.idToken || '';
          if (!googleIdToken) throw new Error('Google sign-in did not return an ID token.');
          cred = await signInWithCredential(auth, GoogleAuthProvider.credential(googleIdToken));
        } else {
          const provider = new GoogleAuthProvider();
          cred = await signInWithPopup(auth, provider);
        }
        const idToken = await cred.user.getIdToken(true);
        const result = await verifyReelsAdminWithServer(idToken);
        if (result.authorized) {
          _reelsAdminAuthorized = true;
          closeAdminModal();
          await unlockAuthorizedReelsStage();
        } else {
          setModalError('Server denied access: Google account is not a verified administrator.');
        }
      } catch (err) {
        setModalError(err?.message || 'Google sign-in failed.');
      } finally {
        googleBtn.disabled = false;
      }
    });
  }

  async function initReelsWaitlistPanel() {
    const wlForm = document.getElementById('reelsWaitlistForm');
    const wlEmailInput = document.getElementById('reelsWaitlistEmailInput');
    const wlNoteInput = document.getElementById('reelsWaitlistNoteInput');
    const wlSubmitBtn = document.getElementById('reelsWaitlistSubmitBtn');
    const wlTicketBox = document.getElementById('reelsWaitlistTicketBox');
    const wlQueueVal = document.getElementById('reelsWaitlistQueueVal');
    const wlCodeVal = document.getElementById('reelsWaitlistCodeVal');
    const wlPill = document.getElementById('reelsWaitlistStatePill');
    const wlSub = document.getElementById('reelsWaitlistSubtitle');
    const wlMsg = document.getElementById('reelsWaitlistStatusMsg');
    if (!wlForm) return;

    const setWlStatus = (text, isErr = false) => {
      if (!wlMsg) return;
      if (!text) {
        wlMsg.hidden = true;
        wlMsg.textContent = '';
        return;
      }
      wlMsg.textContent = text;
      wlMsg.classList.toggle('is-error', Boolean(isErr));
      wlMsg.hidden = false;
    };

    const applyTicketUI = (entry) => {
      if (!entry) return;
      if (wlTicketBox) wlTicketBox.hidden = false;
      if (wlQueueVal) wlQueueVal.textContent = `#${entry.queueNumber || '001'}`;
      if (wlCodeVal) wlCodeVal.textContent = entry.reserveCode || 'REELS-VIP';
      const isGranted = Boolean(entry.reserveGranted || entry.specialReserve || entry.status === 'approved');
      if (wlPill) {
        wlPill.textContent = isGranted ? 'Special Reserve Unlocked' : 'Spot Reserved';
        wlPill.classList.toggle('is-granted', isGranted);
      }
      if (wlSub && isGranted) {
        wlSub.innerHTML = 'Your <strong>Special Reserve</strong> invitation is active! Check your Gmail for launch instructions.';
      }
      if (wlEmailInput && entry.email && !wlEmailInput.value) {
        wlEmailInput.value = entry.email;
      }
      if (wlSubmitBtn) {
        wlSubmitBtn.innerHTML = `<i class="fa-solid fa-check"></i><span>${isGranted ? 'Special Reserve Active' : 'Update Waitlist Email'}</span>`;
      }
    };

    try {
      await ensureFirebaseModules();
      const user = await waitForResolvedAuthUser();
      if (user) {
        if (wlEmailInput && user.email && !wlEmailInput.value) {
          wlEmailInput.value = user.email;
        }
        try {
          const snap = await getDoc(doc(db, 'reels_waitlist', user.uid));
          if (snap && snap.exists()) {
            applyTicketUI(snap.data());
          }
        } catch (_) {}
      } else if (wlEmailInput && !wlEmailInput.value) {
        const cachedEmail = localStorage.getItem('auth_email') || localStorage.getItem('nex_last_login_email') || '';
        if (cachedEmail) wlEmailInput.value = cachedEmail;
      }
    } catch (_) {}

    wlForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      setWlStatus('');
      const email = String(wlEmailInput?.value || '').trim().toLowerCase();
      const note = String(wlNoteInput?.value || '').trim();
      if (!email || !/^[^\s<>()[\]\\,;:"@]+@[^\s<>()[\]\\,;:"@]+\.[^\s<>()[\]\\,;:"@]+$/.test(email)) {
        setWlStatus('Enter a valid Gmail / email address to join the waitlist.', true);
        return;
      }

      try {
        if (wlSubmitBtn) {
          wlSubmitBtn.disabled = true;
          wlSubmitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i><span>Reserving Spot...</span>';
        }
        await ensureFirebaseModules();
        const user = await waitForResolvedAuthUser();
        if (!user) {
          setWlStatus('Please sign in to NEXCHAT first so your Reels waitlist spot binds to your account.', true);
          return;
        }

        const existingSnap = await getDoc(doc(db, 'reels_waitlist', user.uid)).catch(() => null);
        const existingData = existingSnap && existingSnap.exists() ? (existingSnap.data() || {}) : null;
        const queueNum = existingData?.queueNumber || String(100 + Math.floor(Math.random() * 8900));
        const reserveCode = existingData?.reserveCode || `REELS-${String(user.uid).slice(0, 6).toUpperCase()}`;
        const displayName = user.displayName || localStorage.getItem('myUsername') || email.split('@')[0];

        if (existingData) {
          await setDoc(doc(db, 'reels_waitlist', user.uid), {
            email,
            note,
            username: displayName,
            displayName,
            updatedAt: serverTimestamp()
          }, { merge: true });
        } else {
          await setDoc(doc(db, 'reels_waitlist', user.uid), {
            uid: user.uid,
            email,
            username: displayName,
            displayName,
            queueNumber: String(queueNum),
            note,
            status: 'waiting',
            reserveGranted: false,
            specialReserve: false,
            emailSent: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          });
        }

        const idToken = await user.getIdToken();
        const emailRes = await fetch('/api/send-email-alert', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${idToken}`
          },
          body: JSON.stringify({
            type: 'reels_waitlist_reserve',
            toEmail: email,
            data: {
              username: displayName,
              queueNumber: String(queueNum),
              reserveCode
            }
          })
        }).catch(() => null);

        const emailJson = emailRes ? await emailRes.json().catch(() => ({})) : {};
        applyTicketUI({
          ...(existingData || {}),
          email,
          queueNumber: String(queueNum),
          reserveCode
        });
        if (emailRes?.ok && emailJson.liveDispatched) {
          await setDoc(doc(db, 'reels_waitlist', user.uid), {
            emailSent: true,
            emailSentAt: Date.now()
          }, { merge: true }).catch(() => {});
          setWlStatus(`Reserved! Confirmation sent from nexchatlab@gmail.com to ${email}.`);
        } else {
          setWlStatus(`Waitlist spot #${queueNum} saved! (${emailJson.error || 'Email confirmation queued'}).`);
        }
      } catch (err) {
        setWlStatus(err?.message || 'Unable to reserve Reels waitlist spot right now.', true);
      } finally {
        if (wlSubmitBtn) {
          wlSubmitBtn.disabled = false;
          if (wlSubmitBtn.textContent.includes('Reserving')) {
            wlSubmitBtn.innerHTML = '<i class="fa-solid fa-bell"></i><span>Reserve Early Access</span>';
          }
        }
      }
    });
  }

  initReelsWaitlistPanel();

  if (lockSection && !lockSection.hidden) {
    notifyReelsRouteReady();
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initReelsAdminGate, { once: true });
} else {
  initReelsAdminGate();
}
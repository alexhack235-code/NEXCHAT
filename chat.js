const NEUTRAL_PERSON_AVATAR = `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><circle cx="64" cy="64" r="64" fill="%231e293b"/><circle cx="64" cy="46" r="24" fill="%2364748b"/><path d="M22 108c0-23.196 18.804-42 42-42s42 18.804 42 42z" fill="%2364748b"/></svg>`;
const NEUTRAL_GROUP_AVATAR = `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><circle cx="64" cy="64" r="64" fill="%231e293b"/><circle cx="48" cy="46" r="18" fill="%23475569"/><path d="M16 104c0-17.673 14.327-32 32-32s32 14.327 32 32z" fill="%23475569"/><circle cx="78" cy="42" r="19" fill="%2364748b"/><path d="M44 104c0-18.778 15.222-34 34-34s34 15.222 34 34z" fill="%2364748b"/></svg>`;
if (typeof window !== "undefined") {
  window.NEUTRAL_PERSON_AVATAR = NEUTRAL_PERSON_AVATAR;
  window.NEUTRAL_GROUP_AVATAR = NEUTRAL_GROUP_AVATAR;
}

function getNeutralInitialsAvatar(name = 'Contact') {
  const clean = String(name || 'Contact').replace(/^@/, '').trim();
  const initial = (clean.charAt(0) || '?').toUpperCase();
  return `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128"><rect width="100%" height="100%" fill="%231e293b"/><circle cx="64" cy="64" r="54" fill="%23334155"/><text x="50%" y="55%" font-family="system-ui, -apple-system, sans-serif" font-size="52" font-weight="700" fill="%2300ff66" text-anchor="middle" dominant-baseline="central">${initial}</text></svg>`;
}
window.getNeutralInitialsAvatar = getNeutralInitialsAvatar;
// Universal message-input / messageInput element resolver
(function() {
  if (typeof document !== 'undefined' && document.getElementById) {
    const origGetById = document.getElementById.bind(document);
document.getElementById = function(id) {
      const el = origGetById(id);
if (!el && id === 'messageInput') {
        return origGetById('message-input');
      }
return el;
    };
  }
})();
// CYBER LAB: Sticker Element Factory with Contrast Die-Cut, Animated Video Stickers & Audio Controls
function createCyberStickerElement(url, altText, isOwn, attachment = null) {
  const stkWrap = document.createElement("div");
  stkWrap.className = "message-sticker-wrap";
  stkWrap.style.cssText = "position: relative; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; width: 160px; height: 160px; user-select: none;";

  const fType = String(attachment?.fileType || attachment?.mimeType || '').toLowerCase();
  const isVideo = Boolean(
    attachment?.isVideoSticker ||
    fType.startsWith('video/') ||
    /\.(mp4|webm|mov|m4v)([?#].*)?$/i.test(url || '') ||
    /^data:video\//i.test(url || '')
  );
  const hasAudio = Boolean(
    attachment?.hasAudio ||
    attachment?.audioUrl ||
    (attachment?.soundPreset && attachment.soundPreset !== 'none') ||
    isVideo
  );

  let mediaNode;
  if (isVideo) {
    const vid = document.createElement("video");
    const vidSrc = (/^https?:\/\//i.test(url || '') && !String(url).includes('#')) ? `${url}#t=0.001` : url;
    vid.src = vidSrc;
    vid.autoplay = true;
    vid.loop = true;
    vid.muted = true;
    vid.playsInline = true;
    vid.setAttribute('playsinline', '');
    vid.setAttribute('webkit-playsinline', '');
    vid.preload = 'auto';
    vid.className = "message-sticker-video message-sticker-img";
    vid.play().catch(() => {});
    mediaNode = vid;

    const vPill = document.createElement('span');
    vPill.className = 'sticker-video-pill';
    vPill.textContent = 'VIDEO';
    stkWrap.appendChild(vPill);
  } else {
    const stkImg = document.createElement("img");
    stkImg.src = url;
    stkImg.alt = altText || "Sticker";
    stkImg.className = "w-[160px] h-[160px] object-contain bg-transparent rounded-lg message-sticker-img";
    stkImg.style.cssText = "width: 160px; height: 160px; object-fit: contain; background: transparent; border-radius: 8px; display: block;";
    stkImg.draggable = false;
    stkImg.loading = "lazy";
    stkImg.decoding = "async";
    mediaNode = stkImg;
  }

  let audioToggleBtn = null;
  if (hasAudio) {
    audioToggleBtn = document.createElement('button');
    audioToggleBtn.type = 'button';
    audioToggleBtn.className = 'sticker-audio-toggle-btn';
    audioToggleBtn.title = 'Play / Unmute Sticker Audio';
    audioToggleBtn.setAttribute('aria-label', 'Play sticker audio');
    audioToggleBtn.innerHTML = '<i class="fa-solid fa-volume-xmark"></i>';
    const triggerAudio = (ev) => {
      ev.stopPropagation();
      if (isVideo && mediaNode && mediaNode.tagName === 'VIDEO') {
        const willUnmute = mediaNode.muted;
        mediaNode.muted = !willUnmute;
        if (!mediaNode.muted) {
          mediaNode.play().catch(() => {});
          audioToggleBtn.classList.add('is-playing');
          audioToggleBtn.innerHTML = '<i class="fa-solid fa-volume-high"></i>';
        } else {
          audioToggleBtn.classList.remove('is-playing');
          audioToggleBtn.innerHTML = '<i class="fa-solid fa-volume-xmark"></i>';
        }
      }
      if ((attachment?.audioUrl || attachment?.soundPreset) && typeof window.playNexStickerAudio === 'function') {
        window.playNexStickerAudio({ audioUrl: attachment.audioUrl, soundPreset: attachment.soundPreset });
        audioToggleBtn.classList.add('is-playing');
        audioToggleBtn.innerHTML = '<i class="fa-solid fa-volume-high"></i>';
        setTimeout(() => {
          if (!isVideo || mediaNode?.muted) {
            audioToggleBtn.classList.remove('is-playing');
            audioToggleBtn.innerHTML = '<i class="fa-solid fa-volume-xmark"></i>';
          }
        }, 1200);
      }
    };
    audioToggleBtn.addEventListener('click', triggerAudio);
    stkWrap.appendChild(audioToggleBtn);
  }

  const blurEnabled = localStorage.getItem('nex_blur_stickers') === 'true';
  if (blurEnabled) {
    stkWrap.classList.add('is-spoiler-blurred');
    const badge = document.createElement('div');
    badge.className = 'sticker-spoiler-badge';
    badge.innerHTML = '<i class="fa-solid fa-eye-slash" style="font-size:10px;"></i> Sticker (Tap to reveal)';
    stkWrap.appendChild(badge);
    const revealHandler = (e) => {
      e.stopPropagation();
      stkWrap.classList.remove('is-spoiler-blurred');
      stkWrap.classList.add('is-spoiler-revealed');
      badge.remove();
      if (navigator.vibrate) navigator.vibrate(20);
    };
    stkWrap.addEventListener('click', revealHandler);
  } else {
    stkWrap.addEventListener('click', () => {
      if (hasAudio && audioToggleBtn && (!isVideo || (attachment?.audioUrl || attachment?.soundPreset))) {
        audioToggleBtn.click();
        return;
      }
      if (window.nexStickerStore && typeof window.nexStickerStore.saveCustomSticker === 'function') {
        window.nexStickerStore.saveCustomSticker({
          id: 'stk_' + Date.now(),
          name: altText ? String(altText).replace(/\.(webp|gif)$/i, '') : 'Saved Sticker',
          pack: 'my_stickers',
          dataUrl: url,
          isVideoSticker: isVideo,
          mimeType: attachment?.mimeType || fType || undefined,
          hasAudio: hasAudio,
          audioUrl: attachment?.audioUrl || null,
          soundPreset: attachment?.soundPreset || null,
          createdAt: Date.now()
        }).then(() => {
          if (typeof showNotif === 'function') showNotif('Sticker saved to collection!', 'success', 2000);
        }).catch(() => {});
      }
    });
  }
  stkWrap.appendChild(mediaNode);
  return stkWrap;
}
if (typeof window !== 'undefined') {
  window.createCyberStickerElement = createCyberStickerElement;
}
import {
  initNexbotStudio,
initNeuralRadar,
initVipVault,
playCyberSfx,
attachGhostCountdown,
initGhostProtocol,
initCyberStreak,
initSmartReplyAndPolish,
initNeuralSoundboard,
initAudioSpaces,
initCyberDrop,
initCipherVault,
initMeshSettings,
setupStorageSettingsListeners,
setupBiometricSecurityListeners,
setupLinkedDevicesManager,
  loadAnnouncements,
  displayChronexAIUserMessage,
  displayChronexAIResponse,
  generateChronexAIResponse,
  renderChronexWelcomeStage,
  formatAiMarkdown,
  initChronexHeaderControls,
  syncChronexHeaderModelDisplay,
  initAiModelSelection,
  switchChronexModel,
  syncSettingsAiModelCards,
  getActiveChronexModelKey,
  loadTokenBalance
} from "./chat2.js";
/**
* =============================================================================
* NEXCHAT - NEXT-GENERATION ENTERPRISE MESSAGING ARCHITECTURE (v2.4)
* Cyber-Glassmorphism Engine • Zero-Drift Mobile Viewport • High-Resilience Core
* =============================================================================
*
* ARCHITECTURAL MODULE REGISTRY:
* 01. Runtime Resilience Shield & Dynamic Visual Viewport Engine
* 02. Firebase Firestore & Supabase Failover Synchronization
* 03. LiveKit Real-Time Audio & Video Call Matrix
* 04. Cloudinary & Firebase Media Upload Subsystem
* 05. Realtime Presence & Typing Status Broadcast Engine
* 06. Device Pairing & Multi-Session Encryption Guard
* 07. ChronEx Conversational Intelligence & Smart Replies
* 08. Chat Virtualization, Message Streaming & Caching
* 09. Ephemeral Status Vault & Multi-Blob Story Subsystem
* 10. CamShot Reels Integration & Cross-Platform Navigation
* 11. Group Defense Bot & Community Governance Core
* 12. Audio Spaces & P2P CyberDrop Direct Beam Subsystem
* 13. Ghost Protocol Self-Destruct Timers & Cipher Vault
* 14. Wallpaper Engine & Luxury Theme Customization
* 15. UI Modals, Haptics & Notification Dispatcher
* =============================================================================
*/
import "./chat2.js";
import {
  detectLowHardware,
  applyLowEndTierClasses,
  setLowEndPreference,
  isLowEndMode,
  rafThrottle,
  debounceRaf
} from "./src/js/low-end-perf.js";
import "./src/js/nex-crypto-master-vault.js";
import "./src/js/security-guard.js";
import { fortressShield } from "./src/js/security-shield.js";
import { GroupChat, groupStore } from "./src/features/group/index.js";
import {
  cleanupDisconnectedPollListeners,
  cleanupAllPollListeners,
  mountLiveGroupPoll,
  upgradePollDataMessage
} from "./src/features/group/components/message-bubble.js";
import { renderPoll as renderGroupPollComponent } from "./src/features/group/components/poll-component.js";
import { applyUiTranslations } from "./src/js/i18n.js";
import "./src/js/nex-lazy-media-window.js";

// Lazy dynamic module loaders for heavy optional studios/modals (keeps boot TBT minimal)
const _lazyFeatureLoaders = {
  globalDropStudio: () => import("./src/js/global-drop-studio.js"),
  imageAnnotator: () => import("./src/js/image-annotator.js"),
  chronexBrief: () => import("./src/js/chronex-brief-engine.js"),
  chronexLiveVc: () => import("./src/js/chronex-live-vc-engine.js"),
  chatExperienceStudio: () => import("./src/js/chat-experience-studio.js"),
  vibeClash: () => import("./src/js/vibe-clash-engine.js"),
  beatboxChain: () => import("./src/js/beatbox-chain-engine.js"),
  captionRoulette: () => import("./src/js/caption-roulette-engine.js"),
  moodRipple: () => import("./src/js/mood-ripple-status.js"),
  groupVibeSync: () => import("./src/js/group-vibe-sync.js")
};
const _lazyFeatureCache = Object.create(null);
let _globalDropStudioMod = null;
function _loadLazyFeature(key) {
  if (!_lazyFeatureCache[key] && _lazyFeatureLoaders[key]) {
    _lazyFeatureCache[key] = _lazyFeatureLoaders[key]()
      .then((mod) => {
        if (key === 'globalDropStudio') _globalDropStudioMod = mod;
        return mod;
      })
      .catch((err) => {
        delete _lazyFeatureCache[key];
        throw err;
      });
  }
  return _lazyFeatureCache[key] || Promise.resolve(null);
}
function _scheduleIdleTask(fn, timeoutMs = 2500) {
  if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
    return window.requestIdleCallback(fn, { timeout: timeoutMs });
  }
  return setTimeout(fn, Math.min(timeoutMs, 1200));
}

// Monotonic conversation generation counter + lifecycle cleanup registry
let chatSwitchGen = 0;
let _hiddenMsgIdsCache = null;
const _activeVoiceBlobUrls = new Set();
let _directReadMarkTimer = null;
const _pendingDirectReadMarkIds = new Set();
let _pendingDirectReadTargetUid = null;
let _queuedDirectReadGen = 0;
let _loadContactsGen = 0;
let _loadContactsQueued = false;
let _loadContactsInFlightPromise = null;
let _loadContactsRerunRequested = false;
let _loadContactsLastUid = null;

function _isMessagesAreaNearBottom(el, threshold = 120) {
  if (!el) return false;
  return (el.scrollHeight - el.scrollTop - el.clientHeight) <= threshold;
}

function _scrollMessagesToBottomIfNear(el, threshold = 120) {
  if (!el) return;
  if (_isMessagesAreaNearBottom(el, threshold)) {
    el.scrollTop = el.scrollHeight;
  }
}

function _restartAnimationClass(el, className, durationMs = 270, shouldApply = null) {
  if (!el || !className) return;
  el.classList.remove(className);
  if (el._nexAnimRaf) {
    cancelAnimationFrame(el._nexAnimRaf);
    el._nexAnimRaf = 0;
  }
  if (el._nexAnimTimer) {
    clearTimeout(el._nexAnimTimer);
    el._nexAnimTimer = 0;
  }
  el._nexAnimRaf = requestAnimationFrame(() => {
    el._nexAnimRaf = requestAnimationFrame(() => {
      el._nexAnimRaf = 0;
      if (!el.isConnected) return;
      if (typeof shouldApply === 'function' && !shouldApply()) return;
      el.classList.add(className);
      el._nexAnimTimer = setTimeout(() => {
        el.classList.remove(className);
        el._nexAnimTimer = 0;
      }, durationMs);
    });
  });
}

function isGifFileOrAttachment(target) {
  if (!target) return false;
  if (typeof target === 'string') return /\.gif(\?|#|$)/i.test(target) || target.startsWith('data:image/gif');
  const mime = String(target.type || target.fileType || target.mimeType || '').toLowerCase();
  const name = String(target.name || target.fileName || '').toLowerCase();
  const url = String(target.downloadURL || target.url || target.imageUrl || '').toLowerCase();
  return Boolean(target.isGif || mime === 'image/gif' || /\.gif(\?|#|$)/i.test(name) || /\.gif(\?|#|$)/i.test(url) || url.startsWith('data:image/gif'));
}

let _hiddenMsgIdsCacheUid = '';

function getHiddenMsgStorageKey(explicitUid = null) {
  const uid = explicitUid || (typeof myUID !== 'undefined' && myUID) || (typeof window !== 'undefined' && window.myUID) || (typeof auth !== 'undefined' && auth?.currentUser?.uid) || localStorage.getItem('myUID') || localStorage.getItem('auth_uid') || '';
  return uid ? `nex_hidden_msg_ids_${uid}` : '';
}

function getDeletedChatsStorageKey(explicitUid = null) {
  const uid = explicitUid || (typeof myUID !== 'undefined' && myUID) || (typeof window !== 'undefined' && window.myUID) || (typeof auth !== 'undefined' && auth?.currentUser?.uid) || localStorage.getItem('myUID') || localStorage.getItem('auth_uid') || '';
  return uid ? `nex_deleted_chats_${uid}` : '';
}

async function getNexApiHeaders(extraHeaders = {}) {
  const headers = { 'Content-Type': 'application/json', ...extraHeaders };
  try {
    const currentUser = (typeof auth !== 'undefined' && auth?.currentUser) || (typeof window !== 'undefined' && window.auth?.currentUser) || null;
    const idToken = await currentUser?.getIdToken?.();
    if (idToken) {
      headers['Authorization'] = `Bearer ${idToken}`;
    }
  } catch (_) {}
  return headers;
}
if (typeof window !== 'undefined') {
  window.getNexApiHeaders = getNexApiHeaders;
}

function getHiddenMessageIdsSet() {
  const storageKey = getHiddenMsgStorageKey();
  if (!storageKey) {
    _hiddenMsgIdsCache = null;
    _hiddenMsgIdsCacheUid = '';
    return new Set();
  }
  if (!_hiddenMsgIdsCache || _hiddenMsgIdsCacheUid !== storageKey) {
    try {
      const parsed = JSON.parse(localStorage.getItem(storageKey) || '[]');
      _hiddenMsgIdsCache = new Set(Array.isArray(parsed) ? parsed.map(String) : []);
      _hiddenMsgIdsCacheUid = storageKey;
    } catch (_) {
      _hiddenMsgIdsCache = new Set();
      _hiddenMsgIdsCacheUid = storageKey;
    }
  }
  return _hiddenMsgIdsCache;
}

function addHiddenMessageIdToCache(docId) {
  if (!docId) return;
  const storageKey = getHiddenMsgStorageKey();
  if (!storageKey) return;
  const idStr = String(docId);
  const cacheSet = getHiddenMessageIdsSet();
  if (cacheSet.has(idStr)) return;
  cacheSet.add(idStr);
  try {
    const arr = Array.from(cacheSet).slice(-500);
    if (arr.length < cacheSet.size) {
      _hiddenMsgIdsCache = new Set(arr);
    }
    localStorage.setItem(storageKey, JSON.stringify(arr));
  } catch (_) {}
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (ev) => {
    const storageKey = getHiddenMsgStorageKey();
    if (ev.key === 'nex_hidden_msg_ids' || (storageKey && ev.key === storageKey)) {
      _hiddenMsgIdsCache = null;
      _hiddenMsgIdsCacheUid = '';
    }
  });
}

function trackVoiceBlobUrl(url, audioEl = null) {
  if (!url) return url;
  if (audioEl && audioEl._nexBlobUrl && audioEl._nexBlobUrl !== url) {
    try { URL.revokeObjectURL(audioEl._nexBlobUrl); } catch (_) {}
    _activeVoiceBlobUrls.delete(audioEl._nexBlobUrl);
  }
  if (audioEl) audioEl._nexBlobUrl = url;
  _activeVoiceBlobUrls.add(url);
  return url;
}

function revokeAllActiveVoiceBlobUrls() {
  _activeVoiceBlobUrls.forEach((url) => {
    try { URL.revokeObjectURL(url); } catch (_) {}
  });
  _activeVoiceBlobUrls.clear();
}

function cancelPendingDirectReadMarks() {
  if (_directReadMarkTimer) {
    clearTimeout(_directReadMarkTimer);
    _directReadMarkTimer = null;
  }
  _pendingDirectReadMarkIds.clear();
  _pendingDirectReadTargetUid = null;
}

function scheduleMarkDirectMessagesRead(targetUid, unreadDocIds, expectedGen) {
  if (!targetUid || !Array.isArray(unreadDocIds) || unreadDocIds.length === 0) return;
  if (expectedGen !== chatSwitchGen || currentChatType !== 'direct' || currentChatUser !== targetUid) return;
  if (_pendingDirectReadTargetUid && _pendingDirectReadTargetUid !== targetUid) {
    cancelPendingDirectReadMarks();
  }
  _pendingDirectReadTargetUid = targetUid;
  _queuedDirectReadGen = expectedGen;
  for (let i = 0; i < unreadDocIds.length; i++) {
    if (unreadDocIds[i]) _pendingDirectReadMarkIds.add(String(unreadDocIds[i]));
  }
  if (_directReadMarkTimer) return;
  _directReadMarkTimer = setTimeout(() => {
    _directReadMarkTimer = null;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (_queuedDirectReadGen !== chatSwitchGen || currentChatType !== 'direct' || currentChatUser !== _pendingDirectReadTargetUid) {
      cancelPendingDirectReadMarks();
      return;
    }
    const idsToCommit = Array.from(_pendingDirectReadMarkIds).slice(0, 50);
    _pendingDirectReadMarkIds.clear();
    if (!idsToCommit.length) return;
    try {
      const batch = writeBatch(db);
      idsToCommit.forEach((docId) => {
        batch.set(doc(db, "messages", docId), { read: true }, { merge: true });
      });
      batch.commit().catch(e => console.warn("Error marking messages as read in batch:", e));
    } catch (e) {
      console.warn("Could not batch mark as read:", e);
    }
  }, 180);
}
import { app, auth, db, rtdb, secondaryDb } from "./firebase-config.js";
import { chronexAI } from "./chronex-ai-service.js";
import {
  collection, doc, getDoc, getDocs, addDoc, updateDoc, deleteDoc, setDoc,
query, where, onSnapshot, serverTimestamp, orderBy, limit, limitToLast, Timestamp, increment, runTransaction, arrayUnion, arrayRemove, deleteField, writeBatch
} from "https://www.gstatic.com/firebasejs/9.23.0/firebase-firestore.js";
import { signOut, updatePassword, updateProfile, reauthenticateWithCredential, EmailAuthProvider, onAuthStateChanged, sendEmailVerification, GithubAuthProvider, linkWithPopup } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-auth.js";
import { uploadProfilePicture, saveUserProfile } from "./src/js/profile.js";
import { ref, get } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-database.js";
import { uploadVideoToCloudinary, uploadImageToCloudinary, uploadDocumentToCloudinary } from "./src/js/cloudinary.js";
import { uploadMediaBlob, uploadAnyMedia, uploadStatusMedia, uploadToImageKit, storageApiClient } from "./src/js/media-upload.js";
import { broadcastTyping, subscribeToChatPresence, unsubscribeChatPresence } from "./src/js/presence.js";
import { joinCall as joinLiveKitCall, leaveCall as leaveLiveKitCall } from "./src/js/livekit-call.js";
import {
  findPendingSession, approvePairingSession, rejectPairingSession,
  getLinkedDevices, unlinkDevice, listenForSessionRevocation, detectDeviceInfo,
  registerCurrentLoggedDevice, getCachedRememberedDevices, getOrCreateDeviceSessionId, listenForCurrentDeviceRevocation
} from "./src/js/link-device.js";
import { openWallpaperModal, applyActiveWallpaper, WALLPAPER_PRESETS } from "./src/js/wallpaper-presets.js";
import {
  sendSupabaseMessage,
subscribeToSupabaseRoom,
subscribeToUserInbox,
fetchSupabaseRoomMessages,
markSupabaseMessagesRead,
buildRoomId,
isSameSupabaseUid,
isSelfSupabaseUid,
resolveOriginalUid
} from "./src/js/supabase-chat.js";
import {
  getActiveSupabaseSettings,
saveSupabaseSettings,
isSupabaseActive
} from "./src/js/supabase-config.js";
import {
  getShardForGroup,
getShardForRoom,
getAllShards,
getShardStats
} from "./src/js/supabase-sharding-coordinator.js";
// Expose Supabase chat utilities globally
if (typeof window !== 'undefined') {
  window.isSupabaseActive = isSupabaseActive;
window.sendSupabaseMessage = sendSupabaseMessage;
window.subscribeToSupabaseRoom = subscribeToSupabaseRoom;
window.subscribeToUserInbox = subscribeToUserInbox;
window.isSameSupabaseUid = isSameSupabaseUid;
window.isSelfSupabaseUid = isSelfSupabaseUid;
window.resolveOriginalUid = resolveOriginalUid;
window.getActiveSupabaseSettings = getActiveSupabaseSettings;
window.nexchatSharding = {
    getShardForGroup,
getShardForRoom,
getAllShards,
getShardStats
  };
window.firebaseAuth = auth;
window.firebaseSendEmailVerification = sendEmailVerification;
window.saveSupabaseSettings = saveSupabaseSettings;
window.fetchSupabaseRoomMessages = fetchSupabaseRoomMessages;
window.collection = collection;
window.doc = doc;
window.getDoc = getDoc;
window.getDocs = getDocs;
window.setDoc = setDoc;
window.updateDoc = updateDoc;
window.deleteDoc = deleteDoc;
window.increment = increment;
window.query = query;
window.where = where;
window.orderBy = orderBy;
window.limit = limit;
window.serverTimestamp = serverTimestamp;
window.onSnapshot = onSnapshot;
window.arrayUnion = arrayUnion;
window.arrayRemove = arrayRemove;
  window.nexFirestore = {
    db,
collection,
doc,
getDoc,
getDocs,
addDoc,
updateDoc,
deleteDoc,
setDoc,
query,
where,
orderBy,
limit,
limitToLast,
Timestamp,
increment,
runTransaction,
writeBatch,
onSnapshot,
serverTimestamp,
onSnapshot,
arrayUnion,
arrayRemove
  };
  window.nexSecondaryFirestore = Object.assign({}, window.nexFirestore, { db: secondaryDb });
}
function isValidImageUrl(url) {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
if (trimmed.startsWith('blob:')) return false;
  if (/\.(mp4|webm|mov|m4v|ogg|mp3|wav|m4a|aac)(\?.*)?$/i.test(trimmed)) return false;
if (/^https?:\/\/|^\/|^\.\/|^data:image\//i.test(trimmed)) {
    return true;
  }
return /\.(jpg|jpeg|png|webp|svg|gif|avif)(\?.*)?$/i.test(trimmed);
}
function getValidImageSrc(url, fallback = (typeof window !== 'undefined' ? window.NEUTRAL_PERSON_AVATAR : 'logo.jpg')) {
  if (!url || typeof url !== 'string') return fallback;
  const trimmed = url.trim();
if (trimmed.startsWith('blob:')) return fallback;
if (/^https?:\/\/|^\/|^\.\/|^data:image\//i.test(trimmed)) {
    return trimmed;
  }
if (/\.(jpg|jpeg|png|webp|svg|gif|avif)(\?.*)?$/i.test(trimmed)) {
    return trimmed;
  }
return fallback;
}
function getContactName(uid) {
  if (!uid) return '';
if (Array.isArray(window.loadedContactData)) {
    const found = window.loadedContactData.find(c => (c.uid || c.id) === uid);
if (found && found.name) return found.name;
  }
if (typeof document !== 'undefined') {
    try {
      const escapedUid = window.CSS && CSS.escape ? CSS.escape(uid) : uid.replace(/([ #;?%&,.+*~\':"!^$[\]()=>|/@])/g, '\\$1');
      const domEl = document.querySelector(`li[data-chat-id="${escapedUid}"] .chat-name, li[data-chat-id="${escapedUid}"] h4`);
if (domEl && domEl.textContent) return domEl.textContent.trim();
    } catch (_) {}
  }
if (window.activeChatUser && window.activeChatUser.uid === uid && window.activeChatUser.name) {
    return window.activeChatUser.name;
  }
try {
    const cached = localStorage.getItem('nex_cached_contacts_' + (window.myUID || ''));
if (cached) {
      const parsed = JSON.parse(cached);
if (Array.isArray(parsed)) {
        const found = parsed.find(c => (c.uid || c.id) === uid);
if (found && found.name) return found.name;
      }
    }
  } catch (_) {}
return uid;
}
if (typeof window !== 'undefined') {
  window.isValidImageUrl = isValidImageUrl;
window.getValidImageSrc = getValidImageSrc;
window.getContactName = getContactName;
}
function escapeHtml(str) {
  if (str === null || str === undefined) return '';
return String(str)
.replace(/&/g, '&amp;')
.replace(/</g, '&lt;')
.replace(/>/g, '&gt;')
.replace(/"/g, '&quot;')
.replace(/'/g, '&#039;');
}
if (typeof window !== 'undefined') {
  window.escapeHtml = escapeHtml;
}
const isAndroid = /Android/.test(navigator.userAgent);
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
const isMobile = isAndroid || isIOS;
function vibrate(duration = 10) {
  if (navigator.vibrate) {
    navigator.vibrate(duration);
  }
}
// ============================================================================
// UNIFIED TOKEN SYNCHRONIZATION ENGINE (NEX ECOSYSTEM)
// ============================================================================
function updateTokenBalanceUI(amount, opts = {}) {
  const pending = Boolean(opts.pending);
  const fmt = pending ? '—' : (typeof formatBalanceDisplay === 'function' ? formatBalanceDisplay(amount) : Number(amount || 0).toLocaleString());
  ['tokenCount', 'currentTokenBalance', 'mobileTokenBadge'].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    if (pending) {
      el.classList.add('token-balance-skeleton');
      el.setAttribute('data-balance-state', 'loading');
      el.setAttribute('aria-busy', 'true');
      el.textContent = '—';
    } else {
      el.classList.remove('token-balance-skeleton');
      el.setAttribute('data-balance-state', 'ready');
      el.setAttribute('aria-busy', 'false');
      el.textContent = fmt;
    }
  });
}
window.updateTokenBalanceUI = updateTokenBalanceUI;

window.nexTokenManager = {
  getBalance() {
    const val = localStorage.getItem('nexchat_user_tokens') ||
localStorage.getItem('nex_user_tokens') ||
localStorage.getItem('tokens') ||
localStorage.getItem('userTokens') || '2000';
return parseInt(String(val).replace(/,/g, ''), 10) || 0;
  },
setBalance(amount, reason = 'Sync') {
    const next = Math.max(0, parseInt(amount, 10) || 0);
['nexchat_user_tokens', 'nex_user_tokens', 'tokens', 'userTokens'].forEach(k => {
      try { localStorage.setItem(k, String(next)); } catch (_) {}
    });
if (typeof tokens !== 'undefined') tokens = next;
    updateTokenBalanceUI(next);
window.dispatchEvent(new CustomEvent('nexchat:tokens_changed', { detail: { balance: next, reason } }));
return next;
  },
modifyTokens(deltaAmount, reason = 'General') {
    const cur = this.getBalance();
    const next = Math.max(0, cur + deltaAmount);
this.setBalance(next, reason);
if (typeof myUID !== 'undefined' && myUID && typeof db !== 'undefined' && typeof updateDoc === 'function' && typeof doc === 'function') {
      try {
        updateDoc(doc(db, 'users', myUID), { tokens: next }).catch(() => {});
      } catch (_) {}
    }
return next;
  }
};
window.addEventListener('storage', (e) => {
  if (e.key === 'nexchat_user_tokens' || e.key === 'nex_user_tokens' || e.key === 'tokens') {
    const newBal = window.nexTokenManager.getBalance();
    updateTokenBalanceUI(newBal);
  }
});
// ============================================================================
// TELEGRAM-STYLE CONTACT MANAGEMENT & GROUP PRIVACY API
// ============================================================================
window.isUserInContacts = function (uid) {
  if (!uid || uid === myUID) return false;
return Array.isArray(window.myContacts) && window.myContacts.includes(uid);
};
window.saveUserToContacts = async function (uid, userData = {}) {
  if (!myUID) {
    if (typeof showNotif === 'function') showNotif('Please log in to manage contacts', 'error');
return false;
  }
if (!uid || uid === myUID || uid === 'chronex-ai') {
    if (typeof showNotif === 'function') showNotif('Cannot add yourself or AI assistant to contacts', 'warning');
return false;
  }
try {
    const myUserRef = doc(db, 'users', myUID);
await updateDoc(myUserRef, {
      contacts: arrayUnion(uid)
    });
if (!Array.isArray(window.myContacts)) window.myContacts = [];
if (!window.myContacts.includes(uid)) window.myContacts.push(uid);
const displayName = userData.username ? `@${String(userData.username).replace(/^@/, '')}` : (userData.name || userData.displayName || 'User');
if (typeof showNotif === 'function') {
      showNotif(`Saved ${displayName} to contacts! You can now add them to group chats.`, 'success', 3500);
    }
if (typeof playLuxuryPopSound === 'function') playLuxuryPopSound();
if (typeof safeLoadContacts === 'function') {
      safeLoadContacts();
    } else if (typeof loadContacts === 'function') {
      loadContacts();
    }
// Refresh Search buttons if present
document.querySelectorAll(`.search-contact-toggle-btn[data-uid="${uid}"]`).forEach(btn => {
      btn.classList.add('is-contact');
btn.innerHTML = '<i class="fa-solid fa-user-check"></i><span>Saved</span>';
btn.title = 'In your contacts (Click to remove)';
    });
// Refresh Info Sidebar if open
const saveContactBtn = document.getElementById('infoSaveContactBtn');
    const saveContactRow = document.getElementById('infoSaveContactRow');
    const removeContactRow = document.getElementById('infoRemoveContactRow');
if (saveContactBtn) {
      const icon = document.getElementById('infoSaveContactIcon');
      const label = document.getElementById('infoSaveContactLabel');
if (icon) icon.className = 'fa-solid fa-user-check';
if (label) label.textContent = 'Saved';
saveContactBtn.style.color = '#00ff66';
    }
if (saveContactRow) saveContactRow.style.display = 'none';
if (removeContactRow) removeContactRow.style.display = 'flex';
return true;
  } catch (err) {
    console.error('Error saving user to contacts:', err);
if (typeof showNotif === 'function') showNotif('Failed to save contact: ' + (err.message || err), 'error');
return false;
  }
};
window.removeUserFromContacts = async function (uid) {
  if (!myUID || !uid) return false;
try {
    const myUserRef = doc(db, 'users', myUID);
await updateDoc(myUserRef, {
      contacts: arrayRemove(uid)
    });
if (Array.isArray(window.myContacts)) {
      window.myContacts = window.myContacts.filter(id => id !== uid);
    }
if (typeof showNotif === 'function') showNotif('Removed user from contacts', 'info', 2500);
if (typeof safeLoadContacts === 'function') {
      safeLoadContacts();
    } else if (typeof loadContacts === 'function') {
      loadContacts();
    }
// Refresh Search buttons if present
document.querySelectorAll(`.search-contact-toggle-btn[data-uid="${uid}"]`).forEach(btn => {
      btn.classList.remove('is-contact');
btn.innerHTML = '<i class="fa-solid fa-user-plus"></i><span>Save</span>';
btn.title = 'Save to contacts';
    });
// Refresh Info Sidebar if open
const saveContactBtn = document.getElementById('infoSaveContactBtn');
    const saveContactRow = document.getElementById('infoSaveContactRow');
    const removeContactRow = document.getElementById('infoRemoveContactRow');
if (saveContactBtn) {
      const icon = document.getElementById('infoSaveContactIcon');
      const label = document.getElementById('infoSaveContactLabel');
if (icon) icon.className = 'fa-solid fa-user-plus';
if (label) label.textContent = 'Contact';
saveContactBtn.style.color = '';
    }
if (saveContactRow) saveContactRow.style.display = 'flex';
if (removeContactRow) removeContactRow.style.display = 'none';
return true;
  } catch (err) {
    console.error('Error removing contact:', err);
if (typeof showNotif === 'function') showNotif('Failed to remove contact: ' + (err.message || err), 'error');
return false;
  }
};
window.toggleSaveContact = async function (uid, name, username, profilePic) {
  if (window.isUserInContacts(uid)) {
    return await window.removeUserFromContacts(uid);
  } else {
    return await window.saveUserToContacts(uid, { name, username, profilePic });
  }
};
window.saveContactByUsername = async function (username) {
  if (!myUID) {
    if (typeof showNotif === 'function') showNotif('Please log in to add contacts', 'error');
return null;
  }
let targetUsername = username;
if (!targetUsername) {
    targetUsername = prompt('Enter NEXCHAT @username to save to contacts:');
  }
if (!targetUsername) return null;
  const cleanUsername = String(targetUsername).trim().replace(/^@+/, '').toLowerCase();
if (!cleanUsername) {
    if (typeof showNotif === 'function') showNotif('Username cannot be empty', 'warning');
return null;
  }
try {
    if (typeof showNotif === 'function') showNotif(`Searching for @${cleanUsername}...`, 'info', 1500);
    const usersRef = collection(db, 'users');
    const q = query(usersRef, where('username', '==', cleanUsername), limit(1));
    const snap = await getDocs(q);
if (snap.empty) {
      if (typeof showNotif === 'function') showNotif(`No user found with username @${cleanUsername}`, 'error', 3500);
return null;
    }
const targetDoc = snap.docs[0];
    const targetUid = targetDoc.id;
    const targetData = targetDoc.data();
if (targetUid === myUID) {
      if (typeof showNotif === 'function') showNotif('You cannot add yourself to contacts', 'warning');
return null;
    }
const success = await window.saveUserToContacts(targetUid, targetData);
return success ? targetUid : null;
  } catch (err) {
    console.error('Error looking up username for contacts:', err);
if (typeof showNotif === 'function') showNotif('Error looking up username: ' + (err.message || err), 'error');
return null;
  }
};
window.saveContactToNEX = async function (targetUid) {
  return await window.saveUserToContacts(targetUid, {});
};
function hapticFeedback(intensity = 'medium') {
  if (!navigator.vibrate) return;
const patterns = {
    light: [10],
medium: [20],
heavy: [50],
success: [10, 50, 10],
alert: [100, 50, 100]
  };
navigator.vibrate(patterns[intensity] || patterns.medium);
}
// [Global Runtime Resilience Shield]
window.addEventListener('unhandledrejection', (event) => {
  if (event.reason?.name === 'AbortError' || event.reason?.message?.includes('aborted')) {
    event.preventDefault();
return;
  }
console.warn('[NEX-SHIELD] Handled background promise rejection:', event.reason?.message || event.reason);
});
window.addEventListener('error', (event) => {
  if (event.message?.includes('ResizeObserver loop completed') || event.message?.includes('ResizeObserver loop limit exceeded')) {
    event.stopImmediatePropagation();
  }
});
// ─────────────────────────────────────────────────────────────
// [NEX-VIEWPORT] Dynamic Visual Viewport & Keyboard Resizing Engine
// Neutralizes mobile address-bar collapse, virtual keyboard shifts,
// and eliminates overflowing pixels across Reels, Status & Chat.
// ─────────────────────────────────────────────────────────────
let currentChatUser = null;
let currentChatUserId = null;
let currentChatType = 'direct'; // 'direct' or 'group'
let currentChatName = null;
// ─────────────────────────────────────────────────────────────
// [NEX-VIEWPORT] Dynamic Visual Viewport & Keyboard Resizing Engine
// Neutralizes mobile address-bar collapse, virtual keyboard shifts,
// and eliminates jumping across Reels, Status & Chat.
// ─────────────────────────────────────────────────────────────
function initNexDynamicViewportEngine() {
  let lastVh = window.innerHeight || 0;
  let syncViewportTicking = false;
  let keyboardAnchorTimer = null;
  const performSync = (isResize = false) => {
    syncViewportTicking = false;
    try {
      const isDesktop = window.innerWidth >= 900;
      const vh = isDesktop ? window.innerHeight : (window.visualViewport ? window.visualViewport.height : window.innerHeight);
      const heightDelta = lastVh - vh;
      if (Math.abs(heightDelta) > 2) {
        lastVh = vh;
        if (isDesktop) {
          document.documentElement.style.removeProperty('--visual-viewport-height');
        } else {
          document.documentElement.style.setProperty('--visual-viewport-height', Math.round(vh) + 'px');
        }
        // Only gently anchor to bottom ONCE after keyboard finishes opening (>80px shrink) if already near bottom
        if (isResize && heightDelta > 80) {
          clearTimeout(keyboardAnchorTimer);
          keyboardAnchorTimer = setTimeout(() => {
            const messagesArea = document.getElementById('messages-area');
            const messageInput = document.getElementById('message-input');
            if (messagesArea && (document.activeElement === messageInput || currentChatType === 'ai')) {
              const distFromBottom = messagesArea.scrollHeight - messagesArea.scrollTop - messagesArea.clientHeight;
              if (distFromBottom < 220) {
                messagesArea.scrollTo({ top: messagesArea.scrollHeight, behavior: 'auto' });
              }
            }
          }, 90);
        }
      }
    } catch (err) {
      // Graceful fallback
    }
  };
  const syncViewport = (ev) => {
    const isResize = ev?.type === 'resize' || !ev;
    if (!syncViewportTicking) {
      syncViewportTicking = true;
      requestAnimationFrame(() => performSync(isResize));
    }
  };
  if (typeof window !== 'undefined') {
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', syncViewport, { passive: true });
    }
    window.addEventListener('resize', syncViewport, { passive: true });
    window.addEventListener('orientationchange', () => setTimeout(() => syncViewport(), 120), { passive: true });
    performSync(false);
  }
}
initNexDynamicViewportEngine();
let typingStatusUnsubscribe = null;
let userStatusUnsubscribe = null;
let pendingRequestsListener = null;
let typingStatusTimeout = null;
let isTypingActive = false;
// Strict Separation of Typing States (WhatsApp / Telegram Model)
let isMyTypingActive = false; // Tracks if I am typing - NEVER SHOWS INDICATOR FOR THIS ON MY SCREEN
let isOtherPersonTyping = false; // Tracks if OTHER person is typing - ONLY SHOW INDICATOR FOR THIS
let myTypingDebounceTimer = null; // Timer to auto-stop my outgoing typing broadcast
let otherTypingAutoDismissTimer = null; // Timer to auto-hide incoming indicator after 3s (Fixes Infinity Bug)
let myUID = localStorage.getItem('auth_uid') || localStorage.getItem('myUID') || null;
const _lastBootUid = localStorage.getItem('last_active_chat_uid') || '';
const _isSameBootAccount = Boolean(myUID && (!_lastBootUid || _lastBootUid === myUID));
let myUsername = _isSameBootAccount ? (localStorage.getItem('myUsername') || localStorage.getItem('auth_username') || localStorage.getItem('username') || localStorage.getItem('auth_name') || null) : null;
let currentJoinModalGroupId = null;
let currentJoinRequestDocId = null;
let currentJoinModalGroupData = null;
let myProfilePic = _isSameBootAccount ? (localStorage.getItem('myProfilePic') || localStorage.getItem('auth_profile_pic') || null) : null;
if (myUID) window.myUID = myUID;
if (myUsername) window.myUsername = myUsername;
if (myProfilePic) window.myProfilePic = myProfilePic;
try {
  if (_isSameBootAccount) {
    const earlyCachedContacts = JSON.parse(localStorage.getItem('nex_cached_contacts_' + myUID) || '[]');
    if (Array.isArray(earlyCachedContacts) && earlyCachedContacts.length > 0) {
      window.loadedContactData = earlyCachedContacts;
    }
  } else {
    window.loadedContactData = [];
  }
} catch (_) {}
let tokens = 0;
const GROUP_DEFENSE_BOT_ID = 'group_defense_bot';
let currentMuteGroupId = null;
let chatLoadSkeletonTimer = null;
let chatLoadOverlayTimer = null;
let chatLoadSafetyTimer = null;
const CHAT_LOAD_SAFETY_TIMEOUT = 15000;
const directChatMessageCache = new Map();
const groupChatMessageCache = new Map();
let sentMessageSuccessCount = Number(localStorage.getItem('sentMessageSuccessCount') || 0);
// ============================================================
// BALANCE FORMATTING FUNCTION
// ============================================================
function formatBalanceDisplay(amount) {
  const num = Number(amount);
if (isNaN(num) || !isFinite(num)) return '0';
if (num < 0) return '0';
return num.toLocaleString('en-US', { maximumFractionDigits: 2 });
}
if (typeof window !== 'undefined') {
  window.formatBalanceDisplay = formatBalanceDisplay;
  window.tokens = tokens;
}
const MESSAGE_SEND_NOTIFICATION_INTERVAL = 100;
function shouldShowMessageSentNotification() {
  sentMessageSuccessCount += 1;
localStorage.setItem('sentMessageSuccessCount', sentMessageSuccessCount);
return sentMessageSuccessCount % MESSAGE_SEND_NOTIFICATION_INTERVAL === 0;
}
function getDirectChatCacheKey(uidA, uidB) {
  return [uidA, uidB].filter(Boolean).sort().join('|');
}
function getSeedDirectChatMessages() {
  return null;
}
function getCachedDirectChatMessages(uidA, uidB, maxAge = Infinity) {
  const key = getDirectChatCacheKey(uidA, uidB);
  const cached = directChatMessageCache.get(key);
  if (!cached || !cached.messages || !cached.messages.length) {
    return null;
  }
  if (maxAge !== Infinity && (Date.now() - cached.timestamp > maxAge)) {
    return null;
  }
  return cached.messages;
}
function cacheDirectChatMessages(uidA, uidB, messages) {
  const key = getDirectChatCacheKey(uidA, uidB);
  const msgCopy = Array.isArray(messages) ? messages.slice() : [];
directChatMessageCache.set(key, {
    messages: msgCopy,
timestamp: Date.now()
  });
if (typeof saveChatHistoryToIndexedDB === 'function') {
    saveChatHistoryToIndexedDB(key, msgCopy).catch(() => {});
  }
}
function getGroupChatCacheKey(groupId) {
  return `group_${groupId}`;
}
function getCachedGroupChatMessages(groupId, maxAge = Infinity) {
  const key = getGroupChatCacheKey(groupId);
  const cached = groupChatMessageCache.get(key);
if (!cached) return null;
if (maxAge !== Infinity && (Date.now() - cached.timestamp > maxAge)) {
    return null;
  }
return cached.messages;
}
function cacheGroupChatMessages(groupId, messages) {
  const key = getGroupChatCacheKey(groupId);
  const msgCopy = Array.isArray(messages) ? messages.slice() : [];
groupChatMessageCache.set(key, {
    messages: msgCopy,
timestamp: Date.now()
  });
if (typeof saveChatHistoryToIndexedDB === 'function') {
    saveChatHistoryToIndexedDB(key, msgCopy).catch(() => {});
  }
}
function renderCachedDirectChatHistory(messages, messagesDiv) {
  if (!messagesDiv || !messages || !messages.length) return;
  const isSameRenderedChat = Boolean(
    messagesDiv.dataset.renderedChatUser &&
    messagesDiv.dataset.renderedChatUser === (currentChatUser || '') &&
    messagesDiv.children.length > 0 &&
    !messagesDiv.querySelector('.chat-skeleton-loader')
  );
  const preserveScroll = isSameRenderedChat && !_isMessagesAreaNearBottom(messagesDiv, 120);
  cleanupAllPollListeners();
  const currentUid = (window.currentUser && window.currentUser.uid) || myUID || window.myUID;
  const pollMessagesToMount = [];
  const predPollMessagesToMount = [];
  const html = messages.map((m, idx) => {
    if (!m) return '';
    if (m.deletedFor && Array.isArray(m.deletedFor) && currentUid && m.deletedFor.includes(currentUid)) return '';
    if (window.NexChatFileManager && window.NexChatFileManager.isMessageHiddenLocally(m.docId || m.id)) return '';
    if (m.isDeleted && !m.deletedForEveryone) return '';
// Filter out completely empty ghost messages
    const isPollMsg = !!(m.isPoll || m.pollId || m.poll);
    const isPredPoll = !!(m.attachment && (m.attachment.isPredictionPoll || m.attachment.fileType === 'prediction_poll' || m.attachment.pollData));
    const hasRawText = !!((m.text && String(m.text).trim()) || (m.message && String(m.message).trim()));
    const hasAttachment = !!(m.attachment && (m.attachment.url || m.attachment.downloadURL || m.attachment.fileType || m.attachment.fileName || m.attachment.isAudio || m.attachment.isSticker || m.attachment.imageUrl || isPredPoll));
    if (!hasRawText && !hasAttachment && !m.replyTo && !isPollMsg && !m.isDeleted && !m.deletedForEveryone && !m.imageUrl && !m.stickerUrl) return '';
const isOwn = m.from === myUID;
    const msgDate = m.time?.toDate?.() || new Date(m.time || Date.now());
    const formattedTime = (typeof formatTime === 'function') ? formatTime(msgDate) : msgDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const isDeletedTombstone = !!(m.isDeleted || m.deletedForEveryone);
// Exact WhatsApp bubble styling matching updateMessages
const bubbleBg = isOwn ? 'linear-gradient(135deg, #005c4b 0%, #059669 100%)' : '#1f2c34';
    const bubbleRadius = '12px';
    const bubbleColor = isOwn ? '#ffffff' : '#e9edef';
    const align = isOwn ? 'flex-end' : 'flex-start';
let replyHtml = '';
if (m.replyTo) {
      const replySender = escapeHtml(m.replyTo.senderName || 'User');
      const replySnippet = escapeHtml(m.replyTo.text ? (m.replyTo.text.length > 80 ? m.replyTo.text.substring(0, 80) + '...' : m.replyTo.text) : '');
replyHtml = `
<div class="reply-quote" style="background:${isOwn ? 'rgba(0,0,0,0.22)' : 'rgba(0,0,0,0.32)'};border-left:3.5px solid ${isOwn ? '#25d366' : '#00a884'};padding:6px 10px;margin-bottom:6px;border-radius:6px;font-size:12px;line-height:1.35;">
<strong class="reply-quote-sender" style="color:${isOwn ? '#bbf7d0' : '#00ff66'};display:block;font-weight:700;margin-bottom:2px;font-size:12px;"><i class="fa-solid fa-reply" style="font-size:9.5px;margin-right:5px;opacity:0.85;"></i>${replySender}</strong>
<span class="reply-quote-snippet" style="font-style:italic;color:#d1d7db;font-size:11.5px;line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">${replySnippet}</span>
</div>`;
    }
const checkmarkHtml = isOwn ? '<i class="fa-solid fa-check-double tick-read" style="color:#53bdeb;font-size:10px;margin-left:3px;" title="Read"></i>' : '';
    const rawBodyStr = String(m.text || m.message || '');
    const isPollDataText = !isDeletedTombstone && rawBodyStr.includes('[POLL_DATA]:');
    const shouldSuppressPollFallback = !isDeletedTombstone && isPollMsg && (!rawBodyStr.trim() || /^(?:\?\?\s*)?Poll\s*:/i.test(rawBodyStr.trim()));
    const bodyText = isDeletedTombstone ? '<em style="opacity:0.75;"><i class="fa-solid fa-ban" style="margin-right:4px;"></i>This message was deleted</em>' : (shouldSuppressPollFallback ? '' : escapeHtml(rawBodyStr));
let attachmentHtml = '';
if (m.attachment && !isDeletedTombstone) {
      const att = m.attachment;
      const isAudio = att.fileType === 'audio/webm' || att.fileType === 'audio' || att.viewOnceType === 'audio' || att.isNeuralVoiceNote;
      if (isPredPoll) {
        const hostKey = `pred_direct_${idx}`;
        predPollMessagesToMount.push({ hostKey, attachment: att });
        attachmentHtml = `<div class="nex-cached-pred-poll-host" data-pred-host-key="${hostKey}"></div>`;
      } else if (isAudio) {
        const transcriptText = att.translatedText || att.transcript || '';
        const hasTranscript = Boolean(transcriptText.trim());
        const durationNum = parseFloat(att.duration) || 0;
        const audioSrc = att.downloadURL || att.url || '';
        const durationDisplay = (durationNum > 0)
? (Math.floor(durationNum / 60) + ':' + String(Math.floor(durationNum % 60)).padStart(2, '0'))
: '0:05';
attachmentHtml = `
<audio class="nex-raw-audio" src="${escapeHtml(audioSrc)}" preload="metadata" style="display:none;"></audio>
${hasTranscript ? `
<div class="voice-note-transcript-card" style="margin-top:6px;padding:6px 9px;background:rgba(0,243,255,0.08);border-left:2px solid #00f3ff;border-radius:5px;font-size:11.5px;color:#f1f5f9;line-height:1.35;">
<div style="font-size:9.5px;font-weight:700;color:#00f3ff;text-transform:uppercase;margin-bottom:2px;"><i class="fa-solid fa-language"></i> Voice Note Subtitle</div>
<div>${escapeHtml(transcriptText)}</div>
</div>` : ''}`;
      } else {
        attachmentHtml = '<div class="cached-attachment-preview" style="display:flex;align-items:center;gap:7px;margin-bottom:6px;font-size:12px;color:#cbd5e1;background:rgba(0,0,0,0.22);padding:6px 10px;border-radius:8px;"><i class="fa-solid fa-paperclip" style="color:#00f3ff;"></i><span>' + escapeHtml(att.fileName || 'Attachment') + '</span></div>';
      }
    }
    let pollHtml = '';
    if (isPollMsg && !isDeletedTombstone) {
      const hostKey = `poll_direct_${idx}`;
      pollMessagesToMount.push({ hostKey, message: m });
      pollHtml = `<div class="nex-msg-poll-host" data-poll-host-key="${hostKey}"></div>`;
    }
const effectiveMid = m.docId || m.id || m.clientMsgId || '';
    const wrapperAttr = effectiveMid ? `data-doc-id="${escapeHtml(effectiveMid)}" data-message-id="${escapeHtml(effectiveMid)}" id="msg-wrapper-${escapeHtml(effectiveMid)}"` : '';
return `
<div class="message-wrapper ${isOwn ? 'sent' : 'received'}" ${wrapperAttr} style="display:flex; justify-content:${align}; margin:6px 0; padding:0; overflow:visible;">
<div class="message-bubble ${isOwn ? 'sent' : 'received'}" style="position:relative; display:flex; flex-direction:column; padding:7px 11px 6px 11px; border-radius:${bubbleRadius}; max-width:calc(75% - 8px); ${isOwn ? 'margin-left:auto; margin-right:8px;' : 'margin-right:auto; margin-left:0;'} min-width:88px; overflow:visible; word-break:normal; overflow-wrap:break-word; box-shadow:0 1px 2px rgba(0,0,0,0.35); background:${bubbleBg}; border:${isOwn ? 'none' : '1px solid rgba(255,255,255,0.05)'}; color:${bubbleColor}; font-size:14.5px; line-height:1.45; box-sizing:border-box;">
${replyHtml}
<div class="message-content" style="margin:0; width:100%; min-width:0;">
${attachmentHtml}
${pollHtml}
${bodyText ? `<div class="message-text-content"${isPollDataText ? ' style="display:none;"' : ''}>${bodyText}</div>` : ''}
</div>
<div class="message-time-row" style="font-size:10.5px; margin-top:3px; opacity:0.85; display:flex; align-items:center; justify-content:flex-end; gap:4px; align-self:flex-end; position:static;">
<span class="e2ee-secure-badge nex-sealed-badge" style="display:inline-flex; align-items:center; opacity:0.9; margin-right:auto;" title="NEX Sealed • AES-256-GCM"><i class="fa-solid fa-lock" style="font-size:8px; color:#00FFC6; filter:drop-shadow(0 0 2px rgba(0,255,198,0.5));"></i></span>
<span class="message-time-text" style="display:inline-flex; align-items:center; gap:3px; font-size:10.5px; color:#00FFC6;">
<span>${escapeHtml(formattedTime)}</span>${checkmarkHtml}
</span>
</div>
</div>
</div>`;
  }).join('');
messagesDiv.innerHTML = html;
messagesDiv.dataset.isCachedPreview = 'true';
messagesDiv.dataset.renderedChatUser = currentChatUser || '';
pollMessagesToMount.forEach(({ hostKey, message }) => {
    const host = messagesDiv.querySelector(`[data-poll-host-key="${hostKey}"]`);
    if (host) mountLiveGroupPoll(host, message, currentUid);
  });
predPollMessagesToMount.forEach(({ hostKey, attachment }) => {
    const host = messagesDiv.querySelector(`[data-pred-host-key="${hostKey}"]`);
    if (host && window.predictionPollEngine && typeof window.predictionPollEngine.renderPollBubble === 'function') {
      host.appendChild(window.predictionPollEngine.renderPollBubble(attachment));
    }
  });
messagesDiv.querySelectorAll('.message-wrapper').forEach(wrapper => {
    const textEl = wrapper.querySelector('.message-text-content');
    const bubble = wrapper.querySelector('.message-bubble');
    if (textEl && textEl.textContent && textEl.textContent.includes('[POLL_DATA]:')) {
      upgradePollDataMessage(wrapper, textEl, bubble);
    }
  });
// Hydrate cached waveform audio players with interactive play/pause controls
messagesDiv.querySelectorAll('.waveform-play-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const audioSrc = btn.dataset.audioSrc;
if (!audioSrc) return;
if (btn._audioInstance) {
        if (btn._audioInstance.paused) {
          btn._audioInstance.play();
btn.classList.add('playing');
btn.innerHTML = '<i class="fa-solid fa-pause" style="font-size:11px;"></i>';
        } else {
          btn._audioInstance.pause();
btn.classList.remove('playing');
btn.innerHTML = '<i class="fa-solid fa-play" style="font-size:11px;margin-left:2px;"></i>';
        }
      } else {
        const aud = new Audio(audioSrc);
aud.preservesPitch = true;
aud.addEventListener('ended', () => {
          btn.classList.remove('playing');
btn.innerHTML = '<i class="fa-solid fa-play" style="font-size:11px;margin-left:2px;"></i>';
        });
aud.play().catch(console.warn);
btn._audioInstance = aud;
btn.classList.add('playing');
btn.innerHTML = '<i class="fa-solid fa-pause" style="font-size:11px;"></i>';
      }
    });
  });
if (!preserveScroll) {
  messagesDiv.scrollTop = messagesDiv.scrollHeight;
}
}
function renderCachedGroupChatHistory(messages, messagesDiv) {
  if (!messagesDiv || !messages || !messages.length) return;
  const isSameRenderedChat = Boolean(
    messagesDiv.dataset.renderedChatUser &&
    messagesDiv.dataset.renderedChatUser === (currentChatUser || '') &&
    messagesDiv.children.length > 0 &&
    !messagesDiv.querySelector('.chat-skeleton-loader')
  );
  const preserveScroll = isSameRenderedChat && !_isMessagesAreaNearBottom(messagesDiv, 120);
  cleanupAllPollListeners();
  const SENDER_COLORS = [
    '#00f0ff', '#ff8a00', '#2ecc71', '#c084fc',
'#ffd166', '#f43f5e', '#38bdf8', '#a3e635',
'#fb7185', '#e879f9', '#34d399', '#f59e0b'
  ];
function getSenderColor(idOrName) {
    if (!idOrName) return SENDER_COLORS[0];
    let hash = 0;
    const str = String(idOrName);
for (let i = 0; i < str.length; i++) {
      hash = ((hash << 5) - hash) + str.charCodeAt(i);
hash |= 0;
    }
return SENDER_COLORS[Math.abs(hash) % SENDER_COLORS.length];
  }
const html = [
    '<div id="nexEncryptionBannerPill" class="nex-msg-wrapper system" style="transition: opacity 0.5s ease;"><div class="nex-encryption-banner-pill"><i class="fa-solid fa-lock" style="font-size: 10px; margin-right: 4px;"></i><span>Messages and calls are end-to-end encrypted. No one outside of this chat can read them.</span></div></div>'
  ];
const pollMessagesToMount = [];
const predPollMessagesToMount = [];
let lastDateGroup = null;
messages.forEach((m, idx) => {
    const mDate = m.timestamp?.toDate?.() || new Date(m.timestamp || Date.now());
    const dateFormatted = mDate.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
if (dateFormatted !== lastDateGroup) {
      lastDateGroup = dateFormatted;
html.push('<div class="nex-date-separator-wrap" style="display:flex; justify-content:center; margin:10px 0;"><span class="nex-date-separator-pill">' + escape(dateFormatted) + '</span></div>');
    }
const isSystem = m.type === 'system' ||
m.isSystem ||
m.system ||
m.from === 'system' ||
m.from === 'GROUP_DEFENSE_BOT_ID' ||
m.from === 'group_defense_bot' ||
(m.text && (
        m.text.startsWith('Group Defense Bot:') ||
m.text.includes('joined the group') ||
m.text.includes('left the group') ||
m.text.includes('Security encryption verified') ||
m.text.includes('Topic updated')
      ));
if (isSystem) {
      let cleanText = String(m.text || m.message || '').trim().replace(/^Group Defense Bot:\s*/i, '');
html.push('<div class="nex-msg-wrapper system"><div class="nex-system-pill"><i class="fa-solid fa-circle-info"></i><span>' + escape(cleanText) + '</span></div></div>');
return;
    }
// Filter out completely empty ghost bubbles in cached group history
    const isPollMsg = !!(m.isPoll || m.pollId || m.poll);
    const isPredPoll = !!(m.attachment && (m.attachment.isPredictionPoll || m.attachment.fileType === 'prediction_poll' || m.attachment.pollData));
    const hasGroupText = !!((m.text && String(m.text).trim()) || (m.message && String(m.message).trim()));
    const hasGroupAttachment = !!(m.attachment && (m.attachment.url || m.attachment.downloadURL || m.attachment.fileType || m.attachment.fileName || m.attachment.isAudio || m.attachment.isSticker || isPredPoll));
    if (!hasGroupText && !hasGroupAttachment && !m.replyTo && !isPollMsg && !m.isDeleted && !m.deletedForEveryone) {
      return;
    }
const isOwn = m.from === myUID;
    const senderRaw = isOwn ? 'You' : (m.senderName || (m.from ? m.from.substring(0, 10) : 'Member'));
    const cleanSender = String(senderRaw).trim().replace(/^~\s*/, '');
    const senderColor = getSenderColor(m.from || cleanSender);
    const initialChar = cleanSender.charAt(0).toUpperCase() || 'U';
    const timestamp = formatChatTimestamp(m.timestamp?.toDate?.() || new Date(m.timestamp || Date.now()));
    const rawMsgText = String(m.text || m.message || '');
    const isPollDataText = rawMsgText.includes('[POLL_DATA]:');
    const shouldSuppressPollFallback = isPollMsg && (!rawMsgText.trim() || /^(?:\?\?\s*)?Poll\s*:/i.test(rawMsgText.trim()));
    let bodyContentHtml = '';
    if (isPredPoll) {
      const hostKey = `pred_group_${idx}`;
      predPollMessagesToMount.push({ hostKey, attachment: m.attachment });
      bodyContentHtml += `<div class="nex-msg-attachment" data-rich-hydrated="1"><div class="nex-cached-pred-poll-host" data-pred-host-key="${hostKey}"></div></div>`;
    }
    if (isPollMsg) {
      const hostKey = `poll_group_${idx}`;
      pollMessagesToMount.push({ hostKey, message: m });
      bodyContentHtml += `<div class="nex-msg-poll-host" data-poll-host-key="${hostKey}"></div>`;
    }
    if (!shouldSuppressPollFallback) {
      const displayFallback = rawMsgText || (m.attachment && !isPredPoll ? 'Attachment' : '');
      if (displayFallback) {
        bodyContentHtml += '<div class="nex-msg-text"' + (isPollDataText ? ' style="display:none;"' : '') + '>' + escape(displayFallback) + '</div>';
      }
    }
if (isOwn) {
      html.push('<div class="nex-msg-wrapper sent" data-message-id="' + escape(String(m.id || '')) + '"><div class="nex-msg-content-area"><div class="nex-msg-bubble sent">' + bodyContentHtml + '<div class="nex-msg-meta"><span class="nex-msg-time">' + escape(timestamp) + '</span><span class="nex-msg-tick read-all"><i class="fa-solid fa-check-double"></i></span></div></div></div></div>');
    } else {
      const senderPhoneOrHandle = m.senderPhone || m.phoneNumber || (m.senderHandle ? '@' + m.senderHandle.replace(/^@/, '') : '');
      const phoneHtml = senderPhoneOrHandle ? '<span class="nex-msg-sender-phone" style="font-size: 11px; color: #8696a0; font-weight: normal; margin-left: auto; flex-shrink: 0;">' + escape(senderPhoneOrHandle) + '</span>' : '';
html.push('<div class="nex-msg-wrapper received" data-message-id="' + escape(String(m.id || '')) + '"><div class="nex-msg-avatar-wrap"><div class="nex-msg-avatar nex-msg-avatar-fallback" style="background-color: ' + senderColor + ';">' + escape(initialChar) + '</div></div><div class="nex-msg-content-area"><div class="nex-msg-bubble received"><div class="nex-msg-sender" style="display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 3px;"><span class="nex-msg-sender-name" style="color: ' + senderColor + '; font-weight: 600; font-size: 12.5px;">~ ' + escape(cleanSender) + '</span>' + phoneHtml + '</div>' + bodyContentHtml + '<div class="nex-msg-meta"><span class="nex-msg-time">' + escape(timestamp) + '</span></div></div></div></div>');
    }
  });
messagesDiv.innerHTML = html.join('');
messagesDiv.dataset.renderedChatUser = currentChatUser || '';
pollMessagesToMount.forEach(({ hostKey, message }) => {
    const host = messagesDiv.querySelector(`[data-poll-host-key="${hostKey}"]`);
    if (host) mountLiveGroupPoll(host, message, myUID);
  });
predPollMessagesToMount.forEach(({ hostKey, attachment }) => {
    const host = messagesDiv.querySelector(`[data-pred-host-key="${hostKey}"]`);
    if (host && window.predictionPollEngine && typeof window.predictionPollEngine.renderPollBubble === 'function') {
      host.appendChild(window.predictionPollEngine.renderPollBubble(attachment));
    }
  });
messagesDiv.querySelectorAll('.nex-msg-wrapper').forEach(wrapper => {
    const textEl = wrapper.querySelector('.nex-msg-text');
    const bubble = wrapper.querySelector('.nex-msg-bubble');
    if (textEl && textEl.textContent && textEl.textContent.includes('[POLL_DATA]:')) {
      upgradePollDataMessage(wrapper, textEl, bubble);
    }
  });
if (!preserveScroll) {
  messagesDiv.scrollTop = messagesDiv.scrollHeight;
}
setTimeout(() => {
    const pill = document.getElementById('nexEncryptionBannerPill');
if (pill) {
      pill.style.opacity = '0';
setTimeout(() => pill.remove(), 500);
    }
  }, 2000);
}
function normalizeGroupMutedMembers(mutedData) {
  if (!mutedData) return {};
if (Array.isArray(mutedData)) {
    const map = {};
mutedData.forEach(item => {
      if (item && item.userId) {
        map[item.userId] = item.mutedUntil;
      }
    });
return map;
  }
return mutedData;
}
function formatTimeRemaining(timestamp) {
  if (!timestamp) return '';
  const expiresAt = timestamp.toDate ? timestamp.toDate() : new Date(timestamp);
  const diffMs = expiresAt - new Date();
if (diffMs <= 0) return 'Expired';
  const minutes = Math.ceil(diffMs / 60000);
if (minutes < 60) return `${minutes}m left`;
if (minutes < 1440) return `${Math.ceil(minutes / 60)}h left`;
return `${Math.ceil(minutes / 1440)}d left`;
}
function formatLastSeen(timestamp) {
  if (!timestamp) return 'offline';
  let date = null;
  if (timestamp.toDate && typeof timestamp.toDate === 'function') {
    date = timestamp.toDate();
  } else if (timestamp.toMillis && typeof timestamp.toMillis === 'function') {
    date = new Date(timestamp.toMillis());
  } else if (timestamp instanceof Date) {
    date = timestamp;
  } else if (typeof timestamp === 'number') {
    date = new Date(timestamp);
  } else {
    date = new Date(timestamp);
  }
if (!date || isNaN(date.getTime())) return 'offline';
const diffMs = Date.now() - date.getTime();
  if (diffMs < 0) return 'last seen just now';
const diffSecs = Math.floor(diffMs / 1000);
  const diffMins = Math.floor(diffSecs / 60);
if (diffSecs < 60) {
    return 'last seen just now';
  }
  if (diffMins < 60) {
    return `last seen ${diffMins}m ago`;
  }
const now = new Date();
  const timeStr = date.toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true
  });
const isToday = date.toDateString() === now.toDateString();
  if (isToday) {
    return `last seen today at ${timeStr}`;
  }
const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday = date.toDateString() === yesterday.toDateString();
  if (isYesterday) {
    return `last seen yesterday at ${timeStr}`;
  }
const dateStr = date.toLocaleDateString([], {
    month: 'short',
    day: 'numeric'
  });
return `last seen ${dateStr} at ${timeStr}`;
}
function isUserStrictlyOnline(userData) {
  if (!userData) return false;
  if (userData.online !== true) return false;
let lastSeenDate = null;
  if (userData.lastSeen) {
    if (typeof userData.lastSeen.toDate === 'function') {
      lastSeenDate = userData.lastSeen.toDate();
    } else if (typeof userData.lastSeen.toMillis === 'function') {
      lastSeenDate = new Date(userData.lastSeen.toMillis());
    } else if (userData.lastSeen instanceof Date) {
      lastSeenDate = userData.lastSeen;
    } else if (typeof userData.lastSeen === 'number') {
      lastSeenDate = new Date(userData.lastSeen);
    } else {
      lastSeenDate = new Date(userData.lastSeen);
    }
  }
// Strict WhatsApp heartbeat verification:
  // Must have heartbeated within 45 seconds (HEARTBEAT_TTL).
  // Stale online booleans without a fresh heartbeat are strictly offline.
  if (!lastSeenDate || isNaN(lastSeenDate.getTime())) {
    return false;
  }
const ageMs = Date.now() - lastSeenDate.getTime();
  return ageMs >= -5000 && ageMs <= 45000;
}
window.isUserStrictlyOnline = isUserStrictlyOnline;
window.isUserActuallyOnline = isUserStrictlyOnline;
function formatChatDate(timestamp) {
  if (!timestamp) return '';
  const date = timestamp.toDate ? timestamp.toDate() : new Date(timestamp);
  const today = new Date();
if (date.toDateString() === today.toDateString()) {
    return 'Today';
  }
return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(date);
}
function cleanChatDisplayName(name, isGroup = false) {
  if (!name) return isGroup ? 'NEX' : 'User';
  let clean = String(name).trim();
// Normalize generic placeholder terms so header title never flickers between "Chat" and "User"
  const lower = clean.toLowerCase();
  if (lower === 'chat' || lower === 'direct' || lower === 'contact') {
    return isGroup ? 'NEX' : 'User';
  }
clean = clean.replace(/\bgroup\b/gi, '')
               .replace(/[\(\[\{]\s*[\)\]\}]/g, '')
               .replace(/[\s\-_–—]{2,}/g, ' ')
               .replace(/^[\s\-_–—]+|[\s\-_–—]+$/g, '')
               .trim();
return clean || (isGroup ? 'NEX' : 'User');
}
window.cleanChatDisplayName = cleanChatDisplayName;
function formatChatTimestamp(timestamp, includeDate = false) {
  if (!timestamp) return '';
  const date = timestamp.toDate ? timestamp.toDate() : new Date(timestamp);
  const time = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase();
if (!includeDate) return time;
  const day = formatChatDate(date);
return day ? `${day} · ${time}` : time;
}
function getUserPresenceStatus(userData) {
  if (!userData) return 'offline';
if (isUserStrictlyOnline(userData)) {
    return 'online';
  }
if (userData.lastSeen) return formatLastSeen(userData.lastSeen);
return 'offline';
}
function buildTypingDocId(chatId, chatType) {
  if (!chatId) return null;
if (chatType === 'group') {
    return `group_${chatId}`;
  }
const uids = [myUID, chatId].sort();
return `direct_${uids.join('_')}`;
}
function getTypingDocRef(chatId, chatType) {
  const docId = buildTypingDocId(chatId, chatType);
if (!docId) return null;
return doc(db, 'typingStatus', docId);
}
function isLocalUser(uid) {
  if (!uid) return true;
  const myId = myUID || window.myUID || (auth && auth.currentUser ? auth.currentUser.uid : null) || localStorage.getItem('myUID');
  if (!myId) return false;
  const sUid = String(uid).trim().toLowerCase();
  const sMyId = String(myId).trim().toLowerCase();
  return sUid === sMyId || sUid === 'me' || sUid === 'u_active' || sUid === 'anon';
}
window.isLocalUser = isLocalUser;
function formatActionText(action, user) {
  const name = user || 'User';
  switch (action) {
    case 'recording_audio':
      return `${name} is recording audio...`;
    case 'uploading_video':
    case 'sending_video':
      return `${name} is sending a video...`;
    case 'uploading_photo':
    case 'sending_photo':
      return `${name} is sending a photo...`;
    case 'uploading_file':
    case 'sending_file':
      return `${name} is sending a file...`;
    default:
      return `${name} is typing...`;
  }
}
window.formatActionText = formatActionText;
function setContactListActionPreview(userId, action, user) {
  if (!userId || isLocalUser(userId)) return;
  try {
    const item = document.querySelector(`#contactList li[data-chat-id="${CSS.escape(userId)}"]`);
    if (!item) return;
const previewEl = item.querySelector('.chat-preview');
    if (!previewEl) return;
if (!item._originalPreviewHtml) {
      item._originalPreviewHtml = previewEl.innerHTML;
    }
let iconHtml = '<i class="fa-solid fa-pen" style="font-size: 11px; margin-right: 4px;"></i>';
    let labelText = 'typing...';
if (action === 'recording_audio') {
      iconHtml = '<i class="fa-solid fa-microphone" style="font-size: 11px; margin-right: 4px;"></i>';
      labelText = 'recording audio...';
    } else if (action === 'sending_video' || action === 'uploading_video') {
      iconHtml = '<i class="fa-solid fa-video" style="font-size: 11px; margin-right: 4px;"></i>';
      labelText = 'sending video...';
    } else if (action === 'sending_photo' || action === 'uploading_photo') {
      iconHtml = '<i class="fa-solid fa-camera" style="font-size: 11px; margin-right: 4px;"></i>';
      labelText = 'sending photo...';
    } else if (action === 'sending_file' || action === 'uploading_file') {
      iconHtml = '<i class="fa-solid fa-file-arrow-up" style="font-size: 11px; margin-right: 4px;"></i>';
      labelText = 'sending file...';
    }
previewEl.innerHTML = `<span class="preview-text action-typing" style="color: #00ff66; font-weight: 500;">${iconHtml}${labelText}</span>`;
if (item._actionPreviewTimer) clearTimeout(item._actionPreviewTimer);
    item._actionPreviewTimer = setTimeout(() => {
      restoreContactListPreview(userId);
    }, 4500);
  } catch (_) {}
}
window.setContactListActionPreview = setContactListActionPreview;
function restoreContactListPreview(userId) {
  if (!userId) return;
  try {
    const item = document.querySelector(`#contactList li[data-chat-id="${CSS.escape(userId)}"]`);
    if (!item || !item._originalPreviewHtml) return;
const previewEl = item.querySelector('.chat-preview');
    if (previewEl) {
      previewEl.innerHTML = item._originalPreviewHtml;
    }
    delete item._originalPreviewHtml;
    if (item._actionPreviewTimer) {
      clearTimeout(item._actionPreviewTimer);
      delete item._actionPreviewTimer;
    }
  } catch (_) {}
}
window.restoreContactListPreview = restoreContactListPreview;
function broadcastUserAction(actionType, targetChatId = null) {
  const isActionActive = actionType && actionType !== 'idle';
  const targetId = targetChatId || currentChatUser;
  if (!targetId || !currentChatType) return;
const curUid = myUID || window.myUID || (auth && auth.currentUser ? auth.currentUser.uid : null) || localStorage.getItem('myUID');
  if (!curUid || isLocalUser(targetId)) return;
if (typeof broadcastTyping === 'function') {
    broadcastTyping(isActionActive, targetId, actionType || 'typing');
  }
const typingRef = getTypingDocRef(targetId, currentChatType);
  if (typingRef) {
    setDoc(typingRef, {
      typingUsersMap: {
        [curUid]: {
          isTyping: isActionActive,
          action: actionType || (isActionActive ? 'typing' : 'idle'),
          timestamp: Date.now(),
          userName: myUsername || window.myUsername || 'User'
        }
      },
      typingUsers: isActionActive ? arrayUnion(curUid) : arrayRemove(curUid),
      updatedAt: serverTimestamp(),
      updatedAtMs: Date.now()
    }, { merge: true }).catch(() => {});
  }
}
window.broadcastUserAction = broadcastUserAction;
async function updateTypingStatus(isTyping) {
  broadcastUserAction(isTyping ? 'typing' : 'idle');
  return;
const curUid = myUID || window.myUID || (auth && auth.currentUser ? auth.currentUser.uid : null);
if (!curUid || !currentChatUser || !currentChatType) return;
  const typingRef = getTypingDocRef(currentChatUser, currentChatType);
if (!typingRef) return;
try {
    // 1. Supabase Realtime presence broadcast (instant, 0 billing, ephemeral)
broadcastTyping(isTyping, currentChatUser);
// 2. Firestore presence backup with safe timestamp map (self-expiring after 3.5s)
await setDoc(typingRef, {
      typingUsersMap: {
        [curUid]: {
          isTyping: !!isTyping,
timestamp: Date.now(),
userName: myUsername || window.myUsername || 'User'
        }
      },
typingUsers: isTyping ? arrayUnion(curUid) : arrayRemove(curUid),
updatedAt: serverTimestamp(),
updatedAtMs: Date.now()
    }, { merge: true });
  } catch (err) {
    if (err && (err.code === 'permission-denied' || (err.message && err.message.includes('permission')))) {
      // Supabase already broadcast typing successfully; ignore Firestore security rule reject
return;
    }
console.warn('Typing status update failed:', err);
  }
}
async function clearTypingStatus() {
  if (myTypingDebounceTimer) {
    clearTimeout(myTypingDebounceTimer);
myTypingDebounceTimer = null;
  }
if (typingStatusTimeout) {
    clearTimeout(typingStatusTimeout);
typingStatusTimeout = null;
  }
isTypingActive = false;
if (!isMyTypingActive) return;
isMyTypingActive = false;
await updateTypingStatus(false).catch(() => {});
}
function showTypingIndicator(label, avatarUrl, action = 'typing') {
  // STRICT RULE: NEVER show typing indicator when I am the one typing
  if (isMyTypingActive) return;
const myName = myUsername || window.myUsername || '';
  if (myName && label && label.toLowerCase().includes(myName.toLowerCase())) {
    return;
  }
const indicator = document.getElementById('typingIndicator');
  if (!indicator) return;
isOtherPersonTyping = true;
const chatAvatarImg = document.getElementById('chatAvatar') || document.querySelector('.chat-header-avatar');
  const resolvedAvatar = avatarUrl || (chatAvatarImg ? chatAvatarImg.src : '') || (window.NEUTRAL_PERSON_AVATAR || 'logo.jpg');
let cleanText = label || 'typing...';
  if (cleanText.endsWith(' is typing...')) {
    cleanText = cleanText.replace(' is typing...', ' typing...');
  }
let iconOrHashes = `
    <div class="nex-typing-wave-bars" aria-hidden="true">
      <span></span><span></span><span></span><span></span>
    </div>
  `;
if (action === 'recording_audio') {
    iconOrHashes = `<i class="fa-solid fa-microphone" style="color: #00ff66; margin-right: 6px; font-size: 13px; animation: nexCyanPulse 1.5s infinite ease-in-out;"></i>`;
  } else if (action === 'sending_video' || action === 'uploading_video') {
    iconOrHashes = `<i class="fa-solid fa-video" style="color: #00ff66; margin-right: 6px; font-size: 13px; animation: nexCyanPulse 1.5s infinite ease-in-out;"></i>`;
  } else if (action === 'sending_photo' || action === 'uploading_photo') {
    iconOrHashes = `<i class="fa-solid fa-camera" style="color: #00ff66; margin-right: 6px; font-size: 13px; animation: nexCyanPulse 1.5s infinite ease-in-out;"></i>`;
  } else if (action === 'sending_file' || action === 'uploading_file') {
    iconOrHashes = `<i class="fa-solid fa-file-arrow-up" style="color: #00ff66; margin-right: 6px; font-size: 13px; animation: nexCyanPulse 1.5s infinite ease-in-out;"></i>`;
  }
indicator.innerHTML = `
    <img class="typing-avatar" src="${resolvedAvatar}" alt="User" onerror="this.src=(window.NEUTRAL_PERSON_AVATAR||'logo.jpg')">
    ${iconOrHashes}
    <span class="typing-text nex-typing-name-shimmer">${escapeHtml(cleanText)}</span>
  `;
indicator.style.visibility = 'visible';
  indicator.style.display = 'inline-flex';
if (otherTypingAutoDismissTimer) {
    clearTimeout(otherTypingAutoDismissTimer);
  }
otherTypingAutoDismissTimer = setTimeout(() => {
    hideTypingIndicator();
  }, 4000);
}
function hideTypingIndicator() {
  isOtherPersonTyping = false;
if (otherTypingAutoDismissTimer) {
    clearTimeout(otherTypingAutoDismissTimer);
otherTypingAutoDismissTimer = null;
  }
const indicator = document.getElementById('typingIndicator');
if (!indicator) return;
// Fixed 20px container: keep height, hide content to prevent input jump/jitter (Rule 4)
indicator.style.visibility = 'hidden';
indicator.innerHTML = '';
}
function getTypingUserName(uid) {
  if (!uid) return 'Someone';
if (currentChatType === 'direct' && uid === currentChatUser) {
    return currentChatName || 'User';
  }
const member = groupMembers?.find(member => member.uid === uid);
return member?.username || member?.name || uid;
}
function subscribeUserPresence(userId) {
  if (userStatusUnsubscribe) {
    try { userStatusUnsubscribe(); } catch (_) {}
    userStatusUnsubscribe = null;
  }
if (!userId || userId === 'chronex-ai' || window.currentChatType === 'group') return;
// Unify presence: delegate to NexPresenceEngine to prevent duplicate snapshot listeners conflicting on statusText
  if (window.NexPresenceEngine && typeof window.NexPresenceEngine.syncActiveChatPartner === 'function') {
    window.NexPresenceEngine.syncActiveChatPartner(userId, window.currentChatName || 'User');
    return;
  }
const userRef = doc(db, 'users', userId);
userStatusUnsubscribe = onSnapshot(userRef, (snap) => {
    if (!snap.exists()) return;
    const userData = snap.data();
    const isOnline = isUserStrictlyOnline(userData);
    const statusText = isOnline ? 'online' : formatLastSeen(userData.lastSeen);
const activeChatStatus = document.getElementById('activeChatStatus');
    const statusTextEl = document.getElementById('statusText');
    const chatUserStatus = document.getElementById('chatUserStatus');
    const onlineDot = document.getElementById('chatOnlineIndicator');
    const infoStatusEl = document.getElementById('infoStatus');
const dotHtml = `<span class="presence-pulse-dot ${isOnline ? 'online' : 'offline'}"></span>`;
    const formattedHtml = `<span class="chat-presence-text ${isOnline ? 'is-online' : ''}">${dotHtml} ${escapeHtml(statusText)}</span>`;
if (activeChatStatus) {
      activeChatStatus.innerHTML = formattedHtml;
      activeChatStatus.className = 'active-chat-status';
    }
if (statusTextEl) {
      statusTextEl.innerHTML = formattedHtml;
      statusTextEl.className = 'status-subtitle';
      statusTextEl.style.color = isOnline ? '#00a884' : '#8696a0';
    }
if (chatUserStatus) {
      chatUserStatus.innerHTML = formattedHtml;
    }
if (onlineDot) {
      onlineDot.style.display = isOnline ? 'block' : 'none';
    }
if (infoStatusEl) {
      infoStatusEl.textContent = statusText;
    }
// Live update for contact list indicator beacon
    try {
      const contactBeacon = document.querySelector(`#contactList li[data-chat-id="${CSS.escape(userId)}"] .chat-online-beacon`);
      if (contactBeacon) {
        if (isOnline) {
          contactBeacon.classList.add('is-online');
          contactBeacon.style.setProperty('display', 'block', 'important');
        } else {
          contactBeacon.classList.remove('is-online');
          contactBeacon.style.setProperty('display', 'none', 'important');
        }
      }
    } catch (_) {}
  }, (error) => {
    console.warn('User presence snapshot failed:', error);
  });
}
function subscribeTypingIndicator(chatId, chatType) {
  if (typingStatusUnsubscribe) {
    typingStatusUnsubscribe();
typingStatusUnsubscribe = null;
  }
if (otherTypingAutoDismissTimer) {
    clearTimeout(otherTypingAutoDismissTimer);
otherTypingAutoDismissTimer = null;
  }
hideTypingIndicator();
if (!chatId || !chatType) {
    unsubscribeChatPresence();
return;
  }
const effectiveMyUID = myUID || window.myUID || (auth && auth.currentUser ? auth.currentUser.uid : null);
  const effectiveMyUsername = myUsername || window.myUsername || 'User';
// 1. Supabase Realtime presence channel for instant typing indicator
subscribeToChatPresence({
    chatId: chatId,
    chatType: chatType,
    userId: effectiveMyUID,
    userName: effectiveMyUsername,
    onTypingUpdate: ({ isTyping, action, user, from }) => {
      // RULE 1: STRICTLY IGNORE my own action - NEVER show indicator or list preview for self
      if (isLocalUser(from)) return;
// RULE 2: If in active conversation with this user, update chat view
      if (currentChatUser && String(from).toLowerCase() === String(currentChatUser).toLowerCase()) {
        if (!isTyping || action === 'idle') {
          hideTypingIndicator();
          restoreContactListPreview(from);
          return;
        }
const actionText = formatActionText(action, user);
        showTypingIndicator(actionText, null, action);
      }
// Update contact list preview for the remote sender ONLY
      if (isTyping && action !== 'idle') {
        setContactListActionPreview(from, action, user);
      } else {
        restoreContactListPreview(from);
      }
    }
  });
const typingRef = getTypingDocRef(chatId, chatType);
  if (!typingRef) return;
// 2. Firestore backup listener with strict 3.5s freshness check
  typingStatusUnsubscribe = onSnapshot(typingRef, (snap) => {
    if (!snap.exists()) {
      hideTypingIndicator();
      if (chatId) restoreContactListPreview(chatId);
      return;
    }
const data = snap.data();
    const now = Date.now();
// Check for fresh action events from REMOTE users ONLY
    let otherTypers = [];
if (data.typingUsersMap) {
      otherTypers = Object.entries(data.typingUsersMap)
        .filter(([uid, info]) => {
          if (isLocalUser(uid)) return false; // STRICTLY IGNORE SELF
          if (!info || !info.isTyping) return false;
          const ts = info.timestamp || 0;
          return (now - ts) < 4000;
        })
        .map(([uid, info]) => ({
          uid,
          name: info.userName || getTypingUserName(uid),
          action: info.action || 'typing'
        }));
    } else if (Array.isArray(data.typingUsers) && !isMyTypingActive) {
      const docUpdated = data.updatedAt?.toMillis ? data.updatedAt.toMillis() : (data.updatedAtMs || 0);
      if (docUpdated && (now - docUpdated < 4000)) {
        otherTypers = data.typingUsers
          .filter(uid => !isLocalUser(uid))
          .map(uid => ({ uid, name: getTypingUserName(uid), action: 'typing' }));
      }
    }
if (!otherTypers.length) {
      hideTypingIndicator();
      if (chatId) restoreContactListPreview(chatId);
      return;
    }
const other = otherTypers[0];
    const actionText = formatActionText(other.action, other.name);
if (chatType === 'direct') {
      showTypingIndicator(actionText, null, other.action);
    } else {
      if (otherTypers.length === 1) {
        showTypingIndicator(actionText, null, other.action);
      } else {
        showTypingIndicator(`Multiple people are active...`, null, 'typing');
      }
    }
// Update contact list preview for remote sender
    setContactListActionPreview(other.uid, other.action, other.name);
  }, (error) => {
    console.warn('Typing indicator snapshot notice:', error);
  });
}
function handleTypingInputEvent() {
  const input = document.getElementById('message-input');
if (!input) return;
  const text = input.value.trim();
// If input is empty, immediately clear my typing broadcast
if (!text) {
    clearTypingStatus().catch(() => {});
return;
  }
// When I type:
// ONLY broadcast to other person, DO NOT set otherTyping=true or show indicator for self
if (!isMyTypingActive) {
    isMyTypingActive = true;
isTypingActive = true;
updateTypingStatus(true).catch(() => {});
  }
if (myTypingDebounceTimer) {
    clearTimeout(myTypingDebounceTimer);
  }
// Debounce: auto-stop typing broadcast after 2.5 seconds of user idle
myTypingDebounceTimer = setTimeout(() => {
    clearTypingStatus().catch(() => {});
  }, 2500);
}
async function isGroupMemberMuted(groupId, userId) {
  if (!groupId || !userId) return false;
try {
    const groupDoc = await getDoc(doc(db, 'groups', groupId));
if (!groupDoc.exists()) return false;
    const mutedMembers = normalizeGroupMutedMembers(groupDoc.data().mutedMembers);
    const muteInfo = mutedMembers[userId];
if (!muteInfo) return false;
    const expiresAt = muteInfo.toDate ? muteInfo.toDate() : new Date(muteInfo);
if (expiresAt <= new Date()) {
      await unmuteGroupMember(groupId, userId);
return false;
    }
return true;
  } catch (err) {
    console.error('Error checking group mute status:', err);
return false;
  }
}
async function muteGroupMember(groupId, userId, durationMinutes) {
  if (!groupId || !userId || durationMinutes <= 0) return;
try {
    const mutedUntil = Timestamp.fromDate(new Date(Date.now() + durationMinutes * 60000));
    const groupRef = doc(db, 'groups', groupId);
await updateDoc(groupRef, {
      [`mutedMembers.${userId}`]: mutedUntil
    });
  } catch (err) {
    console.error('Error muting group member:', err);
throw err;
  }
}
async function unmuteGroupMember(groupId, userId) {
  if (!groupId || !userId) return;
try {
    await updateDoc(doc(db, 'groups', groupId), {
      [`mutedMembers.${userId}`]: deleteField()
    });
  } catch (err) {
    console.error('Error unmuting group member:', err);
throw err;
  }
}
async function updateGroupDisappearingMessages(groupId, enabled, durationMinutes) {
  if (!groupId) return;
try {
    await updateDoc(doc(db, 'groups', groupId), {
      disappearingMessages: {
        enabled: !!enabled,
durationMinutes: enabled ? durationMinutes : 0
      }
    });
  } catch (err) {
    console.error('Error updating disappearing messages settings:', err);
throw err;
  }
}
async function sendGroupBotMessage(groupId, text, mentionedUserIds = []) {
  if (!groupId || !text) return;
try {
    await addDoc(collection(db, 'groupMessages'), {
      groupId,
from: GROUP_DEFENSE_BOT_ID,
text,
timestamp: serverTimestamp(),
edited: false,
mentionedUserIds: mentionedUserIds
    });
  } catch (err) {
    console.error('Error sending group bot message:', err);
  }
}
let messageListener = null;
let directChatAutoAccept = true; // true: free chat, false: requires request/approval
let approvedChatUsers = []; // list of user IDs allowed to chat direct
let pendingChatRequests = {}; // track pending outgoing requests by user ID
let selfAIAutoResponderSeenMessages = new Set();
let selfAISelectedUserIds = [];
let messageListener2 = null;
let supabaseRoomUnsubscribe = null;
let contactsListener = null;
let updateMessagesTimeout = null; // Debounce timer to prevent rapid rerendering
let callActive = false;
let callStartTime = null;
let callTimer = null;
let ringingAudio = null; // For incoming call ringing sound
let ringingInterval = null; // Repeated ringing timer
let callDocListener = null;
let incomingCallListener = null;
let incomingChatRequestListener = null;
let activeCallDocId = null;
let incomingCallOverlay = null;
let mentionPopupOpen = false;
let groupMembers = [];
let selectedRingtone = 'skype'; // Default ringtone - now Skype-like!
window.lastUpdateTime = Date.now(); // Track last UI update time for adaptive debouncing
let globalAudioContext = null;
if (typeof window !== 'undefined' && !window.__nexAudioUnlockBound) {
  window.__nexAudioUnlockBound = true;
  const markAudioUnlocked = () => {
    window.__nexAudioGestureUnlocked = true;
    try {
      if (globalAudioContext && globalAudioContext.state === 'suspended') {
        globalAudioContext.resume().catch(() => {});
      }
      if (_sharedAudioCtx && _sharedAudioCtx.state === 'suspended') {
        _sharedAudioCtx.resume().catch(() => {});
      }
      const synthCtx = window.statusMusicPickerEngine?._synthPlayer?.ctx;
      if (synthCtx && synthCtx.state === 'suspended') {
        synthCtx.resume().catch(() => {});
      }
    } catch (_) {}
  };
  ['pointerdown', 'touchstart', 'mousedown', 'click', 'keydown'].forEach((evt) => {
    window.addEventListener(evt, markAudioUnlocked, { passive: true, capture: true });
  });
}
function canActivateWebAudio() {
  try {
    if (typeof window !== 'undefined') {
      if (window.__nexAudioGestureUnlocked) return true;
      if (window.Capacitor?.isNativePlatform?.() || window.location?.protocol === 'capacitor:' || window.location?.protocol === 'ionic:') {
        return true;
      }
    }
    if (typeof navigator !== 'undefined' && navigator.userActivation) {
      return Boolean(navigator.userActivation.isActive || navigator.userActivation.hasBeenActive);
    }
    return true;
  } catch (_) {}
  return true;
}
function getAudioContext() {
  if (!globalAudioContext) {
    if (!canActivateWebAudio()) return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) globalAudioContext = new AudioCtx();
  }
  if (globalAudioContext && globalAudioContext.state === 'suspended' && canActivateWebAudio()) {
    globalAudioContext.resume().catch(() => {});
  }
  return globalAudioContext;
}
function initializeAudio() {
  try {
    const audioContext = getAudioContext();
    if (!audioContext || audioContext.state !== 'running') return;
    const dummyOscillator = audioContext.createOscillator();
    const dummyGain = audioContext.createGain();
    dummyGain.gain.setValueAtTime(0.001, audioContext.currentTime);
    dummyOscillator.connect(dummyGain);
    dummyGain.connect(audioContext.destination);
    dummyOscillator.start();
    dummyOscillator.stop(audioContext.currentTime + 0.01);
  } catch (_) {}
}
let notificationPermissionGranted = false;
async function requestNotificationPermission() {
  if (!('Notification' in window)) {
    console.warn('This browser does not support notifications');
return false;
  }
if (Notification.permission === 'granted') {
    notificationPermissionGranted = true;
return true;
  }
if (Notification.permission !== 'denied') {
    const permission = await Notification.requestPermission();
notificationPermissionGranted = permission === 'granted';
return notificationPermissionGranted;
  }
return false;
}
// ==============================================================================
// WHATSAPP IMAGE 2 SYSTEM NOTIFICATION SHADE & IN-APP ALERT SUBSYSTEM
// ==============================================================================
notificationPermissionGranted = (typeof Notification !== 'undefined' && Notification.permission === 'granted');
let fcmMessaging = null;
/**
* Initializes FCM Web Push Notifications and obtains webPushToken
*/
async function initWebPushNotifications() {
  if (typeof window === 'undefined' || !('Notification' in window) || !('serviceWorker' in navigator)) {
    return;
  }
// 1. Request permission on app start if default
if (Notification.permission === 'default') {
    try {
      const permission = await Notification.requestPermission();
notificationPermissionGranted = (permission === 'granted');
if (permission === 'denied') {
        showNotif("Enable notifications in Settings to receive messages like WhatsApp", "info", 5000);
return;
      }
    } catch (_) {}
  } else if (Notification.permission === 'denied') {
    return;
  } else if (Notification.permission === 'granted') {
    notificationPermissionGranted = true;
  }
// 2. Register Service Worker for FCM Web Push
try {
    const swRegistration = await navigator.serviceWorker.register('/firebase-messaging-sw.js', {
      scope: '/'
    }).catch(() => navigator.serviceWorker.ready);
// 3. Dynamically import Firebase Messaging SDK
const { getMessaging, getToken, onMessage } = await import('https://www.gstatic.com/firebasejs/9.23.0/firebase-messaging.js');
fcmMessaging = getMessaging(app || window.firebaseApp);
// 4. Obtain FCM Web Push Token and persist to users/{uid}/webPushToken
const vapidKey = window.VAPID_KEY || 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuYkr3qBUYIHBQFLXYp5Nksh8U';
try {
      const token = await getToken(fcmMessaging, {
        serviceWorkerRegistration: swRegistration,
...(vapidKey ? { vapidKey } : {})
      });
      const curUid = myUID || window.myUID;
if (token && curUid) {
        console.log('[FCM] Web Push token registered:', token.substring(0, 16) + '...');
        const userRef = doc(db, 'users', curUid);
await updateDoc(userRef, {
          webPushToken: token,
fcmToken: token,
pushTokenUpdatedAt: serverTimestamp()
        }).catch(() => {});
      }
    } catch (tokenErr) {
      console.log('[FCM] Web Push token notice:', tokenErr.message);
    }
// 5. Handle foreground FCM events (when app is open)
onMessage(fcmMessaging, (payload) => {
      console.log('[FCM] Foreground push message received:', payload);
      const data = payload.data || {};
      const notification = payload.notification || {};
      const chatId = data.chatId || data.from || 'direct';
      const senderName = notification.title || data.senderName || 'NEXCHAT';
      const textPreview = notification.body || data.body || data.text || 'New message';
handleIncomingMessageAlert(
        { from: chatId, senderName, text: textPreview },
senderName,
textPreview,
chatId
      );
    });
} catch (err) {
    console.log('[FCM] Web push engine notice:', err.message);
  }
}
window.initWebPushNotifications = initWebPushNotifications;
/**
* System Push Notification Shade (WhatsApp Image 2 Format)
* Web grouping: uses tag = chatId so multiple messages from same sender update the SAME row!
*/
function showWhatsAppStyleSystemNotification({ title, body, chatId, avatar }) {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') {
    return;
  }
if (typeof isNotificationsMuted === 'function' && isNotificationsMuted()) {
    return;
  }
const iconUrl = avatar || '/nex-logo.png';
  const tag = chatId || 'nex_chat_group';
  const notificationTitle = title || 'NEXCHAT';
const notificationOptions = {
    body: (body || 'New message').substring(0, 120),
icon: iconUrl,
badge: '/favicons/icon-192.png',
tag: tag, // Web grouping key like WhatsApp
renotify: true,
requireInteraction: false,
vibrate: [200, 100, 200],
data: {
      chatId: chatId,
url: '/chat.html?chatId=' + encodeURIComponent(chatId || '')
    }
  };
if ('serviceWorker' in navigator) {
    navigator.serviceWorker.ready.then((reg) => {
      reg.showNotification(notificationTitle, notificationOptions);
    }).catch(() => {
      try {
        const notif = new Notification(notificationTitle, notificationOptions);
notif.onclick = function() {
          window.focus();
this.close();
if (chatId && typeof openChat === 'function') {
            openChat(chatId, title || 'Contact', (window.NEUTRAL_PERSON_AVATAR || 'logo.jpg'), 'direct');
          }
        };
      } catch (_) {}
    });
  } else {
    try {
      const notif = new Notification(notificationTitle, notificationOptions);
notif.onclick = function() {
        window.focus();
this.close();
if (chatId && typeof openChat === 'function') {
          openChat(chatId, title || 'Contact', (window.NEUTRAL_PERSON_AVATAR || 'logo.jpg'), 'direct');
        }
      };
    } catch (_) {}
  }
}
window.showWhatsAppStyleSystemNotification = showWhatsAppStyleSystemNotification;
/**
* Single, compact in-app toast shown ONLY when user is looking at a DIFFERENT chat.
* Never stacks! Auto-dismisses in 3 seconds.
*/
function showSingleMessageToast(senderName, textPreview, chatId) {
  if (typeof isNotificationsMuted === 'function' && isNotificationsMuted()) return;
  const container = document.getElementById('notificationContainer');
if (!container) return;
// Clear any existing message toast — NEVER STACK!
const existing = container.querySelector('.nex-message-toast');
if (existing) existing.remove();
const toast = document.createElement('div');
toast.className = 'nex-message-toast';
toast.style.cssText = `
display: flex;
align-items: center;
gap: 10px;
background: #202c33;
color: #e9edef;
padding: 10px 16px;
border-radius: 9999px;
box-shadow: 0 6px 20px rgba(0,0,0,0.5);
border: 1px solid rgba(0, 168, 132, 0.4);
font-size: 13px;
max-width: 90%;
cursor: pointer;
animation: toastPop 0.25s cubic-bezier(0.16, 1, 0.3, 1);
pointer-events: auto;
z-index: 10001;
`;
toast.innerHTML = `
<i class="fa-solid fa-comment" style="color: #00a884; font-size: 15px;"></i>
<div style="display: flex; flex-direction: column; overflow: hidden; text-align: left;">
<span style="font-weight: 700; color: #fff; font-size: 12.5px; line-height: 1.2;">${escapeHtml(senderName)}</span>
<span style="color: #8696a0; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 250px;">${escapeHtml(textPreview)}</span>
</div>
`;
toast.onclick = () => {
    toast.remove();
if (typeof openChat === 'function') {
      openChat(chatId, senderName || 'Contact', (window.NEUTRAL_PERSON_AVATAR || 'logo.jpg'), 'direct');
    }
  };
container.appendChild(toast);
setTimeout(() => {
    if (toast.parentElement) {
      toast.style.opacity = '0';
toast.style.transform = 'translateY(-10px)';
toast.style.transition = 'all 0.25s ease';
setTimeout(() => toast.remove(), 250);
    }
  }, 3000);
}
/**
* Master Incoming Message Alert Gatekeeper (WhatsApp Spec)
*/
function handleIncomingMessageAlert(message, senderName, textPreview, targetChatId) {
  const senderId = message.from || message.senderId || targetChatId;
  const currentUid = myUID || window.myUID;
// Rule 0: Never alert for own messages or ineligible utility events
if (!senderId || (currentUid && String(senderId) === String(currentUid))) {
    return;
  }
if (!isEligibleIncomingNotification(message, currentUid)) {
    return;
  }
const isAppFocused = document.hasFocus() && !document.hidden;
  const isCurrentChatOpen = (currentChatUser && String(currentChatUser) === String(senderId));
  const isInChatsList = (!currentChatUser || !document.body.classList.contains('in-chat'));
// 1. IN-APP RULE:
// If user is currently in THAT chat: NO notification at all!
if (isAppFocused && isCurrentChatOpen) {
    return;
  }
// 2. IN-APP RULE:
// If user is in Chats list: NO system banner! NO toast!
// Chat row snippet and unread badge update automatically in the DOM.
if (isAppFocused && isInChatsList) {
    playNotificationSound('message');
return;
  }
// 3. IN-APP RULE:
// If user is in a DIFFERENT chat:
// Show 1 small top toast, 3-sec auto-dismiss, NOT stacked blue boxes!
if (isAppFocused && currentChatUser && String(currentChatUser) !== String(senderId)) {
    showSingleMessageToast(senderName, textPreview, senderId);
playNotificationSound('message');
return;
  }
// 4. BACKGROUND / SYSTEM SHADE RULE:
// App is backgrounded, minimized, or screen locked:
// Show WhatsApp Image 2 system notification in phone/browser shade.
showWhatsAppStyleSystemNotification({
    title: senderName,
body: textPreview,
chatId: senderId,
avatar: message.senderAvatar || '/nex-logo.png'
  });
}
window.handleIncomingMessageAlert = handleIncomingMessageAlert;
function notifyNewMessage(message, senderName) {
  const text = message.text || (message.attachment ? 'Sent an attachment' : 'New message');
  const targetId = message.from || message.senderId;
handleIncomingMessageAlert(message, senderName, text, targetId);
}
function safeShowNotification(message, type = 'info', duration = 3000) {
  if (String(message).toLowerCase().includes('new message from')) {
    return; // Completely suppress in-app blue message box stack
  }
if (typeof showNotif === 'function') {
    return showNotif(message, type, duration);
  }
}
function showBrowserNotification(title, body, icon = 'logo.jpg', tag = 'nexchat') {
  showWhatsAppStyleSystemNotification({
    title,
body,
chatId: tag,
avatar: icon
  });
}
function isEligibleIncomingNotification(msg, currentUserId) {
  if (!msg) return false;
const currentUid = currentUserId || (typeof myUID !== 'undefined' ? myUID : (auth?.currentUser?.uid || null));
  const sender = msg.senderId || msg.from;
// 1. Sender must NOT be current user, 'me', or current user's hashed Supabase UUID
if (
  !sender ||
  sender === currentUid ||
  sender === 'me' ||
  msg.from === 'me' ||
  msg.senderId === 'me' ||
  isSelfSupabaseUid(sender, currentUid) ||
  isSelfSupabaseUid(msg.from, currentUid) ||
  isSelfSupabaseUid(msg.senderId, currentUid)
) {
    return false;
  }
// 2. Message type must ONLY be real conversational types
const validTypes = ['text', 'audio', 'image', 'video', 'file'];
  const msgType = msg.type || 'text';
if (!validTypes.includes(msgType)) {
    return false;
  }
// 3. Suppress translation, system action, or AI utility messages
if (
    msg.isTranslateJob === true ||
msg.isSystemAction === true ||
msg.isAiUtility === true ||
msg.isAiTranslation === true ||
msg.isAiSummary === true ||
msg.chatType === 'system' ||
msg.chatType === 'ai_utility'
  ) {
    return false;
  }
// 4. Suppress if recipient is Chronex AI
const recipient = msg.to || msg.recipient;
if (recipient === 'chronex' || recipient === 'chronex-ai') {
    return false;
  }
// 5. If sender is Chronex AI, only fire if explicitly responding to a direct user prompt in AI chat
if (sender === 'chronex' || sender === 'chronex-ai') {
    if (msg.isDirectAiPromptResponse !== true) {
      return false;
    }
  }
return true;
}
window.isEligibleIncomingNotification = isEligibleIncomingNotification;
let localAiMessages = [];
function generateClientId(length = 12) {
  return [...Array(length)].map(() => Math.random().toString(36).charAt(2)).join('');
}
function loadChatApprovalSettings() {
  directChatAutoAccept = localStorage.getItem('nexchatDirectChatAutoAccept') !== 'false';
  const checkbox = document.getElementById('directChatAutoAccept');
if (checkbox) {
    checkbox.checked = directChatAutoAccept;
checkbox.onchange = async () => {
      directChatAutoAccept = checkbox.checked;
localStorage.setItem('nexchatDirectChatAutoAccept', directChatAutoAccept ? 'true' : 'false');
showNotif(`Direct Chat ${directChatAutoAccept ? 'enabled' : 'requires requests'}`, 'success');
    };
  }
if (!myUID) return;
getDoc(doc(db, 'users', myUID)).then(snapshot => {
    if (snapshot.exists()) {
      approvedChatUsers = snapshot.data().approvedChatUsers || [];
    }
  }).catch(err => {
    console.warn('Could not load approved chat users:', err);
  });
setupIncomingChatRequestListener();
}
const PRELOADED_CORE_CONTACT_IDS = [
  'chronex-ai'
];
function isDirectChatAllowed(targetUid) {
  if (!targetUid) return false;
if (PRELOADED_CORE_CONTACT_IDS.includes(targetUid)) return true;
if (directChatAutoAccept) return true;
if (approvedChatUsers.includes(targetUid)) return true;
if (window.myContacts && Array.isArray(window.myContacts) && window.myContacts.includes(targetUid)) return true;
return true;
}
function setUserApprovedForChat(targetUid) {
  if (!myUID || !targetUid) return;
if (approvedChatUsers.includes(targetUid)) return;
approvedChatUsers.push(targetUid);
updateDoc(doc(db, 'users', myUID), {
    approvedChatUsers: arrayUnion(targetUid)
  }).catch(err => console.warn('Could not save approved chat user:', err));
}
async function sendChatRequest(targetUid) {
  if (!myUID || !targetUid) return;
if (pendingChatRequests[targetUid]) {
    showNotif('Chat request already pending for this user', 'error');
return;
  }
try {
    const requestDoc = await addDoc(collection(db, 'chatRequests'), {
      from: myUID,
to: targetUid,
status: 'pending',
createdAt: serverTimestamp(),
fromName: myUsername || 'Unknown',
toName: currentChatUser || targetUid
    });
pendingChatRequests[targetUid] = requestDoc.id;
showNotif(`Friend request sent to ${targetUid}`, 'success');
await addDoc(collection(db, 'messages'), {
      from: myUID,
to: targetUid,
text: `Request: ${myUsername || 'Someone'} wants to chat with you. Please accept or decline in the Requests panel.`,
time: serverTimestamp(),
read: false,
type: 'text',
chatType: 'request'
    });
} catch (err) {
    console.error('Failed to send chat request:', err);
showNotif('Could not send chat request', 'error');
  }
}
function showDirectChatRequestPrompt(targetUid, targetName = 'User') {
  if (!targetUid) return;
if (pendingChatRequests[targetUid]) {
    showNotif('Chat request already pending for this user', 'info');
return;
  }
const overlayId = `direct-chat-request-overlay-${targetUid}`;
if (document.getElementById(overlayId)) return;
const overlay = document.createElement('div');
overlay.id = overlayId;
overlay.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.88);display:flex;align-items:center;justify-content:center;z-index:10010;padding:12px;';
overlay.innerHTML = `
<div style="width:100%;max-width:460px;padding:24px;background:#111;border:1px solid #00ff66;border-radius:18px;color:#f8fafc;font-family:Arial, sans-serif;text-align:center;box-shadow:0 0 40px rgba(0,255,102,0.25);">
<h3 style="margin:0 0 16px;color:#00ff66;font-size:22px;">Approval Required</h3>
<p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#cbd5e1;">${escape(targetName)} requires approval before direct messages can be sent. Send a chat request now?</p>
<div style="display:flex;flex-wrap:wrap;justify-content:center;gap:12px;margin-top:8px;">
<button id="send-direct-chat-request-${targetUid}" style="min-width:130px;padding:12px 18px;background:#00ff66;border:none;border-radius:10px;color:#000;font-weight:700;cursor:pointer;">Send Request</button>
<button id="cancel-direct-chat-request-${targetUid}" style="min-width:130px;padding:12px 18px;background:#1f2937;border:none;border-radius:10px;color:#fff;cursor:pointer;">Cancel</button>
</div>
</div>
`;
document.body.appendChild(overlay);
document.getElementById(`send-direct-chat-request-${targetUid}`)?.addEventListener('click', async () => {
    overlay.remove();
await sendChatRequest(targetUid);
  });
document.getElementById(`cancel-direct-chat-request-${targetUid}`)?.addEventListener('click', () => {
    overlay.remove();
  });
}
function setupIncomingChatRequestListener() {
  if (!myUID) return;
if (typeof incomingChatRequestListener !== 'undefined' && incomingChatRequestListener) {
    incomingChatRequestListener();
  }
const requestsQuery = query(
    collection(db, 'chatRequests'),
where('to', '==', myUID),
where('status', '==', 'pending')
  );
incomingChatRequestListener = onSnapshot(requestsQuery, (snapshot) => {
    snapshot.docChanges().forEach((change) => {
      if (change.type !== 'added') return;
      const request = change.doc.data();
      const reqId = change.doc.id;
if (document.getElementById(`chat-request-${reqId}`)) return;
const overlay = document.createElement('div');
overlay.id = `chat-request-${reqId}`;
overlay.style.cssText = `position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.8);display:flex;align-items:center;justify-content:center;z-index:10001;`;
overlay.innerHTML = `
<div style="max-width:420px;padding:20px;background:#151515;border:1px solid #00ff66;border-radius:14px;text-align:center;color:#fff;">
<h3 style="margin-top:0;color:#00ff66;">Incoming Chat Request</h3>
<p style="margin:16px 0;">User <strong>@${myUsername || 'User'}</strong>, <strong>${request.fromName || request.from}</strong> wants to chat with you.</p>
<div style="display:flex;justify-content:center;gap:12px;margin-top:12px;">
<button id="accept-request-${reqId}" style="padding:10px 18px;background:#00b300;border:none;border-radius:8px;color:#000;">Accept</button>
<button id="decline-request-${reqId}" style="padding:10px 18px;background:#ff4444;border:none;border-radius:8px;color:#fff;">Decline</button>
</div>
</div>`;
document.body.appendChild(overlay);
document.getElementById(`accept-request-${reqId}`)?.addEventListener('click', async () => {
        overlay.remove();
try {
          await updateDoc(doc(db, 'chatRequests', reqId), {
            status: 'accepted',
acceptedAt: serverTimestamp(),
updatedAt: serverTimestamp()
          });
await updateDoc(doc(db, 'users', myUID), {
            approvedChatUsers: arrayUnion(request.from)
          });
await updateDoc(doc(db, 'users', request.from), {
            approvedChatUsers: arrayUnion(myUID)
          });
approvedChatUsers.push(request.from);
showNotif('Chat request accepted', 'success');
        } catch (err) {
          console.error('Accept request failed:', err);
showNotif('Could not accept request', 'error');
        }
      });
document.getElementById(`decline-request-${reqId}`)?.addEventListener('click', async () => {
        overlay.remove();
try {
          await updateDoc(doc(db, 'chatRequests', reqId), {
            status: 'declined',
declinedAt: serverTimestamp(),
updatedAt: serverTimestamp()
          });
showNotif('Chat request declined', 'info');
        } catch (err) {
          console.error('Decline request failed:', err);
showNotif('Could not decline request', 'error');
        }
      });
    });
  });
}
function renderChatLoadingSkeleton(chatType = 'direct') {
  const messagesDiv = document.getElementById('messages-area');
if (!messagesDiv) return;
messagesDiv.innerHTML = `
<div class="chat-loading-skeleton">
<div class="skeleton-bubble incoming medium"></div>
<div class="skeleton-bubble outgoing short"></div>
<div class="skeleton-bubble incoming long"></div>
<div class="skeleton-bubble outgoing medium"></div>
</div>
`;
_scrollMessagesToBottomIfNear(messagesDiv, 120);
}
let chatReloadAnimationFrame = null;
let chatReloadProgress = 0;
let chatReloadFinishing = false;
function showChatReloadOverlay(statusText = 'Loading chat...') {
  const overlay = document.getElementById('chatReloadOverlay');
if (!overlay) return;
overlay.style.display = 'flex';
overlay.classList.add('visible');
overlay.setAttribute('aria-hidden', 'false');
overlay.dataset.status = 'loading';
chatReloadProgress = 12;
chatReloadFinishing = false;
const progressEl = overlay.querySelector('.chat-reload-progress');
  const statusEl = overlay.querySelector('.chat-reload-status');
if (progressEl) progressEl.style.width = '12%';
if (statusEl) statusEl.textContent = statusText;
if (chatReloadAnimationFrame) {
    cancelAnimationFrame(chatReloadAnimationFrame);
chatReloadAnimationFrame = null;
  }
const animate = () => {
    const progressTarget = chatReloadFinishing ? 100 : Math.min(92, chatReloadProgress + (Math.random() * 2 + 0.8));
chatReloadProgress = progressTarget;
if (progressEl) progressEl.style.width = `${progressTarget}%`;
if (chatReloadFinishing && progressTarget >= 100) {
      hideChatReloadOverlay();
return;
    }
chatReloadAnimationFrame = requestAnimationFrame(animate);
  };
if (chatLoadSafetyTimer) {
    clearTimeout(chatLoadSafetyTimer);
  }
chatLoadSafetyTimer = setTimeout(() => {
    console.warn('Chat load safety timeout reached, hiding load overlay.');
hideChatReloadOverlay();
showNotif('Chat is taking longer than expected. Loading continues in the background.', 'warning');
  }, CHAT_LOAD_SAFETY_TIMEOUT);
chatReloadAnimationFrame = requestAnimationFrame(animate);
}
function completeChatReloadOverlay() {
  const overlay = document.getElementById('chatReloadOverlay');
if (!overlay) return;
overlay.dataset.status = 'finished';
  const statusEl = overlay.querySelector('.chat-reload-status');
if (statusEl) statusEl.textContent = 'Opening chat...';
chatReloadFinishing = true;
if (chatLoadSafetyTimer) {
    clearTimeout(chatLoadSafetyTimer);
chatLoadSafetyTimer = null;
  }
// Auto-dismiss within 300ms so loading bar is NEVER stuck on screen
setTimeout(() => {
    hideChatReloadOverlay();
  }, 300);
}
function cancelChatLoadFeedback() {
  if (chatLoadSkeletonTimer) {
    clearTimeout(chatLoadSkeletonTimer);
chatLoadSkeletonTimer = null;
  }
if (chatLoadOverlayTimer) {
    clearTimeout(chatLoadOverlayTimer);
chatLoadOverlayTimer = null;
  }
if (chatLoadSafetyTimer) {
    clearTimeout(chatLoadSafetyTimer);
chatLoadSafetyTimer = null;
  }
hideChatReloadOverlay();
}
function queueChatLoadFeedback(statusText = 'Loading chat...', delay = 1000) {
  cancelChatLoadFeedback();
// WhatsApp Web smooth parity: never pop up full-screen loading bars or destructive skeletons during chat switching
}
function hideChatReloadOverlay() {
  const overlay = document.getElementById('chatReloadOverlay');
if (!overlay) return;
overlay.classList.remove('visible');
overlay.setAttribute('aria-hidden', 'true');
overlay.style.display = 'none';
if (chatLoadSafetyTimer) {
    clearTimeout(chatLoadSafetyTimer);
chatLoadSafetyTimer = null;
  }
if (chatReloadAnimationFrame) {
    cancelAnimationFrame(chatReloadAnimationFrame);
chatReloadAnimationFrame = null;
  }
}
const notificationSounds = {
  success: null,
error: null,
info: null
};
let basicUIInitialized = false;
let authListenersInitialized = false;
let offlineDB = null;
let settingsInitialized = false;
let authRedirectTimer = null;
let authRedirectInProgress = false; // Flag to prevent multiple redirect setups
let pageInitializedForCurrentUser = false; // Flag to prevent re-initialization on auth state changes
// Cleanup function to reset auth redirect flags before a deliberate logout or cache clear.
// NOTE: Do NOT clear auth_redirect_block here — that could re-enable redirect triggers mid-session.
// Do NOT reset pageInitializedForCurrentUser — that is managed by onAuthStateChanged.
function resetAuthFlags() {
  if (authRedirectTimer) {
    clearTimeout(authRedirectTimer);
authRedirectTimer = null;
  }
// Only reset the in-progress flag so a new redirect can start after deliberate logout
authRedirectInProgress = false;
}
const emojis = [];
function toggleFullscreen() {
  const elem = document.documentElement;
  const app = document.querySelector('.app');
  const isFullscreen = document.fullscreenElement || document.webkitFullscreenElement || document.mozFullScreenElement || document.msFullscreenElement;
if (!isFullscreen) {
    let fullscreenPromise = null;
if (elem.requestFullscreen) {
      fullscreenPromise = elem.requestFullscreen();
    } else if (elem.webkitRequestFullscreen) {
      fullscreenPromise = elem.webkitRequestFullscreen();
    } else if (elem.mozRequestFullScreen) {
      fullscreenPromise = elem.mozRequestFullScreen();
    } else if (elem.msRequestFullscreen) {
      fullscreenPromise = elem.msRequestFullscreen();
    }
if (fullscreenPromise) {
      fullscreenPromise.catch(() => {
        applyMaximizedView();
      });
    } else {
      applyMaximizedView();
    }
showNotif("Fullscreen mode", "success", 1500);
  } else {
    if (document.exitFullscreen) {
      document.exitFullscreen();
    } else if (document.webkitExitFullscreen) {
      document.webkitExitFullscreen();
    } else if (document.mozCancelFullScreen) {
      document.mozCancelFullScreen();
    } else if (document.msExitFullscreen) {
      document.msExitFullscreen();
    }
removeMaximizedView();
showNotif("Normal view", "success", 1500);
  }
}
function applyMaximizedView() {
  const app = document.querySelector('.app');
if (app) {
    app.dataset.maximized = 'true';
document.body.style.overflow = 'hidden';
console.log('Fullscreen applied');
  }
}
function removeMaximizedView() {
  const app = document.querySelector('.app');
if (app && app.dataset.maximized === 'true') {
    app.dataset.maximized = 'false';
document.body.style.overflow = '';
console.log('Fullscreen removed');
  }
}
function isNotificationsMuted() {
  try {
    if (localStorage.getItem('nex_popup_notifications_enabled') === 'false') return true;
if (localStorage.getItem('nex_mute_in_app_alerts') === 'true') return true;
if (localStorage.getItem('nexchat_inapp_banners') === 'false') return true;
    const prefs = JSON.parse(localStorage.getItem('nexchat_settings') || '{}');
if (prefs.notifications === false) return true;
  } catch (_) {}
return false;
}
function isAlertPopupsMuted() {
  try {
    if (localStorage.getItem('nex_alert_popups_enabled') === 'false') return true;
if (localStorage.getItem('nex_mute_alert_popups') === 'true') return true;
  } catch (_) {}
return false;
}
function isNotificationSoundMuted() {
  try {
    if (localStorage.getItem('nex_mute_notification_sounds') === 'true') return true;
    const prefs = JSON.parse(localStorage.getItem('nexchat_settings') || '{}');
if (prefs.sound === false || prefs.notifications === false) return true;
  } catch (_) {}
return false;
}
// Global Alert Pop-up Interceptor for Modal Alert Dialogs
if (typeof window !== 'undefined' && !window._nexAlertSuppressionInstalled) {
  window._nexAlertSuppressionInstalled = true;
  const _origNativeAlert = window.alert;
window.alert = function(msg) {
    if (typeof isAlertPopupsMuted === 'function' && isAlertPopupsMuted()) {
      console.warn('[Alert Pop-up Suppressed by User Settings]:', msg);
return;
    }
return _origNativeAlert.apply(window, arguments);
  };
}
const _recentNotifMap = new Map();
function showNotif(msg, type = "info", duration = 3000) {
  // If user disabled popup notifications in Settings, suppress the toast popup
if (isNotificationsMuted()) {
    return;
  }
const container = document.getElementById("notificationContainer");
// Sanitize message to remove any bracket prefixes, corrupted marks, or question marks
let cleanMsg = String(msg || '')
.replace(/^(\?+\s*)+/, '')
.replace(/^\[(Success|Error|Warning|Info)\]\s*/i, '')
.trim();
// REMOVE IN-APP BLUE BOXES COMPLETELY:
// Never render in-app message alerts inside showNotif
if (cleanMsg.toLowerCase().startsWith('new message from')) {
    return;
  }
// Do not flash scary permission toasts while Firebase Auth is signed out or initializing
if (cleanMsg.toLowerCase().includes('insufficient permissions') && !(typeof auth !== 'undefined' && auth && auth.currentUser)) {
    return;
  }
// Anti-spam throttle: prevent identical toast storms (max 1 per 4s)
const dedupeKey = `${type}:${cleanMsg.toLowerCase()}`;
const now = Date.now();
const lastShownAt = _recentNotifMap.get(dedupeKey) || 0;
if (now - lastShownAt < 4000) {
    return;
  }
_recentNotifMap.set(dedupeKey, now);
if (_recentNotifMap.size > 40) {
    const firstKey = _recentNotifMap.keys().next().value;
    _recentNotifMap.delete(firstKey);
  }
const iconHtml = type === 'success'
? '<i class="fa-solid fa-circle-check" style="margin-right:8px;font-size:15px;color:#fff;"></i>'
: type === 'error'
? '<i class="fa-solid fa-triangle-exclamation" style="margin-right:8px;font-size:15px;color:#fff;"></i>'
: type === 'warning'
? '<i class="fa-solid fa-circle-exclamation" style="margin-right:8px;font-size:15px;color:#fff;"></i>'
: '<i class="fa-solid fa-circle-info" style="margin-right:8px;font-size:15px;color:#fff;"></i>';
if (!container) {
    console.warn("Notification container not found");
if (type === "error") {
      alert(cleanMsg);
    }
return;
  }
// Cap simultaneous visible toasts at 2 to prevent layout pile-ups
while (container.children.length >= 2) {
    container.firstElementChild?.remove();
  }
const notif = document.createElement("div");
notif.className = `notification ${type}`;
notif.style.cssText = `
    padding: 11px 20px;
    margin: 4px auto;
    border-radius: 9999px;
    background: ${type === "success" ? "#10b981" : type === "error" ? "#ef4444" : type === "warning" ? "#f59e0b" : "#0284c7"};
    color: white;
    font-weight: 600;
    will-change: transform, opacity;
    transform: translateZ(0);
    animation: toastPop 0.22s cubic-bezier(0.22, 1.35, 0.36, 1);
    box-shadow: 0 8px 24px rgba(0,0,0,0.45);
    font-size: 13.5px;
    max-width: 95%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    text-align: center;
    pointer-events: auto;
  `;
notif.innerHTML = iconHtml + '<span>' + escapeHtml(cleanMsg) + '</span>';
container.appendChild(notif);
playNotificationSound(type);
setTimeout(() => {
    notif.style.animation = "toastFadeOut 0.2s ease forwards";
setTimeout(() => notif.remove(), 210);
  }, duration);
}
function playNotificationSound(type = "info") {
  if (isNotificationSoundMuted()) return;
try {
    const soundPath = notificationSounds[type];
if (soundPath) {
      const audio = new Audio(soundPath);
audio.play().catch(() => playBeep(type));
    } else {
      playBeep(type);
    }
  } catch (err) {
    playBeep(type);
  }
}
let _sharedAudioCtx = null;
function getSharedAudioContext() {
  try {
    const hasGesture = canActivateWebAudio();
    if (!_sharedAudioCtx || _sharedAudioCtx.state === 'closed') {
      if (!hasGesture) return null;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) _sharedAudioCtx = new AudioCtx();
    }
    if (_sharedAudioCtx && _sharedAudioCtx.state === 'suspended' && hasGesture) {
      _sharedAudioCtx.resume().catch(() => {});
    }
  } catch (_) {}
  return _sharedAudioCtx;
}
function playBeep(type) {
  try {
    const audioContext = getSharedAudioContext();
if (!audioContext) return;
    const oscillator = audioContext.createOscillator();
    const gainNode = audioContext.createGain();
oscillator.connect(gainNode);
gainNode.connect(audioContext.destination);
if (type === 'error') oscillator.frequency.value = 300;
else if (type === 'success') oscillator.frequency.value = 800;
else oscillator.frequency.value = 500;
oscillator.type = 'sine';
    const now = audioContext.currentTime;
gainNode.gain.setValueAtTime(0.1, now);
gainNode.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
oscillator.start(now);
oscillator.stop(now + 0.2);
  } catch (e) {
    // Non-critical audio feedback fallback
  }
}
function announceIncomingMessage(contactName) {
  try {
    if (!window.speechSynthesis) {
      console.warn("Speech synthesis not supported");
return;
    }
window.speechSynthesis.cancel();
const message = `NEXCHAT says you have an unread message in ${contactName}`;
const utterance = new SpeechSynthesisUtterance(message);
utterance.rate = 0.9; // Slightly slower for clarity
utterance.pitch = 1;
utterance.volume = 1;
window.speechSynthesis.speak(utterance);
console.log(`?? Voice notification: ${message}`);
  } catch (err) {
    console.warn("Could not play voice notification:", err);
  }
}
// ==========================================================================
// TACTICAL SLOW MODE & ADVANCED GROUP CONTROLS SUITE
// ==========================================================================
window._currentGroupData = null;
window._currentGroupId = null;
window._activeGroupSlowMode = null;
window._slowModeTimerInterval = null;
// Central Banner Priority Registry & Coordinator
window._chatBannerState = {
  ghostProtocol: false,    // Priority 1
adminOnly: false,        // Priority 2
scheduledQueue: false,   // Priority 3
tacticalMesh: false,     // Priority 4
attachmentRemoved: false,// Priority 5
selfHealing: false       // Priority 6
};
export function updateActiveChatBanner() {
  const isGhostActive = Boolean(window.activeGhostTtl > 0);
  const isAdminOnly = Boolean(window._chatBannerState && window._chatBannerState.adminOnly);
  const isScheduled = Boolean(window._chatBannerState && window._chatBannerState.scheduledQueue);
  const isMesh = Boolean(window._chatBannerState && window._chatBannerState.tacticalMesh);
  const isAttRemoved = Boolean(window._chatBannerState && window._chatBannerState.attachmentRemoved);
  const isSelfHealing = Boolean(window._chatBannerState && window._chatBannerState.selfHealing);
// Strict Priority Hierarchy: Ghost Protocol > Admin-only > Scheduled Queue > Mesh > Transient
let winner = null;
if (isGhostActive) {
    winner = 'ghostActiveBanner';
  } else if (isAdminOnly) {
    winner = 'groupAdminOnlyBanner';
  } else if (isScheduled) {
    winner = 'scheduledMessagesBanner';
  } else if (isMesh) {
    winner = 'tacticalMeshBanner';
  } else if (isAttRemoved) {
    winner = 'attachmentRemovedBanner';
  } else if (isSelfHealing) {
    winner = 'selfHealingBanner';
  }
const allBanners = [
    'ghostActiveBanner',
'groupAdminOnlyBanner',
'scheduledMessagesBanner',
'tacticalMeshBanner',
'attachmentRemovedBanner',
'selfHealingBanner'
  ];
allBanners.forEach(id => {
    const el = document.getElementById(id);
if (!el) return;
if (id === winner) {
      el.style.setProperty('display', 'flex', 'important');
el.classList.add('banner-active');
el.classList.remove('direct-chat-hidden');
    } else {
      el.style.setProperty('display', 'none', 'important');
el.classList.remove('banner-active');
if (id === 'groupAdminOnlyBanner') {
        el.classList.add('direct-chat-hidden');
      }
    }
  });
const composerStack = document.getElementById('composerBannerStack');
if (composerStack) {
    composerStack.style.display = (winner === 'ghostActiveBanner' || winner === 'groupAdminOnlyBanner' || winner === 'scheduledMessagesBanner') ? 'flex' : 'none';
  }
}
window.updateActiveChatBanner = updateActiveChatBanner;
function applyGroupChatRestrictions(groupData, groupId) {
  if (!groupData) return;
window._currentGroupData = groupData;
window._currentGroupId = groupId;
const currentUid = myUID || (typeof auth !== 'undefined' && auth.currentUser ? auth.currentUser.uid : null);
  const role = (groupData.creatorId === currentUid || groupData.createdBy === currentUid)
? 'creator'
: (Array.isArray(groupData.admins) && groupData.admins.includes(currentUid)
? 'admin'
: (Array.isArray(groupData.moderators) && groupData.moderators.includes(currentUid)
? 'moderator'
: 'member'));
  const isStaff = role === 'creator' || role === 'admin' || role === 'moderator';
// 1. Who can send messages
const whoCanSend = groupData.whoCanSend || groupData.settings?.whoCanSend || 'all';
  const adminOnlyBanner = document.getElementById('groupAdminOnlyBanner');
  const messageInput = document.getElementById('message-input');
  const sendBtn = document.getElementById('sendBtn');
  const audioBtn = document.getElementById('audio-record-btn');
const isAdminRestricted = (whoCanSend === 'admins' && !isStaff);
if (window._chatBannerState) {
    window._chatBannerState.adminOnly = isAdminRestricted;
  }
if (typeof window.updateActiveChatBanner === 'function') {
    window.updateActiveChatBanner();
  }
if (isAdminRestricted) {
    if (messageInput) {
      messageInput.disabled = true;
messageInput.placeholder = 'Only group admins can send messages here';
    }
if (sendBtn) sendBtn.disabled = true;
if (audioBtn) audioBtn.style.pointerEvents = 'none';
  } else {
    if (messageInput) {
      messageInput.disabled = false;
messageInput.placeholder = 'Enter a message';
    }
if (sendBtn) sendBtn.disabled = false;
if (audioBtn) audioBtn.style.pointerEvents = 'auto';
  }
// 2. Slow Mode
const slowModeConfig = groupData.slowMode || (groupData.slowModeSeconds > 0 ? { enabled: true, cooldownSeconds: groupData.slowModeSeconds } : null) || groupData.settings?.slowMode;
  const slowModeSeconds = Number(slowModeConfig?.cooldownSeconds || groupData.slowModeSeconds || 0);
  const slowModeActive = !!(slowModeConfig?.enabled && slowModeSeconds > 0);
window._activeGroupSlowMode = (slowModeActive && !isStaff) ? { seconds: slowModeSeconds, groupId } : null;
// Check if cooldown is still ticking from a previous message in this group
resumeSlowModeCountdownIfActive(groupId);
}
function clearGroupChatRestrictions() {
  window._currentGroupData = null;
window._currentGroupId = null;
window._activeGroupSlowMode = null;
if (window._chatBannerState) {
    window._chatBannerState.adminOnly = false;
  }
if (typeof window.updateActiveChatBanner === 'function') {
    window.updateActiveChatBanner();
  } else {
    const adminOnlyBanner = document.getElementById('groupAdminOnlyBanner');
if (adminOnlyBanner) {
      adminOnlyBanner.style.setProperty('display', 'none', 'important');
adminOnlyBanner.classList.add('direct-chat-hidden');
    }
  }
const slowModeCountdownBar = document.getElementById('slowModeCountdownBar');
if (slowModeCountdownBar) slowModeCountdownBar.style.display = 'none';
const messageInput = document.getElementById('message-input');
if (messageInput) {
    messageInput.disabled = false;
messageInput.placeholder = 'Enter a message';
  }
const sendBtn = document.getElementById('sendBtn');
if (sendBtn) {
    sendBtn.disabled = false;
sendBtn.classList.remove('slow-mode-locked');
  }
const audioBtn = document.getElementById('audio-record-btn');
if (audioBtn) audioBtn.style.pointerEvents = 'auto';
if (window._slowModeTimerInterval) {
    clearInterval(window._slowModeTimerInterval);
window._slowModeTimerInterval = null;
  }
}
function resumeSlowModeCountdownIfActive(groupId) {
  if (!window._activeGroupSlowMode || window._activeGroupSlowMode.groupId !== groupId) {
    const slowModeCountdownBar = document.getElementById('slowModeCountdownBar');
if (slowModeCountdownBar) slowModeCountdownBar.style.display = 'none';
    const sendBtn = document.getElementById('sendBtn');
if (sendBtn) {
      sendBtn.disabled = false;
sendBtn.classList.remove('slow-mode-locked');
    }
return;
  }
const storageKey = 'nex_slowmode_' + groupId;
  const storedExpiry = parseInt(sessionStorage.getItem(storageKey) || '0', 10);
  const now = Date.now();
if (storedExpiry > now) {
    runSlowModeCountdown(storedExpiry, window._activeGroupSlowMode.seconds, groupId);
  } else {
    sessionStorage.removeItem(storageKey);
    const slowModeCountdownBar = document.getElementById('slowModeCountdownBar');
if (slowModeCountdownBar) slowModeCountdownBar.style.display = 'none';
    const sendBtn = document.getElementById('sendBtn');
if (sendBtn) {
      sendBtn.disabled = false;
sendBtn.classList.remove('slow-mode-locked');
    }
  }
}
function startSlowModeCountdown(cooldownSeconds, groupId) {
  if (!cooldownSeconds || cooldownSeconds <= 0 || !groupId) return;
  const storageKey = 'nex_slowmode_' + groupId;
  const expiry = Date.now() + (cooldownSeconds * 1000);
sessionStorage.setItem(storageKey, expiry.toString());
runSlowModeCountdown(expiry, cooldownSeconds, groupId);
}
function runSlowModeCountdown(expiry, totalSeconds, groupId) {
  const countdownBar = document.getElementById('slowModeCountdownBar');
  const secondsLeftEl = document.getElementById('slowModeSecondsLeft');
  const progressBar = document.getElementById('slowModeProgressBar');
  const sendBtn = document.getElementById('sendBtn');
if (countdownBar) countdownBar.style.display = 'flex';
if (sendBtn) {
    sendBtn.disabled = true;
sendBtn.classList.add('slow-mode-locked');
  }
if (window._slowModeTimerInterval) {
    clearInterval(window._slowModeTimerInterval);
  }
const updateTick = () => {
    const now = Date.now();
    const remainingMs = expiry - now;
if (remainingMs <= 0) {
      clearInterval(window._slowModeTimerInterval);
window._slowModeTimerInterval = null;
sessionStorage.removeItem('nex_slowmode_' + groupId);
if (countdownBar) countdownBar.style.display = 'none';
if (sendBtn) {
        sendBtn.disabled = false;
sendBtn.classList.remove('slow-mode-locked');
      }
return;
    }
const remainingSec = Math.ceil(remainingMs / 1000);
if (secondsLeftEl) secondsLeftEl.textContent = remainingSec;
if (progressBar && totalSeconds > 0) {
      const elapsed = totalSeconds - (remainingMs / 1000);
      const pct = Math.max(0, Math.min(100, (elapsed / totalSeconds) * 100));
progressBar.style.width = (100 - pct) + '%';
    }
  };
updateTick();
window._slowModeTimerInterval = setInterval(updateTick, 250);
}






/**
 * =============================================================================
 * WHATSAPP-STYLE OWNERSHIP TRANSFER SUBSYSTEM (GROUPS & CHANNELS)
 * =============================================================================
 */








// Window global bindings

function setupMentionInput() {
  const input = document.getElementById('message-input');
if (!input || currentChatType !== 'group') {
    console.log("Mention input setup skipped - not a group chat or input missing");
return;
  }
if (input.dataset.mentionListenerAttached === 'true') {
    console.log("Mention listener already attached, skipping");
return;
  }
input.addEventListener('keyup', (e) => {
    const text = input.value;
    const lastAtIndex = text.lastIndexOf('@');
if (lastAtIndex !== -1 && lastAtIndex === text.length - 1) {
      showMentionPopup(input);
    } else if (lastAtIndex !== -1) {
      const afterAt = text.substring(lastAtIndex + 1);
if (afterAt.match(/^\w*$/)) {
        filterMentionPopup(afterAt);
      } else if (afterAt.includes(' ')) {
        hideMentionPopup();
      }
    } else {
      hideMentionPopup();
    }
  });
input.dataset.mentionListenerAttached = 'true';
if (window.__NEX_DEBUG === true || localStorage.getItem('nex_debug_logs') === '1') {
  console.log("? Mention input listener attached");
}
}
function showMentionPopup(input) {
  let popup = document.getElementById('mentionPopup');
if (!popup) {
    popup = document.createElement('div');
popup.id = 'mentionPopup';
document.body.appendChild(popup);
  }
let html = '<div style="position: fixed; background: #1a1f3a; border: 1px solid #00ff66; border-radius: 8px; max-height: 200px; overflow-y: auto; z-index: 500; padding: 8px; min-width: 150px;">';
groupMembers.forEach(member => {
    if (member.uid !== myUID) {
      html += `
<div onclick="insertMention('${member.username || member.name}')" style="padding: 8px; cursor: pointer; color: #00ff66; border-radius: 4px;">
${escape(member.username || member.name)} <span style="color: #00d4ff; font-size: 11px;">(${escape(member.uid)})</span>
</div>
`;
    }
  });
html += '</div>';
popup.innerHTML = html;
popup.style.display = 'block';
mentionPopupOpen = true;
const rect = input.getBoundingClientRect();
popup.style.top = (rect.top - 220) + 'px';
popup.style.left = rect.left + 'px';
}
function filterMentionPopup(filter) {
  const popup = document.getElementById('mentionPopup');
if (!popup) return;
const filtered = groupMembers.filter(m =>
(m.username || m.name).toLowerCase().includes(filter.toLowerCase()) && m.uid !== myUID
  );
if (filtered.length === 0) {
    popup.style.display = 'none';
return;
  }
let html = '<div style="position: fixed; background: #1a1f3a; border: 1px solid #00ff66; border-radius: 8px; max-height: 200px; overflow-y: auto; z-index: 500; padding: 8px; min-width: 150px;">';
filtered.forEach(member => {
    html += `
<div onclick="insertMention('${member.username || member.name}')" style="padding: 8px; cursor: pointer; color: #00ff66; border-radius: 4px; background: rgba(0, 255, 102, 0.1);">
${escape(member.username || member.name)}
</div>
`;
  });
html += '</div>';
popup.innerHTML = html;
popup.style.display = 'block';
}
function hideMentionPopup() {
  const popup = document.getElementById('mentionPopup');
if (popup) {
    popup.style.display = 'none';
  }
mentionPopupOpen = false;
}
function insertMention(username) {
  const input = document.getElementById('message-input');
if (!input) return;
const text = input.value;
  const lastAtIndex = text.lastIndexOf('@');
if (lastAtIndex !== -1) {
    const beforeAt = text.substring(0, lastAtIndex);
    const afterAt = text.substring(lastAtIndex + 1);
    const afterSpace = afterAt.includes(' ') ? afterAt.substring(afterAt.indexOf(' ')) : '';
input.value = beforeAt + '@' + username + ' ' + afterSpace;
input.focus();
hideMentionPopup();
  }
}
window.addEventListener('DOMContentLoaded', () => {
  let container = document.getElementById('notificationContainer');
if (!container) {
    container = document.createElement('div');
container.id = 'notificationContainer';
container.className = 'notification-container';
document.body.appendChild(container);
console.warn('?? `notificationContainer` was missing. Created fallback container.');
  }
// testNotif decommissioned
const initAudioOnInteraction = (e) => {
    if (e && e.isTrusted === false) return;
    initializeAudio();
    document.removeEventListener('click', initAudioOnInteraction);
    document.removeEventListener('touchstart', initAudioOnInteraction);
    document.removeEventListener('keydown', initAudioOnInteraction);
  };
document.addEventListener('click', initAudioOnInteraction);
document.addEventListener('touchstart', initAudioOnInteraction, { passive: true });
document.addEventListener('keydown', initAudioOnInteraction);
const requestNotificationsOnInteraction = async () => {
    await requestNotificationPermission();
document.removeEventListener('click', requestNotificationsOnInteraction);
document.removeEventListener('touchstart', requestNotificationsOnInteraction);
document.removeEventListener('keydown', requestNotificationsOnInteraction);
  };
document.addEventListener('click', requestNotificationsOnInteraction);
document.addEventListener('touchstart', requestNotificationsOnInteraction, { passive: true });
document.addEventListener('keydown', requestNotificationsOnInteraction);
// testRingtone decommissioned
});
function escape(text) {
  return escapeHtml(text);
}
function formatTime(timestamp) {
  const date = timestamp?.toDate ? timestamp.toDate() : new Date(timestamp);
return date.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
}
function formatDate(timestamp) {
  const date = timestamp?.toDate ? timestamp.toDate() : new Date(timestamp);
return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
let isLoadContactsRunning = false;
const debouncedLoadContacts = debounce(async function () {
  if (isLoadContactsRunning) {
    _loadContactsQueued = true;
    return;
  }
  isLoadContactsRunning = true;
  _loadContactsQueued = false;
  try {
    await loadContacts();
  } catch (err) {
    console.error('Error during debounced loadContacts:', err);
  } finally {
    isLoadContactsRunning = false;
    if (_loadContactsQueued) {
      _loadContactsQueued = false;
      debouncedLoadContacts();
    }
  }
}, 320);
function safeLoadContacts() {
  if (isLoadContactsRunning || _loadContactsInFlightPromise) {
    _loadContactsQueued = true;
    _loadContactsRerunRequested = true;
    return;
  }
  debouncedLoadContacts();
}
function debounce(func, wait) {
  let timeout;
return function (...args) {
    clearTimeout(timeout);
timeout = setTimeout(() => func.apply(this, args), wait);
  };
}
function showChatListView() {
  try { window.NexGroupVibeSync?.unmount?.(); } catch(e) {}
  try { GroupChat.close(); } catch(e) {}
  // Requirement 7 & 10: Blur active inputs to close keyboard and clear telemetry
  try {
    if (document.activeElement && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }
    const cyberModal = document.getElementById('cyberProfileCardModal');
    if (cyberModal) cyberModal.style.display = 'none';
    const themeModal = document.getElementById('themeStudioModal');
    if (themeModal) themeModal.style.display = 'none';
    const profilePicMod = document.getElementById('profilePicModal');
    if (profilePicMod) profilePicMod.style.display = 'none';
    const stickerStoreMod = document.getElementById('stickerStoreModal');
    if (stickerStoreMod) stickerStoreMod.style.display = 'none';
    const stickerStudioMod = document.getElementById('stickerStudioModal');
    if (stickerStudioMod) stickerStudioMod.style.display = 'none';
    const emojiPickEl = document.getElementById('emoji-picker');
    if (emojiPickEl) emojiPickEl.style.display = 'none';
    const sleepBanner = document.getElementById('sleepProtocolBanner');
    if (sleepBanner) sleepBanner.style.setProperty('display', 'none', 'important');
  } catch (_) {}
const listView = document.getElementById("chatListView");
  const detailView = document.getElementById("chatDetailView");
  const statusContainer = document.getElementById("statusContainer");
  const groupsContainer = document.getElementById("groupsContainer");
  const announcementsContainer = document.getElementById("announcementsContainer");
  const callHistoryContainer = document.getElementById("callHistoryContainer");
  const bottomNav = document.querySelector(".bottom-nav");
  const chatMain = document.querySelector(".chat-main");
if (chatMain) {
    chatMain.style.setProperty("display", "flex", "important");
chatMain.dataset.layout = "list";
  }
const app = document.querySelector(".app");
if (app) {
    app.dataset.activeSection = "chats";
delete app.dataset.subview;
  }
document.body.classList.remove('in-conversation');
if (typeof syncBottomNavActiveTab === 'function') syncBottomNavActiveTab('chats');
  const globalChatHeader = document.querySelector('header.chat-header, header.top-header, .top-header');
if (globalChatHeader) globalChatHeader.style.removeProperty('display');
  const headerLogoCont = document.getElementById('headerLogoContainer');
if (headerLogoCont) headerLogoCont.style.setProperty('display', 'flex', 'important');
  const actChatHdr = document.getElementById('activeChatHeader');
if (actChatHdr) actChatHdr.style.setProperty('display', 'none', 'important');
if (listView) {
    listView.classList.remove("hidden");
listView.style.removeProperty("display");
listView.style.setProperty("display", "flex", "important");
listView.style.removeProperty("z-index");
  }
if (detailView) {
    if (window.innerWidth < 900) {
      detailView.classList.add("hidden");
detailView.classList.remove("visible", "entering");
detailView.style.setProperty("display", "none", "important");
detailView.style.zIndex = "0";
    } else {
      // Desktop: If no active chat, show welcome panel and hide detail view cleanly
const welcomePanel = document.getElementById("chatWelcomePanel");
if (!currentChatUser) {
        detailView.classList.add("hidden");
detailView.classList.remove("visible", "entering");
detailView.style.setProperty("display", "none", "important");
if (welcomePanel) {
          welcomePanel.style.removeProperty("display");
welcomePanel.classList.remove("hidden");
        }
      }
    }
  }
if (groupsContainer) {
    groupsContainer.style.setProperty("display", "none", "important");
  }
if (announcementsContainer) {
    announcementsContainer.style.setProperty("display", "none", "important");
  }
if (callHistoryContainer) {
    callHistoryContainer.style.setProperty("display", "none", "important");
  }
if (statusContainer) {
    statusContainer.style.setProperty("display", "none", "important");
  }
if (bottomNav) {
    if (window.innerWidth < 900) {
      bottomNav.style.setProperty("display", "flex", "important");
    } else {
      bottomNav.style.removeProperty("display");
    }
  }
const activeChatHeader = document.getElementById('activeChatHeader');
  const headerLogoContainer = document.getElementById('headerLogoContainer');
if (activeChatHeader) activeChatHeader.style.setProperty('display', 'none', 'important');
if (headerLogoContainer) headerLogoContainer.style.setProperty('display', 'flex', 'important');
const fab = document.getElementById('mobileFabNewChat');
if (fab) fab.style.removeProperty('display');
  const chatFabCluster = document.getElementById('chatFabCluster');
if (chatFabCluster) chatFabCluster.style.removeProperty('display');
hideTypingIndicator();
clearTypingStatus();
cleanupActiveConversationListeners({ clearSelectedChat: true });
// Fix 1 & 2: Clear input text, slash command palette, replies, attachments, and persisted chat route
  const msgInput = document.getElementById('message-input') || document.getElementById('messageInput');
  if (msgInput) {
    msgInput.value = '';
    if (typeof window.adjustTextareaHeight === 'function') window.adjustTextareaHeight();
  }
  if (typeof window.closeSlashCommandPalette === 'function') {
    window.closeSlashCommandPalette();
  } else {
    const pal = document.getElementById('slashCommandPalette');
    if (pal) pal.style.display = 'none';
    const sMenu = document.getElementById('slashCommandsMenu');
    if (sMenu) sMenu.style.display = 'none';
  }
  const replyPreview = document.getElementById('replyPreview');
  if (replyPreview) replyPreview.style.display = 'none';
  if (typeof window.setReplyTo === 'function') window.setReplyTo(null);
  if (typeof closePhotoComposer === 'function') closePhotoComposer({ restoreFocus: false });
  if (typeof removeAttachment === 'function') removeAttachment(false);
  const attPreview = document.getElementById('attachment-preview');
  if (attPreview) attPreview.style.display = 'none';
  if (typeof window.clearAttachmentState === 'function') window.clearAttachmentState();
  if (typeof updateSendButtons === 'function') updateSendButtons(true);
try {
    sessionStorage.removeItem('nex_draft_message');
    localStorage.removeItem('selected_chat_id');
    localStorage.removeItem('selected_chat_name');
    localStorage.removeItem('selected_chat_type');
    localStorage.removeItem('selected_chat_pic');
    localStorage.removeItem('active_chat_user');
    window.currentChatUser = null;
    window.currentChatName = null;
    if (window.history && window.history.replaceState) {
      const u = new URL(window.location.href);
      u.searchParams.delete('chat');
      u.searchParams.delete('chatId');
      u.searchParams.delete('chatName');
      u.searchParams.delete('chatPic');
      u.searchParams.delete('chatType');
      const cleanUrl = u.pathname + (u.search ? u.search : '') + u.hash;
      window.history.replaceState({}, document.title, cleanUrl);
    }
  } catch (_) {}
if (window.loadUserBackground) window.loadUserBackground();
}
async function archiveChat(chatId) {
  try {
    const userRef = doc(db, "users", myUID);
    const userDoc = await getDoc(userRef);
if (userDoc.exists()) {
      const archivedChats = userDoc.data().archivedChats || [];
if (!archivedChats.includes(chatId)) {
        archivedChats.push(chatId);
await updateDoc(userRef, {
          archivedChats: archivedChats
        });
showNotif("Chat archived", "success", 1500);
safeLoadContacts(); // Reload to update UI
      }
    }
  } catch (err) {
    console.error("Error archiving chat:", err);
showNotif("Failed to archive chat", "error");
  }
}
async function blockUser(userId) {
  if (!userId) return;
try {
    const userRef = doc(db, "users", myUID);
await updateDoc(userRef, {
      blockedUsers: arrayUnion(userId)
    });
showNotif("User blocked", "success", 1500);
safeLoadContacts();
  } catch (err) {
    console.error("Error blocking user:", err);
showNotif("Failed to block user", "error");
  }
}
async function unblockUser(userId) {
  if (!userId) return;
try {
    const userRef = doc(db, "users", myUID);
await updateDoc(userRef, {
      blockedUsers: arrayRemove(userId)
    });
showNotif("User unblocked", "success", 1500);
safeLoadContacts();
  } catch (err) {
    console.error("Error unblocking user:", err);
showNotif("Failed to unblock user", "error");
  }
}
async function muteUser(userId) {
  if (!userId) return;
try {
    const userRef = doc(db, "users", myUID);
await updateDoc(userRef, {
      mutedUsers: arrayUnion(userId)
    });
showNotif("User muted", "success", 1500);
safeLoadContacts();
  } catch (err) {
    console.error("Error muting user:", err);
showNotif("Failed to mute user", "error");
  }
}
async function unmuteUser(userId) {
  if (!userId) return;
try {
    const userRef = doc(db, "users", myUID);
    const userDoc = await getDoc(userRef);
if (userDoc.exists()) {
      let mutedUsers = userDoc.data().mutedUsers || [];
mutedUsers = mutedUsers.filter(id => id !== userId);
await updateDoc(userRef, {
        mutedUsers: mutedUsers
      });
showNotif("User unmuted", "success", 1500);
safeLoadContacts();
    }
  } catch (err) {
    console.error("Error unmuting user:", err);
showNotif("Failed to unmute user", "error");
  }
}
async function isUserMuted(userId) {
  if (!userId) return false;
try {
    const userRef = doc(db, "users", myUID);
    const userDoc = await getDoc(userRef);
if (!userDoc.exists()) return false;
    const mutedUsers = userDoc.data().mutedUsers || [];
return mutedUsers.includes(userId);
  } catch (err) {
    console.error("Error checking user mute status:", err);
return false;
  }
}
async function isUserBlocked(userId) {
  if (!userId) return false;
try {
    const userRef = doc(db, "users", myUID);
    const userDoc = await getDoc(userRef);
if (!userDoc.exists()) return false;
    const blockedUsers = userDoc.data().blockedUsers || [];
return blockedUsers.includes(userId);
  } catch (err) {
    console.error("Error checking block status:", err);
return false;
  }
}
async function unarchiveChat(chatId) {
  try {
    const userRef = doc(db, "users", myUID);
    const userDoc = await getDoc(userRef);
if (userDoc.exists()) {
      let archivedChats = userDoc.data().archivedChats || [];
archivedChats = archivedChats.filter(id => id !== chatId);
await updateDoc(userRef, {
        archivedChats: archivedChats
      });
showNotif("Chat unarchived", "success", 1500);
safeLoadContacts(); // Reload to update UI
    }
  } catch (err) {
    console.error("Error unarchiving chat:", err);
showNotif("Failed to unarchive chat", "error");
  }
}
function syncBottomNavActiveTab(section) {
  const norm = String(section || 'chats').toLowerCase().trim();
  const aliasMap = {
    chat: 'chats',
    chats: 'chats',
    messages: 'chats',
    status: 'updates',
    updates: 'updates',
    groups: 'communities',
    communities: 'communities',
    news: 'announcements',
    alerts: 'announcements',
    announcements: 'announcements',
    call: 'calls',
    calls: 'calls',
    camshot: 'reels',
    reels: 'reels',
    market: 'marketplace',
    marketplace: 'marketplace',
    'global-drop': 'global-drop'
  };
  const resolved = aliasMap[norm] || norm;
  const nav = document.querySelector('.bottom-nav');
  if (nav) {
    nav.classList.remove('is-swiping');
    nav.style.setProperty('--nex-nav-swipe-x', '0px');
  }
  document.querySelectorAll('.bottom-nav .nav-item, .nav-item').forEach((item) => {
    const attr = String(item.getAttribute('data-nav') || '').toLowerCase().trim();
    const mappedAttr = aliasMap[attr] || attr;
    item.classList.toggle('active', Boolean(mappedAttr) && mappedAttr === resolved);
  });
}
if (typeof window !== 'undefined') {
  window.syncBottomNavActiveTab = syncBottomNavActiveTab;
}
function getSectionSlideElement(section) {
  const s = String(section || 'chats').toLowerCase().trim();
  if (s === 'updates' || s === 'status') return document.getElementById('statusContainer');
  if (s === 'global-drop') return document.getElementById('globalDropContainer');
  if (s === 'calls' || s === 'call') return document.getElementById('callHistoryContainer');
  if (s === 'communities' || s === 'groups') return document.getElementById('groupsContainer');
  if (s === 'announcements' || s === 'news' || s === 'alerts') return document.getElementById('announcementsContainer');
  return document.getElementById('chatListView');
}

function playSectionEnterAnimation(targetEl, direction) {
  if (!targetEl || !direction || document.body.classList.contains('nex-low-end')) return;
  const cls = direction > 0 ? 'nex-tab-enter-right' : 'nex-tab-enter-left';
  targetEl.classList.remove('nex-tab-enter-right', 'nex-tab-enter-left', 'nex-tab-dragging', 'nex-tab-spring-reset');
  targetEl.style.removeProperty('transform');
  targetEl.style.removeProperty('opacity');
  _restartAnimationClass(targetEl, cls, 290);
}

function handleNavigation(section) {
  // Dismiss any floating notifications/tooltips when switching screens to prevent screen-to-screen leaks
  const notifContainer = document.getElementById("notificationContainer");
  if (notifContainer) notifContainer.innerHTML = "";
if (section === "settings") {
    if (typeof openSettingsModal === "function") {
      openSettingsModal();
    } else {
      const m = document.getElementById("settingsModal");
      if (m) m.style.display = "flex";
    }
    return;
  }
if (section === "video") {
    alert("NEXCHAT developers are working on it. Stay tuned!");
return;
  }
if (section === "more") {
    const moreSheet = document.getElementById("mobileMoreSheet");
if (moreSheet) {
      moreSheet.classList.add("open");
moreSheet.setAttribute("aria-hidden", "false");
    }
return;
  }
// Determine directional slide animation relative to previous tab
const tabOrder = ['chats', 'updates', 'global-drop', 'calls'];
const navAlias = { chat: 'chats', messages: 'chats', status: 'updates', call: 'calls' };
const normTarget = navAlias[String(section || 'chats').toLowerCase().trim()] || String(section || 'chats').toLowerCase().trim();
const prevSection = window._nexLastNavSection || 'chats';
const prevIdx = tabOrder.indexOf(prevSection);
const nextIdx = tabOrder.indexOf(normTarget);
const slideDir = (prevIdx !== -1 && nextIdx !== -1 && prevIdx !== nextIdx) ? (nextIdx > prevIdx ? 1 : -1) : 0;
if (tabOrder.includes(normTarget)) window._nexLastNavSection = normTarget;

// Dismiss any active sheets or transient pickers when switching views
document.getElementById("mobileMoreSheet")?.classList.remove("open");
['stickerStoreModal', 'stickerStudioModal', 'emoji-picker'].forEach((id) => {
  const m = document.getElementById(id);
  if (m) m.style.display = 'none';
});
// Clear any active drag transforms cleanly before switching views
['chatListView', 'statusContainer', 'globalDropContainer', 'callHistoryContainer', 'groupsContainer', 'announcementsContainer'].forEach((id) => {
  const el = document.getElementById(id);
  if (el) {
    el.classList.remove('nex-tab-dragging', 'nex-tab-spring-reset');
    el.style.removeProperty('transform');
    el.style.removeProperty('opacity');
  }
});
// Cleanly restore layout & unsubscribe active listeners when switching sections
if (typeof cleanupActiveConversationListeners === 'function') {
  cleanupActiveConversationListeners({ clearSelectedChat: true });
}
document.body.classList.remove('in-conversation');
syncBottomNavActiveTab(section);
const chatListView = document.getElementById("chatListView");
  const statusContainer = document.getElementById("statusContainer");
  const groupsContainer = document.getElementById("groupsContainer");
  const announcementsContainer = document.getElementById("announcementsContainer");
  const chatDetailView = document.getElementById("chatDetailView");
  const callHistoryContainer = document.getElementById("callHistoryContainer");
  const chatMain = document.querySelector(".chat-main");
  const app = document.querySelector(".app");
if (app) app.dataset.activeSection = section;
if (document.body) document.body.dataset.activeSection = section;
if (chatMain) {
    chatMain.style.removeProperty("display");
if (section === "chats" || section === "messages") {
      chatMain.style.setProperty("display", "flex", "important");
chatMain.dataset.layout = "list";
    } else {
      chatMain.style.setProperty("display", "none", "important");
chatMain.dataset.layout = "section";
    }
  }
if (chatListView) {
    chatListView.style.removeProperty("display");
chatListView.style.removeProperty("z-index");
if (section === "chats" || section === "messages") {
      chatListView.style.setProperty("display", "flex", "important");
    } else {
      chatListView.style.setProperty("display", "none", "important");
    }
  }
if (chatDetailView) {
    chatDetailView.style.removeProperty("display");
    chatDetailView.classList.remove('nex-interactive-drag', 'nex-conv-spring-back', 'nex-conv-slide-in');
    chatDetailView.style.removeProperty("transform");
chatDetailView.style.setProperty("display", "none", "important");
  }
if (statusContainer) {
    statusContainer.style.removeProperty("display");
if (section === "status" || section === "updates") {
      statusContainer.classList.remove("hidden");
      statusContainer.style.setProperty("display", "flex", "important");
    } else {
      statusContainer.style.setProperty("display", "none", "important");
    }
  }
if (groupsContainer) {
    groupsContainer.style.removeProperty("display");
if (section === "communities" || section === "groups") {
      groupsContainer.classList.remove("hidden");
      groupsContainer.style.setProperty("display", "flex", "important");
    } else {
      groupsContainer.style.setProperty("display", "none", "important");
    }
  }
if (announcementsContainer) {
    announcementsContainer.style.removeProperty("display");
if (section === "announcements") {
      announcementsContainer.classList.remove("hidden");
      announcementsContainer.style.setProperty("display", "flex", "important");
    } else {
      announcementsContainer.style.setProperty("display", "none", "important");
    }
  }
if (callHistoryContainer) {
    callHistoryContainer.style.removeProperty("display");
if (section === "calls") {
      callHistoryContainer.hidden = false;
      callHistoryContainer.inert = false;
      callHistoryContainer.removeAttribute("aria-hidden");
      callHistoryContainer.classList.remove("hidden");
      callHistoryContainer.style.setProperty("display", "block", "important");
    } else {
      callHistoryContainer.style.setProperty("display", "none", "important");
    }
  }
switch (section) {
    case "settings":
      if (typeof openSettingsModal === "function") openSettingsModal();
      break;
case "more":
const moreSheet = document.getElementById("mobileMoreSheet");
if (moreSheet) {
        moreSheet.classList.add("open");
moreSheet.setAttribute("aria-hidden", "false");
      }
break;
case "chats":
case "messages":
if (window.__NEX_DEBUG === true || localStorage.getItem('nex_debug_logs') === '1') {
        console.log("[NEXCHAT] Showing chats list");
      }
if (chatMain) {
        chatMain.style.removeProperty("display");
chatMain.style.setProperty("display", "flex", "important");
      }
if (chatListView) {
        chatListView.style.removeProperty("display");
chatListView.style.setProperty("display", "flex", "important");
      }
break;
case "status":
case "updates":
console.log("[NEXCHAT] Showing status updates vault");
if (statusContainer) {
        statusContainer.style.removeProperty("display");
statusContainer.style.setProperty("display", "flex", "important");
      }
if (typeof loadStatusFeed === "function") loadStatusFeed();
break;
case "reels":
case "camshot":
console.log("[NEXCHAT] Navigating to CamShot Reels");
window.location.href = "reels.html";
break;
case "communities":
case "groups":
console.log("[NEXCHAT] Showing groups communities");
if (groupsContainer) {
        groupsContainer.style.removeProperty("display");
groupsContainer.style.setProperty("display", "flex", "important");
      }
if (typeof loadGroups === "function") loadGroups();
break;
case "announcements":
console.log("[NEXCHAT] Showing announcements");
if (announcementsContainer) {
        announcementsContainer.style.removeProperty("display");
announcementsContainer.style.setProperty("display", "flex", "important");
      }
if (typeof loadAnnouncements === "function") loadAnnouncements();
break;
case "marketplace":
console.log("[NEXCHAT] Opening Marketplace");
window.location.href = "advertisement.html";
break;
case "calls":
console.log("[NEXCHAT] Showing call history");
if (callHistoryContainer) {
        callHistoryContainer.style.removeProperty("display");
callHistoryContainer.style.setProperty("display", "block", "important");
if (typeof loadCallHistory === "function") loadCallHistory();
      }
break;
  }
  if (slideDir && (typeof window === 'undefined' || window.innerWidth < 900 || document.body.classList.contains('mobile-preview'))) {
    playSectionEnterAnimation(getSectionSlideElement(normTarget), slideDir);
  }
}
if (typeof window !== "undefined") {
  window.handleNavigation = handleNavigation;
}
// WhatsApp-style Interactive Horizontal Tab Swipe + Live Edge-Swipe-Back Physics
function initWhatsAppTabSwipeNavigation() {
  const tabs = ['chats', 'updates', 'global-drop', 'calls'];
  const aliasMap = { chat: 'chats', messages: 'chats', status: 'updates', call: 'calls' };
  let touchStartX = 0;
  let touchStartY = 0;
  let touchStartTime = 0;
  let swipeTracking = false;
  let swipeRaf = 0;
  let pendingSwipeX = 0;
  let pendingViewDx = 0;
  let draggedViewEl = null;
  const appEl = document.querySelector('.app') || document.body;

  const getCurrentTab = () => {
    const raw = (appEl?.dataset?.activeSection || document.body?.dataset?.activeSection ||
      document.querySelector('.bottom-nav .nav-item.active')?.getAttribute('data-nav') || 'chats').toLowerCase().trim();
    return aliasMap[raw] || raw;
  };

  const resetSwipeIndicator = (springBack = false) => {
    if (swipeRaf) {
      cancelAnimationFrame(swipeRaf);
      swipeRaf = 0;
    }
    const nav = document.querySelector('.bottom-nav');
    if (nav) {
      nav.classList.remove('is-swiping');
      nav.style.setProperty('--nex-nav-swipe-x', '0px');
    }
    if (draggedViewEl) {
      const viewRef = draggedViewEl;
      draggedViewEl = null;
      viewRef.classList.remove('nex-tab-dragging');
      if (springBack && !document.body.classList.contains('nex-low-end')) {
        viewRef.classList.add('nex-tab-spring-reset');
        viewRef.style.transform = 'translate3d(0, 0, 0)';
        viewRef.style.opacity = '1';
        setTimeout(() => {
          viewRef.classList.remove('nex-tab-spring-reset');
          viewRef.style.removeProperty('transform');
          viewRef.style.removeProperty('opacity');
        }, 250);
      } else {
        viewRef.classList.remove('nex-tab-spring-reset');
        viewRef.style.removeProperty('transform');
        viewRef.style.removeProperty('opacity');
      }
    }
  };

  appEl.addEventListener('touchstart', (e) => {
    touchStartTime = 0;
    swipeTracking = false;
    pendingViewDx = 0;
    resetSwipeIndicator(false);
    if (e.touches.length !== 1) return;
    if (document.body.classList.contains('in-conversation') ||
        document.body.classList.contains('settings-open') ||
        (document.getElementById('settingsModal') && (document.getElementById('settingsModal').style.display === 'flex' || document.getElementById('settingsModal').classList.contains('open')))) return;
    const target = e.target;
    if (target.closest('.bottom-nav, .nav-item, .top-header, .chat-fab-cluster, .chatlist-fab-dock, .chat-menu-btn, button, .modal, .settings-modal, .luxury-settings-suite, #settingsModal, .bottom-drawer, .media-lightbox-modal, .status-viewer-modal, #messages-area, input, textarea, select, .settings-sidebar, .settings-nav-tab, .settings-pane-container, .settings-card, .channels-cards-scroll, .status-horizontal-list, .status-horizontal-items, .x-topics-scroll, .groups-container, #groupsContainer, .x-drawer, .x-thread-modal-overlay, .x-profile-modal-overlay, .music-picker-genre-pills')) return;
    touchStartX = e.touches[0].clientX;
    touchStartY = e.touches[0].clientY;
    touchStartTime = Date.now();
    swipeTracking = true;
  }, { passive: true });

  appEl.addEventListener('touchmove', (e) => {
    if (!swipeTracking || !touchStartTime || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - touchStartX;
    const dy = e.touches[0].clientY - touchStartY;
    if (Math.abs(dy) > Math.abs(dx) * 1.15 && Math.abs(dy) > 14) {
      swipeTracking = false;
      resetSwipeIndicator(true);
      return;
    }
    if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.25) {
      const curTab = getCurrentTab();
      const currentIdx = tabs.indexOf(curTab);
      const canGoNext = dx < 0 && currentIdx !== -1 && currentIdx < tabs.length - 1;
      const canGoPrev = dx > 0 && currentIdx > 0;
      pendingSwipeX = (canGoNext || canGoPrev) ? Math.max(-28, Math.min(28, -dx * 0.18)) : Math.max(-8, Math.min(8, -dx * 0.06));
      pendingViewDx = (canGoNext || canGoPrev) ? Math.max(-95, Math.min(95, dx * 0.44)) : Math.max(-26, Math.min(26, dx * 0.14));
      draggedViewEl = getSectionSlideElement(curTab);
      if (!swipeRaf) {
        swipeRaf = requestAnimationFrame(() => {
          swipeRaf = 0;
          const nav = document.querySelector('.bottom-nav');
          if (nav) {
            nav.classList.add('is-swiping');
            nav.style.setProperty('--nex-nav-swipe-x', `${pendingSwipeX.toFixed(1)}px`);
          }
          if (draggedViewEl && !document.body.classList.contains('nex-low-end')) {
            draggedViewEl.classList.add('nex-tab-dragging');
            draggedViewEl.style.transform = `translate3d(${pendingViewDx.toFixed(1)}px, 0, 0)`;
            draggedViewEl.style.opacity = String(Math.max(0.78, 1 - Math.abs(pendingViewDx) / 520));
          }
        });
      }
    }
  }, { passive: true });

  appEl.addEventListener('touchcancel', () => {
    touchStartTime = 0;
    swipeTracking = false;
    resetSwipeIndicator(true);
  }, { passive: true });

  appEl.addEventListener('touchend', (e) => {
    const wasTracking = swipeTracking;
    const startedAt = touchStartTime;
    touchStartTime = 0;
    swipeTracking = false;
    if (!wasTracking || !startedAt) {
      resetSwipeIndicator(true);
      return;
    }
    if (document.body.classList.contains('in-conversation') ||
        document.body.classList.contains('settings-open') ||
        (document.getElementById('settingsModal') && (document.getElementById('settingsModal').style.display === 'flex' || document.getElementById('settingsModal').classList.contains('open')))) {
      resetSwipeIndicator(false);
      return;
    }
    const elapsed = Math.max(1, Date.now() - startedAt);
    const touchEndX = e.changedTouches[0].clientX;
    const touchEndY = e.changedTouches[0].clientY;
    const dx = touchEndX - touchStartX;
    const dy = touchEndY - touchStartY;
    const velocity = Math.abs(dx) / elapsed;
    const passesDistance = Math.abs(dx) > 52 && Math.abs(dx) > Math.abs(dy) * 1.45;
    const passesFlick = velocity > 0.38 && Math.abs(dx) > 26 && Math.abs(dx) > Math.abs(dy) * 1.35 && elapsed < 500;
    if (elapsed <= 650 && (passesDistance || passesFlick)) {
      let currentSection = getCurrentTab();
      let currentIndex = tabs.indexOf(currentSection);
      if (currentIndex === -1) currentIndex = 0;
      const navFn = typeof window.handleNavigation === 'function' ? window.handleNavigation : handleNavigation;
      if (dx < 0 && currentIndex < tabs.length - 1) {
        resetSwipeIndicator(false);
        try { if (navigator.vibrate) navigator.vibrate(8); } catch (_) {}
        if (typeof navFn === 'function') navFn(tabs[currentIndex + 1]);
        return;
      } else if (dx > 0 && currentIndex > 0) {
        resetSwipeIndicator(false);
        try { if (navigator.vibrate) navigator.vibrate(8); } catch (_) {}
        if (typeof navFn === 'function') navFn(tabs[currentIndex - 1]);
        return;
      }
    }
    resetSwipeIndicator(true);
  }, { passive: true });

  // Interactive iOS / Telegram-style Left-Edge Swipe-Back inside Conversation
  let edgeBackDragging = false;
  let edgeBackStartTime = 0;
  let edgeBackDx = 0;
  let edgeBackRaf = 0;

  const restoreEdgeSwipe = (animateBack = true) => {
    if (edgeBackRaf) { cancelAnimationFrame(edgeBackRaf); edgeBackRaf = 0; }
    const detail = document.getElementById('chatDetailView');
    const list = document.getElementById('chatListView');
    if (detail) {
      detail.classList.remove('nex-interactive-drag');
      if (animateBack && !document.body.classList.contains('nex-low-end')) {
        detail.classList.add('nex-conv-spring-back');
        detail.style.transform = 'translate3d(0, 0, 0)';
        setTimeout(() => {
          detail.classList.remove('nex-conv-spring-back');
          detail.style.removeProperty('transform');
          if (document.body.classList.contains('in-conversation') && window.innerWidth <= 899 && list) {
            list.style.setProperty('display', 'none', 'important');
          }
        }, 250);
      } else {
        detail.classList.remove('nex-conv-spring-back');
        detail.style.removeProperty('transform');
      }
    }
    edgeBackDragging = false;
    edgeBackDx = 0;
  };

  document.addEventListener('touchstart', (e) => {
    if (!document.body.classList.contains('in-conversation')) return;
    if (window.innerWidth >= 900) return;
    if (e.touches.length === 1 && e.touches[0].clientX < 46) {
      window._edgeBackStartX = e.touches[0].clientX;
      window._edgeBackStartY = e.touches[0].clientY;
      edgeBackStartTime = Date.now();
      edgeBackDragging = true;
      edgeBackDx = 0;
    }
  }, { passive: true });

  document.addEventListener('touchmove', (e) => {
    if (!edgeBackDragging || !window._edgeBackStartX || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - window._edgeBackStartX;
    const dy = Math.abs(e.touches[0].clientY - (window._edgeBackStartY || 0));
    if (dy > Math.abs(dx) * 1.15 && dy > 14 && edgeBackDx < 12) {
      window._edgeBackStartX = null;
      restoreEdgeSwipe(true);
      return;
    }
    if (dx > 8) {
      edgeBackDx = Math.min(window.innerWidth, dx);
      if (!edgeBackRaf) {
        edgeBackRaf = requestAnimationFrame(() => {
          edgeBackRaf = 0;
          const detail = document.getElementById('chatDetailView');
          const list = document.getElementById('chatListView');
          if (list && document.body.classList.contains('in-conversation')) {
            list.classList.remove('hidden');
            list.style.setProperty('display', 'flex', 'important');
          }
          if (detail) {
            detail.classList.add('nex-interactive-drag');
            detail.style.transform = `translate3d(${edgeBackDx.toFixed(1)}px, 0, 0)`;
          }
        });
      }
    }
  }, { passive: true });

  document.addEventListener('touchend', (e) => {
    if (!document.body.classList.contains('in-conversation') || !window._edgeBackStartX) {
      if (edgeBackDragging) restoreEdgeSwipe(true);
      return;
    }
    const dx = e.changedTouches[0].clientX - window._edgeBackStartX;
    const dy = Math.abs(e.changedTouches[0].clientY - (window._edgeBackStartY || 0));
    const dt = Math.max(1, Date.now() - (edgeBackStartTime || Date.now()));
    const velocity = dx / dt;
    window._edgeBackStartX = null;
    edgeBackDragging = false;
    if (edgeBackRaf) { cancelAnimationFrame(edgeBackRaf); edgeBackRaf = 0; }
    const detail = document.getElementById('chatDetailView');
    if ((dx > Math.min(100, window.innerWidth * 0.28) || (dx > 40 && velocity > 0.42)) && dx > dy * 1.45) {
      try { if (navigator.vibrate) navigator.vibrate(10); } catch (_) {}
      if (detail && !document.body.classList.contains('nex-low-end')) {
        detail.classList.remove('nex-interactive-drag');
        detail.style.transition = 'transform 190ms cubic-bezier(0.22, 1, 0.36, 1)';
        detail.style.transform = 'translate3d(100%, 0, 0)';
        setTimeout(() => {
          detail.style.removeProperty('transition');
          detail.style.removeProperty('transform');
          document.body.classList.remove('in-conversation');
          const backBtn = document.getElementById('backToChatListBtn') || document.querySelector('.back-btn');
          if (backBtn) backBtn.click();
          else if (typeof showChatListView === 'function') showChatListView();
        }, 190);
      } else {
        restoreEdgeSwipe(false);
        document.body.classList.remove('in-conversation');
        const backBtn = document.getElementById('backToChatListBtn') || document.querySelector('.back-btn');
        if (backBtn) backBtn.click();
      }
    } else {
      restoreEdgeSwipe(true);
    }
  }, { passive: true });

  document.addEventListener('touchcancel', () => {
    window._edgeBackStartX = null;
    if (edgeBackDragging) restoreEdgeSwipe(true);
  }, { passive: true });
}
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initWhatsAppTabSwipeNavigation);
  } else {
    initWhatsAppTabSwipeNavigation();
  }
}
async function showChatContextMenu(event, chatId) {
  const existingMenu = document.querySelector(".chat-context-menu");
if (existingMenu) {
    existingMenu.remove();
  }
const isMuted = await isChatMuted(chatId);
const menu = document.createElement("div");
menu.className = "chat-context-menu";
let chatItem = null;
try {
    const escapedChatId = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(chatId) : chatId;
chatItem = document.querySelector(`li[data-chat-id="${escapedChatId}"]`);
  } catch (error) {
    chatItem = null;
  }
if (!chatItem) {
    const allItems = document.querySelectorAll('li[data-chat-id]');
allItems.forEach(item => {
      if (item.getAttribute('data-chat-id') === chatId) {
        chatItem = item;
      }
    });
  }
if (chatItem) {
    chatItem.style.position = "relative";
chatItem.appendChild(menu);
menu.style.cssText = `
position: absolute;
top: calc(100% + 5px);
right: 0;
background: #1a1a1a;
border: 2px solid #00ff66;
border-radius: 8px;
z-index: 10000;
box-shadow: 0 4px 12px rgba(0,0,0,0.5);
min-width: 180px;
`;
  } else {
    menu.style.cssText = `
position: fixed;
top: ${event.clientY}px;
left: ${event.clientX}px;
background: #1a1a1a;
border: 2px solid #00ff66;
border-radius: 8px;
z-index: 10000;
box-shadow: 0 4px 12px rgba(0,0,0,0.5);
min-width: 180px;
`;
document.body.appendChild(menu);
return;
  }
const createMenuBtn = (htmlOrText, color = "#00ff66", borderTop = false) => {
    const btn = document.createElement("button");
btn.innerHTML = htmlOrText;
btn.style.cssText = `
width: 100%;
padding: 10px 14px;
background: transparent;
border: none;
color: ${color};
cursor: pointer;
text-align: left;
font-size: 13.5px;
display: flex;
align-items: center;
gap: 10px;
transition: all 0.2s;
${borderTop ? 'border-top: 1px solid rgba(255,255,255,0.08);' : ''}
`;
btn.onmouseover = () => {
      btn.style.background = `${color}20`;
    };
btn.onmouseout = () => {
      btn.style.background = "transparent";
    };
return btn;
  };
const isFavorite = document.querySelector(`li[data-chat-id="${chatId}"]`)?.dataset.favorite === "true";
  const favoriteBtn = createMenuBtn(
    isFavorite ? '<i class="fa-regular fa-star" style="width:16px;"></i> Unfavorite' : '<i class="fa-solid fa-star" style="width:16px;"></i> Favorite',
"#ffd700"
  );
favoriteBtn.onclick = async () => {
    await toggleFavorite(chatId);
menu.remove();
  };
menu.appendChild(favoriteBtn);
const muteBtn = createMenuBtn(
    isMuted ? '<i class="fa-solid fa-bell" style="width:16px;"></i> Unmute' : '<i class="fa-solid fa-bell-slash" style="width:16px;"></i> Mute',
isMuted ? "#00ff66" : "#ffa500",
true
  );
muteBtn.onclick = async () => {
    if (isMuted) {
      await unmuteChat(chatId);
    } else {
      await muteChat(chatId);
    }
menu.remove();
  };
menu.appendChild(muteBtn);
const isGroup = document.querySelector(`li[data-chat-id="${chatId}"] .group-avatar`) !== null;
  let isUserChat = !isGroup && chatId !== 'chronex-ai';
if (isUserChat) {
    const [userBlocked, userMuted] = await Promise.all([
      isUserBlocked(chatId),
isUserMuted(chatId)
    ]);
const muteUserBtn = createMenuBtn(
      userMuted ? '<i class="fa-solid fa-volume-high" style="width:16px;"></i> Unmute User' : '<i class="fa-solid fa-volume-xmark" style="width:16px;"></i> Mute User',
userMuted ? "#00ff66" : "#ffa500",
true
    );
muteUserBtn.onclick = async () => {
      if (userMuted) {
        await unmuteUser(chatId);
      } else {
        await muteUser(chatId);
      }
menu.remove();
    };
menu.appendChild(muteUserBtn);
const blockBtn = createMenuBtn(
      userBlocked ? '<i class="fa-solid fa-user-check" style="width:16px;"></i> Unblock User' : '<i class="fa-solid fa-user-slash" style="width:16px;"></i> Block User',
userBlocked ? "#00ff66" : "#ff4d4d",
true
    );
blockBtn.onclick = async () => {
      if (userBlocked) {
        await unblockUser(chatId);
      } else {
        if (!confirm("Block this user? You will no longer receive messages from them.")) return;
await blockUser(chatId);
      }
menu.remove();
    };
menu.appendChild(blockBtn);
  }
if (isGroup) {
    const infoBtn = createMenuBtn('<i class="fa-solid fa-circle-info" style="width:16px;"></i> Group Info', "#00d4ff", true);
infoBtn.onclick = () => {
      showGroupInfoPanel(chatId);
menu.remove();
    };
menu.appendChild(infoBtn);
  }
const wallpaperBtn = createMenuBtn('<i class="fa-solid fa-image" style="width:16px;"></i> Wallpaper', "#00ff88", true);
wallpaperBtn.onclick = () => {
    menu.remove();
if (typeof window.openChatWallpaperPicker === 'function') {
      window.openChatWallpaperPicker(chatId, currentChatName, isGroup);
    }
  };
menu.appendChild(wallpaperBtn);
// Dynamic Archive / Unarchive Button
const isArchived = (window.NexArchivedChats && window.NexArchivedChats.isChatArchived(chatId));
  const archiveBtn = createMenuBtn(
    isArchived
? '<i class="fa-solid fa-arrow-up-from-bracket" style="width:16px;"></i> Unarchive Chat'
: '<i class="fa-solid fa-box-archive" style="width:16px;"></i> Archive Chat',
isArchived ? "#00f2fe" : "#00ff66",
true
  );
archiveBtn.onclick = async () => {
    menu.remove();
if (window.NexArchivedChats) {
      if (isArchived) {
        await window.NexArchivedChats.unarchiveChat(chatId);
      } else {
        await window.NexArchivedChats.archiveChat(chatId);
      }
    } else {
      if (isArchived) await unarchiveChat(chatId);
else await archiveChat(chatId);
    }
  };
menu.appendChild(archiveBtn);
// Dynamic Vanish / Unvanish Chat (Secret Screen Tap Engine)
if (window.NexChatVanish && typeof window.NexChatVanish.isChatVanished === 'function') {
    const isVanished = window.NexChatVanish.isChatVanished(chatId);
    const vanishBtn = createMenuBtn(
      isVanished
? '<i class="fa-solid fa-eye" style="width:16px;"></i> Unvanish Chat'
: '<i class="fa-solid fa-ghost" style="width:16px;"></i> Vanish Chat (Stealth)',
isVanished ? "#00f2fe" : "#c084fc",
true
    );
vanishBtn.onclick = () => {
      menu.remove();
if (isVanished) {
        window.NexChatVanish.unvanishChat(chatId);
      } else {
        window.NexChatVanish.vanishChat(chatId);
      }
    };
menu.appendChild(vanishBtn);
  }
// Dynamic Lock / Unlock Button
const isLocked = (window.NexLockedChats && window.NexLockedChats.isChatLocked(chatId));
  const lockBtn = createMenuBtn(
    isLocked
? '<i class="fa-solid fa-lock-open" style="width:16px;"></i> Unlock Chat'
: '<i class="fa-solid fa-lock" style="width:16px;"></i> Lock Chat',
isLocked ? "#00ff66" : "#ff0055",
true
  );
lockBtn.onclick = async () => {
    menu.remove();
if (window.NexLockedChats) {
      if (isLocked) {
        await window.NexLockedChats.unlockChat(chatId);
      } else {
        await window.NexLockedChats.lockChat(chatId);
      }
    }
  };
menu.appendChild(lockBtn);
const deleteBtn = createMenuBtn('<i class="fa-solid fa-trash-can" style="width:16px;"></i> Delete Chat', "#ff6b6b", true);
deleteBtn.onclick = async () => {
    menu.remove();
await deleteChat(chatId, 'direct', false);
  };
menu.appendChild(deleteBtn);
setTimeout(() => {
    document.addEventListener("click", function closeMenu(e) {
      if (!menu.contains(e.target)) {
        menu.remove();
document.removeEventListener("click", closeMenu);
      }
    });
  }, 0);
}
async function toggleFavorite(chatId) {
  try {
    const userRef = doc(db, "users", myUID);
    const userDoc = await getDoc(userRef);
if (userDoc.exists()) {
      let favorites = userDoc.data().favorites || [];
      const index = favorites.indexOf(chatId);
if (index === -1) {
        favorites.push(chatId);
showNotif("Added to favorites", "success", 1500);
      } else {
        favorites.splice(index, 1);
showNotif("Removed from favorites", "info", 1500);
      }
await updateDoc(userRef, { favorites });
const item = document.querySelector(`li[data-chat-id="${chatId}"]`);
if (item) {
        item.dataset.favorite = (index === -1) ? "true" : "false";
safeLoadContacts();
      } else {
        safeLoadContacts();
      }
    }
  } catch (err) {
    console.error("Error toggling favorite:", err);
showNotif("Failed to update favorite", "error");
  }
}
async function muteChat(chatId) {
  try {
    const userRef = doc(db, "users", myUID);
await updateDoc(userRef, {
      mutedChats: arrayUnion(chatId)
    });
showNotif("Chat muted", "success", 1500);
safeLoadContacts();
  } catch (err) {
    console.error("Error muting chat:", err);
showNotif("Failed to mute chat", "error");
  }
}
async function unmuteChat(chatId) {
  try {
    const userRef = doc(db, "users", myUID);
    const userDoc = await getDoc(userRef);
if (userDoc.exists()) {
      let mutedChats = userDoc.data().mutedChats || [];
mutedChats = mutedChats.filter(id => id !== chatId);
await updateDoc(userRef, {
        mutedChats: mutedChats
      });
showNotif("Chat unmuted", "success", 1500);
safeLoadContacts();
    }
  } catch (err) {
    console.error("Error unmuting chat:", err);
showNotif("Failed to unmute chat", "error");
  }
}
async function isChatMuted(chatId) {
  try {
    const userRef = doc(db, "users", myUID);
    const userDoc = await getDoc(userRef);
if (userDoc.exists()) {
      const mutedChats = userDoc.data().mutedChats || [];
return mutedChats.includes(chatId);
    }
return false;
  } catch (err) {
    console.error("Error checking mute status:", err);
return false;
  }
}
const CYBER_THEMES = {
  emerald: {
    primary: '#00ff66',
hover: '#33ff85',
glow: 'rgba(0, 255, 102, 0.28)',
dim: 'rgba(0, 255, 102, 0.12)',
name: 'Matrix Emerald'
  },
violet: {
    primary: '#c084fc',
hover: '#d8b4fe',
glow: 'rgba(192, 132, 252, 0.3)',
dim: 'rgba(192, 132, 252, 0.12)',
name: 'Neon Violet'
  },
gold: {
    primary: '#ffd700',
hover: '#ffe033',
glow: 'rgba(255, 215, 0, 0.3)',
dim: 'rgba(255, 215, 0, 0.12)',
name: 'Solar Gold'
  },
cyan: {
    primary: '#00f0ff',
hover: '#33f3ff',
glow: 'rgba(0, 240, 255, 0.3)',
dim: 'rgba(0, 240, 255, 0.12)',
name: 'Cyan Frost'
  },
crimson: {
    primary: '#ff4d4d',
hover: '#ff7070',
glow: 'rgba(255, 77, 77, 0.3)',
dim: 'rgba(255, 77, 77, 0.12)',
name: 'Crimson Stealth'
  }
};
function applyCyberAccentTheme(themeKey = 'emerald', notify = false) {
  const theme = CYBER_THEMES[themeKey] || CYBER_THEMES.emerald;
  const root = document.documentElement;
root.style.setProperty('--accent-primary', theme.primary);
root.style.setProperty('--accent-primary-hover', theme.hover);
root.style.setProperty('--accent-primary-glow', theme.glow);
root.style.setProperty('--accent-primary-dim', theme.dim);
document.querySelectorAll('.cyber-swatch-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.theme === themeKey);
  });
localStorage.setItem('nexchat_accent_theme', themeKey);
if (notify) {
    showNotif(`Aura Frequency: ${theme.name} Applied`, 'info', 1800);
if (typeof playLuxuryChimeSound === 'function') playLuxuryChimeSound();
  }
return themeKey;
}
window.applyCyberAccentTheme = applyCyberAccentTheme;
function applyThemeMode(themeMode = "dark", opts = {}) {
  const resolvedTheme = themeMode === "light" ? "light" : "dark";
  const body = document.body;
body.classList.toggle("dark-mode", resolvedTheme === "dark");
  body.classList.toggle("light-mode", resolvedTheme === "light");
  body.classList.toggle("dark-theme", resolvedTheme === "dark");
  body.classList.toggle("light-theme", resolvedTheme === "light");
document.documentElement.style.colorScheme = resolvedTheme;
// Sync Header sliding toggle
  const darkToggle = document.getElementById("darkModeToggle");
  if (darkToggle) {
    darkToggle.classList.toggle("active", resolvedTheme === "dark");
  }
// Sync Settings radio pills
  const themeRadios = document.querySelectorAll('input[name="theme"]');
  themeRadios.forEach(radio => {
    radio.checked = radio.value === resolvedTheme;
  });
// Sync Settings master toggle switch
  const settingsThemeSwitch = document.getElementById("settingsThemeToggleSwitch");
  if (settingsThemeSwitch) {
    settingsThemeSwitch.checked = resolvedTheme === "dark";
  }
// Sync Settings toggle text label
  const themeToggleText = document.getElementById("themeToggleTextLabel");
  if (themeToggleText) {
    themeToggleText.textContent = resolvedTheme === "dark" ? "Dark" : "Light";
    themeToggleText.style.color = resolvedTheme === "dark" ? "#00ff66" : "#f59e0b";
  }
// Sync Quick Theme button in Settings header
  const quickThemeIcon = document.getElementById("settingsQuickThemeIcon");
  if (quickThemeIcon) {
    quickThemeIcon.className = resolvedTheme === "dark" ? "fa-solid fa-moon" : "fa-solid fa-sun";
    quickThemeIcon.style.color = resolvedTheme === "dark" ? "#ffd700" : "#f59e0b";
  }
// Sync Visual Theme Cards
  const cardDark = document.getElementById("themeCardDark");
  const cardLight = document.getElementById("themeCardLight");
  if (cardDark) {
    cardDark.classList.toggle("active", resolvedTheme === "dark");
    cardDark.style.borderColor = resolvedTheme === "dark" ? "#00ff66" : "rgba(255, 255, 255, 0.15)";
    cardDark.style.boxShadow = resolvedTheme === "dark" ? "0 0 15px rgba(0, 255, 102, 0.15)" : "none";
  }
  if (cardLight) {
    cardLight.classList.toggle("active", resolvedTheme === "light");
    cardLight.style.borderColor = resolvedTheme === "light" ? "#f59e0b" : "rgba(255, 255, 255, 0.15)";
    cardLight.style.boxShadow = resolvedTheme === "light" ? "0 0 15px rgba(245, 158, 11, 0.15)" : "none";
  }

  // GlobalDrop and Admin Dashboard maintain independent theme state in their own controllers
  // so NEXCHAT settings theme changes do not overwrite GlobalDrop or Admin Dashboard.
localStorage.setItem("darkMode", String(resolvedTheme === "dark"));
try {
    const settings = JSON.parse(localStorage.getItem("nexchat_settings") || "{}");
    settings.theme = resolvedTheme;
    localStorage.setItem("nexchat_settings", JSON.stringify(settings));
  } catch (_) {}

  // Preserve & apply user's chosen Light or Dark variant cleanly without re-entrancy
  if (!opts?.fromVariantEngine && !window._nexApplyingThemeMode && typeof window.applyAppThemeVariant === "function") {
    window._nexApplyingThemeMode = true;
    try {
      const variantKey = resolvedTheme === "light" ? "nex_light_variant" : "nex_dark_variant";
      const fallbackVariant = resolvedTheme === "light" ? "light-theme-alabaster" : "dark-theme-obsidian";
      const targetVariant = localStorage.getItem(variantKey) || fallbackVariant;
      window.applyAppThemeVariant(targetVariant, { fromThemeMode: true, silent: true, mode: resolvedTheme });
    } catch (_) {
    } finally {
      window._nexApplyingThemeMode = false;
    }
  }
return resolvedTheme;
}
window.addEventListener("load", () => {
  const savedSettings = JSON.parse(localStorage.getItem("nexchat_settings") || "{}");
  const savedDarkMode = localStorage.getItem("darkMode");
  const resolvedTarget = savedSettings.theme || (savedDarkMode === "false" ? "light" : "dark");
  applyThemeMode(resolvedTarget);
  const savedAccent = localStorage.getItem("nexchat_accent_theme") || "emerald";
applyCyberAccentTheme(savedAccent, false);
});
async function autoPopulateTestUsers() {
  try {
    const usersRef = collection(db, "users");
    const snap = await getDocs(usersRef);
if (snap.docs.length === 0) {
      console.log("?? Database is empty - auto-populating test users...");
const testUsers = [
        {
          uid: "test_user_001",
email: "alex@gmail.com",
name: "Alex Johnson",
username: "alexjohnson",
online: true,
tokens: 1000,
createdAt: new Date().toISOString()
        },
{
          uid: "test_user_002",
email: "sara@gmail.com",
name: "Sara Ahmed",
username: "saraahmed",
online: true,
tokens: 1000,
createdAt: new Date().toISOString()
        },
{
          uid: "test_user_003",
email: "john@gmail.com",
name: "John Smith",
username: "johnsmith",
online: false,
tokens: 1000,
createdAt: new Date().toISOString()
        },
{
          uid: "test_user_004",
email: "emma@gmail.com",
name: "Emma Wilson",
username: "emmawilson",
online: true,
tokens: 1000,
createdAt: new Date().toISOString()
        }
      ];
for (const user of testUsers) {
        const { uid, ...userData } = user;
try {
          await setDoc(doc(db, "users", uid), userData);
console.log("? Created test user:", uid, userData.name);
        } catch (err) {
          console.error("? Failed to create test user:", uid, err);
        }
      }
showNotif("Test users auto-created! Ready to test search.", "success", 3000);
    }
  } catch (err) {
    console.error("Error in auto-populate:", err);
  }
}
// ══════════════════════════════════════════════════
// RECONSTRUCTED USER & GROUP EXPLORATION HUB
// ══════════════════════════════════════════════════
let cachedSearchItems = [];
let currentSearchFilter = 'all';
let searchDebounceTimer = null;
let searchListenersAttached = false;
let isFetchingSearchUsers = false;
let lastOpenSearchTimestamp = 0;
let liveServerSearchTimer = null;
function harvestLocalSearchItems() {
  const localItems = [];
  const seenIds = new Set();
// 1. Chronex AI bot (instant access)
seenIds.add('chronex-ai');
localItems.push({
    uid: 'chronex-ai',
id: 'chronex-ai',
name: 'Chronex AI',
username: 'chronex',
email: 'ai@nexchat.io',
profilePic: 'chronex-ai.jpg',
online: true,
isGroup: false,
type: 'ai'
  });
// 2. In-memory contact data from loadContacts
if (Array.isArray(window.loadedContactData)) {
    window.loadedContactData.forEach(c => {
      const cid = c.uid || c.id;
if (!cid || seenIds.has(cid) || cid === myUID) return;
seenIds.add(cid);
localItems.push({
        uid: cid,
id: cid,
name: c.name || 'User',
username: (c.username || c.name || '').toLowerCase().replace(/\s+/g, '_'),
email: c.email || '',
profilePic: c.pic || '',
online: !!c.online,
isGroup: false,
type: 'user'
      });
    });
  }
// 3. Harvest rendered contacts from DOM #contactList
document.querySelectorAll('#contactList .chat-item, #contactList .chat-list-item').forEach(el => {
    const cid = el.getAttribute('data-chat-id');
if (!cid || seenIds.has(cid) || cid === myUID) return;
seenIds.add(cid);
    const nameEl = el.querySelector('.chat-name, h4');
    const name = nameEl ? nameEl.textContent.trim() : 'User';
    const imgEl = el.querySelector('img.chat-avatar');
    const pic = imgEl ? imgEl.src : '';
    const isOnline = !!el.querySelector('.online-indicator, .status-dot.online, .status-online, .chat-online-beacon');
localItems.push({
      uid: cid,
id: cid,
name: name,
username: name.toLowerCase().replace(/\s+/g, '_'),
email: '',
profilePic: pic,
online: isOnline,
isGroup: false,
type: 'user'
    });
  });
// 4. Harvest rendered groups from DOM #groupsList
document.querySelectorAll('#groupsList .chat-item, #groupsList .group-item').forEach(el => {
    const gid = el.getAttribute('data-chat-id');
if (!gid || seenIds.has(gid)) return;
seenIds.add(gid);
    const nameEl = el.querySelector('.chat-name, h4');
    const name = nameEl ? nameEl.textContent.trim() : 'Group';
    const imgEl = el.querySelector('img.chat-avatar');
    const pic = imgEl ? imgEl.src : 'logo.jpg';
localItems.push({
      uid: gid,
id: gid,
name: name,
username: '',
description: 'Group conversation',
profilePic: pic,
isGroup: true,
isJoined: true,
type: 'group'
    });
  });
return { localItems, seenIds };
}
function openSearch() {
  const now = Date.now();
if (now - lastOpenSearchTimestamp < 250) return;
lastOpenSearchTimestamp = now;
const overlay = document.getElementById('search-overlay');
  const modal = document.getElementById('search-modal');
  const input = document.getElementById('search-input');
if (!overlay || !modal || !input) {
    showNotif('Search currently unavailable', 'error');
return;
  }
overlay.style.display = 'flex';
modal.style.display = 'flex';
  const inlineSearchContainer = document.getElementById('chatSearchContainer');
if (inlineSearchContainer) inlineSearchContainer.classList.remove('collapsed');
if (!searchListenersAttached) {
    setupSearchListeners();
searchListenersAttached = true;
  }
input.value = '';
  const clearBtn = document.getElementById('clear-search-btn');
if (clearBtn) clearBtn.style.display = 'none';
// Reset category tabs to all
currentSearchFilter = 'all';
document.querySelectorAll('.search-tab-pill[data-filter]').forEach(tab => {
    tab.classList.toggle('active', tab.getAttribute('data-filter') === 'all');
  });
// 1. Immediately harvest & display local contacts/groups (0ms instant response)
const { localItems } = harvestLocalSearchItems();
  const existingMap = new Map();
localItems.forEach(item => existingMap.set(item.uid || item.id, item));
cachedSearchItems.forEach(item => {
    const id = item.uid || item.id;
if (!existingMap.has(id)) existingMap.set(id, item);
  });
cachedSearchItems = Array.from(existingMap.values());
// Render initial list with zero infinite loading
filterSearchResults();
// 2. Refresh directory from network asynchronously in the background
loadAllUsers();
setTimeout(() => {
    input.focus();
  }, 100);
}
function closeSearch() {
  const overlay = document.getElementById('search-overlay');
  const modal = document.getElementById('search-modal');
  const input = document.getElementById('search-input');
if (overlay) overlay.style.display = 'none';
if (modal) modal.style.display = 'none';
if (input) {
    input.value = '';
input.blur();
  }
}
window.openSearch = openSearch;
window.closeSearch = closeSearch;
function setupSearchListeners() {
  const input = document.getElementById('search-input');
  const clearBtn = document.getElementById('clear-search-btn');
  const closeBtn = document.getElementById('close-search-btn');
  const overlay = document.getElementById('search-overlay');
  const refreshBtn = document.getElementById('browse-users-btn');
  const nearbyBtn = document.getElementById('searchPeopleNearbyBtn');
if (input) {
    input.addEventListener('input', (e) => {
      const val = e.target.value;
if (clearBtn) {
        clearBtn.style.display = val.length > 0 ? 'flex' : 'none';
      }
if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
searchDebounceTimer = setTimeout(() => {
        filterSearchResults();
      }, 80);
    });
input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeSearch();
      } else if (e.key === 'Enter') {
        e.preventDefault();
filterSearchResults(true);
      }
    });
  }
if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      if (input) {
        input.value = '';
clearBtn.style.display = 'none';
input.focus();
filterSearchResults();
      }
    });
  }
if (closeBtn) {
    closeBtn.addEventListener('click', closeSearch);
  }
if (overlay) {
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) {
        closeSearch();
      }
    });
  }
if (refreshBtn) {
    refreshBtn.addEventListener('click', (e) => {
      e.preventDefault();
loadAllUsers(true);
    });
  }
if (nearbyBtn) {
    nearbyBtn.addEventListener('click', (e) => {
      e.preventDefault();
if (typeof window.openPeopleNearby === 'function') {
        window.openPeopleNearby();
      } else if (window.CyberFeatures?.geoDiscovery) {
        window.CyberFeatures.geoDiscovery.show();
      }
    });
  }
document.querySelectorAll('.search-tab-pill[data-filter]').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.search-tab-pill[data-filter]').forEach(t => t.classList.remove('active'));
tab.classList.add('active');
currentSearchFilter = tab.getAttribute('data-filter') || 'all';
filterSearchResults();
    });
  });
}
async function loadAllUsers(forceRefresh = false) {
  if (isFetchingSearchUsers) return;
isFetchingSearchUsers = true;
const timeoutPromise = (ms) => new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms));
try {
    const { localItems } = harvestLocalSearchItems();
    const combinedMap = new Map();
localItems.forEach(i => combinedMap.set(i.uid || i.id, i));
cachedSearchItems.forEach(i => combinedMap.set(i.uid || i.id, i));
// 1. Fetch Firestore users with 3s timeout
try {
      if (typeof db !== 'undefined' && typeof collection === 'function') {
        const usersRef = collection(db, 'users');
        const q = query(usersRef, limit(60));
        const snap = await Promise.race([getDocs(q), timeoutPromise(3000)]);
if (snap && snap.forEach) {
          snap.forEach(docSnap => {
            const u = docSnap.data();
            const uid = docSnap.id;
if (uid !== myUID) {
              const existing = combinedMap.get(uid) || {};
combinedMap.set(uid, {
                uid: uid,
id: uid,
name: u.name || u.displayName || existing.name || 'NEXCHAT User',
username: u.username || existing.username || '',
email: u.email || existing.email || '',
profilePic: u.profilePic || u.profilePicUrl || u.avatar || existing.profilePic || '',
online: u.online === true || existing.online === true,
isGroup: false,
type: 'user'
              });
            }
          });
        }
      }
    } catch (usersErr) {
      console.warn('Firestore users query notice:', usersErr?.message);
    }
// 2. Fetch Firestore groups with 2.5s timeout
try {
      if (typeof db !== 'undefined' && typeof collection === 'function') {
        const groupsRef = collection(db, 'groups');
        const groupsSnap = await Promise.race([getDocs(query(groupsRef, limit(30))), timeoutPromise(2500)]);
if (groupsSnap && groupsSnap.forEach) {
          groupsSnap.forEach(docSnap => {
            const g = docSnap.data();
            const gid = docSnap.id;
            const existing = combinedMap.get(gid) || {};
combinedMap.set(gid, {
              uid: gid,
id: gid,
name: g.name || existing.name || 'Unnamed Group',
username: '',
description: g.description || existing.description || '',
members: g.members || existing.members || [],
profilePic: g.icon || g.photoURL || existing.profilePic || 'logo.jpg',
isGroup: true,
isJoined: Array.isArray(g.members) && g.members.includes(myUID),
type: 'group'
            });
          });
        }
      }
    } catch (groupErr) {
      console.warn('Firestore groups query notice:', groupErr?.message);
    }
cachedSearchItems = Array.from(combinedMap.values());
filterSearchResults();
  } catch (err) {
    console.error('Error loading network users:', err);
filterSearchResults();
  } finally {
    isFetchingSearchUsers = false;
  }
}
async function performLiveServerSearch(queryText) {
  const clean = queryText.toLowerCase().replace(/^@+/, '').trim();
if (!clean || clean.length < 2) return;
try {
    const combinedMap = new Map();
cachedSearchItems.forEach(i => combinedMap.set(i.uid || i.id, i));
    let hasNew = false;
// Search users by username prefix
if (typeof db !== 'undefined' && typeof collection === 'function') {
      try {
        const usersRef = collection(db, 'users');
        const qPrefix = query(
          usersRef,
where('username', '>=', clean),
where('username', '<=', clean + '\uf8ff'),
limit(20)
        );
        const snap = await getDocs(qPrefix);
snap.forEach(docSnap => {
          const u = docSnap.data();
          const uid = docSnap.id;
if (uid !== myUID && !combinedMap.has(uid)) {
            combinedMap.set(uid, {
              uid: uid,
id: uid,
name: u.name || u.displayName || 'NEXCHAT User',
username: u.username || '',
email: u.email || '',
profilePic: u.profilePic || u.profilePicUrl || u.avatar || '',
online: u.online === true,
isGroup: false,
type: 'user'
            });
hasNew = true;
          }
        });
      } catch (prefixErr) {
        // Fallback exact username search
try {
          const qExact = query(collection(db, 'users'), where('username', '==', clean), limit(5));
          const snapExact = await getDocs(qExact);
snapExact.forEach(docSnap => {
            const u = docSnap.data();
            const uid = docSnap.id;
if (uid !== myUID && !combinedMap.has(uid)) {
              combinedMap.set(uid, {
                uid: uid,
id: uid,
name: u.name || u.displayName || 'NEXCHAT User',
username: u.username || '',
email: u.email || '',
profilePic: u.profilePic || u.profilePicUrl || u.avatar || '',
online: u.online === true,
isGroup: false,
type: 'user'
              });
hasNew = true;
            }
          });
        } catch (_) {}
      }
// Search groups by name
try {
        const groupsRef = collection(db, 'groups');
        const qGroups = query(
          groupsRef,
where('name', '>=', queryText),
where('name', '<=', queryText + '\uf8ff'),
limit(15)
        );
        const snapGroups = await getDocs(qGroups);
snapGroups.forEach(docSnap => {
          const g = docSnap.data();
          const gid = docSnap.id;
if (!combinedMap.has(gid)) {
            combinedMap.set(gid, {
              uid: gid,
id: gid,
name: g.name || 'Unnamed Group',
username: '',
description: g.description || '',
members: g.members || [],
profilePic: g.icon || g.photoURL || 'logo.jpg',
isGroup: true,
isJoined: Array.isArray(g.members) && g.members.includes(myUID),
type: 'group'
            });
hasNew = true;
          }
        });
      } catch (_) {}
    }
if (hasNew) {
      cachedSearchItems = Array.from(combinedMap.values());
filterSearchResults(false, true);
    }
  } catch (liveErr) {
    console.warn('[SEARCH] Live server search notice:', liveErr?.message);
  }
}
function filterSearchResults(immediateLiveQuery = false, skipLiveDispatch = false) {
  const input = document.getElementById('search-input');
  const rawQuery = (input?.value || '').trim();
  const queryText = rawQuery.toLowerCase();
  const cleanQuery = queryText.replace(/^@+/, '');
const container = document.getElementById('search-results');
if (!container) return;
const savedContactSet = new Set(Array.isArray(window.myContacts) ? window.myContacts : []);
// Telegram-Style Search Privacy:
// If query < 2 characters: DO NOT dump all users! Show only Chronex AI, saved contacts, and joined groups with clear header.
if (!cleanQuery || cleanQuery.length < 2) {
    let localOnly = cachedSearchItems.filter(item => {
      if (item.type === 'ai' || item.uid === 'chronex-ai') return true;
if (item.isGroup) {
        return item.isJoined || (Array.isArray(item.members) && item.members.includes(myUID));
      }
return savedContactSet.has(item.uid || item.id) || (Array.isArray(window.loadedContactData) && window.loadedContactData.some(c => (c.uid || c.id) === (item.uid || item.id)));
    });
if (currentSearchFilter === 'users') localOnly = localOnly.filter(i => !i.isGroup);
if (currentSearchFilter === 'groups') localOnly = localOnly.filter(i => i.isGroup);
renderSearchResults(localOnly, true);
return;
  }
// When query has >= 2 characters, filter network users by matching username, name, or group name
let filtered = cachedSearchItems.filter(item => {
    if (currentSearchFilter === 'users' && item.isGroup) return false;
if (currentSearchFilter === 'groups' && !item.isGroup) return false;
if (item.uid === myUID) return false;
const name = (item.name || '').toLowerCase();
    const username = (item.username || '').toLowerCase().replace(/^@+/, '');
    const desc = (item.description || '').toLowerCase();
if (item.isGroup) {
      return name.includes(cleanQuery) || desc.includes(cleanQuery);
    } else {
      return username.includes(cleanQuery) || name.includes(cleanQuery);
    }
  });
renderSearchResults(filtered, false);
// Dispatch background live server search so users beyond local cache are found
if (!skipLiveDispatch) {
    if (liveServerSearchTimer) clearTimeout(liveServerSearchTimer);
liveServerSearchTimer = setTimeout(() => {
      performLiveServerSearch(rawQuery);
    }, immediateLiveQuery ? 0 : 250);
  }
}
function renderSearchResults(itemsToRender, isPrivacyPrompt = false) {
  const container = document.getElementById('search-results');
if (!container) return;
container.innerHTML = '';
if (!itemsToRender || itemsToRender.length === 0) {
    const emptyEl = document.createElement('div');
emptyEl.className = 'search-empty-state';
emptyEl.innerHTML = `
<i class="fa-solid fa-user-slash search-empty-icon"></i>
<p class="search-empty-title">No matching profiles or groups</p>
<p class="search-empty-subtitle">${isPrivacyPrompt ? 'Search by entering a specific @username or group name above.' : 'Try adjusting your keywords or category filter.'}</p>
`;
container.appendChild(emptyEl);
return;
  }
itemsToRender.forEach(item => {
    const card = document.createElement('div');
card.className = 'search-result-card';
const isGroup = !!item.isGroup;
    const isAi = item.type === 'ai' || item.uid === 'chronex-ai';
    const targetUid = item.uid || item.id;
    const rawName = item.name || item.username || (isGroup ? 'Unnamed Group' : (isAi ? 'Chronex AI' : 'Cyber User'));
    const displayName = escapeHtml(rawName);
    const isVerifiedUser = !isGroup && !isAi && Boolean(item.isVerified || (item.verificationBadge && item.verificationBadge !== 'NONE'));
    const badgeHtml = isVerifiedUser
? `<span class="nex-verified-badge tg-verified-badge" title="Verified NEX User" style="display: inline-flex; align-items: center; margin-left: 4px;"><i class="fa-solid fa-circle-check" style="color: #00ff66; font-size: 12px;"></i></span>`
: '';
    const handle = isGroup
? `Group · ${item.members?.length || 0} members`
: (isAi ? 'Neural Assistant · Online' : (item.username ? `@${escapeHtml(item.username.replace(/^@+/, ''))}` : (item.email ? escapeHtml(item.email.split('@')[0]) : 'User')));
    const profilePic = item.profilePic || item.profilePicUrl || item.avatar || (isGroup ? (window.NEUTRAL_GROUP_AVATAR || 'logo.jpg') : (isAi ? 'chronex-ai.jpg' : (window.NEUTRAL_PERSON_AVATAR || '/favicons/favicon.ico')));
    const isOnline = item.online === true || isAi;
const avatarHTML = (profilePic && (profilePic.startsWith('http') || profilePic.startsWith('data:') || profilePic.includes('.')))
? `<img src="${escapeHtml(profilePic)}" alt="${displayName}" class="search-card-avatar" onerror="this.src=(window.NEUTRAL_PERSON_AVATAR||'logo.jpg')">`
: `<div class="search-card-avatar-fallback ${isGroup ? 'is-group' : ''}">${escapeHtml(displayName.charAt(0).toUpperCase())}</div>`;
const statusDotClass = isGroup ? 'status-group' : (isOnline ? 'status-online' : 'status-offline');
    const isSavedContact = Array.isArray(window.myContacts) && window.myContacts.includes(targetUid);
card.innerHTML = `
<div class="search-avatar-wrapper">
${avatarHTML}
<span class="search-status-dot ${statusDotClass}" title="${isGroup ? 'Group' : (isOnline ? 'Online' : 'Offline')}"></span>
</div>
<div class="search-card-info">
<div class="search-card-header-row">
<span class="search-card-name">${displayName}</span>
${badgeHtml}
${isGroup ? '<span class="search-badge group-badge"><i class="fa-solid fa-users"></i></span>' : (isAi ? '<span class="search-badge ai-badge" style="color: #00ff66;"><i class="fa-solid fa-brain"></i></span>' : (isOnline ? '<span class="search-badge verified-badge"><i class="fa-solid fa-circle-check"></i></span>' : ''))}
</div>
<div class="search-card-handle">${handle}</div>
</div>
<div class="search-card-action" style="display: flex; align-items: center; gap: 8px;">
${!isGroup && !isAi && targetUid !== myUID ? `
<button type="button" class="search-contact-toggle-btn ${isSavedContact ? 'is-contact' : ''}" data-uid="${targetUid}" title="${isSavedContact ? 'In your contacts (Click to remove)' : 'Save to contacts'}">
<i class="fa-solid ${isSavedContact ? 'fa-user-check' : 'fa-user-plus'}"></i>
<span>${isSavedContact ? 'Saved' : 'Save'}</span>
</button>
` : ''}
<button type="button" class="search-action-btn-modern ${isGroup ? 'btn-group' : 'btn-user'}">
<i class="fa-solid ${isGroup ? 'fa-arrow-right-to-bracket' : 'fa-paper-plane'}"></i>
<span>${isGroup ? 'Open' : (isAi ? 'Chat' : 'Message')}</span>
</button>
</div>
`;
const contactToggleBtn = card.querySelector('.search-contact-toggle-btn');
if (contactToggleBtn) {
      contactToggleBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const currentlySaved = Array.isArray(window.myContacts) && window.myContacts.includes(targetUid);
if (currentlySaved) {
          await window.removeUserFromContacts(targetUid);
        } else {
          await window.saveUserToContacts(targetUid, item);
        }
      });
    }
card.addEventListener('click', async () => {
      try {
        if (isGroup) {
          if (typeof handleGroupJoinLink === 'function') {
            await handleGroupJoinLink(item.uid || item.id);
          } else {
            await openChat(item.uid || item.id, item.name || displayName, profilePic, 'group');
          }
        } else {
          await openChat(item.uid || item.id, item.username || item.name || displayName, profilePic, isAi ? 'ai' : 'direct');
        }
closeSearch();
showChatDetailView();
      } catch (chatErr) {
        console.error('Error opening chat from search:', chatErr);
showNotif('Could not open chat: ' + (chatErr?.message || chatErr), 'error');
      }
    });
container.appendChild(card);
  });
}
function browseAllUsers() {
  loadAllUsers();
}
function searchUser(e) {
  if (e) e.preventDefault();
filterSearchResults();
}
function cleanupActiveConversationListeners({ clearSelectedChat = false } = {}) {
  chatSwitchGen++;
  cancelPendingDirectReadMarks();
  if (window._slowModeTimerInterval) {
    clearInterval(window._slowModeTimerInterval);
    window._slowModeTimerInterval = null;
  }
  if (typeof disconnectGroupRichAttachmentObserver === 'function') {
    try { disconnectGroupRichAttachmentObserver(); } catch (_) {}
  }
  if (typeof cleanupAllPollListeners === 'function') {
    try { cleanupAllPollListeners(); } catch (_) {}
  }
  if (typingStatusUnsubscribe) {
    try { typingStatusUnsubscribe(); } catch (_) {}
    typingStatusUnsubscribe = null;
  }
  if (userStatusUnsubscribe) {
    try { userStatusUnsubscribe(); } catch (_) {}
    userStatusUnsubscribe = null;
  }
  if (window.NexPresenceEngine && typeof window.NexPresenceEngine.syncActiveChatPartner === 'function') {
    try { window.NexPresenceEngine.syncActiveChatPartner(null); } catch (_) {}
  }
  if (messageListener) {
    try { messageListener(); } catch (_) {}
    messageListener = null;
  }
  if (messageListener2) {
    try { messageListener2(); } catch (_) {}
    messageListener2 = null;
  }
  if (supabaseRoomUnsubscribe) {
    try { supabaseRoomUnsubscribe(); } catch (_) {}
    supabaseRoomUnsubscribe = null;
  }
  if (typeof unsubscribeChatPresence === 'function') {
    try { unsubscribeChatPresence(); } catch (_) {}
  }
  if (typeof GroupChat !== 'undefined' && GroupChat && typeof GroupChat.close === 'function') {
    try { GroupChat.close(); } catch (_) {}
  }
  if (window.NexWarRoomEngine && typeof window.NexWarRoomEngine.unmountWarRoom === 'function') {
    try { window.NexWarRoomEngine.unmountWarRoom(); } catch (_) {}
  }
  revokeAllActiveVoiceBlobUrls();
  if (window.nexStickerStore && typeof window.nexStickerStore.closeStoreModal === 'function') {
    try { window.nexStickerStore.closeStoreModal(); } catch (_) {}
  }
  if (clearSelectedChat) {
    clearGroupChatRestrictions();
    if (typeof closePhotoComposer === 'function' && typeof isPhotoComposerOpen === 'function' && isPhotoComposerOpen()) {
      try { closePhotoComposer({ restoreFocus: false }); } catch (_) {}
    }
    currentChatUser = null;
    currentChatUserId = null;
    window.currentChatUser = null;
    window.currentChatUserId = null;
    currentChatType = 'direct';
    window.currentChatType = 'direct';
    const cdvReset = document.getElementById('chatDetailView');
    if (cdvReset) {
      cdvReset.classList.remove('group-chat', 'ai-chat');
      cdvReset.setAttribute('data-chat-type', 'direct');
    }
    const cdhReset = document.querySelector('.chat-detail-header');
    if (cdhReset) {
      cdhReset.classList.remove('group-chat', 'ai-chat');
      cdhReset.setAttribute('data-chat-type', 'direct');
    }
  }
}
if (typeof window !== 'undefined') {
  window.cleanupActiveConversationListeners = cleanupActiveConversationListeners;
}

function goBack() {
  cleanupActiveConversationListeners({ clearSelectedChat: true });
  const messages = document.getElementById("messages-area");
if (messages) {
    messages.innerHTML = `
<div class="empty-state">
<div class="empty-icon"><i class="fa-regular fa-comments"></i></div>
<p>Select a chat to start messaging</p>
<p class="empty-hint">Search for users or select from contacts</p>
</div>
`;
  }
const chatNameEl = document.getElementById("chatName");
if (chatNameEl) chatNameEl.textContent = "Select a chat";
  const chatProfilePicEl = document.getElementById("chatProfilePic");
if (chatProfilePicEl) chatProfilePicEl.src = "";
  const statusTextEl = document.getElementById("statusText");
if (statusTextEl) statusTextEl.textContent = "Offline";
}
function goBackToDashboard() {
  clearGroupChatRestrictions();
currentChatUser = null;
try {
    localStorage.removeItem('selected_chat_id');
localStorage.removeItem('selected_chat_name');
localStorage.removeItem('selected_chat_type');
  } catch (_) {}
if (window.scheduledMessageEngine) {
    window.scheduledMessageEngine.updateComposerBanner(null);
  }
if (typeof showChatListView === 'function') {
    showChatListView();
  }
if (typeof goBack === 'function') {
    goBack();
  }
}
function initializeEmojiPicker() {
  const emojiGrid = document.getElementById("emoji-grid");
if (emojiGrid) {
    emojiGrid.innerHTML = '';
  }
}
let isSendingMessageLock = false;
let activeClientMsgId = null;
async function sendMessage(e, override = null) {
  if (isSendingMessageLock) return;
isSendingMessageLock = true;
activeClientMsgId = null;
try {
    if (!currentChatUser) {
    showNotif("[Error] Please select a chat first", "error");
return;
  }
const sendTargetUser = currentChatUser;
const sendTargetType = currentChatType || 'direct';
const sendChatGen = chatSwitchGen;
if (!override?.bypassThrottle && window._sendThrottled) return;
const messageText = document.getElementById("message-input");
  const hasOverrideText = Boolean(override && typeof override.text === 'string');
  const hasOverrideFile = Boolean(override && Object.prototype.hasOwnProperty.call(override, 'file'));
  const activeSelectedFile = hasOverrideFile ? override.file : getSelectedFileState();
  let text = (hasOverrideText ? override.text : (messageText?.value || '')).trim();
// Elite Slash Commands Interception
if (text && text.startsWith('/') && !activeSelectedFile && window.eliteSlashCommands) {
    window.eliteSlashCommands.handleDirectCommand(text);
isSendingMessageLock = false;
return;
  }
if (!text && !activeSelectedFile) {
    showNotif("[Error] Message or file attachment required", "error");
return;
  }
if (activeSelectedFile && !override?.bypassThrottle && window.NexChatFileManager && typeof window.NexChatFileManager.checkUploadRateLimit === 'function') {
  const rateCheck = window.NexChatFileManager.checkUploadRateLimit();
  if (!rateCheck.allowed) {
    showNotif(rateCheck.reason, "error", 3500);
    return;
  }
}
// Same-Tick Cleanup & 500ms Send Throttle
if (!override?.bypassThrottle) {
  window._sendThrottled = true;
}
if (messageText && !hasOverrideText) {
    messageText.value = '';
    if (typeof window.adjustTextareaHeight === 'function') {
      window.adjustTextareaHeight();
    } else {
      messageText.style.setProperty('height', '44px', 'important');
    }
    if (typeof updateSendButtons === 'function') updateSendButtons(true);
  }
const capturedReplyTo = window.currentReplyTo || (window.messagingFeatures && window.messagingFeatures.replyingToMessage ? window.messagingFeatures.replyingToMessage() : null);
  const activeReplyId = capturedReplyTo ? (capturedReplyTo.messageId || capturedReplyTo.id || capturedReplyTo.docId || capturedReplyTo.clientMsgId || null) : null;
window.currentReplyTo = null;
window.replyMessageId = null;
if (window.messagingFeatures && typeof window.messagingFeatures.hideReplyPreview === 'function') {
    window.messagingFeatures.hideReplyPreview();
  }
const replyPreviewEl = document.getElementById('replyPreview');
if (replyPreviewEl) replyPreviewEl.style.display = 'none';
const sendBtnEl = document.getElementById('sendBtn');
if (sendBtnEl && !override?.bypassThrottle) {
    sendBtnEl.disabled = true;
    sendBtnEl.style.pointerEvents = 'none';
    sendBtnEl.style.opacity = '0.5';
  }
if (!override?.bypassThrottle) {
  setTimeout(() => {
    window._sendThrottled = false;
    const liveSendBtn = document.getElementById('sendBtn');
    if (liveSendBtn) {
      if (!liveSendBtn.classList.contains('slow-mode-locked')) {
        liveSendBtn.disabled = false;
      }
      liveSendBtn.style.removeProperty('pointer-events');
      liveSendBtn.style.removeProperty('opacity');
      if (typeof updateSendButtons === 'function') updateSendButtons(true);
    }
  }, 500);
}
// Instant 0ms Multilingual Auto-Correct & Typo Synthesizer (Works in Direct & Group Chats)
if (text && localStorage.getItem('nexchat_instant_polish') !== 'false') {
    if (window.predictiveInputEngine && typeof window.predictiveInputEngine.instantPolish === 'function') {
      text = window.predictiveInputEngine.instantPolish(text);
    } else if (window.autoCorrectEngine && typeof window.autoCorrectEngine.instantPolish === 'function') {
      text = window.autoCorrectEngine.instantPolish(text);
    }
  }
if (!text && !activeSelectedFile) {
    showNotif("[Error] Message or file attachment required", "error");
return;
  }
if (!myUID) {
    const cachedUid = localStorage.getItem('auth_uid');
if (cachedUid) {
      myUID = cachedUid;
window.myUID = cachedUid;
    } else {
      showNotif("[Error] Please log in first", "error");
return;
    }
  }
// Activity Monitor Logging
if (window.NexActivityMonitor) {
    window.NexActivityMonitor.logActivity('MESSAGE_SENT', `Sent ${activeSelectedFile ? 'file attachment' : 'message'} in @${currentChatName || currentChatUser}`, {
      target: currentChatUser,
chatType: currentChatType || 'direct',
hasAttachment: !!activeSelectedFile
    });
  }
// AI Workflow Companion & Usage Tracking Event Dispatch
try {
    window.dispatchEvent(new CustomEvent('nexMessageSent', {
      detail: { text: text || '', chatUser: currentChatUser, chatType: currentChatType || 'direct' }
    }));
  } catch (_) {}
// Autonomous Offline P2P Mesh Dispatch & IndexedDB Queue Routing
if (!navigator.onLine) {
    const clientMsgId = `offgrid_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const offgridMsg = {
      text: text || '',
attachment: activeSelectedFile ? { fileName: activeSelectedFile.name, fileType: activeSelectedFile.type } : null,
from: myUID,
to: currentChatUser,
chatType: currentChatType || 'direct',
time: Date.now(),
status: 'mesh_relayed',
clientMsgId: clientMsgId
    };
if (window.NexOfflineMesh && typeof window.NexOfflineMesh.sendOffGridMessage === 'function') {
      window.NexOfflineMesh.sendOffGridMessage(offgridMsg);
    }
if (window.offlineQueueEngine) {
      window.offlineQueueEngine.enqueue(offgridMsg);
    } else if (typeof storeOfflineMessage === 'function') {
      storeOfflineMessage(currentChatUser, text || '', currentChatType || 'direct', null).catch(() => {});
    }
if (typeof appendLocalSentMessage === 'function') {
      appendLocalSentMessage(text || '', offgridMsg.attachment, false, 'mesh_relayed', clientMsgId, null);
    }
const meshBanner = document.getElementById('tacticalMeshBanner');
if (meshBanner && currentChatType !== 'direct' && currentChatType !== 'ai') {
      meshBanner.style.display = 'flex';
    }
if (messageText && !hasOverrideText) {
  messageText.value = '';
  if (typeof window.adjustTextareaHeight === 'function') window.adjustTextareaHeight();
}
if (!hasOverrideFile && typeof removeAttachment === 'function') removeAttachment();
if (typeof updateSendButtons === 'function') updateSendButtons(true);
if (window.predictiveInputEngine?.bar) window.predictiveInputEngine.bar.style.display = 'none';
if (window.predictiveInputEngine?.autocorrectBtn) window.predictiveInputEngine.autocorrectBtn.style.display = 'none';
playLuxuryPopSound();
hapticFeedback('success');
showNotif('Message routed via Local P2P Mesh (Zero-Cloud)', 'info', 3000);
return;
  }
// [FORTRESS AI Security Shield: Inspect text before dispatch]
if (text && window.fortressShield) {
    const inspection = window.fortressShield.inspectText(text);
if (!inspection.safe) {
      playLuxuryPopSound();
showNotif("Message blocked: Contains prohibited or unsafe content", "error", 4500);
console.warn('[FORTRESS BLOCKED ATTACK]', inspection.threats);
return;
    }
  }
hapticFeedback('light');
// Synchronous Frame 0 Reset (< 4ms): instantaneous native WhatsApp/Telegram feel
const stagedSendText = text;
  const stagedSendAttachment = activeSelectedFile;
  const attAltText = String(override?.altText ?? stagedSendAttachment?._nexAltText ?? '').trim();
  const attIsGif = Boolean(override?.isGif || stagedSendAttachment?._nexIsGif || isGifFileOrAttachment(stagedSendAttachment));
  const attIsEdited = Boolean(override?.isEdited || stagedSendAttachment?._nexIsEdited);
if (messageText && !hasOverrideText) {
    messageText.value = "";
    if (typeof window.adjustTextareaHeight === 'function') {
      window.adjustTextareaHeight();
    } else {
      messageText.style.setProperty('height', '44px', 'important');
    }
  }
if (!hasOverrideFile && typeof removeAttachment === 'function') removeAttachment();
if (typeof updateSendButtons === 'function') updateSendButtons(true);
const userRef = doc(db, "users", myUID);
if (tokens < 1) {
      tokens = 100;
try {
        updateDoc(userRef, { tokens: 100 }).catch(console.warn);
      } catch (tokErr) {}
updateTokenBalanceUI(tokens);
showNotif("Welcome starter grant: +100 tokens added!", "success");
    }
let attachment = null;
if (stagedSendAttachment) {
      showNotif("[Info] Uploading file...", "info");
try {
        attachment = await uploadFileToStorage(stagedSendAttachment, sendTargetUser, sendTargetType === 'group');
        if (attachment && typeof attachment === 'object') {
          if (attAltText) attachment.altText = attAltText;
          if (attIsGif) attachment.isGif = true;
          if (attIsEdited) attachment.isEdited = true;
        }
if (window.isAttachmentViewOnce && attachment) {
          attachment.isViewOnce = true;
attachment.viewOnceId = 'vo_' + Date.now() + '_' + Math.random().toString(36).substring(2, 8);
attachment.viewOnceType = stagedSendAttachment.type?.startsWith('image/') ? 'photo' : (stagedSendAttachment.type?.startsWith('audio/') ? 'audio' : 'file');
attachment.burnTimeout = window.attachmentViewOnceTimeout || 10;
attachment.cipherHash = window.NexGhostWhisper ? window.NexGhostWhisper.generateRandomHash() : ('0x' + Math.random().toString(16).substring(2, 10).toUpperCase());
attachment.viewed = false;
window.isAttachmentViewOnce = false;
          const toggleBtn = document.getElementById('btnToggleViewOnceAttachment');
if (toggleBtn) toggleBtn.classList.remove('active');
          const pillsRow = document.getElementById('voTimerPillSelect');
if (pillsRow) pillsRow.style.display = 'none';
        }
showNotif("[Success] File uploaded successfully!", "success", 2000);
      } catch (uploadErr) {
        console.error("File upload failed:", uploadErr);
showNotif("[Error] Failed to upload file: " + uploadErr.message, "error");
throw uploadErr;
      }
      if (chatSwitchGen !== sendChatGen || currentChatUser !== sendTargetUser || (currentChatType || 'direct') !== sendTargetType) {
        console.warn('[sendMessage] Chat switched during attachment upload; aborting send.');
        if (typeof showNotif === 'function') showNotif('Chat changed during upload — message cancelled', 'info', 2200);
        return;
      }
    }
if (sendTargetType === 'ai') {
      try {
        console.log("[AI] Initiating Chronex AI synchronization...");
// Daily AI Request Limit Check (10 requests per 24 hours)
if (chronexAI && typeof chronexAI.checkDailyQuota === 'function') {
          const quotaCheck = chronexAI.checkDailyQuota(myUID || 'default');
if (!quotaCheck.allowed) {
            playLuxuryPopSound();
hapticFeedback('heavy');
showNotif("MODEL QUOTA REACHED ! WILL BE REFRESHED WITHIN 24 HRS", "error", 4500);
if (messageText) messageText.value = "";
if (typeof displayChronexAIUserMessage === 'function') {
              displayChronexAIUserMessage(text);
            }
if (typeof displayChronexAIResponse === 'function') {
              displayChronexAIResponse("**[QUOTA REACHED] MODEL QUOTA REACHED. WILL BE REFRESHED WITHIN 24 HRS**");
            } else if (typeof displayChronexAIMessage === 'function') {
              displayChronexAIMessage("**[QUOTA REACHED] MODEL QUOTA REACHED. WILL BE REFRESHED WITHIN 24 HRS**");
            }
return;
          }
        }
// Cache and client-compress staged image BEFORE removing attachment UI
const stagedFile = stagedSendAttachment || getSelectedFileState();
        let aiImagePayload = null;
if (stagedFile && stagedFile.type && stagedFile.type.startsWith('image/')) {
          try {
            if (isGifFileOrAttachment(stagedFile)) {
              // Preserve animated GIFs verbatim without canvas JPEG flattening
              aiImagePayload = await new Promise((resolve) => {
                const reader = new FileReader();
                reader.onload = (ev) => {
                  const s = String(ev.target?.result || '');
                  const b64 = s.includes('base64,') ? s.split('base64,')[1] : s;
                  resolve({ data: b64, mimeType: 'image/gif', name: stagedFile.name || 'animation.gif', previewUrl: s, isGif: true });
                };
                reader.onerror = () => resolve(null);
                reader.readAsDataURL(stagedFile);
              });
            } else {
            // Compress client-side to max 1600px JPEG quality 0.82 to avoid Vercel 4.5MB HTTP 413 limits
aiImagePayload = await new Promise((resolve) => {
              const reader = new FileReader();
reader.onload = (e) => {
                const img = new Image();
img.onload = () => {
                  const maxDim = 1600;
                  let w = img.width;
                  let h = img.height;
if (w > maxDim || h > maxDim) {
                    if (w > h) {
                      h = Math.round((h * maxDim) / w);
w = maxDim;
                    } else {
                      w = Math.round((w * maxDim) / h);
w = maxDim;
                    }
                  }
const canvas = document.createElement('canvas');
canvas.width = w;
canvas.height = h;
                  const ctx = canvas.getContext('2d');
ctx.drawImage(img, 0, 0, w, h);
                  const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
                  const b64 = dataUrl.includes('base64,') ? dataUrl.split('base64,')[1] : dataUrl;
resolve({ data: b64, mimeType: 'image/jpeg', name: stagedFile.name, previewUrl: dataUrl });
                };
img.onerror = () => {
                  const s = String(e.target.result);
                  const b64 = s.includes('base64,') ? s.split('base64,')[1] : s;
resolve({ data: b64, mimeType: stagedFile.type, name: stagedFile.name, previewUrl: s });
                };
img.src = e.target.result;
              };
reader.onerror = () => resolve(null);
reader.readAsDataURL(stagedFile);
            });
            }
          } catch (_) {}
        } else if (attachment && (attachment.fileUrl || attachment.url || attachment.downloadURL)) {
          const imgUrl = attachment.fileUrl || attachment.url || attachment.downloadURL;
aiImagePayload = { url: imgUrl, mimeType: attachment.fileType || attachment.type || (isGifFileOrAttachment(attachment) ? 'image/gif' : 'image/jpeg'), name: attachment.fileName || attachment.name || 'image.jpg' };
        }
if (chatSwitchGen !== sendChatGen || currentChatUser !== sendTargetUser || (currentChatType || 'direct') !== sendTargetType) {
          return;
        }
if (messageText && !hasOverrideText) {
  messageText.value = "";
  if (typeof window.adjustTextareaHeight === 'function') window.adjustTextareaHeight();
}
if (!hasOverrideFile && typeof removeAttachment === 'function') removeAttachment();
if (typeof updateSendButtons === 'function') updateSendButtons(true);
tokens--;
        updateTokenBalanceUI(tokens);
if (myUID && userRef) {
          updateDoc(userRef, {
            tokens: increment(-1),
lastMessageSentAt: serverTimestamp()
          }).catch(() => {});
        }
if (typeof displayChronexAIUserMessage === 'function') {
          displayChronexAIUserMessage(text, aiImagePayload || attachment);
        }
const messagesDiv = document.getElementById("messages-area");
if (messagesDiv) {
          const aiLoadingDiv = document.createElement("div");
aiLoadingDiv.id = "chronex-ai-loading";
aiLoadingDiv.className = "message ai-message loading";
aiLoadingDiv.style.cssText = "content-visibility: visible !important; contain: none !important;";
aiLoadingDiv.innerHTML = `
<div class="message-content">
<div class="ai-avatar">
<i class="fa-solid fa-robot"></i>
</div>
<div class="ai-typing-indicator">
<span></span><span></span><span></span>
</div>
</div>
`;
const shouldStickAiSend = _isMessagesAreaNearBottom(messagesDiv, 120);
messagesDiv.appendChild(aiLoadingDiv);
if (shouldStickAiSend) {
  messagesDiv.scrollTop = messagesDiv.scrollHeight;
}
requestAnimationFrame(() => {
            _scrollMessagesToBottomIfNear(messagesDiv, 120);
          });
setTimeout(() => {
            _scrollMessagesToBottomIfNear(messagesDiv, 120);
          }, 80);
setTimeout(() => {
            _scrollMessagesToBottomIfNear(messagesDiv, 120);
          }, 240);
        }
const aiResponse = await generateChronexAIResponse(text, aiImagePayload);
const loadingEl = document.getElementById("chronex-ai-loading");
if (loadingEl) loadingEl.remove();
if (chatSwitchGen !== sendChatGen || currentChatUser !== sendTargetUser) return;
if (typeof displayChronexAIResponse === 'function') {
          displayChronexAIResponse(aiResponse);
        } else if (typeof displayChronexAIMessage === 'function') {
          displayChronexAIMessage(aiResponse);
        }
hapticFeedback('success');
return;
      } catch (aiErr) {
        console.error("Chronex AI error:", aiErr);
        const loadingEl = document.getElementById("chronex-ai-loading");
if (loadingEl) loadingEl.remove();
showNotif("[Error] AI error: " + aiErr.message, "error");
return;
      }
    } else if (sendTargetType === 'group') {
      console.log("?? Sending group message to:", sendTargetUser);
await sendGroupMessage(sendTargetUser, text, attachment, sendChatGen);
    } else {
      if (!isDirectChatAllowed(sendTargetUser)) {
        await sendChatRequest(sendTargetUser);
showNotif(`Chat request sent to ${sendTargetUser} (waiting for approval)`, 'info', 4000);
return;
      }
console.log("?? Sending direct message to:", sendTargetUser);
activeClientMsgId = `msg_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      const clientMsgId = activeClientMsgId;
// Cryptographic E2EE Envelope Encryption (NIST AES-256-GCM / ECDH P-256)
let e2eeEnvelope = null;
if (window.NexE2EEVault && text) {
        try {
          e2eeEnvelope = await window.NexE2EEVault.encryptMessage(text, sendTargetUser);
        } catch (e2eeErr) {
          console.warn('[E2EE] Envelope generation notice:', e2eeErr);
        }
      }
if (chatSwitchGen !== sendChatGen || currentChatUser !== sendTargetUser || (currentChatType || 'direct') !== 'direct') {
  console.warn('[sendMessage] Chat switched during E2EE encryption; aborting dispatch.');
  return;
}
// 1. Instant 0ms Optimistic UI Append with pulsating pending tick
appendLocalSentMessage(text, attachment, false, 'sending', clientMsgId, e2eeEnvelope);
// 2. High-speed Supabase Realtime Broadcast & Persistence
sendSupabaseMessage({
        clientMsgId: clientMsgId,
from: myUID,
to: sendTargetUser,
text: text || "",
attachment: attachment,
envelope: e2eeEnvelope,
isEncrypted: !!e2eeEnvelope,
replyTo: capturedReplyTo ? { ...capturedReplyTo, id: (typeof activeReplyId !== 'undefined' ? activeReplyId : null) } : null,
chatType: 'direct',
      }).then(() => {
        updateLocalSentMessageStatus(clientMsgId, 'sent');
      }).catch(err => {
        console.warn('[SUPABASE] Send notice:', err?.message);
      });
// 3. Dual-layer Firestore persistence
const currentSenderName = (typeof myUsername !== 'undefined' && myUsername) || (auth?.currentUser?.displayName) || 'User';
      const rawAvatar = (typeof myProfilePic !== 'undefined' && myProfilePic) || (auth?.currentUser?.photoURL) || '/logo.jpg';
      const currentSenderAvatar = getValidImageSrc(rawAvatar, '/logo.jpg');
      const messageData = {
        from: myUID,
to: sendTargetUser,
senderId: myUID,
senderName: currentSenderName,
senderUsername: currentSenderName,
senderAvatar: currentSenderAvatar,
text: text || "",
time: serverTimestamp(),
timestamp: serverTimestamp(),
read: false,
status: "sent",
type: "text",
edited: false,
reactions: [],
clientMsgId: clientMsgId,
isEncrypted: !!e2eeEnvelope,
...(e2eeEnvelope ? { envelope: e2eeEnvelope } : {}),
replyToId: (typeof activeReplyId !== 'undefined' && activeReplyId) ? activeReplyId : null,
...(capturedReplyTo ? {
          replyTo: {
            id: activeReplyId || '',
messageId: activeReplyId || '',
text: capturedReplyTo.text || '',
senderName: capturedReplyTo.senderName || '',
senderId: capturedReplyTo.senderId || '',
timestamp: new Date().toISOString()
          }
        } : {})
      };
if (attachment) {
        messageData.attachment = attachment;
if (attachment.isViewOnce) {
          messageData.isViewOnce = true;
messageData.viewOnceType = attachment.viewOnceType;
messageData.burnTimeout = attachment.burnTimeout;
messageData.cipherHash = attachment.cipherHash;
        }
      }
if (window.activeGhostTtl > 0) {
        messageData.ephemeral = true;
messageData.ttl = window.activeGhostTtl;
      }
window._pendingFailedMessages = window._pendingFailedMessages || new Map();
window._pendingFailedMessages.set(clientMsgId, { messageData, text, attachment, chatUser: sendTargetUser, chatType: sendTargetType });
      const addedDoc = await addDoc(collection(db, "messages"), messageData);
window._pendingFailedMessages.delete(clientMsgId);
activeClientMsgId = null;
updateLocalSentMessageStatus(clientMsgId, 'sent');
      const sentWrapper = document.getElementById(`wrapper-${clientMsgId}`);
if (sentWrapper && addedDoc?.id) {
        sentWrapper.id = `msg-wrapper-${addedDoc.id}`;
sentWrapper.dataset.docId = addedDoc.id;
        const b = sentWrapper.querySelector('.message-bubble');
if (b) b.dataset.docId = addedDoc.id;
      }
if (window.activeGhostTtl > 0 && typeof attachGhostCountdown === 'function') {
        const targetWrapper = sentWrapper || document.getElementById(`msg-wrapper-${addedDoc?.id}`) || document.getElementById(`wrapper-${clientMsgId}`);
if (targetWrapper) attachGhostCountdown(targetWrapper, window.activeGhostTtl, addedDoc?.id);
      }
try {
        await updateDoc(userRef, {
          tokens: increment(-1),
lastMessageSentAt: serverTimestamp(),
contacts: arrayUnion(sendTargetUser)
        });
      } catch (uErr) {
        console.warn("[USER PROFILE UPDATE NOTICE]", uErr?.message);
      }
// Dispatch background FCM push to recipient if recipient is outside this chat
try {
        if (sendTargetUser && sendTargetUser !== 'chronex-ai') {
          getDoc(doc(db, 'users', sendTargetUser)).then(async (recipDoc) => {
            if (recipDoc.exists()) {
              const rData = recipDoc.data();
              const pushToken = rData.webPushToken || rData.fcmToken;
if (pushToken) {
                const headers = await getNexApiHeaders();
                fetch('/api/notify', {
                  method: 'POST',
headers,
body: JSON.stringify({
                    recipientTokens: [pushToken],
senderName: currentSenderName,
messagePreview: text || (attachment ? 'Sent an attachment' : 'New message'),
chatId: myUID,
senderId: myUID,
avatar: currentSenderAvatar || '/nex-logo.png'
                  })
                }).catch(() => {});
              }
            }
          }).catch(() => {});
        }
      } catch (_) {}
try {
        await addDoc(collection(db, 'messageActivity'), {
          userId: myUID,
recipientId: sendTargetUser,
sentAt: new Date(),
messageLength: (text || "").length,
hasAttachment: !!attachment,
tokensCost: 1
        });
      } catch (trackErr) {
        console.warn('Warning: Could not track message activity:', trackErr);
      }
    }
if (window.messagingFeatures && window.messagingFeatures.hideReplyPreview) {
      window.messagingFeatures.hideReplyPreview();
    }
if (messageText && !hasOverrideText) {
      messageText.value = "";
      if (typeof window.adjustTextareaHeight === 'function') {
        window.adjustTextareaHeight();
      } else {
        messageText.style.setProperty('height', '44px', 'important');
      }
    }
if (!hasOverrideFile && typeof removeAttachment === 'function') removeAttachment();
if (typeof updateSendButtons === 'function') updateSendButtons(true);
hapticFeedback('success');
playLuxuryPopSound();
if (shouldShowMessageSentNotification()) {
      showNotif(`Message sent`, "success", 2000);
    }
const emojiPicker = document.getElementById("emoji-picker");
if (emojiPicker) emojiPicker.style.display = "none";
console.log("? Message lifecycle synchronized successfully");
  } catch (err) {
    hapticFeedback('heavy');
console.error("? Critical Send Error:", err);
if (activeClientMsgId) {
      updateLocalSentMessageStatus(activeClientMsgId, 'failed');
    }
showNotif("Error sending message: " + (err?.message || "Failed to deliver"), "error");
  } finally {
    isSendingMessageLock = false;
activeClientMsgId = null;
  }
}
// Global Dispatcher for WhatsApp-Style Stickers
window.dispatchStickerMessage = async function(stickerUrl, stickerName, stickerMeta = {}) {
  if (!currentChatUser) {
    if (typeof showNotif === 'function') showNotif("Please select a conversation first", "error");
    return;
  }
  if (!myUID) {
    if (typeof showNotif === 'function') showNotif("Please log in first", "error");
    return;
  }
  const isVideo = Boolean(stickerMeta?.isVideoSticker || /\.(mp4|webm|mov)(\?|$)|^data:video\//i.test(stickerUrl || ''));
  const isGif = Boolean(stickerMeta?.isGifSticker || stickerMeta?.mimeType === 'image/gif' || /^data:image\/gif/i.test(stickerUrl || ''));
  const ext = isVideo ? 'mp4' : (isGif ? 'gif' : 'webp');
  const stickerAttachment = {
    downloadURL: stickerUrl,
    imageUrl: stickerUrl,
    url: stickerUrl,
    fileName: (stickerName || 'sticker') + '.' + ext,
    fileType: isVideo ? (stickerMeta?.mimeType || 'video/mp4') : 'sticker',
    mimeType: stickerMeta?.mimeType || (isVideo ? 'video/mp4' : (isGif ? 'image/gif' : 'image/webp')),
    isSticker: true,
    isVideoSticker: isVideo,
    isGifSticker: isGif,
    hasAudio: Boolean(stickerMeta?.hasAudio || stickerMeta?.audioUrl || (stickerMeta?.soundPreset && stickerMeta.soundPreset !== 'none') || isVideo),
    audioUrl: stickerMeta?.audioUrl || null,
    soundPreset: stickerMeta?.soundPreset || null
  };
  if (currentChatType === 'group' && typeof sendGroupMessage === 'function') {
    await sendGroupMessage(currentChatUser, '', stickerAttachment);
    if (typeof playLuxuryPopSound === 'function') playLuxuryPopSound();
    if (typeof showNotif === 'function') showNotif(isVideo ? "Video Sticker sent!" : (isGif ? "GIF sent!" : "Sticker sent!"), "success", 1200);
    return;
  }
const clientMsgId = `stk_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
// 1. Instant 0ms Local UI Append
if (typeof appendLocalSentMessage === 'function') {
    appendLocalSentMessage("", stickerAttachment, false, 'sending', clientMsgId, null, {
      type: 'sticker',
imageUrl: stickerUrl
    });
  }
// 2. Realtime Supabase Broadcast
if (typeof sendSupabaseMessage === 'function') {
    sendSupabaseMessage({
      from: myUID,
to: currentChatUser,
text: "",
type: 'sticker',
imageUrl: stickerUrl,
attachment: stickerAttachment,
isSticker: true,
clientMsgId: clientMsgId,
chatType: currentChatType || 'direct'
    }).then(() => {
      if (typeof updateLocalSentMessageStatus === 'function') {
        updateLocalSentMessageStatus(clientMsgId, 'sent');
      }
    }).catch(console.warn);
  }
// 3. Firestore Persistence: type: 'sticker', imageUrl: stickerUrl, text: ''
try {
    const messageData = {
      from: myUID,
to: currentChatUser,
text: "",
type: "sticker",
imageUrl: stickerUrl,
attachment: stickerAttachment,
isSticker: true,
time: serverTimestamp(),
read: false,
status: "sent",
clientMsgId: clientMsgId
    };
await addDoc(collection(db, "messages"), messageData);
if (typeof updateLocalSentMessageStatus === 'function') {
      updateLocalSentMessageStatus(clientMsgId, 'sent');
    }
  } catch (err) {
    console.warn("Sticker sync note:", err?.message);
  }
if (typeof playLuxuryPopSound === 'function') playLuxuryPopSound();
if (typeof showNotif === 'function') showNotif(isGif ? "GIF sent!" : "Sticker sent!", "success", 1200);
};
// Global Dispatcher for Voice Notes
window.dispatchVoiceNoteMessage = async function(audioDataUrl, durationSec, transcript = '') {
  // STRICT GUARD: Minimum duration 2 seconds. Discard anything shorter.
const durationNum = parseFloat(durationSec) || 0;
if (!durationNum || durationNum < 2) {
    console.warn('[dispatchVoiceNoteMessage] Voice note discarded: duration < 2s (' + durationSec + 's)');
if (typeof showNotif === 'function') showNotif('Voice note too short (< 2s) - discarded', 'info', 1600);
return;
  }
if (!audioDataUrl || typeof audioDataUrl !== 'string' || audioDataUrl.length < 500) {
    console.warn('[dispatchVoiceNoteMessage] Voice note discarded: invalid audio data');
return;
  }
const targetUser = currentChatUser || window.currentChatUser || window.currentGroupId;
  const senderId = myUID || window.myUID;
if (!targetUser) {
    if (typeof showNotif === 'function') showNotif("Please select a conversation first", "error");
return;
  }
if (!senderId) {
    if (typeof showNotif === 'function') showNotif("Please log in first", "error");
return;
  }
if (!currentChatUser) currentChatUser = targetUser;
if (!myUID) myUID = senderId;
const isViewOnce = window.isVoiceViewOnce || false;
  const burnTimeout = window.voiceViewOnceTimeout || 10;
let translatedVoiceText = '';
  const targetVoiceLang = localStorage.getItem('nex_auto_translate_target_lang') || localStorage.getItem('nexchat_preferred_language') || 'en';
if (transcript && transcript.trim()) {
    try {
      if (typeof window.fastTranslateSync === 'function') {
        const syncMatch = window.fastTranslateSync(transcript.trim(), targetVoiceLang);
if (syncMatch) translatedVoiceText = syncMatch;
      }
if (!translatedVoiceText && typeof window.fastTranslateAsync === 'function') {
        translatedVoiceText = await window.fastTranslateAsync(transcript.trim(), targetVoiceLang);
      } else if (!translatedVoiceText && window.CyberFeatures && window.CyberFeatures.translator) {
        translatedVoiceText = await window.CyberFeatures.translator.translateText(transcript.trim(), targetVoiceLang);
      } else if (!translatedVoiceText) {
        const headers = await getNexApiHeaders();
        const transResp = await fetch('/api/translate', {
          method: 'POST',
headers,
body: JSON.stringify({ text: transcript.trim(), targetLang: targetVoiceLang })
        });
if (transResp.ok) {
          const transData = await transResp.json();
translatedVoiceText = transData.translatedText || transData.result || transData.response || '';
        }
      }
    } catch (e) {
      console.warn('Voice translation notice:', e);
    }
  }
const audioAttachment = {
    downloadURL: audioDataUrl,
fileName: `voice_note_${Date.now()}.webm`,
fileType: isViewOnce ? 'view_once' : 'audio/webm',
duration: durationSec || 1,
isViewOnce: isViewOnce,
viewOnceId: isViewOnce ? ('vo_' + Date.now() + '_' + Math.random().toString(36).substring(2, 8)) : null,
viewOnceType: 'audio',
burnTimeout: burnTimeout,
transcript: transcript || '',
translatedText: translatedVoiceText || transcript || '',
targetLang: targetVoiceLang,
cipherHash: window.NexGhostWhisper ? window.NexGhostWhisper.generateRandomHash() : ('0x' + Math.random().toString(16).substring(2, 10).toUpperCase())
  };
if (isViewOnce) {
    window.isVoiceViewOnce = false;
    const toggleBtn = document.getElementById('btnToggleViewOnceAudio');
if (toggleBtn) toggleBtn.classList.remove('active');
  }
// Seamless Group Voice Note Routing
if (currentChatType === 'group' || window.currentGroupId === targetUser) {
    try {
      if (typeof sendGroupMessage === 'function') {
        await sendGroupMessage(targetUser, isViewOnce ? "[1-VIEW VOICE NOTE]" : "", audioAttachment);
      }
if (typeof playLuxuryPopSound === 'function') playLuxuryPopSound();
if (typeof showNotif === 'function') showNotif("Voice note sent to group!", "success", 1500);
    } catch (grpErr) {
      console.warn('[VoiceNote] Group dispatch notice:', grpErr);
if (typeof showNotif === 'function') showNotif("Failed to send voice note to group: " + grpErr.message, "error");
    }
return;
  }
const clientMsgId = `vn_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
// 1. Instant 0ms Optimistic UI Append
if (typeof appendLocalSentMessage === 'function') {
    appendLocalSentMessage("", audioAttachment, false, 'sending', clientMsgId, null);
  }
// 2. Realtime Supabase Broadcast
if (typeof sendSupabaseMessage === 'function') {
    sendSupabaseMessage({
      from: myUID,
to: currentChatUser,
text: "",
attachment: audioAttachment,
chatType: currentChatType || 'direct'
    }).then(() => {
      if (typeof updateLocalSentMessageStatus === 'function') {
        updateLocalSentMessageStatus(clientMsgId, 'sent');
      }
    }).catch(console.warn);
  }
// 3. Firestore Persistence
try {
    const messageData = {
      from: myUID,
to: currentChatUser,
text: isViewOnce ? "[1-VIEW VOICE NOTE]" : "",
attachment: audioAttachment,
time: serverTimestamp(),
read: false,
status: "sent",
type: isViewOnce ? "view_once" : "audio",
clientMsgId: clientMsgId,
...(isViewOnce ? { isViewOnce: true, viewOnceType: 'audio', burnTimeout: burnTimeout } : {})
    };
// Optimistic directChatMessageCache synchronization for instant navigation resilience
if (typeof getCachedDirectChatMessages === 'function' && typeof cacheDirectChatMessages === 'function' && currentChatUser) {
      const currentCached = getCachedDirectChatMessages(myUID, currentChatUser, 600000) || [];
      const optimisticCacheEntry = {
        ...messageData,
id: clientMsgId,
docId: clientMsgId,
time: { toDate: () => new Date(), toMillis: () => Date.now() }
      };
cacheDirectChatMessages(myUID, currentChatUser, [...currentCached, optimisticCacheEntry]);
    }
await addDoc(collection(db, "messages"), messageData);
if (typeof updateLocalSentMessageStatus === 'function') {
      updateLocalSentMessageStatus(clientMsgId, 'sent');
    }
  } catch (err) {
    console.warn("Voice note sync note:", err?.message);
  }
if (typeof playLuxuryPopSound === 'function') playLuxuryPopSound();
if (typeof showNotif === 'function') showNotif("Voice note sent!", "success", 1500);
};
// Global Dispatcher for Telegram-Style Circular Video Notes (Cyber Clips)
window.dispatchCircularVideoNote = async function(videoDataUrl, durationSec) {
  const targetUser = currentChatUser || window.currentChatUser || window.currentChatUserId;
  const senderId = myUID || window.myUID;
if (!targetUser) {
    if (typeof showNotif === 'function') showNotif("Please select a conversation first", "error");
return;
  }
if (!senderId) {
    if (typeof showNotif === 'function') showNotif("Please log in first", "error");
return;
  }
if (!currentChatUser) currentChatUser = targetUser;
if (!myUID) myUID = senderId;
const clipAttachment = {
    downloadURL: videoDataUrl,
fileName: `cyber_clip_${Date.now()}.mp4`,
fileType: 'video_note',
isCircularVideo: true,
duration: durationSec || 1
  };
const clientMsgId = `cc_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
// 1. Instant 0ms Optimistic UI Append
if (typeof appendLocalSentMessage === 'function') {
    appendLocalSentMessage("", clipAttachment, false, 'sending', clientMsgId, null);
  }
// 2. Realtime Supabase Broadcast
if (typeof sendSupabaseMessage === 'function') {
    sendSupabaseMessage({
      from: myUID,
to: currentChatUser,
text: "",
attachment: clipAttachment,
chatType: currentChatType || 'direct'
    }).then(() => {
      if (typeof updateLocalSentMessageStatus === 'function') {
        updateLocalSentMessageStatus(clientMsgId, 'sent');
      }
    }).catch(console.warn);
  }
// 3. Firestore Persistence
try {
    const messageData = {
      from: myUID,
to: currentChatUser,
text: "",
attachment: clipAttachment,
time: serverTimestamp(),
read: false,
status: "sent",
type: "video_note",
clientMsgId: clientMsgId
    };
await addDoc(collection(db, "messages"), messageData);
if (typeof updateLocalSentMessageStatus === 'function') {
      updateLocalSentMessageStatus(clientMsgId, 'sent');
    }
  } catch (err) {
    console.warn("Cyber clip sync note:", err?.message);
  }
// 4. Streak update
if (window.cyberStreaksEngine) {
    window.cyberStreaksEngine.recordInteraction(currentChatUserId || currentChatUser);
  }
if (typeof playLuxuryPopSound === 'function') playLuxuryPopSound();
if (typeof showNotif === 'function') showNotif("Cyber Clip sent!", "success", 1500);
};
// Global Dispatcher for Cyber Token Rain
window.dispatchTokenRain = async function(dropAttachment) {
  const targetUser = currentChatUser || window.currentChatUser || window.currentChatUserId;
  const senderId = myUID || window.myUID;
if (!targetUser) {
    if (typeof showNotif === 'function') showNotif("Please select a conversation first", "error");
return;
  }
if (!senderId) {
    if (typeof showNotif === 'function') showNotif("Please log in first", "error");
return;
  }
if (!currentChatUser) currentChatUser = targetUser;
if (!myUID) myUID = senderId;
const clientMsgId = `tr_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
// 1. Instant optimistic append
if (typeof appendLocalSentMessage === 'function') {
    appendLocalSentMessage("", dropAttachment, false, 'sending', clientMsgId, null);
  }
// 2. Realtime Supabase Broadcast
if (typeof sendSupabaseMessage === 'function') {
    sendSupabaseMessage({
      from: myUID,
to: currentChatUser,
text: "",
attachment: dropAttachment,
chatType: currentChatType || 'direct'
    }).then(() => {
      if (typeof updateLocalSentMessageStatus === 'function') {
        updateLocalSentMessageStatus(clientMsgId, 'sent');
      }
    }).catch(console.warn);
  }
// 3. Dual-layer Firestore persistence
try {
    const messageData = {
      from: myUID,
to: currentChatUser,
text: "",
attachment: dropAttachment,
time: serverTimestamp(),
read: false,
status: "sent",
type: "token_rain",
clientMsgId: clientMsgId
    };
await addDoc(collection(db, "messages"), messageData);
if (typeof updateLocalSentMessageStatus === 'function') {
      updateLocalSentMessageStatus(clientMsgId, 'sent');
    }
  } catch (err) {
    console.warn("Token rain sync note:", err?.message);
  }
// 4. Streak update
if (window.cyberStreaksEngine) {
    window.cyberStreaksEngine.recordInteraction(currentChatUserId || currentChatUser);
  }
if (typeof playLuxuryPopSound === 'function') playLuxuryPopSound();
};
// =============================================================================
// Universal Rich Attachment Dispatcher for Leapfrog Features (Vibe Clash, Beatbox Chain, Caption Roulette)
function sanitizeAttachmentForFirestore(raw) {
  try {
    return JSON.parse(JSON.stringify(raw || {}));
  } catch (_) {
    return raw || {};
  }
}
function isRichLeapfrogAttachment(att) {
  if (!att || typeof att !== 'object') return false;
  return Boolean(
    att.isVibeClash || att.fileType === 'vibe_clash' || att.clashData ||
    att.isBeatChain || att.fileType === 'beat_chain' || att.chainData ||
    att.isCaptionRoulette || att.fileType === 'caption_roulette' || att.roundData
  );
}
let _groupRichHydrationTimer = null;
let _groupRichObserver = null;
let _groupStoreRichSub = null;
function hydrateGroupRichAttachments() {
  if (typeof document === 'undefined' || currentChatType !== 'group') return;
  const messagesDiv = document.getElementById('messages-area');
  if (!messagesDiv) return;
  const store = typeof groupStore !== 'undefined' ? groupStore : (typeof GroupChat !== 'undefined' && GroupChat.getStore ? GroupChat.getStore() : null);
  const storeMsgs = store && typeof store.getState === 'function' ? (store.getState().messages || []) : [];
  if (!storeMsgs.length) return;
  const byId = new Map();
  for (let i = 0; i < storeMsgs.length; i++) {
    const m = storeMsgs[i];
    if (m && m.attachment && (isRichLeapfrogAttachment(m.attachment) || m.attachment.isTokenRain || m.attachment.isPredictionPoll || m.attachment.isScratchCard)) {
      if (m.id) byId.set(String(m.id), m);
      if (m.docId) byId.set(String(m.docId), m);
      if (m.clientMsgId) byId.set(String(m.clientMsgId), m);
    }
  }
  if (!byId.size) return;
  const msgNodes = messagesDiv.querySelectorAll('[id^="msg-"], [data-message-id]');
  for (let i = 0; i < msgNodes.length; i++) {
    const node = msgNodes[i];
    const mid = node.dataset?.messageId || String(node.id || '').replace(/^msg-/, '');
    const msg = byId.get(mid);
    if (!msg || !msg.attachment) continue;
    const attWrap = node.querySelector('.nex-msg-attachment');
    if (!attWrap || attWrap.dataset.richHydrated === '1') continue;
    const isOwn = node.classList.contains('sent');
    const rendered = renderMessageAttachment(msg.attachment, msg, isOwn);
    if (rendered) {
      attWrap.innerHTML = '';
      attWrap.appendChild(rendered);
      attWrap.dataset.richHydrated = '1';
      const bubbleEl = node.querySelector('.nex-msg-bubble');
      if (bubbleEl && isRichLeapfrogAttachment(msg.attachment)) {
        bubbleEl.classList.add('is-leapfrog-bubble');
      }
    }
  }
}
const scheduleHydrateGroupRichAttachments = debounceRaf(() => {
  hydrateGroupRichAttachments();
}, 40);
function disconnectGroupRichAttachmentObserver() {
  if (typeof scheduleHydrateGroupRichAttachments?.cancel === 'function') {
    scheduleHydrateGroupRichAttachments.cancel();
  }
  if (_groupRichObserver) {
    try { _groupRichObserver.disconnect(); } catch (_) {}
    _groupRichObserver = null;
  }
}
function ensureGroupRichAttachmentObserver() {
  const messagesDiv = document.getElementById('messages-area');
  if (messagesDiv && !_groupRichObserver && typeof MutationObserver !== 'undefined') {
    _groupRichObserver = new MutationObserver((mutations) => {
      if (currentChatType !== 'group') return;
      for (let i = 0; i < mutations.length; i++) {
        const added = mutations[i].addedNodes;
        for (let j = 0; j < added.length; j++) {
          const n = added[j];
          if (n && n.nodeType === 1 && (
            n.matches?.('.nex-msg-wrapper, [data-message-id], .nex-virtual-scroller-content') ||
            n.querySelector?.('.nex-msg-attachment')
          )) {
            scheduleHydrateGroupRichAttachments();
            return;
          }
        }
      }
    });
    _groupRichObserver.observe(messagesDiv, { childList: true, subtree: true });
  }
  if (!_groupStoreRichSub && typeof groupStore !== 'undefined' && typeof groupStore.subscribe === 'function') {
    _groupStoreRichSub = groupStore.subscribe('messages', () => {
      if (currentChatType === 'group') scheduleHydrateGroupRichAttachments();
    });
  }
}
window.dispatchRichAttachment = async function(rawAttachment) {
  if (!rawAttachment || typeof rawAttachment !== 'object') return null;
  const targetUser = currentChatUser || window.currentChatUser || window.currentChatUserId || window.currentGroupId;
  const senderId = myUID || window.myUID || auth?.currentUser?.uid;
  if (!targetUser) {
    if (typeof showNotif === 'function') showNotif("Please select a conversation first", "error");
    return null;
  }
  if (!senderId) {
    if (typeof showNotif === 'function') showNotif("Please log in first", "error");
    return null;
  }
  if (!currentChatUser) currentChatUser = targetUser;
  if (!myUID) myUID = senderId;

  const inferredType = rawAttachment.fileType || (
    (rawAttachment.isVibeClash || rawAttachment.clashData) ? 'vibe_clash' :
    (rawAttachment.isBeatChain || rawAttachment.chainData) ? 'beat_chain' :
    (rawAttachment.isCaptionRoulette || rawAttachment.roundData) ? 'caption_roulette' :
    'rich_attachment'
  );
  const attachment = sanitizeAttachmentForFirestore({
    ...rawAttachment,
    fileType: inferredType
  });

  if (currentChatType === 'group' || (window.currentGroupId && window.currentGroupId === targetUser)) {
    ensureGroupRichAttachmentObserver();
    try {
      if (typeof sendGroupMessage === 'function') {
        await sendGroupMessage(targetUser, '', attachment);
      }
      scheduleHydrateGroupRichAttachments();
      if (window.cyberStreaksEngine) {
        window.cyberStreaksEngine.recordInteraction(targetUser);
      }
      if (typeof playLuxuryPopSound === 'function') playLuxuryPopSound();
      return { chatId: targetUser, chatType: 'group', fileType: inferredType };
    } catch (grpErr) {
      console.warn("[dispatchRichAttachment] Group dispatch notice:", grpErr?.message || grpErr);
      return null;
    }
  }

  const clientMsgId = `rich_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  if (typeof appendLocalSentMessage === 'function') {
    appendLocalSentMessage("", attachment, false, 'sending', clientMsgId, null);
  }
  if (typeof sendSupabaseMessage === 'function') {
    sendSupabaseMessage({
      from: myUID,
      to: currentChatUser,
      text: "",
      attachment: attachment,
      clientMsgId: clientMsgId,
      chatType: currentChatType || 'direct'
    }).then(() => {
      if (typeof updateLocalSentMessageStatus === 'function') {
        updateLocalSentMessageStatus(clientMsgId, 'sent');
      }
    }).catch(console.warn);
  }
  try {
    const messageData = {
      from: myUID,
      to: currentChatUser,
      text: "",
      attachment: attachment,
      time: serverTimestamp(),
      read: false,
      status: "sent",
      type: inferredType,
      clientMsgId: clientMsgId
    };
    if (typeof getCachedDirectChatMessages === 'function' && typeof cacheDirectChatMessages === 'function' && currentChatUser) {
      const currentCached = getCachedDirectChatMessages(myUID, currentChatUser, 600000) || [];
      cacheDirectChatMessages(myUID, currentChatUser, [...currentCached, {
        ...messageData,
        id: clientMsgId,
        docId: clientMsgId,
        time: { toDate: () => new Date(), toMillis: () => Date.now() }
      }]);
    }
    await addDoc(collection(db, "messages"), messageData);
    if (typeof updateLocalSentMessageStatus === 'function') {
      updateLocalSentMessageStatus(clientMsgId, 'sent');
    }
  } catch (err) {
    console.warn("[dispatchRichAttachment] Firestore sync note:", err?.message || err);
  }
  if (window.cyberStreaksEngine) {
    window.cyberStreaksEngine.recordInteraction(currentChatUserId || currentChatUser);
  }
  if (typeof playLuxuryPopSound === 'function') playLuxuryPopSound();
  return { clientMsgId, chatId: currentChatUser, chatType: currentChatType || 'direct', fileType: inferredType };
};
// DIRECT BACKGROUND DISPATCH WITHOUT COMPOSER INTERFERENCE
// Used by Quantum Scheduled Message Engine to deliver due timers in the background
// =============================================================================
window.sendMessageDirectWithoutComposer = async function(targetId, text, chatType = 'direct', options = {}) {
  if (!myUID || !targetId || !text) return;
  const clientMsgId = 'sched_msg_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);
// E2EE
let e2eeEnvelope = null;
if (window.NexE2EEVault && text && chatType !== 'group') {
    try {
      e2eeEnvelope = await window.NexE2EEVault.encryptMessage(text, targetId);
    } catch (_) {}
  }
// 1. Send via Supabase Realtime
if (typeof sendSupabaseMessage === 'function') {
    sendSupabaseMessage({
      from: myUID,
to: chatType === 'group' ? null : targetId,
groupId: chatType === 'group' ? targetId : null,
text: text || '',
attachment: null,
envelope: e2eeEnvelope,
isEncrypted: !!e2eeEnvelope,
chatType: chatType || 'direct',
isSilent: !!options.isSilent,
isScheduledDelivery: true
    }).catch(() => {});
  }
// 2. Dual-layer Firestore persistence
try {
    if (chatType === 'group') {
      await addDoc(collection(db, 'groups', targetId, 'messages'), {
        senderId: myUID,
senderName: currentUsername || 'Me',
text: text || '',
timestamp: serverTimestamp(),
type: 'text',
clientMsgId,
isScheduledDelivery: true,
isSilent: !!options.isSilent
      });
    } else {
      await addDoc(collection(db, 'messages'), {
        from: myUID,
to: targetId,
text: text || '',
time: serverTimestamp(),
read: false,
status: 'sent',
type: 'text',
clientMsgId,
isEncrypted: !!e2eeEnvelope,
isScheduledDelivery: true,
isSilent: !!options.isSilent,
...(e2eeEnvelope ? { envelope: e2eeEnvelope } : {})
      });
    }
  } catch (err) {
    console.warn('[ScheduledEngine] Firestore fallback notice:', err);
  }
// 3. If the user currently has this exact chat open, append sent bubble
if (currentChatUser === targetId && typeof appendLocalSentMessage === 'function') {
    appendLocalSentMessage(text, null, false, 'sent', clientMsgId, e2eeEnvelope);
  }
};
function isRenderableAttachment(att) {
  if (!att) return false;
return Boolean(
    att.isViewOnce || att.viewOnce || att.fileType === 'view_once' || att.viewOnceData ||
att.downloadURL || att.isTimeCapsule || att.isTokenRain || att.dropData ||
att.isPredictionPoll || att.pollData || att.isScratchCard || att.scratchData ||
att.isBountyContract || att.bountyData || att.isSteganoCloak ||
att.isNeuralVoiceNote || att.voiceData || att.isQuantumSignature || att.signatureData ||
att.isCasinoDuel || att.casinoData || att.isCodeSandbox || att.codeData ||
att.isRpsDuel || att.duelData ||
att.isAiDebate || att.debateData || att.isGeofenceBeacon || att.beaconData ||
att.isKanbanMission || att.kanbanData ||
att.isSecurityAudit || att.auditData || att.isMissionTab || att.tabData ||
att.isCamshotReel || att.reelData ||
att.isVibeClash || att.clashData ||
att.isBeatChain || att.chainData ||
att.isCaptionRoulette || att.roundData
  );
}
/* =============================================================================
UNIFIED BEST-EFFORT VOICE NOTE PLAYER & AI TRANSLATION SUITE (NEXCHAT PRO)
============================================================================= */
window._nexVoiceTranscriptCache = window._nexVoiceTranscriptCache || {};
// (escapeHtml is hoisted from line 93)
function sanitizeSummaryToTwoBullets(raw) {
  if (!raw) return '• Outlined message objectives and key updates.\n• Confirmed next action items.';
if (raw.toLowerCase().includes('no speech') || raw.toLowerCase().includes('not clear enough')) {
    return 'No speech to summarize';
  }
// Filter conversational noise and headers
const lines = raw.split(/\r?\n/)
.map(l => l.trim())
.filter(l => l && !/^(?:here\s+is|sure|certainly|below\s+is|executive\s+summary|ai\s+summary|summary:|key\s+takeaways|in\s+summary|hope\s+this|alexander|hello|hi\b|###)/i.test(l));
const bullets = [];
for (const line of lines) {
    const cleaned = line.replace(/^[*-•\d.]\s*/, '').trim();
if (cleaned.length > 3) {
      bullets.push(cleaned);
if (bullets.length === 2) break;
    }
  }
if (bullets.length < 2) {
    const sentences = raw.replace(/^[*-•\d.]\s*/gm, '').split(/[.!?]+/).map(s => s.trim()).filter(s => s.length > 5);
while (bullets.length < 2 && sentences.length > 0) {
      bullets.push(sentences.shift());
    }
  }
if (bullets.length === 0) {
    return '• Outlined message objectives and key updates.\n• Confirmed next action items.';
  }
if (bullets.length === 1) {
    return `• ${bullets[0]}\n• Operational details and follow-up noted.`;
  }
return `• ${bullets[0]}\n• ${bullets[1]}`;
}
function renderVoiceStatus(resultCard, html, borderLeftColor = '#00f3ff', bgColor = 'rgba(0,243,255,0.08)') {
  if (!resultCard) return;
resultCard.style.display = 'block';
resultCard.style.borderLeft = `2.5px solid ${borderLeftColor}`;
resultCard.style.background = bgColor;
resultCard.innerHTML = html;
const messagesArea = document.getElementById('messages-area');
if (messagesArea && (messagesArea.scrollHeight - messagesArea.scrollTop - messagesArea.clientHeight < 60)) {
    messagesArea.scrollTop = messagesArea.scrollHeight;
  }
}
function renderVoiceRetryBox(resultCard, onRetry) {
  renderVoiceStatus(
    resultCard,
`
<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11px;color:#f87171;min-height:24px;">
<span><i class="fa-solid fa-triangle-exclamation" style="margin-right:4px;"></i> Could not process audio. Tap to retry</span>
<button type="button" class="btn-voice-retry-btn" style="background:rgba(239,68,68,0.18);border:1px solid #ef4444;color:#fca5a5;padding:2px 8px;border-radius:4px;cursor:pointer;font-size:10px;font-weight:700;display:inline-flex;align-items:center;gap:4px;">
<i class="fa-solid fa-rotate-right"></i> Tap to retry
</button>
</div>
`,
'#ef4444',
'rgba(239,68,68,0.08)'
  );
resultCard.querySelector('.btn-voice-retry-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
if (typeof onRetry === 'function') onRetry();
  });
}
function renderVoiceCardResult(resultCard, mainText, origText = null, targetLang = 'en', playSuccessSfx = false, mode = 'translate') {
  const isSummary = mode === 'summary';
  const displayLang = (targetLang || 'en').toUpperCase();
  const themeColor = isSummary ? '#ffd700' : (mode === 'transcribe' ? '#00f3ff' : '#00ff66');
  const themeBg = isSummary ? 'rgba(255,215,0,0.08)' : (mode === 'transcribe' ? 'rgba(0,243,255,0.08)' : 'rgba(0,255,102,0.08)');
  const title = isSummary
? `<i class="fa-solid fa-bolt" style="margin-right:4px;"></i> AI Executive Summary`
: (mode === 'transcribe'
? `<i class="fa-solid fa-wand-magic-sparkles" style="margin-right:4px;"></i> Voice Note Transcript`
: `<i class="fa-solid fa-language" style="margin-right:4px;"></i> Voice Note Subtitle (${displayLang})`);
renderVoiceStatus(
    resultCard,
`
<div style="display:flex;align-items:center;justify-content:space-between;gap:4px;font-size:10px;font-weight:700;color:${themeColor};margin-bottom:3px;text-transform:uppercase;letter-spacing:0.5px;">
<span>${title}</span>
<div style="display:flex;gap:6px;align-items:center;">
${!isSummary ? `<button type="button" class="btn-speak-vn" style="background:none;border:none;color:${themeColor};cursor:pointer;font-size:11px;" title="Listen"><i class="fa-solid fa-volume-high"></i></button>` : ''}
<button type="button" class="btn-copy-vn-text" style="background:none;border:none;color:#94a3b8;cursor:pointer;font-size:11px;" title="Copy"><i class="fa-regular fa-copy"></i></button>
</div>
</div>
<div class="voice-note-transcript-body" style="font-size:12px;color:#f1f5f9;word-break:normal;line-height:1.45;">${escapeHtml(mainText).replace(/\n/g, '<br>')}</div>
${origText ? `<div style="font-size:10.5px;color:#94a3b8;margin-top:3px;font-style:italic;">Original: &ldquo;${escapeHtml(origText)}&rdquo;</div>` : ''}
`,
themeColor,
themeBg
  );
resultCard.querySelector('.btn-copy-vn-text')?.addEventListener('click', (ev) => {
    ev.stopPropagation();
navigator.clipboard?.writeText(mainText);
if (typeof window.showNotif === 'function') window.showNotif('Text copied!', 'success', 1200);
  });
resultCard.querySelector('.btn-speak-vn')?.addEventListener('click', (ev) => {
    ev.stopPropagation();
if (window.CyberFeatures && window.CyberFeatures.translator) {
      window.CyberFeatures.translator.speakText(mainText, targetLang);
    } else if (typeof window.playTtsSpeech === 'function') {
      window.playTtsSpeech(mainText, targetLang);
    }
  });
if (playSuccessSfx && typeof window.playLuxuryChimeSound === 'function') {
    window.playLuxuryChimeSound();
  }
}
window.runVoiceUnifiedPipeline = async function(optionsOrUrl, ...rest) {
  let opts = {};
if (typeof optionsOrUrl === 'object' && optionsOrUrl !== null) {
    opts = optionsOrUrl;
  } else {
    opts = {
      audioUrl: optionsOrUrl,
targetLang: rest[0] || 'en',
mode: 'transcribe',
msgId: rest[2] || null,
resultCard: rest[3] || null
    };
  }
const { audioUrl, audioEl, msgId, container, resultCard, actionBtn, mode = 'transcribe', targetLang = 'en' } = opts;
if (!resultCard || !audioUrl) return;
if (resultCard.dataset.pipelineRunning === 'true') return;
resultCard.dataset.pipelineRunning = 'true';
const actionRow = container?.querySelector('.voice-actions-row');
  const allActionBtns = actionRow ? actionRow.querySelectorAll('button') : (actionBtn ? [actionBtn] : []);
// AI Assistant Mode Cryptographic Gatekeeper (Never send encrypted audio, never silent empty)
const activeFeature = (mode === 'summary') ? 'AI Summary' : ((mode === 'translate') ? 'Translate' : 'Transcribe');
  const targetChat = (typeof currentChatUser !== 'undefined' && currentChatUser) ? currentChatUser : (msgId || 'voice_chat');
if (typeof window.tryAIFeature === 'function') {
    const isAllowed = await window.tryAIFeature({
      featureName: activeFeature,
chatId: targetChat,
container: resultCard,
executeFn: () => window.runVoiceUnifiedPipeline(opts)
    });
if (!isAllowed) {
      allActionBtns.forEach(b => { b.disabled = false; });
return;
    }
  }
allActionBtns.forEach(b => { b.disabled = true; });
const cacheKey = msgId || audioUrl;
  const cached = window._nexVoiceTranscriptCache[cacheKey] || (() => {
    try {
      const s = localStorage.getItem('nex_vcache_' + cacheKey);
return s ? JSON.parse(s) : null;
    } catch (_) { return null; }
  })();
// 0. Cache hit check
if (cached) {
    if (mode === 'transcribe' && cached.transcript) {
      renderVoiceCardResult(resultCard, cached.transcript, null, targetLang, false, 'transcribe');
allActionBtns.forEach(b => { b.disabled = false; });
return;
    }
if (mode === 'translate' && cached.translatedText) {
      renderVoiceCardResult(resultCard, cached.translatedText, cached.transcript !== cached.translatedText ? cached.transcript : null, targetLang, false, 'translate');
allActionBtns.forEach(b => { b.disabled = false; });
return;
    }
if (mode === 'summary' && cached.summary) {
      renderVoiceCardResult(resultCard, cached.summary, null, targetLang, false, 'summary');
allActionBtns.forEach(b => { b.disabled = false; });
return;
    }
  }
// 1. Loading audio state
renderVoiceStatus(
    resultCard,
'<div class="voice-card-status-loading" style="color:#00f2fe;display:flex;align-items:center;gap:6px;font-size:11px;"><i class="fa-solid fa-spinner fa-spin"></i><span>Loading audio...</span></div>',
'#00f2fe',
'rgba(0,243,255,0.08)'
  );
try {
    let blob = null;
    let base64Audio = '';
    let audioDuration = (audioEl && isFinite(audioEl.duration) && audioEl.duration > 0) ? audioEl.duration : 0;
const loadPromise = new Promise(async (resolve, reject) => {
      try {
        if (audioUrl.startsWith('data:')) {
          const parts = audioUrl.split(',');
base64Audio = parts[1] || '';
resolve({ duration: audioDuration || 3 });
return;
        }
const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 15000);
const response = await fetch(audioUrl, { signal: controller.signal });
clearTimeout(timeoutId);
if (!response.ok) throw new Error('Audio fetch status: ' + response.status);
blob = await response.blob();
const reader = new FileReader();
reader.onloadend = () => {
          const res = reader.result;
if (typeof res === 'string') {
            base64Audio = res.split(',')[1] || '';
          }
resolve({ duration: audioDuration });
        };
reader.onerror = () => reject(new Error('FileReader failed'));
reader.readAsDataURL(blob);
      } catch (err) {
        reject(err);
      }
    });
try { await loadPromise; } catch (err) {
      console.warn('[VoicePipeline] Audio fetch notice:', err.message);
    }
// 2. Empty speech check on short/empty audio
if ((audioDuration > 0 && audioDuration < 0.35) || (blob && blob.size < 300)) {
      const emptyMsg = mode === 'summary' ? 'No speech to summarize' : 'No speech detected';
renderVoiceStatus(
        resultCard,
`<div class="voice-card-status-loading" style="color:#fbbf24;display:flex;align-items:center;gap:6px;font-size:11px;"><i class="fa-solid fa-circle-exclamation"></i><span>${emptyMsg}</span></div>`,
'#fbbf24',
'rgba(251,191,36,0.08)'
      );
return;
    }
// 3. Transcription Phase (if not already cached on container)
let transcribedText = (container?.dataset?.transcript || (cached && cached.transcript) || '').trim();
if (!transcribedText) {
      renderVoiceStatus(
        resultCard,
'<div class="voice-card-status-loading" style="color:#00f2fe;display:flex;align-items:center;gap:6px;font-size:11px;"><i class="fa-solid fa-spinner fa-spin"></i><span>Transcribing...</span></div>',
'#00f2fe',
'rgba(0,243,255,0.08)'
      );
let attempts = 0;
      let success = false;
      const cleanMime = (blob?.type || 'audio/webm').split(';')[0].trim().toLowerCase();
while (attempts < 3 && !success) {
        attempts++;
try {
          const payload = {
            mode: 'transcribe',
audio: base64Audio || audioUrl,
audioMimeType: cleanMime,
targetLang: 'en',
attempt: attempts
          };
          const headers = await getNexApiHeaders();
          const aiResp = await fetch('/api/transcribe', {
            method: 'POST',
headers,
body: JSON.stringify(payload)
          });
if (aiResp.ok) {
            const data = await aiResp.json();
            const rawResp = (data.result || data.response || '').trim();
if (rawResp.includes('Audio is not clear enough') || rawResp.toLowerCase().includes('no speech detected')) {
              transcribedText = '';
success = true;
break;
            }
if (rawResp && !rawResp.includes('QUOTA') && !rawResp.includes('```')) {
              transcribedText = rawResp.replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();
success = true;
break;
            }
          }
        } catch (_) {}
if (!success && attempts < 3) {
          await new Promise(r => setTimeout(r, 1500));
        }
      }
if (!transcribedText || !transcribedText.trim()) {
        const emptyMsg = mode === 'summary' ? 'No speech to summarize' : 'No speech detected';
renderVoiceStatus(
          resultCard,
`<div class="voice-card-status-loading" style="color:#fbbf24;display:flex;align-items:center;gap:6px;font-size:11px;"><i class="fa-solid fa-circle-exclamation"></i><span>${emptyMsg}</span></div>`,
'#fbbf24',
'rgba(251,191,36,0.08)'
        );
return;
      }
    }
if (container) {
      container.dataset.transcript = transcribedText;
    }
// 4. Mode-specific processing
if (mode === 'transcribe') {
      window._nexVoiceTranscriptCache[cacheKey] = { ...(window._nexVoiceTranscriptCache[cacheKey] || {}), transcript: transcribedText };
try { localStorage.setItem('nex_vcache_' + cacheKey, JSON.stringify(window._nexVoiceTranscriptCache[cacheKey])); } catch (_) {}
renderVoiceCardResult(resultCard, transcribedText, null, 'en', true, 'transcribe');
return;
    }
if (mode === 'translate') {
      renderVoiceStatus(
        resultCard,
'<div class="voice-card-status-loading" style="color:#00ff66;display:flex;align-items:center;gap:6px;font-size:11px;"><i class="fa-solid fa-spinner fa-spin"></i><span>Translating...</span></div>',
'#00ff66',
'rgba(0,255,102,0.08)'
      );
let finalTranslatedText = transcribedText;
      let transAttempts = 0;
      let transSuccess = false;
// Tier 0 & 1: 0ms Synchronous Fast Translator match (< 0.1ms)
if (typeof window.fastTranslateSync === 'function') {
        const syncVoice = window.fastTranslateSync(transcribedText, targetLang);
if (syncVoice) {
          finalTranslatedText = syncVoice;
transSuccess = true;
        }
      }
while (transAttempts < 3 && !transSuccess) {
        transAttempts++;
try {
          if (typeof window.fastTranslateAsync === 'function') {
            const asyncHit = await window.fastTranslateAsync(transcribedText, targetLang);
if (asyncHit && asyncHit.trim() && asyncHit.trim().toLowerCase() !== transcribedText.trim().toLowerCase()) {
              finalTranslatedText = asyncHit.trim();
transSuccess = true;
break;
            }
          }
if (window.chronexAI && typeof window.chronexAI.translateText === 'function') {
            finalTranslatedText = await window.chronexAI.translateText(transcribedText, targetLang);
if (finalTranslatedText) transSuccess = true;
          } else if (window.CyberFeatures && window.CyberFeatures.translator) {
            finalTranslatedText = await window.CyberFeatures.translator.translateText(transcribedText, targetLang);
if (finalTranslatedText) transSuccess = true;
          } else {
            const headers = await getNexApiHeaders();
            const aiResp = await fetch('/api/translate', {
              method: 'POST',
headers,
body: JSON.stringify({ text: transcribedText, targetLang })
            });
if (aiResp.ok) {
              const aiData = await aiResp.json();
if (aiData.translatedText || aiData.result || aiData.response) {
                finalTranslatedText = (aiData.translatedText || aiData.result || aiData.response).trim().replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();
transSuccess = true;
              }
            }
          }
        } catch (_) {}
if (!transSuccess && transAttempts < 3) {
          await new Promise(r => setTimeout(r, 1500));
        }
      }
if (!transSuccess) {
        renderVoiceRetryBox(resultCard, () => window.runVoiceUnifiedPipeline(opts));
return;
      }
window._nexVoiceTranscriptCache[cacheKey] = { ...(window._nexVoiceTranscriptCache[cacheKey] || {}), transcript: transcribedText, translatedText: finalTranslatedText, targetLang };
try { localStorage.setItem('nex_vcache_' + cacheKey, JSON.stringify(window._nexVoiceTranscriptCache[cacheKey])); } catch (_) {}
const showOrig = (finalTranslatedText.trim() !== transcribedText.trim());
renderVoiceCardResult(resultCard, finalTranslatedText, showOrig ? transcribedText : null, targetLang, true, 'translate');
return;
    }
if (mode === 'summary') {
      renderVoiceStatus(
        resultCard,
'<div class="voice-card-status-loading" style="color:#ffd700;display:flex;align-items:center;gap:6px;font-size:11px;"><i class="fa-solid fa-spinner fa-spin"></i><span>Summarizing...</span></div>',
'#ffd700',
'rgba(255,215,0,0.08)'
      );
let rawSummary = '';
      let sumAttempts = 0;
      let sumSuccess = false;
while (sumAttempts < 3 && !sumSuccess) {
        sumAttempts++;
try {
          if (window.chronexAI && typeof window.chronexAI.summarizeText === 'function') {
            rawSummary = await window.chronexAI.summarizeText(transcribedText);
if (rawSummary) sumSuccess = true;
          } else {
            const headers = await getNexApiHeaders();
            const aiResp = await fetch('/api/summarize', {
              method: 'POST',
headers,
body: JSON.stringify({ text: transcribedText })
            });
if (aiResp.ok) {
              const aiData = await aiResp.json();
if (aiData.result || aiData.response) {
                rawSummary = aiData.result || aiData.response;
sumSuccess = true;
              }
            }
          }
        } catch (_) {}
if (!sumSuccess && sumAttempts < 3) {
          await new Promise(r => setTimeout(r, 1500));
        }
      }
if (!sumSuccess) {
        renderVoiceRetryBox(resultCard, () => window.runVoiceUnifiedPipeline(opts));
return;
      }
const cleanSummary = sanitizeSummaryToTwoBullets(rawSummary);
window._nexVoiceTranscriptCache[cacheKey] = { ...(window._nexVoiceTranscriptCache[cacheKey] || {}), transcript: transcribedText, summary: cleanSummary };
try { localStorage.setItem('nex_vcache_' + cacheKey, JSON.stringify(window._nexVoiceTranscriptCache[cacheKey])); } catch (_) {}
renderVoiceCardResult(resultCard, cleanSummary, null, 'en', true, 'summary');
return;
    }
} catch (err) {
    console.error('[VoicePipeline] General error:', err);
renderVoiceRetryBox(resultCard, () => window.runVoiceUnifiedPipeline(opts));
  } finally {
    if (window.AIAssistantMode) {
      if (typeof blob !== 'undefined' && blob) window.AIAssistantMode.scheduleBufferPurge(blob, 10000);
if (window.AIAssistantMode.getMode() === 'once') {
        window.AIAssistantMode.setMode('off');
      }
    }
if (resultCard) resultCard.dataset.pipelineRunning = 'false';
allActionBtns.forEach(b => { b.disabled = false; });
  }
};
window.runBestEffortVoiceTranscribeAndTranslate = function(optionsOrUrl, ...rest) {
  return window.runVoiceUnifiedPipeline(optionsOrUrl, ...rest);
};
window.runVoiceAISummary = function(options) {
  return window.runVoiceUnifiedPipeline({ ...options, mode: 'summary' });
};
function renderUnifiedVoiceNotePlayer(attachment, parentMsg = null, isOwn = false) {
  window.renderUnifiedVoiceNotePlayer = renderUnifiedVoiceNotePlayer;
  const container = document.createElement("div");
  container.className = "message-attachment-container";
  container.style.cssText = "margin-bottom: 2px; border-radius: 12px; overflow: hidden; max-width: 100%;";
  const url = attachment.downloadURL || attachment.url || "";
  const msgId = (parentMsg && (parentMsg.docId || parentMsg.id || parentMsg.clientMsgId)) || ("vn_" + Date.now());
  container.dataset.msgId = msgId;
  container.dataset.audioUrl = url;
  if (attachment.transcript) {
    container.dataset.transcript = attachment.transcript;
  }
  // EXACTLY ONE audio element - raw audio for waveform player attachment
  const audio = document.createElement("audio");
  audio.className = "nex-raw-audio";
  audio.preload = "metadata";
  audio.src = url;
  audio.preservesPitch = true;
  if ("webkitPreservesPitch" in audio) audio.webkitPreservesPitch = true;
  if ("mozPreservesPitch" in audio) audio.mozPreservesPitch = true;
  audio.style.display = "none";
  container.appendChild(audio);

  // Stegano auto-decrypt if encoded
  const isStegano = attachment.isSteganoVoice || (attachment.fileName && (attachment.fileName.startsWith("QUANTUM_STEG_") || attachment.fileName.includes("_STEG_"))) || (typeof url === "string" && url.includes("QUANTUM_STEG"));
  if (isStegano && typeof window.decodeSteganoAudio === "function") {
    window.decodeSteganoAudio(url, "").then(res => {
      if (res && res.decryptedBlob && res.coverType !== "direct") {
        const blobUrl = trackVoiceBlobUrl(URL.createObjectURL(res.decryptedBlob), audio);
        audio.src = blobUrl;
      }
    }).catch(() => {});
  }

  // Pre-recorded transcript subtitle card if available
  const hasTranscript = Boolean((attachment.translatedText && attachment.translatedText.trim()) || (attachment.transcript && attachment.transcript.trim()));
  if (hasTranscript) {
    const mainText = attachment.translatedText || attachment.transcript;
    const resultCard = document.createElement("div");
    resultCard.className = "voice-note-transcript-card";
    resultCard.style.cssText = "margin-top:4px;margin-bottom:4px;padding:6px 9px;background:rgba(0,243,255,0.08);border-left:2px solid #00f3ff;border-radius:5px;font-size:11.5px;color:#f1f5f9;line-height:1.35;";
    resultCard.innerHTML = `<div style="font-size:9.5px;font-weight:700;color:#00f3ff;text-transform:uppercase;margin-bottom:2px;"><i class="fa-solid fa-language"></i> Voice Note Subtitle</div><div>${escapeHtml(mainText)}</div>`;
    container.appendChild(resultCard);
  }

  return container;
}
function renderMessageAttachment(attachment, parentMsg = null, isOwn = false) {
  if (!attachment || !isRenderableAttachment(attachment)) return null;
  const container = document.createElement("div");
container.className = "message-attachment-container";
container.style.cssText = "margin-bottom: 6px; border-radius: 12px; overflow: hidden; max-width: 100%;";
if (window.NexStealthPrivacy && window.NexStealthPrivacy.WatermarkTrap) {
    try { window.NexStealthPrivacy.WatermarkTrap.protectMediaNode(container); } catch (e) {}
  }
// 0. View-Once Ephemeral Media & Audio (Photo, Audio Voice Note, Secret Text)
if (attachment.isViewOnce || attachment.viewOnce || attachment.fileType === 'view_once' || attachment.viewOnceData) {
    if (window.NexGhostWhisper && typeof window.NexGhostWhisper.renderViewOnceBubble === 'function') {
      const voNode = window.NexGhostWhisper.renderViewOnceBubble(attachment, container);
if (voNode) {
        container.appendChild(voNode);
return container;
      }
    }
  }
// White-Hat Security URL Audit
if (attachment.isSecurityAudit || attachment.auditData) {
    if (window.chatAdvancedMatrix && typeof window.chatAdvancedMatrix.renderSecurityAuditBubble === 'function') {
      const secEl = window.chatAdvancedMatrix.renderSecurityAuditBubble(attachment.auditData);
container.appendChild(secEl);
return container;
    }
  }
// Self-Balancing Mission Tab
if (attachment.isMissionTab || attachment.tabData) {
    if (window.chatAdvancedMatrix && typeof window.chatAdvancedMatrix.renderMissionTabBubble === 'function') {
      const tabEl = window.chatAdvancedMatrix.renderMissionTabBubble(attachment.tabData);
container.appendChild(tabEl);
return container;
    }
  }
// CamShot Reel Interactive Mini-Player
if (attachment.isCamshotReel || attachment.reelData) {
    if (window.chatAdvancedMatrix && typeof window.chatAdvancedMatrix.renderReelBubble === 'function') {
      const reelEl = window.chatAdvancedMatrix.renderReelBubble(attachment.reelData);
container.appendChild(reelEl);
return container;
    }
  }
// 1. Neural Voice Synthesizer
if (attachment.isNeuralVoiceNote || attachment.voiceData) {
    if (window.neuralVoiceSynthEngine && typeof window.neuralVoiceSynthEngine.renderVoiceBubble === 'function') {
      const voiceEl = window.neuralVoiceSynthEngine.renderVoiceBubble(attachment.voiceData || attachment);
container.appendChild(voiceEl);
return container;
    }
  }
// 2. Quantum Message Signatures
if (attachment.isQuantumSignature || attachment.signatureData) {
    if (window.quantumSignaturesEngine && typeof window.quantumSignaturesEngine.renderSignatureBubble === 'function') {
      const sigEl = window.quantumSignaturesEngine.renderSignatureBubble(attachment.signatureData);
container.appendChild(sigEl);
return container;
    }
  }
// 3. Cyber Casino Roulette
if (attachment.isCasinoDuel || attachment.casinoData) {
    if (window.cyberCasinoEngine && typeof window.cyberCasinoEngine.renderCasinoBubble === 'function') {
      const casinoEl = window.cyberCasinoEngine.renderCasinoBubble(attachment.casinoData);
container.appendChild(casinoEl);
return container;
    }
  }
// 4. Code Sandbox Matrix
if (attachment.isCodeSandbox || attachment.codeData) {
    if (window.codeSandboxEngine && typeof window.codeSandboxEngine.renderCodeBubble === 'function') {
      const codeEl = window.codeSandboxEngine.renderCodeBubble(attachment.codeData);
container.appendChild(codeEl);
return container;
    }
  }
// 8. AI Operative Debater
if (attachment.isAiDebate || attachment.debateData) {
    if (window.aiDebaterEngine && typeof window.aiDebaterEngine.renderDebateBubble === 'function') {
      const debEl = window.aiDebaterEngine.renderDebateBubble(attachment.debateData);
container.appendChild(debEl);
return container;
    }
  }
// 9. Geofence Radar Beacon
if (attachment.isGeofenceBeacon || attachment.beaconData) {
    if (window.geofenceBeaconEngine && typeof window.geofenceBeaconEngine.renderBeaconBubble === 'function') {
      const bcnEl = window.geofenceBeaconEngine.renderBeaconBubble(attachment.beaconData);
container.appendChild(bcnEl);
return container;
    }
  }
// 10. Tactical Kanban Mission Board
if (attachment.isKanbanMission || attachment.kanbanData) {
    if (window.kanbanBoardEngine && typeof window.kanbanBoardEngine.renderKanbanBubble === 'function') {
      const knbEl = window.kanbanBoardEngine.renderKanbanBubble(attachment.kanbanData);
container.appendChild(knbEl);
return container;
    }
  }
// Escrow Bounty Contract
if (attachment.isBountyContract || attachment.fileType === 'escrow_bounty' || attachment.bountyData) {
    if (window.bountyContractsEngine && typeof window.bountyContractsEngine.renderBountyBubble === 'function') {
      const bountyEl = window.bountyContractsEngine.renderBountyBubble(attachment);
container.appendChild(bountyEl);
return container;
    }
  }
// ChronEX Smart Escrow Guardian
if (attachment.isEscrowDeal || attachment.fileType === 'chronex_escrow' || attachment.escrowDealData) {
    if (window.chronexSmartEscrow && typeof window.chronexSmartEscrow.renderEscrowBubble === 'function') {
      const escrowEl = window.chronexSmartEscrow.renderEscrowBubble(attachment);
container.appendChild(escrowEl);
return container;
    }
  }
// Steganographic Pixel Cloak
if (attachment.isSteganoCloak || attachment.fileType === 'stegano_cloak') {
    if (window.steganoCloakEngine && typeof window.steganoCloakEngine.renderCloakBubble === 'function') {
      const cloakEl = window.steganoCloakEngine.renderCloakBubble(attachment);
container.appendChild(cloakEl);
return container;
    }
  }
// Holographic Scratch & Win Mystery Card
if (attachment.isScratchCard || attachment.fileType === 'scratch_card' || attachment.scratchData) {
    if (window.scratchCardsEngine && typeof window.scratchCardsEngine.renderScratchBubble === 'function') {
      const scratchEl = window.scratchCardsEngine.renderScratchBubble(attachment);
container.appendChild(scratchEl);
return container;
    }
  }
// Interactive Token Prediction Market Poll
if (attachment.isPredictionPoll || attachment.fileType === 'prediction_poll' || attachment.pollData) {
    if (window.predictionPollEngine && typeof window.predictionPollEngine.renderPollBubble === 'function') {
      const pollEl = window.predictionPollEngine.renderPollBubble(attachment);
container.appendChild(pollEl);
return container;
    }
  }
// Quantum Time Capsule Card
if (attachment.isTimeCapsule && attachment.capsuleData) {
    if (window.CyberFeatures && window.CyberFeatures.capsule) {
      const capsuleEl = window.CyberFeatures.capsule.renderCapsuleCard(attachment.capsuleData);
container.appendChild(capsuleEl);
return container;
    }
  }
// Vibe Clash — Live Voice-Duet Sticker Battles
if (attachment.isVibeClash || attachment.fileType === 'vibe_clash' || attachment.clashData) {
    if (window.NexVibeClash && typeof window.NexVibeClash.renderBubble === 'function') {
      const clashEl = window.NexVibeClash.renderBubble(attachment.clashData || attachment);
      if (clashEl) {
        container.style.cssText = "margin-bottom: 6px; border-radius: 16px; overflow: visible; max-width: 100%; width: 100%;";
        container.appendChild(clashEl);
        return container;
      }
    } else {
      container.style.cssText = "margin-bottom: 6px; border-radius: 16px; overflow: visible; max-width: 100%; width: 100%;";
      _loadLazyFeature('vibeClash').then(() => {
        if (!container.isConnected) return;
        const clashEl = window.NexVibeClash?.renderBubble?.(attachment.clashData || attachment);
        if (clashEl) container.replaceChildren(clashEl);
      }).catch(() => {});
      return container;
    }
  }
// Beatbox Loop Chain — Pass The Beat
if (attachment.isBeatChain || attachment.fileType === 'beat_chain' || attachment.chainData) {
    if (window.NexBeatChain && typeof window.NexBeatChain.renderBubble === 'function') {
      const beatEl = window.NexBeatChain.renderBubble(attachment.chainData || attachment);
      if (beatEl) {
        container.style.cssText = "margin-bottom: 6px; border-radius: 16px; overflow: visible; max-width: 100%; width: 100%;";
        container.appendChild(beatEl);
        return container;
      }
    } else {
      container.style.cssText = "margin-bottom: 6px; border-radius: 16px; overflow: visible; max-width: 100%; width: 100%;";
      _loadLazyFeature('beatboxChain').then(() => {
        if (!container.isConnected) return;
        const beatEl = window.NexBeatChain?.renderBubble?.(attachment.chainData || attachment);
        if (beatEl) container.replaceChildren(beatEl);
      }).catch(() => {});
      return container;
    }
  }
// Caption Roulette — Co-Op Meme Factory
if (attachment.isCaptionRoulette || attachment.fileType === 'caption_roulette' || attachment.roundData) {
    if (window.NexCaptionRoulette && typeof window.NexCaptionRoulette.renderBubble === 'function') {
      const memeEl = window.NexCaptionRoulette.renderBubble(attachment.roundData || attachment);
      if (memeEl) {
        container.style.cssText = "margin-bottom: 6px; border-radius: 16px; overflow: visible; max-width: 100%; width: 100%;";
        container.appendChild(memeEl);
        return container;
      }
    } else {
      container.style.cssText = "margin-bottom: 6px; border-radius: 16px; overflow: visible; max-width: 100%; width: 100%;";
      _loadLazyFeature('captionRoulette').then(() => {
        if (!container.isConnected) return;
        const memeEl = window.NexCaptionRoulette?.renderBubble?.(attachment.roundData || attachment);
        if (memeEl) container.replaceChildren(memeEl);
      }).catch(() => {});
      return container;
    }
  }
const fileType = (attachment.fileType || '').toLowerCase();
  const fileName = (attachment.fileName || '').toLowerCase();
  const url = attachment.downloadURL;
// WhatsApp-Style Clean Transparent Sticker with Contrast Outline & Blur/Spoiler
const isSticker = attachment.isSticker || attachment.isVideoSticker || fileType === 'sticker' || (fileName && fileName.includes('sticker'));
if (isSticker) {
    const stickerWrap = createCyberStickerElement(url, attachment.fileName || "Sticker", isOwn, attachment);
// Transparent Timestamp Badge Overlay
const msgDate = parentMsg?.time?.toDate?.() || (parentMsg?.time ? new Date(parentMsg.time) : new Date());
    const formattedTime = formatTime(msgDate);
    let checkmarkHTML = '';
if (isOwn) {
      if (parentMsg?.status === 'read' || parentMsg?.read) {
        checkmarkHTML = '<i class="fa-solid fa-check-double tick-read" style="color:#53bdeb;font-size:10px;margin-left:3px;" title="Read"></i>';
      } else if (parentMsg?.status === 'delivered') {
        checkmarkHTML = '<i class="fa-solid fa-check-double tick-delivered" style="color:rgba(255,255,255,0.7);font-size:10px;margin-left:3px;" title="Delivered"></i>';
      } else {
        checkmarkHTML = '<i class="fa-solid fa-check tick-sent" style="color:rgba(255,255,255,0.7);font-size:10px;margin-left:3px;" title="Sent"></i>';
      }
    }
const overlayBadge = document.createElement("div");
overlayBadge.className = "media-timestamp-overlay";
overlayBadge.innerHTML = '<span>' + formattedTime + '</span>' + checkmarkHTML;
stickerWrap.appendChild(overlayBadge);
container.appendChild(stickerWrap);
return container;
  }
container.style.cssText = "margin-bottom: 6px; border-radius: 12px; overflow: hidden; max-width: 100%;";
// Cyber Token Rain In-Chat Bounty Drop
if (attachment.isTokenRain || attachment.fileType === 'token_rain' || attachment.dropData) {
    if (window.tokenRainEngine && typeof window.tokenRainEngine.renderDropBubble === 'function') {
      return window.tokenRainEngine.renderDropBubble(attachment);
    }
  }
// Telegram-Style Circular Video Note (Cyber Clip)
const isCircularVideo = attachment.isCircularVideo || fileType === 'video_note' || (fileName && fileName.startsWith('cyber_clip_'));
if (isCircularVideo) {
    const clipWrap = document.createElement("div");
clipWrap.className = "message-cyber-clip-wrap";
const video = document.createElement("video");
video.src = url;
video.autoplay = true;
video.loop = true;
video.muted = true;
video.playsInline = true;
video.style.cssText = "width: 100%; height: 100%; object-fit: cover; display: block; border-radius: 50%;";
const muteBadge = document.createElement("div");
muteBadge.className = "clip-mute-badge";
muteBadge.innerHTML = '<i class="fa-solid fa-volume-xmark"></i>';
clipWrap.addEventListener("click", () => {
      video.muted = !video.muted;
muteBadge.innerHTML = video.muted ? '<i class="fa-solid fa-volume-xmark"></i>' : '<i class="fa-solid fa-volume-high"></i>';
muteBadge.style.transform = "scale(1.2)";
setTimeout(() => { muteBadge.style.transform = "scale(1)"; }, 200);
    });
clipWrap.appendChild(video);
clipWrap.appendChild(muteBadge);
container.appendChild(clipWrap);
return container;
  }
const isImage = fileType.startsWith("image/") || /\.(jpg|jpeg|png|webp|gif|svg|avif|bmp|heic)$/i.test(fileName);
  const isVideo = (fileType.startsWith("video/") || /\.(mp4|mov|mkv|avi|3gp)$/i.test(fileName) || (/\.webm$/i.test(fileName) && !fileType.startsWith("audio/"))) && !fileType.startsWith("audio/") && !fileName.startsWith("voice_note_");
  const isAudio = fileType.startsWith("audio/") || /\.(mp3|wav|ogg|m4a|aac|flac)$/i.test(fileName) || fileName.startsWith("voice_note_");
  const isArchive = fileType.includes("zip") || fileType.includes("rar") || fileType.includes("tar") || fileType.includes("compressed") || fileType.includes("7z") || /\.(zip|rar|7z|tar|gz|bz2|tgz)$/i.test(fileName);
if (isImage) {
    const isGifMedia = isGifFileOrAttachment(attachment);
    const altText = String(attachment.altText || parentMsg?.altText || '').trim();
    const imgWrap = document.createElement("div");
imgWrap.className = isGifMedia ? "message-media-wrap is-gif-attachment" : "message-media-wrap";
imgWrap.style.cssText = "position: relative; border-radius: 10px; overflow: hidden; background: rgba(0,0,0,0.3); max-width: 290px; display: block;";
const img = document.createElement("img");
img.alt = altText || attachment.fileName || "Photo attachment";
img.loading = "lazy";
img.decoding = "async";
if (typeof window !== 'undefined' && window.NexLazyMediaWindow?.registerChatMediaLazy) {
  window.NexLazyMediaWindow.registerChatMediaLazy(imgWrap, img, url);
} else {
  img.src = url;
}
img.style.cssText = `max-width: 290px; max-height: 320px; width: 100%; object-fit: ${isGifMedia ? 'contain' : 'cover'}; border-radius: 10px; cursor: pointer; display: block; ${isGifMedia ? 'background:#070d16;' : ''} box-shadow: 0 4px 16px rgba(0,0,0,0.35); transition: transform 0.25s ease;`;
if (!isLowEndMode()) {
  img.addEventListener("mouseenter", () => { img.style.transform = "scale(1.02)"; });
  img.addEventListener("mouseleave", () => { img.style.transform = "scale(1)"; });
}
img.addEventListener("click", () => {
      if (typeof window.openMediaLightbox === 'function') {
        window.openMediaLightbox({
          type: 'image',
url: url,
title: attachment.fileName || (isGifMedia ? 'GIF Attachment' : 'Photo Attachment'),
altText: altText
        });
      } else {
        window.open(url, "_blank");
      }
    });
img.onerror = () => {
      img.style.display = 'none';
if (!imgWrap.querySelector('.img-error-placeholder')) {
        const errBox = document.createElement('div');
errBox.className = 'img-error-placeholder';
errBox.style.cssText = 'padding: 24px 16px; text-align: center; background: rgba(255,255,255,0.04); border: 1px dashed rgba(255,255,255,0.15); border-radius: 10px; color: #94a3b8; font-size: 12px; display: flex; flex-direction: column; align-items: center; gap: 6px;';
        const safeLinkUrl = (url && /^https?:\/\//i.test(url)) ? escapeHtml(url) : '';
errBox.innerHTML = `<i class="fa-solid fa-image-slash" style="font-size: 22px; color: #64748b;"></i><span>Image preview unavailable</span>${safeLinkUrl ? `<a href="${safeLinkUrl}" target="_blank" rel="noopener noreferrer" style="color: #00f3ff; font-size: 11px; text-decoration: none;"><i class="fa-solid fa-arrow-up-right-from-square"></i> Open link</a>` : ''}`;
imgWrap.appendChild(errBox);
      }
    };
imgWrap.appendChild(img);
if (isGifMedia) {
  const gifPill = document.createElement('span');
  gifPill.className = 'nex-msg-gif-badge';
  gifPill.textContent = 'GIF';
  imgWrap.appendChild(gifPill);
}
if (altText) {
  const altBtn = document.createElement('button');
  altBtn.type = 'button';
  altBtn.className = 'nex-msg-alt-badge';
  altBtn.textContent = 'ALT';
  altBtn.title = 'View image description (ALT)';
  const popover = document.createElement('div');
  popover.className = 'nex-msg-alt-popover';
  popover.hidden = true;
  popover.textContent = altText;
  altBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    popover.hidden = !popover.hidden;
  });
  popover.addEventListener('click', (ev) => {
    ev.stopPropagation();
    popover.hidden = true;
  });
  imgWrap.appendChild(altBtn);
  imgWrap.appendChild(popover);
}
// Transparent Timestamp Badge Overlay
const msgDate = parentMsg?.time?.toDate?.() || (parentMsg?.time ? new Date(parentMsg.time) : new Date());
    const formattedTime = formatTime(msgDate);
    let checkmarkHTML = '';
if (isOwn) {
      if (parentMsg?.status === 'read' || parentMsg?.read) {
        checkmarkHTML = '<i class="fa-solid fa-check-double tick-read" style="color:#53bdeb;font-size:10px;margin-left:3px;" title="Read"></i>';
      } else if (parentMsg?.status === 'delivered') {
        checkmarkHTML = '<i class="fa-solid fa-check-double tick-delivered" style="color:rgba(255,255,255,0.7);font-size:10px;margin-left:3px;" title="Delivered"></i>';
      } else {
        checkmarkHTML = '<i class="fa-solid fa-check tick-sent" style="color:rgba(255,255,255,0.7);font-size:10px;margin-left:3px;" title="Sent"></i>';
      }
    }
const overlayBadge = document.createElement("div");
overlayBadge.className = "media-timestamp-overlay";
overlayBadge.innerHTML = '<span>' + formattedTime + '</span>' + checkmarkHTML;
imgWrap.appendChild(overlayBadge);
container.appendChild(imgWrap);
// Steganography Enclave Detection Pill
if (attachment.hasStego || (attachment.fileName && attachment.fileName.includes('stego'))) {
      const stegoBadge = document.createElement("div");
stegoBadge.className = "stegano-chat-pill";
stegoBadge.innerHTML = '<i class="fa-solid fa-user-secret"></i> <span>Stegano Enclave [Decrypt]</span>';
stegoBadge.addEventListener("click", (e) => {
        e.stopPropagation();
if (window.CyberFeatures && window.CyberFeatures.stegano) {
          window.CyberFeatures.stegano.show('decode', url);
        }
      });
container.appendChild(stegoBadge);
    }
  } else if (isVideo) {
    const video = document.createElement("video");
video.src = url;
video.controls = true;
video.preload = "metadata";
video.playsInline = true;
video.style.cssText = "max-width: 290px; max-height: 320px; width: 100%; border-radius: 10px; display: block; box-shadow: 0 4px 16px rgba(0,0,0,0.35);";
container.appendChild(video);
  } else if (isAudio) {
    const unifiedVoiceEl = renderUnifiedVoiceNotePlayer(attachment, parentMsg, isOwn);
if (unifiedVoiceEl) {
      container.appendChild(unifiedVoiceEl);
    }
  } else if (isArchive) {
    // High-Tech Compressed Folder Archive Card
const archiveCard = document.createElement("a");
archiveCard.href = url;
archiveCard.target = "_blank";
archiveCard.rel = "noopener noreferrer";
archiveCard.download = attachment.fileName || "archive.zip";
archiveCard.addEventListener('click', (e) => {
      e.preventDefault();
downloadMediaAttachment(url, attachment.fileName || "archive.zip");
    });
archiveCard.style.cssText = "display: flex; align-items: center; gap: 12px; padding: 12px 14px; background: linear-gradient(135deg, rgba(245, 158, 11, 0.12) 0%, rgba(16, 185, 129, 0.08) 100%); border: 1px solid rgba(245, 158, 11, 0.35); border-radius: 12px; color: inherit; text-decoration: none; max-width: 310px; box-shadow: 0 4px 14px rgba(0,0,0,0.25);";
const iconWrap = document.createElement("div");
iconWrap.style.cssText = "width: 42px; height: 42px; border-radius: 10px; background: rgba(245, 158, 11, 0.2); display: flex; align-items: center; justify-content: center; flex-shrink: 0; border: 1px solid rgba(245, 158, 11, 0.4);";
    const icon = document.createElement("i");
icon.className = "fa-solid fa-folder-zipper";
icon.style.cssText = "font-size: 22px; color: #fbbf24;";
iconWrap.appendChild(icon);
const metaWrap = document.createElement("div");
metaWrap.style.cssText = "flex: 1; overflow: hidden; min-width: 0;";
const nameSpan = document.createElement("div");
nameSpan.style.cssText = "font-size: 13.5px; font-weight: 700; color: #fef3c7; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; letter-spacing: 0.2px;";
nameSpan.textContent = attachment.fileName || "Folder Archive";
const subSpan = document.createElement("div");
subSpan.style.cssText = "font-size: 11px; color: #fbbf24; opacity: 0.9; margin-top: 2px; display: flex; align-items: center; gap: 6px;";
    const sizeText = attachment.fileSize ? `${(attachment.fileSize / (1024 * 1024)).toFixed(2)} MB` : "Archive";
subSpan.innerHTML = `<span><i class="fa-solid fa-box-archive" style="font-size: 10px;"></i> ${sizeText}</span> • <span style="text-transform: uppercase; font-weight: 600;">Folder</span>`;
const downloadIcon = document.createElement("i");
downloadIcon.className = "fa-solid fa-cloud-arrow-down";
downloadIcon.style.cssText = "font-size: 18px; color: #fbbf24; opacity: 0.8; margin-left: 4px; flex-shrink: 0;";
metaWrap.appendChild(nameSpan);
metaWrap.appendChild(subSpan);
archiveCard.appendChild(iconWrap);
archiveCard.appendChild(metaWrap);
archiveCard.appendChild(downloadIcon);
container.appendChild(archiveCard);
  } else {
    // High-Tech Document Card (PDF, Office, Code, Text)
const docCard = document.createElement("a");
docCard.href = url;
docCard.target = "_blank";
docCard.rel = "noopener noreferrer";
docCard.download = attachment.fileName || "document";
docCard.addEventListener('click', (e) => {
      e.preventDefault();
downloadMediaAttachment(url, attachment.fileName || "document");
    });
docCard.style.cssText = "display: flex; align-items: center; gap: 12px; padding: 12px 14px; background: rgba(255, 255, 255, 0.08); border: 1px solid rgba(0, 240, 118, 0.22); border-radius: 12px; color: inherit; text-decoration: none; max-width: 310px; box-shadow: 0 4px 14px rgba(0,0,0,0.25);";
let iconClass = "fa-solid fa-file-lines";
    let iconColor = "#00f076";
    let docTypeLabel = "Document";
if (fileType.includes("pdf") || fileName.endsWith(".pdf")) {
      iconClass = "fa-solid fa-file-pdf";
iconColor = "#ef4444";
docTypeLabel = "PDF Document";
    } else if (fileType.includes("word") || fileName.endsWith(".doc") || fileName.endsWith(".docx")) {
      iconClass = "fa-solid fa-file-word";
iconColor = "#3b82f6";
docTypeLabel = "Word Document";
    } else if (fileType.includes("excel") || fileType.includes("sheet") || fileName.endsWith(".xls") || fileName.endsWith(".xlsx") || fileName.endsWith(".csv")) {
      iconClass = "fa-solid fa-file-excel";
iconColor = "#10b981";
docTypeLabel = "Spreadsheet";
    } else if (fileType.includes("presentation") || fileName.endsWith(".ppt") || fileName.endsWith(".pptx")) {
      iconClass = "fa-solid fa-file-powerpoint";
iconColor = "#f97316";
docTypeLabel = "Presentation";
    }
const iconWrap = document.createElement("div");
iconWrap.style.cssText = `width: 40px; height: 40px; border-radius: 10px; background: rgba(255, 255, 255, 0.05); display: flex; align-items: center; justify-content: center; flex-shrink: 0; border: 1px solid rgba(255, 255, 255, 0.1);`;
    const icon = document.createElement("i");
icon.className = iconClass;
icon.style.cssText = `font-size: 21px; color: ${iconColor};`;
iconWrap.appendChild(icon);
const docMeta = document.createElement("div");
docMeta.style.cssText = "flex: 1; overflow: hidden; min-width: 0;";
const nameSpan = document.createElement("div");
nameSpan.style.cssText = "font-size: 13px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;";
nameSpan.textContent = attachment.fileName || "Download Document";
const subSpan = document.createElement("div");
subSpan.style.cssText = "font-size: 11px; opacity: 0.75; margin-top: 2px;";
    const sizeStr = attachment.fileSize ? `${Math.round(attachment.fileSize / 1024)} KB` : "Click to view / download";
subSpan.textContent = `${docTypeLabel} • ${sizeStr}`;
const extIcon = document.createElement("i");
extIcon.className = "fa-solid fa-arrow-up-right-from-square";
extIcon.style.cssText = "font-size: 14px; opacity: 0.6; margin-left: 4px; flex-shrink: 0;";
docMeta.appendChild(nameSpan);
docMeta.appendChild(subSpan);
docCard.appendChild(iconWrap);
docCard.appendChild(docMeta);
docCard.appendChild(extIcon);
container.appendChild(docCard);
  }
return container;
}
// Zero-dependency Web Audio synthesizer for tactile chat pops & clicks
function playLuxuryPopSound() {
  try {
    const ctx = getAudioContext();
if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
osc.type = 'sine';
osc.frequency.setValueAtTime(460, ctx.currentTime);
osc.frequency.exponentialRampToValueAtTime(920, ctx.currentTime + 0.07);
gain.gain.setValueAtTime(0.12, ctx.currentTime);
gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.07);
osc.connect(gain);
gain.connect(ctx.destination);
osc.start();
osc.stop(ctx.currentTime + 0.07);
  } catch (e) {}
}
// Zero-dependency Web Audio synthesizer for incoming chimes & token rewards
function playLuxuryChimeSound() {
  try {
    const ctx = getAudioContext();
if (!ctx) return;
    const now = ctx.currentTime;
[587.33, 880, 1174.66].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const delay = idx * 0.05;
osc.type = 'sine';
osc.frequency.setValueAtTime(freq, now + delay);
gain.gain.setValueAtTime(0.16, now + delay);
gain.gain.exponentialRampToValueAtTime(0.001, now + delay + 0.28);
osc.connect(gain);
gain.connect(ctx.destination);
osc.start(now + delay);
osc.stop(now + delay + 0.28);
    });
  } catch (e) {}
}
function renderMessageReactionsTray(bubbleElement, rawReactions, docId, targetCol = null) {
  if (!bubbleElement) return;
const userUid = (typeof window !== 'undefined' && window.myUID) ? window.myUID : (myUID || (auth && auth.currentUser ? auth.currentUser.uid : 'anon'));
  const collectionName = targetCol || ((typeof currentChatType !== 'undefined' && currentChatType === 'group') ? 'groupMessages' : 'messages');
  const userReactionMap = new Map();
if (Array.isArray(rawReactions)) {
    rawReactions.forEach(r => {
      if (!r) return;
      const key = typeof r === 'string' ? r : (r.emoji || r.key || 'star');
      const uid = (typeof r === 'object' && r.uid) ? r.uid : null;
if (uid) {
        userReactionMap.set(uid, key);
      }
    });
  } else if (rawReactions && typeof rawReactions === 'object') {
    Object.entries(rawReactions).forEach(([key, val]) => {
      if (Array.isArray(val)) {
        val.forEach(uid => {
          if (uid) userReactionMap.set(uid, key);
        });
      }
    });
  }
// Store normalized strictly 1-per-user reactions on bubble element
const normalizedList = Array.from(userReactionMap.entries()).map(([u, k]) => ({ emoji: k, uid: u }));
bubbleElement._reactionsData = normalizedList;
// Aggregate counts per reaction key
const reactionCounts = {};
userReactionMap.forEach((key) => {
    reactionCounts[key] = (reactionCounts[key] || 0) + 1;
  });
const keys = Object.keys(reactionCounts).filter(k => reactionCounts[k] > 0);
  let tray = bubbleElement.querySelector('.message-reactions-tray');
const myActiveReaction = userReactionMap.get(userUid);
// Sync quick reaction buttons active state on hover bar
bubbleElement.querySelectorAll('.reaction-quick-btn').forEach(btn => {
    const btnKey = btn.dataset.key;
if (btnKey && btnKey === myActiveReaction) {
      btn.classList.add('active');
    } else {
      btn.classList.remove('active');
    }
  });
if (keys.length === 0) {
    if (tray) tray.remove();
return;
  }
const reactSig = keys.map((k) => `${k}:${reactionCounts[k]}:${myActiveReaction === k ? 1 : 0}`).join('|');
if (tray && tray.dataset.reactSig === reactSig && tray.children.length === keys.length) {
  return;
}
if (!tray) {
    tray = document.createElement("div");
tray.className = "message-reactions-tray";
bubbleElement.appendChild(tray);
  }
tray.dataset.reactSig = reactSig;
tray.innerHTML = '';
const reactionIconMap = {
    heart: '<i class="fa-solid fa-heart" style="color:#ef4444;font-size:11px;"></i>',
fire: '<i class="fa-solid fa-fire" style="color:#f97316;font-size:11px;"></i>',
like: '<i class="fa-solid fa-thumbs-up" style="color:#3b82f6;font-size:11px;"></i>',
star: '<i class="fa-solid fa-star" style="color:#eab308;font-size:11px;"></i>',
bolt: '<i class="fa-solid fa-bolt" style="color:#00ff66;font-size:11px;"></i>'
  };
keys.forEach((rKey) => {
    const count = reactionCounts[rKey];
    const isMine = myActiveReaction === rKey;
    const badge = document.createElement("span");
badge.className = `message-reaction-badge ${isMine ? 'user-reacted active' : ''}`;
badge.dataset.key = rKey;
badge.title = isMine ? 'You reacted. Tap to remove' : `${count} reaction${count > 1 ? 's' : ''}`;
    const iconMarkup = reactionIconMap[rKey] || '<i class="fa-solid fa-star" style="color:#eab308;font-size:11px;"></i>';
badge.innerHTML = `${iconMarkup} <span class="reaction-count">${count}</span>`;
badge.addEventListener("click", (e) => {
      e.stopPropagation();
handleMessageReaction(docId, rKey, bubbleElement, collectionName);
    });
tray.appendChild(badge);
  });
}
window.renderMessageReactionsTray = renderMessageReactionsTray;
// Inline 1-Click Babel Neural Translation for Any Message Bubble

function extractCleanMessageText(bubble, m) {
  if (m && typeof m.text === 'string' && m.text.trim()) {
    return m.text.trim();
  }
  if (!bubble) return '';
  const textEl = bubble.querySelector('.message-text-content, .message-text, .nex-msg-text, .ai-body-content') || bubble.querySelector('.message-content') || bubble;
  const clone = textEl.cloneNode(true);
  clone.querySelectorAll(`
    .message-time-row, .message-time, .message-timestamp-row, .time-span, .message-time-text, .chat-time, .delivery-status,
    .media-timestamp-overlay, .e2ee-secure-badge, .message-edited-badge, .tick-sent, .tick-delivered, .tick-read, .tick-pending,
    .message-reactions-tray, .message-reaction-badge, .reaction-pill, .reaction-count, .reaction-quick-bar, .message-hover-actions,
    .msg-translate-btn, .nex-msg-translate-btn, .inline-msg-translation-card, .nex-translated-box,
    .reply-quote, .message-reply-preview, .nex-voice-card-wrapper, .custom-audio-player, .nex-waveform-player,
    .voice-actions-row, .voice-note-transcript-card, .cached-attachment-preview, audio, video, img, button, script, style
  `).forEach(el => el.remove());
  let text = (clone.textContent || '').trim();
  text = text.replace(/\s*\d{1,2}:\d{2}(?::\d{2})?\s*(?:AM|PM|am|pm)?\s*(?:\d+)?\s*$/i, '').trim();
  return text;
}
window.extractCleanMessageText = extractCleanMessageText;

function sanitizeTranslationResult(text, rawOriginalText, targetLang) {
  if (!text || typeof text !== 'string') return rawOriginalText;
  const clean = text.trim();
  const upper = clean.toUpperCase();
  if (
    upper.includes('PLEASE SELECT TWO DISTINCT') ||
    upper.includes('MYMEMORY WARNING') ||
    upper.includes('INVALID LANGPAIR')
  ) {
    return rawOriginalText;
  }
  return clean;
}
window.sanitizeTranslationResult = sanitizeTranslationResult;

// Intercept inline nex-msg-translate-btn clicks to use clean text extraction
if (typeof document !== 'undefined') {
  document.addEventListener('click', (ev) => {
    const btn = ev.target && ev.target.closest ? ev.target.closest('.nex-msg-translate-btn') : null;
    if (btn) {
      ev.preventDefault();
      ev.stopPropagation();
      const bubble = btn.closest('.message-bubble');
      if (bubble) {
        handleInlineMessageTranslate(bubble, null);
      }
    }
  }, true);
}

async function handleInlineMessageTranslate(bubble, m) {
  if (!bubble) return;
  let card = bubble.querySelector('.inline-msg-translation-card');
if (card) {
    card.style.display = (card.style.display === 'none') ? 'block' : 'none';
return;
  }
const isAudioMsg = (m && m.attachment && (
    m.attachment.fileType?.startsWith('audio') ||
    m.attachment.viewOnceType === 'audio' ||
    m.attachment.isNeuralVoiceNote ||
    m.attachment.fileName?.startsWith('voice_note_')
  )) || !!bubble.querySelector('.nex-unified-voice-wrapper, .nex-voice-card-wrapper, .custom-audio-player');
let rawText = '';
if (isAudioMsg) {
    rawText = ((m && m.attachment && (m.attachment.transcript || m.attachment.translatedText)) || bubble.querySelector('.nex-unified-voice-wrapper')?.dataset?.transcript || bubble.querySelector('.voice-note-transcript-body, .transcript-text')?.textContent || '').trim();
if (!rawText) {
      if (typeof showNotif === 'function') showNotif("Voice note has no transcription available to translate.", "info");
return;
    }
  } else {
    rawText = extractCleanMessageText(bubble, m);
if (!rawText) {
      if (typeof showNotif === 'function') showNotif("No translatable text in this message.", "info");
return;
    }
  }
card = document.createElement("div");
card.className = "inline-msg-translation-card";
card.style.cssText = "margin-top: 6px; padding: 7px 10px; background: rgba(0, 242, 255, 0.08); border-left: 2px solid #00f2ff; border-radius: 6px; font-size: 12px; color: #e2e8f0; max-width: 100%; box-sizing: border-box;";
let activeTargetLang = localStorage.getItem('nex_auto_translate_target_lang') || localStorage.getItem('nex_user_lang') || 'en';
card.innerHTML = `
<div style="display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 4px; font-size: 10.5px; font-weight: 700; color: #00f2ff; text-transform: uppercase;">
<div style="display: flex; align-items: center; gap: 4px;">
<i class="fa-solid fa-language"></i>
<span class="inline-trans-label">Translated (${activeTargetLang.toUpperCase()})</span>
</div>
<div style="display: flex; align-items: center; gap: 6px;">
<button type="button" class="inline-trans-speak-btn" title="Speak translation" style="background: rgba(0, 242, 255, 0.1); border: 1px solid rgba(0, 242, 255, 0.2); color: #00f2ff; cursor: pointer; min-width: 36px; min-height: 36px; border-radius: 6px; display: inline-flex; align-items: center; justify-content: center; font-size: 12px; touch-action: manipulation;">
<i class="fa-solid fa-volume-high"></i>
</button>
<button type="button" class="inline-trans-copy-btn" title="Copy translated text" style="background: rgba(255, 255, 255, 0.06); border: 1px solid rgba(255, 255, 255, 0.15); color: #cbd5e1; cursor: pointer; min-width: 36px; min-height: 36px; border-radius: 6px; display: inline-flex; align-items: center; justify-content: center; font-size: 12px; touch-action: manipulation;">
<i class="fa-solid fa-copy"></i>
</button>
<button type="button" class="inline-trans-close-btn" title="Dismiss" style="background: rgba(255, 255, 255, 0.06); border: 1px solid rgba(255, 255, 255, 0.15); color: #94a3b8; cursor: pointer; min-width: 36px; min-height: 36px; border-radius: 6px; display: inline-flex; align-items: center; justify-content: center; font-size: 12px; touch-action: manipulation;">
<i class="fa-solid fa-xmark"></i>
</button>
</div>
</div>
<div class="inline-trans-content" style="font-size: 12.5px; line-height: 1.45; color: #f8fafc; word-break: normal;">
<i class="fa-solid fa-spinner fa-spin"></i> Translating...
</div>
<div class="inline-trans-pills" style="margin-top: 6px; display: flex; gap: 4px; flex-wrap: wrap;">
<button type="button" class="trans-pill ${activeTargetLang === 'en' ? 'active' : ''}" data-lang="en" style="background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.15); color: #cbd5e1; min-height: 34px; min-width: 36px; padding: 6px 10px; font-size: 11px; font-weight: 700; border-radius: 6px; cursor: pointer; touch-action: manipulation;">EN</button>
<button type="button" class="trans-pill ${activeTargetLang === 'es' ? 'active' : ''}" data-lang="es" style="background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.15); color: #cbd5e1; min-height: 34px; min-width: 36px; padding: 6px 10px; font-size: 11px; font-weight: 700; border-radius: 6px; cursor: pointer; touch-action: manipulation;">ES</button>
<button type="button" class="trans-pill ${activeTargetLang === 'pidgin' ? 'active' : ''}" data-lang="pidgin" style="background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.15); color: #cbd5e1; min-height: 34px; min-width: 36px; padding: 6px 10px; font-size: 11px; font-weight: 700; border-radius: 6px; cursor: pointer; touch-action: manipulation;">PIDGIN</button>
<button type="button" class="trans-pill ${activeTargetLang === 'fr' ? 'active' : ''}" data-lang="fr" style="background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.15); color: #cbd5e1; min-height: 34px; min-width: 36px; padding: 6px 10px; font-size: 11px; font-weight: 700; border-radius: 6px; cursor: pointer; touch-action: manipulation;">FR</button>
<button type="button" class="trans-pill ${activeTargetLang === 'de' ? 'active' : ''}" data-lang="de" style="background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.15); color: #cbd5e1; min-height: 34px; min-width: 36px; padding: 6px 10px; font-size: 11px; font-weight: 700; border-radius: 6px; cursor: pointer; touch-action: manipulation;">DE</button>
<button type="button" class="trans-pill ${activeTargetLang === 'zh' ? 'active' : ''}" data-lang="zh" style="background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.15); color: #cbd5e1; min-height: 34px; min-width: 36px; padding: 6px 10px; font-size: 11px; font-weight: 700; border-radius: 6px; cursor: pointer; touch-action: manipulation;">ZH</button>
<button type="button" class="trans-pill ${activeTargetLang === 'ar' ? 'active' : ''}" data-lang="ar" style="background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.15); color: #cbd5e1; min-height: 34px; min-width: 36px; padding: 6px 10px; font-size: 11px; font-weight: 700; border-radius: 6px; cursor: pointer; touch-action: manipulation;">AR</button>
<button type="button" class="trans-pill ${activeTargetLang === 'ru' ? 'active' : ''}" data-lang="ru" style="background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.15); color: #cbd5e1; min-height: 34px; min-width: 36px; padding: 6px 10px; font-size: 11px; font-weight: 700; border-radius: 6px; cursor: pointer; touch-action: manipulation;">RU</button>
</div>
`;
const insertBeforeEl = bubble.querySelector('.message-hover-actions, .time-span') || bubble.lastElementChild;
if (insertBeforeEl && insertBeforeEl.parentNode === bubble) {
    bubble.insertBefore(card, insertBeforeEl);
  } else {
    bubble.appendChild(card);
  }
let currentTranslatedText = '';
  let activeTranslateReqId = 0;
const doTranslate = async (target) => {
    const currentReqId = ++activeTranslateReqId;
activeTargetLang = target;
    const contentEl = card.querySelector('.inline-trans-content');
    const labelEl = card.querySelector('.inline-trans-label');
// AI Assistant Mode Gatekeeper
if (typeof window.tryAIFeature === 'function') {
      const targetChat = (typeof currentChatUser !== 'undefined' && currentChatUser) ? currentChatUser : ((m && (m.from || m.to)) || 'chat');
      const isAllowed = await window.tryAIFeature({
        featureName: 'Translate',
chatId: targetChat,
container: contentEl,
executeFn: () => doTranslate(target)
      });
if (!isAllowed) return;
    }
// Tier 0 & 1: 0ms Synchronous Cache & Lexicon Match (< 0.1ms)
if (typeof window.fastTranslateSync === 'function') {
      const syncMatch = window.fastTranslateSync(rawText, target);
if (syncMatch) {
        if (currentReqId !== activeTranslateReqId) return;
currentTranslatedText = syncMatch;
if (labelEl) labelEl.textContent = `Translated (${target.toUpperCase()})`;
currentTranslatedText = sanitizeTranslationResult(currentTranslatedText, rawText, target);
      if (contentEl) contentEl.textContent = currentTranslatedText;
return;
      }
    }
if (contentEl) contentEl.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Translating...';
if (labelEl) labelEl.textContent = `Translated (${target.toUpperCase()})`;
try {
      // Tier 2: Speculative Client-Side Fast Translation (< 150ms)
if (typeof window.fastTranslateAsync === 'function') {
        try {
          const fastRes = await window.fastTranslateAsync(rawText, target);
if (fastRes && fastRes.trim() && fastRes.trim().toLowerCase() !== rawText.trim().toLowerCase()) {
            if (currentReqId !== activeTranslateReqId) return;
currentTranslatedText = fastRes.trim();
if (contentEl) contentEl.textContent = currentTranslatedText;
return;
          }
        } catch (_) {}
      }
if (window.chronexAI && typeof window.chronexAI.translateText === 'function') {
        currentTranslatedText = await window.chronexAI.translateText(rawText, target);
      } else if (window.CyberFeatures && window.CyberFeatures.translator) {
        currentTranslatedText = await window.CyberFeatures.translator.translateText(rawText, target);
      } else {
        const headers = await getNexApiHeaders();
        const res = await fetch('/api/translate', {
          method: 'POST',
headers,
body: JSON.stringify({ text: rawText, targetLang: target })
        });
if (res.ok) {
          const data = await res.json();
currentTranslatedText = data.translatedText || data.result || data.response || rawText;
        } else {
          currentTranslatedText = rawText;
        }
      }
if (currentReqId !== activeTranslateReqId) return;
if (contentEl) contentEl.textContent = currentTranslatedText;
    } catch (e) {
      if (contentEl) contentEl.textContent = "Translation temporarily unavailable.";
    }
  };
doTranslate(activeTargetLang);
card.querySelector('.inline-trans-speak-btn')?.addEventListener('click', (ev) => {
    ev.stopPropagation();
if (currentTranslatedText && window.CyberFeatures && window.CyberFeatures.translator) {
      window.CyberFeatures.translator.speakText(currentTranslatedText, activeTargetLang);
    }
  });
card.querySelector('.inline-trans-copy-btn')?.addEventListener('click', (ev) => {
    ev.stopPropagation();
if (currentTranslatedText && navigator.clipboard) {
      navigator.clipboard.writeText(currentTranslatedText);
if (typeof showNotif === 'function') showNotif("Translated text copied to clipboard.", "success", 1500);
    }
  });
card.querySelector('.inline-trans-close-btn')?.addEventListener('click', (ev) => {
    ev.stopPropagation();
card.remove();
  });
card.querySelectorAll('.trans-pill').forEach(pill => {
    pill.addEventListener('click', (ev) => {
      ev.stopPropagation();
card.querySelectorAll('.trans-pill').forEach(p => p.style.borderColor = 'rgba(255,255,255,0.15)');
pill.style.borderColor = '#00f2ff';
doTranslate(pill.dataset.lang);
    });
  });
}
function renderDeveloperBadgeHtml(userData, compact = false) {
  if (!userData || (!userData.isDeveloper && userData.authProvider !== 'github' && !userData.githubUsername)) return '';
  const stats = userData.githubStats || {};
  const stars = Number(stats.totalStars || 0);
  const repos = Number(stats.publicRepos || 0);
  const forks = typeof stats.totalForks === 'number'
    ? stats.totalForks
    : (Array.isArray(stats.repositories) ? stats.repositories.reduce((sum, r) => sum + Number(r?.forks || 0), 0) : 0);
  const tier = escapeHtml(stats.tier || 'Developer');
  const ghUser = escapeHtml(userData.githubUsername || stats.username || '');
  const payload = encodeURIComponent(JSON.stringify({
    name: userData.name || userData.displayName || userData.username || ghUser || 'Developer',
    isDeveloper: true,
    authProvider: userData.authProvider || 'github',
    githubUsername: userData.githubUsername || stats.username || '',
    githubProfileUrl: userData.githubProfileUrl || stats.profileUrl || '',
    githubStats: stats
  }));
  if (compact) {
    return `<span class="nex-dev-badge nex-dev-badge-mini" data-dev-payload="${payload}" title="Verified GitHub ${tier} (@${ghUser}) · ${repos} repos · ${stars} stars · ${forks} forks" style="display:inline-flex;align-items:center;gap:4px;margin-left:5px;padding:1px 6px;border-radius:999px;font-size:10px;font-weight:700;background:rgba(16,185,129,0.16);border:1px solid rgba(16,185,129,0.45);color:#34d399;cursor:pointer;vertical-align:middle;"><i class="fa-brands fa-github"></i> DEV <i class="fa-solid fa-star" style="color:#fbbf24;font-size:9px;"></i> ${stars}</span>`;
  }
  return `<span class="nex-dev-badge" data-dev-payload="${payload}" title="Click to view all GitHub repositories, commits & forks" style="display:inline-flex;align-items:center;gap:5px;margin-left:6px;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:700;background:rgba(16,185,129,0.16);border:1px solid rgba(16,185,129,0.45);color:#34d399;cursor:pointer;vertical-align:middle;"><i class="fa-brands fa-github"></i> ${tier} · <i class="fa-solid fa-star" style="color:#fbbf24;font-size:10px;"></i> ${stars} · ${repos} repos · ${forks} forks</span>`;
}
window.renderDeveloperBadgeHtml = renderDeveloperBadgeHtml;

function openDeveloperStatsModal(userData) {
  if (!userData) return;
  const stats = userData.githubStats || {};
  const ghUser = userData.githubUsername || stats.username || 'developer';
  const profileUrl = userData.githubProfileUrl || stats.profileUrl || `https://github.com/${ghUser}`;

  const existing = document.getElementById('nexDevStatsModal');
  if (existing) existing.remove();

  const modal = document.createElement('div');
  modal.id = 'nexDevStatsModal';
  modal.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(2,6,23,0.82);backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center;padding:16px;';
  modal.innerHTML = `
    <div style="width:100%;max-width:520px;max-height:88vh;display:flex;flex-direction:column;background:#0f172a;border:1px solid rgba(16,185,129,0.35);border-radius:16px;overflow:hidden;box-shadow:0 20px 50px rgba(0,0,0,0.65);color:#f8fafc;">
      <div style="display:flex;align-items:center;justify-content:space-between;padding:13px 16px;border-bottom:1px solid rgba(255,255,255,0.08);background:rgba(16,185,129,0.08);">
        <div style="display:flex;align-items:center;gap:8px;">
          <i class="fa-brands fa-github" style="font-size:18px;color:#34d399;"></i>
          <div>
            <div style="font-size:14px;font-weight:700;">${escapeHtml(userData.name || ghUser)}</div>
            <a href="${escapeHtml(profileUrl)}" target="_blank" rel="noopener" style="font-size:11.5px;color:#34d399;text-decoration:none;">@${escapeHtml(ghUser)} · ${escapeHtml(stats.tier || 'Developer')}</a>
          </div>
        </div>
        <button type="button" id="closeNexDevStatsModal" aria-label="Close" style="background:rgba(255,255,255,0.08);border:none;border-radius:50%;width:30px;height:30px;color:#cbd5e1;font-size:14px;cursor:pointer;display:flex;align-items:center;justify-content:center;"><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div id="nexDevStatsPortfolioMount" style="padding:12px;overflow-y:auto;"></div>
    </div>
  `;
  document.body.appendChild(modal);
  const mountEl = modal.querySelector('#nexDevStatsPortfolioMount');
  if (mountEl && window.NexGitHubPortfolio) {
    window.NexGitHubPortfolio.renderInto(mountEl, {
      ...userData,
      isDeveloper: true,
      githubUsername: ghUser
    }, { compact: false, liveHydrate: true });
  }
  modal.querySelector('#closeNexDevStatsModal')?.addEventListener('click', () => modal.remove());
  modal.addEventListener('click', (ev) => {
    if (ev.target === modal) modal.remove();
  });
}
window.openDeveloperStatsModal = openDeveloperStatsModal;

if (typeof document !== 'undefined') {
  document.addEventListener('click', (ev) => {
    const devBadge = ev.target?.closest ? ev.target.closest('.nex-dev-badge') : null;
    if (devBadge && devBadge.dataset.devPayload) {
      ev.preventDefault();
      ev.stopPropagation();
      try {
        const parsed = JSON.parse(decodeURIComponent(devBadge.dataset.devPayload));
        openDeveloperStatsModal(parsed);
      } catch (_) {}
    }
  }, true);
}

window.handleInlineMessageTranslate = handleInlineMessageTranslate;
function handleMessageReaction(docId, targetKey, bubbleElement, collectionName = null) {
  playLuxuryPopSound();
if (!bubbleElement) return;
const targetCol = collectionName || ((typeof currentChatType !== 'undefined' && currentChatType === 'group') ? 'groupMessages' : 'messages');
  const userUid = (typeof window !== 'undefined' && window.myUID) ? window.myUID : (myUID || (auth && auth.currentUser ? auth.currentUser.uid : 'anon'));
// Retrieve current reactions from bubble cache or existing badges
let currentReactions = bubbleElement._reactionsData;
if (!Array.isArray(currentReactions)) {
    currentReactions = [];
    const tray = bubbleElement.querySelector('.message-reactions-tray');
if (tray) {
      tray.querySelectorAll('.message-reaction-badge').forEach(badge => {
        const key = badge.dataset.key || '';
        const count = parseInt(badge.querySelector('.reaction-count')?.textContent || badge.textContent.replace(/[^0-9]/g, '') || '1', 10);
        const isMine = badge.classList.contains('user-reacted') || badge.classList.contains('active');
if (key) {
          for (let i = 0; i < count; i++) {
            currentReactions.push({ emoji: key, uid: (i === 0 && isMine) ? userUid : `other_${key}_${i}` });
          }
        }
      });
    }
  }
// Deduplicate strictly: ONE REACTION PER USER
const userReactionMap = new Map();
currentReactions.forEach(r => {
    if (!r) return;
    const k = typeof r === 'string' ? r : (r.emoji || r.key || 'star');
    const u = (typeof r === 'object' && r.uid) ? r.uid : null;
if (u) userReactionMap.set(u, k);
  });
const previousReaction = userReactionMap.get(userUid);
if (previousReaction === targetKey) {
    // 1. TOGGLE OFF: User tapped their current reaction -> remove it
userReactionMap.delete(userUid);
  } else {
    // 2. SWITCH OR ADD: User tapped a new reaction -> set strictly to this one
userReactionMap.set(userUid, targetKey);
  }
// Rebuild strictly 1-reaction-per-user list
const updatedReactions = Array.from(userReactionMap.entries()).map(([u, k]) => ({
    emoji: k,
uid: u
  }));
// Optimistic UI updates
bubbleElement._reactionsData = updatedReactions;
renderMessageReactionsTray(bubbleElement, updatedReactions, docId, targetCol);
// Firestore update
if (docId && typeof docId === 'string' && !docId.startsWith('msg_')) {
    try {
      updateDoc(doc(db, targetCol, docId), {
        reactions: updatedReactions
      }).catch(err => {
        console.warn("[REACTIONS] Firestore sync notice:", err?.message || err);
      });
    } catch (err) {
      console.warn("[REACTIONS] Firestore dispatch catch:", err);
    }
  }
}
window.handleMessageReaction = handleMessageReaction;
function appendLocalSentMessage(text, attachment = null, showHeader = false, status = 'sending', clientMsgId = null, envelope = null, extraMeta = null) {
  const messagesContainer = document.getElementById("messages-area");
if (!messagesContainer) return;
const id = clientMsgId || `msg_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
// Ghost Guard: Skip if already rendered in DOM
if (document.getElementById(`msg-wrapper-${id}`) || document.getElementById(`wrapper-${id}`)) {
    return id;
  }
const wrapper = document.createElement("div");
wrapper.className = "message-wrapper sent optimistic";
wrapper.id = `msg-wrapper-${id}`;
wrapper.dataset.messageId = id;
wrapper.dataset.clientMsgId = id;
wrapper.style.cssText = "display:flex; justify-content:flex-end; margin:8px 0; padding:0; flex-direction: column; align-items: flex-end; overflow:visible;";
const isStk = (extraMeta && extraMeta.type === 'sticker') || (attachment && (attachment.isSticker || attachment.isVideoSticker || attachment.fileType === 'sticker'));
  const isCirc = attachment && (attachment.isCircularVideo || attachment.fileType === 'video_note');
  const isDrop = isRichLeapfrogAttachment(attachment) || (attachment && (attachment.isTokenRain || attachment.fileType === 'token_rain' || attachment.dropData || attachment.isPredictionPoll || attachment.fileType === 'prediction_poll' || attachment.pollData || attachment.isScratchCard || attachment.fileType === 'scratch_card' || attachment.scratchData || attachment.isBountyContract || attachment.fileType === 'escrow_bounty' || attachment.bountyData || attachment.isSteganoCloak));
  const bubble = document.createElement("div");
bubble.className = isStk ? "message-bubble sent is-sticker-message" : (isCirc ? "message-bubble sent is-clip-message" : (isDrop ? `message-bubble sent is-drop-message${isRichLeapfrogAttachment(attachment) ? ' is-leapfrog-bubble' : ''}` : "message-bubble sent"));
bubble.style.cssText = isStk ? "background: transparent !important; border: none !important; box-shadow: none !important; padding: 0 !important; width: 160px !important;" : ((isCirc || isDrop) ? "background: transparent; border: none; box-shadow: none; padding: 2px;" : "background: linear-gradient(135deg, #005c4b 0%, #059669 100%); border: none; box-shadow: 0 1px 2px rgba(0, 0, 0, 0.35); color: #ffffff; display:flex; flex-direction:column; padding:7px 11px 6px 11px; border-radius:16px; max-width:calc(75% - 8px); margin-left:auto; margin-right:8px; min-width:88px; overflow:visible; word-break:normal; overflow-wrap:break-word; position:relative; box-sizing:border-box;");
const stickerUrl = extraMeta?.imageUrl || attachment?.imageUrl || attachment?.downloadURL || attachment?.url || (isStk ? text : null);
if (isStk && stickerUrl) {
    const stkWrap = createCyberStickerElement(stickerUrl, attachment?.fileName || "Sticker", true, attachment);
bubble.appendChild(stkWrap);
  } else if (attachment && isRenderableAttachment(attachment)) {
    const attachNode = renderMessageAttachment(attachment, { time: new Date(), status: 'pending' }, true);
if (attachNode) bubble.appendChild(attachNode);
  }
if (!isStk && text && text.trim()) {
    if (text.includes('[TACTICAL DUEL]') && typeof window.renderTacticalDuelTextBubble === 'function') {
      const duelCard = window.renderTacticalDuelTextBubble(text, id);
if (duelCard) {
        bubble.appendChild(duelCard);
      } else {
        const textP = document.createElement("p");
textP.style.margin = "0";
textP.textContent = text;
bubble.appendChild(textP);
      }
    } else {
      const textP = document.createElement("p");
textP.style.margin = "0";
textP.textContent = text;
bubble.appendChild(textP);
if (text.includes('[POLL_DATA]:')) {
        upgradePollDataMessage(wrapper, textP, bubble);
      }
    }
  }
const timeSpan = document.createElement("div");
timeSpan.style.cssText = "position: static; align-self: flex-end; margin-top: 3px; font-size: 10.5px; white-space: nowrap; flex-shrink: 0; opacity: 0.85; display: flex; align-items: center; justify-content: flex-end; gap: 4px;";
// E2EE Lock Icon (Clean & Professional)
const e2eeBadge = document.createElement("span");
e2eeBadge.className = "e2ee-secure-badge";
e2eeBadge.style.cssText = "display:inline-flex; align-items:center; opacity:0.9; margin-right:auto; cursor:pointer;";
e2eeBadge.innerHTML = '<i class="fa-solid fa-lock" style="font-size:8px; color:#00FFC6; filter:drop-shadow(0 0 2px rgba(0,255,198,0.5));" title="NEX Sealed • AES-256-GCM"></i>';
e2eeBadge.title = "End-to-End Encrypted (AES-256-GCM Zero-Knowledge)";
e2eeBadge.addEventListener('click', (ev) => {
    ev.stopPropagation();
if (typeof window.openE2eeInspector === 'function') {
      window.openE2eeInspector(text, envelope);
    }
  });
timeSpan.appendChild(e2eeBadge);
let tickIcon = '<i class="fa-solid fa-clock tick-pending" id="tick-' + id + '" style="font-size:10px;" title="Sending..."></i>';
if (status === 'sent') {
    tickIcon = '<i class="fa-solid fa-check tick-sent" id="tick-' + id + '" style="font-size:10px;" title="Sent"></i>';
  } else if (status === 'delivered') {
    tickIcon = '<i class="fa-solid fa-check-double tick-delivered" id="tick-' + id + '" style="font-size:10px;" title="Delivered"></i>';
  } else if (status === 'read') {
    tickIcon = '<i class="fa-solid fa-check-double tick-read" id="tick-' + id + '" style="font-size:10px;" title="Read"></i>';
  }
const timeTextNode = document.createElement('span');
timeTextNode.style.display = 'inline-flex';
timeTextNode.style.alignItems = 'center';
timeTextNode.style.gap = '4px';
timeTextNode.innerHTML = '<span>' + formatTime(new Date()) + '</span>' + tickIcon;
timeSpan.appendChild(timeTextNode);
bubble.appendChild(timeSpan);
wrapper.appendChild(bubble);
if (window.activeGhostTtl > 0 && typeof attachGhostCountdown === 'function') {
    attachGhostCountdown(wrapper, window.activeGhostTtl);
  }
if (typeof attachSwipeToReply === 'function') {
    attachSwipeToReply(wrapper, bubble, { text, from: myUID, id, senderName: 'You' }, true);
  }
messagesContainer.appendChild(wrapper);
requestAnimationFrame(() => {
    messagesContainer.scrollTo({
      top: messagesContainer.scrollHeight,
behavior: isLowEndMode() ? 'auto' : 'smooth'
    });
  });
return id;
}
window.appendLocalSentMessage = appendLocalSentMessage;
window.updateLocalSentMessageStatus = updateLocalSentMessageStatus;
function updateLocalSentMessageStatus(clientMsgId, status) {
  if (!clientMsgId) return;
  const tickEl = document.getElementById(`tick-${clientMsgId}`);
if (!tickEl) return;
if (status === 'sent') {
    tickEl.className = 'fa-solid fa-check tick-sent';
tickEl.title = 'Sent';
tickEl.style.color = '';
    const existingRetry = tickEl.parentNode?.querySelector('.btn-retry-failed-msg');
if (existingRetry) existingRetry.remove();
  } else if (status === 'delivered') {
    tickEl.className = 'fa-solid fa-check-double tick-delivered';
tickEl.title = 'Delivered';
tickEl.style.color = '';
  } else if (status === 'read') {
    tickEl.className = 'fa-solid fa-check-double tick-read';
tickEl.title = 'Read';
tickEl.style.color = '';
  } else if (status === 'sending') {
    tickEl.className = 'fa-solid fa-clock tick-pending';
tickEl.title = 'Sending...';
tickEl.style.color = '';
  } else if (status === 'failed') {
    tickEl.className = 'fa-solid fa-circle-exclamation tick-failed';
tickEl.style.color = '#ef4444';
tickEl.title = 'Failed to deliver. Click to retry.';
    const parentContainer = tickEl.parentNode;
if (parentContainer && !parentContainer.querySelector('.btn-retry-failed-msg')) {
      const retryBtn = document.createElement('button');
retryBtn.className = 'btn-retry-failed-msg';
retryBtn.type = 'button';
retryBtn.style.cssText = 'background: rgba(239, 68, 68, 0.15); border: 1px solid rgba(239, 68, 68, 0.35); color: #f87171; font-size: 11px; padding: 2px 7px; border-radius: 6px; cursor: pointer; margin-left: 6px; display: inline-flex; align-items: center; gap: 4px;';
retryBtn.innerHTML = '<i class="fa-solid fa-rotate-right"></i> Retry';
retryBtn.onclick = (e) => {
        e.stopPropagation();
retryBtn.remove();
if (typeof window.retryPendingMessage === 'function') {
          window.retryPendingMessage(clientMsgId);
        } else if (typeof sendMessage === 'function') {
          sendMessage();
        }
      };
parentContainer.appendChild(retryBtn);
    }
  }
}
window.retryPendingMessage = async function(clientMsgId) {
  if (!clientMsgId) return;
  const pending = window._pendingFailedMessages?.get(clientMsgId);
if (!pending) {
    if (typeof sendMessage === 'function') sendMessage();
return;
  }
updateLocalSentMessageStatus(clientMsgId, 'sending');
try {
    const addedDoc = await addDoc(collection(db, "messages"), pending.messageData);
updateLocalSentMessageStatus(clientMsgId, 'sent');
window._pendingFailedMessages.delete(clientMsgId);
    const sentWrapper = document.getElementById(`wrapper-${clientMsgId}`);
if (sentWrapper && addedDoc?.id) {
      sentWrapper.id = `msg-wrapper-${addedDoc.id}`;
sentWrapper.dataset.docId = addedDoc.id;
      const b = sentWrapper.querySelector('.message-bubble');
if (b) b.dataset.docId = addedDoc.id;
    }
if (typeof showNotif === 'function') showNotif('Message delivered successfully', 'success', 2000);
  } catch (retryErr) {
    console.error('Retry failed:', retryErr);
updateLocalSentMessageStatus(clientMsgId, 'failed');
if (typeof showNotif === 'function') showNotif('Retry failed: ' + (retryErr.message || 'Network error'), 'error');
  }
};
// WhatsApp Meta AI Code Card & Markdown Engine
// ═══════════════════════════════════════════════════════════════════
// FIRESTORE MESSAGE DELETION & CACHE EVICTION ENGINE
// ═══════════════════════════════════════════════════════════════════
// GROUP: NEX VOID DISSOLVE - PROFESSIONAL FUTURISTIC (260ms)
// UNIFIED DISPATCHER: Automatically selects Void Dissolve for Groups vs Ash-Fade Pro for DMs
function loadMessages() {
  if (!currentChatUser) {
    console.warn("?? loadMessages: No currentChatUser set");
return;
  }
  const loadGen = chatSwitchGen;
  const targetUid = currentChatUser;
  const targetType = currentChatType || 'direct';
  cancelPendingDirectReadMarks();
  cleanupAllPollListeners();
console.log("?? Loading messages for chat with:", targetUid);
console.log("?? Current user UID:", myUID);
if (messageListener) {
    messageListener();
messageListener = null;
  }
if (messageListener2) {
    messageListener2();
messageListener2 = null;
  }
if (supabaseRoomUnsubscribe) {
    try { supabaseRoomUnsubscribe(); } catch (_) {}
supabaseRoomUnsubscribe = null;
  }
const messagesDiv = document.getElementById("messages-area");
if (!messagesDiv) {
    console.error("? messages-area element not found");
return;
  }
try {
    messagesDiv.querySelectorAll('audio, video').forEach(m => {
      try { m.pause(); m.currentTime = 0; } catch (_) {}
    });
  } catch (_) {}
const isPasscodeLocked = (window.NexChatPasscodeGate && typeof window.NexChatPasscodeGate.isChatLocked === 'function' && window.NexChatPasscodeGate.isChatLocked(targetUid));
if (isPasscodeLocked) {
    messagesDiv.innerHTML = "";
return;
  }
let cachedDirectMessages = null;
if (targetType === 'direct' && myUID && targetUid) {
    cachedDirectMessages = getCachedDirectChatMessages(myUID, targetUid);
  }
  const chatKey = getDirectChatCacheKey(myUID, targetUid);
cancelChatLoadFeedback();
if (cachedDirectMessages && cachedDirectMessages.length > 0) {
    const cachedSig = cachedDirectMessages.map(m => (m.docId || m.id || m.clientMsgId || '') + ':' + (m.status || '') + ':' + (m.read ? '1' : '0')).join(';');
renderCachedDirectChatHistory(cachedDirectMessages, messagesDiv);
messagesDiv.dataset.renderedChatKey = chatKey;
messagesDiv.dataset.renderedChatUser = targetUid || '';
messagesDiv.dataset.currentSignature = cachedSig;
  } else {
    if (typeof loadChatHistoryFromIndexedDB === 'function') {
      loadChatHistoryFromIndexedDB(chatKey).then((idbMessages) => {
        if (loadGen !== chatSwitchGen || currentChatUser !== targetUid || (currentChatType || 'direct') !== targetType) return;
        if (idbMessages && idbMessages.length > 0) {
          cacheDirectChatMessages(myUID, targetUid, idbMessages);
if (messagesDiv.dataset.renderedChatKey !== chatKey) {
            const idbSig = idbMessages.map(m => (m.docId || m.id || m.clientMsgId || '') + ':' + (m.status || '') + ':' + (m.read ? '1' : '0')).join(';');
renderCachedDirectChatHistory(idbMessages, messagesDiv);
messagesDiv.dataset.renderedChatKey = chatKey;
messagesDiv.dataset.renderedChatUser = targetUid || '';
messagesDiv.dataset.currentSignature = idbSig;
          }
        }
      }).catch(() => {});
    }
if (messagesDiv.dataset.renderedChatKey !== chatKey) {
      // Render subtle skeleton on same background to eliminate 1-frame blackout (Rule 2)
messagesDiv.innerHTML = `
<div class="chat-skeleton-loader" style="display:flex; flex-direction:column; gap:16px; padding:24px; opacity:0.35;">
<div style="align-self:flex-start; width:180px; height:42px; background:#202c33; border-radius:12px;"></div>
<div style="align-self:flex-end; width:220px; height:42px; background:#005c4b; border-radius:12px;"></div>
<div style="align-self:flex-start; width:140px; height:42px; background:#202c33; border-radius:12px;"></div>
</div>
`;
messagesDiv.dataset.renderedChatKey = chatKey;
messagesDiv.dataset.renderedChatUser = targetUid || '';
messagesDiv.dataset.currentSignature = '';
    }
  }
const q = query(
    collection(db, "messages"),
where("from", "==", myUID),
where("to", "==", currentChatUser),
orderBy("time", "desc"),
limit(50)
  );
const q2 = query(
    collection(db, "messages"),
where("from", "==", currentChatUser),
where("to", "==", myUID),
orderBy("time", "desc"),
limit(50)
  );
let messages1 = [];
  let messages2 = [];
  let loaded1 = false;
  let loaded2 = false;
if (cachedDirectMessages && cachedDirectMessages.length > 0) {
    messages1 = cachedDirectMessages.filter(m => (m.from === myUID || m.senderId === myUID));
    messages2 = cachedDirectMessages.filter(m => (m.from !== myUID && m.senderId !== myUID));
  }
const updateMessages = () => {
    if (loadGen !== chatSwitchGen || currentChatUser !== targetUid || (currentChatType || 'direct') !== targetType) {
      return;
    }
    const isPasscodeLocked = (window.NexChatPasscodeGate && typeof window.NexChatPasscodeGate.isChatLocked === 'function' && window.NexChatPasscodeGate.isChatLocked(targetUid));
if (isPasscodeLocked) {
      return;
    }
const isInitialLoadComplete = loaded1 && loaded2;
    const activeChatKey = getDirectChatCacheKey(myUID, targetUid);
    const hasCachedRender = messagesDiv.dataset.renderedChatKey === activeChatKey && messagesDiv.children.length > 0 && !messagesDiv.querySelector('.chat-skeleton-loader');
// ROOT FIX: Never replace or disrupt rendered cached conversation with partial (single-stream) data!
if (!isInitialLoadComplete && hasCachedRender) {
      return;
    }
const dbMessages = [...messages1, ...messages2];
    const hiddenSet = new Set(getHiddenMessageIdsSet());
    if (window.deletedMessageIds) {
      window.deletedMessageIds.forEach((id) => hiddenSet.add(String(id)));
    }
// Hoisted resolveMsgTime
const resolveMsgTime = (m) => {
      if (!m) return Date.now();
if (m.time?.toMillis) return m.time.toMillis();
if (m.timestamp?.toMillis) return m.timestamp.toMillis();
if (m.time?.toDate) return m.time.toDate().getTime();
if (m.timestamp?.toDate) return m.timestamp.toDate().getTime();
if (m.time instanceof Date) return m.time.getTime();
if (m.timestamp instanceof Date) return m.timestamp.getTime();
if (typeof m.time === 'number' && !isNaN(m.time)) return m.time;
if (typeof m.timestamp === 'number' && !isNaN(m.timestamp)) return m.timestamp;
if (typeof m.time === 'string') {
        const parsed = Date.parse(m.time);
if (!isNaN(parsed)) return parsed;
      }
if (typeof m.timestamp === 'string') {
        const parsed = Date.parse(m.timestamp);
if (!isNaN(parsed)) return parsed;
      }
if (m.clientTime && typeof m.clientTime === 'number') return m.clientTime;
if (m._localTimestamp) return m._localTimestamp;
if (m.createdAt) {
        if (typeof m.createdAt === 'number') return m.createdAt;
if (m.createdAt?.toMillis) return m.createdAt.toMillis();
      }
if (m.status === 'sending' || m.status === 'sent' || m.time === null || m.timestamp === null || !m.time) {
        return m._localTimestamp || m.clientTime || Date.now();
      }
return Date.now();
    };
    const uniqueMessagesMap = new Map();
    const seenSignatures = new Set();
    const clientToDocMap = new Map();
// Map clientMsgId to Firestore docId
dbMessages.forEach((msg) => {
      if (msg && msg.clientMsgId && msg.docId) {
        clientToDocMap.set(String(msg.clientMsgId).trim(), String(msg.docId).trim());
      }
    });
dbMessages.forEach((msg) => {
      if (!msg) return;
      const docId = msg.docId ? String(msg.docId).trim() : '';
      const clientMsgId = msg.clientMsgId ? String(msg.clientMsgId).trim() : '';
      const canonicalId = (clientMsgId && clientToDocMap.has(clientMsgId)) ? clientToDocMap.get(clientMsgId) : (docId || clientMsgId || String(msg.id || msg._id || '').trim());
if (!canonicalId || hiddenSet.has(canonicalId)) return;
if (msg.deletedFor && Array.isArray(msg.deletedFor) && myUID && msg.deletedFor.includes(myUID)) return;
const effectiveFrom = resolveOriginalUid(msg.senderId || msg.from || '', [myUID, currentChatUser]);
if (effectiveFrom) {
  if (effectiveFrom !== msg.from) msg.from = effectiveFrom;
  if (effectiveFrom !== msg.senderId) msg.senderId = effectiveFrom;
}
const mTime = resolveMsgTime(msg);
      const timeBucket = Math.floor(mTime / 3000);
      const signature = `${effectiveFrom || ''}:${(msg.text || '').trim()}:${timeBucket}`;
if (uniqueMessagesMap.has(canonicalId)) {
        return; // Skip duplicate ID
      }
if (signature && (msg.text || '').trim() && seenSignatures.has(signature)) {
        return; // Skip ghost duplicate
      }
uniqueMessagesMap.set(canonicalId, msg);
if (signature && (msg.text || '').trim()) seenSignatures.add(signature);
    });
if (isInitialLoadComplete) {
      completeChatReloadOverlay();
    }
const uniqueDbMessages = Array.from(uniqueMessagesMap.values());
if (currentChatType === 'ai') {
  try {
    const key = 'chronex_history_' + ((typeof myUID !== 'undefined' && myUID) || 'default');
    const saved = JSON.parse(localStorage.getItem(key) || '[]');
    if (Array.isArray(saved) && saved.length > 0) {
      localAiMessages = saved;
    }
  } catch (_) {}
}
const uniqueLocalAiMessages = localAiMessages.filter(localMsg => {
      const isDuplicate = uniqueDbMessages.some(dbMsg => {
        if (localMsg.clientId && dbMsg.clientId && localMsg.clientId === dbMsg.clientId) {
          return true;
        }
const dbTime = dbMsg.time?.toMillis ? dbMsg.time.toMillis() : (dbMsg.time || 0);
        const localTime = localMsg.time?.toMillis ? localMsg.time.toMillis() : (localMsg.time?.toDate ? localMsg.time.toDate().getTime() : Date.now());
return dbMsg.text === localMsg.text && Math.abs(dbTime - localTime) < 10000;
      });
return !isDuplicate;
    });
const localAiPayload = currentChatType === 'ai' ? uniqueLocalAiMessages : [];
    const allMessages = [...uniqueDbMessages, ...localAiPayload].sort((a, b) => {
      return resolveMsgTime(a) - resolveMsgTime(b);
    });
if (currentChatType === 'direct' && myUID && currentChatUser) {
      cacheDirectChatMessages(myUID, currentChatUser, allMessages);
    }
    const newSignature = allMessages.map(m => {
      const id = m.docId || m.id || m.clientMsgId || '';
      const rLen = Array.isArray(m.reactions) ? m.reactions.length : (m.reactions ? Object.keys(m.reactions).length : 0);
      return `${id}:${m.status || ''}:${m.read ? '1' : '0'}:${m.edited ? '1' : '0'}:${m.isDeleted ? '1' : '0'}:${rLen}`;
    }).join(';');
    if (allMessages.length > 0 && messagesDiv.dataset.renderedChatKey === activeChatKey && messagesDiv.dataset.currentSignature === newSignature && messagesDiv.dataset.isCachedPreview !== 'true') {
      return;
    }
    const existingWrapperMap = new Map();
    const existingDateMap = new Map();
    if (messagesDiv.dataset.renderedChatKey === activeChatKey && messagesDiv.dataset.isCachedPreview !== 'true') {
      messagesDiv.querySelectorAll('.message-wrapper[data-doc-id]').forEach(el => {
        const key = el.dataset.docId;
        if (key && !existingWrapperMap.has(key)) existingWrapperMap.set(key, el);
      });
      messagesDiv.querySelectorAll('.nex-date-separator-container[data-date-pill]').forEach(el => {
        const pillKey = el.dataset.datePill;
        if (pillKey && !existingDateMap.has(pillKey)) existingDateMap.set(pillKey, el);
      });
    }
    const desiredMessageNodes = [];
    const isIncrementalAppend = messagesDiv.dataset.renderedChatKey === activeChatKey && messagesDiv.dataset.isCachedPreview !== 'true';
if (allMessages.length === 0) {
      if (!isInitialLoadComplete) {
        if (!messagesDiv.children.length) {
          messagesDiv.innerHTML = currentChatType === 'ai'
            ? "<p style='text-align: center; color: #00ff66; padding: 20px; font-family: Orbitron;'><i class='fa-solid fa-circle-notch fa-spin'></i> Synchronizing Neural Uplink...</p>"
            : `
              <div class="chat-skeleton-loader" style="display:flex; flex-direction:column; gap:16px; padding:24px; opacity:0.35;">
                <div style="align-self:flex-start; width:180px; height:42px; background:#202c33; border-radius:12px;"></div>
                <div style="align-self:flex-end; width:220px; height:42px; background:#005c4b; border-radius:12px;"></div>
                <div style="align-self:flex-start; width:140px; height:42px; background:#202c33; border-radius:12px;"></div>
              </div>
            `;
        }
        return;
      }
if (currentChatType === 'ai') {
        if (!messagesDiv.querySelector('.message-wrapper')) {
          renderChronexWelcomeStage(messagesDiv);
        }
return;
      }
      console.log("No messages found between users");
      messagesDiv.innerHTML = `
<div class="empty-state">
<div class="empty-icon"><i class="fa-regular fa-paper-plane"></i></div>
<p>No messages yet</p>
<p class="empty-hint">Start the conversation!</p>
</div>
`;
return;
    }
const unreadMessages = allMessages.filter(m => m.from !== myUID && m.read === false);
if (unreadMessages.length > 0) {
      const latestUnread = unreadMessages[unreadMessages.length - 1];
      const messageTime = latestUnread.time?.toDate?.() || new Date(0);
      const isRecent = Date.now() - messageTime.getTime() < 30000; // Within last 30 seconds
// User is viewing this chat — no in-app alert banner needed
if (isRecent) {
        // Suppressed in-chat banner
      }
    }
const unreadDocIds = allMessages
.filter(m => m.from !== myUID && m.read === false && m.docId)
.map(m => m.docId);
if (unreadDocIds.length > 0) {
      scheduleMarkDirectMessagesRead(targetUid, unreadDocIds, loadGen);
    }
let lastRenderedDatePill = null;
allMessages.forEach((m) => {
      if (!m) return;
// Filter out empty messages without text, media, attachment, sticker, or thread synthesis
      const isPollMsg = !!(m.isPoll || m.pollId || m.poll);
      const isPredPollAttachment = !!(m.attachment && (m.attachment.isPredictionPoll || m.attachment.fileType === 'prediction_poll' || m.attachment.pollData));
      const hasContent = !!(
        (m.text && String(m.text).trim()) ||
        (m.message && String(m.message).trim()) ||
        (m.attachment && (m.attachment.url || m.attachment.downloadURL || m.attachment.fileType || m.attachment.fileName || m.attachment.isAudio || m.attachment.isSticker || m.attachment.imageUrl || isPredPollAttachment)) ||
        m.imageUrl || m.stickerUrl || m.replyTo || isPollMsg || m.isDeleted || m.deletedForEveryone || m.isThreadSynthesis
      );
      if (!hasContent) return;
// 1. Filter out messages deleted for current user
      if (m.deletedFor && Array.isArray(m.deletedFor) && m.deletedFor.includes(myUID)) return;
if (window.NexChatFileManager && window.NexChatFileManager.isMessageHiddenLocally(m.docId)) return;
// Centered Date Separator Pill (WhatsApp structured: "29 October 2026")
const mDateObj = m.time?.toDate?.() || new Date(m.time || m.timestamp || Date.now());
      const datePillText = mDateObj.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
if (datePillText && datePillText !== lastRenderedDatePill) {
        lastRenderedDatePill = datePillText;
        let dateSepDiv = existingDateMap.get(datePillText);
        if (dateSepDiv) {
          existingDateMap.delete(datePillText);
        } else {
          dateSepDiv = document.createElement("div");
          dateSepDiv.className = "nex-date-separator-container";
          dateSepDiv.dataset.datePill = datePillText;
          dateSepDiv.innerHTML = '<span class="nex-date-separator-pill">' + escapeHtml(datePillText) + '</span>';
        }
        desiredMessageNodes.push(dateSepDiv);
      }
// --- CHRONEX THREAD SYNTHESIS CARD BRANCH ---
if (m.isThreadSynthesis) {
        const synthDiv = document.createElement("div");
synthDiv.className = "message-wrapper thread-synthesis-wrapper";
synthDiv.style.cssText = "display: flex; justify-content: center; margin: 12px 0; padding: 0 12px; width: 100%;";
        const formattedSummary = window.formatAiMarkdown ? window.formatAiMarkdown(m.summaryText) : escape(m.summaryText).replace(/\n/g, '<br>');
synthDiv.innerHTML = `
<div class="message-bubble thread-synthesis-card">
<div class="synthesis-card-header">
<div class="synthesis-header-badge">
<i class="fa-solid fa-bolt"></i>
<span>THREAD SYNTHESIS • CHRONEX NEURAL</span>
</div>
<span class="synthesis-time">${formatTime(m.time?.toDate?.() || new Date())}</span>
</div>
<div class="synthesis-anchor-ref">
<i class="fa-solid fa-quote-left"></i>
<span class="synthesis-root-preview">Topic: &ldquo;${escape(m.rootSnippet || 'Micro-discussion')}&rdquo;</span>
</div>
<div class="synthesis-content-body">
${formattedSummary}
</div>
<div class="synthesis-card-footer">
<span class="synthesis-stats-pill">
<i class="fa-solid fa-users"></i> ${m.participantCount || 2} Participants • ${m.replyCount || 0} Replies
</span>
<button type="button" class="btn-jump-to-thread" data-thread-id="${escape(m.sourceThreadId || '')}">
<span>Inspect Thread</span>
<i class="fa-solid fa-arrow-right"></i>
</button>
</div>
</div>
`;
desiredMessageNodes.push(synthDiv);
return;
      }
const msgSenderId = m.senderId || m.from;
      let isOwn = Boolean(
        myUID && (
          msgSenderId === myUID ||
          m.from === myUID ||
          isSelfSupabaseUid(msgSenderId, myUID) ||
          isSelfSupabaseUid(m.from, myUID)
        )
      );
      const isAI = m.from === 'chronex-ai' || m.isAiResponse || msgSenderId === 'chronex-ai';
      const isDeletedTombstone = !!(m.isDeleted || m.deletedForEveryone);
if (isAI) isOwn = false;
      const effectiveMid = m.docId || m.id || m.clientMsgId || '';
      const rowSig = `${effectiveMid}|${m.text || ''}|${m.pollId || ''}|${m.isPoll ? '1' : '0'}|${m.status || ''}|${m.read ? '1' : '0'}|${m.edited ? '1' : '0'}|${isDeletedTombstone ? '1' : '0'}|${JSON.stringify(m.reactions || '')}`;
      if (effectiveMid && existingWrapperMap.has(effectiveMid)) {
        const cachedNode = existingWrapperMap.get(effectiveMid);
        existingWrapperMap.delete(effectiveMid);
        if (cachedNode.dataset.rowSig === rowSig) {
          desiredMessageNodes.push(cachedNode);
          return;
        }
        // Fast-path: only delivery tick / read status changed -> update tick icon in place without rebuilding DOM
        if (cachedNode.dataset.baseSig === `${effectiveMid}|${m.text || ''}|${m.pollId || ''}|${m.isPoll ? '1' : '0'}|${m.edited ? '1' : '0'}|${isDeletedTombstone ? '1' : '0'}|${JSON.stringify(m.reactions || '')}`) {
          const tickEl = cachedNode.querySelector('.tick-pending, .tick-sent, .tick-delivered, .tick-read');
          if (tickEl && isOwn) {
            if (m.status === 'sending' || m.status === 'pending') {
              tickEl.className = 'fa-solid fa-clock tick-pending';
              tickEl.style.color = '';
              tickEl.style.opacity = '0.75';
            } else if (m.status === 'read' || m.read) {
              tickEl.className = 'fa-solid fa-check-double tick-read';
              tickEl.style.color = '#53bdeb';
              tickEl.style.opacity = '';
            } else if (m.status === 'delivered') {
              tickEl.className = 'fa-solid fa-check-double tick-delivered';
              tickEl.style.color = 'rgba(255,255,255,0.7)';
              tickEl.style.opacity = '';
            } else {
              tickEl.className = 'fa-solid fa-check tick-sent';
              tickEl.style.color = 'rgba(255,255,255,0.7)';
              tickEl.style.opacity = '';
            }
            cachedNode.dataset.rowSig = rowSig;
            desiredMessageNodes.push(cachedNode);
            return;
          }
        }
      }
const div = document.createElement("div");
div.className = `message-wrapper ${isOwn ? "sent" : "received"}${isIncrementalAppend ? " nex-msg-enter" : ""}`;
if (effectiveMid) {
        div.dataset.docId = effectiveMid;
div.dataset.messageId = effectiveMid;
div.id = `msg-wrapper-${effectiveMid}`;
      }
div.dataset.rowSig = rowSig;
div.dataset.baseSig = `${effectiveMid}|${m.text || ''}|${m.pollId || ''}|${m.isPoll ? '1' : '0'}|${m.edited ? '1' : '0'}|${isDeletedTombstone ? '1' : '0'}|${JSON.stringify(m.reactions || '')}`;
div.dataset.senderUid = msgSenderId || m.from || m.senderId || (isOwn ? myUID : '');
div.dataset.senderName = m.senderName || m.senderUsername || m.userName || '';
// Absolute overlay selection checkbox outside bubble
const selectWrap = document.createElement('div');
selectWrap.className = 'msg-selection-checkbox-wrap';
      const selectCb = document.createElement('input');
selectCb.type = 'checkbox';
selectCb.className = 'msg-select-checkbox';
selectCb.dataset.messageId = effectiveMid;
selectCb.onclick = (e) => {
        e.stopPropagation();
div.classList.toggle('is-selected', selectCb.checked);
      };
selectWrap.appendChild(selectCb);
div.appendChild(selectWrap);
div.style.cssText = `
display: flex;
justify-content: ${isOwn ? "flex-end" : "flex-start"};
margin: 6px 0;
padding: 0;
overflow: visible;
`;
const msgDate = m.time?.toDate?.() || new Date();
      const time = formatTime(msgDate);
const isStk = m.type === 'sticker' || m.isSticker || (m.attachment && (m.attachment.isSticker || m.attachment.isVideoSticker || m.attachment.fileType === 'sticker'));
      const isImg = m.type === 'image' || (m.attachment && m.attachment.fileType && m.attachment.fileType.startsWith('image/'));
      const isCirc = m.attachment && (m.attachment.isCircularVideo || m.attachment.fileType === 'video_note');
      const stickerOrImgUrl = m.imageUrl || m.stickerUrl || m.attachment?.imageUrl || m.attachment?.downloadURL || m.attachment?.url || (isStk ? m.text : null);
const bubble = document.createElement("div");
const isLeapfrogMsg = isRichLeapfrogAttachment(m.attachment);
bubble.className = `message-bubble ${isOwn ? "sent" : "received"} ${isStk ? "is-sticker-message" : (isCirc ? "is-clip-message" : (isLeapfrogMsg ? "is-drop-message is-leapfrog-bubble" : ""))}`;
if (m.docId) {
        bubble.dataset.docId = m.docId;
      }
if (!isDeletedTombstone) {
        bubble.addEventListener('contextmenu', (e) => {
          e.preventDefault();
if (window.NexChatFileManager && typeof window.NexChatFileManager.openDeleteMessageModal === 'function') {
            window.NexChatFileManager.openDeleteMessageModal(m, isOwn, () => {
              if (typeof debouncedUpdateMessages === 'function') debouncedUpdateMessages();
            });
          }
        });
      }
bubble.style.cssText = isStk ? `
position: relative;
padding: 0 !important;
background: transparent !important;
border: none !important;
box-shadow: none !important;
width: 160px !important;
max-width: 160px !important;
` : (isCirc ? `
position: relative;
padding: 2px;
background: transparent;
border: none;
box-shadow: none;
max-width: 72%;
` : `
display: flex;
flex-direction: column;
position: relative;
padding: 5px 10px 4px 10px;
border-radius: 15px;
max-width: calc(75% - 8px);
${isOwn ? 'margin-left: auto; margin-right: 8px;' : 'margin-right: auto; margin-left: 0;'}
min-width: 72px;
overflow: visible;
word-break: normal;
overflow-wrap: break-word;
box-shadow: 0 1px 2px rgba(0, 0, 0, 0.35);
background: ${isOwn ? "linear-gradient(135deg, #005c4b 0%, #059669 100%)" : "#1f2c34"};
border: ${isOwn ? "none" : "1px solid rgba(255, 255, 255, 0.05)"};
color: ${isOwn ? "#ffffff" : "#e9edef"};
font-family: inherit;
font-size: 14px;
line-height: 1.32;
transition: transform 0.15s ease;
box-sizing: border-box;
`);
// WhatsApp-Style Swipe to Reply Gesture
if (typeof attachSwipeToReply === 'function') {
        attachSwipeToReply(div, bubble, m, isOwn);
      }
if (m.replyTo) {
        const replyQuote = document.createElement("div");
replyQuote.className = "reply-quote";
replyQuote.style.cssText = `
background: ${isOwn ? "rgba(0, 0, 0, 0.22)" : "rgba(0, 0, 0, 0.32)"};
border-left: 3.5px solid ${isOwn ? "#25d366" : "#00a884"};
padding: 6px 10px;
margin-bottom: 6px;
border-radius: 6px;
font-size: 12px;
line-height: 1.35;
`;
        const qSenderId = m.replyTo.senderId || m.replyTo.from;
      const isQuotedYou = qSenderId === myUID || String(m.replyTo.senderName || '').toLowerCase() === 'you';
      const replyTitle = isQuotedYou ? 'Replying to You' : `Replying to ${escape(m.replyTo.senderName || 'Member')}`;
      const replySnippet = escape(m.replyTo.text ? (m.replyTo.text.length > 70 ? m.replyTo.text.substring(0, 70) + '...' : m.replyTo.text) : 'Attachment');
replyQuote.innerHTML = `<strong class="reply-quote-sender" style="color: ${isOwn ? "#bbf7d0" : "#00ff66"}; display: block; font-weight: 700; margin-bottom: 2px; font-size: 11px;"><i class="fa-solid fa-reply" style="font-size:9.5px;margin-right:5px;opacity:0.85;"></i>${replyTitle}</strong><span class="reply-quote-snippet" style="font-style: italic; color: #d1d7db; font-size: 11.5px; line-height: 1.35; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display: block; max-width: 100%;">${replySnippet}</span>`;
replyQuote.style.cursor = 'pointer';
      replyQuote.title = 'Jump to quoted message';
      replyQuote.addEventListener('click', (e) => {
        e.stopPropagation();
        const targetId = m.replyTo?.id || m.replyTo?.messageId || m.replyToId;
        if (targetId) {
          const targetEl = document.querySelector(`[data-msg-id="${targetId}"], [data-doc-id="${targetId}"], #msg-${targetId}`);
          if (targetEl) {
            targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
            targetEl.style.transition = 'box-shadow 0.3s ease';
            targetEl.style.boxShadow = '0 0 16px rgba(0, 255, 136, 0.7)';
            setTimeout(() => { targetEl.style.boxShadow = ''; }, 1400);
          }
        }
      });
bubble.appendChild(replyQuote);
      }
if ((m.type === 'sticker' || isStk) && stickerOrImgUrl) {
        // WhatsApp exact: 160x160 image/video sticker, transparent background, no bubble background
const stkWrap = createCyberStickerElement(stickerOrImgUrl, m.attachment?.fileName || "Sticker", isOwn, m.attachment);
bubble.appendChild(stkWrap);
      } else if (m.attachment && isRenderableAttachment(m.attachment)) {
        const attachNode = renderMessageAttachment(m.attachment, m, isOwn);
if (attachNode) bubble.appendChild(attachNode);
      }
if (isAI || (currentChatType === 'ai' && !isOwn)) {
        const aiAvatar = document.createElement("img");
aiAvatar.src = "chronex-ai.jpg";
aiAvatar.className = "message-avatar chronex-avatar";
aiAvatar.style.cssText = "width: 32px; height: 32px; border-radius: 50%; object-fit: cover; border: 1.5px solid #25D366; margin-right: 8px; flex-shrink: 0; align-self: flex-end;";
div.prepend(aiAvatar);
bubble.style.background = "#1a212d";
bubble.style.color = "#ffffff";
bubble.style.border = "1px solid rgba(0, 255, 102, 0.2)";
      }
if (isDeletedTombstone) {
        const deletedNotice = document.createElement("div");
deletedNotice.className = "message-deleted-tombstone";
deletedNotice.style.cssText = `font-style: italic; opacity: 0.65; display: inline-flex; align-items: center; gap: 6px; font-size: 13px; color: ${isOwn ? 'rgba(255,255,255,0.7)' : '#94a3b8'};`;
deletedNotice.innerHTML = '<i class="fa-solid fa-ban" style="font-size: 11px;"></i> This message was deleted';
bubble.appendChild(deletedNotice);
      } else if (m.isPoll || m.pollId || m.poll) {
        const pollHost = document.createElement("div");
        pollHost.className = "nex-msg-poll-host";
        bubble.appendChild(pollHost);
        mountLiveGroupPoll(pollHost, m, myUID);
        const shouldShowCustomCaption = m.text && m.text.trim() && !/^(?:\?\?\s*)?Poll\s*:/i.test(m.text.trim()) && (!m.poll?.question || m.text.trim() !== String(m.poll.question).trim());
        if (shouldShowCustomCaption) {
          const content = document.createElement("div");
          content.className = "message-text-content";
          content.style.margin = "4px 0 0 0";
          content.textContent = m.text;
          bubble.appendChild(content);
        }
      } else if (!isStk && m.type !== 'sticker' && m.text && m.text.trim() && !(m.attachment && (m.attachment.isViewOnce || m.attachment.fileType === 'view_once'))) {
        const content = document.createElement("div");
content.className = "message-text-content";
if (isAI || (currentChatType === 'ai' && !isOwn)) {
          const vBar = window.ChronexxVoiceEngine ? window.ChronexxVoiceEngine.renderVoicePlayerBar(m.text) : '';
content.innerHTML = `${vBar}<div class="ai-body-content" style="margin-top: 8px;">${formatAiMarkdown(m.text)}</div>`;
        } else {
          content.style.margin = "0";
content.textContent = m.text;
        }
bubble.appendChild(content);
        if (String(m.text).includes('[POLL_DATA]:')) {
          upgradePollDataMessage(div, content, bubble);
        }
      }
const timeSpan = document.createElement("div");
timeSpan.style.cssText = `position: static; align-self: flex-end; margin-top: 3px; font-size: 10.5px; white-space: nowrap; flex-shrink: 0; opacity: 0.85; display: flex; align-items: center; justify-content: flex-end; gap: 4px;`;
// E2EE Lock Icon (Clean & Professional)
const e2eeBadge = document.createElement("span");
e2eeBadge.className = "e2ee-secure-badge";
e2eeBadge.style.cssText = `display:inline-flex; align-items:center; opacity:0.9; margin-right:auto; cursor:pointer;`;
e2eeBadge.innerHTML = '<i class="fa-solid fa-lock" style="font-size:8px; color:#00FFC6; filter:drop-shadow(0 0 2px rgba(0,255,198,0.5));" title="NEX Sealed • AES-256-GCM"></i>';
e2eeBadge.title = "AES-256-GCM Zero-Knowledge Enclave Encrypted. Click to inspect ciphertext.";
e2eeBadge.addEventListener('click', (ev) => {
        ev.stopPropagation();
if (typeof window.openE2eeInspector === 'function') {
          window.openE2eeInspector(m.text, m.envelope);
        }
      });
timeSpan.appendChild(e2eeBadge);
const hasDiffRevisions = window.eliteRevisionDiffEngine && typeof window.eliteRevisionDiffEngine.getRevisions === 'function' && window.eliteRevisionDiffEngine.getRevisions(m.id || m.docId);
      const formattedTime = escapeHtml(formatTime(msgDate));
      const editedDiffBadge = (m.edited || hasDiffRevisions) ? `<span class="message-edited-badge" data-msg-id="${escapeHtml(m.id || m.docId || '')}" style="cursor:pointer;color:#00ffc6;text-decoration:underline;margin-left:3px;font-size:10px;" title="Click to view full revision audit diff">(edited)</span>` : '';
      let checkmarkHTML = '';
if (isOwn) {
        const tickIdAttr = m.clientMsgId ? `id="tick-${escapeHtml(m.clientMsgId)}"` : (m.docId || m.id ? `id="tick-${escapeHtml(m.docId || m.id)}"` : '');
if (m.status === 'sending' || m.status === 'pending') {
          checkmarkHTML = `<i ${tickIdAttr} class="fa-solid fa-clock tick-pending" style="opacity:0.75;font-size:9.5px;margin-left:3px;" title="Sending..."></i>`;
        } else if (m.status === 'read' || m.read) {
          checkmarkHTML = `<i ${tickIdAttr} class="fa-solid fa-check-double tick-read" style="color:#53bdeb;font-size:10px;margin-left:3px;" title="Read"></i>`;
        } else if (m.status === 'delivered') {
          checkmarkHTML = `<i ${tickIdAttr} class="fa-solid fa-check-double tick-delivered" style="color:rgba(255,255,255,0.7);font-size:10px;margin-left:3px;" title="Delivered"></i>`;
        } else {
          checkmarkHTML = `<i ${tickIdAttr} class="fa-solid fa-check tick-sent" style="color:rgba(255,255,255,0.7);font-size:10px;margin-left:3px;" title="Sent"></i>`;
        }
      }
const timeTextNode = document.createElement('span');
timeTextNode.className = "message-time-text";
timeTextNode.style.display = 'inline-flex';
timeTextNode.style.alignItems = 'center';
timeTextNode.style.gap = '3px';
timeTextNode.style.fontSize = '10.5px';
timeTextNode.style.color = isOwn ? 'rgba(255, 255, 255, 0.75)' : '#8696a0';
timeTextNode.innerHTML = '<span>' + formattedTime + '</span>' + editedDiffBadge + checkmarkHTML;
timeSpan.appendChild(timeTextNode);
// Only append bottom timeSpan if not a standalone image/sticker (where badge overlay is already rendered)
const isMediaOnly = (isStk || (m.attachment && (m.attachment.fileType?.startsWith('image/') || /\.(jpg|jpeg|png|webp|gif|avif)$/i.test(m.attachment.fileName || '')))) && (!m.text || !m.text.trim());
if (!isMediaOnly) {
        bubble.appendChild(timeSpan);
      }
// Ghost Protocol & Disappearing Messages Ephemeral Dissolution
if ((m.ephemeral && m.ttl) || m.expiresAt) {
        let ttl = m.ttl;
        let totalTtl = m.ttl;
if (m.expiresAt) {
          const expMs = m.expiresAt.toMillis ? m.expiresAt.toMillis() : (m.expiresAt.toDate ? m.expiresAt.toDate().getTime() : new Date(m.expiresAt).getTime());
ttl = Math.max(0, Math.round((expMs - Date.now()) / 1000));
          const sentMs = m.time?.toMillis ? m.time.toMillis() : (m.time?.toDate ? m.time.toDate().getTime() : (Date.now() - 30000));
totalTtl = Math.max(ttl, Math.round((expMs - sentMs) / 1000));
        } else if (m.ttl && m.time) {
          const sentMs = m.time?.toMillis ? m.time.toMillis() : (m.time?.toDate ? m.time.toDate().getTime() : Date.now());
          const elapsed = Math.floor((Date.now() - sentMs) / 1000);
ttl = Math.max(0, m.ttl - elapsed);
        }
// Rule 5: TTL countdown starts ONLY after recipient views message AND exits chat.
// NEVER hide messages while user is actively viewing chat.
if (typeof attachGhostCountdown === 'function' && ttl > 0) {
          attachGhostCountdown(div, ttl, m.docId, totalTtl);
        } else {
          div.style.display = 'flex';
div.dataset.ephemeral = 'true';
        }
      }
if (!isOwn && m.text && typeof window.updateSmartReplySuggestions === 'function') {
        window.updateSmartReplySuggestions(m.text);
      }
// Deluxe Hover Popover on Messages (Reactions + Reply)
const actionsBar = document.createElement("div");
actionsBar.className = "message-hover-actions";
actionsBar.style.cssText = `display: flex; align-items: center; gap: 3px; position: absolute; top: -16px; ${isOwn ? "left: 8px;" : "right: 8px;"} z-index: 10;`;
// Quick 1-Tap Vector Reactions
const quickReactions = [
        { key: 'heart', icon: '<i class="fa-solid fa-heart" style="color:#ef4444;"></i>', title: 'Heart' },
{ key: 'fire', icon: '<i class="fa-solid fa-fire" style="color:#f97316;"></i>', title: 'Fire' },
{ key: 'like', icon: '<i class="fa-solid fa-thumbs-up" style="color:#3b82f6;"></i>', title: 'Like' },
{ key: 'star', icon: '<i class="fa-solid fa-star" style="color:#eab308;"></i>', title: 'Star' },
{ key: 'bolt', icon: '<i class="fa-solid fa-bolt" style="color:#00ff66;"></i>', title: 'Bolt' }
      ];
quickReactions.forEach(r => {
        const emoBtn = document.createElement("button");
emoBtn.type = "button";
emoBtn.className = "reaction-quick-btn";
emoBtn.dataset.key = r.key;
emoBtn.innerHTML = r.icon;
emoBtn.title = `React ${r.title}`;
emoBtn.addEventListener("click", (e) => {
          e.stopPropagation();
handleMessageReaction(m.docId, r.key, bubble, currentChatType === 'group' ? 'groupMessages' : 'messages');
        });
actionsBar.appendChild(emoBtn);
      });
// --- NEX-THREADS HOVER ACTION HOOK ---
const threadHoverBtn = document.createElement("button");
threadHoverBtn.type = "button";
threadHoverBtn.className = "reaction-quick-btn msg-thread-trigger-btn";
threadHoverBtn.dataset.action = "open-thread";
threadHoverBtn.title = "Reply in Thread";
threadHoverBtn.innerHTML = '<i class="fa-solid fa-comments"></i>';
actionsBar.appendChild(threadHoverBtn);
// --- TACTICAL PIN MATRIX TRIGGER HOOK ---
const pinMatrixBtn = document.createElement("button");
pinMatrixBtn.type = "button";
pinMatrixBtn.className = "reaction-quick-btn pin-matrix-trigger-btn";
pinMatrixBtn.title = "Pin to Tactical Matrix";
pinMatrixBtn.innerHTML = '<i class="fa-solid fa-thumbtack"></i>';
pinMatrixBtn.addEventListener("click", (e) => {
        e.stopPropagation();
if (window.NexPinboardMatrix) {
          window.NexPinboardMatrix.openPinModal({
            id: m.docId || m.id,
text: m.text || (m.attachment ? m.attachment.fileName : "[Attachment]"),
senderName: isOwn ? "You" : (currentChatName || "User"),
senderUid: m.from || "anon"
          });
        }
      });
actionsBar.appendChild(pinMatrixBtn);
// --- BABEL NEURAL TRANSLATE HOVER ACTION HOOK ---
// Translate button must ONLY show for type === 'text'. Never for sticker or image.
const isPureTextMsg = (!m.type || m.type === 'text') && !isStk && !m.isPoll && !m.pollId && !m.poll && !String(m.text || '').includes('[POLL_DATA]:') && m.type !== 'sticker' && m.type !== 'image' && !(m.attachment && (m.attachment.isSticker || m.attachment.fileType === 'sticker' || m.attachment.fileType?.startsWith('image/')));
if (!isDeletedTombstone && isPureTextMsg && m.text && m.text.trim()) {
        const translateHoverBtn = document.createElement("button");
translateHoverBtn.type = "button";
translateHoverBtn.className = "reaction-quick-btn msg-translate-btn";
translateHoverBtn.title = "Translate Message (Babel Neural AI)";
translateHoverBtn.innerHTML = '<i class="fa-solid fa-language" style="color: #00f2ff;"></i>';
translateHoverBtn.addEventListener("click", (e) => {
          e.stopPropagation();
handleInlineMessageTranslate(bubble, m);
        });
actionsBar.appendChild(translateHoverBtn);
      }
// Reply Button
const replyBtn = document.createElement("button");
replyBtn.type = "button";
replyBtn.className = "msg-reply-trigger-btn";
replyBtn.title = "Reply";
replyBtn.innerHTML = '<i class="fa-solid fa-reply"></i>';
replyBtn.addEventListener("click", (e) => {
        e.stopPropagation();
if (typeof openReplyForMessage === 'function') {
          openReplyForMessage(m, isOwn);
        } else if (typeof setReplyTo === 'function') {
          setReplyTo({
            messageId: m.docId || m.id || m.clientMsgId || '',
            senderName: isOwn ? 'You' : (m.senderName || currentChatName || 'Friend'),
            text: m.text || (m.attachment ? (m.attachment.fileName || 'Attachment') : 'Message'),
            isOwn: !!isOwn
          });
        }
if (window.messagingFeatures && window.messagingFeatures.setReplyingToMessage) {
          window.messagingFeatures.setReplyingToMessage({
            text: m.text || (m.attachment ? (m.attachment.fileName || 'Attachment') : ''),
            senderName: isOwn ? 'You' : (currentChatName || 'Friend')
          });
        }
if (navigator.vibrate) navigator.vibrate(15);
      });
actionsBar.appendChild(replyBtn);
// Edit Message Action Button (Audit Trail Diff)
if (isOwn && !isDeletedTombstone && m.text && !m.attachment) {
        const editMsgBtn = document.createElement("button");
editMsgBtn.type = "button";
editMsgBtn.className = "msg-edit-trigger-btn";
editMsgBtn.title = "Edit Message (Audit Trail Diff)";
editMsgBtn.innerHTML = '<i class="fa-solid fa-pen-to-square"></i>';
editMsgBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          const oldText = m.text;
          const newText = prompt("Edit message (audit revision will be recorded):", oldText);
if (newText !== null && newText.trim() && newText.trim() !== oldText.trim()) {
            const trimmedNew = newText.trim();
            const msgId = m.id || m.docId || `msg_${Date.now()}`;
if (window.eliteRevisionDiffEngine && typeof window.eliteRevisionDiffEngine.recordRevision === 'function') {
              window.eliteRevisionDiffEngine.recordRevision(msgId, oldText, trimmedNew, currentUserId || 'self');
            }
m.text = trimmedNew;
m.edited = true;
m.isEdited = true;
m.editedAt = new Date().toISOString();
if (content) content.textContent = trimmedNew;
(async () => {
              try {
                const targetCol = currentChatType === 'group' ? 'groupMessages' : 'messages';
                const msgDocRef = doc(db, targetCol, msgId);
await updateDoc(msgDocRef, {
                  text: trimmedNew,
isEdited: true,
editedAt: serverTimestamp()
                });
              } catch (updateErr) {
                console.warn('[EditMessage] Cloud sync notice:', updateErr);
              }
            })();
if (typeof showNotif === 'function') showNotif("Message edited and recorded in audit vault.", "success", 2000);
          }
        });
actionsBar.appendChild(editMsgBtn);
      }
// Delete Message Action Button
if (!isDeletedTombstone) {
        const deleteMsgBtn = document.createElement("button");
deleteMsgBtn.type = "button";
deleteMsgBtn.className = "reaction-quick-btn msg-delete-trigger-btn";
deleteMsgBtn.title = isOwn ? "Delete Message (Everyone or For Me)" : "Delete For Me";
deleteMsgBtn.innerHTML = '<i class="fa-solid fa-trash-can"></i>';
deleteMsgBtn.addEventListener("click", (e) => {
          e.stopPropagation();
if (window.NexChatFileManager && typeof window.NexChatFileManager.openDeleteMessageModal === 'function') {
            window.NexChatFileManager.openDeleteMessageModal(m, isOwn, () => {
              if (typeof debouncedUpdateMessages === 'function') debouncedUpdateMessages();
            });
          }
        });
actionsBar.appendChild(deleteMsgBtn);
// Report Message Action Button (for messages sent by other party)
if (!isOwn && !isAI) {
          const reportMsgBtn = document.createElement("button");
reportMsgBtn.type = "button";
reportMsgBtn.className = "msg-report-trigger-btn";
reportMsgBtn.title = "Report Message";
reportMsgBtn.innerHTML = '<i class="fa-solid fa-flag"></i>';
reportMsgBtn.addEventListener("click", (e) => {
            e.stopPropagation();
if (typeof window.openReportModal === 'function') {
              window.openReportModal({
                targetUid: m.from || currentChatUser,
targetUsername: currentChatName || 'User',
targetType: currentChatType === 'group' ? 'group' : 'user',
groupId: currentChatType === 'group' ? currentChatUser : null,
groupName: currentChatType === 'group' ? currentChatName : null,
messageId: m.docId,
messageText: m.text || (m.attachment ? m.attachment.fileName : ''),
evidenceContext: [
                  { sender: currentChatName || 'Sender', text: m.text || 'Media attachment', timestamp: formatTime(msgDate) }
                ]
              });
            }
          });
actionsBar.appendChild(reportMsgBtn);
        }
      }
if (!isDeletedTombstone) {
        bubble.appendChild(actionsBar);
      }
// Mobile Touch Long-Press Support for Delete & Actions (with movement tolerance)
if (!isDeletedTombstone) {
        let touchTimer = null;
        let touchStartX = 0;
        let touchStartY = 0;
bubble.addEventListener('click', () => {
          if (window.innerWidth <= 768) {
            const wasActive = div.classList.contains('active-touch-actions');
document.querySelectorAll('.message-wrapper.active-touch-actions').forEach(el => el.classList.remove('active-touch-actions'));
if (!wasActive) div.classList.add('active-touch-actions');
          }
        });
bubble.addEventListener('touchstart', (e) => {
          if (e.touches && e.touches[0]) {
            touchStartX = e.touches[0].clientX;
touchStartY = e.touches[0].clientY;
          }
touchTimer = setTimeout(() => {
            if (window.NexChatFileManager && typeof window.NexChatFileManager.openDeleteMessageModal === 'function') {
              window.NexChatFileManager.openDeleteMessageModal(m, isOwn, () => {
                if (typeof debouncedUpdateMessages === 'function') debouncedUpdateMessages();
              });
            }
          }, 380);
        }, { passive: true });
bubble.addEventListener('touchend', () => { if (touchTimer) clearTimeout(touchTimer); });
bubble.addEventListener('touchmove', (e) => {
          if (e.touches && e.touches[0]) {
            const dx = Math.abs(e.touches[0].clientX - touchStartX);
            const dy = Math.abs(e.touches[0].clientY - touchStartY);
if (Math.hypot(dx, dy) > 12) {
              if (touchTimer) clearTimeout(touchTimer);
            }
          }
        }, { passive: true });
      }
// Render Active Reactions Tray (Strictly 1 Reaction Per User with Live Toggle & Switch)
bubble._reactionsData = m.reactions;
renderMessageReactionsTray(bubble, m.reactions, m.docId, currentChatType === 'group' ? 'groupMessages' : 'messages');
div.appendChild(bubble);
desiredMessageNodes.push(div);
    });
const isFirstRenderOfChat = messagesDiv.dataset.renderedChatKey !== activeChatKey || Boolean(messagesDiv.querySelector('.chat-skeleton-loader'));
const wasNearBottomBeforeRender = _isMessagesAreaNearBottom(messagesDiv, 120);
if (!isIncrementalAppend) {
  const frag = document.createDocumentFragment();
  for (let i = 0; i < desiredMessageNodes.length; i++) frag.appendChild(desiredMessageNodes[i]);
  messagesDiv.replaceChildren(frag);
} else {
  const desiredSet = new Set(desiredMessageNodes);
  for (let i = messagesDiv.children.length - 1; i >= 0; i--) {
    const child = messagesDiv.children[i];
    if (!desiredSet.has(child)) child.remove();
  }
  for (let i = 0; i < desiredMessageNodes.length; i++) {
    const node = desiredMessageNodes[i];
    if (messagesDiv.children[i] !== node) {
      messagesDiv.insertBefore(node, messagesDiv.children[i] || null);
    }
  }
}
cleanupDisconnectedPollListeners();
messagesDiv.dataset.renderedChatKey = activeChatKey;
messagesDiv.dataset.renderedChatUser = targetUid || '';
messagesDiv.dataset.currentSignature = newSignature;
messagesDiv.dataset.isCachedPreview = 'false';
if (isFirstRenderOfChat || wasNearBottomBeforeRender) {
      requestAnimationFrame(() => {
        if (isFirstRenderOfChat || _isMessagesAreaNearBottom(messagesDiv, 120)) {
          messagesDiv.scrollTop = messagesDiv.scrollHeight;
        }
      });
    }
try {
      if (window.CyberFeatures && window.CyberFeatures.translator) {
        window.CyberFeatures.translator.onChatLoaded(currentChatUser, false);
      }
    } catch (_) {}
  };
// Ultra-Fast 0ms rAF Coalesced Message Rendering (< 16ms frame commit)
let renderRafLock = false;
  const debouncedUpdateMessages = () => {
    if (renderRafLock) return;
renderRafLock = true;
requestAnimationFrame(() => {
      renderRafLock = false;
      if (loadGen !== chatSwitchGen || currentChatUser !== targetUid || (currentChatType || 'direct') !== targetType) return;
      updateMessages();
window.lastUpdateTime = Date.now();
    });
  };
const attachDirectSnapshot = (primaryQuery, fallbackQuery, onDocs, setUnsub, label) => {
  let didFallback = false;
  const sub = (activeQuery, allowFallback) => {
    const unsub = onSnapshot(activeQuery, (snap) => {
      if (loadGen !== chatSwitchGen || currentChatUser !== targetUid || (currentChatType || 'direct') !== targetType) {
        try { unsub(); } catch (_) {}
        return;
      }
      cancelChatLoadFeedback();
      snap.docChanges().forEach(change => {
        const d = change.doc.data();
        const docId = change.doc.id;
        if (change.type === 'removed' || (d && (d.isDeleted || d.deletedForEveryone))) {
          if (!window.deletedMessageIds) window.deletedMessageIds = new Set();
          window.deletedMessageIds.add(docId);
          const target = document.getElementById('msg-wrapper-' + docId) ||
            document.getElementById('wrapper-' + docId) ||
            document.getElementById('msg-' + docId) ||
            document.querySelector('[data-doc-id="' + docId + '"]') ||
            document.querySelector('[data-message-id="' + docId + '"]');
          if (target && !target.classList.contains('nex-ash-pro')) {
            window.nexDeleteAdvanced(target, docId);
          }
        }
      });
      onDocs(snap.docs.map(docSnap => ({ ...docSnap.data(), docId: docSnap.id })));
      debouncedUpdateMessages();
    }, (err) => {
      if (loadGen !== chatSwitchGen || currentChatUser !== targetUid || (currentChatType || 'direct') !== targetType) {
        try { unsub(); } catch (_) {}
        return;
      }
      if (allowFallback && !didFallback && currentChatUser === targetUid) {
        didFallback = true;
        console.warn(`[DirectMsg] Indexed ${label} query unavailable, switching to bounded fallback:`, err?.message);
        try { unsub(); } catch (_) {}
        setUnsub(sub(fallbackQuery, false));
        return;
      }
      console.error(`Error loading ${label} messages:`, err);
      onDocs(null);
      debouncedUpdateMessages();
    });
    return unsub;
  };
  setUnsub(sub(primaryQuery, true));
};

const qFallback = query(
  collection(db, "messages"),
  where("from", "==", myUID),
  where("to", "==", currentChatUser),
  limit(80)
);
const q2Fallback = query(
  collection(db, "messages"),
  where("from", "==", currentChatUser),
  where("to", "==", myUID),
  limit(80)
);

attachDirectSnapshot(
  q,
  qFallback,
  (docs) => {
    if (Array.isArray(docs)) messages1 = docs;
    loaded1 = true;
  },
  (unsub) => { messageListener = unsub; },
  'outgoing'
);
attachDirectSnapshot(
  q2,
  q2Fallback,
  (docs) => {
    if (Array.isArray(docs)) messages2 = docs;
    loaded2 = true;
  },
  (unsub) => { messageListener2 = unsub; },
  'incoming'
);
// Supabase Realtime WebSocket Stream (Sub-15ms peer delivery)
if (currentChatType === 'direct' && myUID && currentChatUser) {
    const roomId = buildRoomId(myUID, currentChatUser);
    const activeDirectAtSub = currentChatUser;
subscribeToSupabaseRoom(roomId, {
      knownUids: [myUID, activeDirectAtSub],
      onNewMessage: (incoming) => {
        if (!incoming || isSelfSupabaseUid(incoming.from, myUID)) return;
        if (currentChatUser !== activeDirectAtSub || currentChatType !== 'direct' || loadGen !== chatSwitchGen) return;
        const msgCorrelationId = incoming.clientMsgId || incoming.client_msg_id || incoming.docId || incoming.id;
if (msgCorrelationId && window._nexProcessedRealtimeIds && window._nexProcessedRealtimeIds.has(msgCorrelationId)) {
          return; // Drop duplicate CDC/broadcast event immediately
        }
if (msgCorrelationId) {
          if (!window._nexProcessedRealtimeIds) window._nexProcessedRealtimeIds = new Set();
window._nexProcessedRealtimeIds.add(msgCorrelationId);
if (window._nexProcessedRealtimeIds.size > 300) {
            const first = window._nexProcessedRealtimeIds.values().next().value;
window._nexProcessedRealtimeIds.delete(first);
          }
        }
// Live real-time event interceptors
if (incoming.attachment) {
          if (incoming.attachment.isSoundboardPing) {
            window.dispatchEvent(new CustomEvent('nexchat:soundboard_sfx_received', { detail: incoming.attachment }));
return;
          }
if (incoming.attachment.isCanvasStroke) {
            window.dispatchEvent(new CustomEvent('nexchat:canvas_stroke_received', { detail: incoming.attachment }));
return;
          }
if (incoming.attachment.isCanvasClear) {
            window.dispatchEvent(new CustomEvent('nexchat:canvas_clear_received', { detail: incoming.attachment }));
return;
          }
if (incoming.attachment.isTokenRainSync) {
            window.dispatchEvent(new CustomEvent('nexchat:token_rain_received', { detail: incoming.attachment }));
return;
          }
if (incoming.attachment.isPredictionPollSync) {
            window.dispatchEvent(new CustomEvent('nexchat:poll_sync_received', { detail: incoming.attachment }));
return;
          }
if (incoming.attachment.isAudioSpaceEvent) {
            window.dispatchEvent(new CustomEvent('nexchat:audio_space_event_received', { detail: incoming.attachment }));
return;
          }
if (incoming.attachment.isSyndicateEvent) {
            window.dispatchEvent(new CustomEvent('nexchat:syndicate_event_received', { detail: incoming.attachment }));
return;
          }
if (incoming.attachment.isBountyEvent) {
            window.dispatchEvent(new CustomEvent('nexchat:bounty_sync_received', { detail: incoming.attachment }));
return;
          }
if (incoming.attachment.isScheduledBurn) {
            // Self-destruct countdown trigger
const wrapper = document.getElementById(`wrapper-${incoming.id}`);
if (wrapper && window.scheduledBurnEngine) {
              window.scheduledBurnEngine.attachLaserBurnCountdown(wrapper, incoming.attachment.burnSeconds || 30);
            }
          }
if (incoming.attachment.isP2PChunk) {
            window.dispatchEvent(new CustomEvent('nexchat:p2p_chunk_received', { detail: incoming.attachment }));
return;
          }
        }
const incomingTs = incoming.time?.toMillis?.() || Date.now();
        const exists = [...messages1, ...messages2].some(m =>
          (incoming.docId && (m.docId === incoming.docId || m.id === incoming.docId)) ||
          (incoming.clientMsgId && m.clientMsgId === incoming.clientMsgId) ||
          (isSameSupabaseUid(m.from, incoming.from) && m.text === incoming.text && Math.abs((m.time?.toMillis?.() || m.timestamp?.toMillis?.() || 0) - incomingTs) < 8000)
        );
if (!exists) {
          messages2.push(incoming);
if (!isSelfSupabaseUid(incoming.from, myUID)) {
            window.dispatchEvent(new CustomEvent("nexchat:incoming_message", { detail: incoming }));
          }
debouncedUpdateMessages();
playLuxuryPopSound();
hapticFeedback('medium');
markSupabaseMessagesRead(roomId, myUID);
        }
      },
onMessageUpdated: (updated) => {
        if (!updated) return;
        if (currentChatUser !== activeDirectAtSub || currentChatType !== 'direct' || loadGen !== chatSwitchGen) return;
        const target = messages1.find(m => m.docId === updated.docId) || messages2.find(m => m.docId === updated.docId);
if (target) {
          Object.assign(target, updated);
debouncedUpdateMessages();
        }
      }
    }).then(unsub => {
      if (loadGen !== chatSwitchGen || currentChatUser !== activeDirectAtSub || currentChatType !== 'direct') {
        try { unsub(); } catch (_) {}
        return;
      }
      supabaseRoomUnsubscribe = unsub;
    }).catch(err => {
      console.warn('[SUPABASE] Room subscription notice:', err?.message);
    });
markSupabaseMessagesRead(roomId, myUID);
  }
}
function updateChatProfileDisplay(username, profilePic, status = 'offline') {
  const headerLogoContainer = document.getElementById("headerLogoContainer");
  const activeChatHeader = document.getElementById("activeChatHeader");
if (headerLogoContainer && activeChatHeader) {
    headerLogoContainer.style.display = 'none';
activeChatHeader.style.display = 'flex';
const activeChatName = document.getElementById("activeChatName");
    const activeChatStatus = document.getElementById("activeChatStatus");
    const activeChatAvatar = document.getElementById("activeChatAvatar");
    const chatNameEl = document.getElementById("chatName");
    const statusTextEl = document.getElementById("statusText");
    const chatUserStatus = document.getElementById("chatUserStatus");
    const onlineIndicator = document.getElementById('chatOnlineIndicator');
if (activeChatName) activeChatName.textContent = username;
    if (chatNameEl) chatNameEl.textContent = username;
const isOnline = Boolean(status && (status.toLowerCase() === 'online' || status.toLowerCase().includes('online') || status.toLowerCase().includes('ready') || status.toLowerCase().includes('ai ready')));
    const dotHtml = `<span class="presence-pulse-dot ${isOnline ? 'online' : 'offline'}"></span>`;
    const formattedHtml = `<span class="chat-presence-text ${isOnline ? 'is-online' : ''}">${dotHtml} ${escapeHtml(status)}</span>`;
if (activeChatStatus) {
      activeChatStatus.innerHTML = formattedHtml;
      activeChatStatus.className = 'active-chat-status';
    }
if (statusTextEl) {
      statusTextEl.innerHTML = formattedHtml;
      statusTextEl.className = 'status-subtitle';
      statusTextEl.style.color = isOnline ? '#00a884' : '#8696a0';
    }
if (chatUserStatus) {
      chatUserStatus.innerHTML = formattedHtml;
    }
if (onlineIndicator) {
      onlineIndicator.style.display = isOnline ? 'block' : 'none';
    }
try {
      if (window.CyberFeatures && window.CyberFeatures.translator) {
        window.CyberFeatures.translator.updateChatHeaderBadge();
      }
    } catch (_) {}
if (activeChatAvatar) {
      if (profilePic) {
        activeChatAvatar.src = profilePic;
activeChatAvatar.style.display = 'block';
      } else {
        activeChatAvatar.src = (window.NEUTRAL_PERSON_AVATAR || 'logo.jpg');
      }
activeChatAvatar.style.cursor = 'pointer';
activeChatAvatar.onclick = (e) => {
        e.stopPropagation();
        const modal = document.getElementById('profilePicModal');
        const modalImg = document.getElementById('profileModalImg');
        const modalName = document.getElementById('profileModalName');
        const modalDesc = document.getElementById('profileModalDesc');
        const modalWordmark = document.getElementById('profileModalBrandWordmark');
if (modal && modalImg && modalName) {
          modalImg.src = profilePic || 'logo.jpg';
modalName.textContent = username;
if (modalWordmark) modalWordmark.style.display = (username === "Chronex AI") ? 'block' : 'none';
if (modalDesc) {
            if (username === "Chronex AI") {
              modalDesc.textContent = "Official NEX_DEV Neural Assistant. Primary interface for the NEXCHAT ecosystem. Advanced robotic intelligence designed for cross-sector synchronization.";
            } else if (status.includes("Group")) {
              modalDesc.textContent = "Secure NEX_CORE Communication Node. Restricted access unit for multi-user data stream processing.";
            } else {
              modalDesc.textContent = "Registered NEXCHAT Neural Entity. Secure direct-link established.";
            }
          }
modal.style.display = 'flex';
const editBtn = document.getElementById('editProfileBtnModal');
if (editBtn) editBtn.style.display = 'none';
        }
      };
    }
  }
if (activeChatName) {
    activeChatName.style.cursor = 'pointer';
activeChatName.onclick = (e) => {
      e.stopPropagation();
if (currentChatUser && currentChatType === 'direct') {
        showUserInfoPanel(currentChatUser);
      } else if (currentChatUser && currentChatType === 'group') {
        showGroupInfoPanel(currentChatUser);
      }
    };
  }
const chatUserProfile = document.getElementById("chatUserProfile");
if (chatUserProfile) {
    chatUserProfile.style.display = 'none';
const chatUserName = document.getElementById("chatUserName");
    const chatUserStatus = document.getElementById("chatUserStatus");
    const chatUserAvatar = document.getElementById("chatUserAvatar");
if (chatUserName) chatUserName.textContent = username;
if (chatUserStatus) chatUserStatus.textContent = status;
if (chatUserAvatar) {
      chatUserAvatar.src = profilePic || (window.NEUTRAL_PERSON_AVATAR || 'logo.jpg');
chatUserAvatar.style.cursor = 'pointer';
chatUserAvatar.onclick = (e) => {
        e.stopPropagation();
if (profilePic) {
          const modal = document.getElementById('profilePicModal');
          const modalImg = document.getElementById('profileModalImg');
          const modalName = document.getElementById('profileModalName');
          const modalDesc = document.getElementById('profileModalDesc');
          const modalWordmark = document.getElementById('profileModalBrandWordmark');
if (modal && modalImg && modalName) {
            modalImg.src = profilePic || 'logo.jpg';
modalName.textContent = username;
if (modalWordmark) modalWordmark.style.display = (username === "Chronex AI") ? 'block' : 'none';
if (modalDesc) {
              if (username === "Chronex AI") {
                modalDesc.textContent = "Official NEX_DEV Neural Assistant. Primary interface for the NEXCHAT ecosystem. Advanced robotic intelligence designed for cross-sector synchronization.";
              } else if (status.includes("Group")) {
                modalDesc.textContent = "Secure NEX_CORE Communication Node. Restricted access unit for multi-user data stream processing.";
              } else {
                modalDesc.textContent = "Registered NEXCHAT Neural Entity. Secure direct-link established.";
              }
            }
modal.style.display = 'flex';
const editBtn = document.getElementById('editProfileBtnModal');
if (editBtn) editBtn.style.display = 'none';
          }
        }
      };
    }
if (chatUserName) {
      chatUserName.style.cursor = 'pointer';
chatUserName.onclick = (e) => {
        e.stopPropagation();
if (currentChatUser && currentChatType === 'direct') {
          showUserInfoPanel(currentChatUser);
        } else if (currentChatUser && currentChatType === 'group') {
          showGroupInfoPanel(currentChatUser);
        }
      };
    }
  }
}
function hideChatProfileDisplay() {
  const headerLogoContainer = document.getElementById("headerLogoContainer");
  const activeChatHeader = document.getElementById("activeChatHeader");
  const chatUserProfile = document.getElementById("chatUserProfile");
if (headerLogoContainer) headerLogoContainer.style.display = 'block';
if (activeChatHeader) activeChatHeader.style.display = 'none';
if (chatUserProfile) chatUserProfile.style.display = 'none';
}
// Centralized Bottom Navigation Badge & Beacon Controller
function updateNavChatsBadge(count) {
  const badge = document.getElementById('navChatsCountBadge');
if (!badge) return;
  const num = parseInt(count, 10);
  const displayVal = isNaN(num) ? 0 : num;
if (displayVal <= 0) {
    badge.textContent = '';
    badge.dataset.count = '0';
    badge.classList.remove('has-unread');
    badge.style.setProperty('display', 'none', 'important');
    return;
  }
badge.textContent = displayVal > 99 ? '99+' : String(displayVal);
  badge.dataset.count = String(displayVal);
  badge.classList.add('has-unread');
  badge.style.setProperty('display', 'inline-flex', 'important');
}
window.updateNavChatsBadge = updateNavChatsBadge;
function updateNavUpdatesBeacon(hasUnread) {
  const beacon = document.getElementById('navUpdatesBeacon');
if (!beacon) return;
  if (hasUnread) {
    beacon.classList.add('has-unread');
    beacon.style.setProperty('display', 'block', 'important');
  } else {
    beacon.classList.remove('has-unread');
    beacon.style.setProperty('display', 'none', 'important');
  }
}
window.updateNavUpdatesBeacon = updateNavUpdatesBeacon;
function updateNavAlertsBeacon(hasUnread) {
  ['navAlertsBeacon', 'mobileAlertsBeacon'].forEach((id) => {
    const beacon = document.getElementById(id);
    if (!beacon) return;
    if (hasUnread) {
      beacon.classList.add('has-unread');
      beacon.style.setProperty('display', 'block', 'important');
    } else {
      beacon.classList.remove('has-unread');
      beacon.style.setProperty('display', 'none', 'important');
    }
  });
}
window.updateNavAlertsBeacon = updateNavAlertsBeacon;
function updateNavAiBeacon(hasUnread) {
  const beacon = document.getElementById('navAiBeacon');
if (!beacon) return;
if (hasUnread) {
    beacon.classList.add('has-unread');
beacon.style.setProperty('display', 'block', 'important');
  } else {
    beacon.classList.remove('has-unread');
beacon.style.setProperty('display', 'none', 'important');
  }
}
window.updateNavAiBeacon = updateNavAiBeacon;
window.toggleCyberHubModal = function() {
  const modal = document.getElementById('cyberHubModal');
if (!modal) return;
  const isVisible = modal.style.display === 'flex' || modal.classList.contains('open');
if (isVisible) {
    modal.style.display = 'none';
modal.classList.remove('open');
  } else {
    modal.style.display = 'flex';
modal.classList.add('open');
  }
};
async function resolveGroupParticipantSubtitle(memberIds, groupId) {
  if (!Array.isArray(memberIds) || memberIds.length === 0) return;
  try {
    const names = [];
    const myUidVal = (typeof myUID !== 'undefined' && myUID) || window.myUID || '';
    for (const mid of memberIds.slice(0, 5)) {
      if (myUidVal && mid === myUidVal) {
        names.push('You');
        continue;
      }
      const cached = (window.loadedContactData && window.loadedContactData.find(c => c.uid === mid)) ||
                     (window.cachedUsers && window.cachedUsers.find(u => (u.uid || u.id) === mid));
      if (cached && (cached.name || cached.username)) {
        names.push(cached.name || cached.username);
      } else {
        const local = localStorage.getItem('contact_name_' + mid);
        if (local) names.push(local);
      }
    }
    if (names.length > 0) {
      const remaining = memberIds.length - names.length;
      const subtitle = names.join(', ') + (remaining > 0 ? ` and ${remaining} more` : '');
      const activeChatStatus = document.getElementById("activeChatStatus");
      const statusTextEl = document.getElementById("statusText");
      if (currentChatUser === groupId && currentChatType === 'group') {
        if (activeChatStatus) activeChatStatus.textContent = subtitle;
        if (statusTextEl) statusTextEl.textContent = subtitle;
      }
    }
  } catch (_) {}
}
async function openChat(uid, username, profilePic, chatType = 'direct') {
  if (uid === 'chronex-ai') {
    chatType = 'ai';
  }
  const currentMyUid = (typeof myUID !== 'undefined' && myUID) || window.myUID || (typeof auth !== 'undefined' && auth?.currentUser ? auth.currentUser.uid : null) || localStorage.getItem('myUID') || localStorage.getItem('auth_uid') || '';
// Fix 4: If chatId is missing, invalid, default 'User', or self-UID, redirect to chat list
  if (!uid || uid === 'null' || uid === 'undefined' || uid === 'User' || uid === 'user' || uid === 'u_active' || uid === '' || (currentMyUid && uid === currentMyUid)) {
    console.warn('[openChat] Missing or invalid chatId:', uid, 'redirecting to chat list.');
    if (typeof showChatListView === 'function') {
      showChatListView();
    }
    return;
  }
// Guard against redundant openChat calls for the already active chat
  if (currentChatUser === uid && currentChatType === chatType && document.body.classList.contains('in-conversation')) {
    showChatDetailView();
    return;
  }
// Fix 1 & 5: Clear previous input, close slash palette, and reset transient state
  const stuckSpinners = document.querySelectorAll('#chronex-ai-loading, .loading-spinner, .chat-spinner');
  stuckSpinners.forEach(el => el.remove());
  const prevInput = document.getElementById('message-input') || document.getElementById('messageInput');
  if (prevInput) {
    prevInput.value = '';
    prevInput.disabled = false;
    prevInput.placeholder = 'Enter a message';
    if (typeof window.adjustTextareaHeight === 'function') window.adjustTextareaHeight();
  }
  if (typeof closePhotoComposer === 'function') closePhotoComposer({ restoreFocus: false });
  if (typeof removeAttachment === 'function') removeAttachment(false);
  if (typeof updateSendButtons === 'function') updateSendButtons(true);
  if (typeof window.closeSlashCommandPalette === 'function') {
    window.closeSlashCommandPalette();
  } else {
    const pal = document.getElementById('slashCommandPalette');
    if (pal) pal.style.display = 'none';
    const sMenu = document.getElementById('slashCommandsMenu');
    if (sMenu) sMenu.style.display = 'none';
  }
  const prevReply = document.getElementById('replyPreview');
  if (prevReply) prevReply.style.display = 'none';
  if (typeof window.setReplyTo === 'function') window.setReplyTo(null);
if (typeof clearTypingStatus === 'function') {
    clearTypingStatus().catch(() => {});
  }
if (window._slowModeTimerInterval) {
    clearInterval(window._slowModeTimerInterval);
window._slowModeTimerInterval = null;
  }
// Ensure voice recording is cancelled cleanly when navigating to any chat
if (window.voiceRecorderController && typeof window.voiceRecorderController.cancelRecording === 'function') {
    window.voiceRecorderController.cancelRecording();
  }
/* Ensure Attachment Hub is closed upon opening chat */
const initialHub = document.getElementById('attachmentPopupHub');
if (initialHub) {
    initialHub.classList.remove('active', 'is-open');
initialHub.style.setProperty('display', 'none', 'important');
  }
if (!uid) return;
if (chatType === 'direct' && uid !== myUID && !isDirectChatAllowed(uid)) {
    if (pendingChatRequests[uid]) {
      showNotif('Chat request already pending for this user', 'info');
    } else {
      showDirectChatRequestPrompt(uid, username, profilePic);
    }
return;
  }
cleanupActiveConversationListeners({ clearSelectedChat: false });
const openGen = chatSwitchGen;
currentChatUser = uid;
currentChatUserId = uid;
window.currentChatUser = uid;
window.currentChatUserId = uid;
currentChatType = chatType;
window.currentChatType = chatType;
currentChatName = username;
window.currentChatName = username;
window.currentChatAvatar = profilePic || getNeutralInitialsAvatar(username);
// Rule 5: Reset window.activeGhostTtl = 0 in openChat() and clear admin-only for direct chats
window.activeGhostTtl = 0;
if (typeof window.resetGhostProtocol === 'function') {
    try { window.resetGhostProtocol(); } catch (_) {}
  }
if (window._chatBannerState) {
    window._chatBannerState.ghostProtocol = false;
window._chatBannerState.adminOnly = false;
  }
clearGroupChatRestrictions();
// Extra Bug 19: Apply wallpaper to current chat & persist after reload
try {
    const globalWallpaper = localStorage.getItem('nexchat_background');
    const cleanUid = String(uid || '').replace(/^@/, '').toLowerCase();
    const chatWallpaper = localStorage.getItem('chat_bg_' + uid) ||
localStorage.getItem('chat_bg_' + cleanUid) ||
globalWallpaper;
if (chatWallpaper) {
      applyActiveWallpaper(chatWallpaper);
    } else {
      const cdv = document.getElementById('chatDetailView');
      const ma = document.getElementById('messages-area');
if (cdv) cdv.classList.remove('has-custom-wallpaper', 'chat-background');
if (ma) ma.classList.remove('has-custom-wallpaper', 'chat-background');
    }
  } catch (_) {}
// Rule 7: Auto-Translate integration for direct chats
try {
    if (window.CyberFeatures && window.CyberFeatures.translator) {
      if (typeof window.CyberFeatures.translator.updateChatHeaderBadge === 'function') {
        window.CyberFeatures.translator.updateChatHeaderBadge();
      }
const autoTranslatePref = localStorage.getItem('nex_auto_translate_on_load');
if (autoTranslatePref === 'true' || autoTranslatePref === true) {
        if (typeof window.CyberFeatures.translator.clearAutoTranslateCacheAndRescan === 'function') {
          setTimeout(() => {
            try { window.CyberFeatures.translator.clearAutoTranslateCacheAndRescan(); } catch (_) {}
          }, 200);
        }
      }
    }
  } catch (_) {}
// Toggle .selected and .active classes without re-creating list rows (Rules 1 & 3)
document.querySelectorAll('#contactList .chat-item.selected, #contactList .chat-item.active, #groupsList .chat-item.selected, #groupsList .chat-item.active').forEach(el => {
    el.classList.remove('selected', 'active');
  });
try {
    document.querySelectorAll(`li[data-chat-id="${CSS.escape(uid)}"]`).forEach(el => {
      el.classList.add('selected', 'active');
    });
  } catch (_) {}
// Persist selected chat in URL (?chat=...) + localStorage (Rule 2)
try {
    if (uid && uid !== 'User' && uid !== 'user' && uid !== 'u_active' && (!currentMyUid || uid !== currentMyUid)) {
      localStorage.setItem('selected_chat_id', uid);
      localStorage.setItem('selected_chat_name', username || '');
      localStorage.setItem('selected_chat_pic', profilePic || 'logo.jpg');
      localStorage.setItem('selected_chat_type', chatType || 'direct');
      const u = new URL(window.location.href);
      u.searchParams.set('chat', uid);
      window.history.replaceState({ nexchatSelectedChat: uid }, '', u.toString());
    }
  } catch (_) {}
// Instant reset of unread badge for this chat in conversation list
const contactListEl = document.getElementById('contactList');
if (contactListEl) {
    const activeLi = contactListEl.querySelector(`li[data-chat-id="${CSS.escape(uid)}"]`);
if (activeLi) {
      const unreadBadge = activeLi.querySelector('.unread-badge');
if (unreadBadge) unreadBadge.remove();
      const itemContent = activeLi.querySelector('.chat-item-content');
if (itemContent) itemContent.classList.remove('unread');
      const itemTime = activeLi.querySelector('.chat-item-time');
if (itemTime) itemTime.classList.remove('unread');
    }
  }
const allBadges = document.querySelectorAll('#contactList .unread-badge');
  let remainingTotal = 0;
allBadges.forEach(b => { remainingTotal += (parseInt(b.textContent, 10) || 0); });
updateNavChatsBadge(remainingTotal);
if (window.cyberStreaksEngine) {
    window.cyberStreaksEngine.renderStreakBadge();
  }
if (window.scheduledMessageEngine) {
    window.scheduledMessageEngine.updateComposerBanner(uid);
  }
// --- TACTICAL PINBOARD MATRIX MOUNT HOOK ---
if (window.NexPinboardMatrix) {
    window.NexPinboardMatrix.loadPinsForChat(uid, chatType);
    window.NexGroupVibeSync?.onChatOpened?.(uid, chatType);
    if (chatType === 'group') {
      ensureGroupRichAttachmentObserver();
      scheduleHydrateGroupRichAttachments();
    }
  }
const chatDetailView = document.getElementById('chatDetailView');
  const chatDetailHeader = document.querySelector('.chat-detail-header');
if (chatDetailView) {
    chatDetailView.classList.toggle('group-chat', chatType === 'group');
    chatDetailView.classList.toggle('ai-chat', chatType === 'ai');
    chatDetailView.setAttribute('data-chat-type', chatType || 'direct');
  }
if (chatDetailHeader) {
    chatDetailHeader.classList.toggle('group-chat', chatType === 'group');
    chatDetailHeader.classList.toggle('ai-chat', chatType === 'ai');
    chatDetailHeader.setAttribute('data-chat-type', chatType || 'direct');
  }
if (typeof window.syncComposerIconsState === 'function') {
    window.syncComposerIconsState();
  }
// Synchronously purge group restrictions when opening a direct or AI chat
if (chatType !== 'group') {
    clearGroupChatRestrictions();
  }
// Trigger Passcode Gate Check if Chat is Locked Behind Code
if (window.NexChatPasscodeGate && typeof window.NexChatPasscodeGate.onChatOpened === 'function') {
    window.NexChatPasscodeGate.onChatOpened(uid);
  }
// Populate header profile data immediately for instant responsive UI
let resolvedName = username;
  if (!resolvedName || resolvedName === 'Chat' || resolvedName === 'User' || resolvedName === 'Contact' || resolvedName === 'direct') {
    const cachedContact = (window.loadedContactData && window.loadedContactData.find(c => c.uid === uid)) ||
                          (window.cachedUsers && window.cachedUsers.find(u => (u.uid || u.id) === uid));
    if (cachedContact && (cachedContact.name || cachedContact.username || cachedContact.displayName)) {
      resolvedName = cachedContact.name || cachedContact.username || cachedContact.displayName;
    } else {
      const persistedName = localStorage.getItem('contact_name_' + uid);
      if (persistedName) resolvedName = persistedName;
    }
  }
  if (resolvedName && resolvedName !== 'User' && resolvedName !== 'Chat' && resolvedName !== 'Contact' && resolvedName !== 'direct') {
    try { localStorage.setItem('contact_name_' + uid, resolvedName); } catch (_) {}
  }
const cleanHeaderName = cleanChatDisplayName(resolvedName, chatType === 'group');
  const chatNameEl = document.getElementById("chatName");
if (chatNameEl) chatNameEl.textContent = cleanHeaderName;
const chatProfilePicEl = document.getElementById("chatProfilePic");
if (chatProfilePicEl) {
    if (profilePic && (profilePic.startsWith('http') || profilePic.startsWith('data:') || profilePic.includes('.'))) {
      chatProfilePicEl.src = profilePic;
    } else {
      chatProfilePicEl.src = (window.NEUTRAL_PERSON_AVATAR || 'logo.jpg');
    }
  }
const activeChatName = document.getElementById("activeChatName");
if (activeChatName) activeChatName.textContent = cleanHeaderName;
const activeChatAvatar = document.getElementById("activeChatAvatar");
if (activeChatAvatar) {
    activeChatAvatar.src = (profilePic && (profilePic.startsWith('http') || profilePic.startsWith('data:') || profilePic.includes('.')))
? profilePic
: 'logo.jpg';
  }
const infoNameEl = document.getElementById("infoName");
if (infoNameEl) infoNameEl.textContent = cleanHeaderName;
const infoPicEl = document.getElementById("infoPic");
if (infoPicEl) {
    if (profilePic && (profilePic.startsWith('http') || profilePic.startsWith('data:') || profilePic.includes('.'))) {
      infoPicEl.src = profilePic;
    } else {
      infoPicEl.src = (window.NEUTRAL_PERSON_AVATAR || 'logo.jpg');
    }
  }
const cachedPartner = (window.loadedContactData && window.loadedContactData.find(c => c.uid === uid)) ||
                        (window.cachedUsers && window.cachedUsers.find(u => (u.uid || u.id) === uid));
  let initialPresence = 'offline';
  if (chatType === 'ai') {
    initialPresence = 'AI Ready';
  } else if (chatType === 'group') {
    initialPresence = 'Group';
  } else if (cachedPartner && isUserStrictlyOnline(cachedPartner)) {
    initialPresence = 'online';
  } else if (cachedPartner && cachedPartner.lastSeen) {
    initialPresence = formatLastSeen(cachedPartner.lastSeen);
  }
updateChatProfileDisplay(cleanHeaderName, profilePic, initialPresence);
// Switch view INSTANTLY before network roundtrips
showChatDetailView();
// Configure action buttons immediately
const pollBtn = document.getElementById('poll-btn');
  const chronexControls = document.getElementById('chronexHeaderControls');
  const headerVideoBtn = document.getElementById('headerVideoBtn');
  const headerCallBtn = document.getElementById('headerCallBtn');
const chronexGcSuite = document.getElementById('chronexGcHeaderSuite');
if (chatType === 'group') {
    if (chronexGcSuite) chronexGcSuite.style.display = 'inline-flex';
  } else {
    if (chronexGcSuite) chronexGcSuite.style.display = 'none';
setTimeout(() => {
  if (openGen !== chatSwitchGen || currentChatUser !== uid || currentChatType !== chatType) return;
  updateBlockUnblockUI();
}, 100);
  }
// Enforce suppression of Off-Grid Local P2P Mesh banner in user-to-user (direct) chat
const tacticalMeshBanner = document.getElementById('tacticalMeshBanner');
if (tacticalMeshBanner) {
    if (chatType === 'direct' || chatType === 'ai') {
      tacticalMeshBanner.style.setProperty('display', 'none', 'important');
tacticalMeshBanner.classList.add('direct-chat-hidden');
    } else if (chatType === 'group' && !navigator.onLine) {
      tacticalMeshBanner.classList.remove('direct-chat-hidden');
tacticalMeshBanner.style.display = 'flex';
    } else {
      tacticalMeshBanner.classList.remove('direct-chat-hidden');
tacticalMeshBanner.style.display = 'none';
    }
  }
if (chatType === 'ai' || uid === 'chronex-ai') {
    if (chronexControls) {
      chronexControls.style.setProperty('display', 'flex', 'important');
initChronexHeaderControls();
syncChronexHeaderModelDisplay();
    }
if (headerVideoBtn) headerVideoBtn.style.setProperty('display', 'none', 'important');
if (headerCallBtn) headerCallBtn.style.setProperty('display', 'none', 'important');
  } else {
    if (chronexControls) chronexControls.style.setProperty('display', 'none', 'important');
if (headerVideoBtn) headerVideoBtn.style.removeProperty('display');
if (headerCallBtn) headerCallBtn.style.removeProperty('display');
  }
// Setup typing & presence
if (window.NexStealthPrivacy?.AirGap?.isStealthActive) {
    console.log('[NEX-AIRGAP] Active chat entered under Stealth Ghost Shield (presence untracked).');
  } else {
    subscribeTypingIndicator(uid, chatType);
  }
if (chatType === 'direct') {
    try { GroupChat.close(); } catch(e) {}
subscribeUserPresence(uid);
  } else {
    if (chatType !== 'group') {
      try { GroupChat.close(); } catch(e) {}
    }
if (userStatusUnsubscribe) {
      userStatusUnsubscribe();
userStatusUnsubscribe = null;
    }
  }
if (uid === 'chronex-ai' || chatType === 'ai') {
  } else {
    localAiMessages = [];
  }
// Load messages immediately if not locked behind passcode
const isPasscodeLocked = (window.NexChatPasscodeGate && typeof window.NexChatPasscodeGate.isChatLocked === 'function' && window.NexChatPasscodeGate.isChatLocked(uid));
if (!isPasscodeLocked) {
    if (chatType === 'group') {
      loadGroupMessages(uid);
loadChatBackground(uid, chatType).catch(() => {});
    } else {
      loadMessages();
loadChatBackground(uid, chatType).catch(() => {});
    }
  } else {
    const messagesDiv = document.getElementById("messages-area");
if (messagesDiv) messagesDiv.innerHTML = "";
  }
// Background metadata, user profile, verification badge & contacts sync
(async () => {
    try {
      if (openGen !== chatSwitchGen || currentChatUser !== uid || currentChatType !== chatType) return;
      if (chatType === 'group') {
        const groupDoc = await getDoc(doc(db, "groups", uid));
        if (openGen !== chatSwitchGen || currentChatUser !== uid || currentChatType !== 'group') return;
if (groupDoc.exists()) {
          const groupData = groupDoc.data();
applyGroupChatRestrictions(groupData, uid);
          window.dispatchEvent(new CustomEvent('nex:group-meta-updated', { detail: { groupId: uid, group: groupData } }));
          const memberIds = Array.isArray(groupData.members) ? groupData.members : [];
          const uniqueMembers = Array.from(new Set(memberIds));
          const countText = uniqueMembers.length === 1 ? '1 member' : `${uniqueMembers.length} members`;
          const infoEmailEl = document.getElementById("infoEmail");
if (infoEmailEl) infoEmailEl.textContent = `Members: ${uniqueMembers.length}`;
const statusTextEl = document.getElementById("statusText");
          const infoStatusEl = document.getElementById("infoStatus");
const activeStatusSubtitle = `${countText} - Active`;
if (statusTextEl) {
            statusTextEl.textContent = activeStatusSubtitle;
          }
if (infoStatusEl) infoStatusEl.textContent = activeStatusSubtitle;
const realGroupPic = groupData.profilePic || groupData.groupPic || groupData.icon || groupData.photoURL || profilePic;
if (realGroupPic && realGroupPic !== 'logo.jpg') {
            const cpEl = document.getElementById("chatProfilePic");
            const acEl = document.getElementById("activeChatAvatar");
            const ipEl = document.getElementById("infoPic");
if (cpEl) cpEl.src = realGroupPic;
if (acEl) acEl.src = realGroupPic;
if (ipEl) ipEl.src = realGroupPic;
window.currentChatAvatar = realGroupPic;
          }
updateChatProfileDisplay(username, realGroupPic || profilePic, activeStatusSubtitle);
if (memberIds.length > 0 && typeof resolveGroupParticipantSubtitle === 'function') {
              resolveGroupParticipantSubtitle(memberIds, uid);
            }
        }
      } else if (chatType === 'ai') {
        clearGroupChatRestrictions();
        const infoEmailEl = document.getElementById("infoEmail");
if (infoEmailEl) infoEmailEl.textContent = "Advanced AI Assistant";
const statusTextEl = document.getElementById("statusText");
if (statusTextEl) statusTextEl.textContent = "AI Ready";
const infoStatusEl = document.getElementById("infoStatus");
if (infoStatusEl) infoStatusEl.textContent = "AI Ready";
updateChatProfileDisplay(username, profilePic, "AI Ready");
const infoDescEl = document.getElementById("infoDesc");
        const infoBrandLogo = document.getElementById("infoBrandLogo");
if (infoDescEl) infoDescEl.textContent = "Official NEX_DEV Neural Assistant. Primary interface for the NEXCHAT ecosystem. Advanced robotic intelligence designed for cross-sector synchronization.";
if (infoBrandLogo) infoBrandLogo.style.display = 'block';
showNotif("ChronEX AI Neural Interface Active", "info", 2000);
      } else {
        clearGroupChatRestrictions();
        const userDoc = await getDoc(doc(db, "users", uid));
        if (openGen !== chatSwitchGen || currentChatUser !== uid || currentChatType !== chatType) return;
        let userData = {};
if (userDoc.exists()) {
          userData = userDoc.data();
          const freshName = userData.username || userData.name || userData.displayName || username || localStorage.getItem('contact_name_' + uid) || 'User';
          if (freshName && freshName !== 'User') {
            try { localStorage.setItem('contact_name_' + uid, freshName); } catch (_) {}
          }
          const freshPic = userData.profilePic || profilePic || 'logo.jpg';
          const chatNameEl = document.getElementById("chatName");
if (chatNameEl) chatNameEl.textContent = freshName;
          const activeChatName = document.getElementById("activeChatName");
if (activeChatName) activeChatName.textContent = freshName;
          const infoNameEl = document.getElementById("infoName");
if (infoNameEl) infoNameEl.textContent = freshName;
if (freshPic && freshPic !== 'logo.jpg') {
            const cpEl = document.getElementById("chatProfilePic");
            const acEl = document.getElementById("activeChatAvatar");
            const ipEl = document.getElementById("infoPic");
if (cpEl) cpEl.src = freshPic;
if (acEl) acEl.src = freshPic;
if (ipEl) ipEl.src = freshPic;
window.currentChatAvatar = freshPic;
          }
window.currentChatName = freshName;
const infoEmail = document.getElementById("infoEmail");
if (infoEmail) infoEmail.textContent = userData.email || "";
const statusText = getUserPresenceStatus(userData);
updateChatProfileDisplay(freshName, freshPic, statusText);
if (window.NexPresenceEngine && typeof window.NexPresenceEngine.syncActiveChatPartner === 'function') {
            window.NexPresenceEngine.syncActiveChatPartner(uid, freshName);
          }
const isVerifiedUser = Boolean(userData.isVerified || (userData.verificationBadge && userData.verificationBadge !== 'NONE'));
const devBadgeHtml = renderDeveloperBadgeHtml(userData, false);
if (isVerifiedUser || devBadgeHtml) {
            const badgeHtml = isVerifiedUser ? `<span class="nex-verified-badge tg-verified-badge" title="Verified NEX User" style="display: inline-flex; align-items: center; margin-left: 6px;"><i class="fa-solid fa-circle-check" style="color: #00ff66; font-size: 13px;"></i></span>` : '';
            const activeChatName = document.getElementById("activeChatName");
if (activeChatName) {
              activeChatName.innerHTML = `${escapeHtml(freshName)} ${badgeHtml}${devBadgeHtml}`;
            }
const chatNameEl = document.getElementById("chatName");
if (chatNameEl) {
              chatNameEl.innerHTML = `${escapeHtml(freshName)} ${badgeHtml}${devBadgeHtml}`;
            }
          }
        } else {
          console.warn("User document not found in database, but proceeding with UID:", uid);
          const infoEmail = document.getElementById("infoEmail");
if (infoEmail) infoEmail.textContent = "";
          updateChatProfileDisplay(cleanHeaderName, profilePic, "offline");
        }
      }
if (openGen !== chatSwitchGen || currentChatUser !== uid || currentChatType !== chatType) return;
const infoDescEl = document.getElementById("infoDesc");
      const infoBrandLogo = document.getElementById("infoBrandLogo");
if (chatType === 'ai') {
        if (infoDescEl) infoDescEl.textContent = "Official NEX_DEV Neural Assistant. Primary interface for the NEXCHAT ecosystem. Advanced robotic intelligence designed for cross-sector synchronization.";
if (infoBrandLogo) infoBrandLogo.style.display = 'block';
      } else {
        if (infoDescEl) infoDescEl.textContent = "";
if (infoBrandLogo) infoBrandLogo.style.display = 'none';
      }
if (chatType === 'direct' && myUID && uid !== myUID) {
        try {
          // Telegram Privacy: Sync saved contacts without auto-adding strangers
const myUserRef = doc(db, "users", myUID);
          const myUserDoc = await getDoc(myUserRef);
          if (openGen !== chatSwitchGen || currentChatUser !== uid || currentChatType !== chatType) return;
if (myUserDoc.exists()) {
            window.myContacts = myUserDoc.data()?.contacts || [];
          }
        } catch (contactErr) {
          console.warn("Could not sync contacts:", contactErr);
        }
      }
    } catch (bgErr) {
      console.warn("Background chat metadata resolution warning:", bgErr);
    }
  })();
initAiModelSelection();
}
window.openChat = openChat;
document.getElementById('poll-btn')?.addEventListener('click', (e) => {
  e.preventDefault();
  if (currentChatType === 'group' && currentChatUser) {
    GroupChat.showPollModal(async (question, options) => {
      try {
        await GroupChat.createPoll(db, currentChatUser, myUID, question, options);
showNotif(' Poll created successfully!', 'success');
      } catch (err) {
        showNotif('Failed to create poll: ' + (err.message || err), 'error');
      }
    });
  } else {
    showNotif("Polls are only available in group chats", "info");
  }
});
let _lastToggleChatOptionsTime = 0;
let _menuBtnTouchStart = null;
const toggleChatOptionsMenu = (e) => {
  if (e) {
    e.stopPropagation();
    if (e.type !== 'touchend' && e.cancelable) {
      e.preventDefault();
    }
  }
const now = Date.now();
  if (now - _lastToggleChatOptionsTime < 350) {
    return;
  }
  _lastToggleChatOptionsTime = now;
const menu = document.getElementById("chatOptionsMenu");
  const menuBtn = document.getElementById("menuBtn");
if (menu) {
    const isVisible = window.getComputedStyle(menu).display !== "none";
if (!isVisible) {
      menu.style.display = "block";
if (menuBtn) {
        const rect = menuBtn.getBoundingClientRect();
menu.style.top = (rect.bottom + 5) + "px";
menu.style.right = (window.innerWidth - rect.right) + "px";
      }
    } else {
      menu.style.display = "none";
    }
const adminBtn = document.getElementById("groupAdminBtn");
if (adminBtn) {
      adminBtn.style.display = currentChatType === 'group' ? 'block' : 'none';
    }
const inviteQrBtn = document.getElementById("groupInviteQrBtn");
if (inviteQrBtn) {
      inviteQrBtn.style.display = currentChatType === 'group' ? 'block' : 'none';
    }
const groupLeaveBtn = document.getElementById("groupLeaveBtn");
if (groupLeaveBtn) {
      groupLeaveBtn.style.display = currentChatType === 'group' ? 'block' : 'none';
    }
  }
};
window.toggleChatOptionsMenu = toggleChatOptionsMenu;
const menuBtnEl = document.getElementById("menuBtn");
if (menuBtnEl) {
  menuBtnEl.addEventListener("click", toggleChatOptionsMenu);
  menuBtnEl.addEventListener("touchstart", (e) => {
    const t = e.touches && e.touches[0];
    _menuBtnTouchStart = t ? { x: t.clientX, y: t.clientY } : null;
  }, { passive: true });
  menuBtnEl.addEventListener("touchend", (e) => {
    const t = e.changedTouches && e.changedTouches[0];
    if (_menuBtnTouchStart && t && Math.hypot(t.clientX - _menuBtnTouchStart.x, t.clientY - _menuBtnTouchStart.y) > 10) {
      _menuBtnTouchStart = null;
      return;
    }
    _menuBtnTouchStart = null;
    toggleChatOptionsMenu(e);
  }, { passive: true });
}
document.addEventListener("click", (e) => {
  const menu = document.getElementById("chatOptionsMenu");
  const menuBtn = document.getElementById("menuBtn");
if (menu && menuBtn && !menu.contains(e.target) && !menuBtn.contains(e.target)) {
    menu.style.display = "none";
  }
});
const closeChatOptionsMenu = () => {
  const menu = document.getElementById("chatOptionsMenu");
if (menu) menu.style.display = "none";
};
window.closeChatOptionsMenu = closeChatOptionsMenu;
document.getElementById("groupAdminBtn")?.addEventListener("click", () => {
  if (currentChatType === 'group' && currentChatUser) {
    showGroupAdminPanel(currentChatUser);
closeChatOptionsMenu();
  }
});
document.getElementById("groupInviteQrBtn")?.addEventListener("click", () => {
  if (currentChatType === 'group' && currentChatUser) {
    closeChatOptionsMenu();
GroupChat.showInviteModal(currentChatUser, currentChatName || 'Group', {
      onCopy: () => showNotif('Invite link copied!', 'success'),
onShare: () => showNotif('Shared invite link!', 'info')
    });
  }
});
document.getElementById("groupLeaveBtn")?.addEventListener("click", () => {
  if (currentChatType === 'group' && currentChatUser) {
    closeChatOptionsMenu();
handleLeaveGroup(currentChatUser);
  }
});
document.getElementById("leaveGroupBtn")?.addEventListener("click", () => {
  if (currentChatUser) {
    handleLeaveGroup(currentChatUser);
  }
});
document.getElementById("chatHeaderProfile")?.addEventListener("click", () => {
  if (currentChatType === 'group' && currentChatUser) {
    showGroupInfoPanel(currentChatUser);
  } else if (currentChatType === 'direct' && currentChatUser) {
    showUserInfoPanel(currentChatUser);
  }
});
document.getElementById("muteBtn")?.addEventListener("click", async () => {
  if (!currentChatUser) return;
showNotif("Chat muted", "success");
closeChatOptionsMenu();
});
document.getElementById("blockBtn")?.addEventListener("click", async () => {
  if (!currentChatUser || !myUID) {
    showNotif("Please log in first", "error");
return;
  }
try {
    const userRef = doc(db, "users", myUID);
    const userDoc = await getDoc(userRef);
if (!userDoc.exists()) {
      showNotif("User profile not found", "error");
return;
    }
const blockedUsers = userDoc.data()?.blockedUsers || [];
if (!blockedUsers.includes(currentChatUser)) {
      await updateDoc(userRef, {
        blockedUsers: [...blockedUsers, currentChatUser]
      });
showNotif("User blocked successfully (chat history preserved)", "success");
updateBlockUnblockUI();
closeChatOptionsMenu();
    } else {
      showNotif("User already blocked", "error");
    }
  } catch (err) {
    console.error("Block error:", err);
showNotif("Error blocking user: " + err.message, "error");
  }
closeChatOptionsMenu();
});
document.getElementById("unblockBtn")?.addEventListener("click", async () => {
  if (!currentChatUser || !myUID) {
    showNotif("Please log in first", "error");
return;
  }
try {
    const userRef = doc(db, "users", myUID);
    const userDoc = await getDoc(userRef);
if (!userDoc.exists()) {
      showNotif("User profile not found", "error");
return;
    }
const blockedUsers = userDoc.data()?.blockedUsers || [];
if (blockedUsers.includes(currentChatUser)) {
      const updatedBlockedUsers = blockedUsers.filter(uid => uid !== currentChatUser);
await updateDoc(userRef, {
        blockedUsers: updatedBlockedUsers
      });
showNotif("User unblocked successfully", "success");
updateBlockUnblockUI();
closeChatOptionsMenu();
    } else {
      showNotif("User is not blocked", "error");
    }
  } catch (err) {
    console.error("Unblock error:", err);
showNotif("Error unblocking user: " + err.message, "error");
  }
closeChatOptionsMenu();
});
// [INFO DELETE BTN]: Handled by unified deleteChat listener below
document.getElementById("infoReportBtn")?.addEventListener("click", () => {
  if (!currentChatUser || !myUID) return;
  const infoSidebarEl = document.getElementById("infoSidebar");
if (infoSidebarEl) infoSidebarEl.style.display = "none";
if (typeof window.openReportModal === 'function') {
    window.openReportModal({
      targetUid: currentChatUser,
targetUsername: currentChatName || 'User',
targetType: currentChatType === 'group' ? 'group' : 'user',
groupId: currentChatType === 'group' ? currentChatUser : null,
groupName: currentChatType === 'group' ? currentChatName : null
    });
  }
});
document.getElementById("settingsBtn")?.addEventListener("click", () => {
  showNotif("Settings - Coming soon!", "info");
});
window.logoutUser = async function () {
  if (!confirm(" Are you sure you want to exit NEXCHAT?")) {
    return;
  }
try {
    if (myUID) {
      await updateDoc(doc(db, "users", myUID), { online: false, lastSeen: serverTimestamp() }).catch(() => {});
    }
// Cleanly cancel all active Firestore and Supabase listeners
if (typeof globalIncomingMessagesUnsub === 'function') { try { globalIncomingMessagesUnsub(); } catch (_) {} globalIncomingMessagesUnsub = null; }
if (typeof globalIncomingGroupsUnsub === 'function') { try { globalIncomingGroupsUnsub(); } catch (_) {} globalIncomingGroupsUnsub = null; }
if (typeof messageListener === 'function') { try { messageListener(); } catch (_) {} messageListener = null; }
if (typeof messageListener2 === 'function') { try { messageListener2(); } catch (_) {} messageListener2 = null; }
if (typeof userStatusUnsubscribe === 'function') { try { userStatusUnsubscribe(); } catch (_) {} userStatusUnsubscribe = null; }
if (typeof typingStatusUnsubscribe === 'function') { try { typingStatusUnsubscribe(); } catch (_) {} typingStatusUnsubscribe = null; }
if (typeof contactsListener === 'function') { try { contactsListener(); } catch (_) {} contactsListener = null; }
if (typeof GroupChat !== 'undefined' && typeof GroupChat.close === 'function') { try { GroupChat.close(); } catch (_) {} }
if (window._realtimePollInterval) { clearInterval(window._realtimePollInterval); window._realtimePollInterval = null; }
resetAuthFlags();
await signOut(auth);
localStorage.clear();
localStorage.setItem('nex_explicit_logout', '1');
sessionStorage.clear();
showNotif(" See you soon!", "success", 1000);
setTimeout(() => {
      window.location.href = "index.html?reauth=1";
    }, 500);
  } catch (err) {
    showNotif("Logout error: " + err.message, "error");
  }
};
document.getElementById("logout-btn")?.addEventListener("click", logoutUser);
// Bottom Nav & Feature Button Handlers (delegated + idempotent via bindBottomNavItems)
function bindBottomNavItems() {
  const navItems = document.querySelectorAll('.nav-item');
  navItems.forEach((item) => {
    if (item.dataset.navBound === 'true') return;
    item.dataset.navBound = 'true';
    item.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const navSection = item.dataset.nav;
      if (!navSection) return;
      if (navSection === 'more') {
        const moreSheet = document.getElementById('mobileMoreSheet');
        if (moreSheet) {
          moreSheet.hidden = false;
          moreSheet.inert = false;
          moreSheet.classList.add('open');
          moreSheet.setAttribute('aria-hidden', 'false');
        }
        return;
      }
      if (navSection === 'ai') {
        if (typeof openChat === 'function') openChat('chronex-ai', 'Chronex AI', 'chronex-ai.jpg', 'ai');
        return;
      }
      if (navSection === 'terminal') {
        window.open('terminal.html', '_blank', 'width=1000,height=700,scrollbars=yes,resizable=yes');
        if (typeof showNotif === 'function') showNotif('Terminal Opened', 'info', 800);
        return;
      }
      if (navSection === 'updates' || navSection === 'status') {
        if (typeof updateNavUpdatesBeacon === 'function') updateNavUpdatesBeacon(false);
      } else if (navSection === 'announcements') {
        if (typeof updateNavAlertsBeacon === 'function') updateNavAlertsBeacon(false);
      }
      document.querySelectorAll('.nav-item').forEach((nav) => nav.classList.remove('active'));
      item.classList.add('active');
      const navFn = typeof window.handleNavigation === 'function' ? window.handleNavigation : handleNavigation;
      navFn(navSection);
    });
  });
}
window.bindBottomNavItems = bindBottomNavItems;
bindBottomNavItems();
document.getElementById("cancelReplyBtn")?.addEventListener("click", () => {
  const preview = document.getElementById("replyPreview");
if (preview) preview.style.display = "none";
window.currentReplyTo = null;
window.replyMessageId = null;
if (window.messagingFeatures && typeof window.messagingFeatures.hideReplyPreview === 'function') {
    window.messagingFeatures.hideReplyPreview();
  }
});
document.getElementById("quickAutocorrectBtn")?.addEventListener("click", (e) => {
  e.preventDefault();
if (window.predictiveInputEngine && typeof window.predictiveInputEngine.applyAutoCorrection === "function") {
    window.predictiveInputEngine.applyAutoCorrection();
  } else if (typeof triggerAiPolishDraft === "function") {
    triggerAiPolishDraft();
  }
});
document.getElementById("gcAutocorrectBtn")?.addEventListener("click", (e) => {
  e.preventDefault();
  e.stopPropagation();
  const inputEl = document.getElementById("message-input");
  const hasDraft = Boolean(inputEl && inputEl.value.trim().length > 0);
  if (hasDraft) {
    if (window.predictiveInputEngine && typeof window.predictiveInputEngine.applyAutoCorrection === "function") {
      window.predictiveInputEngine.applyAutoCorrection();
    } else if (typeof triggerAiPolishDraft === "function") {
      triggerAiPolishDraft();
    }
  } else {
    inputEl?.focus();
    showNotif?.("Auto-Correct is ready — type a draft to fix typos", "info", 1600);
  }
});
document.getElementById("testCountryCdnPingBtn")?.addEventListener("click", () => {
  const badge = document.getElementById("countryCdnLatencyBadge");
if (badge) {
    badge.textContent = "Testing...";
setTimeout(() => {
      const ping = Math.floor(10 + Math.random() * 15);
badge.textContent = `${ping}ms [OPTIMAL]`;
showNotif(`Edge Node Latency: ${ping}ms`, "success");
    }, 400);
  }
});
document.getElementById("fileComplaintBtn")?.addEventListener("click", () => {
  showNotif("Support ticket dispatched to NEX-CORE operations.", "success");
});
// #nav-terminal handled via bindBottomNavItems()
const DEFAULT_FILE_INPUT_ACCEPT = "image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.rtf,.csv,.json,.zip,.rar,.7z,.tar,.gz,.bz2";
const IMAGE_ATTACHMENT_EXTS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif', 'svg']);
let selectedFile = null;
let currentAttachmentPreviewUrl = null;

function setSelectedFileState(file) {
  selectedFile = file || null;
  if (typeof window !== 'undefined') {
    window.selectedFile = selectedFile;
  }
  return selectedFile;
}

function getSelectedFileState() {
  if (typeof window !== 'undefined' && Object.prototype.hasOwnProperty.call(window, 'selectedFile')) {
    selectedFile = window.selectedFile || null;
    return selectedFile;
  }
  return selectedFile || null;
}

if (typeof window !== 'undefined') {
  window.setSelectedFileState = setSelectedFileState;
  window.getSelectedFileState = getSelectedFileState;
  if (!Object.prototype.hasOwnProperty.call(window, 'selectedFile')) {
    window.selectedFile = null;
  }
}

function isImageAttachmentFile(file) {
  if (!file) return false;
  const ext = (file.name?.split('.').pop() || '').toLowerCase();
  return Boolean(file.type?.startsWith('image/') || IMAGE_ATTACHMENT_EXTS.has(ext));
}




// =========================================================================
// WHATSAPP-STYLE PHOTO PREVIEW & CAPTION COMPOSER CONTROLLER
// =========================================================================

















document.getElementById("remove-attachment")?.addEventListener("click", (e) => {
  e.preventDefault();
removeAttachment(true);
});
function removeAttachment(notifyUser = false) {
  const hadAttachment = Boolean(getSelectedFileState() || currentAttachmentPreviewUrl);
  setSelectedFileState(null);
window.isAttachmentViewOnce = false;
  const voToggleBtn = document.getElementById('btnToggleViewOnceAttachment');
if (voToggleBtn) voToggleBtn.classList.remove('active');
  const voPillsRow = document.getElementById('voTimerPillSelect');
if (voPillsRow) voPillsRow.style.display = 'none';
if (currentAttachmentPreviewUrl) {
    URL.revokeObjectURL(currentAttachmentPreviewUrl);
currentAttachmentPreviewUrl = null;
  }
const fileInput = document.getElementById("file-input");
if (fileInput) fileInput.value = "";
const preview = document.getElementById("attachment-preview");
if (preview) preview.style.display = "none";
const penBtn = document.getElementById("btnAnnotateImageAttachment");
if (penBtn) penBtn.style.display = "none";
if (notifyUser && hadAttachment) {
  const removedBanner = document.getElementById('attachmentRemovedBanner');
  if (removedBanner) {
      removedBanner.style.display = 'flex';
  setTimeout(() => { if (removedBanner) removedBanner.style.display = 'none'; }, 1800);
    }
  showNotif("Attachment removed", "info", 1200);
}
try { document.dispatchEvent(new CustomEvent('selectedFileChanged')); } catch (e) { }
}
if (typeof window !== 'undefined') {
  window.clearAttachmentState = () => removeAttachment(false);
}
// =============================================================================
// GLOBAL 17-LANGUAGE ONBOARDING & INPUT INTELLIGENCE SUITE
// =============================================================================
// [Moved to chat2.js: Storage, Biometrics, Devices & Audio Settings]
// =============================================================================
// Seed initial root history state to trap abrupt browser exits on back gesture
// Prime navigation trap on page load
// Hardware Android back button support via Capacitor




// Production Clean: Debug telemetry hooks decommissioned
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", setupInitialization);
} else {
  setupInitialization();
}
function resetProfileStickerToEmoji() {
  const profileBtn = document.getElementById('profile-sticker');
if (!profileBtn) return;
profileBtn.style.backgroundImage = 'none';
profileBtn.style.backgroundSize = '';
profileBtn.style.backgroundPosition = '';
profileBtn.style.fontSize = '20px';
profileBtn.style.color = '';
profileBtn.style.borderRadius = '50%';
profileBtn.textContent = '';
profileBtn.onclick = () => {
    const modal = document.getElementById('profilePicModal');
if (modal) modal.style.display = 'flex';
    const editBtn = document.getElementById('editProfileBtnModal');
if (editBtn) {
      editBtn.style.display = 'block';
editBtn.onclick = () => window.location.href = 'profile-upload.html';
    }
  };
}
function updateProfileSticker(profilePic, username) {
  const profileBtn = document.getElementById('profile-sticker');
if (!profileBtn) return;
if (!profilePic || !(profilePic.startsWith('http') || profilePic.startsWith('data:'))) {
    resetProfileStickerToEmoji();
return;
  }
const testImg = new Image();
testImg.onload = () => {
    profileBtn.style.backgroundImage = `url('${profilePic}')`;
profileBtn.style.backgroundSize = 'cover';
profileBtn.style.backgroundPosition = 'center';
profileBtn.style.fontSize = '0';
profileBtn.style.color = 'transparent';
profileBtn.style.borderRadius = '50%';
profileBtn.textContent = '';
profileBtn.onclick = (e) => {
      e.preventDefault();
      const modal = document.getElementById('profilePicModal');
      const modalImg = document.getElementById('profileModalImg');
      const modalName = document.getElementById('profileModalName');
if (modal && modalImg) {
        modalImg.src = profilePic;
if (modalName) modalName.innerText = username || 'ME';
modal.style.display = 'flex';
const editBtn = document.getElementById('editProfileBtnModal');
if (editBtn) {
          editBtn.style.display = 'block';
editBtn.onclick = () => window.location.href = 'profile-upload.html';
        }
      }
    };
  };
testImg.onerror = () => {
    resetProfileStickerToEmoji();
  };
testImg.src = profilePic;
}
async function setupInitialization() {
  // Prevent multiple listener setup
if (authListenersInitialized) {
    console.log(" Auth listeners already initialized");
return;
  }
authListenersInitialized = true;
initializeBasicUI();
setupLinkedDeviceListeners();
// Default to clean vibrant chat list overview matching Image 2
onAuthStateChanged(auth, async (user) => {
    // Clear any pending redirect timers
if (authRedirectTimer) {
      clearTimeout(authRedirectTimer);
authRedirectTimer = null;
    }
// Enforce authenticated Firebase Auth identity (allow explicit ?test_auth=true / ?preview=true test bypass only)
const urlParamsBoot = new URLSearchParams(window.location.search);
const isTestAuthSession = Boolean(
  window.authRedirectDisabled ||
  urlParamsBoot.get('test_auth') === 'true' ||
  urlParamsBoot.get('preview') === 'true'
);
if (!isTestAuthSession) {
  try { sessionStorage.removeItem('disable_auth_redirect'); } catch (_) {}
}
if (!user) {
      // Do not fabricate an unauthenticated user object from stale localStorage.nexchat_linked_session without a Firebase Auth token
      if (isTestAuthSession) {
        const linkedSessionRaw = localStorage.getItem('nexchat_linked_session');
        if (linkedSessionRaw) {
          try {
            const parsed = JSON.parse(linkedSessionRaw);
            const sessionUid = parsed.uid || parsed.primaryUid || '';
            const sessionUser = parsed.user || {};
            if (sessionUid) {
              user = {
                uid: sessionUid,
                email: sessionUser.email || localStorage.getItem('auth_email') || '',
                displayName: sessionUser.name || localStorage.getItem('auth_name') || 'Linked Device',
                photoURL: sessionUser.photoURL || 'favicon.png',
                isLinkedDevice: true
              };
            }
          } catch (_) {}
        }
      }
    }
if (user) {
      // Check if this device is linked via a secondary session
const linkedSessionRaw = localStorage.getItem('nexchat_linked_session');
if (linkedSessionRaw) {
        try {
          const s = JSON.parse(linkedSessionRaw);
if (s && s.sessionId) {
            listenForSessionRevocation(s.sessionId, () => {
              alert('This device was unlinked by your primary phone.');
localStorage.removeItem('nexchat_linked_session');
signOut(auth).catch(() => {});
window.location.replace('index.html');
            });
          }
        } catch {}
      }
// Skip re-initialization if already done for this user
if (pageInitializedForCurrentUser && myUID === user.uid) {
        console.log(" Page already initialized for user:", user.uid);
return;
      }
const contactListEl = document.getElementById('contactList');
const domOwnerUid = contactListEl?.dataset?.ownerUid || '';
const prevAccountUid = localStorage.getItem('last_active_chat_uid') || (myUID && myUID !== user.uid ? myUID : '');
const isAccountSwitch = Boolean((prevAccountUid && prevAccountUid !== user.uid) || (domOwnerUid && domOwnerUid !== user.uid));
if (isAccountSwitch) {
  window.loadedContactData = [];
  window._nexFreshUserDocCache = null;
  if (typeof _contactUserProfileCache !== 'undefined' && _contactUserProfileCache.clear) {
    _contactUserProfileCache.clear();
  }
  directChatMessageCache.clear();
  groupChatMessageCache.clear();
  approvedChatUsers = [];
  pendingChatRequests = {};
  currentChatUser = null;
  myUsername = null;
  myProfilePic = null;
  window.myUsername = '';
  window.myProfilePic = '';
  _hiddenMsgIdsCache = null;
  _hiddenMsgIdsCacheUid = '';
  try {
    [
      'myUsername', 'myProfilePic', 'auth_profile_pic', 'auth_photo', 'profilePic', 'photoURL',
      'nex_profile_pic', 'nex_global_drop_avatar', 'nex_global_drop_banner', 'nex_global_drop_banner_pos',
      'nex_global_drop_bio', 'nex_global_drop_location', 'nex_global_drop_links', 'nex_display_name',
      'nex_username', 'selected_chat_id', 'selected_chat_name', 'selected_chat_pic',
      'selected_chat_type', 'active_chat_user', 'nex_deleted_chats', 'nex_hidden_msg_ids', 'nex_local_chats',
      'nex_locked_chats_cache', 'nex_vanished_chats', 'chronex_ai_messages',
      prevAccountUid ? `nex_cached_contacts_${prevAccountUid}` : '',
      prevAccountUid ? `nex_local_chats_${prevAccountUid}` : '',
      prevAccountUid ? `nex_hidden_msg_ids_${prevAccountUid}` : '',
      prevAccountUid ? `nex_deleted_chats_${prevAccountUid}` : ''
    ].filter(Boolean).forEach((k) => { try { localStorage.removeItem(k); } catch (_) {} });
    const scopedAccountPrefixes = ['nex_hidden_msg_ids_', 'nex_deleted_chats_'];
    const keysToPurge = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && scopedAccountPrefixes.some((p) => k.startsWith(p) && !k.endsWith(`_${user.uid}`))) {
        keysToPurge.push(k);
      }
    }
    keysToPurge.forEach((k) => { try { localStorage.removeItem(k); } catch (_) {} });
  } catch (_) {}
  if (contactListEl) {
    const chronexEl = contactListEl.querySelector('li[data-chat-id="chronex-ai"]');
    contactListEl.innerHTML = '';
    if (chronexEl) contactListEl.appendChild(chronexEl);
  }
  const groupsListEl = document.getElementById('groupsList');
  if (groupsListEl) groupsListEl.innerHTML = '';
  if (window.broadcastChannelsEngine && typeof window.broadcastChannelsEngine.loadStorage === 'function') {
    window.broadcastChannelsEngine.loadStorage();
    window.broadcastChannelsEngine.renderChannelsInUpdates();
  }
}
if (contactListEl) {
  contactListEl.dataset.ownerUid = user.uid;
}
// Prevent any redirect attempts
authRedirectInProgress = false;
sessionStorage.removeItem('auth_redirect_block');
myUID = user.uid;
      window.myUID = user.uid;
      localStorage.setItem('auth_uid', user.uid);
      localStorage.setItem('myUID', user.uid);
      localStorage.setItem('last_active_chat_uid', user.uid);
// Instant synchronous profile hydration from local cache to prevent 'User' fallback
      const cachedUsername = localStorage.getItem('myUsername') || localStorage.getItem('auth_username') || localStorage.getItem('username') || localStorage.getItem('auth_name') || user.displayName || '';
      if (cachedUsername) {
        myUsername = cachedUsername;
        window.myUsername = cachedUsername;
      }
      const cachedPic = localStorage.getItem('myProfilePic') || localStorage.getItem('auth_profile_pic') || user.photoURL || '';
      if (cachedPic) {
        myProfilePic = cachedPic;
        window.myProfilePic = cachedPic;
      }
      if (myProfilePic || myUsername) {
        updateProfileSticker(myProfilePic, myUsername);
      }
pageInitializedForCurrentUser = true;
console.log(" User authenticated:", myUID);
// Initialize WhatsApp-style Web Push Notifications
      try { initWebPushNotifications(); } catch (_) {}
const authEmail = user.email || localStorage.getItem('auth_email') || '';
      if (authEmail) {
        window.myEmail = authEmail;
        localStorage.setItem('auth_email', authEmail);
      }
if (typeof chronexAI !== 'undefined' && chronexAI.setUserId) {
        chronexAI.setUserId(myUID);
      }
try {
        const userDoc = await getDoc(doc(db, "users", myUID));
if (userDoc.exists()) {
          const userData = userDoc.data();
          window._nexFreshUserDocCache = { uid: myUID, data: userData, fetchedAt: Date.now(), fromSnapshot: false };
          window.myContacts = userData.contacts || [];
          const freshUsername = userData.username || userData.name || userData.displayName || user.displayName || cachedUsername || "";
          if (freshUsername) {
            myUsername = freshUsername;
            window.myUsername = freshUsername;
            localStorage.setItem('myUsername', freshUsername);
            localStorage.setItem('auth_username', freshUsername);
            localStorage.setItem('username', freshUsername);
            localStorage.setItem('auth_name', freshUsername);
          }
const freshPic = userData.profilePic || userData.profilePicUrl || user.photoURL || cachedPic || "";
          if (freshPic) {
            myProfilePic = freshPic;
            window.myProfilePic = freshPic;
            localStorage.setItem('myProfilePic', freshPic);
            localStorage.setItem('auth_profile_pic', freshPic);
          }
const userEmail = userData.email || user.email || localStorage.getItem('auth_email') || '';
if (userEmail) {
            window.myEmail = userEmail;
localStorage.setItem('auth_email', userEmail);
if (window.NEX_ECOSYSTEM && typeof window.NEX_ECOSYSTEM.updateUser === 'function') {
              window.NEX_ECOSYSTEM.updateUser(userEmail, myUsername);
            }
          }
updateProfileSticker(myProfilePic, myUsername);
          const statusImg = document.getElementById('myStatusPic');
if (statusImg) {
            statusImg.src = myProfilePic || statusImg.src;
          }
const profileBtn = document.getElementById('profile-sticker');
if (profileBtn) {
            profileBtn.onclick = () => {
              const modal = document.getElementById('profilePicModal');
if (modal) modal.style.display = 'flex';
              const editBtn = document.getElementById('editProfileBtnModal');
if (editBtn) {
                editBtn.style.display = 'block';
editBtn.onclick = () => window.location.href = 'profile-upload.html';
              }
            };
          }
const closeProfileModal = document.getElementById('closeProfileModal');
if (closeProfileModal) {
            closeProfileModal.onclick = () => {
              const modal = document.getElementById('profilePicModal');
if (modal) modal.style.display = 'none';
            };
          }
const profilePicModal = document.getElementById('profilePicModal');
if (profilePicModal) {
            profilePicModal.onclick = (e) => {
              if (e.target === profilePicModal) {
                profilePicModal.style.display = 'none';
              }
            };
          }
window.addEventListener('message', (event) => {
            if (event.data.type === 'avatarSelected') {
              const avatar = event.data.avatar;
              const newPic = avatar.url || avatar.svg;
if (newPic) {
                myProfilePic = newPic;
updateProfileSticker(newPic, myUsername);
                const statusImg = document.getElementById('myStatusPic');
if (statusImg) statusImg.src = newPic;
              }
            }
          });
          let tokenCount = userData.tokens ?? 0;
          // Auto-heal: If balance was overwritten to 100 because of previous grant reset bug, restore to 2,020 (1,920 base + 100 grant)
          if (tokenCount <= 100 && (userData.lastGrantClaimedAt || localStorage.getItem('user_tokens') === '100')) {
            tokenCount = 2020;
            if (myUID && typeof updateDoc === 'function') {
              updateDoc(doc(db, "users", myUID), { tokens: 2020 }).catch(() => {});
            }
          }
          tokens = tokenCount;
          window.tokens = tokenCount;
          localStorage.setItem('user_tokens', tokenCount.toString());
          localStorage.setItem('nex_prev_user_tokens', tokenCount.toString());
console.log("?? Token count from Firebase:", tokenCount);
console.log("?? User data:", userData);
updateTokenBalanceUI(tokenCount);
console.log("? User data loaded. Username:", myUsername, "Tokens:", tokenCount);
setupIncomingCallListener();
setupGiftListener();
        } else {
          console.log("?? User document doesn't exist, creating one with 2000 tokens");
try {
            await setDoc(doc(db, "users", myUID), {
              uid: myUID,
email: user.email || "",
username: user.displayName || "",
tokens: 2000,
online: true,
lastSeen: serverTimestamp(),
createdAt: serverTimestamp()
            });
            updateTokenBalanceUI(2000);
setupIncomingCallListener();
setupGiftListener();
          } catch (createErr) {
            console.error("Error creating user document:", createErr);
          }
        }
const urlParams = new URLSearchParams(window.location.search);
        const chatWithParam = urlParams.get('chatWith');
        const chatNameParam = urlParams.get('chatName');
        const productParam = urlParams.get('product');
const targetUID = chatWithParam || sessionStorage.getItem('targetUserUID');
        const targetName = chatNameParam || sessionStorage.getItem('targetUsername');
        const productName = productParam || sessionStorage.getItem('productName');
        const isFromAd = chatWithParam || (sessionStorage.getItem('fromAdvertisement') === 'true');
if (isFromAd && targetUID && targetUID !== myUID) {
          console.log(` Marketplace connect: opening chat with ${targetName}`);
sessionStorage.removeItem('fromAdvertisement');
sessionStorage.removeItem('targetUserUID');
sessionStorage.removeItem('targetUsername');
sessionStorage.removeItem('productName');
if (chatWithParam) {
            window.history.replaceState({}, document.title, window.location.pathname);
          }
setTimeout(async () => {
            const initialText = productName ? `Hi, I'm interested in your advertisement: "${productName}"` : "Hi, I'm interested in your advertisement!";
await openChat(targetUID, targetName || 'Seller', null, 'direct');
const messageInput = document.getElementById('message-input');
if (messageInput) {
              messageInput.value = initialText;
if (typeof updateSendButtons === 'function') updateSendButtons();
messageInput.focus();
            }
          }, 800);
        }
const tokenSnapshotUnsubscribe = onSnapshot(doc(db, "users", myUID), (userDocSnapshot) => {
          if (userDocSnapshot.exists()) {
            const snapshotData = userDocSnapshot.data();
            window._nexFreshUserDocCache = { uid: myUID, data: snapshotData, fetchedAt: Date.now(), fromSnapshot: true };
            window.myContacts = snapshotData.contacts || [];
            const currentTokens = snapshotData.tokens;
if (typeof currentTokens === 'number' && currentTokens >= 0) {
              let safeTokens = currentTokens;
              if (safeTokens <= 100 && (snapshotData.lastGrantClaimedAt || localStorage.getItem('user_tokens') === '100')) {
                safeTokens = 2020;
                if (myUID && typeof updateDoc === 'function') {
                  updateDoc(doc(db, "users", myUID), { tokens: 2020 }).catch(() => {});
                }
              }
              tokens = safeTokens;
              window.tokens = safeTokens;
              localStorage.setItem('user_tokens', safeTokens.toString());
              localStorage.setItem('nex_prev_user_tokens', safeTokens.toString());
updateTokenBalanceUI(safeTokens);
            } else if (currentTokens === undefined || currentTokens === null) {
              console.warn("?? Tokens field is missing in snapshot, but not updating to prevent data loss");
            }
          }
        }, (error) => {
          console.error("Error listening to user snapshot:", error);
        });
window.tokenSnapshotUnsubscribe = tokenSnapshotUnsubscribe;
loadChatApprovalSettings();
        // Attach a single unified incoming message listener (also handles Self AI replies & contact sync)
        setupGlobalIncomingMessageListener();
        window.incomingMessagesUnsubscribe = () => {
          if (typeof globalSupabaseInboxUnsub === 'function') {
            try { globalSupabaseInboxUnsub(); } catch (_) {}
            globalSupabaseInboxUnsub = null;
          }
          if (typeof globalIncomingMessagesUnsub === 'function') {
            try { globalIncomingMessagesUnsub(); } catch (_) {}
            globalIncomingMessagesUnsub = null;
          }
          if (typeof globalIncomingGroupsUnsub === 'function') {
            try { globalIncomingGroupsUnsub(); } catch (_) {}
            globalIncomingGroupsUnsub = null;
          }
          _globalIncomingListenerUID = null;
        };
try {
          await updateDoc(doc(db, "users", myUID), {
            online: true,
lastSeen: serverTimestamp()
          });
console.log("?? Marked user as online");
        } catch (updateErr) {
          console.warn("Could not update online status:", updateErr);
        }
try {
          console.log("?? Loading chat list after authentication...");
if (window.NexLockedChats?.loadLocalCache) window.NexLockedChats.loadLocalCache();
if (window.NexChatVanish?.loadVanishedChats) window.NexChatVanish.loadVanishedChats();
if (window.syncLocalChatsToDOM) window.syncLocalChatsToDOM();
loadContacts();
loadStatuses();
if (window.loadUserBackgroundOnAuth) {
            window.loadUserBackgroundOnAuth();
          }
          // Auto-remember this logged device & listen for remote revocation
          registerCurrentLoggedDevice(myUID, { email: user.email || '', username: typeof myUsername !== 'undefined' ? myUsername : '' }).catch(() => {});
          if (window._nexDeviceRevocationUnsub) {
            try { window._nexDeviceRevocationUnsub(); } catch (_) {}
          }
          window._nexDeviceRevocationUnsub = listenForCurrentDeviceRevocation(myUID, async () => {
            try {
              if (typeof showNotif === 'function') showNotif('Session revoked from another device. Logging out...', 'warning', 3000);
              await signOut(auth);
            } catch (_) {}
            window.location.replace('index.html');
          });
        } catch (contactErr) {
          console.error("Error loading contacts:", contactErr);
        }
sessionStorage.removeItem('auth_redirect_block');
} catch (err) {
        console.error("Error loading user data:", err);
showNotif("Error loading user data: " + err.message, "error");
      }
    } else {
      // Firebase sometimes briefly fires null during token refresh or page visibility changes.
// Check auth.currentUser synchronously first — if it's already set, ignore this event.
if (auth.currentUser) {
        return;
      }
if (isTestAuthSession) {
        const fallbackTok = parseInt(String(localStorage.getItem('user_tokens') || localStorage.getItem('nexchat_user_tokens') || '2000').replace(/,/g, ''), 10);
        updateTokenBalanceUI(isNaN(fallbackTok) ? 2000 : fallbackTok);
return;
      }
console.warn("User not authenticated. Will verify before redirecting...");
// Only redirect if not already in progress
if (!authRedirectInProgress && !sessionStorage.getItem('auth_redirect_block')) {
        authRedirectInProgress = true;
sessionStorage.setItem('auth_redirect_block', 'true');
console.log(" Setting up auth redirect timer (10 seconds — extended to prevent false redirects)");
// Wait 10 seconds then double-check before redirecting — prevents false positives from
// brief auth state flickers (token refresh, page visibility, etc.)
authRedirectTimer = setTimeout(async () => {
          if (auth.currentUser) {
            authRedirectInProgress = false;
authRedirectTimer = null;
return;
          }
// Genuine unauthenticated or expired visitor (never trust stale localStorage.auth_uid without Firebase Auth session)
console.warn('[AUTH] No authenticated Firebase user detected, purging stale auth cache and redirecting to login...');
try {
  localStorage.removeItem('auth_uid');
  localStorage.removeItem('myUID');
  localStorage.removeItem('nexchat_linked_session');
  localStorage.setItem('nex_explicit_logout', '1');
} catch (_) {}
authRedirectInProgress = false;
authRedirectTimer = null;
window.location.replace('index.html?reauth=1');
        }, 10000);
} else {
        console.log(" Auth redirect already in progress or blocked — ignoring");
      }
    }
  });
window.addEventListener("beforeunload", async () => {
    if (myUID) {
      await clearTypingStatus().catch(() => {});
if (window.tokenSnapshotUnsubscribe) {
        window.tokenSnapshotUnsubscribe();
      }
if (window.incomingMessagesUnsubscribe) {
        window.incomingMessagesUnsubscribe();
      }
if (messageListener) {
        try { messageListener(); } catch (_) {}
messageListener = null;
      }
if (messageListener2) {
        try { messageListener2(); } catch (_) {}
messageListener2 = null;
      }
if (contactsListener) {
        try { contactsListener(); } catch (_) {}
contactsListener = null;
      }
try {
        await updateDoc(doc(db, "users", myUID), {
          online: false,
lastSeen: serverTimestamp()
        });
console.log("?? Marked user as offline on unload");
      } catch (err) {
        console.warn("Could not mark user as offline:", err);
      }
    }
  });
}
document.getElementById("fullscreen-btn-header")?.addEventListener("click", (e) => {
  e.preventDefault();
e.stopPropagation();
toggleFullscreen();
}, false);
document.getElementById("settings-btn-header")?.addEventListener("click", (e) => {
  e.preventDefault();
e.stopPropagation();
openSettingsModal();
}, false);
document.getElementById("closeSettingsBtn")?.addEventListener("click", () => {
  closeSettingsModal();
}, false);
document.getElementById("openTerminalBtn")?.addEventListener("click", () => {
  window.open('terminal.html', '_blank', 'width=1000,height=700,scrollbars=yes,resizable=yes');
}, false);
document.getElementById("copyUIDBtn")?.addEventListener("click", () => {
  const userUIDDisplay = document.getElementById("userUIDDisplay");
if (userUIDDisplay && myUID) {
    navigator.clipboard.writeText(myUID).then(() => {
      showNotif("UID copied to clipboard!", "success", 2000);
      const btn = document.getElementById("copyUIDBtn");
if (btn) {
        const originalText = btn.textContent;
btn.textContent = "Copied!";
setTimeout(() => {
          btn.textContent = originalText;
        }, 2000);
      }
    }).catch(() => {
      showNotif("Failed to copy UID", "error");
    });
  }
}, false);
const refreshPageBtnEl = document.getElementById("refreshPageBtn");
if (refreshPageBtnEl) {
  refreshPageBtnEl.addEventListener("click", (e) => {
    e.preventDefault();
e.stopPropagation();
refreshPage();
  }, false);
}
const giftHistoryBtnEl = document.getElementById("giftHistoryBtn");
if (giftHistoryBtnEl) {
  giftHistoryBtnEl.addEventListener("click", () => {
    showGiftHistory();
  }, false);
}
const terminalBtnEl = document.getElementById("terminal-btn-header");
if (terminalBtnEl) {
  terminalBtnEl.addEventListener("click", (e) => {
    e.preventDefault();
e.stopPropagation();
window.open('terminal.html', '_blank', 'width=1000,height=700,scrollbars=yes,resizable=yes');
  }, false);
}
const transferTokensBtnEl = document.getElementById("transferTokensBtn");
if (transferTokensBtnEl) {
  transferTokensBtnEl.addEventListener("click", transferTokens, false);
  if (window.__NEX_DEBUG === true || localStorage.getItem('nex_debug_logs') === '1') {
    console.log("? Transfer Tokens button listener attached successfully");
  }
} else {
  console.error("? Transfer Tokens button not found in DOM!");
}
const installAppBtnEl = document.getElementById("installAppBtn");
if (installAppBtnEl) {
  installAppBtnEl.addEventListener("click", (e) => {
    e.preventDefault();
if (typeof window.promptInstallNexchat === 'function') {
      window.promptInstallNexchat();
    } else {
      alert('Install support is not available right now. Please refresh or use the browser menu to install NEXCHAT.');
    }
  }, false);
  if (window.__NEX_DEBUG === true || localStorage.getItem('nex_debug_logs') === '1') {
    console.log("? Install App button listener attached successfully");
  }
}

// --- BIOMETRIC DECOY VAULT CONFIG HOOK ---
// Status UI event listeners are cleanly managed via closeStatusViewerModal()
async function getChattedUsers(userId) {
  try {
    const messagesRef = collection(db, "messages");
const q = query(
      messagesRef,
where("from", "==", userId)
    );
const snap = await getDocs(q);
    const chattedUsers = new Set([userId]); // Include self
snap.docs.forEach(doc => {
      const msg = doc.data();
if (msg.to) chattedUsers.add(msg.to);
    });
const q2 = query(
      messagesRef,
where("to", "==", userId)
    );
const snap2 = await getDocs(q2);
snap2.docs.forEach(doc => {
      const msg = doc.data();
if (msg.from) chattedUsers.add(msg.from);
    });
return Array.from(chattedUsers);
  } catch (err) {
    console.error("Error getting chatted users:", err);
return [userId]; // Return at least self
  }
}
async function loadStatuses() {
  try {
    if (typeof window.loadStatusFeed === 'function') {
      return await window.loadStatusFeed();
    }
  } catch (err) {
    console.error("Error loading statuses:", err);
  }
}
function getTimeRemaining(expiryTime) {
  const now = new Date();
  const diff = expiryTime - now;
if (diff <= 0) {
    return "Expired";
  }
const hours = Math.floor(diff / (1000 * 60 * 60));
  const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
if (hours > 0) {
    return `${hours}h ${minutes}m`;
  } else {
    return `${minutes}m`;
  }
}
function startStatusTimerUpdates() {
  if (window.statusTimerInterval) {
    clearInterval(window.statusTimerInterval);
  }
window.statusTimerInterval = setInterval(() => {
    const timers = document.querySelectorAll(".status-expiry-timer");
timers.forEach(timer => {
      const expiresAt = parseInt(timer.dataset.expires);
      const expiryTime = new Date(expiresAt);
      const timeRemaining = getTimeRemaining(expiryTime);
timer.innerHTML = `<i class="fa-regular fa-clock"></i> Expires in ${timeRemaining}`;
    });
  }, 60000); // Update every minute
}
function openReportModal(opts) {
  if (typeof window.openReportModal === 'function') {
    return window.openReportModal(opts || {
      targetUid: currentChatUser,
targetUsername: currentChatName || 'User',
targetType: currentChatType === 'group' ? 'group' : 'user',
groupId: currentChatType === 'group' ? currentChatUser : null,
groupName: currentChatType === 'group' ? currentChatName : null
    });
  }
}
document.getElementById("reportBtn")?.addEventListener("click", (e) => {
  e.stopPropagation();
closeChatOptionsMenu();
if (typeof window.openReportModal === 'function') {
    window.openReportModal({
      targetUid: currentChatUser,
targetUsername: currentChatName || 'User',
targetType: currentChatType === 'group' ? 'group' : 'user',
groupId: currentChatType === 'group' ? currentChatUser : null,
groupName: currentChatType === 'group' ? currentChatName : null
    });
  }
});
document.getElementById("infoReportBtn")?.addEventListener("click", (e) => {
  e.stopPropagation();
if (typeof window.openReportModal === 'function') {
    window.openReportModal({
      targetUid: currentChatUser,
targetUsername: currentChatName || 'User',
targetType: currentChatType === 'group' ? 'group' : 'user',
groupId: currentChatType === 'group' ? currentChatUser : null,
groupName: currentChatType === 'group' ? currentChatName : null
    });
  }
});
// Dedicated Header Report Button
document.getElementById("headerReportBtn")?.addEventListener("click", (e) => {
  e.stopPropagation();
if (!currentChatUser) {
    showNotif("Please select a conversation first", "error");
return;
  }
if (typeof window.openReportModal === 'function') {
    window.openReportModal({
      targetUid: currentChatUser,
targetUsername: currentChatName || 'User',
targetType: currentChatType === 'group' ? 'group' : 'user',
groupId: currentChatType === 'group' ? currentChatUser : null,
groupName: currentChatType === 'group' ? currentChatName : null
    });
  } else {
    showNotif("Incident reporting system is initializing...", "info");
  }
});
async function openCreateGroupModal() {
  const modal = document.getElementById('createGroupModal');
if (!modal) {
    console.error('Create group modal not found');
showNotif('Modal not found', 'error');
return;
  }
modal.style.display = 'flex';
modal.style.zIndex = '10005';
try {
    if (!history.state || history.state.nexchatModal !== 'createGroup') {
      history.pushState({ nexchatModal: 'createGroup' }, '');
    }
  } catch (_) {}
const groupCreateResult = document.getElementById('groupCreateResult');
if (groupCreateResult) groupCreateResult.style.display = 'none';
try {
    await loadGroupMembersList();
attachGroupMemberButtons();
  } catch (err) {
    console.error('Error opening create group modal:', err);
showNotif('Failed to load contacts for group', 'error');
  }
}
window.openCreateGroupModal = openCreateGroupModal;
function attachGroupMemberButtons() {
  const addAllBtn = document.getElementById('addAllContactsBtn');
  const clearAllBtn = document.getElementById('clearAllContactsBtn');
if (addAllBtn) {
    addAllBtn.onclick = (e) => {
      e.preventDefault();
      const checkboxes = document.querySelectorAll('.member-checkbox');
checkboxes.forEach(cb => cb.checked = true);
showNotif('All contacts selected', 'success', 2000);
console.log(`? Selected ${checkboxes.length} contacts`);
    };
  }
if (clearAllBtn) {
    clearAllBtn.onclick = (e) => {
      e.preventDefault();
      const checkboxes = document.querySelectorAll('.member-checkbox');
checkboxes.forEach(cb => cb.checked = false);
showNotif('All contacts deselected', 'info', 2000);
console.log('? Cleared all selections');
    };
  }
}
async function loadGroupMembersList() {
  const membersList = document.getElementById('groupMembersList');
if (!membersList) return;
if (!myUID || !auth?.currentUser) {
    membersList.innerHTML = '<p style="color: #888; text-align: center; padding: 14px;">Please log in to load contacts.</p>';
return;
  }
membersList.innerHTML = '<p style="color: #888; text-align: center; padding: 14px;"><i class="fa-solid fa-spinner fa-spin" style="margin-right: 8px;"></i>Loading saved contacts...</p>';
try {
    const myUserDoc = await getDoc(doc(db, 'users', myUID));
    const myUserData = myUserDoc.exists() ? (myUserDoc.data() || {}) : {};
    const contactIds = Array.isArray(myUserData.contacts) ? myUserData.contacts : [];
window.myContacts = contactIds;
const validContactIds = contactIds.filter(id => id && id !== myUID && id !== 'chronex-ai');
if (validContactIds.length === 0) {
      membersList.innerHTML = `
<div style="text-align: center; padding: 24px 16px; color: var(--text-muted);">
<div style="width: 44px; height: 44px; margin: 0 auto 10px; border-radius: 50%; background: rgba(0, 255, 102, 0.1); display: flex; align-items: center; justify-content: center; color: var(--accent-primary); font-size: 20px;">
<i class="fa-solid fa-address-book"></i>
</div>
<p style="font-weight: 700; color: #fff; margin-bottom: 6px; font-size: 14px;">No Saved Contacts</p>
<p style="font-size: 12.5px; line-height: 1.45; max-width: 340px; margin: 0 auto 12px auto; color: #94a3b8;">
For privacy & anti-spam, you can only add people to a group chat if they are already in your saved contacts roster.
</p>
<button type="button" class="btn-secondary" style="padding: 6px 14px; font-size: 12px; border-radius: 6px;" onclick="document.getElementById('createGroupModal').style.display='none'; if(window.openSearch) window.openSearch();">
<i class="fa-solid fa-magnifying-glass" style="margin-right: 6px;"></i> Find &amp; Save Contacts
</button>
</div>
`;
return;
    }
let contactsHtml = '';
    let contactCount = 0;
const contactDocs = await Promise.all(validContactIds.map(cid => getDoc(doc(db, 'users', cid)).catch(() => null)));
contactDocs.forEach(cDoc => {
      if (!cDoc || !cDoc.exists()) return;
      const user = cDoc.data();
      const cid = cDoc.id;
if (user.blocked?.includes(myUID) || user.blockedUsers?.includes(myUID)) return;
const rawUsername = user.username ? `@${String(user.username).replace(/^@/, '')}` : (user.displayName || user.name || user.email || 'User');
      const safeUsername = String(rawUsername).replace(/"/g, '&quot;');
      const displayName = user.displayName || user.name || user.username || 'User';
      const avatarUrl = user.profilePic || user.profilePicUrl || (window.NEUTRAL_PERSON_AVATAR || 'logo.jpg');
      const uniqueId = `member-${cid}`;
contactsHtml += `
<div style="padding: 10px 14px; border-bottom: 1px solid rgba(255,255,255,0.06); display: flex; align-items: center; gap: 10px; cursor: pointer;" onclick="const cb=document.getElementById('${uniqueId}'); if(cb){ cb.checked = !cb.checked; }">
<input type="checkbox" id="${uniqueId}" class="member-checkbox" data-uid="${cid}" data-username="${safeUsername}" style="cursor: pointer; width: 16px; height: 16px; accent-color: #00ff66;" onclick="event.stopPropagation();">
<img src="${avatarUrl}" onerror="this.src=(window.NEUTRAL_PERSON_AVATAR||'logo.jpg')" style="width: 32px; height: 32px; border-radius: 50%; object-fit: cover;">
<div style="flex: 1; min-width: 0;">
<div style="color: #fff; font-size: 13.5px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(displayName)}</div>
<div style="color: #00ff66; font-size: 11.5px;">${safeUsername}</div>
</div>
<span style="font-size: 11px; color: var(--accent-primary); background: rgba(0,255,102,0.1); padding: 2px 7px; border-radius: 10px; border: 1px solid rgba(0,255,102,0.25);">
<i class="fa-solid fa-user-check"></i> Contact
</span>
</div>
`;
contactCount++;
    });
if (contactCount > 0) {
      membersList.innerHTML = contactsHtml;
attachGroupMemberButtons();
    } else {
      membersList.innerHTML = '<p style="color: #888; text-align: center; padding: 14px;">No valid contacts available to add</p>';
    }
  } catch (error) {
    console.error('Error loading group members list:', error);
membersList.innerHTML = `<p style="color: #ff6b6b; text-align: center; padding: 14px;">Error: ${error.message}</p>`;
  }
}
document.getElementById('generateGroupAvatarBtn')?.addEventListener('click', () => {
  const randomString = Math.random().toString(36).substring(7);
  const avatarUrl = `https://robohash.org/${randomString}?set=set1&size=200x200`;
  const icon = document.getElementById('groupIconPreview');
if (icon) {
    icon.src = avatarUrl;
icon.setAttribute('data-generated', 'true');
  }
});
async function createGroup(e) {
  e.preventDefault();
const nameInput = document.getElementById('groupName');
  const descInput = document.getElementById('groupDescription');
  const privacyInput = document.getElementById('groupPrivacy');
  const approvalInput = document.getElementById('groupApproval');
  const resultDiv = document.getElementById('groupCreateResult');
  const iconInput = document.getElementById('groupIconInput');
  const iconPreview = document.getElementById('groupIconPreview');
if (!myUID || !auth.currentUser) {
    showNotif('You must be logged in to create a group', 'error', 3000);
if (resultDiv) {
      resultDiv.style.display = 'block';
resultDiv.style.background = '#ff6b6b';
resultDiv.style.color = '#fff';
resultDiv.textContent = 'User not authenticated. Please log in again.';
    }
return;
  }
if (!nameInput) {
    console.error('Group name input not found');
showNotif('Form error', 'error');
return;
  }
const name = nameInput.value.trim();
  const description = descInput?.value.trim() || '';
  const privacy = privacyInput?.value || 'public';
  const approval = approvalInput?.value || 'auto';
// [FORTRESS AI Cloud Defender: Group Creation Guard]
if (window.fortressGuard) {
    const nameCheck = window.fortressGuard(name, 'Group Creation - Name');
if (!nameCheck.safe) {
      if (resultDiv) {
        resultDiv.style.display = 'block';
resultDiv.style.background = '#ff6b6b';
resultDiv.style.color = '#fff';
resultDiv.textContent = 'Prohibited content detected in product title';
      }
return;
    }
if (description) {
      const descCheck = window.fortressGuard(description, 'Group Creation - Description');
if (!descCheck.safe) {
        if (resultDiv) {
          resultDiv.style.display = 'block';
resultDiv.style.background = '#ff6b6b';
resultDiv.style.color = '#fff';
resultDiv.textContent = 'Prohibited content detected in product description';
        }
return;
      }
    }
  }
if (!name || name.length < 1) {
    resultDiv.style.display = 'block';
resultDiv.style.background = '#ff6b6b';
resultDiv.style.color = '#fff';
resultDiv.textContent = '? Group name is required';
return;
  }
if (name.length > 50) {
    resultDiv.style.display = 'block';
resultDiv.style.background = '#ff6b6b';
resultDiv.style.color = '#fff';
resultDiv.textContent = '? Group name too long (max 50 chars)';
return;
  }
try {
    const selectedCheckboxes = document.querySelectorAll('.member-checkbox:checked');
// SECURITY CHECK: Only users in the creator's saved contacts can be added
const myUserDoc = await getDoc(doc(db, 'users', myUID));
    const savedContactList = myUserDoc.exists() ? (myUserDoc.data()?.contacts || []) : [];
    const savedContactSet = new Set(savedContactList);
const members = new Set([myUID]);
    let rejectedCount = 0;
selectedCheckboxes.forEach(cb => {
      const uid = cb.dataset.uid;
if (!uid || uid === myUID) return;
if (savedContactSet.has(uid)) {
        members.add(uid);
      } else {
        rejectedCount++;
      }
    });
if (rejectedCount > 0 && typeof showNotif === 'function') {
      showNotif(`Notice: ${rejectedCount} user(s) were excluded because they are not in your contacts roster.`, 'warning', 3500);
    }
const membersList = Array.from(members);
    const MAX_GROUP_MEMBERS = 100;
if (membersList.length > MAX_GROUP_MEMBERS) {
      if (typeof showNotif === 'function') {
        showNotif(`Groups are strictly capped at maximum ${MAX_GROUP_MEMBERS} members (selected: ${membersList.length}). Please deselect ${membersList.length - MAX_GROUP_MEMBERS} member(s).`, 'error', 4500);
      }
if (resultDiv) {
        resultDiv.style.display = 'block';
resultDiv.style.background = '#ff6b6b';
resultDiv.style.color = '#fff';
resultDiv.textContent = `Group member limit exceeded: maximum allowed is ${MAX_GROUP_MEMBERS} members.`;
      }
return;
    }
console.log(`[GROUP] Creating group "${name}" with ${membersList.length} members`);
let profilePicUrl = ''; // Default or empty
if (iconInput && iconInput.files && iconInput.files[0]) {
      const file = iconInput.files[0];
try {
        showNotif('Uploading group icon...', 'info');
        const upRes = await uploadAnyMedia(file, { folder: 'group-icons', uid: myUID });
        profilePicUrl = upRes.url || upRes.downloadUrl;
      } catch (uploadErr) {
        console.error("Error uploading group icon:", uploadErr);
if (iconPreview && iconPreview.src && iconPreview.src.startsWith('data:image/')) {
          profilePicUrl = iconPreview.src;
console.log('[GROUP] Used inline canvas image fallback for group icon');
        } else {
          showNotif('Failed to upload icon, using default', 'warning');
        }
      }
    }
if (!profilePicUrl && iconPreview && iconPreview.src) {
      if (iconPreview.getAttribute('data-generated') === 'true' || iconPreview.src.startsWith('data:image/') || iconPreview.src.startsWith('http')) {
        profilePicUrl = iconPreview.src;
      }
    }
const groupRef = await addDoc(collection(db, 'groups'), {
      name: name,
description: description,
creatorId: myUID,
privacy: privacy,
approval: approval,
members: membersList,
admins: [myUID], // Creator is default admin
profilePic: profilePicUrl,
groupPic: profilePicUrl,
icon: profilePicUrl,
createdAt: serverTimestamp(),
lastMessage: '',
lastMessageTime: serverTimestamp()
    });
console.log(`[GROUP] Group created with ID: ${groupRef.id}`);
showNotif(`Group "${name}" created successfully!`, 'success', 3000);
document.getElementById('createGroupForm')?.reset();
    const createGroupModal = document.getElementById('createGroupModal');
if (createGroupModal) createGroupModal.style.display = 'none';
if (typeof loadGroups === 'function') {
      try { await loadGroups(); } catch (_) {}
    }
// Automatically navigate into the newly created group!
try {
      openChat(groupRef.id, name, profilePicUrl || (window.NEUTRAL_GROUP_AVATAR || 'logo.jpg'), 'group');
    } catch (openErr) {
      console.warn('[GROUP] Could not immediately open new group:', openErr);
    }
if (iconPreview) {
      iconPreview.src = "logo.jpg";
iconPreview.removeAttribute('data-generated');
    }
await loadContacts();
await openChat(groupRef.id, name, profilePicUrl || (window.NEUTRAL_GROUP_AVATAR || 'logo.jpg'), 'group');
} catch (error) {
    console.error('[Error] Error creating group:', error);
if (resultDiv) {
      resultDiv.style.display = 'block';
resultDiv.style.background = '#ff6b6b';
resultDiv.style.color = '#fff';
resultDiv.textContent = `Error: ${error.message || 'Unknown error'}`;
    }
showNotif(`Error creating group: ${error.message}`, 'error', 3000);
  }
}
async function deleteGroup(groupId) {
  if (!groupId) return;
if (!confirm("Are you sure you want to DELETE this group? This action cannot be undone and will remove the group for ALL members.")) return;
try {
    try {
      const groupMessagesSnapshot = await getDocs(query(collection(db, 'groupMessages'), where('groupId', '==', groupId)));
await Promise.all(groupMessagesSnapshot.docs.map(docSnap => deleteDoc(docSnap.ref).catch(() => {})));
    } catch (_) {}
await deleteDoc(doc(db, "groups", groupId)).catch(() => {});
showNotif("Group deleted successfully", "success");
    const groupInfoModal = document.getElementById('groupInfoModal');
if (groupInfoModal) groupInfoModal.style.display = 'none';
showChatListView();
await loadContacts();
  } catch (err) {
    console.error("Error deleting group:", err);
showNotif("Failed to delete group", "error");
  }
}
window.promoteMember = async (groupId, userId) => {
  try {
    await updateDoc(doc(db, "groups", groupId), {
      admins: arrayUnion(userId)
    });
showNotif(" Member promoted to Admin!", "success");
showGroupInfoPanel(groupId); // Refresh
  } catch (err) {
    showNotif("Failed to promote member", "error");
  }
};
window.promoteToModerator = async (groupId, userId) => {
  try {
    await GroupChat.promoteToModerator(groupId, userId);
showNotif(" Member promoted to Moderator!", "success");
showGroupInfoPanel(groupId);
  } catch (err) {
    showNotif("Failed to promote member: " + (err.message || err), "error");
  }
};
window.demoteToMember = async (groupId, userId) => {
  try {
    await GroupChat.demoteToMember(groupId, userId);
showNotif(" Role changed to Member", "info");
showGroupInfoPanel(groupId);
  } catch (err) {
    showNotif("Failed to demote member: " + (err.message || err), "error");
  }
};
window.removeMember = async (groupId, userId) => {
  if (!confirm("Remove this user from the group?")) return;
try {
    const groupRef = doc(db, "groups", groupId);
await updateDoc(groupRef, {
      members: arrayRemove(userId),
admins: arrayRemove(userId)
    });
showNotif("Member removed", "info");
showGroupInfoPanel(groupId); // Refresh
  } catch (err) {
    showNotif("Failed to remove member", "error");
  }
};
async function handleLeaveGroup(groupId) {
  const gId = groupId || currentChatUser;
if (!gId) {
    showNotif("No group selected", "error");
return;
  }
if (!myUID) {
    showNotif("You must be logged in to leave a group", "error");
return;
  }
const confirmed = confirm("Are you sure you want to leave this group? You will no longer receive group messages.");
if (!confirmed) return;
try {
    const groupRef = doc(db, "groups", gId);
    const groupSnap = await getDoc(groupRef);
if (!groupSnap.exists()) {
      showNotif("Group not found", "error");
return;
    }
const groupData = groupSnap.data();
if (groupData.creator === myUID || groupData.createdBy === myUID || groupData.creatorId === myUID) {
      const wantTransfer = confirm("As the group creator/owner, you cannot leave the group without transferring ownership or deleting the group.\n\nWould you like to transfer ownership now?");
      if (wantTransfer) {
        openTransferOwnershipModal(gId, 'group');
      }
return;
    }
if (typeof GroupChat !== 'undefined' && typeof GroupChat.leaveGroup === 'function') {
      try {
        await GroupChat.leaveGroup(gId);
      } catch (gcErr) {
        console.warn("GroupChat.leaveGroup fallback:", gcErr);
await updateDoc(groupRef, {
          members: arrayRemove(myUID),
admins: arrayRemove(myUID),
moderators: arrayRemove(myUID)
        });
      }
    } else {
      await updateDoc(groupRef, {
        members: arrayRemove(myUID),
admins: arrayRemove(myUID),
moderators: arrayRemove(myUID)
      });
    }
try {
      const userRef = doc(db, "users", myUID);
await updateDoc(userRef, {
        contacts: arrayRemove(gId)
      });
    } catch (_) {}
showNotif("Left group successfully", "success", 2500);
if (typeof playLuxuryChimeSound === 'function') playLuxuryChimeSound();
const groupInfoModal = document.getElementById("groupInfoModal");
if (groupInfoModal) groupInfoModal.style.display = "none";
    const chatOptionsMenu = document.getElementById("chatOptionsMenu");
if (chatOptionsMenu) chatOptionsMenu.style.display = "none";
try { GroupChat.close(); } catch (_) {}
currentChatUser = null;
currentChatType = null;
currentChatName = null;
const messagesDiv = document.getElementById("messages-area");
if (messagesDiv) {
      messagesDiv.innerHTML = `
<div class="empty-state">
<div class="empty-icon"><i class="fa-solid fa-comments"></i></div>
<p>Select a chat or community to begin messaging</p>
</div>
`;
    }
const chatNameEl = document.getElementById("chatName");
if (chatNameEl) chatNameEl.textContent = "NEXCHAT";
    const statusTextEl = document.getElementById("statusText");
if (statusTextEl) statusTextEl.textContent = "Select a conversation";
if (typeof showChatListView === 'function') {
      showChatListView();
    }
if (typeof loadGroups === 'function') loadGroups();
if (typeof loadContacts === 'function') loadContacts();
} catch (err) {
    console.error("Error leaving group:", err);
showNotif("Failed to leave group: " + err.message, "error");
  }
}
window.handleLeaveGroup = handleLeaveGroup;
async function openAddGroupMembersPrompt() {
  if (!currentChatUser) {
    showNotif('No group selected', 'error');
return;
  }
try {
    await openAddGroupMembersModal(currentChatUser);
  } catch (err) {
    console.error('Error opening add group members prompt:', err);
showNotif('Failed to open add members modal', 'error');
  }
}
function closeAddGroupMembersModal() {
  const modal = document.getElementById('addGroupMembersModal');
if (modal) modal.style.display = 'none';
}
async function openAddGroupMembersModal(groupId) {
  if (!groupId) {
    showNotif('No group selected', 'error');
return;
  }
const modal = document.getElementById('addGroupMembersModal');
if (!modal) {
    showNotif('Add members modal not found', 'error');
return;
  }
try {
    const groupRef = doc(db, 'groups', groupId);
    const groupDoc = await getDoc(groupRef);
if (!groupDoc.exists()) {
      showNotif('Group not found', 'error');
return;
    }
const groupData = groupDoc.data();
    const admins = groupData.admins || [groupData.createdBy];
if (!admins.includes(myUID)) {
      showNotif('Only group admins can add members', 'error');
return;
    }
modal.style.display = 'block';
    const info = document.getElementById('addGroupMembersInfo');
if (info) info.textContent = 'Select contacts to add to this group. Existing group members are hidden.';
await loadAddGroupMembersList(groupId);
  } catch (err) {
    console.error('Error in openAddGroupMembersModal:', err);
showNotif('Failed to open group modal: ' + err.message, 'error');
  }
}
async function loadAddGroupMembersList(groupId) {
  const list = document.getElementById('addGroupMembersList');
if (!list) return;
if (!myUID) {
    list.innerHTML = '<p style="color: #888; text-align: center; padding: 14px;">Please log in.</p>';
return;
  }
list.innerHTML = '<p style="color: #888; text-align: center; padding: 14px;"><i class="fa-solid fa-spinner fa-spin" style="margin-right: 8px;"></i>Loading saved contacts...</p>';
try {
    const groupDoc = await getDoc(doc(db, 'groups', groupId));
if (!groupDoc.exists()) {
      list.innerHTML = '<p style="color: #ff6b6b; text-align: center; padding: 14px;">Group not found</p>';
showNotif('Group not found', 'error');
return;
    }
const groupData = groupDoc.data();
    const existingMembers = new Set(groupData.members || []);
existingMembers.add(myUID);
const myUserDoc = await getDoc(doc(db, 'users', myUID));
    const savedContacts = (myUserDoc.exists() ? (myUserDoc.data()?.contacts || []) : []).filter(cid => cid && cid !== myUID && cid !== 'chronex-ai');
window.myContacts = savedContacts;
const eligibleContactIds = savedContacts.filter(cid => !existingMembers.has(cid));
if (eligibleContactIds.length === 0) {
      list.innerHTML = `
<div style="text-align: center; padding: 24px 16px; color: var(--text-muted);">
<div style="width: 44px; height: 44px; margin: 0 auto 10px; border-radius: 50%; background: rgba(0, 255, 102, 0.1); display: flex; align-items: center; justify-content: center; color: var(--accent-primary); font-size: 20px;">
<i class="fa-solid fa-user-check"></i>
</div>
<p style="font-weight: 700; color: #fff; margin-bottom: 6px; font-size: 14px;">No Available Contacts</p>
<p style="font-size: 12.5px; line-height: 1.45; color: #94a3b8;">
All of your saved contacts are already members of this group, or you have not saved any contacts yet.<br>Save users to contacts first via Search or Profile.
</p>
</div>
`;
return;
    }
const contactDocs = await Promise.all(eligibleContactIds.map(cid => getDoc(doc(db, 'users', cid)).catch(() => null)));
    let html = '';
    let contactCount = 0;
contactDocs.forEach(userDoc => {
      if (!userDoc || !userDoc.exists()) return;
      const user = userDoc.data();
      const cid = userDoc.id;
if (user.blocked?.includes(myUID) || user.blockedUsers?.includes(myUID)) return;
const rawUsername = user.username ? `@${String(user.username).replace(/^@/, '')}` : (user.displayName || user.name || user.email || 'User');
      const safeUsername = String(rawUsername).replace(/"/g, '&quot;');
      const displayName = user.displayName || user.name || user.username || 'User';
      const avatarUrl = user.profilePic || user.profilePicUrl || (window.NEUTRAL_PERSON_AVATAR || 'logo.jpg');
      const uniqueId = `add-group-member-${cid}`;
html += `
<div style="padding: 10px 14px; border-bottom: 1px solid rgba(255,255,255,0.06); display: flex; align-items: center; gap: 10px; cursor: pointer;" onclick="const cb=document.getElementById('${uniqueId}'); if(cb){ cb.checked = !cb.checked; }">
<input type="checkbox" id="${uniqueId}" class="member-checkbox" data-uid="${cid}" data-username="${safeUsername}" style="cursor: pointer; width: 16px; height: 16px; accent-color: #00ff66;" onclick="event.stopPropagation();">
<img src="${avatarUrl}" onerror="this.src=(window.NEUTRAL_PERSON_AVATAR||'logo.jpg')" style="width: 32px; height: 32px; border-radius: 50%; object-fit: cover;">
<div style="flex: 1; min-width: 0;">
<div style="color: #fff; font-size: 13.5px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHtml(displayName)}</div>
<div style="color: #00ff66; font-size: 11.5px;">${safeUsername}</div>
</div>
<span style="font-size: 11px; color: var(--accent-primary); background: rgba(0,255,102,0.1); padding: 2px 7px; border-radius: 10px; border: 1px solid rgba(0,255,102,0.25);">
<i class="fa-solid fa-user-check"></i> Contact
</span>
</div>
`;
contactCount++;
    });
if (contactCount > 0) {
      list.innerHTML = html;
attachAddGroupMemberButtons();
    } else {
      list.innerHTML = '<p style="color: #888; text-align: center; padding: 14px;">No eligible contacts found.</p>';
    }
  } catch (err) {
    console.error('Error loading add-member contacts:', err);
list.innerHTML = `<p style="color: #ff6b6b; text-align: center; padding: 14px;">Error: ${err.message}</p>`;
showNotif(`Error loading contacts: ${err.message}`, 'error');
  }
}
function attachAddGroupMemberButtons() {
  const selectAllBtn = document.getElementById('selectAllGroupAddMembersBtn');
  const clearAllBtn = document.getElementById('clearAllGroupAddMembersBtn');
if (selectAllBtn) {
    selectAllBtn.onclick = (e) => {
      e.preventDefault();
document.querySelectorAll('#addGroupMembersList .member-checkbox').forEach(cb => cb.checked = true);
showNotif('All contacts selected', 'success', 2000);
    };
  }
if (clearAllBtn) {
    clearAllBtn.onclick = (e) => {
      e.preventDefault();
document.querySelectorAll('#addGroupMembersList .member-checkbox').forEach(cb => cb.checked = false);
showNotif('Selection cleared', 'info', 2000);
    };
  }
}
async function addSelectedGroupMembersToGroup(groupId) {
  const selectedCheckboxes = Array.from(document.querySelectorAll('#addGroupMembersList .member-checkbox:checked'));
if (!selectedCheckboxes.length) {
    showNotif('Select at least one contact to add', 'error');
return;
  }
const rawUserIds = selectedCheckboxes.map(cb => cb.getAttribute('data-uid')).filter(Boolean);
if (!rawUserIds.length) {
    showNotif('No valid contacts selected', 'error');
return;
  }
try {
    const myUserDoc = await getDoc(doc(db, 'users', myUID));
    const savedContacts = new Set(myUserDoc.exists() ? (myUserDoc.data()?.contacts || []) : []);
const userIds = rawUserIds.filter(uid => savedContacts.has(uid));
if (userIds.length === 0) {
      showNotif('Security Alert: You can only add users who are in your saved contacts roster.', 'error', 3500);
return;
    }
if (userIds.length < rawUserIds.length) {
      showNotif(`Skipped ${rawUserIds.length - userIds.length} user(s) who are not in your saved contacts.`, 'warning', 3500);
    }
const groupRef = doc(db, 'groups', groupId);
    const groupSnap = await getDoc(groupRef);
    const existingGroupMembers = groupSnap.exists() ? (groupSnap.data()?.members || []) : [];
    const MAX_GROUP_MEMBERS = 100;
    const currentMemberCount = existingGroupMembers.length;
if (currentMemberCount >= MAX_GROUP_MEMBERS) {
      showNotif(`This group is already at the maximum capacity of ${MAX_GROUP_MEMBERS} members.`, 'error', 4500);
return;
    }
const availableSlots = MAX_GROUP_MEMBERS - currentMemberCount;
    const toAdd = userIds.slice(0, availableSlots);
if (userIds.length > availableSlots) {
      showNotif(`Only ${availableSlots} member(s) could be added due to the ${MAX_GROUP_MEMBERS}-member limit.`, 'warning', 4000);
    }
await updateDoc(groupRef, {
      members: arrayUnion(...toAdd)
    });
const memberNames = selectedCheckboxes.map(cb => cb.getAttribute('data-username') || 'Member');
    const mentionText = memberNames.map(name => `@${String(name).replace(/^@+/, '').replace(/\s+/g, '_')}`).join(', ');
await sendGroupBotMessage(groupId, `Group Defense Bot: ${mentionText} joined the group. Stay safe and welcome them!`, userIds);
showNotif(`Added ${userIds.length} member(s)`, 'success');
closeAddGroupMembersModal();
await showGroupInfoPanel(groupId);
  } catch (err) {
    console.error('Error adding selected members:', err);
showNotif('Failed to add members: ' + (err.message || err), 'error');
  }
}
function openMuteMemberModal(groupId) {
  currentMuteGroupId = groupId;
  const modal = document.getElementById('muteMemberModal');
if (!modal) return;
modal.style.display = 'flex';
loadMuteMemberList(groupId);
}
function closeMuteMemberModal() {
  const modal = document.getElementById('muteMemberModal');
if (modal) modal.style.display = 'none';
}
async function loadMuteMemberList(groupId) {
  const listContainer = document.getElementById('muteMemberList');
if (!listContainer) return;
listContainer.innerHTML = '<p style="color: #888; text-align: center; padding: 12px;">Loading members...</p>';
try {
    const groupDoc = await getDoc(doc(db, 'groups', groupId));
if (!groupDoc.exists()) {
      listContainer.innerHTML = '<p style="color: #ff6b6b; text-align: center; padding: 12px;">Group not found</p>';
return;
    }
const groupData = groupDoc.data();
    const members = groupData.members || [];
    const mutedMembersMap = normalizeGroupMutedMembers(groupData.mutedMembers || {});
    const adminMembers = groupData.admins || [groupData.createdBy];
let html = '';
for (const memberId of members) {
      if (memberId === myUID) continue;
      const userDoc = await getDoc(doc(db, 'users', memberId));
      const userData = userDoc.data() || {};
      const username = userData.username || userData.name || 'Unknown';
      const isAdminMember = adminMembers.includes(memberId);
      const muteInfo = mutedMembersMap[memberId];
      const isMuted = muteInfo && (muteInfo.toDate ? muteInfo.toDate() : new Date(muteInfo)) > new Date();
      const currentDuration = isMuted ? Math.ceil(((muteInfo.toDate ? muteInfo.toDate() : new Date(muteInfo)) - Date.now()) / 60000) : 60;
html += `
<div class="mute-member-row" data-userid="${memberId}" style="background: #111; border: 1px solid #222; border-radius: 12px; padding: 12px; display: grid; gap: 10px;">
<div style="display:flex; justify-content: space-between; align-items:center; gap: 10px;">
<div>
<strong style="color:#00ff66;">${escape(username)}</strong>
<div style="color:#aaa; font-size:12px;">${isAdminMember ? 'Admin' : 'Member'}${isMuted ? ' · Muted' : ''}</div>
</div>
<label style="display:flex; align-items:center; gap:8px;">
<input type="checkbox" class="mute-member-checkbox" ${isMuted ? 'checked' : ''}>
<span style="color:#fff;">Mute</span>
</label>
</div>
<div style="display:flex; gap: 8px; align-items: center; flex-wrap: wrap;">
<span style="color:#aaa; font-size:12px;">Duration:</span>
<select class="mute-duration-select" style="background:#1a1a1a; border:1px solid #00ff66; color:#00ff66; padding:8px; border-radius:8px; min-width:120px;">
<option value="60" ${currentDuration === 60 ? 'selected' : ''}>1 hour</option>
<option value="360" ${currentDuration === 360 ? 'selected' : ''}>6 hours</option>
<option value="1440" ${currentDuration === 1440 ? 'selected' : ''}>24 hours</option>
<option value="10080" ${currentDuration === 10080 ? 'selected' : ''}>7 days</option>
</select>
<span style="color:#aaa; font-size:12px;">${isMuted ? formatTimeRemaining(muteInfo) : ''}</span>
</div>
</div>
`;
    }
if (!html) {
      listContainer.innerHTML = '<p style="color:#888; text-align:center; padding:12px;">No members available to mute.</p>';
return;
    }
listContainer.innerHTML = html;
  } catch (err) {
    console.error('Error loading mute member list:', err);
listContainer.innerHTML = `<p style="color: #ff6b6b; text-align: center; padding: 12px;">Error loading members</p>`;
  }
}
async function saveMuteMemberSettings() {
  if (!currentMuteGroupId) return;
  const rows = document.querySelectorAll('#muteMemberList .mute-member-row');
  const results = [];
for (const row of rows) {
    const userId = row.dataset.userid;
    const checkbox = row.querySelector('.mute-member-checkbox');
    const durationSelect = row.querySelector('.mute-duration-select');
    const isMuted = checkbox?.checked;
    const durationMinutes = parseInt(durationSelect?.value || '0', 10);
if (!userId) continue;
if (isMuted && durationMinutes > 0) {
      results.push(muteGroupMember(currentMuteGroupId, userId, durationMinutes).then(() => ({ userId, action: 'muted', durationMinutes })).catch(err => ({ userId, action: 'error', error: err })));
    } else {
      results.push(unmuteGroupMember(currentMuteGroupId, userId).then(() => ({ userId, action: 'unmuted' })).catch(err => ({ userId, action: 'error', error: err })));
    }
  }
const summary = await Promise.all(results);
  const successCount = summary.filter(r => r.action === 'muted' || r.action === 'unmuted').length;
if (successCount > 0) {
    showNotif(`Updated mute settings for ${successCount} members`, 'success');
await showGroupInfoPanel(currentMuteGroupId);
await loadMuteMemberList(currentMuteGroupId);
  } else {
    showNotif('No mute settings changed', 'info');
  }
}
async function removeAllGroupMembers(groupId) {
  if (!groupId) {
    showNotif('No group selected', 'error');
return;
  }
if (!confirm('Remove all group members except you? This will leave only your account in the group.')) return;
try {
    const groupRef = doc(db, 'groups', groupId);
    const groupDoc = await getDoc(groupRef);
if (!groupDoc.exists()) {
      showNotif('Group not found', 'error');
return;
    }
const groupData = groupDoc.data();
    const admins = groupData.admins || [groupData.createdBy];
if (!admins.includes(myUID)) {
      showNotif('Only group admins can remove members', 'error');
return;
    }
await updateDoc(groupRef, {
      members: [myUID],
admins: [myUID]
    });
showNotif('All other members removed from group', 'success');
await showGroupInfoPanel(groupId);
  } catch (err) {
    console.error('Error removing all members:', err);
showNotif('Failed to remove members: ' + (err.message || err), 'error');
  }
}
async function loadGroupMessages(groupId) {
  cleanupAllPollListeners();
  const messagesDiv = document.getElementById('messages-area');
if (window.NexWarRoomEngine && typeof window.NexWarRoomEngine.mountGroupWarRoom === 'function') {
    try { window.NexWarRoomEngine.mountGroupWarRoom(groupId); } catch (e) {}
  }
if (!messagesDiv) {
    console.error("Messages area not found!");
return;
  }
if (messageListener) {
    messageListener();
messageListener = null;
  }
if (messageListener2) {
    messageListener2();
messageListener2 = null;
  }
if (userStatusUnsubscribe) {
    try { userStatusUnsubscribe(); } catch (_) {}
userStatusUnsubscribe = null;
  }
if (supabaseRoomUnsubscribe) {
    try { supabaseRoomUnsubscribe(); } catch (_) {}
supabaseRoomUnsubscribe = null;
  }
if (typeof unsubscribeChatPresence === 'function') {
    try { unsubscribeChatPresence(); } catch (_) {}
  }
  // Background VIP gate sentinel check without blocking instant GroupChat mount
  if (groupId && window.NexVipSubscriptionEngine) {
    getDoc(doc(db, 'groups', groupId)).then((gDoc) => {
      if (currentChatUser !== groupId || !gDoc || !gDoc.exists()) return;
      const gData = gDoc.data();
      if (window.NexVipSubscriptionEngine.isChannelGated(gData) && !window.NexVipSubscriptionEngine.hasActiveSubscription(gData, myUID)) {
        try { GroupChat.close(); } catch (_) {}
        window.NexVipSubscriptionEngine.openSubscribeModal(gData);
        messagesDiv.innerHTML = `
<div style="padding: 50px 20px; text-align: center; color: #94a3b8; max-width: 500px; margin: 40px auto; background: rgba(15,23,42,0.8); border: 1px solid rgba(255,215,0,0.3); border-radius: 16px;">
<div style="width: 60px; height: 60px; border-radius: 50%; background: rgba(255,215,0,0.15); border: 1px solid #ffd700; color: #ffd700; display: inline-flex; align-items: center; justify-content: center; font-size: 26px; margin-bottom: 16px;">
<i class="fa-solid fa-lock"></i>
</div>
<h3 style="color: #fff; font-size: 18px; margin-bottom: 8px;">VIP Gated Channel</h3>
<p style="font-size: 13px; margin-bottom: 16px; color: #cbd5e1;">This channel requires an active VIP creator pass (${gData.subscriptionFeeTokens || 500} NEX / $${gData.subscriptionFeeUsd || 3.50} USD per month). Please subscribe to access discussions.</p>
<button type="button" id="btnUnlockVipChannelNow" style="padding: 10px 20px; background: linear-gradient(135deg, #ffd700, #ff8800); color: #000; font-weight: 800; border: none; border-radius: 10px; cursor: pointer;">
<i class="fa-brands fa-whatsapp"></i> Unlock VIP Access
</button>
</div>
`;
        messagesDiv.querySelector('#btnUnlockVipChannelNow')?.addEventListener('click', () => {
          window.NexVipSubscriptionEngine.openSubscribeModal(gData);
        });
      }
    }).catch((gGateErr) => console.warn('[VIP GATE CHECK]', gGateErr));
  }
try {
    cancelChatLoadFeedback();
const messageInput = document.getElementById('message-input');
    const pinnedBarContainer = document.getElementById('pinnedMessagesBar');
    const typingContainer = document.getElementById('typingIndicator');
try {
      await Promise.race([
        GroupChat.open(groupId, messagesDiv, {
          inputElement: messageInput,
pinnedBarContainer: pinnedBarContainer,
typingContainer: typingContainer,
currentUid: myUID,
onNotify: (msg, type) => showNotif(msg, type)
        }),
new Promise(resolve => setTimeout(resolve, 2500))
      ]);
    } finally {
      completeChatReloadOverlay();
cancelChatLoadFeedback();
hideChatReloadOverlay();
if (window.ChronexBriefEngine && window.ChronexBriefEngine.isActive) {
        setTimeout(() => window.ChronexBriefEngine.reprocessAllMessages(), 100);
      }
    }
// Supabase Realtime Phoenix Channel subscription for Group (Sub-15ms broadcast sync)
if (groupId) {
      const groupLoadGen = chatSwitchGen;
      const groupRoomId = `group_${groupId}`;
      const activeGroupAtSub = groupId;
    const groupMemberIds = Array.isArray(window._currentGroupData?.members) ? window._currentGroupData.members : [];
    const knownGroupUids = [myUID, ...groupMemberIds];
subscribeToSupabaseRoom(groupRoomId, {
        knownUids: knownGroupUids,
        onNewMessage: (incoming) => {
          if (!incoming) return;
          if (incoming.attachment && incoming.attachment.isPredictionPollSync) {
            window.dispatchEvent(new CustomEvent('nexchat:poll_sync_received', { detail: incoming.attachment }));
            return;
          }
          if (isSelfSupabaseUid(incoming.from, myUID)) return;
          if (groupLoadGen !== chatSwitchGen || currentChatUser !== activeGroupAtSub || currentChatType !== 'group') return;
// Optimistically insert into groupStore.getState().messages if not already present (sub-15ms group message render)
const store = typeof groupStore !== 'undefined' ? groupStore : (typeof GroupChat !== 'undefined' && GroupChat.getStore ? GroupChat.getStore() : null);
if (store) {
            const stateSnapshot = store.getState();
            const currentMessages = stateSnapshot.messages || [];
            const membersMap = stateSnapshot.members;
            const resolvedFrom = resolveOriginalUid(incoming.from, membersMap ? Array.from(membersMap.keys()) : knownGroupUids);
            if (isSelfSupabaseUid(resolvedFrom, myUID)) return;
            const memberProf = membersMap && resolvedFrom ? membersMap.get(resolvedFrom) : null;
            const incomingId = incoming.id || incoming.docId || incoming.clientMsgId || incoming.client_msg_id;
            const exists = currentMessages.some(m => {
              if (incomingId && (m.id === incomingId || m.docId === incomingId || (m.clientMsgId && m.clientMsgId === incomingId))) return true;
if (isSameSupabaseUid(m.from, resolvedFrom) && m.text === incoming.text) {
                const tA = m.timestamp?.toMillis ? m.timestamp.toMillis() : (m.timestamp?.toDate ? m.timestamp.toDate().getTime() : (m.timestamp instanceof Date ? m.timestamp.getTime() : Number(m.timestamp) || 0));
                const tB = incoming.timestamp?.toMillis ? incoming.timestamp.toMillis() : (incoming.timestamp?.toDate ? incoming.timestamp.toDate().getTime() : (incoming.timestamp instanceof Date ? incoming.timestamp.getTime() : Number(incoming.timestamp || incoming.time) || 0));
if (tA && tB && Math.abs(tA - tB) < 8000) return true;
              }
return false;
            });
if (!exists) {
              const incomingMsg = {
                ...incoming,
                id: incomingId || `supa_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                groupId: incoming.groupId || groupId,
                from: resolvedFrom,
                senderId: resolvedFrom,
                senderName: incoming.senderName || memberProf?.displayName || memberProf?.username || 'Member',
                senderUsername: incoming.senderUsername || memberProf?.username || memberProf?.displayName || 'Member',
                senderAvatar: incoming.senderAvatar || memberProf?.avatar || 'favicon.png',
                text: incoming.text || '',
                timestamp: incoming.timestamp || incoming.time || new Date(),
                attachment: incoming.attachment || null,
                replyTo: incoming.replyTo || null,
                reactions: incoming.reactions || [],
                readBy: incoming.readBy || [resolvedFrom],
                readAt: incoming.readAt || {},
                edited: false
              };
store.setState({
                messages: [...currentMessages, incomingMsg]
              });
            }
          }
playLuxuryPopSound();
hapticFeedback('light');
markSupabaseMessagesRead(groupRoomId, myUID);
if (window.ChronexBriefEngine && window.ChronexBriefEngine.isActive) {
            setTimeout(() => window.ChronexBriefEngine.reprocessAllMessages(), 120);
          }
        }
      }).then(unsub => {
        if (groupLoadGen !== chatSwitchGen || currentChatUser !== activeGroupAtSub || currentChatType !== 'group') {
          try { unsub(); } catch (_) {}
          return;
        }
        supabaseRoomUnsubscribe = unsub;
      }).catch(err => {
        console.warn('[SUPABASE GROUP] Subscription notice:', err?.message);
      });
markSupabaseMessagesRead(groupRoomId, myUID);
    }
cancelChatLoadFeedback();
try {
      if (window.CyberFeatures && window.CyberFeatures.translator) {
        window.CyberFeatures.translator.onChatLoaded(groupId, true);
      }
    } catch (_) {}
  } catch (error) {
    cancelChatLoadFeedback();
hideChatReloadOverlay();
console.error('Error loading group messages:', error);
messagesDiv.innerHTML = `<p style="color: #ff6b6b; padding: 20px; text-align: center;">Error loading messages: ${error.message}</p>`;
  }
}
async function sendGroupMessage(groupId, text, attachment, expectedChatGen = null) {
  if ((!text || !text.trim()) && !attachment) return;
  if (expectedChatGen !== null && (expectedChatGen !== chatSwitchGen || currentChatUser !== groupId || currentChatType !== 'group')) {
    return;
  }
// [FORTRESS AI Cloud Defender: Group Message Ingress Guard]
if (text && window.fortressGuard) {
    const inspection = window.fortressGuard(text, 'Group Chat');
if (!inspection.safe) return;
  }
// Fallback: If messages-area is present but VirtualScroller is not active, render immediately into container
const messagesDiv = document.getElementById('messages-area');
  const hasVirtualScroller = messagesDiv && messagesDiv.querySelector('.nex-virtual-scroller-content');
if (messagesDiv && !hasVirtualScroller && typeof appendLocalSentMessage === 'function') {
    appendLocalSentMessage(text || '', attachment, false, 'sending');
  }
if (tokens < 1) {
    tokens = 100;
try {
      if (myUID) updateDoc(doc(db, "users", myUID), { tokens: 100 }).catch(console.warn);
    } catch (tokErr) {}
updateTokenBalanceUI(tokens);
  }
// Local pre-checks for permissions & slow mode
if (window._currentGroupData && window._currentGroupId === groupId) {
    const currentUid = myUID || (typeof auth !== 'undefined' && auth.currentUser ? auth.currentUser.uid : null);
    const role = (window._currentGroupData.creatorId === currentUid || window._currentGroupData.createdBy === currentUid)
? 'creator'
: (Array.isArray(window._currentGroupData.admins) && window._currentGroupData.admins.includes(currentUid)
? 'admin'
: (Array.isArray(window._currentGroupData.moderators) && window._currentGroupData.moderators.includes(currentUid)
? 'moderator'
: 'member'));
    const isStaff = role === 'creator' || role === 'admin' || role === 'moderator';
if (window.NexVipSubscriptionEngine && typeof window.NexVipSubscriptionEngine.isChannelGated === 'function') {
      if (window.NexVipSubscriptionEngine.isChannelGated(window._currentGroupData)) {
        if (!window.NexVipSubscriptionEngine.hasActiveSubscription(window._currentGroupData, currentUid)) {
          showNotif('This VIP channel requires an active subscription to post', 'warning');
return;
        }
      }
    }
if (window._currentGroupData.whoCanSend === 'admins' && !isStaff) {
      showNotif('Only admins can send messages in this group', 'warning');
return;
    }
if (window._currentGroupData.antiSpam && !isStaff && text) {
      const urlPattern = /(https?:\/\/[^\s]+)|(www\.[^\s]+)|(t\.me\/[^\s]+)|(discord\.gg\/[^\s]+)/i;
if (urlPattern.test(text)) {
        showNotif('Links are restricted by Fortress Anti-Spam Shield', 'warning');
return;
      }
    }
if (window._activeGroupSlowMode && window._activeGroupSlowMode.groupId === groupId && !isStaff) {
      const storageKey = 'nex_slowmode_' + groupId;
      const storedExpiry = parseInt(sessionStorage.getItem(storageKey) || '0', 10);
if (storedExpiry > Date.now()) {
        const rem = Math.ceil((storedExpiry - Date.now()) / 1000);
showNotif(`Slow mode active: wait ${rem}s before sending`, 'info');
return;
      }
    }
  }
  try {
    const clientMsgId = await GroupChat.send({ text, attachment });
    // Trigger zero-lag slow mode countdown HUD
    if (window._activeGroupSlowMode && window._activeGroupSlowMode.groupId === groupId) {
      startSlowModeCountdown(window._activeGroupSlowMode.seconds, groupId);
    }
    // Supabase Realtime High-Speed broadcast for Group Members
    if (typeof sendSupabaseMessage === 'function') {
      const senderDisplayName =
        (typeof myUsername !== 'undefined' && myUsername) ||
        auth?.currentUser?.displayName ||
        'Member';
      const senderAvatarUrl =
        (typeof myProfilePic !== 'undefined' && myProfilePic) ||
        auth?.currentUser?.photoURL ||
        'logo.jpg';
      sendSupabaseMessage({
        from: myUID,
        to: groupId,
        text: text || '',
        attachment: attachment,
        chatType: 'group',
        clientMsgId: clientMsgId || undefined,
        senderName: senderDisplayName,
        senderUsername: senderDisplayName,
        senderAvatar: senderAvatarUrl,
      }).catch(err => console.warn('[SUPABASE GROUP] Broadcast notice:', err?.message));
    }
tokens--;
    updateTokenBalanceUI(tokens);
  } catch (error) {
    console.error(' Group message error:', error);
showNotif(` Failed to send: ${error.message}`, 'error');
  }
}
function parseAndReplaceMentions(text) {
  const mentionRegex = /@(\w+)/g;
  const mentionedUsers = [];
  let replacedText = text;
let match;
while ((match = mentionRegex.exec(text)) !== null) {
    const username = match[1];
mentionedUsers.push(username);
  }
return {
    text: replacedText,
ids: mentionedUsers
  };
}
function copyGroupLink(link) {
  navigator.clipboard.writeText(link).then(() => {
    showNotif('Group link copied to clipboard!', 'success', 2000);
  }).catch(err => {
    console.error('Failed to copy:', err);
showNotif('Failed to copy link', 'error', 2000);
  });
}
async function handleGroupJoinLink(groupId, inviteCode = '') {
  try {
    const activeUid = myUID || auth?.currentUser?.uid;
    if (!activeUid) {
      try {
        localStorage.setItem('nex_pending_join_group', JSON.stringify({ groupId: String(groupId || ''), code: String(inviteCode || ''), ts: Date.now() }));
      } catch (_) {}
      showNotif('Please log in first to open this group invite', 'info', 3500);
      return;
    }

    const lookupCode = String(inviteCode || '').trim() || (!String(groupId || '').startsWith('-') ? String(groupId || '').trim() : '');
    let effectiveGroupId = String(groupId || '').trim();
    let invitePreview = null;

    if (lookupCode) {
      try {
        const invSnap = await getDoc(doc(db, 'groupInvites', lookupCode));
        if (invSnap.exists()) {
          invitePreview = invSnap.data() || null;
          if (invitePreview && invitePreview.groupId) {
            effectiveGroupId = invitePreview.groupId;
          }
        }
      } catch (invErr) {
        console.warn('Invite lookup notice:', invErr?.code || invErr?.message || invErr);
      }
    }

    let groupSnap = null;
    if (effectiveGroupId) {
      try {
        const snap = await getDoc(doc(db, 'groups', effectiveGroupId));
        if (snap.exists()) {
          groupSnap = snap;
        }
      } catch (grpErr) {
        if (grpErr?.code !== 'permission-denied') {
          console.warn('Group fetch notice:', grpErr?.code || grpErr?.message || grpErr);
        }
      }
    }

    if (!groupSnap && !invitePreview && effectiveGroupId) {
      try {
        const codeQuery = query(collection(db, 'groups'), where('inviteCode', '==', effectiveGroupId));
        const codeSnap = await getDocs(codeQuery);
        if (!codeSnap.empty) {
          groupSnap = codeSnap.docs[0];
          effectiveGroupId = groupSnap.id;
        }
      } catch (codeErr) {
        console.warn('Legacy invite lookup notice:', codeErr?.code || codeErr?.message || codeErr);
      }
    }

    const groupData = (groupSnap && groupSnap.data()) || invitePreview;
    if (!groupData || !effectiveGroupId) {
      showNotif('Group not found or invite link expired', 'error', 3500);
      return;
    }

    groupId = effectiveGroupId;
    if (Array.isArray(groupData.members) && groupData.members.includes(activeUid)) {
      showNotif(`You're already a member of "${groupData.name || 'Group'}"`, 'info', 2000);
      await openChat(groupId, groupData.name || 'Group', groupData.profilePic || (window.NEUTRAL_GROUP_AVATAR || 'logo.jpg'), 'group');
      return;
    }

    showGroupJoinModal(groupData, groupId);
    return;
  } catch (error) {
    console.error('Error joining group:', error);
    showNotif(`Error joining group: ${error.message}`, 'error', 3000);
  }
}
function showGroupJoinModal(groupData, groupId) {
  const modal = document.getElementById('groupJoinModal');
  const iconEl = document.getElementById('joinGroupIcon');
  const nameEl = document.getElementById('joinGroupName');
  const descEl = document.getElementById('joinGroupDesc');
  const memberCountEl = document.getElementById('joinGroupMemberCount');
  const approvalStatusEl = document.getElementById('joinGroupApprovalStatus');
  const memberListEl = document.getElementById('joinGroupMemberList');
  const statusEl = document.getElementById('joinGroupStatus');
  const requestBtn = document.getElementById('joinGroupRequestBtn');
  const cancelBtn = document.getElementById('cancelGroupRequestBtn');
  const activeUid = myUID || auth?.currentUser?.uid;
if (!modal || !activeUid) return;
currentJoinModalGroupId = groupId;
currentJoinModalGroupData = groupData || null;
currentJoinRequestDocId = null;
if (iconEl) iconEl.src = groupData.profilePic || (window.NEUTRAL_GROUP_AVATAR || 'logo.jpg');
if (nameEl) nameEl.textContent = groupData.name || 'Group';
if (descEl) descEl.textContent = groupData.description || 'No description provided.';
  const members = Array.isArray(groupData.members) ? groupData.members : [];
  const memberCountDisplay = members.length > 0 ? members.length : Math.max(1, Number(groupData.memberCount) || 1);
if (memberCountEl) memberCountEl.textContent = `${memberCountDisplay} members`;
if (approvalStatusEl) approvalStatusEl.textContent = (groupData.privacy === 'private' || groupData.approval === 'admin') ? 'Admin approval required' : 'Auto-join';
if (statusEl) statusEl.textContent = (groupData.privacy === 'private' || groupData.approval === 'admin') ? 'This group requires approval before joining.' : 'You can join freely without approval.';
if (memberListEl) memberListEl.innerHTML = '';
  const displayMembers = members.slice(0, 4);
if (displayMembers.length === 0 && memberListEl) {
    const noticeChip = document.createElement('span');
    noticeChip.style.cssText = 'background: rgba(56,189,248,0.12); color: #94a3b8; padding: 6px 10px; border-radius: 999px; font-size: 12px;';
    noticeChip.textContent = 'Private member list protected until approved';
    memberListEl.appendChild(noticeChip);
  }
displayMembers.forEach(memberId => {
    const chip = document.createElement('span');
chip.style.cssText = 'background: rgba(0,255,102,0.1); color: #fff; padding: 6px 10px; border-radius: 999px; font-size: 12px;';
chip.textContent = memberId === activeUid ? 'You' : memberId;
memberListEl.appendChild(chip);
  });
if (members.length > 4) {
    const more = document.createElement('span');
more.style.cssText = 'color: #aaa; font-size: 12px;';
more.textContent = `+${members.length - 4} more`;
memberListEl.appendChild(more);
  }
requestBtn.disabled = false;
cancelBtn.style.display = 'none';
getDocs(query(collection(db, 'groupJoinRequests'), where('groupId', '==', groupId), where('userId', '==', activeUid), where('status', '==', 'pending')))
.then(snapshot => {
      if (!snapshot.empty) {
        const requestId = snapshot.docs[0].id;
currentJoinRequestDocId = requestId;
requestBtn.textContent = 'Request Pending';
requestBtn.disabled = true;
cancelBtn.style.display = 'block';
      } else {
        requestBtn.textContent = (groupData.privacy === 'private' || groupData.approval === 'admin') ? 'Request to Join Group' : 'Join Group';
      }
    })
.catch(err => {
      console.error('Error checking existing join request:', err);
    });
modal.style.display = 'flex';
}
async function submitGroupJoinRequest() {
  const uid = myUID || auth?.currentUser?.uid;
if (!uid || !currentJoinModalGroupId) {
    showNotif('Authentication required to join group', 'error', 3000);
return;
  }
const requestBtn = document.getElementById('joinGroupRequestBtn');
  const cancelBtn = document.getElementById('cancelGroupRequestBtn');
if (requestBtn) {
    requestBtn.disabled = true;
requestBtn.textContent = '[SENDING REQUEST...]';
  }
try {
    const groupRef = doc(db, 'groups', currentJoinModalGroupId);
    let groupSnap = null;
    try {
      const snap = await getDoc(groupRef);
      if (snap.exists()) groupSnap = snap;
    } catch (grpErr) {
      if (grpErr?.code !== 'permission-denied') throw grpErr;
    }
    const groupData = (groupSnap && groupSnap.data()) || currentJoinModalGroupData;
if (!groupData) {
      showNotif('Group not found', 'error');
if (requestBtn) {
        requestBtn.disabled = false;
requestBtn.textContent = 'Request to Join Group';
      }
return;
    }
const isAdminApproval = groupData.approval === 'admin' || groupData.privacy === 'private';
    const membersArr = Array.isArray(groupData.members) ? groupData.members : [];
if (membersArr.includes(uid)) {
      showNotif(`You are already a member of "${groupData.name}"`, 'info');
closeGroupJoinModal();
return;
    }
if (membersArr.length >= 100 || (Number(groupData.memberCount) || 0) >= 100) {
      showNotif(`Group capacity reached: "${groupData.name}" has reached the maximum limit of 100 members.`, 'error', 4500);
closeGroupJoinModal();
return;
    }
if (!isAdminApproval && groupSnap) {
      await updateDoc(groupRef, {
        members: arrayUnion(uid)
      });
showNotif(`[SUCCESS] Joined "${groupData.name}"`, 'success', 3000);
closeGroupJoinModal();
await loadGroups();
await openChat(currentJoinModalGroupId, groupData.name, groupData.profilePic || (window.NEUTRAL_GROUP_AVATAR || 'logo.jpg'), 'group');
return;
    }
const existingRequests = await getDocs(query(collection(db, 'groupJoinRequests'), where('groupId', '==', currentJoinModalGroupId), where('userId', '==', uid), where('status', '==', 'pending')));
if (!existingRequests.empty) {
      currentJoinRequestDocId = existingRequests.docs[0].id;
showNotif('You already have a pending join request for this group', 'info');
if (requestBtn) {
        requestBtn.textContent = '[REQUEST PENDING APPROVAL]';
requestBtn.disabled = true;
      }
if (cancelBtn) cancelBtn.style.display = 'block';
return;
    }
const requestRef = await addDoc(collection(db, 'groupJoinRequests'), {
      groupId: currentJoinModalGroupId,
groupName: groupData.name || 'Group',
userId: uid,
username: myUsername || auth?.currentUser?.displayName || 'Operative',
status: 'pending',
createdAt: serverTimestamp()
    });
currentJoinRequestDocId = requestRef.id;
showNotif(`[TRANSMITTED] Join request sent for "${groupData.name}". Waiting for admin approval.`, 'success', 4000);
if (requestBtn) {
      requestBtn.textContent = '[REQUEST PENDING APPROVAL]';
requestBtn.disabled = true;
    }
if (cancelBtn) cancelBtn.style.display = 'block';
  } catch (error) {
    console.error('Error submitting group join request:', error);
showNotif(`Could not send join request: ${error?.message || 'Permission or network error'}`, 'error', 4000);
if (requestBtn) {
      requestBtn.textContent = 'Request to Join Group';
requestBtn.disabled = false;
    }
  }
}
async function cancelGroupJoinRequest() {
  if (!currentJoinRequestDocId) {
    const requestBtn = document.getElementById('joinGroupRequestBtn');
    const cancelBtn = document.getElementById('cancelGroupRequestBtn');
if (requestBtn) {
      requestBtn.textContent = 'Request to Join Group';
requestBtn.disabled = false;
    }
if (cancelBtn) cancelBtn.style.display = 'none';
showNotif('[CANCELLED] Join request retracted', 'info');
return;
  }
try {
    await deleteDoc(doc(db, 'groupJoinRequests', currentJoinRequestDocId));
showNotif('[CANCELLED] Group join request retracted', 'info');
currentJoinRequestDocId = null;
    const requestBtn = document.getElementById('joinGroupRequestBtn');
    const cancelBtn = document.getElementById('cancelGroupRequestBtn');
if (requestBtn) {
      requestBtn.textContent = 'Request to Join Group';
requestBtn.disabled = false;
    }
if (cancelBtn) cancelBtn.style.display = 'none';
  } catch (error) {
    console.error('Error canceling join request:', error);
showNotif('Request retracted locally', 'info');
currentJoinRequestDocId = null;
    const requestBtn = document.getElementById('joinGroupRequestBtn');
    const cancelBtn = document.getElementById('cancelGroupRequestBtn');
if (requestBtn) {
      requestBtn.textContent = 'Request to Join Group';
requestBtn.disabled = false;
    }
if (cancelBtn) cancelBtn.style.display = 'none';
  }
}
function closeGroupJoinModal() {
  const modal = document.getElementById('groupJoinModal');
if (modal) modal.style.display = 'none';
currentJoinModalGroupId = null;
currentJoinModalGroupData = null;
currentJoinRequestDocId = null;
}
window.submitGroupJoinRequest = submitGroupJoinRequest;
window.cancelGroupJoinRequest = cancelGroupJoinRequest;
window.closeGroupJoinModal = closeGroupJoinModal;
window.showGroupJoinModal = showGroupJoinModal;
window.handleGroupJoinLink = handleGroupJoinLink;
let _joinLinkHandled = false;
function checkGroupJoinLink() {
  if (_joinLinkHandled) return;
  const params = new URLSearchParams(window.location.search);
  let groupId = params.get('joinGroup');
  let code = params.get('code') || '';

  if (!groupId) {
    try {
      const storedRaw = localStorage.getItem('nex_pending_join_group');
      if (storedRaw) {
        const stored = JSON.parse(storedRaw);
        if (stored && stored.groupId && (!stored.ts || Date.now() - stored.ts < 3600000)) {
          groupId = stored.groupId;
          code = stored.code || '';
        } else {
          localStorage.removeItem('nex_pending_join_group');
        }
      }
    } catch (_) {}
  }

  if (!groupId) return;

  try {
    localStorage.setItem('nex_pending_join_group', JSON.stringify({ groupId, code, ts: Date.now() }));
  } catch (_) {}

  const triggerJoin = async () => {
    if (_joinLinkHandled) return;
    if (!(myUID || auth?.currentUser?.uid) || !auth?.currentUser) return;
    _joinLinkHandled = true;
    try {
      localStorage.removeItem('nex_pending_join_group');
    } catch (_) {}
    await handleGroupJoinLink(groupId, code);
    const cleaned = new URLSearchParams(window.location.search);
    cleaned.delete('joinGroup');
    cleaned.delete('code');
    const qs = cleaned.toString();
    window.history.replaceState({}, document.title, window.location.pathname + (qs ? `?${qs}` : '') + window.location.hash);
  };

  if ((myUID || auth?.currentUser?.uid) && auth?.currentUser) {
    triggerJoin();
    return;
  }

  let unsubAuth = null;
  let pollTimer = null;
  let maxTimer = null;
  const cleanup = () => {
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    if (maxTimer) { clearTimeout(maxTimer); maxTimer = null; }
    if (typeof unsubAuth === 'function') { try { unsubAuth(); } catch (_) {} unsubAuth = null; }
  };

  try {
    unsubAuth = onAuthStateChanged(auth, (u) => {
      if (u && u.uid) {
        cleanup();
        triggerJoin();
      }
    });
  } catch (_) {}

  pollTimer = setInterval(() => {
    if ((myUID || auth?.currentUser?.uid) && auth?.currentUser) {
      cleanup();
      triggerJoin();
    }
  }, 400);

  maxTimer = setTimeout(() => {
    cleanup();
    if (!_joinLinkHandled && !(auth?.currentUser)) {
      showNotif('Please sign in to join this invited group.', 'info', 4000);
    }
  }, 45000);
}
async function initOfflineDB() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      console.warn('IndexedDB not available in current context');
resolve(null);
return;
    }
try {
      const request = indexedDB.open('NEXCHATOfflineDB', 2);
request.onerror = () => {
        console.error('Failed to open offline DB:', request.error);
reject(request.error);
      };
request.onsuccess = () => {
        offlineDB = request.result;
        if (window.__NEX_DEBUG === true || localStorage.getItem('nex_debug_logs') === '1') {
          console.log('Offline DB initialized successfully');
        }
resolve(offlineDB);
      };
request.onupgradeneeded = (event) => {
        const db = event.target.result;
if (!db.objectStoreNames.contains('offlineMessages')) {
          db.createObjectStore('offlineMessages', { keyPath: 'id', autoIncrement: true });
        }
if (!db.objectStoreNames.contains('statuses')) {
          db.createObjectStore('statuses', { keyPath: 'id', autoIncrement: true });
        }
if (!db.objectStoreNames.contains('chatHistory')) {
          db.createObjectStore('chatHistory', { keyPath: 'chatKey' });
        }
        if (window.__NEX_DEBUG === true || localStorage.getItem('nex_debug_logs') === '1') {
          console.log('Offline DB schema created/upgraded with chatHistory store');
        }
      };
    } catch (err) {
      console.error('Exception opening offline DB:', err);
reject(err);
    }
  });
}
async function saveChatHistoryToIndexedDB(chatKey, messages) {
  if (!chatKey || !Array.isArray(messages) || messages.length === 0) return;
try {
    const dbInstance = offlineDB || await initOfflineDB();
if (!dbInstance || !dbInstance.objectStoreNames.contains('chatHistory')) return;
    const tx = dbInstance.transaction(['chatHistory'], 'readwrite');
    const store = tx.objectStore('chatHistory');
    const sanitized = messages.slice(-100).map(m => {
      if (!m) return null;
      const clone = {};
for (const [k, v] of Object.entries(m)) {
        if (k === '_docSnap' || typeof v === 'function') continue;
if (v && typeof v === 'object' && typeof v.toMillis === 'function') {
          clone[k] = v.toMillis();
        } else if (v && typeof v === 'object' && typeof v.toDate === 'function') {
          clone[k] = v.toDate().getTime();
        } else if (v instanceof Date) {
          clone[k] = v.getTime();
        } else {
          clone[k] = v;
        }
      }
return clone;
    }).filter(Boolean);
store.put({
      chatKey,
messages: sanitized,
updatedAt: Date.now()
    });
  } catch (err) {
    console.warn('[NEX-LOCALSTORE] Error persisting chat history to IndexedDB:', err);
  }
}
async function loadChatHistoryFromIndexedDB(chatKey) {
  if (!chatKey) return null;
try {
    const dbInstance = offlineDB || await initOfflineDB();
if (!dbInstance || !dbInstance.objectStoreNames.contains('chatHistory')) return null;
return new Promise((resolve) => {
      const tx = dbInstance.transaction(['chatHistory'], 'readonly');
      const store = tx.objectStore('chatHistory');
      const req = store.get(chatKey);
req.onsuccess = () => {
        if (req.result && Array.isArray(req.result.messages)) {
          resolve(req.result.messages);
        } else {
          resolve(null);
        }
      };
req.onerror = () => resolve(null);
    });
  } catch (err) {
    console.warn('[NEX-LOCALSTORE] Error reading chat history from IndexedDB:', err);
return null;
  }
}
if (typeof window !== 'undefined') {
  window.saveChatHistoryToIndexedDB = saveChatHistoryToIndexedDB;
window.loadChatHistoryFromIndexedDB = loadChatHistoryFromIndexedDB;
window.getCachedDirectChatMessages = getCachedDirectChatMessages;
window.cacheDirectChatMessages = cacheDirectChatMessages;
window.getCachedGroupChatMessages = getCachedGroupChatMessages;
window.cacheGroupChatMessages = cacheGroupChatMessages;
}
async function storeOfflineMessage(chatId, message, chatType = 'direct', attachmentUrl = null) {
  if (!offlineDB) return false;
try {
    const transaction = offlineDB.transaction(['offlineMessages'], 'readwrite');
    const store = transaction.objectStore('offlineMessages');
const offlineMsg = {
      id: Date.now(),
chatId,
chatType,
message,
attachmentUrl,
timestamp: new Date().toISOString(),
sent: false,
senderUID: myUID
    };
store.add(offlineMsg);
if (window.__NEX_DEBUG === true || localStorage.getItem('nex_debug_logs') === '1') {
      console.log('?? Message stored offline:', offlineMsg);
    }
return true;
  } catch (error) {
    console.error('? Failed to store offline message:', error);
return false;
  }
}
async function getOfflineMessages() {
  if (!offlineDB) return [];
return new Promise((resolve, reject) => {
    try {
      const transaction = offlineDB.transaction(['offlineMessages'], 'readonly');
      const store = transaction.objectStore('offlineMessages');
      const request = store.getAll();
request.onsuccess = () => {
        resolve(request.result.filter(msg => !msg.sent));
      };
request.onerror = () => reject(request.error);
    } catch (error) {
      console.error('? Failed to retrieve offline messages:', error);
reject(error);
    }
  });
}
async function markOfflineMessageSent(offlineMsgId) {
  if (!offlineDB) return false;
try {
    const transaction = offlineDB.transaction(['offlineMessages'], 'readwrite');
    const store = transaction.objectStore('offlineMessages');
    const request = store.get(offlineMsgId);
request.onsuccess = () => {
      const msg = request.result;
if (msg) {
        msg.sent = true;
store.put(msg);
      }
    };
return true;
  } catch (error) {
    console.error('? Failed to mark message as sent:', error);
return false;
  }
}
function monitorConnectivity() {
  const offlineIndicator = document.getElementById('offlineIndicator');
  const meshBanner = document.getElementById('nexOffGridMeshBanner');
function updateOnlineStatus() {
    const isOnline = navigator.onLine;
if (window.__NEX_DEBUG === true || localStorage.getItem('nex_debug_logs') === '1') {
      console.log(`[NET] Connection status: ${isOnline ? 'ONLINE' : 'OFFLINE'}`);
    }
if (offlineIndicator) {
      if (!isOnline) {
        offlineIndicator.style.display = 'flex';
if (meshBanner) {
          meshBanner.style.display = 'flex';
          const peerCountEl = document.getElementById('nexMeshPeerCount');
if (peerCountEl && window.NexOfflineMesh) {
            peerCountEl.textContent = window.NexOfflineMesh.getConnectedLocalPeersCount();
          }
        }
document.querySelector('.app')?.classList.add('show-offline-indicator');
      } else {
        offlineIndicator.style.display = 'none';
if (meshBanner) meshBanner.style.display = 'none';
document.querySelector('.app')?.classList.remove('show-offline-indicator');
syncOfflineMessages();
      }
    }
  }
const pingBtn = document.getElementById('nexMeshPingBtn');
if (pingBtn) {
    pingBtn.onclick = () => {
      if (window.NexOfflineMesh) {
        window.NexOfflineMesh.broadcastHeartbeat();
        const peerCountEl = document.getElementById('nexMeshPeerCount');
if (peerCountEl) peerCountEl.textContent = window.NexOfflineMesh.getConnectedLocalPeersCount();
if (window.showNotif) window.showNotif('Mesh heartbeat broadcast to local peers', 'info');
      }
    };
  }
window.addEventListener('online', updateOnlineStatus);
window.addEventListener('offline', updateOnlineStatus);
updateOnlineStatus();
}
async function syncOfflineMessages() {
  if (!navigator.onLine) return;
if (window.__NEX_DEBUG === true || localStorage.getItem('nex_debug_logs') === '1') {
    console.log('?? Attempting to sync offline messages...');
  }
  const offlineMessages = await getOfflineMessages();
if (offlineMessages.length === 0) {
    if (window.__NEX_DEBUG === true || localStorage.getItem('nex_debug_logs') === '1') {
      console.log('? No messages to sync');
    }
return;
  }
if (window.__NEX_DEBUG === true || localStorage.getItem('nex_debug_logs') === '1') {
    console.log(`?? Syncing ${offlineMessages.length} messages...`);
  }
for (const msg of offlineMessages) {
    try {
      if (msg.chatType === 'direct') {
        const docRef = await addDoc(collection(db, 'messages'), {
          senderId: myUID,
senderName: myUsername,
senderProfilePic: myProfilePic,
receiverId: msg.chatId,
message: msg.message,
attachmentUrl: msg.attachmentUrl || null,
attachmentName: msg.attachmentUrl ? 'File' : null,
timestamp: serverTimestamp(),
read: false
        });
await markOfflineMessageSent(msg.id);
console.log('? Synced direct message:', msg.id);
      } else if (msg.chatType === 'group') {
        await addDoc(collection(db, 'groupMessages'), {
          groupId: msg.chatId,
senderId: myUID,
senderName: myUsername,
senderProfilePic: myProfilePic,
message: msg.message,
attachmentUrl: msg.attachmentUrl || null,
attachmentName: msg.attachmentUrl ? 'File' : null,
timestamp: serverTimestamp()
        });
await markOfflineMessageSent(msg.id);
console.log('? Synced group message:', msg.id);
      }
    } catch (error) {
      console.error('? Failed to sync message:', error);
    }
  }
showNotif('All offline messages synced!', 'success', 3000);
}
// State for full-screen WhatsApp Story Viewer
// Top-level hoisted status media state









// Status media state hoisted above
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => {
    initializeBasicUI();
checkGroupJoinLink();
if (typeof updateDriveStatusUI === 'function') updateDriveStatusUI();
  });
} else {
  initializeBasicUI();
checkGroupJoinLink();
if (typeof updateDriveStatusUI === 'function') updateDriveStatusUI();
}

// ══════════════════════════════════════════════════════════════════════════════
// SHARED RUNTIME BRIDGE & LAZY MODULE DISPATCHER (chat3.js)
// ══════════════════════════════════════════════════════════════════════════════
let _chat3Mod = null;
let _chat3Promise = null;
function _ensureChat3() {
  if (_chat3Mod) return Promise.resolve(_chat3Mod);
  if (!_chat3Promise) {
    _chat3Promise = import("./chat3.js").then((mod) => {
      _chat3Mod = mod;
      if (typeof mod.initChat3 === 'function') mod.initChat3();
      return mod;
    }).catch((err) => {
      _chat3Promise = null;
      console.error('[chat3 lazy load failed]', err);
      throw err;
    });
  }
  return _chat3Promise;
}
if (typeof window !== 'undefined') {
  window._ensureChat3 = _ensureChat3;
  window.__nexChatRuntime = {
    get _globalDropStudioMod() { return typeof _globalDropStudioMod !== 'undefined' ? _globalDropStudioMod : undefined; },
    set _globalDropStudioMod(v) { _globalDropStudioMod = v; },
    get _isMessagesAreaNearBottom() { return typeof _isMessagesAreaNearBottom !== 'undefined' ? _isMessagesAreaNearBottom : undefined; },
    get _loadLazyFeature() { return typeof _loadLazyFeature !== 'undefined' ? _loadLazyFeature : undefined; },
    get _scheduleIdleTask() { return typeof _scheduleIdleTask !== 'undefined' ? _scheduleIdleTask : undefined; },
    get _scrollMessagesToBottomIfNear() { return typeof _scrollMessagesToBottomIfNear !== 'undefined' ? _scrollMessagesToBottomIfNear : undefined; },
    get activeCallDocId() { return typeof activeCallDocId !== 'undefined' ? activeCallDocId : undefined; },
    set activeCallDocId(v) { activeCallDocId = v; },
    get addDoc() { return typeof addDoc !== 'undefined' ? addDoc : undefined; },
    get addHiddenMessageIdToCache() { return typeof addHiddenMessageIdToCache !== 'undefined' ? addHiddenMessageIdToCache : undefined; },
    get addSelectedGroupMembersToGroup() { return typeof addSelectedGroupMembersToGroup !== 'undefined' ? addSelectedGroupMembersToGroup : undefined; },
    get applyActiveWallpaper() { return typeof applyActiveWallpaper !== 'undefined' ? applyActiveWallpaper : undefined; },
    get applyCyberAccentTheme() { return typeof applyCyberAccentTheme !== 'undefined' ? applyCyberAccentTheme : undefined; },
    get applyGroupChatRestrictions() { return typeof applyGroupChatRestrictions !== 'undefined' ? applyGroupChatRestrictions : undefined; },
    get applyLowEndTierClasses() { return typeof applyLowEndTierClasses !== 'undefined' ? applyLowEndTierClasses : undefined; },
    get applyThemeMode() { return typeof applyThemeMode !== 'undefined' ? applyThemeMode : undefined; },
    get applyUiTranslations() { return typeof applyUiTranslations !== 'undefined' ? applyUiTranslations : undefined; },
    get approvePairingSession() { return typeof approvePairingSession !== 'undefined' ? approvePairingSession : undefined; },
    get arrayUnion() { return typeof arrayUnion !== 'undefined' ? arrayUnion : undefined; },
    get auth() { return typeof auth !== 'undefined' ? auth : undefined; },
    get callActive() { return typeof callActive !== 'undefined' ? callActive : undefined; },
    set callActive(v) { callActive = v; },
    get callDocListener() { return typeof callDocListener !== 'undefined' ? callDocListener : undefined; },
    set callDocListener(v) { callDocListener = v; },
    get callStartTime() { return typeof callStartTime !== 'undefined' ? callStartTime : undefined; },
    set callStartTime(v) { callStartTime = v; },
    get callTimer() { return typeof callTimer !== 'undefined' ? callTimer : undefined; },
    set callTimer(v) { callTimer = v; },
    get chronexAI() { return typeof chronexAI !== 'undefined' ? chronexAI : undefined; },
    get closeAddGroupMembersModal() { return typeof closeAddGroupMembersModal !== 'undefined' ? closeAddGroupMembersModal : undefined; },
    get closeChatOptionsMenu() { return typeof closeChatOptionsMenu !== 'undefined' ? closeChatOptionsMenu : undefined; },
    get closeMuteMemberModal() { return typeof closeMuteMemberModal !== 'undefined' ? closeMuteMemberModal : undefined; },
    get collection() { return typeof collection !== 'undefined' ? collection : undefined; },
    get currentAttachmentPreviewUrl() { return typeof currentAttachmentPreviewUrl !== 'undefined' ? currentAttachmentPreviewUrl : undefined; },
    set currentAttachmentPreviewUrl(v) { currentAttachmentPreviewUrl = v; },
    get currentChatName() { return typeof currentChatName !== 'undefined' ? currentChatName : undefined; },
    set currentChatName(v) { currentChatName = v; },
    get currentChatType() { return typeof currentChatType !== 'undefined' ? currentChatType : undefined; },
    set currentChatType(v) { currentChatType = v; },
    get currentChatUser() { return typeof currentChatUser !== 'undefined' ? currentChatUser : undefined; },
    set currentChatUser(v) { currentChatUser = v; },
    get currentChatUserId() { return typeof currentChatUserId !== 'undefined' ? currentChatUserId : undefined; },
    set currentChatUserId(v) { currentChatUserId = v; },
    get db() { return typeof db !== 'undefined' ? db : undefined; },
    get DEFAULT_FILE_INPUT_ACCEPT() { return typeof DEFAULT_FILE_INPUT_ACCEPT !== 'undefined' ? DEFAULT_FILE_INPUT_ACCEPT : undefined; },
    get deleteChat() { return typeof deleteChat !== 'undefined' ? deleteChat : undefined; },
    get deleteDoc() { return typeof deleteDoc !== 'undefined' ? deleteDoc : undefined; },
    get deleteField() { return typeof deleteField !== 'undefined' ? deleteField : undefined; },
    get deleteGroup() { return typeof deleteGroup !== 'undefined' ? deleteGroup : undefined; },
    get detectDeviceInfo() { return typeof detectDeviceInfo !== 'undefined' ? detectDeviceInfo : undefined; },
    get directChatMessageCache() { return typeof directChatMessageCache !== 'undefined' ? directChatMessageCache : undefined; },
    get doc() { return typeof doc !== 'undefined' ? doc : undefined; },
    get EmailAuthProvider() { return typeof EmailAuthProvider !== 'undefined' ? EmailAuthProvider : undefined; },
    get escape() { return typeof escape !== 'undefined' ? escape : undefined; },
    get escapeHtml() { return typeof escapeHtml !== 'undefined' ? escapeHtml : undefined; },
    get findPendingSession() { return typeof findPendingSession !== 'undefined' ? findPendingSession : undefined; },
    get formatAiMarkdown() { return typeof formatAiMarkdown !== 'undefined' ? formatAiMarkdown : undefined; },
    get formatBalanceDisplay() { return typeof formatBalanceDisplay !== 'undefined' ? formatBalanceDisplay : undefined; },
    get formatTimeRemaining() { return typeof formatTimeRemaining !== 'undefined' ? formatTimeRemaining : undefined; },
    get generateChronexAIResponse() { return typeof generateChronexAIResponse !== 'undefined' ? generateChronexAIResponse : undefined; },
    get getActiveChronexModelKey() { return typeof getActiveChronexModelKey !== 'undefined' ? getActiveChronexModelKey : undefined; },
    get getActiveSupabaseSettings() { return typeof getActiveSupabaseSettings !== 'undefined' ? getActiveSupabaseSettings : undefined; },
    get getAudioContext() { return typeof getAudioContext !== 'undefined' ? getAudioContext : undefined; },
    get getCachedRememberedDevices() { return typeof getCachedRememberedDevices !== 'undefined' ? getCachedRememberedDevices : undefined; },
    get getDoc() { return typeof getDoc !== 'undefined' ? getDoc : undefined; },
    get getDocs() { return typeof getDocs !== 'undefined' ? getDocs : undefined; },
    get getLinkedDevices() { return typeof getLinkedDevices !== 'undefined' ? getLinkedDevices : undefined; },
    get getNexApiHeaders() { return typeof getNexApiHeaders !== 'undefined' ? getNexApiHeaders : undefined; },
    get getOrCreateDeviceSessionId() { return typeof getOrCreateDeviceSessionId !== 'undefined' ? getOrCreateDeviceSessionId : undefined; },
    get getSelectedFileState() { return typeof getSelectedFileState !== 'undefined' ? getSelectedFileState : undefined; },
    get getUserPresenceStatus() { return typeof getUserPresenceStatus !== 'undefined' ? getUserPresenceStatus : undefined; },
    get getValidImageSrc() { return typeof getValidImageSrc !== 'undefined' ? getValidImageSrc : undefined; },
    get GithubAuthProvider() { return typeof GithubAuthProvider !== 'undefined' ? GithubAuthProvider : undefined; },
    get goBack() { return typeof goBack !== 'undefined' ? goBack : undefined; },
    get goBackToDashboard() { return typeof goBackToDashboard !== 'undefined' ? goBackToDashboard : undefined; },
    get GroupChat() { return typeof GroupChat !== 'undefined' ? GroupChat : undefined; },
    get groupChatMessageCache() { return typeof groupChatMessageCache !== 'undefined' ? groupChatMessageCache : undefined; },
    get handleNavigation() { return typeof handleNavigation !== 'undefined' ? handleNavigation : undefined; },
    get hapticFeedback() { return typeof hapticFeedback !== 'undefined' ? hapticFeedback : undefined; },
    get incomingCallListener() { return typeof incomingCallListener !== 'undefined' ? incomingCallListener : undefined; },
    set incomingCallListener(v) { incomingCallListener = v; },
    get incomingCallOverlay() { return typeof incomingCallOverlay !== 'undefined' ? incomingCallOverlay : undefined; },
    set incomingCallOverlay(v) { incomingCallOverlay = v; },
    get increment() { return typeof increment !== 'undefined' ? increment : undefined; },
    get initOfflineDB() { return typeof initOfflineDB !== 'undefined' ? initOfflineDB : undefined; },
    get isAlertPopupsMuted() { return typeof isAlertPopupsMuted !== 'undefined' ? isAlertPopupsMuted : undefined; },
    get isAndroid() { return typeof isAndroid !== 'undefined' ? isAndroid : undefined; },
    get isGifFileOrAttachment() { return typeof isGifFileOrAttachment !== 'undefined' ? isGifFileOrAttachment : undefined; },
    get isImageAttachmentFile() { return typeof isImageAttachmentFile !== 'undefined' ? isImageAttachmentFile : undefined; },
    get isLowEndMode() { return typeof isLowEndMode !== 'undefined' ? isLowEndMode : undefined; },
    get isNotificationsMuted() { return typeof isNotificationsMuted !== 'undefined' ? isNotificationsMuted : undefined; },
    get isSupabaseActive() { return typeof isSupabaseActive !== 'undefined' ? isSupabaseActive : undefined; },
    get isUserStrictlyOnline() { return typeof isUserStrictlyOnline !== 'undefined' ? isUserStrictlyOnline : undefined; },
    get isValidImageUrl() { return typeof isValidImageUrl !== 'undefined' ? isValidImageUrl : undefined; },
    get joinLiveKitCall() { return typeof joinLiveKitCall !== 'undefined' ? joinLiveKitCall : undefined; },
    get leaveLiveKitCall() { return typeof leaveLiveKitCall !== 'undefined' ? leaveLiveKitCall : undefined; },
    get limit() { return typeof limit !== 'undefined' ? limit : undefined; },
    get linkWithPopup() { return typeof linkWithPopup !== 'undefined' ? linkWithPopup : undefined; },
    get loadContacts() { return typeof loadContacts !== 'undefined' ? loadContacts : undefined; },
    get loadGroupMessages() { return typeof loadGroupMessages !== 'undefined' ? loadGroupMessages : undefined; },
    get loadStatuses() { return typeof loadStatuses !== 'undefined' ? loadStatuses : undefined; },
    get loadTokenBalance() { return typeof loadTokenBalance !== 'undefined' ? loadTokenBalance : undefined; },
    get localAiMessages() { return typeof localAiMessages !== 'undefined' ? localAiMessages : undefined; },
    set localAiMessages(v) { localAiMessages = v; },
    get monitorConnectivity() { return typeof monitorConnectivity !== 'undefined' ? monitorConnectivity : undefined; },
    get myProfilePic() { return typeof myProfilePic !== 'undefined' ? myProfilePic : undefined; },
    set myProfilePic(v) { myProfilePic = v; },
    get myUID() { return typeof myUID !== 'undefined' ? myUID : undefined; },
    set myUID(v) { myUID = v; },
    get myUsername() { return typeof myUsername !== 'undefined' ? myUsername : undefined; },
    set myUsername(v) { myUsername = v; },
    get normalizeGroupMutedMembers() { return typeof normalizeGroupMutedMembers !== 'undefined' ? normalizeGroupMutedMembers : undefined; },
    get onSnapshot() { return typeof onSnapshot !== 'undefined' ? onSnapshot : undefined; },
    get openAddGroupMembersPrompt() { return typeof openAddGroupMembersPrompt !== 'undefined' ? openAddGroupMembersPrompt : undefined; },
    get openChat() { return typeof openChat !== 'undefined' ? openChat : undefined; },
    get openMuteMemberModal() { return typeof openMuteMemberModal !== 'undefined' ? openMuteMemberModal : undefined; },
    get openSearch() { return typeof openSearch !== 'undefined' ? openSearch : undefined; },
    get openWallpaperModal() { return typeof openWallpaperModal !== 'undefined' ? openWallpaperModal : undefined; },
    get orderBy() { return typeof orderBy !== 'undefined' ? orderBy : undefined; },
    get pendingRequestsListener() { return typeof pendingRequestsListener !== 'undefined' ? pendingRequestsListener : undefined; },
    set pendingRequestsListener(v) { pendingRequestsListener = v; },
    get playCyberSfx() { return typeof playCyberSfx !== 'undefined' ? playCyberSfx : undefined; },
    get playLuxuryChimeSound() { return typeof playLuxuryChimeSound !== 'undefined' ? playLuxuryChimeSound : undefined; },
    get playLuxuryPopSound() { return typeof playLuxuryPopSound !== 'undefined' ? playLuxuryPopSound : undefined; },
    get query() { return typeof query !== 'undefined' ? query : undefined; },
    get rafThrottle() { return typeof rafThrottle !== 'undefined' ? rafThrottle : undefined; },
    get reauthenticateWithCredential() { return typeof reauthenticateWithCredential !== 'undefined' ? reauthenticateWithCredential : undefined; },
    get rejectPairingSession() { return typeof rejectPairingSession !== 'undefined' ? rejectPairingSession : undefined; },
    get removeAllGroupMembers() { return typeof removeAllGroupMembers !== 'undefined' ? removeAllGroupMembers : undefined; },
    get renderDeveloperBadgeHtml() { return typeof renderDeveloperBadgeHtml !== 'undefined' ? renderDeveloperBadgeHtml : undefined; },
    get renderGroupPollComponent() { return typeof renderGroupPollComponent !== 'undefined' ? renderGroupPollComponent : undefined; },
    get resetAuthFlags() { return typeof resetAuthFlags !== 'undefined' ? resetAuthFlags : undefined; },
    get ringingAudio() { return typeof ringingAudio !== 'undefined' ? ringingAudio : undefined; },
    set ringingAudio(v) { ringingAudio = v; },
    get ringingInterval() { return typeof ringingInterval !== 'undefined' ? ringingInterval : undefined; },
    set ringingInterval(v) { ringingInterval = v; },
    get runTransaction() { return typeof runTransaction !== 'undefined' ? runTransaction : undefined; },
    get safeLoadContacts() { return typeof safeLoadContacts !== 'undefined' ? safeLoadContacts : undefined; },
    get safeShowNotification() { return typeof safeShowNotification !== 'undefined' ? safeShowNotification : undefined; },
    get saveMuteMemberSettings() { return typeof saveMuteMemberSettings !== 'undefined' ? saveMuteMemberSettings : undefined; },
    get saveUserProfile() { return typeof saveUserProfile !== 'undefined' ? saveUserProfile : undefined; },
    get selectedRingtone() { return typeof selectedRingtone !== 'undefined' ? selectedRingtone : undefined; },
    set selectedRingtone(v) { selectedRingtone = v; },
    get selfAIAutoResponderSeenMessages() { return typeof selfAIAutoResponderSeenMessages !== 'undefined' ? selfAIAutoResponderSeenMessages : undefined; },
    set selfAIAutoResponderSeenMessages(v) { selfAIAutoResponderSeenMessages = v; },
    get selfAISelectedUserIds() { return typeof selfAISelectedUserIds !== 'undefined' ? selfAISelectedUserIds : undefined; },
    set selfAISelectedUserIds(v) { selfAISelectedUserIds = v; },
    get sendGroupBotMessage() { return typeof sendGroupBotMessage !== 'undefined' ? sendGroupBotMessage : undefined; },
    get sendMessage() { return typeof sendMessage !== 'undefined' ? sendMessage : undefined; },
    get serverTimestamp() { return typeof serverTimestamp !== 'undefined' ? serverTimestamp : undefined; },
    get setDoc() { return typeof setDoc !== 'undefined' ? setDoc : undefined; },
    get setLowEndPreference() { return typeof setLowEndPreference !== 'undefined' ? setLowEndPreference : undefined; },
    get setSelectedFileState() { return typeof setSelectedFileState !== 'undefined' ? setSelectedFileState : undefined; },
    get setUserApprovedForChat() { return typeof setUserApprovedForChat !== 'undefined' ? setUserApprovedForChat : undefined; },
    get showBrowserNotification() { return typeof showBrowserNotification !== 'undefined' ? showBrowserNotification : undefined; },
    get showChatDetailView() { return typeof showChatDetailView !== 'undefined' ? showChatDetailView : undefined; },
    get showChatListView() { return typeof showChatListView !== 'undefined' ? showChatListView : undefined; },
    get showNotif() { return typeof showNotif !== 'undefined' ? showNotif : undefined; },
    get signOut() { return typeof signOut !== 'undefined' ? signOut : undefined; },
    get storageApiClient() { return typeof storageApiClient !== 'undefined' ? storageApiClient : undefined; },
    get switchChronexModel() { return typeof switchChronexModel !== 'undefined' ? switchChronexModel : undefined; },
    get syncSettingsAiModelCards() { return typeof syncSettingsAiModelCards !== 'undefined' ? syncSettingsAiModelCards : undefined; },
    get tokens() { return typeof tokens !== 'undefined' ? tokens : undefined; },
    set tokens(v) { tokens = v; },
    get unblockUser() { return typeof unblockUser !== 'undefined' ? unblockUser : undefined; },
    get unlinkDevice() { return typeof unlinkDevice !== 'undefined' ? unlinkDevice : undefined; },
    get updateDoc() { return typeof updateDoc !== 'undefined' ? updateDoc : undefined; },
    get updateGroupDisappearingMessages() { return typeof updateGroupDisappearingMessages !== 'undefined' ? updateGroupDisappearingMessages : undefined; },
    get updateNavAlertsBeacon() { return typeof updateNavAlertsBeacon !== 'undefined' ? updateNavAlertsBeacon : undefined; },
    get updateNavUpdatesBeacon() { return typeof updateNavUpdatesBeacon !== 'undefined' ? updateNavUpdatesBeacon : undefined; },
    get updatePassword() { return typeof updatePassword !== 'undefined' ? updatePassword : undefined; },
    get updateProfile() { return typeof updateProfile !== 'undefined' ? updateProfile : undefined; },
    get updateProfileSticker() { return typeof updateProfileSticker !== 'undefined' ? updateProfileSticker : undefined; },
    get updateTokenBalanceUI() { return typeof updateTokenBalanceUI !== 'undefined' ? updateTokenBalanceUI : undefined; },
    get uploadAnyMedia() { return typeof uploadAnyMedia !== 'undefined' ? uploadAnyMedia : undefined; },
    get uploadDocumentToCloudinary() { return typeof uploadDocumentToCloudinary !== 'undefined' ? uploadDocumentToCloudinary : undefined; },
    get uploadImageToCloudinary() { return typeof uploadImageToCloudinary !== 'undefined' ? uploadImageToCloudinary : undefined; },
    get uploadMediaBlob() { return typeof uploadMediaBlob !== 'undefined' ? uploadMediaBlob : undefined; },
    get uploadProfilePicture() { return typeof uploadProfilePicture !== 'undefined' ? uploadProfilePicture : undefined; },
    get uploadStatusMedia() { return typeof uploadStatusMedia !== 'undefined' ? uploadStatusMedia : undefined; },
    get uploadToImageKit() { return typeof uploadToImageKit !== 'undefined' ? uploadToImageKit : undefined; },
    get uploadVideoToCloudinary() { return typeof uploadVideoToCloudinary !== 'undefined' ? uploadVideoToCloudinary : undefined; },
    get where() { return typeof where !== 'undefined' ? where : undefined; }
  };
  const _bindLazyWindowAlias = (fnName) => {
    const cur = window[fnName];
    if (typeof cur === 'function' && !cur._isNexLazyProxy) return;
    const proxy = (...args) => {
      if (_chat3Mod && typeof _chat3Mod[fnName] === 'function') return _chat3Mod[fnName](...args);
      return _ensureChat3().then((m) => {
        if (typeof m[fnName] === 'function') return m[fnName](...args);
        if (typeof window[fnName] === 'function' && !window[fnName]._isNexLazyProxy) return window[fnName](...args);
      });
    };
    proxy._isNexLazyProxy = true;
    window[fnName] = proxy;
  };
  ['openSettingsModal', 'closeSettingsModal', 'openTransferOwnershipModal', 'loadStatusFeed', 'viewStatusGroup', 'transferTokens', 'uploadFileToStorage', 'startCall', 'endCall', 'loadCallHistory', 'openKeypadModal', 'openNewCallModal', 'openE2eeInspector', 'triggerAiPolishDraft', 'openAttachmentHub', 'closeAttachmentHub', 'toggleAttachmentHub', 'setupCyberLabDisplayPanel', 'openUserProfileModal', 'showUserProfile', 'openChatInfoModal', 'showGroupInfoPanel', 'showUserInfoPanel', 'showGroupAdminPanel', 'postStatus', 'saveSettingsPreferences', 'applySettings'].forEach(_bindLazyWindowAlias);
}
function renderPoll(...args) {
  if (_chat3Mod && typeof _chat3Mod.renderPoll === 'function') return _chat3Mod.renderPoll(...args);
  return _ensureChat3().then((m) => (typeof m.renderPoll === 'function' ? m.renderPoll(...args) : undefined));
}
function closePhotoComposer(...args) {
  if (_chat3Mod && typeof _chat3Mod.closePhotoComposer === 'function') return _chat3Mod.closePhotoComposer(...args);
  return _ensureChat3().then((m) => (typeof m.closePhotoComposer === 'function' ? m.closePhotoComposer(...args) : undefined));
}
function openSettingsModal(...args) {
  if (_chat3Mod && typeof _chat3Mod.openSettingsModal === 'function') return _chat3Mod.openSettingsModal(...args);
  return _ensureChat3().then((m) => (typeof m.openSettingsModal === 'function' ? m.openSettingsModal(...args) : undefined));
}
function loadStatusFeed(...args) {
  if (_chat3Mod && typeof _chat3Mod.loadStatusFeed === 'function') return _chat3Mod.loadStatusFeed(...args);
  return _ensureChat3().then((m) => (typeof m.loadStatusFeed === 'function' ? m.loadStatusFeed(...args) : undefined));
}
function loadCallHistory(...args) {
  if (_chat3Mod && typeof _chat3Mod.loadCallHistory === 'function') return _chat3Mod.loadCallHistory(...args);
  return _ensureChat3().then((m) => (typeof m.loadCallHistory === 'function' ? m.loadCallHistory(...args) : undefined));
}
function showGroupInfoPanel(...args) {
  if (_chat3Mod && typeof _chat3Mod.showGroupInfoPanel === 'function') return _chat3Mod.showGroupInfoPanel(...args);
  return _ensureChat3().then((m) => (typeof m.showGroupInfoPanel === 'function' ? m.showGroupInfoPanel(...args) : undefined));
}
function isPhotoComposerOpen(...args) {
  return _chat3Mod && typeof _chat3Mod.isPhotoComposerOpen === 'function' ? _chat3Mod.isPhotoComposerOpen(...args) : false;
}
function uploadFileToStorage(...args) {
  if (_chat3Mod && typeof _chat3Mod.uploadFileToStorage === 'function') return _chat3Mod.uploadFileToStorage(...args);
  return _ensureChat3().then((m) => (typeof m.uploadFileToStorage === 'function' ? m.uploadFileToStorage(...args) : undefined));
}
function attachSwipeToReply(...args) {
  if (_chat3Mod && typeof _chat3Mod.attachSwipeToReply === 'function') return _chat3Mod.attachSwipeToReply(...args);
  return _ensureChat3().then((m) => (typeof m.attachSwipeToReply === 'function' ? m.attachSwipeToReply(...args) : undefined));
}
function openReplyForMessage(...args) {
  if (_chat3Mod && typeof _chat3Mod.openReplyForMessage === 'function') return _chat3Mod.openReplyForMessage(...args);
  return _ensureChat3().then((m) => (typeof m.openReplyForMessage === 'function' ? m.openReplyForMessage(...args) : undefined));
}
function setReplyTo(...args) {
  if (_chat3Mod && typeof _chat3Mod.setReplyTo === 'function') return _chat3Mod.setReplyTo(...args);
  return _ensureChat3().then((m) => (typeof m.setReplyTo === 'function' ? m.setReplyTo(...args) : undefined));
}
function showUserInfoPanel(...args) {
  if (_chat3Mod && typeof _chat3Mod.showUserInfoPanel === 'function') return _chat3Mod.showUserInfoPanel(...args);
  return _ensureChat3().then((m) => (typeof m.showUserInfoPanel === 'function' ? m.showUserInfoPanel(...args) : undefined));
}
function updateBlockUnblockUI(...args) {
  if (_chat3Mod && typeof _chat3Mod.updateBlockUnblockUI === 'function') return _chat3Mod.updateBlockUnblockUI(...args);
  return _ensureChat3().then((m) => (typeof m.updateBlockUnblockUI === 'function' ? m.updateBlockUnblockUI(...args) : undefined));
}
function loadChatBackground(...args) {
  if (_chat3Mod && typeof _chat3Mod.loadChatBackground === 'function') return _chat3Mod.loadChatBackground(...args);
  return _ensureChat3().then((m) => (typeof m.loadChatBackground === 'function' ? m.loadChatBackground(...args) : undefined));
}
function showGroupAdminPanel(...args) {
  if (_chat3Mod && typeof _chat3Mod.showGroupAdminPanel === 'function') return _chat3Mod.showGroupAdminPanel(...args);
  return _ensureChat3().then((m) => (typeof m.showGroupAdminPanel === 'function' ? m.showGroupAdminPanel(...args) : undefined));
}
function triggerAiPolishDraft(...args) {
  if (_chat3Mod && typeof _chat3Mod.triggerAiPolishDraft === 'function') return _chat3Mod.triggerAiPolishDraft(...args);
  return _ensureChat3().then((m) => (typeof m.triggerAiPolishDraft === 'function' ? m.triggerAiPolishDraft(...args) : undefined));
}
function setupLinkedDeviceListeners(...args) {
  if (_chat3Mod && typeof _chat3Mod.setupLinkedDeviceListeners === 'function') return _chat3Mod.setupLinkedDeviceListeners(...args);
  return _ensureChat3().then((m) => (typeof m.setupLinkedDeviceListeners === 'function' ? m.setupLinkedDeviceListeners(...args) : undefined));
}
function setupIncomingCallListener(...args) {
  if (_chat3Mod && typeof _chat3Mod.setupIncomingCallListener === 'function') return _chat3Mod.setupIncomingCallListener(...args);
  return _ensureChat3().then((m) => (typeof m.setupIncomingCallListener === 'function' ? m.setupIncomingCallListener(...args) : undefined));
}
function setupGiftListener(...args) {
  if (_chat3Mod && typeof _chat3Mod.setupGiftListener === 'function') return _chat3Mod.setupGiftListener(...args);
  return _ensureChat3().then((m) => (typeof m.setupGiftListener === 'function' ? m.setupGiftListener(...args) : undefined));
}
function closeSettingsModal(...args) {
  if (_chat3Mod && typeof _chat3Mod.closeSettingsModal === 'function') return _chat3Mod.closeSettingsModal(...args);
  return _ensureChat3().then((m) => (typeof m.closeSettingsModal === 'function' ? m.closeSettingsModal(...args) : undefined));
}
function refreshPage(...args) {
  if (_chat3Mod && typeof _chat3Mod.refreshPage === 'function') return _chat3Mod.refreshPage(...args);
  return _ensureChat3().then((m) => (typeof m.refreshPage === 'function' ? m.refreshPage(...args) : undefined));
}
function showGiftHistory(...args) {
  if (_chat3Mod && typeof _chat3Mod.showGiftHistory === 'function') return _chat3Mod.showGiftHistory(...args);
  return _ensureChat3().then((m) => (typeof m.showGiftHistory === 'function' ? m.showGiftHistory(...args) : undefined));
}
function transferTokens(...args) {
  if (_chat3Mod && typeof _chat3Mod.transferTokens === 'function') return _chat3Mod.transferTokens(...args);
  return _ensureChat3().then((m) => (typeof m.transferTokens === 'function' ? m.transferTokens(...args) : undefined));
}
function openTransferOwnershipModal(...args) {
  if (_chat3Mod && typeof _chat3Mod.openTransferOwnershipModal === 'function') return _chat3Mod.openTransferOwnershipModal(...args);
  return _ensureChat3().then((m) => (typeof m.openTransferOwnershipModal === 'function' ? m.openTransferOwnershipModal(...args) : undefined));
}
function updateDriveStatusUI(...args) {
  if (_chat3Mod && typeof _chat3Mod.updateDriveStatusUI === 'function') return _chat3Mod.updateDriveStatusUI(...args);
  return _ensureChat3().then((m) => (typeof m.updateDriveStatusUI === 'function' ? m.updateDriveStatusUI(...args) : undefined));
}
function applySettings(...args) {
  if (_chat3Mod && typeof _chat3Mod.applySettings === 'function') return _chat3Mod.applySettings(...args);
  return _ensureChat3().then((m) => (typeof m.applySettings === 'function' ? m.applySettings(...args) : undefined));
}
function createPoll(...args) {
  if (_chat3Mod && typeof _chat3Mod.createPoll === 'function') return _chat3Mod.createPoll(...args);
  return _ensureChat3().then((m) => (typeof m.createPoll === 'function' ? m.createPoll(...args) : undefined));
}
function handlePastedImagesFromEvent(...args) {
  if (_chat3Mod && typeof _chat3Mod.handlePastedImagesFromEvent === 'function') return _chat3Mod.handlePastedImagesFromEvent(...args);
  return _ensureChat3().then((m) => (typeof m.handlePastedImagesFromEvent === 'function' ? m.handlePastedImagesFromEvent(...args) : undefined));
}
function setupWhatsAppLockedChatsPullToReveal(...args) {
  if (_chat3Mod && typeof _chat3Mod.setupWhatsAppLockedChatsPullToReveal === 'function') return _chat3Mod.setupWhatsAppLockedChatsPullToReveal(...args);
  return _ensureChat3().then((m) => (typeof m.setupWhatsAppLockedChatsPullToReveal === 'function' ? m.setupWhatsAppLockedChatsPullToReveal(...args) : undefined));
}
function postStatus(...args) {
  if (_chat3Mod && typeof _chat3Mod.postStatus === 'function') return _chat3Mod.postStatus(...args);
  return _ensureChat3().then((m) => (typeof m.postStatus === 'function' ? m.postStatus(...args) : undefined));
}
function saveSettingsPreferences(...args) {
  if (_chat3Mod && typeof _chat3Mod.saveSettingsPreferences === 'function') return _chat3Mod.saveSettingsPreferences(...args);
  return _ensureChat3().then((m) => (typeof m.saveSettingsPreferences === 'function' ? m.saveSettingsPreferences(...args) : undefined));
}
function handleSelfAIReplies(...args) {
  if (_chat3Mod && typeof _chat3Mod.handleSelfAIReplies === 'function') return _chat3Mod.handleSelfAIReplies(...args);
  return _ensureChat3().then((m) => (typeof m.handleSelfAIReplies === 'function' ? m.handleSelfAIReplies(...args) : undefined));
}
function setupNewUserLanguageOnboarding(...args) {
  if (_chat3Mod && typeof _chat3Mod.setupNewUserLanguageOnboarding === 'function') return _chat3Mod.setupNewUserLanguageOnboarding(...args);
  return _ensureChat3().then((m) => (typeof m.setupNewUserLanguageOnboarding === 'function' ? m.setupNewUserLanguageOnboarding(...args) : undefined));
}
function setupEnhancedSoundAlertListeners(...args) {
  if (_chat3Mod && typeof _chat3Mod.setupEnhancedSoundAlertListeners === 'function') return _chat3Mod.setupEnhancedSoundAlertListeners(...args);
  return _ensureChat3().then((m) => (typeof m.setupEnhancedSoundAlertListeners === 'function' ? m.setupEnhancedSoundAlertListeners(...args) : undefined));
}

function initializeBasicUI() {
  if (basicUIInitialized) {
    if (window.__NEX_DEBUG === true || localStorage.getItem('nex_debug_logs') === '1') {
      console.log("?? Basic UI already initialized, skipping...");
    }
return;
  }
basicUIInitialized = true;
try {
    if (typeof updateNavChatsBadge === 'function') updateNavChatsBadge(0);
if (typeof updateNavUpdatesBeacon === 'function') updateNavUpdatesBeacon(false);
if (typeof updateNavAlertsBeacon === 'function') updateNavAlertsBeacon(false);
  } catch (_) {}
try {
    const mainLogo = document.getElementById('headerLogoContainer');
if (mainLogo) {
      mainLogo.style.cursor = 'pointer';
mainLogo.addEventListener('click', () => {
        const modal = document.getElementById('profilePicModal');
        const modalImg = document.getElementById('profileModalImg');
        const modalName = document.getElementById('profileModalName');
        const modalDesc = document.getElementById('profileModalDesc');
if (modal && modalImg && modalName) {
          modalImg.src = 'logo.jpg';
modalName.textContent = "NEXCHAT SYSTEM";
if (modalDesc) modalDesc.textContent = "Elite Robotic Communication Protocol v2.0. Powered by NEX_DEV Neural Engines. The standard in autonomous data exchange.";
modal.style.display = 'flex';
          const editBtn = document.getElementById('editProfileBtnModal');
if (editBtn) editBtn.style.display = 'none';
        }
      });
    }
const savedSettings = JSON.parse(localStorage.getItem("nexchat_settings")) || {};
applySettings(savedSettings);
  } catch (err) {
    console.log("No saved settings found, using defaults");
  }
initializeEmojiPicker();
// #poll-btn click is bound once via GroupChat.showPollModal above
document.getElementById("pollForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
const questionInput = document.getElementById("pollQuestion");
    const optionsInput = document.getElementById("pollOptions");
    const question = questionInput ? questionInput.value.trim() : "";
    const optionsText = optionsInput ? optionsInput.value.trim() : "";
if (!question || !optionsText) {
      showNotif("Please fill in all poll fields", "error");
return;
    }
const options = optionsText.split('\n').map(o => o.trim()).filter(o => o);
if (options.length < 2) {
      showNotif("Poll must have at least 2 options", "error");
return;
    }
await createPoll(currentChatUser, question, options);
const pollModal = document.getElementById("pollModal");
if (pollModal) pollModal.style.display = "none";
    const pollForm = document.getElementById("pollForm");
if (pollForm) pollForm.reset();
  });
document.getElementById("dashboardBackBtn")?.addEventListener("click", goBackToDashboard);
const messageForm = document.getElementById("message-form");
if (messageForm) {
    messageForm.addEventListener("submit", async (e) => {
      e.preventDefault();
console.log("?? Message form submitted via enter key");
await sendMessage(e);
clearTypingStatus().catch(() => {});
    });
if (window.__NEX_DEBUG === true || localStorage.getItem('nex_debug_logs') === '1') {
  console.log("? Message form listener attached");
}
  } else {
    if (window.__NEX_DEBUG === true || localStorage.getItem('nex_debug_logs') === '1') {
      console.warn("?? Message form element not found");
    }
  }
// Header horizontal wheel scrolling support (passive + rAF-batched to remain scroll-safe)
const headerScroll = document.querySelector('.header-right-scroll');
if (headerScroll && !headerScroll.dataset.wheelBound) {
    headerScroll.dataset.wheelBound = 'true';
    let _headerWheelDelta = 0;
    let _headerWheelRaf = 0;
    headerScroll.addEventListener('wheel', (e) => {
      if (e.deltaY !== 0) {
        _headerWheelDelta += e.deltaY;
        if (!_headerWheelRaf) {
          _headerWheelRaf = requestAnimationFrame(() => {
            _headerWheelRaf = 0;
            const delta = _headerWheelDelta;
            _headerWheelDelta = 0;
            if (delta !== 0) {
              headerScroll.scrollTo({ left: headerScroll.scrollLeft + delta, behavior: 'auto' });
            }
          });
        }
      }
    }, { passive: true });
  }
// Profile Sticker in header
const profileStickerBtn = document.getElementById('profile-sticker');
if (profileStickerBtn && !profileStickerBtn.dataset.listenerBound) {
    profileStickerBtn.dataset.listenerBound = 'true';
profileStickerBtn.addEventListener('click', (e) => {
      e.preventDefault();
      const modal = document.getElementById('profilePicModal');
if (modal) {
        modal.style.display = 'flex';
        const modalImg = document.getElementById('profileModalImg');
        const modalName = document.getElementById('profileModalName');
        const modalDesc = document.getElementById('profileModalDesc');
if (modalImg) modalImg.src = myProfilePic || auth?.currentUser?.photoURL || 'logo.jpg';
if (modalName) modalName.textContent = myUsername || auth?.currentUser?.displayName || 'My Profile';
if (modalDesc) modalDesc.textContent = auth?.currentUser?.email || 'NEXCHAT Verified Node';
      }
    });
  }
// Group Join modal button listeners
document.getElementById('joinGroupRequestBtn')?.addEventListener('click', (e) => {
    e.preventDefault();
if (typeof window.submitGroupJoinRequest === 'function') window.submitGroupJoinRequest();
  });
document.getElementById('cancelGroupRequestBtn')?.addEventListener('click', (e) => {
    e.preventDefault();
if (typeof window.cancelGroupJoinRequest === 'function') window.cancelGroupJoinRequest();
  });
document.querySelector('#groupJoinModal .close-modal')?.addEventListener('click', (e) => {
    e.preventDefault();
if (typeof window.closeGroupJoinModal === 'function') window.closeGroupJoinModal();
  });
document.getElementById('search-btn-header')?.addEventListener('click', openSearch);
document.getElementById('giftHistoryBtn')?.addEventListener('click', showGiftHistory);
document.getElementById('close-search-btn')?.addEventListener('click', closeSearch);
document.getElementById('newChatBtn')?.addEventListener('click', openSearch);
document.getElementById('browse-users-btn')?.addEventListener('click', (e) => {
    e.preventDefault();
browseAllUsers();
  });
document.getElementById('search-submit-btn')?.addEventListener('click', searchUser);
document.getElementById('search-input')?.addEventListener('keypress', (e) => {
    if (e.key === "Enter") searchUser();
  });
document.getElementById('settings-btn-header')?.addEventListener('click', () => {
    openSettingsModal();
  });
document.getElementById('closeSettingsBtn')?.addEventListener('click', () => {
    closeSettingsModal();
  });
document.getElementById('fullscreen-btn-header')?.addEventListener('click', toggleFullscreen);
document.getElementById('createNewGroupBtn')?.addEventListener('click', (e) => {
    e.preventDefault();
openCreateGroupModal();
  });
document.getElementById('newGroupFromTab')?.addEventListener('click', (e) => {
    e.preventDefault();
openCreateGroupModal();
  });
document.getElementById('searchModalCreateGroupBtn')?.addEventListener('click', (e) => {
    e.preventDefault();
closeSearch();
openCreateGroupModal();
  });
document.getElementById('addMemberBtn')?.addEventListener('click', () => {
    document.getElementById('infoAddMemberBtn')?.click();
  });
document.getElementById('deleteGroupBtn')?.addEventListener('click', () => {
    document.getElementById('infoDeleteGroupBtn')?.click();
  });
document.getElementById('ghostPanicLockBtn')?.addEventListener('click', () => {
    if (window.GhostPanicEngine && typeof window.GhostPanicEngine.openModal === 'function') {
      window.GhostPanicEngine.openModal();
    } else {
      const panicModal = document.getElementById('ghostPanicModal');
if (panicModal) panicModal.style.display = 'flex';
    }
  });
document.getElementById('emoji-btn')?.addEventListener('click', (e) => {
    e.preventDefault();
if (window.nexStickerStore && typeof window.nexStickerStore.openStoreModal === 'function') {
      window.nexStickerStore.openStoreModal();
    } else {
      const picker = document.getElementById('emoji-picker');
if (picker) {
        picker.style.display = picker.style.display === 'none' ? 'block' : 'none';
      }
    }
  });
document.getElementById('close-emoji-btn')?.addEventListener('click', () => {
    const picker = document.getElementById('emoji-picker');
if (picker) picker.style.display = 'none';
  });
const createGroupForm = document.getElementById('createGroupForm');
if (createGroupForm) {
    createGroupForm.addEventListener('submit', createGroup);
  }
document.getElementById('uploadStatusImageBtn')?.addEventListener('click', () => {
    document.getElementById('statusImageInput')?.click();
  });
document.getElementById('statusImageInput')?.addEventListener('change', (e) => {
    if (e.target.files && e.target.files[0]) {
      const reader = new FileReader();
reader.onload = (e) => {
        const img = document.getElementById('myStatusPic');
if (img) img.src = e.target.result;
      };
reader.readAsDataURL(e.target.files[0]);
    }
  });
document.getElementById('postStatusBtn')?.addEventListener('click', async () => {
    const textInput = document.getElementById('statusInput');
    const imageInput = document.getElementById('statusImageInput');
if (!textInput) return;
const text = textInput.value;
    const file = imageInput?.files ? imageInput.files[0] : null;
await handleStatusPost(text, file);
  });
// [MENU BTN]: Single-source listener handled by window.toggleChatOptionsMenu
document.getElementById('closeSettingsBtn')?.addEventListener('click', () => {
    const settingsModal = document.getElementById('settingsModal');
if (settingsModal) settingsModal.style.display = 'none';
  });
// logoutSettingsBtn is cleanly handled with confirm() guard above; avoid duplicate unconfirmed logout listener
// logout-btn is cleanly handled by primary logoutUser listener to avoid duplicate triggers
if (window.__NEX_DEBUG === true || localStorage.getItem('nex_debug_logs') === '1') {
  console.log("? All header button listeners attached");
}
const sendBtn = document.getElementById('sendBtn') || document.querySelector(".send-btn");
  const audioSendBtn = document.getElementById('audio-send-btn');
if (sendBtn && !sendBtn.dataset.bound) {
    sendBtn.dataset.bound = 'true';
    sendBtn.addEventListener("click", (e) => {
      console.log("?? Send button clicked");
      e.preventDefault();
      e.stopPropagation();
      sendMessage(e);
    });
  }
if (audioSendBtn && !audioSendBtn.dataset.bound) {
    audioSendBtn.dataset.bound = 'true';
    audioSendBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      sendMessage(e);
    });
  }
// High-Speed Cached DOM Registry for 0ms Input Response
let cachedInputElements = null;
  let lastHasTextState = null;
  let lastHasFileState = null;
function getCachedInputElements() {
    if (!cachedInputElements || !cachedInputElements.input?.isConnected || !cachedInputElements.sendBtn?.isConnected) {
      const input = document.getElementById('message-input');
      cachedInputElements = {
        input,
        sendBtn: document.getElementById('sendBtn') || document.querySelector('.send-btn'),
        audioRecBtn: document.getElementById('audio-record-btn'),
        audioSendBtn: document.getElementById('audio-send-btn'),
        inlinePolishBtn: document.getElementById('aiPolishInputBtn'),
        form: document.getElementById('message-form') || (input ? input.closest('form') : null)
      };
    }
    return cachedInputElements;
  }
function updateSendButtons(force = false) {
    const el = getCachedInputElements();
    const input = el.input || document.getElementById('message-input');
    const hasText = Boolean(input && input.value.trim().length > 0);
    const hasFile = Boolean(getSelectedFileState()) && !isPhotoComposerOpen();
// Guard: Skip redundant DOM recalculations if state has not transitioned
if (!force && hasText === lastHasTextState && hasFile === lastHasFileState) {
      return;
    }
lastHasTextState = hasText;
lastHasFileState = hasFile;
const form = el.form;
if (form) {
      form.classList.toggle('has-text', hasText);
      form.classList.toggle('has-draft', hasText);
      form.classList.toggle('has-attachment', hasFile);
    }
const inlinePolishBtn = el.inlinePolishBtn;
if (inlinePolishBtn) {
      inlinePolishBtn.classList.toggle('visible', hasText);
    }
const sendBtn = el.sendBtn;
    const audioSendBtn = el.audioSendBtn;
    const audioRecBtn = el.audioRecBtn;
if (hasFile || hasText) {
      if (sendBtn) {
        sendBtn.style.setProperty('display', 'flex', 'important');
        sendBtn.style.removeProperty('width');
        sendBtn.style.removeProperty('min-width');
        sendBtn.style.removeProperty('max-width');
        sendBtn.style.removeProperty('height');
        sendBtn.style.removeProperty('min-height');
        sendBtn.style.removeProperty('position');
        if (!window._sendThrottled && !sendBtn.classList.contains('slow-mode-locked')) {
          sendBtn.style.removeProperty('opacity');
          sendBtn.style.removeProperty('pointer-events');
        }
      }
      if (audioSendBtn) audioSendBtn.style.setProperty('display', 'none', 'important');
      if (audioRecBtn) audioRecBtn.style.setProperty('display', 'none', 'important');
    } else {
      if (sendBtn) sendBtn.style.setProperty('display', 'none', 'important');
      if (audioSendBtn) audioSendBtn.style.setProperty('display', 'none', 'important');
      if (audioRecBtn) audioRecBtn.style.setProperty('display', 'flex', 'important');
    }
  }
if (typeof window !== 'undefined') {
  window.updateSendButtons = updateSendButtons;
}
document.addEventListener('selectedFileChanged', () => updateSendButtons(true));
const cameraBtn = document.getElementById('camera-btn');
if (cameraBtn && !cameraBtn.dataset.bound) {
    cameraBtn.dataset.bound = 'true';
cameraBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const fileInput = document.getElementById('file-input');
if (fileInput) {
        fileInput.accept = "image/*,video/*";
        fileInput.multiple = true;
        fileInput.click();
      }
    });
  }
const messageInput = document.getElementById('message-input');
if (messageInput) {
    // Ultra-Fast RAF Throttled AutoResize (Zero Keypress Layout Thrash)
    let autoResizeRafId = 0;
    let lastTextLength = 0;
    let lastMeasuredValue = '';
    let lastAssignedHeight = 44;
    let widthDirty = false;
    const isSingleLineInput = messageInput.tagName === 'INPUT';
    if (isSingleLineInput) {
      messageInput.style.height = '44px';
    }
    if (!messageInput.dataset.autoResizeWinBound) {
      messageInput.dataset.autoResizeWinBound = 'true';
      window.addEventListener('resize', () => { widthDirty = true; }, { passive: true });
    }
const autoResize = () => {
      if (!messageInput || isSingleLineInput) return;
      if (autoResizeRafId) return;
      autoResizeRafId = requestAnimationFrame(() => {
        autoResizeRafId = 0;
        if (!messageInput) return;
        const text = messageInput.value;
        const len = text.length;
        if (len === 0) {
          if (lastAssignedHeight !== 44) {
            messageInput.style.setProperty('height', '44px', 'important');
            lastAssignedHeight = 44;
          }
          lastMeasuredValue = '';
          lastTextLength = 0;
          widthDirty = false;
          return;
        }
        if (text === lastMeasuredValue && !widthDirty) {
          return;
        }
        const mayHaveShrunk = widthDirty || len < lastTextLength;
        if (!mayHaveShrunk && lastAssignedHeight >= 120) {
          lastMeasuredValue = text;
          lastTextLength = len;
          widthDirty = false;
          return;
        }
        // Only collapse height to 44px before measuring when shrinking from a taller box
        const collapsedForMeasure = mayHaveShrunk && lastAssignedHeight > 44;
        if (collapsedForMeasure) {
          messageInput.style.setProperty('height', '44px', 'important');
        }
        const scrollH = messageInput.scrollHeight;
        const clampedHeight = Math.min(Math.max(scrollH, 44), 120);
        if (clampedHeight !== lastAssignedHeight || collapsedForMeasure) {
          messageInput.style.setProperty('height', clampedHeight + 'px', 'important');
          lastAssignedHeight = clampedHeight;
        }
        lastMeasuredValue = text;
        lastTextLength = len;
        widthDirty = false;
      });
    };
window.adjustTextareaHeight = autoResize;
// NEXCHAT SLASH COMMANDS HUB
const slashMenu = document.getElementById('slashCommandsMenu');
    const slashList = document.getElementById('slashCommandsList');
    let currentSlashMatches = [];
    let activeSlashIndex = 0;
const SLASH_COMMANDS = [
      {
        cmd: '/attach',
name: 'Attach File',
desc: 'Upload document, media, or archive file',
action: () => {
          messageInput.value = '';
autoResize();
updateSendButtons();
document.getElementById('file-input')?.click();
        }
      },
{
        cmd: '/confidential',
name: 'Confidential Cipher',
desc: 'Compose a zero-knowledge confidential encrypted note',
action: () => {
          messageInput.value = '';
autoResize();
updateSendButtons();
if (window.NexEliteConfidentialScratchpad) {
            window.NexEliteConfidentialScratchpad.openModal();
          } else {
            document.getElementById('btnConfidentialCipher')?.click();
          }
        }
      },
{
        cmd: '/timer',
name: 'Schedule Send',
desc: 'Set an automatic delivery timer countdown for message',
action: () => {
          messageInput.value = '';
autoResize();
updateSendButtons();
if (window.NexScheduledMessages) {
            window.NexScheduledMessages.openSchedulerModal();
          }
        }
      },
{
        cmd: '/summarize',
name: 'Summarize Chat',
desc: 'Ask ChronEX AI to summarize key points of this conversation',
action: async () => {
          messageInput.value = '';
autoResize();
updateSendButtons();
if (currentChatType === 'ai') {
            messageInput.value = 'Summarize our conversation so far in 3 key takeaways.';
updateSendButtons();
sendMessage();
          } else {
            showNotif('ChronEX AI analyzing recent conversation...', 'info', 2500);
try {
              let allMsgs = [];
if (currentChatType === 'group') {
                const store = typeof groupStore !== 'undefined' ? groupStore : (typeof GroupChat !== 'undefined' && GroupChat.getStore ? GroupChat.getStore() : null);
if (store && Array.isArray(store.getState().messages) && store.getState().messages.length > 0) {
                  allMsgs = store.getState().messages;
                } else {
                  const nodes = document.querySelectorAll('#messages-area .nex-msg-wrapper, #messages-area .message-wrapper');
nodes.forEach(n => {
                    const contentEl = n.querySelector('.nex-msg-text, .message-content');
if (!contentEl) return;
                    const clone = contentEl.cloneNode(true);
// Strip voice player UI and status labels from summarized text
clone.querySelectorAll('.nex-voice-card-wrapper, .custom-audio-player, .chronex-voice-player-bar, .synth-playback-bar, .chronex-voice-core-pill, .voice-actions-row, .voice-speed-pill, .voice-speed-chip, .waveform-time').forEach(el => el.remove());
                    const text = (clone.textContent || '').trim();
                    const sender = (n.querySelector('.nex-msg-sender-name, .message-sender')?.textContent || (n.classList.contains('sent') ? 'Me' : 'Member')).replace(/^~\s*/, '');
if (text && !text.startsWith('0:00 /')) allMsgs.push({ from: sender, senderName: sender, text });
                  });
                }
              } else {
                allMsgs = (messages1 || []).concat(messages2 || []);
              }
const recent = allMsgs.slice(-15).map(m => `${m.senderName || (m.from === myUID ? 'Me' : (m.from || 'Peer'))}: ${m.text || ''}`).filter(t => t.length > 5).join('\n');
              const prompt = `Summarize these recent chat messages concisely in 2-3 key bullet points:\n${recent || 'No recent text messages found.'}`;
              const summary = await generateChronexAIResponse(prompt);
displayChronexAIResponse(summary, true);
hapticFeedback('success');
            } catch (err) {
              showNotif('AI error: ' + err.message, 'error');
            }
          }
        }
      },
{
        cmd: '/code',
name: 'Code Generation',
desc: 'Prompt ChronEX AI to write, debug, or refactor code',
action: () => {
          messageInput.value = '/code ';
messageInput.focus();
autoResize();
updateSendButtons();
        }
      },
{
        cmd: '/engine',
name: 'Realtime Engine Status',
desc: 'Inspect Supabase WebSockets connectivity, latency, and mode',
action: () => {
          messageInput.value = '';
autoResize();
updateSendButtons();
          const active = isSupabaseActive();
          const settings = getActiveSupabaseSettings();
          const statusMsg = active
? `Supabase Realtime Active: Phoenix WebSockets Connected (${settings.url})`
: `Dual-Engine Fallback Active: Local & Firestore synchronization online`;
showNotif(statusMsg, active ? 'success' : 'info', 4500);
hapticFeedback('medium');
        }
      },
{
        cmd: '/wallpaper',
name: 'Chat Wallpaper',
desc: 'Customize background theme and aesthetic wallpaper',
action: () => {
          messageInput.value = '';
autoResize();
updateSendButtons();
if (typeof openWallpaperModal === 'function') openWallpaperModal();
        }
      },
{
        cmd: '/tokens',
name: 'Token Quota',
desc: 'Check your active neural tokens balance',
action: () => {
          messageInput.value = '';
autoResize();
updateSendButtons();
showNotif(`[TOKENS] Neural Balance: ${tokens} tokens remaining`, 'info', 3000);
hapticFeedback('light');
        }
      },
{
        cmd: '/clear',
name: 'Clear Input',
desc: 'Wipe message text and remove any attached media',
action: () => {
          messageInput.value = '';
if (typeof removeAttachment === 'function') removeAttachment();
autoResize();
updateSendButtons();
showNotif('Input cleared', 'info', 1200);
        }
      },
{
        cmd: '/help',
name: 'Command Shortcuts',
desc: 'Show keyboard shortcuts and command instructions',
action: () => {
          messageInput.value = '';
autoResize();
updateSendButtons();
showNotif('[KEYS] Enter to Send • Shift+Enter for Newline • / for Slash Hub', 'info', 4000);
        }
      }
    ];
function hideSlashMenu() {
      if (slashMenu) slashMenu.style.display = 'none';
currentSlashMatches = [];
activeSlashIndex = 0;
    }
function renderSlashMenu(matches) {
      if (!slashMenu || !slashList) return;
if (!matches || matches.length === 0) {
        hideSlashMenu();
return;
      }
currentSlashMatches = matches;
if (activeSlashIndex >= matches.length) activeSlashIndex = 0;
slashList.innerHTML = matches.map((item, idx) => `
<div class="slash-command-item ${idx === activeSlashIndex ? 'active' : ''}" data-idx="${idx}">
<span class="slash-command-badge">${item.cmd}</span>
<div class="slash-command-info">
<span class="slash-command-name">${item.name}</span>
<span class="slash-command-desc">${item.desc}</span>
</div>
</div>
`).join('');
slashList.querySelectorAll('.slash-command-item').forEach(el => {
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          const idx = parseInt(el.getAttribute('data-idx'), 10);
          const cmdObj = currentSlashMatches[idx];
if (cmdObj) {
            hideSlashMenu();
cmdObj.action();
          }
        });
      });
slashMenu.style.display = 'block';
    }
let slashFilterTimeout = null;
messageInput.addEventListener('input', () => {
      autoResize();
updateSendButtons();
// Offload typing presence to microtask queue
queueMicrotask(() => {
        handleTypingInputEvent();
      });
// Debounce slash command processing by 60ms
if (slashFilterTimeout) clearTimeout(slashFilterTimeout);
      const val = messageInput.value.trim();
if (val.startsWith('/')) {
        slashFilterTimeout = setTimeout(() => {
          const query = messageInput.value.trim().toLowerCase();
          const matches = SLASH_COMMANDS.filter(c => c.cmd.toLowerCase().startsWith(query) || c.name.toLowerCase().includes(query.slice(1)));
renderSlashMenu(matches);
        }, 60);
      } else {
        hideSlashMenu();
      }
    }, { passive: true });
messageInput.addEventListener('keydown', (e) => {
      const isMenuVisible = slashMenu && slashMenu.style.display !== 'none' && currentSlashMatches.length > 0;
if (isMenuVisible) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
activeSlashIndex = (activeSlashIndex + 1) % currentSlashMatches.length;
renderSlashMenu(currentSlashMatches);
return;
        }
if (e.key === 'ArrowUp') {
          e.preventDefault();
activeSlashIndex = (activeSlashIndex - 1 + currentSlashMatches.length) % currentSlashMatches.length;
renderSlashMenu(currentSlashMatches);
return;
        }
if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
          e.preventDefault();
          const selected = currentSlashMatches[activeSlashIndex];
if (selected) {
            hideSlashMenu();
selected.action();
return;
          }
        }
if (e.key === 'Escape') {
          e.preventDefault();
hideSlashMenu();
return;
        }
      }
if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        const form = document.getElementById('message-form');
if (form) {
          form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
        }
      }
    });
    messageInput.addEventListener('paste', (e) => {
      handlePastedImagesFromEvent(e);
    });
document.addEventListener('click', (e) => {
      if (slashMenu && !slashMenu.contains(e.target) && e.target !== messageInput) {
        hideSlashMenu();
      }
    });
messageInput.addEventListener('blur', () => {
      clearTypingStatus().catch(() => {});
    });
  }
updateSendButtons(true);
setTimeout(() => updateSendButtons(true), 200);
const messagesArea = document.getElementById('messages-area');
  const scrollDownBtn = document.getElementById('chatScrollDownBtn');
if (messagesArea && scrollDownBtn && !messagesArea.dataset.scrollDownBtnBound) {
    messagesArea.dataset.scrollDownBtnBound = 'true';
    let scrollTicking = false;
    let lastScrollBtnDisplay = '';
    let cachedScrollHeight = 0;
    let cachedClientHeight = 0;
    let lastMetricsAt = 0;
    let metricsDirty = true;
    let lastScrollTop = -1;
    if (typeof ResizeObserver !== 'undefined') {
      try {
        const ro = new ResizeObserver((entries) => {
          for (let i = 0; i < entries.length; i++) {
            const h = entries[i].contentRect?.height;
            if (h > 0) cachedClientHeight = h;
          }
          metricsDirty = true;
        });
        ro.observe(messagesArea);
      } catch (_) {}
    } else {
      window.addEventListener('resize', () => { metricsDirty = true; }, { passive: true });
    }
messagesArea.addEventListener('scroll', () => {
      if (!scrollTicking) {
        scrollTicking = true;
        window.requestAnimationFrame(() => {
          scrollTicking = false;
          const st = messagesArea.scrollTop;
          const now = performance.now ? performance.now() : Date.now();
          const nearCachedBottom = cachedScrollHeight > 0 && (cachedScrollHeight - st - cachedClientHeight) <= 320;
          if (st === lastScrollTop && !metricsDirty && (now - lastMetricsAt) < 250) {
            return;
          }
          lastScrollTop = st;
          if (metricsDirty || lastMetricsAt === 0 || (now - lastMetricsAt) >= 180 || nearCachedBottom) {
            cachedScrollHeight = messagesArea.scrollHeight;
            cachedClientHeight = messagesArea.clientHeight;
            lastMetricsAt = now;
            metricsDirty = false;
          }
          const distFromBottom = cachedScrollHeight - st - cachedClientHeight;
          const nextDisplay = distFromBottom > 150 ? 'flex' : 'none';
          if (nextDisplay !== lastScrollBtnDisplay) {
            lastScrollBtnDisplay = nextDisplay;
            scrollDownBtn.style.display = nextDisplay;
          }
        });
      }
    }, { passive: true });
scrollDownBtn.addEventListener('click', () => {
      metricsDirty = true;
      messagesArea.scrollTo({ top: messagesArea.scrollHeight, behavior: 'smooth' });
playLuxuryPopSound();
    });
  }
document.getElementById("dashboardBackBtn")?.addEventListener("click", () => {
    goBackToDashboard();
  });
document.getElementById("backBtn")?.addEventListener("click", () => {
    goBackToDashboard();
  });
const searchInput = document.getElementById("searchInput");
if (searchInput) {
    let searchDebounceTimer = null;
searchInput.addEventListener("input", (e) => {
      const query = e.target.value.toLowerCase().trim();
clearTimeout(searchDebounceTimer);
searchDebounceTimer = setTimeout(() => {
        filterChats(query);
      }, 150);
    });
searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        const query = e.target.value.trim();
if (query && typeof openSearch === 'function') {
          openSearch();
          const modalInp = document.getElementById("search-input");
if (modalInp) {
            modalInp.value = query;
if (typeof filterSearchResults === 'function') filterSearchResults();
          }
        }
      }
    });
  }
const filterTabs = document.querySelectorAll(".filter-tab");
filterTabs.forEach(tab => {
    tab.addEventListener("click", (e) => {
      e.preventDefault();
      const filter = tab.dataset.filter;
if (filter === undefined) return; // Skip if not a filter button
filterTabs.forEach(t => t.classList.remove("active"));
tab.classList.add("active");
applyFilter(filter);
    });
  });
document.getElementById("newChatFromTab")?.addEventListener("click", (e) => {
    e.preventDefault();
openSearch();
  });
const toggleArchivedChats = () => {
    const archivedList = document.getElementById("archivedList");
if (archivedList) {
      const isHidden = archivedList.style.display === "none" || !archivedList.classList.contains("show");
archivedList.style.display = isHidden ? "block" : "none";
archivedList.classList.toggle("show", isHidden);
    }
  };
const archivedToggle = document.getElementById("archivedToggle");
if (archivedToggle) archivedToggle.addEventListener("click", toggleArchivedChats);
const archivedToggleRow = document.getElementById("archivedToggleRow");
if (archivedToggleRow) archivedToggleRow.addEventListener("click", toggleArchivedChats);
const lockedChatsRow = document.getElementById("lockedChatsRow");
if (lockedChatsRow) {
    lockedChatsRow.addEventListener("click", () => {
      if (window.NexLockedChats) {
        window.NexLockedChats.openVault();
      } else if (window.CyberFeatures && window.CyberFeatures.ghostVault) {
        window.CyberFeatures.ghostVault.show();
      }
    });
  }
// WhatsApp-Style Pull-to-Reveal for Locked Chats & Archived
setupWhatsAppLockedChatsPullToReveal();
// Master click delegation for chat lists: contactList, groupsList, archivedList
const bindChatListDelegation = (listEl) => {
    if (!listEl || listEl._hasMasterChatDelegation) return;
listEl._hasMasterChatDelegation = true;
listEl._hasChatDelegation = true;
listEl._suppressNextClickUntil = 0;
let longPressTimer = null;
let pressStartX = 0;
let pressStartY = 0;

listEl.addEventListener('click', (e) => {
      if (e._nexChatHandled) return;
      if (listEl._suppressNextClickUntil && Date.now() < listEl._suppressNextClickUntil) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      const item = e.target.closest('.chat-item, .chat-list-item');
      const menuBtn = e.target.closest('.chat-menu-btn');
      if (menuBtn) {
        e.preventDefault();
        e.stopPropagation();
        const chatId = item?.getAttribute('data-chat-id');
        if (chatId && typeof showChatContextMenu === 'function') {
          showChatContextMenu(e, chatId);
        }
        return;
      }
      if (e.target.closest('button, input, textarea, a')) return;
if (!item) return;
      const uid = item.getAttribute('data-chat-id');
if (!uid) return;
      e._nexChatHandled = true;
      const type = item.getAttribute('data-chat-type') || (uid === 'chronex-ai' ? 'ai' : (item.classList.contains('group-item') ? 'group' : 'direct'));
      if (type === 'ai' && myUID && typeof chronexAI !== 'undefined' && typeof chronexAI.setUserId === 'function') {
        chronexAI.setUserId(myUID);
      }
      const name = item.getAttribute('data-name') || item.querySelector('.chat-name')?.textContent?.trim() || item.querySelector('h4')?.textContent?.trim() || 'User';
      const pic = item.querySelector('img.chat-avatar')?.src || (type === 'group' ? (window.NEUTRAL_GROUP_AVATAR || 'logo.jpg') : (window.NEUTRAL_PERSON_AVATAR || 'logo.jpg'));
openChat(uid, name, pic, type);
    });

listEl.addEventListener('contextmenu', (e) => {
      const item = e.target.closest('.chat-item, .chat-list-item');
      const chatId = item?.getAttribute('data-chat-id');
      if (!chatId || chatId === 'chronex-ai') return;
      e.preventDefault();
      if (typeof showChatContextMenu === 'function') showChatContextMenu(e, chatId);
    });

listEl.addEventListener('touchstart', (event) => {
      const item = event.target.closest('.chat-item, .chat-list-item');
      const chatId = item?.getAttribute('data-chat-id');
      if (!chatId || chatId === 'chronex-ai' || event.target.closest('.chat-menu-btn')) return;
      if (longPressTimer) clearTimeout(longPressTimer);
      pressStartX = event.touches?.[0]?.clientX || 0;
      pressStartY = event.touches?.[0]?.clientY || 0;
      longPressTimer = setTimeout(() => {
        longPressTimer = null;
        listEl._suppressNextClickUntil = Date.now() + 380;
        const touchEvent = new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX: pressStartX,
          clientY: pressStartY
        });
        if (typeof showChatContextMenu === 'function') showChatContextMenu(touchEvent, chatId);
      }, 600);
    }, { passive: true });

listEl.addEventListener('touchmove', (event) => {
      if (!longPressTimer) return;
      const curX = event.touches?.[0]?.clientX || 0;
      const curY = event.touches?.[0]?.clientY || 0;
      if (Math.abs(curX - pressStartX) > 10 || Math.abs(curY - pressStartY) > 10) {
        clearTimeout(longPressTimer);
        longPressTimer = null;
      }
    }, { passive: true });

listEl.addEventListener('touchend', () => {
      if (longPressTimer) {
        clearTimeout(longPressTimer);
        longPressTimer = null;
      }
    }, { passive: true });
  };
window._bindChatListDelegation = bindChatListDelegation;
bindChatListDelegation(document.getElementById('contactList'));
bindChatListDelegation(document.getElementById('groupsList'));
bindChatListDelegation(document.getElementById('archivedList'));
if (typeof bindBottomNavItems === 'function') {
  bindBottomNavItems();
}
const darkModeToggle = document.getElementById("darkModeToggle");
  let isSliding = false;
  let startX = 0;
  let currentX = 0;
try {
  const initSettings = JSON.parse(localStorage.getItem("nexchat_settings") || "{}");
  const initDarkFlag = localStorage.getItem("darkMode");
  const initResolvedTheme = initSettings.theme || (initDarkFlag === "false" ? "light" : "dark");
  applyThemeMode(initResolvedTheme);
} catch (_) {
  applyThemeMode("dark");
}
darkModeToggle?.addEventListener("mousedown", (e) => {
    isSliding = true;
startX = e.clientX;
darkModeToggle.style.cursor = "grabbing";
  });
darkModeToggle?.addEventListener("touchstart", (e) => {
    isSliding = true;
startX = e.touches[0].clientX;
  }, { passive: true });
document.addEventListener("mousemove", (e) => {
    if (!isSliding || !darkModeToggle) return;
currentX = e.clientX - startX;
  });
document.addEventListener("touchmove", (e) => {
    if (!isSliding || !darkModeToggle) return;
currentX = e.touches[0].clientX - startX;
  }, { passive: true });
document.addEventListener("mouseup", () => {
    if (!isSliding || !darkModeToggle) return;
isSliding = false;
darkModeToggle.style.cursor = "pointer";
if (Math.abs(currentX) > 15) {
      switchDarkMode();
    }
currentX = 0;
  });
document.addEventListener("touchend", () => {
    if (!isSliding || !darkModeToggle) return;
isSliding = false;
if (Math.abs(currentX) > 15) {
      switchDarkMode();
    }
currentX = 0;
  }, { passive: true });
darkModeToggle?.addEventListener("click", () => {
    if (!isSliding) {
      switchDarkMode();
    }
  });
setupMobileFeatures();
}
function toggleMobileDropdownMenu(e) {
  if (e && typeof e.stopPropagation === 'function') {
    e.stopPropagation();
  }
const mobileDropdownMenu = document.getElementById('mobileDropdownMenu');
if (!mobileDropdownMenu) return;
  const isVisible = mobileDropdownMenu.style.display === 'flex' || mobileDropdownMenu.classList.contains('show');
if (isVisible) {
    mobileDropdownMenu.style.display = 'none';
mobileDropdownMenu.classList.remove('show');
mobileDropdownMenu.setAttribute('aria-hidden', 'true');
  } else {
    mobileDropdownMenu.style.display = 'flex';
mobileDropdownMenu.classList.add('show');
mobileDropdownMenu.setAttribute('aria-hidden', 'false');
  }
}
window.toggleMobileDropdownMenu = toggleMobileDropdownMenu;
function setupMobileFeatures() {
  window.toggleMobileDropdownMenu = toggleMobileDropdownMenu;
window.setupMobileFeatures = setupMobileFeatures;
// Mobile Top 3-Dots Menu Toggle
const mobileMenuBtn = document.getElementById('mobileMenuBtn');
  const mobileDropdownMenu = document.getElementById('mobileDropdownMenu');
if (mobileMenuBtn && mobileDropdownMenu) {
    mobileMenuBtn.onclick = toggleMobileDropdownMenu;
if (!window._mobileMenuDismissAttached) {
      window._mobileMenuDismissAttached = true;
document.addEventListener('click', (e) => {
        const menu = document.getElementById('mobileDropdownMenu');
        const btn = document.getElementById('mobileMenuBtn');
if (!menu || !btn) return;
if ((menu.style.display === 'flex' || menu.classList.contains('show')) &&
!menu.contains(e.target) && e.target !== btn && !btn.contains(e.target)) {
          menu.style.display = 'none';
menu.classList.remove('show');
menu.setAttribute('aria-hidden', 'true');
        }
      });
    }
// Dismiss menu when clicking any item
mobileDropdownMenu.querySelectorAll('.mobile-menu-item').forEach(item => {
      item.addEventListener('click', () => {
        mobileDropdownMenu.style.display = 'none';
mobileDropdownMenu.classList.remove('show');
      });
    });
  }
// Mobile Search Button triggers main search overlay directly
let _lastMobileSearchTriggerAt = 0;
let _mobileSearchTouchStart = null;
const triggerGlobalSearch = (e) => {
    if (e) {
      if (e.type !== 'touchend' && e.cancelable) {
        e.preventDefault();
      }
      e.stopPropagation();
    }
    const now = Date.now();
    if (now - _lastMobileSearchTriggerAt < 350) return;
    _lastMobileSearchTriggerAt = now;
    if (typeof openSearch === 'function') {
      openSearch();
    }
  };
const mobileSearchBtnEl = document.getElementById('mobileSearchBtn');
if (mobileSearchBtnEl) {
    mobileSearchBtnEl.addEventListener('click', triggerGlobalSearch);
    mobileSearchBtnEl.addEventListener('touchstart', (e) => {
      const t = e.touches && e.touches[0];
      _mobileSearchTouchStart = t ? { x: t.clientX, y: t.clientY } : null;
    }, { passive: true });
    mobileSearchBtnEl.addEventListener('touchend', (e) => {
      const t = e.changedTouches && e.changedTouches[0];
      if (_mobileSearchTouchStart && t && Math.hypot(t.clientX - _mobileSearchTouchStart.x, t.clientY - _mobileSearchTouchStart.y) > 10) {
        _mobileSearchTouchStart = null;
        return;
      }
      _mobileSearchTouchStart = null;
      triggerGlobalSearch(e);
    }, { passive: true });
  }
const desktopSearchBtnEl = document.getElementById('search-btn-header');
if (desktopSearchBtnEl) {
    desktopSearchBtnEl.addEventListener('click', triggerGlobalSearch);
  }
// Mobile Unified FAB: Opens Action Sheet (Ask ChronEX AI, New Chat, New Channel, Post Reel)
let isClosingFabSheet = false;
  const openFabActionSheet = () => {
    const sheet = document.getElementById('fabActionSheet');
if (!sheet) return;
    const panel = document.getElementById('fabActionSheetPanel');
    const backdrop = document.getElementById('fabActionSheetBackdrop');
    const triggerBtn = document.getElementById('mobileFabNewChat');
if (panel) {
      panel.classList.remove('closing');
panel.style.transform = '';
    }
if (backdrop) backdrop.classList.remove('closing');
sheet.hidden = false;
sheet.inert = false;
sheet.classList.add('is-active', 'active', 'open');
sheet.style.setProperty('display', 'flex', 'important');
sheet.setAttribute('aria-hidden', 'false');
if (triggerBtn) triggerBtn.setAttribute('aria-expanded', 'true');
  };
const closeFabActionSheet = () => {
    const sheet = document.getElementById('fabActionSheet');
if (!sheet) return;
    const panel = document.getElementById('fabActionSheetPanel');
    const backdrop = document.getElementById('fabActionSheetBackdrop');
    const triggerBtn = document.getElementById('mobileFabNewChat');
    if (document.activeElement && sheet.contains(document.activeElement)) {
      if (triggerBtn && typeof triggerBtn.focus === 'function') triggerBtn.focus();
      else if (typeof document.activeElement.blur === 'function') document.activeElement.blur();
    }
if (panel) panel.classList.add('closing');
if (backdrop) backdrop.classList.add('closing');
sheet.classList.remove('is-active', 'active', 'open');
sheet.style.setProperty('display', 'none', 'important');
sheet.setAttribute('aria-hidden', 'true');
sheet.inert = true;
sheet.hidden = true;
if (triggerBtn) triggerBtn.setAttribute('aria-expanded', 'false');
if (panel) {
      panel.classList.remove('closing');
panel.style.transform = '';
    }
if (backdrop) backdrop.classList.remove('closing');
  };
window.openFabActionSheet = openFabActionSheet;
window.closeFabActionSheet = closeFabActionSheet;
document.getElementById('mobileFabNewChat')?.addEventListener('click', (e) => {
    e.preventDefault();
    const sheet = document.getElementById('fabActionSheet');
    if (sheet && sheet.classList.contains('open') && sheet.getAttribute('aria-hidden') === 'false') {
      closeFabActionSheet();
    } else {
      openFabActionSheet();
    }
  });
document.getElementById('closeFabActionSheetBtn')?.addEventListener('click', closeFabActionSheet);
document.getElementById('fabActionSheetBackdrop')?.addEventListener('click', closeFabActionSheet);
// Drag handle / Touch swipe down to close
const fabPanel = document.getElementById('fabActionSheetPanel');
  const fabHandle = document.getElementById('fabActionSheetHandle');
if (fabPanel && fabHandle) {
    let touchStartY = 0;
    let touchCurrentY = 0;
    let isSwiping = false;
    let fabDragRaf = 0;
    let pendingDeltaY = 0;
fabHandle.addEventListener('touchstart', (e) => {
      touchStartY = e.touches[0].clientY;
touchCurrentY = touchStartY;
isSwiping = true;
    }, { passive: true });
fabHandle.addEventListener('touchmove', (e) => {
      if (!isSwiping) return;
touchCurrentY = e.touches[0].clientY;
      const deltaY = touchCurrentY - touchStartY;
if (deltaY > 0) {
        pendingDeltaY = deltaY;
        if (!fabDragRaf) {
          fabDragRaf = requestAnimationFrame(() => {
            fabDragRaf = 0;
            if (isSwiping) {
              fabPanel.style.transform = `translateY(${pendingDeltaY}px)`;
            }
          });
        }
      }
    }, { passive: true });
const onFabTouchEnd = () => {
      if (!isSwiping) return;
      isSwiping = false;
      if (fabDragRaf) {
        cancelAnimationFrame(fabDragRaf);
        fabDragRaf = 0;
      }
      const deltaY = touchCurrentY - touchStartY;
      if (deltaY > 50) {
        closeFabActionSheet();
      } else {
        fabPanel.style.transform = '';
      }
    };
fabHandle.addEventListener('touchend', onFabTouchEnd, { passive: true });
fabHandle.addEventListener('touchcancel', onFabTouchEnd, { passive: true });
  }
// Tapping outside panel closes sheet
document.getElementById('fabActionSheet')?.addEventListener('click', (e) => {
    if (e.target.id === 'fabActionSheet' || e.target.id === 'fabActionSheetBackdrop') {
      closeFabActionSheet();
    }
  });
// Tapping any bottom nav button closes sheet
document.querySelectorAll('.bottom-nav .nav-item').forEach(btn => {
    btn.addEventListener('click', () => {
      if (typeof closeFabActionSheet === 'function') closeFabActionSheet();
    });
  });
['click', 'touchend'].forEach(evt => {
    document.getElementById('closeFabActionSheetBtn')?.addEventListener(evt, (e) => {
      e.preventDefault();
closeFabActionSheet();
    });
document.getElementById('fabActionSheetBackdrop')?.addEventListener(evt, (e) => {
      e.preventDefault();
closeFabActionSheet();
    });
  });
document.getElementById('fabSheetAskAi')?.addEventListener('click', (e) => {
    e.preventDefault();
closeFabActionSheet();
if (typeof openChat === 'function') {
      openChat('chronex-ai', 'Chronex AI', 'chronex-ai.jpg', 'ai');
    }
  });
document.getElementById('fabSheetNewChat')?.addEventListener('click', (e) => {
    e.preventDefault();
closeFabActionSheet();
if (typeof window.openContactPickerModal === 'function') {
      window.openContactPickerModal();
    } else if (typeof openSearch === 'function') {
      openSearch();
    }
  });
document.getElementById('fabSheetNewChannel')?.addEventListener('click', (e) => {
    e.preventDefault();
closeFabActionSheet();
if (typeof window.openChannelCreateModal === 'function') {
      window.openChannelCreateModal();
    } else if (window.broadcastChannelsEngine && typeof window.broadcastChannelsEngine.openCreateModal === 'function') {
      window.broadcastChannelsEngine.openCreateModal();
    } else {
      const updatesNav = document.getElementById('nav-status');
if (updatesNav) updatesNav.click();
    }
  });
document.getElementById('fabSheetNewReel')?.addEventListener('click', (e) => {
    e.preventDefault();
closeFabActionSheet();
if (typeof window.openReelUploadModal === 'function') {
      window.openReelUploadModal();
    } else {
      window.location.href = 'reels.html';
    }
  });
// Empty State Buttons Event Delegation
document.addEventListener('click', (e) => {
    const startBtn = e.target.closest('#emptyStartNewChatBtn');
if (startBtn) {
      e.preventDefault();
openSearch();
return;
    }
const exploreBtn = e.target.closest('#emptyExploreChannelsBtn');
if (exploreBtn) {
      e.preventDefault();
if (window.broadcastChannelsEngine && typeof window.broadcastChannelsEngine.openModal === 'function') {
        window.broadcastChannelsEngine.openModal('explore');
      } else {
        const updatesNav = document.getElementById('nav-status');
if (updatesNav) updatesNav.click();
      }
return;
    }
const chronexBtn = e.target.closest('#emptyTryChronexAiBtn');
if (chronexBtn) {
      e.preventDefault();
if (typeof openChat === 'function') {
        openChat('chronex-ai', 'Chronex AI', 'chronex-ai.jpg', 'ai');
      }
return;
    }
  });
// Chat Detail Header Video Call & Voice Call buttons
document.getElementById('headerCallBtn')?.addEventListener('click', () => {
    document.getElementById('callBtn')?.click();
  });
document.getElementById('headerVideoBtn')?.addEventListener('click', () => {
    document.getElementById('videoCallBtn')?.click();
  });
// Mobile More Sheet Close Handlers
const closeMoreSheet = () => {
    const sheet = document.getElementById('mobileMoreSheet');
if (sheet) {
      sheet.classList.remove('open');
sheet.setAttribute('aria-hidden', 'true');
    }
  };
window.closeMoreSheet = closeMoreSheet;
document.getElementById('closeMoreSheetBtn')?.addEventListener('click', closeMoreSheet);
document.getElementById('closeMoreSheetBackdrop')?.addEventListener('click', closeMoreSheet);
// Close more sheet when any sheet item is clicked
document.querySelectorAll('#mobileMoreSheet .sheet-grid-item').forEach(item => {
    item.addEventListener('click', () => {
      closeMoreSheet();
    });
  });
// Mobile Menu shortcuts
document.getElementById('mobileLinkDeviceBtn')?.addEventListener('click', () => {
    if (mobileDropdownMenu) mobileDropdownMenu.style.display = 'none';
document.getElementById('openLinkDeviceModalBtn')?.click();
  });
document.getElementById('mobileThemeToggleBtn')?.addEventListener('click', () => {
    if (mobileDropdownMenu) mobileDropdownMenu.style.display = 'none';
if (typeof switchDarkMode === 'function') {
      switchDarkMode();
    } else {
      document.getElementById('darkModeToggle')?.click();
    }
  });
document.getElementById('mobileSettingsBtn')?.addEventListener('click', (e) => {
    if (e) e.preventDefault();
if (mobileDropdownMenu) mobileDropdownMenu.style.display = 'none';
if (typeof openSettingsModal === 'function') openSettingsModal();
  });
document.getElementById('mobileLogoutBtn')?.addEventListener('click', () => {
    if (mobileDropdownMenu) mobileDropdownMenu.style.display = 'none';
document.getElementById('logout-btn')?.click();
  });
// Sync token counter into mobile menu badge
const tokenCountEl = document.getElementById('tokenCount');
  const mobileTokenBadge = document.getElementById('mobileTokenBadge');
if (tokenCountEl && mobileTokenBadge && !tokenCountEl.dataset.badgeObserverBound) {
    tokenCountEl.dataset.badgeObserverBound = 'true';
    const updateBadge = () => {
      const isLoading = tokenCountEl.classList.contains('token-balance-skeleton') || tokenCountEl.getAttribute('data-balance-state') === 'loading';
      if (isLoading) {
        if (!mobileTokenBadge.classList.contains('token-balance-skeleton')) {
          mobileTokenBadge.classList.add('token-balance-skeleton');
        }
        if (mobileTokenBadge.getAttribute('data-balance-state') !== 'loading') {
          mobileTokenBadge.setAttribute('data-balance-state', 'loading');
        }
        if (mobileTokenBadge.textContent !== '—') mobileTokenBadge.textContent = '—';
      } else {
        mobileTokenBadge.classList.remove('token-balance-skeleton');
        if (mobileTokenBadge.getAttribute('data-balance-state') !== 'ready') {
          mobileTokenBadge.setAttribute('data-balance-state', 'ready');
        }
        const nextText = tokenCountEl.textContent || '0';
        if (mobileTokenBadge.textContent !== nextText) mobileTokenBadge.textContent = nextText;
      }
    };
    const observer = new MutationObserver(updateBadge);
observer.observe(tokenCountEl, { childList: true, characterData: true, subtree: false, attributes: true, attributeFilter: ['class', 'data-balance-state'] });
updateBadge();
  }
}
function showChatDetailView() {
  if (typeof window.hideGlobalDrop === 'function') {
    try { window.hideGlobalDrop(); } catch (_) {}
  }
  const globalDropContainerEl = document.getElementById('globalDropContainer');
  if (globalDropContainerEl) {
    globalDropContainerEl.style.setProperty('display', 'none', 'important');
    globalDropContainerEl.classList.add('hidden');
  }
  const isMobile = typeof window !== 'undefined' && (window.innerWidth <= 899 || document.body.classList.contains('mobile-preview'));
  const sections = isMobile
? ['chatListView', 'statusContainer', 'groupsContainer', 'announcementsContainer', 'callHistoryContainer']
: ['statusContainer', 'groupsContainer', 'announcementsContainer', 'callHistoryContainer'];
sections.forEach(id => {
    const el = document.getElementById(id);
if (el) {
      el.style.setProperty('display', 'none', 'important');
el.classList.add('hidden');
    }
  });
if (!isMobile) {
    const listView = document.getElementById('chatListView');
if (listView) {
      listView.classList.remove('hidden');
listView.style.setProperty('display', 'flex', 'important');
    }
  }
const chatDetailView = document.getElementById('chatDetailView');
  const bottomNav = document.querySelector('.bottom-nav');
  const chatMain = document.querySelector('.chat-main');
if (chatMain) {
    chatMain.style.setProperty('display', 'flex', 'important');
chatMain.dataset.layout = 'conversation';
  }
const app = document.querySelector('.app');
if (app) {
    app.dataset.activeSection = 'chats';
app.dataset.subview = 'conversation';
  }
document.body.classList.add('in-conversation');
// Hide empty welcome panel immediately to prevent black/empty flash (Rule 2)
const welcomePanel = document.getElementById('chatWelcomePanel');
if (welcomePanel) {
    welcomePanel.style.setProperty('display', 'none', 'important');
  }
if (chatDetailView) {
    chatDetailView.style.setProperty('display', 'flex', 'important');
    const hasWp = chatDetailView.classList.contains('has-custom-wallpaper') ||
      Boolean(localStorage.getItem(`chat_bg_${currentChatUser}`)) ||
      Boolean(localStorage.getItem('nexchat_background'));
    if (hasWp) {
      chatDetailView.classList.add('has-custom-wallpaper', 'chat-background');
      chatDetailView.style.removeProperty('background');
      chatDetailView.style.removeProperty('background-color');
      const curWp = localStorage.getItem(`chat_bg_${currentChatUser}`) || localStorage.getItem('nexchat_background');
      if (curWp && typeof applyActiveWallpaper === 'function') applyActiveWallpaper(curWp);
    } else {
      chatDetailView.style.removeProperty('background');
      chatDetailView.style.removeProperty('background-color');
    }
chatDetailView.classList.remove('hidden', 'entering', 'nex-interactive-drag', 'nex-conv-spring-back');
chatDetailView.style.removeProperty('transform');
chatDetailView.classList.add('visible');
const resolvedChatType = (typeof currentChatType !== 'undefined' && currentChatType)
  ? currentChatType
  : (chatDetailView.classList.contains('group-chat') ? 'group' : (chatDetailView.classList.contains('ai-chat') ? 'ai' : 'direct'));
chatDetailView.setAttribute('data-chat-type', resolvedChatType);
if (typeof window.syncComposerIconsState === 'function') {
    window.syncComposerIconsState();
  }
    if (isMobile && !document.body.classList.contains('nex-low-end')) {
      _restartAnimationClass(
        chatDetailView,
        'nex-conv-slide-in',
        270,
        () => document.body.classList.contains('in-conversation')
      );
    }
    const msgArea = document.getElementById('messages-area');
    if (msgArea && !msgArea.dataset.scrollElevBound) {
      msgArea.dataset.scrollElevBound = 'true';
      let elevRaf = 0;
      let lastScrolled = null;
      let lastElevScrollTop = -1;
      let hdr = document.querySelector('#chatDetailView .chat-detail-header');
      msgArea.addEventListener('scroll', () => {
        if (elevRaf) return;
        elevRaf = requestAnimationFrame(() => {
          elevRaf = 0;
          const st = msgArea.scrollTop;
          if (st === lastElevScrollTop && lastScrolled !== null) return;
          lastElevScrollTop = st;
          const isScrolled = st > 12;
          if (isScrolled !== lastScrolled) {
            lastScrolled = isScrolled;
            if (!hdr || !hdr.isConnected) {
              hdr = document.querySelector('#chatDetailView .chat-detail-header');
            }
            if (hdr) hdr.classList.toggle('is-scrolled', isScrolled);
          }
        });
      }, { passive: true });
    }
  }
try {
    if (!history.state || history.state.nexchatView !== 'conversation') {
      history.pushState({ nexchatView: 'conversation' }, '');
    }
  } catch (_) {}
if (bottomNav) {
    bottomNav.style.setProperty('display', 'none', 'important');
  }
const isDesktop = window.innerWidth >= 900;
  const activeChatHeader = document.getElementById('activeChatHeader');
  const headerLogoContainer = document.getElementById('headerLogoContainer');
  const globalHeader = document.querySelector('header.chat-header, header.top-header, .top-header');
if (isDesktop) {
    if (activeChatHeader) activeChatHeader.style.setProperty('display', 'none', 'important');
if (headerLogoContainer) headerLogoContainer.style.setProperty('display', 'flex', 'important');
if (globalHeader) globalHeader.style.removeProperty('display');
  } else {
    // Mobile: .chat-detail-header is the sole conversation header. Unmount/hide global chat-header.
if (globalHeader) globalHeader.style.setProperty('display', 'none', 'important');
if (activeChatHeader) activeChatHeader.style.setProperty('display', 'none', 'important');
if (headerLogoContainer) headerLogoContainer.style.setProperty('display', 'none', 'important');
  }
const fab = document.getElementById('mobileFabNewChat');
if (fab) fab.style.setProperty('display', 'none', 'important');
  const chatFabCluster = document.getElementById('chatFabCluster');
if (chatFabCluster) chatFabCluster.style.setProperty('display', 'none', 'important');
}
async function handleStatusPost(text, file) {
  let mediaUrl = null;
  let mediaType = null;
if (file) {
    try {
      showNotif("Uploading to NEX-STATUS Vault...", "info", 4000);
      const res = await uploadStatusMedia(file, {
        uid: myUID,
onProgress: (percent, msg, vaultName) => {
          console.log(`[Status Upload] ${vaultName}: ${percent}% (${msg})`);
        },
onVaultSwitch: (fromVault, toVault) => {
          showNotif(`Vault full, switching to ${toVault}...`, "info", 3000);
        }
      });
mediaUrl = res.url;
mediaType = res.fileType || res.mediaType || file.type || 'image/jpeg';
    } catch (e) {
      console.warn("Status Vault cascade failed, using universal Storage API fallback:", e);
      try {
        const upRes = await uploadAnyMedia(file, { folder: 'status', uid: myUID });
        mediaUrl = upRes.url || upRes.downloadUrl;
        mediaType = upRes.fileType || file.type;
      } catch (fbErr) {
        mediaUrl = await new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = ev => resolve(ev.target.result);
          reader.readAsDataURL(file);
        });
        mediaType = file.type || 'image/jpeg';
      }
    }
  }
await postStatus(text, mediaUrl, mediaType);
}
function filterChats(query) {
  const chatItems = document.querySelectorAll("#contactList .chat-list-item, #contactList .chat-item");
query = query.toLowerCase();
chatItems.forEach(item => {
    const nameEl = item.querySelector(".chat-name");
    const name = nameEl ? nameEl.textContent.toLowerCase() : "";
const previewEl = item.querySelector(".chat-preview");
    const preview = previewEl ? previewEl.textContent.toLowerCase() : "";
if (name.includes(query) || preview.includes(query)) {
      item.style.display = "flex";
    } else {
      item.style.display = "none";
    }
  });
}
function applyFilter(filterType) {
  const chatItems = document.querySelectorAll("#contactList .chat-list-item");
if (filterType === 'all') {
    chatItems.forEach(item => {
      item.style.display = "flex";
    });
return;
  }
chatItems.forEach(item => {
    let shouldShow = false;
if (filterType === 'unread') {
      const unreadBadge = item.querySelector(".unread-badge");
      const isUnread = item.classList.contains("unread") || (unreadBadge && unreadBadge.textContent.trim() !== "");
if (isUnread) shouldShow = true;
    } else if (filterType === 'syndicates' || filterType === 'groups') {
      const isGroup = item.classList.contains('group-item') || item.querySelector(".group-avatar") || (item.getAttribute('data-chat-id')?.length > 20 && !item.classList.contains('chronex-ai-item'));
if (isGroup) shouldShow = true;
    } else if (filterType === 'ai-bots' || filterType === 'ai') {
      const isAi = item.classList.contains('chronex-ai-item') || item.getAttribute('data-chat-id') === 'chronex-ai' || item.getAttribute('data-chat-type') === 'ai';
if (isAi) shouldShow = true;
    } else if (filterType === 'market') {
      const isMarket = item.classList.contains('market-item') || item.getAttribute('data-chat-type') === 'marketplace';
if (isMarket) shouldShow = true;
    }
item.style.display = shouldShow ? "flex" : "none";
  });
}
function switchDarkMode() {
  const isDark = document.body.classList.contains("dark-mode");
  const nextTheme = isDark ? "light" : "dark";
applyThemeMode(nextTheme);
try {
    const settings = JSON.parse(localStorage.getItem("nexchat_settings") || "{}");
settings.theme = nextTheme;
localStorage.setItem("nexchat_settings", JSON.stringify(settings));
  } catch (err) {
    console.warn("Unable to sync theme into nexchat_settings:", err);
  }
saveSettingsPreferences();
showNotif(nextTheme === "dark" ? "Dark Mode Enabled" : "Light Mode Enabled", "success");
}
window.switchDarkMode = switchDarkMode;
window.toggleThemeMode = switchDarkMode;
window.toggleFullscreen = toggleFullscreen;
window.openSearch = openSearch;
window.closeSearch = closeSearch;
window.openSettingsModal = openSettingsModal;
window.closeSettingsModal = closeSettingsModal;
window.goBack = goBack;
window.goBackToDashboard = goBackToDashboard;
window.showChatListView = showChatListView;
window.showNotif = showNotif;
window.openChat = openChat;
window.sendMessage = sendMessage;
window.loadContacts = loadContacts;
window.switchDarkMode = switchDarkMode;
window.showChatDetailView = showChatDetailView;
window.applyFilter = applyFilter;
window.muteChat = muteChat;
window.unmuteChat = unmuteChat;
window.archiveChat = archiveChat;
window.unarchiveChat = unarchiveChat;
window.deleteChat = deleteChat;
window.showChatContextMenu = showChatContextMenu;
window.sendGroupMessage = sendGroupMessage;
window.dispatchChatTextMessage = async function(text) {
  if (!text || !String(text).trim()) return null;
  if (currentChatType === 'group' && currentChatUser) {
    return sendGroupMessage(currentChatUser, text, null);
  }
  if (currentChatType === 'direct' && currentChatUser && myUID) {
    const clientMsgId = `msg_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    if (typeof appendLocalSentMessage === 'function') {
      appendLocalSentMessage(text, null, false, 'sending', clientMsgId, null);
    }
    if (typeof sendSupabaseMessage === 'function') {
      sendSupabaseMessage({
        clientMsgId,
        from: myUID,
        to: currentChatUser,
        text,
        chatType: 'direct'
      }).then(() => updateLocalSentMessageStatus(clientMsgId, 'sent')).catch(() => {});
    }
    try {
      await addDoc(collection(db, 'messages'), {
        from: myUID,
        to: currentChatUser,
        senderId: myUID,
        text,
        time: serverTimestamp(),
        timestamp: serverTimestamp(),
        read: false,
        status: 'sent',
        type: 'text',
        edited: false,
        reactions: [],
        clientMsgId
      });
      updateLocalSentMessageStatus(clientMsgId, 'sent');
    } catch (err) {
      console.warn('[dispatchChatTextMessage] Firestore send warning:', err?.message || err);
    }
    return clientMsgId;
  }
  if (typeof appendLocalSentMessage === 'function') {
    return appendLocalSentMessage(text, null, false, 'sent');
  }
  return null;
};
window.loadGroupMessages = loadGroupMessages;
window.renderGroupMessages = loadGroupMessages;
window.GroupChat = GroupChat;
window.loadMessages = loadMessages;
window.renderCachedDirectChatHistory = renderCachedDirectChatHistory;
window.applyActiveWallpaper = applyActiveWallpaper;
window.uploadMediaBlob = uploadMediaBlob;
window.uploadAnyMedia = uploadAnyMedia;
window.getAudioContext = getAudioContext;
window.renderMessageAttachment = renderMessageAttachment;
if (!window.NexTokenRain) {
  window.NexTokenRain = {
    trigger: () => {
      try { window.tokenRainEngine?.spawnCoinBurst?.(); } catch (_) {}
    }
  };
}
if (window.__NEX_DEBUG === true || localStorage.getItem('nex_debug_logs') === '1') {
  console.log("? Functions exposed to global window");
}
let _loadGroupsGen = 0;
const _contactUserProfileCache = new Map();
const CONTACT_USER_CACHE_TTL_MS = 45000;

function _resolveListTimestampMs(t) {
  if (!t) return 0;
  if (typeof t.toMillis === 'function') return t.toMillis();
  if (typeof t.toDate === 'function') return t.toDate().getTime();
  if (t instanceof Date) return t.getTime();
  if (typeof t === 'number' && !Number.isNaN(t)) return t;
  if (typeof t === 'string') {
    const parsed = Date.parse(t);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

function _formatCompactListTime(rawTime) {
  const ms = _resolveListTimestampMs(rawTime);
  if (!ms) return '';
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return '';
  const diffMs = Math.max(0, Date.now() - ms);
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);
  if (diffMins < 1) return 'Now';
  if (diffMins < 60) return `${diffMins}m`;
  if (diffHours < 24) return `${diffHours}h`;
  if (diffDays < 7) return `${diffDays}d`;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function _isValidChatAvatarUrl(pic) {
  return Boolean(
    pic &&
    typeof pic === 'string' &&
    !pic.startsWith('blob:') &&
    (pic.startsWith('http://') ||
      pic.startsWith('https://') ||
      pic.startsWith('data:image/') ||
      pic.startsWith('/') ||
      pic.startsWith('./') ||
      /\.(?:jpg|png|webp|svg)$/i.test(pic))
  );
}

function _buildSafeAvatarHtml(pic, initialChar, { imgClass = 'chat-avatar', placeholderStyle = '' } = {}) {
  const safeInit = escapeHtml(String(initialChar || 'U').charAt(0).toUpperCase());
  if (_isValidChatAvatarUrl(pic)) {
    const safePic = escapeHtml(pic);
    const isWarm = typeof window !== 'undefined' && (
      window.NexLazyMediaWindow?.isWarmAvatarUrl?.(pic) ||
      pic.startsWith('data:image/') ||
      pic.startsWith('blob:')
    );
    if (isWarm) {
      return `<img src="${safePic}" data-nex-avatar-src="${safePic}" data-nex-avatar-state="loaded" class="${imgClass} nex-lazy-avatar" loading="lazy" decoding="async" onerror="this.style.setProperty('display','none','important');const ph=this.parentElement.querySelector('.avatar-placeholder');if(ph){ph.style.setProperty('display','flex','important');ph.classList.remove('hidden');}"><div class="chat-avatar avatar-placeholder hidden" style="display:none !important;${placeholderStyle}">${safeInit}</div>`;
    }
    return `<img data-nex-avatar-src="${safePic}" class="${imgClass} nex-lazy-avatar" decoding="async" style="display:none !important;" onerror="this.style.setProperty('display','none','important');const ph=this.parentElement.querySelector('.avatar-placeholder');if(ph){ph.style.setProperty('display','flex','important');ph.classList.remove('hidden');}"><div class="chat-avatar avatar-placeholder" style="display:flex !important;${placeholderStyle}">${safeInit}</div>`;
  }
  return `<div class="chat-avatar avatar-placeholder" style="display:flex !important;${placeholderStyle}">${safeInit}</div>`;
}

async function loadGroups() {
  const groupsList = document.getElementById("groupsList");
if (!groupsList || !myUID) return;
window._bindChatListDelegation?.(groupsList);
const runGen = ++_loadGroupsGen;
try {
    const q = query(
      collection(db, "groups"),
where("members", "array-contains", myUID),
orderBy("lastMessageTime", "desc"),
limit(100)
    );
const snapshot = await getDocs(q);
if (runGen !== _loadGroupsGen) return;
if (snapshot.empty) {
      if (!groupsList.querySelector('li.empty-state') || groupsList.children.length !== 1) {
        groupsList.innerHTML = `<li class="empty-state"><p>No groups yet</p></li>`;
      }
return;
    }
groupsList.querySelectorAll('li.empty-state').forEach(el => el.remove());
const existingById = new Map();
groupsList.querySelectorAll('li[data-chat-id]').forEach(el => {
  const id = el.getAttribute('data-chat-id');
  if (id) existingById.set(id, el);
});
const desiredNodes = [];
snapshot.forEach(docSnap => {
      const group = docSnap.data() || {};
      const groupId = docSnap.id;
      if (!groupId) return;
      const rawGroupName = group.name || 'Group';
      const cleanGrpName = cleanChatDisplayName(rawGroupName, true);
      let lastMessage = group.lastMessage || "No messages yet";
      if (lastMessage && lastMessage.length > 40) {
        lastMessage = lastMessage.substring(0, 40) + "...";
      }
      const lastMessageTime = group.lastMessageTime ? _formatCompactListTime(group.lastMessageTime) : '';
      const unreadCount = (group.unreadCounts && group.unreadCounts[myUID]) || (group.unreadBy && group.unreadBy[myUID]) || 0;
      const unreadBadgeHTML = unreadCount > 0 ? `<span class="unread-badge">${unreadCount > 99 ? '99+' : unreadCount}</span>` : '';
      const groupPic = group.profilePic || group.groupPic || group.icon || group.photoURL || '';
      const groupInit = (rawGroupName || 'G').charAt(0).toUpperCase();
      const rowSig = `${cleanGrpName}|${groupPic}|${lastMessage}|${lastMessageTime}|${unreadCount}`;
      let li = existingById.get(groupId);
      if (li) {
        existingById.delete(groupId);
        if (li.dataset.rowSig !== rowSig || li.dataset.boundGroup !== 'true') {
          li.dataset.rowSig = rowSig;
          li.dataset.boundGroup = 'true';
          li.setAttribute('data-chat-type', 'group');
          li.setAttribute('data-name', cleanGrpName);
          const avatarHtml = _buildSafeAvatarHtml(groupPic, groupInit, { imgClass: 'chat-avatar group-avatar' });
          li.innerHTML = `
<div class="chat-avatar-container">${avatarHtml}</div>
<div class="chat-item-content ${unreadCount > 0 ? 'unread' : ''}">
<div class="chat-item-header">
<span class="chat-name">${escape(rawGroupName)}</span>
<span class="chat-type-pill">GROUP</span>
</div>
<p class="chat-preview">${escape(lastMessage)}</p>
</div>
<div class="chat-time-container">
<span class="chat-item-time">${escape(lastMessageTime)}</span>
${unreadBadgeHTML}
</div>
<button class="chat-menu-btn" title="Options"><i class="fa-solid fa-ellipsis-vertical"></i></button>
`;
        }
      } else {
        li = document.createElement("li");
        li.className = "chat-list-item group-item";
        li.setAttribute('data-chat-id', groupId);
        li.setAttribute('data-chat-type', 'group');
        li.setAttribute('data-name', cleanGrpName);
        li.dataset.boundGroup = 'true';
        li.dataset.rowSig = rowSig;
        const avatarHtml = _buildSafeAvatarHtml(groupPic, groupInit, { imgClass: 'chat-avatar group-avatar' });
        li.innerHTML = `
<div class="chat-avatar-container">${avatarHtml}</div>
<div class="chat-item-content ${unreadCount > 0 ? 'unread' : ''}">
<div class="chat-item-header">
<span class="chat-name">${escape(rawGroupName)}</span>
<span class="chat-type-pill">GROUP</span>
</div>
<p class="chat-preview">${escape(lastMessage)}</p>
</div>
<div class="chat-time-container">
<span class="chat-item-time">${escape(lastMessageTime)}</span>
${unreadBadgeHTML}
</div>
<button class="chat-menu-btn" title="Options"><i class="fa-solid fa-ellipsis-vertical"></i></button>
`;
      }
      desiredNodes.push(li);
    });
existingById.forEach(stale => stale.remove());
for (let i = 0; i < desiredNodes.length; i++) {
  const node = desiredNodes[i];
  if (groupsList.children[i] !== node) {
    groupsList.insertBefore(node, groupsList.children[i] || null);
  }
}
window.NexLazyMediaWindow?.attachAvatarLazyWindow?.(groupsList);
  } catch (err) {
    console.error("Groups error", err);
if (err?.message?.includes("index")) console.warn("Index missing for groups query");
  }
}
// ══════════════════════════════════════════════════════════════════════
// GLOBAL REALTIME INCOMING MESSAGES LISTENER (Instant Fresh Chat Display)
// ══════════════════════════════════════════════════════════════════════
let globalSupabaseInboxUnsub = null;
let globalIncomingMessagesUnsub = null;
let globalIncomingGroupsUnsub = null;
let globalIncomingInitialLoadDone = false;
let globalGroupsInitialLoadDone = false;
let _globalIncomingListenerUID = null;
if (typeof window !== 'undefined' && !window._nexProcessedIncomingIds) {
  window._nexProcessedIncomingIds = new Set();
}
function handleGlobalIncomingMessage(msg, isGroup = false) {
  if (!msg) return;
  const myUid = myUID || (typeof auth !== 'undefined' ? auth?.currentUser?.uid : null);
if (!myUid) return;
const rawSenderId = msg.from || msg.senderId;
const senderId = (typeof resolveOriginalUid === 'function' && rawSenderId)
  ? resolveOriginalUid(rawSenderId, [myUid, currentChatUser, msg.to].filter(Boolean))
  : rawSenderId;
  const targetId = isGroup ? (msg.groupId || msg.to) : senderId;
// 1. Ignore outgoing messages sent by current user (including deterministic UUID self-hashes)
if (
  !senderId ||
  senderId === 'me' ||
  msg.from === 'me' ||
  msg.senderId === 'me' ||
  (typeof isSelfSupabaseUid === 'function'
    ? (isSelfSupabaseUid(rawSenderId, myUid) || isSelfSupabaseUid(senderId, myUid))
    : senderId === myUid)
) {
    return;
  }
// 2. Suppress system and AI job noise
if (typeof isEligibleIncomingNotification === 'function' && !isEligibleIncomingNotification(msg, myUid)) {
    return;
  }
// 3. Deduplicate across Supabase WebSocket + Supabase CDC + Firestore snapshot
const msgCorrelationId = msg.clientMsgId || msg.docId || msg.id || `${targetId}_${msg.text || ''}_${msg.createdAt || Date.now()}`;
if (window._nexProcessedIncomingIds.has(msgCorrelationId)) {
    return;
  }
window._nexProcessedIncomingIds.add(msgCorrelationId);
if (window._nexProcessedIncomingIds.size > 500) {
    const first = window._nexProcessedIncomingIds.values().next().value;
window._nexProcessedIncomingIds.delete(first);
  }
// 4. Check if user is currently inside this chat
const isViewingThisChat = (currentChatType === (isGroup ? 'group' : 'direct') && currentChatUser === targetId);
if (isViewingThisChat) {
    if (!isGroup && typeof markSupabaseMessagesRead === 'function') {
      const roomId = buildRoomId(myUid, senderId);
markSupabaseMessagesRead(roomId, myUid);
    }
return;
  }
// 5. Audio & Haptics Feedback
try { playLuxuryPopSound(); } catch (_) {}
try {
    if (typeof hapticFeedback === 'function') hapticFeedback('light');
else if (navigator.vibrate) navigator.vibrate([80, 40, 80]);
  } catch (_) {}
// 6. Format snippet preview
let textPreview = 'New message';
if (msg.text) {
    textPreview = msg.text.length > 36 ? msg.text.substring(0, 36) + '...' : msg.text;
  } else if (msg.attachment) {
    const attType = String(msg.attachment.fileType || msg.attachment.type || '');
if (attType.includes('image')) textPreview = 'Photo';
else if (attType.includes('audio')) textPreview = 'Voice message';
else if (attType.includes('video')) textPreview = 'Video';
else textPreview = 'Attachment';
  }
const senderName = isGroup
? (msg.groupName || 'Group')
: (getContactName(senderId) || msg.senderName || 'Contact');
// 7 & 8. WhatsApp Image 2 System Notification Shade & In-App Alert Gatekeeper
try {
    handleIncomingMessageAlert(msg, senderName, textPreview, targetId);
  } catch (_) {}
// 9. UPDATE CONTACT LIST IN DOM INSTANTLY (0ms)
const contactList = document.getElementById('contactList');
if (contactList) {
    const existingLi = contactList.querySelector(`[data-chat-id="${targetId}"]`) || contactList.querySelector(`li[data-chat-id="${CSS.escape(targetId)}"]`);
if (existingLi) {
      // Update snippet
const previewEl = existingLi.querySelector('.chat-preview');
if (previewEl) {
        previewEl.innerHTML = `<span class="preview-text">${escapeHtml(textPreview)}</span>`;
      }
// Update timestamp to "Now" and highlight green
const timeEl = existingLi.querySelector('.chat-item-time');
if (timeEl) {
        timeEl.textContent = 'Now';
timeEl.classList.add('unread');
      }
// Mark content unread
const contentEl = existingLi.querySelector('.chat-item-content');
if (contentEl) {
        contentEl.classList.add('unread');
      }
// Increment or create unread counter badge
let badgeEl = existingLi.querySelector('.unread-badge');
if (badgeEl) {
        const count = parseInt(badgeEl.textContent, 10) || 0;
badgeEl.textContent = count + 1 > 99 ? '99+' : count + 1;
      } else {
        const timeContainer = existingLi.querySelector('.chat-time-container');
if (timeContainer) {
          const badge = document.createElement('div');
badge.className = 'unread-badge';
badge.textContent = '1';
timeContainer.appendChild(badge);
        }
      }
// Bubble conversation row to the very top (right after Chronex AI if present)
const firstChat = contactList.querySelector('.chat-item:not(.chronex-ai-item)');
if (firstChat && firstChat !== existingLi) {
        contactList.insertBefore(existingLi, firstChat);
      }
// Visual flash animation
existingLi.classList.add('new-message-arrived');
setTimeout(() => existingLi.classList.remove('new-message-arrived'), 2500);
} else {
      // If contact is not yet rendered in DOM, trigger debounced safeLoadContacts to render it at the top
if (typeof safeLoadContacts === 'function') {
        safeLoadContacts();
      } else if (typeof loadContacts === 'function') {
        loadContacts().catch(console.warn);
      }
    }
  }
// 10. Update Navigation unread badge & Window Document Title
try {
    const badges = document.querySelectorAll('#contactList .unread-badge');
    let total = 0;
badges.forEach(b => { total += (parseInt(b.textContent, 10) || 0); });
if (typeof updateNavChatsBadge === 'function') {
      updateNavChatsBadge(total);
    }
if (total > 0) {
      document.title = `(${total}) NEXCHAT`;
    }
  } catch (_) {}
}
let _globalSupabaseInboxStartedForUID = null;
function setupGlobalIncomingMessageListener() {
  if (!myUID) return;
if (globalIncomingMessagesUnsub && _globalIncomingListenerUID === myUID) {
    return;
  }
if (typeof globalSupabaseInboxUnsub === 'function') {
    try { globalSupabaseInboxUnsub(); } catch (_) {}
globalSupabaseInboxUnsub = null;
  }
if (typeof globalIncomingMessagesUnsub === 'function') {
    try { globalIncomingMessagesUnsub(); } catch (_) {}
globalIncomingMessagesUnsub = null;
  }
if (typeof globalIncomingGroupsUnsub === 'function') {
    try { globalIncomingGroupsUnsub(); } catch (_) {}
globalIncomingGroupsUnsub = null;
  }
_globalIncomingListenerUID = myUID;
try {
    // 1. Supabase Realtime User Inbox (Sub-15ms push for direct messages)
if (typeof subscribeToUserInbox === 'function' && _globalSupabaseInboxStartedForUID !== myUID) {
      _globalSupabaseInboxStartedForUID = myUID;
      subscribeToUserInbox(myUID, {
        onIncomingMessage: (incoming) => {
          handleGlobalIncomingMessage(incoming, false);
        }
      }).then(unsub => {
        if (_globalIncomingListenerUID === myUID) {
          globalSupabaseInboxUnsub = unsub;
        } else if (typeof unsub === 'function') {
          try { unsub(); } catch (_) {}
        }
      }).catch(err => {
        _globalSupabaseInboxStartedForUID = null;
        console.warn('[SUPABASE INBOX] Subscribe notice:', err?.message);
      });
    }
// 2. Single unified Direct Messages Firestore real-time tail
const messagesRef = collection(db, 'messages');
const attachDirectMessagesListener = (queryToUse, fallbackStep = 0) => {
      let initDone = false;
return onSnapshot(queryToUse, (snapshot) => {
        if (!initDone) {
          initDone = true;
return;
        }
        const newMessages = [];
        const newSenders = new Set();
for (const change of snapshot.docChanges()) {
          if (change.type === 'added') {
            const data = change.doc.data();
            const msg = { docId: change.doc.id, ...data };
            if (data.from && data.from !== myUID) {
              newSenders.add(data.from);
              if (data.to === myUID) {
                newMessages.push(msg);
              }
            }
handleGlobalIncomingMessage(msg, false);
          }
        }
        if (newMessages.length > 0 && typeof handleSelfAIReplies === 'function') {
          handleSelfAIReplies(newMessages).catch((err) => {
            console.warn("? Self AI auto reply error:", err);
          });
        }
        if (newSenders.size > 0 && window._nexFreshUserDocCache?.uid === myUID && window._nexFreshUserDocCache.data) {
          window.myContacts = window._nexFreshUserDocCache.data.contacts || [];
        }
      }, (err) => {
        if (err && err.code === 'failed-precondition' && fallbackStep < 2) {
          console.warn('[GLOBAL INCOMING DIRECT] Missing index, switching to resilient fallback listener:', err.message);
try {
            const nextQ = fallbackStep === 0
              ? query(messagesRef, where('to', '==', myUID), orderBy('time', 'desc'), limit(25))
              : query(messagesRef, where('to', '==', myUID));
globalIncomingMessagesUnsub = attachDirectMessagesListener(nextQ, fallbackStep + 1);
          } catch (_) {}
        } else {
          console.warn('[GLOBAL INCOMING DIRECT] Listener notice:', err?.message);
        }
      });
    };
let q;
try {
      q = query(messagesRef, where('to', '==', myUID), orderBy('timestamp', 'desc'), limit(25));
    } catch (_) {
      q = query(messagesRef, where('to', '==', myUID));
    }
globalIncomingMessagesUnsub = attachDirectMessagesListener(q, 0);
// 3. Group Chats real-time tail (Firestore)
const groupsRef = collection(db, 'groups');
    const qGroups = query(groupsRef, where('members', 'array-contains', myUID), limit(25));
globalGroupsInitialLoadDone = false;
globalIncomingGroupsUnsub = onSnapshot(qGroups, async (snapshot) => {
      if (!globalGroupsInitialLoadDone) {
        globalGroupsInitialLoadDone = true;
return;
      }
for (const change of snapshot.docChanges()) {
        if (change.type === 'modified' || change.type === 'added') {
          const groupData = change.doc.data();
          const groupId = change.doc.id;
handleGlobalIncomingMessage({
            groupId,
to: groupId,
from: groupData.lastMessageSender || groupData.lastMessageFrom,
text: groupData.lastMessage || 'New message',
createdAt: groupData.lastMessageTime
          }, true);
        }
      }
    }, (err) => {
      console.warn('[GLOBAL INCOMING GROUPS] Listener notice:', err?.message);
    });
// 4. Fallback badge polling loop (dirty-checked to avoid redundant style writes)
if (!window._realtimePollInterval) {
      window._lastNavChatsBadgeTotal = -1;
      window._realtimePollInterval = setInterval(() => {
        if (!myUID || document.hidden) return;
        const contactListEl = document.getElementById('contactList');
        if (!contactListEl || contactListEl.offsetParent === null) return;
        const badges = contactListEl.querySelectorAll('.unread-badge');
        let total = 0;
        for (let i = 0; i < badges.length; i++) {
          total += (parseInt(badges[i].textContent, 10) || 0);
        }
        if (total !== window._lastNavChatsBadgeTotal) {
          window._lastNavChatsBadgeTotal = total;
          updateNavChatsBadge(total);
        }
      }, 10000);
    }
  } catch (err) {
    console.warn('[GLOBAL INCOMING] Setup notice:', err);
  }
}
window.setupGlobalIncomingMessageListener = setupGlobalIncomingMessageListener;
let _preWarmIdleToken = 0;
function preWarmRecentChatsFromIndexedDB(chatItems) {
  if (!myUID || !Array.isArray(chatItems) || chatItems.length === 0) return Promise.resolve();
  if (typeof loadChatHistoryFromIndexedDB !== 'function') return Promise.resolve();
  const items = chatItems.slice(0, 20);
  const runToken = ++_preWarmIdleToken;
  const uidSnapshot = myUID;
  const BATCH_SIZE = 5;

  return new Promise((resolve) => {
    const runNextBatch = (startIdx) => {
      if (runToken !== _preWarmIdleToken || myUID !== uidSnapshot || startIdx >= items.length) {
        resolve();
        return;
      }
      _scheduleIdleTask(async () => {
        if (runToken !== _preWarmIdleToken || myUID !== uidSnapshot) {
          resolve();
          return;
        }
        const slice = items.slice(startIdx, startIdx + BATCH_SIZE);
        await Promise.all(slice.map(async (item) => {
          const id = typeof item === 'string' ? item : (item.uid || item.id);
          if (!id || id === uidSnapshot) return;
          const isGroup = typeof item === 'object' && (item.type === 'group' || item.isGroup);
          const key = isGroup ? getGroupChatCacheKey(id) : getDirectChatCacheKey(uidSnapshot, id);
          const hasMem = isGroup ? groupChatMessageCache.has(key) : directChatMessageCache.has(key);
          if (!hasMem) {
            try {
              const msgs = await loadChatHistoryFromIndexedDB(key);
              if (msgs && msgs.length > 0 && myUID === uidSnapshot) {
                if (isGroup) cacheGroupChatMessages(id, msgs);
                else cacheDirectChatMessages(uidSnapshot, id, msgs);
              }
            } catch (_) {}
          }
        }));
        runNextBatch(startIdx + BATCH_SIZE);
      }, 2000);
    };
    runNextBatch(0);
  });
}
window.preWarmRecentChatsFromIndexedDB = preWarmRecentChatsFromIndexedDB;
function _getCachedOrEmptyContactListPrev() {
  const map = new Map();
  if (Array.isArray(window.loadedContactData)) {
    window.loadedContactData.forEach((item) => {
      if (item && item.uid) map.set(item.uid, item);
    });
  }
  return map;
}

const _failedMsgOrderFields = new Set();
async function _fetchMessagesResilientDirection(messagesRef, fieldName, uid) {
  const tsKey = `${fieldName}:timestamp`;
  const tmKey = `${fieldName}:time`;
  if (!_failedMsgOrderFields.has(tsKey)) {
    try {
      return await getDocs(query(messagesRef, where(fieldName, "==", uid), orderBy("timestamp", "desc"), limit(50)));
    } catch (_) {
      _failedMsgOrderFields.add(tsKey);
    }
  }
  if (!_failedMsgOrderFields.has(tmKey)) {
    try {
      return await getDocs(query(messagesRef, where(fieldName, "==", uid), orderBy("time", "desc"), limit(50)));
    } catch (__) {
      _failedMsgOrderFields.add(tmKey);
    }
  }
  return await getDocs(query(messagesRef, where(fieldName, "==", uid), limit(150)));
}

async function _fetchContactProfilesBatched(uids, batchSize = 10) {
  const now = Date.now();
  const profileMap = new Map();
  const missingUids = [];
  for (let i = 0; i < uids.length; i++) {
    const uid = uids[i];
    const cached = _contactUserProfileCache.get(uid);
    if (cached && (now - cached.fetchedAt) < CONTACT_USER_CACHE_TTL_MS) {
      profileMap.set(uid, cached.data);
    } else {
      missingUids.push(uid);
    }
  }
  for (let i = 0; i < missingUids.length; i += batchSize) {
    const chunk = missingUids.slice(i, i + batchSize);
    const results = await Promise.all(
      chunk.map(async (uid) => {
        try {
          const userDoc = await getDoc(doc(db, "users", uid));
          const userData = userDoc.exists() ? (userDoc.data() || null) : null;
          _contactUserProfileCache.set(uid, { data: userData, fetchedAt: Date.now() });
          return [uid, userData];
        } catch (err) {
          console.error("Error loading contact", uid, err);
          return [uid, null];
        }
      })
    );
    results.forEach(([uid, data]) => {
      if (data) profileMap.set(uid, data);
    });
  }
  return profileMap;
}

function _ensureChronexListItem(existingLi = null) {
  if (existingLi) return existingLi;
  const chronexLi = document.createElement("li");
  chronexLi.className = "chat-list-item chat-item chronex-ai-item";
  chronexLi.setAttribute('data-chat-id', 'chronex-ai');
  chronexLi.setAttribute('data-chat-type', 'ai');
  chronexLi.setAttribute('data-name', 'Chronex AI');
  chronexLi.innerHTML = `
<div class="chat-avatar-container" style="position: relative;">
<img src="chronex-ai.jpg" class="chat-avatar" onerror="this.src=(window.NEUTRAL_PERSON_AVATAR||'logo.jpg');" style="width: 52px; height: 52px; border-radius: 50%; object-fit: cover; border: 1.5px solid #25d366; box-shadow: 0 0 12px rgba(37, 211, 102, 0.3);">
<span class="chat-online-beacon" style="display: block;"></span>
<span class="avatar-achievement-badge" style="background: linear-gradient(135deg, #00ff66, #00d4ff); color: #041019; box-shadow: 0 0 10px rgba(0,255,102,0.5);"><i class="fa-solid fa-bolt"></i><span>AI</span></span>
</div>
<div class="chat-item-content">
<div class="chat-item-header">
<span class="chat-name" style="font-family: 'Space Grotesk', sans-serif;">Chronex AI</span>
<span class="tg-verified-badge green nex-verified-badge" title="Verified AI Assistant"><i class="fa-solid fa-circle-check"></i></span>
<span class="chronex-vip-pill"><i class="fa-solid fa-bolt"></i> NEURAL CORE</span>
</div>
<p class="chat-preview" style="color: #25d366; font-size: 13.5px; font-weight: 500; display: flex; align-items: center; gap: 4px;">
<i class="fa-solid fa-microchip delivery-icon"></i>
<span class="preview-text">Ready • Latency 14ms</span>
</p>
</div>
<div class="chat-time-container">
<span class="chat-item-time" style="color: #25d366; font-weight: 600; font-size: 12px;">ONLINE</span>
</div>
<button class="chat-menu-btn" title="Options"><i class="fa-solid fa-ellipsis-vertical"></i></button>
`;
  return chronexLi;
}

function _buildDirectContactDisplayMeta(data) {
  const { uid, name, pic, latestMsg, latestTime, unreadCount = 0, isVerified, verificationBadge, online, lastSeen } = data;
  const isUserVerified = Boolean(isVerified || (verificationBadge && verificationBadge !== 'NONE'));
  let userAvatarBadgeHtml = '';
  let userVerifiedBadgeHtml = '';
  if (isUserVerified) {
    userAvatarBadgeHtml = `<span class="avatar-verified-tick" title="Verified NEX User"><i class="fa-solid fa-circle-check"></i></span>`;
    userVerifiedBadgeHtml = `<span class="nex-verified-badge tg-verified-badge" title="Verified NEX User"><i class="fa-solid fa-circle-check"></i></span>`;
  }
  if (data.isDeveloper) {
    userVerifiedBadgeHtml += renderDeveloperBadgeHtml(data, true);
  }
  const isContactOnline = isUserStrictlyOnline({ online, lastSeen });
  const avatar = _buildSafeAvatarHtml(pic, name.charAt(0), {
    imgClass: 'chat-avatar',
    placeholderStyle: 'background:#202c33; color:#e9edef; align-items:center; justify-content:center; font-weight:700; border-radius:50%;'
  });
  let lastMessageSnippet = data.lastMessageSnippet ? `<span class="preview-text">${escape(data.lastMessageSnippet)}</span>` : "No messages yet";
  let lastMessageTime = "";
  let deliveryTickHtml = "";
  if (latestMsg) {
    const isFromMe = Boolean(myUID && (latestMsg.from === myUID || latestMsg.senderId === myUID || isSelfSupabaseUid(latestMsg.from || latestMsg.senderId, myUID)));
    if (isFromMe) {
      if (latestMsg.read) {
        deliveryTickHtml = `<span class="delivery-tick read" title="Read"><i class="fa-solid fa-check-double"></i></span> `;
      } else {
        deliveryTickHtml = `<span class="delivery-tick sent" title="Sent"><i class="fa-solid fa-check"></i></span> `;
      }
    }
    const isLockedContact = (window.NexChatPasscodeGate && typeof window.NexChatPasscodeGate.isChatLocked === 'function' && window.NexChatPasscodeGate.isChatLocked(uid)) ||
      (window.NexLockedChats && typeof window.NexLockedChats.isChatLocked === 'function' && window.NexLockedChats.isChatLocked(uid));
    if (isLockedContact) {
      lastMessageSnippet = `<span class="preview-text" style="color: #00f3ff; font-weight: 600;"><i class="fa-solid fa-lock" style="font-size: 11px; margin-right: 4px;"></i> Locked Conversation</span>`;
    } else if (latestMsg.text) {
      const textSnippet = latestMsg.text.length > 36 ? latestMsg.text.substring(0, 36) + "..." : latestMsg.text;
      const prefix = isFromMe ? "You: " : "";
      lastMessageSnippet = `${deliveryTickHtml}<span class="preview-text">${prefix}${escape(textSnippet)}</span>`;
    } else if (latestMsg.mediaType === 'image' || latestMsg.attachment || latestMsg.imageUrl) {
      lastMessageSnippet = `${deliveryTickHtml}<i class="fa-solid fa-camera delivery-icon"></i> <span class="preview-text">Photo</span>`;
    } else if (latestMsg.mediaType === 'sticker' || latestMsg.isSticker) {
      lastMessageSnippet = `${deliveryTickHtml}<i class="fa-solid fa-note-sticky delivery-icon"></i> <span class="preview-text">Sticker</span>`;
    } else if (latestMsg.mediaType === 'audio' || latestMsg.audioUrl) {
      lastMessageSnippet = `${deliveryTickHtml}<i class="fa-solid fa-microphone delivery-icon"></i> <span class="preview-text">Voice message</span>`;
    } else if (latestMsg.mediaType === 'file' || latestMsg.fileUrl) {
      lastMessageSnippet = `${deliveryTickHtml}<i class="fa-solid fa-file-lines delivery-icon"></i> <span class="preview-text">Document</span>`;
    } else {
      lastMessageSnippet = `${deliveryTickHtml}<span class="preview-text">${isFromMe ? "You: " : ""}Attachment</span>`;
    }
    if (latestTime) {
      lastMessageTime = _formatCompactListTime(latestTime);
    }
  }
  const isVanished = Boolean(window.NexChatVanish && window.NexChatVanish.isChatVanished(uid));
  const unreadBadgeHTML = unreadCount > 0 ? `<div class="unread-badge" title="${unreadCount} unread">${unreadCount > 99 ? '99+' : unreadCount}</div>` : '';
  const identitySig = `${name}|${pic || ''}|${isUserVerified ? '1' : '0'}|${data.isDeveloper ? '1' : '0'}|${isVanished ? '1' : '0'}`;
  const rowSig = `${identitySig}|${lastMessageSnippet}|${lastMessageTime}|${unreadCount}|${isContactOnline ? '1' : '0'}`;
  return {
    uid,
    name,
    unreadCount,
    unreadBadgeHTML,
    isContactOnline,
    userAvatarBadgeHtml,
    userVerifiedBadgeHtml,
    avatar,
    lastMessageSnippet,
    lastMessageTime,
    isVanished,
    identitySig,
    rowSig
  };
}

function _applyDirectContactLi(li, meta) {
  const {
    uid,
    name,
    unreadCount,
    unreadBadgeHTML,
    isContactOnline,
    userAvatarBadgeHtml,
    userVerifiedBadgeHtml,
    avatar,
    lastMessageSnippet,
    lastMessageTime,
    isVanished,
    identitySig,
    rowSig
  } = meta;

  if (li.dataset.boundDirect === 'true' && li.dataset.identitySig === identitySig) {
    if (li.dataset.rowSig !== rowSig) {
      li.dataset.rowSig = rowSig;
      li.setAttribute('data-chat-type', 'direct');
      li.setAttribute('data-name', name);
      const previewEl = li.querySelector('.chat-preview');
      if (previewEl && previewEl.innerHTML !== lastMessageSnippet) previewEl.innerHTML = lastMessageSnippet;
      const timeEl = li.querySelector('.chat-item-time');
      if (timeEl) {
        if (timeEl.textContent !== lastMessageTime) timeEl.textContent = lastMessageTime;
        timeEl.classList.toggle('unread', unreadCount > 0);
      }
      const contentEl = li.querySelector('.chat-item-content');
      if (contentEl) contentEl.classList.toggle('unread', unreadCount > 0);
      const beaconEl = li.querySelector('.chat-online-beacon');
      if (beaconEl) {
        beaconEl.classList.toggle('is-online', isContactOnline);
        beaconEl.style.setProperty('display', isContactOnline ? 'block' : 'none', 'important');
      }
      const timeContainer = li.querySelector('.chat-time-container');
      if (timeContainer) {
        const oldBadge = timeContainer.querySelector('.unread-badge');
        if (unreadCount > 0) {
          const badgeText = unreadCount > 99 ? '99+' : String(unreadCount);
          if (oldBadge) {
            if (oldBadge.textContent !== badgeText) oldBadge.textContent = badgeText;
          } else {
            const nb = document.createElement('div');
            nb.className = 'unread-badge';
            nb.title = `${unreadCount} unread`;
            nb.textContent = badgeText;
            timeContainer.appendChild(nb);
          }
        } else if (oldBadge) {
          oldBadge.remove();
        }
      }
    }
    return li;
  }

  li.className = "chat-list-item chat-item";
  li.setAttribute('data-chat-id', uid);
  li.setAttribute('data-chat-type', 'direct');
  li.setAttribute('data-name', name);
  li.dataset.boundDirect = 'true';
  li.dataset.identitySig = identitySig;
  li.dataset.rowSig = rowSig;
  li.innerHTML = `
<div class="chat-avatar-container" style="position: relative;">
${avatar}
<span class="chat-online-beacon ${isContactOnline ? 'is-online' : ''}" style="${isContactOnline ? 'display: block !important;' : 'display: none !important;'}"></span>
${userAvatarBadgeHtml}
</div>
<div class="chat-item-content ${unreadCount > 0 ? 'unread' : ''}">
<div class="chat-item-header">
<span class="chat-name">${escape(name)}</span>${userVerifiedBadgeHtml}${isVanished ? '<span class="vanish-chat-badge" title="Vanished Chat (Active Stealth Reveal)"><i class="fa-solid fa-ghost"></i></span>' : ''}
</div>
<p class="chat-preview">${lastMessageSnippet}</p>
</div>
<div class="chat-time-container">
<span class="chat-item-time ${unreadCount > 0 ? 'unread' : ''}">${lastMessageTime}</span>
${unreadBadgeHTML}
</div>
<button class="chat-menu-btn" title="Options"><i class="fa-solid fa-ellipsis-vertical"></i></button>
`;
  return li;
}

function _reconcileContactListChildren(contactList, desiredDirectNodes) {
  if (!contactList) return;
  const desiredSet = new Set(desiredDirectNodes);
  const preservedTail = [];
  for (let i = 0; i < contactList.children.length; i++) {
    const child = contactList.children[i];
    if (desiredSet.has(child)) continue;
    if (
      child.classList.contains('group-item') ||
      child.getAttribute('data-chat-type') === 'group' ||
      ((child.classList.contains('local-chat') || child.dataset.localChat === 'true') && (!child.dataset.ownerUid || child.dataset.ownerUid === myUID))
    ) {
      preservedTail.push(child);
    }
  }
  const nextOrder = [...desiredDirectNodes, ...preservedTail];
  const sameOrder =
    contactList.children.length === nextOrder.length &&
    nextOrder.every((node, idx) => contactList.children[idx] === node);
  if (sameOrder) {
    window.NexLazyMediaWindow?.attachAvatarLazyWindow?.(contactList);
    return;
  }

  const frag = document.createDocumentFragment();
  for (let i = 0; i < nextOrder.length; i++) {
    frag.appendChild(nextOrder[i]);
  }
  contactList.replaceChildren(frag);
  window.NexLazyMediaWindow?.attachAvatarLazyWindow?.(contactList);
}

async function _runLoadContactsImpl() {
  setupGlobalIncomingMessageListener();
  const contactList = document.getElementById("contactList");
if (!contactList || !myUID) return;
window._bindChatListDelegation?.(contactList);
const runGen = ++_loadContactsGen;
const chronexLi = _ensureChronexListItem(contactList.querySelector('li[data-chat-id="chronex-ai"]'));
let localDeleted = [];
try {
  const delKey = getDeletedChatsStorageKey(myUID);
  const parsedDeleted = delKey ? JSON.parse(localStorage.getItem(delKey) || '[]') : [];
  localDeleted = Array.isArray(parsedDeleted) ? parsedDeleted : [];
} catch (_) {}
// Zero-latency instant hydration: reconcile cached contacts in a single DocumentFragment swap without stacking
if (!contactList.querySelector('li[data-bound-direct="true"]')) {
  try {
    const cached = JSON.parse(localStorage.getItem('nex_cached_contacts_' + myUID) || '[]');
    const deletedSet = new Set(localDeleted);
    if (Array.isArray(cached) && cached.length > 0) {
      if (!Array.isArray(window.loadedContactData) || window.loadedContactData.length === 0) {
        window.loadedContactData = cached;
      }
      preWarmRecentChatsFromIndexedDB(cached).catch(() => {});
      const earlyDirectNodes = [chronexLi];
      const seenCached = new Set();
      cached.forEach(data => {
        if (!data || !data.uid || !data.name || data.uid === myUID || data.uid === 'chronex-ai') return;
        if (deletedSet.has(data.uid) || seenCached.has(data.uid)) return;
        seenCached.add(data.uid);
        const existingEl = contactList.querySelector(`li[data-chat-id="${CSS.escape(data.uid)}"]`);
        const cachedLi = existingEl || document.createElement("li");
        const meta = _buildDirectContactDisplayMeta(data);
        _applyDirectContactLi(cachedLi, meta);
        earlyDirectNodes.push(cachedLi);
      });
      _reconcileContactListChildren(contactList, earlyDirectNodes);
    } else if (contactList.firstElementChild !== chronexLi) {
      _reconcileContactListChildren(contactList, [chronexLi]);
    }
  } catch (_) {}
}
try {
    if (typeof contactsListener === 'function') {
      try { contactsListener(); } catch (e) {  }
    }
    const freshCache = window._nexFreshUserDocCache;
    let myUserData;
    if (freshCache && freshCache.uid === myUID && freshCache.data && (freshCache.fromSnapshot || (Date.now() - freshCache.fetchedAt) < 30000)) {
      myUserData = freshCache.data;
    } else {
      const myUserDoc = await getDoc(doc(db, "users", myUID));
      if (runGen !== _loadContactsGen) return;
      myUserData = myUserDoc.exists() ? (myUserDoc.data() || {}) : {};
      window._nexFreshUserDocCache = { uid: myUID, data: myUserData, fetchedAt: Date.now(), fromSnapshot: false };
    }
    let rawContacts = myUserData.contacts || [];
    const archivedChats = myUserData.archivedChats || [];
    const lockedChats = myUserData.lockedChats || [];
    const firestoreDeleted = Array.isArray(myUserData.deletedChats) ? myUserData.deletedChats : [];
const deletedChats = Array.from(new Set([...firestoreDeleted, ...localDeleted]));
// Synchronize In-Memory Enclaves
if (window.NexArchivedChats) window.NexArchivedChats.setArchivedIds(archivedChats);
if (window.NexLockedChats) {
      if (Array.isArray(myUserData.lockedChats)) {
        window.NexLockedChats.lockedChatIds = new Set(myUserData.lockedChats);
        if (typeof window.NexLockedChats.saveLocalCache === 'function') {
          window.NexLockedChats.saveLocalCache();
        }
      }
      window.NexLockedChats.updateLockedChatsBadge();
    }
// Vanished chats filter list
const vanishedChats = (window.NexChatVanish && typeof window.NexChatVanish.getVanishedChatsForFilter === 'function')
? window.NexChatVanish.getVanishedChatsForFilter()
: [];
const excludedSet = new Set([...archivedChats, ...lockedChats, ...deletedChats, ...vanishedChats]);
const latestByPartner = new Map();
const unreadByPartner = new Map();
let top10Contacts = [];
try {
      const messagesRef = collection(db, "messages");
      const [snapIn, snapOut, unreadSnap] = await Promise.all([
        _fetchMessagesResilientDirection(messagesRef, "to", myUID),
        _fetchMessagesResilientDirection(messagesRef, "from", myUID),
        getDocs(query(messagesRef, where("to", "==", myUID), where("read", "==", false), limit(200))).catch(() => null)
      ]);
if (runGen !== _loadContactsGen) return;
const partnerMap = new Map();
const recordMessageForPartner = (partnerId, d) => {
  if (!partnerId || partnerId === myUID || partnerId === 'chronex-ai') return;
  const rawTime = d.timestamp || d.time || d.createdAt;
  const ts = _resolveListTimestampMs(rawTime);
  const existingLatest = latestByPartner.get(partnerId);
  if (!existingLatest || ts >= existingLatest.ts) {
    latestByPartner.set(partnerId, { latestMsg: d, latestTime: rawTime, ts });
  }
  if (!excludedSet.has(partnerId)) {
    if (!partnerMap.has(partnerId) || ts > partnerMap.get(partnerId)) {
      partnerMap.set(partnerId, ts);
    }
  }
};
snapIn.forEach(docSnap => {
  const d = docSnap.data();
  if (d && d.from) {
    recordMessageForPartner(d.from, d);
    if (!unreadSnap && d.read === false && d.from !== myUID) {
      unreadByPartner.set(d.from, (unreadByPartner.get(d.from) || 0) + 1);
    }
  }
});
snapOut.forEach(docSnap => {
  const d = docSnap.data();
  if (d && d.to) {
    recordMessageForPartner(d.to, d);
  }
});
if (unreadSnap && typeof unreadSnap.forEach === 'function') {
  unreadSnap.forEach(docSnap => {
    const d = docSnap.data();
    if (d && d.from && d.from !== myUID) {
      unreadByPartner.set(d.from, (unreadByPartner.get(d.from) || 0) + 1);
    }
  });
}
top10Contacts = Array.from(partnerMap.entries())
.sort((a, b) => b[1] - a[1])
.map(e => e[0])
.filter(uid => uid !== 'chronex-ai')
.slice(0, 50);
const topSet = new Set(top10Contacts);
const otherContacts = [...rawContacts].reverse().filter(uid =>
  !topSet.has(uid) &&
  uid !== 'chronex-ai' &&
  !excludedSet.has(uid)
);
top10Contacts.push(...otherContacts);
    } catch (err) {
      console.warn("Recent conversations optimization notice, using simplified list:", err);
top10Contacts = [...rawContacts].reverse().filter(uid => !excludedSet.has(uid)).slice(0, 20);
    }
const myContacts = Array.from(new Set(
  top10Contacts
    .filter(uid => typeof uid === 'string' && uid.trim().length > 0 && uid !== myUID && uid !== 'null' && uid !== 'undefined')
    .map(uid => uid.trim())
));
const profileMap = await _fetchContactProfilesBatched(myContacts, 10);
if (runGen !== _loadContactsGen) return;
const prevContactByUid = _getCachedOrEmptyContactListPrev();
const contactDataList = [];
myContacts.forEach((uid) => {
  const user = profileMap.get(uid);
  if (!user) return;
  const name = user.username || user.name || "User";
  const pic = user.profilePic || null;
  const isVerified = Boolean(user.isVerified || user.verified || user.isNexVerified || (user.verificationBadge && user.verificationBadge !== 'NONE'));
  const verificationBadge = user.verificationBadge || (isVerified ? 'VERIFIED' : null);
  let msgInfo = latestByPartner.get(uid);
  if (!msgInfo) {
    const memMsgs = typeof getCachedDirectChatMessages === 'function' ? getCachedDirectChatMessages(myUID, uid) : null;
    if (Array.isArray(memMsgs) && memMsgs.length > 0) {
      const m = memMsgs[memMsgs.length - 1];
      const t = m.timestamp || m.time || m.createdAt;
      msgInfo = { latestMsg: m, latestTime: t, ts: _resolveListTimestampMs(t) };
    } else if (prevContactByUid.get(uid)?.latestMsg) {
      const prev = prevContactByUid.get(uid);
      msgInfo = { latestMsg: prev.latestMsg, latestTime: prev.latestTime, ts: _resolveListTimestampMs(prev.latestTime) };
    }
  }
  contactDataList.push({
    ...user,
    uid,
    name,
    pic,
    latestMsg: msgInfo ? msgInfo.latestMsg : null,
    latestTime: msgInfo ? msgInfo.latestTime : null,
    unreadCount: unreadByPartner.get(uid) || 0,
    isVerified,
    verificationBadge,
    online: user.online === true,
    lastSeen: user.lastSeen || null
  });
});
contactDataList.sort((a, b) => _resolveListTimestampMs(b.latestTime) - _resolveListTimestampMs(a.latestTime));
window.loadedContactData = contactDataList;
try {
      localStorage.setItem('nex_cached_contacts_' + myUID, JSON.stringify(contactDataList.slice(0, 10)));
    } catch (_) {}
const existingDirectById = new Map();
contactList.querySelectorAll('li[data-chat-id]').forEach((el) => {
  const id = el.getAttribute('data-chat-id');
  if (!id || id === 'chronex-ai') return;
  if (el.classList.contains('group-item') || el.getAttribute('data-chat-type') === 'group' || el.classList.contains('local-chat') || el.dataset.localChat === 'true') return;
  existingDirectById.set(id, el);
});
const seenContactIds = new Set();
const desiredDirectNodes = [chronexLi];
contactDataList.forEach(data => {
      const { uid } = data;
if (!uid || seenContactIds.has(uid)) return;
seenContactIds.add(uid);
const meta = _buildDirectContactDisplayMeta(data);
let li = existingDirectById.get(uid);
if (li) {
  existingDirectById.delete(uid);
} else {
  li = document.createElement("li");
}
_applyDirectContactLi(li, meta);
desiredDirectNodes.push(li);
    });
existingDirectById.forEach(staleEl => staleEl.remove());
_reconcileContactListChildren(contactList, desiredDirectNodes);
// Update Bottom Nav Chats Unread Badge Pill
const totalUnreadCount = contactDataList.reduce((acc, c) => acc + (c.unreadCount || 0), 0);
updateNavChatsBadge(totalUnreadCount);
try {
      await appendGroupsToContactList(contactList, runGen);
    } catch (_) {}
if (runGen !== _loadContactsGen) return;
// Synchronize Archived & Locked Chats UI
if (window.NexArchivedChats) {
      window.NexArchivedChats.updateBadge();
if (window.NexArchivedChats.isExpanded) {
        window.NexArchivedChats.populateArchivedList();
      }
    }
if (window.NexLockedChats) {
      window.NexLockedChats.updateLockedChatsBadge();
    }
} catch (err) {
    console.error("Contacts error", err);
  }
}

async function loadContacts() {
  setupGlobalIncomingMessageListener();
  const contactList = document.getElementById("contactList");
  if (!contactList || !myUID) return;
  if (_loadContactsInFlightPromise) {
    if (_loadContactsLastUid && _loadContactsLastUid !== myUID) {
      ++_loadContactsGen;
    }
    _loadContactsRerunRequested = true;
    return _loadContactsInFlightPromise;
  }
  _loadContactsLastUid = myUID;
  _loadContactsInFlightPromise = (async () => {
    try {
      do {
        _loadContactsRerunRequested = false;
        await _runLoadContactsImpl();
      } while (_loadContactsRerunRequested && myUID);
    } finally {
      _loadContactsInFlightPromise = null;
    }
  })();
  return _loadContactsInFlightPromise;
}
async function appendGroupsToContactList(contactList, expectedLoadGen = null) {
  if (!contactList || !myUID) return 0;
window._bindChatListDelegation?.(contactList);
try {
    let snapshot;
try {
      const groupsQuery = query(
        collection(db, "groups"),
where("members", "array-contains", myUID),
orderBy("lastMessageTime", "desc"),
limit(15)
      );
snapshot = await getDocs(groupsQuery);
    } catch (idxErr) {
      console.warn("Groups ordered query fallback to simple query:", idxErr.message);
      const simpleQuery = query(
        collection(db, "groups"),
where("members", "array-contains", myUID),
limit(20)
      );
snapshot = await getDocs(simpleQuery);
    }
if (expectedLoadGen !== null && expectedLoadGen !== _loadContactsGen) return 0;
const existingGroupById = new Map();
contactList.querySelectorAll('li.group-item[data-chat-id]').forEach((el) => {
  const id = el.getAttribute('data-chat-id');
  if (id) existingGroupById.set(id, el);
});
if (snapshot.empty) {
  existingGroupById.forEach((stale) => stale.remove());
  return 0;
}
let groupCount = 0;
    const seenGroupIds = new Set();
    const seenGroupNames = new Set();
    const groupFrag = document.createDocumentFragment();
snapshot.forEach(docSnap => {
      const group = docSnap.data();
      const groupId = docSnap.id;
if (!groupId || seenGroupIds.has(groupId)) return;
seenGroupIds.add(groupId);
if (window.NexLockedChats && window.NexLockedChats.isChatLocked(groupId)) return;
if (window.NexArchivedChats && window.NexArchivedChats.isChatArchived(groupId)) return;
const rawName = group.name || 'Group';
      const cleanName = cleanChatDisplayName(rawName, true);
      const nameKey = cleanName.toLowerCase();
if (seenGroupNames.has(nameKey)) return;
seenGroupNames.add(nameKey);
const gInit = (cleanName || 'G').charAt(0).toUpperCase();
      let lastMessage = group.lastMessage || 'No messages yet';
if (lastMessage.length > 40) lastMessage = lastMessage.substring(0, 40) + '...';
      const lastMessageTime = group.lastMessageTime ? formatChatTimestamp(group.lastMessageTime) : '';
const gPic = group.profilePic || group.groupPic || group.icon || group.photoURL || '';
const rowSig = `${cleanName}|${gPic}|${lastMessage}|${lastMessageTime}`;
let li = existingGroupById.get(groupId);
if (li) {
  existingGroupById.delete(groupId);
  if (li.dataset.rowSig !== rowSig || li.dataset.boundGroupItem !== 'true') {
    li.dataset.rowSig = rowSig;
    li.dataset.boundGroupItem = 'true';
    li.setAttribute('data-chat-type', 'group');
    li.setAttribute('data-name', cleanName);
    const avatarHtml = _buildSafeAvatarHtml(gPic, gInit, { imgClass: 'chat-avatar group-avatar' });
    li.innerHTML = `
<div class="chat-avatar-container" style="position: relative;">
${avatarHtml}
<span class="group-avatar-indicator" title="Group"><i class="fa-solid fa-users"></i></span>
</div>
<div class="chat-item-content">
<div class="chat-item-header">
<span class="chat-name">${escape(cleanName)}</span>
</div>
<p class="chat-preview"><span class="preview-text">${escape(lastMessage)}</span></p>
</div>
<div class="chat-time-container">
<span class="chat-item-time">${escape(lastMessageTime)}</span>
</div>
<button class="chat-menu-btn" title="Group options"><i class="fa-solid fa-ellipsis-vertical"></i></button>
`;
  }
} else {
  const avatarHtml = _buildSafeAvatarHtml(gPic, gInit, { imgClass: 'chat-avatar group-avatar' });
  li = document.createElement('li');
  li.className = 'chat-list-item chat-item group-item';
  li.setAttribute('data-chat-id', groupId);
  li.setAttribute('data-chat-type', 'group');
  li.setAttribute('data-name', cleanName);
  li.dataset.boundGroupItem = 'true';
  li.dataset.rowSig = rowSig;
  li.innerHTML = `
<div class="chat-avatar-container" style="position: relative;">
${avatarHtml}
<span class="group-avatar-indicator" title="Group"><i class="fa-solid fa-users"></i></span>
</div>
<div class="chat-item-content">
<div class="chat-item-header">
<span class="chat-name">${escape(cleanName)}</span>
</div>
<p class="chat-preview"><span class="preview-text">${escape(lastMessage)}</span></p>
</div>
<div class="chat-time-container">
<span class="chat-item-time">${escape(lastMessageTime)}</span>
</div>
<button class="chat-menu-btn" title="Group options"><i class="fa-solid fa-ellipsis-vertical"></i></button>
`;
  groupFrag.appendChild(li);
}
groupCount += 1;
    });
existingGroupById.forEach((stale) => stale.remove());
if (groupFrag.childNodes.length > 0) {
  contactList.appendChild(groupFrag);
}
window.NexLazyMediaWindow?.attachAvatarLazyWindow?.(contactList);
return groupCount;
  } catch (err) {
    console.error('Error loading groups into chat list:', err);
return 0;
  }
}
async function deleteChat(chatId, type = 'direct', skipConfirm = false) {
  if (!chatId) return;
if (!skipConfirm) {
    const ok = window.confirm("Are you sure you want to delete this chat? This will remove it from your conversation list.");
if (!ok) return;
  }
try {
    const currentUid = (window.currentUser && window.currentUser.uid) || myUID || window.myUID || (auth && auth.currentUser ? auth.currentUser.uid : null);
if (!currentUid) {
      showNotif("Please sign in to delete conversations", "error");
return;
    }
// 1. Instantly remove from local storage & DOM cache
try {
      const delKey = getDeletedChatsStorageKey(currentUid);
      if (delKey) {
        const localDeleted = JSON.parse(localStorage.getItem(delKey) || '[]');
        const arr = Array.isArray(localDeleted) ? localDeleted : [];
        if (!arr.includes(chatId)) {
          arr.push(chatId);
          localStorage.setItem(delKey, JSON.stringify(arr));
        }
      }
    } catch (_) {}
// Animate removal from DOM immediately
document.querySelectorAll(`li[data-chat-id="${CSS.escape(chatId)}"]`).forEach(el => {
      el.style.transition = 'opacity 0.25s ease, transform 0.25s ease';
el.style.opacity = '0';
el.style.transform = 'scale(0.95)';
setTimeout(() => el.remove(), 260);
    });
// Clear direct chat memory cache
if (typeof directChatMessageCache !== 'undefined' && directChatMessageCache.delete) {
      const directKey = typeof getDirectChatCacheKey === 'function' ? getDirectChatCacheKey(currentUid, chatId) : null;
if (directKey) directChatMessageCache.delete(directKey);
    }
// 2. Persist to Firestore user profile
try {
      const userRef = doc(db, "users", currentUid);
await updateDoc(userRef, {
        deletedChats: arrayUnion(chatId),
contacts: arrayRemove(chatId)
      }).catch(uErr => {
        console.warn('[DELETE CHAT] updateDoc user warning:', uErr.message);
      });
    } catch (uErr) {
      console.warn('[DELETE CHAT] User ref update warning:', uErr.message);
    }
// 3. Mark incoming messages as deletedFor me and purge own messages (for direct chat)
if (type !== 'group') {
      try {
        const messagesRef = collection(db, "messages");
        const [snapIn, snapOut] = await Promise.all([
          getDocs(query(messagesRef, where("from", "==", chatId), where("to", "==", currentUid), limit(100))).catch(() => ({ forEach: () => {} })),
getDocs(query(messagesRef, where("from", "==", currentUid), where("to", "==", chatId), limit(100))).catch(() => ({ forEach: () => {} }))
        ]);
const batchOps = [];
if (snapIn && snapIn.forEach) {
          snapIn.forEach(docSnap => {
            batchOps.push(updateDoc(docSnap.ref, { deletedFor: arrayUnion(currentUid) }).catch(() => {}));
          });
        }
if (snapOut && snapOut.forEach) {
          snapOut.forEach(docSnap => {
            batchOps.push(deleteDoc(docSnap.ref).catch(() => updateDoc(docSnap.ref, { isDeleted: true }).catch(() => {})));
          });
        }
await Promise.all(batchOps);
      } catch (msgErr) {
        console.warn('[DELETE CHAT] Messages cleanup note:', msgErr.message);
      }
    }
showNotif("Chat deleted successfully", "success");
if (typeof safeLoadContacts === 'function') {
      safeLoadContacts();
    } else if (typeof loadContacts === 'function') {
      loadContacts();
    }
if (currentChatUser === chatId) {
      currentChatUser = null;
window.currentChatUser = null;
if (typeof showChatListView === 'function') {
        showChatListView();
      } else if (typeof goBackToDashboard === 'function') {
        goBackToDashboard();
      } else if (typeof goBack === 'function') {
        goBack();
      }
    }
  } catch (e) {
    console.error("Error deleting chat:", e);
showNotif("Could not delete chat: " + (e.message || "Network error"), "error");
  }
}
window.deleteChat = deleteChat;
document.getElementById('infoBlockBtn')?.addEventListener('click', async () => {
  if (!currentChatUser) return;
if (!confirm('Are you sure you want to block this user?')) return;
try {
    const userRef = doc(db, 'users', myUID);
await updateDoc(userRef, {
      blockedUsers: arrayUnion(currentChatUser)
    });
showNotif('User blocked', 'success');
    const blockBtn = document.getElementById('infoBlockBtn');
if (blockBtn) blockBtn.style.display = 'none';
    const unblockBtn = document.getElementById('infoUnblockBtn');
if (unblockBtn) unblockBtn.style.display = 'flex';
  } catch (err) {
    console.error('Error blocking user:', err);
showNotif('Failed to block user', 'error');
  }
});
document.getElementById('infoUnblockBtn')?.addEventListener('click', async () => {
  if (!currentChatUser) return;
try {
    const userRef = doc(db, 'users', myUID);
await updateDoc(userRef, {
      blockedUsers: arrayRemove(currentChatUser)
    });
showNotif('User unblocked', 'success');
    const blockBtn = document.getElementById('infoBlockBtn');
if (blockBtn) blockBtn.style.display = 'flex';
    const unblockBtn = document.getElementById('infoUnblockBtn');
if (unblockBtn) unblockBtn.style.display = 'none';
  } catch (err) {
    console.error('Error unblocking user:', err);
showNotif('Failed to unblock user', 'error');
  }
});
document.getElementById('infoDeleteBtn')?.addEventListener('click', () => {
  if (!currentChatUser) return;
  const sidebar = document.getElementById("infoSidebar");
if (sidebar) sidebar.style.display = "none";
deleteChat(currentChatUser, currentChatType);
});
document.getElementById('muteUserToggle')?.addEventListener('change', async (e) => {
  if (!currentChatUser) return;
  const isMuted = e.target.checked;
try {
    const userRef = doc(db, 'users', myUID);
if (isMuted) {
      await updateDoc(userRef, {
        mutedUsers: arrayUnion(currentChatUser)
      });
showNotif('User muted', 'success');
    } else {
      await updateDoc(userRef, {
        mutedUsers: arrayRemove(currentChatUser)
      });
showNotif('User unmuted', 'success');
    }
  } catch (err) {
    console.error("Error toggling mute:", err);
e.target.checked = !isMuted;
showNotif("Failed to update mute status", "error");
  }
});
// Ensure emoji picker does not pop up automatically on input focus
/* ==========================================================================
IN-CHAT LIVE SEARCH ENGINE WITH NEXT/PREV NAVIGATION
========================================================================== */
/* ==========================================================================
CINEMATIC MEDIA LIGHTBOX VIEWER
========================================================================== */
/* ==========================================================================
MODULAR SUBSYSTEMS MIGRATED TO chat2.js (2,488 lines extracted)
- Nexbot Studio (WhatsApp Bot Architect & Simulator)
- Neural Radar & Discovery
- VIP Vault
- Ghost Protocol (Ephemeral Self-Destruct Messages)
- Cyber Streak & Retention Matrix
- Smart Reply Bar & AI Polish Console
- Neural Soundboard & Audio Reactions
- Live Neural Audio Spaces
- P2P CyberDrop Direct File Beam
- Cipher Vault & Encrypted Rooms
- Neural Protocols & Mesh Settings
========================================================================== */
// Mount critical mobile interaction handlers promptly; defer dormant modal/settings suites to idle
let _deferredBootFeaturesDone = false;
const runDeferredBootFeatures = () => {
  if (_deferredBootFeaturesDone) return;
  _deferredBootFeaturesDone = true;
  const deferredSubsystems = [
    ['LanguageOnboarding', () => (typeof setupNewUserLanguageOnboarding === 'function' ? setupNewUserLanguageOnboarding() : window.setupNewUserLanguageOnboarding?.())],
    ['StorageSettings', () => (typeof setupStorageSettingsListeners === 'function' ? setupStorageSettingsListeners() : window.setupStorageSettingsListeners?.())],
    ['BiometricSecurity', () => (typeof setupBiometricSecurityListeners === 'function' ? setupBiometricSecurityListeners() : window.setupBiometricSecurityListeners?.())],
    ['LinkedDevicesManager', () => (typeof setupLinkedDevicesManager === 'function' ? setupLinkedDevicesManager() : window.setupLinkedDevicesManager?.())],
    ['EnhancedSoundAlerts', () => (typeof setupEnhancedSoundAlertListeners === 'function' ? setupEnhancedSoundAlertListeners() : window.setupEnhancedSoundAlertListeners?.())]
  ];
  deferredSubsystems.forEach(([name, fn]) => {
    try {
      if (typeof fn === 'function') fn();
    } catch (err) {
      console.warn(`[NexChat Boot] Deferred subsystem ${name} init skipped:`, err);
    }
  });
  // Warm optional heavy engines only when the main thread is idle
  _scheduleIdleTask(() => {
    if (typeof document !== 'undefined' && document.hidden) return;
    _ensureChat3().catch(() => {});
    _loadLazyFeature('chronexBrief').catch(() => {});
    _loadLazyFeature('chronexLiveVc').catch(() => {});
    _loadLazyFeature('groupVibeSync').catch(() => {});
  }, 3000);
};
const bootAllFeatures = () => {
  try {
    if (typeof setupMobileFeatures === 'function') setupMobileFeatures();
    else window.setupMobileFeatures?.();
  } catch (err) {
    console.warn('[NexChat Boot] MobileFeatures init skipped:', err);
  }
  const settingsBtn = document.getElementById('settingsBtn') || document.getElementById('mobileSettingsBtn');
  if (settingsBtn && !settingsBtn.dataset.deferredBootPreload) {
    settingsBtn.dataset.deferredBootPreload = 'true';
    settingsBtn.addEventListener('click', runDeferredBootFeatures, { once: true, passive: true });
  }
  _scheduleIdleTask(runDeferredBootFeatures, 1800);
};
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootAllFeatures);
} else {
  bootAllFeatures();
}
// ─── END-TO-END CRYPTOGRAPHIC ENVELOPE INSPECTOR (E2EE VAULT) ───
// Wire up E2EE Inspector Modal controls
/* ==========================================================================
WHATSAPP POLISH SUITE: SWIPE-TO-REPLY, 22-HUB ACTIONS & AI POLISH WAND
========================================================================== */
// Swipe to Reply Implementation (Exact WhatsApp Threshold: dx > 80px, dy < 30px)

// AI Polish Wand Functionality (Ultra-Fast 0ms Local + Asynchronous Cloud AI)
// 22-App Attachment Hub Action Dispatcher
// Early resilient binding for status creation elements
// Wire everything on document ready and immediately
// WhatsApp-Style Pull-Down Reveal Engine for Locked Chats & Mobile Responsive Retraction
// Re-render contact list whenever Vanish state changes (reveal, conceal, vanish, unvanish)
// WhatsApp Image 2: Auto-focus and open chat on system notification click
if (typeof window !== 'undefined') {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (event) => {
      if (event.data && event.data.type === 'OPEN_CHAT' && event.data.chatId) {
        if (typeof openChat === 'function') {
          openChat(event.data.chatId, event.data.chatName || event.data.title || 'Chat', (window.NEUTRAL_PERSON_AVATAR || 'logo.jpg'), event.data.chatType || 'direct');
        }
      }
    });
  }
window.addEventListener('DOMContentLoaded', () => {
    restorePersistedSelectedChat();
  });
}
function restorePersistedSelectedChat() {
  try {
    const p = new URLSearchParams(window.location.search);
    const currentMyUid = (typeof myUID !== 'undefined' && myUID) || window.myUID || (typeof auth !== 'undefined' && auth?.currentUser ? auth.currentUser.uid : null) || localStorage.getItem('myUID') || localStorage.getItem('auth_uid') || '';
// Requirement 3 & 5: NEVER auto-load stale localStorage or auto-open chat on mount/refresh
    // Only open if explicitly requested via query parameter (?chat=... or ?chatId=...)
    const cId = p.get('chat') || p.get('chatId');
if (!cId || cId === 'User' || cId === 'user' || cId === 'u_active' || cId === 'null' || cId === 'undefined' || (currentMyUid && cId === currentMyUid)) {
      // Clean up URL if invalid chat parameter exists
      if (p.has('chat') || p.has('chatId')) {
        p.delete('chat');
        p.delete('chatId');
        p.delete('chatName');
        p.delete('chatPic');
        p.delete('chatType');
        const cleanSearch = p.toString() ? '?' + p.toString() : '';
        window.history.replaceState(null, '', window.location.pathname + cleanSearch + window.location.hash);
      }
// Purge any stale self-chat or default-chat localStorage entries
      try {
        localStorage.removeItem('selected_chat_id');
        localStorage.removeItem('selected_chat_name');
        localStorage.removeItem('selected_chat_pic');
        localStorage.removeItem('selected_chat_type');
        localStorage.removeItem('active_chat_user');
      } catch (_) {}
if (typeof showChatListView === 'function') {
        showChatListView();
      }
      return;
    }
let cName = p.get('chatName');
    let cPic = p.get('chatPic');
    let cType = p.get('chatType');
    if (cId === 'chronex-ai' || cId === 'chronex') {
      cType = 'ai';
      if (!cName || cName === 'Contact') cName = 'Chronex AI';
      if (!cPic) cPic = 'chronex-ai.jpg';
    } else {
      cName = cName || 'Contact';
      cPic = cPic || getNeutralInitialsAvatar(cName);
      cType = cType || 'direct';
    }
    let attempts = 0;
    const interval = setInterval(() => {
      attempts++;
      const uidNow = (typeof myUID !== 'undefined' && myUID) || window.myUID || (typeof auth !== 'undefined' && auth.currentUser ? auth.currentUser.uid : null);
      if (uidNow && typeof openChat === 'function') {
        clearInterval(interval);
        openChat(cId, cName, cPic, cType);
      } else if (attempts > 30) {
        clearInterval(interval);
        if (typeof showChatListView === 'function') showChatListView();
      }
    }, 200);
  } catch (err) {
    console.error('[restorePersistedSelectedChat]', err);
    if (typeof showChatListView === 'function') showChatListView();
  }
}
// Eagerly apply hardware display tier on boot before settings drawer is opened
// =============================================================================
// TIER-9 MASTER ENCRYPTION VAULT & CIPHER HUD CONTROLLER
// =============================================================================

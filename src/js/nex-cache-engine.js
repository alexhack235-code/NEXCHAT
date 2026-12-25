/**
 * =============================================================================
 * NEXCHAT CACHE-FIRST ENGINE (Chats, Messages, Media Blobs & Offline Outbox)
 * Keys:
 *   - nexchat_session
 *   - nexchat_chats_cache
 *   - nexchat_messages_{chatId}
 *   - nexchat_media_{chatId}
 *   - nexchat_last_sync_{chatId}
 *   - nexchat_outbox
 * =============================================================================
 */

import {
  journalAppend as _nativeJournalAppend,
  journalReadWindow as _nativeJournalReadWindow,
  journalDeleteMessage as _nativeJournalDeleteMessage,
  journalWipeAll as _nativeJournalWipeAll
} from './nex-native-core.js';

const CACHE_DB_NAME = 'NEXCHATCacheEngineDB';
const CACHE_DB_VERSION = 2;
const MEDIA_CACHE_STORAGE = 'nexchat-media-cache-v1';
const EPHEMERAL_GATEWAY_TTL_MS = 7 * 24 * 60 * 60 * 1000;
let _backupEnabled = false;
const _journalMirroredIds = new Map();

function _isNativeAndroid() {
  try {
    return typeof window !== 'undefined' && Boolean(window.Capacitor?.isNativePlatform?.());
  } catch (_) {
    return false;
  }
}

let _cacheDbPromise = null;
const _memoryMediaUrlMap = new Map();
const _inFlightMediaDownloads = new Map();

function safeJsonParse(raw, fallback) {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw);
  } catch (_) {
    return fallback;
  }
}

function sanitizeSerializable(val, depth = 0) {
  if (depth > 6 || val === undefined || typeof val === 'function') return undefined;
  if (val === null || typeof val !== 'object') return val;
  if (typeof val.toMillis === 'function') return val.toMillis();
  if (typeof val.toDate === 'function') return val.toDate().getTime();
  if (val instanceof Date) return val.getTime();
  if (Array.isArray(val)) {
    return val.map((item) => sanitizeSerializable(item, depth + 1)).filter((x) => x !== undefined);
  }
  const out = {};
  for (const [k, v] of Object.entries(val)) {
    if (k === '_docSnap') continue;
    const sv = sanitizeSerializable(v, depth + 1);
    if (sv !== undefined) out[k] = sv;
  }
  return out;
}

export function openCacheEngineDB() {
  if (_cacheDbPromise) return _cacheDbPromise;
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  _cacheDbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(CACHE_DB_NAME, CACHE_DB_VERSION);
      req.onupgradeneeded = (ev) => {
        const db = ev.target.result;
        if (!db.objectStoreNames.contains('chatsCache')) {
          db.createObjectStore('chatsCache', { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains('messagesCache')) {
          db.createObjectStore('messagesCache', { keyPath: 'chatId' });
        }
        if (!db.objectStoreNames.contains('mediaBlobs')) {
          db.createObjectStore('mediaBlobs', { keyPath: 'mediaId' });
        }
        if (!db.objectStoreNames.contains('scrollState')) {
          db.createObjectStore('scrollState', { keyPath: 'chatId' });
        }
        if (!db.objectStoreNames.contains('callLogs')) {
          const callStore = db.createObjectStore('callLogs', { keyPath: 'callId' });
          callStore.createIndex('timestamp', 'timestamp', { unique: false });
          callStore.createIndex('uid', 'uid', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch (_) {
      resolve(null);
    }
  });
  return _cacheDbPromise;
}

export function showErrorConsoleBanner(msg, type = 'error', onClick = null) {
  if (typeof document === 'undefined') return;
  const el = document.getElementById('error-console');
  if (!el) return;
  if (!msg) {
    el.style.display = 'none';
    el.className = 'error-console-banner';
    el.innerHTML = '';
    el.onclick = null;
    return;
  }
  const icon = type === 'success'
    ? 'fa-circle-check'
    : (type === 'warning' ? 'fa-wifi' : 'fa-triangle-exclamation');
  el.className = `error-console-banner is-visible ${type}`;
  el.style.display = 'flex';
  el.style.cursor = typeof onClick === 'function' ? 'pointer' : 'default';
  el.innerHTML = `<i class="fa-solid ${icon}"></i><div class="error-console-text"></div>`;
  const textEl = el.querySelector('.error-console-text');
  if (textEl) textEl.textContent = String(msg);
  el.onclick = typeof onClick === 'function' ? onClick : null;
}

export function hideErrorConsoleBanner() {
  showErrorConsoleBanner('', 'error', null);
}

export function showChatCacheBanner(msg, type = 'warning', onClick = null) {
  if (typeof document === 'undefined') return;
  const el = document.getElementById('chatCacheStatusBanner');
  if (!el) return;
  if (!msg) {
    el.style.display = 'none';
    el.innerHTML = '';
    el.onclick = null;
    return;
  }
  el.style.display = 'flex';
  el.style.borderBottomColor = type === 'error' ? 'rgba(239,68,68,0.45)' : 'rgba(245,158,11,0.4)';
  el.style.color = type === 'error' ? '#fecaca' : '#fde68a';
  el.style.cursor = typeof onClick === 'function' ? 'pointer' : 'default';
  el.innerHTML = `<span style="display:inline-flex;align-items:center;gap:7px;"><i class="fa-solid fa-database"></i><span class="nex-cache-banner-text"></span></span>`;
  const t = el.querySelector('.nex-cache-banner-text');
  if (t) t.textContent = String(msg);
  el.onclick = typeof onClick === 'function' ? onClick : null;
  const offlineInd = document.getElementById('offlineIndicator');
  if (offlineInd) offlineInd.style.display = 'none';
}

export function hideChatCacheBanner() {
  showChatCacheBanner('', 'warning', null);
}

function isRealAuthUid(uid) {
  if (!uid || typeof uid !== 'string') return false;
  const trimmed = uid.trim();
  return Boolean(trimmed && trimmed !== 'cached_user' && trimmed !== 'null' && trimmed !== 'undefined' && trimmed !== 'guest' && trimmed !== 'local_device');
}

export function getStoredSession() {
  try {
    const raw = localStorage.getItem('nexchat_session');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && isRealAuthUid(parsed.uid)) return parsed;
    }
    const uid = [localStorage.getItem('auth_uid'), localStorage.getItem('myUID'), localStorage.getItem('last_active_chat_uid')].find(isRealAuthUid) || '';
    if (uid) {
      return {
        uid: uid.trim(),
        email: localStorage.getItem('auth_email') || '',
        name: localStorage.getItem('auth_name') || localStorage.getItem('myUsername') || '',
        username: localStorage.getItem('auth_username') || localStorage.getItem('myUsername') || '',
        avatar: localStorage.getItem('myProfilePic') || ''
      };
    }
  } catch (_) {}
  return null;
}

export function getLastSyncTime(chatId) {
  if (!chatId) return 0;
  try {
    const n = Number(localStorage.getItem(`nexchat_last_sync_${chatId}`) || '0');
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch (_) {
    return 0;
  }
}

export function setLastSyncTime(chatId, ts = Date.now()) {
  if (!chatId) return 0;
  const val = Math.max(0, Math.round(Number(ts) || Date.now()));
  try {
    localStorage.setItem(`nexchat_last_sync_${chatId}`, String(val));
  } catch (_) {}
  return val;
}

export function readChatsFromLocalCacheSync(expectedUid = '') {
  try {
    const sessionUid = isRealAuthUid(expectedUid) ? expectedUid.trim() : (getStoredSession()?.uid || '');
    const raw = localStorage.getItem('nexchat_chats_cache');
    const parsed = safeJsonParse(raw, null);
    if (parsed && Array.isArray(parsed.contacts)) {
      const cacheUid = typeof parsed.uid === 'string' ? parsed.uid.trim() : '';
      const uidMatches = !isRealAuthUid(sessionUid) || !isRealAuthUid(cacheUid) || cacheUid === sessionUid;
      const hasGroups = Array.isArray(parsed.groups) && parsed.groups.length > 0;
      if (uidMatches && (parsed.contacts.length > 0 || hasGroups)) {
        return {
          uid: isRealAuthUid(cacheUid) ? cacheUid : sessionUid,
          contacts: parsed.contacts,
          groups: Array.isArray(parsed.groups) ? parsed.groups : [],
          updatedAt: parsed.updatedAt || Date.now()
        };
      }
    }
    if (Array.isArray(parsed) && parsed.length > 0) {
      return { uid: sessionUid, contacts: parsed, groups: [], updatedAt: Date.now() };
    }
    if (isRealAuthUid(sessionUid)) {
      const legacyContacts = safeJsonParse(localStorage.getItem(`nex_cached_contacts_${sessionUid}`), []);
      const legacyGroups = safeJsonParse(localStorage.getItem(`nex_cached_groups_${sessionUid}`), []);
      if ((Array.isArray(legacyContacts) && legacyContacts.length > 0) || (Array.isArray(legacyGroups) && legacyGroups.length > 0)) {
        return {
          uid: sessionUid,
          contacts: Array.isArray(legacyContacts) ? legacyContacts : [],
          groups: Array.isArray(legacyGroups) ? legacyGroups : [],
          updatedAt: Date.now()
        };
      }
    }
  } catch (_) {}
  return { uid: '', contacts: [], groups: [], updatedAt: 0 };
}

export async function loadChatsFromCacheStorage(expectedUid = '') {
  const sessionUid = isRealAuthUid(expectedUid) ? expectedUid.trim() : (getStoredSession()?.uid || '');
  const syncData = readChatsFromLocalCacheSync(sessionUid);
  if (syncData.contacts.length > 0 || syncData.groups.length > 0) {
    return syncData;
  }
  const db = await openCacheEngineDB();
  if (!db) return syncData;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(['chatsCache'], 'readonly');
      const req = tx.objectStore('chatsCache').get('nexchat_chats_cache');
      req.onsuccess = () => {
        const res = req.result;
        const resUid = res && typeof res.uid === 'string' ? res.uid.trim() : '';
        const uidMatches = !isRealAuthUid(sessionUid) || !isRealAuthUid(resUid) || resUid === sessionUid;
        if (res && uidMatches && (Array.isArray(res.contacts) || Array.isArray(res.groups))) {
          resolve({
            uid: isRealAuthUid(resUid) ? resUid : '',
            contacts: Array.isArray(res.contacts) ? res.contacts : [],
            groups: Array.isArray(res.groups) ? res.groups : [],
            updatedAt: res.updatedAt || 0
          });
        } else {
          resolve(syncData);
        }
      };
      req.onerror = () => resolve(syncData);
    } catch (_) {
      resolve(syncData);
    }
  });
}

export async function saveChatsToCacheStorage(uid, contacts = [], groups = null) {
  const cleanUid = isRealAuthUid(uid) ? uid.trim() : '';
  const prev = readChatsFromLocalCacheSync(cleanUid);
  const sameOwner = !isRealAuthUid(cleanUid) || !isRealAuthUid(prev.uid) || prev.uid === cleanUid;
  const payload = {
    key: 'nexchat_chats_cache',
    uid: cleanUid || prev.uid || '',
    contacts: Array.isArray(contacts) ? sanitizeSerializable(contacts.slice(0, 60)) : (sameOwner ? (prev.contacts || []) : []),
    groups: Array.isArray(groups) ? sanitizeSerializable(groups.slice(0, 40)) : (sameOwner ? (prev.groups || []) : []),
    updatedAt: Date.now()
  };
  try {
    localStorage.setItem('nexchat_chats_cache', JSON.stringify(payload));
  } catch (_) {
    try {
      localStorage.setItem('nexchat_chats_cache', JSON.stringify({
        key: 'nexchat_chats_cache',
        uid: payload.uid,
        contacts: payload.contacts.slice(0, 25),
        groups: payload.groups.slice(0, 15),
        updatedAt: payload.updatedAt
      }));
    } catch (__) {}
  }
  const db = await openCacheEngineDB();
  if (db) {
    try {
      const tx = db.transaction(['chatsCache'], 'readwrite');
      tx.objectStore('chatsCache').put(payload);
    } catch (_) {}
  }
  return payload;
}

export function loadMessagesFromCacheSync(chatId) {
  if (!chatId) return [];
  try {
    const raw = localStorage.getItem(`nexchat_messages_${chatId}`);
    const parsed = safeJsonParse(raw, null);
    if (Array.isArray(parsed)) return parsed;
  } catch (_) {}
  return [];
}

export async function loadMessagesFromCache(chatId) {
  if (!chatId) return [];
  const local = loadMessagesFromCacheSync(chatId);
  const db = await openCacheEngineDB();
  if (db) {
    const idbMsgs = await new Promise((resolve) => {
      try {
        const tx = db.transaction(['messagesCache'], 'readonly');
        const req = tx.objectStore('messagesCache').get(String(chatId));
        req.onsuccess = () => resolve(Array.isArray(req.result?.messages) ? req.result.messages : []);
        req.onerror = () => resolve([]);
      } catch (_) {
        resolve([]);
      }
    });
    if (idbMsgs.length >= local.length && idbMsgs.length > 0) {
      return idbMsgs;
    }
  }
  if (local.length > 0) {
    return local;
  }
  if (_isNativeAndroid()) {
    const nativeRows = await _nativeJournalReadWindow(String(chatId), 200);
    if (Array.isArray(nativeRows) && nativeRows.length > 0) {
      return nativeRows;
    }
  }
  return local;
}

export async function saveMessagesToCache(chatId, messages, maxIdbCount = 10000) {
  if (!chatId || !Array.isArray(messages)) return [];
  const cap = maxIdbCount === 'all' ? messages.length : Math.max(200, Number(maxIdbCount) || 10000);
  const sanitized = sanitizeSerializable(cap >= messages.length ? messages : messages.slice(-cap)) || [];
  const stripInline = (list) => list.map((m) => {
    if (!m || typeof m !== 'object') return m;
    const copy = { ...m };
    if (copy.attachment && typeof copy.attachment === 'object') {
      const att = { ...copy.attachment };
      if (typeof att.downloadURL === 'string' && att.downloadURL.startsWith('data:') && att.downloadURL.length > 2048) att.downloadURL = '';
      if (typeof att.url === 'string' && att.url.startsWith('data:') && att.url.length > 2048) att.url = '';
      copy.attachment = att;
    }
    return copy;
  });
  const compact = stripInline(sanitized.slice(-40));
  try {
    localStorage.setItem(`nexchat_messages_${chatId}`, JSON.stringify(compact));
  } catch (_) {
    try {
      localStorage.setItem(`nexchat_messages_${chatId}`, JSON.stringify(compact.slice(-15)));
    } catch (__) {}
  }
  const db = await openCacheEngineDB();
  if (db) {
    await new Promise((resolve) => {
      try {
        const tx = db.transaction(['messagesCache'], 'readwrite');
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
        tx.objectStore('messagesCache').put({
          chatId: String(chatId),
          messages: sanitized,
          updatedAt: Date.now()
        });
      } catch (_) {
        resolve();
      }
    });
  }
  if (_isNativeAndroid() && compact.length > 0) {
    const cid = String(chatId);
    let seen = _journalMirroredIds.get(cid);
    if (!seen) {
      seen = new Set();
      _journalMirroredIds.set(cid, seen);
    }
    const pending = [];
    const recent = compact.slice(-60);
    for (let i = 0; i < recent.length; i++) {
      const msg = recent[i];
      if (!msg || typeof msg !== 'object') continue;
      const mid = String(msg.docId || msg.id || msg.clientMsgId || '');
      if (!mid || seen.has(mid)) continue;
      seen.add(mid);
      pending.push({ mid, msg });
    }
    if (pending.length > 0) {
      Promise.resolve().then(async () => {
        for (const item of pending) {
          await _nativeJournalAppend(cid, item.mid, item.msg, EPHEMERAL_GATEWAY_TTL_MS);
        }
      }).catch(() => {});
    }
  }
  return sanitized;
}

function recordMediaManifestEntry(chatId, mediaId, meta = {}) {
  if (!chatId || !mediaId) return;
  try {
    const key = `nexchat_media_${chatId}`;
    const existing = safeJsonParse(localStorage.getItem(key), {});
    const map = existing && typeof existing === 'object' ? existing : {};
    map[mediaId] = {
      mediaId,
      fileName: meta.fileName || '',
      mimeType: meta.mimeType || '',
      size: meta.size || 0,
      cachedAt: Date.now()
    };
    localStorage.setItem(key, JSON.stringify(map));
  } catch (_) {}
}

export async function saveMediaToCache(mediaId, blob, meta = {}) {
  if (!mediaId || !blob) return null;
  const key = String(mediaId);
  const resolvedBlob = blob instanceof Blob
    ? blob
    : new Blob([blob], { type: meta.mimeType || 'application/octet-stream' });

  const oldUrl = _memoryMediaUrlMap.get(key);
  if (oldUrl && oldUrl.startsWith('blob:')) {
    try { URL.revokeObjectURL(oldUrl); } catch (_) {}
  }
  const objectUrl = URL.createObjectURL(resolvedBlob);
  _memoryMediaUrlMap.set(key, objectUrl);

  if (meta.chatId) {
    recordMediaManifestEntry(meta.chatId, key, {
      fileName: meta.fileName,
      mimeType: resolvedBlob.type || meta.mimeType,
      size: resolvedBlob.size
    });
  }

  const db = await openCacheEngineDB();
  if (db) {
    try {
      const tx = db.transaction(['mediaBlobs'], 'readwrite');
      tx.objectStore('mediaBlobs').put({
        mediaId: key,
        chatId: meta.chatId || '',
        fileName: meta.fileName || '',
        mimeType: resolvedBlob.type || meta.mimeType || '',
        blob: resolvedBlob,
        remoteUrl: meta.remoteUrl || '',
        cachedAt: Date.now()
      });
    } catch (_) {}
  }

  if (typeof caches !== 'undefined' && meta.remoteUrl && /^https?:\/\//i.test(meta.remoteUrl)) {
    try {
      const cs = await caches.open(MEDIA_CACHE_STORAGE);
      await cs.put(meta.remoteUrl, new Response(resolvedBlob, {
        headers: { 'Content-Type': resolvedBlob.type || meta.mimeType || 'application/octet-stream' }
      }));
    } catch (_) {}
  }

  return { mediaId: key, blob: resolvedBlob, url: objectUrl, mimeType: resolvedBlob.type };
}

export async function loadMediaFromCache(mediaId, remoteUrl = '') {
  if (!mediaId && !remoteUrl) return null;
  const key = String(mediaId || remoteUrl);
  if (_memoryMediaUrlMap.has(key)) {
    return { mediaId: key, url: _memoryMediaUrlMap.get(key), cached: true };
  }

  const db = await openCacheEngineDB();
  if (db) {
    const idbHit = await new Promise((resolve) => {
      try {
        const tx = db.transaction(['mediaBlobs'], 'readonly');
        const req = tx.objectStore('mediaBlobs').get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
    if (idbHit && idbHit.blob instanceof Blob) {
      const url = URL.createObjectURL(idbHit.blob);
      _memoryMediaUrlMap.set(key, url);
      return {
        mediaId: key,
        blob: idbHit.blob,
        url,
        mimeType: idbHit.mimeType || idbHit.blob.type,
        fileName: idbHit.fileName || '',
        cached: true
      };
    }
  }

  if (typeof caches !== 'undefined' && remoteUrl && /^https?:\/\//i.test(remoteUrl)) {
    try {
      const cs = await caches.open(MEDIA_CACHE_STORAGE);
      const match = await cs.match(remoteUrl);
      if (match) {
        const blob = await match.blob();
        if (blob && blob.size > 0) {
          const url = URL.createObjectURL(blob);
          _memoryMediaUrlMap.set(key, url);
          return { mediaId: key, blob, url, mimeType: blob.type, cached: true };
        }
      }
    } catch (_) {}
  }
  return null;
}

export async function resolveOrCacheMediaUrl(mediaId, remoteUrl, meta = {}) {
  const key = String(mediaId || remoteUrl || '');
  if (!key) return remoteUrl || '';
  const cached = await loadMediaFromCache(key, remoteUrl);
  if (cached?.url) return cached.url;
  if (!remoteUrl || remoteUrl.startsWith('data:') || remoteUrl.startsWith('blob:') || remoteUrl.startsWith('/')) {
    return remoteUrl || '';
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return '';
  }
  if (_inFlightMediaDownloads.has(key)) {
    return _inFlightMediaDownloads.get(key);
  }
  const p = (async () => {
    try {
      const resp = await fetch(remoteUrl, { mode: 'cors' });
      if (!resp.ok) return remoteUrl;
      const blob = await resp.blob();
      if (!blob || blob.size === 0 || blob.size > 25 * 1024 * 1024) return remoteUrl;
      const saved = await saveMediaToCache(key, blob, { ...meta, remoteUrl });
      return saved?.url || remoteUrl;
    } catch (_) {
      return remoteUrl;
    } finally {
      _inFlightMediaDownloads.delete(key);
    }
  })();
  _inFlightMediaDownloads.set(key, p);
  return p;
}

export function getOutboxQueue() {
  try {
    const parsed = safeJsonParse(localStorage.getItem('nexchat_outbox'), []);
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

export function setOutboxQueue(items) {
  try {
    localStorage.setItem('nexchat_outbox', JSON.stringify(Array.isArray(items) ? items.slice(-100) : []));
  } catch (_) {}
}

export function enqueueOutboxMessage(entry) {
  if (!entry) return [];
  const queue = getOutboxQueue();
  const clientMsgId = entry.clientMsgId || `outbox_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const idx = queue.findIndex((q) => q && q.clientMsgId === clientMsgId);
  const record = sanitizeSerializable({
    ...entry,
    clientMsgId,
    queuedAt: entry.queuedAt || Date.now()
  });
  if (idx >= 0) queue[idx] = record;
  else queue.push(record);
  setOutboxQueue(queue);
  return queue;
}

export function removeOutboxMessage(clientMsgId) {
  if (!clientMsgId) return;
  const next = getOutboxQueue().filter((q) => q && q.clientMsgId !== clientMsgId);
  setOutboxQueue(next);
}

export function clearSessionOnlyStorage() {
  [
    'nexchat_session',
    'auth_uid',
    'myUID',
    'currentUser',
    'nexchat_linked_session'
  ].forEach((k) => {
    try { localStorage.removeItem(k); } catch (_) {}
  });
}

export async function clearAllDataAndCaches() {
  try {
    sessionStorage.clear();
    const preservedSettings = localStorage.getItem('nexchat_settings');
    localStorage.clear();
    if (preservedSettings) localStorage.setItem('nexchat_settings', preservedSettings);
  } catch (_) {}
  try {
    _memoryMediaUrlMap.forEach((u) => {
      if (u && u.startsWith('blob:')) {
        try { URL.revokeObjectURL(u); } catch (_) {}
      }
    });
    _memoryMediaUrlMap.clear();
  } catch (_) {}
  const db = await openCacheEngineDB();
  if (db) {
    try {
      const tx = db.transaction(['chatsCache', 'messagesCache', 'mediaBlobs', 'scrollState', 'callLogs'], 'readwrite');
      tx.objectStore('chatsCache').clear();
      tx.objectStore('messagesCache').clear();
      tx.objectStore('mediaBlobs').clear();
      tx.objectStore('scrollState').clear();
      tx.objectStore('callLogs').clear();
    } catch (_) {}
  }
  if (typeof caches !== 'undefined') {
    try { await caches.delete(MEDIA_CACHE_STORAGE); } catch (_) {}
  }
  _journalMirroredIds.clear();
  if (_isNativeAndroid()) {
    await _nativeJournalWipeAll();
  }
}

function resolveCallOwnerUid(uid) {
  if (uid) return String(uid);
  const sess = getStoredSession();
  return String(sess?.uid || 'local_device');
}

export function getChatScrollStateSync(chatId) {
  if (!chatId) return null;
  try {
    const parsed = safeJsonParse(localStorage.getItem(`nexchat_scroll_${chatId}`), null);
    if (parsed && typeof parsed === 'object') return parsed;
  } catch (_) {}
  return null;
}

export async function loadChatScrollState(chatId) {
  if (!chatId) return null;
  const syncHit = getChatScrollStateSync(chatId);
  const db = await openCacheEngineDB();
  if (db) {
    const idbHit = await new Promise((resolve) => {
      try {
        const tx = db.transaction(['scrollState'], 'readonly');
        const req = tx.objectStore('scrollState').get(String(chatId));
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
    if (idbHit && (!syncHit || (idbHit.updatedAt || 0) >= (syncHit.updatedAt || 0))) {
      return idbHit;
    }
  }
  return syncHit;
}

export function saveChatScrollStateSync(chatId, state = {}) {
  if (!chatId || !state || typeof state !== 'object') return null;
  const record = {
    chatId: String(chatId),
    lastReadMessageId: String(state.lastReadMessageId || ''),
    scrollOffset: Math.max(0, Number(state.scrollOffset) || 0),
    distFromBottom: Math.max(0, Number(state.distFromBottom) || 0),
    atBottom: Boolean(state.atBottom),
    unreadCount: Math.max(0, Number(state.unreadCount) || 0),
    updatedAt: Date.now()
  };
  try {
    localStorage.setItem(`nexchat_scroll_${chatId}`, JSON.stringify(record));
  } catch (_) {}
  openCacheEngineDB().then((db) => {
    if (!db) return;
    try {
      const tx = db.transaction(['scrollState'], 'readwrite');
      tx.objectStore('scrollState').put(record);
    } catch (_) {}
  }).catch(() => {});
  return record;
}

export function sliceMessagesWindowAroundAnchor(messages, lastReadMessageId = '', windowSize = 50, savedScroll = null) {
  if (!Array.isArray(messages) || messages.length <= windowSize) {
    return { items: Array.isArray(messages) ? messages : [], total: Array.isArray(messages) ? messages.length : 0, truncatedHeadCount: 0, anchorIndex: -1 };
  }
  if (!lastReadMessageId || (savedScroll && savedScroll.atBottom)) {
    const sliced = messages.slice(-windowSize);
    return { items: sliced, total: messages.length, truncatedHeadCount: messages.length - sliced.length, anchorIndex: sliced.length - 1 };
  }
  const targetId = String(lastReadMessageId);
  const idx = messages.findIndex((m) => m && String(m.docId || m.id || m.clientMsgId || '') === targetId);
  if (idx < 0) {
    const sliced = messages.slice(-windowSize);
    return { items: sliced, total: messages.length, truncatedHeadCount: messages.length - sliced.length, anchorIndex: sliced.length - 1 };
  }
  const halfBefore = Math.floor(windowSize * 0.6);
  const halfAfter = windowSize - halfBefore;
  let start = Math.max(0, idx - halfBefore);
  let end = Math.min(messages.length, idx + halfAfter);
  if (end - start < windowSize) {
    if (start === 0) end = Math.min(messages.length, windowSize);
    else start = Math.max(0, end - windowSize);
  }
  const sliced = messages.slice(start, end);
  return { items: sliced, total: messages.length, truncatedHeadCount: start, anchorIndex: idx - start };
}

export async function saveLocalCallLog(entry = {}, uid = '') {
  const ownerUid = resolveCallOwnerUid(uid || entry.uid);
  const ts = typeof entry.timestamp === 'number'
    ? entry.timestamp
    : (entry.timestamp?.toMillis ? entry.timestamp.toMillis() : Date.now());
  const record = sanitizeSerializable({
    callId: String(entry.callId || entry.id || `call_${ts}_${Math.random().toString(36).slice(2, 7)}`),
    uid: ownerUid,
    contactId: String(entry.contactId || ''),
    contactName: String(entry.contactName || ''),
    contactAvatar: String(entry.contactAvatar || ''),
    type: entry.type === 'video' ? 'video' : 'voice',
    direction: entry.direction || (entry.isOutgoing ? 'out' : (entry.status === 'missed' || entry.status === 'declined' ? 'missed' : 'in')),
    duration: Math.max(0, Number(entry.duration) || 0),
    timestamp: ts,
    status: String(entry.status || 'completed'),
    isOutgoing: Boolean(entry.isOutgoing),
    statusSubtitle: String(entry.statusSubtitle || '')
  });

  const lsKey = `nexchat_call_logs_${ownerUid}`;
  try {
    const prev = safeJsonParse(localStorage.getItem(lsKey), []);
    const list = Array.isArray(prev) ? prev.filter((x) => x && x.callId !== record.callId) : [];
    list.unshift(record);
    list.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    localStorage.setItem(lsKey, JSON.stringify(list.slice(0, 100)));
  } catch (_) {}

  const db = await openCacheEngineDB();
  if (db) {
    try {
      const tx = db.transaction(['callLogs'], 'readwrite');
      tx.objectStore('callLogs').put(record);
    } catch (_) {}
  }
  return record;
}

export async function loadLocalCallLogs(uid = '', { limit = 100, offset = 0 } = {}) {
  const ownerUid = resolveCallOwnerUid(uid);
  const lsKey = `nexchat_call_logs_${ownerUid}`;
  let all = [];
  const db = await openCacheEngineDB();
  if (db) {
    all = await new Promise((resolve) => {
      try {
        const tx = db.transaction(['callLogs'], 'readonly');
        const req = tx.objectStore('callLogs').getAll();
        req.onsuccess = () => {
          const rows = Array.isArray(req.result) ? req.result : [];
          resolve(rows.filter((r) => !ownerUid || r.uid === ownerUid || r.uid === 'local_device'));
        };
        req.onerror = () => resolve([]);
      } catch (_) {
        resolve([]);
      }
    });
  }
  if (!all.length) {
    const syncRows = safeJsonParse(localStorage.getItem(lsKey), []);
    all = Array.isArray(syncRows) ? syncRows : [];
  }
  all.sort((a, b) => (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0));
  const safeOffset = Math.max(0, Number(offset) || 0);
  const safeLimit = Math.max(1, Number(limit) || 100);
  const slice = all.slice(safeOffset, safeOffset + safeLimit);
  return {
    items: slice,
    total: all.length,
    hasMore: safeOffset + slice.length < all.length
  };
}

export async function clearLocalCallLogs(uid = '') {
  const ownerUid = resolveCallOwnerUid(uid);
  try {
    localStorage.removeItem(`nexchat_call_logs_${ownerUid}`);
    localStorage.removeItem('nexchat_call_logs_local_device');
  } catch (_) {}
  const db = await openCacheEngineDB();
  if (db) {
    await new Promise((resolve) => {
      try {
        const tx = db.transaction(['callLogs'], 'readwrite');
        const store = tx.objectStore('callLogs');
        const req = store.getAll();
        req.onsuccess = () => {
          const rows = Array.isArray(req.result) ? req.result : [];
          rows.forEach((r) => {
            if (!ownerUid || r.uid === ownerUid || r.uid === 'local_device') {
              store.delete(r.callId);
            }
          });
        };
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (_) {
        resolve(false);
      }
    });
  }
  return true;
}

export async function deleteMediaFromCache(mediaId, remoteUrl = '') {
  const keys = [mediaId, remoteUrl].filter(Boolean).map(String);
  keys.forEach((k) => {
    const u = _memoryMediaUrlMap.get(k);
    if (u && u.startsWith('blob:')) {
      try { URL.revokeObjectURL(u); } catch (_) {}
    }
    _memoryMediaUrlMap.delete(k);
  });
  const db = await openCacheEngineDB();
  if (db) {
    try {
      const tx = db.transaction(['mediaBlobs'], 'readwrite');
      const store = tx.objectStore('mediaBlobs');
      keys.forEach((k) => { try { store.delete(k); } catch (_) {} });
    } catch (_) {}
  }
  if (typeof caches !== 'undefined' && remoteUrl && /^https?:\/\//i.test(remoteUrl)) {
    try {
      const cs = await caches.open(MEDIA_CACHE_STORAGE);
      await cs.delete(remoteUrl);
    } catch (_) {}
  }
}

export async function purgeMessageAndMediaFromCache(chatId, docId, mediaHints = []) {
  if (!docId) return;
  const targetId = String(docId);
  const targetChats = chatId ? [String(chatId)] : [];
  if (!targetChats.length) {
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith('nexchat_messages_')) targetChats.push(k.slice('nexchat_messages_'.length));
      }
    } catch (_) {}
  }
  for (const cid of targetChats) {
    const msgs = await loadMessagesFromCache(cid);
    const victim = msgs.find((m) => m && (String(m.docId || '') === targetId || String(m.id || '') === targetId || String(m.clientMsgId || '') === targetId));
    const hints = [...(Array.isArray(mediaHints) ? mediaHints : [])];
    if (victim?.attachment) {
      if (victim.attachment.localMediaId) hints.push(victim.attachment.localMediaId);
      if (victim.attachment.downloadURL) hints.push(victim.attachment.downloadURL);
      if (victim.attachment.url) hints.push(victim.attachment.url);
      if (victim.attachment.fileName) hints.push(`${cid}_${targetId}_${victim.attachment.fileName}`);
    }
    const next = msgs.filter((m) => m && String(m.docId || '') !== targetId && String(m.id || '') !== targetId && String(m.clientMsgId || '') !== targetId);
    if (next.length !== msgs.length) {
      await saveMessagesToCache(cid, next);
    }
    for (const h of hints) {
      await deleteMediaFromCache(h, /^https?:\/\//i.test(String(h)) ? String(h) : '');
    }
    if (_isNativeAndroid()) {
      const seen = _journalMirroredIds.get(cid);
      if (seen) seen.delete(targetId);
      await _nativeJournalDeleteMessage(cid, targetId);
    }
  }
}

export function getBackupEnabled() {
  return _backupEnabled;
}

export function setBackupEnabled(flag) {
  _backupEnabled = Boolean(flag);
  return _backupEnabled;
}

export function installNexCacheEngineGlobals() {
  if (typeof window === 'undefined') return;
  window.NEX_BACKUP_ENABLED = _backupEnabled;
  window.NEX_EPHEMERAL_GATEWAY_TTL_MS = EPHEMERAL_GATEWAY_TTL_MS;
  window.NexCacheEngine = {
    openCacheEngineDB,
    showErrorConsoleBanner,
    hideErrorConsoleBanner,
    showChatCacheBanner,
    hideChatCacheBanner,
    getStoredSession,
    getLastSyncTime,
    setLastSyncTime,
    readChatsFromLocalCacheSync,
    loadChatsFromCacheSync: readChatsFromLocalCacheSync,
    loadChatsFromCacheStorage,
    saveChatsToCacheStorage,
    loadMessagesFromCacheSync,
    loadMessagesFromCache,
    saveMessagesToCache,
    loadMediaFromCache,
    saveMediaToCache,
    resolveOrCacheMediaUrl,
    deleteMediaFromCache,
    purgeMessageAndMediaFromCache,
    getChatScrollStateSync,
    loadChatScrollState,
    saveChatScrollStateSync,
    sliceMessagesWindowAroundAnchor,
    saveLocalCallLog,
    loadLocalCallLogs,
    clearLocalCallLogs,
    getBackupEnabled,
    setBackupEnabled,
    getOutboxQueue,
    enqueueOutboxMessage,
    removeOutboxMessage,
    clearSessionOnlyStorage,
    clearAllDataAndCaches
  };
  window.loadChatsFromCacheStorage = loadChatsFromCacheStorage;
  window.saveChatsToCacheStorage = saveChatsToCacheStorage;
  window.loadMessagesFromCacheSync = loadMessagesFromCacheSync;
  window.loadMessagesFromCacheStorage = loadMessagesFromCache;
  window.loadMessagesFromCache = loadMessagesFromCache;
  window.saveMessagesToCache = saveMessagesToCache;
  window.loadMediaFromCache = loadMediaFromCache;
  window.saveMediaToCache = saveMediaToCache;
  window.deleteMediaFromCache = deleteMediaFromCache;
  window.purgeMessageAndMediaFromCache = purgeMessageAndMediaFromCache;
  window.getChatScrollStateSync = getChatScrollStateSync;
  window.saveChatScrollStateSync = saveChatScrollStateSync;
  window.loadChatScrollState = loadChatScrollState;
  window.saveLocalCallLog = saveLocalCallLog;
  window.loadLocalCallLogs = loadLocalCallLogs;
  window.clearLocalCallLogs = clearLocalCallLogs;
}

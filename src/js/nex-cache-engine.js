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

const CACHE_DB_NAME = 'NEXCHATCacheEngineDB';
const CACHE_DB_VERSION = 1;
const MEDIA_CACHE_STORAGE = 'nexchat-media-cache-v1';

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
}

export function hideChatCacheBanner() {
  showChatCacheBanner('', 'warning', null);
}

export function getStoredSession() {
  try {
    const raw = localStorage.getItem('nexchat_session');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.uid) return parsed;
    }
    const uid = localStorage.getItem('auth_uid') || localStorage.getItem('myUID') || localStorage.getItem('last_active_chat_uid') || '';
    if (uid) {
      return {
        uid,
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

export function readChatsFromLocalCacheSync() {
  try {
    const raw = localStorage.getItem('nexchat_chats_cache');
    const parsed = safeJsonParse(raw, null);
    if (parsed && Array.isArray(parsed.contacts)) {
      return parsed;
    }
    if (Array.isArray(parsed)) {
      return { uid: getStoredSession()?.uid || '', contacts: parsed, groups: [], updatedAt: Date.now() };
    }
  } catch (_) {}
  return { uid: '', contacts: [], groups: [], updatedAt: 0 };
}

export async function loadChatsFromCacheStorage() {
  const syncData = readChatsFromLocalCacheSync();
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
        if (res && (Array.isArray(res.contacts) || Array.isArray(res.groups))) {
          resolve({
            uid: res.uid || '',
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
  const prev = readChatsFromLocalCacheSync();
  const payload = {
    key: 'nexchat_chats_cache',
    uid: uid || prev.uid || '',
    contacts: Array.isArray(contacts) ? sanitizeSerializable(contacts.slice(0, 60)) : (prev.contacts || []),
    groups: Array.isArray(groups) ? sanitizeSerializable(groups.slice(0, 40)) : (prev.groups || []),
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
    try {
      const tx = db.transaction(['messagesCache'], 'readwrite');
      tx.objectStore('messagesCache').put({
        chatId: String(chatId),
        messages: sanitized,
        updatedAt: Date.now()
      });
    } catch (_) {}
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
      const tx = db.transaction(['chatsCache', 'messagesCache', 'mediaBlobs'], 'readwrite');
      tx.objectStore('chatsCache').clear();
      tx.objectStore('messagesCache').clear();
      tx.objectStore('mediaBlobs').clear();
    } catch (_) {}
  }
  if (typeof caches !== 'undefined') {
    try { await caches.delete(MEDIA_CACHE_STORAGE); } catch (_) {}
  }
}

export function installNexCacheEngineGlobals() {
  if (typeof window === 'undefined') return;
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
    loadChatsFromCacheStorage,
    saveChatsToCacheStorage,
    loadMessagesFromCacheSync,
    loadMessagesFromCache,
    saveMessagesToCache,
    loadMediaFromCache,
    saveMediaToCache,
    resolveOrCacheMediaUrl,
    getOutboxQueue,
    enqueueOutboxMessage,
    removeOutboxMessage,
    clearSessionOnlyStorage,
    clearAllDataAndCaches
  };
  window.loadMessagesFromCache = loadMessagesFromCache;
  window.saveMessagesToCache = saveMessagesToCache;
  window.loadMediaFromCache = loadMediaFromCache;
  window.saveMediaToCache = saveMediaToCache;
}

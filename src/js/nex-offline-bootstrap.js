(function (global) {
  'use strict';
  if (global.__nexOfflineBootstrapLoaded && global.NexCacheEngine) {
    return;
  }
  global.__nexOfflineBootstrapLoaded = true;

  var CACHE_DB_NAME = 'NEXCHATCacheEngineDB';
  var CACHE_DB_VERSION = 2;
  var MEDIA_CACHE_STORAGE = 'nexchat-media-cache-v1';

  var _cacheDbPromise = null;
  var _memoryMediaUrlMap = new Map();
  var _inFlightMediaDownloads = new Map();

  function pruneLocalStorageForQuota(protectedKey) {
    try {
      var keysToDrop = [];
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k || k === protectedKey) continue;
        if (k.indexOf('nex_vcache_') === 0 || k.indexOf('nexchat_media_') === 0 || k.indexOf('nex_offline_analytics') === 0) {
          keysToDrop.push(k);
        }
      }
      keysToDrop.forEach(function (k) { try { localStorage.removeItem(k); } catch (_) {} });
      var msgKeys = [];
      for (var j = 0; j < localStorage.length; j++) {
        var mk = localStorage.key(j);
        if (!mk || mk === protectedKey) continue;
        if (mk.indexOf('nexchat_messages_') === 0 || mk.indexOf('chronex_history_') === 0 || mk.indexOf('nex_cached_contacts_') === 0) {
          msgKeys.push({ k: mk, len: (localStorage.getItem(mk) || '').length });
        }
      }
      msgKeys.sort(function (a, b) { return b.len - a.len; });
      msgKeys.slice(0, Math.ceil(msgKeys.length / 2)).forEach(function (item) {
        try { localStorage.removeItem(item.k); } catch (_) {}
      });
    } catch (_) {}
  }

  function stripLargeDataUris(val, depth) {
    var d = typeof depth === 'number' ? depth : 0;
    if (d > 5 || val == null) return val;
    if (typeof val === 'string') {
      if (val.indexOf('data:') === 0 && val.length > 2048) return '';
      return val;
    }
    if (Array.isArray(val)) {
      return val.map(function (x) { return stripLargeDataUris(x, d + 1); });
    }
    if (typeof val === 'object') {
      var copy = {};
      var keys = Object.keys(val);
      for (var i = 0; i < keys.length; i++) {
        copy[keys[i]] = stripLargeDataUris(val[keys[i]], d + 1);
      }
      return copy;
    }
    return val;
  }

  // Install global Quota-Safe localStorage.setItem & native /api Fetch Router
  if (typeof global !== 'undefined' && global.Storage && global.Storage.prototype && !global.__nexQuotaGuardInstalled) {
    global.__nexQuotaGuardInstalled = true;
    var origSetItem = global.Storage.prototype.setItem;
    global.Storage.prototype.setItem = function (key, value) {
      try {
        return origSetItem.call(this, key, value);
      } catch (err) {
        var msg = (err && (err.name + ' ' + err.message)) || '';
        if (msg.indexOf('QuotaExceeded') !== -1 || err?.code === 22 || err?.code === 1014 || msg.toLowerCase().indexOf('quota') !== -1) {
          if (this === global.localStorage) {
            pruneLocalStorageForQuota(key);
            try {
              var compactVal = String(value || '');
              if (compactVal.length > 65000 && (String(key).indexOf('nexchat_messages_') === 0 || String(key).indexOf('chronex_history_') === 0)) {
                var arr = JSON.parse(compactVal);
                if (Array.isArray(arr)) compactVal = JSON.stringify(stripLargeDataUris(arr.slice(-15)));
              }
              return origSetItem.call(this, key, compactVal);
            } catch (_) {
              return;
            }
          }
          return;
        }
        throw err;
      }
    };
  }

  if (typeof global !== 'undefined' && typeof global.fetch === 'function' && !global.__nexFetchGuardInstalled) {
    global.__nexFetchGuardInstalled = true;
    var origFetch = global.fetch.bind(global);
    global.fetch = function (input, init) {
      var reqUrl = typeof input === 'string' ? input : (input && input.url ? input.url : '');
      var resolvedInput = input;
      try {
        var host = (global.location && global.location.hostname ? String(global.location.hostname) : '').toLowerCase();
        var portNum = Number(global.location && global.location.port ? global.location.port : 0);
        var isFirebaseHosting = host.slice(-8) === '.web.app' || host.slice(-16) === '.firebaseapp.com';
        var isCapOrLocal = Boolean(
          (global.Capacitor && typeof global.Capacitor.isNativePlatform === 'function' && global.Capacitor.isNativePlatform()) ||
          (global.location && (global.location.protocol === 'capacitor:' || global.location.protocol === 'ionic:' || global.location.protocol === 'file:')) ||
          (host === '127.0.0.1' && portNum >= 18492 && portNum <= 18549) ||
          isFirebaseHosting
        );
        if (isCapOrLocal && typeof input === 'string' && input.indexOf('/api/') === 0) {
          reqUrl = 'https://nexchat-drab.vercel.app' + input;
          resolvedInput = reqUrl;
        }
      } catch (_) {}
      if (typeof navigator !== 'undefined' && navigator.onLine === false && typeof reqUrl === 'string' && (/^https?:\/\//i.test(reqUrl) || /^(?:\.?\/)?api(?:\/|\?|$)/i.test(reqUrl))) {
        return Promise.resolve(new Response(JSON.stringify({ offline: true, ok: false }), {
          status: 503,
          statusText: 'Offline',
          headers: { 'Content-Type': 'application/json' }
        }));
      }
      return origFetch(resolvedInput, init).catch(function (err) {
        if (typeof reqUrl === 'string' && (reqUrl.indexOf('/api/email-status') !== -1 || reqUrl.indexOf('/api/notify') !== -1 || reqUrl.indexOf('ipify.org') !== -1)) {
          return new Response(JSON.stringify({ offline: true, ok: false }), {
            status: 503,
            statusText: 'Network Unavailable',
            headers: { 'Content-Type': 'application/json' }
          });
        }
        throw err;
      });
    };
  }

  function safeJsonParse(raw, fallback) {
    if (!raw || typeof raw !== 'string') return fallback;
    try {
      return JSON.parse(raw);
    } catch (_) {
      return fallback;
    }
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function sanitizeSerializable(val, depth) {
    var d = typeof depth === 'number' ? depth : 0;
    if (d > 6 || val === undefined || typeof val === 'function') return undefined;
    if (val === null || typeof val !== 'object') return val;
    if (typeof val.toMillis === 'function') return val.toMillis();
    if (typeof val.toDate === 'function') return val.toDate().getTime();
    if (val instanceof Date) return val.getTime();
    if (Array.isArray(val)) {
      return val
        .map(function (item) { return sanitizeSerializable(item, d + 1); })
        .filter(function (x) { return x !== undefined; });
    }
    var out = {};
    var keys = Object.keys(val);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (k === '_docSnap') continue;
      var sv = sanitizeSerializable(val[k], d + 1);
      if (sv !== undefined) out[k] = sv;
    }
    return out;
  }

  function openCacheEngineDB() {
    if (_cacheDbPromise) return _cacheDbPromise;
    if (typeof indexedDB === 'undefined') return Promise.resolve(null);
    _cacheDbPromise = new Promise(function (resolve) {
      try {
        var req = indexedDB.open(CACHE_DB_NAME, CACHE_DB_VERSION);
        req.onupgradeneeded = function (ev) {
          var db = ev.target.result;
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
            var callStore = db.createObjectStore('callLogs', { keyPath: 'callId' });
            callStore.createIndex('timestamp', 'timestamp', { unique: false });
            callStore.createIndex('uid', 'uid', { unique: false });
          }
        };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { resolve(null); };
      } catch (_) {
        resolve(null);
      }
    });
    return _cacheDbPromise;
  }

  function showErrorConsoleBanner(msg, type, onClick) {
    if (typeof document === 'undefined') return;
    var el = document.getElementById('error-console');
    if (!el) return;
    var kind = type || 'error';
    if (!msg) {
      el.style.display = 'none';
      el.className = 'error-console-banner';
      el.innerHTML = '';
      el.onclick = null;
      return;
    }
    var icon = kind === 'success'
      ? 'fa-circle-check'
      : (kind === 'warning' ? 'fa-wifi' : 'fa-triangle-exclamation');
    el.className = 'error-console-banner is-visible ' + kind;
    el.style.display = 'flex';
    el.style.cursor = typeof onClick === 'function' ? 'pointer' : 'default';
    el.innerHTML = '<i class="fa-solid ' + icon + '"></i><div class="error-console-text"></div>';
    var textEl = el.querySelector('.error-console-text');
    if (textEl) textEl.textContent = String(msg);
    el.onclick = typeof onClick === 'function' ? onClick : null;
  }

  function hideErrorConsoleBanner() {
    showErrorConsoleBanner('', 'error', null);
  }

  function showChatCacheBanner(msg, type, onClick) {
    if (typeof document === 'undefined') return;
    var el = document.getElementById('chatCacheStatusBanner');
    if (!el) return;
    var kind = type || 'warning';
    if (!msg) {
      el.style.display = 'none';
      el.innerHTML = '';
      el.onclick = null;
      return;
    }
    el.style.display = 'flex';
    el.style.borderBottomColor = kind === 'error' ? 'rgba(239,68,68,0.45)' : 'rgba(245,158,11,0.4)';
    el.style.color = kind === 'error' ? '#fecaca' : '#fde68a';
    el.style.cursor = typeof onClick === 'function' ? 'pointer' : 'default';
    el.innerHTML = '<span style="display:inline-flex;align-items:center;gap:7px;"><i class="fa-solid fa-database"></i><span class="nex-cache-banner-text"></span></span>';
    var t = el.querySelector('.nex-cache-banner-text');
    if (t) t.textContent = String(msg);
    el.onclick = typeof onClick === 'function' ? onClick : null;
  }

  function hideChatCacheBanner() {
    showChatCacheBanner('', 'warning', null);
  }

  function isRealAuthUid(uid) {
    if (!uid || typeof uid !== 'string') return false;
    var trimmed = uid.trim();
    return Boolean(trimmed && trimmed !== 'cached_user' && trimmed !== 'null' && trimmed !== 'undefined' && trimmed !== 'guest' && trimmed !== 'local_device');
  }

  function getStoredSession() {
    try {
      var raw = localStorage.getItem('nexchat_session');
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && isRealAuthUid(parsed.uid)) return parsed;
      }
      var uidCandidates = [localStorage.getItem('auth_uid'), localStorage.getItem('myUID'), localStorage.getItem('last_active_chat_uid')];
      var uid = '';
      for (var i = 0; i < uidCandidates.length; i++) {
        if (isRealAuthUid(uidCandidates[i])) {
          uid = uidCandidates[i].trim();
          break;
        }
      }
      if (uid) {
        return {
          uid: uid,
          email: localStorage.getItem('auth_email') || '',
          name: localStorage.getItem('auth_name') || localStorage.getItem('myUsername') || '',
          username: localStorage.getItem('auth_username') || localStorage.getItem('myUsername') || '',
          avatar: localStorage.getItem('myProfilePic') || ''
        };
      }
    } catch (_) {}
    return null;
  }

  function saveSessionStorage(sessionData) {
    if (!sessionData || !sessionData.uid) return null;
    try {
      var payload = Object.assign({ loggedInAt: Date.now() }, sessionData);
      localStorage.setItem('nexchat_session', JSON.stringify(payload));
      return payload;
    } catch (_) {
      return null;
    }
  }

  function getLastSyncTime(chatId) {
    if (!chatId) return 0;
    try {
      var n = Number(localStorage.getItem('nexchat_last_sync_' + chatId) || '0');
      return Number.isFinite(n) && n > 0 ? n : 0;
    } catch (_) {
      return 0;
    }
  }

  function setLastSyncTime(chatId, ts) {
    if (!chatId) return 0;
    var val = Math.max(0, Math.round(Number(ts || Date.now()) || Date.now()));
    try {
      localStorage.setItem('nexchat_last_sync_' + chatId, String(val));
    } catch (_) {}
    return val;
  }

  function readChatsFromLocalCacheSync(expectedUid) {
    try {
      var sess = getStoredSession();
      var sessionUid = isRealAuthUid(expectedUid) ? expectedUid.trim() : (sess && isRealAuthUid(sess.uid) ? sess.uid.trim() : '');
      var raw = localStorage.getItem('nexchat_chats_cache');
      var parsed = safeJsonParse(raw, null);
      if (parsed && Array.isArray(parsed.contacts)) {
        var cacheUid = typeof parsed.uid === 'string' ? parsed.uid.trim() : '';
        var uidMatches = !isRealAuthUid(sessionUid) || !isRealAuthUid(cacheUid) || cacheUid === sessionUid;
        var hasGroups = Array.isArray(parsed.groups) && parsed.groups.length > 0;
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
        var legacyContacts = safeJsonParse(localStorage.getItem('nex_cached_contacts_' + sessionUid), []);
        var legacyGroups = safeJsonParse(localStorage.getItem('nex_cached_groups_' + sessionUid), []);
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

  function loadChatsFromCacheStorage(expectedUid) {
    var sess = getStoredSession();
    var sessionUid = isRealAuthUid(expectedUid) ? expectedUid.trim() : (sess && isRealAuthUid(sess.uid) ? sess.uid.trim() : '');
    var syncData = readChatsFromLocalCacheSync(sessionUid);
    if (syncData.contacts.length > 0 || syncData.groups.length > 0) {
      return Promise.resolve(syncData);
    }
    return openCacheEngineDB().then(function (db) {
      if (!db) return syncData;
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction(['chatsCache'], 'readonly');
          var req = tx.objectStore('chatsCache').get('nexchat_chats_cache');
          req.onsuccess = function () {
            var res = req.result;
            var resUid = res && typeof res.uid === 'string' ? res.uid.trim() : '';
            var uidMatches = !isRealAuthUid(sessionUid) || !isRealAuthUid(resUid) || resUid === sessionUid;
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
          req.onerror = function () { resolve(syncData); };
        } catch (_) {
          resolve(syncData);
        }
      });
    });
  }

  function saveChatsToCacheStorage(uid, contacts, groups) {
    var cleanUid = isRealAuthUid(uid) ? uid.trim() : '';
    var prev = readChatsFromLocalCacheSync(cleanUid);
    var sameOwner = !isRealAuthUid(cleanUid) || !isRealAuthUid(prev.uid) || prev.uid === cleanUid;
    var payload = {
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
    return openCacheEngineDB().then(function (db) {
      if (db) {
        try {
          var tx = db.transaction(['chatsCache'], 'readwrite');
          tx.objectStore('chatsCache').put(payload);
        } catch (_) {}
      }
      return payload;
    });
  }

  function loadMessagesFromCacheSync(chatId) {
    if (!chatId) return [];
    try {
      var raw = localStorage.getItem('nexchat_messages_' + chatId);
      var parsed = safeJsonParse(raw, null);
      if (Array.isArray(parsed)) return parsed;
    } catch (_) {}
    return [];
  }

  function loadMessagesFromCache(chatId) {
    if (!chatId) return [];
    return loadMessagesFromCacheSync(chatId);
  }

  function loadMessagesFromCacheStorage(chatId) {
    if (!chatId) return Promise.resolve([]);
    var local = loadMessagesFromCacheSync(chatId);
    return openCacheEngineDB().then(function (db) {
      if (!db) return local;
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction(['messagesCache'], 'readonly');
          var req = tx.objectStore('messagesCache').get(String(chatId));
          req.onsuccess = function () {
            var idbMsgs = (req.result && Array.isArray(req.result.messages)) ? req.result.messages : [];
            resolve(idbMsgs.length >= local.length && idbMsgs.length > 0 ? idbMsgs : local);
          };
          req.onerror = function () { resolve(local); };
        } catch (_) {
          resolve(local);
        }
      });
    });
  }

  function saveMessagesToCache(chatId, messages, maxIdbCount) {
    if (!chatId || !Array.isArray(messages)) return Promise.resolve([]);
    var cap = maxIdbCount === 'all' ? messages.length : Math.max(200, Number(maxIdbCount) || 10000);
    var sanitized = sanitizeSerializable(cap >= messages.length ? messages : messages.slice(-cap)) || [];
    var compactForLocal = stripLargeDataUris(sanitized.slice(-40));
    try {
      localStorage.setItem('nexchat_messages_' + chatId, JSON.stringify(compactForLocal));
    } catch (_) {
      try {
        localStorage.setItem('nexchat_messages_' + chatId, JSON.stringify(compactForLocal.slice(-15)));
      } catch (__) {}
    }
    return openCacheEngineDB().then(function (db) {
      if (!db) return sanitized;
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction(['messagesCache'], 'readwrite');
          tx.oncomplete = function () { resolve(sanitized); };
          tx.onerror = function () { resolve(sanitized); };
          tx.onabort = function () { resolve(sanitized); };
          tx.objectStore('messagesCache').put({
            chatId: String(chatId),
            messages: sanitized,
            updatedAt: Date.now()
          });
        } catch (_) {
          resolve(sanitized);
        }
      });
    });
  }

  function recordMediaManifestEntry(chatId, mediaId, meta) {
    if (!chatId || !mediaId) return;
    try {
      var key = 'nexchat_media_' + chatId;
      var existing = safeJsonParse(localStorage.getItem(key), {});
      var map = existing && typeof existing === 'object' ? existing : {};
      map[mediaId] = {
        mediaId: mediaId,
        fileName: meta.fileName || '',
        mimeType: meta.mimeType || '',
        size: meta.size || 0,
        cachedAt: Date.now()
      };
      localStorage.setItem(key, JSON.stringify(map));
    } catch (_) {}
  }

  function saveMediaToCache(mediaId, blob, meta) {
    if (!mediaId || !blob) return Promise.resolve(null);
    var opts = meta || {};
    var key = String(mediaId);
    var resolvedBlob = (typeof Blob !== 'undefined' && blob instanceof Blob)
      ? blob
      : new Blob([blob], { type: opts.mimeType || 'application/octet-stream' });

    var oldUrl = _memoryMediaUrlMap.get(key);
    if (oldUrl && oldUrl.indexOf('blob:') === 0) {
      try { URL.revokeObjectURL(oldUrl); } catch (_) {}
    }
    var objectUrl = URL.createObjectURL(resolvedBlob);
    _memoryMediaUrlMap.set(key, objectUrl);

    if (opts.chatId) {
      recordMediaManifestEntry(opts.chatId, key, {
        fileName: opts.fileName,
        mimeType: resolvedBlob.type || opts.mimeType,
        size: resolvedBlob.size
      });
    }

    return openCacheEngineDB().then(function (db) {
      if (db) {
        try {
          var tx = db.transaction(['mediaBlobs'], 'readwrite');
          tx.objectStore('mediaBlobs').put({
            mediaId: key,
            chatId: opts.chatId || '',
            fileName: opts.fileName || '',
            mimeType: resolvedBlob.type || opts.mimeType || '',
            blob: resolvedBlob,
            remoteUrl: opts.remoteUrl || '',
            cachedAt: Date.now()
          });
        } catch (_) {}
      }
      if (typeof caches !== 'undefined' && opts.remoteUrl && /^https?:\/\//i.test(opts.remoteUrl)) {
        return caches.open(MEDIA_CACHE_STORAGE).then(function (cs) {
          return cs.put(opts.remoteUrl, new Response(resolvedBlob, {
            headers: { 'Content-Type': resolvedBlob.type || opts.mimeType || 'application/octet-stream' }
          }));
        }).catch(function () {}).then(function () {
          return { mediaId: key, blob: resolvedBlob, url: objectUrl, mimeType: resolvedBlob.type, size: resolvedBlob.size };
        });
      }
      return { mediaId: key, blob: resolvedBlob, url: objectUrl, mimeType: resolvedBlob.type, size: resolvedBlob.size };
    });
  }

  function loadMediaFromCache(mediaId, remoteUrl) {
    if (!mediaId && !remoteUrl) return Promise.resolve(null);
    var key = String(mediaId || remoteUrl);
    return openCacheEngineDB().then(function (db) {
      if (!db) return null;
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction(['mediaBlobs'], 'readonly');
          var req = tx.objectStore('mediaBlobs').get(key);
          req.onsuccess = function () { resolve(req.result || null); };
          req.onerror = function () { resolve(null); };
        } catch (_) {
          resolve(null);
        }
      });
    }).then(function (idbHit) {
      if (idbHit && idbHit.blob) {
        var existingUrl = _memoryMediaUrlMap.get(key);
        var url = existingUrl || URL.createObjectURL(idbHit.blob);
        _memoryMediaUrlMap.set(key, url);
        return {
          mediaId: key,
          blob: idbHit.blob,
          url: url,
          mimeType: idbHit.mimeType || idbHit.blob.type,
          fileName: idbHit.fileName || '',
          size: idbHit.blob.size,
          cached: true
        };
      }
      if (_memoryMediaUrlMap.has(key)) {
        return { mediaId: key, url: _memoryMediaUrlMap.get(key), cached: true };
      }
      if (typeof caches !== 'undefined' && remoteUrl && /^https?:\/\//i.test(remoteUrl)) {
        return caches.open(MEDIA_CACHE_STORAGE).then(function (cs) {
          return cs.match(remoteUrl);
        }).then(function (match) {
          if (!match) return null;
          return match.blob().then(function (blob) {
            if (!blob || !blob.size) return null;
            var url = URL.createObjectURL(blob);
            _memoryMediaUrlMap.set(key, url);
            return { mediaId: key, blob: blob, url: url, mimeType: blob.type, size: blob.size, cached: true };
          });
        }).catch(function () { return null; });
      }
      return null;
    });
  }

  function resolveOrCacheMediaUrl(mediaId, remoteUrl, meta) {
    var rUrl = typeof remoteUrl === 'string' ? remoteUrl : mediaId;
    var opts = (typeof remoteUrl === 'object' && remoteUrl !== null) ? remoteUrl : (meta || {});
    var key = String(mediaId || rUrl || '');
    if (!key) return Promise.resolve(rUrl || '');
    return loadMediaFromCache(key, rUrl).then(function (cached) {
      if (cached && cached.url) return cached.url;
      if (!rUrl || rUrl.indexOf('data:') === 0 || rUrl.indexOf('blob:') === 0 || rUrl.indexOf('/') === 0) {
        return rUrl || '';
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return '';
      }
      if (_inFlightMediaDownloads.has(key)) {
        return _inFlightMediaDownloads.get(key);
      }
      var p = fetch(rUrl, { mode: 'cors' })
        .then(function (resp) {
          if (!resp.ok) return rUrl;
          return resp.blob().then(function (blob) {
            if (!blob || !blob.size || blob.size > 25 * 1024 * 1024) return rUrl;
            var mergedMeta = Object.assign({}, opts, { remoteUrl: rUrl });
            return saveMediaToCache(key, blob, mergedMeta).then(function (saved) {
              return (saved && saved.url) ? saved.url : rUrl;
            });
          });
        })
        .catch(function () { return rUrl; })
        .finally(function () { _inFlightMediaDownloads.delete(key); });
      _inFlightMediaDownloads.set(key, p);
      return p;
    });
  }

  function getOutboxQueue() {
    try {
      var parsed = safeJsonParse(localStorage.getItem('nexchat_outbox'), []);
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function setOutboxQueue(items) {
    try {
      localStorage.setItem('nexchat_outbox', JSON.stringify(Array.isArray(items) ? items.slice(-100) : []));
    } catch (_) {}
  }

  function enqueueOutboxMessage(entry) {
    if (!entry) return [];
    var queue = getOutboxQueue();
    var clientMsgId = entry.clientMsgId || ('outbox_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7));
    var idx = -1;
    for (var i = 0; i < queue.length; i++) {
      if (queue[i] && queue[i].clientMsgId === clientMsgId) {
        idx = i;
        break;
      }
    }
    var record = sanitizeSerializable(Object.assign({}, entry, {
      clientMsgId: clientMsgId,
      queuedAt: entry.queuedAt || Date.now()
    }));
    if (idx >= 0) queue[idx] = record;
    else queue.push(record);
    setOutboxQueue(queue);
    return queue;
  }

  function removeOutboxMessage(clientMsgId) {
    if (!clientMsgId) return;
    setOutboxQueue(getOutboxQueue().filter(function (q) { return q && q.clientMsgId !== clientMsgId; }));
  }

  function clearSessionOnlyStorage() {
    ['nexchat_session', 'auth_uid', 'myUID', 'currentUser', 'nexchat_linked_session', 'last_active_chat_uid'].forEach(function (k) {
      try { localStorage.removeItem(k); } catch (_) {}
    });
  }

  function clearAllDataAndCaches() {
    try {
      sessionStorage.clear();
      var preservedSettings = localStorage.getItem('nexchat_settings');
      var preservedSb = localStorage.getItem('nexchat_supabase_config');
      localStorage.clear();
      if (preservedSettings) localStorage.setItem('nexchat_settings', preservedSettings);
      if (preservedSb) localStorage.setItem('nexchat_supabase_config', preservedSb);
    } catch (_) {}
    try {
      _memoryMediaUrlMap.forEach(function (u) {
        if (u && u.indexOf('blob:') === 0) {
          try { URL.revokeObjectURL(u); } catch (_) {}
        }
      });
      _memoryMediaUrlMap.clear();
    } catch (_) {}
    return openCacheEngineDB().then(function (db) {
      if (db) {
        try {
          var tx = db.transaction(['chatsCache', 'messagesCache', 'mediaBlobs'], 'readwrite');
          tx.objectStore('chatsCache').clear();
          tx.objectStore('messagesCache').clear();
          tx.objectStore('mediaBlobs').clear();
        } catch (_) {}
      }
      if (typeof caches !== 'undefined') {
        return caches.delete(MEDIA_CACHE_STORAGE).catch(function () {});
      }
      return undefined;
    });
  }

  function formatShortTime(ts) {
    if (!ts) return '';
    var d = new Date(ts);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  var _offlineIdbHydratePromise = null;

  function _applyChatsBundleToDOM(bundle) {
    if (typeof document === 'undefined' || !bundle) return false;
    var contactList = document.getElementById('contactList');
    if (!contactList) return false;
    var contacts = Array.isArray(bundle.contacts) ? bundle.contacts : [];
    var groups = Array.isArray(bundle.groups) ? bundle.groups : [];
    if (contacts.length === 0 && groups.length === 0) return false;

    var listView = document.getElementById('chatListView');
    if (listView && (!global.currentChatUser) && global.getComputedStyle(listView).display === 'none') {
      listView.style.display = 'flex';
    }

    var emptyState = document.getElementById('emptyChatState');
    if (emptyState) emptyState.remove();

    var chronexEl = contactList.querySelector('li[data-chat-id="chronex-ai"]');
    var nexVaultEl = contactList.querySelector('li[data-chat-id="nexvault"]');
    var frag = document.createDocumentFragment();
    if (chronexEl) frag.appendChild(chronexEl);
    if (nexVaultEl) frag.appendChild(nexVaultEl);

    contacts.forEach(function (c) {
      if (!c || !c.uid || c.uid === 'chronex-ai' || c.uid === 'nexvault') return;
      var existingDirect = contactList.querySelector('li[data-chat-id="' + c.uid + '"]');
      if (existingDirect) {
        frag.appendChild(existingDirect);
        return;
      }
      var picUrl = c.pic || c.profilePic || 'logo.jpg';
      var li = document.createElement('li');
      li.className = 'chat-list-item chat-item';
      li.setAttribute('data-chat-id', c.uid);
      li.setAttribute('data-chat-type', 'direct');
      li.setAttribute('data-name', c.name || c.username || 'User');
      li.setAttribute('data-pic', picUrl);
      var name = c.name || c.username || 'User';
      var preview = (c.latestMsg && c.latestMsg.text) || c.latestMsgText || c.lastMessage || 'Tap to view messages';
      var tStr = formatShortTime(c.latestTime);
      var unread = Number(c.unreadCount || 0);
      li.innerHTML =
        '<div class="chat-avatar-container" style="position:relative;">' +
          '<img class="chat-avatar" src="' + escapeHtml(picUrl) + '" alt="">' +
        '</div>' +
        '<div class="chat-item-content' + (unread > 0 ? ' unread' : '') + '">' +
          '<div class="chat-item-header"><span class="chat-name">' + escapeHtml(name) + '</span></div>' +
          '<p class="chat-preview">' + escapeHtml(preview) + '</p>' +
        '</div>' +
        '<div class="chat-time-container">' +
          '<span class="chat-item-time">' + escapeHtml(tStr) + '</span>' +
          (unread > 0 ? '<span class="unread-badge">' + unread + '</span>' : '') +
        '</div>';
      frag.appendChild(li);
    });

    groups.forEach(function (g) {
      if (!g || !g.id) return;
      var li = document.createElement('li');
      li.className = 'chat-list-item chat-item group-item';
      li.setAttribute('data-chat-id', g.id);
      li.setAttribute('data-chat-type', 'group');
      li.setAttribute('data-name', g.name || 'Group');
      li.innerHTML =
        '<div class="chat-avatar-container" style="position:relative;">' +
          '<img class="chat-avatar group-avatar" src="' + escapeHtml(g.profilePic || 'logo.jpg') + '" alt="">' +
        '</div>' +
        '<div class="chat-item-content">' +
          '<div class="chat-item-header"><span class="chat-name">' + escapeHtml(g.name || 'Group') + '</span></div>' +
          '<p class="chat-preview"><span class="preview-text">' + escapeHtml(g.lastMessage || 'Group') + '</span></p>' +
        '</div>' +
        '<div class="chat-time-container">' +
          '<span class="chat-item-time">' + escapeHtml(formatShortTime(g.lastMessageTimeMs || g.lastMessageTime)) + '</span>' +
        '</div>';
      frag.appendChild(li);
    });

    contactList.querySelectorAll('li[data-local-chat="true"]').forEach(function (localLi) {
      var lid = localLi.getAttribute('data-chat-id');
      if (lid && !frag.querySelector('li[data-chat-id="' + lid + '"]')) {
        frag.appendChild(localLi);
      }
    });

    if (isRealAuthUid(bundle.uid) && !contactList.dataset.ownerUid) {
      contactList.dataset.ownerUid = bundle.uid;
    }
    contactList.replaceChildren(frag);
    return true;
  }

  function fallbackRenderChatsFromCache() {
    if (typeof document === 'undefined') return false;
    var contactList = document.getElementById('contactList');
    if (!contactList) return false;
    var bundle = readChatsFromLocalCacheSync();
    var contacts = bundle.contacts || [];
    var groups = bundle.groups || [];
    if (contacts.length === 0 && groups.length === 0) {
      if (!_offlineIdbHydratePromise) {
        _offlineIdbHydratePromise = loadChatsFromCacheStorage().then(function (idbBundle) {
          var hasIdbData = Boolean(idbBundle && ((idbBundle.contacts && idbBundle.contacts.length > 0) || (idbBundle.groups && idbBundle.groups.length > 0)));
          if (!hasIdbData) return false;
          try {
            if (!localStorage.getItem('nexchat_chats_cache')) {
              localStorage.setItem('nexchat_chats_cache', JSON.stringify(idbBundle));
            }
          } catch (_) {}
          var listNow = document.getElementById('contactList');
          if (listNow && !listNow.querySelector('li[data-bound-direct="true"]')) {
            return _applyChatsBundleToDOM(idbBundle);
          }
          return true;
        }).catch(function () {
          return false;
        }).finally(function () {
          _offlineIdbHydratePromise = null;
        });
      }
      return false;
    }
    return _applyChatsBundleToDOM(bundle);
  }

  function fallbackOpenCachedChat(chatId, chatName, chatPic, chatType) {
    if (!chatId || typeof document === 'undefined') return Promise.resolve();
    global.currentChatUser = chatId;
    global.currentChatName = chatName || 'Cached Chat';
    global.currentChatType = chatType || 'direct';

    var isMobile = global.innerWidth <= 899 || document.body.classList.contains('mobile-preview');
    var listView = document.getElementById('chatListView');
    var detailView = document.getElementById('chatDetailView');
    var chatMain = document.querySelector('.chat-main');
    var welcomePanel = document.getElementById('chatWelcomePanel');
    var app = document.querySelector('.app');
    if (isMobile && listView) {
      listView.style.setProperty('display', 'none', 'important');
    } else if (listView) {
      listView.classList.remove('hidden');
      listView.style.setProperty('display', 'flex', 'important');
    }
    if (chatMain) {
      chatMain.style.setProperty('display', 'flex', 'important');
      chatMain.dataset.layout = 'conversation';
    }
    if (app) {
      app.dataset.activeSection = 'chats';
      app.dataset.subview = 'conversation';
    }
    document.body.classList.add('in-conversation');
    if (welcomePanel) welcomePanel.style.setProperty('display', 'none', 'important');
    if (detailView) detailView.style.setProperty('display', 'flex', 'important');

    var headerNameEl = document.getElementById('chatName');
    if (headerNameEl) headerNameEl.textContent = chatName || 'Cached Chat';
    var legacyHeaderNameEl = document.getElementById('activeChatName');
    if (legacyHeaderNameEl) legacyHeaderNameEl.textContent = chatName || 'Cached Chat';
    var statusTextEl = document.getElementById('statusText');
    if (statusTextEl && !statusTextEl.textContent.trim()) {
      statusTextEl.textContent = (typeof navigator !== 'undefined' && !navigator.onLine) ? 'offline' : 'online';
    }
    var chatPicEl = document.getElementById('chatProfilePic');
    if (chatPicEl && chatPic) chatPicEl.src = chatPic;
    var activeHdr = document.getElementById('activeChatHeader');
    if (activeHdr) activeHdr.style.display = 'flex';

    showChatCacheBanner(
      (typeof navigator !== 'undefined' && !navigator.onLine)
        ? 'Offline - showing cached messages'
        : 'Showing cached messages',
      'warning'
    );

    var messagesDiv = document.getElementById('messages-area');
    if (!messagesDiv) return Promise.resolve();

    var sess = getStoredSession();
    var selfUid = global.myUID || (sess && sess.uid) || '';
    return loadMessagesFromCacheStorage(chatId).then(function (msgs) {
      var list = Array.isArray(msgs) ? msgs : [];
      messagesDiv.innerHTML = '';
      if (list.length === 0) {
        messagesDiv.innerHTML = '<div class="empty-state"><p>No cached messages yet</p></div>';
        return;
      }
      var frag = document.createDocumentFragment();
      list.forEach(function (m) {
        var isOwn = Boolean(selfUid && (m.from === selfUid || m.senderId === selfUid));
        var wrap = document.createElement('div');
        wrap.className = 'message-wrapper ' + (isOwn ? 'sent' : 'received');
        wrap.style.cssText = 'display:flex;justify-content:' + (isOwn ? 'flex-end' : 'flex-start') + ';margin:6px 0;padding:0;';
        var bubble = document.createElement('div');
        bubble.className = 'message-bubble ' + (isOwn ? 'sent' : 'received');
        bubble.style.cssText = 'display:flex;flex-direction:column;padding:7px 11px;border-radius:14px;max-width:75%;';
        var p = document.createElement('div');
        p.className = 'message-text';
        p.textContent = m.text || (m.attachment ? (m.attachment.fileName || '[Attachment]') : '');
        bubble.appendChild(p);
        wrap.appendChild(bubble);
        frag.appendChild(wrap);
      });
      messagesDiv.appendChild(frag);
      messagesDiv.scrollTop = messagesDiv.scrollHeight;
    });
  }

  function deleteMediaFromCache(mediaId, remoteUrl) {
    var keys = [mediaId, remoteUrl].filter(Boolean).map(String);
    keys.forEach(function (k) {
      var u = _memoryMediaUrlMap.get(k);
      if (u && u.indexOf('blob:') === 0) { try { URL.revokeObjectURL(u); } catch (_) {} }
      _memoryMediaUrlMap.delete(k);
    });
    openCacheEngineDB().then(function (db) {
      if (!db) return;
      try {
        var tx = db.transaction(['mediaBlobs'], 'readwrite');
        var store = tx.objectStore('mediaBlobs');
        keys.forEach(function (k) { try { store.delete(k); } catch (_) {} });
      } catch (_) {}
    });
  }

  function getChatScrollStateSync(chatId) {
    if (!chatId) return null;
    try {
      var raw = localStorage.getItem('nexchat_scroll_' + chatId);
      var parsed = raw ? JSON.parse(raw) : null;
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch (_) {
      return null;
    }
  }

  function saveChatScrollStateSync(chatId, state) {
    if (!chatId || !state || typeof state !== 'object') return null;
    var record = {
      chatId: String(chatId),
      lastReadMessageId: String(state.lastReadMessageId || ''),
      scrollOffset: Math.max(0, Number(state.scrollOffset) || 0),
      distFromBottom: Math.max(0, Number(state.distFromBottom) || 0),
      atBottom: Boolean(state.atBottom),
      unreadCount: Math.max(0, Number(state.unreadCount) || 0),
      updatedAt: Date.now()
    };
    try { localStorage.setItem('nexchat_scroll_' + chatId, JSON.stringify(record)); } catch (_) {}
    openCacheEngineDB().then(function (db) {
      if (!db) return;
      try {
        var tx = db.transaction(['scrollState'], 'readwrite');
        tx.objectStore('scrollState').put(record);
      } catch (_) {}
    });
    return record;
  }

  function loadLocalCallLogs(uid, opts) {
    var owner = String(uid || (getStoredSession() && getStoredSession().uid) || 'local_device');
    var lim = Math.max(1, Number(opts && opts.limit) || 100);
    var off = Math.max(0, Number(opts && opts.offset) || 0);
    return openCacheEngineDB().then(function (db) {
      if (!db) return [];
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction(['callLogs'], 'readonly');
          var req = tx.objectStore('callLogs').getAll();
          req.onsuccess = function () {
            var rows = Array.isArray(req.result) ? req.result : [];
            resolve(rows.filter(function (r) { return !owner || r.uid === owner || r.uid === 'local_device'; }));
          };
          req.onerror = function () { resolve([]); };
        } catch (_) { resolve([]); }
      });
    }).then(function (all) {
      if (!all.length) {
        try { all = JSON.parse(localStorage.getItem('nexchat_call_logs_' + owner) || '[]') || []; } catch (_) { all = []; }
      }
      all.sort(function (a, b) { return (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0); });
      var slice = all.slice(off, off + lim);
      return { items: slice, total: all.length, hasMore: off + slice.length < all.length };
    });
  }

  function installGlobals() {
    global.NEX_BACKUP_ENABLED = false;
    global.NexCacheEngine = {
      openCacheEngineDB: openCacheEngineDB,
      showErrorConsoleBanner: showErrorConsoleBanner,
      hideErrorConsoleBanner: hideErrorConsoleBanner,
      showChatCacheBanner: showChatCacheBanner,
      hideChatCacheBanner: hideChatCacheBanner,
      getStoredSession: getStoredSession,
      saveSessionStorage: saveSessionStorage,
      getLastSyncTime: getLastSyncTime,
      setLastSyncTime: setLastSyncTime,
      readChatsFromLocalCacheSync: readChatsFromLocalCacheSync,
      loadChatsFromCacheSync: readChatsFromLocalCacheSync,
      loadChatsFromCacheStorage: loadChatsFromCacheStorage,
      saveChatsToCacheStorage: saveChatsToCacheStorage,
      loadMessagesFromCacheSync: loadMessagesFromCacheSync,
      loadMessagesFromCache: loadMessagesFromCache,
      loadMessagesFromCacheStorage: loadMessagesFromCacheStorage,
      saveMessagesToCache: saveMessagesToCache,
      loadMediaFromCache: loadMediaFromCache,
      saveMediaToCache: saveMediaToCache,
      resolveOrCacheMediaUrl: resolveOrCacheMediaUrl,
      deleteMediaFromCache: deleteMediaFromCache,
      getChatScrollStateSync: getChatScrollStateSync,
      saveChatScrollStateSync: saveChatScrollStateSync,
      loadLocalCallLogs: loadLocalCallLogs,
      getOutboxQueue: getOutboxQueue,
      setOutboxQueue: setOutboxQueue,
      enqueueOutboxMessage: enqueueOutboxMessage,
      removeOutboxMessage: removeOutboxMessage,
      clearSessionOnlyStorage: clearSessionOnlyStorage,
      clearAllDataAndCaches: clearAllDataAndCaches
    };
    global.openCacheEngineDB = openCacheEngineDB;
    global.showErrorConsoleBanner = showErrorConsoleBanner;
    global.hideErrorConsoleBanner = hideErrorConsoleBanner;
    global.showChatCacheBanner = showChatCacheBanner;
    global.hideChatCacheBanner = hideChatCacheBanner;
    global.getStoredSession = getStoredSession;
    global.saveSessionStorage = saveSessionStorage;
    global.getLastSyncTime = getLastSyncTime;
    global.setLastSyncTime = setLastSyncTime;
    global.loadChatsFromCacheStorage = loadChatsFromCacheStorage;
    global.saveChatsToCacheStorage = saveChatsToCacheStorage;
    global.loadMessagesFromCacheSync = loadMessagesFromCacheSync;
    global.loadMessagesFromCache = loadMessagesFromCache;
    global.loadMessagesFromCacheStorage = loadMessagesFromCacheStorage;
    global.saveMessagesToCache = saveMessagesToCache;
    global.loadMediaFromCache = loadMediaFromCache;
    global.saveMediaToCache = saveMediaToCache;
    global.resolveOrCacheMediaUrl = resolveOrCacheMediaUrl;
    global.deleteMediaFromCache = deleteMediaFromCache;
    global.getChatScrollStateSync = getChatScrollStateSync;
    global.saveChatScrollStateSync = saveChatScrollStateSync;
    global.loadLocalCallLogs = loadLocalCallLogs;
    global.getOutboxQueue = getOutboxQueue;
    global.enqueueOutboxMessage = enqueueOutboxMessage;
    global.removeOutboxMessage = removeOutboxMessage;
    global.clearSessionOnlyStorage = clearSessionOnlyStorage;
    global.clearAllDataAndCaches = clearAllDataAndCaches;

    if (typeof global.loadChatsFromCache !== 'function') {
      global.loadChatsFromCache = fallbackRenderChatsFromCache;
    }
    if (typeof global.openChat !== 'function') {
      global.openChat = fallbackOpenCachedChat;
    }
    if (typeof global.loadCallHistory !== 'function') {
      global.loadCallHistory = function () {
        var feed = document.getElementById('callHistoryFeed');
        if (!feed) return Promise.resolve();
        var sess = getStoredSession();
        return loadLocalCallLogs(sess && sess.uid, { limit: 100, offset: 0 }).then(function (res) {
          var items = res && res.items ? res.items : [];
          if (!items.length) {
            feed.innerHTML = '<div style="text-align:center;padding:60px 20px;color:#888;"><p>No Recent Calls</p></div>';
            return;
          }
          feed.innerHTML = items.map(function (c) {
            return '<div class="call-history-item" data-call-id="' + escapeHtml(c.callId) + '"><div class="call-info-col"><div class="call-contact-name">' + escapeHtml(c.contactName || c.contactId) + '</div><div class="call-status-line">' + escapeHtml(c.type || 'voice') + ' • ' + escapeHtml(c.status || 'completed') + '</div></div></div>';
          }).join('');
        });
      };
    }
    if (typeof global.syncNewMessagesFromFirebase !== 'function') {
      global.syncNewMessagesFromFirebase = function (chatId) {
        return loadMessagesFromCacheStorage(chatId);
      };
    }
  }

  installGlobals();

  function runOfflineBootHydration() {
    if (!global.__nexChatMainBooted) {
      var hasList = fallbackRenderChatsFromCache();
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        showErrorConsoleBanner(
          hasList ? 'No connection - showing cached chats' : 'No connection - cached storage ready',
          'warning'
        );
      }
    }
    var contactList = document.getElementById('contactList');
    if (contactList && !contactList.dataset.offlineFallbackBound) {
      contactList.dataset.offlineFallbackBound = 'true';
      contactList.addEventListener('click', function (ev) {
        if (global.__nexChatMainBooted) return;
        var li = ev.target && ev.target.closest ? ev.target.closest('li[data-chat-id]') : null;
        if (!li) return;
        var id = li.getAttribute('data-chat-id');
        if (!id) return;
        fallbackOpenCachedChat(
          id,
          li.getAttribute('data-name') || 'Chat',
          li.getAttribute('data-pic') || 'logo.jpg',
          li.getAttribute('data-chat-type') || 'direct'
        );
      });
    }
  }

  if (typeof document !== 'undefined') {
    if (document.getElementById('contactList')) {
      runOfflineBootHydration();
    } else if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', runOfflineBootHydration);
    } else {
      runOfflineBootHydration();
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);

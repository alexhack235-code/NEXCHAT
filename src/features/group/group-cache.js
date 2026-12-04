import { openDB } from 'https://cdn.jsdelivr.net/npm/idb@8/+esm';

/**
 * GroupCache - IndexedDB persistent cache for group messages and metadata
 */

const DB_NAME = 'NEXCHAT_GroupCache';
const DB_VERSION = 1;

let dbPromise = null;

/**
 * Initializes the IndexedDB database
 * @returns {Promise<import('idb').IDBPDatabase>}
 */
export async function initCache() {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('messages')) {
          const messageStore = db.createObjectStore('messages', { keyPath: 'id' });
          messageStore.createIndex('groupId_timestamp', ['groupId', 'timestamp']);
        }
        if (!db.objectStoreNames.contains('groups')) {
          db.createObjectStore('groups', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('userProfiles')) {
          db.createObjectStore('userProfiles', { keyPath: 'uid' });
        }
      },
    });
  }
  return dbPromise;
}

/**
 * Converts Firestore Timestamp / Date / ISO string / number into finite epoch ms.
 * @param {*} ts
 * @param {number|null} [fallback=null]
 * @returns {number|null}
 */
export function toNumericTimestamp(ts, fallback = null) {
  if (typeof ts === 'number' && Number.isFinite(ts)) return ts;
  if (!ts) return fallback;
  try {
    if (typeof ts.toMillis === 'function') {
      const ms = ts.toMillis();
      return Number.isFinite(ms) ? ms : fallback;
    }
    if (typeof ts.toDate === 'function') {
      const ms = ts.toDate().getTime();
      return Number.isFinite(ms) ? ms : fallback;
    }
    if (ts instanceof Date) {
      const ms = ts.getTime();
      return Number.isFinite(ms) ? ms : fallback;
    }
    if (typeof ts === 'object') {
      const sec = typeof ts.seconds === 'number' ? ts.seconds : ts._seconds;
      const nsec = typeof ts.nanoseconds === 'number' ? ts.nanoseconds : (ts._nanoseconds || 0);
      if (typeof sec === 'number' && Number.isFinite(sec)) {
        return Math.floor(sec * 1000 + nsec / 1e6);
      }
    }
    if (typeof ts === 'string') {
      const parsed = Date.parse(ts);
      if (Number.isFinite(parsed)) return parsed;
    }
  } catch (_) {}
  return fallback;
}

/**
 * Strips non-cloneable Firestore references/functions and converts Timestamps to epoch ms
 * so IndexedDB structured clone & numeric index bounds work reliably.
 * @param {*} value
 * @returns {*}
 */
function sanitizeForIdb(value, seen = new WeakSet()) {
  if (value === null || value === undefined) return value;
  const t = typeof value;
  if (t === 'string' || t === 'number' || t === 'boolean') return value;
  if (t === 'function' || t === 'symbol' || t === 'bigint') return undefined;

  const tsMs = toNumericTimestamp(value, null);
  if (tsMs !== null && (value instanceof Date || typeof value.toMillis === 'function' || typeof value.toDate === 'function' || (typeof value === 'object' && ('seconds' in value || '_seconds' in value)))) {
    return tsMs;
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeForIdb(item, seen)).filter((v) => v !== undefined);
  }

  if (t === 'object') {
    if (seen.has(value)) return undefined;
    seen.add(value);
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (k === '_docSnap' || k === '_optimistic' || k === '_pending') continue;
      const clean = sanitizeForIdb(v, seen);
      if (clean !== undefined) {
        out[k] = clean;
      }
    }
    return out;
  }

  return undefined;
}

/**
 * Caches an array of messages
 * @param {string} groupId 
 * @param {Array<Object>} messages 
 */
export async function cacheMessages(groupId, messages) {
  if (!groupId || !Array.isArray(messages) || messages.length === 0) return;
  try {
    const db = await initCache();
    const tx = db.transaction('messages', 'readwrite');
    const now = Date.now();
    for (const msg of messages) {
      if (msg && msg.id && !msg._optimistic && !msg._pending) {
        const clean = sanitizeForIdb(msg) || {};
        clean.id = String(msg.id);
        clean.groupId = String(groupId);
        clean.timestamp = toNumericTimestamp(msg.timestamp, now);
        tx.store.put(clean);
      }
    }
    await tx.done;
  } catch (err) {
    console.warn('[GroupCache] cacheMessages notice:', err?.message || err);
  }
}

/**
 * Retrieves cached messages for a group
 * @param {string} groupId 
 * @param {number} [limit=50] 
 * @returns {Promise<Array<Object>>}
 */
export async function getCachedMessages(groupId, limit = 50) {
  if (!groupId) return [];
  try {
    const db = await initCache();
    const index = db.transaction('messages').store.index('groupId_timestamp');

    // Numeric epoch bounds match all normalized cached timestamps for this groupId
    const range = IDBKeyRange.bound([String(groupId), 0], [String(groupId), Infinity]);

    let cursor = await index.openCursor(range, 'prev'); // Ordered by timestamp desc
    const messages = [];

    while (cursor && messages.length < limit) {
      messages.push(cursor.value);
      cursor = await cursor.continue();
    }

    return messages.reverse(); // Return in chronological order
  } catch (err) {
    console.warn('[GroupCache] getCachedMessages notice:', err?.message || err);
    return [];
  }
}

/**
 * Gets the oldest cached timestamp for a group
 * @param {string} groupId 
 * @returns {Promise<number|null>}
 */
export async function getOldestCachedTimestamp(groupId) {
  if (!groupId) return null;
  try {
    const db = await initCache();
    const index = db.transaction('messages').store.index('groupId_timestamp');
    const range = IDBKeyRange.bound([String(groupId), 0], [String(groupId), Infinity]);
    const cursor = await index.openCursor(range, 'next'); // Ascending order to get oldest

    if (cursor) {
      return toNumericTimestamp(cursor.value?.timestamp, null);
    }
  } catch (_) {}
  return null;
}

/**
 * Caches group metadata
 * @param {Object} groupData 
 */
export async function cacheGroup(groupData, maybeGroupData = null) {
  let normalized = groupData;
  if (typeof groupData === 'string' && maybeGroupData && typeof maybeGroupData === 'object') {
    normalized = { id: groupData, ...maybeGroupData };
  }
  if (!normalized || typeof normalized !== 'object' || !normalized.id) return;
  try {
    const db = await initCache();
    const clean = sanitizeForIdb(normalized);
    if (clean && clean.id) {
      clean._cachedAt = Date.now();
      await db.put('groups', clean);
    }
  } catch (err) {
    console.warn('[GroupCache] cacheGroup notice:', err?.message || err);
  }
}

/**
 * Retrieves cached group metadata
 * @param {string} groupId 
 * @returns {Promise<Object|null>}
 */
export async function getCachedGroup(groupId) {
  if (!groupId) return null;
  try {
    const db = await initCache();
    return (await db.get('groups', String(groupId))) || null;
  } catch (_) {
    return null;
  }
}

/**
 * Caches a user profile
 * @param {string} uid 
 * @param {Object} profile 
 */
export async function cacheUserProfile(uid, profile) {
  if (!uid || !profile) return;
  try {
    const db = await initCache();
    const clean = sanitizeForIdb(profile) || {};
    clean.uid = String(uid);
    await db.put('userProfiles', clean);
  } catch (_) {}
}

/**
 * Retrieves a cached user profile
 * @param {string} uid 
 * @returns {Promise<Object|null>}
 */
export async function getCachedUserProfile(uid) {
  if (!uid) return null;
  try {
    const db = await initCache();
    return (await db.get('userProfiles', String(uid))) || null;
  } catch (_) {
    return null;
  }
}

/**
 * Retrieves multiple cached user profiles
 * @param {Array<string>} uids 
 * @returns {Promise<Map<string, Object>>}
 */
export async function getCachedUserProfiles(uids) {
  const result = new Map();
  if (!Array.isArray(uids) || uids.length === 0) return result;

  try {
    const db = await initCache();
    const tx = db.transaction('userProfiles', 'readonly');

    await Promise.all(uids.map(async (uid) => {
      if (!uid) return;
      const profile = await tx.store.get(String(uid));
      if (profile) {
        result.set(String(uid), profile);
      }
    }));
  } catch (_) {}

  return result;
}

/**
 * Deletes messages older than maxAgeDays
 * @param {number} [maxAgeDays=30] 
 */
export async function pruneOldMessages(maxAgeDays = 30) {
  try {
    const cutoffTime = Date.now() - (maxAgeDays * 24 * 60 * 60 * 1000);
    const db = await initCache();
    const tx = db.transaction('messages', 'readwrite');
    const store = tx.store;
    let cursor = await store.openCursor();

    while (cursor) {
      const tsMs = toNumericTimestamp(cursor.value?.timestamp, 0);
      if (tsMs < cutoffTime) {
        await cursor.delete();
      }
      cursor = await cursor.continue();
    }

    await tx.done;
  } catch (_) {}
}

/**
 * Clears all cached data for a specific group
 * @param {string} groupId 
 */
export async function clearGroupCache(groupId) {
  if (!groupId) return;
  try {
    const db = await initCache();

    // Clear group doc
    const groupTx = db.transaction('groups', 'readwrite');
    await groupTx.store.delete(String(groupId));

    // Clear messages
    const msgTx = db.transaction('messages', 'readwrite');
    const index = msgTx.store.index('groupId_timestamp');
    const range = IDBKeyRange.bound([String(groupId), 0], [String(groupId), Infinity]);
    let cursor = await index.openCursor(range);

    while (cursor) {
      await cursor.delete();
      cursor = await cursor.continue();
    }

    await groupTx.done;
    await msgTx.done;
  } catch (_) {}
}

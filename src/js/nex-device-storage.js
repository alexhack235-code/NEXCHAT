/**
 * NEXCHAT Permanent User Device Media Storage & Cache Bridge
 * Stores heavy media (images, videos, PDFs, voice notes) directly in user device storage
 * (Capacitor Filesystem Directory.Data on mobile APK + persistent IndexedDB on Web),
 * keeping chat list metadata lightweight and instant without session dependencies.
 */

const MEDIA_DB_NAME = 'nexchat_device_media_vault';
const MEDIA_STORE_NAME = 'media_blobs';
const DEVICE_MEDIA_DIR = 'nexchat_media';

let _mediaDbPromise = null;

function openMediaVaultDb() {
  if (_mediaDbPromise) return _mediaDbPromise;
  _mediaDbPromise = new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const req = indexedDB.open(MEDIA_DB_NAME, 1);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(MEDIA_STORE_NAME)) {
          db.createObjectStore(MEDIA_STORE_NAME, { keyPath: 'key' });
        }
      };
      req.onsuccess = (e) => resolve(e.target.result);
      req.onerror = () => resolve(null);
    } catch (_) {
      resolve(null);
    }
  });
  return _mediaDbPromise;
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export async function saveMediaToDeviceStorage(key, fileOrBlob, meta = {}) {
  if (!key || !fileOrBlob) return null;
  const safeKey = String(key).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);

  // 1. Native Android/iOS APK permanent storage via Capacitor Filesystem (Directory.Data)
  try {
    const fsPlugin = window.Capacitor?.Plugins?.Filesystem;
    if (fsPlugin && typeof fileOrBlob.arrayBuffer === 'function') {
      const buf = await fileOrBlob.arrayBuffer();
      const b64 = arrayBufferToBase64(buf);
      const path = `${DEVICE_MEDIA_DIR}/${safeKey}`;
      await fsPlugin.writeFile({
        path,
        data: b64,
        directory: 'DATA',
        recursive: true
      });
      return { storage: 'capacitor_fs', path, key: safeKey };
    }
  } catch (_) {}

  // 2. Persistent IndexedDB storage fallback (survives restarts; zero sessionStorage)
  try {
    const db = await openMediaVaultDb();
    if (!db) return null;
    await new Promise((resolve) => {
      const tx = db.transaction(MEDIA_STORE_NAME, 'readwrite');
      const store = tx.objectStore(MEDIA_STORE_NAME);
      store.put({
        key: safeKey,
        blob: fileOrBlob,
        fileName: meta.fileName || fileOrBlob.name || safeKey,
        fileType: meta.fileType || fileOrBlob.type || 'application/octet-stream',
        savedAt: Date.now()
      });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
    return { storage: 'indexeddb', key: safeKey };
  } catch (_) {
    return null;
  }
}

export async function getMediaFromDeviceStorage(key) {
  if (!key) return null;
  const safeKey = String(key).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);

  try {
    const fsPlugin = window.Capacitor?.Plugins?.Filesystem;
    if (fsPlugin) {
      const res = await fsPlugin.readFile({
        path: `${DEVICE_MEDIA_DIR}/${safeKey}`,
        directory: 'DATA'
      });
      if (res && res.data) {
        return res.data;
      }
    }
  } catch (_) {}

  try {
    const db = await openMediaVaultDb();
    if (!db) return null;
    return await new Promise((resolve) => {
      const tx = db.transaction(MEDIA_STORE_NAME, 'readonly');
      const req = tx.objectStore(MEDIA_STORE_NAME).get(safeKey);
      req.onsuccess = (e) => resolve(e.target.result || null);
      req.onerror = () => resolve(null);
    });
  } catch (_) {
    return null;
  }
}

if (typeof window !== 'undefined') {
  window.NexDeviceStorage = {
    saveMediaToDeviceStorage,
    getMediaFromDeviceStorage
  };
}

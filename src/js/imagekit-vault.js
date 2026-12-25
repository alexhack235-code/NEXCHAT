/**
 * NEXCHAT Multi-Vault ImageKit Storage Engine (src/js/imagekit-vault.js)
 * High-speed direct client-to-CDN uploads across a pool of up to 30 ImageKit accounts.
 * Features automatic quota failover, upload progress telemetry, and zero server egress.
 */

/**
 * Fetches authentication parameters for a specific ImageKit vault or via round-robin.
 * 
 * @param {number} [vaultIndex] - Optional explicit vault index (1..30)
 * @returns {Promise<{vaultIndex: number, vaultName: string, totalActiveVaults: number, availableVaultIndices: number[], token: string, expire: number, signature: string, publicKey: string, urlEndpoint: string}>}
 */
import { resolveNexApiEndpoint } from './firebase-auth-header.js';

const __isNexDebug = () =>
  typeof window !== 'undefined' &&
  (window.__NEX_DEBUG === true ||
    window.location?.hostname === 'localhost' ||
    window.location?.hostname === '127.0.0.1');

const _deadIkVaults = new Map();
const DEAD_IK_TTL_MS = 10 * 60 * 1000;
let _ikPoolUnavailableUntil = 0;
const IK_UNAVAILABLE_COOLDOWN_MS = 15 * 60 * 1000;

function isIkVaultDead(idx) {
  const exp = _deadIkVaults.get(idx);
  if (!exp) return false;
  if (Date.now() > exp) {
    _deadIkVaults.delete(idx);
    return false;
  }
  return true;
}

async function getAuthHeaders(baseHeaders = {}) {
  const headers = { ...baseHeaders };
  try {
    const authObj = typeof window !== 'undefined' ? (window.auth || window.firebaseAuth) : null;
    if (authObj) {
      if (!authObj.currentUser && typeof authObj.authStateReady === 'function') {
        await Promise.race([
          authObj.authStateReady().catch(() => {}),
          new Promise((resolve) => setTimeout(resolve, 600))
        ]);
      }
      const token = await authObj.currentUser?.getIdToken?.();
      if (token) headers['Authorization'] = `Bearer ${token}`;
    }
  } catch (_) {}
  return headers;
}

export async function getImageKitAuthParameters(vaultIndex) {
  if (Date.now() < _ikPoolUnavailableUntil) {
    throw new Error('ImageKit pool disabled (cooldown)');
  }
  const rel = vaultIndex ? `/api/imagekit-auth?vault=${vaultIndex}` : '/api/imagekit-auth';
  const url = resolveNexApiEndpoint(rel);
  const headers = await getAuthHeaders();
  const controller = new AbortController();
  const tid = setTimeout(() => controller.abort(), 4500);
  try {
    const resp = await fetch(url, { headers, signal: controller.signal });
    if (resp.status === 503 || resp.status === 404) {
      _ikPoolUnavailableUntil = Date.now() + IK_UNAVAILABLE_COOLDOWN_MS;
      throw new Error(`ImageKit pool unavailable (${resp.status})`);
    }
    if (!resp.ok) {
      const err = await resp.json().catch(() => ({}));
      throw new Error(err.error || `ImageKit Auth failed with status ${resp.status}`);
    }
    const data = await resp.json();
    if (!data || data.configured === false || !data.token || !data.signature) {
      _ikPoolUnavailableUntil = Date.now() + IK_UNAVAILABLE_COOLDOWN_MS;
      throw new Error(data?.error || 'ImageKit pool not configured');
    }
    return data;
  } finally {
    clearTimeout(tid);
  }
}

/**
 * Uploads media to a specific ImageKit vault instance.
 */
async function uploadToSingleVault(file, authData, options = {}) {
  const rawFolder = String(options.folder || '/nexchat-media').trim();
  const folder = rawFolder.startsWith('/') ? rawFolder : `/${rawFolder}`;
  const cleanName = (options.fileName || file.name || `media_${Date.now()}`).replace(/[^a-zA-Z0-9._-]/g, '_');

  const formData = new FormData();
  formData.append('file', file);
  formData.append('fileName', cleanName);
  formData.append('publicKey', authData.publicKey);
  formData.append('signature', authData.signature);
  formData.append('expire', String(authData.expire));
  formData.append('token', authData.token);
  formData.append('folder', folder);
  formData.append('useUniqueFileName', 'true');

  if (Array.isArray(options.tags) && options.tags.length) {
    formData.append('tags', options.tags.join(','));
  }

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const isVideo = Boolean(file.type?.startsWith('video/') || /\.(mp4|webm|mov|m4v|mkv|3gp|ogv)$/i.test(cleanName));
    const stallMs = isVideo ? 35000 : 25000;
    let stallTimer = null;
    const resetStall = () => {
      if (stallTimer) clearTimeout(stallTimer);
      stallTimer = setTimeout(() => {
        try { xhr.abort(); } catch (_) {}
        reject(new Error(`ImageKit upload stalled after ${Math.round(stallMs / 1000)}s`));
      }, stallMs);
    };
    const externalSignal = options.signal;
    const onExternalAbort = () => {
      try { xhr.abort(); } catch (_) {}
    };
    const cleanupSignal = () => {
      if (stallTimer) clearTimeout(stallTimer);
      if (externalSignal && typeof externalSignal.removeEventListener === 'function') {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    };
    if (externalSignal) {
      if (externalSignal.aborted) {
        reject(new DOMException('Upload aborted', 'AbortError'));
        return;
      }
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }

    xhr.open('POST', 'https://upload.imagekit.io/api/v1/files/upload', true);
    resetStall();
    if (typeof options.onXHRCreated === 'function') {
      try { options.onXHRCreated(xhr); } catch (_) {}
    }
    xhr.onabort = () => {
      cleanupSignal();
      reject(new DOMException('Upload aborted by user', 'AbortError'));
    };

    if (xhr.upload) {
      xhr.upload.onprogress = (e) => {
        resetStall();
        if (typeof options.onProgress === 'function' && e.lengthComputable && e.total > 0) {
          const percent = Math.min(94, Math.round((e.loaded / e.total) * 94));
          const loadedMb = (e.loaded / (1024 * 1024)).toFixed(2);
          const totalMb = (e.total / (1024 * 1024)).toFixed(2);
          options.onProgress(percent, `${loadedMb} / ${totalMb} MB`, authData.vaultName);
        }
      };
    }

    xhr.onload = () => {
      cleanupSignal();
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const res = JSON.parse(xhr.responseText);
          const inferredType = (file.type && file.type.includes('/'))
            ? file.type
            : (/\.(mp4|webm|mov|m4v|mkv|3gp|ogv|ogg)$/i.test(cleanName) ? 'video/mp4' : res.fileType);
          resolve({
            url: res.url,
            downloadUrl: res.url,
            fileId: res.fileId,
            name: res.name,
            size: res.size,
            filePath: res.filePath,
            thumbnailUrl: res.thumbnailUrl || res.url,
            fileType: inferredType,
            vault: authData.vaultName || `ImageKit Vault ${authData.vaultIndex}`,
            vaultIndex: authData.vaultIndex
          });
        } catch (parseErr) {
          reject(new Error('Failed to parse ImageKit response'));
        }
      } else {
        try {
          const errRes = JSON.parse(xhr.responseText);
          reject(new Error(errRes.message || `ImageKit returned status ${xhr.status}`));
        } catch (_) {
          reject(new Error(`ImageKit HTTP error ${xhr.status}`));
        }
      }
    };

    xhr.onerror = () => {
      cleanupSignal();
      reject(new Error('Network connection error to ImageKit CDN'));
    };
    xhr.ontimeout = () => {
      cleanupSignal();
      reject(new Error('ImageKit upload timed out'));
    };
    xhr.timeout = isVideo ? Math.max(120000, Number(options.timeoutMs) || 120000) : Math.max(25000, Number(options.timeoutMs) || 35000);

    xhr.send(formData);
  });
}

/**
 * Universal upload method with automatic cascading failover across all 30 ImageKit vaults.
 * If Vault 1 fails or hits monthly bandwidth quotas, it seamlessly cascades to Vault 2, 3, etc.
 * 
 * @param {File|Blob} file
 * @param {object} [options]
 * @param {string} [options.folder]
 * @param {string} [options.fileName]
 * @param {function(number, string, string):void} [options.onProgress] - (percent, formattedMb, vaultName)
 * @param {function(string, string):void} [options.onVaultSwitch] - (fromVault, toVault)
 * @returns {Promise<{url: string, fileId: string, name: string, size: number, filePath: string, thumbnailUrl: string, vault: string, vaultIndex: number}>}
 */
export async function uploadToImageKit(file, options = {}) {
  if (!file) throw new Error('No file provided for ImageKit upload');

  // Step 1: Initial auth fetch to get available vaults pool
  const initialAuth = await getImageKitAuthParameters();
  const rawIndices = initialAuth.availableVaultIndices || [initialAuth.vaultIndex];
  const healthyFirst = rawIndices.filter((idx) => !isIkVaultDead(idx));
  const availableIndices = (healthyFirst.length ? healthyFirst : rawIndices).slice(0, 2);

  let currentAuth = initialAuth;
  let lastError = null;
  let maxReportedPct = 0;
  const ikOpts = typeof options.onProgress === 'function'
    ? {
        ...options,
        onProgress: (pct, msg, vName) => {
          const clamped = Math.max(maxReportedPct, Math.min(94, Math.round(Number(pct) || 0)));
          maxReportedPct = clamped;
          options.onProgress(clamped, msg, vName);
        },
      }
    : options;

  for (let i = 0; i < availableIndices.length; i++) {
    const vaultIdx = availableIndices[i];

    // Fetch specific vault auth whenever switching or when initial vault was marked unhealthy
    if (i > 0 || vaultIdx !== initialAuth.vaultIndex) {
      try {
        if (typeof options.onVaultSwitch === 'function' && i > 0) {
          options.onVaultSwitch(`ImageKit Vault ${availableIndices[i - 1]}`, `ImageKit Vault ${vaultIdx}`);
        }
        currentAuth = await getImageKitAuthParameters(vaultIdx);
      } catch (authErr) {
        if (__isNexDebug()) console.warn(`[IMAGEKIT-POOL] Failed auth for Vault ${vaultIdx}, skipping:`, authErr.message);
        continue;
      }
    }

    try {
      if (__isNexDebug()) console.log(`[IMAGEKIT-POOL] Attempting upload to ${currentAuth.vaultName}...`);
      const result = await uploadToSingleVault(file, currentAuth, ikOpts);
      if (__isNexDebug()) console.log(`[IMAGEKIT-POOL] Successfully stored in ${currentAuth.vaultName}:`, result.url);
      return result;
    } catch (uploadErr) {
      if (uploadErr && uploadErr.name === 'AbortError') throw uploadErr;
      if (__isNexDebug()) console.warn(`[IMAGEKIT-POOL] ${currentAuth.vaultName} failed:`, uploadErr.message);
      _deadIkVaults.set(vaultIdx, Date.now() + DEAD_IK_TTL_MS);
      lastError = uploadErr;
    }
  }

  throw new Error(`All ${availableIndices.length} ImageKit vaults failed. Last error: ${lastError?.message || 'Upload unavailable'}`);
}

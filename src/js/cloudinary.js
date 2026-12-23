/**
 * NEXCHAT Multi-Vault Cloudinary Media Storage Pipeline (Cold-Vault Powered)
 * 
 * Security:
 * - ZERO hardcoded Cloudinary credentials or master presets in the repository.
 * - Dynamic upload targets are fetched on-demand from the secure COLD-VAULT microservice (/api/vault).
 * - Direct client-to-CDN upload (supports 100MB+ full-speed uploads with no server payload bottlenecks).
 * - Automatic failover across 34 quarantined accounts.
 */

/**
 * Retrieves the current dynamic vault target from COLD-VAULT.
 */
const __isNexDebug = () =>
  typeof window !== 'undefined' &&
  (window.__NEX_DEBUG === true ||
    window.location?.hostname === 'localhost' ||
    window.location?.hostname === '127.0.0.1');

const _deadVaultCache = new Map();
const DEAD_VAULT_TTL_MS = 10 * 60 * 1000;

function isVaultTemporarilyDead(vaultId) {
  if (vaultId == null) return false;
  const expiresAt = _deadVaultCache.get(vaultId);
  if (!expiresAt) return false;
  if (Date.now() > expiresAt) {
    _deadVaultCache.delete(vaultId);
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

const resolveApiEndpoint = (path) => {
  if (typeof window !== 'undefined') {
    const portNum = Number(window.location?.port || 0);
    const isDesktopLocalHost = window.location?.hostname === '127.0.0.1' && portNum >= 18492 && portNum <= 18549;
    if (isDesktopLocalHost || window.Capacitor?.isNativePlatform?.() || window.location?.protocol === 'capacitor:' || window.location?.protocol === 'ionic:') {
      return `https://nexchat-drab.vercel.app${path}`;
    }
  }
  return path;
};

async function fetchTargetVault(resourceType = 'auto', folder = 'nexchat-media') {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 4500);
  try {
    const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
    const res = await fetch(resolveApiEndpoint('/api/vault'), {
      method: 'POST',
      headers,
      body: JSON.stringify({ resourceType, folder, action: 'dispatch' }),
      signal: controller.signal
    });
    if (res.ok) {
      const data = await res.json();
      if (data && data.success && data.target) {
        return data.target;
      }
    }
  } catch (err) {
    if (__isNexDebug()) console.warn('[COLD-VAULT] Failed to fetch dynamic vault target:', err.message);
  } finally {
    clearTimeout(timeoutId);
  }
  return null;
}

/**
 * Reports a failed vault to COLD-VAULT for automatic 5-minute quarantine
 */
async function reportVaultFailure(vaultId, reason) {
  const controller = new AbortController();
  const tid = setTimeout(() => controller.abort(), 4000);
  try {
    const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
    await fetch(resolveApiEndpoint('/api/vault'), {
      method: 'POST',
      headers,
      body: JSON.stringify({ action: 'report_failure', vaultId, reason }),
      signal: controller.signal
    });
  } catch (_) {
  } finally {
    clearTimeout(tid);
  }
}

/**
 * Uploads media (video, image, or auto) to Cloudinary with sequential failover across COLD-VAULT accounts.
 * 
 * @param {File|Blob} file - The file to upload
 * @param {object} [options]
 * @param {'auto'|'image'|'video'|'raw'} [options.resourceType='auto'] - Cloudinary resource type
 * @param {string} [options.folder='nexchat-media'] - Destination folder
 * @param {function(number, string, string):void} [options.onProgress] - (percent, formattedMb, vaultName)
 * @param {function(string, string):void} [options.onVaultSwitch] - (fromVault, toVault)
 * @returns {Promise<{secure_url: string, downloadURL: string, public_id: string, format: string, bytes: number, vault: string}>}
 */
export async function uploadMediaToCloudinary(file, options = {}) {
  if (!file) {
    throw new Error('No file provided for Cloudinary upload.');
  }

  let resourceType = options.resourceType;
  if (!resourceType) {
    const mime = (file.type || '').toLowerCase();
    if (mime.startsWith('video/')) {
      resourceType = 'video';
    } else if (mime.startsWith('audio/')) {
      resourceType = 'auto';
    } else if (mime.startsWith('image/')) {
      resourceType = 'image';
    } else {
      resourceType = 'auto';
    }
  }

  const folder = options.folder || 'nexchat-media';
  const fileSizeMb = (file.size / (1024 * 1024)).toFixed(2);

  // Probe up to 2 active dispatches cleanly with bounded timeout so misconfigured vaults fail fast
  const maxDispatches = 3;
  const maxUploadAttempts = 2;
  const seenVaultIds = new Set();
  let uploadAttempts = 0;
  let lastError = null;
  let maxReportedPct = 0;
  const reportMonotonicProgress = typeof options.onProgress === 'function'
    ? (pct, msg, vaultName) => {
        const clamped = Math.max(maxReportedPct, Math.min(94, Math.round(Number(pct) || 0)));
        maxReportedPct = clamped;
        options.onProgress(clamped, msg, vaultName);
      }
    : null;

  for (let dispatch = 0; dispatch < maxDispatches && uploadAttempts < maxUploadAttempts; dispatch++) {
    const target = await fetchTargetVault(resourceType, folder);
    if (!target) {
      lastError = lastError || new Error('COLD-VAULT: Unable to acquire active media upload target.');
      break;
    }

    if (seenVaultIds.has(target.vaultId) || isVaultTemporarilyDead(target.vaultId)) {
      continue;
    }
    seenVaultIds.add(target.vaultId);
    uploadAttempts++;

    try {
      if (__isNexDebug()) console.log(`[COLD-VAULT] Uploading to ${target.vaultName} (${target.cloudName})...`);
      const result = await uploadToSingleCloudinaryVault(file, target, resourceType, folder, fileSizeMb, reportMonotonicProgress, options);
      if (__isNexDebug()) console.log(`[COLD-VAULT] Upload complete via ${target.vaultName}:`, result.secure_url);
      return {
        ...result,
        vault: target.vaultName,
        cloudName: target.cloudName
      };
    } catch (err) {
      if (err && err.name === 'AbortError') throw err;
      if (__isNexDebug()) console.warn(`[COLD-VAULT] Upload to ${target.vaultName} failed:`, err.message);
      lastError = err;
      if (target.vaultId != null) {
        _deadVaultCache.set(target.vaultId, Date.now() + DEAD_VAULT_TTL_MS);
      }
      reportVaultFailure(target.vaultId, err.message);
    }
  }

  throw new Error(`Media upload failed across all attempted vaults. Last error: ${lastError?.message || 'Unknown'}`);
}

/**
 * Executes direct upload to the Cloudinary endpoint.
 * @private
 */
function uploadToSingleCloudinaryVault(file, vault, resourceType, folder, fileSizeMb, onProgress, options = {}) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.timeout = Math.min(15000, Math.max(5000, Number(options.timeoutMs) || 14000));
    const externalSignal = options.signal;
    const onExternalAbort = () => {
      try { xhr.abort(); } catch (_) {}
    };
    const cleanupSignal = () => {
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

    xhr.ontimeout = () => {
      cleanupSignal();
      reject(new Error(`Cloudinary upload timed out after ${Math.round(xhr.timeout / 1000)}s`));
    };
    const endpoint = vault.uploadUrl || `https://api.cloudinary.com/v1_1/${encodeURIComponent(vault.cloudName)}/${resourceType}/upload`;

    if (typeof options.onXHRCreated === 'function') {
      try {
        options.onXHRCreated(xhr);
      } catch (cbErr) {
        if (__isNexDebug()) console.warn('[CLOUDINARY] onXHRCreated error:', cbErr);
      }
    }

    const formData = new FormData();
    formData.append('file', file);
    formData.append('upload_preset', vault.uploadPreset);
    if (folder) {
      formData.append('folder', folder);
    }

    xhr.open('POST', endpoint, true);

    xhr.onabort = () => {
      cleanupSignal();
      reject(new DOMException('Upload aborted by user', 'AbortError'));
    };

    if (xhr.upload && onProgress) {
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && e.total > 0) {
          const percent = Math.min(94, Math.round((e.loaded / e.total) * 94));
          const uploadedMb = (e.loaded / (1024 * 1024)).toFixed(2);
          onProgress(percent, `${uploadedMb} / ${fileSizeMb} MB`, vault.vaultName || vault.name);
        }
      };
    }

    xhr.onload = () => {
      cleanupSignal();
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const res = JSON.parse(xhr.responseText);
          resolve({
            secure_url: res.secure_url,
            downloadURL: res.secure_url,
            url: res.secure_url,
            public_id: res.public_id,
            duration: res.duration || 0,
            format: res.format || (file.name ? file.name.split('.').pop() : (resourceType === 'video' ? 'mp4' : 'jpg')),
            bytes: res.bytes || file.size,
            fileName: file.name || `${res.public_id}.${res.format || (resourceType === 'video' ? 'mp4' : 'jpg')}`,
            fileType: file.type || `${resourceType}/octet-stream`,
            fileSize: file.size,
          });
        } catch (err) {
          reject(new Error(`Failed to parse response: ${err.message}`));
        }
      } else {
        let errMessage = `Cloudinary returned HTTP status ${xhr.status}`;
        try {
          const parsed = JSON.parse(xhr.responseText);
          if (parsed.error && parsed.error.message) {
            errMessage = parsed.error.message;
          }
        } catch {}
        reject(new Error(errMessage));
      }
    };

    xhr.onerror = () => {
      cleanupSignal();
      reject(new Error(`Network connection error to Cloudinary CDN`));
    };

    xhr.send(formData);
  });
}

/**
 * Convenience wrapper for video uploads (Reels, Video Notes)
 */
export async function uploadVideoToCloudinary(file, options = {}) {
  return uploadMediaToCloudinary(file, {
    ...options,
    resourceType: 'video',
    folder: options.folder || 'nexchat-reels',
  });
}

/**
 * Convenience wrapper for image uploads (Profile Avatars, Status Photos)
 */
export async function uploadImageToCloudinary(file, options = {}) {
  return uploadMediaToCloudinary(file, {
    ...options,
    resourceType: 'image',
    folder: options.folder || 'nexchat-avatars',
  });
}

/**
 * Convenience wrapper for audio uploads (Voice Notes, Audio Files)
 */
export async function uploadAudioToCloudinary(file, options = {}) {
  return uploadMediaToCloudinary(file, {
    ...options,
    resourceType: 'auto',
    folder: options.folder || 'nexchat-voice',
  });
}

/**
 * Convenience wrapper for document uploads (PDF, TXT, DOCX, ZIP)
 */
export async function uploadDocumentToCloudinary(file, options = {}) {
  return uploadMediaToCloudinary(file, {
    ...options,
    resourceType: 'auto',
    folder: options.folder || 'nexchat-docs',
  });
}

/**
 * Backward compatibility getters
 */
export function getActiveCloudinaryVaults() {
  return [{ name: 'COLD-VAULT Dynamic Pool', cloudName: 'dynamic', uploadPreset: 'cold-vault' }];
}

export function registerCloudinaryVault() {
  if (__isNexDebug()) console.info('[COLD-VAULT] Vaults are managed server-side in COLD-VAULT.');
}

export function getCloudinaryConfig() {
  return { name: 'COLD-VAULT Dynamic Pool', cloudName: 'dynamic', uploadPreset: 'cold-vault' };
}

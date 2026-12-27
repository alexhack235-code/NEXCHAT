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
import { getFirebaseAuthorizationHeaders, resolveNexApiEndpoint } from './firebase-auth-header.js';
import { isVideoCandidate, isVideoCandidateAsync, resolveNormalizedVideoFile } from './video-pipeline.js';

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

function resolveCloudinaryEndpoint(vault, resourceType) {
  const fallback = `https://api.cloudinary.com/v1_1/${encodeURIComponent(vault.cloudName)}/${resourceType}/upload`;
  if (!vault?.uploadUrl) return fallback;
  if (resourceType === 'video') {
    return String(vault.uploadUrl).replace(/\/(auto|image|raw)\/upload\b/i, '/video/upload');
  }
  return vault.uploadUrl;
}

async function getAuthHeaders(baseHeaders = {}, forceRefresh = false) {
  const headers = { ...baseHeaders };
  try {
    const authHeaders = await getFirebaseAuthorizationHeaders(false, { forceRefresh });
    if (authHeaders?.Authorization) {
      headers['Authorization'] = authHeaders.Authorization;
    }
  } catch (_) {}
  return headers;
}

async function fetchTargetVault(resourceType = 'auto', folder = 'nexchat-media', diagnostics = null, forceRefresh = false) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000);
  try {
    const headers = await getAuthHeaders({ 'Content-Type': 'application/json' }, forceRefresh);
    const res = await fetch(resolveNexApiEndpoint('/api/vault'), {
      method: 'POST',
      headers,
      body: JSON.stringify({ resourceType, folder, action: 'dispatch' }),
      signal: controller.signal
    });
    if (res.status === 401 && !forceRefresh) {
      clearTimeout(timeoutId);
      return fetchTargetVault(resourceType, folder, diagnostics, true);
    }
    if (res.ok) {
      const data = await res.json();
      if (data && data.success && data.target) {
        return data.target;
      }
      if (diagnostics) diagnostics.error = data?.error || data?.message || 'Vault dispatch returned no target.';
    } else if (diagnostics) {
      const errTxt = await res.text().catch(() => '');
      diagnostics.error = `Vault dispatch HTTP ${res.status}${errTxt ? `: ${errTxt.slice(0, 140)}` : ''}`;
    }
  } catch (err) {
    if (diagnostics) diagnostics.error = err?.name === 'AbortError' ? 'Vault dispatch timed out (10s)' : (err?.message || 'Network error');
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
    await fetch(resolveNexApiEndpoint('/api/vault'), {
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

  let uploadFile = file;
  let detectedVideo = options.resourceType === 'video' || isVideoCandidate(file);
  if (!options.resourceType || options.resourceType === 'video' || detectedVideo) {
    try {
      const norm = await resolveNormalizedVideoFile(file);
      if (norm?.isVideo && norm.file) {
        uploadFile = norm.file;
        detectedVideo = true;
      }
    } catch (_) {
      if (!detectedVideo) {
        detectedVideo = await isVideoCandidateAsync(file).catch(() => false);
      }
    }
  }

  let resourceType = options.resourceType;
  if (!resourceType) {
    const mime = (uploadFile.type || '').toLowerCase();
    const name = String(uploadFile.name || '').toLowerCase();
    if (detectedVideo || mime.startsWith('video/') || /\.(mp4|webm|mov|m4v|mkv|3gp|3g2|avi|ogv|mpeg|mpg)$/i.test(name)) {
      resourceType = 'video';
    } else if (mime.startsWith('audio/')) {
      resourceType = 'auto';
    } else if (mime.startsWith('image/')) {
      resourceType = 'image';
    } else {
      resourceType = 'auto';
    }
  } else if (detectedVideo && resourceType !== 'raw') {
    resourceType = 'video';
  }

  const folder = options.folder || 'nexchat-media';
  const fileSizeMb = (uploadFile.size / (1024 * 1024)).toFixed(2);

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
    const dispatchDiag = { error: '' };
    const target = await fetchTargetVault(resourceType, folder, dispatchDiag);
    if (!target) {
      lastError = lastError || new Error(`COLD-VAULT: ${dispatchDiag.error || 'Unable to acquire active media upload target.'}`);
      break;
    }

    if (seenVaultIds.has(target.vaultId) || isVaultTemporarilyDead(target.vaultId)) {
      continue;
    }
    seenVaultIds.add(target.vaultId);
    uploadAttempts++;

    try {
      if (__isNexDebug()) console.log(`[COLD-VAULT] Uploading to ${target.vaultName} (${target.cloudName})...`);
      const useChunked = resourceType === 'video' && uploadFile.size > 8 * 1024 * 1024;
      let result;
      if (useChunked) {
        try {
          result = await uploadChunkedToSingleCloudinaryVault(uploadFile, target, resourceType, folder, fileSizeMb, reportMonotonicProgress, options);
        } catch (chunkErr) {
          if (chunkErr && chunkErr.name === 'AbortError') throw chunkErr;
          const msg = String(chunkErr?.message || '');
          const isSizeOrPayloadError = uploadFile.size > 95 * 1024 * 1024 || /413|too large|file size|maximum/i.test(msg);
          if (isSizeOrPayloadError) {
            throw chunkErr;
          }
          if (__isNexDebug()) console.warn(`[COLD-VAULT] Chunked upload fallback to single POST (${target.vaultName}):`, chunkErr?.message);
          result = await uploadToSingleCloudinaryVault(uploadFile, target, resourceType, folder, fileSizeMb, reportMonotonicProgress, options);
        }
      } else {
        result = await uploadToSingleCloudinaryVault(uploadFile, target, resourceType, folder, fileSizeMb, reportMonotonicProgress, options);
      }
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

const CLOUDINARY_CHUNK_BYTES = 6 * 1024 * 1024;

function resolveCloudinaryTimeoutMs(resourceType, fileSize, options = {}) {
  const isVideo = resourceType === 'video';
  const defaultMs = isVideo ? Math.max(120000, Math.min(300000, Math.round((fileSize / (1024 * 1024)) * 4000) + 60000)) : 35000;
  return Math.max(15000, Number(options.timeoutMs) || defaultMs);
}

async function uploadChunkedToSingleCloudinaryVault(file, vault, resourceType, folder, fileSizeMb, onProgress, options = {}) {
  const totalSize = file.size;
  const uploadId = `nx_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const endpoint = resolveCloudinaryEndpoint(vault, resourceType);
  let finalResponse = null;

  for (let start = 0; start < totalSize; start += CLOUDINARY_CHUNK_BYTES) {
    if (options.signal?.aborted) {
      throw new DOMException('Upload aborted', 'AbortError');
    }
    const end = Math.min(totalSize, start + CLOUDINARY_CHUNK_BYTES);
    const chunkBlob = file.slice(start, end, file.type || 'video/mp4');

    finalResponse = await new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      const stallMs = 45000;
      const serverFinalizeMs = 90000;
      let stallTimer = null;
      const resetStall = (ms = stallMs) => {
        if (stallTimer) clearTimeout(stallTimer);
        stallTimer = setTimeout(() => {
          try { xhr.abort(); } catch (_) {}
          reject(new Error(`Cloudinary chunk upload stalled after ${Math.round(ms / 1000)}s`));
        }, ms);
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
      if (typeof options.onXHRCreated === 'function') {
        try { options.onXHRCreated(xhr); } catch (_) {}
      }

      xhr.open('POST', endpoint, true);
      xhr.timeout = 180000;
      xhr.setRequestHeader('X-Unique-Upload-Id', uploadId);
      xhr.setRequestHeader('Content-Range', `bytes ${start}-${end - 1}/${totalSize}`);
      resetStall();

      xhr.ontimeout = () => {
        cleanupSignal();
        reject(new Error('Cloudinary chunk upload timed out'));
      };
      xhr.onabort = () => {
        cleanupSignal();
        reject(new DOMException('Upload aborted by user', 'AbortError'));
      };
      if (xhr.upload) {
        xhr.upload.onprogress = (e) => {
          resetStall(stallMs);
          if (onProgress && e.lengthComputable) {
            const overallLoaded = Math.min(totalSize, start + e.loaded);
            const percent = Math.min(94, Math.round((overallLoaded / totalSize) * 94));
            const uploadedMb = (overallLoaded / (1024 * 1024)).toFixed(2);
            onProgress(percent, `${uploadedMb} / ${fileSizeMb} MB`, vault.vaultName || vault.name);
          }
        };
        xhr.upload.onload = () => {
          // Allow Cloudinary server time to finalize/assemble the uploaded chunk
          resetStall(serverFinalizeMs);
        };
      }
      xhr.onload = () => {
        cleanupSignal();
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            resolve(JSON.parse(xhr.responseText));
          } catch (err) {
            reject(new Error(`Failed to parse chunk response: ${err.message}`));
          }
        } else {
          let errMessage = `Cloudinary returned HTTP status ${xhr.status}`;
          try {
            const parsed = JSON.parse(xhr.responseText);
            if (parsed.error && parsed.error.message) errMessage = parsed.error.message;
          } catch (_) {}
          reject(new Error(errMessage));
        }
      };
      xhr.onerror = () => {
        cleanupSignal();
        reject(new Error('Network connection error to Cloudinary CDN'));
      };

      const formData = new FormData();
      formData.append('file', chunkBlob, file.name || 'video.mp4');
      formData.append('upload_preset', vault.uploadPreset);
      if (folder) formData.append('folder', folder);
      xhr.send(formData);
    });
  }

  if (!finalResponse || !finalResponse.secure_url) {
    throw new Error('Cloudinary chunked upload did not return secure_url');
  }
  return {
    secure_url: finalResponse.secure_url,
    downloadURL: finalResponse.secure_url,
    url: finalResponse.secure_url,
    public_id: finalResponse.public_id,
    duration: finalResponse.duration || 0,
    format: finalResponse.format || (file.name ? file.name.split('.').pop() : 'mp4'),
    bytes: finalResponse.bytes || file.size,
    fileName: file.name || `${finalResponse.public_id}.${finalResponse.format || 'mp4'}`,
    fileType: file.type || 'video/mp4',
    fileSize: file.size,
  };
}

/**
 * Executes direct upload to the Cloudinary endpoint.
 * @private
 */
function uploadToSingleCloudinaryVault(file, vault, resourceType, folder, fileSizeMb, onProgress, options = {}) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    // For video uploads, rely on activity-resetting stallTimer instead of a flat XHR timeout that aborts active large transfers
    xhr.timeout = resourceType === 'video' ? 0 : resolveCloudinaryTimeoutMs(resourceType, file.size, options);
    const stallMs = resourceType === 'video' ? 45000 : 25000;
    const serverFinalizeMs = resourceType === 'video' ? 90000 : 25000;
    let stallTimer = null;
    const resetStall = (ms = stallMs) => {
      if (stallTimer) clearTimeout(stallTimer);
      stallTimer = setTimeout(() => {
        try { xhr.abort(); } catch (_) {}
        reject(new Error(`Cloudinary upload stalled after ${Math.round(ms / 1000)}s`));
      }, ms);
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

    xhr.ontimeout = () => {
      cleanupSignal();
      reject(new Error(`Cloudinary upload timed out after ${Math.round(xhr.timeout / 1000)}s`));
    };
    const endpoint = resolveCloudinaryEndpoint(vault, resourceType);

    if (typeof options.onXHRCreated === 'function') {
      try {
        options.onXHRCreated(xhr);
      } catch (cbErr) {
        if (__isNexDebug()) console.warn('[CLOUDINARY] onXHRCreated error:', cbErr);
      }
    }

    const formData = new FormData();
    formData.append('file', file, file.name || (resourceType === 'video' ? 'video.mp4' : 'media'));
    formData.append('upload_preset', vault.uploadPreset);
    if (folder) {
      formData.append('folder', folder);
    }

    xhr.open('POST', endpoint, true);
    resetStall();

    xhr.onabort = () => {
      cleanupSignal();
      reject(new DOMException('Upload aborted by user', 'AbortError'));
    };

    if (xhr.upload) {
      xhr.upload.onprogress = (e) => {
        resetStall(stallMs);
        if (onProgress && e.lengthComputable && e.total > 0) {
          const percent = Math.min(94, Math.round((e.loaded / e.total) * 94));
          const uploadedMb = (e.loaded / (1024 * 1024)).toFixed(2);
          onProgress(percent, `${uploadedMb} / ${fileSizeMb} MB`, vault.vaultName || vault.name);
        }
      };
      xhr.upload.onload = () => {
        resetStall(serverFinalizeMs);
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

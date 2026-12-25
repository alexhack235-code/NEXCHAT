/**
 * NEX-REELS Multi-Vault Sequential Video Storage Router
 * Manages uploading short videos to NEX-REELS VAULT 0 through 5 with sequential failover.
 */
import { uploadVideoToCloudinary } from './cloudinary.js';
import { uploadToImageKit } from './imagekit-vault.js';
import { getFirebaseAuthorizationHeaders, resolveNexApiEndpoint } from './firebase-auth-header.js';
import { formatDurationSeconds } from './video-pipeline.js';
import { uploadDirectToVercelBlob, buildOwnedBlobPathname } from './storage-api-client.js';

export const REELS_VAULTS = [
  { index: 0, name: 'NEX-REELS VAULT 0', access: 'public', configured: true },
  { index: 1, name: 'NEX-REELS VAULT 1', access: 'private', configured: false },
  { index: 2, name: 'NEX-REELS VAULT 2', access: 'private', configured: true },
  { index: 3, name: 'NEX-REELS VAULT 3', access: 'private', configured: true },
  { index: 4, name: 'NEX-REELS VAULT 4', access: 'private', configured: true },
  { index: 5, name: 'NEX-REELS VAULT 5', access: 'private', configured: true },
];

/**
 * Inspects a video file and retrieves its duration in seconds.
 * @param {File|Blob} file 
 * @returns {Promise<number>}
 */
export function getVideoDuration(file) {
  return new Promise((resolve) => {
    try {
      const video = document.createElement('video');
      video.preload = 'metadata';
      const objUrl = URL.createObjectURL(file);
      video.src = objUrl;

      video.onloadedmetadata = () => {
        URL.revokeObjectURL(objUrl);
        resolve(video.duration || 0);
      };

      video.onerror = () => {
        URL.revokeObjectURL(objUrl);
        resolve(0);
      };

      // Fallback timeout in case metadata event stalls
      setTimeout(() => {
        URL.revokeObjectURL(objUrl);
        resolve(0);
      }, 4000);
    } catch {
      resolve(0);
    }
  });
}

/**
 * Attempts upload to a specific vault index via /api/upload.
 * @private
 */
async function uploadToSingleVault(file, vaultIndex, options = {}) {
  if (file.size > 4 * 1024 * 1024) {
    throw new Error('Reel file exceeds Vercel Serverless 4MB binary upload limit');
  }
  const vault = REELS_VAULTS.find(v => v.index === vaultIndex) || REELS_VAULTS[vaultIndex] || { name: `Vault ${vaultIndex}`, access: 'public', configured: false };
  if (vault.configured === false) {
    throw new Error(`${vault.name} is not configured`);
  }
  const cleanName = (file.name || 'reel.mp4').replace(/[^a-zA-Z0-9._-]/g, '_');
  const uid = options.uid || 'anon';
  const filename = buildOwnedBlobPathname('reels', uid, cleanName);
  const fileSizeMb = (file.size / (1024 * 1024)).toFixed(2);
  let authHeaders = { Authorization: '' };
  try {
    authHeaders = await getFirebaseAuthorizationHeaders();
  } catch (authErr) {
    console.warn('[NEX-REELS] Optional auth check bypassed:', authErr?.message);
  }

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const endpoint = resolveNexApiEndpoint(`/api/upload?type=reels&vault=${vaultIndex}&filename=${encodeURIComponent(filename)}`);
    const externalSignal = options.signal;
    const onExternalAbort = () => {
      try { xhr.abort(); } catch (_) {}
    };
    const cleanup = () => {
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

    // BUG FIX: Expose XHR for abort support
    if (options.onXHRCreated) {
      options.onXHRCreated(xhr);
    }

    xhr.open('POST', endpoint, true);
    xhr.timeout = Math.max(45000, Number(options.timeoutMs) || 60000);
    xhr.setRequestHeader('x-filename', filename);
    xhr.setRequestHeader('x-upload-type', 'reels');
    xhr.setRequestHeader('x-vault-index', String(vaultIndex));
    xhr.setRequestHeader('x-access-mode', vault.access);
    xhr.setRequestHeader('Authorization', authHeaders.Authorization);

    if (file.type) {
      xhr.setRequestHeader('Content-Type', file.type);
    }

    if (xhr.upload && options.onProgress) {
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) {
          const percent = Math.round((e.loaded / e.total) * 100);
          const loadedMb = (e.loaded / (1024 * 1024)).toFixed(2);
          options.onProgress(percent, `${loadedMb} / ${fileSizeMb} MB`, vault.name);
        }
      };
    }

    xhr.ontimeout = () => {
      cleanup();
      reject(new Error(`${vault.name} upload timed out after ${Math.round(xhr.timeout / 1000)}s`));
    };

    // BUG FIX: Handle abort event
    xhr.onabort = () => {
      cleanup();
      reject(new DOMException('Upload aborted by user', 'AbortError'));
    };

    xhr.onload = () => {
      cleanup();
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const res = JSON.parse(xhr.responseText);
          resolve({
            url: res.url,
            rawBlobUrl: res.rawBlobUrl || res.url,
            pathname: res.pathname,
            vault: res.vault || vault.name,
            vaultIndex: vaultIndex,
            access: res.access || vault.access,
            fileName: file.name || cleanName,
            fileSize: file.size,
            fileType: file.type || 'video/mp4',
          });
        } catch (err) {
          reject(new Error(`Failed to parse response from ${vault.name}: ${err.message}`));
        }
      } else {
        let errCode = 'UPLOAD_FAILED';
        try {
          const parsed = JSON.parse(xhr.responseText);
          errCode = parsed.code || errCode;
        } catch {}
        reject(new Error(`Vault ${vaultIndex} returned status ${xhr.status} (${errCode})`));
      }
    };

    xhr.onerror = () => {
      cleanup();
      reject(new Error(`Network error uploading to ${vault.name}`));
    };

    xhr.send(file);
  });
}

/**
 * Uploads a short video reel, sequentially routing through NEX-REELS VAULT 0 through 5.
 * If a vault is full, unconfigured, or errors, it cascades to the next vault.
 * If all Blob vaults fail, it falls back to Cloudinary video storage.
 * 
 * @param {File|Blob} file - The video file
 * @param {object} [options]
 * @param {string} [options.uid] - Author UID
 * @param {number} [options.startVault=0] - Initial vault to attempt
 * @param {number} [options.maxDuration=90] - Max duration in seconds for short video reels
 * @param {function(number, string, string):void} [options.onProgress] - (percent, formattedMb, vaultName)
 * @param {function(string, string):void} [options.onVaultSwitch] - (fromVault, toVault)
 * @returns {Promise<{url: string, vault: string, duration: number, fileName: string, fileSize: number, fileType: string}>}
 */
export async function uploadReelVideo(file, options = {}) {
  if (!file) {
    throw new Error('No video file selected.');
  }

  // Duration check in seconds for short video reels
  const duration = await getVideoDuration(file);
  const maxDuration = Number(options.maxDuration) || 90;
  if (!options.allowLongDuration && duration > 0 && duration > maxDuration + 0.5) {
    throw new Error(`Reel length (${formatDurationSeconds(duration)}) exceeds the ${maxDuration}s limit. Please trim shorter before uploading.`);
  }

  const reelTimeoutMs = Math.max(600000, Number(options.timeoutMs) || 600000);

  // 1. Primary Strategy: Multi-Vault Cloudinary Pipeline (Direct CDN chunked video streaming)
  try {
    const cldRes = await uploadVideoToCloudinary(file, {
      folder: 'nexchat-reels',
      timeoutMs: reelTimeoutMs,
      signal: options.signal,
      onXHRCreated: options.onXHRCreated,
      onProgress: (percent, msg, vaultName) => {
        if (options.onProgress) {
          options.onProgress(percent, msg, vaultName || 'Cloudinary Vault Pool');
        }
      },
      onVaultSwitch: options.onVaultSwitch,
    });

    if (cldRes && (cldRes.secure_url || cldRes.url)) {
      console.log(`[NEX-REELS] Successfully saved to ${cldRes.vault || 'Cloudinary Vault Pool'}:`, cldRes.secure_url || cldRes.url);
      return {
        url: cldRes.secure_url || cldRes.url,
        rawBlobUrl: cldRes.secure_url || cldRes.url,
        pathname: cldRes.public_id,
        vault: cldRes.vault || 'Cloudinary Vault Pool',
        vaultIndex: 0,
        access: 'public',
        duration: cldRes.duration || duration,
        fileName: file.name,
        fileSize: file.size,
        fileType: file.type || 'video/mp4',
      };
    }
  } catch (cldErr) {
    if (cldErr && cldErr.name === 'AbortError') throw cldErr;
    console.warn('[NEX-REELS] Cloudinary pool warning, trying ImageKit pool:', cldErr.message);
  }

  // 1.5 ImageKit Multi-Vault Pool (Direct CDN video streaming)
  try {
    const ikRes = await uploadToImageKit(file, {
      folder: '/nexchat-reels',
      uid: options.uid || 'anon',
      timeoutMs: reelTimeoutMs,
      signal: options.signal,
      onXHRCreated: options.onXHRCreated,
      onProgress: options.onProgress,
      onVaultSwitch: options.onVaultSwitch,
    });
    if (ikRes && ikRes.url) {
      console.log(`[NEX-REELS] Successfully saved to ${ikRes.vault || 'ImageKit'}:`, ikRes.url);
      return {
        url: ikRes.url,
        rawBlobUrl: ikRes.downloadUrl || ikRes.url,
        pathname: ikRes.fileId,
        vault: ikRes.vault || 'ImageKit Reels Vault',
        vaultIndex: ikRes.vaultIndex || 0,
        access: 'public',
        duration: duration,
        fileName: file.name,
        fileSize: file.size,
        fileType: file.type || 'video/mp4',
      };
    }
  } catch (ikErr) {
    if (ikErr && ikErr.name === 'AbortError') throw ikErr;
    console.warn('[NEX-REELS] ImageKit pool warning, trying Vercel Blob Direct Multipart:', ikErr.message);
  }

  // 2. Direct Client-Side Vercel Blob Multipart (bypasses 4.5MB serverless limit for ANY video size)
  let lastError = null;
  try {
    const directRes = await uploadDirectToVercelBlob(file, {
      folder: 'reels',
      uid: options.uid || 'anon',
      uploadType: 'reels',
      vaultIndex: 0,
      vaultName: 'NEX-REELS VAULT (Direct)',
      signal: options.signal,
      onProgress: options.onProgress,
    });
    if (directRes && directRes.url) {
      console.log('[NEX-REELS] Successfully saved via Vercel Blob Direct:', directRes.url);
      return {
        ...directRes,
        duration,
      };
    }
  } catch (directErr) {
    if (directErr && directErr.name === 'AbortError') throw directErr;
    console.warn('[NEX-REELS] Vercel Blob Direct warning:', directErr?.message || directErr);
    lastError = directErr;
  }

  // 3. Secondary Fallback: Sequential Vercel Blob Legacy Binary Vaults (only for <= 4MB)
  if (file.size <= 4 * 1024 * 1024) {
    const configuredVaults = REELS_VAULTS.filter(v => v.configured !== false);
    const startVaultIdx = options.startVault !== undefined ? options.startVault : 0;
    const startPos = Math.max(0, configuredVaults.findIndex(v => v.index === startVaultIdx));
    const orderedVaults = [
      ...configuredVaults.slice(startPos),
      ...configuredVaults.slice(0, startPos),
    ].slice(0, 3);

    for (const vaultInfo of orderedVaults) {
      const vaultIdx = vaultInfo.index;
      try {
        if (options.onVaultSwitch && vaultIdx !== startVaultIdx) {
          options.onVaultSwitch(REELS_VAULTS[startVaultIdx]?.name, vaultInfo.name);
        }
        console.log(`[NEX-REELS] Attempting upload to ${vaultInfo.name} (${vaultInfo.access})...`);
        
        const result = await uploadToSingleVault(file, vaultIdx, options);
        console.log(`[NEX-REELS] Successfully saved to ${vaultInfo.name}:`, result.url);
        return {
          ...result,
          duration: duration,
        };
      } catch (err) {
        if (err && err.name === 'AbortError') throw err;
        console.warn(`[NEX-REELS] ${vaultInfo.name} failed:`, err.message);
        lastError = err;
      }
    }
  }

  throw new Error('All cloud video vaults failed or are currently unreachable. Please check your connection/storage configuration and retry.');
}

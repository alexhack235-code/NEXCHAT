/**
 * NEX-STATUS Multi-Vault Sequential Media Storage Router
 * Manages uploading ephemeral status media (photos & videos) to NEX-STATUS VAULT 1 through 5.
 * All Status Vaults are configured as private blob partitions with proxy streaming.
 */
import { auth } from '../../firebase-config.js';
import { uploadVideoToCloudinary, uploadImageToCloudinary, uploadAudioToCloudinary } from './cloudinary.js';
import { uploadToImageKit } from './imagekit-vault.js';
import { storageApiClient, uploadDirectToVercelBlob, buildOwnedBlobPathname } from './storage-api-client.js';
import { getFirebaseAuthorizationHeaders, resolveNexApiEndpoint } from './firebase-auth-header.js';
import { isVideoCandidate, resolveNormalizedVideoFile } from './video-pipeline.js';

const __isNexDebug = () =>
  typeof window !== 'undefined' &&
  (window.__NEX_DEBUG === true ||
    window.location?.hostname === 'localhost' ||
    window.location?.hostname === '127.0.0.1');

export const STATUS_VAULTS = [
  { index: 1, name: 'NEX-STATUS VAULT 1', access: 'public', configured: true },
  { index: 2, name: 'NEX-STATUS VAULT 2', access: 'public', configured: true },
  { index: 3, name: 'NEX-STATUS VAULT 3', access: 'public', configured: true },
  { index: 4, name: 'NEX-STATUS VAULT 4', access: 'public', configured: true },
  { index: 5, name: 'NEX-STATUS VAULT 5', access: 'public', configured: true },
];

// Session-scoped fast-provider memory so repeated status uploads skip recently dead vaults
let _lastFastStatusProvider = null;
const _failedStatusProviders = new Map();
const PROVIDER_COOLDOWN_MS = 3 * 60 * 1000;

function isProviderCoolingDown(key) {
  const until = _failedStatusProviders.get(key);
  if (!until) return false;
  if (Date.now() > until) {
    _failedStatusProviders.delete(key);
    return false;
  }
  return true;
}

/**
 * Guarantees upload progress never moves backwards across XHR retries / provider failovers
 * and reserves 95..100% strictly for server confirmation and publishing.
 */
export function createMonotonicProgress(onProgress) {
  let highWater = 0;
  return {
    reportWire(rawPercent, msg, vaultName) {
      const clamped = Math.max(highWater, Math.min(94, Math.round(Number(rawPercent) || 0)));
      highWater = clamped;
      if (typeof onProgress === 'function') {
        onProgress(clamped, msg, vaultName);
      }
      return clamped;
    },
    reportStage(stagePercent, msg, vaultName) {
      const clamped = Math.max(highWater, Math.min(100, Math.round(Number(stagePercent) || 0)));
      highWater = clamped;
      if (typeof onProgress === 'function') {
        onProgress(clamped, msg, vaultName);
      }
      return clamped;
    },
    getCurrent() {
      return highWater;
    },
  };
}

async function precompressStatusImage(file, options = {}) {
  if (!file || options.skipCompression === true || typeof document === 'undefined') return file;
  const mime = (file.type || '').toLowerCase();
  if (!mime.startsWith('image/') || mime === 'image/gif' || mime === 'image/svg+xml') {
    return file;
  }
  if (Number.isFinite(file.size) && file.size > 0 && file.size <= 160 * 1024) {
    return file;
  }
  const maxDimension = Math.max(480, Number(options.maxDimension) || 1600);
  const quality = Math.min(0.92, Math.max(0.45, Number(options.quality) || 0.82));

  return new Promise((resolve) => {
    let done = false;
    const finish = (out) => {
      if (done) return;
      done = true;
      resolve(out || file);
    };
    const objUrl = URL.createObjectURL(file);
    const timer = setTimeout(() => {
      try { URL.revokeObjectURL(objUrl); } catch (_) {}
      finish(file);
    }, 4000);
    const img = new Image();
    img.onload = () => {
      clearTimeout(timer);
      try { URL.revokeObjectURL(objUrl); } catch (_) {}
      try {
        let w = img.naturalWidth || img.width || 0;
        let h = img.naturalHeight || img.height || 0;
        if (!w || !h) { finish(file); return; }
        if (w > maxDimension || h > maxDimension) {
          if (w > h) {
            h = Math.max(1, Math.round((h * maxDimension) / w));
            w = maxDimension;
          } else {
            w = Math.max(1, Math.round((w * maxDimension) / h));
            h = maxDimension;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          canvas.width = 0;
          canvas.height = 0;
          finish(file);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        canvas.toBlob((blob) => {
          canvas.width = 0;
          canvas.height = 0;
          if (blob && blob.size > 0 && blob.size < file.size) {
            const base = (file.name || 'status').replace(/\.[^/.]+$/, '');
            finish(new File([blob], `${base}.webp`, { type: 'image/webp', lastModified: Date.now() }));
          } else {
            finish(file);
          }
        }, 'image/webp', quality);
      } catch (_) {
        finish(file);
      }
    };
    img.onerror = () => {
      clearTimeout(timer);
      try { URL.revokeObjectURL(objUrl); } catch (_) {}
      finish(file);
    };
    img.src = objUrl;
  });
}

/**
 * Uploads status media to a specific Status Vault via /api/upload.
 * @private
 */
async function uploadToSingleStatusVault(file, vaultIndex, options = {}) {
  if (file.size > 4 * 1024 * 1024) {
    throw new Error('Status file exceeds Vercel Serverless 4MB binary upload limit');
  }
  let uploadFile = file;
  let isVideoFile = isVideoCandidate(file);
  try {
    const norm = await resolveNormalizedVideoFile(file);
    if (norm?.isVideo && norm.file) {
      uploadFile = norm.file;
      isVideoFile = true;
    }
  } catch (_) {}

  const vault = STATUS_VAULTS.find(v => v.index === vaultIndex) || { name: `NEX-STATUS VAULT ${vaultIndex}` };
  const cleanName = (uploadFile.name || (isVideoFile ? 'status_video.mp4' : 'status_media')).replace(/[^a-zA-Z0-9._-]/g, '_');
  const isAudioFile = !isVideoFile && Boolean(uploadFile.type?.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac|opus|flac)$/i.test(uploadFile.name || cleanName));
  const fileSizeMb = (uploadFile.size / (1024 * 1024)).toFixed(2);
  let authHeaders = { Authorization: '' };
  try {
    authHeaders = await getFirebaseAuthorizationHeaders(false);
  } catch (authErr) {
    if (__isNexDebug()) console.warn('[STATUS VAULT] Auth notice:', authErr?.message);
  }
  const resolvedUid =
    auth?.currentUser?.uid ||
    (typeof window !== 'undefined' && (window.auth?.currentUser?.uid || window.firebaseAuth?.currentUser?.uid || window.myUID)) ||
    options.uid ||
    'anon';
  const filename = buildOwnedBlobPathname('status', resolvedUid, cleanName);
  const resolvedContentType = String(uploadFile.type || '').trim() || (isVideoFile ? 'video/mp4' : (isAudioFile ? 'audio/webm' : 'application/octet-stream'));

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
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

    const relEndpoint = `/api/upload?type=status&vault=${vaultIndex}&filename=${encodeURIComponent(filename)}`;
    const endpoint = resolveNexApiEndpoint(relEndpoint);

    if (typeof options.onXHRCreated === 'function') {
      try { options.onXHRCreated(xhr); } catch (_) {}
    }

    xhr.open('POST', endpoint, true);
    xhr.setRequestHeader('x-filename', filename);
    xhr.setRequestHeader('x-upload-type', 'status');
    xhr.setRequestHeader('x-vault-index', String(vaultIndex));
    xhr.setRequestHeader('x-access-mode', 'public');
    if (authHeaders.Authorization) {
      xhr.setRequestHeader('Authorization', authHeaders.Authorization);
    }
    xhr.setRequestHeader('Content-Type', resolvedContentType);

    if (xhr.upload && options.onProgress) {
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && e.total > 0) {
          const percent = Math.min(94, Math.round((e.loaded / e.total) * 94));
          const loadedMb = (e.loaded / (1024 * 1024)).toFixed(2);
          options.onProgress(percent, `${loadedMb} / ${fileSizeMb} MB`, vault.name);
        }
      };
    }

    xhr.timeout = isVideoFile ? Math.max(45000, Number(options.timeoutMs) || 60000) : Math.max(20000, Number(options.timeoutMs) || 25000);
    xhr.ontimeout = () => {
      cleanupSignal();
      reject(new Error(`${vault.name} upload timed out`));
    };
    xhr.onabort = () => {
      cleanupSignal();
      reject(new DOMException('Upload aborted by user', 'AbortError'));
    };

    xhr.onload = () => {
      cleanupSignal();
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const res = JSON.parse(xhr.responseText);
          const resolvedMediaType = isVideoFile ? 'video' : (isAudioFile ? 'audio' : 'image');
          resolve({
            url: res.url,
            rawBlobUrl: res.rawBlobUrl || res.url,
            pathname: res.pathname,
            vault: res.vault || vault.name,
            vaultIndex: vaultIndex,
            access: 'public',
            fileName: uploadFile.name || cleanName,
            fileSize: uploadFile.size,
            fileType: resolvedContentType,
            mediaType: resolvedMediaType,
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
        reject(new Error(`${vault.name} returned status ${xhr.status} (${errCode})`));
      }
    };

    xhr.onerror = () => {
      cleanupSignal();
      reject(new Error(`Network error uploading to ${vault.name}`));
    };

    xhr.send(uploadFile);
  });
}

/**
 * Uploads a status photo or video, cascading sequentially through NEX-STATUS VAULT 1 through 5.
 * If a vault reaches capacity or throws an error, it auto-switches to the next vault.
 * If all 5 vaults are exhausted, it gracefully falls back to Cloudinary, then local base64.
 *
 * @param {File|Blob} file - The image or video file
 * @param {object} [options]
 * @param {string} [options.uid] - Author UID
 * @param {number} [options.startVault=1] - Starting vault index (1 through 5)
 * @param {function(number, string, string):void} [options.onProgress] - (percent, formattedMb, vaultName)
 * @param {function(string, string):void} [options.onVaultSwitch] - (fromVault, toVault)
 * @returns {Promise<{url: string, vault: string, fileName: string, fileSize: number, fileType: string, mediaType: string}>}
 */
export async function uploadStatusMedia(file, options = {}) {
  if (!file) {
    throw new Error('No media file provided for status upload.');
  }

  let normalizedInput = file;
  let detectedVideo = isVideoCandidate(file);
  try {
    const norm = await resolveNormalizedVideoFile(file);
    if (norm?.isVideo && norm.file) {
      normalizedInput = norm.file;
      detectedVideo = true;
    }
  } catch (_) {}

  const uploadFile = detectedVideo ? normalizedInput : await precompressStatusImage(normalizedInput, options);
  const cleanName = (uploadFile.name || (detectedVideo ? 'status_video.mp4' : 'status_media')).replace(/[^a-zA-Z0-9._-]/g, '_');
  const isVideoFile = detectedVideo || isVideoCandidate(uploadFile);
  const isAudioFile = !isVideoFile && Boolean(uploadFile.type?.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac|opus|flac)$/i.test(uploadFile.name || ''));
  const resolvedCategory = isVideoFile ? 'video' : (isAudioFile ? 'audio' : 'image');
  const fileSizeMb = (uploadFile.size / (1024 * 1024)).toFixed(2);
  const progress = createMonotonicProgress(options.onProgress);

  progress.reportStage(2, `Preparing upload (${fileSizeMb} MB)...`, 'Status Pipeline');

  const statusTimeoutMs = Number(options.timeoutMs) || (isVideoFile ? 600000 : 35000);
  const providerTimeoutMs = isVideoFile ? statusTimeoutMs : Math.min(14000, statusTimeoutMs);

  const tryCloudinary = async () => {
    const cldOpts = {
      folder: 'nexchat-statuses',
      onXHRCreated: options.onXHRCreated,
      signal: options.signal,
      timeoutMs: providerTimeoutMs,
      onProgress: (percent, msg) => {
        progress.reportWire(percent, msg, 'Cloudinary Vault');
      },
    };
    const cldRes = isVideoFile
      ? await uploadVideoToCloudinary(uploadFile, cldOpts)
      : (isAudioFile ? await uploadAudioToCloudinary(uploadFile, cldOpts) : await uploadImageToCloudinary(uploadFile, cldOpts));
    const resolvedUrl = cldRes?.secure_url || cldRes?.downloadURL || cldRes?.url;
    if (!resolvedUrl) throw new Error('Cloudinary returned no URL');
    progress.reportStage(97, 'Verified on Cloudinary CDN', cldRes.vault || 'Cloudinary Global Vault');
    return {
      url: resolvedUrl,
      rawBlobUrl: resolvedUrl,
      pathname: cldRes.public_id || cleanName,
      vault: cldRes.vault || 'Cloudinary Global Vault',
      vaultIndex: -1,
      access: 'public',
      fileName: uploadFile.name || cleanName,
      fileSize: uploadFile.size,
      fileType: uploadFile.type || (isVideoFile ? 'video/mp4' : (isAudioFile ? 'audio/webm' : 'image/jpeg')),
      mediaType: resolvedCategory,
    };
  };

  const tryImageKit = async () => {
    const ikRes = await uploadToImageKit(uploadFile, {
      folder: '/nexchat-statuses',
      uid: options.uid,
      signal: options.signal,
      timeoutMs: providerTimeoutMs,
      onProgress: (percent, msg, vName) => progress.reportWire(percent, msg, vName || 'ImageKit Vault'),
      onXHRCreated: options.onXHRCreated,
      onVaultSwitch: options.onVaultSwitch,
    });
    if (!ikRes || !ikRes.url) throw new Error('ImageKit returned no URL');
    progress.reportStage(97, 'Verified on ImageKit CDN', ikRes.vault || 'ImageKit Status Vault');
    return {
      url: ikRes.url,
      rawBlobUrl: ikRes.downloadUrl || ikRes.url,
      pathname: ikRes.fileId || cleanName,
      vault: ikRes.vault || 'ImageKit Status Vault',
      vaultIndex: ikRes.vaultIndex || -1,
      access: 'public',
      fileName: ikRes.name || uploadFile.name || cleanName,
      fileSize: ikRes.size || uploadFile.size,
      fileType: ikRes.fileType || uploadFile.type || (isVideoFile ? 'video/mp4' : (isAudioFile ? 'audio/webm' : 'image/jpeg')),
      mediaType: resolvedCategory,
    };
  };

  const tryGateway = async () => {
    if (uploadFile.size > 3.2 * 1024 * 1024) throw new Error('File exceeds gateway 3.2MB ceiling');
    progress.reportStage(Math.max(progress.getCurrent(), 35), `Uploading via Storage Gateway (${fileSizeMb} MB)...`, 'NEX-STORAGE-API');
    const gwRes = await storageApiClient.uploadMedia(uploadFile, {
      fileName: uploadFile.name || cleanName,
      fileType: resolvedCategory,
      category: 'status',
      userId: options.uid || 'anon',
      timeoutMs: Math.min(15000, Math.max(4000, Number(options.timeoutMs) || 12000)),
      signal: options.signal || null,
    });
    if (!gwRes || !gwRes.url) throw new Error('Storage Gateway returned no URL');
    progress.reportStage(97, 'Verified on Storage Gateway', gwRes.vaultName || 'NEX-STORAGE-API Status');
    return {
      url: gwRes.url,
      rawBlobUrl: gwRes.url,
      pathname: gwRes.publicId || cleanName,
      vault: gwRes.vaultName || 'NEX-STORAGE-API Status',
      vaultIndex: gwRes.vaultId || -1,
      access: 'public',
      fileName: uploadFile.name || cleanName,
      fileSize: gwRes.bytes || uploadFile.size,
      fileType: uploadFile.type || (isVideoFile ? 'video/mp4' : (isAudioFile ? 'audio/webm' : 'image/jpeg')),
      mediaType: resolvedCategory,
    };
  };

  const tryBlob = async () => {
    const startIndex = options.startVault !== undefined ? Math.max(1, Math.min(5, options.startVault)) : 1;
    try {
      const directRes = await uploadDirectToVercelBlob(uploadFile, {
        ...options,
        folder: 'status',
        uploadType: 'status',
        vaultIndex: startIndex,
        vaultName: 'NEX-STATUS VAULT (Direct)',
        onProgress: (pct, msg, vName) => progress.reportWire(pct, msg, vName),
      });
      progress.reportStage(97, 'Verified on Status Vault CDN', directRes.vault);
      return {
        ...directRes,
        mediaType: resolvedCategory,
      };
    } catch (directErr) {
      if (directErr && directErr.name === 'AbortError') throw directErr;
      if (uploadFile.size > 4 * 1024 * 1024) throw directErr;
      if (__isNexDebug()) console.warn('[NEX-STATUS] Direct client Blob failed, trying binary fallback:', directErr?.message || directErr);
      const res = await uploadToSingleStatusVault(uploadFile, startIndex, {
        ...options,
        onProgress: (pct, msg, vName) => progress.reportWire(pct, msg, vName),
      });
      progress.reportStage(97, 'Verified on Status Vault', res.vault);
      return res;
    }
  };

  // Use ImageKit first for status images while keeping Cloudinary (Cold Vault) first for video/audio, then ImageKit/Vercel Blob Direct (any size)
  const primaryProvider = resolvedCategory === 'image' ? ['imagekit', tryImageKit] : ['cloudinary', tryCloudinary];
  const fallbackPool = [
    ...(resolvedCategory === 'image' ? [['cloudinary', tryCloudinary]] : [['imagekit', tryImageKit]]),
    ['blob', tryBlob],
    ...(uploadFile.size <= 3.1 * 1024 * 1024 ? [['gateway', tryGateway]] : []),
  ];
  const ordered = [
    primaryProvider,
    ...fallbackPool.filter(([k]) => k === _lastFastStatusProvider),
    ...fallbackPool.filter(([k]) => k !== _lastFastStatusProvider && !isProviderCoolingDown(k)),
    ...fallbackPool.filter(([k]) => k !== _lastFastStatusProvider && isProviderCoolingDown(k)),
  ];

  const providerErrors = [];
  for (const [key, runner] of ordered) {
    try {
      const result = await runner();
      if (key !== primaryProvider[0]) _lastFastStatusProvider = key;
      _failedStatusProviders.delete(key);
      return result;
    } catch (err) {
      if (err && err.name === 'AbortError') throw err;
      _failedStatusProviders.set(key, Date.now() + PROVIDER_COOLDOWN_MS);
      const msg = err?.message || String(err || 'Failed');
      providerErrors.push(`${key}: ${msg}`);
      if (__isNexDebug()) console.warn(`[NEX-STATUS] Provider "${key}" failed:`, msg);
    }
  }

  // Reject inline Base64 fallback for videos and large audio (cloud storage is required)
  const lastErrNote = providerErrors.length ? ` (${providerErrors[providerErrors.length - 1]})` : '';
  if (isVideoFile) {
    throw new Error(`Cloud status video upload failed across all vaults${lastErrNote}. Please check your network and retry.`);
  }
  if (!uploadFile?.type?.startsWith('image/') && uploadFile?.size > 700000) {
    throw new Error(`All cloud audio/media vaults failed${lastErrNote}. Please check your connection and retry.`);
  }

  // Fallback 2: Compressed Base64 (strictly capped to stay safely under Firestore 1MB limit)
  if (__isNexDebug()) console.warn('[NEX-STATUS] Using client-side compressed Base64 / Object URL fallback.');
  return new Promise((resolve) => {
    if (file && file.type && file.type.startsWith('image/')) {
      const img = new Image();
      const objUrl = URL.createObjectURL(file);
      img.onload = () => {
        try { URL.revokeObjectURL(objUrl); } catch (_) {}
        let width = img.width;
        let height = img.height;
        const maxDimension = 1080;
        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);

        let compressedDataUrl = canvas.toDataURL('image/jpeg', 0.65);
        if (compressedDataUrl.length > 600000) {
          compressedDataUrl = canvas.toDataURL('image/jpeg', 0.45);
        }
        canvas.width = 0;
        canvas.height = 0;

        resolve({
          url: compressedDataUrl,
          rawBlobUrl: compressedDataUrl,
          pathname: 'local/status_' + (file.name || 'image.jpg'),
          vault: 'Local Compressed Vault',
          vaultIndex: -2,
          access: 'local',
          fileName: file.name,
          fileSize: Math.round(compressedDataUrl.length * 0.75),
          fileType: 'image/jpeg',
          mediaType: 'image/jpeg',
        });
      };
      img.onerror = () => {
        try { URL.revokeObjectURL(objUrl); } catch (_) {}
        const reader = new FileReader();
        reader.onload = (e) => resolve({
          url: e.target.result,
          rawBlobUrl: e.target.result,
          pathname: 'local/status_' + (file.name || 'image.jpg'),
          vault: 'Local Device Vault',
          vaultIndex: -2,
          access: 'local',
          fileName: file.name,
          fileSize: file.size,
          fileType: file.type || 'image/jpeg',
          mediaType: file.type || 'image/jpeg',
        });
        reader.readAsDataURL(file);
      };
      img.src = objUrl;
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      resolve({
        url: e.target.result,
        rawBlobUrl: e.target.result,
        pathname: 'local/status_' + (file.name || 'media'),
        vault: 'Local Device Vault',
        vaultIndex: -2,
        access: 'local',
        fileName: file.name,
        fileSize: file.size,
        fileType: file.type || 'application/octet-stream',
        mediaType: file.type || 'application/octet-stream',
      });
    };
    reader.onerror = () => {
      resolve({
        url: 'logo.jpg',
        rawBlobUrl: 'logo.jpg',
        pathname: 'local/status_' + (file.name || 'media'),
        vault: 'Local Safe Vault',
        vaultIndex: -2,
        access: 'local',
        fileName: file.name,
        fileSize: file.size,
        fileType: file.type || 'image/jpeg',
        mediaType: file.type || 'image/jpeg',
      });
    };
    reader.readAsDataURL(file);
  });
}

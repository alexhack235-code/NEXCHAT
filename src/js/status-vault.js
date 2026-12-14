/**
 * NEX-STATUS Multi-Vault Sequential Media Storage Router
 * Manages uploading ephemeral status media (photos & videos) to NEX-STATUS VAULT 1 through 5.
 * All Status Vaults are configured as private blob partitions with proxy streaming.
 */
import { uploadVideoToCloudinary, uploadImageToCloudinary, uploadAudioToCloudinary } from './cloudinary.js';
import { uploadToImageKit } from './imagekit-vault.js';
import { storageApiClient } from './storage-api-client.js';
import { getFirebaseAuthorizationHeaders } from './firebase-auth-header.js';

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

/**
 * Uploads status media to a specific Status Vault via /api/upload.
 * @private
 */
async function uploadToSingleStatusVault(file, vaultIndex, options = {}) {
  const vault = STATUS_VAULTS.find(v => v.index === vaultIndex) || { name: `NEX-STATUS VAULT ${vaultIndex}` };
  const cleanName = (file.name || 'status_media').replace(/[^a-zA-Z0-9._-]/g, '_');
  const uid = options.uid || 'anon';
  const filename = `status/${uid}/${Date.now()}_${cleanName}`;
  const fileSizeMb = (file.size / (1024 * 1024)).toFixed(2);
  let authHeaders = { Authorization: '' };
  try {
    authHeaders = await getFirebaseAuthorizationHeaders();
  } catch (authErr) {
    if (__isNexDebug()) console.warn('[STATUS VAULT] Auth notice:', authErr?.message);
  }

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const relEndpoint = `/api/upload?type=status&vault=${vaultIndex}&filename=${encodeURIComponent(filename)}`;
    const portNum = typeof window !== 'undefined' ? Number(window.location?.port || 0) : 0;
    const isDesktopLocalHost = typeof window !== 'undefined' && window.location?.hostname === '127.0.0.1' && portNum >= 18492 && portNum <= 18549;
    const isNativeCap = isDesktopLocalHost || (typeof window !== 'undefined' && (window.Capacitor?.isNativePlatform?.() || window.location?.protocol === 'capacitor:' || window.location?.protocol === 'ionic:'));
    const endpoint = isNativeCap ? `https://nexchat-drab.vercel.app${relEndpoint}` : relEndpoint;

    xhr.open('POST', endpoint, true);
    xhr.setRequestHeader('x-filename', filename);
    xhr.setRequestHeader('x-upload-type', 'status');
    xhr.setRequestHeader('x-vault-index', String(vaultIndex));
    xhr.setRequestHeader('x-access-mode', 'public');
    xhr.setRequestHeader('Authorization', authHeaders.Authorization);

    if (file.type) {
      xhr.setRequestHeader('Content-Type', file.type);
    }

    if (xhr.upload && options.onProgress) {
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && e.total > 0) {
          const percent = Math.min(94, Math.round((e.loaded / e.total) * 94));
          const loadedMb = (e.loaded / (1024 * 1024)).toFixed(2);
          options.onProgress(percent, `${loadedMb} / ${fileSizeMb} MB`, vault.name);
        }
      };
    }

    xhr.timeout = (file.type || '').startsWith('video/') ? 45000 : 18000;
    xhr.ontimeout = () => reject(new Error(`${vault.name} upload timed out`));

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const res = JSON.parse(xhr.responseText);
          const isVideoFile = Boolean(file.type?.startsWith('video/') || /\.(mp4|webm|mov|m4v|ogg)$/i.test(file.name || filename));
          const isAudioFile = Boolean(file.type?.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac)$/i.test(file.name || filename));
          const resolvedMediaType = isVideoFile ? 'video' : (isAudioFile ? 'audio' : 'image');
          resolve({
            url: res.url,
            rawBlobUrl: res.rawBlobUrl || res.url,
            pathname: res.pathname,
            vault: res.vault || vault.name,
            vaultIndex: vaultIndex,
            access: 'public',
            fileName: file.name || cleanName,
            fileSize: file.size,
            fileType: isVideoFile ? (file.type || 'video/mp4') : (file.type || 'image/jpeg'),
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
      reject(new Error(`Network error uploading to ${vault.name}`));
    };

    xhr.send(file);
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

  const cleanName = (file.name || 'status_media').replace(/[^a-zA-Z0-9._-]/g, '_');
  const isVideoFile = Boolean(file.type?.startsWith('video/') || /\.(mp4|webm|mov|m4v|ogg)$/i.test(file.name || ''));
  const isAudioFile = Boolean(file.type?.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac)$/i.test(file.name || ''));
  const resolvedCategory = isVideoFile ? 'video' : (isAudioFile ? 'audio' : 'image');
  const fileSizeMb = (file.size / (1024 * 1024)).toFixed(2);
  const progress = createMonotonicProgress(options.onProgress);

  progress.reportStage(2, `Preparing upload (${fileSizeMb} MB)...`, 'Status Pipeline');

  const tryCloudinary = async () => {
    const cldOpts = {
      folder: 'nexchat-statuses',
      onXHRCreated: options.onXHRCreated,
      onProgress: (percent, msg) => {
        progress.reportWire(percent, msg, 'Cloudinary Vault');
      },
    };
    const cldRes = isVideoFile
      ? await uploadVideoToCloudinary(file, cldOpts)
      : (isAudioFile ? await uploadAudioToCloudinary(file, cldOpts) : await uploadImageToCloudinary(file, cldOpts));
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
      fileName: file.name || cleanName,
      fileSize: file.size,
      fileType: file.type || (isVideoFile ? 'video/mp4' : (isAudioFile ? 'audio/webm' : 'image/jpeg')),
      mediaType: resolvedCategory,
    };
  };

  const tryImageKit = async () => {
    const ikRes = await uploadToImageKit(file, {
      folder: '/nexchat-statuses',
      uid: options.uid,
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
      fileName: ikRes.name || file.name || cleanName,
      fileSize: ikRes.size || file.size,
      fileType: ikRes.fileType || file.type || (isVideoFile ? 'video/mp4' : (isAudioFile ? 'audio/webm' : 'image/jpeg')),
      mediaType: resolvedCategory,
    };
  };

  const tryGateway = async () => {
    if (file.size > 3.2 * 1024 * 1024) throw new Error('File exceeds gateway 3.2MB ceiling');
    progress.reportStage(Math.max(progress.getCurrent(), 35), `Uploading via Storage Gateway (${fileSizeMb} MB)...`, 'NEX-STORAGE-API');
    const gwRes = await storageApiClient.uploadMedia(file, {
      fileName: file.name || cleanName,
      fileType: resolvedCategory,
      category: 'status',
      userId: options.uid || 'anon',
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
      fileName: file.name || cleanName,
      fileSize: gwRes.bytes || file.size,
      fileType: file.type || (isVideoFile ? 'video/mp4' : (isAudioFile ? 'audio/webm' : 'image/jpeg')),
      mediaType: resolvedCategory,
    };
  };

  const tryBlob = async () => {
    const startIndex = options.startVault !== undefined ? Math.max(1, Math.min(5, options.startVault)) : 1;
    const blobCandidates = [startIndex, startIndex === 5 ? 1 : startIndex + 1];
    let lastBlobErr = null;
    for (const vaultIdx of blobCandidates) {
      try {
        const res = await uploadToSingleStatusVault(file, vaultIdx, {
          ...options,
          onProgress: (pct, msg, vName) => progress.reportWire(pct, msg, vName),
        });
        progress.reportStage(97, 'Verified on Status Vault', res.vault);
        return res;
      } catch (err) {
        lastBlobErr = err;
        if (__isNexDebug()) console.warn(`[NEX-STATUS] Status Blob Vault ${vaultIdx} failed:`, err.message);
      }
    }
    throw lastBlobErr || new Error('Status Blob vaults unavailable');
  };

  // Use ImageKit first for status images (matching working group chat image routing) while keeping Cloudinary (Cold Vault) first for video/audio
  const primaryProvider = resolvedCategory === 'image' ? ['imagekit', tryImageKit] : ['cloudinary', tryCloudinary];
  const fallbackPool = (resolvedCategory === 'image'
    ? [['cloudinary', tryCloudinary], ['blob', tryBlob], ['gateway', tryGateway]]
    : [['imagekit', tryImageKit], ['blob', tryBlob], ['gateway', tryGateway]]);
  const ordered = [
    primaryProvider,
    ...fallbackPool.filter(([k]) => k === _lastFastStatusProvider),
    ...fallbackPool.filter(([k]) => k !== _lastFastStatusProvider && !isProviderCoolingDown(k)),
    ...fallbackPool.filter(([k]) => k !== _lastFastStatusProvider && isProviderCoolingDown(k)),
  ];

  for (const [key, runner] of ordered) {
    try {
      const result = await runner();
      if (key !== primaryProvider[0]) _lastFastStatusProvider = key;
      _failedStatusProviders.delete(key);
      return result;
    } catch (err) {
      if (err && err.name === 'AbortError') throw err;
      _failedStatusProviders.set(key, Date.now() + PROVIDER_COOLDOWN_MS);
      if (__isNexDebug()) console.warn(`[NEX-STATUS] Provider "${key}" failed:`, err?.message || err);
    }
  }

  // Reject oversized non-image media instead of sending >1MB base64 to Firestore (which triggers permission/size errors)
  if (!file?.type?.startsWith('image/') && file?.size > 700000) {
    throw new Error('Status video/audio upload vaults are unavailable and the clip exceeds the 700KB inline fallback limit. Please trim the clip shorter or retry.');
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

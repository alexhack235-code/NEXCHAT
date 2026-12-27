import {
  uploadMediaToCloudinary,
  uploadVideoToCloudinary,
  uploadImageToCloudinary,
  uploadAudioToCloudinary,
  uploadDocumentToCloudinary,
  getActiveCloudinaryVaults
} from './cloudinary.js';
import { auth } from '../../firebase-config.js';
import { getFirebaseAuthorizationHeaders, resolveNexApiEndpoint } from './firebase-auth-header.js';
import { uploadToImageKit } from './imagekit-vault.js';
import { storageApiClient, uploadDirectToVercelBlob, buildOwnedBlobPathname } from './storage-api-client.js';
import { isVideoCandidate, resolveNormalizedVideoFile } from './video-pipeline.js';

const __isNexDebug = () =>
  typeof window !== 'undefined' &&
  (window.__NEX_DEBUG === true ||
    window.location?.hostname === 'localhost' ||
    window.location?.hostname === '127.0.0.1');

export {
  uploadMediaToCloudinary,
  uploadVideoToCloudinary,
  uploadImageToCloudinary,
  uploadAudioToCloudinary,
  uploadDocumentToCloudinary,
  getActiveCloudinaryVaults
};
export { uploadReelVideo, REELS_VAULTS } from './reels-vault.js';
export { uploadStatusMedia, STATUS_VAULTS } from './status-vault.js';
export { uploadToImageKit, storageApiClient, uploadDirectToVercelBlob };

/**
 * Uploads a media file (voice note, audio, document, image) to Vercel Blob.
 * 
 * @param {File|Blob} file - The file or blob to upload
 * @param {object} options
 * @param {string} options.folder - Destination subfolder (e.g. 'voice-notes', 'attachments')
 * @param {string} options.uid - Sender UID
 * @param {'public'|'private'} [options.access='public'] - Access level
 * @param {function(number, string):void} [options.onProgress] - Progress callback (percentage 0-100, formatted size)
 * @returns {Promise<{url: string, downloadUrl?: string, pathname: string, fileName: string, fileSize: number, fileType: string}>}
 */
const _failedMediaProviders = new Map();
const MEDIA_PROVIDER_COOLDOWN_MS = 2 * 60 * 1000;

function isMediaProviderCoolingDown(label) {
  const until = _failedMediaProviders.get(label);
  if (!until) return false;
  if (Date.now() > until) {
    _failedMediaProviders.delete(label);
    return false;
  }
  return true;
}

function canvasToBlobAsync(canvas, mimeType, quality) {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob || null), mimeType, quality);
    } catch (_) {
      resolve(null);
    }
  });
}

/**
 * Pre-compresses raster images via canvas resize + WebP/JPEG tuning BEFORE hitting cloud providers.
 * Skips non-images, animated GIFs, SVGs, and already-small files.
 *
 * @param {File|Blob} file
 * @param {object} [options]
 * @returns {Promise<File|Blob>}
 */
export async function precompressImageForUpload(file, options = {}) {
  if (!file || options.skipCompression === true || typeof document === 'undefined') return file;
  const mime = (file.type || '').toLowerCase();
  if (!mime.startsWith('image/') || mime === 'image/gif' || mime === 'image/svg+xml') {
    return file;
  }
  const minBytes = Number(options.minPrecompressBytes ?? 160 * 1024);
  if (Number.isFinite(file.size) && file.size > 0 && file.size <= minBytes) {
    return file;
  }

  const maxDimension = Math.max(320, Number(options.maxDimension) || 1600);
  const initialQuality = Math.min(0.95, Math.max(0.4, Number(options.quality) || 0.82));

  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result || file);
    };

    const objUrl = URL.createObjectURL(file);
    const safetyTimer = setTimeout(() => {
      try { URL.revokeObjectURL(objUrl); } catch (_) {}
      finish(file);
    }, 4000);

    const img = new Image();
    img.onload = async () => {
      clearTimeout(safetyTimer);
      try { URL.revokeObjectURL(objUrl); } catch (_) {}
      try {
        let width = img.naturalWidth || img.width || 0;
        let height = img.naturalHeight || img.height || 0;
        if (!width || !height) {
          finish(file);
          return;
        }
        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.max(1, Math.round((height * maxDimension) / width));
            width = maxDimension;
          } else {
            width = Math.max(1, Math.round((width * maxDimension) / height));
            height = maxDimension;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          canvas.width = 0;
          canvas.height = 0;
          finish(file);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);

        let blob = await canvasToBlobAsync(canvas, 'image/webp', initialQuality);
        let outMime = 'image/webp';
        let outExt = '.webp';
        if (!blob || blob.type !== 'image/webp') {
          blob = await canvasToBlobAsync(canvas, 'image/jpeg', initialQuality);
          outMime = 'image/jpeg';
          outExt = '.jpg';
        }
        if (blob && blob.size > 1200 * 1024) {
          const tighter = await canvasToBlobAsync(canvas, outMime, Math.max(0.55, initialQuality - 0.14));
          if (tighter && tighter.size > 0 && tighter.size < blob.size) {
            blob = tighter;
          }
        }

        canvas.width = 0;
        canvas.height = 0;

        if (blob && blob.size > 0 && blob.size < file.size) {
          const baseName = (file.name || 'image').replace(/\.[^/.]+$/, '');
          const compressedFile = new File([blob], `${baseName}${outExt}`, {
            type: outMime,
            lastModified: Date.now(),
          });
          finish(compressedFile);
          return;
        }
      } catch (_) {}
      finish(file);
    };
    img.onerror = () => {
      clearTimeout(safetyTimer);
      try { URL.revokeObjectURL(objUrl); } catch (_) {}
      finish(file);
    };
    img.src = objUrl;
  });
}

async function uploadMediaBlobBinary(file, options = {}) {
  if (!file) throw new Error('No file provided for upload');

  let uploadFile = file;
  let isVideo = isVideoCandidate(file);
  try {
    const norm = await resolveNormalizedVideoFile(file);
    if (norm?.isVideo && norm.file) {
      uploadFile = norm.file;
      isVideo = true;
    }
  } catch (_) {}

  if (uploadFile.size > 4 * 1024 * 1024) {
    throw new Error('File exceeds Vercel Serverless 4MB binary upload limit');
  }

  let authHeaders = { Authorization: '' };
  try {
    authHeaders = await getFirebaseAuthorizationHeaders(false);
  } catch (authErr) {
    if (__isNexDebug()) console.warn('[MEDIA UPLOAD] Auth notice:', authErr?.message);
  }

  const folder = options.folder || 'attachments';
  const resolvedUid =
    auth?.currentUser?.uid ||
    (typeof window !== 'undefined' && (window.auth?.currentUser?.uid || window.firebaseAuth?.currentUser?.uid || window.myUID)) ||
    options.uid ||
    'anon';
  const uid = resolvedUid;
  const access = options.access || 'public';
  const cleanName = (uploadFile.name || (isVideo ? 'video.mp4' : 'file')).replace(/[^a-zA-Z0-9._-]/g, '_');
  const filename = buildOwnedBlobPathname(folder, uid, cleanName);
  const contentType = String(uploadFile.type || '').trim() || (isVideo ? 'video/mp4' : 'application/octet-stream');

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

    const relUrl = `/api/upload?type=${encodeURIComponent(isVideo ? 'video' : 'media')}&access=${encodeURIComponent(access)}&filename=${encodeURIComponent(filename)}`;
    const url = resolveNexApiEndpoint(relUrl);

    if (typeof options.onXHRCreated === 'function') {
      try { options.onXHRCreated(xhr); } catch (_) {}
    }

    xhr.open('POST', url, true);
    xhr.setRequestHeader('x-filename', filename);
    xhr.setRequestHeader('x-upload-type', isVideo ? 'video' : 'media');
    xhr.setRequestHeader('x-access-mode', access);
    if (authHeaders.Authorization) {
      xhr.setRequestHeader('Authorization', authHeaders.Authorization);
    }
    xhr.setRequestHeader('Content-Type', contentType);

    if (xhr.upload && options.onProgress) {
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && e.total > 0) {
          const percent = Math.min(94, Math.round((e.loaded / e.total) * 94));
          const loadedMb = (e.loaded / (1024 * 1024)).toFixed(2);
          const totalMb = (e.total / (1024 * 1024)).toFixed(2);
          options.onProgress(percent, `${loadedMb} / ${totalMb} MB`);
        }
      };
    }

    xhr.onabort = () => {
      cleanupSignal();
      reject(new DOMException('Upload aborted by user', 'AbortError'));
    };

    xhr.onload = () => {
      cleanupSignal();
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const res = JSON.parse(xhr.responseText);
          resolve({
            url: res.url,
            downloadUrl: res.downloadUrl || res.url,
            pathname: res.pathname,
            fileName: uploadFile.name || cleanName,
            fileSize: uploadFile.size,
            fileType: contentType,
          });
        } catch (err) {
          reject(new Error('Failed to parse upload response'));
        }
      } else {
        if (__isNexDebug()) console.warn('Vercel Blob endpoint returned non-200 status:', xhr.status);
        reject(new Error(`Vercel Blob upload failed with status ${xhr.status}: ${xhr.statusText || 'Endpoint unavailable'}`));
      }
    };

    xhr.timeout = isVideo ? Math.max(45000, Number(options.timeoutMs) || 60000) : Math.max(20000, Number(options.timeoutMs) || 25000);
    xhr.ontimeout = () => {
      cleanupSignal();
      reject(new Error(`File upload timed out after ${Math.round(xhr.timeout / 1000)}s`));
    };
    xhr.onerror = () => {
      cleanupSignal();
      reject(new Error("Network error occurred during file upload"));
    };

    xhr.send(uploadFile);
  });
}

/**
 * Uploads a media file (video, voice note, audio, document, image) to Vercel Blob.
 * Uses direct client-to-Blob upload (`@vercel/blob/client`, multipart for > 4MB) for all sizes,
 * falling back to legacy binary `/api/upload` only for small files <= 4MB.
 */
export async function uploadMediaBlob(file, options = {}) {
  if (!file) throw new Error('No file provided for upload');
  try {
    return await uploadDirectToVercelBlob(file, {
      ...options,
      uploadType: options.uploadType || 'media',
      vaultName: options.vaultName || 'Vercel Blob Direct',
    });
  } catch (directErr) {
    if (directErr && directErr.name === 'AbortError') throw directErr;
    if (file.size <= 4 * 1024 * 1024) {
      if (__isNexDebug()) console.warn('[MEDIA UPLOAD] Direct client Blob failed, trying binary fallback:', directErr?.message || directErr);
      return await uploadMediaBlobBinary(file, options);
    }
    throw directErr;
  }
}

/**
 * Universal media uploader for NEXCHAT.
 * Makes Cloudinary Multi-Vault PRIMARY for all media uploads (images, audio, voice notes,
 * documents, videos) with automatic sequential rotation across all 5 vaults.
 * Uses Vercel Blob only as secondary fallback, and local base64/objectURL as last resort.
 * 
 * @param {File|Blob} file
 * @param {object} [options]
 * @returns {Promise<{url: string, downloadUrl?: string, fileName: string, fileSize: number, fileType: string, public_id?: string, duration?: number, vault?: string}>}
 */
async function tryImageKitProvider(file, options) {
  const ikRes = await uploadToImageKit(file, options);
  if (!ikRes || !ikRes.url) {
    throw new Error('ImageKit upload returned empty URL');
  }
  return {
    url: ikRes.url,
    downloadUrl: ikRes.downloadUrl || ikRes.url,
    fileId: ikRes.fileId,
    fileName: ikRes.name || file.name || 'file',
    fileSize: ikRes.size || file.size,
    fileType: ikRes.fileType || file.type || 'application/octet-stream',
    vault: ikRes.vault || 'ImageKit',
  };
}

async function tryCloudinaryProvider(file, options) {
  const res = await uploadMediaToCloudinary(file, options);
  const url = res.secure_url || res.downloadURL || res.url;
  if (!url) {
    throw new Error('Cloudinary upload returned empty URL');
  }
  return {
    url,
    downloadUrl: url,
    public_id: res.public_id,
    duration: res.duration || 0,
    fileName: res.fileName || file.name || 'file',
    fileSize: res.bytes || file.size,
    fileType: res.fileType || file.type || 'application/octet-stream',
    vault: res.vault || 'Cloudinary',
  };
}

async function tryGatewayProvider(file, options) {
  if (file.size > 3.2 * 1024 * 1024) {
    throw new Error('File exceeds Storage Gateway JSON size limit');
  }
  const mime = (file.type || '').toLowerCase();
  const isVideo = isVideoCandidate(file);
  const fileType = (isVideo || mime.startsWith('video/')) ? 'video' : (mime.startsWith('audio/') ? 'audio' : (mime.startsWith('image/') ? 'image' : 'auto'));
  const gwRes = await storageApiClient.uploadMedia(file, {
    fileName: file.name || (isVideo ? 'video.mp4' : 'media'),
    fileType,
    category: options.folder || 'chat_media',
    userId: options.uid || 'anon',
    timeoutMs: Math.min(15000, Math.max(4000, Number(options.timeoutMs) || 12000)),
    signal: options.signal || null,
  });
  if (!gwRes || !gwRes.url) {
    throw new Error('Storage Gateway returned empty URL');
  }
  return {
    url: gwRes.url,
    downloadUrl: gwRes.url,
    public_id: gwRes.publicId,
    fileName: file.name || 'file',
    fileSize: gwRes.bytes || file.size,
    fileType: file.type || (isVideo ? 'video/mp4' : 'application/octet-stream'),
    vault: gwRes.vaultName || 'NEX-STORAGE-API',
  };
}

export async function uploadAnyMedia(file, options = {}) {
  if (!file) throw new Error('No file provided for upload');

  // Detect & normalize Android empty-MIME / extensionless videos BEFORE image compression or timeouts
  let workingFile = file;
  let isVideoFile = isVideoCandidate(file);
  try {
    const norm = await resolveNormalizedVideoFile(file);
    if (norm?.isVideo && norm.file) {
      workingFile = norm.file;
      isVideoFile = true;
    }
  } catch (_) {}

  // Pre-compress raster images BEFORE hitting cloud upload providers (skip for videos)
  const uploadFile = isVideoFile ? workingFile : await precompressImageForUpload(workingFile, options);
  const resolvedTimeoutMs = Number(options.timeoutMs) || (isVideoFile ? 600000 : 35000);
  const providerTimeoutMs = isVideoFile ? resolvedTimeoutMs : Math.min(14000, resolvedTimeoutMs);

  let maxReportedPct = 0;
  const monotonicOpts = typeof options.onProgress === 'function'
    ? {
        ...options,
        timeoutMs: providerTimeoutMs,
        onProgress: (pct, msg, vaultName) => {
          const clamped = Math.max(maxReportedPct, Math.min(94, Math.round(Number(pct) || 0)));
          maxReportedPct = clamped;
          options.onProgress(clamped, msg, vaultName);
        },
      }
    : { ...options, timeoutMs: providerTimeoutMs };

  const baseProviders = [
    ...(options.preferImageKit && !isVideoFile
      ? [
          ['ImageKit', () => tryImageKitProvider(uploadFile, monotonicOpts)],
          ['Cloudinary', () => tryCloudinaryProvider(uploadFile, monotonicOpts)],
        ]
      : [
          ['Cloudinary', () => tryCloudinaryProvider(uploadFile, monotonicOpts)],
          ['ImageKit', () => tryImageKitProvider(uploadFile, monotonicOpts)],
        ]),
    ['Vercel Blob Direct', () => uploadDirectToVercelBlob(uploadFile, { ...monotonicOpts, folder: options.folder || 'attachments', uploadType: isVideoFile ? 'video' : 'media' })],
    ...(uploadFile.size <= 3.1 * 1024 * 1024 ? [['NEX-STORAGE-API', () => tryGatewayProvider(uploadFile, monotonicOpts)]] : []),
    ...(uploadFile.size <= 4 * 1024 * 1024 ? [['Vercel Blob Legacy', () => uploadMediaBlobBinary(uploadFile, monotonicOpts)]] : []),
  ];

  const providers = [
    ...baseProviders.filter(([label]) => !isMediaProviderCoolingDown(label)),
    ...baseProviders.filter(([label]) => isMediaProviderCoolingDown(label)),
  ];

  const providerErrors = [];
  for (const [label, fn] of providers) {
    if (options.signal?.aborted) {
      throw new DOMException('Upload aborted', 'AbortError');
    }
    try {
      const res = await fn();
      _failedMediaProviders.delete(label);
      if (typeof options.onProgress === 'function') {
        options.onProgress(98, 'Finalizing...', res?.vault || label);
      }
      return res;
    } catch (err) {
      if (err && err.name === 'AbortError') throw err;
      _failedMediaProviders.set(label, Date.now() + MEDIA_PROVIDER_COOLDOWN_MS);
      const msg = err?.message || String(err || 'Failed');
      providerErrors.push(`${label}: ${msg}`);
      if (__isNexDebug()) console.warn(`[STORAGE] ${label} upload failed, trying next storage provider:`, msg);
    }
  }

  // 3. Last Resort Fallback: Compressed Base64 for images or genuinely small non-video assets; never inline videos
  const errorDetail = providerErrors.length ? ` (${providerErrors[providerErrors.length - 1]})` : '';
  if (isVideoFile) {
    throw new Error(`Cloud video upload failed across all vaults${errorDetail}. Please check your network and retry.`);
  }
  if (!uploadFile?.type?.startsWith('image/') && uploadFile?.size > 700000) {
    throw new Error(`All cloud media vaults failed${errorDetail}. Please check your connection and retry.`);
  }
  return new Promise((resolve, reject) => {
    if (uploadFile && uploadFile.type && uploadFile.type.startsWith('image/')) {
      const img = new Image();
      const objUrl = URL.createObjectURL(uploadFile);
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
          downloadUrl: compressedDataUrl,
          fileName: file.name || 'attachment.jpg',
          fileSize: Math.round(compressedDataUrl.length * 0.75),
          fileType: 'image/jpeg',
          vault: 'LocalCompressedBase64',
        });
      };
      img.onerror = () => {
        try { URL.revokeObjectURL(objUrl); } catch (_) {}
        const reader = new FileReader();
        reader.onload = (e) => resolve({
          url: e.target.result,
          downloadUrl: e.target.result,
          fileName: file.name || 'attachment',
          fileSize: file.size,
          fileType: file.type || 'image/jpeg',
          vault: 'LocalBase64',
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
        downloadUrl: e.target.result,
        fileName: file.name || 'attachment',
        fileSize: file.size,
        fileType: file.type || 'application/octet-stream',
        vault: 'LocalBase64',
      });
    };
    reader.onerror = () => {
      const objUrl = URL.createObjectURL(file);
      resolve({
        url: objUrl,
        downloadUrl: objUrl,
        fileName: file.name || 'attachment',
        fileSize: file.size,
        fileType: file.type || 'application/octet-stream',
        vault: 'LocalObjectURL',
      });
    };
    reader.readAsDataURL(file);
  });
}

/**
 * NEXCHAT Photo Preview Cache & Downscaled Thumbnail Engine
 * - Immediately copies picked gallery files to memory + IndexedDB app cache (immune to expired URI grants)
 * - Decodes downscaled previews (<= 800px) and strip thumbs (<= 180px) without full-res decoding stalls
 * - Exposes shared image compression helper before upload
 */
import { saveMediaToCache } from './nex-cache-engine.js';

const PREVIEW_MAX_DIM = 800;
const THUMB_MAX_DIM = 180;

async function copyFileIntoAppCache(file, cacheKey) {
  if (!file) throw new Error('Missing file');
  let cachedBlob = file;
  let stableFile = file;
  try {
    if (typeof file.arrayBuffer === 'function') {
      const buf = await file.arrayBuffer();
      const mime = file.type || 'image/jpeg';
      cachedBlob = new Blob([buf], { type: mime });
      stableFile = new File([cachedBlob], file.name || `photo_${Date.now()}.jpg`, {
        type: mime,
        lastModified: file.lastModified || Date.now()
      });
      if (file._nexAltText) stableFile._nexAltText = file._nexAltText;
      if (file._nexIsEdited) stableFile._nexIsEdited = file._nexIsEdited;
      if (file._nexIsGif) stableFile._nexIsGif = file._nexIsGif;
      if (file._nexOfflineDataUrl) stableFile._nexOfflineDataUrl = file._nexOfflineDataUrl;
    }
  } catch (readErr) {
    throw new Error(readErr?.message || 'Storage read permission unavailable');
  }
  await saveMediaToCache(cacheKey, cachedBlob, {
    chatId: 'photo_draft',
    fileName: stableFile.name,
    mimeType: stableFile.type
  }).catch(() => null);
  return { cachedBlob, stableFile };
}

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image decode failed'));
    img.src = src;
  });
}

async function renderScaledBlob(sourceBlob, maxDim, quality = 0.85) {
  const mime = (sourceBlob.type || '').toLowerCase();
  if (mime === 'image/gif' || mime === 'image/svg+xml') {
    return { blob: sourceBlob, width: 0, height: 0 };
  }
  let width = 0;
  let height = 0;
  let bitmap = null;
  let tempUrl = '';
  try {
    if (typeof createImageBitmap === 'function') {
      bitmap = await createImageBitmap(sourceBlob);
      width = bitmap.width || 0;
      height = bitmap.height || 0;
    }
  } catch (_) {
    bitmap = null;
  }

  let imgEl = null;
  if (!bitmap) {
    tempUrl = URL.createObjectURL(sourceBlob);
    try {
      imgEl = await loadImageElement(tempUrl);
      width = imgEl.naturalWidth || imgEl.width || 0;
      height = imgEl.naturalHeight || imgEl.height || 0;
    } finally {
      try { URL.revokeObjectURL(tempUrl); } catch (_) {}
    }
  }

  const drawable = bitmap || imgEl;
  if (!drawable || !width || !height) {
    if (bitmap && typeof bitmap.close === 'function') bitmap.close();
    throw new Error('Empty image dimensions');
  }

  let outW = width;
  let outH = height;
  if (outW > maxDim || outH > maxDim) {
    if (outW >= outH) {
      outH = Math.max(1, Math.round((outH * maxDim) / outW));
      outW = maxDim;
    } else {
      outW = Math.max(1, Math.round((outW * maxDim) / outH));
      outH = maxDim;
    }
  } else if (sourceBlob.size <= 350 * 1024) {
    if (bitmap && typeof bitmap.close === 'function') bitmap.close();
    return { blob: sourceBlob, width, height };
  }

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    if (bitmap && typeof bitmap.close === 'function') bitmap.close();
    return { blob: sourceBlob, width, height };
  }
  ctx.drawImage(drawable, 0, 0, outW, outH);
  if (bitmap && typeof bitmap.close === 'function') bitmap.close();

  const outMime = mime === 'image/png' && outW <= THUMB_MAX_DIM ? 'image/png' : 'image/jpeg';
  const scaledBlob = await new Promise((resolve) => {
    canvas.toBlob((b) => resolve(b || sourceBlob), outMime, quality);
  });
  canvas.width = 0;
  canvas.height = 0;
  return { blob: scaledBlob, width, height };
}

export async function preparePhotoPreviewItem(item) {
  if (!item) return null;
  if (item.status === 'ready' && item.previewUrl && item.thumbUrl) {
    return item;
  }
  item.status = 'loading';
  item.error = '';

  const cacheKey = item.cacheKey || `draft_${item.id || Date.now()}`;
  item.cacheKey = cacheKey;

  try {
    const sourceFile = item.stableFile || item.file || item.originalFile;
    if (!sourceFile) throw new Error('Selected photo is unavailable');

    const { cachedBlob, stableFile } = await copyFileIntoAppCache(sourceFile, cacheKey);
    item.stableFile = stableFile;
    item.file = stableFile;
    if (!item.originalFile) item.originalFile = stableFile;
    item.size = stableFile.size || item.size || cachedBlob.size;

    const prevScaled = await renderScaledBlob(cachedBlob, PREVIEW_MAX_DIM, 0.86);
    const thumbScaled = await renderScaledBlob(cachedBlob, THUMB_MAX_DIM, 0.78);

    if (item.previewUrl && item.previewUrl !== item.thumbUrl) {
      try { URL.revokeObjectURL(item.previewUrl); } catch (_) {}
    }
    if (item.thumbUrl && item.thumbUrl !== item.previewUrl) {
      try { URL.revokeObjectURL(item.thumbUrl); } catch (_) {}
    }

    item.previewUrl = URL.createObjectURL(prevScaled.blob);
    item.thumbUrl = URL.createObjectURL(thumbScaled.blob);
    if (prevScaled.width && prevScaled.height) {
      item.width = prevScaled.width;
      item.height = prevScaled.height;
    }
    item.status = 'ready';
    item.error = '';
    return item;
  } catch (err) {
    item.status = 'error';
    item.error = (err && err.message) ? err.message : 'Unable to decode selected photo';
    return item;
  }
}

export async function compressImageBeforeUpload(file, { maxDim = 1600, quality = 0.82, maxDirectBytes = 900 * 1024 } = {}) {
  if (!file || !(file.type || '').toLowerCase().startsWith('image/')) return file;
  const mime = (file.type || '').toLowerCase();
  if (mime === 'image/gif' || mime === 'image/svg+xml' || /\.(gif|svg)$/i.test(file.name || '')) {
    return file;
  }
  try {
    const res = await renderScaledBlob(file, maxDim, quality);
    if (!res || !res.blob) return file;
    if (res.blob.size >= file.size && res.width <= maxDim && res.height <= maxDim && file.size <= maxDirectBytes) {
      return file;
    }
    const baseName = (file.name || 'photo.jpg').replace(/\.[^/.]+$/, '') || 'photo';
    const outExt = res.blob.type === 'image/png' ? 'png' : 'jpg';
    const outFile = new File([res.blob], `${baseName}.${outExt}`, {
      type: res.blob.type || 'image/jpeg',
      lastModified: Date.now()
    });
    if (file._nexAltText) outFile._nexAltText = file._nexAltText;
    if (file._nexIsEdited) outFile._nexIsEdited = file._nexIsEdited;
    return outFile;
  } catch (_) {
    return file;
  }
}

if (typeof window !== 'undefined') {
  window.NexPhotoCache = {
    preparePhotoPreviewItem,
    compressImageBeforeUpload
  };
}

/**
 * NEX Storage API Gateway Client for NEXCHAT (Web)
 * Decoupled client communicating with the standalone NEX-STORAGE-API microservice.
 * Shields the browser client from holding master Cloudinary/Vercel secrets.
 */

import { upload as vercelBlobUpload } from '@vercel/blob/client';
import { auth } from '../../firebase-config.js';
import { getFirebaseAuthorizationHeaders, resolveNexApiEndpoint } from './firebase-auth-header.js';

const ALLOWED_BLOB_ROOTS = new Set([
  'users',
  'status',
  'reels',
  'avatars',
  'attachments',
  'voice-notes',
  'voice_notes',
  'media',
  'private',
  'vault',
  'chat-backgrounds',
  'backgrounds',
  'group-icons',
  'beat-chains',
  'global_drops',
  'global_drops_profiles',
  'sticker-audio',
  'video-stickers',
  'vibe-clash',
  'nexchat-wallpapers',
  'chat-attachments',
  'advertisements',
  'chats',
  'files',
]);

function inferDefaultFilename(file) {
  if (file?.name) return file.name;
  const mime = String(file?.type || '').toLowerCase();
  const ext = mime.includes('mp4') ? 'mp4'
    : mime.includes('webm') ? 'webm'
    : mime.includes('quicktime') ? 'mov'
    : mime.includes('ogg') ? 'ogg'
    : mime.includes('mpeg') ? 'mp3'
    : mime.includes('png') ? 'png'
    : mime.includes('webp') ? 'webp'
    : mime.includes('gif') ? 'gif'
    : (mime.startsWith('video/') ? 'mp4' : (mime.startsWith('image/') ? 'jpg' : 'bin'));
  return `media.${ext}`;
}

export function buildOwnedBlobPathname(folder, uid, fileName) {
  const safeUid = String(uid || 'anon').replace(/[^a-zA-Z0-9_-]/g, '_') || 'anon';
  const cleanName = String(fileName || 'media.bin').replace(/[^a-zA-Z0-9._-]/g, '_');
  const leaf = `${Date.now()}_${cleanName}`;
  const segments = String(folder || 'attachments')
    .replace(/^\/+|\/+$/g, '')
    .split('/')
    .filter(Boolean)
    .map((s) => s.replace(/[^a-zA-Z0-9._-]/g, '_'));
  const root = (segments[0] || '').toLowerCase();
  if (root === 'group-attachments' && segments.length >= 2) {
    return `group-attachments/${segments[1]}/${safeUid}/${leaf}`;
  }
  if (ALLOWED_BLOB_ROOTS.has(root)) {
    return `${root}/${safeUid}/${leaf}`;
  }
  const sub = segments.filter((s) => s !== safeUid).join('_');
  return sub ? `media/${safeUid}/${sub}_${leaf}` : `media/${safeUid}/${leaf}`;
}

/**
 * Direct browser-to-Vercel-Blob upload via `@vercel/blob/client` (`upload()`).
 * Uses multipart chunked uploads for files > 4MB, bypassing Vercel serverless body limits
 * so videos of any byte size can upload directly to Blob CDN.
 */
export async function uploadDirectToVercelBlob(file, options = {}) {
  if (!file) throw new Error('No file provided for Vercel Blob upload');
  if (options.signal?.aborted) {
    throw new DOMException('Upload aborted', 'AbortError');
  }

  let authHeaders = { Authorization: '' };
  try {
    authHeaders = await getFirebaseAuthorizationHeaders(false);
  } catch (_) {}

  const resolvedUid =
    auth?.currentUser?.uid ||
    (typeof window !== 'undefined' && (window.auth?.currentUser?.uid || window.myUID)) ||
    options.uid ||
    'anon';

  const rawFileName = inferDefaultFilename(file);
  const folder = options.folder || options.uploadType || 'attachments';
  const pathname = buildOwnedBlobPathname(folder, resolvedUid, rawFileName);
  const uploadType = options.uploadType || 'media';
  const vaultSuffix = options.vaultIndex !== undefined && options.vaultIndex !== null
    ? `&vault=${encodeURIComponent(String(options.vaultIndex))}`
    : '';
  const handleUploadUrl = resolveNexApiEndpoint(
    `/api/upload?mode=client-token&type=${encodeURIComponent(uploadType)}${vaultSuffix}`
  );
  const vaultName = options.vaultName || 'Vercel Blob Direct';
  const headers = authHeaders.Authorization ? { Authorization: authHeaders.Authorization } : {};
  const clientPayload = JSON.stringify({
    type: uploadType,
    vaultIndex: options.vaultIndex ?? null,
    folder,
    fileSize: Number(file.size) || 0,
    contentType: file.type || 'application/octet-stream',
    fileType: file.type || 'application/octet-stream',
    fileName: rawFileName,
  });

  const blob = await vercelBlobUpload(pathname, file, {
    access: 'public',
    handleUploadUrl,
    headers,
    clientPayload,
    ...(file.type ? { contentType: file.type } : {}),
    multipart: (Number(file.size) || 0) > 4 * 1024 * 1024,
    abortSignal: options.signal || undefined,
    onUploadProgress: (evt) => {
      if (typeof options.onProgress === 'function') {
        const pct = Math.min(94, Math.round(Number(evt?.percentage) || 0));
        const loadedMb = ((Number(evt?.loaded) || 0) / (1024 * 1024)).toFixed(2);
        const totalMb = ((Number(evt?.total) || Number(file.size) || 0) / (1024 * 1024)).toFixed(2);
        options.onProgress(pct, `${loadedMb} / ${totalMb} MB`, vaultName);
      }
    },
  });

  if (!blob || !blob.url) {
    throw new Error('Vercel Blob direct upload returned an empty URL');
  }

  return {
    url: blob.url,
    downloadUrl: blob.downloadUrl || blob.url,
    rawBlobUrl: blob.url,
    pathname: blob.pathname || pathname,
    contentType: blob.contentType || file.type || 'application/octet-stream',
    vault: vaultName,
    vaultIndex: options.vaultIndex ?? 0,
    access: 'public',
    fileName: file.name || rawFileName,
    fileSize: Number(file.size) || 0,
    fileType: blob.contentType || file.type || 'application/octet-stream',
  };
}

class StorageApiClient {
  constructor(baseUrl = 'https://nex-storage-api.vercel.app') {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  setBaseUrl(url) {
    if (url && typeof url === 'string') {
      this.baseUrl = url.trim().replace(/\/+$/, '');
    }
  }

  /**
   * Converts a File or Blob object to a Base64 data URL
   * @param {File|Blob} file 
   * @returns {Promise<string>}
   */
  async fileToBase64(file) {
    if (typeof file === 'string') return file; // Already Base64
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = (error) => reject(error);
      reader.readAsDataURL(file);
    });
  }

  /**
   * API 1: Upload Media (Status Post, Reel, Video, Audio)
   * Handled by Cloudinary 25-Vault Pool with automatic failover.
   * 
   * @param {File|Blob|string} file 
   * @param {Object} options 
   * @param {string} [options.fileName='status_post']
   * @param {string} [options.fileType='image'] - 'image' | 'video' | 'audio'
   * @param {string} [options.category='status'] - 'status' | 'reel' | 'chat_media'
   * @param {string} [options.userId='anonymous']
   * @returns {Promise<{ success: boolean, url: string, vaultId?: number, publicId?: string }>}
   */
  async _postJson(endpoint, payload, timeoutMs = 12000, externalSignal = null) {
    const boundedTimeout = Math.min(15000, Math.max(4000, Number(timeoutMs) || 12000));
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), boundedTimeout);
    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) {
        clearTimeout(tid);
        throw new DOMException('Upload aborted', 'AbortError');
      }
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
    try {
      const response = await fetch(`${this.baseUrl}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Storage Gateway error (${response.status}): ${errorText}`);
      }

      return await response.json();
    } finally {
      clearTimeout(tid);
      if (externalSignal && typeof externalSignal.removeEventListener === 'function') {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  }

  async uploadMedia(file, options = {}) {
    const {
      fileName = 'status_media',
      fileType = 'image',
      category = 'status',
      userId = 'anonymous',
      timeoutMs = 12000,
      signal = null,
    } = options;

    if (typeof file !== 'string' && file?.size > 3.2 * 1024 * 1024) {
      throw new Error('File exceeds 3.2MB JSON gateway ceiling');
    }

    try {
      const base64Data = await this.fileToBase64(file);
      return await this._postJson('/api/storage/media', {
        file: base64Data,
        fileName,
        fileType,
        category,
        userId,
      }, timeoutMs, signal);
    } catch (err) {
      console.warn('[StorageApiClient] API upload failed:', err.message);
      throw err;
    }
  }

  /**
   * API 2: Upload Profile Picture / Avatar & General Photos
   * Handled by Vercel Blob Storage with primary/fallback token cascading.
   * 
   * @param {File|Blob|string} file 
   * @param {Object} options 
   * @param {string} [options.fileName='avatar.jpg']
   * @param {string} [options.userId='anonymous']
   * @param {string} [options.type='avatar'] - 'avatar' | 'banner' | 'general_pic'
   * @returns {Promise<{ success: boolean, url: string, pathname?: string }>}
   */
  async uploadProfile(file, options = {}) {
    const {
      fileName = 'avatar.jpg',
      userId = 'anonymous',
      type = 'avatar',
      timeoutMs = 12000,
      signal = null,
    } = options;

    if (typeof file !== 'string' && file?.size > 3.2 * 1024 * 1024) {
      throw new Error('Profile image exceeds 3.2MB JSON gateway ceiling');
    }

    try {
      const base64Data = await this.fileToBase64(file);
      return await this._postJson('/api/storage/profile', {
        file: base64Data,
        fileName,
        userId,
        type,
      }, timeoutMs, signal);
    } catch (err) {
      console.warn('[StorageApiClient] Profile API upload failed:', err.message);
      throw err;
    }
  }

  /**
   * Health Check
   * @returns {Promise<boolean>}
   */
  async checkHealth() {
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 4500);
    try {
      const res = await fetch(`${this.baseUrl}/api/storage/health`, { signal: controller.signal });
      return res.ok;
    } catch (_) {
      return false;
    } finally {
      clearTimeout(tid);
    }
  }
}

export const storageApiClient = new StorageApiClient();
export { StorageApiClient };

/**
 * NEXCHAT Duration-First Video Inspection, Validation & Adaptive Upload Helper
 */

export const VIDEO_EXTENSIONS_RE = /\.(mp4|mov|webm|m4v|mkv|3gp|3g2|avi|ogv|mpeg|mpg|mts|m2ts|ts|flv|wmv)$/i;
const IMAGE_EXTENSIONS_RE = /\.(jpe?g|png|gif|webp|avif|svg|bmp|heic|heif|ico)$/i;
const AUDIO_EXTENSIONS_RE = /\.(mp3|wav|m4a|aac|flac|opus|ogg|oga|amr|wma)$/i;

const EXT_TO_VIDEO_MIME = Object.freeze({
  mp4: 'video/mp4',
  m4v: 'video/x-m4v',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  '3gp': 'video/3gpp',
  '3g2': 'video/3gpp2',
  avi: 'video/x-msvideo',
  ogv: 'video/ogg',
  mpeg: 'video/mpeg',
  mpg: 'video/mpeg',
  mts: 'video/mp2t',
  m2ts: 'video/mp2t',
  ts: 'video/mp2t',
  flv: 'video/x-flv',
  wmv: 'video/x-ms-wmv',
});

const MIME_TO_VIDEO_EXT = Object.freeze({
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
  'video/x-m4v': 'm4v',
  'video/x-matroska': 'mkv',
  'video/matroska': 'mkv',
  'video/3gpp': '3gp',
  'video/3gpp2': '3g2',
  'video/x-msvideo': 'avi',
  'video/avi': 'avi',
  'video/ogg': 'ogv',
  'video/mpeg': 'mpg',
  'video/mp2t': 'ts',
  'video/x-flv': 'flv',
  'video/x-ms-wmv': 'wmv',
});

const _videoSniffCache = typeof WeakMap === 'function' ? new WeakMap() : null;

export function formatDurationSeconds(seconds) {
  const safe = Math.max(0, Math.round(Number(seconds) || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export function isGenericOrEmptyMime(mime) {
  const m = String(mime || '').split(';')[0].trim().toLowerCase();
  return (
    !m ||
    m === 'application/octet-stream' ||
    m === 'application/binary' ||
    m === 'binary/octet-stream' ||
    m === 'application/unknown'
  );
}

export function inferVideoMimeFromName(name) {
  const clean = String(name || '').trim().toLowerCase();
  const match = clean.match(/\.([a-z0-9]+)(?:[?#].*)?$/i);
  if (!match) return '';
  return EXT_TO_VIDEO_MIME[match[1]] || '';
}

export function inferVideoExtFromMime(mime) {
  const m = String(mime || '').split(';')[0].trim().toLowerCase();
  return MIME_TO_VIDEO_EXT[m] || (m.startsWith('video/') ? 'mp4' : '');
}

/**
 * Synchronous fast check for video candidates (MIME `video/*`, known video extensions,
 * or cached magic-byte sniff verdict attached to the File/Blob).
 */
export function isVideoCandidate(file) {
  if (!file) return false;
  if (file._nexVideoSniff && typeof file._nexVideoSniff.isVideo === 'boolean') {
    return file._nexVideoSniff.isVideo;
  }
  const mime = String(file.type || '').split(';')[0].trim().toLowerCase();
  if (mime.startsWith('video/')) return true;
  if (mime.startsWith('image/') || mime.startsWith('audio/')) return false;
  const name = String(file.name || '').trim();
  return VIDEO_EXTENSIONS_RE.test(name);
}

function asciiAt(bytes, start, length) {
  if (!bytes || bytes.length < start + length) return '';
  let out = '';
  for (let i = 0; i < length; i++) {
    out += String.fromCharCode(bytes[start + i]);
  }
  return out;
}

function hasAsciiToken(bytes, token) {
  if (!bytes || !token || bytes.length < token.length) return false;
  const limit = bytes.length - token.length;
  for (let i = 0; i <= limit; i++) {
    let matched = true;
    for (let j = 0; j < token.length; j++) {
      if (bytes[i + j] !== token.charCodeAt(j)) {
        matched = false;
        break;
      }
    }
    if (matched) return true;
  }
  return false;
}

async function readHeadBytes(file, maxBytes = 512) {
  if (!file || typeof file.slice !== 'function') return null;
  const slice = file.slice(0, Math.min(maxBytes, Math.max(0, Number(file.size) || maxBytes)));
  if (typeof slice.arrayBuffer === 'function') {
    const buf = await slice.arrayBuffer();
    return new Uint8Array(buf);
  }
  if (typeof FileReader !== 'undefined') {
    return new Promise((resolve) => {
      try {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result ? new Uint8Array(reader.result) : null);
        reader.onerror = () => resolve(null);
        reader.readAsArrayBuffer(slice);
      } catch (_) {
        resolve(null);
      }
    });
  }
  return null;
}

/**
 * Inspects file magic bytes (first <= 512 bytes) to identify video containers even when
 * Android WebView / picker returns empty `file.type` (`""` or `"application/octet-stream"`)
 * and/or an extensionless `content://` filename.
 *
 * @param {File|Blob} file
 * @returns {Promise<{isVideo: boolean, mime: string, ext: string, container: string}>}
 */
export async function sniffVideoHeader(file) {
  const emptyResult = { isVideo: false, mime: '', ext: '', container: '' };
  if (!file || typeof file !== 'object') return emptyResult;

  if (file._nexVideoSniff && typeof file._nexVideoSniff.isVideo === 'boolean') {
    return file._nexVideoSniff;
  }
  if (_videoSniffCache && _videoSniffCache.has(file)) {
    return _videoSniffCache.get(file);
  }

  const cacheResult = (res) => {
    try {
      if (_videoSniffCache) _videoSniffCache.set(file, res);
      Object.defineProperty(file, '_nexVideoSniff', {
        value: res,
        configurable: true,
        enumerable: false,
        writable: true,
      });
    } catch (_) {}
    return res;
  };

  const mime = String(file.type || '').split(';')[0].trim().toLowerCase();
  const name = String(file.name || '').trim();

  // Fast exit for explicit images/audio
  if (mime.startsWith('image/') || mime.startsWith('audio/')) {
    return cacheResult(emptyResult);
  }

  // If MIME is already explicit video/*
  if (mime.startsWith('video/')) {
    const ext = inferVideoExtFromMime(mime) || (name.match(VIDEO_EXTENSIONS_RE)?.[1]?.toLowerCase() || 'mp4');
    return cacheResult({ isVideo: true, mime, ext, container: ext });
  }

  // Read magic header bytes (zero-copy slice of <= 512 bytes)
  let bytes = null;
  try {
    bytes = await readHeadBytes(file, 512);
  } catch (_) {
    bytes = null;
  }

  if (bytes && bytes.length >= 4) {
    // 1. Exclude known raster images by magic signature first
    const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
    const isGif = asciiAt(bytes, 0, 4) === 'GIF8';
    const isWebp = asciiAt(bytes, 0, 4) === 'RIFF' && bytes.length >= 12 && asciiAt(bytes, 8, 4) === 'WEBP';
    if (isJpeg || isPng || isGif || isWebp) {
      return cacheResult(emptyResult);
    }

    // 2. ISO Base Media File Format: MP4 / QuickTime MOV / M4V / 3GP (`....ftyp`)
    if (bytes.length >= 12 && asciiAt(bytes, 4, 4) === 'ftyp') {
      const brand = asciiAt(bytes, 8, 4).toLowerCase();
      // Exclude HEIF / HEIC / AVIF still images (which also use `ftyp`)
      if (['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1', 'avif', 'avis'].includes(brand)) {
        return cacheResult(emptyResult);
      }
      // Exclude M4A / M4B / M4P / M4R audio-only brands unless filename explicitly says video
      if (['m4a ', 'm4b ', 'm4p ', 'm4r '].includes(brand) && !VIDEO_EXTENSIONS_RE.test(name)) {
        return cacheResult(emptyResult);
      }
      if (brand === 'qt  ') {
        return cacheResult({ isVideo: true, mime: 'video/quicktime', ext: 'mov', container: 'mov' });
      }
      if (brand.startsWith('3gp') || brand.startsWith('3g2')) {
        const ext = brand.startsWith('3g2') ? '3g2' : '3gp';
        const vMime = ext === '3g2' ? 'video/3gpp2' : 'video/3gpp';
        return cacheResult({ isVideo: true, mime: vMime, ext, container: ext });
      }
      if (brand === 'm4v ') {
        return cacheResult({ isVideo: true, mime: 'video/x-m4v', ext: 'm4v', container: 'm4v' });
      }
      return cacheResult({ isVideo: true, mime: 'video/mp4', ext: 'mp4', container: 'mp4' });
    }

    // Some QuickTime / MP4 files start with `moov`, `mdat`, `wide`, or `free` box
    if (bytes.length >= 8 && ['moov', 'mdat', 'wide', 'free', 'skip'].includes(asciiAt(bytes, 4, 4))) {
      const boxType = asciiAt(bytes, 4, 4);
      const isMov = boxType === 'wide' || /\.mov$/i.test(name);
      return cacheResult({
        isVideo: true,
        mime: isMov ? 'video/quicktime' : 'video/mp4',
        ext: isMov ? 'mov' : 'mp4',
        container: isMov ? 'mov' : 'mp4',
      });
    }

    // 3. EBML: WebM / Matroska MKV (`1A 45 DF A3`)
    if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
      const isWebm = hasAsciiToken(bytes, 'webm') || /\.webm$/i.test(name);
      return cacheResult({
        isVideo: true,
        mime: isWebm ? 'video/webm' : 'video/x-matroska',
        ext: isWebm ? 'webm' : 'mkv',
        container: isWebm ? 'webm' : 'mkv',
      });
    }

    // 4. AVI (`RIFF....AVI `)
    if (bytes.length >= 12 && asciiAt(bytes, 0, 4) === 'RIFF' && asciiAt(bytes, 8, 4) === 'AVI ') {
      return cacheResult({ isVideo: true, mime: 'video/x-msvideo', ext: 'avi', container: 'avi' });
    }

    // 5. FLV (`FLV\x01`)
    if (asciiAt(bytes, 0, 3) === 'FLV' && bytes[3] === 0x01) {
      return cacheResult({ isVideo: true, mime: 'video/x-flv', ext: 'flv', container: 'flv' });
    }

    // 6. MPEG Program Stream / Video elementary (`00 00 01 BA` / `00 00 01 B3`)
    if (bytes[0] === 0x00 && bytes[1] === 0x00 && bytes[2] === 0x01 && (bytes[3] === 0xba || bytes[3] === 0xb3)) {
      return cacheResult({ isVideo: true, mime: 'video/mpeg', ext: 'mpg', container: 'mpeg' });
    }

    // 7. MPEG Transport Stream (`0x47` sync byte every 188 bytes)
    if (bytes.length >= 377 && bytes[0] === 0x47 && bytes[188] === 0x47 && bytes[376] === 0x47) {
      return cacheResult({ isVideo: true, mime: 'video/mp2t', ext: 'ts', container: 'ts' });
    }

    // 8. Ogg Theora video (`OggS` + `theora` / `fishead`, excluding pure Opus/Vorbis audio)
    if (asciiAt(bytes, 0, 4) === 'OggS' && (hasAsciiToken(bytes, 'theora') || /\.ogv$/i.test(name))) {
      return cacheResult({ isVideo: true, mime: 'video/ogg', ext: 'ogv', container: 'ogv' });
    }

    // 9. ASF / WMV (`30 26 B2 75 8E 66 CF 11`) when not explicit audio
    if (
      bytes.length >= 8 &&
      bytes[0] === 0x30 && bytes[1] === 0x26 && bytes[2] === 0xb2 && bytes[3] === 0x75 &&
      bytes[4] === 0x8e && bytes[5] === 0x66 && bytes[6] === 0xcf && bytes[7] === 0x11 &&
      !/\.wma$/i.test(name)
    ) {
      return cacheResult({ isVideo: true, mime: 'video/x-ms-wmv', ext: 'wmv', container: 'wmv' });
    }
  }

  // Fallback to filename extension when header bytes are inconclusive or unavailable
  if (VIDEO_EXTENSIONS_RE.test(name) && !IMAGE_EXTENSIONS_RE.test(name) && !AUDIO_EXTENSIONS_RE.test(name)) {
    const ext = (name.match(VIDEO_EXTENSIONS_RE)?.[1] || 'mp4').toLowerCase();
    const inferredMime = inferVideoMimeFromName(name) || 'video/mp4';
    return cacheResult({ isVideo: true, mime: inferredMime, ext, container: ext });
  }

  return cacheResult(emptyResult);
}

/**
 * Async canonical check combining MIME, extension, and binary magic-byte header sniffing.
 */
export async function isVideoCandidateAsync(file) {
  if (!file) return false;
  if (isVideoCandidate(file)) return true;
  if (!isGenericOrEmptyMime(file.type)) return false;
  const sniff = await sniffVideoHeader(file);
  return Boolean(sniff?.isVideo);
}

/**
 * Ensures a detected video file has a valid `video/*` MIME type and video extension
 * without copying file payload bytes in memory (creates a lightweight File wrapper only when needed).
 *
 * @param {File|Blob} file
 * @returns {Promise<{isVideo: boolean, file: File|Blob, mime: string, ext: string, sniff: object}>}
 */
export async function resolveNormalizedVideoFile(file) {
  if (!file) return { isVideo: false, file, mime: '', ext: '', sniff: { isVideo: false } };

  const sniff = await sniffVideoHeader(file);
  const rawName = String(file.name || '').trim();
  const rawMime = String(file.type || '').split(';')[0].trim().toLowerCase();
  const isVideo = Boolean(
    sniff.isVideo ||
    rawMime.startsWith('video/') ||
    VIDEO_EXTENSIONS_RE.test(rawName)
  );

  if (!isVideo) {
    return { isVideo: false, file, mime: rawMime, ext: '', sniff };
  }

  const extMatch = rawName.match(VIDEO_EXTENSIONS_RE);
  const resolvedExt = (extMatch?.[1] || sniff.ext || inferVideoExtFromMime(rawMime) || 'mp4').toLowerCase();
  const resolvedMime = rawMime.startsWith('video/')
    ? rawMime
    : (sniff.mime || EXT_TO_VIDEO_MIME[resolvedExt] || 'video/mp4');

  const needsMimeFix = !rawMime.startsWith('video/');
  const needsNameFix = !rawName || !VIDEO_EXTENSIONS_RE.test(rawName);

  if (!needsMimeFix && !needsNameFix) {
    return { isVideo: true, file, mime: resolvedMime, ext: resolvedExt, sniff };
  }

  const cleanBase = rawName
    ? rawName.replace(/[^a-zA-Z0-9._-]/g, '_')
    : `video_${Date.now()}`;
  const resolvedName = VIDEO_EXTENSIONS_RE.test(cleanBase)
    ? cleanBase
    : `${cleanBase}.${resolvedExt}`;

  let normalized = file;
  try {
    if (typeof File === 'function') {
      normalized = new File([file], resolvedName, {
        type: resolvedMime,
        lastModified: Number(file.lastModified) || Date.now(),
      });
    } else if (typeof Blob === 'function') {
      normalized = new Blob([file], { type: resolvedMime });
      normalized.name = resolvedName;
    }
    if (file._nexAltText) normalized._nexAltText = file._nexAltText;
    if (typeof file._nexIsEdited === 'boolean') normalized._nexIsEdited = file._nexIsEdited;
    if (sniff) {
      try {
        Object.defineProperty(normalized, '_nexVideoSniff', {
          value: { isVideo: true, mime: resolvedMime, ext: resolvedExt, container: sniff.container || resolvedExt },
          configurable: true,
          enumerable: false,
          writable: true,
        });
      } catch (_) {}
    }
  } catch (_) {
    normalized = file;
  }

  return {
    isVideo: true,
    file: normalized,
    mime: resolvedMime,
    ext: resolvedExt,
    sniff,
  };
}

/**
 * Inspects local video dimensions and duration in seconds via <video preload="metadata">.
 * @param {File|Blob} file
 * @returns {Promise<{duration: number, width: number, height: number, size: number}>}
 */
export async function inspectVideoMetadata(file) {
  const size = Number(file?.size) || 0;
  if (!file || typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return { duration: 0, width: 0, height: 0, size };
  }

  let sourceBlob = file;
  try {
    if (isGenericOrEmptyMime(file.type)) {
      const sniff = await sniffVideoHeader(file);
      if (sniff.isVideo && sniff.mime && typeof Blob === 'function') {
        sourceBlob = new Blob([file], { type: sniff.mime });
      }
    }
  } catch (_) {}

  return new Promise((resolve) => {
    let settled = false;
    let objUrl = '';
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    const finish = (meta) => {
      if (settled) return;
      settled = true;
      try { clearTimeout(timer); } catch (_) {}
      try { if (objUrl) URL.revokeObjectURL(objUrl); } catch (_) {}
      try {
        video.removeAttribute('src');
        video.load();
      } catch (_) {}
      resolve(meta);
    };

    const timer = setTimeout(() => {
      finish({ duration: 0, width: 0, height: 0, size });
    }, 8000);

    try {
      objUrl = URL.createObjectURL(sourceBlob);
      video.onloadedmetadata = () => {
        const rawDur = Number(video.duration);
        const duration = Number.isFinite(rawDur) && rawDur > 0 ? rawDur : 0;
        finish({
          duration,
          width: Number(video.videoWidth) || 0,
          height: Number(video.videoHeight) || 0,
          size,
        });
      };
      video.onerror = () => {
        finish({ duration: 0, width: 0, height: 0, size });
      };
      video.src = objUrl;
    } catch (_) {
      finish({ duration: 0, width: 0, height: 0, size });
    }
  });
}

/**
 * Validates a video strictly by duration in seconds (`maxSeconds`), never by byte size.
 *
 * @param {File|Blob} file
 * @param {object} [options]
 * @param {number} [options.maxSeconds=180]
 * @param {string} [options.label='Video']
 */
export async function validateVideoDuration(file, options = {}) {
  const maxSeconds = Math.max(1, Number(options.maxSeconds) || 180);
  const label = options.label || 'Video';

  if (!file) {
    return { ok: false, reason: 'No video file selected.', duration: 0, width: 0, height: 0 };
  }

  const meta = await inspectVideoMetadata(file);
  if (meta.duration > 0 && meta.duration > maxSeconds + 0.5) {
    return {
      ok: false,
      duration: meta.duration,
      width: meta.width,
      height: meta.height,
      reason: `${label} length (${formatDurationSeconds(meta.duration)}) exceeds the ${formatDurationSeconds(maxSeconds)} (${maxSeconds}s) limit. Please trim it shorter.`,
    };
  }

  return {
    ok: true,
    duration: meta.duration,
    width: meta.width,
    height: meta.height,
  };
}

if (typeof window !== 'undefined') {
  window.NexVideoPipeline = {
    VIDEO_EXTENSIONS_RE,
    isGenericOrEmptyMime,
    inferVideoMimeFromName,
    inferVideoExtFromMime,
    isVideoCandidate,
    sniffVideoHeader,
    isVideoCandidateAsync,
    resolveNormalizedVideoFile,
    inspectVideoMetadata,
    validateVideoDuration,
    formatDurationSeconds,
  };
}

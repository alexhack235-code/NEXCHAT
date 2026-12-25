/**
 * NEXCHAT Duration-First Video Inspection, Validation & Adaptive Upload Helper
 */

export function formatDurationSeconds(seconds) {
  const safe = Math.max(0, Math.round(Number(seconds) || 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export function isVideoCandidate(file) {
  if (!file) return false;
  const mime = String(file.type || '').toLowerCase();
  const name = String(file.name || '').toLowerCase();
  return mime.startsWith('video/') || /\.(mp4|webm|mov|m4v|mkv|3gp|avi|ogv)$/i.test(name);
}

/**
 * Inspects local video dimensions and duration in seconds via <video preload="metadata">.
 * @param {File|Blob} file
 * @returns {Promise<{duration: number, width: number, height: number, size: number}>}
 */
export function inspectVideoMetadata(file) {
  return new Promise((resolve) => {
    if (!file || typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
      resolve({ duration: 0, width: 0, height: 0, size: Number(file?.size) || 0 });
      return;
    }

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
      finish({ duration: 0, width: 0, height: 0, size: Number(file.size) || 0 });
    }, 5000);

    try {
      objUrl = URL.createObjectURL(file);
      video.onloadedmetadata = () => {
        const rawDur = Number(video.duration);
        const duration = Number.isFinite(rawDur) && rawDur > 0 ? rawDur : 0;
        finish({
          duration,
          width: Number(video.videoWidth) || 0,
          height: Number(video.videoHeight) || 0,
          size: Number(file.size) || 0,
        });
      };
      video.onerror = () => {
        finish({ duration: 0, width: 0, height: 0, size: Number(file.size) || 0 });
      };
      video.src = objUrl;
    } catch (_) {
      finish({ duration: 0, width: 0, height: 0, size: Number(file.size) || 0 });
    }
  });
}

/**
 * Validates a video primarily by duration in seconds, with an upper safety byte guard
 * so huge multi-hundred-MB raw recordings do not crash browser memory.
 *
 * @param {File|Blob} file
 * @param {object} [options]
 * @param {number} [options.maxSeconds=180]
 * @param {number} [options.hardMaxBytes=262144000] - 250 MB safety ceiling
 * @param {string} [options.label='Video']
 */
export async function validateVideoDuration(file, options = {}) {
  const maxSeconds = Math.max(1, Number(options.maxSeconds) || 180);
  const hardMaxBytes = Math.max(10 * 1024 * 1024, Number(options.hardMaxBytes) || 250 * 1024 * 1024);
  const label = options.label || 'Video';

  if (!file) {
    return { ok: false, reason: 'No video file selected.', duration: 0, width: 0, height: 0 };
  }

  if (file.size > hardMaxBytes) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    const maxMb = Math.round(hardMaxBytes / (1024 * 1024));
    return {
      ok: false,
      reason: `${label} file (${sizeMb} MB) exceeds the ${maxMb} MB safety ceiling. Please trim or compress first.`,
      duration: 0,
      width: 0,
      height: 0,
    };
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

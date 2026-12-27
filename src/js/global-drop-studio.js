/**
 * =============================================================================
 * NEXCHAT GLOBAL DROP STUDIO, LIGHTBOX, OFFLINE GIF ENCODER & MEDIA HELPERS
 * (src/js/global-drop-studio.js)
 * Non-destructive Canvas Photo Studio (Crop, Draw, Brush Blur, Auto-Enhance,
 * Filters, Frames, Watermark/Tags, Alt Text), Carousel Lightbox, Pure-JS GIF89a
 * Encoder & Media Type Resolver.
 * Strictly 0 Unicode Emojis | Windows CRLF safe ES module
 * =============================================================================
 */

const DEFAULT_EDIT_STATE = Object.freeze({
  aspect: 'free',
  zoom: 100,
  panX: 0,
  panY: 0,
  rotate: 0,
  flipH: false,
  flipV: false,
  filter: 'none',
  brightness: 100,
  contrast: 100,
  saturation: 100,
  autoEnhanced: false,
  preEnhanceTune: null,
  frame: 'none',
  watermarkText: '',
  watermarkPos: 'bottom-right',
  watermarkCustomPos: null,
  watermarkColor: '#ffffff',
  altText: '',
  drawColor: '#00ff88',
  drawSize: 8,
  drawStrokes: [],
  blurSize: 28,
  blurMode: 'pixelate',
  blurFull: false,
  blurStrokes: []
});

const FILTER_PRESETS = {
  none: { css: '', brightness: 1, contrast: 1, saturate: 1, grayscale: 0, sepia: 0, tint: null },
  cyber: { css: 'contrast(1.12) saturate(1.36) hue-rotate(-8deg)', brightness: 1.02, contrast: 1.12, saturate: 1.36, grayscale: 0, sepia: 0, tint: [0, 255, 170, 0.06] },
  obsidian: { css: 'grayscale(0.28) contrast(1.24) brightness(0.92)', brightness: 0.92, contrast: 1.24, saturate: 0.72, grayscale: 0.28, sepia: 0, tint: [10, 20, 38, 0.08] },
  vivid: { css: 'saturate(1.48) contrast(1.08)', brightness: 1.02, contrast: 1.08, saturate: 1.48, grayscale: 0, sepia: 0, tint: null },
  vintage: { css: 'sepia(0.45) contrast(0.95) brightness(1.04) saturate(0.88)', brightness: 1.04, contrast: 0.95, saturate: 0.88, grayscale: 0, sepia: 0.45, tint: null },
  cool: { css: 'hue-rotate(12deg) saturate(1.12) brightness(1.02)', brightness: 1.02, contrast: 1.02, saturate: 1.12, grayscale: 0, sepia: 0, tint: [0, 195, 255, 0.08] },
  warm: { css: 'sepia(0.22) saturate(1.22) brightness(1.04)', brightness: 1.04, contrast: 1.02, saturate: 1.22, grayscale: 0, sepia: 0.22, tint: [255, 165, 60, 0.06] },
  dramatic: { css: 'contrast(1.34) saturate(0.82) brightness(0.94)', brightness: 0.94, contrast: 1.34, saturate: 0.82, grayscale: 0.15, sepia: 0, tint: null }
};

const ASPECT_RATIOS = {
  free: null,
  '1:1': 1,
  '4:5': 4 / 5,
  '16:9': 16 / 9,
  '9:16': 9 / 16
};

const STAGE_HINTS = {
  crop: 'Drag preview to pan when zoomed or cropped',
  draw: 'Drag on picture to draw freehand offline',
  blur: 'Paint over faces or sensitive text to redact locally',
  filters: 'Tap Offline Auto-Enhance or fine-tune colors',
  frame: 'Choose a frame or drag watermark text on preview',
  alt: 'Describe the picture for accessibility'
};

const IMAGE_EXT_RE = /\.(jpe?g|png|gif|webp|avif|svg|bmp|heic|ico)([?#].*)?$/i;
const VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v|mkv|3gp|ogv|ogg|avi)([?#].*)?$/i;
const AUDIO_EXT_RE = /\.(mp3|wav|m4a|aac|flac|opus)([?#].*)?$/i;
const TRANSCODE_VIDEO_EXT_RE = /\.(mov|mkv|3gp|avi)([?#].*)?$/i;

export function createDefaultStudioState(altText = '') {
  return {
    ...DEFAULT_EDIT_STATE,
    drawStrokes: [],
    blurStrokes: [],
    preEnhanceTune: null,
    watermarkCustomPos: null,
    altText: String(altText || '').slice(0, 400)
  };
}

function cloneEditState(state) {
  if (!state || typeof state !== 'object') return createDefaultStudioState();
  return {
    ...createDefaultStudioState(state.altText || ''),
    ...state,
    preEnhanceTune: state.preEnhanceTune ? { ...state.preEnhanceTune } : null,
    watermarkCustomPos: state.watermarkCustomPos ? { ...state.watermarkCustomPos } : null,
    drawStrokes: Array.isArray(state.drawStrokes)
      ? state.drawStrokes.map((st) => ({
          color: st.color || '#00ff88',
          size: Number(st.size) || 8,
          points: Array.isArray(st.points) ? st.points.map((p) => ({ x: p.x, y: p.y })) : []
        }))
      : [],
    blurStrokes: Array.isArray(state.blurStrokes)
      ? state.blurStrokes.map((st) => ({
          mode: st.mode === 'blur' ? 'blur' : 'pixelate',
          size: Number(st.size) || 28,
          points: Array.isArray(st.points) ? st.points.map((p) => ({ x: p.x, y: p.y })) : []
        }))
      : []
  };
}

export function isVideoMediaUrl(url, item = null, drop = null, totalCount = 1) {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;

  if (/^data:video\//i.test(trimmed)) return true;
  if (/^data:image\//i.test(trimmed)) return false;

  const explicitType = String(item?.type || '').toLowerCase();
  if (explicitType === 'video') {
    if (IMAGE_EXT_RE.test(trimmed)) return false;
    return true;
  }
  if (explicitType === 'image' || explicitType === 'audio') {
    if (VIDEO_EXT_RE.test(trimmed)) return true;
    return false;
  }

  if (VIDEO_EXT_RE.test(trimmed)) return true;
  if (IMAGE_EXT_RE.test(trimmed) || AUDIO_EXT_RE.test(trimmed)) return false;

  if (/\/video\/upload\//i.test(trimmed)) return true;
  if (drop?.videoUrl && drop.videoUrl === trimmed) return true;

  if (totalCount === 1 && String(drop?.mediaType || '').toLowerCase() === 'video') {
    return true;
  }

  return false;
}

export function normalizePlayableVideoUrl(url) {
  if (!url || typeof url !== 'string') return url;
  if (
    /res\.cloudinary\.com\/[^/]+\/video\/upload\//i.test(url) &&
    TRANSCODE_VIDEO_EXT_RE.test(url) &&
    !url.includes('f_mp4')
  ) {
    return url.replace(/\/video\/upload\//i, '/video/upload/f_mp4,vc_h264,q_auto/');
  }
  return url;
}

export function withVideoPosterHint(url) {
  if (!url || typeof url !== 'string') return url;
  if (/^https?:\/\//i.test(url) && !url.includes('#')) {
    return `${url}#t=0.001`;
  }
  return url;
}

export function extractDropMediaEntries(drop) {
  if (!drop || typeof drop !== 'object') return [];

  const mediaItems = Array.isArray(drop.mediaItems) ? drop.mediaItems : [];
  const rawList = [];

  if (Array.isArray(drop.mediaUrls) && drop.mediaUrls.length) {
    drop.mediaUrls.forEach((entry, idx) => {
      const meta = mediaItems[idx];
      if (typeof entry === 'string') {
        rawList.push({ url: entry, meta });
      } else if (entry && typeof entry === 'object' && entry.url) {
        rawList.push({ url: entry.url, meta: { ...entry, ...(meta || {}) } });
      }
    });
  } else if (mediaItems.length) {
    mediaItems.forEach((meta) => {
      if (meta && typeof meta === 'object' && meta.url) {
        rawList.push({ url: meta.url, meta });
      }
    });
  }

  const singleFallbacks = [drop.videoUrl, drop.mediaUrl, drop.imageUrl];
  singleFallbacks.forEach((candidate) => {
    if (typeof candidate === 'string' && candidate.trim()) {
      const clean = candidate.trim();
      if (!rawList.some((x) => x.url === clean)) {
        const meta = mediaItems.find((m) => m && m.url === clean) || null;
        rawList.push({ url: clean, meta });
      }
    }
  });

  const deduped = [];
  const seen = new Set();
  for (const row of rawList) {
    const cleanUrl = String(row.url || '').trim();
    if (!cleanUrl || seen.has(cleanUrl)) continue;
    seen.add(cleanUrl);
    deduped.push(row);
  }

  const totalCount = deduped.length;
  return deduped.map((row) => {
    const meta = row.meta || mediaItems.find((m) => m && m.url === row.url) || null;
    const isVideo = isVideoMediaUrl(row.url, meta, drop, totalCount);
    const playableUrl = isVideo ? normalizePlayableVideoUrl(row.url) : row.url;
    const width = Number.isFinite(Number(meta?.width)) && Number(meta.width) > 0 ? Math.round(Number(meta.width)) : null;
    const height = Number.isFinite(Number(meta?.height)) && Number(meta.height) > 0 ? Math.round(Number(meta.height)) : null;
    const duration = Number.isFinite(Number(meta?.duration)) && Number(meta.duration) > 0 ? Math.round(Number(meta.duration)) : null;
    return {
      rawUrl: row.url,
      url: playableUrl,
      type: isVideo ? 'video' : 'image',
      alt: String(meta?.alt || meta?.altText || '').trim().slice(0, 400),
      name: String(meta?.name || '').trim(),
      width,
      height,
      duration
    };
  });
}

export function measureImageDimensions(file) {
  return new Promise((resolve) => {
    if (!file || typeof Image === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
      resolve({ width: 0, height: 0 });
      return;
    }
    let settled = false;
    let objUrl = '';
    const finish = (dims) => {
      if (settled) return;
      settled = true;
      try { if (objUrl) URL.revokeObjectURL(objUrl); } catch (_) {}
      resolve(dims);
    };
    const timer = setTimeout(() => finish({ width: 0, height: 0 }), 3500);
    try {
      objUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        clearTimeout(timer);
        finish({
          width: Number(img.naturalWidth || img.width) || 0,
          height: Number(img.naturalHeight || img.height) || 0
        });
      };
      img.onerror = () => {
        clearTimeout(timer);
        finish({ width: 0, height: 0 });
      };
      img.src = objUrl;
    } catch (_) {
      clearTimeout(timer);
      finish({ width: 0, height: 0 });
    }
  });
}

export function stopTouchSwipePropagation(el) {
  if (!el || el.dataset.gdSwipeStopBound === 'true') return;
  el.dataset.gdSwipeStopBound = 'true';
  el.addEventListener('touchstart', (e) => e.stopPropagation(), { passive: true });
  el.addEventListener('touchmove', (e) => e.stopPropagation(), { passive: true });
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function dataUrlToBlob(dataUrl) {
  const parts = String(dataUrl || '').split(',');
  if (parts.length < 2) return null;
  const mimeMatch = parts[0].match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const bin = atob(parts[1]);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    arr[i] = bin.charCodeAt(i);
  }
  return new Blob([arr], { type: mime });
}

function drawRoundedRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function pixelateImageData(srcData, width, height, blockSize) {
  const out = new Uint8ClampedArray(srcData.length);
  const step = Math.max(4, blockSize | 0);
  for (let by = 0; by < height; by += step) {
    const maxY = Math.min(height, by + step);
    for (let bx = 0; bx < width; bx += step) {
      const maxX = Math.min(width, bx + step);
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let aSum = 0;
      let count = 0;
      for (let y = by; y < maxY; y++) {
        let rowOffset = (y * width + bx) * 4;
        for (let x = bx; x < maxX; x++) {
          rSum += srcData[rowOffset];
          gSum += srcData[rowOffset + 1];
          bSum += srcData[rowOffset + 2];
          aSum += srcData[rowOffset + 3];
          count++;
          rowOffset += 4;
        }
      }
      const rAvg = (rSum / count) | 0;
      const gAvg = (gSum / count) | 0;
      const bAvg = (bSum / count) | 0;
      const aAvg = (aSum / count) | 0;
      for (let y = by; y < maxY; y++) {
        let rowOffset = (y * width + bx) * 4;
        for (let x = bx; x < maxX; x++) {
          out[rowOffset] = rAvg;
          out[rowOffset + 1] = gAvg;
          out[rowOffset + 2] = bAvg;
          out[rowOffset + 3] = aAvg;
          rowOffset += 4;
        }
      }
    }
  }
  return out;
}

function boxBlurImageData(srcData, width, height, radius) {
  const r = Math.max(2, radius | 0);
  const tmp = new Uint8ClampedArray(srcData.length);
  const out = new Uint8ClampedArray(srcData.length);
  const win = r * 2 + 1;

  // Horizontal pass
  for (let y = 0; y < height; y++) {
    const rowBase = y * width * 4;
    let rAcc = 0;
    let gAcc = 0;
    let bAcc = 0;
    let aAcc = 0;
    for (let k = -r; k <= r; k++) {
      const sx = clamp(k, 0, width - 1);
      const off = rowBase + sx * 4;
      rAcc += srcData[off];
      gAcc += srcData[off + 1];
      bAcc += srcData[off + 2];
      aAcc += srcData[off + 3];
    }
    for (let x = 0; x < width; x++) {
      const dstOff = rowBase + x * 4;
      tmp[dstOff] = (rAcc / win) | 0;
      tmp[dstOff + 1] = (gAcc / win) | 0;
      tmp[dstOff + 2] = (bAcc / win) | 0;
      tmp[dstOff + 3] = (aAcc / win) | 0;

      const remX = clamp(x - r, 0, width - 1);
      const addX = clamp(x + r + 1, 0, width - 1);
      const remOff = rowBase + remX * 4;
      const addOff = rowBase + addX * 4;
      rAcc += srcData[addOff] - srcData[remOff];
      gAcc += srcData[addOff + 1] - srcData[remOff + 1];
      bAcc += srcData[addOff + 2] - srcData[remOff + 2];
      aAcc += srcData[addOff + 3] - srcData[remOff + 3];
    }
  }

  // Vertical pass
  for (let x = 0; x < width; x++) {
    let rAcc = 0;
    let gAcc = 0;
    let bAcc = 0;
    let aAcc = 0;
    for (let k = -r; k <= r; k++) {
      const sy = clamp(k, 0, height - 1);
      const off = (sy * width + x) * 4;
      rAcc += tmp[off];
      gAcc += tmp[off + 1];
      bAcc += tmp[off + 2];
      aAcc += tmp[off + 3];
    }
    for (let y = 0; y < height; y++) {
      const dstOff = (y * width + x) * 4;
      out[dstOff] = (rAcc / win) | 0;
      out[dstOff + 1] = (gAcc / win) | 0;
      out[dstOff + 2] = (bAcc / win) | 0;
      out[dstOff + 3] = (aAcc / win) | 0;

      const remY = clamp(y - r, 0, height - 1);
      const addY = clamp(y + r + 1, 0, height - 1);
      const remOff = (remY * width + x) * 4;
      const addOff = (addY * width + x) * 4;
      rAcc += tmp[addOff] - tmp[remOff];
      gAcc += tmp[addOff + 1] - tmp[remOff + 1];
      bAcc += tmp[addOff + 2] - tmp[remOff + 2];
      aAcc += tmp[addOff + 3] - tmp[remOff + 3];
    }
  }

  return out;
}

// =============================================================================
// GLOBAL DROP PICTURE CUSTOMIZATION STUDIO
// =============================================================================
export class GlobalDropPhotoStudio {
  constructor(options = {}) {
    this.notify = options.notify || ((msg, type) => {
      if (typeof window.showNotif === 'function') window.showNotif(msg, type);
    });
    this.isOpen = false;
    this.mediaItem = null;
    this.img = null;
    this.onApply = null;
    this.state = createDefaultStudioState();
    this._activeTab = 'crop';
    this._bound = false;
    this._interactionMode = null; // 'pan' | 'draw' | 'blur' | 'watermark'
    this._activeStroke = null;
    this._dragLastX = 0;
    this._dragLastY = 0;
    this._rafId = null;
    this._supportsFilterCache = null;
    this._lastGeom = null;
  }

  _els() {
    return {
      overlay: document.getElementById('globalDropPhotoStudio'),
      closeBtn: document.getElementById('gdStudioCloseBtn'),
      resetBtn: document.getElementById('gdStudioResetBtn'),
      applyBtn: document.getElementById('gdStudioApplyBtn'),
      stage: document.getElementById('gdStudioStage'),
      stageHint: document.getElementById('gdStudioStageHint'),
      canvas: document.getElementById('gdStudioCanvas'),
      dimLabel: document.getElementById('gdStudioDimLabel'),
      tabsWrap: document.getElementById('gdStudioTabs'),
      zoomSlider: document.getElementById('gdStudioZoomSlider'),
      zoomVal: document.getElementById('gdStudioZoomVal'),
      rotLeftBtn: document.getElementById('gdStudioRotateLeftBtn'),
      rotRightBtn: document.getElementById('gdStudioRotateRightBtn'),
      flipHBtn: document.getElementById('gdStudioFlipHBtn'),
      flipVBtn: document.getElementById('gdStudioFlipVBtn'),
      drawColorInput: document.getElementById('gdStudioDrawColorInput'),
      drawSizeSlider: document.getElementById('gdStudioDrawSizeSlider'),
      drawSizeVal: document.getElementById('gdStudioDrawSizeVal'),
      undoDrawBtn: document.getElementById('gdStudioUndoDrawBtn'),
      clearDrawBtn: document.getElementById('gdStudioClearDrawBtn'),
      blurSizeSlider: document.getElementById('gdStudioBlurSizeSlider'),
      blurSizeVal: document.getElementById('gdStudioBlurSizeVal'),
      blurStrengthBtn: document.getElementById('gdStudioBlurStrengthBtn'),
      blurFullBtn: document.getElementById('gdStudioBlurFullBtn'),
      undoBlurBtn: document.getElementById('gdStudioUndoBlurBtn'),
      clearBlurBtn: document.getElementById('gdStudioClearBlurBtn'),
      enhanceBtn: document.getElementById('gdStudioEnhanceBtn'),
      brightSlider: document.getElementById('gdStudioBrightnessSlider'),
      brightVal: document.getElementById('gdStudioBrightnessVal'),
      contrastSlider: document.getElementById('gdStudioContrastSlider'),
      contrastVal: document.getElementById('gdStudioContrastVal'),
      satSlider: document.getElementById('gdStudioSaturationSlider'),
      satVal: document.getElementById('gdStudioSaturationVal'),
      wmInput: document.getElementById('gdStudioWatermarkInput'),
      wmPos: document.getElementById('gdStudioWatermarkPos'),
      altInput: document.getElementById('gdStudioAltInput'),
      altCount: document.getElementById('gdStudioAltCount')
    };
  }

  bind() {
    if (this._bound) return;
    const els = this._els();
    if (!els.overlay || !els.canvas) return;
    this._bound = true;

    stopTouchSwipePropagation(els.overlay);
    stopTouchSwipePropagation(els.stage);
    stopTouchSwipePropagation(els.canvas);

    els.closeBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.close();
    });

    els.overlay.addEventListener('click', (e) => {
      if (e.target === els.overlay) {
        this.close();
      }
    });

    els.resetBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.state = createDefaultStudioState();
      this._syncControlsFromState();
      this._scheduleRender();
    });

    els.applyBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this._applyAndExport();
    });

    // Studio tabs
    els.overlay.querySelectorAll('.x-gd-studio-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        const nextTab = tab.getAttribute('data-studio-tab') || 'crop';
        this.setActiveTab(nextTab);
      });
    });

    // Crop aspect buttons
    els.overlay.querySelectorAll('.x-gd-aspect-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.state.aspect = btn.getAttribute('data-aspect') || 'free';
        this.state.panX = 0;
        this.state.panY = 0;
        this._syncControlsFromState();
        this._scheduleRender();
      });
    });

    // Zoom slider
    els.zoomSlider?.addEventListener('input', () => {
      this.state.zoom = clamp(Number(els.zoomSlider.value) || 100, 100, 250);
      if (els.zoomVal) els.zoomVal.textContent = `${this.state.zoom}%`;
      this._scheduleRender();
    });

    // Rotate & flip
    els.rotLeftBtn?.addEventListener('click', () => {
      this.state.rotate = (this.state.rotate + 270) % 360;
      this.state.panX = 0;
      this.state.panY = 0;
      this._scheduleRender();
    });
    els.rotRightBtn?.addEventListener('click', () => {
      this.state.rotate = (this.state.rotate + 90) % 360;
      this.state.panX = 0;
      this.state.panY = 0;
      this._scheduleRender();
    });
    els.flipHBtn?.addEventListener('click', () => {
      this.state.flipH = !this.state.flipH;
      this._syncControlsFromState();
      this._scheduleRender();
    });
    els.flipVBtn?.addEventListener('click', () => {
      this.state.flipV = !this.state.flipV;
      this._syncControlsFromState();
      this._scheduleRender();
    });

    // Draw controls
    els.overlay.querySelectorAll('.x-gd-draw-swatch').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.state.drawColor = btn.getAttribute('data-draw-color') || '#00ff88';
        if (els.drawColorInput) els.drawColorInput.value = this.state.drawColor;
        this._syncControlsFromState();
      });
    });
    els.drawColorInput?.addEventListener('input', () => {
      this.state.drawColor = els.drawColorInput.value || '#00ff88';
      this._syncControlsFromState();
    });
    els.drawSizeSlider?.addEventListener('input', () => {
      this.state.drawSize = clamp(Number(els.drawSizeSlider.value) || 8, 2, 32);
      if (els.drawSizeVal) els.drawSizeVal.textContent = `${this.state.drawSize}px`;
    });
    els.undoDrawBtn?.addEventListener('click', () => {
      if (this.state.drawStrokes.length) {
        this.state.drawStrokes.pop();
        this._scheduleRender();
      }
    });
    els.clearDrawBtn?.addEventListener('click', () => {
      if (this.state.drawStrokes.length) {
        this.state.drawStrokes = [];
        this._scheduleRender();
      }
    });

    // Blur / Redaction controls
    els.blurSizeSlider?.addEventListener('input', () => {
      this.state.blurSize = clamp(Number(els.blurSizeSlider.value) || 28, 12, 64);
      if (els.blurSizeVal) els.blurSizeVal.textContent = `${this.state.blurSize}px`;
    });
    els.blurStrengthBtn?.addEventListener('click', () => {
      this.state.blurMode = this.state.blurMode === 'pixelate' ? 'blur' : 'pixelate';
      this._syncControlsFromState();
      this._scheduleRender();
    });
    els.blurFullBtn?.addEventListener('click', () => {
      this.state.blurFull = !this.state.blurFull;
      this._syncControlsFromState();
      this._scheduleRender();
    });
    els.undoBlurBtn?.addEventListener('click', () => {
      if (this.state.blurStrokes.length) {
        this.state.blurStrokes.pop();
        this._scheduleRender();
      }
    });
    els.clearBlurBtn?.addEventListener('click', () => {
      let changed = false;
      if (this.state.blurStrokes.length) {
        this.state.blurStrokes = [];
        changed = true;
      }
      if (this.state.blurFull) {
        this.state.blurFull = false;
        changed = true;
      }
      if (changed) {
        this._syncControlsFromState();
        this._scheduleRender();
      }
    });

    // Offline Auto-Enhance + Filter presets + Tune sliders
    els.enhanceBtn?.addEventListener('click', () => {
      this._toggleAutoEnhance();
    });
    els.overlay.querySelectorAll('.x-gd-filter-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.state.filter = btn.getAttribute('data-filter') || 'none';
        this._syncControlsFromState();
        this._scheduleRender();
      });
    });
    els.brightSlider?.addEventListener('input', () => {
      this.state.brightness = clamp(Number(els.brightSlider.value) || 100, 50, 150);
      this.state.autoEnhanced = false;
      if (els.brightVal) els.brightVal.textContent = `${this.state.brightness}%`;
      this._syncEnhanceBtn();
      this._scheduleRender();
    });
    els.contrastSlider?.addEventListener('input', () => {
      this.state.contrast = clamp(Number(els.contrastSlider.value) || 100, 50, 150);
      this.state.autoEnhanced = false;
      if (els.contrastVal) els.contrastVal.textContent = `${this.state.contrast}%`;
      this._syncEnhanceBtn();
      this._scheduleRender();
    });
    els.satSlider?.addEventListener('input', () => {
      this.state.saturation = clamp(Number(els.satSlider.value) || 100, 0, 200);
      this.state.autoEnhanced = false;
      if (els.satVal) els.satVal.textContent = `${this.state.saturation}%`;
      this._syncEnhanceBtn();
      this._scheduleRender();
    });

    // Frames & Watermark / Tags
    els.overlay.querySelectorAll('.x-gd-frame-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.state.frame = btn.getAttribute('data-frame') || 'none';
        this._syncControlsFromState();
        this._scheduleRender();
      });
    });
    els.wmInput?.addEventListener('input', () => {
      this.state.watermarkText = String(els.wmInput.value || '').slice(0, 60);
      this._syncStickerHighlight();
      this._scheduleRender();
    });
    els.overlay.querySelectorAll('.x-gd-sticker-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sticker = btn.getAttribute('data-sticker') || '';
        this.state.watermarkText = this.state.watermarkText === sticker ? '' : sticker;
        if (els.wmInput) els.wmInput.value = this.state.watermarkText;
        this._syncStickerHighlight();
        this._scheduleRender();
      });
    });
    els.wmPos?.addEventListener('change', () => {
      this.state.watermarkPos = els.wmPos.value || 'bottom-right';
      this.state.watermarkCustomPos = null;
      this._scheduleRender();
    });
    els.overlay.querySelectorAll('.x-gd-color-swatch').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.state.watermarkColor = btn.getAttribute('data-wm-color') || '#ffffff';
        this._syncControlsFromState();
        this._scheduleRender();
      });
    });

    // Alt text
    els.altInput?.addEventListener('input', () => {
      this.state.altText = String(els.altInput.value || '').slice(0, 400);
      if (els.altCount) els.altCount.textContent = `${this.state.altText.length} / 400`;
    });

    // Canvas pointer interactions (Pan / Freehand Draw / Brush Blur / Watermark placement)
    const getCanvasNormalizedPt = (clientX, clientY) => {
      if (!this._lastGeom) return null;
      const rect = els.canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      const cx = ((clientX - rect.left) / rect.width) * els.canvas.width;
      const cy = ((clientY - rect.top) / rect.height) * els.canvas.height;
      const { pad, contentW, contentH } = this._lastGeom;
      return {
        x: clamp((cx - pad.left) / Math.max(1, contentW), 0, 1),
        y: clamp((cy - pad.top) / Math.max(1, contentH), 0, 1)
      };
    };

    const onPointerDown = (e) => {
      if (!this.isOpen || !this.img || !this._lastGeom) return;
      e.stopPropagation();
      this._dragLastX = e.clientX;
      this._dragLastY = e.clientY;
      try { els.canvas.setPointerCapture(e.pointerId); } catch (_) {}

      if (this._activeTab === 'draw') {
        const pt = getCanvasNormalizedPt(e.clientX, e.clientY);
        if (!pt) return;
        this._interactionMode = 'draw';
        this._activeStroke = {
          color: this.state.drawColor || '#00ff88',
          size: this.state.drawSize || 8,
          points: [pt]
        };
        this.state.drawStrokes.push(this._activeStroke);
        this._scheduleRender();
      } else if (this._activeTab === 'blur') {
        const pt = getCanvasNormalizedPt(e.clientX, e.clientY);
        if (!pt) return;
        this._interactionMode = 'blur';
        this._activeStroke = {
          mode: this.state.blurMode === 'blur' ? 'blur' : 'pixelate',
          size: this.state.blurSize || 28,
          points: [pt]
        };
        this.state.blurStrokes.push(this._activeStroke);
        this._scheduleRender();
      } else if (this._activeTab === 'frame' && (this.state.watermarkText || '').trim()) {
        const pt = getCanvasNormalizedPt(e.clientX, e.clientY);
        if (!pt) return;
        this._interactionMode = 'watermark';
        this.state.watermarkCustomPos = pt;
        this._scheduleRender();
      } else {
        this._interactionMode = 'pan';
      }
    };

    const onPointerMove = (e) => {
      if (!this._interactionMode || !this._lastGeom) return;
      e.stopPropagation();
      if (this._interactionMode === 'draw' || this._interactionMode === 'blur') {
        const pt = getCanvasNormalizedPt(e.clientX, e.clientY);
        if (!pt || !this._activeStroke) return;
        const pts = this._activeStroke.points;
        const last = pts[pts.length - 1];
        if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 0.004) {
          pts.push(pt);
          this._scheduleRender();
        }
      } else if (this._interactionMode === 'watermark') {
        const pt = getCanvasNormalizedPt(e.clientX, e.clientY);
        if (pt) {
          this.state.watermarkCustomPos = pt;
          this._scheduleRender();
        }
      } else if (this._interactionMode === 'pan') {
        const rect = els.canvas.getBoundingClientRect();
        const scaleX = rect.width ? (els.canvas.width / rect.width) : 1;
        const scaleY = rect.height ? (els.canvas.height / rect.height) : 1;
        const dx = (e.clientX - this._dragLastX) * scaleX;
        const dy = (e.clientY - this._dragLastY) * scaleY;
        this._dragLastX = e.clientX;
        this._dragLastY = e.clientY;
        if (this._lastGeom.maxPanX > 0) {
          this.state.panX = clamp(this.state.panX + dx / this._lastGeom.maxPanX, -1, 1);
        }
        if (this._lastGeom.maxPanY > 0) {
          this.state.panY = clamp(this.state.panY + dy / this._lastGeom.maxPanY, -1, 1);
        }
        this._scheduleRender();
      }
    };

    const onPointerUp = (e) => {
      if (!this._interactionMode) return;
      this._interactionMode = null;
      this._activeStroke = null;
      try { els.canvas.releasePointerCapture(e.pointerId); } catch (_) {}
    };

    els.canvas.addEventListener('pointerdown', onPointerDown);
    els.canvas.addEventListener('pointermove', onPointerMove);
    els.canvas.addEventListener('pointerup', onPointerUp);
    els.canvas.addEventListener('pointercancel', onPointerUp);

    document.addEventListener('keydown', (e) => {
      if (this.isOpen && e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.close();
      }
    });
  }

  setActiveTab(tabName) {
    const els = this._els();
    if (!els.overlay) return;
    this._activeTab = tabName || 'crop';
    els.overlay.querySelectorAll('.x-gd-studio-tab').forEach((t) => {
      const isActive = t.getAttribute('data-studio-tab') === this._activeTab;
      t.classList.toggle('active', isActive);
      t.setAttribute('aria-selected', isActive ? 'true' : 'false');
    });
    els.overlay.querySelectorAll('.x-gd-studio-panel').forEach((p) => {
      p.classList.toggle('active', p.getAttribute('data-studio-panel') === this._activeTab);
    });
    if (els.canvas) {
      els.canvas.style.cursor = (this._activeTab === 'draw' || this._activeTab === 'blur') ? 'crosshair' : 'grab';
    }
    if (els.stageHint) {
      const span = els.stageHint.querySelector('span');
      const hintText = STAGE_HINTS[this._activeTab] || STAGE_HINTS.crop;
      if (span) span.textContent = hintText;
      else els.stageHint.textContent = hintText;
    }
  }

  _toggleAutoEnhance() {
    if (!this.img) return;
    if (this.state.autoEnhanced) {
      const prev = this.state.preEnhanceTune || { brightness: 100, contrast: 100, saturation: 100 };
      this.state.brightness = prev.brightness;
      this.state.contrast = prev.contrast;
      this.state.saturation = prev.saturation;
      this.state.autoEnhanced = false;
      this.state.preEnhanceTune = null;
    } else {
      this.state.preEnhanceTune = {
        brightness: this.state.brightness,
        contrast: this.state.contrast,
        saturation: this.state.saturation
      };
      const tune = this._computeOfflineAutoEnhance(this.img);
      this.state.brightness = tune.brightness;
      this.state.contrast = tune.contrast;
      this.state.saturation = tune.saturation;
      this.state.autoEnhanced = true;
    }
    this._syncControlsFromState();
    this._scheduleRender();
  }

  _computeOfflineAutoEnhance(img) {
    try {
      const probe = document.createElement('canvas');
      probe.width = 96;
      probe.height = 96;
      const pCtx = probe.getContext('2d');
      pCtx.drawImage(img, 0, 0, 96, 96);
      const data = pCtx.getImageData(0, 0, 96, 96).data;
      const hist = new Uint32Array(256);
      let satSum = 0;
      const total = 96 * 96;
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const lum = clamp(Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b), 0, 255);
        hist[lum]++;
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        satSum += maxC > 0 ? (maxC - minC) / maxC : 0;
      }
      probe.width = 0;
      probe.height = 0;

      let acc = 0;
      let p5 = 0;
      let p95 = 255;
      for (let i = 0; i < 256; i++) {
        acc += hist[i];
        if (acc >= total * 0.05) { p5 = i; break; }
      }
      acc = 0;
      for (let i = 255; i >= 0; i--) {
        acc += hist[i];
        if (acc >= total * 0.05) { p95 = i; break; }
      }

      const spread = Math.max(40, p95 - p5);
      const mid = (p5 + p95) / 2;
      const avgSat = satSum / total;

      const contrastBoost = clamp(Math.round(108 + ((220 - spread) / 220) * 24), 108, 134);
      const brightBoost = clamp(Math.round(100 + ((128 - mid) / 128) * 16), 94, 118);
      const satBoost = clamp(Math.round(avgSat < 0.35 ? 128 : 116), 112, 135);
      return { brightness: brightBoost, contrast: contrastBoost, saturation: satBoost };
    } catch (_) {
      return { brightness: 106, contrast: 118, saturation: 122 };
    }
  }

  _syncEnhanceBtn() {
    const { enhanceBtn } = this._els();
    if (!enhanceBtn) return;
    const active = Boolean(this.state.autoEnhanced);
    enhanceBtn.classList.toggle('active', active);
    enhanceBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
    const span = enhanceBtn.querySelector('span');
    if (span) span.textContent = active ? 'Auto-Enhance Applied (Reset)' : 'Offline Auto-Enhance';
  }

  _syncStickerHighlight() {
    const els = this._els();
    if (!els.overlay) return;
    const cur = (this.state.watermarkText || '').trim();
    els.overlay.querySelectorAll('.x-gd-sticker-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-sticker') === cur);
    });
  }

  _syncControlsFromState() {
    const els = this._els();
    if (!els.overlay) return;
    const s = this.state;

    els.overlay.querySelectorAll('.x-gd-aspect-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-aspect') === s.aspect);
    });
    if (els.zoomSlider) els.zoomSlider.value = String(s.zoom);
    if (els.zoomVal) els.zoomVal.textContent = `${s.zoom}%`;
    els.flipHBtn?.classList.toggle('active', Boolean(s.flipH));
    els.flipVBtn?.classList.toggle('active', Boolean(s.flipV));

    els.overlay.querySelectorAll('.x-gd-draw-swatch').forEach((btn) => {
      btn.classList.toggle('active', (btn.getAttribute('data-draw-color') || '').toLowerCase() === String(s.drawColor || '').toLowerCase());
    });
    if (els.drawColorInput) els.drawColorInput.value = s.drawColor || '#00ff88';
    if (els.drawSizeSlider) els.drawSizeSlider.value = String(s.drawSize);
    if (els.drawSizeVal) els.drawSizeVal.textContent = `${s.drawSize}px`;

    if (els.blurSizeSlider) els.blurSizeSlider.value = String(s.blurSize);
    if (els.blurSizeVal) els.blurSizeVal.textContent = `${s.blurSize}px`;
    if (els.blurStrengthBtn) {
      els.blurStrengthBtn.setAttribute('data-blur-mode', s.blurMode);
      const span = els.blurStrengthBtn.querySelector('span');
      if (span) span.textContent = s.blurMode === 'blur' ? 'Mode: Smooth Blur' : 'Mode: Pixelate';
    }
    if (els.blurFullBtn) {
      els.blurFullBtn.classList.toggle('active', Boolean(s.blurFull));
      els.blurFullBtn.setAttribute('aria-pressed', s.blurFull ? 'true' : 'false');
    }

    this._syncEnhanceBtn();
    els.overlay.querySelectorAll('.x-gd-filter-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-filter') === s.filter);
    });
    if (els.brightSlider) els.brightSlider.value = String(s.brightness);
    if (els.brightVal) els.brightVal.textContent = `${s.brightness}%`;
    if (els.contrastSlider) els.contrastSlider.value = String(s.contrast);
    if (els.contrastVal) els.contrastVal.textContent = `${s.contrast}%`;
    if (els.satSlider) els.satSlider.value = String(s.saturation);
    if (els.satVal) els.satVal.textContent = `${s.saturation}%`;

    els.overlay.querySelectorAll('.x-gd-frame-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-frame') === s.frame);
    });
    if (els.wmInput) els.wmInput.value = s.watermarkText || '';
    if (els.wmPos) els.wmPos.value = s.watermarkPos || 'bottom-right';
    this._syncStickerHighlight();

    els.overlay.querySelectorAll('.x-gd-color-swatch').forEach((btn) => {
      btn.classList.toggle('active', (btn.getAttribute('data-wm-color') || '').toLowerCase() === String(s.watermarkColor || '').toLowerCase());
    });

    if (els.altInput) els.altInput.value = s.altText || '';
    if (els.altCount) els.altCount.textContent = `${(s.altText || '').length} / 400`;
  }

  async open(mediaItem, onApply) {
    this.bind();
    const els = this._els();
    if (!els.overlay || !els.canvas || !mediaItem) {
      this.notify('Picture Customizer Studio UI is unavailable', 'warning');
      return;
    }

    const srcFile = mediaItem.originalFile || mediaItem.file;
    if (!srcFile) return;

    this.mediaItem = mediaItem;
    this.onApply = onApply;
    this.state = cloneEditState(mediaItem.editState || { altText: mediaItem.altText || '' });
    if (mediaItem.altText !== undefined) {
      this.state.altText = String(mediaItem.altText || '').slice(0, 400);
    }

    this.setActiveTab('crop');
    this._syncControlsFromState();

    els.overlay.style.display = 'flex';
    this.isOpen = true;

    try {
      this.img = await this._loadImageFromFile(srcFile);
      this._renderPreview();
    } catch (err) {
      console.error('[GD STUDIO] Failed to decode image:', err);
      this.notify('Could not open image in Studio', 'error');
      this.close();
    }
  }

  close() {
    const els = this._els();
    if (this._rafId) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
    this.isOpen = false;
    this._interactionMode = null;
    this._activeStroke = null;
    this.img = null;
    this.mediaItem = null;
    this.onApply = null;
    if (els.overlay) els.overlay.style.display = 'none';
  }

  _loadImageFromFile(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try { URL.revokeObjectURL(url); } catch (_) {}
        resolve(img);
      };
      img.onerror = () => {
        try { URL.revokeObjectURL(url); } catch (_) {}
        const reader = new FileReader();
        reader.onload = (ev) => {
          const fallbackImg = new Image();
          fallbackImg.onload = () => resolve(fallbackImg);
          fallbackImg.onerror = reject;
          fallbackImg.src = ev.target.result;
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
      };
      img.src = url;
    });
  }

  _supportsCanvasFilter() {
    if (this._supportsFilterCache !== null) return this._supportsFilterCache;
    try {
      const c = document.createElement('canvas');
      c.width = 2;
      c.height = 2;
      const ctx = c.getContext('2d');
      if (!ctx || typeof ctx.filter !== 'string') {
        this._supportsFilterCache = false;
        return false;
      }
      ctx.filter = 'brightness(0%)';
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, 2, 2);
      const px = ctx.getImageData(0, 0, 1, 1).data;
      this._supportsFilterCache = px[0] < 10 && px[1] < 10 && px[2] < 10;
    } catch (_) {
      this._supportsFilterCache = false;
    }
    return this._supportsFilterCache;
  }

  _buildCssFilterString() {
    const preset = FILTER_PRESETS[this.state.filter] || FILTER_PRESETS.none;
    const parts = [];
    if (preset.css) parts.push(preset.css);
    if (this.state.brightness !== 100) parts.push(`brightness(${this.state.brightness}%)`);
    if (this.state.contrast !== 100) parts.push(`contrast(${this.state.contrast}%)`);
    if (this.state.saturation !== 100) parts.push(`saturate(${this.state.saturation}%)`);
    return parts.join(' ').trim() || 'none';
  }

  _computeFramePadding(contentW, contentH) {
    const minSide = Math.min(contentW, contentH);
    switch (this.state.frame) {
      case 'clean': {
        const p = Math.max(8, Math.round(minSide * 0.032));
        return { top: p, right: p, bottom: p, left: p };
      }
      case 'cyber': {
        const p = Math.max(12, Math.round(minSide * 0.042));
        return { top: p, right: p, bottom: p, left: p };
      }
      case 'polaroid': {
        const p = Math.max(12, Math.round(minSide * 0.045));
        const bottom = Math.max(34, Math.round(minSide * 0.145));
        return { top: p, right: p, bottom, left: p };
      }
      case 'film': {
        const px = Math.max(8, Math.round(minSide * 0.025));
        const py = Math.max(22, Math.round(minSide * 0.075));
        return { top: py, right: px, bottom: py, left: px };
      }
      case 'gold': {
        const p = Math.max(12, Math.round(minSide * 0.042));
        return { top: p, right: p, bottom: p, left: p };
      }
      default:
        return { top: 0, right: 0, bottom: 0, left: 0 };
    }
  }

  _computeGeometry(maxDim) {
    const natW = this.img?.naturalWidth || this.img?.width || 800;
    const natH = this.img?.naturalHeight || this.img?.height || 600;
    const isQuarter = (this.state.rotate % 180) !== 0;
    const rotW = isQuarter ? natH : natW;
    const rotH = isQuarter ? natW : natH;

    const targetRatio = ASPECT_RATIOS[this.state.aspect] || (rotW / Math.max(1, rotH));
    let contentW;
    let contentH;

    if (rotW / Math.max(1, rotH) >= targetRatio) {
      contentH = rotH;
      contentW = Math.round(rotH * targetRatio);
    } else {
      contentW = rotW;
      contentH = Math.round(rotW / targetRatio);
    }

    const largest = Math.max(contentW, contentH);
    if (largest > maxDim) {
      const ratio = maxDim / largest;
      contentW = Math.max(2, Math.round(contentW * ratio));
      contentH = Math.max(2, Math.round(contentH * ratio));
    }

    const pad = this._computeFramePadding(contentW, contentH);
    const totalW = contentW + pad.left + pad.right;
    const totalH = contentH + pad.top + pad.bottom;

    const coverScale = Math.max(contentW / Math.max(1, rotW), contentH / Math.max(1, rotH));
    const drawScale = coverScale * (this.state.zoom / 100);
    const drawnW = rotW * drawScale;
    const drawnH = rotH * drawScale;
    const maxPanX = Math.max(0, (drawnW - contentW) / 2);
    const maxPanY = Math.max(0, (drawnH - contentH) / 2);

    return {
      natW,
      natH,
      rotW,
      rotH,
      contentW,
      contentH,
      pad,
      totalW,
      totalH,
      drawScale,
      maxPanX,
      maxPanY
    };
  }

  _scheduleRender() {
    if (!this.isOpen || !this.img) return;
    if (this._rafId) cancelAnimationFrame(this._rafId);
    this._rafId = requestAnimationFrame(() => {
      this._rafId = null;
      this._renderPreview();
    });
  }

  _renderPreview() {
    const els = this._els();
    if (!els.canvas || !this.img) return;

    const exportGeom = this._computeGeometry(1600);
    if (els.dimLabel) {
      els.dimLabel.textContent = `${exportGeom.totalW} x ${exportGeom.totalH} px`;
    }

    const previewMax = 680;
    const geom = this._computeGeometry(previewMax);
    this._lastGeom = geom;
    this._renderToCanvas(els.canvas, geom);
  }

  _applyPixelFallbackFilter(ctx, width, height) {
    const preset = FILTER_PRESETS[this.state.filter] || FILTER_PRESETS.none;
    const b = (this.state.brightness / 100) * preset.brightness;
    const c = (this.state.contrast / 100) * preset.contrast;
    const s = (this.state.saturation / 100) * preset.saturate;
    const grayAmt = preset.grayscale || 0;
    const sepiaAmt = preset.sepia || 0;

    if (b === 1 && c === 1 && s === 1 && grayAmt === 0 && sepiaAmt === 0) return;

    const imgData = ctx.getImageData(0, 0, width, height);
    const d = imgData.data;

    for (let i = 0; i < d.length; i += 4) {
      let r = d[i] * b;
      let g = d[i + 1] * b;
      let bl = d[i + 2] * b;

      r = (r - 128) * c + 128;
      g = (g - 128) * c + 128;
      bl = (bl - 128) * c + 128;

      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * bl;
      r = lum + (r - lum) * s;
      g = lum + (g - lum) * s;
      bl = lum + (bl - lum) * s;

      if (grayAmt > 0) {
        const l2 = 0.299 * r + 0.587 * g + 0.114 * bl;
        r = r * (1 - grayAmt) + l2 * grayAmt;
        g = g * (1 - grayAmt) + l2 * grayAmt;
        bl = bl * (1 - grayAmt) + l2 * grayAmt;
      }

      if (sepiaAmt > 0) {
        const sr = r * 0.393 + g * 0.769 + bl * 0.189;
        const sg = r * 0.349 + g * 0.686 + bl * 0.168;
        const sb = r * 0.272 + g * 0.534 + bl * 0.131;
        r = r * (1 - sepiaAmt) + sr * sepiaAmt;
        g = g * (1 - sepiaAmt) + sg * sepiaAmt;
        bl = bl * (1 - sepiaAmt) + sb * sepiaAmt;
      }

      d[i] = clamp(Math.round(r), 0, 255);
      d[i + 1] = clamp(Math.round(g), 0, 255);
      d[i + 2] = clamp(Math.round(bl), 0, 255);
    }

    ctx.putImageData(imgData, 0, 0);
  }

  _applyBlurRedactions(mainCtx, geom) {
    const hasBrush = Array.isArray(this.state.blurStrokes) && this.state.blurStrokes.length > 0;
    if (!this.state.blurFull && !hasBrush) return;

    const { pad, contentW, contentH } = geom;
    const rx = pad.left;
    const ry = pad.top;
    const minSide = Math.min(contentW, contentH);

    const srcImageData = mainCtx.getImageData(rx, ry, contentW, contentH);
    const makeRedactedCanvas = (mode) => {
      const c = document.createElement('canvas');
      c.width = contentW;
      c.height = contentH;
      const cx = c.getContext('2d');
      const redactedBytes = mode === 'blur'
        ? boxBlurImageData(srcImageData.data, contentW, contentH, Math.max(8, Math.round(minSide * 0.032)))
        : pixelateImageData(srcImageData.data, contentW, contentH, Math.max(8, Math.round(minSide * 0.034)));
      cx.putImageData(new ImageData(redactedBytes, contentW, contentH), 0, 0);
      return c;
    };

    if (this.state.blurFull) {
      const fullCanvas = makeRedactedCanvas(this.state.blurMode === 'blur' ? 'blur' : 'pixelate');
      mainCtx.drawImage(fullCanvas, rx, ry);
      fullCanvas.width = 0;
      fullCanvas.height = 0;
      return;
    }

    const cache = {};
    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = contentW;
    maskCanvas.height = contentH;
    const mCtx = maskCanvas.getContext('2d');

    for (const stroke of this.state.blurStrokes) {
      if (!stroke || !Array.isArray(stroke.points) || !stroke.points.length) continue;
      const mode = stroke.mode === 'blur' ? 'blur' : 'pixelate';
      if (!cache[mode]) cache[mode] = makeRedactedCanvas(mode);

      mCtx.clearRect(0, 0, contentW, contentH);
      mCtx.globalCompositeOperation = 'source-over';
      mCtx.strokeStyle = '#ffffff';
      mCtx.fillStyle = '#ffffff';
      mCtx.lineCap = 'round';
      mCtx.lineJoin = 'round';
      const lw = Math.max(8, (Number(stroke.size) || 28) * (minSide / 420));
      mCtx.lineWidth = lw;

      if (stroke.points.length === 1) {
        mCtx.beginPath();
        mCtx.arc(stroke.points[0].x * contentW, stroke.points[0].y * contentH, lw / 2, 0, Math.PI * 2);
        mCtx.fill();
      } else {
        mCtx.beginPath();
        mCtx.moveTo(stroke.points[0].x * contentW, stroke.points[0].y * contentH);
        for (let i = 1; i < stroke.points.length; i++) {
          mCtx.lineTo(stroke.points[i].x * contentW, stroke.points[i].y * contentH);
        }
        mCtx.stroke();
      }

      mCtx.globalCompositeOperation = 'source-in';
      mCtx.drawImage(cache[mode], 0, 0);
      mainCtx.drawImage(maskCanvas, rx, ry);
    }

    maskCanvas.width = 0;
    maskCanvas.height = 0;
    Object.values(cache).forEach((c) => {
      c.width = 0;
      c.height = 0;
    });
  }

  _drawFreehandStrokes(ctx, geom) {
    if (!Array.isArray(this.state.drawStrokes) || !this.state.drawStrokes.length) return;
    const { pad, contentW, contentH } = geom;
    const rx = pad.left;
    const ry = pad.top;
    const minSide = Math.min(contentW, contentH);

    ctx.save();
    ctx.beginPath();
    ctx.rect(rx, ry, contentW, contentH);
    ctx.clip();

    for (const stroke of this.state.drawStrokes) {
      if (!stroke || !Array.isArray(stroke.points) || !stroke.points.length) continue;
      const lw = Math.max(2, (Number(stroke.size) || 8) * (minSide / 480));
      ctx.strokeStyle = stroke.color || '#00ff88';
      ctx.fillStyle = stroke.color || '#00ff88';
      ctx.lineWidth = lw;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (stroke.points.length === 1) {
        ctx.beginPath();
        ctx.arc(rx + stroke.points[0].x * contentW, ry + stroke.points[0].y * contentH, lw / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(rx + stroke.points[0].x * contentW, ry + stroke.points[0].y * contentH);
        for (let i = 1; i < stroke.points.length; i++) {
          ctx.lineTo(rx + stroke.points[i].x * contentW, ry + stroke.points[i].y * contentH);
        }
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  _renderToCanvas(canvas, geom) {
    canvas.width = geom.totalW;
    canvas.height = geom.totalH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { pad, contentW, contentH, natW, natH, drawScale, maxPanX, maxPanY } = geom;
    const rx = pad.left;
    const ry = pad.top;

    // 1. Frame backdrop
    ctx.clearRect(0, 0, geom.totalW, geom.totalH);
    this._drawFrameBackdrop(ctx, geom);

    // 2. Photo + filter inside clipped content rect
    const centerX = rx + contentW / 2 + this.state.panX * maxPanX;
    const centerY = ry + contentH / 2 + this.state.panY * maxPanY;
    const useNativeFilter = this._supportsCanvasFilter();
    const filterCss = this._buildCssFilterString();

    if (useNativeFilter) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(rx, ry, contentW, contentH);
      ctx.clip();
      ctx.fillStyle = '#05080e';
      ctx.fillRect(rx, ry, contentW, contentH);
      ctx.filter = filterCss;
      ctx.translate(centerX, centerY);
      ctx.rotate((this.state.rotate * Math.PI) / 180);
      ctx.scale(this.state.flipH ? -1 : 1, this.state.flipV ? -1 : 1);
      ctx.drawImage(
        this.img,
        (-natW * drawScale) / 2,
        (-natH * drawScale) / 2,
        natW * drawScale,
        natH * drawScale
      );
      ctx.restore();
    } else {
      const tempCanvas = document.createElement('canvas');
      tempCanvas.width = contentW;
      tempCanvas.height = contentH;
      const tCtx = tempCanvas.getContext('2d');
      tCtx.fillStyle = '#05080e';
      tCtx.fillRect(0, 0, contentW, contentH);
      tCtx.translate(contentW / 2 + this.state.panX * maxPanX, contentH / 2 + this.state.panY * maxPanY);
      tCtx.rotate((this.state.rotate * Math.PI) / 180);
      tCtx.scale(this.state.flipH ? -1 : 1, this.state.flipV ? -1 : 1);
      tCtx.drawImage(
        this.img,
        (-natW * drawScale) / 2,
        (-natH * drawScale) / 2,
        natW * drawScale,
        natH * drawScale
      );
      this._applyPixelFallbackFilter(tCtx, contentW, contentH);
      ctx.drawImage(tempCanvas, rx, ry);
      tempCanvas.width = 0;
      tempCanvas.height = 0;
    }

    // Color preset tint
    const preset = FILTER_PRESETS[this.state.filter];
    if (preset?.tint) {
      ctx.save();
      ctx.fillStyle = `rgba(${preset.tint[0]}, ${preset.tint[1]}, ${preset.tint[2]}, ${preset.tint[3]})`;
      ctx.fillRect(rx, ry, contentW, contentH);
      ctx.restore();
    }

    // 3. Offline Blur / Pixelate Redaction Layer
    this._applyBlurRedactions(ctx, geom);

    // 4. Freehand Drawing Layer
    this._drawFreehandStrokes(ctx, geom);

    // 5. Frame foreground accents
    this._drawFrameForeground(ctx, geom);

    // 6. Watermark / stamp overlay
    const wmText = (this.state.watermarkText || '').trim();
    if (wmText) {
      this._drawWatermark(ctx, geom, wmText);
    }
  }

  _drawFrameBackdrop(ctx, geom) {
    const { totalW, totalH } = geom;
    switch (this.state.frame) {
      case 'clean':
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(0, 0, totalW, totalH);
        break;
      case 'polaroid':
        ctx.fillStyle = '#f4f6f8';
        ctx.fillRect(0, 0, totalW, totalH);
        break;
      case 'cyber':
        ctx.fillStyle = '#050912';
        ctx.fillRect(0, 0, totalW, totalH);
        break;
      case 'film':
        ctx.fillStyle = '#07090d';
        ctx.fillRect(0, 0, totalW, totalH);
        break;
      case 'gold':
        ctx.fillStyle = '#0d1118';
        ctx.fillRect(0, 0, totalW, totalH);
        break;
      default:
        ctx.fillStyle = '#05080e';
        ctx.fillRect(0, 0, totalW, totalH);
        break;
    }
  }

  _drawFrameForeground(ctx, geom) {
    const { pad, contentW, contentH, totalW, totalH } = geom;
    const rx = pad.left;
    const ry = pad.top;
    const minSide = Math.min(contentW, contentH);

    ctx.save();
    if (this.state.frame === 'clean' || this.state.frame === 'polaroid') {
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.16)';
      ctx.lineWidth = Math.max(1, Math.round(minSide * 0.003));
      ctx.strokeRect(rx + 0.5, ry + 0.5, contentW - 1, contentH - 1);
    } else if (this.state.frame === 'cyber') {
      const lw = Math.max(2, Math.round(minSide * 0.005));
      ctx.strokeStyle = '#00ff88';
      ctx.lineWidth = lw;
      ctx.strokeRect(rx - lw * 0.7, ry - lw * 0.7, contentW + lw * 1.4, contentH + lw * 1.4);

      const bracket = Math.max(14, Math.round(minSide * 0.065));
      const m = Math.max(4, Math.round(pad.left * 0.3));
      ctx.strokeStyle = '#00f5ff';
      ctx.lineWidth = Math.max(2, Math.round(lw * 1.2));
      ctx.beginPath();
      ctx.moveTo(m, m + bracket); ctx.lineTo(m, m); ctx.lineTo(m + bracket, m);
      ctx.moveTo(totalW - m - bracket, m); ctx.lineTo(totalW - m, m); ctx.lineTo(totalW - m, m + bracket);
      ctx.moveTo(m, totalH - m - bracket); ctx.lineTo(m, totalH - m); ctx.lineTo(m + bracket, totalH - m);
      ctx.moveTo(totalW - m - bracket, totalH - m); ctx.lineTo(totalW - m, totalH - m); ctx.lineTo(totalW - m, totalH - m - bracket);
      ctx.stroke();
    } else if (this.state.frame === 'film') {
      const holeH = Math.max(6, Math.round(pad.top * 0.44));
      const holeW = Math.max(8, Math.round(holeH * 1.35));
      const step = holeW * 2.15;
      const topY = Math.round((pad.top - holeH) / 2);
      const botY = Math.round(totalH - pad.bottom + (pad.bottom - holeH) / 2);
      ctx.fillStyle = '#e2e8f0';
      for (let x = Math.round(pad.left + holeW * 0.4); x < totalW - pad.right - holeW; x += step) {
        drawRoundedRectPath(ctx, x, topY, holeW, holeH, 2);
        ctx.fill();
        drawRoundedRectPath(ctx, x, botY, holeW, holeH, 2);
        ctx.fill();
      }
    } else if (this.state.frame === 'gold') {
      const lw = Math.max(2, Math.round(minSide * 0.005));
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = lw;
      ctx.strokeRect(rx - lw * 0.8, ry - lw * 0.8, contentW + lw * 1.6, contentH + lw * 1.6);
      const inset = Math.max(5, Math.round(pad.left * 0.42));
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.5)';
      ctx.lineWidth = Math.max(1, Math.round(lw * 0.6));
      ctx.strokeRect(inset, inset, totalW - inset * 2, totalH - inset * 2);
    }
    ctx.restore();
  }

  _drawWatermark(ctx, geom, text) {
    const { pad, contentW, contentH } = geom;
    const minSide = Math.min(contentW, contentH);
    const fontSize = Math.max(14, Math.round(minSide * 0.052));
    const padX = Math.round(fontSize * 0.65);
    const padY = Math.round(fontSize * 0.38);
    const margin = Math.max(10, Math.round(minSide * 0.04));

    ctx.save();
    ctx.font = `800 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    ctx.textBaseline = 'middle';

    const maxTextW = Math.max(80, contentW - margin * 2 - padX * 2);
    let drawText = text;
    if (ctx.measureText(drawText).width > maxTextW) {
      while (drawText.length > 3 && ctx.measureText(drawText + '...').width > maxTextW) {
        drawText = drawText.slice(0, -1);
      }
      drawText += '...';
    }

    const metrics = ctx.measureText(drawText);
    const boxW = Math.ceil(metrics.width + padX * 2);
    const boxH = Math.ceil(fontSize + padY * 2);

    const rx = pad.left;
    const ry = pad.top;
    let bx = rx + contentW - boxW - margin;
    let by = ry + contentH - boxH - margin;

    if (this.state.watermarkCustomPos) {
      const cx = rx + this.state.watermarkCustomPos.x * contentW;
      const cy = ry + this.state.watermarkCustomPos.y * contentH;
      bx = clamp(Math.round(cx - boxW / 2), rx + 4, rx + contentW - boxW - 4);
      by = clamp(Math.round(cy - boxH / 2), ry + 4, ry + contentH - boxH - 4);
    } else {
      switch (this.state.watermarkPos) {
        case 'bottom-left':
          bx = rx + margin;
          by = ry + contentH - boxH - margin;
          break;
        case 'top-left':
          bx = rx + margin;
          by = ry + margin;
          break;
        case 'top-right':
          bx = rx + contentW - boxW - margin;
          by = ry + margin;
          break;
        case 'center':
          bx = rx + Math.round((contentW - boxW) / 2);
          by = ry + Math.round((contentH - boxH) / 2);
          break;
        default:
          break;
      }
    }

    const color = this.state.watermarkColor || '#ffffff';
    const isDarkInk = color.toLowerCase() === '#0f172a';

    ctx.fillStyle = isDarkInk ? 'rgba(248, 250, 252, 0.88)' : 'rgba(5, 10, 18, 0.72)';
    drawRoundedRectPath(ctx, bx, by, boxW, boxH, Math.round(boxH / 2));
    ctx.fill();

    ctx.strokeStyle = isDarkInk ? 'rgba(15, 23, 42, 0.25)' : 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.fillText(drawText, bx + padX, by + boxH / 2 + 0.5);
    ctx.restore();
  }

  async _applyAndExport() {
    if (!this.img || !this.mediaItem) return;
    const els = this._els();
    if (els.applyBtn) els.applyBtn.disabled = true;

    try {
      const exportCanvas = document.createElement('canvas');
      const exportGeom = this._computeGeometry(1600);
      this._renderToCanvas(exportCanvas, exportGeom);

      const blob = await new Promise((resolve) => {
        if (typeof exportCanvas.toBlob === 'function') {
          exportCanvas.toBlob((b) => resolve(b), 'image/jpeg', 0.88);
        } else {
          resolve(null);
        }
      }) || dataUrlToBlob(exportCanvas.toDataURL('image/jpeg', 0.88));

      exportCanvas.width = 0;
      exportCanvas.height = 0;

      if (!blob) {
        throw new Error('Failed to export edited image');
      }

      const origName = (this.mediaItem.originalFile?.name || this.mediaItem.file?.name || 'drop_photo.jpg')
        .replace(/\.[^.]+$/, '');
      const bakedFile = new File([blob], `${origName}_studio.jpg`, {
        type: 'image/jpeg',
        lastModified: Date.now()
      });

      const snapshotState = cloneEditState(this.state);
      const altText = String(this.state.altText || '').trim().slice(0, 400);
      const cb = this.onApply;

      this.close();
      if (typeof cb === 'function') {
        cb({
          file: bakedFile,
          editState: snapshotState,
          altText,
          isEdited: true
        });
      }
      this.notify('Picture edits applied to Drop', 'success', 2000);
    } catch (err) {
      console.error('[GD STUDIO] Export error:', err);
      this.notify('Failed to apply edits: ' + (err?.message || 'Canvas error'), 'error');
    } finally {
      if (els.applyBtn) els.applyBtn.disabled = false;
    }
  }
}

// =============================================================================
// ENHANCED GLOBAL DROP LIGHTBOX VIEWER
// =============================================================================
export class GlobalDropLightbox {
  constructor() {
    this.isOpen = false;
    this.items = [];
    this.index = 0;
    this.zoomed = false;
    this.caption = '';
    this.author = '';
    this._bound = false;
    this._swipeStartX = 0;
    this._swipeStartY = 0;
  }

  _els() {
    return {
      overlay: document.getElementById('globalDropLightbox'),
      backdrop: document.getElementById('gdLightboxBackdrop'),
      author: document.getElementById('gdLightboxAuthor'),
      counter: document.getElementById('gdLightboxCounter'),
      zoomBtn: document.getElementById('gdLightboxZoomBtn'),
      downloadBtn: document.getElementById('gdLightboxDownloadBtn'),
      closeBtn: document.getElementById('gdLightboxCloseBtn'),
      stage: document.getElementById('gdLightboxStage'),
      prevBtn: document.getElementById('gdLightboxPrevBtn'),
      nextBtn: document.getElementById('gdLightboxNextBtn'),
      img: document.getElementById('gdLightboxImage'),
      video: document.getElementById('gdLightboxVideo'),
      err: document.getElementById('gdLightboxError'),
      caption: document.getElementById('gdLightboxCaption'),
      alt: document.getElementById('gdLightboxAltText')
    };
  }

  bind() {
    if (this._bound) return;
    const els = this._els();
    if (!els.overlay) return;
    this._bound = true;

    stopTouchSwipePropagation(els.overlay);
    stopTouchSwipePropagation(els.stage);

    els.closeBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.close();
    });
    els.backdrop?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.close();
    });
    els.stage?.addEventListener('click', (e) => {
      if (e.target === els.stage) this.close();
    });

    els.prevBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.step(-1);
    });
    els.nextBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.step(1);
    });

    els.zoomBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleZoom();
    });
    els.img?.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      this.toggleZoom();
    });

    els.downloadBtn?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const current = this.items[this.index];
      if (current?.url) this._downloadCurrent(current);
    });

    els.stage?.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) return;
      this._swipeStartX = e.touches[0].clientX;
      this._swipeStartY = e.touches[0].clientY;
    }, { passive: true });

    els.stage?.addEventListener('touchend', (e) => {
      if (!this.isOpen || this.zoomed || this.items.length <= 1 || !e.changedTouches.length) return;
      const dx = e.changedTouches[0].clientX - this._swipeStartX;
      const dy = e.changedTouches[0].clientY - this._swipeStartY;
      if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.3) {
        this.step(dx < 0 ? 1 : -1);
      }
    }, { passive: true });

    document.addEventListener('keydown', (e) => {
      if (!this.isOpen) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.close();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        this.step(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        this.step(1);
      }
    });
  }

  open({ items = [], startIndex = 0, author = '', caption = '' } = {}) {
    this.bind();
    const els = this._els();
    const valid = Array.isArray(items) ? items.filter((m) => m && m.url) : [];
    if (!valid.length) return;

    if (!els.overlay) {
      const target = valid[clamp(startIndex, 0, valid.length - 1)];
      if (typeof window.openMediaLightbox === 'function') {
        window.openMediaLightbox({ type: target.type, url: target.url, title: author || 'Media Viewer' });
      }
      return;
    }

    document.querySelectorAll('#globalDropStreamList video, #globalDropThreadParent video, #globalDropProfileStream video').forEach((v) => {
      try { if (!v.paused) v.pause(); } catch (_) {}
    });

    this.items = valid;
    this.index = clamp(startIndex, 0, valid.length - 1);
    this.author = author || '';
    this.caption = caption || '';
    this.zoomed = false;
    this.isOpen = true;

    els.overlay.style.display = 'flex';
    this._renderSlide();
  }

  close() {
    const els = this._els();
    this.isOpen = false;
    this.zoomed = false;
    if (els.video) {
      try { els.video.pause(); } catch (_) {}
      els.video.removeAttribute('src');
      els.video.load();
      els.video.style.display = 'none';
    }
    if (els.img) {
      els.img.classList.remove('is-zoomed');
      els.img.removeAttribute('src');
      els.img.style.display = 'none';
    }
    if (els.err) els.err.style.display = 'none';
    if (els.overlay) els.overlay.style.display = 'none';
  }

  step(delta) {
    if (this.items.length <= 1) return;
    this.index = (this.index + delta + this.items.length) % this.items.length;
    this.zoomed = false;
    this._renderSlide();
  }

  toggleZoom() {
    const els = this._els();
    const cur = this.items[this.index];
    if (!cur || cur.type === 'video' || !els.img) return;
    this.zoomed = !this.zoomed;
    els.img.classList.toggle('is-zoomed', this.zoomed);
    els.zoomBtn?.classList.toggle('active', this.zoomed);
  }

  _renderSlide() {
    const els = this._els();
    const item = this.items[this.index];
    if (!item || !els.overlay) return;

    if (els.author) els.author.textContent = this.author || 'Global Drop Media';
    if (els.counter) {
      els.counter.textContent = `${this.index + 1} / ${this.items.length}`;
      els.counter.style.display = this.items.length > 1 ? 'inline-flex' : 'none';
    }
    if (els.prevBtn) els.prevBtn.style.display = this.items.length > 1 ? 'inline-flex' : 'none';
    if (els.nextBtn) els.nextBtn.style.display = this.items.length > 1 ? 'inline-flex' : 'none';
    if (els.caption) {
      els.caption.textContent = this.caption || '';
      els.caption.style.display = this.caption ? 'block' : 'none';
    }
    if (els.alt) {
      els.alt.textContent = item.alt ? `ALT: ${item.alt}` : '';
      els.alt.style.display = item.alt ? 'block' : 'none';
    }
    if (els.err) els.err.style.display = 'none';

    if (item.type === 'video') {
      if (els.zoomBtn) els.zoomBtn.style.display = 'none';
      if (els.img) {
        els.img.style.display = 'none';
        els.img.classList.remove('is-zoomed');
      }
      if (els.video) {
        els.video.style.display = 'block';
        els.video.onerror = () => {
          if (item.rawUrl && els.video.src !== item.rawUrl) {
            els.video.src = item.rawUrl;
            return;
          }
          els.video.style.display = 'none';
          if (els.err) els.err.style.display = 'flex';
        };
        els.video.src = item.url;
        els.video.play().catch(() => {});
      }
    } else {
      if (els.zoomBtn) {
        els.zoomBtn.style.display = 'inline-flex';
        els.zoomBtn.classList.remove('active');
      }
      if (els.video) {
        try { els.video.pause(); } catch (_) {}
        els.video.style.display = 'none';
        els.video.removeAttribute('src');
      }
      if (els.img) {
        els.img.classList.remove('is-zoomed');
        els.img.style.display = 'block';
        els.img.onload = () => {
          if (els.err) els.err.style.display = 'none';
        };
        els.img.onerror = () => {
          els.img.style.display = 'none';
          if (els.err) els.err.style.display = 'flex';
        };
        els.img.alt = item.alt || 'Drop Media';
        els.img.src = item.url;
      }
    }
  }

  async _downloadCurrent(item) {
    const ext = item.type === 'video' ? 'mp4' : (/\.gif|image\/gif/i.test(item.url) ? 'gif' : 'jpg');
    const filename = item.name || `nexchat-drop-${Date.now()}.${ext}`;
    if (typeof window.downloadMediaAttachment === 'function') {
      window.downloadMediaAttachment(item.url, filename);
      return;
    }
    try {
      const res = await fetch(item.url, { mode: 'cors' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(objUrl), 10000);
    } catch (_) {
      window.open(item.url, '_blank', 'noopener,noreferrer');
    }
  }
}

// =============================================================================
// PURE-JS GIF89a LZW FRAME ENCODER & OFFLINE CYBER GIF LIBRARY
// =============================================================================
const CYBER_GIF_PALETTE = [
  [4, 7, 14], [8, 15, 28], [13, 24, 43], [20, 35, 60],
  [30, 41, 59], [51, 65, 85], [100, 116, 139], [148, 163, 184],
  [203, 213, 225], [241, 245, 249], [255, 255, 255], [0, 0, 0],
  [2, 44, 34], [6, 78, 59], [4, 120, 87], [16, 185, 129],
  [0, 180, 95], [0, 220, 118], [0, 255, 136], [110, 231, 183],
  [167, 243, 208], [209, 250, 229], [8, 47, 73], [14, 116, 144],
  [6, 182, 212], [0, 210, 235], [0, 245, 255], [56, 189, 248],
  [125, 211, 252], [186, 230, 253], [59, 130, 246], [99, 102, 241],
  [139, 92, 246], [168, 85, 247], [192, 132, 252], [233, 213, 255],
  [69, 10, 10], [153, 27, 27], [220, 38, 38], [239, 68, 68],
  [249, 115, 22], [251, 146, 60], [245, 158, 11], [251, 191, 36],
  [253, 224, 71], [254, 240, 138], [131, 24, 67], [190, 24, 93],
  [219, 39, 119], [249, 24, 128], [244, 114, 182], [251, 207, 232],
  [0, 120, 72], [0, 145, 165], [22, 163, 74], [34, 211, 238],
  [250, 204, 21], [255, 100, 160], [79, 70, 229], [16, 40, 64],
  [18, 60, 48], [32, 85, 115], [255, 70, 50], [120, 255, 180]
];

let _gifPaletteLut = null;
function getGifPaletteLut() {
  if (_gifPaletteLut) return _gifPaletteLut;
  const lut = new Uint8Array(32768);
  for (let r5 = 0; r5 < 32; r5++) {
    const r = (r5 << 3) | (r5 >> 2);
    for (let g5 = 0; g5 < 32; g5++) {
      const g = (g5 << 3) | (g5 >> 2);
      for (let b5 = 0; b5 < 32; b5++) {
        const b = (b5 << 3) | (b5 >> 2);
        let bestIdx = 0;
        let bestDist = Infinity;
        for (let p = 0; p < 64; p++) {
          const pal = CYBER_GIF_PALETTE[p];
          const dr = r - pal[0];
          const dg = g - pal[1];
          const db = b - pal[2];
          const dist = dr * dr + dg * dg + db * db;
          if (dist < bestDist) {
            bestDist = dist;
            bestIdx = p;
          }
        }
        lut[(r5 << 10) | (g5 << 5) | b5] = bestIdx;
      }
    }
  }
  _gifPaletteLut = lut;
  return lut;
}

function quantizeRgbaFrame(rgbaData) {
  const lut = getGifPaletteLut();
  const len = rgbaData.length >> 2;
  const out = new Uint8Array(len);
  for (let i = 0, p = 0; i < len; i++, p += 4) {
    const key = ((rgbaData[p] >> 3) << 10) | ((rgbaData[p + 1] >> 3) << 5) | (rgbaData[p + 2] >> 3);
    out[i] = lut[key];
  }
  return out;
}

function encodeGifLzw(indices, minCodeSize = 6) {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  let codeSize = minCodeSize + 1;
  let nextCode = eoiCode + 1;

  const bytes = [];
  let bitBuffer = 0;
  let bitCount = 0;

  const writeCode = (code, bits) => {
    bitBuffer |= code << bitCount;
    bitCount += bits;
    while (bitCount >= 8) {
      bytes.push(bitBuffer & 0xff);
      bitBuffer >>= 8;
      bitCount -= 8;
    }
  };

  let dict = new Map();
  writeCode(clearCode, codeSize);

  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = (prefix << 8) | k;
    const found = dict.get(key);
    if (found !== undefined) {
      prefix = found;
    } else {
      writeCode(prefix, codeSize);
      if (nextCode < 4096) {
        if (nextCode === (1 << codeSize) && codeSize < 12) {
          codeSize++;
        }
        dict.set(key, nextCode++);
      } else {
        writeCode(clearCode, codeSize);
        dict = new Map();
        nextCode = eoiCode + 1;
        codeSize = minCodeSize + 1;
      }
      prefix = k;
    }
  }

  writeCode(prefix, codeSize);
  writeCode(eoiCode, codeSize);
  if (bitCount > 0) {
    bytes.push(bitBuffer & 0xff);
  }
  return bytes;
}

export function encodeAnimatedGif89a(indexedFrames, width, height, delayCs = 8) {
  const out = [];
  const pushBytes = (...arr) => {
    for (let i = 0; i < arr.length; i++) out.push(arr[i]);
  };
  const pushStr = (str) => {
    for (let i = 0; i < str.length; i++) out.push(str.charCodeAt(i) & 0xff);
  };
  const pushU16 = (val) => {
    out.push(val & 0xff, (val >> 8) & 0xff);
  };

  // Header + Logical Screen Descriptor (64-color GCT -> 0xF5)
  pushStr('GIF89a');
  pushU16(width);
  pushU16(height);
  pushBytes(0xf5, 0x00, 0x00);

  // Global Color Table (64 RGB entries)
  for (let i = 0; i < 64; i++) {
    const c = CYBER_GIF_PALETTE[i] || [0, 0, 0];
    pushBytes(c[0], c[1], c[2]);
  }

  // Netscape 2.0 infinite loop extension
  pushBytes(0x21, 0xff, 0x0b);
  pushStr('NETSCAPE2.0');
  pushBytes(0x03, 0x01, 0x00, 0x00, 0x00);

  const delayLo = delayCs & 0xff;
  const delayHi = (delayCs >> 8) & 0xff;

  for (const frameIndices of indexedFrames) {
    // Graphic Control Extension
    pushBytes(0x21, 0xf9, 0x04, 0x04, delayLo, delayHi, 0x00, 0x00);
    // Image Descriptor
    pushBytes(0x2c);
    pushU16(0);
    pushU16(0);
    pushU16(width);
    pushU16(height);
    pushBytes(0x00);
    // LZW Image Data
    pushBytes(0x06); // minCodeSize = 6 for 64 colors
    const lzwBytes = encodeGifLzw(frameIndices, 6);
    for (let offset = 0; offset < lzwBytes.length; offset += 255) {
      const chunkLen = Math.min(255, lzwBytes.length - offset);
      out.push(chunkLen);
      for (let j = 0; j < chunkLen; j++) {
        out.push(lzwBytes[offset + j]);
      }
    }
    out.push(0x00);
  }

  out.push(0x3b);
  return new Uint8Array(out);
}

const OFFLINE_GIF_SPECS = [
  {
    id: 'neon-pulse',
    label: 'Neon Pulse',
    keywords: 'pulse radar neon green signal wave live',
    delayCs: 8,
    frames: 10,
    draw(ctx, w, h, t) {
      ctx.fillStyle = '#04070e';
      ctx.fillRect(0, 0, w, h);
      const cx = w / 2;
      const cy = h / 2 - 4;
      for (let i = 0; i < 3; i++) {
        const phase = (t + i / 3) % 1;
        const r = 6 + phase * 34;
        ctx.strokeStyle = i % 2 === 0 ? '#00ff88' : '#00f5ff';
        ctx.lineWidth = Math.max(1.5, (1 - phase) * 4);
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = '#00ff88';
      ctx.beginPath();
      ctx.arc(cx, cy, 5 + Math.sin(t * Math.PI * 2) * 1.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e2e8f0';
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('NEX SIGNAL', cx, h - 8);
    }
  },
  {
    id: 'verified-check',
    label: 'Verified',
    keywords: 'verified check badge ok approve cyber',
    delayCs: 8,
    frames: 10,
    draw(ctx, w, h, t) {
      ctx.fillStyle = '#04070e';
      ctx.fillRect(0, 0, w, h);
      const cx = w / 2;
      const cy = h / 2 - 4;
      const pulse = 1 + Math.sin(t * Math.PI * 2) * 0.1;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(t * Math.PI * 2);
      ctx.strokeStyle = '#00f5ff';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, 26 * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = '#064e3b';
      ctx.beginPath();
      ctx.arc(cx, cy, 19 * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#00ff88';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - 8, cy);
      ctx.lineTo(cx - 2, cy + 6);
      ctx.lineTo(cx + 9, cy - 7);
      ctx.stroke();

      ctx.fillStyle = '#00ff88';
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('VERIFIED', cx, h - 8);
    }
  },
  {
    id: 'cyber-glitch',
    label: 'Cyber Glitch',
    keywords: 'glitch cyber matrix hack code drop',
    delayCs: 7,
    frames: 10,
    draw(ctx, w, h, t) {
      ctx.fillStyle = '#04070e';
      ctx.fillRect(0, 0, w, h);
      const shift = Math.round(Math.sin(t * Math.PI * 6) * 5);
      for (let y = 6; y < h; y += 9) {
        ctx.fillStyle = y % 18 === 6 ? '#082f49' : '#064e3b';
        ctx.fillRect(4, y, w - 8, 2);
      }
      ctx.fillStyle = '#f91880';
      ctx.fillRect(14 + shift, 22, w - 28, 30);
      ctx.fillStyle = '#00f5ff';
      ctx.fillRect(14 - shift, 24, w - 28, 28);
      ctx.fillStyle = '#080f1c';
      ctx.fillRect(14, 23, w - 28, 29);

      ctx.font = 'bold 15px monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#f91880';
      ctx.fillText('GLITCH', w / 2 + shift * 0.6, 42);
      ctx.fillStyle = '#00ff88';
      ctx.fillText('GLITCH', w / 2 - shift * 0.4, 42);
      ctx.fillStyle = '#ffffff';
      ctx.fillText('GLITCH', w / 2, 42);

      ctx.font = 'bold 9px monospace';
      ctx.fillStyle = '#00f5ff';
      ctx.fillText('DROP // 0xFF', w / 2, h - 10);
    }
  },
  {
    id: 'rocket-drop',
    label: 'Rocket Drop',
    keywords: 'rocket launch moon boost drop fast',
    delayCs: 7,
    frames: 10,
    draw(ctx, w, h, t) {
      ctx.fillStyle = '#04070e';
      ctx.fillRect(0, 0, w, h);
      // Starfield streaks
      ctx.fillStyle = '#7dd3fc';
      for (let i = 0; i < 8; i++) {
        const sx = (i * 17 + 9) % w;
        const sy = ((i * 23 + t * h * 2) % h);
        ctx.fillRect(sx, sy, 2, 7);
      }
      const bob = Math.sin(t * Math.PI * 2) * 3;
      const cx = w / 2;
      const cy = h / 2 - 4 + bob;
      // Exhaust flame
      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.moveTo(cx - 7, cy + 14);
      ctx.lineTo(cx + 7, cy + 14);
      ctx.lineTo(cx, cy + 28 + (t * 10 % 6));
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.moveTo(cx - 4, cy + 14);
      ctx.lineTo(cx + 4, cy + 14);
      ctx.lineTo(cx, cy + 22);
      ctx.closePath();
      ctx.fill();
      // Rocket body
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.moveTo(cx, cy - 22);
      ctx.lineTo(cx + 11, cy + 2);
      ctx.lineTo(cx + 8, cy + 14);
      ctx.lineTo(cx - 8, cy + 14);
      ctx.lineTo(cx - 11, cy + 2);
      ctx.closePath();
      ctx.fill();
      // Fins + window
      ctx.fillStyle = '#00ff88';
      ctx.beginPath();
      ctx.arc(cx, cy - 2, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#00f5ff';
      ctx.fillText('LAUNCH', cx, h - 7);
    }
  },
  {
    id: 'fire-signal',
    label: 'Fire Signal',
    keywords: 'fire hot flame lit burn hype',
    delayCs: 7,
    frames: 10,
    draw(ctx, w, h, t) {
      ctx.fillStyle = '#04070e';
      ctx.fillRect(0, 0, w, h);
      const cx = w / 2;
      const base = h - 22;
      const sway = Math.sin(t * Math.PI * 2) * 5;
      // Outer flame
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.moveTo(cx - 20, base);
      ctx.quadraticCurveTo(cx - 22, base - 26, cx + sway, 14);
      ctx.quadraticCurveTo(cx + 22, base - 26, cx + 20, base);
      ctx.closePath();
      ctx.fill();
      // Mid flame
      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.moveTo(cx - 14, base);
      ctx.quadraticCurveTo(cx - 14, base - 20, cx - sway * 0.6, 24);
      ctx.quadraticCurveTo(cx + 14, base - 20, cx + 14, base);
      ctx.closePath();
      ctx.fill();
      // Inner flame
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.moveTo(cx - 8, base);
      ctx.quadraticCurveTo(cx - 6, base - 12, cx + sway * 0.3, 36);
      ctx.quadraticCurveTo(cx + 6, base - 12, cx + 8, base);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#fbbf24';
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('HOT DROP', cx, h - 7);
    }
  },
  {
    id: 'mind-blown',
    label: 'Overdrive',
    keywords: 'mind blown star burst wow shock overdrive',
    delayCs: 8,
    frames: 10,
    draw(ctx, w, h, t) {
      ctx.fillStyle = '#04070e';
      ctx.fillRect(0, 0, w, h);
      const cx = w / 2;
      const cy = h / 2 - 4;
      const rays = 12;
      for (let i = 0; i < rays; i++) {
        const ang = (i / rays) * Math.PI * 2 + t * Math.PI * 0.5;
        const r1 = 10;
        const r2 = 24 + Math.sin(t * Math.PI * 2 + i) * 10;
        ctx.strokeStyle = i % 3 === 0 ? '#00ff88' : (i % 3 === 1 ? '#f91880' : '#00f5ff');
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
        ctx.lineTo(cx + Math.cos(ang) * r2, cy + Math.sin(ang) * r2);
        ctx.stroke();
      }
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(cx, cy, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f91880';
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('OVERDRIVE', cx, h - 7);
    }
  },
  {
    id: 'gg-wave',
    label: 'GG Wave',
    keywords: 'gg win gaming wave neon hype',
    delayCs: 8,
    frames: 10,
    draw(ctx, w, h, t) {
      ctx.fillStyle = '#04070e';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 12; i++) {
        const barH = 12 + Math.abs(Math.sin(t * Math.PI * 2 + i * 0.55)) * 42;
        ctx.fillStyle = i % 2 === 0 ? '#00ff88' : '#38bdf8';
        ctx.fillRect(8 + i * 9, h - 18 - barH, 6, barH);
      }
      ctx.fillStyle = 'rgba(4, 7, 14, 0.85)';
      ctx.fillRect(30, 22, w - 60, 28);
      ctx.strokeStyle = '#00ff88';
      ctx.lineWidth = 2;
      ctx.strokeRect(30, 22, w - 60, 28);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 16px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('GG!', w / 2, 42);
      ctx.font = 'bold 9px monospace';
      ctx.fillStyle = '#00ff88';
      ctx.fillText('CYBER WIN', w / 2, h - 6);
    }
  },
  {
    id: 'shield-lock',
    label: 'E2EE Lock',
    keywords: 'shield lock security encrypted e2ee vault safe',
    delayCs: 8,
    frames: 10,
    draw(ctx, w, h, t) {
      ctx.fillStyle = '#04070e';
      ctx.fillRect(0, 0, w, h);
      const cx = w / 2;
      const cy = h / 2 - 4;
      const glow = Math.sin(t * Math.PI * 2) * 3;
      ctx.strokeStyle = '#00f5ff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, 27 + glow, t * Math.PI * 2, t * Math.PI * 2 + Math.PI * 1.4);
      ctx.stroke();

      ctx.fillStyle = '#064e3b';
      ctx.strokeStyle = '#00ff88';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 18);
      ctx.lineTo(cx + 16, cy - 11);
      ctx.lineTo(cx + 14, cy + 6);
      ctx.lineTo(cx, cy + 19);
      ctx.lineTo(cx - 14, cy + 6);
      ctx.lineTo(cx - 16, cy - 11);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(cx - 5, cy - 1, 10, 9);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy - 2, 3.5, Math.PI, 0);
      ctx.stroke();

      ctx.fillStyle = '#00f5ff';
      ctx.font = 'bold 9px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('ENCRYPTED', cx, h - 7);
    }
  }
];

let _cachedOfflineGifCatalog = null;

export function getOfflineCyberGifCatalog() {
  if (_cachedOfflineGifCatalog) return _cachedOfflineGifCatalog;

  const width = 120;
  const height = 90;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  _cachedOfflineGifCatalog = OFFLINE_GIF_SPECS.map((spec) => {
    const indexedFrames = [];
    for (let f = 0; f < spec.frames; f++) {
      const t = f / spec.frames;
      ctx.clearRect(0, 0, width, height);
      spec.draw(ctx, width, height, t);
      const rgba = ctx.getImageData(0, 0, width, height).data;
      indexedFrames.push(quantizeRgbaFrame(rgba));
    }
    const gifBytes = encodeAnimatedGif89a(indexedFrames, width, height, spec.delayCs);
    const blob = new Blob([gifBytes], { type: 'image/gif' });
    let bin = '';
    for (let i = 0; i < gifBytes.length; i++) {
      bin += String.fromCharCode(gifBytes[i]);
    }
    const dataUrl = `data:image/gif;base64,${btoa(bin)}`;
    return {
      id: spec.id,
      label: spec.label,
      keywords: spec.keywords,
      blob,
      dataUrl,
      fileName: `nex_${spec.id}.gif`
    };
  });

  canvas.width = 0;
  canvas.height = 0;
  return _cachedOfflineGifCatalog;
}

export function createOfflineGifFile(entry) {
  if (!entry || !entry.blob) return null;
  return new File([entry.blob], entry.fileName || `${entry.id || 'cyber'}.gif`, {
    type: 'image/gif',
    lastModified: Date.now()
  });
}

if (typeof window !== 'undefined') {
  window.getOfflineCyberGifCatalog = getOfflineCyberGifCatalog;
  window.createOfflineGifFile = createOfflineGifFile;
}

/**
 * NEXCHAT — VIBE CLASH: Voice-Duet Sticker Battles Engine
 * Module: src/js/vibe-clash-engine.js
 * Exposes: window.NexVibeClash
 *
 * Capabilities:
 * - Creator modal (`openCreator(stickerMeta)`) to pick/preview a sticker and record
 *   a 5-10s Left-side voice line via MediaRecorder + live RMS waveform.
 * - Uploads audio via `window.uploadAnyMedia(blob, { folder: 'vibe-clash', uid: window.myUID })`
 *   with DataURL / ObjectURL fallback when offline or upload unavailable.
 * - Persists battle doc in Firestore `vibe_clashes/{clashId}` (+ localStorage cache) and
 *   dispatches into active chat via `window.dispatchRichAttachment?.({ isVibeClash: true, clashData })`.
 * - Renders neon Left vs Right battle card (`renderBubble(clashData)`) with Canvas split
 *   sticker lip-sync driven by Web Audio `AnalyserNode` RMS (zero per-frame heap allocations),
 *   crackling neon divider, dual `StereoPannerNode(±1)` playback, Accept Challenge (Right side),
 *   live Vote Left / Vote Right buttons, winner crown, and `window.NexTokenRain?.trigger?.()`.
 */

(function () {
  'use strict';

  const STORAGE_KEY = 'nex_vibe_clashes_v1';
  const MIN_RECORD_SEC = 5.0;
  const MAX_RECORD_SEC = 10.0;
  const WIN_VOTE_THRESHOLD = 10;
  const DEFAULT_TTL_MS = 60 * 60 * 1000;
  const WAVE_BAR_COUNT = 36;
  const TIME_BUF_SIZE = 128;
  const BOLT_SEGMENTS = 12;

  const FALLBACK_PRESET_STICKERS = [
    {
      id: 'vc_cyber_cat',
      name: 'Cyber Cat',
      svg: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg"><path d="M 50 140 C 40 100 45 60 70 40 L 95 80 L 105 80 L 130 40 C 155 60 160 100 150 140 C 135 165 65 165 50 140 Z" fill="#0b0f19" stroke="#ffffff" stroke-width="8"/><circle cx="80" cy="115" r="14" fill="#00ff66"/><circle cx="120" cy="115" r="14" fill="#00f2fe"/><polygon points="100,128 92,136 108,136" fill="#fe2c55"/><path d="M 90 142 Q 100 150 110 142" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round"/><text x="100" y="180" font-family="Impact, sans-serif" font-size="20" fill="#fff" stroke="#000" stroke-width="3" text-anchor="middle" paint-order="stroke fill">CYBER CAT</text></svg>`
    },
    {
      id: 'vc_chill_frog',
      name: 'Chill Frog',
      svg: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg"><ellipse cx="100" cy="110" rx="70" ry="55" fill="#588d3d" stroke="#ffffff" stroke-width="8"/><ellipse cx="75" cy="70" rx="22" ry="22" fill="#588d3d" stroke="#ffffff" stroke-width="7"/><ellipse cx="125" cy="70" rx="22" ry="22" fill="#588d3d" stroke="#ffffff" stroke-width="7"/><circle cx="75" cy="70" r="10" fill="#fff"/><circle cx="78" cy="70" r="5" fill="#000"/><circle cx="125" cy="70" r="10" fill="#fff"/><circle cx="128" cy="70" r="5" fill="#000"/><path d="M 60 125 Q 100 150 140 125" stroke="#2d4a1f" stroke-width="6" fill="none" stroke-linecap="round"/><text x="100" y="180" font-family="Impact, sans-serif" font-size="22" fill="#fff" stroke="#000" stroke-width="4" text-anchor="middle" paint-order="stroke fill">CHILL</text></svg>`
    },
    {
      id: 'vc_mind_blown',
      name: 'Mind Blown',
      svg: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg"><circle cx="100" cy="115" r="55" fill="#facc15" stroke="#ffffff" stroke-width="8"/><path d="M 50 80 Q 70 30 100 45 Q 130 30 150 80 Q 170 100 140 115 L 60 115 Q 30 100 50 80 Z" fill="#ec4899" stroke="#ffffff" stroke-width="7"/><ellipse cx="80" cy="120" rx="7" ry="12" fill="#000"/><ellipse cx="120" cy="120" rx="7" ry="12" fill="#000"/><ellipse cx="100" cy="145" rx="14" ry="16" fill="#78350f"/><text x="100" y="185" font-family="Impact, sans-serif" font-size="20" fill="#fff" stroke="#000" stroke-width="4" text-anchor="middle" paint-order="stroke fill">MIND BLOWN</text></svg>`
    },
    {
      id: 'vc_lit_fire',
      name: 'LIT',
      svg: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg"><path d="M 100 25 C 125 70 170 100 160 145 C 150 180 115 185 100 185 C 85 185 50 180 40 145 C 30 100 75 70 100 25 Z" fill="#ef4444" stroke="#ffffff" stroke-width="8"/><path d="M 100 70 C 115 100 140 120 135 150 C 130 170 110 175 100 175 C 90 175 70 170 65 150 C 60 120 85 100 100 70 Z" fill="#f59e0b"/><text x="100" y="160" font-family="Impact, sans-serif" font-size="32" fill="#fff" stroke="#000" stroke-width="5" text-anchor="middle" paint-order="stroke fill">LIT!</text></svg>`
    }
  ];

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function svgToDataUri(svg) {
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  }

  function getCurrentIdentity() {
    let storedUser = null;
    try {
      const raw = localStorage.getItem('nexchat_user');
      if (raw) storedUser = JSON.parse(raw);
    } catch (_) {}
    const secondaryUid = (window.isSecondaryProjectConfigured && window.secondaryDb && window.secondaryDb !== window.db)
      ? window.secondaryAuth?.currentUser?.uid
      : null;
    if (window.isSecondaryProjectConfigured && !secondaryUid) {
      window.ensureSecondaryAuth?.().catch?.(() => {});
    }
    const uid =
      secondaryUid ||
      window.myUID ||
      window.firebaseAuth?.currentUser?.uid ||
      window.auth?.currentUser?.uid ||
      storedUser?.uid ||
      'u_local_' + (localStorage.getItem('nex_local_anon_uid') || (() => {
        const id = Math.random().toString(36).slice(2, 8);
        try { localStorage.setItem('nex_local_anon_uid', id); } catch (_) {}
        return id;
      })());
    const name =
      window.currentUsername ||
      window.currentUserName ||
      window.myUsername ||
      storedUser?.username ||
      storedUser?.displayName ||
      'Operative';
    const avatar = window.myProfilePic || storedUser?.photoURL || '';
    return { uid: String(uid), name: String(name), avatar: String(avatar || '') };
  }

  function getFirestoreHandles() {
    const nf = window.nexSecondaryFirestore || window.nexFirestore;
    if (nf && nf.db) return nf;
    const targetDb = window.secondaryDb || window.db;
    if (targetDb && window.doc && window.setDoc) {
      return {
        db: targetDb,
        doc: window.doc,
        getDoc: window.getDoc,
        setDoc: window.setDoc,
        updateDoc: window.updateDoc,
        onSnapshot: window.onSnapshot,
        runTransaction: window.runTransaction,
        increment: window.increment,
        serverTimestamp: window.serverTimestamp
      };
    }
    return null;
  }

  /**
   * Zero-allocation per-frame Canvas lip-sync & crackling neon divider controller.
   * All typed buffers, gradients, and numeric state are allocated once on construction.
   */
  class ClashArenaRenderer {
    constructor(canvas, opts = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.logicalW = opts.width || 320;
      this.logicalH = opts.height || 172;
      this.canvas.width = Math.round(this.logicalW * this.dpr);
      this.canvas.height = Math.round(this.logicalH * this.dpr);
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

      // Pre-allocated typed arrays (zero per-frame heap allocation)
      this.timeBufL = new Uint8Array(TIME_BUF_SIZE);
      this.timeBufR = new Uint8Array(TIME_BUF_SIZE);
      this.boltOffsets = new Float32Array(BOLT_SEGMENTS + 1);

      // Scalar animation state
      this.analyserL = null;
      this.analyserR = null;
      this.playing = false;
      this.previewSide = 0; // 0=none, 1=left live/preview, 2=right live/preview
      this.hasRight = Boolean(opts.hasRight);
      this.winnerCode = opts.winnerCode || 0; // 0=none, 1=left, 2=right, 3=tie
      this.smoothL = 0;
      this.smoothR = 0;
      this.phase = 0;
      this.lcg = 0x5f3759df;
      this.rafId = 0;

      // Media source (image or video sticker)
      this.mediaImg = null;
      this.mediaVideo = null;
      this.imgReady = false;
      this.isVideo = false;

      // Pre-cached gradients
      const W = this.logicalW;
      const H = this.logicalH;
      const halfW = W * 0.5;

      this.gradBgL = this.ctx.createRadialGradient(halfW * 0.52, H * 0.5, 6, halfW * 0.52, H * 0.5, halfW * 0.95);
      this.gradBgL.addColorStop(0, '#00f2fe');
      this.gradBgL.addColorStop(1, 'rgba(0, 242, 254, 0)');

      this.gradBgR = this.ctx.createRadialGradient(W - halfW * 0.52, H * 0.5, 6, W - halfW * 0.52, H * 0.5, halfW * 0.95);
      this.gradBgR.addColorStop(0, '#ff2a7a');
      this.gradBgR.addColorStop(1, 'rgba(255, 42, 122, 0)');

      this.gradBolt = this.ctx.createLinearGradient(0, 4, 0, H - 4);
      this.gradBolt.addColorStop(0, '#00f2fe');
      this.gradBolt.addColorStop(0.5, '#facc15');
      this.gradBolt.addColorStop(1, '#ff2a7a');

      this.boundTick = this.tick.bind(this);
      this.loadStickerMedia(opts.stickerUrl, opts.stickerSvg, opts.isVideo);
      this.renderStatic();
    }

    loadStickerMedia(url, svg, isVideo) {
      const resolvedUrl = svg && !url ? svgToDataUri(svg) : (url || '');
      this.isVideo = Boolean(isVideo || /\.(mp4|webm|mov)(\?|$)|^data:video\//i.test(resolvedUrl));
      this.imgReady = false;

      if (!resolvedUrl) {
        this.renderStatic();
        return;
      }

      if (this.isVideo) {
        const vid = document.createElement('video');
        vid.src = resolvedUrl;
        vid.muted = true;
        vid.loop = true;
        vid.autoplay = true;
        vid.playsInline = true;
        vid.onloadeddata = () => {
          this.imgReady = true;
          vid.play().catch(() => {});
          this.renderStatic();
        };
        this.mediaVideo = vid;
        this.mediaImg = null;
      } else {
        const img = new Image();
        img.onload = () => {
          this.imgReady = true;
          this.renderStatic();
        };
        img.onerror = () => {
          if (svg) {
            const fallbackUri = svgToDataUri(svg);
            if (img.src !== fallbackUri) {
              img.src = fallbackUri;
              return;
            }
          }
          this.imgReady = false;
          this.renderStatic();
        };
        img.src = resolvedUrl;
        this.mediaImg = img;
        this.mediaVideo = null;
      }
    }

    setState({ hasRight, winnerCode }) {
      if (typeof hasRight === 'boolean') this.hasRight = hasRight;
      if (typeof winnerCode === 'number') this.winnerCode = winnerCode;
      if (!this.rafId) this.renderStatic();
    }

    startLoop(analyserL, analyserR, previewSide = 0) {
      this.analyserL = analyserL || null;
      this.analyserR = analyserR || null;
      this.previewSide = previewSide;
      this.playing = true;
      if (!this.rafId) {
        this.rafId = requestAnimationFrame(this.boundTick);
      }
    }

    stopLoop() {
      this.playing = false;
      this.analyserL = null;
      this.analyserR = null;
      this.previewSide = 0;
      if (!this.rafId && (this.smoothL > 0.005 || this.smoothR > 0.005)) {
        this.rafId = requestAnimationFrame(this.boundTick);
      }
    }

    destroy() {
      this.playing = false;
      this.analyserL = null;
      this.analyserR = null;
      if (this.rafId) {
        cancelAnimationFrame(this.rafId);
        this.rafId = 0;
      }
      if (this.mediaVideo) {
        try { this.mediaVideo.pause(); } catch (_) {}
        this.mediaVideo = null;
      }
    }

    computeRms(analyser, buf) {
      if (!analyser) return 0;
      analyser.getByteTimeDomainData(buf);
      let sum = 0;
      const len = buf.length;
      for (let i = 0; i < len; i++) {
        const v = (buf[i] - 128) * 0.0078125; // / 128
        sum += v * v;
      }
      const rms = Math.sqrt(sum / len) * 3.6;
      return rms > 1 ? 1 : rms;
    }

    renderStatic() {
      this.drawFrame();
    }

    tick() {
      this.rafId = 0;
      if (!this.canvas.isConnected) {
        this.playing = false;
        return;
      }

      let targetL = 0;
      let targetR = 0;

      if (this.playing) {
        if (this.analyserL) targetL = this.computeRms(this.analyserL, this.timeBufL);
        if (this.analyserR) targetR = this.computeRms(this.analyserR, this.timeBufR);
        // Gentle fallback pulse if playing HTMLAudio without AnalyserNode access (e.g. CORS fallback)
        if (!this.analyserL && (this.previewSide === 0 || this.previewSide === 1)) {
          targetL = 0.22 + 0.18 * Math.abs(Math.sin(this.phase * 2.1));
        }
        if (!this.analyserR && this.hasRight && (this.previewSide === 0 || this.previewSide === 2)) {
          targetR = 0.22 + 0.18 * Math.abs(Math.cos(this.phase * 1.9));
        }
      }

      this.smoothL += (targetL - this.smoothL) * 0.34;
      this.smoothR += (targetR - this.smoothR) * 0.34;
      if (this.smoothL < 0.003 && targetL === 0) this.smoothL = 0;
      if (this.smoothR < 0.003 && targetR === 0) this.smoothR = 0;
      this.phase += 0.16;

      this.drawFrame();

      if (this.playing || this.smoothL > 0.003 || this.smoothR > 0.003 || this.isVideo) {
        this.rafId = requestAnimationFrame(this.boundTick);
      }
    }

    drawFrame() {
      const ctx = this.ctx;
      const W = this.logicalW;
      const H = this.logicalH;
      const halfW = W * 0.5;
      const sL = this.smoothL;
      const sR = this.smoothR;

      ctx.clearRect(0, 0, W, H);

      // Left ambient glow
      ctx.save();
      ctx.globalAlpha = (this.winnerCode === 1 ? 0.34 : 0.16) + sL * 0.58;
      ctx.fillStyle = this.gradBgL;
      ctx.fillRect(0, 0, halfW, H);

      // Right ambient glow
      ctx.globalAlpha = (!this.hasRight ? 0.08 : (this.winnerCode === 2 ? 0.34 : 0.16)) + sR * 0.58;
      ctx.fillStyle = this.gradBgR;
      ctx.fillRect(halfW, 0, halfW, H);
      ctx.restore();

      const artSize = Math.min(H - 18, W * 0.44);
      const sourceMedia = this.isVideo ? this.mediaVideo : this.mediaImg;

      // ─── LEFT HALF (SPLIT STICKER + LIP-SYNC) ───
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, halfW - 1.5, H);
      ctx.clip();

      const scaleL = 1 + sL * 0.24;
      const tiltL = -0.075 * sL;
      const bobYL = -7 * sL;
      // Position sticker centered across the split line so left half talks against right half
      ctx.translate(halfW - artSize * 0.04, H * 0.5 + bobYL);
      ctx.rotate(tiltL);
      ctx.scale(scaleL, scaleL * (1 - sL * 0.05));

      if (this.imgReady && sourceMedia) {
        ctx.drawImage(sourceMedia, -artSize * 0.62, -artSize * 0.5, artSize * 1.24, artSize);
      } else {
        ctx.fillStyle = '#0f172a';
        ctx.strokeStyle = '#00f2fe';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(0, 0, artSize * 0.44, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Left lip-sync mouth & energy flare
      this.drawLipSyncMouth(ctx, -artSize * 0.28, artSize * 0.14, sL, '#00f2fe', '#00ff88');
      ctx.restore();

      // ─── RIGHT HALF (SPLIT STICKER + LIP-SYNC) ───
      ctx.save();
      ctx.beginPath();
      ctx.rect(halfW + 1.5, 0, halfW, H);
      ctx.clip();

      if (!this.hasRight && this.previewSide !== 2) {
        ctx.globalAlpha = 0.42;
      }

      const scaleR = 1 + sR * 0.24;
      const tiltR = 0.075 * sR;
      const bobYR = -7 * sR;
      ctx.translate(halfW + artSize * 0.04, H * 0.5 + bobYR);
      ctx.rotate(tiltR);
      ctx.scale(scaleR, scaleR * (1 - sR * 0.05));

      if (this.imgReady && sourceMedia) {
        ctx.drawImage(sourceMedia, -artSize * 0.62, -artSize * 0.5, artSize * 1.24, artSize);
      } else {
        ctx.fillStyle = '#180c24';
        ctx.strokeStyle = '#ff2a7a';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(0, 0, artSize * 0.44, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      if (this.hasRight || this.previewSide === 2) {
        this.drawLipSyncMouth(ctx, artSize * 0.28, artSize * 0.14, sR, '#ff2a7a', '#facc15');
      }
      ctx.restore();

      // ─── SIDE RMS METER BARS (LEFT & RIGHT EDGES) ───
      this.drawSideMeter(ctx, 10, H, sL, '#00f2fe');
      this.drawSideMeter(ctx, W - 15, H, sR, '#ff2a7a');

      // ─── CRACKLING NEON LIGHTNING DIVIDER ───
      this.drawLightningDivider(ctx, halfW, H, sL, sR);
    }

    drawLipSyncMouth(ctx, mx, my, rms, primaryColor, accentColor) {
      const openH = 1.6 + rms * 13.5;
      const openW = 9 + rms * 6.5;

      // Subtle speaking aura ring
      if (rms > 0.03) {
        ctx.save();
        ctx.globalAlpha = 0.28 + rms * 0.5;
        ctx.strokeStyle = primaryColor;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(mx, my, openW + 5, openH + 4, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Mouth cavity
      ctx.fillStyle = '#070b14';
      ctx.strokeStyle = primaryColor;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.ellipse(mx, my, openW, openH, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Inner neon voice core
      if (rms > 0.08) {
        ctx.fillStyle = accentColor;
        ctx.beginPath();
        ctx.ellipse(mx, my + openH * 0.22, openW * 0.56, Math.max(1.2, openH * 0.42), 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    drawSideMeter(ctx, x, H, rms, color) {
      const maxBarH = H - 36;
      const barH = 8 + rms * maxBarH;
      const y = (H - barH) * 0.5;
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(x, 18, 5, maxBarH);
      ctx.fillStyle = color;
      ctx.fillRect(x, y, 5, barH);
    }

    drawLightningDivider(ctx, halfW, H, sL, sR) {
      const energy = sL + sR;
      const jitterAmp = this.playing ? (3.5 + energy * 10.5) : 2.2;
      const segH = (H - 12) / BOLT_SEGMENTS;

      for (let i = 0; i <= BOLT_SEGMENTS; i++) {
        if (i === 0 || i === BOLT_SEGMENTS) {
          this.boltOffsets[i] = 0;
        } else {
          this.lcg = (Math.imul(this.lcg, 1664525) + 1013904223) | 0;
          const rand = ((this.lcg >>> 0) / 4294967295) * 2 - 1;
          this.boltOffsets[i] = rand * jitterAmp;
        }
      }

      // Outer neon glow stroke
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = this.gradBolt;
      ctx.lineWidth = this.playing ? (3.6 + energy * 2.4) : 2.6;
      ctx.globalAlpha = this.playing ? 0.92 : 0.72;
      ctx.beginPath();
      for (let i = 0; i <= BOLT_SEGMENTS; i++) {
        const px = halfW + this.boltOffsets[i];
        const py = 6 + i * segH;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();

      // Hot white inner plasma core
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = this.playing ? 1.6 : 1.1;
      ctx.globalAlpha = 0.95;
      ctx.stroke();

      // Electric sparks when energy spikes
      if (energy > 0.24) {
        ctx.fillStyle = '#facc15';
        for (let i = 2; i < BOLT_SEGMENTS; i += 3) {
          const sx = halfW + this.boltOffsets[i] * 1.4;
          const sy = 6 + i * segH;
          ctx.beginPath();
          ctx.arc(sx, sy, 1.8 + energy * 1.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }
  }

  class NexVibeClashEngine {
    constructor() {
      this.clashes = this.loadCache();
      this.renderers = new Map(); // clashId -> Set<{ card, renderer, data }>
      this.unsubscribers = new Map(); // clashId -> Firestore unsub fn
      this.activePlayback = null;
      this.audioCtx = null;
      this.decodedBufferCache = new Map();

      // Modal / recording state
      this.modalMode = 'create'; // 'create' | 'accept'
      this.targetClashId = null;
      this.selectedSticker = null;
      this.modalRenderer = null;
      this.mediaStream = null;
      this.mediaRecorder = null;
      this.recAnalyser = null;
      this.recAudioCtx = null;
      this.recChunks = [];
      this.recBlob = null;
      this.recUrl = null;
      this.recDuration = 0;
      this.recStartTime = 0;
      this.recTimerId = null;
      this.recWaveRafId = 0;
      this.recWaveBars = new Float32Array(WAVE_BAR_COUNT);
      this.recTimeBuf = new Uint8Array(TIME_BUF_SIZE);
      this.recPeaks = [];
      this.isRecording = false;
      this.previewAudio = null;

      this.init();
    }

    init() {
      if (typeof document === 'undefined') return;
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => this.setup(), { once: true });
      } else {
        this.setup();
      }
    }

    setup() {
      this.injectStyles();
      this.injectModal();
      window.addEventListener('nexchat:vibe_clash_updated', (e) => {
        const clash = e.detail;
        if (clash && clash.clashId) {
          this.mergeAndRefresh(clash);
        }
      });
    }

    loadCache() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        return raw ? JSON.parse(raw) : {};
      } catch (_) {
        return {};
      }
    }

    saveCache() {
      try {
        // Keep storage lean: strip oversized dataURI audio if near quota
        const lean = {};
        const keys = Object.keys(this.clashes).slice(-24);
        for (const k of keys) {
          const item = this.clashes[k];
          if (!item) continue;
          lean[k] = item;
        }
        localStorage.setItem(STORAGE_KEY, JSON.stringify(lean));
      } catch (_) {
        try {
          const keys = Object.keys(this.clashes).slice(-8);
          const minimal = {};
          for (const k of keys) minimal[k] = this.clashes[k];
          localStorage.setItem(STORAGE_KEY, JSON.stringify(minimal));
        } catch (__) {}
      }
    }

    getAudioContext() {
      if (!this.audioCtx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (Ctx) {
          try {
            this.audioCtx = new Ctx({ latencyHint: 'interactive' });
          } catch (_) {
            this.audioCtx = new Ctx();
          }
        }
      }
      if (this.audioCtx && this.audioCtx.state === 'suspended') {
        this.audioCtx.resume().catch(() => {});
      }
      return this.audioCtx;
    }

    normalizeClashData(raw) {
      if (!raw || typeof raw !== 'object') return null;
      const src = raw.clashData ? raw.clashData : raw;
      const clashId = src.clashId || raw.clashId || ('clash_' + Date.now());

      const leftObj = src.left && typeof src.left === 'object'
        ? src.left
        : {
            uid: src.leftUid || src.creatorUid || 'left',
            name: src.leftName || src.creatorName || 'Challenger',
            audioUrl: src.leftAudioUrl || src.audioUrl || '',
            duration: Number(src.leftDuration || 0),
            peaks: Array.isArray(src.leftPeaks) ? src.leftPeaks : []
          };

      const hasRightAudio = Boolean((src.right && src.right.audioUrl) || src.rightAudioUrl);
      const rightObj = src.right && typeof src.right === 'object' && src.right.audioUrl
        ? src.right
        : (hasRightAudio
            ? {
                uid: src.rightUid || 'right',
                name: src.rightName || 'Opponent',
                audioUrl: src.rightAudioUrl,
                duration: Number(src.rightDuration || 0),
                peaks: Array.isArray(src.rightPeaks) ? src.rightPeaks : []
              }
            : null);

      const votesIn = src.votes || {};
      const voters = votesIn.voters && typeof votesIn.voters === 'object' ? { ...votesIn.voters } : {};
      const leftVotes = Number(votesIn.left ?? 0);
      const rightVotes = Number(votesIn.right ?? 0);
      const stickerSvg = src.stickerSvg || '';
      const stickerUrl = src.stickerUrl || (stickerSvg ? svgToDataUri(stickerSvg) : '') || FALLBACK_PRESET_STICKERS[0].svg && svgToDataUri(FALLBACK_PRESET_STICKERS[0].svg);

      return {
        clashId,
        chatId: src.chatId || window.currentChatUser || 'global',
        chatType: src.chatType || window.currentChatType || 'direct',
        stickerId: src.stickerId || 'custom_sticker',
        stickerName: src.stickerName || 'Sticker Duel',
        stickerUrl,
        stickerSvg,
        isVideoSticker: Boolean(src.isVideoSticker),
        topic: src.topic || '',
        left: leftObj,
        right: rightObj,
        votes: {
          left: leftVotes,
          right: rightVotes,
          voters
        },
        status: src.status || (rightObj ? 'active' : 'waiting_opponent'),
        winner: src.winner || null,
        winnerRewarded: Boolean(src.winnerRewarded),
        winVoteThreshold: Number(src.winVoteThreshold || WIN_VOTE_THRESHOLD),
        createdAt: Number(src.createdAt || Date.now()),
        expiresAt: Number(src.expiresAt || (Date.now() + DEFAULT_TTL_MS))
      };
    }

    getClash(clashId) {
      return this.clashes[clashId] || null;
    }

    // ─── STYLES & MODAL DOM ──────────────────────────────────────────────────
    injectStyles() {
      if (document.getElementById('nex-vibe-clash-styles')) return;
      const style = document.createElement('style');
      style.id = 'nex-vibe-clash-styles';
      style.textContent = `
        .vc-modal-backdrop {
          position: fixed; inset: 0; z-index: 100120;
          background: rgba(4, 8, 18, 0.88);
          backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
          display: none; align-items: center; justify-content: center;
          padding: 12px; box-sizing: border-box;
          font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        }
        .vc-modal-card {
          width: min(94vw, 430px); max-height: 92vh; overflow-y: auto; overflow-x: hidden;
          background: linear-gradient(160deg, rgba(11, 16, 30, 0.98), rgba(20, 11, 34, 0.98));
          border: 1px solid rgba(0, 242, 254, 0.35);
          border-radius: 20px; color: #f8fafc;
          box-shadow: 0 20px 60px rgba(0, 0, 0, 0.72), 0 0 28px rgba(0, 242, 254, 0.16);
          box-sizing: border-box;
        }
        .vc-modal-header {
          display: flex; align-items: center; justify-content: space-between;
          padding: 13px 16px; border-bottom: 1px solid rgba(255, 255, 255, 0.08);
          background: rgba(255, 255, 255, 0.02);
        }
        .vc-modal-title {
          display: flex; align-items: center; gap: 8px;
          font-size: 14px; font-weight: 800; letter-spacing: 0.4px;
          background: linear-gradient(90deg, #00f2fe, #facc15, #ff2a7a);
          -webkit-background-clip: text; -webkit-text-fill-color: transparent;
        }
        .vc-close-btn {
          width: 30px; height: 30px; border-radius: 50%;
          border: 1px solid rgba(255,255,255,0.16); background: rgba(255,255,255,0.06);
          color: #cbd5e1; cursor: pointer; display: inline-flex; align-items: center; justify-content: center;
        }
        .vc-modal-body { padding: 14px 16px 16px; display: flex; flex-direction: column; gap: 12px; }
        .vc-stage-box {
          position: relative; border-radius: 14px; overflow: hidden;
          background: radial-gradient(circle at 50% 50%, rgba(15, 23, 42, 0.95), rgba(5, 8, 18, 0.98));
          border: 1px solid rgba(255, 255, 255, 0.1);
          display: flex; flex-direction: column; align-items: center;
        }
        .vc-stage-canvas { width: 100%; height: 158px; display: block; }
        .vc-sticker-strip {
          display: flex; align-items: center; gap: 8px; overflow-x: auto; padding: 4px 2px;
          scrollbar-width: none;
        }
        .vc-sticker-strip::-webkit-scrollbar { display: none; }
        .vc-strip-item {
          flex: 0 0 54px; width: 54px; height: 54px; border-radius: 12px; padding: 5px;
          background: rgba(255,255,255,0.04); border: 1.5px solid rgba(255,255,255,0.1);
          cursor: pointer; display: flex; align-items: center; justify-content: center;
          transition: transform 0.15s ease, border-color 0.15s ease;
        }
        .vc-strip-item.active {
          border-color: #00f2fe; background: rgba(0, 242, 254, 0.14); transform: scale(1.06);
        }
        .vc-strip-item img, .vc-strip-item video { width: 100%; height: 100%; object-fit: contain; pointer-events: none; }
        .vc-topic-input {
          width: 100%; box-sizing: border-box; padding: 9px 12px; border-radius: 10px;
          background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.12);
          color: #f8fafc; font-size: 13px; outline: none;
        }
        .vc-topic-input:focus { border-color: #00f2fe; }
        .vc-rec-panel {
          border-radius: 14px; padding: 12px;
          background: rgba(0, 0, 0, 0.34); border: 1px solid rgba(255,255,255,0.09);
          display: flex; flex-direction: column; gap: 10px;
        }
        .vc-rec-top { display: flex; align-items: center; justify-content: space-between; font-size: 12px; }
        .vc-rec-badge {
          padding: 3px 8px; border-radius: 999px; font-weight: 800; font-size: 10px; letter-spacing: 0.5px;
          background: rgba(0, 242, 254, 0.15); color: #00f2fe; border: 1px solid rgba(0, 242, 254, 0.35);
        }
        .vc-rec-badge.right { background: rgba(255, 42, 122, 0.16); color: #ff6ea4; border-color: rgba(255, 42, 122, 0.4); }
        .vc-rec-timer { font-variant-numeric: tabular-nums; font-weight: 700; color: #e2e8f0; }
        .vc-wave-canvas { width: 100%; height: 54px; display: block; border-radius: 8px; background: rgba(255,255,255,0.02); }
        .vc-progress-track {
          position: relative; width: 100%; height: 6px; border-radius: 999px;
          background: rgba(255,255,255,0.09); overflow: visible;
        }
        .vc-progress-fill {
          height: 100%; width: 0%; border-radius: 999px;
          background: linear-gradient(90deg, #00f2fe, #00ff88);
          transition: width 0.08s linear;
        }
        .vc-min-marker {
          position: absolute; left: 50%; top: -3px; width: 2px; height: 12px;
          background: #facc15; border-radius: 2px;
        }
        .vc-rec-actions { display: flex; align-items: center; justify-content: center; gap: 10px; flex-wrap: wrap; }
        .vc-btn {
          border: none; border-radius: 12px; padding: 9px 14px; font-size: 12.5px; font-weight: 700;
          cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
          transition: transform 0.12s ease, opacity 0.15s ease;
        }
        .vc-btn:active { transform: scale(0.96); }
        .vc-btn:disabled { opacity: 0.48; cursor: not-allowed; }
        .vc-btn-rec { background: linear-gradient(135deg, #ef4444, #f97316); color: #fff; box-shadow: 0 4px 16px rgba(239, 68, 68, 0.35); }
        .vc-btn-rec.recording { background: linear-gradient(135deg, #facc15, #f97316); color: #0b0f19; }
        .vc-btn-rec.ready-stop { background: linear-gradient(135deg, #00ff88, #00f2fe); color: #041019; }
        .vc-btn-ghost { background: rgba(255,255,255,0.08); color: #e2e8f0; border: 1px solid rgba(255,255,255,0.14); }
        .vc-btn-launch {
          width: 100%; padding: 11px 16px; font-size: 13.5px; font-weight: 800;
          background: linear-gradient(135deg, #00f2fe 0%, #00ff88 50%, #facc15 100%);
          color: #050a14; box-shadow: 0 6px 22px rgba(0, 242, 254, 0.3);
        }
        .vc-hint-msg { font-size: 11px; color: #94a3b8; text-align: center; min-height: 15px; }

        /* ─── IN-CHAT BATTLE CARD ─── */
        .vc-bubble-card {
          width: 100%; max-width: 316px; min-width: 248px; box-sizing: border-box;
          border-radius: 16px; padding: 10px;
          background: linear-gradient(165deg, rgba(10, 15, 30, 0.96), rgba(24, 11, 38, 0.96));
          border: 1px solid rgba(0, 242, 254, 0.36);
          box-shadow: 0 8px 26px rgba(0, 0, 0, 0.45), inset 0 0 18px rgba(0, 242, 254, 0.08);
          color: #f8fafc; font-family: system-ui, -apple-system, sans-serif;
          overflow: hidden; position: relative;
        }
        .vc-card-head {
          display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 6px;
        }
        .vc-card-tag {
          display: inline-flex; align-items: center; gap: 5px; font-size: 10.5px; font-weight: 900;
          letter-spacing: 0.6px; text-transform: uppercase;
          background: linear-gradient(90deg, #00f2fe, #facc15, #ff2a7a);
          -webkit-background-clip: text; -webkit-text-fill-color: transparent;
        }
        .vc-status-pill {
          font-size: 9.5px; font-weight: 800; padding: 2px 7px; border-radius: 999px;
          background: rgba(250, 204, 21, 0.14); color: #fde047; border: 1px solid rgba(250, 204, 21, 0.35);
          white-space: nowrap;
        }
        .vc-status-pill.live { background: rgba(0, 255, 136, 0.14); color: #4ade80; border-color: rgba(0, 255, 136, 0.35); }
        .vc-status-pill.won { background: rgba(250, 204, 21, 0.25); color: #fef08a; border-color: #facc15; }
        .vc-card-topic {
          font-size: 11.5px; font-weight: 700; color: #e2e8f0; margin-bottom: 6px;
          white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
        }
        .vc-arena-wrap {
          position: relative; border-radius: 12px; overflow: hidden;
          background: rgba(4, 8, 18, 0.88); border: 1px solid rgba(255,255,255,0.08);
        }
        .vc-arena-canvas { width: 100%; height: 150px; display: block; }
        .vc-fighters-row {
          display: flex; align-items: center; justify-content: space-between; gap: 6px;
          margin-top: 6px; font-size: 11px; font-weight: 700;
        }
        .vc-fighter-pill {
          flex: 1; min-width: 0; display: flex; align-items: center; gap: 4px;
          padding: 4px 7px; border-radius: 8px; overflow: hidden;
        }
        .vc-fighter-pill.left { background: rgba(0, 242, 254, 0.1); border: 1px solid rgba(0, 242, 254, 0.28); color: #67e8f9; }
        .vc-fighter-pill.right { justify-content: flex-end; background: rgba(255, 42, 122, 0.1); border: 1px solid rgba(255, 42, 122, 0.28); color: #f9a8d4; }
        .vc-fighter-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .vc-controls-row {
          display: flex; gap: 6px; margin-top: 8px; flex-wrap: wrap;
        }
        .vc-play-btn {
          flex: 1; min-width: 110px; padding: 8px 10px; border-radius: 10px; border: none; cursor: pointer;
          font-size: 12px; font-weight: 800; color: #041019;
          background: linear-gradient(135deg, #00f2fe, #00ff88);
          display: inline-flex; align-items: center; justify-content: center; gap: 6px;
        }
        .vc-play-btn.playing { background: linear-gradient(135deg, #facc15, #f97316); }
        .vc-accept-btn {
          flex: 1; min-width: 130px; padding: 8px 10px; border-radius: 10px; border: 1px solid rgba(255, 42, 122, 0.55);
          background: linear-gradient(135deg, rgba(255, 42, 122, 0.25), rgba(168, 85, 247, 0.25));
          color: #fce7f3; font-size: 11.5px; font-weight: 800; cursor: pointer;
          display: inline-flex; align-items: center; justify-content: center; gap: 5px;
        }
        .vc-vote-bar {
          margin-top: 8px; height: 7px; border-radius: 999px; overflow: hidden;
          background: rgba(255,255,255,0.08); display: flex;
        }
        .vc-vote-fill-l { height: 100%; background: linear-gradient(90deg, #00f2fe, #00ff88); transition: width 0.25s ease; }
        .vc-vote-fill-r { height: 100%; background: linear-gradient(90deg, #a855f7, #ff2a7a); transition: width 0.25s ease; }
        .vc-vote-row { display: flex; gap: 6px; margin-top: 7px; }
        .vc-vote-btn {
          flex: 1; padding: 7px 8px; border-radius: 9px; font-size: 11px; font-weight: 800;
          cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 5px;
          transition: transform 0.12s ease, background 0.15s ease;
        }
        .vc-vote-btn:active { transform: scale(0.96); }
        .vc-vote-btn.left {
          background: rgba(0, 242, 254, 0.12); border: 1px solid rgba(0, 242, 254, 0.35); color: #67e8f9;
        }
        .vc-vote-btn.left.voted { background: rgba(0, 242, 254, 0.32); border-color: #00f2fe; color: #fff; }
        .vc-vote-btn.right {
          background: rgba(255, 42, 122, 0.12); border: 1px solid rgba(255, 42, 122, 0.35); color: #f9a8d4;
        }
        .vc-vote-btn.right.voted { background: rgba(255, 42, 122, 0.32); border-color: #ff2a7a; color: #fff; }
        .vc-winner-banner {
          margin-top: 8px; padding: 6px 10px; border-radius: 10px;
          background: linear-gradient(90deg, rgba(250, 204, 21, 0.22), rgba(249, 115, 22, 0.2));
          border: 1px solid rgba(250, 204, 21, 0.55);
          color: #fef08a; font-size: 11.5px; font-weight: 800;
          display: flex; align-items: center; justify-content: center; gap: 6px;
        }
        .vc-crown-btn {
          margin-top: 6px; width: 100%; padding: 5px 8px; border-radius: 8px;
          background: rgba(250, 204, 21, 0.1); border: 1px dashed rgba(250, 204, 21, 0.4);
          color: #fde047; font-size: 10.5px; font-weight: 700; cursor: pointer;
          display: inline-flex; align-items: center; justify-content: center; gap: 5px;
        }
      `;
      document.head.appendChild(style);
    }

    injectModal() {
      if (document.getElementById('nexVibeClashModal')) return;
      const modal = document.createElement('div');
      modal.id = 'nexVibeClashModal';
      modal.className = 'vc-modal-backdrop';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-labelledby', 'vcModalTitleText');
      modal.style.display = 'none';
      modal.innerHTML = `
        <div class="vc-modal-card">
          <div class="vc-modal-header">
            <div class="vc-modal-title">
              <i class="fa-solid fa-bolt"></i>
              <span id="vcModalTitleText">VIBE CLASH STUDIO</span>
            </div>
            <button type="button" id="vcModalCloseBtn" class="vc-close-btn" aria-label="Close">
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>

          <div class="vc-modal-body">
            <div class="vc-stage-box">
              <canvas id="vcCreatorPreviewCanvas" class="vc-stage-canvas"></canvas>
            </div>

            <div id="vcStickerPickerSection">
              <div style="font-size:11px;font-weight:700;color:#94a3b8;margin-bottom:4px;display:flex;justify-content:space-between;">
                <span>BATTLE STICKER</span>
                <span id="vcSelectedStickerName" style="color:#00f2fe;">Cyber Cat</span>
              </div>
              <div id="vcStickerStrip" class="vc-sticker-strip"></div>
            </div>

            <div id="vcTopicRow">
              <input type="text" id="vcTopicInput" class="vc-topic-input" maxlength="48" placeholder="Battle prompt (e.g. Hot take, Villain laugh, Roast)" />
            </div>

            <div id="vcOpponentListenWrap" style="display:none;">
              <button type="button" id="vcListenLeftBtn" class="vc-btn vc-btn-ghost" style="width:100%;">
                <i class="fa-solid fa-headphones"></i> <span>Listen to Left Side Challenger</span>
              </button>
            </div>

            <div class="vc-rec-panel">
              <div class="vc-rec-top">
                <span id="vcSideBadge" class="vc-rec-badge">LEFT CHALLENGER (L-PAN)</span>
                <span id="vcRecTimer" class="vc-rec-timer">0.0s / 10.0s</span>
              </div>

              <canvas id="vcWaveCanvas" class="vc-wave-canvas" width="360" height="54"></canvas>

              <div class="vc-progress-track" title="5s minimum — 10s max">
                <div id="vcRecProgressFill" class="vc-progress-fill"></div>
                <div class="vc-min-marker" title="5s min"></div>
              </div>

              <div class="vc-rec-actions">
                <button type="button" id="vcRecActionBtn" class="vc-btn vc-btn-rec">
                  <i class="fa-solid fa-microphone"></i> <span>Record 5–10s Line</span>
                </button>
                <button type="button" id="vcAuditionBtn" class="vc-btn vc-btn-ghost" style="display:none;">
                  <i class="fa-solid fa-play"></i> <span>Preview</span>
                </button>
                <button type="button" id="vcResetRecBtn" class="vc-btn vc-btn-ghost" style="display:none;" title="Re-record">
                  <i class="fa-solid fa-rotate-left"></i> <span>Redo</span>
                </button>
              </div>

              <div id="vcRecHint" class="vc-hint-msg">Record a 5–10 second voice line to animate your side of the sticker.</div>
            </div>

            <button type="button" id="vcLaunchClashBtn" class="vc-btn vc-btn-launch" disabled>
              <i class="fa-solid fa-bolt"></i> <span>DROP VIBE CLASH IN CHAT</span>
            </button>
          </div>
        </div>
      `;

      document.body.appendChild(modal);

      modal.addEventListener('click', (e) => {
        if (e.target === modal) this.closeModal();
      });
      document.getElementById('vcModalCloseBtn')?.addEventListener('click', () => this.closeModal());
      document.getElementById('vcRecActionBtn')?.addEventListener('click', () => this.handleRecordButtonClick());
      document.getElementById('vcAuditionBtn')?.addEventListener('click', () => this.toggleModalPreview());
      document.getElementById('vcResetRecBtn')?.addEventListener('click', () => this.resetRecording());
      document.getElementById('vcListenLeftBtn')?.addEventListener('click', () => this.auditionLeftChallenger());
      document.getElementById('vcLaunchClashBtn')?.addEventListener('click', () => this.submitModal());
    }

    async populateStickerStrip(initialMeta) {
      const strip = document.getElementById('vcStickerStrip');
      const nameLabel = document.getElementById('vcSelectedStickerName');
      if (!strip) return;
      strip.innerHTML = '';

      let items = [];
      if (window.nexStickerStore && typeof window.nexStickerStore.getVibeClashStickers === 'function') {
        try {
          items = await window.nexStickerStore.getVibeClashStickers();
        } catch (_) {}
      }
      if (!items || items.length === 0) {
        items = FALLBACK_PRESET_STICKERS.map(s => ({
          id: s.id,
          name: s.name,
          url: svgToDataUri(s.svg),
          dataUrl: svgToDataUri(s.svg),
          svg: s.svg,
          isVideoSticker: false
        }));
      }

      if (initialMeta && (initialMeta.url || initialMeta.dataUrl || initialMeta.svg)) {
        const initUrl = initialMeta.url || initialMeta.dataUrl || svgToDataUri(initialMeta.svg);
        const existingIdx = items.findIndex(it =>
          (initialMeta.id && it.id === initialMeta.id) || (it.url === initUrl || it.dataUrl === initUrl)
        );
        if (existingIdx >= 0) {
          this.selectedSticker = items[existingIdx];
        } else {
          this.selectedSticker = {
            id: initialMeta.id || 'selected_stk',
            name: initialMeta.name || 'Battle Sticker',
            url: initUrl,
            dataUrl: initUrl,
            svg: initialMeta.svg || null,
            isVideoSticker: Boolean(initialMeta.isVideoSticker)
          };
          items.unshift(this.selectedSticker);
        }
      } else {
        this.selectedSticker = items[0];
      }

      if (nameLabel && this.selectedSticker) {
        nameLabel.textContent = this.selectedSticker.name || 'Sticker';
      }

      items.forEach((stk) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'vc-strip-item' + (this.selectedSticker && stk.id === this.selectedSticker.id ? ' active' : '');
        btn.title = stk.name || 'Sticker';
        const src = stk.url || stk.dataUrl || (stk.svg ? svgToDataUri(stk.svg) : '');
        if (stk.isVideoSticker) {
          btn.innerHTML = `<video src="${escapeHtml(src)}" muted loop autoplay playsinline></video>`;
        } else {
          btn.innerHTML = `<img src="${escapeHtml(src)}" alt="${escapeHtml(stk.name || 'Sticker')}" />`;
        }
        btn.addEventListener('click', () => {
          this.selectedSticker = stk;
          strip.querySelectorAll('.vc-strip-item').forEach(el => el.classList.remove('active'));
          btn.classList.add('active');
          if (nameLabel) nameLabel.textContent = stk.name || 'Sticker';
          if (this.modalRenderer) {
            this.modalRenderer.loadStickerMedia(src, stk.svg, stk.isVideoSticker);
          }
        });
        strip.appendChild(btn);
      });
    }

    // ─── PUBLIC: openCreator(stickerMeta) ────────────────────────────────────
    async openCreator(stickerMeta = null) {
      this.setup();
      this.stopPlayback();
      this.resetRecording();

      this.modalMode = 'create';
      this.targetClashId = null;

      const modal = document.getElementById('nexVibeClashModal');
      if (!modal) return;

      document.getElementById('vcModalTitleText').textContent = 'VIBE CLASH STUDIO';
      document.getElementById('vcStickerPickerSection').style.display = 'block';
      document.getElementById('vcTopicRow').style.display = 'block';
      document.getElementById('vcOpponentListenWrap').style.display = 'none';

      const sideBadge = document.getElementById('vcSideBadge');
      if (sideBadge) {
        sideBadge.className = 'vc-rec-badge';
        sideBadge.textContent = 'LEFT CHALLENGER (L-PAN)';
      }

      const topicInput = document.getElementById('vcTopicInput');
      if (topicInput) topicInput.value = '';

      const launchBtn = document.getElementById('vcLaunchClashBtn');
      if (launchBtn) {
        launchBtn.disabled = true;
        launchBtn.innerHTML = '<i class="fa-solid fa-bolt"></i> <span>DROP VIBE CLASH IN CHAT</span>';
      }

      modal.hidden = false;
      modal.inert = false;
      modal.removeAttribute('hidden');
      modal.removeAttribute('inert');
      modal.removeAttribute('data-nex-modal-closed');
      modal.setAttribute('aria-hidden', 'false');
      modal.classList.add('open');
      modal.style.display = 'flex';
      await this.populateStickerStrip(stickerMeta);

      const previewCanvas = document.getElementById('vcCreatorPreviewCanvas');
      if (previewCanvas) {
        if (this.modalRenderer) this.modalRenderer.destroy();
        const stk = this.selectedSticker || {};
        this.modalRenderer = new ClashArenaRenderer(previewCanvas, {
          width: 380,
          height: 158,
          stickerUrl: stk.url || stk.dataUrl,
          stickerSvg: stk.svg,
          isVideo: stk.isVideoSticker,
          hasRight: false
        });
      }
    }

    // ─── PUBLIC: openAcceptChallenge(clashId) ────────────────────────────────
    openAcceptChallenge(clashId) {
      this.setup();
      this.stopPlayback();
      this.resetRecording();

      const clash = this.clashes[clashId];
      if (!clash) {
        if (window.showNotif) window.showNotif('Clash battle data not found', 'error');
        return;
      }

      this.modalMode = 'accept';
      this.targetClashId = clashId;
      this.selectedSticker = {
        id: clash.stickerId,
        name: clash.stickerName,
        url: clash.stickerUrl,
        svg: clash.stickerSvg,
        isVideoSticker: clash.isVideoSticker
      };

      const modal = document.getElementById('nexVibeClashModal');
      if (!modal) return;

      document.getElementById('vcModalTitleText').textContent = 'ACCEPT VIBE CLASH (RIGHT SIDE)';
      document.getElementById('vcStickerPickerSection').style.display = 'none';
      document.getElementById('vcTopicRow').style.display = 'none';
      document.getElementById('vcOpponentListenWrap').style.display = 'block';

      const sideBadge = document.getElementById('vcSideBadge');
      if (sideBadge) {
        sideBadge.className = 'vc-rec-badge right';
        sideBadge.textContent = 'RIGHT CHALLENGER (R-PAN)';
      }

      const launchBtn = document.getElementById('vcLaunchClashBtn');
      if (launchBtn) {
        launchBtn.disabled = true;
        launchBtn.innerHTML = '<i class="fa-solid fa-bolt"></i> <span>LOCK IN RIGHT SIDE</span>';
      }

      modal.hidden = false;
      modal.inert = false;
      modal.removeAttribute('hidden');
      modal.removeAttribute('inert');
      modal.removeAttribute('data-nex-modal-closed');
      modal.setAttribute('aria-hidden', 'false');
      modal.classList.add('open');
      modal.style.display = 'flex';

      const previewCanvas = document.getElementById('vcCreatorPreviewCanvas');
      if (previewCanvas) {
        if (this.modalRenderer) this.modalRenderer.destroy();
        this.modalRenderer = new ClashArenaRenderer(previewCanvas, {
          width: 380,
          height: 158,
          stickerUrl: clash.stickerUrl,
          stickerSvg: clash.stickerSvg,
          isVideo: clash.isVideoSticker,
          hasRight: true
        });
      }
    }

    closeModal() {
      this.resetRecording();
      if (this.modalRenderer) {
        this.modalRenderer.destroy();
        this.modalRenderer = null;
      }
      const modal = document.getElementById('nexVibeClashModal');
      if (modal) {
        modal.classList.remove('open');
        modal.style.display = 'none';
      }
    }

    // ─── MEDIARECORDER + LIVE RMS WAVEFORM ───────────────────────────────────
    async handleRecordButtonClick() {
      if (!this.isRecording) {
        await this.startRecording();
      } else {
        const elapsed = (performance.now() - this.recStartTime) / 1000;
        if (elapsed < MIN_RECORD_SEC) {
          const left = Math.max(0.1, MIN_RECORD_SEC - elapsed).toFixed(1);
          const hint = document.getElementById('vcRecHint');
          if (hint) hint.textContent = `Minimum 5s required — keep talking (${left}s left)!`;
          if (window.showNotif) window.showNotif(`Record at least 5 seconds (${left}s more)`, 'info', 1400);
          return;
        }
        this.stopRecording();
      }
    }

    async startRecording() {
      this.stopPreviewAudio();
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        if (window.showNotif) window.showNotif('Microphone recording unavailable in this browser', 'error');
        return;
      }

      try {
        this.mediaStream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
        });

        const ctx = this.getAudioContext();
        if (ctx) {
          this.recAnalyser = ctx.createAnalyser();
          this.recAnalyser.fftSize = TIME_BUF_SIZE * 2;
          this.recAnalyser.smoothingTimeConstant = 0.65;
          const micSource = ctx.createMediaStreamSource(this.mediaStream);
          micSource.connect(this.recAnalyser);
        }

        const mime =
          MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' :
          MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' :
          MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : '';

        this.mediaRecorder = mime ? new MediaRecorder(this.mediaStream, { mimeType: mime }) : new MediaRecorder(this.mediaStream);
        this.recChunks = [];
        this.recPeaks = [];
        this.recWaveBars.fill(0);

        this.mediaRecorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) this.recChunks.push(ev.data);
        };

        this.mediaRecorder.onstop = () => {
          const finalMime = this.mediaRecorder?.mimeType || 'audio/webm';
          this.recBlob = new Blob(this.recChunks, { type: finalMime });
          if (this.recUrl) {
            try { URL.revokeObjectURL(this.recUrl); } catch (_) {}
          }
          this.recUrl = URL.createObjectURL(this.recBlob);
          this.onRecordingFinished();
        };

        this.mediaRecorder.start(100);
        this.isRecording = true;
        this.recStartTime = performance.now();
        this.recDuration = 0;

        document.getElementById('vcAuditionBtn').style.display = 'none';
        document.getElementById('vcResetRecBtn').style.display = 'inline-flex';
        document.getElementById('vcLaunchClashBtn').disabled = true;

        const recBtn = document.getElementById('vcRecActionBtn');
        if (recBtn) {
          recBtn.className = 'vc-btn vc-btn-rec recording';
          recBtn.innerHTML = '<i class="fa-solid fa-circle-dot"></i> <span>Recording... (min 5s)</span>';
        }

        if (this.modalRenderer) {
          const side = this.modalMode === 'accept' ? 2 : 1;
          this.modalRenderer.startLoop(
            side === 1 ? this.recAnalyser : null,
            side === 2 ? this.recAnalyser : null,
            side
          );
        }

        clearInterval(this.recTimerId);
        this.recTimerId = setInterval(() => {
          const elapsed = (performance.now() - this.recStartTime) / 1000;
          this.recDuration = Math.min(MAX_RECORD_SEC, elapsed);

          const timerEl = document.getElementById('vcRecTimer');
          if (timerEl) timerEl.textContent = `${this.recDuration.toFixed(1)}s / ${MAX_RECORD_SEC.toFixed(1)}s`;

          const fillEl = document.getElementById('vcRecProgressFill');
          if (fillEl) fillEl.style.width = `${Math.min(100, (this.recDuration / MAX_RECORD_SEC) * 100)}%`;

          if (elapsed >= MIN_RECORD_SEC && recBtn && !recBtn.classList.contains('ready-stop')) {
            recBtn.className = 'vc-btn vc-btn-rec ready-stop';
            recBtn.innerHTML = '<i class="fa-solid fa-stop"></i> <span>Finish Line</span>';
            const hint = document.getElementById('vcRecHint');
            if (hint) hint.textContent = '5s minimum reached! Tap Finish anytime or go up to 10s.';
          }

          if (elapsed >= MAX_RECORD_SEC) {
            this.stopRecording();
          }
        }, 80);

        this.startModalWaveformLoop();
      } catch (err) {
        this.releaseMic();
        if (window.showNotif) window.showNotif('Mic access failed: ' + (err?.message || 'Permission denied'), 'error');
      }
    }

    stopRecording() {
      this.isRecording = false;
      clearInterval(this.recTimerId);
      if (this.recWaveRafId) {
        cancelAnimationFrame(this.recWaveRafId);
        this.recWaveRafId = 0;
      }
      if (this.modalRenderer) this.modalRenderer.stopLoop();
      if (this.mediaRecorder && this.mediaRecorder.state === 'recording') {
        try { this.mediaRecorder.stop(); } catch (_) {}
      }
      this.releaseMic();
    }

    releaseMic() {
      if (this.mediaStream) {
        this.mediaStream.getTracks().forEach(t => { try { t.stop(); } catch (_) {} });
        this.mediaStream = null;
      }
      this.recAnalyser = null;
    }

    startModalWaveformLoop() {
      const canvas = document.getElementById('vcWaveCanvas');
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      const W = canvas.width;
      const H = canvas.height;
      let lastSample = 0;

      const drawWave = (now) => {
        if (!this.isRecording || !canvas.isConnected) {
          this.recWaveRafId = 0;
          return;
        }
        this.recWaveRafId = requestAnimationFrame(drawWave);
        if (now - lastSample < 55) return;
        lastSample = now;

        let rms = 0.04;
        if (this.recAnalyser) {
          this.recAnalyser.getByteTimeDomainData(this.recTimeBuf);
          let sum = 0;
          for (let i = 0; i < this.recTimeBuf.length; i++) {
            const v = (this.recTimeBuf[i] - 128) * 0.0078125;
            sum += v * v;
          }
          rms = Math.min(1, Math.sqrt(sum / this.recTimeBuf.length) * 3.8);
        }

        // Shift waveform bars in-place (zero allocation)
        for (let i = 0; i < WAVE_BAR_COUNT - 1; i++) {
          this.recWaveBars[i] = this.recWaveBars[i + 1];
        }
        this.recWaveBars[WAVE_BAR_COUNT - 1] = rms;
        this.recPeaks.push(Number(rms.toFixed(2)));

        ctx.clearRect(0, 0, W, H);
        ctx.fillStyle = this.modalMode === 'accept' ? '#ff2a7a' : '#00f2fe';
        const step = W / WAVE_BAR_COUNT;
        const barW = Math.max(3, step - 3);
        for (let i = 0; i < WAVE_BAR_COUNT; i++) {
          const h = Math.max(4, this.recWaveBars[i] * (H - 8));
          ctx.fillRect(i * step + 1.5, (H - h) * 0.5, barW, h);
        }
      };

      if (this.recWaveRafId) cancelAnimationFrame(this.recWaveRafId);
      this.recWaveRafId = requestAnimationFrame(drawWave);
    }

    onRecordingFinished() {
      const recBtn = document.getElementById('vcRecActionBtn');
      if (recBtn) {
        recBtn.style.display = 'none';
      }
      const audBtn = document.getElementById('vcAuditionBtn');
      const rstBtn = document.getElementById('vcResetRecBtn');
      const launchBtn = document.getElementById('vcLaunchClashBtn');
      const hint = document.getElementById('vcRecHint');
      if (audBtn) audBtn.style.display = 'inline-flex';
      if (rstBtn) rstBtn.style.display = 'inline-flex';
      if (launchBtn) launchBtn.disabled = false;
      if (hint) hint.textContent = `Captured ${this.recDuration.toFixed(1)}s! Preview or launch your clash.`;
    }

    resetRecording() {
      this.isRecording = false;
      clearInterval(this.recTimerId);
      if (this.recWaveRafId) {
        cancelAnimationFrame(this.recWaveRafId);
        this.recWaveRafId = 0;
      }
      if (this.mediaRecorder && this.mediaRecorder.state === 'recording') {
        try { this.mediaRecorder.onstop = null; this.mediaRecorder.stop(); } catch (_) {}
      }
      this.releaseMic();
      this.stopPreviewAudio();
      if (this.recUrl) {
        try { URL.revokeObjectURL(this.recUrl); } catch (_) {}
        this.recUrl = null;
      }
      this.recBlob = null;
      this.recChunks = [];
      this.recPeaks = [];
      this.recDuration = 0;

      const recBtn = document.getElementById('vcRecActionBtn');
      if (recBtn) {
        recBtn.style.display = 'inline-flex';
        recBtn.className = 'vc-btn vc-btn-rec';
        recBtn.innerHTML = '<i class="fa-solid fa-microphone"></i> <span>Record 5–10s Line</span>';
      }
      const audBtn = document.getElementById('vcAuditionBtn');
      const rstBtn = document.getElementById('vcResetRecBtn');
      const launchBtn = document.getElementById('vcLaunchClashBtn');
      const timerEl = document.getElementById('vcRecTimer');
      const fillEl = document.getElementById('vcRecProgressFill');
      const hint = document.getElementById('vcRecHint');

      if (audBtn) audBtn.style.display = 'none';
      if (rstBtn) rstBtn.style.display = 'none';
      if (launchBtn) launchBtn.disabled = true;
      if (timerEl) timerEl.textContent = `0.0s / ${MAX_RECORD_SEC.toFixed(1)}s`;
      if (fillEl) fillEl.style.width = '0%';
      if (hint) hint.textContent = 'Record a 5–10 second voice line to animate your side of the sticker.';

      const wCanvas = document.getElementById('vcWaveCanvas');
      if (wCanvas) {
        const wCtx = wCanvas.getContext('2d');
        wCtx.clearRect(0, 0, wCanvas.width, wCanvas.height);
      }
    }

    stopPreviewAudio() {
      if (this.previewAudio) {
        try { this.previewAudio.pause(); } catch (_) {}
        this.previewAudio = null;
      }
      if (this.modalRenderer) this.modalRenderer.stopLoop();
      const audBtn = document.getElementById('vcAuditionBtn');
      if (audBtn) audBtn.innerHTML = '<i class="fa-solid fa-play"></i> <span>Preview</span>';
    }

    toggleModalPreview() {
      if (!this.recUrl) return;
      if (this.previewAudio && !this.previewAudio.paused) {
        this.stopPreviewAudio();
        return;
      }
      this.auditionUrlOnModal(this.recUrl, this.modalMode === 'accept' ? 2 : 1, document.getElementById('vcAuditionBtn'));
    }

    auditionLeftChallenger() {
      const clash = this.clashes[this.targetClashId];
      if (!clash?.left?.audioUrl) return;
      this.auditionUrlOnModal(clash.left.audioUrl, 1, document.getElementById('vcListenLeftBtn'));
    }

    auditionUrlOnModal(url, side, btnEl) {
      this.stopPreviewAudio();
      const audio = new Audio(url);
      this.previewAudio = audio;
      const ctx = this.getAudioContext();
      let analyser = null;
      if (ctx) {
        try {
          const src = ctx.createMediaElementSource(audio);
          analyser = ctx.createAnalyser();
          analyser.fftSize = TIME_BUF_SIZE * 2;
          const panner = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
          if (panner) {
            panner.pan.value = side === 2 ? 1 : -1;
            src.connect(analyser);
            analyser.connect(panner);
            panner.connect(ctx.destination);
          } else {
            src.connect(analyser);
            analyser.connect(ctx.destination);
          }
        } catch (_) {
          analyser = null;
        }
      }

      if (btnEl) btnEl.innerHTML = '<i class="fa-solid fa-stop"></i> <span>Stop</span>';
      if (this.modalRenderer) {
        this.modalRenderer.startLoop(side === 1 ? analyser : null, side === 2 ? analyser : null, side);
      }

      audio.onended = () => {
        if (this.modalRenderer) this.modalRenderer.stopLoop();
        if (btnEl) {
          btnEl.innerHTML = btnEl.id === 'vcListenLeftBtn'
            ? '<i class="fa-solid fa-headphones"></i> <span>Listen to Left Side Challenger</span>'
            : '<i class="fa-solid fa-play"></i> <span>Preview</span>';
        }
      };
      audio.play().catch(() => {
        if (this.modalRenderer) this.modalRenderer.stopLoop();
      });
    }

    // ─── MEDIA UPLOAD WITH LOCAL FALLBACK ────────────────────────────────────
    async uploadAudioBlob(blob) {
      if (!blob) return '';
      const uid = getCurrentIdentity().uid;
      try {
        if (typeof window.uploadAnyMedia === 'function') {
          const file = new File([blob], `vibe_clash_${Date.now()}.webm`, { type: blob.type || 'audio/webm' });
          const res = await window.uploadAnyMedia(file, { folder: 'vibe-clash', uid });
          const uploadedUrl = res?.url || res?.downloadUrl || res?.downloadURL;
          if (uploadedUrl) return uploadedUrl;
        }
      } catch (err) {
        console.warn('[NexVibeClash] uploadAnyMedia fallback notice:', err?.message);
      }

      // Fallback 1: DataURI (if small enough for Firestore/message payload)
      if (blob.size <= 450 * 1024) {
        try {
          const dataUri = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = (e) => resolve(e.target.result);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
          });
          if (dataUri) return dataUri;
        } catch (_) {}
      }

      // Fallback 2: Local ObjectURL
      return URL.createObjectURL(blob);
    }

    async submitModal() {
      if (!this.recBlob) return;
      const launchBtn = document.getElementById('vcLaunchClashBtn');
      if (launchBtn) {
        launchBtn.disabled = true;
        launchBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> <span>UPLOADING VOICE...</span>';
      }

      try {
        await window.ensureSecondaryAuth?.();
        const audioUrl = await this.uploadAudioBlob(this.recBlob);
        const me = getCurrentIdentity();
        const peaks = this.compactPeaks(this.recPeaks, 24);
        const duration = Number((this.recDuration || 5).toFixed(1));

        if (this.modalMode === 'create') {
          const stk = this.selectedSticker || FALLBACK_PRESET_STICKERS[0];
          const stickerUrl = stk.url || stk.dataUrl || (stk.svg ? svgToDataUri(stk.svg) : '');
          const topic = (document.getElementById('vcTopicInput')?.value || '').trim();
          const clashId = `clash_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

          const clashData = this.normalizeClashData({
            clashId,
            chatId: window.currentChatUser || window.currentChatUserId || window.currentGroupId || 'global',
            chatType: window.currentChatType || 'direct',
            stickerId: stk.id || 'custom_stk',
            stickerName: stk.name || 'Battle Sticker',
            stickerUrl,
            stickerSvg: stk.svg || '',
            isVideoSticker: Boolean(stk.isVideoSticker),
            topic,
            left: {
              uid: me.uid,
              name: me.name,
              avatar: me.avatar,
              audioUrl,
              duration,
              peaks
            },
            right: null,
            votes: { left: 0, right: 0, voters: {} },
            status: 'waiting_opponent',
            winner: null,
            winnerRewarded: false,
            winVoteThreshold: WIN_VOTE_THRESHOLD,
            createdAt: Date.now(),
            expiresAt: Date.now() + DEFAULT_TTL_MS
          });

          this.clashes[clashId] = clashData;
          this.saveCache();

          await this.saveClashToFirestore(clashData);

          const attachmentPayload = {
            isVibeClash: true,
            fileType: 'vibe_clash',
            clashId: clashData.clashId,
            clashData
          };

          if (typeof window.dispatchRichAttachment === 'function') {
            await window.dispatchRichAttachment(attachmentPayload);
          } else if (typeof window.appendLocalSentMessage === 'function') {
            window.appendLocalSentMessage('', attachmentPayload, false, 'sent');
          }

          if (window.showNotif) window.showNotif('Vibe Clash launched in chat!', 'success', 2000);
          this.closeModal();
        } else if (this.modalMode === 'accept' && this.targetClashId) {
          const existing = this.clashes[this.targetClashId];
          if (!existing) throw new Error('Battle not found');

          const rightObj = {
            uid: me.uid,
            name: me.name,
            avatar: me.avatar,
            audioUrl,
            duration,
            peaks
          };

          const updated = this.normalizeClashData({
            ...existing,
            right: rightObj,
            status: 'active'
          });

          await this.updateClashInFirestore(this.targetClashId, {
            right: rightObj,
            status: 'active'
          });

          this.mergeAndRefresh(updated);
          if (window.showNotif) window.showNotif('Challenge accepted! Hit Play Battle!', 'success', 2200);
          this.closeModal();
        }
      } catch (err) {
        console.warn('[NexVibeClash] submit notice:', err);
        if (window.showNotif) window.showNotif('Failed to submit clash: ' + (err?.message || 'Error'), 'error');
        if (launchBtn) {
          launchBtn.disabled = false;
          launchBtn.innerHTML = '<i class="fa-solid fa-bolt"></i> <span>RETRY</span>';
        }
      }
    }

    compactPeaks(arr, count) {
      if (!arr || arr.length === 0) return new Array(count).fill(0.3);
      const out = [];
      for (let i = 0; i < count; i++) {
        const idx = Math.floor((i / count) * arr.length);
        out.push(arr[idx] || 0.15);
      }
      return out;
    }

    // ─── FIRESTORE PERSISTENCE & REALTIME SYNC ───────────────────────────────
    async saveClashToFirestore(clashData) {
      await window.ensureSecondaryAuth?.();
      const fs = getFirestoreHandles();
      if (!fs || !fs.db || !fs.doc || !fs.setDoc) return;
      try {
        const ref = fs.doc(fs.db, 'vibe_clashes', clashData.clashId);
        await fs.setDoc(ref, {
          ...clashData,
          updatedAt: fs.serverTimestamp ? fs.serverTimestamp() : Date.now()
        });
      } catch (err) {
        console.warn('[NexVibeClash] Firestore create fallback (local cache active):', err?.message || err);
      }
    }

    async updateClashInFirestore(clashId, patch) {
      await window.ensureSecondaryAuth?.();
      const fs = getFirestoreHandles();
      if (!fs || !fs.db || !fs.doc) return;
      try {
        const ref = fs.doc(fs.db, 'vibe_clashes', clashId);
        if (fs.updateDoc) {
          await fs.updateDoc(ref, {
            ...patch,
            updatedAt: fs.serverTimestamp ? fs.serverTimestamp() : Date.now()
          });
        } else if (fs.setDoc) {
          await fs.setDoc(ref, patch, { merge: true });
        }
      } catch (err) {
        console.warn('[NexVibeClash] Firestore update fallback (local cache active):', err?.message || err);
      }
    }

    subscribeToClash(clashId) {
      if (!clashId || this.unsubscribers.has(clashId)) return;
      const fs = getFirestoreHandles();
      if (!fs || !fs.db || !fs.doc || !fs.onSnapshot) return;

      try {
        const ref = fs.doc(fs.db, 'vibe_clashes', clashId);
        const unsub = fs.onSnapshot(ref, (snap) => {
          if (!snap || !snap.exists()) return;
          const remote = this.normalizeClashData({ ...snap.data(), clashId });
          if (remote) this.mergeAndRefresh(remote);
        }, (err) => {
          console.warn('[NexVibeClash] snapshot notice:', err?.message || err);
        });
        this.unsubscribers.set(clashId, unsub);
      } catch (_) {}
    }

    mergeAndRefresh(incoming) {
      const prev = this.clashes[incoming.clashId];
      const merged = this.normalizeClashData({
        ...prev,
        ...incoming,
        left: incoming.left?.audioUrl ? incoming.left : (prev?.left || incoming.left),
        right: incoming.right?.audioUrl ? incoming.right : (prev?.right || incoming.right)
      });
      if (!merged) return;

      const justWon = (!prev || !prev.winner) && Boolean(merged.winner);
      this.clashes[merged.clashId] = merged;
      this.saveCache();

      const entries = this.renderers.get(merged.clashId);
      if (entries) {
        entries.forEach((entry) => {
          if (!entry.card.isConnected) {
            entry.renderer.destroy();
            entries.delete(entry);
            return;
          }
          entry.data = merged;
          this.updateCardUI(entry.card, entry.renderer, merged);
        });
      }

      if (justWon) {
        this.onBattleWon(merged);
      }
    }

    // ─── PUBLIC: renderBubble(clashData) ─────────────────────────────────────
    renderBubble(input) {
      this.setup();
      const normalized = this.normalizeClashData(input);
      if (!normalized) return document.createElement('div');

      const clashId = normalized.clashId;
      // Preserve newer local/snapshot state if already cached with richer data
      const existing = this.clashes[clashId];
      const clash = existing && ((existing.right && !normalized.right) ||
        ((existing.votes.left + existing.votes.right) > (normalized.votes.left + normalized.votes.right)) ||
        (existing.winner && !normalized.winner))
        ? existing
        : normalized;

      this.clashes[clashId] = clash;
      this.saveCache();
      this.subscribeToClash(clashId);

      const card = document.createElement('div');
      card.className = 'vc-bubble-card';
      card.dataset.clashId = clashId;

      card.innerHTML = `
        <div class="vc-card-head">
          <span class="vc-card-tag"><i class="fa-solid fa-bolt"></i> VIBE CLASH</span>
          <span class="vc-status-pill" data-vc-status>OPEN DUEL</span>
        </div>
        <div class="vc-card-topic" data-vc-topic style="display:none;"></div>
        <div class="vc-arena-wrap">
          <canvas class="vc-arena-canvas"></canvas>
        </div>
        <div class="vc-fighters-row">
          <div class="vc-fighter-pill left">
            <i class="fa-solid fa-microphone-lines"></i>
            <span class="vc-fighter-name" data-vc-left-name></span>
          </div>
          <div class="vc-fighter-pill right">
            <span class="vc-fighter-name" data-vc-right-name></span>
            <i class="fa-solid fa-headphones"></i>
          </div>
        </div>
        <div class="vc-controls-row">
          <button type="button" class="vc-play-btn" data-vc-play>
            <i class="fa-solid fa-play"></i> <span>Play Battle</span>
          </button>
          <button type="button" class="vc-accept-btn" data-vc-accept style="display:none;">
            <i class="fa-solid fa-microphone"></i> <span>Accept Challenge (Record Right Side)</span>
          </button>
        </div>
        <div class="vc-vote-bar" data-vc-votebar>
          <div class="vc-vote-fill-l" data-vc-fill-l style="width:50%;"></div>
          <div class="vc-vote-fill-r" data-vc-fill-r style="width:50%;"></div>
        </div>
        <div class="vc-vote-row">
          <button type="button" class="vc-vote-btn left" data-vc-vote="left">
            <i class="fa-solid fa-fire"></i> <span>Vote Left (<span data-vc-votes-l>0</span>)</span>
          </button>
          <button type="button" class="vc-vote-btn right" data-vc-vote="right">
            <i class="fa-solid fa-bolt"></i> <span>Vote Right (<span data-vc-votes-r>0</span>)</span>
          </button>
        </div>
        <div class="vc-winner-banner" data-vc-winner-banner style="display:none;"></div>
        <button type="button" class="vc-crown-btn" data-vc-crown style="display:none;">
          <i class="fa-solid fa-crown"></i> <span>Crown Battle Winner Now</span>
        </button>
      `;

      const canvas = card.querySelector('.vc-arena-canvas');
      const winnerCode = clash.winner === 'left' ? 1 : (clash.winner === 'right' ? 2 : (clash.winner === 'tie' ? 3 : 0));
      const renderer = new ClashArenaRenderer(canvas, {
        width: 296,
        height: 150,
        stickerUrl: clash.stickerUrl,
        stickerSvg: clash.stickerSvg,
        isVideo: clash.isVideoSticker,
        hasRight: Boolean(clash.right && clash.right.audioUrl),
        winnerCode
      });

      if (!this.renderers.has(clashId)) {
        this.renderers.set(clashId, new Set());
      }
      this.renderers.get(clashId).add({ card, renderer, data: clash });

      card.querySelector('[data-vc-play]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.playBattle(clashId);
      });
      card.querySelector('[data-vc-accept]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.openAcceptChallenge(clashId);
      });
      card.querySelector('[data-vc-vote="left"]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.vote(clashId, 'left');
      });
      card.querySelector('[data-vc-vote="right"]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.vote(clashId, 'right');
      });
      card.querySelector('[data-vc-crown]')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.crownWinner(clashId);
      });

      this.updateCardUI(card, renderer, clash);
      return card;
    }

    updateCardUI(card, renderer, clash) {
      const me = getCurrentIdentity();
      const hasRight = Boolean(clash.right && clash.right.audioUrl);
      const lVotes = Number(clash.votes?.left || 0);
      const rVotes = Number(clash.votes?.right || 0);
      const totalVotes = lVotes + rVotes;
      const myVote = clash.votes?.voters?.[me.uid] || null;
      const winnerCode = clash.winner === 'left' ? 1 : (clash.winner === 'right' ? 2 : (clash.winner === 'tie' ? 3 : 0));

      renderer.setState({ hasRight, winnerCode });

      const statusEl = card.querySelector('[data-vc-status]');
      if (statusEl) {
        if (clash.winner) {
          statusEl.className = 'vc-status-pill won';
          statusEl.innerHTML = '<i class="fa-solid fa-crown"></i> CROWNED';
        } else if (hasRight) {
          statusEl.className = 'vc-status-pill live';
          statusEl.textContent = 'LIVE CLASH';
        } else {
          statusEl.className = 'vc-status-pill';
          statusEl.textContent = 'CHALLENGE OPEN';
        }
      }

      const topicEl = card.querySelector('[data-vc-topic]');
      if (topicEl) {
        if (clash.topic) {
          topicEl.style.display = 'block';
          topicEl.textContent = clash.topic;
        } else {
          topicEl.style.display = 'none';
        }
      }

      const lNameEl = card.querySelector('[data-vc-left-name]');
      const rNameEl = card.querySelector('[data-vc-right-name]');
      if (lNameEl) {
        lNameEl.innerHTML = (clash.winner === 'left' ? '<i class="fa-solid fa-crown" style="color:#facc15;"></i> ' : '') +
          escapeHtml(clash.left?.name || 'Left');
      }
      if (rNameEl) {
        rNameEl.innerHTML = (clash.winner === 'right' ? '<i class="fa-solid fa-crown" style="color:#facc15;"></i> ' : '') +
          escapeHtml(hasRight ? (clash.right?.name || 'Right') : 'Open Slot...');
      }

      const acceptBtn = card.querySelector('[data-vc-accept]');
      if (acceptBtn) {
        acceptBtn.style.display = hasRight ? 'none' : 'inline-flex';
      }

      const lPct = totalVotes > 0 ? Math.round((lVotes / totalVotes) * 100) : 50;
      const rPct = 100 - lPct;
      const fillL = card.querySelector('[data-vc-fill-l]');
      const fillR = card.querySelector('[data-vc-fill-r]');
      if (fillL) fillL.style.width = `${lPct}%`;
      if (fillR) fillR.style.width = `${rPct}%`;

      const vLeftCount = card.querySelector('[data-vc-votes-l]');
      const vRightCount = card.querySelector('[data-vc-votes-r]');
      if (vLeftCount) vLeftCount.textContent = String(lVotes);
      if (vRightCount) vRightCount.textContent = String(rVotes);

      const btnVoteL = card.querySelector('[data-vc-vote="left"]');
      const btnVoteR = card.querySelector('[data-vc-vote="right"]');
      if (btnVoteL) {
        btnVoteL.classList.toggle('voted', myVote === 'left');
        btnVoteL.disabled = Boolean(clash.winner);
      }
      if (btnVoteR) {
        btnVoteR.classList.toggle('voted', myVote === 'right');
        btnVoteR.disabled = Boolean(clash.winner || !hasRight);
      }

      const winnerBanner = card.querySelector('[data-vc-winner-banner]');
      if (winnerBanner) {
        if (clash.winner) {
          const winName = clash.winner === 'left'
            ? (clash.left?.name || 'Left')
            : (clash.winner === 'right' ? (clash.right?.name || 'Right') : 'Tie Battle');
          winnerBanner.style.display = 'flex';
          winnerBanner.innerHTML = clash.winner === 'tie'
            ? `<i class="fa-solid fa-scale-balanced"></i> <span>DRAW! BOTH SIDES TIED (${lVotes} - ${rVotes})</span>`
            : `<i class="fa-solid fa-crown"></i> <span>${escapeHtml(winName.toUpperCase())} WINS THE CLASH! (${lVotes} vs ${rVotes})</span>`;
        } else {
          winnerBanner.style.display = 'none';
        }
      }

      const crownBtn = card.querySelector('[data-vc-crown]');
      if (crownBtn) {
        const isCreator = clash.left?.uid === me.uid;
        crownBtn.style.display = (!clash.winner && hasRight && totalVotes >= 1 && isCreator) ? 'inline-flex' : 'none';
      }

      const playBtn = card.querySelector('[data-vc-play]');
      if (playBtn) {
        const isThisPlaying = this.activePlayback && this.activePlayback.clashId === clash.clashId;
        playBtn.classList.toggle('playing', Boolean(isThisPlaying));
        playBtn.innerHTML = isThisPlaying
          ? '<i class="fa-solid fa-stop"></i> <span>Stop Battle</span>'
          : (hasRight
              ? '<i class="fa-solid fa-play"></i> <span>Play Battle</span>'
              : '<i class="fa-solid fa-play"></i> <span>Play Left Line</span>');
      }
    }

    // ─── DUAL-PANNED WEB AUDIO PLAYBACK (StereoPannerNode ±1) ────────────────
    async decodeAudioUrl(url) {
      if (!url) return null;
      if (this.decodedBufferCache.has(url)) {
        return this.decodedBufferCache.get(url);
      }
      const ctx = this.getAudioContext();
      if (!ctx) return null;
      const resp = await fetch(url);
      const arrBuf = await resp.arrayBuffer();
      const audioBuf = await ctx.decodeAudioData(arrBuf);
      this.decodedBufferCache.set(url, audioBuf);
      return audioBuf;
    }

    stopPlayback() {
      const active = this.activePlayback;
      if (!active) return;
      this.activePlayback = null;

      active.nodes.forEach((n) => {
        try { if (n.stop) n.stop(); } catch (_) {}
        try { if (n.pause) n.pause(); } catch (_) {}
        try { if (n.disconnect) n.disconnect(); } catch (_) {}
      });

      const entries = this.renderers.get(active.clashId);
      if (entries) {
        entries.forEach((entry) => {
          entry.renderer.stopLoop();
          this.updateCardUI(entry.card, entry.renderer, entry.data);
        });
      }
    }

    async playBattle(clashId) {
      if (this.activePlayback && this.activePlayback.clashId === clashId) {
        this.stopPlayback();
        return;
      }
      this.stopPlayback();

      const clash = this.clashes[clashId];
      if (!clash || !clash.left?.audioUrl) {
        if (window.showNotif) window.showNotif('No voice audio found for this battle', 'info');
        return;
      }

      const ctx = this.getAudioContext();
      const entries = this.renderers.get(clashId);
      const nodes = [];
      this.activePlayback = { clashId, nodes };

      if (entries) {
        entries.forEach((entry) => this.updateCardUI(entry.card, entry.renderer, entry.data));
      }

      const leftUrl = clash.left.audioUrl;
      const rightUrl = clash.right?.audioUrl || null;

      try {
        if (!ctx) throw new Error('AudioContext unavailable');

        const [bufL, bufR] = await Promise.all([
          this.decodeAudioUrl(leftUrl),
          rightUrl ? this.decodeAudioUrl(rightUrl) : Promise.resolve(null)
        ]);

        // Guard if user stopped while decoding
        if (!this.activePlayback || this.activePlayback.clashId !== clashId) return;

        const masterGain = ctx.createGain();
        masterGain.gain.value = 0.96;
        masterGain.connect(ctx.destination);
        nodes.push(masterGain);

        let analyserL = null;
        let analyserR = null;
        let pendingSources = 0;

        const handleEnded = () => {
          pendingSources--;
          if (pendingSources <= 0 && this.activePlayback && this.activePlayback.clashId === clashId) {
            this.stopPlayback();
          }
        };

        const startAt = ctx.currentTime + 0.03;

        if (bufL) {
          const srcL = ctx.createBufferSource();
          srcL.buffer = bufL;
          analyserL = ctx.createAnalyser();
          analyserL.fftSize = TIME_BUF_SIZE * 2;
          analyserL.smoothingTimeConstant = 0.65;
          const panL = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
          if (panL) {
            panL.pan.value = -1;
            srcL.connect(analyserL);
            analyserL.connect(panL);
            panL.connect(masterGain);
            nodes.push(panL);
          } else {
            srcL.connect(analyserL);
            analyserL.connect(masterGain);
          }
          srcL.onended = handleEnded;
          pendingSources++;
          srcL.start(startAt);
          nodes.push(srcL, analyserL);
        }

        if (bufR) {
          const srcR = ctx.createBufferSource();
          srcR.buffer = bufR;
          analyserR = ctx.createAnalyser();
          analyserR.fftSize = TIME_BUF_SIZE * 2;
          analyserR.smoothingTimeConstant = 0.65;
          const panR = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
          if (panR) {
            panR.pan.value = 1;
            srcR.connect(analyserR);
            analyserR.connect(panR);
            panR.connect(masterGain);
            nodes.push(panR);
          } else {
            srcR.connect(analyserR);
            analyserR.connect(masterGain);
          }
          srcR.onended = handleEnded;
          pendingSources++;
          srcR.start(startAt);
          nodes.push(srcR, analyserR);
        }

        if (entries) {
          entries.forEach((entry) => {
            entry.renderer.startLoop(analyserL, analyserR, rightUrl ? 0 : 1);
          });
        }
      } catch (err) {
        // Clean HTMLAudio fallback if fetch/decodeAudioData hits CORS or unsupported format
        console.warn('[NexVibeClash] Web Audio buffer decode fallback:', err?.message || err);
        if (!this.activePlayback || this.activePlayback.clashId !== clashId) return;

        const playFallbackEl = (url, panVal) => {
          const el = new Audio(url);
          el.crossOrigin = 'anonymous';
          nodes.push(el);
          let analyser = null;
          if (ctx) {
            try {
              const src = ctx.createMediaElementSource(el);
              analyser = ctx.createAnalyser();
              analyser.fftSize = TIME_BUF_SIZE * 2;
              const panner = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
              if (panner) {
                panner.pan.value = panVal;
                src.connect(analyser);
                analyser.connect(panner);
                panner.connect(ctx.destination);
              } else {
                src.connect(analyser);
                analyser.connect(ctx.destination);
              }
            } catch (_) {
              analyser = null;
            }
          }
          return { el, analyser };
        };

        const leftFb = playFallbackEl(leftUrl, -1);
        const rightFb = rightUrl ? playFallbackEl(rightUrl, 1) : null;
        let activeCount = rightFb ? 2 : 1;
        const onDone = () => {
          activeCount--;
          if (activeCount <= 0 && this.activePlayback && this.activePlayback.clashId === clashId) {
            this.stopPlayback();
          }
        };
        leftFb.el.onended = onDone;
        if (rightFb) rightFb.el.onended = onDone;

        if (entries) {
          entries.forEach((entry) => {
            entry.renderer.startLoop(leftFb.analyser, rightFb?.analyser || null, rightUrl ? 0 : 1);
          });
        }

        leftFb.el.play().catch(() => onDone());
        if (rightFb) rightFb.el.play().catch(() => onDone());
      }
    }

    // ─── LIVE VOTING, WINNER CROWN & TOKEN RAIN ──────────────────────────────
    async vote(clashId, side) {
      if (side !== 'left' && side !== 'right') return;
      const clash = this.clashes[clashId];
      if (!clash || clash.winner) return;

      if (side === 'right' && !clash.right?.audioUrl) {
        if (window.showNotif) window.showNotif('Accept the challenge first to vote for Right side!', 'info');
        return;
      }

      await window.ensureSecondaryAuth?.();
      const me = getCurrentIdentity();
      const voters = { ...(clash.votes?.voters || {}) };
      const prevVote = voters[me.uid];
      if (prevVote === side) {
        if (window.showNotif) window.showNotif(`You already voted ${side.toUpperCase()}!`, 'info', 1200);
        return;
      }

      voters[me.uid] = side;
      let leftCount = 0;
      let rightCount = 0;
      for (const uid of Object.keys(voters)) {
        if (voters[uid] === 'left') leftCount++;
        else if (voters[uid] === 'right') rightCount++;
      }

      const total = leftCount + rightCount;
      const threshold = clash.winVoteThreshold || WIN_VOTE_THRESHOLD;
      const expired = Date.now() >= (clash.expiresAt || Infinity);
      let winner = clash.winner || null;
      let status = clash.status || 'active';

      if (!winner && (total >= threshold || (expired && total > 0))) {
        winner = leftCount > rightCount ? 'left' : (rightCount > leftCount ? 'right' : 'tie');
        status = 'finished';
      }

      const updated = this.normalizeClashData({
        ...clash,
        votes: { left: leftCount, right: rightCount, voters },
        winner,
        status
      });

      this.mergeAndRefresh(updated);
      window.dispatchEvent(new CustomEvent('nexchat:vibe_clash_updated', { detail: updated }));

      await this.updateClashInFirestore(clashId, {
        [`votes.voters.${me.uid}`]: side,
        'votes.left': leftCount,
        'votes.right': rightCount,
        ...(winner ? { winner, status } : {})
      });
    }

    async crownWinner(clashId) {
      const clash = this.clashes[clashId];
      if (!clash || clash.winner) return;
      const l = Number(clash.votes?.left || 0);
      const r = Number(clash.votes?.right || 0);
      if (l + r === 0) return;

      const winner = l > r ? 'left' : (r > l ? 'right' : 'tie');
      const updated = this.normalizeClashData({
        ...clash,
        winner,
        status: 'finished'
      });

      this.mergeAndRefresh(updated);
      await this.updateClashInFirestore(clashId, { winner, status: 'finished' });
    }

    onBattleWon(clash) {
      if (clash.winnerRewarded) return;
      clash.winnerRewarded = true;
      this.saveCache();

      // Trigger Token Rain hook + graceful fallback coin burst & token reward
      try {
        window.NexTokenRain?.trigger?.({
          source: 'vibe_clash',
          clashId: clash.clashId,
          winnerSide: clash.winner,
          amount: 50
        });
      } catch (_) {}

      if (!window.NexTokenRain?.trigger && window.tokenRainEngine?.spawnCoinBurst) {
        try { window.tokenRainEngine.spawnCoinBurst(); } catch (_) {}
      }

      const me = getCurrentIdentity();
      const wonSide = clash.winner === 'left' ? clash.left : (clash.winner === 'right' ? clash.right : null);
      if (wonSide && wonSide.uid === me.uid && window.nexTokenManager?.modifyTokens) {
        try { window.nexTokenManager.modifyTokens(25, 'Vibe Clash Victory'); } catch (_) {}
      }

      if (window.showNotif) {
        const label = clash.winner === 'tie' ? 'Vibe Clash ended in a draw!' : `${(wonSide?.name || clash.winner).toUpperCase()} crowned Vibe Clash Champion!`;
        window.showNotif(label, 'success', 3000);
      }
    }
  }

  window.NexVibeClash = new NexVibeClashEngine();
})();

/**
 * =============================================================================
 * NEXCHAT - MOOD RIPPLE STATUS ENGINE (Voice-Driven Ambient Auras)
 * Global Namespace: window.NexMoodRipple
 * =============================================================================
 * Capabilities:
 * 1. Real-time Web Audio DSP: Lightweight autocorrelation F0 pitch estimator +
 *    RMS loudness analyzer classifying voice energy into 4 reactive palettes:
 *    - hype (Fiery Orange / Magenta)
 *    - chill (Aurora Cyan / Teal)
 *    - electric (Neon Violet / Lime)
 *    - warm (Amber Gold)
 * 2. Smooth 60 FPS Multi-Style Canvas 2D Renderer (aurora, fireflies, glitch-shards)
 *    with pre-allocated typed-array particle pools (zero per-frame allocations).
 * 3. 2-Tap Mood Ripple Composer: Record up to 30s of voice while watching your
 *    aura react live, choose particle style, upload via window.uploadAnyMedia,
 *    save to Firestore status_moods/{statusId}, and attach to Status feed.
 * 4. Full-Bleed Status Card Player (renderStatusCard) with Vibe Back voice
 *    replies whose color aura visually blends onto the card in real time.
 *
 * STRICTLY 0 UNICODE EMOJIS: Pure FontAwesome 6 vector glyphs only.
 * =============================================================================
 */

(function () {
  'use strict';
  if (typeof window !== 'undefined') {
    if (window.__NEX_MOOD_RIPPLE_BOOTED__ && window.NexMoodRipple) {
      return;
    }
    window.__NEX_MOOD_RIPPLE_BOOTED__ = true;
  }

  const MAX_COMPOSER_SECONDS = 30;
  const MAX_VIBE_BACK_SECONDS = 10;
  const POOL_SIZE = 72;
  const STORAGE_KEY = 'nex_status_moods_v1';
  const EVENT_UPDATED = 'nex:mood-ripple-updated';

  const PALETTES = {
    hype: {
      key: 'hype',
      label: 'Hype',
      tag: 'FIERY SURGE',
      icon: 'fa-fire',
      c1: [255, 94, 26],
      c2: [255, 30, 138],
      c3: [255, 196, 61],
      hex1: '#ff5e1a',
      hex2: '#ff1e8a',
      hex3: '#ffc43d',
      gradient: 'linear-gradient(135deg, #ff5e1a, #ff1e8a)'
    },
    chill: {
      key: 'chill',
      label: 'Chill',
      tag: 'AURORA DRIFT',
      icon: 'fa-water',
      c1: [0, 242, 254],
      c2: [0, 200, 150],
      c3: [56, 189, 248],
      hex1: '#00f2fe',
      hex2: '#00c896',
      hex3: '#38bdf8',
      gradient: 'linear-gradient(135deg, #00f2fe, #00c896)'
    },
    electric: {
      key: 'electric',
      label: 'Electric',
      tag: 'NEON PULSE',
      icon: 'fa-bolt',
      c1: [168, 85, 247],
      c2: [163, 230, 53],
      c3: [34, 211, 238],
      hex1: '#a855f7',
      hex2: '#a3e635',
      hex3: '#22d3ee',
      gradient: 'linear-gradient(135deg, #a855f7, #a3e635)'
    },
    warm: {
      key: 'warm',
      label: 'Warm',
      tag: 'AMBER GOLD',
      icon: 'fa-sun',
      c1: [245, 158, 11],
      c2: [251, 191, 36],
      c3: [251, 113, 133],
      hex1: '#f59e0b',
      hex2: '#fbbf24',
      hex3: '#fb7185',
      gradient: 'linear-gradient(135deg, #f59e0b, #fbbf24)'
    }
  };

  const STYLES = [
    { key: 'aurora', label: 'Aurora', icon: 'fa-wave-square' },
    { key: 'fireflies', label: 'Fireflies', icon: 'fa-wand-magic-sparkles' },
    { key: 'glitch-shards', label: 'Glitch Shards', icon: 'fa-gem' }
  ];

  const NEUTRAL_AVATAR =
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Ccircle cx='32' cy='32' r='32' fill='%231e293b'/%3E%3Ccircle cx='32' cy='24' r='12' fill='%2394a3b8'/%3E%3Cpath d='M16 52c0-8.837 7.163-16 16-16s16 7.163 16 16z' fill='%2394a3b8'/%3E%3C/svg%3E";

  function isLowEndMode() {
    if (typeof window !== 'undefined' && window.NexLowEndPerf && typeof window.NexLowEndPerf.isLowEndMode === 'function') {
      return window.NexLowEndPerf.isLowEndMode();
    }
    return typeof document !== 'undefined' && Boolean(
      document.documentElement?.classList.contains('nex-low-end') ||
      document.body?.classList.contains('nex-low-end')
    );
  }

  function escapeHtml(str) {
    if (str == null) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatSec(sec) {
    const safe = isNaN(sec) || sec < 0 ? 0 : Math.floor(sec);
    const m = Math.floor(safe / 60);
    const s = safe % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  }

  function formatTimeAgo(ts) {
    const diff = Math.max(0, Date.now() - (ts || Date.now()));
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return 'Just now';
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    return 'Today';
  }

  function getPalette(key) {
    return PALETTES[key] || PALETTES.chill;
  }

  function normalizeStyle(style) {
    if (style === 'fireflies' || style === 'glitch-shards' || style === 'aurora') return style;
    return 'aurora';
  }

  function getUserMeta() {
    const authUser = window.firebaseAuth?.currentUser || window.auth?.currentUser || null;
    let lsUser = null;
    try {
      lsUser = JSON.parse(localStorage.getItem('nexchat_user') || 'null');
    } catch (_) {}
    let devId = localStorage.getItem('nex_mood_dev_id');
    if (!devId) {
      devId = Math.random().toString(36).slice(2, 8);
      try { localStorage.setItem('nex_mood_dev_id', devId); } catch (_) {}
    }
    const secondaryUid = (window.isSecondaryProjectConfigured && window.secondaryDb && window.secondaryDb !== window.db)
      ? window.secondaryAuth?.currentUser?.uid
      : null;
    if (window.isSecondaryProjectConfigured && !secondaryUid) {
      window.ensureSecondaryAuth?.().catch?.(() => {});
    }
    const uid =
      secondaryUid ||
      window.myUID ||
      authUser?.uid ||
      lsUser?.uid ||
      localStorage.getItem('myUID') ||
      localStorage.getItem('auth_uid') ||
      `op_${devId}`;
    const username =
      window.myUsername ||
      authUser?.displayName ||
      lsUser?.username ||
      localStorage.getItem('myUsername') ||
      'Operative';
    const rawPic =
      window.myProfilePic ||
      authUser?.photoURL ||
      lsUser?.photoURL ||
      window.NEUTRAL_PERSON_AVATAR ||
      NEUTRAL_AVATAR;
    const profilePic =
      typeof rawPic === 'string' && rawPic.length > 0 && rawPic.length <= 2048
        ? rawPic
        : (window.NEUTRAL_PERSON_AVATAR || NEUTRAL_AVATAR);
    return { uid, username, profilePic };
  }

  function getFirestoreApi() {
    const nf = window.nexSecondaryFirestore || window.nexFirestore || {};
    return {
      db: nf.db || window.secondaryDb || window.db || null,
      collection: nf.collection || window.collection || null,
      doc: nf.doc || window.doc || null,
      setDoc: nf.setDoc || window.setDoc || null,
      addDoc: nf.addDoc || window.addDoc || null,
      updateDoc: nf.updateDoc || window.updateDoc || null,
      getDoc: nf.getDoc || window.getDoc || null,
      getDocs: nf.getDocs || window.getDocs || null,
      query: nf.query || window.query || null,
      where: nf.where || window.where || null,
      orderBy: nf.orderBy || window.orderBy || null,
      limit: nf.limit || window.limit || null,
      onSnapshot: nf.onSnapshot || window.onSnapshot || null,
      serverTimestamp: nf.serverTimestamp || window.serverTimestamp || null,
      arrayUnion: nf.arrayUnion || window.arrayUnion || null
    };
  }

  function notify(msg, type = 'info', duration = 2800) {
    if (typeof window.showNotif === 'function') {
      window.showNotif(msg, type, duration);
    } else if (typeof window.showToast === 'function') {
      window.showToast(msg, type);
    }
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('Failed to read audio blob'));
      reader.readAsDataURL(blob);
    });
  }

  async function uploadMoodAudio(blob, folder, uid) {
    const ext = (blob?.type || '').includes('mp4') ? 'm4a' : 'webm';
    const file = new File([blob], `mood_${Date.now()}.${ext}`, {
      type: blob?.type || 'audio/webm'
    });
    if (typeof window.uploadAnyMedia === 'function') {
      try {
        const res = await window.uploadAnyMedia(file, { folder, uid });
        const url = res?.url || res?.downloadUrl || res?.secure_url;
        if (url && typeof url === 'string') return url;
      } catch (err) {
        console.warn('[MOOD RIPPLE] uploadAnyMedia fallback:', err?.message || err);
      }
    }
    return blobToDataUrl(file);
  }

  function pickRecorderMimeType() {
    if (typeof MediaRecorder === 'undefined') return '';
    const candidates = [
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/mp4',
      'audio/ogg;codecs=opus'
    ];
    for (let i = 0; i < candidates.length; i++) {
      if (MediaRecorder.isTypeSupported(candidates[i])) return candidates[i];
    }
    return '';
  }

  // ===========================================================================
  // 1. LIGHTWEIGHT AUTOCORRELATION F0 PITCH + RMS VOICE MOOD ANALYZER
  // ===========================================================================
  class VoiceMoodAnalyzer {
    constructor(fftSize = 2048) {
      this.fftSize = fftSize;
      this.timeBuf = new Float32Array(fftSize);
      this.byteBuf = new Uint8Array(fftSize);
      this.smoothRms = 0;
      this.smoothF0 = 0;
      this.smoothZcr = 0;
      this.rmsPeak = 0;
      this.activePalette = 'chill';
      this.lastSwitchAt = 0;
      this.lastVoicedAt = 0;
      this.out = {
        rms: 0,
        f0: 0,
        zcr: 0,
        energy: 0,
        palette: 'chill',
        voiced: false,
        spike: 0
      };
    }

    reset() {
      this.smoothRms = 0;
      this.smoothF0 = 0;
      this.smoothZcr = 0;
      this.rmsPeak = 0;
      this.activePalette = 'chill';
      this.lastSwitchAt = 0;
      this.lastVoicedAt = 0;
      this.out.rms = 0;
      this.out.f0 = 0;
      this.out.zcr = 0;
      this.out.energy = 0;
      this.out.palette = 'chill';
      this.out.voiced = false;
      this.out.spike = 0;
    }

    /**
     * Analyzes AnalyserNode time-domain Float32Array with zero per-frame allocations.
     */
    analyze(analyser, sampleRate = 48000, nowMs = performance.now()) {
      if (!analyser) return this.out;
      const len = Math.min(this.fftSize, analyser.fftSize || this.fftSize);
      const buf = this.timeBuf;

      if (typeof analyser.getFloatTimeDomainData === 'function') {
        analyser.getFloatTimeDomainData(buf);
      } else {
        analyser.getByteTimeDomainData(this.byteBuf);
        for (let i = 0; i < len; i++) {
          buf[i] = (this.byteBuf[i] - 128) * 0.0078125;
        }
      }

      // Pass 1: Mean, variance (RMS), and Zero-Crossing Rate in a single loop
      let sum = 0;
      let sumSq = 0;
      let zc = 0;
      let prev = buf[0];
      for (let i = 0; i < len; i++) {
        const s = buf[i];
        sum += s;
        sumSq += s * s;
        if ((s >= 0 && prev < 0) || (s < 0 && prev >= 0)) {
          zc++;
        }
        prev = s;
      }

      const mean = sum / len;
      const variance = Math.max(0, sumSq / len - mean * mean);
      const rms = Math.sqrt(variance);
      const zcr = zc / len;

      const prevSmoothRms = this.smoothRms;
      this.smoothRms = prevSmoothRms < 0.003 && rms >= 0.008
        ? rms * 0.82
        : prevSmoothRms * 0.65 + rms * 0.35;
      this.smoothZcr = this.smoothZcr * 0.72 + zcr * 0.28;
      this.rmsPeak = Math.max(rms, this.rmsPeak * 0.94);
      const spike = Math.max(0, rms - prevSmoothRms * 1.35);

      let f0 = 0;
      let voiced = false;

      if (rms >= 0.008) {
        this.lastVoicedAt = nowMs;
        const sr = sampleRate || 48000;
        const minLag = Math.max(16, Math.floor(sr / 500));
        const maxLag = Math.min(Math.floor(len * 0.5), Math.floor(sr / 72));
        const winLen = Math.min(1024, len - maxLag);

        if (winLen > 64 && maxLag > minLag) {
          let r0 = 0;
          for (let i = 0; i < winLen; i++) {
            const v = buf[i] - mean;
            r0 += v * v;
          }

          if (r0 > 1e-6) {
            // Pass A: Find global maximum autocorrelation norm (coarse stride 2)
            let globalBestLag = -1;
            let globalBestNorm = 0;

            for (let lag = minLag; lag <= maxLag; lag += 2) {
              let corr = 0;
              let rLag = 0;
              for (let i = 0; i < winLen; i += 2) {
                const a = buf[i] - mean;
                const b = buf[i + lag] - mean;
                corr += a * b;
                rLag += b * b;
              }
              const denom = Math.sqrt(r0 * 0.5 * (rLag + 1e-9));
              const norm = denom > 0 ? corr / denom : 0;
              if (norm > globalBestNorm) {
                globalBestNorm = norm;
                globalBestLag = lag;
              }
            }

            // Pass B: First-peak octave guard (prevents 2x/3x subharmonic octave jumps)
            let bestLag = globalBestLag;
            let bestNorm = globalBestNorm;
            if (globalBestLag > minLag && globalBestNorm > 0.32) {
              const peakThreshold = Math.max(0.4, globalBestNorm * 0.86);
              let inPeak = false;
              let firstPeakLag = -1;
              let firstPeakNorm = 0;
              for (let lag = minLag; lag <= globalBestLag; lag += 2) {
                let corr = 0;
                let rLag = 0;
                for (let i = 0; i < winLen; i += 2) {
                  const a = buf[i] - mean;
                  const b = buf[i + lag] - mean;
                  corr += a * b;
                  rLag += b * b;
                }
                const denom = Math.sqrt(r0 * 0.5 * (rLag + 1e-9));
                const norm = denom > 0 ? corr / denom : 0;
                if (norm >= peakThreshold) {
                  inPeak = true;
                  if (norm > firstPeakNorm) {
                    firstPeakNorm = norm;
                    firstPeakLag = lag;
                  }
                } else if (inPeak) {
                  break;
                }
              }
              if (firstPeakLag > 0) {
                bestLag = firstPeakLag;
                bestNorm = firstPeakNorm;
              }
            }

            // Fine refinement around bestLag
            if (bestLag > 0 && bestNorm > 0.26) {
              const lo = Math.max(minLag, bestLag - 3);
              const hi = Math.min(maxLag, bestLag + 3);
              let fineLag = bestLag;
              let fineBest = -1;
              let cPrev = 0;
              let cCurr = 0;
              let cNext = 0;
              let prevNorm = 0;

              for (let lag = lo; lag <= hi; lag++) {
                let corr = 0;
                let rLag = 0;
                for (let i = 0; i < winLen; i++) {
                  const a = buf[i] - mean;
                  const b = buf[i + lag] - mean;
                  corr += a * b;
                  rLag += b * b;
                }
                const denom = Math.sqrt(r0 * (rLag + 1e-9));
                const norm = denom > 0 ? corr / denom : 0;
                if (norm > fineBest) {
                  fineBest = norm;
                  fineLag = lag;
                  cCurr = norm;
                  cPrev = lag > lo ? prevNorm : 0;
                  cNext = 0;
                } else if (lag === fineLag + 1) {
                  cNext = norm;
                }
                prevNorm = norm;
              }

              if (fineBest >= 0.34) {
                // Parabolic interpolation for smooth F0 tracking
                let refinedLag = fineLag;
                if (cPrev > 0 && cNext > 0) {
                  const denom = 2 * (cPrev - 2 * cCurr + cNext);
                  if (Math.abs(denom) > 1e-5) {
                    const delta = (cPrev - cNext) / denom;
                    if (Math.abs(delta) < 1) refinedLag += delta;
                  }
                }
                const candidate = sr / refinedLag;
                if (candidate >= 72 && candidate <= 500) {
                  f0 = candidate;
                  voiced = true;
                  this.smoothF0 = this.smoothF0 > 0 ? this.smoothF0 * 0.72 + f0 * 0.28 : f0;
                }
              }
            }
          }
        }
      } else if (nowMs - this.lastVoicedAt > 1400) {
        this.smoothF0 *= 0.92;
      }

      // Classify voice energy + pitch into 4 reactive palettes
      let target = this.activePalette;
      if (voiced || this.smoothRms > 0.011) {
        if (
          this.smoothRms > 0.075 ||
          (this.rmsPeak > 0.135 && this.smoothRms > 0.045) ||
          (this.smoothRms > 0.055 && this.smoothF0 > 180)
        ) {
          target = 'hype';
        } else if (
          (this.smoothF0 > 205 && this.smoothRms > 0.016) ||
          (this.smoothZcr > 0.135 && this.smoothRms > 0.026)
        ) {
          target = 'electric';
        } else if (this.smoothF0 > 0 && this.smoothF0 <= 185 && this.smoothRms >= 0.02) {
          target = 'warm';
        } else {
          target = 'chill';
        }
      } else if (nowMs - this.lastVoicedAt > 2000) {
        target = 'chill';
      }

      if (target !== this.activePalette && (nowMs - this.lastSwitchAt > 240 || spike > 0.045)) {
        this.activePalette = target;
        this.lastSwitchAt = nowMs;
      }

      this.out.rms = rms;
      this.out.f0 = f0 > 0 ? f0 : this.smoothF0;
      this.out.zcr = this.smoothZcr;
      this.out.energy = Math.min(1, this.smoothRms * 7.2);
      this.out.palette = this.activePalette;
      this.out.voiced = voiced;
      this.out.spike = spike;
      return this.out;
    }
  }

  // ===========================================================================
  // 2. POOLED 60 FPS MULTI-STYLE CANVAS 2D RENDERER (Zero Per-Frame Allocations)
  // ===========================================================================
  class MoodAuraCanvasRenderer {
    constructor(canvas, initialPalette = 'chill', initialStyle = 'aurora') {
      this.canvas = canvas;
      this.ctx = canvas ? (canvas.getContext('2d', { alpha: true }) || canvas.getContext('2d')) : null;
      this.style = normalizeStyle(initialStyle);
      this.paletteKey = getPalette(initialPalette).key;
      this.blendPaletteKey = null;
      this.blendAmount = 0;
      this.targetBlendAmount = 0;

      // Current smoothly interpolated RGB channels (creator aura)
      const p0 = getPalette(this.paletteKey);
      this.r1 = p0.c1[0]; this.g1 = p0.c1[1]; this.b1 = p0.c1[2];
      this.r2 = p0.c2[0]; this.g2 = p0.c2[1]; this.b2 = p0.c2[2];
      this.r3 = p0.c3[0]; this.g3 = p0.c3[1]; this.b3 = p0.c3[2];

      // Secondary Vibe Back blend RGB channels
      this.br1 = p0.c1[0]; this.bg1 = p0.c1[1]; this.bb1 = p0.c1[2];
      this.br2 = p0.c2[0]; this.bg2 = p0.c2[1]; this.bb2 = p0.c2[2];

      // Pre-allocated typed-array particle pool (ZERO per-frame array allocations)
      this.poolSize = POOL_SIZE;
      this.px = new Float32Array(POOL_SIZE);
      this.py = new Float32Array(POOL_SIZE);
      this.pvx = new Float32Array(POOL_SIZE);
      this.pvy = new Float32Array(POOL_SIZE);
      this.pSize = new Float32Array(POOL_SIZE);
      this.pPhase = new Float32Array(POOL_SIZE);
      this.pAngle = new Float32Array(POOL_SIZE);
      this.pSpin = new Float32Array(POOL_SIZE);
      this.pLife = new Float32Array(POOL_SIZE);
      this.pSlot = new Uint8Array(POOL_SIZE);

      this.width = 360;
      this.height = 480;
      this.dpr = 1;
      this.energy = 0.14;
      this.targetEnergy = 0.14;
      this.f0Norm = 0.35;
      this.targetF0Norm = 0.35;
      this.glitchBurst = 0;
      this.time = 0;
      this.lastNow = 0;
      this.rafId = 0;
      this.lowEndTimerId = 0;
      this.running = false;
      this.frameHook = null;
      this.resizeCounter = 0;
      this._staticRendered = false;
      this._hasBeenConnected = Boolean(canvas && canvas.isConnected);
      this._preMountWaitFrames = 0;
      this._needsSizeSync = false;
      this._onVisibilityChange = null;
      this._onLowEndChange = null;

      this.seedParticles();
      this.syncCanvasSize();
    }

    seedParticles() {
      for (let i = 0; i < this.poolSize; i++) {
        this.px[i] = Math.random();
        this.py[i] = Math.random();
        this.pvx[i] = (Math.random() - 0.5) * 0.06;
        this.pvy[i] = (Math.random() - 0.5) * 0.06;
        this.pSize[i] = 2 + Math.random() * 5.5;
        this.pPhase[i] = Math.random() * Math.PI * 2;
        this.pAngle[i] = Math.random() * Math.PI * 2;
        this.pSpin[i] = (Math.random() - 0.5) * 2.4;
        this.pLife[i] = Math.random();
        this.pSlot[i] = i % 3;
      }
    }

    setPalette(paletteKey) {
      this.paletteKey = getPalette(paletteKey).key;
    }

    setStyle(styleKey) {
      this.style = normalizeStyle(styleKey);
    }

    setBlendPalette(replyPaletteKey, amount = 0.52) {
      if (!replyPaletteKey) {
        this.blendPaletteKey = null;
        this.targetBlendAmount = 0;
        return;
      }
      this.blendPaletteKey = getPalette(replyPaletteKey).key;
      this.targetBlendAmount = Math.max(0.15, Math.min(0.85, amount));
    }

    setVoiceMetrics(energy, f0Hz, spike = 0) {
      this.targetEnergy = Math.max(0.08, Math.min(1.0, energy || 0.08));
      const fNorm = f0Hz > 60 ? Math.max(0, Math.min(1, (f0Hz - 80) / 300)) : 0.3;
      this.targetF0Norm = fNorm;
      if (spike > 0.045) {
        this.triggerBurst(Math.min(1, spike * 5.5));
      }
    }

    triggerBurst(strength = 0.7) {
      this.glitchBurst = Math.min(1.0, Math.max(this.glitchBurst, strength));
      const force = 0.22 * strength;
      for (let i = 0; i < this.poolSize; i++) {
        const dx = this.px[i] - 0.5;
        const dy = this.py[i] - 0.5;
        const dist = Math.sqrt(dx * dx + dy * dy) + 0.08;
        this.pvx[i] += (dx / dist) * force * (0.4 + (i % 5) * 0.18);
        this.pvy[i] += (dy / dist) * force * (0.4 + (i % 4) * 0.2);
      }
    }

    syncCanvasSize() {
      if (!this.canvas) return false;
      if (!this.ctx) {
        this.ctx = this.canvas.getContext('2d', { alpha: true }) || this.canvas.getContext('2d');
      }
      if (!this.ctx) return false;
      let rectW = 0;
      let rectH = 0;
      if (this.canvas.isConnected && typeof this.canvas.getBoundingClientRect === 'function') {
        const rect = this.canvas.getBoundingClientRect();
        rectW = rect ? rect.width : 0;
        rectH = rect ? rect.height : 0;
      }
      const measuredW = Math.round(
        this.canvas.clientWidth || rectW || this.canvas.parentElement?.clientWidth || 0
      );
      const measuredH = Math.round(
        this.canvas.clientHeight || rectH || this.canvas.parentElement?.clientHeight || 0
      );
      const hasLayoutSize = measuredW > 16 && measuredH > 16;
      const cw = hasLayoutSize ? measuredW : (this.width > 16 ? this.width : 360);
      const ch = hasLayoutSize ? measuredH : (this.height > 16 ? this.height : 480);
      this._needsSizeSync = !hasLayoutSize;
      const dpr = isLowEndMode() ? 1 : Math.min(2, window.devicePixelRatio || 1);
      const targetW = Math.max(120, Math.round(cw * dpr));
      const targetH = Math.max(120, Math.round(ch * dpr));
      const resized = this.canvas.width !== targetW || this.canvas.height !== targetH;
      if (resized) {
        this.canvas.width = targetW;
        this.canvas.height = targetH;
      }
      this.width = cw;
      this.height = ch;
      this.dpr = dpr;
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return resized;
    }

    start(frameHook = null) {
      this.frameHook = frameHook;
      if (this.running) return;
      this.running = true;
      this._staticRendered = false;
      this._preMountWaitFrames = 0;
      this._hasBeenConnected = Boolean(this.canvas && this.canvas.isConnected);
      this.lastNow = performance.now();
      this.syncCanvasSize();

      if (!this._resizeObserver && typeof ResizeObserver === 'function' && this.canvas) {
        try {
          this._resizeObserver = new ResizeObserver(() => {
            try {
              const resized = this.syncCanvasSize();
              if (
                resized &&
                this.running &&
                this.canvas &&
                this.canvas.isConnected &&
                !(typeof document !== 'undefined' && document.hidden)
              ) {
                this.renderFrame(performance.now());
              }
            } catch (_) {}
          });
          this._resizeObserver.observe(this.canvas);
        } catch (_) {}
      }

      const scheduleNext = (delayMs = 0) => {
        if (!this.running || !this.canvas) {
          this.stop();
          return;
        }
        if (this.canvas.isConnected) {
          this._hasBeenConnected = true;
          this._preMountWaitFrames = 0;
        } else if (this._hasBeenConnected) {
          this.stop();
          return;
        }
        if (typeof document !== 'undefined' && document.hidden) return;
        if (delayMs > 0) {
          if (this.lowEndTimerId) clearTimeout(this.lowEndTimerId);
          this.lowEndTimerId = setTimeout(() => {
            this.lowEndTimerId = 0;
            if (!this.running || (typeof document !== 'undefined' && document.hidden)) return;
            this.rafId = requestAnimationFrame(loop);
          }, delayMs);
          return;
        }
        this.rafId = requestAnimationFrame(loop);
      };

      const loop = (now) => {
        this.rafId = 0;
        if (!this.running || !this.canvas) {
          this.stop();
          return;
        }
        if (!this.canvas.isConnected) {
          if (this._hasBeenConnected || ++this._preMountWaitFrames > 12) {
            this.stop();
            return;
          }
          scheduleNext(0);
          return;
        }
        if (!this._hasBeenConnected) {
          this._hasBeenConnected = true;
          this._preMountWaitFrames = 0;
          this.lastNow = now;
          this.syncCanvasSize();
        }
        if (typeof document !== 'undefined' && document.hidden) {
          return;
        }
        if (typeof this.frameHook === 'function') {
          this.frameHook(now);
        }
        this._staticRendered = false;
        this.renderFrame(now);
        const lowEnd = isLowEndMode();
        const isActiveMotion = this.targetEnergy > 0.16 || this.glitchBurst >= 0.04 || this.blendAmount >= 0.04;
        // Throttle canvas FPS on low-end hardware (30fps active, ~10fps idle) to keep main thread responsive
        scheduleNext(lowEnd ? (isActiveMotion ? 33 : 100) : 0);
      };

      if (!this._onVisibilityChange && typeof document !== 'undefined') {
        this._onVisibilityChange = () => {
          if (document.hidden) {
            if (this.rafId) {
              cancelAnimationFrame(this.rafId);
              this.rafId = 0;
            }
            if (this.lowEndTimerId) {
              clearTimeout(this.lowEndTimerId);
              this.lowEndTimerId = 0;
            }
          } else if (this.running && !this.rafId && !this.lowEndTimerId) {
            this.lastNow = performance.now();
            scheduleNext(0);
          }
        };
        document.addEventListener('visibilitychange', this._onVisibilityChange);
      }

      if (!this._onLowEndChange && typeof window !== 'undefined') {
        this._onLowEndChange = () => {
          this._staticRendered = false;
          this.syncCanvasSize();
          if (this.running && !(typeof document !== 'undefined' && document.hidden)) {
            if (this.lowEndTimerId) {
              clearTimeout(this.lowEndTimerId);
              this.lowEndTimerId = 0;
            }
            if (!this.rafId) {
              this.lastNow = performance.now();
              scheduleNext(0);
            }
          }
        };
        window.addEventListener('nex:low-end:change', this._onLowEndChange);
      }

      if (this.canvas && this.canvas.isConnected && !(typeof document !== 'undefined' && document.hidden)) {
        this.syncCanvasSize();
        if (typeof this.frameHook === 'function') {
          this.frameHook(this.lastNow);
        }
        this.renderFrame(this.lastNow);
      }

      scheduleNext(0);
    }

    stop() {
      this.running = false;
      this._preMountWaitFrames = 0;
      if (this.rafId) {
        cancelAnimationFrame(this.rafId);
        this.rafId = 0;
      }
      if (this.lowEndTimerId) {
        clearTimeout(this.lowEndTimerId);
        this.lowEndTimerId = 0;
      }
      if (this._resizeObserver) {
        try { this._resizeObserver.disconnect(); } catch (_) {}
        this._resizeObserver = null;
      }
      if (this._onVisibilityChange && typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', this._onVisibilityChange);
        this._onVisibilityChange = null;
      }
      if (this._onLowEndChange && typeof window !== 'undefined') {
        window.removeEventListener('nex:low-end:change', this._onLowEndChange);
        this._onLowEndChange = null;
      }
    }

    renderFrame(now) {
      if (!this.ctx || !this.canvas) return;
      const dt = Math.min(0.1, Math.max(0.004, (now - this.lastNow) * 0.001));
      this.lastNow = now;
      this.time += dt * (0.85 + this.energy * 1.45);
      this.resizeCounter = (this.resizeCounter + 1) & 15;
      if (this._needsSizeSync || this.resizeCounter === 0) this.syncCanvasSize();

      // Smoothly interpolate energy, pitch, blend factor, and palette colors
      this.energy += (this.targetEnergy - this.energy) * Math.min(1, dt * 10);
      this.f0Norm += (this.targetF0Norm - this.f0Norm) * Math.min(1, dt * 8);
      this.glitchBurst = Math.max(0, this.glitchBurst - dt * 2.2);
      this.blendAmount += (this.targetBlendAmount - this.blendAmount) * Math.min(1, dt * 5.5);

      const pal = getPalette(this.paletteKey);
      const colorRate = Math.min(1, dt * 5.5);
      this.r1 += (pal.c1[0] - this.r1) * colorRate;
      this.g1 += (pal.c1[1] - this.g1) * colorRate;
      this.b1 += (pal.c1[2] - this.b1) * colorRate;
      this.r2 += (pal.c2[0] - this.r2) * colorRate;
      this.g2 += (pal.c2[1] - this.g2) * colorRate;
      this.b2 += (pal.c2[2] - this.b2) * colorRate;
      this.r3 += (pal.c3[0] - this.r3) * colorRate;
      this.g3 += (pal.c3[1] - this.g3) * colorRate;
      this.b3 += (pal.c3[2] - this.b3) * colorRate;

      if (this.blendPaletteKey) {
        const bp = getPalette(this.blendPaletteKey);
        this.br1 += (bp.c1[0] - this.br1) * colorRate;
        this.bg1 += (bp.c1[1] - this.bg1) * colorRate;
        this.bb1 += (bp.c1[2] - this.bb1) * colorRate;
        this.br2 += (bp.c2[0] - this.br2) * colorRate;
        this.bg2 += (bp.c2[1] - this.bg2) * colorRate;
        this.bb2 += (bp.c2[2] - this.bb2) * colorRate;
      }

      const ctx = this.ctx;
      const w = Math.max(120, this.width || 360);
      const h = Math.max(120, this.height || 480);
      const dpr = this.dpr || 1;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const r1 = this.r1 | 0, g1 = this.g1 | 0, b1 = this.b1 | 0;
      const r2 = this.r2 | 0, g2 = this.g2 | 0, b2 = this.b2 | 0;
      const r3 = this.r3 | 0, g3 = this.g3 | 0, b3 = this.b3 | 0;
      const br1 = this.br1 | 0, bg1 = this.bg1 | 0, bb1 = this.bb1 | 0;
      const br2 = this.br2 | 0, bg2 = this.bg2 | 0, bb2 = this.bb2 | 0;

      // 1. Deep Obsidian Base + Ambient Breathing Gradient Wash
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#060a14';
      ctx.fillRect(0, 0, w, h);

      const cx1 = w * (0.48 + Math.sin(this.time * 0.55) * 0.16);
      const cy1 = h * (0.44 + Math.cos(this.time * 0.42) * 0.14);
      const rad1 = Math.max(w, h) * (0.62 + this.energy * 0.35);
      const bgGrad = ctx.createRadialGradient(cx1, cy1, 8, cx1, cy1, rad1);
      bgGrad.addColorStop(0, `rgba(${r1},${g1},${b1},${(0.24 + this.energy * 0.28).toFixed(3)})`);
      bgGrad.addColorStop(0.52, `rgba(${r2},${g2},${b2},${(0.11 + this.energy * 0.15).toFixed(3)})`);
      bgGrad.addColorStop(1, 'rgba(6,10,20,0)');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, w, h);

      // Visual Blend Layer when Vibe Back replies exist
      if (this.blendAmount > 0.02 && this.blendPaletteKey) {
        const cx2 = w * (0.52 - Math.sin(this.time * 0.48) * 0.22);
        const cy2 = h * (0.58 - Math.cos(this.time * 0.52) * 0.18);
        const rad2 = Math.max(w, h) * (0.58 + this.energy * 0.28);
        const blendGrad = ctx.createRadialGradient(cx2, cy2, 6, cx2, cy2, rad2);
        const bAlpha1 = (0.34 * this.blendAmount + this.energy * 0.18).toFixed(3);
        const bAlpha2 = (0.16 * this.blendAmount).toFixed(3);
        blendGrad.addColorStop(0, `rgba(${br1},${bg1},${bb1},${bAlpha1})`);
        blendGrad.addColorStop(0.55, `rgba(${br2},${bg2},${bb2},${bAlpha2})`);
        blendGrad.addColorStop(1, 'rgba(6,10,20,0)');
        ctx.globalCompositeOperation = 'screen';
        ctx.fillStyle = blendGrad;
        ctx.fillRect(0, 0, w, h);
        ctx.globalCompositeOperation = 'source-over';
      }

      // 2. Style-Specific Pooled Rendering
      if (this.style === 'aurora') {
        this.renderAurora(ctx, w, h, dt, r1, g1, b1, r2, g2, b2, r3, g3, b3, br1, bg1, bb1, br2, bg2, bb2);
      } else if (this.style === 'fireflies') {
        this.renderFireflies(ctx, w, h, dt, r1, g1, b1, r2, g2, b2, r3, g3, b3, br1, bg1, bb1, br2, bg2, bb2);
      } else {
        this.renderGlitchShards(ctx, w, h, dt, r1, g1, b1, r2, g2, b2, r3, g3, b3, br1, bg1, bb1, br2, bg2, bb2);
      }
    }

    renderAurora(ctx, w, h, dt, r1, g1, b1, r2, g2, b2, r3, g3, b3, br1, bg1, bb1, br2, bg2, bb2) {
      ctx.globalCompositeOperation = 'lighter';
      const amp = (18 + this.energy * 58) * (0.7 + this.f0Norm * 0.6);
      const ribbons = 4;

      for (let r = 0; r < ribbons; r++) {
        const useBlend = this.blendAmount > 0.05 && this.blendPaletteKey && r % 2 === 1;
        const rr = useBlend ? br1 : (r === 0 ? r1 : (r === 1 ? r2 : r3));
        const gg = useBlend ? bg1 : (r === 0 ? g1 : (r === 1 ? g2 : g3));
        const bb = useBlend ? bb1 : (r === 0 ? b1 : (r === 1 ? b2 : b3));
        const rrB = useBlend ? br2 : r2;
        const ggB = useBlend ? bg2 : g2;
        const bbB = useBlend ? bb2 : b2;

        const baseY = h * (0.28 + r * 0.14);
        const speed = this.time * (0.7 + r * 0.25);
        const bandH = h * (0.22 + this.energy * 0.18);
        const grad = ctx.createLinearGradient(0, baseY - bandH * 0.6, 0, baseY + bandH);
        const peakAlpha = ((0.18 + this.energy * 0.22) * (useBlend ? (0.55 + this.blendAmount * 0.45) : 1)).toFixed(3);
        grad.addColorStop(0, `rgba(${rr},${gg},${bb},0)`);
        grad.addColorStop(0.45, `rgba(${rr},${gg},${bb},${peakAlpha})`);
        grad.addColorStop(0.75, `rgba(${rrB},${ggB},${bbB},${(Number(peakAlpha) * 0.55).toFixed(3)})`);
        grad.addColorStop(1, `rgba(${rrB},${ggB},${bbB},0)`);

        ctx.beginPath();
        const segs = 10;
        for (let s = 0; s <= segs; s++) {
          const t = s / segs;
          const x = t * w;
          const wave =
            Math.sin(t * 4.2 + speed + r * 1.4) * amp +
            Math.cos(t * 7.1 - speed * 0.8 + r) * (amp * 0.35);
          const y = baseY + wave;
          if (s === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.lineTo(w, baseY + bandH);
        ctx.lineTo(0, baseY + bandH);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();
      }

      // Soft rising aurora motes from pooled particles
      const motes = 36;
      for (let i = 0; i < motes; i++) {
        this.py[i] -= dt * (0.04 + this.energy * 0.14) * (0.6 + (i % 3) * 0.3);
        this.px[i] += Math.sin(this.time + this.pPhase[i]) * dt * 0.025 + this.pvx[i] * dt;
        this.pvx[i] *= 0.94;
        this.pvy[i] *= 0.94;
        if (this.py[i] < -0.05) {
          this.py[i] = 1.05;
          this.px[i] = Math.random();
        }
        if (this.px[i] < 0) this.px[i] += 1;
        if (this.px[i] > 1) this.px[i] -= 1;

        const useBlend = this.blendAmount > 0.05 && this.blendPaletteKey && (i & 1) === 1;
        const cr = useBlend ? br1 : (this.pSlot[i] === 0 ? r1 : r3);
        const cg = useBlend ? bg1 : (this.pSlot[i] === 0 ? g1 : g3);
        const cb = useBlend ? bb1 : (this.pSlot[i] === 0 ? b1 : b3);
        const a = (0.28 + 0.42 * Math.abs(Math.sin(this.time * 1.6 + this.pPhase[i]))) * (0.6 + this.energy * 0.5);
        const rad = this.pSize[i] * (0.55 + this.energy * 0.5);
        ctx.fillStyle = `rgba(${cr},${cg},${cb},${Math.min(0.85, a).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(this.px[i] * w, this.py[i] * h, rad, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
    }

    renderFireflies(ctx, w, h, dt, r1, g1, b1, r2, g2, b2, r3, g3, b3, br1, bg1, bb1, br2, bg2, bb2) {
      ctx.globalCompositeOperation = 'lighter';
      const speedScale = 0.045 + this.energy * 0.16;

      for (let i = 0; i < this.poolSize; i++) {
        const ang = this.pAngle[i] + Math.sin(this.time * 0.9 + this.pPhase[i]) * 0.65;
        this.px[i] += (Math.cos(ang) * speedScale + this.pvx[i]) * dt;
        this.py[i] += (Math.sin(ang) * speedScale * 0.85 - 0.015 + this.pvy[i]) * dt;
        this.pvx[i] *= 0.92;
        this.pvy[i] *= 0.92;

        if (this.px[i] < -0.05) this.px[i] = 1.04;
        else if (this.px[i] > 1.05) this.px[i] = -0.04;
        if (this.py[i] < -0.05) this.py[i] = 1.04;
        else if (this.py[i] > 1.05) this.py[i] = -0.04;

        const isBlendOrb = this.blendAmount > 0.05 && this.blendPaletteKey && i % 5 < 2;
        const slot = this.pSlot[i];
        const cr = isBlendOrb ? (slot === 0 ? br1 : br2) : (slot === 0 ? r1 : (slot === 1 ? r2 : r3));
        const cg = isBlendOrb ? (slot === 0 ? bg1 : bg2) : (slot === 0 ? g1 : (slot === 1 ? g2 : g3));
        const cb = isBlendOrb ? (slot === 0 ? bb1 : bb2) : (slot === 0 ? b1 : (slot === 1 ? b2 : b3));

        const pulse = 0.45 + 0.55 * Math.sin(this.time * 2.4 + this.pPhase[i]);
        const x = this.px[i] * w;
        const y = this.py[i] * h;
        const coreR = Math.max(1.4, this.pSize[i] * (0.42 + this.energy * 0.45) * (0.75 + pulse * 0.4));
        const haloR = coreR * (3.2 + this.energy * 2.1);

        // Soft outer halo (no expensive shadowBlur)
        ctx.fillStyle = `rgba(${cr},${cg},${cb},${(0.11 + pulse * 0.16 + this.energy * 0.12).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x, y, haloR, 0, Math.PI * 2);
        ctx.fill();

        // Bright core orb
        ctx.fillStyle = `rgba(${Math.min(255, cr + 70)},${Math.min(255, cg + 70)},${Math.min(255, cb + 70)},${(0.55 + pulse * 0.42).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x, y, coreR, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
    }

    renderGlitchShards(ctx, w, h, dt, r1, g1, b1, r2, g2, b2, r3, g3, b3, br1, bg1, bb1, br2, bg2, bb2) {
      // Subtle cyber scan grid
      ctx.strokeStyle = `rgba(${r1},${g1},${b1},${(0.06 + this.energy * 0.08).toFixed(3)})`;
      ctx.lineWidth = 1;
      const step = 36;
      const yShift = (this.time * 24) % step;
      ctx.beginPath();
      for (let y = yShift; y < h; y += step) {
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
      }
      ctx.stroke();

      ctx.globalCompositeOperation = 'lighter';
      const velScale = 0.09 + this.energy * 0.34 + this.glitchBurst * 0.25;

      for (let i = 0; i < this.poolSize; i++) {
        this.px[i] += (this.pvx[i] * 2.2 + Math.cos(this.pPhase[i]) * velScale * 0.35) * dt;
        this.py[i] += (this.pvy[i] * 2.2 - velScale * 0.55) * dt;
        this.pAngle[i] += this.pSpin[i] * dt * (1 + this.energy * 2.0);
        this.pvx[i] *= 0.94;
        this.pvy[i] *= 0.94;

        if (this.py[i] < -0.08) {
          this.py[i] = 1.08;
          this.px[i] = Math.random();
        }
        if (this.px[i] < -0.08) this.px[i] = 1.08;
        else if (this.px[i] > 1.08) this.px[i] = -0.08;

        const isBlend = this.blendAmount > 0.05 && this.blendPaletteKey && (i & 1) === 1;
        const slot = this.pSlot[i];
        const cr = isBlend ? (slot === 0 ? br1 : br2) : (slot === 0 ? r1 : (slot === 1 ? r2 : r3));
        const cg = isBlend ? (slot === 0 ? bg1 : bg2) : (slot === 0 ? g1 : (slot === 1 ? g2 : g3));
        const cb = isBlend ? (slot === 0 ? bb1 : bb2) : (slot === 0 ? b1 : (slot === 1 ? b2 : b3));

        const x = this.px[i] * w;
        const y = this.py[i] * h;
        const sz = (this.pSize[i] * 2.2 + 4) * (0.7 + this.energy * 0.65);
        const a = this.pAngle[i];
        const ca = Math.cos(a);
        const sa = Math.sin(a);

        // Draw angular crystal shard triangle using scalar math (0 array allocs)
        const x0 = x + ca * sz;
        const y0 = y + sa * sz;
        const x1 = x + (-ca * 0.6 - sa * 0.55) * sz;
        const y1 = y + (-sa * 0.6 + ca * 0.55) * sz;
        const x2 = x + (-ca * 0.4 + sa * 0.72) * sz * 0.8;
        const y2 = y + (-sa * 0.4 - ca * 0.72) * sz * 0.8;

        const alpha = 0.24 + 0.36 * (0.5 + 0.5 * Math.sin(this.time * 3 + this.pPhase[i])) + this.energy * 0.22;
        ctx.fillStyle = `rgba(${cr},${cg},${cb},${Math.min(0.88, alpha).toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.closePath();
        ctx.fill();
      }

      // Chromatic horizontal glitch slices on voice energy surges
      if (this.energy > 0.36 || this.glitchBurst > 0.12) {
        const slices = this.glitchBurst > 0.25 ? 5 : 2;
        for (let s = 0; s < slices; s++) {
          const sy = ((Math.sin(this.time * 19.3 + s * 4.7) * 0.5 + 0.5) * h) | 0;
          const sh = 2 + ((s * 3 + this.energy * 8) | 0);
          const useBlendSlice = this.blendAmount > 0.05 && this.blendPaletteKey && s % 2 === 1;
          ctx.fillStyle = useBlendSlice
            ? `rgba(${br1},${bg1},${bb1},0.28)`
            : `rgba(${r2},${g2},${b2},0.24)`;
          ctx.fillRect(0, sy, w, sh);
        }
      }
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  function buildMoodRadialBackground(paletteKey, blendPaletteKey = null) {
    const pal = getPalette(paletteKey || 'chill');
    const [r1, g1, b1] = pal.c1;
    const [r2, g2, b2] = pal.c2;
    if (blendPaletteKey) {
      const bp = getPalette(blendPaletteKey);
      const [br1, bg1, bb1] = bp.c1;
      return `radial-gradient(circle at 38% 36%, rgba(${r1},${g1},${b1},0.34) 0%, rgba(${br1},${bg1},${bb1},0.22) 48%, #060a14 92%)`;
    }
    return `radial-gradient(circle at 50% 42%, rgba(${r1},${g1},${b1},0.36) 0%, rgba(${r2},${g2},${b2},0.18) 48%, #060a14 92%)`;
  }

  function getMoodDedupeSignature(moodDoc) {
    if (!moodDoc || typeof moodDoc !== 'object') return null;
    const userId = String(moodDoc.userId || moodDoc.uid || moodDoc.username || '').trim();
    const paletteId = String(moodDoc.paletteId || moodDoc.palette || 'chill').trim().toLowerCase();
    const moodName = String(
      moodDoc.moodName || moodDoc.particleStyle || getPalette(paletteId).label || ''
    ).trim().toLowerCase();
    const durationSec = Math.round(Number(moodDoc.durationSec || 0));
    const createdAtMs = Number(moodDoc.createdAtMs || 0);
    const roundedBucket = createdAtMs > 0 ? Math.round(createdAtMs / 5000) : 0;
    return {
      baseKey: `${userId}|${paletteId}|${moodName}|${durationSec}`,
      roundedKey: `${userId}|${paletteId}|${moodName}|${durationSec}|${roundedBucket}`,
      createdAtMs
    };
  }

  function mergeMoodRecord(existing, incoming) {
    if (!existing) return incoming;
    if (!incoming) return existing;
    const existingReplies = Array.isArray(existing.vibeReplies) ? existing.vibeReplies : [];
    const incomingReplies = Array.isArray(incoming.vibeReplies) ? incoming.vibeReplies : [];
    const existingTimeline = Array.isArray(existing.moodTimeline) ? existing.moodTimeline : [];
    const incomingTimeline = Array.isArray(incoming.moodTimeline) ? incoming.moodTimeline : [];
    return {
      ...existing,
      ...incoming,
      statusId: existing.statusId || incoming.statusId || existing.id || incoming.id,
      id: existing.id || incoming.id || existing.statusId || incoming.statusId,
      audioUrl: incoming.audioUrl || existing.audioUrl || '',
      caption: incoming.caption || existing.caption || '',
      vibeReplies: incomingReplies.length >= existingReplies.length ? incomingReplies : existingReplies,
      moodTimeline: incomingTimeline.length >= existingTimeline.length ? incomingTimeline : existingTimeline,
      createdAtMs: Math.max(Number(existing.createdAtMs || 0), Number(incoming.createdAtMs || 0)) || existing.createdAtMs || incoming.createdAtMs
    };
  }

  function dedupeMoodStatuses(list) {
    if (!Array.isArray(list) || list.length === 0) return [];
    const now = Date.now();
    const byId = new Map();
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (!item || typeof item !== 'object') continue;
      if (item.expiresAtMs && item.expiresAtMs <= now) continue;
      const id = String(item.statusId || item.id || '').trim();
      if (!id) continue;
      const normalized = item.statusId && item.id ? item : { ...item, statusId: id, id };
      byId.set(id, mergeMoodRecord(byId.get(id), normalized));
    }

    const sorted = Array.from(byId.values()).sort(
      (a, b) => Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0)
    );

    const accepted = [];
    const seenByBaseSig = new Map();
    const seenRoundedKeys = new Set();

    for (let i = 0; i < sorted.length; i++) {
      const item = sorted[i];
      const sig = getMoodDedupeSignature(item);
      if (!sig) {
        accepted.push(item);
        continue;
      }
      const bucketList = seenByBaseSig.get(sig.baseKey);
      let dupIdx = -1;
      if (seenRoundedKeys.has(sig.roundedKey) && bucketList) {
        dupIdx = bucketList[0].idx;
      } else if (bucketList) {
        for (let j = 0; j < bucketList.length; j++) {
          const entry = bucketList[j];
          if (
            sig.createdAtMs > 0 &&
            entry.createdAtMs > 0 &&
            Math.abs(entry.createdAtMs - sig.createdAtMs) <= 5000
          ) {
            dupIdx = entry.idx;
            break;
          }
        }
      }
      if (dupIdx >= 0) {
        accepted[dupIdx] = mergeMoodRecord(accepted[dupIdx], item);
      } else {
        const idx = accepted.length;
        accepted.push(item);
        seenRoundedKeys.add(sig.roundedKey);
        if (!bucketList) {
          seenByBaseSig.set(sig.baseKey, [{ idx, createdAtMs: sig.createdAtMs }]);
        } else {
          bucketList.push({ idx, createdAtMs: sig.createdAtMs });
        }
      }
    }
    return accepted;
  }

  // ===========================================================================
  // 3. MOOD RIPPLE ENGINE SINGLETON
  // ===========================================================================
  class NexMoodRippleEngine {
    constructor() {
      this.analyzer = new VoiceMoodAnalyzer(2048);
      this.composerModal = null;
      this.playerModal = null;
      this.composerRenderer = null;
      this.activeAudioCtx = null;
      this.micStream = null;
      this.mediaRecorder = null;
      this.recordedChunks = [];
      this.recordedBlob = null;
      this.recordedUrl = null;
      this.previewAudioEl = null;
      this.composerTimerId = null;
      this.composerState = 'idle'; // 'idle' | 'recording' | 'preview' | 'publishing'
      this.selectedStyle = 'aurora';
      this.dominantPalette = 'chill';
      this.moodTimeline = [];
      this.moodCounts = { hype: 0, chill: 0, electric: 0, warm: 0 };
      this.f0Accum = 0;
      this.f0Count = 0;
      this.peakRms = 0;
      this.recordDuration = 0;
      this.lastTimelineSampleAt = 0;
      this.cachedMoods = this.loadLocalCache();
      this.snapshotUnsub = null;
      this.stripContainer = null;
      this._stripUpdatedBound = false;

      this.injectStyles();
      this.bindStripEventListener();
      this.initRealtimeListener();
    }

    get PALETTES() {
      return PALETTES;
    }

    get STYLES() {
      return STYLES;
    }

    ensureAudioContext() {
      if (!this.activeAudioCtx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          try {
            this.activeAudioCtx = new AudioCtx({ latencyHint: 'interactive' });
          } catch (_) {
            this.activeAudioCtx = new AudioCtx();
          }
        }
      }
      if (this.activeAudioCtx && this.activeAudioCtx.state === 'suspended') {
        this.activeAudioCtx.resume().catch(() => {});
      }
      return this.activeAudioCtx;
    }

    async ensureAudioContextReady() {
      const ctx = this.ensureAudioContext();
      if (ctx && ctx.state === 'suspended') {
        try {
          await ctx.resume();
        } catch (_) {}
      }
      return ctx;
    }

    _encodeWavFromFloat32(samples, sampleRate = 22050) {
      const length = samples.length;
      const buffer = new ArrayBuffer(44 + length * 2);
      const view = new DataView(buffer);
      const writeStr = (offset, str) => {
        for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
      };
      writeStr(0, 'RIFF');
      view.setUint32(4, 36 + length * 2, true);
      writeStr(8, 'WAVE');
      writeStr(12, 'fmt ');
      view.setUint32(16, 16, true);
      view.setUint16(20, 1, true);
      view.setUint16(22, 1, true);
      view.setUint32(24, sampleRate, true);
      view.setUint32(28, sampleRate * 2, true);
      view.setUint16(32, 2, true);
      view.setUint16(34, 16, true);
      writeStr(36, 'data');
      view.setUint32(40, length * 2, true);
      let offset = 44;
      for (let i = 0; i < length; i++) {
        const clamped = Math.max(-1, Math.min(1, samples[i]));
        view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7FFF, true);
        offset += 2;
      }
      return new Blob([view], { type: 'audio/wav' });
    }

    generateSynthMoodRecording(presetKey = null) {
      this.stopComposerRecording();
      const targetKey = PALETTES[presetKey] ? presetKey : (this.dominantPalette || 'chill');
      const chordMap = {
        chill: [174.61, 220.0, 261.63, 329.63],
        warm: [196.0, 246.94, 293.66, 392.0],
        electric: [220.0, 277.18, 329.63, 440.0],
        hype: [261.63, 329.63, 392.0, 523.25]
      };
      const freqs = chordMap[targetKey] || chordMap.chill;
      const sampleRate = 22050;
      const durationSec = 6;
      const totalSamples = sampleRate * durationSec;
      const samples = new Float32Array(totalSamples);
      for (let i = 0; i < totalSamples; i++) {
        const t = i / sampleRate;
        const env = Math.min(1, t / 0.35) * Math.min(1, (durationSec - t) / 0.45);
        const pulse = 0.65 + 0.35 * Math.sin(2 * Math.PI * (targetKey === 'hype' ? 2.0 : 1.0) * t);
        let val = 0;
        for (let c = 0; c < freqs.length; c++) {
          val += Math.sin(2 * Math.PI * freqs[c] * t) * (c === 0 ? 0.24 : 0.14);
        }
        val += Math.sin(2 * Math.PI * (freqs[2] * 2) * t) * Math.max(0, Math.sin(Math.PI * t * 2)) * 0.08;
        samples[i] = Math.max(-0.92, Math.min(0.92, val * env * pulse));
      }

      this.recordedBlob = this._encodeWavFromFloat32(samples, sampleRate);
      if (this.recordedUrl) {
        try { URL.revokeObjectURL(this.recordedUrl); } catch (_) {}
      }
      this.recordedUrl = URL.createObjectURL(this.recordedBlob);
      this.recordDuration = durationSec;
      this.dominantPalette = targetKey;
      this.moodCounts = { hype: 0, chill: 0, electric: 0, warm: 0, [targetKey]: 12 };
      this.f0Accum = freqs[0] * 10;
      this.f0Count = 10;
      this.peakRms = 0.34;
      this.moodTimeline = [];
      for (let s = 0; s < durationSec * 2; s++) {
        const tm = Number((s * 0.5).toFixed(1));
        this.moodTimeline.push({
          t: tm,
          mood: targetKey,
          rms: Number((0.18 + 0.12 * Math.abs(Math.sin(s * 0.7))).toFixed(3)),
          f0: Math.round(freqs[0])
        });
      }
      this.composerState = 'preview';
      if (this.composerRenderer) {
        this.composerRenderer.setPalette(targetKey);
        this.composerRenderer.setVoiceMetrics(0.55, freqs[0], 0.4);
        this.composerRenderer.triggerBurst(0.7);
      }
      this.updateComposerBadge(targetKey, freqs[0], 0.55);
      this.updateComposerUI();
      notify(`Synth ${getPalette(targetKey).label} Aura ready — preview or post now!`, 'success');
    }

    injectStyles() {
      if (document.getElementById('nexMoodRippleStyles')) return;
      const style = document.createElement('style');
      style.id = 'nexMoodRippleStyles';
      style.textContent = `
        .nex-mood-modal-backdrop {
          position: fixed;
          inset: 0;
          z-index: 100100;
          background: rgba(3, 6, 14, 0.92);
          backdrop-filter: blur(18px);
          -webkit-backdrop-filter: blur(18px);
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 12px;
          box-sizing: border-box;
          overflow: hidden;
        }
        .nex-mood-modal-backdrop.open,
        .nex-mood-modal-backdrop[style*="display: flex"],
        .nex-mood-modal-backdrop[style*="display:flex"] {
          display: flex !important;
          visibility: visible !important;
          pointer-events: auto !important;
        }
        .nex-mood-composer-shell {
          position: relative;
          width: 100%;
          max-width: 420px;
          height: min(680px, calc(100vh - 24px));
          height: min(680px, calc(100dvh - 24px));
          border-radius: 24px;
          overflow: hidden;
          border: 1px solid rgba(255, 255, 255, 0.16);
          box-shadow: 0 28px 80px rgba(0, 0, 0, 0.85);
          background: #060a14;
          display: flex;
          flex-direction: column;
          box-sizing: border-box;
        }
        .nex-mood-composer-shell.open,
        .nex-mood-player-shell.open {
          display: flex !important;
          flex-direction: column !important;
          visibility: visible !important;
          opacity: 1 !important;
          pointer-events: auto !important;
        }
        .nex-mood-bg-canvas {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
          display: block !important;
          visibility: visible !important;
          opacity: 1 !important;
          transform: translateZ(0);
          z-index: 1;
          pointer-events: none;
        }
        html.nex-low-end .nex-mood-modal-backdrop,
        body.nex-low-end .nex-mood-modal-backdrop {
          backdrop-filter: none !important;
          -webkit-backdrop-filter: none !important;
          background: rgba(3, 6, 14, 0.96) !important;
        }
        html.nex-low-end .nex-mood-brand-pill,
        body.nex-low-end .nex-mood-brand-pill,
        html.nex-low-end .nex-mood-composer-shell,
        body.nex-low-end .nex-mood-composer-shell,
        html.nex-low-end .nex-mood-player-shell,
        body.nex-low-end .nex-mood-player-shell,
        html.nex-low-end .nex-mood-card,
        body.nex-low-end .nex-mood-card {
          backdrop-filter: none !important;
          -webkit-backdrop-filter: none !important;
          box-shadow: none !important;
        }
        html.nex-low-end .nex-mood-record-orb,
        body.nex-low-end .nex-mood-record-orb,
        html.nex-low-end .nex-mood-record-orb.recording,
        body.nex-low-end .nex-mood-record-orb.recording,
        html.nex-low-end .nex-mood-vibe-back-btn,
        body.nex-low-end .nex-mood-vibe-back-btn,
        html.nex-low-end .nex-mood-vibe-back-btn.recording,
        body.nex-low-end .nex-mood-vibe-back-btn.recording,
        html.nex-low-end .nex-mood-play-orb,
        body.nex-low-end .nex-mood-play-orb,
        html.nex-low-end .nex-mood-strip-card,
        body.nex-low-end .nex-mood-strip-card,
        html.nex-low-end .nex-mood-btn-primary,
        body.nex-low-end .nex-mood-btn-primary {
          animation: none !important;
          box-shadow: none !important;
          transition: none !important;
        }
        .nex-mood-ui-layer {
          position: relative;
          z-index: 2;
          flex: 1 1 auto;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          padding: 16px;
          box-sizing: border-box;
          min-height: 0;
          background: linear-gradient(180deg, rgba(6,10,20,0.62) 0%, rgba(6,10,20,0.08) 38%, rgba(6,10,20,0.78) 100%);
        }
        .nex-mood-topbar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          flex-wrap: nowrap;
        }
        .nex-mood-brand-pill {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          padding: 6px 12px;
          border-radius: 999px;
          background: rgba(9, 14, 26, 0.72);
          border: 1px solid rgba(255, 255, 255, 0.16);
          color: #f8fafc;
          font-size: 12px;
          font-weight: 800;
          letter-spacing: 0.4px;
          backdrop-filter: blur(10px);
          white-space: nowrap;
        }
        .nex-mood-close-btn {
          width: 38px;
          height: 38px;
          min-width: 38px;
          border-radius: 50%;
          border: 1px solid rgba(255, 255, 255, 0.2);
          background: rgba(9, 14, 26, 0.72);
          color: #f8fafc;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          font-size: 15px;
        }
        .nex-mood-telemetry-row {
          display: flex;
          align-items: center;
          justify-content: center;
          flex-wrap: wrap;
          gap: 8px;
          margin-top: 10px;
        }
        .nex-mood-badge-live {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 5px 12px;
          border-radius: 999px;
          font-size: 12px;
          font-weight: 800;
          color: #ffffff;
          background: rgba(0, 242, 254, 0.2);
          border: 1px solid rgba(0, 242, 254, 0.5);
          text-transform: uppercase;
          letter-spacing: 0.6px;
          transition: background 0.25s ease, border-color 0.25s ease;
        }
        .nex-mood-metric-chip {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          padding: 5px 10px;
          border-radius: 999px;
          background: rgba(9, 14, 26, 0.68);
          border: 1px solid rgba(255, 255, 255, 0.14);
          color: #cbd5e1;
          font-family: 'JetBrains Mono', monospace;
          font-size: 11px;
          font-weight: 700;
        }
        .nex-mood-center-stage {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          text-align: center;
          gap: 12px;
          margin: auto 0;
          padding: 8px 0;
        }
        .nex-mood-record-orb {
          position: relative;
          width: 88px;
          height: 88px;
          border-radius: 50%;
          border: 2.5px solid rgba(255, 255, 255, 0.85);
          background: rgba(9, 14, 26, 0.65);
          color: #ffffff;
          font-size: 28px;
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          box-shadow: 0 0 32px rgba(0, 242, 254, 0.45);
          transition: transform 0.2s ease, box-shadow 0.2s ease, border-color 0.2s ease;
        }
        .nex-mood-record-orb:hover {
          transform: scale(1.06);
        }
        .nex-mood-record-orb.recording {
          border-color: #ff1e8a;
          color: #ff5e1a;
          box-shadow: 0 0 38px rgba(255, 30, 138, 0.72);
          animation: nexMoodOrbPulse 1.1s infinite ease-in-out;
        }
        @keyframes nexMoodOrbPulse {
          0%, 100% { transform: scale(1); }
          50% { transform: scale(1.08); }
        }
        .nex-mood-timer-readout {
          font-family: 'JetBrains Mono', monospace;
          font-size: 18px;
          font-weight: 800;
          color: #ffffff;
          text-shadow: 0 2px 10px rgba(0,0,0,0.8);
        }
        .nex-mood-hint-copy {
          font-size: 12.5px;
          color: #e2e8f0;
          max-width: 280px;
          line-height: 1.4;
          text-shadow: 0 1px 6px rgba(0,0,0,0.8);
        }
        .nex-mood-bottom-dock {
          display: flex;
          flex-direction: column;
          gap: 10px;
        }
        .nex-mood-style-row {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 7px;
        }
        .nex-mood-style-pill {
          min-height: 40px;
          padding: 7px 8px;
          border-radius: 12px;
          border: 1px solid rgba(255, 255, 255, 0.16);
          background: rgba(9, 14, 26, 0.74);
          color: #cbd5e1;
          font-size: 11.5px;
          font-weight: 700;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 5px;
          cursor: pointer;
          white-space: nowrap;
        }
        .nex-mood-style-pill.active {
          border-color: #00f2fe;
          background: rgba(0, 242, 254, 0.18);
          color: #ffffff;
          box-shadow: 0 0 14px rgba(0, 242, 254, 0.28);
        }
        .nex-mood-caption-input {
          width: 100%;
          box-sizing: border-box;
          background: rgba(9, 14, 26, 0.78);
          border: 1px solid rgba(255, 255, 255, 0.18);
          border-radius: 12px;
          padding: 10px 13px;
          color: #ffffff;
          font-size: 13px;
          outline: none;
        }
        .nex-mood-caption-input::placeholder {
          color: rgba(203, 213, 225, 0.65);
        }
        .nex-mood-actions-row {
          display: flex;
          align-items: center;
          gap: 8px;
        }
        .nex-mood-btn-secondary {
          flex: 0 0 auto;
          min-height: 44px;
          padding: 0 14px;
          border-radius: 12px;
          border: 1px solid rgba(255, 255, 255, 0.18);
          background: rgba(15, 23, 42, 0.85);
          color: #e2e8f0;
          font-size: 12.5px;
          font-weight: 700;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
          cursor: pointer;
        }
        .nex-mood-btn-primary {
          flex: 1 1 auto;
          min-height: 44px;
          padding: 0 16px;
          border-radius: 12px;
          border: none;
          background: linear-gradient(135deg, #00f2fe, #00ff88);
          color: #041019;
          font-size: 13.5px;
          font-weight: 800;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 7px;
          cursor: pointer;
          box-shadow: 0 8px 24px rgba(0, 242, 254, 0.35);
        }
        .nex-mood-btn-primary:disabled {
          opacity: 0.45;
          cursor: not-allowed;
        }

        /* Full-Bleed Status Player Card */
        .nex-mood-card {
          position: relative;
          width: 100%;
          height: 100%;
          min-height: 420px;
          border-radius: 20px;
          overflow: hidden;
          background: #060a14;
          border: 1px solid rgba(255, 255, 255, 0.14);
          box-sizing: border-box;
          display: flex;
          flex-direction: column;
        }
        .nex-mood-card.in-viewer {
          border-radius: 0;
          border: none;
          min-height: 100%;
        }
        .nex-mood-card-ui {
          position: relative;
          z-index: 4;
          flex: 1 1 auto;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          padding: 16px;
          box-sizing: border-box;
          min-height: 0;
          background: linear-gradient(180deg, rgba(6,10,20,0.58) 0%, rgba(6,10,20,0.06) 38%, rgba(6,10,20,0.82) 100%);
        }
        .nex-mood-card.in-viewer .nex-mood-card-ui {
          padding-top: 76px;
          padding-bottom: 132px;
        }
        .nex-mood-card-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          min-width: 0;
        }
        .nex-mood-player-shell .nex-mood-card-header {
          padding-right: 48px;
          box-sizing: border-box;
        }
        .nex-mood-creator-meta {
          display: flex;
          align-items: center;
          gap: 9px;
          min-width: 0;
          flex: 1 1 auto;
        }
        .nex-mood-creator-avatar {
          width: 38px;
          height: 38px;
          border-radius: 50%;
          object-fit: cover;
          border: 2px solid #00f2fe;
          flex-shrink: 0;
        }
        .nex-mood-creator-name {
          color: #ffffff;
          font-size: 13.5px;
          font-weight: 800;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .nex-mood-creator-sub {
          color: #cbd5e1;
          font-size: 11px;
          font-weight: 600;
        }
        .nex-mood-card-chips {
          display: flex;
          align-items: center;
          gap: 6px;
          flex-wrap: wrap;
          justify-content: flex-end;
          flex-shrink: 0;
        }
        .nex-mood-chip {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          padding: 4px 10px;
          border-radius: 999px;
          font-size: 11px;
          font-weight: 800;
          color: #ffffff;
          background: rgba(9, 14, 26, 0.72);
          border: 1px solid rgba(255, 255, 255, 0.18);
          white-space: nowrap;
        }
        .nex-mood-card-center {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 12px;
          margin: auto 0;
          text-align: center;
        }
        .nex-mood-play-orb {
          width: 78px;
          height: 78px;
          border-radius: 50%;
          border: 2px solid rgba(255, 255, 255, 0.85);
          background: rgba(9, 14, 26, 0.65);
          color: #ffffff;
          font-size: 24px;
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          box-shadow: 0 0 28px rgba(0, 242, 254, 0.45);
          transition: transform 0.2s ease;
        }
        .nex-mood-play-orb:hover {
          transform: scale(1.06);
        }
        .nex-mood-card-progress-wrap {
          width: min(260px, 82%);
          height: 5px;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.18);
          overflow: hidden;
        }
        .nex-mood-card-progress-fill {
          width: 0%;
          height: 100%;
          border-radius: 999px;
          background: linear-gradient(90deg, #00f2fe, #00ff88);
          transition: width 0.1s linear;
        }
        .nex-mood-card-caption {
          max-width: 320px;
          color: #f8fafc;
          font-size: 14px;
          font-weight: 600;
          line-height: 1.4;
          text-shadow: 0 2px 10px rgba(0,0,0,0.85);
          word-break: break-word;
        }
        .nex-mood-card-footer {
          display: flex;
          flex-direction: column;
          gap: 9px;
        }
        .nex-mood-vibe-replies-row {
          display: flex;
          align-items: center;
          gap: 6px;
          overflow-x: auto;
          padding-bottom: 2px;
          scrollbar-width: none;
        }
        .nex-mood-vibe-replies-row::-webkit-scrollbar {
          display: none;
        }
        .nex-mood-reply-chip {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 5px 10px;
          border-radius: 999px;
          background: rgba(9, 14, 26, 0.78);
          border: 1px solid rgba(255, 255, 255, 0.2);
          color: #f8fafc;
          font-size: 11px;
          font-weight: 700;
          white-space: nowrap;
          flex-shrink: 0;
          cursor: pointer;
        }
        .nex-mood-reply-chip.playing {
          border-color: #00ff88;
          box-shadow: 0 0 12px rgba(0, 255, 136, 0.45);
        }
        .nex-mood-reply-dot {
          width: 9px;
          height: 9px;
          border-radius: 50%;
          flex-shrink: 0;
        }
        .nex-mood-vibe-back-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          flex-wrap: wrap;
        }
        .nex-mood-vibe-back-btn {
          min-height: 42px;
          padding: 8px 16px;
          border-radius: 999px;
          border: 1px solid rgba(0, 242, 254, 0.55);
          background: linear-gradient(135deg, rgba(168, 85, 247, 0.35), rgba(0, 242, 254, 0.32));
          color: #ffffff;
          font-size: 12.5px;
          font-weight: 800;
          display: inline-flex;
          align-items: center;
          gap: 7px;
          cursor: pointer;
          box-shadow: 0 6px 20px rgba(0, 242, 254, 0.25);
        }
        .nex-mood-vibe-back-btn.recording {
          border-color: #ff1e8a;
          background: linear-gradient(135deg, rgba(255, 94, 26, 0.55), rgba(255, 30, 138, 0.55));
        }
        .nex-mood-blend-status {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 5px 11px;
          border-radius: 999px;
          background: rgba(9, 14, 26, 0.72);
          border: 1px solid rgba(255, 255, 255, 0.14);
          color: #cbd5e1;
          font-size: 11px;
          font-weight: 700;
        }
        .nex-mood-player-shell {
          position: relative;
          width: 100%;
          max-width: 420px;
          height: min(680px, calc(100vh - 24px));
          height: min(680px, calc(100dvh - 24px));
          border-radius: 24px;
          overflow: hidden;
          box-shadow: 0 28px 80px rgba(0, 0, 0, 0.88);
        }
        .nex-mood-player-close-float {
          position: absolute;
          top: 14px;
          right: 14px;
          z-index: 20;
        }
        .nex-mood-updates-strip {
          display: flex;
          align-items: center;
          gap: 10px;
          overflow-x: auto;
          padding: 10px 4px 4px 4px;
          scrollbar-width: none;
          max-width: 100%;
          box-sizing: border-box;
        }
        .nex-mood-updates-strip::-webkit-scrollbar {
          display: none;
        }
        .nex-mood-strip-card {
          position: relative;
          flex: 0 0 auto;
          width: 112px;
          height: 142px;
          border-radius: 16px;
          overflow: hidden;
          border: 1.5px solid rgba(0, 242, 254, 0.4);
          background: #09111e;
          cursor: pointer;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          padding: 9px;
          box-sizing: border-box;
          transition: transform 0.18s ease, box-shadow 0.18s ease;
        }
        .nex-mood-strip-card:hover {
          transform: translateY(-2px);
          box-shadow: 0 10px 24px rgba(0, 242, 254, 0.25);
        }
        .nex-mood-strip-aura-bg {
          position: absolute;
          inset: 0;
          opacity: 0.48;
          pointer-events: none;
        }
        .nex-mood-strip-top {
          position: relative;
          z-index: 2;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 4px;
        }
        .nex-mood-strip-avatar {
          width: 30px;
          height: 30px;
          border-radius: 50%;
          object-fit: cover;
          border: 2px solid #ffffff;
        }
        .nex-mood-strip-badge {
          font-size: 9.5px;
          font-weight: 800;
          padding: 2px 6px;
          border-radius: 999px;
          background: rgba(6, 10, 20, 0.78);
          color: #ffffff;
          text-transform: uppercase;
        }
        .nex-mood-strip-bottom {
          position: relative;
          z-index: 2;
          display: flex;
          flex-direction: column;
          gap: 2px;
        }
        .nex-mood-strip-name {
          font-size: 11.5px;
          font-weight: 800;
          color: #ffffff;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          text-shadow: 0 1px 4px rgba(0,0,0,0.85);
        }
        .nex-mood-strip-sub {
          font-size: 10px;
          color: #e2e8f0;
          opacity: 0.9;
        }
        #statusViewerAudioStage.nex-mood-stage-active {
          z-index: 45 !important;
          padding: 0 !important;
        }
        #statusViewerMoodRippleMount {
          width: 100%;
          height: 100%;
          display: flex;
          align-items: stretch;
          justify-content: center;
        }
      `;
      document.head.appendChild(style);
    }

    resolveCanonicalStripContainer(preferredContainer = null) {
      if (typeof document === 'undefined') return null;
      const canonical = document.getElementById('nexMoodRippleStrip');
      const legacyFeedStrip = document.getElementById('nexMoodRippleFeedStrip');
      if (legacyFeedStrip && legacyFeedStrip !== canonical) {
        legacyFeedStrip.remove();
      }
      let resolved = preferredContainer;
      if (typeof resolved === 'string') {
        const cleanId = resolved.trim().replace(/^#/, '');
        resolved = cleanId ? document.getElementById(cleanId) : null;
      }
      if (resolved && resolved.nodeType === 1 && resolved.id !== 'nexMoodRippleFeedStrip') {
        return resolved;
      }
      return canonical && canonical.nodeType === 1 ? canonical : null;
    }

    bindStripEventListener() {
      if (this._stripUpdatedBound || typeof window === 'undefined') return;
      this._stripUpdatedBound = true;
      window.addEventListener(EVENT_UPDATED, () => {
        const preferred = this.stripContainer && this.stripContainer.isConnected ? this.stripContainer : null;
        const target = this.resolveCanonicalStripContainer(preferred);
        if (target && target.isConnected) {
          this.renderUpdatesStrip(target);
        }
      });
    }

    // -------------------------------------------------------------------------
    // LOCAL STORAGE CACHE + FIRESTORE SYNC (`status_moods/{statusId}`)
    // -------------------------------------------------------------------------
    loadLocalCache() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        if (!Array.isArray(parsed)) return [];
        return dedupeMoodStatuses(parsed);
      } catch (_) {
        return [];
      }
    }

    saveLocalCache(list) {
      const cleaned = dedupeMoodStatuses(Array.isArray(list) ? list : this.cachedMoods).slice(0, 24);
      this.cachedMoods = cleaned;
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(cleaned));
      } catch (_) {
        // Trim inline DataURL audio if localStorage quota is tight
        try {
          const compact = cleaned.map((m) => ({
            ...m,
            audioUrl: m.audioUrl && m.audioUrl.length > 180000 ? '' : m.audioUrl
          }));
          localStorage.setItem(STORAGE_KEY, JSON.stringify(compact));
        } catch (__) {}
      }
    }

    upsertCachedMood(moodDoc) {
      if (!moodDoc || !(moodDoc.statusId || moodDoc.id)) return;
      const merged = dedupeMoodStatuses([moodDoc, ...this.getCachedMoodStatuses()]);
      this.saveLocalCache(merged);
      window.dispatchEvent(new CustomEvent(EVENT_UPDATED, { detail: { moodDoc } }));
    }

    getCachedMoodStatuses() {
      return dedupeMoodStatuses(this.cachedMoods);
    }

    initRealtimeListener() {
      const tryAttach = () => {
        if (this.snapshotUnsub) return;
        const { db, collection, query, orderBy, limit, onSnapshot } = getFirestoreApi();
        if (!db || !collection || !onSnapshot) return;
        try {
          const q = query && orderBy && limit
            ? query(collection(db, 'status_moods'), orderBy('createdAtMs', 'desc'), limit(25))
            : collection(db, 'status_moods');
          this.snapshotUnsub = onSnapshot(
            q,
            (snap) => {
              const now = Date.now();
              const incoming = [];
              snap.forEach((d) => {
                const data = d.data();
                if (!data) return;
                const exp = data.expiresAtMs || (data.createdAtMs ? data.createdAtMs + 86400000 : now + 86400000);
                if (exp > now) {
                  incoming.push({ ...data, statusId: data.statusId || d.id, id: d.id });
                }
              });
              this.mergeAndNotify(incoming);
            },
            () => {
              // Silent fallback when rules restrict collection read before deploy
            }
          );
        } catch (_) {}
      };
      tryAttach();
      if (!this.snapshotUnsub) {
        setTimeout(tryAttach, 2200);
      }
    }

    mergeAndNotify(incomingList) {
      if (!Array.isArray(incomingList)) return;
      const merged = dedupeMoodStatuses([...this.getCachedMoodStatuses(), ...incomingList]);
      this.saveLocalCache(merged);
      const preferred = this.stripContainer && this.stripContainer.isConnected ? this.stripContainer : null;
      const target = this.resolveCanonicalStripContainer(preferred);
      if (target && target.isConnected) {
        this.renderUpdatesStrip(target);
      }
    }

    async fetchMoodStatuses() {
      const { db, collection, query, orderBy, limit, getDocs } = getFirestoreApi();
      if (db && collection && getDocs) {
        try {
          const q = query && orderBy && limit
            ? query(collection(db, 'status_moods'), orderBy('createdAtMs', 'desc'), limit(25))
            : collection(db, 'status_moods');
          const snap = await getDocs(q);
          const list = [];
          const now = Date.now();
          snap.forEach((d) => {
            const data = d.data();
            if (data && (!data.expiresAtMs || data.expiresAtMs > now)) {
              list.push({ ...data, statusId: data.statusId || d.id, id: d.id });
            }
          });
          this.mergeAndNotify(list);
        } catch (_) {}
      }
      return this.getCachedMoodStatuses();
    }

    async fetchMoodStatus(statusId) {
      if (!statusId) return null;
      const cached = this.getCachedMoodStatuses().find(
        (m) => m.statusId === statusId || m.id === statusId
      );
      if (cached) return cached;

      const { db, doc, getDoc } = getFirestoreApi();
      if (db && doc && getDoc) {
        try {
          const snap = await getDoc(doc(db, 'status_moods', statusId));
          if (snap && snap.exists()) {
            const data = snap.data();
            const item = { ...data, statusId: data.statusId || snap.id, id: snap.id };
            this.upsertCachedMood(item);
            return item;
          }
        } catch (_) {}
      }
      return null;
    }

    // -------------------------------------------------------------------------
    // 4. 2-TAP MOOD RIPPLE COMPOSER (`openComposer()`)
    // -------------------------------------------------------------------------
    openComposer(options = {}) {
      this.closeComposer();

      this.composerState = 'idle';
      this.selectedStyle = normalizeStyle(options.style || 'aurora');
      this.dominantPalette = 'chill';
      this.moodTimeline = [];
      this.moodCounts = { hype: 0, chill: 0, electric: 0, warm: 0 };
      this.f0Accum = 0;
      this.f0Count = 0;
      this.peakRms = 0;
      this.recordDuration = 0;
      this.recordedBlob = null;
      this.recordedUrl = null;
      this.analyzer.reset();

      const backdrop = document.createElement('div');
      backdrop.id = 'nexMoodRippleComposerModal';
      backdrop.className = 'nex-mood-modal-backdrop open';
      backdrop.hidden = false;
      backdrop.inert = false;
      backdrop.removeAttribute('hidden');
      backdrop.removeAttribute('inert');
      backdrop.removeAttribute('data-nex-modal-closed');
      backdrop.setAttribute('aria-hidden', 'false');
      backdrop.style.display = 'flex';
      backdrop.style.visibility = 'visible';
      backdrop.style.pointerEvents = 'auto';
      backdrop.innerHTML = `
        <div class="nex-mood-composer-shell open" role="dialog" aria-modal="true" aria-hidden="false" aria-label="Mood Ripple Composer" style="display:flex;flex-direction:column;visibility:visible;pointer-events:auto;background:${buildMoodRadialBackground('chill')};">
          <canvas id="nexMoodComposerCanvas" class="nex-mood-bg-canvas"></canvas>
          <div class="nex-mood-ui-layer">
            <div>
              <div class="nex-mood-topbar">
                <div class="nex-mood-brand-pill">
                  <i class="fa-solid fa-water" style="color:#00f2fe;"></i>
                  <span>MOOD RIPPLE</span>
                </div>
                <button type="button" id="nexMoodComposerCloseBtn" class="nex-mood-close-btn" title="Close Composer" aria-label="Close">
                  <i class="fa-solid fa-xmark"></i>
                </button>
              </div>
              <div class="nex-mood-telemetry-row">
                <span id="nexMoodLiveBadge" class="nex-mood-badge-live">
                  <i class="fa-solid fa-water"></i>
                  <span id="nexMoodLiveLabel">Chill</span>
                </span>
                <span class="nex-mood-metric-chip">
                  <i class="fa-solid fa-wave-square"></i>
                  <span id="nexMoodLiveF0">-- Hz</span>
                </span>
                <span class="nex-mood-metric-chip">
                  <i class="fa-solid fa-bolt"></i>
                  <span id="nexMoodLiveRms">0%</span>
                </span>
              </div>
            </div>

            <div class="nex-mood-center-stage">
              <button type="button" id="nexMoodRecordOrbBtn" class="nex-mood-record-orb" title="Tap to Record 30s Voice Aura">
                <i class="fa-solid fa-microphone"></i>
              </button>
              <div id="nexMoodComposerTimer" class="nex-mood-timer-readout">0:00 / 0:30</div>
              <div id="nexMoodComposerHint" class="nex-mood-hint-copy">
                Tap mic to record up to 30s — your voice pitch &amp; energy shift the ambient aura live.
              </div>
            </div>

            <div class="nex-mood-bottom-dock">
              <div class="nex-mood-style-row" role="group" aria-label="Particle Style">
                ${STYLES.map((s) => `
                  <button type="button" class="nex-mood-style-pill ${s.key === this.selectedStyle ? 'active' : ''}" data-mood-style="${s.key}">
                    <i class="fa-solid ${s.icon}"></i>
                    <span>${s.label}</span>
                  </button>
                `).join('')}
              </div>
              <input type="text" id="nexMoodCaptionInput" class="nex-mood-caption-input" placeholder="Add a short vibe caption (optional)..." maxlength="140" autocomplete="off" />
              <div class="nex-mood-actions-row">
                <button type="button" id="nexMoodSynthFallbackBtn" class="nex-mood-btn-secondary" title="Generate Synth Aura without mic">
                  <i class="fa-solid fa-wave-square"></i>
                  <span>Synth Aura</span>
                </button>
                <button type="button" id="nexMoodRetryBtn" class="nex-mood-btn-secondary" style="display:none;">
                  <i class="fa-solid fa-rotate-left"></i>
                  <span>Reset</span>
                </button>
                <button type="button" id="nexMoodPostBtn" class="nex-mood-btn-primary" disabled>
                  <i class="fa-solid fa-paper-plane"></i>
                  <span>Post Mood Ripple</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      `;

      document.body.appendChild(backdrop);
      const shell = backdrop.querySelector('.nex-mood-composer-shell');
      if (shell) {
        shell.classList.add('open');
        shell.hidden = false;
        shell.inert = false;
        shell.removeAttribute('hidden');
        shell.removeAttribute('inert');
        shell.removeAttribute('data-nex-modal-closed');
        shell.setAttribute('aria-hidden', 'false');
        shell.style.display = 'flex';
        shell.style.flexDirection = 'column';
        shell.style.visibility = 'visible';
        shell.style.pointerEvents = 'auto';
      }
      this.composerModal = backdrop;

      const canvas = backdrop.querySelector('#nexMoodComposerCanvas');
      this.composerRenderer = new MoodAuraCanvasRenderer(canvas, 'chill', this.selectedStyle);
      this.composerRenderer.start((now) => this.tickComposerFrame(now));
      requestAnimationFrame(() => {
        try { this.composerRenderer?.syncCanvasSize(); } catch (_) {}
      });

      // Bind controls
      backdrop.querySelector('#nexMoodComposerCloseBtn')?.addEventListener('click', () => this.closeComposer());
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) this.closeComposer();
      });

      backdrop.querySelectorAll('[data-mood-style]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const st = btn.getAttribute('data-mood-style');
          this.selectedStyle = normalizeStyle(st);
          backdrop.querySelectorAll('[data-mood-style]').forEach((b) => {
            b.classList.toggle('active', b === btn);
          });
          if (this.composerRenderer) {
            this.composerRenderer.setStyle(this.selectedStyle);
            this.composerRenderer.triggerBurst(0.45);
          }
        });
      });

      backdrop.querySelector('#nexMoodRecordOrbBtn')?.addEventListener('click', () => {
        this.handleComposerOrbTap();
      });

      backdrop.querySelector('#nexMoodRetryBtn')?.addEventListener('click', () => {
        this.resetComposerRecording();
      });

      backdrop.querySelector('#nexMoodSynthFallbackBtn')?.addEventListener('click', async () => {
        await this.ensureAudioContextReady();
        const cycle = ['chill', 'warm', 'electric', 'hype'];
        const curIdx = cycle.indexOf(this.dominantPalette);
        const nextMood = this.composerState === 'preview' ? cycle[(curIdx + 1) % cycle.length] : (this.dominantPalette || 'chill');
        this.generateSynthMoodRecording(nextMood);
      });

      backdrop.querySelector('#nexMoodPostBtn')?.addEventListener('click', () => {
        this.publishComposerMood();
      });
    }

    async handleComposerOrbTap() {
      if (this.composerState === 'idle') {
        await this.startComposerRecording();
      } else if (this.composerState === 'recording') {
        this.stopComposerRecording();
      } else if (this.composerState === 'preview') {
        this.toggleComposerPreview();
      }
    }

    async startComposerRecording() {
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        notify('Mic unavailable — generated Synth Aura mode instead.', 'info');
        this.generateSynthMoodRecording('chill');
        return;
      }

      await this.ensureAudioContextReady();
      if (!this.activeAudioCtx) {
        notify('Web Audio recording unavailable — generated Synth Aura instead.', 'info');
        this.generateSynthMoodRecording('chill');
        return;
      }
      this.analyzer.reset();
      this.moodTimeline = [];
      this.moodCounts = { hype: 0, chill: 0, electric: 0, warm: 0 };
      this.f0Accum = 0;
      this.f0Count = 0;
      this.peakRms = 0;
      this.recordDuration = 0;
      this.lastTimelineSampleAt = 0;

      try {
        this.micStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true
          }
        });

        this.composerAnalyser = this.activeAudioCtx.createAnalyser();
        this.composerAnalyser.fftSize = 2048;
        this.composerAnalyser.smoothingTimeConstant = 0.72;
        const micSource = this.activeAudioCtx.createMediaStreamSource(this.micStream);
        micSource.connect(this.composerAnalyser);

        const mimeType = pickRecorderMimeType();
        const opts = mimeType ? { mimeType, audioBitsPerSecond: 32000 } : { audioBitsPerSecond: 32000 };
        try {
          this.mediaRecorder = new MediaRecorder(this.micStream, opts);
        } catch (_) {
          this.mediaRecorder = mimeType ? new MediaRecorder(this.micStream, { mimeType }) : new MediaRecorder(this.micStream);
        }

        this.recordedChunks = [];
        this.mediaRecorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) this.recordedChunks.push(ev.data);
        };
        this.mediaRecorder.onstop = () => {
          this.finalizeComposerRecording();
        };

        this.mediaRecorder.start(120);
        this.composerState = 'recording';
        this.updateComposerUI();

        clearInterval(this.composerTimerId);
        this.composerTimerId = setInterval(() => {
          if (!this.composerModal || !this.composerModal.isConnected) {
            clearInterval(this.composerTimerId);
            this.composerTimerId = null;
            return;
          }
          if (document.hidden) return;
          this.recordDuration++;
          const timerEl = this.composerModal?.querySelector('#nexMoodComposerTimer');
          if (timerEl) {
            timerEl.textContent = `${formatSec(this.recordDuration)} / ${formatSec(MAX_COMPOSER_SECONDS)}`;
          }
          if (this.recordDuration >= MAX_COMPOSER_SECONDS) {
            this.stopComposerRecording();
          }
        }, 1000);
      } catch (err) {
        console.warn('[MOOD RIPPLE] Mic error, switching to Synth Aura:', err);
        this.stopMicStream();
        notify('Mic unavailable/blocked — switched to Synth Aura mode!', 'info');
        this.generateSynthMoodRecording(this.dominantPalette || 'chill');
      }
    }

    stopComposerRecording() {
      clearInterval(this.composerTimerId);
      if (this.mediaRecorder && this.mediaRecorder.state === 'recording') {
        try { this.mediaRecorder.stop(); } catch (_) {}
      }
      this.stopMicStream();
    }

    stopMicStream() {
      if (this.micStream) {
        this.micStream.getTracks().forEach((t) => {
          try { t.stop(); } catch (_) {}
        });
        this.micStream = null;
      }
      this.composerAnalyser = null;
    }

    finalizeComposerRecording() {
      const mime = this.mediaRecorder?.mimeType || 'audio/webm';
      this.recordedBlob = new Blob(this.recordedChunks, { type: mime });
      if (this.recordedUrl) {
        try { URL.revokeObjectURL(this.recordedUrl); } catch (_) {}
      }
      this.recordedUrl = URL.createObjectURL(this.recordedBlob);

      // Compute dominant mood from recorded timeline
      let bestMood = 'chill';
      let bestScore = -1;
      const keys = ['hype', 'electric', 'warm', 'chill'];
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        const count = this.moodCounts[k] || 0;
        if (count > bestScore) {
          bestScore = count;
          bestMood = k;
        }
      }
      this.dominantPalette = bestMood;
      this.composerState = 'preview';

      if (this.composerRenderer) {
        this.composerRenderer.setPalette(this.dominantPalette);
        this.composerRenderer.triggerBurst(0.6);
      }
      this.updateComposerBadge(this.dominantPalette, this.f0Count ? this.f0Accum / this.f0Count : 0, 0.45);
      this.updateComposerUI();
    }

    toggleComposerPreview() {
      if (!this.recordedUrl) return;
      if (!this.previewAudioEl) {
        this.previewAudioEl = new Audio(this.recordedUrl);
        this.previewAudioEl.onended = () => {
          this.updateComposerUI();
        };
      }
      if (this.previewAudioEl.paused) {
        this.previewAudioEl.play().then(() => this.updateComposerUI()).catch(() => {});
      } else {
        this.previewAudioEl.pause();
        this.updateComposerUI();
      }
    }

    resetComposerRecording() {
      this.stopComposerRecording();
      if (this.previewAudioEl) {
        try { this.previewAudioEl.pause(); } catch (_) {}
        this.previewAudioEl = null;
      }
      if (this.recordedUrl) {
        try { URL.revokeObjectURL(this.recordedUrl); } catch (_) {}
        this.recordedUrl = null;
      }
      this.recordedBlob = null;
      this.recordedChunks = [];
      this.moodTimeline = [];
      this.moodCounts = { hype: 0, chill: 0, electric: 0, warm: 0 };
      this.recordDuration = 0;
      this.composerState = 'idle';
      this.dominantPalette = 'chill';
      this.analyzer.reset();
      if (this.composerRenderer) {
        this.composerRenderer.setPalette('chill');
        this.composerRenderer.setVoiceMetrics(0.14, 0, 0);
      }
      this.updateComposerBadge('chill', 0, 0);
      this.updateComposerUI();
    }

    tickComposerFrame(now) {
      if (!this.composerRenderer) return;
      if (this.composerState === 'recording' && this.composerAnalyser) {
        const sr = this.activeAudioCtx?.sampleRate || 48000;
        const m = this.analyzer.analyze(this.composerAnalyser, sr, now);
        this.composerRenderer.setPalette(m.palette);
        this.composerRenderer.setVoiceMetrics(Math.max(0.12, m.energy), m.f0, m.spike);
        this.updateComposerBadge(m.palette, m.f0, m.energy);

        if (m.voiced) {
          this.moodCounts[m.palette] = (this.moodCounts[m.palette] || 0) + 1;
          if (m.f0 > 0) {
            this.f0Accum += m.f0;
            this.f0Count++;
          }
          if (m.rms > this.peakRms) this.peakRms = m.rms;
        }

        // Sample compact timeline at ~5Hz (max 60 samples) so playback tightly follows voice peaks
        if (now - this.lastTimelineSampleAt >= 180 && this.moodTimeline.length < 60) {
          this.lastTimelineSampleAt = now;
          this.moodTimeline.push({
            t: Number(this.recordDuration.toFixed(1)),
            mood: m.palette,
            rms: Number(Math.max(m.rms, this.analyzer.rmsPeak * 0.6).toFixed(3)),
            f0: Math.round(m.f0 || 0)
          });
        }
      } else if (this.composerState === 'preview' && this.previewAudioEl && !this.previewAudioEl.paused) {
        const curT = this.previewAudioEl.currentTime || 0;
        const sample = this.sampleTimelineAt(this.moodTimeline, curT, this.dominantPalette);
        this.composerRenderer.setPalette(sample.mood);
        const pulse = Math.max(0.24, Math.min(1, (sample.rms || 0.05) * 6.5 + Math.abs(Math.sin(now * 0.012)) * 0.14));
        this.composerRenderer.setVoiceMetrics(pulse, sample.f0, 0);
        this.updateComposerBadge(sample.mood, sample.f0, pulse);
      }
    }

    sampleTimelineAt(timeline, timeSec, fallbackPalette) {
      if (!Array.isArray(timeline) || timeline.length === 0) {
        return { mood: fallbackPalette || 'chill', rms: 0.06, f0: 165 };
      }
      let best = timeline[0];
      for (let i = 1; i < timeline.length; i++) {
        if (timeline[i].t <= timeSec) best = timeline[i];
        else break;
      }
      return best;
    }

    updateComposerBadge(paletteKey, f0Hz, energyNorm) {
      if (!this.composerModal) return;
      const pal = getPalette(paletteKey);
      const badge = this.composerModal.querySelector('#nexMoodLiveBadge');
      const f0El = this.composerModal.querySelector('#nexMoodLiveF0');
      const rmsEl = this.composerModal.querySelector('#nexMoodLiveRms');
      if (badge) {
        badge.style.background = `rgba(${pal.c1[0]},${pal.c1[1]},${pal.c1[2]},0.24)`;
        badge.style.borderColor = pal.hex1;
        badge.innerHTML = `<i class="fa-solid ${pal.icon}"></i> <span>${pal.label}</span>`;
      }
      if (f0El) {
        f0El.textContent = f0Hz > 50 ? `${Math.round(f0Hz)} Hz` : '-- Hz';
      }
      if (rmsEl) {
        rmsEl.textContent = `${Math.min(100, Math.round((energyNorm || 0) * 100))}%`;
      }
    }

    updateComposerUI() {
      if (!this.composerModal) return;
      const orb = this.composerModal.querySelector('#nexMoodRecordOrbBtn');
      const timer = this.composerModal.querySelector('#nexMoodComposerTimer');
      const hint = this.composerModal.querySelector('#nexMoodComposerHint');
      const retryBtn = this.composerModal.querySelector('#nexMoodRetryBtn');
      const postBtn = this.composerModal.querySelector('#nexMoodPostBtn');

      if (this.composerState === 'idle') {
        if (orb) {
          orb.classList.remove('recording');
          orb.innerHTML = '<i class="fa-solid fa-microphone"></i>';
        }
        if (timer) timer.textContent = `0:00 / ${formatSec(MAX_COMPOSER_SECONDS)}`;
        if (hint) hint.textContent = 'Tap mic to record up to 30s — your voice pitch & energy shift the ambient aura live.';
        if (retryBtn) retryBtn.style.display = 'none';
        if (postBtn) {
          postBtn.disabled = true;
          postBtn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> <span>Post Mood Ripple</span>';
        }
      } else if (this.composerState === 'recording') {
        if (orb) {
          orb.classList.add('recording');
          orb.innerHTML = '<i class="fa-solid fa-stop"></i>';
        }
        if (hint) hint.textContent = 'Listening live... Speak, laugh, or chill — tap Stop when ready.';
        if (retryBtn) retryBtn.style.display = 'none';
        if (postBtn) postBtn.disabled = true;
      } else if (this.composerState === 'preview') {
        const isPlaying = this.previewAudioEl && !this.previewAudioEl.paused;
        if (orb) {
          orb.classList.remove('recording');
          orb.innerHTML = isPlaying ? '<i class="fa-solid fa-pause"></i>' : '<i class="fa-solid fa-play"></i>';
        }
        if (hint) {
          const pal = getPalette(this.dominantPalette);
          hint.textContent = `Dominant Aura: ${pal.label} (${pal.tag}). Tap orb to audition or Post now!`;
        }
        if (retryBtn) retryBtn.style.display = 'inline-flex';
        if (postBtn) {
          postBtn.disabled = false;
          postBtn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> <span>Post Mood Ripple</span>';
        }
      } else if (this.composerState === 'publishing') {
        if (retryBtn) retryBtn.style.display = 'none';
        if (postBtn) {
          postBtn.disabled = true;
          postBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> <span>Uploading Aura...</span>';
        }
      }
    }

    async publishComposerMood() {
      if (!this.recordedBlob || this.composerState === 'publishing' || this._publishInFlight) return;
      const blobSig = `${this.recordedBlob.size || 0}_${Math.round(this.recordDuration || 0)}_${this.dominantPalette || ''}`;
      if (this._lastPublishedBlobSig === blobSig && Date.now() - (this._lastPublishedAt || 0) < 6000) {
        return;
      }
      this._publishInFlight = true;
      this.composerState = 'publishing';
      this.updateComposerUI();

      try {
        await window.ensureSecondaryAuth?.();
        const user = getUserMeta();
        const statusId = `mood_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const caption = (this.composerModal?.querySelector('#nexMoodCaptionInput')?.value || '').trim().slice(0, 300);
        const audioUrl = await uploadMoodAudio(this.recordedBlob, 'status_moods', user.uid);
        const now = Date.now();
        const expiresAtMs = now + 86400000;
        const durationSec = Math.max(2, Math.min(MAX_COMPOSER_SECONDS, this.recordDuration || 5));
        const pal = getPalette(this.dominantPalette);

        const { db, doc, setDoc, serverTimestamp } = getFirestoreApi();

        const moodDoc = {
          statusId,
          id: statusId,
          userId: user.uid,
          username: user.username,
          profilePic: user.profilePic,
          audioUrl,
          durationSec,
          palette: pal.key,
          particleStyle: this.selectedStyle,
          caption,
          moodTimeline: this.moodTimeline.slice(0, 60),
          vibeReplies: [],
          avgF0: Math.max(0, Math.min(5000, this.f0Count ? Math.round(this.f0Accum / this.f0Count) : 0)),
          peakRms: Math.max(0, Math.min(10, Number(this.peakRms.toFixed(3)) || 0)),
          createdAtMs: now,
          expiresAtMs,
          createdAt: typeof serverTimestamp === 'function' ? serverTimestamp() : now
        };

        // Single authoritative Firestore write to `status_moods/{statusId}` (prevents duplicate upload/feed copies)
        const activePrimaryUser = window.auth?.currentUser || window.firebaseAuth?.currentUser || null;
        const activeSecondaryUser = window.secondaryAuth?.currentUser || null;
        const writePrimaryMood = async () => {
          const primaryDb = window.db;
          const pApi = window.nexFirestore || {};
          const pDoc = pApi.doc || doc;
          const pSetDoc = pApi.setDoc || setDoc;
          if (!primaryDb || !pDoc || !pSetDoc || !activePrimaryUser?.uid) return false;
          const primaryPayload = { ...moodDoc, userId: activePrimaryUser.uid };
          try {
            await pSetDoc(pDoc(primaryDb, 'status_moods', statusId), primaryPayload);
            return true;
          } catch (pErr) {
            if (pErr?.code === 'permission-denied' || String(pErr?.message || '').toLowerCase().includes('permission')) {
              await activePrimaryUser.getIdToken(true).catch(() => {});
              await pSetDoc(pDoc(primaryDb, 'status_moods', statusId), primaryPayload);
              return true;
            }
            throw pErr;
          }
        };

        if (db && doc && setDoc) {
          const isUsingSecondary = Boolean(window.secondaryDb && db === window.secondaryDb && window.secondaryDb !== window.db);
          if (isUsingSecondary && !activeSecondaryUser?.uid) {
            // Secondary auth isn't signed in — avoid guaranteed permission-denied write, route straight to primary DB
            await writePrimaryMood().catch((pErr) => {
              console.warn('[MOOD RIPPLE] primary status_moods write notice:', pErr?.message || pErr);
            });
          } else {
            try {
              const targetUid = isUsingSecondary ? activeSecondaryUser.uid : (activePrimaryUser?.uid || user.uid);
              await setDoc(doc(db, 'status_moods', statusId), { ...moodDoc, userId: targetUid });
            } catch (fsErr) {
              console.warn('[MOOD RIPPLE] status_moods write notice:', fsErr?.message || fsErr);
              if (window.db && window.db !== db) {
                await writePrimaryMood().catch((pErr) => {
                  console.warn('[MOOD RIPPLE] primary status_moods fallback notice:', pErr?.message || pErr);
                });
              } else if (activePrimaryUser && (fsErr?.code === 'permission-denied' || String(fsErr?.message || '').toLowerCase().includes('permission'))) {
                await activePrimaryUser.getIdToken(true).catch(() => {});
                await setDoc(doc(db, 'status_moods', statusId), { ...moodDoc, userId: activePrimaryUser.uid }).catch(() => {});
              }
            }
          }
        }

        this._lastPublishedBlobSig = blobSig;
        this._lastPublishedAt = Date.now();
        this.upsertCachedMood(moodDoc);

        if (typeof window.closeCreateStatusModal === 'function') {
          try { window.closeCreateStatusModal(); } catch (_) {}
        }
        window._lastStatusFeedSignature = null;
        if (typeof window.loadStatusFeed === 'function') {
          try { window.loadStatusFeed(); } catch (_) {}
        }

        notify(`Mood Ripple (${pal.label}) published!`, 'success', 3200);
        this.closeComposer();
      } catch (err) {
        console.error('[MOOD RIPPLE] Publish failed:', err);
        this.composerState = 'preview';
        this.updateComposerUI();
        notify('Could not publish Mood Ripple: ' + (err?.message || 'Unknown error'), 'error');
      } finally {
        this._publishInFlight = false;
      }
    }

    closeComposer() {
      clearInterval(this.composerTimerId);
      this.stopComposerRecording();
      if (this.previewAudioEl) {
        try { this.previewAudioEl.pause(); } catch (_) {}
        this.previewAudioEl = null;
      }
      if (this.recordedUrl) {
        try { URL.revokeObjectURL(this.recordedUrl); } catch (_) {}
        this.recordedUrl = null;
      }
      if (this.composerRenderer) {
        this.composerRenderer.stop();
        this.composerRenderer = null;
      }
      if (this.composerModal) {
        this.composerModal.remove();
        this.composerModal = null;
      }
      this.composerState = 'idle';
    }

    // -------------------------------------------------------------------------
    // 5. FULL-BLEED ANIMATED STATUS CARD (`renderStatusCard(moodData)`) + VIBE BACK
    // -------------------------------------------------------------------------
    renderStatusCard(moodData, options = {}) {
      const data = moodData && typeof moodData === 'object' ? { ...moodData } : {};
      const statusId = data.statusId || data.id || `mood_${Date.now()}`;
      const basePalette = getPalette(data.palette || 'chill');
      const styleKey = normalizeStyle(data.particleStyle || 'aurora');
      const replies = Array.isArray(data.vibeReplies) ? data.vibeReplies : [];
      const latestReply = replies.length > 0 ? replies[replies.length - 1] : null;
      const inViewer = Boolean(options.inStatusViewer);

      const card = document.createElement('div');
      card.className = `nex-mood-card${inViewer ? ' in-viewer' : ''}`;
      card.dataset.moodStatusId = statusId;
      card.style.background = buildMoodRadialBackground(basePalette.key, latestReply ? latestReply.palette : null);

      const safeAvatar = escapeHtml(data.profilePic || window.NEUTRAL_PERSON_AVATAR || NEUTRAL_AVATAR);
      const safeName = escapeHtml(data.username || 'Operative');
      const safeCaption = escapeHtml(data.caption || '');
      const blendLabel = latestReply
        ? `${basePalette.label} x ${getPalette(latestReply.palette).label}`
        : `${basePalette.label} Aura`;

      card.innerHTML = `
        <canvas class="nex-mood-bg-canvas"></canvas>
        <div class="nex-mood-card-ui">
          <div class="nex-mood-card-header">
            <div class="nex-mood-creator-meta">
              <img src="${safeAvatar}" alt="${safeName}" class="nex-mood-creator-avatar" onerror="this.src='${NEUTRAL_AVATAR}'" />
              <div style="min-width:0;">
                <div class="nex-mood-creator-name">${safeName}</div>
                <div class="nex-mood-creator-sub">${formatTimeAgo(data.createdAtMs)} &bull; ${escapeHtml(styleKey)}</div>
              </div>
            </div>
            <div class="nex-mood-card-chips">
              <span class="nex-mood-chip" data-role="mood-chip" style="border-color:${basePalette.hex1}; background:rgba(${basePalette.c1[0]},${basePalette.c1[1]},${basePalette.c1[2]},0.22);">
                <i class="fa-solid ${basePalette.icon}"></i>
                <span>${basePalette.label}</span>
              </span>
            </div>
          </div>

          <div class="nex-mood-card-center">
            <button type="button" class="nex-mood-play-orb" data-role="play-orb" title="Play / Pause Mood Ripple">
              <i class="fa-solid fa-play"></i>
            </button>
            <div class="nex-mood-metric-chip" data-role="timer-chip">
              0:00 / ${formatSec(data.durationSec || 0)}
            </div>
            <div class="nex-mood-card-progress-wrap">
              <div class="nex-mood-card-progress-fill" data-role="progress-fill"></div>
            </div>
            ${safeCaption ? `<div class="nex-mood-card-caption">${safeCaption}</div>` : ''}
          </div>

          <div class="nex-mood-card-footer">
            <div class="nex-mood-vibe-replies-row" data-role="replies-row" style="${replies.length ? '' : 'display:none;'}"></div>
            <div class="nex-mood-vibe-back-row">
              <button type="button" class="nex-mood-vibe-back-btn" data-role="vibe-back-btn" title="Record a voice reply to blend your aura">
                <i class="fa-solid fa-bolt"></i>
                <span data-role="vibe-back-label">Vibe Back</span>
              </button>
              <span class="nex-mood-blend-status" data-role="blend-status">
                <i class="fa-solid fa-layer-group" style="color:${latestReply ? getPalette(latestReply.palette).hex1 : basePalette.hex1};"></i>
                <span>${escapeHtml(blendLabel)}</span>
              </span>
            </div>
          </div>
        </div>
      `;

      const canvas = card.querySelector('.nex-mood-bg-canvas');
      const renderer = new MoodAuraCanvasRenderer(canvas, basePalette.key, styleKey);
      if (latestReply) {
        renderer.setBlendPalette(latestReply.palette, 0.56);
      }

      const playOrb = card.querySelector('[data-role="play-orb"]');
      const timerChip = card.querySelector('[data-role="timer-chip"]');
      const progressFill = card.querySelector('[data-role="progress-fill"]');
      const repliesRow = card.querySelector('[data-role="replies-row"]');
      const vibeBackBtn = card.querySelector('[data-role="vibe-back-btn"]');
      const vibeBackLabel = card.querySelector('[data-role="vibe-back-label"]');
      const blendStatus = card.querySelector('[data-role="blend-status"]');
      const moodChip = card.querySelector('[data-role="mood-chip"]');

      const mainAudio = new Audio();
      mainAudio.playsInline = true;
      mainAudio.setAttribute('playsinline', '');
      mainAudio.crossOrigin = 'anonymous';
      if (data.audioUrl) mainAudio.src = data.audioUrl;

      let mainCorsRetried = false;
      mainAudio.onerror = () => {
        if (!mainCorsRetried && mainAudio.crossOrigin && data.audioUrl && !data.audioUrl.startsWith('data:')) {
          mainCorsRetried = true;
          mainAudio.removeAttribute('crossorigin');
          mainAudio.crossOrigin = null;
          mainAudio.src = data.audioUrl;
          mainAudio.load();
          mainAudio.play().then(updatePlayUI).catch(() => {});
        }
      };

      const replyAudio = new Audio();
      replyAudio.playsInline = true;
      replyAudio.setAttribute('playsinline', '');
      replyAudio.crossOrigin = 'anonymous';

      let replyCorsRetried = false;
      replyAudio.onerror = () => {
        if (!replyCorsRetried && replyAudio.crossOrigin && replyAudio.src && !replyAudio.src.startsWith('data:')) {
          replyCorsRetried = true;
          const savedSrc = replyAudio.src;
          replyAudio.removeAttribute('crossorigin');
          replyAudio.crossOrigin = null;
          replyAudio.src = savedSrc;
          replyAudio.load();
          replyAudio.play().catch(() => {});
        }
      };

      let playbackSource = null;
      let playbackAnalyser = null;
      let isVibeRecording = false;
      let vibeRecorder = null;
      let vibeStream = null;
      let vibeAnalyser = null;
      let vibeTimer = null;
      let vibeSec = 0;
      let vibeChunks = [];
      let vibePeakPalette = 'electric';
      const vibeAnalyzer = new VoiceMoodAnalyzer(2048);
      const vibeCounts = { hype: 0, chill: 0, electric: 0, warm: 0 };
      let activeReplyChip = null;

      const connectPlaybackAnalyser = () => {
        if (playbackAnalyser || !data.audioUrl) return;
        const srcUrl = String(data.audioUrl || '');
        const isSameOriginOrLocal = srcUrl.startsWith('data:') || srcUrl.startsWith('blob:') || srcUrl.startsWith('/');
        // Avoid Android WebView/Chromium silencing cross-origin MediaElementAudioSource without CORS
        if (!isSameOriginOrLocal && !mainAudio.crossOrigin) return;
        try {
          const ctx = this.ensureAudioContext();
          if (!ctx) return;
          if (ctx.state === 'suspended') ctx.resume().catch(() => {});
          playbackSource = ctx.createMediaElementSource(mainAudio);
          playbackAnalyser = ctx.createAnalyser();
          playbackAnalyser.fftSize = 2048;
          playbackSource.connect(playbackAnalyser);
          playbackAnalyser.connect(ctx.destination);
        } catch (_) {
          // Cross-origin or already connected streams cleanly fall back to moodTimeline
          playbackAnalyser = null;
        }
      };

      const renderReplyChips = () => {
        if (!repliesRow) return;
        const list = Array.isArray(data.vibeReplies) ? data.vibeReplies : [];
        if (list.length === 0) {
          repliesRow.style.display = 'none';
          repliesRow.innerHTML = '';
          return;
        }
        repliesRow.style.display = 'flex';
        repliesRow.innerHTML = '';
        list.forEach((rep, idx) => {
          const rp = getPalette(rep.palette);
          const chip = document.createElement('button');
          chip.type = 'button';
          chip.className = 'nex-mood-reply-chip';
          chip.innerHTML = `
            <span class="nex-mood-reply-dot" style="background:${rp.gradient};"></span>
            <span>${escapeHtml(rep.username || 'Friend')} &bull; ${rp.label}</span>
            <i class="fa-solid fa-play" style="font-size:9px;"></i>
          `;
          chip.addEventListener('click', (e) => {
            e.stopPropagation();
            if (!rep.audioUrl) return;
            if (!mainAudio.paused) mainAudio.pause();
            if (activeReplyChip === chip && !replyAudio.paused) {
              replyAudio.pause();
              chip.classList.remove('playing');
              return;
            }
            if (activeReplyChip) activeReplyChip.classList.remove('playing');
            activeReplyChip = chip;
            renderer.setBlendPalette(rep.palette, 0.72);
            renderer.triggerBurst(0.55);
            if (blendStatus) {
              blendStatus.innerHTML = `<i class="fa-solid fa-layer-group" style="color:${rp.hex1};"></i> <span>${basePalette.label} x ${rp.label}</span>`;
            }
            replyAudio.src = rep.audioUrl;
            replyAudio.play().then(() => {
              chip.classList.add('playing');
            }).catch(() => {});
          });
          repliesRow.appendChild(chip);
          if (idx === list.length - 1 && blendStatus) {
            blendStatus.innerHTML = `<i class="fa-solid fa-layer-group" style="color:${rp.hex1};"></i> <span>${basePalette.label} x ${rp.label}</span>`;
          }
        });
      };

      replyAudio.onended = () => {
        if (activeReplyChip) {
          activeReplyChip.classList.remove('playing');
          activeReplyChip = null;
        }
      };

      const updatePlayUI = () => {
        const playing = !mainAudio.paused && !mainAudio.ended;
        if (playOrb) {
          playOrb.innerHTML = playing ? '<i class="fa-solid fa-pause"></i>' : '<i class="fa-solid fa-play"></i>';
        }
      };

      mainAudio.ontimeupdate = () => {
        const dur = mainAudio.duration && isFinite(mainAudio.duration) ? mainAudio.duration : (data.durationSec || 1);
        const cur = mainAudio.currentTime || 0;
        if (timerChip) timerChip.textContent = `${formatSec(cur)} / ${formatSec(dur)}`;
        if (progressFill && dur > 0) {
          progressFill.style.width = `${Math.min(100, (cur / dur) * 100).toFixed(1)}%`;
        }
      };

      mainAudio.onplay = updatePlayUI;
      mainAudio.onpause = updatePlayUI;
      mainAudio.onended = () => {
        updatePlayUI();
        if (progressFill) progressFill.style.width = '100%';
        if (typeof options.onEnded === 'function') options.onEnded();
      };

      if (playOrb) {
        playOrb.addEventListener('click', (e) => {
          e.stopPropagation();
          if (!mainAudio.src) {
            notify('Audio stream unavailable for this Mood Ripple.', 'info');
            return;
          }
          if (!replyAudio.paused) replyAudio.pause();
          if (mainAudio.paused) {
            connectPlaybackAnalyser();
            mainAudio.play().then(updatePlayUI).catch(() => {});
          } else {
            mainAudio.pause();
            updatePlayUI();
          }
        });
      }

      if (inViewer) {
        card.addEventListener('click', (e) => {
          if (e.target.closest('button, input, textarea, .nex-mood-reply-chip')) return;
          const rect = card.getBoundingClientRect();
          const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
          if (relX < 0.3) {
            document.getElementById('statusTapPrev')?.click();
          } else if (relX > 0.7) {
            document.getElementById('statusTapNext')?.click();
          }
        });
      }

      // Vibe Back voice reply flow (live-blends viewer aura onto card!)
      const stopVibeBackRecording = () => {
        clearInterval(vibeTimer);
        if (vibeRecorder && vibeRecorder.state === 'recording') {
          try { vibeRecorder.stop(); } catch (_) {}
        }
        if (vibeStream) {
          vibeStream.getTracks().forEach((t) => {
            try { t.stop(); } catch (_) {}
          });
          vibeStream = null;
        }
        vibeAnalyser = null;
        isVibeRecording = false;
        if (vibeBackBtn) vibeBackBtn.classList.remove('recording');
        if (vibeBackLabel) vibeBackLabel.textContent = 'Vibe Back';
      };

      if (vibeBackBtn) {
        vibeBackBtn.addEventListener('click', async (e) => {
          e.stopPropagation();
          if (isVibeRecording) {
            stopVibeBackRecording();
            return;
          }
          if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
            notify('Microphone is not available for Vibe Back.', 'error');
            return;
          }
          if (!mainAudio.paused) mainAudio.pause();
          if (!replyAudio.paused) replyAudio.pause();
          if (typeof window.setStoryPaused === 'function' && inViewer) {
            try { window.setStoryPaused(true); } catch (_) {}
          }

          try {
            this.ensureAudioContext();
            vibeStream = await navigator.mediaDevices.getUserMedia({ audio: true });
            vibeAnalyser = this.activeAudioCtx.createAnalyser();
            vibeAnalyser.fftSize = 2048;
            const src = this.activeAudioCtx.createMediaStreamSource(vibeStream);
            src.connect(vibeAnalyser);

            vibeAnalyzer.reset();
            vibeCounts.hype = 0; vibeCounts.chill = 0; vibeCounts.electric = 0; vibeCounts.warm = 0;
            vibeSec = 0;
            vibeChunks = [];

            const mimeType = pickRecorderMimeType();
            vibeRecorder = mimeType ? new MediaRecorder(vibeStream, { mimeType }) : new MediaRecorder(vibeStream);
            vibeRecorder.ondataavailable = (ev) => {
              if (ev.data && ev.data.size > 0) vibeChunks.push(ev.data);
            };
            vibeRecorder.onstop = async () => {
              const rBlob = new Blob(vibeChunks, { type: vibeRecorder?.mimeType || 'audio/webm' });
              let topPal = 'electric';
              let topVal = -1;
              ['hype', 'electric', 'warm', 'chill'].forEach((k) => {
                if ((vibeCounts[k] || 0) > topVal) {
                  topVal = vibeCounts[k] || 0;
                  topPal = k;
                }
              });
              vibePeakPalette = topVal > 0 ? topPal : vibePeakPalette;

              await window.ensureSecondaryAuth?.();
              const user = getUserMeta();
              const audioUrl = await uploadMoodAudio(rBlob, 'status_mood_replies', user.uid);
              const replyObj = {
                id: `vb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                userId: user.uid,
                username: user.username,
                profilePic: user.profilePic,
                audioUrl,
                palette: vibePeakPalette,
                durationSec: Math.max(1, vibeSec || 2),
                createdAtMs: Date.now()
              };

              data.vibeReplies = Array.isArray(data.vibeReplies) ? [...data.vibeReplies, replyObj] : [replyObj];
              renderer.setBlendPalette(vibePeakPalette, 0.58);
              renderer.triggerBurst(0.8);
              renderReplyChips();
              this.upsertCachedMood(data);

              const { db, doc, updateDoc, setDoc, arrayUnion } = getFirestoreApi();
              if (db && doc) {
                try {
                  if (updateDoc && arrayUnion) {
                    await updateDoc(doc(db, 'status_moods', statusId), {
                      vibeReplies: arrayUnion(replyObj)
                    });
                  } else if (setDoc) {
                    await setDoc(doc(db, 'status_moods', statusId), { vibeReplies: data.vibeReplies }, { merge: true });
                  }
                } catch (_) {}
              }

              notify(`Vibe Back (${getPalette(vibePeakPalette).label}) blended onto card!`, 'success', 2600);
              if (typeof window.setStoryPaused === 'function' && inViewer) {
                try { window.setStoryPaused(false); } catch (_) {}
              }
            };

            isVibeRecording = true;
            vibeRecorder.start(120);
            vibeBackBtn.classList.add('recording');
            if (vibeBackLabel) vibeBackLabel.textContent = 'Recording 0s / 10s (Tap Stop)';

            clearInterval(vibeTimer);
            vibeTimer = setInterval(() => {
              if (!card.isConnected) {
                clearInterval(vibeTimer);
                return;
              }
              if (document.hidden) return;
              vibeSec++;
              if (vibeBackLabel) vibeBackLabel.textContent = `Recording ${vibeSec}s / ${MAX_VIBE_BACK_SECONDS}s`;
              if (vibeSec >= MAX_VIBE_BACK_SECONDS) {
                stopVibeBackRecording();
              }
            }, 1000);
          } catch (err) {
            stopVibeBackRecording();
            notify('Microphone permission needed for Vibe Back.', 'error');
          }
        });
      }

      let isDestroyed = false;
      let rendererStarted = false;

      // Live frame sync for renderer: Vibe recording > Reply playback > Creator playback > Idle
      const frameHook = (now) => {
        if (isVibeRecording && vibeAnalyser) {
          const sr = this.activeAudioCtx?.sampleRate || 48000;
          const m = vibeAnalyzer.analyze(vibeAnalyser, sr, now);
          if (m.voiced) {
            vibeCounts[m.palette] = (vibeCounts[m.palette] || 0) + 1;
            vibePeakPalette = m.palette;
          }
          renderer.setBlendPalette(m.palette, 0.68);
          renderer.setVoiceMetrics(Math.max(0.22, m.energy), m.f0, m.spike);
          if (blendStatus) {
            const rp = getPalette(m.palette);
            blendStatus.innerHTML = `<i class="fa-solid fa-wave-square" style="color:${rp.hex1};"></i> <span>Blending ${rp.label}...</span>`;
          }
        } else if (!mainAudio.paused) {
          const sample = this.sampleTimelineAt(data.moodTimeline, mainAudio.currentTime || 0, basePalette.key);
          renderer.setPalette(sample.mood);
          if (moodChip) {
            const p = getPalette(sample.mood);
            moodChip.style.borderColor = p.hex1;
            moodChip.innerHTML = `<i class="fa-solid ${p.icon}"></i> <span>${p.label}</span>`;
          }
          if (playbackAnalyser) {
            const m = this.analyzer.analyze(playbackAnalyser, this.activeAudioCtx?.sampleRate || 48000, now);
            const timelineEnergy = Math.max(0.24, (sample.rms || 0.06) * 6.2 + Math.abs(Math.sin(now * 0.011)) * 0.14);
            const liveEnergy = m.rms > 0.005 ? Math.max(timelineEnergy * 0.55, m.energy) : timelineEnergy;
            renderer.setVoiceMetrics(Math.min(1, liveEnergy), m.f0 > 50 ? m.f0 : (sample.f0 || 165), m.spike);
          } else {
            const pulse = 0.28 + (sample.rms || 0.06) * 6.2 + Math.abs(Math.sin(now * 0.012)) * 0.18;
            renderer.setVoiceMetrics(Math.min(1, pulse), sample.f0 || 165, 0);
          }
        } else if (!replyAudio.paused) {
          const pulse = 0.35 + Math.abs(Math.sin(now * 0.011)) * 0.25;
          renderer.setVoiceMetrics(pulse, 210, 0);
        } else {
          renderer.setPalette(basePalette.key);
          renderer.setVoiceMetrics(0.14, 140, 0);
        }
      };

      const startRenderer = () => {
        if (isDestroyed || rendererStarted) return;
        rendererStarted = true;
        renderer.start(frameHook);
      };

      renderReplyChips();

      const destroy = () => {
        isDestroyed = true;
        stopVibeBackRecording();
        renderer.stop();
        try { mainAudio.pause(); mainAudio.removeAttribute('src'); } catch (_) {}
        try { replyAudio.pause(); replyAudio.removeAttribute('src'); } catch (_) {}
      };

      card._nexMoodDestroy = destroy;
      card._nexMoodAudio = mainAudio;
      card._nexMoodRenderer = renderer;
      card._nexMoodStart = startRenderer;
      card.destroy = destroy;

      if (options.container && options.container instanceof HTMLElement) {
        options.container.querySelectorAll?.('.nex-mood-card').forEach((prevCard) => {
          if (prevCard !== card && typeof prevCard.destroy === 'function') {
            try { prevCard.destroy(); } catch (_) {}
          }
        });
        options.container.innerHTML = '';
        options.container.appendChild(card);
        if (!options.deferStart) {
          startRenderer();
        }
      } else if (!options.deferStart) {
        startRenderer();
      }

      if (options.autoplay && mainAudio.src) {
        setTimeout(() => {
          if (!isDestroyed && card.isConnected && mainAudio.paused) {
            mainAudio.play().then(updatePlayUI).catch(() => {});
          }
        }, 60);
      }

      return card;
    }

    openStatusPlayer(moodData) {
      this.closeStatusPlayer();
      if (!moodData) return;

      const backdrop = document.createElement('div');
      backdrop.id = 'nexMoodRipplePlayerModal';
      backdrop.className = 'nex-mood-modal-backdrop open';
      backdrop.hidden = false;
      backdrop.inert = false;
      backdrop.removeAttribute('hidden');
      backdrop.removeAttribute('inert');
      backdrop.removeAttribute('data-nex-modal-closed');
      backdrop.setAttribute('aria-hidden', 'false');
      backdrop.style.display = 'flex';
      backdrop.style.visibility = 'visible';
      backdrop.style.pointerEvents = 'auto';

      const shell = document.createElement('div');
      shell.className = 'nex-mood-player-shell open';
      shell.setAttribute('role', 'dialog');
      shell.setAttribute('aria-modal', 'true');
      shell.setAttribute('aria-hidden', 'false');
      shell.hidden = false;
      shell.inert = false;
      shell.style.display = 'flex';
      shell.style.flexDirection = 'column';
      shell.style.visibility = 'visible';
      shell.style.pointerEvents = 'auto';

      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'nex-mood-close-btn nex-mood-player-close-float';
      closeBtn.title = 'Close Mood Ripple Player';
      closeBtn.setAttribute('aria-label', 'Close Mood Ripple Player');
      closeBtn.innerHTML = '<i class="fa-solid fa-xmark"></i>';
      closeBtn.addEventListener('click', () => this.closeStatusPlayer());

      const card = this.renderStatusCard(moodData, { autoplay: true, deferStart: true });
      shell.appendChild(card);
      shell.appendChild(closeBtn);
      backdrop.appendChild(shell);

      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) this.closeStatusPlayer();
      });

      document.body.appendChild(backdrop);
      this.playerModal = backdrop;
      this.activePlayerCard = card;

      if (typeof card._nexMoodStart === 'function') {
        card._nexMoodStart();
      }
      requestAnimationFrame(() => {
        try { card._nexMoodRenderer?.syncCanvasSize(); } catch (_) {}
      });
    }

    closeStatusPlayer() {
      if (this.activePlayerCard && typeof this.activePlayerCard.destroy === 'function') {
        try { this.activePlayerCard.destroy(); } catch (_) {}
      }
      this.activePlayerCard = null;
      if (this.playerModal) {
        this.playerModal.remove();
        this.playerModal = null;
      }
    }

    // -------------------------------------------------------------------------
    // 6. UPDATES FEED STRIP RENDERER
    // -------------------------------------------------------------------------
    renderUpdatesStrip(container) {
      const target = this.resolveCanonicalStripContainer(container);
      if (!target) return;
      this.stripContainer = target;
      const moods = dedupeMoodStatuses(this.getCachedMoodStatuses());

      if (!moods.length) {
        target.style.display = 'none';
        target.innerHTML = '';
        delete target.dataset.nexMoodStripSig;
        return;
      }

      const visibleMoods = moods.slice(0, 12);
      const renderSig = visibleMoods
        .map((m) => {
          const repliesLen = Array.isArray(m.vibeReplies) ? m.vibeReplies.length : 0;
          const tlLen = Array.isArray(m.moodTimeline) ? m.moodTimeline.length : 0;
          return `${m.statusId || m.id}:${m.palette || 'chill'}:${m.particleStyle || 'aurora'}:${m.username || ''}:${repliesLen}:${tlLen}:${m.audioUrl ? 1 : 0}:${m.createdAtMs || 0}`;
        })
        .join('|');

      if (target.dataset.nexMoodStripSig === renderSig && target.children.length === visibleMoods.length) {
        target.style.display = 'flex';
        return;
      }

      target.style.display = 'flex';
      const frag = document.createDocumentFragment();
      visibleMoods.forEach((m) => {
        const moodId = m.statusId || m.id || '';
        const pal = getPalette(m.palette);
        const replies = Array.isArray(m.vibeReplies) ? m.vibeReplies : [];
        const latestReply = replies.length ? replies[replies.length - 1] : null;
        const bgGrad = latestReply
          ? `linear-gradient(135deg, ${pal.hex1}, ${getPalette(latestReply.palette).hex1})`
          : pal.gradient;

        const card = document.createElement('div');
        card.className = 'nex-mood-strip-card';
        if (moodId) card.dataset.moodStatusId = moodId;
        card.style.borderColor = pal.hex1;
        card.title = `${m.username || 'Operative'} - ${pal.label} Mood Ripple`;
        card.innerHTML = `
          <div class="nex-mood-strip-aura-bg" style="background:${bgGrad};"></div>
          <div class="nex-mood-strip-top">
            <img src="${escapeHtml(m.profilePic || NEUTRAL_AVATAR)}" alt="" class="nex-mood-strip-avatar" onerror="this.src='${NEUTRAL_AVATAR}'" />
            <span class="nex-mood-strip-badge"><i class="fa-solid ${pal.icon}"></i> ${pal.label}</span>
          </div>
          <div class="nex-mood-strip-bottom">
            <div class="nex-mood-strip-name">${escapeHtml(m.username || 'Operative')}</div>
            <div class="nex-mood-strip-sub">${replies.length ? `${replies.length} Vibe Back` : escapeHtml(m.particleStyle || 'aurora')}</div>
          </div>
        `;
        card.addEventListener('click', () => {
          const latest = moodId
            ? this.getCachedMoodStatuses().find((item) => (item.statusId || item.id) === moodId) || m
            : m;
          this.openStatusPlayer(latest);
        });
        frag.appendChild(card);
      });
      target.replaceChildren(frag);
      target.dataset.nexMoodStripSig = renderSig;
    }
  }

  window.NexMoodRipple = new NexMoodRippleEngine();
})();

/**
 * =============================================================================
 * NEXCHAT - ANTI-FORENSIC SCREEN WATERMARKING & SCREENSHOT TRAP (v1.0)
 * Namespace: window.NexStealthPrivacy.WatermarkTrap
 * Specification: Imperceptible Steganographic Identity Lattice • Leak Attribution
 * STRICTLY ZERO UNICODE EMOJIS - FontAwesome 6 Vector Icons Only
 * =============================================================================
 */

(function (global) {
  'use strict';

  class AntiForensicWatermarkTrap {
    constructor() {
      this.viewerUid = null;
      this.sessionHash = this.generateSessionHash();
      this.phaseOffset = 0;
      this.phaseTimer = null;
      this.canvasPattern = null;
      this.overlayElement = null;
      this.wiped = false;
      this._lifecycleBound = false;
      this._duressBound = false;

      // Defer non-critical watermark lattice setup past first paint & interactive boot;
      // on low-end devices avoid synchronous 33k-pixel PNG encoding and full-screen mix-blend-mode compositing.
      const schedule = typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function'
        ? (fn) => window.requestIdleCallback(fn, { timeout: 4000 })
        : (fn) => setTimeout(fn, 2500);
      if (typeof document !== 'undefined' && document.readyState === 'complete') {
        schedule(() => this.init());
      } else if (typeof window !== 'undefined') {
        window.addEventListener('load', () => schedule(() => this.init()), { once: true });
      }
    }

    isLowEndMode() {
      if (typeof global !== 'undefined' && global.NexLowEndPerf && typeof global.NexLowEndPerf.isLowEndMode === 'function') {
        return global.NexLowEndPerf.isLowEndMode();
      }
      try {
        if (typeof localStorage !== 'undefined' && localStorage.getItem('nex_low_end_mode') !== 'false') {
          return true;
        }
      } catch (_) {}
      return typeof document !== 'undefined' && Boolean(
        document.documentElement?.classList.contains('nex-low-end') ||
        document.body?.classList.contains('nex-low-end')
      );
    }

    isHeavyWatermarkEnabled() {
      try {
        return typeof localStorage !== 'undefined' && (
          localStorage.getItem('nex_heavy_suites_enabled') === 'true' ||
          localStorage.getItem('nex_heavy_telemetry_enabled') === 'true'
        );
      } catch (_) {
        return false;
      }
    }

    init() {
      this.resolveViewerIdentity();
      this.bindDuressWipe();
      this.bindLifecycleListeners();
      if (this.isLowEndMode() || !this.isHeavyWatermarkEnabled()) {
        this.teardownOverlay();
        return;
      }
      this.activateOverlay();
      if (typeof window !== 'undefined' && (window.__NEX_DEBUG === true || window.localStorage?.getItem('nex_debug_logs') === '1')) {
        console.log('[NEX-WATERMARK-TRAP] Anti-Forensic Lattice Initialized. Session Hash:', this.sessionHash.substring(0, 10));
      }
    }

    activateOverlay() {
      if (this.wiped || this.isLowEndMode() || !this.isHeavyWatermarkEnabled()) return;
      if (!this.canvasPattern) this.createProceduralPattern();
      this.injectGlobalOverlay();
      this.startDynamicPhaseShift();
    }

    teardownOverlay() {
      if (this.phaseTimer) {
        clearInterval(this.phaseTimer);
        this.phaseTimer = null;
      }
      if (this.overlayElement) {
        this.overlayElement.remove();
        this.overlayElement = null;
      }
    }

    resolveViewerIdentity() {
      this.viewerUid = window.myUID || (window.firebaseAuth?.currentUser?.uid) || 'UID_ANON_SEALED';
    }

    generateSessionHash() {
      const entropy = `${Date.now()}_${Math.random()}_${navigator.userAgent}`;
      let hash = 0;
      for (let i = 0; i < entropy.length; i++) {
        hash = (hash << 5) - hash + entropy.charCodeAt(i);
        hash |= 0;
      }
      return '0x' + Math.abs(hash).toString(16).padStart(8, '0').toUpperCase();
    }

    // -------------------------------------------------------------------------
    // 1. PROCEDURAL STEGANOGRAPHIC PATTERN GENERATION
    // -------------------------------------------------------------------------
    createProceduralPattern() {
      const canvas = document.createElement('canvas');
      canvas.width = 240;
      canvas.height = 140;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // Micro-dither lattice (high-frequency noise)
      const imgData = ctx.createImageData(canvas.width, canvas.height);
      const data = imgData.data;
      const uidSeed = this.viewerUid.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0);

      for (let i = 0; i < data.length; i += 4) {
        // High-frequency modulation: ±1 luminance delta (invisible to naked eye)
        const pseudoRand = ((i * 13 + uidSeed * 37) % 7);
        if (pseudoRand === 0) {
          data[i] = 255;     // R
          data[i + 1] = 255; // G
          data[i + 2] = 255; // B
          data[i + 3] = 4;   // ~1.5% alpha
        }
      }
      ctx.putImageData(imgData, 0, 0);

      // Micro-steganographic identification barcode text
      ctx.font = '8px "JetBrains Mono", monospace';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.015)'; // Barely perceptible
      ctx.textAlign = 'center';

      const attributionToken = `${this.viewerUid.substring(0, 12)}::${this.sessionHash}::${Date.now().toString(36)}`;
      ctx.save();
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate(-15 * Math.PI / 180);
      ctx.fillText(attributionToken, 0, 0);
      ctx.restore();

      this.canvasPattern = canvas.toDataURL('image/png');
    }

    // -------------------------------------------------------------------------
    // 2. VIEWPORT & BUBBLE OVERLAY INJECTION
    // -------------------------------------------------------------------------
    injectGlobalOverlay() {
      if (document.getElementById('nexForensicLatticeOverlay')) return;

      const overlay = document.createElement('div');
      overlay.id = 'nexForensicLatticeOverlay';
      overlay.className = 'nex-forensic-lattice-overlay';
      overlay.style.cssText = `
        position: fixed;
        top: 0;
        left: 0;
        width: 100vw;
        height: 100vh;
        height: 100dvh;
        pointer-events: none;
        z-index: 99990;
        background-repeat: repeat;
        background-image: url('${this.canvasPattern}');
        mix-blend-mode: overlay;
        opacity: 0.85;
      `;
      document.body.appendChild(overlay);
      this.overlayElement = overlay;
    }

    // -------------------------------------------------------------------------
    // 3. DYNAMIC PERIODIC PHASE-SHIFT (Anti-Stitching & Anti-Blending)
    // -------------------------------------------------------------------------
    startDynamicPhaseShift() {
      if (this.phaseTimer) {
        clearInterval(this.phaseTimer);
        this.phaseTimer = null;
      }
      if (this.wiped || this.isLowEndMode() || !this.isHeavyWatermarkEnabled() || (typeof document !== 'undefined' && document.hidden)) return;
      this.phaseTimer = setInterval(() => {
        if (this.wiped || this.isLowEndMode()) {
          this.teardownOverlay();
          return;
        }
        if (typeof document !== 'undefined' && document.hidden) return;
        this.phaseOffset = (this.phaseOffset + 13) % 240;
        if (this.overlayElement) {
          this.overlayElement.style.backgroundPosition = `${this.phaseOffset}px ${this.phaseOffset / 2}px`;
        }
      }, 12000); // Shift phase every 12 seconds
    }

    // -------------------------------------------------------------------------
    // 4. ATTACH WATERMARK TO MEDIA & PROTECTED BUBBLES
    // -------------------------------------------------------------------------
    protectMediaNode(mediaContainer) {
      if (this.wiped || this.isLowEndMode() || !this.canvasPattern) return;
      if (!mediaContainer || mediaContainer.dataset.watermarked === 'true') return;
      mediaContainer.dataset.watermarked = 'true';

      const tag = document.createElement('div');
      tag.className = 'media-watermark-tag';
      tag.style.cssText = `
        position: absolute;
        inset: 0;
        background-image: url('${this.canvasPattern}');
        background-repeat: repeat;
        pointer-events: none;
        mix-blend-mode: overlay;
        opacity: 0.9;
        z-index: 5;
      `;
      mediaContainer.style.position = 'relative';
      mediaContainer.appendChild(tag);
    }

    // -------------------------------------------------------------------------
    // 5. FORENSIC AUDIT & EXTRACTION TOOLKIT
    // -------------------------------------------------------------------------
    applyForensicContrastReveal(enable = true) {
      // Diagnostic tool for white-hat security testing to reveal watermark on screen
      if (this.overlayElement) {
        if (enable) {
          this.overlayElement.style.mixBlendMode = 'difference';
          this.overlayElement.style.opacity = '0.95';
          this.overlayElement.style.filter = 'contrast(500%) brightness(150%)';
        } else {
          this.overlayElement.style.mixBlendMode = 'overlay';
          this.overlayElement.style.opacity = '0.85';
          this.overlayElement.style.filter = 'none';
        }
      }
    }

    bindLifecycleListeners() {
      if (this._lifecycleBound) return;
      this._lifecycleBound = true;

      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', () => {
          if (document.hidden) {
            if (this.phaseTimer) {
              clearInterval(this.phaseTimer);
              this.phaseTimer = null;
            }
          } else if (!this.wiped && !this.isLowEndMode() && this.overlayElement) {
            this.startDynamicPhaseShift();
          }
        });
      }

      if (typeof window !== 'undefined') {
        window.addEventListener('nex:low-end:change', (e) => {
          const isLow = Boolean(e?.detail?.active) || this.isLowEndMode();
          if (isLow) {
            this.teardownOverlay();
          } else if (!this.wiped) {
            this.activateOverlay();
          }
        });
      }
    }

    bindDuressWipe() {
      if (this._duressBound) return;
      this._duressBound = true;
      window.addEventListener('nex:duress:wipe', () => {
        this.wiped = true;
        this.teardownOverlay();
        console.warn('[NEX-WATERMARK-TRAP] Forensic watermark layers sanitized under duress wipe.');
      });
    }
  }

  // Unified global namespace registration
  if (!global.NexStealthPrivacy) global.NexStealthPrivacy = {};
  const trapInstance = new AntiForensicWatermarkTrap();
  global.NexStealthPrivacy.WatermarkTrap = trapInstance;

})(typeof window !== 'undefined' ? window : globalThis);
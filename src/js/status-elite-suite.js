/**
 * =============================================================================
 * NEXCHAT NEXT-GEN STATUS ELITE SUITE
 * =============================================================================
 * Architectural Capabilities:
 * 1. Audio Voice Stories: 60s voice recording with Web Audio DSP frequency spectrum.
 * 2. Interactive Widget Stickers: Mini-polls with real-time voting & AMA question boxes.
 * 3. Stealth Ghost Lens: Air-gap status peeking without triggering read receipts/view count.
 * 4. Slide-Up Viewers Analytics Drawer: Granular viewer audit with timestamps & reactions.
 * 5. Code Snippet Stories: Monospace hacker code terminal with 1-tap clipboard copy.
 * 6. Predictive Preloading & Pre-Upload WebP Image Optimization.
 * 
 * STRICTLY ZERO UNICODE EMOJIS: FontAwesome 6 vector glyphs and cyberpunk styling only.
 * PURE CRLF LINE ENDINGS.
 * =============================================================================
 */

(function () {
  'use strict';

  class NexStatusEliteSuite {
    constructor() {
      this.isStealth = localStorage.getItem('nex_status_stealth') === 'true';
      this.audioCtx = null;
      this.analyser = null;
      this.sourceNode = null;
      this.animFrameId = null;
      this.currentAudioEl = null;

      this.mediaRecorder = null;
      this.recordedAudioBlob = null;
      this.recordedAudioUrl = null;
      this.voiceTimerInterval = null;
      this.voiceDuration = 0;

      this.votedPolls = new Set();
      try {
        const saved = JSON.parse(localStorage.getItem('nex_voted_polls') || '[]');
        if (Array.isArray(saved)) saved.forEach(id => this.votedPolls.add(id));
      } catch (_) {}

      this.preloadCache = new Set();
      this.activeMoodCard = null;
      this.activeMoodMountToken = 0;
      this.moodPauseObserver = null;
    }

    init() {
      this.bindStealthToggle();
      this.bindViewersDrawer();
      this.bindVoiceStoryCreator();
      this.bindCodeSnippetCreator();
      this.bindMoodRippleIntegration();
      if (window.__NEX_DEBUG === true || localStorage.getItem('nex_debug_logs') === '1') {
        console.log('[STATUS ELITE SUITE] Initialized. Stealth mode active:', this.isStealth);
      }
    }

    // -------------------------------------------------------------------------
    // 0. MOOD RIPPLE STATUS INTEGRATION (Status Studio / Updates / Viewer)
    // -------------------------------------------------------------------------
    injectMoodRippleIntegrationStyles() {
      if (document.getElementById('nexStatusEliteMoodPillStyles')) return;
      const style = document.createElement('style');
      style.id = 'nexStatusEliteMoodPillStyles';
      style.textContent = `
        .nex-status-studio-mood-pill {
          border-color: rgba(0, 242, 254, 0.45) !important;
          background: linear-gradient(135deg, rgba(0, 242, 254, 0.12), rgba(168, 85, 247, 0.16)) !important;
          color: #e0f2fe !important;
        }
        .nex-status-studio-mood-pill i {
          color: #00f2fe !important;
        }
        .nex-status-studio-mood-pill:hover {
          border-color: #00f2fe !important;
          background: linear-gradient(135deg, rgba(0, 242, 254, 0.22), rgba(168, 85, 247, 0.28)) !important;
          color: #ffffff !important;
        }
        .nex-updates-mood-pill {
          margin-left: auto;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          min-height: 32px;
          padding: 5px 12px;
          border-radius: 999px;
          border: 1px solid rgba(0, 242, 254, 0.5);
          background: linear-gradient(135deg, rgba(0, 242, 254, 0.16), rgba(168, 85, 247, 0.22));
          color: #f8fafc;
          font-size: 11.5px;
          font-weight: 800;
          letter-spacing: 0.25px;
          cursor: pointer;
          white-space: nowrap;
          box-shadow: 0 4px 14px rgba(0, 242, 254, 0.18);
          transition: transform 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease;
        }
        .nex-updates-mood-pill i {
          color: #00f2fe;
        }
        .nex-updates-mood-pill:hover {
          transform: translateY(-1px);
          border-color: #00f2fe;
          box-shadow: 0 6px 20px rgba(0, 242, 254, 0.34);
        }
      `;
      document.head.appendChild(style);
    }

    ensureMoodRippleLoaded() {
      if (window.NexMoodRipple) return Promise.resolve(window.NexMoodRipple);
      if (typeof window._loadLazyFeature === 'function') {
        return window._loadLazyFeature('moodRipple')
          .then(() => window.NexMoodRipple || null)
          .catch(() => window.NexMoodRipple || null);
      }
      return new Promise((resolve) => {
        const existing = document.querySelector('script[data-nex-mood-ripple="1"]');
        if (existing) {
          if (window.NexMoodRipple) return resolve(window.NexMoodRipple);
          existing.addEventListener('load', () => resolve(window.NexMoodRipple || null), { once: true });
          existing.addEventListener('error', () => resolve(null), { once: true });
          return;
        }
        const script = document.createElement('script');
        script.src = './src/js/mood-ripple-status.js';
        script.async = true;
        script.dataset.nexMoodRipple = '1';
        script.onload = () => resolve(window.NexMoodRipple || null);
        script.onerror = () => resolve(null);
        document.head.appendChild(script);
      });
    }

    async openMoodRippleComposer() {
      const engine = await this.ensureMoodRippleLoaded();
      if (engine && typeof engine.openComposer === 'function') {
        engine.openComposer();
      } else if (window.showNotif) {
        window.showNotif('Mood Ripple module unavailable.', 'error');
      }
    }

    bindMoodRippleIntegration() {
      this.injectMoodRippleIntegrationStyles();

      // 1. Status Studio Tab Pill (#createStatusModal .status-studio-tabs)
      const studioTabs = document.querySelector('#createStatusModal .status-studio-tabs');
      if (studioTabs && !document.getElementById('statusTabMoodRippleBtn')) {
        const tabPill = document.createElement('button');
        tabPill.type = 'button';
        tabPill.id = 'statusTabMoodRippleBtn';
        tabPill.className = 'terminal-tab-btn status-studio-tab-btn nex-status-studio-mood-pill';
        tabPill.title = 'Voice-Driven Mood Ripple Aura Status';
        tabPill.innerHTML = '<i class="fa-solid fa-water"></i> <span>Mood Ripple</span>';
        tabPill.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.openMoodRippleComposer();
        });
        studioTabs.appendChild(tabPill);
      }

      // 2. Updates Header Pill (#statusContainer .updates-status-section .updates-section-header-row)
      const updatesSection = document.querySelector('#statusContainer .updates-status-section');
      const updatesHeaderRow = updatesSection?.querySelector('.updates-section-header-row');
      if (updatesHeaderRow && !document.getElementById('updatesMoodRippleBtn')) {
        updatesHeaderRow.style.display = 'flex';
        updatesHeaderRow.style.alignItems = 'center';
        updatesHeaderRow.style.justifyContent = 'space-between';
        updatesHeaderRow.style.gap = '10px';

        const updatesPill = document.createElement('button');
        updatesPill.type = 'button';
        updatesPill.id = 'updatesMoodRippleBtn';
        updatesPill.className = 'nex-updates-mood-pill';
        updatesPill.title = 'Record a Voice-Driven Mood Ripple Status';
        updatesPill.innerHTML = '<i class="fa-solid fa-water"></i> <span>Mood Ripple</span>';
        updatesPill.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.openMoodRippleComposer();
        });
        updatesHeaderRow.appendChild(updatesPill);
      }

      // 3. Updates Mood Ripple Aura Strip
      if (updatesSection) {
        let strip = document.getElementById('nexMoodRippleFeedStrip');
        if (!strip) {
          strip = document.createElement('div');
          strip.id = 'nexMoodRippleFeedStrip';
          strip.className = 'nex-mood-updates-strip';
          strip.style.display = 'none';
          const horizList = document.getElementById('statusHorizontalList');
          if (horizList && horizList.parentNode === updatesSection) {
            horizList.insertAdjacentElement('afterend', strip);
          } else {
            updatesSection.appendChild(strip);
          }
        }
        this.refreshMoodRippleStrip();
      }

      if (!window._nexMoodRippleStripBound) {
        window._nexMoodRippleStripBound = true;
        window.addEventListener('nex:mood-ripple-updated', () => {
          this.refreshMoodRippleStrip();
        });
      }
    }

    async refreshMoodRippleStrip() {
      const strip = document.getElementById('nexMoodRippleFeedStrip');
      if (!strip) return;
      if (!window.NexMoodRipple) {
        try {
          const cached = JSON.parse(localStorage.getItem('nex_status_moods_v1') || '[]');
          if (Array.isArray(cached) && cached.length > 0) {
            await this.ensureMoodRippleLoaded();
          }
        } catch (_) {}
      }
      if (window.NexMoodRipple) {
        await window.NexMoodRipple.fetchMoodStatuses?.().catch(() => {});
        window.NexMoodRipple.renderUpdatesStrip?.(strip);
      }
    }

    async mountViewerMoodRippleCard(slide, audioUrl, onEndCallback) {
      this.unmountViewerMoodRippleCard();
      const audioStage = document.getElementById('statusViewerAudioStage');
      if (!audioStage) return;

      const token = ++this.activeMoodMountToken;
      const defaultCard = audioStage.querySelector('.status-audio-visualizer-card');
      if (defaultCard) defaultCard.style.display = 'none';
      audioStage.classList.add('nex-mood-stage-active');
      audioStage.style.display = 'flex';

      let mount = document.getElementById('statusViewerMoodRippleMount');
      if (!mount) {
        mount = document.createElement('div');
        mount.id = 'statusViewerMoodRippleMount';
        audioStage.appendChild(mount);
      }
      mount.innerHTML = '';

      const engine = await this.ensureMoodRippleLoaded();
      if (!engine || token !== this.activeMoodMountToken || !audioStage.isConnected) return;

      const moodId = slide.threadId || slide.id;
      let palette = 'chill';
      let particleStyle = 'aurora';
      if (typeof slide.fontFamily === 'string' && slide.fontFamily.startsWith('mood:')) {
        const parts = slide.fontFamily.split(':');
        if (parts[1]) palette = parts[1];
        if (parts[2]) particleStyle = parts[2];
      }

      let moodData = {
        statusId: moodId,
        id: moodId,
        userId: slide.userId,
        username: slide.userName || slide.username || 'Operative',
        profilePic: slide.avatarUrl || slide.profilePic || '',
        audioUrl: audioUrl || slide.mediaUrl || '',
        durationSec: slide.duration || 15,
        palette,
        particleStyle,
        caption: slide.caption || '',
        moodTimeline: [],
        vibeReplies: [],
        createdAtMs: slide.timestamp || Date.now()
      };

      const renderCard = (dataObj, shouldAutoplay) => {
        if (token !== this.activeMoodMountToken) return;
        if (this.activeMoodCard && typeof this.activeMoodCard.destroy === 'function') {
          try { this.activeMoodCard.destroy(); } catch (_) {}
        }
        const card = engine.renderStatusCard(dataObj, {
          container: mount,
          inStatusViewer: true,
          autoplay: shouldAutoplay,
          onEnded: onEndCallback
        });
        this.activeMoodCard = card;

        const cardAudio = card?._nexMoodAudio;
        if (cardAudio) {
          if (!window.NexStatusAudioStudio || !window.NexStatusAudioStudio.persistentAudioEl) {
            this.persistentAudioEl = cardAudio;
          }
          // Keep active segment progress bar synced with Mood Ripple playback
          const fills = Array.from(document.querySelectorAll('#statusViewerProgressBars .status-progress-fill'));
          const activeFill = fills.find((f) => {
            const tr = f.style.transform || '';
            return !tr.includes('scaleX(1)') || tr === 'scaleX(0)';
          }) || fills[0];
          if (activeFill) {
            cardAudio.addEventListener('timeupdate', () => {
              if (cardAudio.duration && isFinite(cardAudio.duration) && cardAudio.duration > 0) {
                const ratio = Math.max(0, Math.min(1, cardAudio.currentTime / cardAudio.duration));
                activeFill.style.transform = `scaleX(${ratio.toFixed(4)})`;
              }
            });
          }
        }

        // Sync top-bar Pause/Play button with Mood Ripple audio
        const pauseBtn = document.getElementById('statusViewerPauseBtn');
        if (pauseBtn && typeof MutationObserver !== 'undefined') {
          if (this.moodPauseObserver) this.moodPauseObserver.disconnect();
          this.moodPauseObserver = new MutationObserver(() => {
            const audio = this.activeMoodCard?._nexMoodAudio;
            if (!audio) return;
            const isPausedUI = pauseBtn.innerHTML.includes('fa-play');
            if (isPausedUI && !audio.paused) {
              audio.pause();
            } else if (!isPausedUI && audio.paused && audio.src) {
              audio.play().catch(() => {});
            }
          });
          this.moodPauseObserver.observe(pauseBtn, { childList: true, subtree: true });
        }
      };

      renderCard(moodData, true);

      try {
        const fetched = await engine.fetchMoodStatus?.(moodId);
        if (fetched && token === this.activeMoodMountToken && mount.isConnected) {
          const merged = {
            ...moodData,
            ...fetched,
            audioUrl: fetched.audioUrl || moodData.audioUrl
          };
          const hasExtra =
            (Array.isArray(merged.vibeReplies) && merged.vibeReplies.length > 0) ||
            (Array.isArray(merged.moodTimeline) && merged.moodTimeline.length > 0);
          if (hasExtra) {
            const curTime = this.activeMoodCard?._nexMoodAudio?.currentTime || 0;
            const wasPlaying = this.activeMoodCard?._nexMoodAudio && !this.activeMoodCard._nexMoodAudio.paused;
            renderCard(merged, false);
            if (this.activeMoodCard?._nexMoodAudio) {
              try {
                if (curTime > 0) this.activeMoodCard._nexMoodAudio.currentTime = curTime;
                if (wasPlaying) this.activeMoodCard._nexMoodAudio.play().catch(() => {});
              } catch (_) {}
            }
          }
        }
      } catch (_) {}
    }

    unmountViewerMoodRippleCard() {
      this.activeMoodMountToken++;
      if (this.moodPauseObserver) {
        try { this.moodPauseObserver.disconnect(); } catch (_) {}
        this.moodPauseObserver = null;
      }
      if (this.activeMoodCard) {
        if (this.persistentAudioEl === this.activeMoodCard._nexMoodAudio) {
          this.persistentAudioEl = null;
        }
        if (typeof this.activeMoodCard.destroy === 'function') {
          try { this.activeMoodCard.destroy(); } catch (_) {}
        }
        this.activeMoodCard = null;
      }
      const mount = document.getElementById('statusViewerMoodRippleMount');
      if (mount) mount.remove();
      const audioStage = document.getElementById('statusViewerAudioStage');
      if (audioStage) {
        audioStage.classList.remove('nex-mood-stage-active');
        const defaultCard = audioStage.querySelector('.status-audio-visualizer-card');
        if (defaultCard) defaultCard.style.display = '';
      }
    }

    // -------------------------------------------------------------------------
    // 1. STEALTH GHOST LENS (Air-Gap Status Peeking)
    // -------------------------------------------------------------------------
    bindStealthToggle() {
      const btn = document.getElementById('statusViewerStealthBtn');
      if (!btn || btn.dataset.bound === 'true') return;
      btn.dataset.bound = 'true';

      this.updateStealthBtnUI(btn);

      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.isStealth = !this.isStealth;
        localStorage.setItem('nex_status_stealth', String(this.isStealth));
        this.updateStealthBtnUI(btn);

        if (window.showNotif) {
          if (this.isStealth) {
            window.showNotif('Stealth Ghost Peeking: Active. Viewing without notifying creator.', 'info', 3000);
          } else {
            window.showNotif('Stealth Ghost Peeking: Disabled. Views will be recorded.', 'info', 3000);
          }
        }
      });
    }

    updateStealthBtnUI(btn) {
      if (!btn) return;
      if (this.isStealth) {
        btn.classList.add('active');
        btn.title = 'Stealth Peeking: ACTIVE (Your views are hidden)';
      } else {
        btn.classList.remove('active');
        btn.title = 'Stealth Peeking: OFF (Click to view covertly)';
      }
    }

    isStealthActive() {
      return this.isStealth;
    }

    _isCorsSafeAudioUrl(url) {
      if (!url || typeof url !== 'string') return false;
      const trimmed = url.trim();
      if (trimmed.startsWith('blob:') || trimmed.startsWith('data:')) return true;
      try {
        const parsed = new URL(trimmed, window.location.href);
        return parsed.origin === window.location.origin;
      } catch (_) {
        return false;
      }
    }

    _getPlainFallbackVoiceAudio() {
      if (!this.plainVoiceAudioEl) {
        this.plainVoiceAudioEl = new Audio();
        this.plainVoiceAudioEl.preload = 'auto';
        this.plainVoiceAudioEl.playsInline = true;
        this.plainVoiceAudioEl.setAttribute('playsinline', '');
        this.plainVoiceAudioEl.setAttribute('webkit-playsinline', '');
      }
      return this.plainVoiceAudioEl;
    }

    // -------------------------------------------------------------------------
    // 2. AUDIO VOICE STORIES (Playback & Live Spectrum Visualization)
    // -------------------------------------------------------------------------
    playVoiceSlide(audioUrl, canvasEl, timerEl, onEndCallback) {
      const slide = typeof window !== 'undefined' ? window.currentStatusSlide : null;
      const isMoodSlide = Boolean(
        slide &&
          (slide.mode === 'MOOD_RIPPLE' ||
            (typeof slide.fontFamily === 'string' && slide.fontFamily.startsWith('mood:')))
      );
      if (isMoodSlide) {
        if (window.NexStatusAudioStudio) {
          window.NexStatusAudioStudio.stopPlayback();
        }
        this.mountViewerMoodRippleCard(slide, audioUrl, onEndCallback);
        return;
      }

      this.unmountViewerMoodRippleCard();

      if (window.NexStatusAudioStudio) {
        window.NexStatusAudioStudio.playVoiceSlide(audioUrl, canvasEl, timerEl, onEndCallback);
        return;
      }
      this.stopVoiceSlide();
      if (!audioUrl) return;

      const voiceToken = (this._voiceToken = (this._voiceToken || 0) + 1);
      const isCorsSafe = this._isCorsSafeAudioUrl(audioUrl);
      if (!this.dspVoiceAudioEl) {
        this.dspVoiceAudioEl = new Audio();
        this.dspVoiceAudioEl.crossOrigin = 'anonymous';
        this.dspVoiceAudioEl.preload = 'auto';
        this.dspVoiceAudioEl.playsInline = true;
      }

      const attachAndPlay = (audio, useWebAudio, allowPlainFallback) => {
        this.persistentAudioEl = audio;
        this.currentAudioEl = audio;
        audio.ontimeupdate = () => {
          if (voiceToken !== this._voiceToken) return;
          if (timerEl && !isNaN(audio.duration)) {
            const cur = this.formatTime(audio.currentTime);
            const total = this.formatTime(audio.duration);
            timerEl.textContent = `${cur} / ${total}`;
          }
        };
        audio.onended = () => {
          if (voiceToken !== this._voiceToken) return;
          this.stopVoiceSlide();
          if (typeof onEndCallback === 'function') onEndCallback();
        };
        audio.onerror = () => {
          if (voiceToken !== this._voiceToken) return;
          if (allowPlainFallback) {
            try {
              audio.pause();
              audio.ontimeupdate = null;
              audio.onended = null;
              audio.onerror = null;
              audio.removeAttribute('src');
            } catch (_) {}
            const plain = this._getPlainFallbackVoiceAudio();
            attachAndPlay(plain, false, false);
          }
        };
        audio.src = audioUrl;
        audio.play().then(() => {
          if (voiceToken !== this._voiceToken) return;
          if (useWebAudio) {
            this.startSpectrumAnimation(audio, canvasEl);
          } else {
            this.startFallbackSpectrumAnimation(audio, canvasEl);
          }
        }).catch(err => {
          console.warn('[STATUS VOICE] Playback deferred/blocked:', err);
        });
      };

      if (isCorsSafe) {
        attachAndPlay(this.dspVoiceAudioEl, true, true);
      } else {
        attachAndPlay(this._getPlainFallbackVoiceAudio(), false, false);
      }
    }

    startFallbackSpectrumAnimation(audioEl, canvasEl) {
      if (!canvasEl || !audioEl) return;
      const ctx = canvasEl.getContext('2d');
      if (!ctx) return;
      const gradient = ctx.createLinearGradient(0, canvasEl.height, 0, 0);
      gradient.addColorStop(0, '#00ff88');
      gradient.addColorStop(1, '#00f2fe');
      const barCount = 24;
      let lastDrawTime = 0;
      const draw = (now) => {
        if (!canvasEl.isConnected || audioEl.paused) {
          this.animFrameId = null;
          return;
        }
        this.animFrameId = requestAnimationFrame(draw);
        if (now - lastDrawTime < 1000 / 30) return;
        lastDrawTime = now;
        ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
        ctx.fillStyle = gradient;
        const barW = Math.max(2, Math.floor(canvasEl.width / barCount) - 2);
        const phase = now * 0.005;
        for (let i = 0; i < barCount; i++) {
          const amp = 0.25 + 0.65 * Math.abs(Math.sin(phase + i * 0.45));
          const h = Math.max(4, amp * canvasEl.height * 0.85);
          ctx.fillRect(i * (barW + 2), canvasEl.height - h, barW, h);
        }
      };
      if (this.animFrameId) cancelAnimationFrame(this.animFrameId);
      this.animFrameId = requestAnimationFrame(draw);
    }

    startSpectrumAnimation(audioEl, canvasEl) {
      if (!canvasEl) return;
      const ctx = canvasEl.getContext('2d');
      if (!ctx) return;

      try {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) {
          this.startFallbackSpectrumAnimation(audioEl, canvasEl);
          return;
        }
        if (!this.audioCtx) this.audioCtx = new AudioContextClass();
        if (this.audioCtx.state === 'suspended') this.audioCtx.resume();

        if (!this.analyser) {
          this.analyser = this.audioCtx.createAnalyser();
          this.analyser.fftSize = 64;
          this.analyser.smoothingTimeConstant = 0.8;
        }

        if (!this.sourceNode && audioEl) {
          try {
            this.sourceNode = this.audioCtx.createMediaElementSource(audioEl);
            this.sourceNode.connect(this.analyser);
            this.analyser.connect(this.audioCtx.destination);
          } catch (_) {
            // Source already connected or CORS tainted -> render synthetic spectrum cleanly
            this.startFallbackSpectrumAnimation(audioEl, canvasEl);
            return;
          }
        }

        const bufferLength = this.analyser.frequencyBinCount;
        const dataArray = new Uint8Array(bufferLength);

        // Pre-create gradient once outside RAF loop to avoid heap thrashing
        const gradient = ctx.createLinearGradient(0, canvasEl.height, 0, 0);
        gradient.addColorStop(0, '#00ff88');
        gradient.addColorStop(1, '#00f2fe');

        let lastDrawTime = 0;
        const targetFrameInterval = 1000 / 35; // Throttle to steady 35 FPS

        const draw = (now) => {
          if (!canvasEl.isConnected) return;
          this.animFrameId = requestAnimationFrame(draw);

          if (now - lastDrawTime < targetFrameInterval) return;
          lastDrawTime = now;

          this.analyser.getByteFrequencyData(dataArray);
          ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);

          const barWidth = (canvasEl.width / bufferLength) * 1.8;
          let x = 0;

          ctx.fillStyle = gradient;
          ctx.shadowBlur = 6;
          ctx.shadowColor = 'rgba(0, 255, 136, 0.5)';

          for (let i = 0; i < bufferLength; i++) {
            const barHeight = (dataArray[i] / 255) * canvasEl.height * 0.9;
            ctx.fillRect(x, canvasEl.height - barHeight, barWidth - 2, barHeight);
            x += barWidth;
          }
        };

        this.animFrameId = requestAnimationFrame(draw);
      } catch (e) {
        console.warn('[STATUS SPECTRUM] Visualization fallback:', e);
        this.startFallbackSpectrumAnimation(audioEl, canvasEl);
      }
    }

    stopVoiceSlide() {
      this._voiceToken = (this._voiceToken || 0) + 1;
      this.unmountViewerMoodRippleCard();
      if (window.NexStatusAudioStudio) {
        window.NexStatusAudioStudio.stopPlayback();
      }
      if (this.animFrameId) {
        cancelAnimationFrame(this.animFrameId);
        this.animFrameId = null;
      }
      [this.persistentAudioEl, this.dspVoiceAudioEl, this.plainVoiceAudioEl].forEach((aEl) => {
        if (!aEl) return;
        try {
          aEl.ontimeupdate = null;
          aEl.onended = null;
          aEl.onerror = null;
          aEl.pause();
          aEl.currentTime = 0;
        } catch (_) {}
      });
    }

    formatTime(seconds) {
      if (isNaN(seconds) || seconds < 0) return '0:00';
      const m = Math.floor(seconds / 60);
      const s = Math.floor(seconds % 60);
      return `${m}:${s < 10 ? '0' : ''}${s}`;
    }

    // -------------------------------------------------------------------------
    // 3. VOICE RECORDING STUDIO (Creation Pane)
    // -------------------------------------------------------------------------
    bindVoiceStoryCreator() {
      if (window.NexStatusAudioStudio) {
        window.NexStatusAudioStudio.bindRecordingStudio();
      }
      const micBtn = document.getElementById('statusVoiceRecordBtn');
      const timerEl = document.getElementById('statusVoiceTimerDisplay');
      const hintEl = document.getElementById('statusVoiceHintText');
      if (!micBtn || micBtn.dataset.bound === 'true') return;
      micBtn.dataset.bound = 'true';

      this.voiceState = 'idle'; // 'idle' | 'recording' | 'preview'
      this.audioPreview = null;
      let stream = null;
      let chunks = [];

      const setAudioBlob = (blob) => {
        if (this.recordedAudioUrl) {
          try { URL.revokeObjectURL(this.recordedAudioUrl); } catch (_) {}
        }
        this.recordedAudioBlob = blob;
        this.recordedAudioUrl = blob ? URL.createObjectURL(blob) : null;
        if (typeof window !== 'undefined') {
          if (window.NexStatusEliteSuite) {
            window.NexStatusEliteSuite.recordedAudioBlob = blob;
          }
          if (window.NexStatusAudioStudio) {
            window.NexStatusAudioStudio.recordedBlob = blob;
            window.NexStatusAudioStudio.recordedAudioBlob = blob;
          }
        }
      };

      const updateUI = () => {
        if (!micBtn) return;
        if (this.voiceState === 'idle') {
          micBtn.classList.remove('recording', 'preview-playing', 'preview-paused');
          micBtn.innerHTML = '<i class="fa-solid fa-microphone"></i>';
          micBtn.title = 'Start Voice Recording';
          if (hintEl) hintEl.textContent = 'Tap microphone to start voice story';
          if (timerEl) timerEl.textContent = '0:00';
        } else if (this.voiceState === 'recording') {
          micBtn.classList.add('recording');
          micBtn.classList.remove('preview-playing', 'preview-paused');
          micBtn.innerHTML = '<i class="fa-solid fa-stop"></i>';
          micBtn.title = 'Stop Recording';
          if (hintEl) hintEl.textContent = 'Recording live... (Max 60s)';
        } else if (this.voiceState === 'preview') {
          micBtn.classList.remove('recording');
          const isPlaying = this.audioPreview && !this.audioPreview.paused;
          if (isPlaying) {
            micBtn.classList.add('preview-playing');
            micBtn.classList.remove('preview-paused');
            micBtn.innerHTML = '<i class="fa-solid fa-pause"></i>';
            micBtn.title = 'Pause Preview';
            if (hintEl) hintEl.textContent = 'Auditioning voice preview... Tap pause or transmit.';
          } else {
            micBtn.classList.add('preview-paused');
            micBtn.classList.remove('preview-playing');
            micBtn.innerHTML = '<i class="fa-solid fa-play"></i>';
            micBtn.title = 'Play Preview';
            if (hintEl) hintEl.textContent = 'Voice note recorded successfully! Tap play to preview or transmit below.';
          }
        }
      };

      const stopRecording = () => {
        clearInterval(this.voiceTimerInterval);
        if (this.mediaRecorder && this.mediaRecorder.state === 'recording') {
          this.mediaRecorder.stop();
        }
        if (stream) {
          stream.getTracks().forEach(t => { try { t.stop(); } catch (_) {} });
          stream = null;
        }
      };

      micBtn.addEventListener('click', async (e) => {
        e.preventDefault();

        // 1. START RECORDING (Idle -> Recording)
        if (this.voiceState === 'idle') {
          try {
            stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            chunks = [];
            const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
              ? 'audio/webm;codecs=opus'
              : (MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : 'audio/webm');
            this.mediaRecorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);

            this.mediaRecorder.ondataavailable = (ev) => {
              if (ev.data && ev.data.size > 0) chunks.push(ev.data);
            };

            this.mediaRecorder.onstop = () => {
              const mime = this.mediaRecorder?.mimeType || 'audio/webm';
              const blob = new Blob(chunks, { type: mime });
              setAudioBlob(blob);
              this.voiceState = 'preview';
              updateUI();
            };

            this.mediaRecorder.start(100);
            this.voiceState = 'recording';
            updateUI();

            this.voiceDuration = 0;
            clearInterval(this.voiceTimerInterval);
            this.voiceTimerInterval = setInterval(() => {
              this.voiceDuration++;
              if (timerEl) timerEl.textContent = this.formatTime(this.voiceDuration);
              if (this.voiceDuration >= 60) {
                stopRecording();
              }
            }, 1000);

          } catch (err) {
            console.error('[STATUS VOICE RECORD]', err);
            this.voiceState = 'idle';
            updateUI();
            if (window.showNotif) window.showNotif('Microphone access denied: ' + err.message, 'error');
          }

        // 2. STOP RECORDING (Recording -> Preview)
        } else if (this.voiceState === 'recording') {
          stopRecording();

        // 3. PREVIEW AUDIO (Preview -> Play/Pause Audition)
        } else if (this.voiceState === 'preview') {
          if (!this.recordedAudioUrl && this.recordedAudioBlob) {
            this.recordedAudioUrl = URL.createObjectURL(this.recordedAudioBlob);
          }
          if (this.recordedAudioUrl) {
            if (!this.audioPreview || this.audioPreview.src !== this.recordedAudioUrl) {
              if (this.audioPreview) {
                this.audioPreview.pause();
                this.audioPreview = null;
              }
              this.audioPreview = new Audio(this.recordedAudioUrl);
              this.audioPreview.onended = () => {
                updateUI();
              };
              this.audioPreview.onerror = () => {
                updateUI();
              };
            }

            if (this.audioPreview.paused) {
              this.audioPreview.play().then(() => updateUI()).catch(() => updateUI());
            } else {
              this.audioPreview.pause();
              updateUI();
            }
          }
        }
      });
    }

    stopVoiceRecording() {
      clearInterval(this.voiceTimerInterval);
      if (this.mediaRecorder && this.mediaRecorder.state === 'recording') {
        this.mediaRecorder.stop();
      }
    }

    getRecordedAudioBlob() {
      if (window.NexStatusAudioStudio) {
        const studioData = typeof window.NexStatusAudioStudio.getRecordedAudioData === 'function'
          ? window.NexStatusAudioStudio.getRecordedAudioData()
          : null;
        const studioBlob = window.NexStatusAudioStudio.recordedAudioBlob ||
          window.NexStatusAudioStudio.recordedBlob ||
          studioData?.blob;
        if (studioBlob) {
          this.recordedAudioBlob = studioBlob;
          if (window.NexStatusEliteSuite) {
            window.NexStatusEliteSuite.recordedAudioBlob = studioBlob;
          }
          return studioBlob;
        }
      }
      return this.recordedAudioBlob;
    }

    clearRecordedVoice() {
      if (this.audioPreview) {
        try {
          this.audioPreview.pause();
          this.audioPreview = null;
        } catch (_) {}
      }
      if (this.recordedAudioUrl) {
        try { URL.revokeObjectURL(this.recordedAudioUrl); } catch (_) {}
        this.recordedAudioUrl = null;
      }
      this.recordedAudioBlob = null;
      this.voiceState = 'idle';
      this.voiceDuration = 0;
      clearInterval(this.voiceTimerInterval);

      if (typeof window !== 'undefined') {
        if (window.NexStatusEliteSuite) {
          window.NexStatusEliteSuite.recordedAudioBlob = null;
        }
        if (window.NexStatusAudioStudio) {
          window.NexStatusAudioStudio.recordedBlob = null;
          window.NexStatusAudioStudio.recordedAudioBlob = null;
          if (typeof window.NexStatusAudioStudio.clearRecording === 'function') {
            window.NexStatusAudioStudio.clearRecording();
          }
        }
      }

      const timerEl = document.getElementById('statusVoiceTimerDisplay');
      if (timerEl) timerEl.textContent = '0:00';
      const hintEl = document.getElementById('statusVoiceHintText');
      if (hintEl) hintEl.textContent = 'Tap microphone to begin voice story';
      const micBtn = document.getElementById('statusVoiceRecordBtn');
      if (micBtn) {
        micBtn.classList.remove('recording', 'preview-playing', 'preview-paused');
        micBtn.innerHTML = '<i class="fa-solid fa-microphone"></i>';
        micBtn.title = 'Start Voice Recording';
      }
    }

    // -------------------------------------------------------------------------
    // 4. CODE SNIPPET STORIES (Creation & Viewer Rendering)
    // -------------------------------------------------------------------------
    bindCodeSnippetCreator() {
      const copyBtn = document.getElementById('statusViewerCopyCodeBtn');
      if (copyBtn && copyBtn.dataset.bound !== 'true') {
        copyBtn.dataset.bound = 'true';
        copyBtn.addEventListener('click', () => {
          const codeEl = document.getElementById('statusViewerCodeContent');
          if (codeEl && codeEl.textContent) {
            navigator.clipboard.writeText(codeEl.textContent).then(() => {
              copyBtn.innerHTML = '<i class="fa-solid fa-check"></i> Copied!';
              setTimeout(() => {
                copyBtn.innerHTML = '<i class="fa-solid fa-copy"></i> Copy';
              }, 2000);
            }).catch(() => {});
          }
        });
      }
    }

    renderCodeSlide(slide, codeStageEl) {
      if (!codeStageEl) return;
      const langEl = document.getElementById('statusViewerCodeLang');
      const contentEl = document.getElementById('statusViewerCodeContent');

      if (langEl) langEl.textContent = (slide.codeLanguage || 'JAVASCRIPT').toUpperCase();
      if (contentEl) contentEl.textContent = slide.codeContent || slide.content || '// No code payload';

      codeStageEl.style.display = 'flex';
    }

    // -------------------------------------------------------------------------
    // 5. INTERACTIVE OVERLAY WIDGETS (Polls & AMAs)
    // -------------------------------------------------------------------------
    renderInteractiveWidgets(slide, container) {
      if (!container) return;
      container.innerHTML = '';

      if (slide.pollData) {
        container.style.display = 'flex';
        const card = document.createElement('div');
        card.className = 'status-poll-card';

        const hasVoted = this.votedPolls.has(slide.id);
        const options = slide.pollData.options || ['Yes', 'No'];
        const votes = slide.pollData.votes || [0, 0];
        const totalVotes = votes.reduce((a, b) => a + b, 0);

        let optionsHtml = '';
        options.forEach((opt, idx) => {
          const voteCount = votes[idx] || 0;
          const pct = totalVotes > 0 ? Math.round((voteCount / totalVotes) * 100) : 0;
          optionsHtml += `
            <button type="button" class="status-poll-option-btn" data-opt-idx="${idx}" ${hasVoted ? 'disabled' : ''}>
              ${hasVoted ? `<div class="status-poll-progress-fill" style="width: ${pct}%"></div>` : ''}
              <span class="status-poll-option-label">${this.escape(opt)}</span>
              ${hasVoted ? `<span class="status-poll-option-pct">${pct}%</span>` : ''}
            </button>
          `;
        });

        card.innerHTML = `
          <div class="status-poll-question"><i class="fa-solid fa-square-poll-vertical" style="color: #00ff88; margin-right: 6px;"></i> ${this.escape(slide.pollData.question)}</div>
          <div class="status-poll-options">${optionsHtml}</div>
        `;

        if (!hasVoted) {
          card.querySelectorAll('.status-poll-option-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
              e.stopPropagation();
              const optIdx = parseInt(btn.getAttribute('data-opt-idx'), 10);
              this.votePoll(slide.id, optIdx, slide, container);
            });
          });
        }

        container.appendChild(card);
      } else if (slide.amaPrompt) {
        container.style.display = 'flex';
        const card = document.createElement('div');
        card.className = 'status-ama-card';
        card.innerHTML = `
          <span class="status-ama-badge"><i class="fa-solid fa-comment-dots"></i> ASK ME ANYTHING</span>
          <div class="status-ama-title">${this.escape(slide.amaPrompt)}</div>
          <div class="status-ama-form" onclick="event.stopPropagation();">
            <input type="text" class="status-ama-input" id="statusAmaInputBox" placeholder="Type a question..." maxlength="140" />
            <button type="button" class="status-ama-send-btn" id="statusAmaSendBtn" title="Send question"><i class="fa-solid fa-arrow-up"></i></button>
          </div>
        `;

        const sendBtn = card.querySelector('#statusAmaSendBtn');
        const inputEl = card.querySelector('#statusAmaInputBox');
        if (sendBtn && inputEl) {
          sendBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            const val = inputEl.value.trim();
            if (val) {
              this.submitAmaQuestion(slide, val);
              inputEl.value = '';
              if (window.showNotif) window.showNotif('Question sent to creator via DM!', 'success');
            }
          });
          inputEl.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
              sendBtn.click();
            }
          });
        }

        container.appendChild(card);
      } else {
        container.style.display = 'none';
      }
    }

    async votePoll(statusId, optIdx, slide, container) {
      this.votedPolls.add(statusId);
      localStorage.setItem('nex_voted_polls', JSON.stringify(Array.from(this.votedPolls)));

      if (!slide.pollData.votes) slide.pollData.votes = [0, 0];
      slide.pollData.votes[optIdx] = (slide.pollData.votes[optIdx] || 0) + 1;

      // Re-render immediately with updated percentages
      this.renderInteractiveWidgets(slide, container);

      // Persist to Firestore if available
      try {
        if (window.db && typeof window.updateDoc === 'function' && typeof window.doc === 'function') {
          const statusRef = window.doc(window.db, 'statuses', statusId);
          await window.updateDoc(statusRef, {
            [`pollData.votes.${optIdx}`]: window.increment ? window.increment(1) : 1
          });
        }
      } catch (err) {
        console.warn('[STATUS POLL VOTE]', err);
      }
    }

    submitAmaQuestion(slide, question) {
      if (!slide || !slide.userId) return;
      const creatorUid = slide.userId;
      const text = `[AMA QUESTION on Status]: "${question}"`;

      if (typeof window.sendMessageDirect === 'function') {
        window.sendMessageDirect(creatorUid, text);
      } else if (typeof window.openChat === 'function') {
        window.openChat(creatorUid, slide.username || 'Creator', slide.profilePic || 'logo.jpg', 'direct');
        setTimeout(() => {
          const input = document.getElementById('message-input');
          if (input) {
            input.value = text;
            input.focus();
          }
        }, 300);
      }
    }

    // -------------------------------------------------------------------------
    // 6. SLIDE-UP VIEWERS ANALYTICS DRAWER (SWIPE & INTERACTION ENGINE)
    // -------------------------------------------------------------------------
    bindViewersDrawer() {
      const badge = document.getElementById('statusViewerViewsBadge');
      const drawer = document.getElementById('statusViewersDrawer');
      const drawerContent = document.getElementById('statusViewersDrawerContent');
      const scrim = document.getElementById('statusViewersDrawerScrim');
      const closeBtn = document.getElementById('closeStatusViewersDrawerBtn');
      const searchInput = document.getElementById('statusViewersSearchInput');
      const viewerModal = document.getElementById('statusViewerModal');

      if (badge && badge.dataset.viewsClickBound !== 'true') {
        badge.dataset.viewsClickBound = 'true';
        badge.style.cursor = 'pointer';
        badge.addEventListener('click', (e) => {
          e.stopPropagation();
          this.openViewersDrawer();
        });
      }

      if (scrim) scrim.addEventListener('click', () => this.closeViewersDrawer());
      if (closeBtn) closeBtn.addEventListener('click', () => this.closeViewersDrawer());

      // Touch gesture: Swipe down on drawer content to dismiss
      if (drawerContent && !drawerContent.dataset.gestureBound) {
        drawerContent.dataset.gestureBound = 'true';
        let drawerTouchStartY = 0;
        drawerContent.addEventListener('touchstart', (e) => {
          drawerTouchStartY = e.touches[0].clientY;
        }, { passive: true });

        drawerContent.addEventListener('touchend', (e) => {
          const deltaY = e.changedTouches[0].clientY - drawerTouchStartY;
          if (deltaY > 60) {
            this.closeViewersDrawer();
          }
        }, { passive: true });
      }

      // Touch gesture: Swipe up on story viewer to open viewers drawer for own status
      if (viewerModal && !viewerModal.dataset.swipeUpBound) {
        viewerModal.dataset.swipeUpBound = 'true';
        let viewerTouchStartY = 0;
        let viewerTouchStartX = 0;

        viewerModal.addEventListener('touchstart', (e) => {
          viewerTouchStartY = e.touches[0].clientY;
          viewerTouchStartX = e.touches[0].clientX;
        }, { passive: true });

        viewerModal.addEventListener('touchend', (e) => {
          const deltaY = viewerTouchStartY - e.changedTouches[0].clientY;
          const deltaX = Math.abs(viewerTouchStartX - e.changedTouches[0].clientX);
          // Vertical upward swipe greater than 60px with minimal horizontal drift
          if (deltaY > 60 && deltaX < 80) {
            const ownControls = document.getElementById('statusViewerOwnControls');
            if (ownControls && (ownControls.style.display !== 'none' || ownControls.classList.contains('visible'))) {
              this.openViewersDrawer();
            }
          }
        }, { passive: true });
      }

      if (searchInput) {
        searchInput.addEventListener('input', (e) => {
          const q = e.target.value.toLowerCase().trim();
          document.querySelectorAll('.status-viewer-row-item').forEach(item => {
            const name = item.getAttribute('data-name') || '';
            item.style.display = name.toLowerCase().includes(q) ? 'flex' : 'none';
          });
        });
      }
    }

    async openViewersDrawer() {
      const currentSlide = window.currentStatusSlide || null;
      if (typeof window.openMyStatusDetailsModal === 'function') {
        if (typeof window.setStoryPaused === 'function') {
          window.setStoryPaused(true);
        }
        window.openMyStatusDetailsModal(currentSlide?.id || null);
        return;
      }
      const drawer = document.getElementById('statusViewersDrawer');
      if (!drawer) return;
      drawer.style.display = 'flex';

      // Pause story playback while viewing analytics
      if (typeof window.setStoryPaused === 'function') {
        window.setStoryPaused(true);
      }

      const listContainer = document.getElementById('statusViewersListContainer');
      const countChip = document.getElementById('statusViewersDrawerCount');
      if (!listContainer) return;

      listContainer.innerHTML = '<div class="status-viewers-empty"><i class="fa-solid fa-spinner fa-spin" style="color: #00ff88;"></i><p class="status-viewers-empty-title">Loading viewer analytics...</p></div>';

      // Current active slide inspection
      let viewers = [];

      if (currentSlide && currentSlide.viewersList && Array.isArray(currentSlide.viewersList)) {
        viewers = currentSlide.viewersList;
      } else if (currentSlide && currentSlide.id && window.db && typeof window.collection === 'function') {
        // Fetch real-time viewer subcollection from Firestore
        try {
          const viewsCol = window.collection(window.db, 'statuses', currentSlide.id, 'views');
          const snap = await window.getDocs(viewsCol);
          snap.forEach(docSnap => {
            viewers.push({ id: docSnap.id, uid: docSnap.id, ...docSnap.data() });
          });
        } catch (_) {}
      }

      // If slide has viewers array directly on doc
      if (viewers.length === 0 && currentSlide && Array.isArray(currentSlide.viewers)) {
        currentSlide.viewers.forEach(v => {
          if (typeof v === 'string') {
            viewers.push({ id: v, uid: v, username: 'Contact', avatarUrl: 'logo.jpg' });
          } else if (typeof v === 'object' && v !== null) {
            viewers.push(v);
          }
        });
      }

      // Update total count chip
      if (countChip) countChip.textContent = `${viewers.length} Views`;

      // Update mini avatars stack on own controls pill
      const miniAvatars = document.getElementById('statusViewsMiniAvatars');
      if (miniAvatars) {
        miniAvatars.innerHTML = '';
        const topViewers = viewers.slice(0, 3);
        topViewers.forEach(v => {
          const img = document.createElement('img');
          img.className = 'status-views-mini-avatar-thumb';
          img.src = v.avatarUrl || 'logo.jpg';
          img.alt = v.username || 'Viewer';
          img.onerror = () => { img.src = 'logo.jpg'; };
          miniAvatars.appendChild(img);
        });
      }

      if (viewers.length === 0) {
        listContainer.innerHTML = `
          <div class="status-viewers-empty">
            <div class="status-viewers-empty-icon-wrap">
              <i class="fa-solid fa-eye-slash"></i>
            </div>
            <p class="status-viewers-empty-title">No views recorded yet</p>
            <span class="status-viewers-empty-hint">When contacts view your status, their profile, timestamps, and reactions will appear here in real time.</span>
          </div>
        `;
        return;
      }

      // Sort viewers newest first
      viewers.sort((a, b) => (b.viewedAt || 0) - (a.viewedAt || 0));

      listContainer.innerHTML = '';
      const reactionIconsMap = {
        heart: 'fa-heart',
        fire: 'fa-fire',
        clap: 'fa-hands-clapping',
        laugh: 'fa-face-laugh-squint',
        wow: 'fa-face-surprise',
        bolt: 'fa-bolt'
      };
      const reactionColorsMap = {
        heart: '#ef4444',
        fire: '#f97316',
        clap: '#eab308',
        laugh: '#facc15',
        wow: '#06b6d4',
        bolt: '#00ff88'
      };

      viewers.forEach(v => {
        const row = document.createElement('div');
        row.className = 'status-viewer-row-item';
        row.setAttribute('data-name', v.username || 'User');

        let timeStr = 'Recently';
        if (v.viewedAt) {
          const diffMs = Date.now() - v.viewedAt;
          const mins = Math.floor(diffMs / 60000);
          const hours = Math.floor(diffMs / 3600000);
          if (mins < 1) timeStr = 'Just now';
          else if (mins < 60) timeStr = `${mins}m ago`;
          else if (hours < 24) timeStr = `${hours}h ago`;
          else timeStr = new Date(v.viewedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        }

        let reactionBadge = '';
        if (v.reaction && reactionIconsMap[v.reaction]) {
          const iconClass = reactionIconsMap[v.reaction];
          const iconColor = reactionColorsMap[v.reaction] || '#00ff88';
          reactionBadge = `
            <div class="status-viewer-row-reaction-badge" title="Reacted: ${this.escape(v.reaction)}">
              <i class="fa-solid ${iconClass}" style="color: ${iconColor};"></i>
            </div>
          `;
        }

        const safeAvatar = this.escape(v.avatarUrl || 'logo.jpg');
        const safeName = this.escape(v.username || 'User');
        const targetUid = this.escape(v.uid || v.id || '');

        row.innerHTML = `
          <div class="status-viewer-row-left">
            <img src="${safeAvatar}" alt="${safeName}" class="status-viewer-row-avatar" onerror="this.src='logo.jpg'" />
            <div class="status-viewer-row-info">
              <span class="status-viewer-row-name">${safeName}</span>
              <span class="status-viewer-row-time"><i class="fa-solid fa-clock"></i> ${timeStr}</span>
            </div>
          </div>
          <div class="status-viewer-row-actions">
            ${reactionBadge}
            ${targetUid ? `
              <button type="button" class="status-viewer-dm-btn" data-uid="${targetUid}" data-name="${safeName}" data-pic="${safeAvatar}" title="Message ${safeName}">
                <i class="fa-solid fa-paper-plane"></i>
              </button>
            ` : ''}
          </div>
        `;

        const dmBtn = row.querySelector('.status-viewer-dm-btn');
        if (dmBtn) {
          dmBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.closeViewersDrawer();
            if (typeof window.closeStatusViewerModal === 'function') {
              window.closeStatusViewerModal();
            } else {
              const modal = document.getElementById('statusViewerModal');
              if (modal) modal.style.display = 'none';
            }
            if (typeof window.openChat === 'function') {
              window.openChat(targetUid, safeName, safeAvatar, 'direct');
            }
          });
        }

        listContainer.appendChild(row);
      });
    }

    closeViewersDrawer() {
      const drawer = document.getElementById('statusViewersDrawer');
      if (drawer) drawer.style.display = 'none';
      const search = document.getElementById('statusViewersSearchInput');
      if (search) search.value = '';

      // Resume story playback if open
      if (typeof window.setStoryPaused === 'function') {
        window.setStoryPaused(false);
      }
    }

    // -------------------------------------------------------------------------
    // 7. PRE-UPLOAD WEBP IMAGE COMPRESSION PIPELINE
    // -------------------------------------------------------------------------
    async optimizeImage(file, maxDimension = 1440, quality = 0.82) {
      if (!file || !file.type.startsWith('image/') || file.type.includes('gif')) {
        return file; // Pass through non-images or GIFs
      }

      return new Promise((resolve) => {
        const objUrl = URL.createObjectURL(file);
        const img = new Image();
        img.src = objUrl;

        const cleanup = () => {
          try { URL.revokeObjectURL(objUrl); } catch (_) {}
        };

        img.onload = () => {
          cleanup();
          let width = img.width;
          let height = img.height;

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

          canvas.toBlob((blob) => {
            canvas.width = 0;
            canvas.height = 0; // Release backing surface immediately
            if (blob && blob.size < file.size) {
              const optimizedFile = new File([blob], file.name.replace(/\.[^.]+$/, '.webp'), {
                type: 'image/webp'
              });
              resolve(optimizedFile);
            } else {
              resolve(file);
            }
          }, 'image/webp', quality);
        };

        img.onerror = () => {
          cleanup();
          resolve(file);
        };
      });
    }

    // -------------------------------------------------------------------------
    // 8. PREDICTIVE NEXT-SLIDE MEDIA PRELOADER
    // -------------------------------------------------------------------------
    preloadNextSlide(slide) {
      if (!slide || !slide.mediaUrl || this.preloadCache.has(slide.mediaUrl)) return;
      this.preloadCache.add(slide.mediaUrl);

      if (slide.mediaType === 'video') {
        const vid = document.createElement('video');
        vid.preload = 'auto';
        vid.src = slide.mediaUrl;
      } else if (slide.mediaType === 'image') {
        const img = new Image();
        img.src = slide.mediaUrl;
      }
    }

    escape(str) {
      if (!str) return '';
      return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }
  }

  const instance = new NexStatusEliteSuite();
  if (typeof window !== 'undefined') {
    window.NexStatusEliteSuite = instance;
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => instance.init());
    } else {
      instance.init();
    }
  }
})();

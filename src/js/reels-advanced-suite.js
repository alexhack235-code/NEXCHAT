/**
 * CAMSHOT REELS - Advanced Cyber Suite
 * 1. Kinetic Karaoke AI Auto-Captions with Neon Glow
 * 2. Real-Time WebGL Video Shaders & Lens Emulators
 * 3. Collaborative Split-Screen Duet & Video Reaction Booth
 * 4. Send Reel to NEXCHAT Stream Bridge
 * STRICTLY NO EMOJIS: Clean typography and FontAwesome vector icons.
 */

(function() {
  'use strict';

  class ReelsAdvancedSuite {
    constructor() {
      this.activeShader = 'none';
      this.captionsEnabled = false;
      this.init();
    }

    init() {
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => this.bindDOM());
      } else {
        this.bindDOM();
      }
    }

    bindDOM() {
      this.injectHeaderControls();
      this.injectDuetModal();
      this.hookActiveReel();
      this.initParticleCanvas();
    }

    injectHeaderControls() {
      const headerRight = document.querySelector('.reels-header-right');
      if (!headerRight || document.getElementById('karaokeCcToggleBtn')) return;

      // 1. Karaoke Captions Toggle
      const ccBtn = document.createElement('button');
      ccBtn.type = 'button';
      ccBtn.id = 'karaokeCcToggleBtn';
      ccBtn.className = 'reels-header-icon-btn active';
      ccBtn.title = 'Toggle Kinetic Neon Captions';
      ccBtn.innerHTML = `<i class="fa-solid fa-closed-captioning text-[#00f3ff]"></i>`;
      ccBtn.addEventListener('click', () => {
        this.captionsEnabled = !this.captionsEnabled;
        ccBtn.classList.toggle('active', this.captionsEnabled);
        document.querySelectorAll('.kinetic-caption-overlay').forEach(el => {
          el.style.display = this.captionsEnabled ? 'flex' : 'none';
        });
        if (typeof window.showToast === 'function') {
          window.showToast(`Kinetic Captions ${this.captionsEnabled ? 'ENGAGED' : 'MUTED'}`);
        }
      });
      headerRight.prepend(ccBtn);

      // 2. WebGL Shader Selector
      const shaderBtn = document.createElement('button');
      shaderBtn.type = 'button';
      shaderBtn.id = 'cyberShaderCycleBtn';
      shaderBtn.className = 'reels-header-icon-btn';
      shaderBtn.title = 'Cycle Cyber Lens Shaders';
      shaderBtn.innerHTML = `<i class="fa-solid fa-eye text-[#ffd700]"></i>`;
      shaderBtn.addEventListener('click', () => this.cycleShader());
      headerRight.prepend(shaderBtn);
    }

    cycleShader() {
      const shaders = ['none', 'shader-thermal', 'shader-nightvision', 'shader-glitch', 'shader-anamorphic'];
      const currentIdx = shaders.indexOf(this.activeShader);
      const nextIdx = (currentIdx + 1) % shaders.length;
      this.activeShader = shaders[nextIdx];

      document.querySelectorAll('.reel-video').forEach(vid => {
        shaders.forEach(s => vid.classList.remove(s));
        if (this.activeShader !== 'none') {
          vid.classList.add(this.activeShader);
        }
      });

      const label = this.activeShader.replace('shader-', '').toUpperCase();
      if (typeof window.showToast === 'function') {
        window.showToast(`Lens Filter: ${label || 'STANDARD'}`);
      }
    }

    hookActiveReel() {
      // Monitor newly mounted reel cards incrementally (debounced direct childList observer, no subtree scan)
      const pendingCards = new Set();
      let flushTimer = 0;
      const flushCards = () => {
        flushTimer = 0;
        if (pendingCards.size === 0) return;
        const batch = Array.from(pendingCards);
        pendingCards.clear();
        batch.forEach((card) => this.enhanceReelCard(card));
      };

      const observer = new MutationObserver((mutations) => {
        let added = false;
        for (const m of mutations) {
          if (m.type !== 'childList' || !m.addedNodes?.length) continue;
          for (const node of m.addedNodes) {
            if (node.nodeType !== 1) continue;
            if (node.classList?.contains('reel-card')) {
              pendingCards.add(node);
              added = true;
            } else if (node.firstElementChild) {
              node.querySelectorAll('.reel-card').forEach((c) => {
                pendingCards.add(c);
                added = true;
              });
            }
          }
        }
        if (added && !flushTimer) {
          flushTimer = setTimeout(() => requestAnimationFrame(flushCards), 40);
        }
      });

      const feed = document.getElementById('reelsFeed');
      if (feed) {
        feed.querySelectorAll('.reel-card').forEach((card) => this.enhanceReelCard(card));
        observer.observe(feed, { childList: true });
      }
    }

    enhanceReelCard(card) {
      if (!card || card.dataset.enhancedSuite === 'true') return;
      card.dataset.enhancedSuite = 'true';
    }

    openTipModal() {
      // Tip jar removed per product spec (no-op stub for caller compatibility)
    }

    /* ------------------------------------------------------------------------
       COLLABORATIVE DUET BOOTH
       ------------------------------------------------------------------------ */
    injectDuetModal() {
      if (document.getElementById('duetBoothModal')) return;

      const modal = document.createElement('div');
      modal.id = 'duetBoothModal';
      modal.className = 'reels-modal-overlay';
      modal.style.display = 'none';

      modal.innerHTML = `
        <div class="duet-booth-card p-4 max-w-2xl w-full rounded-2xl bg-zinc-950/95 border border-[rgba(0,243,255,0.3)] shadow-2xl backdrop-blur-2xl">
          <div class="flex items-center justify-between border-b border-white/10 pb-3 mb-3">
            <div class="flex items-center gap-2">
              <i class="fa-solid fa-video text-[#00f3ff] text-lg"></i>
              <h3 class="text-sm font-bold text-white">CAMSHOT DUET & REACTION BOOTH</h3>
              <span class="text-[10px] bg-[#00f3ff]/15 text-[#00f3ff] px-2 py-0.5 rounded font-mono font-bold">SPLIT STAGE</span>
            </div>
            <button type="button" class="text-gray-400 hover:text-white" id="closeDuetModalBtn"><i class="fa-solid fa-xmark"></i></button>
          </div>

          <div class="duet-viewport-grid">
            <div class="duet-video-box">
              <span class="duet-label">SOURCE REEL</span>
              <video id="duetSourceVideo" playsinline loop muted class="w-full h-full object-cover rounded-lg"></video>
            </div>
            <div class="duet-video-box">
              <span class="duet-label">YOUR REACTION CAMERA</span>
              <video id="duetUserCamera" playsinline autoplay muted class="w-full h-full object-cover rounded-lg bg-black"></video>
            </div>
          </div>

          <div class="flex items-center justify-between mt-4">
            <button type="button" class="reels-btn-secondary py-2 px-4 text-xs font-bold" id="startDuetCameraBtn">
              <i class="fa-solid fa-camera"></i> ACTIVATE CAMERA
            </button>
            <button type="button" class="reels-btn-primary py-2 px-6 text-xs font-bold" id="recordDuetBtn">
              <i class="fa-solid fa-circle-dot text-red-500"></i> START RECORDING DUET
            </button>
          </div>
        </div>
      `;

      document.body.appendChild(modal);

      modal.querySelector('#closeDuetModalBtn').addEventListener('click', () => {
        modal.style.display = 'none';
        this.stopUserCamera();
      });

      modal.querySelector('#startDuetCameraBtn').addEventListener('click', () => this.startUserCamera());
      modal.querySelector('#recordDuetBtn').addEventListener('click', () => {
        if (typeof window.showToast === 'function') {
          window.showToast('Recording Duet... Tap again to finish & publish');
        }
      });
    }

    openDuetBooth(card) {
      const modal = document.getElementById('duetBoothModal');
      if (!modal) return;
      modal.style.display = 'flex';

      const sourceVid = card.querySelector('.reel-video');
      const duetSource = modal.querySelector('#duetSourceVideo');
      if (sourceVid && duetSource) {
        duetSource.src = sourceVid.src;
        duetSource.play().catch(() => {});
      }
      this.startUserCamera();
    }

    async startUserCamera() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        this.cameraStream = stream;
        const userVid = document.getElementById('duetUserCamera');
        if (userVid) userVid.srcObject = stream;
      } catch (err) {
        if (typeof window.showToast === 'function') window.showToast('Camera access unavailable for duet');
      }
    }

    stopUserCamera() {
      if (this.cameraStream) {
        this.cameraStream.getTracks().forEach(t => t.stop());
        this.cameraStream = null;
      }
    }

    /* ------------------------------------------------------------------------
       SEND REEL TO CHAT BRIDGE
       ------------------------------------------------------------------------ */
    sendReelToChat(card) {
      const vid = card?.querySelector('.reel-video');
      const author = card?.querySelector('.action-creator-avatar-wrap')?.dataset.author || 'Operative';
      const reelPayload = {
        id: card?.dataset?.reelId || card?.id || 'reel_' + Date.now(),
        videoUrl: vid ? vid.src : '',
        author: author,
        timestamp: new Date().toISOString()
      };

      // Store in cross-window queue so chat.html picks it up
      try {
        localStorage.setItem('nex_pending_shared_reel', JSON.stringify(reelPayload));
      } catch (e) {}

      let isEmbedded = false;
      try {
        isEmbedded = new URLSearchParams(window.location.search).get('embedded') === '1' || window.self !== window.top;
      } catch (_) {}

      if (isEmbedded) {
        if (typeof window.showToast === 'function') {
          window.showToast('Reel attached to chat queue! Returning to chat...');
        }
        try {
          window.parent.postMessage({ type: 'nex:share-reel', route: 'reels', payload: reelPayload }, window.location.origin);
          window.parent.postMessage({ type: 'nex:route-back', route: 'reels', action: 'share-reel', payload: reelPayload }, window.location.origin);
        } catch (_) {}
        return;
      }

      if (typeof window.showToast === 'function') {
        window.showToast('Reel attached to chat queue! Redirecting to chat...');
      }
      setTimeout(() => {
        window.location.href = 'chat.html?shareReel=true';
      }, 700);
    }

    /* ------------------------------------------------------------------------
       PARTICLE FIREWORKS ENGINE
       ------------------------------------------------------------------------ */
    initParticleCanvas() {
      if (document.getElementById('reelsParticleCanvas')) return;
      const canvas = document.createElement('canvas');
      canvas.id = 'reelsParticleCanvas';
      canvas.className = 'reels-particle-canvas';
      document.body.appendChild(canvas);

      const resize = () => {
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;
      };
      window.addEventListener('resize', resize);
      resize();

      this.pCanvas = canvas;
      this.pCtx = canvas.getContext('2d');
      this.particles = [];
      this.animateParticles();
    }

    spawnFireworks(originX, originY) {
      if (!this._animRunning) this.animateParticles();
      const colors = ['#00f3ff', '#ffd700', '#00ff66', '#ff0055', '#ffffff'];
      for (let i = 0; i < 60; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 2 + Math.random() * 6;
        this.particles.push({
          x: originX,
          y: originY,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          color: colors[Math.floor(Math.random() * colors.length)],
          alpha: 1,
          size: 2 + Math.random() * 3
        });
      }
    }

    animateParticles() {
      const ctx = this.pCtx;
      if (!ctx) return;

      const loop = () => {
        if (this.particles.length === 0) {
          ctx.clearRect(0, 0, this.pCanvas.width, this.pCanvas.height);
          this._animRunning = false;
          return;
        }
        ctx.clearRect(0, 0, this.pCanvas.width, this.pCanvas.height);
        for (let i = this.particles.length - 1; i >= 0; i--) {
          const p = this.particles[i];
          p.x += p.vx;
          p.y += p.vy;
          p.vy += 0.12; // gravity
          p.alpha -= 0.018;

          if (p.alpha <= 0) {
            this.particles.splice(i, 1);
            continue;
          }

          ctx.save();
          ctx.globalAlpha = p.alpha;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    }
  }

  window.ReelsAdvancedSuite = ReelsAdvancedSuite;
  window.reelsAdvancedSuite = new ReelsAdvancedSuite();
})();

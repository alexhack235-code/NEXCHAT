/**
 * =============================================================================
 * NEXCHAT - LIVE GROUP VIBE SYNC (Ambient Mood Ring & Group Vibe Surge)
 * Module: src/js/group-vibe-sync.js
 * Exposes: window.NexGroupVibeSync
 * =============================================================================
 * Capabilities:
 * - Mounts an ambient pulsing Vibe Ring (<canvas> neon aura + mini mood pill)
 *   onto `#activeChatHeader` and `.chat-detail-header` whenever a group chat is active.
 * - Tap or long-press opens a radial 6-mood picker (Hype, Chill, Electric, Love,
 *   Chaotic, Winning — crisp FontAwesome 6 icons) with a 3-minute per-group cooldown.
 * - Syncs `group_vibes/{chatId}` in Firestore (rolling 10-minute window) with
 *   localStorage + BroadcastChannel fallback.
 * - Live-interpolates header glow HSL color across recent votes using circular
 *   hue blending and zero per-frame allocations in rAF.
 * - Triggers GROUP VIBE SURGE (pooled Canvas 2D particle burst + procedural
 *   Web Audio synth chord stab + Surge banner) when >= 70% of recent votes align.
 * =============================================================================
 */

(function (global) {
  'use strict';

  const FIRESTORE_COLLECTION = 'group_vibes';
  const CACHE_STORAGE_KEY = 'nex_group_vibes_cache_v1';
  const COOLDOWN_PREFIX = 'nex_group_vibe_cd_';
  const CHANNEL_NAME = 'nex_group_vibe_sync';
  const ROLLING_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
  const COOLDOWN_MS = 3 * 60 * 1000; // 3 minutes
  const SURGE_THRESHOLD = 0.70; // >= 70%
  const SURGE_COOLDOWN_MS = 12000;
  const PARTICLE_POOL_SIZE = 84;

  const MOODS = [
    {
      key: 'hype',
      label: 'Hype',
      icon: 'fa-fire',
      hue: 18,
      sat: 96,
      light: 55,
      hex: '#ff5e1a',
      hex2: '#ff2e63',
      chord: [261.63, 329.63, 392.00, 523.25], // C major radiant
      angleDeg: -90
    },
    {
      key: 'chill',
      label: 'Chill',
      icon: 'fa-snowflake',
      hue: 190,
      sat: 94,
      light: 56,
      hex: '#00f2fe',
      hex2: '#38bdf8',
      chord: [220.00, 261.63, 329.63, 392.00], // Am7 lush chill
      angleDeg: -30
    },
    {
      key: 'electric',
      label: 'Electric',
      icon: 'fa-bolt',
      hue: 274,
      sat: 90,
      light: 64,
      hex: '#a855f7',
      hex2: '#00f2fe',
      chord: [293.66, 369.99, 440.00, 587.33], // D major spark
      angleDeg: 30
    },
    {
      key: 'love',
      label: 'Love',
      icon: 'fa-heart',
      hue: 338,
      sat: 92,
      light: 60,
      hex: '#ff2a7a',
      hex2: '#fb7185',
      chord: [349.23, 440.00, 523.25, 659.25], // Fmaj7 warm
      angleDeg: 90
    },
    {
      key: 'chaotic',
      label: 'Chaotic',
      icon: 'fa-skull',
      hue: 148,
      sat: 100,
      light: 50,
      hex: '#00ff66',
      hex2: '#a3e635',
      chord: [246.94, 311.13, 369.99, 493.88], // B diminished rave
      angleDeg: 150
    },
    {
      key: 'winning',
      label: 'Winning',
      icon: 'fa-star',
      hue: 46,
      sat: 96,
      light: 54,
      hex: '#facc15',
      hex2: '#fb923c',
      chord: [392.00, 493.88, 587.33, 783.99], // G major fanfare
      angleDeg: 210
    }
  ];

  const MOOD_MAP = Object.create(null);
  for (let i = 0; i < MOODS.length; i++) {
    MOOD_MAP[MOODS[i].key] = MOODS[i];
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getIdentity() {
    let stored = null;
    try {
      const raw = localStorage.getItem('nexchat_user');
      if (raw) stored = JSON.parse(raw);
    } catch (_) {}

    const secondaryUid = (global.isSecondaryProjectConfigured && global.secondaryDb && global.secondaryDb !== global.db)
      ? global.secondaryAuth?.currentUser?.uid
      : null;
    if (global.isSecondaryProjectConfigured && !secondaryUid) {
      global.ensureSecondaryAuth?.().catch?.(() => {});
    }
    const uid =
      secondaryUid ||
      global.myUID ||
      global.auth?.currentUser?.uid ||
      global.firebaseAuth?.currentUser?.uid ||
      stored?.uid ||
      localStorage.getItem('myUID') ||
      localStorage.getItem('auth_uid') ||
      'u_local_' + (localStorage.getItem('nex_vibe_anon') || (() => {
        const s = Math.random().toString(36).slice(2, 8);
        try { localStorage.setItem('nex_vibe_anon', s); } catch (_) {}
        return s;
      })());

    const name =
      global.myUsername ||
      global.currentUsername ||
      global.currentUserName ||
      global.auth?.currentUser?.displayName ||
      stored?.username ||
      stored?.displayName ||
      'Operative';

    return { uid: String(uid), name: String(name) };
  }

  function getFirestoreHandles() {
    const nf = global.nexSecondaryFirestore || global.nexFirestore;
    if (nf && nf.db && nf.doc && nf.setDoc && nf.onSnapshot) {
      return nf;
    }
    const targetDb = global.secondaryDb || global.db;
    if (targetDb && global.doc && global.setDoc && global.onSnapshot) {
      return {
        db: targetDb,
        doc: global.doc,
        getDoc: global.getDoc,
        setDoc: global.setDoc,
        updateDoc: global.updateDoc,
        onSnapshot: global.onSnapshot,
        serverTimestamp: global.serverTimestamp
      };
    }
    return null;
  }

  function getAudioCtx() {
    try {
      if (typeof global.getAudioContext === 'function') {
        const ctx = global.getAudioContext();
        if (ctx) return ctx;
      }
      if (global.NexGroupChatSuite && typeof global.NexGroupChatSuite.getAudioContext === 'function') {
        const ctx = global.NexGroupChatSuite.getAudioContext();
        if (ctx) return ctx;
      }
      if (!global.__nexVibeAudioCtx) {
        const AC = global.AudioContext || global.webkitAudioContext;
        if (AC) global.__nexVibeAudioCtx = new AC();
      }
      if (global.__nexVibeAudioCtx && global.__nexVibeAudioCtx.state === 'suspended') {
        global.__nexVibeAudioCtx.resume().catch(() => {});
      }
      return global.__nexVibeAudioCtx || null;
    } catch (_) {
      return null;
    }
  }

  function safeKey(uid) {
    return String(uid || 'anon').replace(/[^A-Za-z0-9_-]/g, '_') || 'anon';
  }

  function lerpAngleDeg(currentDeg, targetDeg, factor) {
    let diff = ((targetDeg - currentDeg + 540) % 360) - 180;
    return (currentDeg + diff * factor + 360) % 360;
  }

  class NexGroupVibeSyncEngine {
    constructor() {
      this.activeChatId = null;
      this.activeChatType = null;
      this.cache = this.loadCache();
      this.unsubFirestore = null;
      this.channel = null;
      this.windowSweepTimer = null;
      this.cooldownTimer = null;

      // Live interpolated HSL state (zero-allocation scalars)
      this.curH = 165;
      this.curS = 88;
      this.curL = 54;
      this.targetH = 165;
      this.targetS = 88;
      this.targetL = 54;
      this.pulsePhase = 0;
      this.activeEnergy = 0.25;
      this.ringRafId = null;
      this.lastFrameTs = 0;

      // Surge deduplication & pooled particle buffers
      this.lastSurgeByChat = Object.create(null);
      this.hydratedChats = Object.create(null);
      this.surgeRafId = null;
      this.pX = new Float32Array(PARTICLE_POOL_SIZE);
      this.pY = new Float32Array(PARTICLE_POOL_SIZE);
      this.pVx = new Float32Array(PARTICLE_POOL_SIZE);
      this.pVy = new Float32Array(PARTICLE_POOL_SIZE);
      this.pSize = new Float32Array(PARTICLE_POOL_SIZE);
      this.pLife = new Float32Array(PARTICLE_POOL_SIZE);
      this.pMaxLife = new Float32Array(PARTICLE_POOL_SIZE);
      this.pTone = new Uint8Array(PARTICLE_POOL_SIZE);

      // Mounted DOM refs
      this.ringTargets = [];
      this.pills = [];
      this.pickerModal = null;

      this.setupChannel();
    }

    setupChannel() {
      try {
        if (typeof BroadcastChannel !== 'undefined') {
          this.channel = new BroadcastChannel(CHANNEL_NAME);
          this.channel.onmessage = (ev) => {
            const payload = ev && ev.data;
            if (!payload || !payload.chatId) return;
            this.cache[payload.chatId] = payload.doc;
            this.saveCache();
            if (payload.chatId === this.activeChatId && this.activeChatType === 'group') {
              this.evaluateVibeState(payload.doc, true);
            }
          };
        }
      } catch (_) {}

      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', () => {
          if (document.hidden) {
            this.stopRingLoop();
          } else if (this.activeChatType === 'group' && this.activeChatId) {
            this.startRingLoop();
          }
        });
      }
    }

    loadCache() {
      try {
        const raw = localStorage.getItem(CACHE_STORAGE_KEY);
        return raw ? JSON.parse(raw) : {};
      } catch (_) {
        return {};
      }
    }

    saveCache() {
      try {
        localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(this.cache));
      } catch (_) {}
    }

    // -------------------------------------------------------------------------
    // PUBLIC: onChatOpened(chatId, chatType)
    // -------------------------------------------------------------------------
    onChatOpened(chatId, chatType) {
      this.cleanupSubscription();

      if (!chatId || chatType !== 'group') {
        this.activeChatId = chatId || null;
        this.activeChatType = chatType || 'direct';
        this.unmountHeaderUi();
        return;
      }

      this.activeChatId = String(chatId);
      this.activeChatType = 'group';

      this.mountHeaderUi();
      this.startRingLoop();

      // Apply cached state immediately
      const cached = this.cache[this.activeChatId] || { chatId: this.activeChatId, votes: {} };
      this.evaluateVibeState(cached, false);

      // Subscribe to Firestore `group_vibes/{chatId}`
      this.subscribeFirestore(this.activeChatId);

      // Periodic 10-minute rolling window refresh
      this.windowSweepTimer = setInterval(() => {
        if (this.activeChatType === 'group' && this.activeChatId) {
          const docData = this.cache[this.activeChatId] || { chatId: this.activeChatId, votes: {} };
          this.evaluateVibeState(docData, false);
        }
      }, 10000);
    }

    unmount() {
      this.cleanupSubscription();
      this.activeChatId = null;
      this.activeChatType = null;
      this.unmountHeaderUi();
      this.closePicker();
    }

    cleanupSubscription() {
      if (this.unsubFirestore) {
        try { this.unsubFirestore(); } catch (_) {}
        this.unsubFirestore = null;
      }
      if (this.windowSweepTimer) {
        clearInterval(this.windowSweepTimer);
        this.windowSweepTimer = null;
      }
    }

    subscribeFirestore(chatId) {
      const fs = getFirestoreHandles();
      if (!fs) return;
      try {
        const ref = fs.doc(fs.db, FIRESTORE_COLLECTION, chatId);
        this.unsubFirestore = fs.onSnapshot(
          ref,
          (snap) => {
            if (this.activeChatId !== chatId || this.activeChatType !== 'group') return;
            const data = snap && snap.exists() ? snap.data() : { chatId, votes: {} };
            const normalized = this.mergeDocs(this.cache[chatId], data, chatId);
            this.cache[chatId] = normalized;
            this.saveCache();
            const allowSurge = Boolean(this.hydratedChats[chatId]);
            this.hydratedChats[chatId] = true;
            this.evaluateVibeState(normalized, allowSurge);
          },
          () => {}
        );
      } catch (_) {}
    }

    mergeDocs(localDoc, remoteDoc, chatId) {
      const mergedVotes = Object.assign({}, localDoc?.votes || {}, remoteDoc?.votes || {});
      const now = Date.now();
      const pruned = {};
      Object.keys(mergedVotes).forEach((k) => {
        const v = mergedVotes[k];
        if (v && v.mood && MOOD_MAP[v.mood] && (now - Number(v.timestamp || 0)) <= ROLLING_WINDOW_MS) {
          pruned[k] = v;
        }
      });
      return {
        chatId,
        votes: pruned,
        updatedAtMs: Math.max(Number(localDoc?.updatedAtMs || 0), Number(remoteDoc?.updatedAtMs || 0), now)
      };
    }

    // -------------------------------------------------------------------------
    // HEADER AMBIENT VIBE RING & MINI MOOD PILL MOUNT
    // -------------------------------------------------------------------------
    mountHeaderUi() {
      if (typeof document === 'undefined') return;
      this.ringTargets = [];
      this.pills = [];

      // 1. Mount onto .chat-detail-header (visible on mobile & desktop active chat)
      const detailHeader = document.querySelector('#chatDetailView .chat-detail-header, .chat-detail-header');
      if (detailHeader) {
        detailHeader.classList.add('nex-vibe-header-active');
        const avatarWrap = detailHeader.querySelector('.header-avatar-container');
        if (avatarWrap) {
          avatarWrap.classList.add('nex-vibe-avatar-wrap');
          let canvas = avatarWrap.querySelector('.nex-vibe-ring-canvas');
          if (!canvas) {
            canvas = document.createElement('canvas');
            canvas.className = 'nex-vibe-ring-canvas';
            canvas.width = 104;
            canvas.height = 104;
            avatarWrap.appendChild(canvas);
          }
          this.bindLongPressAndTap(avatarWrap, { longPressOnly: true });
          this.ringTargets.push({ canvas, ctx: canvas.getContext('2d'), size: 104 });
        }

        // Insert compact mood pill right before .chat-detail-header-actions (not inside actions where mobile/group hides extra buttons)
        let pill = detailHeader.querySelector('#nexVibeHeaderPill');
        const actions = detailHeader.querySelector('.chat-detail-header-actions');
        if (!pill) {
          pill = document.createElement('button');
          pill.type = 'button';
          pill.id = 'nexVibeHeaderPill';
          pill.className = 'nex-vibe-ring-pill is-header-compact';
          pill.title = 'Group Vibe Sync — Tap or Hold to pulse mood';
          pill.setAttribute('aria-label', 'Group Vibe Sync');
          if (actions && actions.parentNode === detailHeader) {
            detailHeader.insertBefore(pill, actions);
          } else {
            detailHeader.appendChild(pill);
          }
          this.bindLongPressAndTap(pill, { longPressOnly: false });
        } else {
          pill.classList.add('is-header-compact');
          if (actions && actions.parentNode === detailHeader && pill.nextElementSibling !== actions) {
            detailHeader.insertBefore(pill, actions);
          }
        }
        pill.style.display = 'inline-flex';
        pill.style.flexShrink = '0';
        this.pills.push(pill);
      }

      // 2. Mount onto #activeChatHeader (top global header active chat summary)
      const activeHdr = document.getElementById('activeChatHeader');
      if (activeHdr) {
        activeHdr.classList.add('nex-vibe-header-active');

        // Wrap avatar in ring holder if not already wrapped
        const activeAvatar = document.getElementById('activeChatAvatar');
        if (activeAvatar) {
          let ringHolder = activeHdr.querySelector('.nex-vibe-active-avatar-wrap');
          if (!ringHolder) {
            ringHolder = document.createElement('div');
            ringHolder.className = 'nex-vibe-active-avatar-wrap';
            activeAvatar.parentNode.insertBefore(ringHolder, activeAvatar);
            ringHolder.appendChild(activeAvatar);
          }
          let canvas = ringHolder.querySelector('.nex-vibe-ring-canvas');
          if (!canvas) {
            canvas = document.createElement('canvas');
            canvas.className = 'nex-vibe-ring-canvas';
            canvas.width = 104;
            canvas.height = 104;
            ringHolder.appendChild(canvas);
          }
          this.bindLongPressAndTap(ringHolder, { longPressOnly: false });
          this.ringTargets.push({ canvas, ctx: canvas.getContext('2d'), size: 104 });
        }

        let miniPill = activeHdr.querySelector('#nexVibeActiveHeaderPill');
        if (!miniPill) {
          miniPill = document.createElement('button');
          miniPill.type = 'button';
          miniPill.id = 'nexVibeActiveHeaderPill';
          miniPill.className = 'nex-vibe-ring-pill is-compact';
          miniPill.title = 'Group Vibe Sync — Tap or Hold to pulse mood';
          activeHdr.appendChild(miniPill);
          this.bindLongPressAndTap(miniPill, { longPressOnly: false });
        }
        miniPill.style.display = 'inline-flex';
        this.pills.push(miniPill);
      }
    }

    unmountHeaderUi() {
      this.stopRingLoop();
      this.ringTargets = [];
      this.pills = [];

      const headers = [
        document.querySelector('#chatDetailView .chat-detail-header, .chat-detail-header'),
        document.getElementById('activeChatHeader')
      ];
      headers.forEach((h) => {
        if (!h) return;
        h.classList.remove('nex-vibe-header-active', 'is-vibe-surging');
        h.style.removeProperty('--nex-vibe-hsl');
        h.style.removeProperty('--nex-vibe-glow');
        h.style.removeProperty('--nex-vibe-border');
      });

      document.querySelectorAll('.nex-vibe-ring-canvas').forEach((c) => { c.style.display = 'none'; });
      document.querySelectorAll('.nex-vibe-ring-pill').forEach((p) => { p.style.display = 'none'; });
    }

    bindLongPressAndTap(el, opts = {}) {
      if (!el || el.dataset.vibeBound === '1') return;
      el.dataset.vibeBound = '1';

      let holdTimer = null;
      let triggeredHold = false;
      let startX = 0;
      let startY = 0;

      const clearHold = () => {
        if (holdTimer) {
          clearTimeout(holdTimer);
          holdTimer = null;
        }
      };

      el.addEventListener('pointerdown', (e) => {
        if (this.activeChatType !== 'group') return;
        triggeredHold = false;
        startX = e.clientX || 0;
        startY = e.clientY || 0;
        clearHold();
        holdTimer = setTimeout(() => {
          triggeredHold = true;
          try { if (navigator.vibrate) navigator.vibrate(25); } catch (_) {}
          this.openPicker();
        }, 420);
      });

      el.addEventListener('pointermove', (e) => {
        if (!holdTimer) return;
        const dx = Math.abs((e.clientX || 0) - startX);
        const dy = Math.abs((e.clientY || 0) - startY);
        if (dx > 12 || dy > 12) clearHold();
      });

      el.addEventListener('pointerup', clearHold);
      el.addEventListener('pointercancel', clearHold);

      el.addEventListener('click', (e) => {
        if (this.activeChatType !== 'group') return;
        if (triggeredHold) {
          e.preventDefault();
          e.stopPropagation();
          triggeredHold = false;
          return;
        }
        if (!opts.longPressOnly) {
          e.preventDefault();
          e.stopPropagation();
          this.openPicker();
        }
      });

      el.addEventListener('contextmenu', (e) => {
        if (this.activeChatType !== 'group') return;
        e.preventDefault();
        e.stopPropagation();
        this.openPicker();
      });
    }

    // -------------------------------------------------------------------------
    // VIBE AGGREGATION (10-MIN ROLLING WINDOW + CIRCULAR HSL INTERPOLATION)
    // -------------------------------------------------------------------------
    getRecentStats(docData) {
      const now = Date.now();
      const votesObj = (docData && docData.votes) ? docData.votes : {};
      const counts = Object.create(null);
      for (let i = 0; i < MOODS.length; i++) counts[MOODS[i].key] = 0;

      const recentVotes = [];
      let sumCos = 0;
      let sumSin = 0;
      let sumS = 0;
      let sumL = 0;

      const keys = Object.keys(votesObj);
      for (let i = 0; i < keys.length; i++) {
        const entry = votesObj[keys[i]];
        if (!entry || !entry.mood || !MOOD_MAP[entry.mood]) continue;
        const ts = Number(entry.timestamp || 0);
        if (now - ts > ROLLING_WINDOW_MS) continue;

        const m = MOOD_MAP[entry.mood];
        counts[m.key] += 1;
        recentVotes.push(entry);

        const rad = (m.hue * Math.PI) / 180;
        sumCos += Math.cos(rad);
        sumSin += Math.sin(rad);
        sumS += m.sat;
        sumL += m.light;
      }

      const total = recentVotes.length;
      let dominantKey = null;
      let dominantCount = 0;
      for (let i = 0; i < MOODS.length; i++) {
        const k = MOODS[i].key;
        if (counts[k] > dominantCount) {
          dominantCount = counts[k];
          dominantKey = k;
        }
      }

      let hue = 165;
      let sat = 88;
      let light = 54;
      if (total > 0) {
        if (Math.abs(sumCos) < 1e-4 && Math.abs(sumSin) < 1e-4) {
          hue = dominantKey ? MOOD_MAP[dominantKey].hue : 165;
        } else {
          hue = ((Math.atan2(sumSin, sumCos) * 180) / Math.PI + 360) % 360;
        }
        sat = sumS / total;
        light = sumL / total;
      }

      const dominantPct = total > 0 ? dominantCount / total : 0;
      return {
        total,
        counts,
        recentVotes,
        dominantKey,
        dominantMood: dominantKey ? MOOD_MAP[dominantKey] : null,
        dominantCount,
        dominantPct,
        hue,
        sat,
        light
      };
    }

    evaluateVibeState(docData, allowSurge) {
      const stats = this.getRecentStats(docData);
      this.targetH = stats.hue;
      this.targetS = stats.sat;
      this.targetL = stats.light;
      this.activeEnergy = stats.total > 0 ? Math.min(1, 0.35 + stats.total * 0.14) : 0.22;

      this.updateHeaderPills(stats);
      this.updatePickerModalStats(stats);

      if (allowSurge && stats.total > 0 && stats.dominantMood && stats.dominantPct >= SURGE_THRESHOLD) {
        const chatId = this.activeChatId || docData?.chatId || 'group';
        const sig = `${stats.dominantMood.key}:${stats.dominantCount}/${stats.total}`;
        const prev = this.lastSurgeByChat[chatId];
        const now = Date.now();
        if (!prev || (prev.sig !== sig && (now - prev.ts) > 2500) || (now - prev.ts) > SURGE_COOLDOWN_MS) {
          this.lastSurgeByChat[chatId] = { sig, ts: now };
          this.triggerSurge(stats.dominantMood.key, Math.round(stats.dominantPct * 100), stats.total);
        }
      }
    }

    updateHeaderPills(stats) {
      const mood = stats.dominantMood;
      const pct = Math.round(stats.dominantPct * 100);
      for (let i = 0; i < this.pills.length; i++) {
        const pill = this.pills[i];
        if (!pill) continue;
        if (mood && stats.total > 0) {
          pill.innerHTML = `<i class="fa-solid ${mood.icon}"></i><span class="nex-vibe-pill-txt">${escapeHtml(mood.label)}</span><span class="nex-vibe-pill-pct">${pct}%</span>`;
          pill.dataset.mood = mood.key;
          const label = `Group Vibe: ${mood.label} ${pct}% — Tap or Hold to pulse mood`;
          pill.title = label;
          pill.setAttribute('aria-label', label);
        } else {
          pill.innerHTML = `<i class="fa-solid fa-wave-square"></i><span class="nex-vibe-pill-txt">Vibe</span>`;
          pill.dataset.mood = 'neutral';
          pill.title = 'Group Vibe Sync — Tap or Hold to pulse mood';
          pill.setAttribute('aria-label', 'Group Vibe Sync');
        }
      }

      document.querySelectorAll('.nex-vibe-ring-canvas').forEach((c) => {
        c.style.display = 'block';
      });
    }

    // -------------------------------------------------------------------------
    // ZERO-ALLOCATION 60 FPS RING & HEADER HSL GLOW LOOP
    // -------------------------------------------------------------------------
    startRingLoop() {
      if (this.ringRafId) return;
      this.lastFrameTs = (typeof performance !== 'undefined' && typeof performance.now === 'function') ? performance.now() : Date.now();

      const step = (nowTs) => {
        if (this.activeChatType !== 'group' || !this.activeChatId) {
          this.ringRafId = null;
          return;
        }

        const isLowEnd = typeof document !== 'undefined' && document.body?.classList?.contains('nex-low-end');
        const elapsedMs = nowTs - this.lastFrameTs;
        if (isLowEnd && elapsedMs < 200) {
          this.ringRafId = requestAnimationFrame(step);
          return;
        }

        const dt = Math.min(0.05, Math.max(0.004, elapsedMs * 0.001));
        this.lastFrameTs = nowTs;
        this.pulsePhase += dt * (2.1 + this.activeEnergy * 2.2);

        // Smooth circular HSL interpolation
        const lerpRate = Math.min(1, dt * 4.5);
        this.curH = lerpAngleDeg(this.curH, this.targetH, lerpRate);
        this.curS += (this.targetS - this.curS) * lerpRate;
        this.curL += (this.targetL - this.curL) * lerpRate;

        const hInt = Math.round(this.curH);
        const sInt = Math.round(this.curS);
        const lInt = Math.round(this.curL);
        const glowAlpha = (0.28 + Math.sin(this.pulsePhase) * 0.1 + this.activeEnergy * 0.18).toFixed(3);
        const borderAlpha = (0.48 + Math.sin(this.pulsePhase) * 0.18).toFixed(3);

        const hslStr = `hsl(${hInt}, ${sInt}%, ${lInt}%)`;
        const glowStr = `hsla(${hInt}, ${sInt}%, ${lInt}%, ${glowAlpha})`;
        const borderStr = `hsla(${hInt}, ${sInt}%, ${lInt}%, ${borderAlpha})`;

        const detailHeader = document.querySelector('#chatDetailView .chat-detail-header, .chat-detail-header');
        const activeHdr = document.getElementById('activeChatHeader');
        if (detailHeader) {
          detailHeader.style.setProperty('--nex-vibe-hsl', hslStr);
          detailHeader.style.setProperty('--nex-vibe-glow', glowStr);
          detailHeader.style.setProperty('--nex-vibe-border', borderStr);
        }
        if (activeHdr) {
          activeHdr.style.setProperty('--nex-vibe-hsl', hslStr);
          activeHdr.style.setProperty('--nex-vibe-glow', glowStr);
          activeHdr.style.setProperty('--nex-vibe-border', borderStr);
        }

        // Draw neon orbital ring onto mounted <canvas> targets
        const pulseScale = 0.5 + 0.5 * Math.sin(this.pulsePhase);
        for (let i = 0; i < this.ringTargets.length; i++) {
          const t = this.ringTargets[i];
          if (!t || !t.ctx || !t.canvas || !t.canvas.isConnected) continue;
          const ctx = t.ctx;
          const s = t.size;
          const half = s * 0.5;
          const radius = half - 7;

          ctx.clearRect(0, 0, s, s);

          // Ambient soft base ring
          ctx.beginPath();
          ctx.arc(half, half, radius, 0, Math.PI * 2);
          ctx.lineWidth = 4;
          ctx.strokeStyle = borderStr;
          ctx.stroke();

          // Sweeping neon orbital arc
          const startA = this.pulsePhase * 0.9;
          const sweepA = Math.PI * (0.75 + 0.35 * this.activeEnergy);
          ctx.save();
          ctx.beginPath();
          ctx.arc(half, half, radius, startA, startA + sweepA);
          ctx.lineWidth = 4.5 + pulseScale * 1.8;
          ctx.lineCap = 'round';
          ctx.strokeStyle = hslStr;
          if (!isLowEnd) {
            ctx.shadowColor = hslStr;
            ctx.shadowBlur = 10 + pulseScale * 8;
          }
          ctx.stroke();
          ctx.restore();
        }

        this.ringRafId = requestAnimationFrame(step);
      };

      this.ringRafId = requestAnimationFrame(step);
    }

    stopRingLoop() {
      if (this.ringRafId) {
        cancelAnimationFrame(this.ringRafId);
        this.ringRafId = null;
      }
    }

    // -------------------------------------------------------------------------
    // 3-MINUTE COOLDOWN MANAGEMENT
    // -------------------------------------------------------------------------
    getCooldownRemainingMs(chatId) {
      const me = getIdentity();
      const key = `${COOLDOWN_PREFIX}${chatId}_${safeKey(me.uid)}`;
      try {
        const lastTs = parseInt(localStorage.getItem(key) || '0', 10);
        if (!lastTs) return 0;
        return Math.max(0, COOLDOWN_MS - (Date.now() - lastTs));
      } catch (_) {
        return 0;
      }
    }

    recordCooldown(chatId) {
      const me = getIdentity();
      const key = `${COOLDOWN_PREFIX}${chatId}_${safeKey(me.uid)}`;
      try {
        localStorage.setItem(key, String(Date.now()));
      } catch (_) {}
    }

    // -------------------------------------------------------------------------
    // RADIAL 6-MOOD PICKER MODAL
    // -------------------------------------------------------------------------
    openPicker() {
      if (typeof document === 'undefined') return;
      if (this.activeChatType !== 'group' || !this.activeChatId) {
        if (typeof global.showNotif === 'function') {
          global.showNotif('Open a Group Chat to pulse live Group Vibe Sync!', 'info', 2400);
        }
        return;
      }

      this.closePicker();

      const backdrop = document.createElement('div');
      backdrop.id = 'nexGroupVibePickerModal';
      backdrop.className = 'nex-gv-picker-backdrop';
      backdrop.setAttribute('role', 'dialog');
      backdrop.setAttribute('aria-modal', 'true');
      backdrop.setAttribute('aria-label', 'Group Vibe Sync Mood Picker');

      const docData = this.cache[this.activeChatId] || { chatId: this.activeChatId, votes: {} };
      const stats = this.getRecentStats(docData);

      const orbsHtml = MOODS.map((m) => {
        const count = stats.counts[m.key] || 0;
        const angleRad = (m.angleDeg * Math.PI) / 180;
        const radiusPct = 36; // keeps orbs cleanly inside 280px wheel on 394px phones
        const xPct = (50 + Math.cos(angleRad) * radiusPct).toFixed(2);
        const yPct = (50 + Math.sin(angleRad) * radiusPct).toFixed(2);
        return `
          <button type="button"
                  class="nex-gv-radial-orb ${stats.dominantKey === m.key && stats.total > 0 ? 'is-dominant' : ''}"
                  data-mood="${m.key}"
                  style="left:${xPct}%; top:${yPct}%; --orb-color:${m.hex}; --orb-color2:${m.hex2};"
                  aria-label="Vote ${m.label}">
            <span class="nex-gv-orb-icon"><i class="fa-solid ${m.icon}"></i></span>
            <span class="nex-gv-orb-label">${m.label}</span>
            ${count > 0 ? `<span class="nex-gv-orb-count">${count}</span>` : ''}
          </button>
        `;
      }).join('');

      const domLabel = stats.dominantMood && stats.total > 0
        ? `${stats.dominantMood.label} ${Math.round(stats.dominantPct * 100)}%`
        : 'Neutral';

      backdrop.innerHTML = `
        <div class="nex-gv-picker-card">
          <div class="nex-gv-picker-header">
            <div class="nex-gv-picker-title">
              <span class="nex-gv-title-icon"><i class="fa-solid fa-wave-square"></i></span>
              <div>
                <h3>GROUP VIBE SYNC</h3>
                <p>Rolling 10m live mood ring • 70%+ triggers Surge</p>
              </div>
            </div>
            <button type="button" class="nex-gv-close-btn" id="nexGvPickerClose" aria-label="Close">
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>

          <div class="nex-gv-wheel-stage">
            <div class="nex-gv-wheel-ring"></div>
            <div class="nex-gv-wheel-center" id="nexGvWheelCenter">
              <div class="nex-gv-center-icon">
                <i class="fa-solid ${stats.dominantMood ? stats.dominantMood.icon : 'fa-wave-square'}"></i>
              </div>
              <div class="nex-gv-center-status" id="nexGvCenterStatus">${escapeHtml(domLabel)}</div>
              <div class="nex-gv-center-sub" id="nexGvCenterSub">${stats.total} active ${stats.total === 1 ? 'vibe' : 'vibes'}</div>
            </div>
            ${orbsHtml}
          </div>

          <div class="nex-gv-cooldown-bar" id="nexGvCooldownBar"></div>
        </div>
      `;

      document.body.appendChild(backdrop);
      this.pickerModal = backdrop;

      backdrop.querySelector('#nexGvPickerClose')?.addEventListener('click', () => this.closePicker());
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) this.closePicker();
      });

      backdrop.querySelectorAll('.nex-gv-radial-orb').forEach((btn) => {
        btn.addEventListener('click', () => {
          const moodKey = btn.dataset.mood;
          if (moodKey) this.castVote(moodKey);
        });
      });

      this.updateCooldownBar();
      this.cooldownTimer = setInterval(() => this.updateCooldownBar(), 1000);
    }

    closePicker() {
      if (this.cooldownTimer) {
        clearInterval(this.cooldownTimer);
        this.cooldownTimer = null;
      }
      if (this.pickerModal) {
        this.pickerModal.remove();
        this.pickerModal = null;
      }
    }

    updateCooldownBar() {
      if (!this.pickerModal || !this.activeChatId) return;
      const bar = this.pickerModal.querySelector('#nexGvCooldownBar');
      if (!bar) return;
      const rem = this.getCooldownRemainingMs(this.activeChatId);
      const orbs = this.pickerModal.querySelectorAll('.nex-gv-radial-orb');
      if (rem > 0) {
        const secs = Math.ceil(rem / 1000);
        const m = Math.floor(secs / 60);
        const s = secs % 60;
        const timeStr = `${m}:${s < 10 ? '0' : ''}${s}`;
        bar.className = 'nex-gv-cooldown-bar is-cooling';
        bar.innerHTML = `<i class="fa-solid fa-hourglass-half"></i> Cooldown active — next mood pulse in <strong>${timeStr}</strong>`;
        orbs.forEach((b) => { b.disabled = true; });
      } else {
        bar.className = 'nex-gv-cooldown-bar is-ready';
        bar.innerHTML = `<i class="fa-solid fa-sparkles"></i> Tap any mood orb to pulse the group ring (3m cooldown)`;
        orbs.forEach((b) => { b.disabled = false; });
      }
    }

    updatePickerModalStats(stats) {
      if (!this.pickerModal) return;
      const center = this.pickerModal.querySelector('#nexGvWheelCenter');
      const statusEl = this.pickerModal.querySelector('#nexGvCenterStatus');
      const subEl = this.pickerModal.querySelector('#nexGvCenterSub');
      if (center && stats.dominantMood && stats.total > 0) {
        center.style.setProperty('--orb-color', stats.dominantMood.hex);
        const iconEl = center.querySelector('.nex-gv-center-icon i');
        if (iconEl) iconEl.className = `fa-solid ${stats.dominantMood.icon}`;
      }
      if (statusEl) {
        statusEl.textContent = stats.dominantMood && stats.total > 0
          ? `${stats.dominantMood.label} ${Math.round(stats.dominantPct * 100)}%`
          : 'Neutral';
      }
      if (subEl) {
        subEl.textContent = `${stats.total} active ${stats.total === 1 ? 'vibe' : 'vibes'}`;
      }

      this.pickerModal.querySelectorAll('.nex-gv-radial-orb').forEach((btn) => {
        const k = btn.dataset.mood;
        const c = stats.counts[k] || 0;
        btn.classList.toggle('is-dominant', stats.dominantKey === k && stats.total > 0);
        let badge = btn.querySelector('.nex-gv-orb-count');
        if (c > 0) {
          if (!badge) {
            badge = document.createElement('span');
            badge.className = 'nex-gv-orb-count';
            btn.appendChild(badge);
          }
          badge.textContent = String(c);
        } else if (badge) {
          badge.remove();
        }
      });
    }

    // -------------------------------------------------------------------------
    // VOTE SUBMISSION & FIRESTORE SYNC (`group_vibes/{chatId}`)
    // -------------------------------------------------------------------------
    async castVote(moodKey) {
      const mood = MOOD_MAP[moodKey];
      if (!mood) return;
      const chatId = this.activeChatId;
      if (!chatId || this.activeChatType !== 'group') {
        if (typeof global.showNotif === 'function') {
          global.showNotif('Open a Group Chat to send a Vibe pulse!', 'info', 2200);
        }
        return;
      }

      const rem = this.getCooldownRemainingMs(chatId);
      if (rem > 0) {
        const secs = Math.ceil(rem / 1000);
        if (typeof global.showNotif === 'function') {
          global.showNotif(`Vibe cooldown: wait ${secs}s before pulsing again`, 'info', 2200);
        }
        this.updateCooldownBar();
        return;
      }

      await global.ensureSecondaryAuth?.();
      const me = getIdentity();
      const now = Date.now();
      const voteKey = safeKey(me.uid);
      const voteEntry = {
        uid: me.uid,
        name: me.name,
        mood: mood.key,
        timestamp: now
      };

      this.recordCooldown(chatId);

      // Update local rolling document immediately
      const existing = this.cache[chatId] || { chatId, votes: {} };
      const nextVotes = Object.assign({}, existing.votes || {});
      nextVotes[voteKey] = voteEntry;

      // Prune expired entries > 10m
      Object.keys(nextVotes).forEach((k) => {
        if (!nextVotes[k] || (now - Number(nextVotes[k].timestamp || 0)) > ROLLING_WINDOW_MS) {
          delete nextVotes[k];
        }
      });

      const updatedDoc = {
        chatId,
        votes: nextVotes,
        updatedAtMs: now
      };
      this.cache[chatId] = updatedDoc;
      this.saveCache();

      this.evaluateVibeState(updatedDoc, true);
      this.playVoteChime(mood);
      this.updateCooldownBar();

      setTimeout(() => this.closePicker(), 360);

      // Cross-tab BroadcastChannel sync
      try {
        if (this.channel) {
          this.channel.postMessage({ chatId, doc: updatedDoc });
        }
      } catch (_) {}

      // Firestore `group_vibes/{chatId}` persistence
      const fs = getFirestoreHandles();
      if (fs) {
        try {
          const ref = fs.doc(fs.db, FIRESTORE_COLLECTION, chatId);
          await fs.setDoc(
            ref,
            {
              chatId,
              votes: { [voteKey]: voteEntry },
              updatedAtMs: now,
              updatedAt: fs.serverTimestamp ? fs.serverTimestamp() : now
            },
            { merge: true }
          );
        } catch (err) {
          console.warn('[NexGroupVibeSync] Firestore sync notice:', err?.message || err);
        }
      }
    }

    // -------------------------------------------------------------------------
    // GROUP VIBE SURGE (>= 70% CONSENSUS -> PARTICLE BURST + SYNTH CHORD STAB)
    // -------------------------------------------------------------------------
    triggerSurge(moodKey, pct = 100, voteCount = 1) {
      const mood = MOOD_MAP[moodKey] || MOODS[0];
      if (typeof document === 'undefined') return;

      // Pulse headers
      document.querySelectorAll('.nex-vibe-header-active').forEach((h) => {
        h.classList.add('is-vibe-surging');
        setTimeout(() => h.classList.remove('is-vibe-surging'), 2400);
      });

      // Play procedural Web Audio synth chord stab
      this.playSurgeChordStab(mood);

      // Show sleek Surge HUD banner
      const existingBanner = document.getElementById('nexGroupVibeSurgeBanner');
      if (existingBanner) existingBanner.remove();
      const banner = document.createElement('div');
      banner.id = 'nexGroupVibeSurgeBanner';
      banner.className = 'nex-gv-surge-banner';
      banner.style.setProperty('--surge-c1', mood.hex);
      banner.style.setProperty('--surge-c2', mood.hex2);
      banner.innerHTML = `
        <div class="nex-gv-surge-icon"><i class="fa-solid ${mood.icon}"></i></div>
        <div class="nex-gv-surge-copy">
          <strong>GROUP VIBE SURGE</strong>
          <span>${pct}% ${escapeHtml(mood.label.toUpperCase())} (${voteCount} ${voteCount === 1 ? 'vote' : 'votes'})</span>
        </div>
      `;
      document.body.appendChild(banner);
      setTimeout(() => {
        banner.classList.add('is-leaving');
        setTimeout(() => banner.remove(), 350);
      }, 2600);

      // Run pooled Canvas particle burst
      this.spawnSurgeParticles(mood);
    }

    spawnSurgeParticles(mood) {
      if (typeof document === 'undefined') return;
      if (this.surgeRafId) {
        cancelAnimationFrame(this.surgeRafId);
        this.surgeRafId = null;
      }
      const old = document.getElementById('nexGroupVibeSurgeCanvas');
      if (old) old.remove();

      const canvas = document.createElement('canvas');
      canvas.id = 'nexGroupVibeSurgeCanvas';
      canvas.className = 'nex-gv-surge-canvas';
      const vw = Math.max(320, global.innerWidth || 394);
      const vh = Math.max(480, global.innerHeight || 720);
      canvas.width = vw;
      canvas.height = vh;
      document.body.appendChild(canvas);

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        canvas.remove();
        return;
      }

      const originX = vw * 0.5;
      const originY = Math.min(110, vh * 0.14);

      for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
        const angle = (Math.PI * 2 * i) / PARTICLE_POOL_SIZE + (Math.random() - 0.5) * 0.45;
        const speed = 130 + Math.random() * 340;
        this.pX[i] = originX + (Math.random() - 0.5) * 80;
        this.pY[i] = originY + (Math.random() - 0.5) * 20;
        this.pVx[i] = Math.cos(angle) * speed;
        this.pVy[i] = Math.sin(angle) * speed * 0.85 + 60;
        this.pSize[i] = 2.5 + Math.random() * 4.5;
        this.pMaxLife[i] = 1.1 + Math.random() * 0.85;
        this.pLife[i] = this.pMaxLife[i];
        this.pTone[i] = i % 3;
      }

      let lastTs = (typeof performance !== 'undefined' && typeof performance.now === 'function') ? performance.now() : Date.now();
      const renderBurst = (ts) => {
        const dt = Math.min(0.05, Math.max(0.004, (ts - lastTs) * 0.001));
        lastTs = ts;
        ctx.clearRect(0, 0, vw, vh);

        let alive = 0;
        for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
          if (this.pLife[i] <= 0) continue;
          this.pLife[i] -= dt;
          if (this.pLife[i] <= 0) continue;

          alive++;
          this.pVy[i] += 260 * dt;
          this.pVx[i] *= 0.985;
          this.pX[i] += this.pVx[i] * dt;
          this.pY[i] += this.pVy[i] * dt;

          const alpha = Math.max(0, Math.min(1, this.pLife[i] / this.pMaxLife[i]));
          ctx.globalAlpha = alpha;
          ctx.fillStyle = this.pTone[i] === 0 ? mood.hex : (this.pTone[i] === 1 ? mood.hex2 : '#ffffff');
          ctx.beginPath();
          ctx.arc(this.pX[i], this.pY[i], this.pSize[i] * (0.4 + 0.6 * alpha), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;

        if (alive > 0 && canvas.isConnected) {
          this.surgeRafId = requestAnimationFrame(renderBurst);
        } else {
          this.surgeRafId = null;
          canvas.remove();
        }
      };

      this.surgeRafId = requestAnimationFrame(renderBurst);
    }

    playVoteChime(mood) {
      try {
        const ctx = getAudioCtx();
        if (!ctx) return;
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(mood.chord[0] * 1.5, now);
        osc.frequency.exponentialRampToValueAtTime(mood.chord[2] * 1.5, now + 0.12);
        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.2);
      } catch (_) {}
    }

    playSurgeChordStab(mood) {
      try {
        const ctx = getAudioCtx();
        if (!ctx) return;
        const now = ctx.currentTime;

        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.Q.setValueAtTime(3.2, now);
        filter.frequency.setValueAtTime(2800, now);
        filter.frequency.exponentialRampToValueAtTime(420, now + 0.65);

        const masterGain = ctx.createGain();
        masterGain.gain.setValueAtTime(0.001, now);
        masterGain.gain.linearRampToValueAtTime(0.18, now + 0.02);
        masterGain.gain.exponentialRampToValueAtTime(0.001, now + 0.72);

        filter.connect(masterGain);
        masterGain.connect(ctx.destination);

        // Layered synth chord stab + subtle detuned shimmer
        for (let i = 0; i < mood.chord.length; i++) {
          const osc = ctx.createOscillator();
          osc.type = i === 0 ? 'triangle' : 'sawtooth';
          osc.frequency.setValueAtTime(mood.chord[i], now);
          osc.detune.setValueAtTime((i % 2 === 0 ? 1 : -1) * 7, now);
          osc.connect(filter);
          osc.start(now);
          osc.stop(now + 0.74);
        }

        // Sub punch
        const subOsc = ctx.createOscillator();
        const subGain = ctx.createGain();
        subOsc.type = 'sine';
        subOsc.frequency.setValueAtTime(mood.chord[0] * 0.5, now);
        subOsc.frequency.exponentialRampToValueAtTime(55, now + 0.25);
        subGain.gain.setValueAtTime(0.22, now);
        subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
        subOsc.connect(subGain);
        subGain.connect(ctx.destination);
        subOsc.start(now);
        subOsc.stop(now + 0.3);
      } catch (_) {}
    }
  }

  global.NexGroupVibeSync = new NexGroupVibeSyncEngine();
})(typeof window !== 'undefined' ? window : globalThis);

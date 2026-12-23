/**
 * NEXCHAT Funny Group Mute Sticker Swarm & Prank FX Engine
 * ---------------------------------------------------------
 * - GPU-composited transform/opacity animations only (Motion guidance compliant)
 * - Interactive Pause/Resume & Dismiss <button> controls inside top pill bar
 * - Respects @media (prefers-reduced-motion: reduce)
 * - Zero broken URLs: mixes window.nexStickerStore stickers with crisp inline vector SVGs
 * - Strictly zero Unicode emojis in UI chrome (FontAwesome 6 + SVG vector art)
 */
(function (global) {
  'use strict';

  const OVERLAY_ID = 'nexFunnyStickerSwarmOverlay';
  const DUCK_BANNER_ID = 'nexPrankDuckBanner';
  const DRAMA_CARD_ID = 'nexDramaTrailerCard';
  const DEFAULT_DURATION_MS = 4500;

  let _swarmTimer = null;
  let _swarmDeadline = 0;
  let _swarmRemaining = 0;
  let _isPaused = false;
  let _dramaTimer = null;

  const THEME_LABELS = {
    classic: 'Classic Comedy Pack',
    duck: 'Chaos Duck Mode',
    neon: 'Cyber Glitch Pack',
    party: 'Party Confetti Burst'
  };

  // Bespoke crisp vector comic SVG stickers (zero external network URLs)
  const COMIC_SVG_STICKERS = [
    {
      id: 'prank_zip_it',
      name: 'ZIP IT',
      svg: `<svg viewBox="0 0 180 180" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <rect x="14" y="22" width="152" height="136" rx="28" fill="#0f172a" stroke="#ffffff" stroke-width="6"/>
        <rect x="34" y="76" width="112" height="24" rx="10" fill="#fbbf24" stroke="#000" stroke-width="4"/>
        <path d="M52 76 V100 M72 76 V100 M92 76 V100 M112 76 V100 M132 76 V100" stroke="#0f172a" stroke-width="4"/>
        <rect x="128" y="68" width="24" height="38" rx="6" fill="#38bdf8" stroke="#000" stroke-width="4"/>
        <text x="90" y="58" font-family="Impact, sans-serif" font-size="28" fill="#ff4d6d" stroke="#000" stroke-width="4" text-anchor="middle" paint-order="stroke fill">ZIP IT!</text>
        <text x="90" y="138" font-family="Impact, sans-serif" font-size="18" fill="#fff" text-anchor="middle">SILENCE SPELL</text>
      </svg>`
    },
    {
      id: 'prank_bonk',
      name: 'BONK!',
      svg: `<svg viewBox="0 0 180 180" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <polygon points="90,12 114,48 158,34 140,76 172,102 132,120 146,162 102,144 74,170 62,130 16,136 42,98 14,62 58,56" fill="#facc15" stroke="#ffffff" stroke-width="6"/>
        <text x="92" y="103" font-family="Impact, sans-serif" font-size="40" fill="#ef4444" stroke="#000" stroke-width="5" text-anchor="middle" paint-order="stroke fill" transform="rotate(-8 92 103)">BONK!</text>
      </svg>`
    },
    {
      id: 'prank_muted_lol',
      name: 'MUTED LOL',
      svg: `<svg viewBox="0 0 180 180" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <circle cx="90" cy="90" r="72" fill="#1e1b4b" stroke="#ffffff" stroke-width="6"/>
        <path d="M58 70 L78 88 M78 70 L58 88" stroke="#38bdf8" stroke-width="7" stroke-linecap="round"/>
        <path d="M102 70 L122 88 M122 70 L102 88" stroke="#38bdf8" stroke-width="7" stroke-linecap="round"/>
        <rect x="52" y="106" width="76" height="22" rx="8" fill="#ef4444" stroke="#fff" stroke-width="3"/>
        <text x="90" y="122" font-family="Impact, sans-serif" font-size="16" fill="#fff" text-anchor="middle">MUTED LOL</text>
      </svg>`
    },
    {
      id: 'prank_nope_duck',
      name: 'NOPE DUCK',
      svg: `<svg viewBox="0 0 180 180" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <circle cx="90" cy="92" r="68" fill="#fef08a" stroke="#ffffff" stroke-width="6"/>
        <circle cx="72" cy="74" r="9" fill="#0f172a"/>
        <circle cx="110" cy="74" r="9" fill="#0f172a"/>
        <ellipse cx="92" cy="98" rx="28" ry="13" fill="#f97316" stroke="#000" stroke-width="3"/>
        <path d="M62 54 L84 62 M120 54 L98 62" stroke="#0f172a" stroke-width="5" stroke-linecap="round"/>
        <text x="90" y="146" font-family="Impact, sans-serif" font-size="22" fill="#0f172a" stroke="#fff" stroke-width="3" text-anchor="middle" paint-order="stroke fill">NOPE DUCK</text>
      </svg>`
    },
    {
      id: 'prank_shhh_boss',
      name: 'SHHH BOSS',
      svg: `<svg viewBox="0 0 180 180" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <rect x="20" y="24" width="140" height="132" rx="26" fill="#064e3b" stroke="#ffffff" stroke-width="6"/>
        <circle cx="90" cy="76" r="32" fill="#10b981" stroke="#000" stroke-width="4"/>
        <rect x="83" y="72" width="14" height="44" rx="7" fill="#fde68a" stroke="#000" stroke-width="4"/>
        <text x="90" y="142" font-family="Impact, sans-serif" font-size="22" fill="#a7f3d0" stroke="#000" stroke-width="3" text-anchor="middle" paint-order="stroke fill">SHHH BOSS</text>
      </svg>`
    },
    {
      id: 'prank_404_voice',
      name: '404 VOICE',
      svg: `<svg viewBox="0 0 180 180" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <rect x="16" y="28" width="148" height="124" rx="20" fill="#020617" stroke="#00f2fe" stroke-width="6"/>
        <text x="90" y="84" font-family="Courier New, monospace" font-size="34" font-weight="900" fill="#00ff88" text-anchor="middle">404</text>
        <text x="90" y="114" font-family="Impact, sans-serif" font-size="22" fill="#f43f5e" text-anchor="middle">VOICE NOT</text>
        <text x="90" y="138" font-family="Impact, sans-serif" font-size="20" fill="#fff" text-anchor="middle">FOUND</text>
      </svg>`
    }
  ];

  const PARTY_SVG_STICKERS = [
    {
      id: 'party_hype',
      name: 'HYPE!',
      svg: `<svg viewBox="0 0 180 180" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <polygon points="90,14 116,58 164,66 130,104 138,154 90,130 42,154 50,104 16,66 64,58" fill="#a855f7" stroke="#ffffff" stroke-width="6"/>
        <text x="90" y="106" font-family="Impact, sans-serif" font-size="34" fill="#fde047" stroke="#000" stroke-width="4" text-anchor="middle" paint-order="stroke fill">HYPE!</text>
      </svg>`
    },
    {
      id: 'party_gg',
      name: 'GG PARTY',
      svg: `<svg viewBox="0 0 180 180" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <rect x="18" y="34" width="144" height="112" rx="26" fill="#0ea5e9" stroke="#ffffff" stroke-width="6"/>
        <text x="90" y="92" font-family="Impact, sans-serif" font-size="38" fill="#fff" stroke="#000" stroke-width="4" text-anchor="middle" paint-order="stroke fill">GG!</text>
        <text x="90" y="126" font-family="Impact, sans-serif" font-size="20" fill="#fef08a" stroke="#000" stroke-width="3" text-anchor="middle" paint-order="stroke fill">PARTY TIME</text>
      </svg>`
    },
    {
      id: 'party_duck_king',
      name: 'DUCK KING',
      svg: `<svg viewBox="0 0 180 180" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <circle cx="90" cy="100" r="62" fill="#facc15" stroke="#ffffff" stroke-width="6"/>
        <polygon points="56,48 70,22 90,42 110,22 124,48" fill="#fbbf24" stroke="#000" stroke-width="4"/>
        <circle cx="72" cy="92" r="8" fill="#000"/>
        <circle cx="108" cy="92" r="8" fill="#000"/>
        <ellipse cx="90" cy="112" rx="24" ry="11" fill="#f97316" stroke="#000" stroke-width="3"/>
        <text x="90" y="152" font-family="Impact, sans-serif" font-size="18" fill="#fff" stroke="#000" stroke-width="3" text-anchor="middle" paint-order="stroke fill">QUACK ROYAL</text>
      </svg>`
    }
  ];

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getActiveUid() {
    if (typeof global.myUID === 'string' && global.myUID) return global.myUID;
    if (global.firebaseAuth && global.firebaseAuth.currentUser && global.firebaseAuth.currentUser.uid) {
      return global.firebaseAuth.currentUser.uid;
    }
    try {
      return localStorage.getItem('auth_uid') || '';
    } catch (_) {
      return '';
    }
  }

  function getActiveGroupId(groupIdHint) {
    if (groupIdHint) return String(groupIdHint);
    const storeId = global.groupStore?.getState?.()?.currentGroupId;
    if (storeId) return String(storeId);
    if (global._currentGroupId) return String(global._currentGroupId);
    if (global.currentChatType === 'group' && global.currentChatUser) return String(global.currentChatUser);
    return '';
  }

  function getActiveGroupData(groupIdHint) {
    const gid = getActiveGroupId(groupIdHint);
    const storeState = global.groupStore?.getState?.() || {};
    if (storeState.currentGroup && (!gid || storeState.currentGroup.id === gid || storeState.currentGroupId === gid)) {
      return storeState.currentGroup;
    }
    if (global._currentGroupData && (!gid || !global._currentGroupId || global._currentGroupId === gid)) {
      return global._currentGroupData;
    }
    return storeState.currentGroup || global._currentGroupData || null;
  }

  function isTestAuthSession() {
    try {
      const p = new URLSearchParams(global.location?.search || '');
      if (p.get('test_auth') === 'true' || p.get('preview') === 'true') return true;
    } catch (_) {}
    return !global.firebaseAuth?.currentUser;
  }

  function resolveIsStaff(groupData, uid) {
    if (!groupData || !uid) return false;
    if (
      groupData.creatorId === uid ||
      groupData.createdBy === uid ||
      groupData.creator === uid ||
      groupData.ownerId === uid
    ) {
      return true;
    }
    if (Array.isArray(groupData.admins) && groupData.admins.includes(uid)) return true;
    if (Array.isArray(groupData.moderators) && groupData.moderators.includes(uid)) return true;
    return false;
  }

  function normalizeMutedMembersMap(mutedData) {
    if (!mutedData) return {};
    if (Array.isArray(mutedData)) {
      const map = {};
      mutedData.forEach((item) => {
        if (item && item.userId) {
          map[item.userId] = item.mutedUntil;
        }
      });
      return map;
    }
    return typeof mutedData === 'object' ? mutedData : {};
  }

  function parseMuteExpiryMs(rawVal) {
    if (rawVal === undefined || rawVal === null || rawVal === 0 || rawVal === false) return 0;
    if (rawVal === -1 || rawVal === Infinity) return Infinity;
    if (typeof rawVal === 'number') return rawVal;
    if (typeof rawVal === 'object') {
      if (typeof rawVal.toMillis === 'function') return rawVal.toMillis();
      if (typeof rawVal.toDate === 'function') return rawVal.toDate().getTime();
      if (rawVal.until !== undefined) return parseMuteExpiryMs(rawVal.until);
      if (typeof rawVal.seconds === 'number') return rawVal.seconds * 1000;
    }
    const parsed = new Date(rawVal).getTime();
    return Number.isFinite(parsed) ? parsed : 0;
  }

  /**
   * Check whether a user is currently muted in a group (via /mute all or /mute @user).
   * Admins/creators/moderators bypass /mute all so they can run /unmute all.
   */
  function isUserGroupMuted(groupData, uid) {
    const resolvedUid = uid || getActiveUid();
    const isStaff = resolveIsStaff(groupData, resolvedUid);
    const defaultTheme = (groupData && groupData.settings && groupData.settings.muteStickerTheme) || 'classic';

    if (!groupData || !resolvedUid) {
      return {
        muted: false,
        mode: null,
        isStaff,
        stickerTheme: defaultTheme,
        reason: ''
      };
    }

    if (groupData.settings && groupData.settings.muteAll === true && !isStaff) {
      return {
        muted: true,
        mode: 'all',
        isStaff: false,
        stickerTheme: defaultTheme,
        reason: 'SHHH! Silence spell is active (/mute all)'
      };
    }

    const mutedMap = normalizeMutedMembersMap(groupData.mutedMembers);
    if (Object.prototype.hasOwnProperty.call(mutedMap, resolvedUid)) {
      const rawMute = mutedMap[resolvedUid];
      const expiryMs = parseMuteExpiryMs(rawMute);
      if (expiryMs === Infinity || expiryMs > Date.now()) {
        const userTheme = (rawMute && typeof rawMute === 'object' && rawMute.theme) || defaultTheme;
        return {
          muted: true,
          mode: 'user',
          isStaff,
          stickerTheme: userTheme,
          reason: 'SHHH! You are muted in this group!'
        };
      }
    }

    return {
      muted: false,
      mode: null,
      isStaff,
      stickerTheme: defaultTheme,
      reason: ''
    };
  }

  function gatherSwarmStickers(mode, count) {
    const pool = [];
    // Pull real stickers from window.nexStickerStore when available
    try {
      const store = global.nexStickerStore;
      if (store && typeof store.getPresetPacks === 'function') {
        const packs = store.getPresetPacks();
        if (Array.isArray(packs)) {
          packs.forEach((p) => {
            if (Array.isArray(p?.stickers)) {
              p.stickers.forEach((st) => {
                if (st && (st.dataUrl || st.svg)) {
                  pool.push({
                    id: st.id || 'store_st',
                    name: st.name || 'Sticker',
                    svg: st.svg || null,
                    dataUrl: st.dataUrl || null
                  });
                }
              });
            }
          });
        }
      }
    } catch (_) {}

    const baseComic = mode === 'confetti'
      ? [...PARTY_SVG_STICKERS, ...COMIC_SVG_STICKERS.slice(0, 3)]
      : [...COMIC_SVG_STICKERS];

    const stickers = [];
    for (let i = 0; i < count; i++) {
      // Interleave crisp bespoke comic SVGs (~60%) with nexStickerStore presets (~40%)
      if (pool.length > 0 && i % 3 === 1) {
        const pick = pool[(i * 7) % pool.length];
        stickers.push(pick);
      } else {
        const pick = baseComic[i % baseComic.length];
        stickers.push(pick);
      }
    }
    return stickers;
  }

  function clearSwarmTimer() {
    if (_swarmTimer) {
      clearTimeout(_swarmTimer);
      _swarmTimer = null;
    }
  }

  function scheduleSwarmAutoClose(ms) {
    clearSwarmTimer();
    _swarmRemaining = Math.max(400, ms);
    _swarmDeadline = Date.now() + _swarmRemaining;
    _swarmTimer = setTimeout(() => {
      dismissSwarm();
    }, _swarmRemaining);
  }

  function dismissSwarm() {
    clearSwarmTimer();
    _isPaused = false;
    _swarmRemaining = 0;
    const existing = document.getElementById(OVERLAY_ID);
    if (existing) {
      existing.remove();
    }
  }

  function togglePauseSwarm() {
    const overlay = document.getElementById(OVERLAY_ID);
    if (!overlay) return;
    const pauseBtn = document.getElementById('nexPrankPauseBtn');
    _isPaused = !_isPaused;
    if (_isPaused) {
      overlay.classList.add('is-paused');
      _swarmRemaining = Math.max(800, _swarmDeadline - Date.now());
      clearSwarmTimer();
      if (pauseBtn) {
        pauseBtn.innerHTML = '<i class="fa-solid fa-play"></i> <span>Resume</span>';
        pauseBtn.setAttribute('aria-pressed', 'true');
      }
    } else {
      overlay.classList.remove('is-paused');
      scheduleSwarmAutoClose(_swarmRemaining || 2200);
      if (pauseBtn) {
        pauseBtn.innerHTML = '<i class="fa-solid fa-pause"></i> <span>Pause Swarm</span>';
        pauseBtn.setAttribute('aria-pressed', 'false');
      }
    }
  }

  /**
   * Launch fullscreen GPU-composited funny sticker swarm overlay.
   */
  function triggerFunnyStickerSwarm(opts = {}) {
    if (typeof document === 'undefined' || !document.body) return null;

    dismissSwarm();

    const mode = opts.mode === 'confetti' ? 'confetti' : 'mute';
    const theme = String(opts.theme || 'classic').toLowerCase();
    const count = Math.max(18, Math.min(24, Number(opts.count) || 20));
    const durationMs = Math.max(1800, Number(opts.durationMs) || DEFAULT_DURATION_MS);
    const title = opts.title || (mode === 'confetti' ? 'PARTY CONFETTI SWARM!' : 'SHHH! SILENCE SPELL ACTIVE');
    const themeLabel = THEME_LABELS[theme] || `Theme: ${theme}`;
    const subtitle = opts.reason ? `${opts.reason} • ${themeLabel}` : themeLabel;

    const overlay = document.createElement('div');
    overlay.id = OVERLAY_ID;
    overlay.className = `nex-prank-overlay is-${mode} theme-${theme.replace(/[^a-z0-9_-]/g, '')}`;
    overlay.setAttribute('role', 'status');
    overlay.setAttribute('aria-live', 'polite');

    const pillBar = document.createElement('div');
    pillBar.className = 'nex-prank-pill-bar';
    pillBar.innerHTML = `
      <div class="nex-prank-pill-meta">
        <span class="nex-prank-pill-icon"><i class="fa-solid ${mode === 'confetti' ? 'fa-champagne-glasses' : 'fa-volume-xmark'}"></i></span>
        <div class="nex-prank-pill-copy">
          <strong class="nex-prank-pill-title">${escapeHtml(title)}</strong>
          <span class="nex-prank-pill-sub">${escapeHtml(subtitle)}</span>
        </div>
      </div>
      <div class="nex-prank-pill-actions">
        <button type="button" id="nexPrankPauseBtn" class="nex-prank-btn" aria-pressed="false">
          <i class="fa-solid fa-pause"></i> <span>Pause Swarm</span>
        </button>
        <button type="button" id="nexPrankDismissBtn" class="nex-prank-btn nex-prank-btn-dismiss">
          <i class="fa-solid fa-xmark"></i> <span>Dismiss</span>
        </button>
      </div>
    `;

    const stage = document.createElement('div');
    stage.className = 'nex-prank-stage';

    const stickers = gatherSwarmStickers(mode, count);
    const vw = Math.max(320, global.innerWidth || 1280);
    const vh = Math.max(480, global.innerHeight || 800);

    stickers.forEach((st, idx) => {
      const node = document.createElement('div');
      node.className = 'nex-prank-sticker-node';
      node.setAttribute('data-sticker-id', st.id || `st_${idx}`);

      // Spread across viewport grid with jitter; animated strictly via transform & opacity
      const col = idx % 5;
      const row = Math.floor(idx / 5);
      const baseX = Math.round(((col + 0.5) / 5) * (vw - 120) + ((idx * 37) % 45) - 20);
      const baseY = Math.round(92 + ((row + 0.25) / 4.2) * (vh - 220) + ((idx * 29) % 36) - 18);
      const driftX = ((idx % 2 === 0 ? 1 : -1) * (24 + ((idx * 13) % 42)));
      const driftY = -1 * (26 + ((idx * 17) % 48));
      const rotA = ((idx % 2 === 0 ? -1 : 1) * (8 + (idx % 10))) + 'deg';
      const rotB = ((idx % 2 === 0 ? 1 : -1) * (10 + (idx % 12))) + 'deg';
      const dur = (1.6 + (idx % 5) * 0.25).toFixed(2) + 's';
      const delay = ((idx % 6) * 0.08).toFixed(2) + 's';

      node.style.setProperty('--start-x', `${Math.max(12, Math.min(vw - 110, baseX))}px`);
      node.style.setProperty('--start-y', `${Math.max(84, Math.min(vh - 120, baseY))}px`);
      node.style.setProperty('--drift-x', `${driftX}px`);
      node.style.setProperty('--drift-y', `${driftY}px`);
      node.style.setProperty('--rot-a', rotA);
      node.style.setProperty('--rot-b', rotB);
      node.style.setProperty('--dur', dur);
      node.style.setProperty('--delay', delay);

      if (st.svg) {
        node.innerHTML = st.svg;
      } else if (st.dataUrl) {
        const img = document.createElement('img');
        img.src = st.dataUrl;
        img.alt = st.name || 'Sticker';
        img.decoding = 'async';
        node.appendChild(img);
      }
      stage.appendChild(node);
    });

    if (mode === 'confetti') {
      const palette = ['#00f2fe', '#00f076', '#fbbf24', '#f43f5e', '#a855f7', '#38bdf8'];
      for (let i = 0; i < 24; i++) {
        const piece = document.createElement('span');
        piece.className = 'nex-prank-confetti-piece';
        const x = Math.round(((i + 0.5) / 24) * (vw - 24));
        const fallY = Math.round(vh + 80);
        const swayX = ((i % 2 === 0 ? 1 : -1) * (30 + (i % 4) * 18));
        piece.style.setProperty('--cf-x', `${x}px`);
        piece.style.setProperty('--cf-fall', `${fallY}px`);
        piece.style.setProperty('--cf-sway', `${swayX}px`);
        piece.style.setProperty('--cf-color', palette[i % palette.length]);
        piece.style.setProperty('--cf-dur', `${(2.1 + (i % 5) * 0.35).toFixed(2)}s`);
        piece.style.setProperty('--cf-delay', `${((i % 8) * 0.09).toFixed(2)}s`);
        stage.appendChild(piece);
      }
    }

    overlay.appendChild(pillBar);
    overlay.appendChild(stage);
    document.body.appendChild(overlay);

    const pauseBtn = pillBar.querySelector('#nexPrankPauseBtn');
    const dismissBtn = pillBar.querySelector('#nexPrankDismissBtn');
    if (pauseBtn) pauseBtn.addEventListener('click', togglePauseSwarm);
    if (dismissBtn) dismissBtn.addEventListener('click', dismissSwarm);

    _isPaused = false;
    scheduleSwarmAutoClose(durationMs);
    return overlay;
  }

  function triggerConfettiBurst(opts = {}) {
    return triggerFunnyStickerSwarm(Object.assign({}, opts, {
      mode: 'confetti',
      theme: opts.theme || 'party',
      title: opts.title || 'PARTY CONFETTI SHOWER!',
      reason: opts.reason || 'Squad celebration deployed'
    }));
  }

  function triggerDramaCard(messageText) {
    if (typeof document === 'undefined' || !document.body) return null;
    const prev = document.getElementById(DRAMA_CARD_ID);
    if (prev) prev.remove();
    if (_dramaTimer) {
      clearTimeout(_dramaTimer);
      _dramaTimer = null;
    }

    const card = document.createElement('div');
    card.id = DRAMA_CARD_ID;
    card.className = 'nex-drama-trailer-card';
    card.setAttribute('role', 'status');
    card.innerHTML = `
      <div class="nex-drama-badge"><i class="fa-solid fa-film"></i> BREAKING TRAILER</div>
      <div class="nex-drama-headline">${escapeHtml(String(messageText || '').slice(0, 140))}</div>
      <div class="nex-drama-sub">IN A GROUP CHAT NEAR YOU...</div>
      <button type="button" class="nex-drama-close" aria-label="Dismiss trailer card"><i class="fa-solid fa-xmark"></i></button>
    `;
    card.querySelector('.nex-drama-close')?.addEventListener('click', () => card.remove());
    document.body.appendChild(card);
    _dramaTimer = setTimeout(() => {
      card.remove();
      _dramaTimer = null;
    }, 3600);
    return card;
  }

  async function persistGroupUpdate(groupId, groupData, updatePayload, localPatch) {
    const updatedGroup = Object.assign({}, groupData, localPatch, { id: groupId });
    if (global._currentGroupData && (!global._currentGroupId || global._currentGroupId === groupId || global._currentGroupData.id === groupId)) {
      Object.assign(global._currentGroupData, localPatch);
    }
    if (global.groupStore && typeof global.groupStore.setState === 'function') {
      const st = global.groupStore.getState();
      if (!st.currentGroupId || st.currentGroupId === groupId) {
        global.groupStore.setState({ currentGroup: updatedGroup });
      }
    }

    const fs = global.nexFirestore;
    const canWriteFirestore = Boolean(
      fs && fs.db && typeof fs.doc === 'function' && typeof fs.updateDoc === 'function' && !isTestAuthSession()
    );
    if (canWriteFirestore) {
      const payload = Object.assign({}, updatePayload);
      if (typeof fs.serverTimestamp === 'function') {
        payload.updatedAt = fs.serverTimestamp();
      }
      try {
        await fs.updateDoc(fs.doc(fs.db, 'groups', groupId), payload);
      } catch (err) {
        if (!navigator.onLine) {
          console.warn('[NexGroupPrankFX] Offline update applied locally:', err?.message);
        } else {
          throw err;
        }
      }
    }

    if (typeof global.applyGroupChatRestrictions === 'function') {
      try {
        global.applyGroupChatRestrictions(updatedGroup, groupId);
      } catch (_) {}
    }
    syncPrankBanner(updatedGroup, getActiveUid(), groupId);
    return updatedGroup;
  }

  async function resolveGroupDoc(groupId) {
    const gid = getActiveGroupId(groupId);
    if (!gid) throw new Error('Open a group chat first');
    let groupData = getActiveGroupData(gid);
    if (!groupData && global.nexFirestore?.db && global.nexFirestore?.getDoc) {
      const snap = await global.nexFirestore.getDoc(global.nexFirestore.doc(global.nexFirestore.db, 'groups', gid));
      if (snap.exists()) groupData = Object.assign({ id: snap.id }, snap.data());
    }
    if (!groupData) throw new Error('Group data not loaded');
    return { gid, groupData };
  }

  /**
   * Admin/Moderator helper: Toggle /mute all on a group.
   */
  async function setGroupMuteAll(groupId, enabled, theme = 'classic') {
    const uid = getActiveUid();
    const { gid, groupData } = await resolveGroupDoc(groupId);
    if (!resolveIsStaff(groupData, uid)) {
      throw new Error('Only group admins or moderators can use /mute all');
    }
    const nextSettings = Object.assign({}, groupData.settings || {}, {
      muteAll: Boolean(enabled),
      muteStickerTheme: theme || (groupData.settings && groupData.settings.muteStickerTheme) || 'classic',
      muteAllUpdatedAtMs: Date.now()
    });
    return await persistGroupUpdate(gid, groupData, { settings: nextSettings }, { settings: nextSettings });
  }

  /**
   * Admin/Moderator helper: Mute or unmute a specific member.
   */
  async function setGroupMemberMute(groupId, targetUid, enabled, theme = 'classic', durationMinutes = 60) {
    const uid = getActiveUid();
    const { gid, groupData } = await resolveGroupDoc(groupId);
    if (!resolveIsStaff(groupData, uid)) {
      throw new Error('Only group admins or moderators can mute members');
    }
    if (!targetUid) throw new Error('Target member not found');
    if (enabled && resolveIsStaff(groupData, targetUid) && targetUid !== uid) {
      throw new Error('Cannot mute another admin or creator');
    }
    const currentMuted = Object.assign({}, normalizeMutedMembersMap(groupData.mutedMembers));
    if (enabled) {
      const mins = Number(durationMinutes);
      currentMuted[targetUid] = mins === 0 ? -1 : Date.now() + (Math.max(1, mins || 60) * 60000);
    } else {
      currentMuted[targetUid] = 0;
    }
    const nextSettings = Object.assign({}, groupData.settings || {}, {
      muteStickerTheme: theme || (groupData.settings && groupData.settings.muteStickerTheme) || 'classic'
    });
    return await persistGroupUpdate(
      gid,
      groupData,
      { mutedMembers: currentMuted, settings: nextSettings },
      { mutedMembers: currentMuted, settings: nextSettings }
    );
  }

  /**
   * Admin/Moderator helper: Toggle group prank mode (e.g. { type: 'duck', scope: 'members'|'all' } or null).
   */
  async function setGroupPrankMode(groupId, prankObj) {
    const uid = getActiveUid();
    const { gid, groupData } = await resolveGroupDoc(groupId);
    if (!resolveIsStaff(groupData, uid)) {
      throw new Error('Only group admins or moderators can toggle group prank modes');
    }
    const nextSettings = Object.assign({}, groupData.settings || {}, {
      prankMode: prankObj ? Object.assign({}, prankObj, { updatedAtMs: Date.now(), enabledBy: uid }) : null
    });
    return await persistGroupUpdate(gid, groupData, { settings: nextSettings }, { settings: nextSettings });
  }

  function resolveMemberUid(targetQuery, groupData) {
    const raw = String(targetQuery || '').trim();
    if (!raw) return null;
    const clean = raw.replace(/^@/, '').toLowerCase();
    const grp = groupData || getActiveGroupData();

    const membersMap = global.groupStore?.getState?.()?.members;
    if (membersMap instanceof Map) {
      for (const [key, m] of membersMap.entries()) {
        const candId = String(m?.uid || m?.id || key || '');
        const uname = String(m?.username || '').replace(/^@/, '').toLowerCase();
        const dname = String(m?.displayName || m?.name || '').toLowerCase();
        if (candId.toLowerCase() === clean || uname === clean || dname === clean) {
          return candId;
        }
      }
    }

    if (grp && Array.isArray(grp.members)) {
      const exact = grp.members.find((mId) => String(mId).toLowerCase() === clean);
      if (exact) return exact;
    }

    if (Array.isArray(global.allUsers)) {
      const found = global.allUsers.find((u) => {
        const uname = String(u?.username || '').replace(/^@/, '').toLowerCase();
        const dname = String(u?.displayName || u?.name || '').toLowerCase();
        return String(u?.uid || u?.id || '').toLowerCase() === clean || uname === clean || dname === clean;
      });
      if (found) return found.uid || found.id;
    }
    return null;
  }

  function toDuckSpeak(text) {
    const trimmed = String(text || '').trim();
    if (!trimmed) return trimmed;
    if (/^Quack!\s/i.test(trimmed) && /\[HONK\]$/i.test(trimmed)) return trimmed;
    const words = trimmed.split(/\s+/).map((w, idx) => {
      if (w.length <= 2) return w;
      if (idx % 3 === 1) return `${w}-quack`;
      return w;
    });
    return `Quack! ${words.join(' ')} [HONK]`;
  }

  const TINY_MAP = {
    a: 'ᵃ', b: 'ᵇ', c: 'ᶜ', d: 'ᵈ', e: 'ᵉ', f: 'ᶠ', g: 'ᵍ', h: 'ʰ', i: 'ⁱ',
    j: 'ʲ', k: 'ᵏ', l: 'ˡ', m: 'ᵐ', n: 'ⁿ', o: 'ᵒ', p: 'ᵖ', q: 'ᵠ', r: 'ʳ',
    s: 'ˢ', t: 'ᵗ', u: 'ᵘ', v: 'ᵛ', w: 'ʷ', x: 'ˣ', y: 'ʸ', z: 'ᶻ',
    0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹'
  };

  function toTinyWhisper(text) {
    const mapped = String(text || '').toLowerCase().split('').map((ch) => TINY_MAP[ch] || ch).join('');
    return `ᵖˢˢᵗ ${mapped}`;
  }

  function toEchoText(text) {
    const trimmed = String(text || '').trim();
    if (!trimmed) return trimmed;
    const words = trimmed.split(/\s+/);
    const tail = words[words.length - 1] || trimmed;
    const mid = tail.length > 3 ? tail.slice(Math.floor(tail.length / 2)) : tail;
    const end = tail.length > 2 ? tail.slice(-2) : tail;
    return `${trimmed}... ${tail}... ${mid}... ${end}`;
  }

  /**
   * Transform outgoing text for active group /quack mode and client one-shot pranks (/drama, /tiny, /echo).
   */
  function transformOutgoingText(text, groupData, uid, options = {}) {
    let out = String(text || '');
    if (!out.trim()) return out;

    const grp = groupData || getActiveGroupData();
    const resolvedUid = uid || getActiveUid();
    const isStaff = resolveIsStaff(grp, resolvedUid);
    const prankMode = grp?.settings?.prankMode;

    if (prankMode && prankMode.type === 'duck') {
      const applies = prankMode.scope === 'all' || !isStaff;
      if (applies) {
        out = toDuckSpeak(out);
      }
    }

    const nextPrank = global._nexNextMsgPrank;
    if (nextPrank && !options.skipOneShot) {
      if (!options.peekOnly) {
        global._nexNextMsgPrank = null;
      }
      if (nextPrank === 'drama') {
        if (!options.peekOnly) {
          triggerDramaCard(out);
        }
        if (!out.startsWith('[BREAKING TRAILER]')) {
          out = `[BREAKING TRAILER] ${out} -- COMING SOON`;
        }
      } else if (nextPrank === 'tiny') {
        out = toTinyWhisper(out);
      } else if (nextPrank === 'echo') {
        out = toEchoText(out);
      }
    }

    return out;
  }

  function clearPrankBanner() {
    const b = document.getElementById(DUCK_BANNER_ID);
    if (b) b.remove();
  }

  function syncPrankBanner(groupData, uid, groupId) {
    if (typeof document === 'undefined') return;
    const grp = groupData || getActiveGroupData(groupId);
    const resolvedUid = uid || getActiveUid();
    const prank = grp?.settings?.prankMode;
    const isStaff = resolveIsStaff(grp, resolvedUid);

    if (!grp || !prank || prank.type !== 'duck' || (prank.scope !== 'all' && isStaff)) {
      clearPrankBanner();
      return;
    }

    const host = document.querySelector('#chatDetailView .chat-detail-area') || document.getElementById('chatDetailView');
    if (!host) return;

    let banner = document.getElementById(DUCK_BANNER_ID);
    if (!banner) {
      banner = document.createElement('div');
      banner.id = DUCK_BANNER_ID;
      banner.className = 'nex-prank-duck-banner';
      banner.setAttribute('role', 'status');
      banner.innerHTML = `
        <div class="nex-prank-duck-pill">
          <span class="nex-prank-duck-wobble" aria-hidden="true"><i class="fa-solid fa-feather-pointed"></i></span>
          <span><strong>QUACK SPELL ACTIVE!</strong> Outgoing texts turn into duck speak.</span>
        </div>
      `;
      host.appendChild(banner);
    }
  }

  global.NexGroupPrankFX = {
    isUserGroupMuted,
    triggerFunnyStickerSwarm,
    triggerConfettiBurst,
    triggerDramaCard,
    dismissSwarm,
    togglePauseSwarm,
    setGroupMuteAll,
    setGroupMemberMute,
    setGroupPrankMode,
    resolveMemberUid,
    transformOutgoingText,
    syncPrankBanner,
    clearPrankBanner
  };
})(typeof window !== 'undefined' ? window : this);

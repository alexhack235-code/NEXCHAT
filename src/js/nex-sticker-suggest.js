/**
 * NEXCHAT TikTok-Style Prefix Sticker Auto-Suggest (`smi` -> `smile`)
 * Module: src/js/nex-sticker-suggest.js
 *
 * Uses zero-GC Rust WASM packed u64 binary search (`NexRustPhysics.queryStickerPrefixSlots`)
 * + local IndexedDB/preset sticker catalog with horizontal paging (20 initial + 15 per scroll)
 * and per-surface ON/OFF controls (`directChat`, `groupChat`, `globalDrop`, `reels`).
 */
(function () {
  'use strict';

  const SETTINGS_KEY = 'nexchat_settings';
  const PAGE_INITIAL = 20;
  const PAGE_MORE = 15;

  const DEFAULT_CONFIG = {
    enabled: true,
    directChat: true,
    groupChat: true,
    globalDrop: true,
    reels: true
  };

  // Keyword enrichments for preset packs + instant crisp vector stickers so `smi`, `lol`, `fire`, etc. match out of the box
  const PRESET_ALIAS_MAP = {
    cyber_cat: 'cyber cat meow cool gamer neon smile pet',
    chronex_core: 'chronex ai bot smart robot core brain',
    gg_wp: 'gg wp good game well played win cool party',
    level_up: 'level up win hype rocket boost power',
    hacker_root: 'root hacker code dev terminal laptop smart',
    diamond_hands: 'diamond gem hodl rich win cool',
    pepe_chill: 'chill frog pepe smile calm vibing happy',
    mind_blown: 'mind blown shock wow omg boom brain',
    lit_fire: 'lit fire hot flame awesome cool hype',
    bruh_moment: 'bruh face mood awkward sigh neutral',
    lgtm: 'lgtm ok yes approve check done agree thumbs',
    approved_stamp: 'approved yes ok pass verified done check',
    one_hundred: '100 hundred perfect yes win fire top',
    big_brain: 'big brain smart genius think idea',
    kinetic_pulse: 'bass drop pulse music vibe sound wave audio',
    neon_heartbeat: 'heart love heartbeat pulse kiss adore pink red',
    laser_zap_motion: 'zap bolt laser flash power speed fast',
    applause_orbit: 'star gold clap applause bravo trophy win',
    cyber_laugh_motion: 'haha laugh lol funny smile happy joy',
    hype_radar_siren: 'hype alert siren wow boom party'
  };

  const QUICK_VECTOR_STICKERS = [
    {
      id: 'nex_quick_smile',
      name: 'Warm Smile',
      tags: 'smile happy grin joy cheerful friendly smi warm',
      svg: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg"><circle cx="100" cy="100" r="76" fill="#facc15" stroke="#ffffff" stroke-width="8"/><circle cx="72" cy="82" r="9" fill="#0f172a"/><circle cx="128" cy="82" r="9" fill="#0f172a"/><circle cx="58" cy="108" r="10" fill="#fb7185" opacity="0.65"/><circle cx="142" cy="108" r="10" fill="#fb7185" opacity="0.65"/><path d="M68 114 Q100 148 132 114" stroke="#0f172a" stroke-width="8" stroke-linecap="round" fill="none"/><text x="100" y="185" font-family="Impact, sans-serif" font-size="22" fill="#fff" stroke="#000" stroke-width="4" text-anchor="middle" paint-order="stroke fill">SMILE!</text></svg>`
    },
    {
      id: 'nex_quick_smirk',
      name: 'Cool Smirk',
      tags: 'smirk smile cool swag cheeky wink sly',
      svg: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg"><circle cx="100" cy="100" r="76" fill="#fbbf24" stroke="#ffffff" stroke-width="8"/><path d="M62 76 L84 82" stroke="#0f172a" stroke-width="7" stroke-linecap="round"/><path d="M116 74 L140 70" stroke="#0f172a" stroke-width="7" stroke-linecap="round"/><circle cx="74" cy="92" r="8" fill="#0f172a"/><circle cx="128" cy="88" r="8" fill="#0f172a"/><path d="M74 128 Q112 134 136 114" stroke="#0f172a" stroke-width="8" stroke-linecap="round" fill="none"/><text x="100" y="185" font-family="Impact, sans-serif" font-size="22" fill="#fff" stroke="#000" stroke-width="4" text-anchor="middle" paint-order="stroke fill">SMIRK</text></svg>`
    },
    {
      id: 'nex_quick_smiley_stars',
      name: 'Starry Smile',
      tags: 'smiley smile wow star excited happy glow amazed',
      svg: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg"><circle cx="100" cy="100" r="76" fill="#fde047" stroke="#ffffff" stroke-width="8"/><polygon points="72,62 78,76 92,78 81,88 84,102 72,95 60,102 63,88 52,78 66,76" fill="#0284c7" stroke="#0f172a" stroke-width="3"/><polygon points="128,62 134,76 148,78 137,88 140,102 128,95 116,102 119,88 108,78 122,76" fill="#0284c7" stroke="#0f172a" stroke-width="3"/><path d="M64 118 Q100 156 136 118 Z" fill="#dc2626" stroke="#0f172a" stroke-width="6"/><text x="100" y="185" font-family="Impact, sans-serif" font-size="21" fill="#fff" stroke="#000" stroke-width="4" text-anchor="middle" paint-order="stroke fill">STARRY</text></svg>`
    },
    {
      id: 'nex_quick_laugh_tears',
      name: 'LOL Tears',
      tags: 'lol laugh haha funny crying smile joy happy rofl',
      svg: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg"><circle cx="100" cy="100" r="74" fill="#facc15" stroke="#ffffff" stroke-width="8"/><path d="M58 84 L82 92 L62 98" stroke="#0f172a" stroke-width="6" fill="none" stroke-linecap="round"/><path d="M142 84 L118 92 L138 98" stroke="#0f172a" stroke-width="6" fill="none" stroke-linecap="round"/><ellipse cx="46" cy="106" rx="10" ry="7" fill="#38bdf8"/><ellipse cx="154" cy="106" rx="10" ry="7" fill="#38bdf8"/><path d="M62 114 Q100 156 138 114 Z" fill="#7f1d1d" stroke="#0f172a" stroke-width="6"/><text x="100" y="185" font-family="Impact, sans-serif" font-size="24" fill="#fff" stroke="#000" stroke-width="4" text-anchor="middle" paint-order="stroke fill">LOL!</text></svg>`
    },
    {
      id: 'nex_quick_love_heart',
      name: 'Big Love',
      tags: 'love heart kiss adore cute pink crush sweet',
      svg: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg"><path d="M100 166 C50 132 24 98 24 64 C24 38 44 22 68 22 C84 22 94 31 100 42 C106 31 116 22 132 22 C156 22 176 38 176 64 C176 98 150 132 100 166 Z" fill="#e11d48" stroke="#ffffff" stroke-width="8"/><text x="100" y="106" font-family="Impact, sans-serif" font-size="34" fill="#fff" stroke="#000" stroke-width="4" text-anchor="middle" paint-order="stroke fill">LOVE!</text></svg>`
    },
    {
      id: 'nex_quick_sad_cry',
      name: 'Sob Sad',
      tags: 'sad cry tear sorry pleads oof miss',
      svg: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg"><circle cx="100" cy="100" r="74" fill="#93c5fd" stroke="#ffffff" stroke-width="8"/><circle cx="72" cy="86" r="10" fill="#0f172a"/><circle cx="128" cy="86" r="10" fill="#0f172a"/><rect x="66" y="96" width="12" height="36" rx="6" fill="#0284c7"/><rect x="122" y="96" width="12" height="36" rx="6" fill="#0284c7"/><path d="M72 142 Q100 120 128 142" stroke="#0f172a" stroke-width="7" fill="none" stroke-linecap="round"/><text x="100" y="185" font-family="Impact, sans-serif" font-size="22" fill="#fff" stroke="#000" stroke-width="4" text-anchor="middle" paint-order="stroke fill">OOF</text></svg>`
    }
  ];

  const state = {
    catalog: [],
    indexed: false,
    syncing: false,
    activeSurface: null,
    activeInput: null,
    activeTokenInfo: null,
    activePrefix: '',
    shownCount: 0,
    renderedSlots: [],
    barEl: null,
    headTokenEl: null,
    headSpeedEl: null,
    stripEl: null,
    lastInputTimer: null,
    dismissedUntilWordChange: ''
  };

  function readStickerSuggestSettings() {
    try {
      const parsed = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') || {};
      const sub = parsed.stickerSuggest && typeof parsed.stickerSuggest === 'object' ? parsed.stickerSuggest : {};
      return {
        enabled: sub.enabled !== false,
        directChat: sub.directChat !== false,
        groupChat: sub.groupChat !== false,
        globalDrop: sub.globalDrop !== false,
        reels: sub.reels !== false
      };
    } catch (_) {
      return { ...DEFAULT_CONFIG };
    }
  }

  function writeStickerSuggestSettings(partial) {
    try {
      const parsed = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') || {};
      const cur = readStickerSuggestSettings();
      const next = { ...cur, ...partial };
      parsed.stickerSuggest = next;
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(parsed));
      window.dispatchEvent(new CustomEvent('nex:sticker-suggest-settings-changed', { detail: next }));
      return next;
    } catch (_) {
      return readStickerSuggestSettings();
    }
  }

  function isSurfaceEnabled(surface) {
    const cfg = readStickerSuggestSettings();
    if (!cfg.enabled) return false;
    return cfg[surface] !== false;
  }

  function detectSurfaceForInput(input) {
    if (!input || !input.id) return null;
    if (input.id === 'message-input') {
      return window.currentChatType === 'group' ? 'groupChat' : 'directChat';
    }
    if (input.id === 'globalDropTextarea') return 'globalDrop';
    if (input.id === 'commentTextInput') return 'reels';
    return null;
  }

  function extractActivePrefixToken(input) {
    if (!input) return null;
    const val = String(input.value || '');
    const caret = typeof input.selectionStart === 'number' ? input.selectionStart : val.length;
    const before = val.slice(0, caret);
    if (!before) return null;
    const wsIdx = Math.max(before.lastIndexOf(' '), before.lastIndexOf('\n'), before.lastIndexOf('\t'));
    const token = before.slice(wsIdx + 1);
    if (!token || token.length < 2) return null;
    if (token.startsWith('/') || token.startsWith('@') || /^https?:\/\//i.test(token)) return null;
    if (!/^[a-z0-9_-]{2,24}$/i.test(token)) return null;
    return {
      prefix: token.toLowerCase(),
      start: wsIdx + 1,
      end: caret
    };
  }

  async function rebuildStickerIndex() {
    if (state.syncing) return;
    state.syncing = true;
    try {
      const items = [];
      const seenKeys = new Set();
      const favIds = new Set();
      const recentRank = new Map();

      const store = window.nexStickerStore || null;
      if (store) {
        try {
          if (typeof store.getFavouriteStickers === 'function') {
            const favs = await store.getFavouriteStickers();
            (favs || []).forEach((f) => {
              if (f?.id) favIds.add(f.id);
              if (f?.dataUrl) favIds.add(f.dataUrl);
            });
          }
          if (typeof store.getRecentStickers === 'function') {
            const recents = await store.getRecentStickers();
            (recents || []).forEach((r, idx) => {
              const score = Math.max(1, 50 - idx);
              if (r?.id) recentRank.set(r.id, score);
              if (r?.dataUrl) recentRank.set(r.dataUrl, score);
            });
          }
        } catch (_) {}
      }

      const pushEntry = (raw) => {
        const key = raw.id || raw.dataUrl;
        if (!key || seenKeys.has(key) || (!raw.dataUrl && !raw.isLazyMatrix)) return;
        seenKeys.add(key);
        const isFav = Boolean(raw.isFav || favIds.has(raw.id) || favIds.has(raw.dataUrl));
        const recentScore = recentRank.get(raw.id) || recentRank.get(raw.dataUrl) || raw.recentScore || 0;
        items.push({
          ...raw,
          isFav,
          recentScore,
          tags: String(raw.tags || raw.name || '').trim()
        });
      };

      // 1. User custom & imported packs from IndexedDB/localStorage if store loaded
      if (store && typeof store.getCustomStickers === 'function') {
        try {
          const custom = await store.getCustomStickers();
          (custom || []).forEach((s) => {
            pushEntry({
              id: s.id,
              name: s.name || s.label || 'Sticker',
              dataUrl: s.dataUrl || s.url,
              mimeType: s.mimeType || 'image/webp',
              isVideoSticker: Boolean(s.isVideoSticker),
              hasAudio: Boolean(s.hasAudio),
              audioUrl: s.audioUrl || null,
              soundPreset: s.soundPreset || null,
              packName: s.packName || 'My Stickers',
              creator: s.creator || 'Imported',
              tags: `${s.name || ''} ${s.label || ''} ${s.packName || ''} ${Array.isArray(s.emojis) ? s.emojis.join(' ') : (s.emoji || '')} ${s.keywords || ''}`
            });
          });
        } catch (_) {}
      }

      // 2. Preset packs from nexStickerStore when loaded
      if (store && typeof store.getPresetPacks === 'function') {
        try {
          const packs = store.getPresetPacks();
          (packs || []).forEach((pack) => {
            (pack.stickers || []).forEach((s) => {
              pushEntry({
                ...s,
                tags: `${s.name || ''} ${pack.name || ''} ${PRESET_ALIAS_MAP[s.id] || ''}`
              });
            });
          });
        } catch (_) {}
      }

      // 3. Built-in zero-latency quick stickers (guaranteed active even before lazy sticker-store loads)
      QUICK_VECTOR_STICKERS.forEach((q) => {
        const dataUrl = `data:image/svg+xml;utf8,${encodeURIComponent(q.svg)}`;
        pushEntry({
          id: q.id,
          name: q.name,
          dataUrl,
          url: dataUrl,
          mimeType: 'image/svg+xml',
          isVideoSticker: false,
          packName: 'NexChat Quick',
          creator: 'NexChat',
          tags: `${q.name} ${q.tags}`
        });
      });

      // 4. Parametric 5,000+ offline vector matrix (lazy SVG render only on visible 20 tiles)
      if (window.NexStickerMatrix && typeof window.NexStickerMatrix.getCatalog === 'function') {
        const matrixList = window.NexStickerMatrix.getCatalog();
        for (let i = 0; i < matrixList.length; i++) {
          pushEntry(matrixList[i]);
        }
      }

      state.catalog = items;
      if (window.NexRustPhysics?.syncStickerPrefixIndexAsync) {
        await window.NexRustPhysics.ensureReady?.();
        await window.NexRustPhysics.syncStickerPrefixIndexAsync(items, { chunkSize: 250 });
      } else if (window.NexRustPhysics?.syncStickerPrefixIndex) {
        await window.NexRustPhysics.ensureReady?.();
        window.NexRustPhysics.syncStickerPrefixIndex(items);
      }
      state.indexed = true;

      // Mirror asynchronously into native Desktop/iOS/Android trie if active
      const nc = window.NexNativeCore;
      if (nc && typeof nc.stickerTrieClear === 'function' && window.__NEX_DESKTOP_HOST__) {
        nc.stickerTrieClear().then(async (ok) => {
          if (!ok) return;
          if (typeof nc.stickerTrieInsertBatch === 'function') {
            await nc.stickerTrieInsertBatch(items.slice(0, 200));
            return;
          }
          for (let i = 0; i < items.length && i < 200; i++) {
            const it = items[i];
            await nc.stickerTrieInsert(it.id, it.tags, it.isFav, it.recentScore);
          }
        }).catch(() => {});
      }
    } finally {
      state.syncing = false;
    }
  }

  function ensureBarDom() {
    if (state.barEl) return state.barEl;
    const bar = document.createElement('div');
    bar.id = 'nexStickerSuggestBar';
    bar.className = 'nex-sticker-suggest-bar';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', 'Sticker Auto-Suggest');

    bar.innerHTML = `
      <div class="nex-sticker-suggest-head">
        <div class="nex-sticker-suggest-meta">
          <span class="nex-sticker-suggest-token" id="nexSuggestPrefixBadge">smi</span>
          <span id="nexSuggestSpeedLabel">Stickers • Rust SIMD</span>
        </div>
        <div class="nex-sticker-suggest-actions">
          <button type="button" class="nex-sticker-suggest-close" id="nexSuggestCloseBtn" title="Hide sticker suggestions" aria-label="Hide sticker suggestions">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>
      </div>
      <div class="nex-sticker-suggest-strip" id="nexStickerSuggestStrip" role="listbox"></div>
    `;

    state.barEl = bar;
    state.headTokenEl = bar.querySelector('#nexSuggestPrefixBadge');
    state.headSpeedEl = bar.querySelector('#nexSuggestSpeedLabel');
    state.stripEl = bar.querySelector('#nexStickerSuggestStrip');

    bar.querySelector('#nexSuggestCloseBtn')?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (state.activePrefix) {
        state.dismissedUntilWordChange = state.activePrefix;
      }
      hideBar();
    });

    state.stripEl?.addEventListener('scroll', () => {
      const el = state.stripEl;
      if (!el || !state.activePrefix) return;
      if (el.scrollLeft + el.clientWidth >= el.scrollWidth - 140) {
        appendMoreSuggestions();
      }
    }, { passive: true });

    return bar;
  }

  function mountBarForSurface(surface, input) {
    const bar = ensureBarDom();
    let host = null;
    if (surface === 'directChat' || surface === 'groupChat') {
      const area = document.getElementById('messageInputArea');
      if (area && area.parentNode) {
        const form = document.getElementById('message-form');
        if (form && bar.parentNode !== area) {
          area.insertBefore(bar, form);
        }
        return true;
      }
    } else if (surface === 'globalDrop') {
      host = input.closest('.x-composer-main-col') || input.parentNode;
      if (host && bar.parentNode !== host) {
        const mentionBox = document.getElementById('globalDropMentionSuggest');
        if (mentionBox && mentionBox.parentNode === host) {
          host.insertBefore(bar, mentionBox.nextSibling);
        } else {
          host.insertBefore(bar, input.nextSibling);
        }
      }
      return Boolean(host);
    } else if (surface === 'reels') {
      const form = document.getElementById('commentForm');
      if (form && form.parentNode) {
        if (bar.parentNode !== form.parentNode) {
          form.parentNode.insertBefore(bar, form);
        }
        return true;
      }
    }
    return false;
  }

  function hideBar() {
    if (state.barEl) {
      state.barEl.classList.remove('is-open');
    }
    state.activePrefix = '';
    state.shownCount = 0;
  }

  function resolveStickerDataUrl(item) {
    if (!item) return '';
    if (item.dataUrl) return item.dataUrl;
    if (item.isLazyMatrix && window.NexStickerMatrix?.renderDataUrl) {
      return window.NexStickerMatrix.renderDataUrl(item);
    }
    return item.url || '';
  }

  function renderSlotTiles(slots, append = false) {
    const strip = state.stripEl;
    if (!strip) return;
    if (!append) {
      strip.innerHTML = '';
      strip.scrollLeft = 0;
    }
    const frag = document.createDocumentFragment();
    slots.forEach((slotIdx) => {
      const item = state.catalog[slotIdx];
      const resolvedUrl = resolveStickerDataUrl(item);
      if (!item || !resolvedUrl) return;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'nex-sticker-suggest-item';
      btn.title = item.name || 'Sticker';
      btn.setAttribute('aria-label', item.name || 'Sticker');

      if (item.isVideoSticker) {
        const vid = document.createElement('video');
        vid.src = resolvedUrl;
        vid.muted = true;
        vid.loop = true;
        vid.playsInline = true;
        vid.autoplay = true;
        vid.preload = 'metadata';
        btn.appendChild(vid);
        const badge = document.createElement('span');
        badge.className = 'nex-sticker-suggest-badge';
        badge.textContent = 'VID';
        btn.appendChild(badge);
      } else {
        const img = document.createElement('img');
        img.src = resolvedUrl;
        img.alt = item.name || 'Sticker';
        img.loading = 'lazy';
        img.decoding = 'async';
        btn.appendChild(img);
      }

      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        handlePickSuggestion(item);
      });
      frag.appendChild(btn);
    });
    strip.appendChild(frag);
  }

  function stripMatchedTokenFromInput(input, tokenInfo) {
    if (!input || !tokenInfo) return;
    const val = String(input.value || '');
    const before = val.slice(0, tokenInfo.start);
    const after = val.slice(tokenInfo.end);
    const merged = (before + after).replace(/^\s+$/, '');
    input.value = merged;
    const nextPos = Math.min(before.length, merged.length);
    try {
      input.setSelectionRange(nextPos, nextPos);
    } catch (_) {}
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  async function dataUrlToFile(dataUrl, filename, mimeType) {
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    return new File([blob], filename, { type: mimeType || blob.type || 'image/png' });
  }

  async function handlePickSuggestion(item) {
    const surface = state.activeSurface;
    const input = state.activeInput;
    const tokenInfo = state.activeTokenInfo;
    const resolvedUrl = resolveStickerDataUrl(item);
    hideBar();

    if (input && tokenInfo) {
      stripMatchedTokenFromInput(input, tokenInfo);
    }

    if (surface === 'directChat' || surface === 'groupChat') {
      if (!window.nexStickerStore && window.NexOnDemandLoader?.load) {
        try { await window.NexOnDemandLoader.load('nexStickerStore'); } catch (_) {}
      }
      if (item.hasAudio && !item.isVideoSticker && typeof window.playNexStickerAudio === 'function') {
        window.playNexStickerAudio({ audioUrl: item.audioUrl, soundPreset: item.soundPreset });
      }
      if (window.nexStickerStore?.sendStickerToChat && resolvedUrl) {
        window.nexStickerStore.sendStickerToChat(resolvedUrl, item.name || 'Sticker', {
          id: item.id,
          isVideoSticker: Boolean(item.isVideoSticker),
          mimeType: item.mimeType,
          hasAudio: Boolean(item.hasAudio),
          audioUrl: item.audioUrl || null,
          soundPreset: item.soundPreset || null,
          packName: item.packName || 'NexChat',
          creator: item.creator || 'NexChat'
        });
      }
      return;
    }

    if (surface === 'globalDrop') {
      if (!window.globalDropEngine && window.NexOnDemandLoader?.load) {
        try { await window.NexOnDemandLoader.load('globalDropEngine'); } catch (_) {}
      }
      if (window.globalDropEngine?.attachMediaFiles && resolvedUrl) {
        try {
          const ext = item.mimeType?.includes('svg') ? 'svg' : (item.isVideoSticker ? 'mp4' : 'webp');
          const file = await dataUrlToFile(resolvedUrl, `${item.id || 'sticker'}.${ext}`, item.mimeType);
          window.globalDropEngine.attachMediaFiles([file]);
        } catch (_) {}
      }
      return;
    }

    if (surface === 'reels' && input) {
      const emojiFallback = item.name ? `[${item.name}]` : '[Sticker]';
      const cur = String(input.value || '').trim();
      input.value = cur ? `${cur} ${emojiFallback} ` : `${emojiFallback} `;
      input.focus();
    }
  }

  function appendMoreSuggestions() {
    if (!state.activePrefix || !window.NexRustPhysics?.queryStickerPrefixSlots) return;
    const more = window.NexRustPhysics.queryStickerPrefixSlots(state.activePrefix, state.shownCount, PAGE_MORE);
    if (!more.length) return;
    state.shownCount += more.length;
    renderSlotTiles(more, true);
  }

  async function evaluateInputNow(input) {
    const surface = detectSurfaceForInput(input);
    if (!surface || !isSurfaceEnabled(surface)) {
      hideBar();
      return;
    }
    const tokenInfo = extractActivePrefixToken(input);
    if (!tokenInfo) {
      state.dismissedUntilWordChange = '';
      hideBar();
      return;
    }
    if (state.dismissedUntilWordChange && state.dismissedUntilWordChange === tokenInfo.prefix) {
      return;
    }
    state.dismissedUntilWordChange = '';

    if (!state.indexed) {
      await rebuildStickerIndex();
    }

    const t0 = performance.now();
    const slots = window.NexRustPhysics?.queryStickerPrefixSlots
      ? window.NexRustPhysics.queryStickerPrefixSlots(tokenInfo.prefix, 0, PAGE_INITIAL)
      : [];
    const dtMs = Math.max(0.0001, performance.now() - t0);

    if (!slots.length) {
      hideBar();
      return;
    }

    if (!mountBarForSurface(surface, input)) {
      hideBar();
      return;
    }

    state.activeSurface = surface;
    state.activeInput = input;
    state.activeTokenInfo = tokenInfo;
    state.activePrefix = tokenInfo.prefix;
    state.shownCount = slots.length;

    if (state.headTokenEl) state.headTokenEl.textContent = tokenInfo.prefix;
    if (state.headSpeedEl) {
      const modeLabel = window.__NEX_RUST_PHYSICS_ENGINE === 'rust-wasm' ? 'Rust CSR' : 'Fast Index';
      state.headSpeedEl.textContent = `${slots.length}+ • ${state.catalog.length.toLocaleString()} indexed • ${modeLabel} (${dtMs.toFixed(3)}ms)`;
    }

    renderSlotTiles(slots, false);
    state.barEl.classList.add('is-open');
  }

  function scheduleEvaluate(input) {
    if (state.lastInputTimer) clearTimeout(state.lastInputTimer);
    state.lastInputTimer = setTimeout(() => {
      evaluateInputNow(input);
    }, 35);
  }

  function bindSettingsUI() {
    const master = document.getElementById('chkStickerSuggestEnabled');
    const direct = document.getElementById('chkStickerSuggestDirect');
    const group = document.getElementById('chkStickerSuggestGroup');
    const gdrop = document.getElementById('chkStickerSuggestGlobalDrop');
    const reels = document.getElementById('chkStickerSuggestReels');
    if (!master) return;

    const syncCheckboxes = () => {
      const cfg = readStickerSuggestSettings();
      master.checked = cfg.enabled;
      if (direct) { direct.checked = cfg.directChat; direct.disabled = !cfg.enabled; }
      if (group) { group.checked = cfg.groupChat; group.disabled = !cfg.enabled; }
      if (gdrop) { gdrop.checked = cfg.globalDrop; gdrop.disabled = !cfg.enabled; }
      if (reels) { reels.checked = cfg.reels; reels.disabled = !cfg.enabled; }
    };
    syncCheckboxes();

    master.addEventListener('change', () => {
      writeStickerSuggestSettings({ enabled: master.checked });
      syncCheckboxes();
    });
    direct?.addEventListener('change', () => writeStickerSuggestSettings({ directChat: direct.checked }));
    group?.addEventListener('change', () => writeStickerSuggestSettings({ groupChat: group.checked }));
    gdrop?.addEventListener('change', () => writeStickerSuggestSettings({ globalDrop: gdrop.checked }));
    reels?.addEventListener('change', () => writeStickerSuggestSettings({ reels: reels.checked }));
    window.addEventListener('nex:sticker-suggest-settings-changed', syncCheckboxes);
  }

  function init() {
    if (window.__nexStickerSuggestInit) return;
    window.__nexStickerSuggestInit = true;

    document.addEventListener('input', (e) => {
      const target = e.target;
      if (detectSurfaceForInput(target)) {
        scheduleEvaluate(target);
      }
    }, true);

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && state.barEl?.classList.contains('is-open')) {
        hideBar();
      }
    });

    document.addEventListener('click', (e) => {
      if (!state.barEl || !state.barEl.classList.contains('is-open')) return;
      if (state.barEl.contains(e.target)) return;
      if (state.activeInput && (e.target === state.activeInput || state.activeInput.contains(e.target))) return;
      hideBar();
    });

    window.addEventListener('nex:sticker-suggest-settings-changed', () => {
      if (state.activeInput) evaluateInputNow(state.activeInput);
    });

    window.addEventListener('nex:stickers-updated', () => {
      state.indexed = false;
      rebuildStickerIndex().catch(() => {});
    });

    window.addEventListener('nex:sticker-store-ready', () => {
      state.indexed = false;
      rebuildStickerIndex().catch(() => {});
    });

    const scheduleLazyStickerIndex = () => {
      if (state.indexed || state.syncing) return;
      const runIfQuiet = () => {
        if (state.indexed || state.syncing) return;
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const lastTap = (typeof window !== 'undefined' && window.__nexLastTapAt) ? window.__nexLastTapAt : 0;
        if (lastTap && (now - lastTap) < 750) {
          setTimeout(runIfQuiet, 750);
          return;
        }
        rebuildStickerIndex().catch(() => {});
      };
      if ('requestIdleCallback' in window) {
        window.requestIdleCallback(runIfQuiet, { timeout: 3000 });
      } else {
        runIfQuiet();
      }
    };

    document.addEventListener('focusin', (e) => {
      if (detectSurfaceForInput(e.target) && !state.indexed && !state.syncing) {
        rebuildStickerIndex().catch(() => {});
      }
    }, true);

    const onReady = () => {
      bindSettingsUI();
      // Never block initial render, LCP, or early taps with 5,000-sticker WASM indexing; focusin indexes immediately on demand
      const armWarmup = () => setTimeout(scheduleLazyStickerIndex, 9500);
      if (document.readyState === 'complete') armWarmup();
      else window.addEventListener('load', armWarmup, { once: true });
    };

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', onReady, { once: true });
    } else {
      onReady();
    }

    window.NexStickerSuggest = {
      rebuildIndex: rebuildStickerIndex,
      getSettings: readStickerSuggestSettings,
      setSettings: writeStickerSuggestSettings,
      hide: hideBar
    };
  }

  init();
})();

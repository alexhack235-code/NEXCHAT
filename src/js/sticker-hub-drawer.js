/**
 * NexChat Inline Bottom Keyboard-Replacement Sticker Hub Drawer & Tap Preview Sheet
 *
 * Implements:
 * - Reference Image 1: Inline bottom drawer (#nexStickerHubDrawer) with draggable top handle,
 *   search toggle + [Emoji | GIF | Sticker] segmented switch + Manage button,
 *   multi-column grid with "+ Create sticker" first tile (static & video stickers),
 *   and scrollable bottom strip (Recent | Favourites | Packs | +).
 * - Reference Image 2: Tap-on-sticker preview bottom sheet / modal (#stickerInspectSheet)
 *   with centered 160x160 static/video preview, audio mute/unmute badge, creator • pack credit,
 *   and explicit Favourites / Add to pack / Edit / Create your own actions (zero silent auto-save).
 */
(function () {
  'use strict';

  const LS_RECENT_EMOJIS_KEY = 'nex_recent_emojis_v1';
  const MAX_RECENT_EMOJIS = 24;

  const EMOJI_CATALOG = [
    { e: '😀', k: 'grin happy smile' }, { e: '😂', k: 'joy laugh lol tears' },
    { e: '🤣', k: 'rofl laugh floor' }, { e: '😊', k: 'blush smile warm' },
    { e: '😍', k: 'heart eyes love' }, { e: '🥰', k: 'love hearts adore' },
    { e: '😘', k: 'kiss love' }, { e: '😎', k: 'cool sunglasses' },
    { e: '🤩', k: 'star struck wow' }, { e: '🥳', k: 'party celebrate' },
    { e: '😏', k: 'smirk' }, { e: '😌', k: 'relieved calm' },
    { e: '🤔', k: 'think hmm' }, { e: '🤨', k: 'raised eyebrow suspect' },
    { e: '😐', k: 'neutral poker' }, { e: '🙄', k: 'eye roll' },
    { e: '😬', k: 'grimace awkward' }, { e: '😮', k: 'wow surprised open mouth' },
    { e: '😲', k: 'astonished shocked' }, { e: '🤯', k: 'mind blown' },
    { e: '😴', k: 'sleep tired' }, { e: '🥱', k: 'yawn bored' },
    { e: '😢', k: 'cry sad tear' }, { e: '😭', k: 'sob cry loud' },
    { e: '😤', k: 'huff angry' }, { e: '😡', k: 'mad angry rage' },
    { e: '🤬', k: 'swear angry' }, { e: '😱', k: 'scream fear' },
    { e: '😳', k: 'flushed embarrassed' }, { e: '🥺', k: 'pleading puppy' },
    { e: '🫠', k: 'melting' }, { e: '🫡', k: 'salute respect' },
    { e: '🤫', k: 'shh quiet secret' }, { e: '🤭', k: 'giggle oops' },
    { e: '🤗', k: 'hug' }, { e: '😈', k: 'devil smirk' },
    { e: '💀', k: 'skull dead' }, { e: '👻', k: 'ghost boo' },
    { e: '🤖', k: 'robot bot ai' }, { e: '👽', k: 'alien' },
    { e: '👍', k: 'thumbs up like yes ok' }, { e: '👎', k: 'thumbs down dislike' },
    { e: '👏', k: 'clap applause bravo' }, { e: '🙌', k: 'hands up hooray' },
    { e: '🤝', k: 'handshake deal' }, { e: '🙏', k: 'pray please thanks' },
    { e: '✌️', k: 'peace victory' }, { e: '🤞', k: 'fingers crossed luck' },
    { e: '🤟', k: 'love you gesture' }, { e: '👌', k: 'ok perfect' },
    { e: '🤌', k: 'pinched fingers' }, { e: '🤙', k: 'call me shaka' },
    { e: '💪', k: 'muscle strong flex' }, { e: '🫶', k: 'heart hands love' },
    { e: '👋', k: 'wave hello bye' }, { e: '👀', k: 'eyes look watch' },
    { e: '🧠', k: 'brain smart' }, { e: '❤️', k: 'red heart love' },
    { e: '🧡', k: 'orange heart' }, { e: '💛', k: 'yellow heart' },
    { e: '💚', k: 'green heart' }, { e: '💙', k: 'blue heart' },
    { e: '💜', k: 'purple heart' }, { e: '🖤', k: 'black heart' },
    { e: '🤍', k: 'white heart' }, { e: '💔', k: 'broken heart' },
    { e: '❤️‍🔥', k: 'heart on fire passion' }, { e: '💖', k: 'sparkling heart' },
    { e: '💯', k: '100 hundred perfect' }, { e: '🔥', k: 'fire lit hot' },
    { e: '✨', k: 'sparkles magic' }, { e: '⚡', k: 'bolt lightning zap' },
    { e: '💥', k: 'boom collision' }, { e: '🎉', k: 'party popper confetti' },
    { e: '🎊', k: 'confetti ball' }, { e: '🏆', k: 'trophy win' },
    { e: '🥇', k: 'gold medal first' }, { e: '👑', k: 'crown king queen' },
    { e: '💎', k: 'diamond gem' }, { e: '🚀', k: 'rocket launch' },
    { e: '🌟', k: 'star glow' }, { e: '✅', k: 'check done yes' },
    { e: '❌', k: 'cross no wrong' }, { e: '⚠️', k: 'warning alert' },
    { e: '🎵', k: 'music note' }, { e: '🎶', k: 'music notes' },
    { e: '🎧', k: 'headphones audio' }, { e: '🎮', k: 'game controller' },
    { e: '📸', k: 'camera photo' }, { e: '🎬', k: 'clapper video movie' },
    { e: '💻', k: 'laptop code' }, { e: '🔒', k: 'lock secure' },
    { e: '☕', k: 'coffee tea' }, { e: '🍕', k: 'pizza food' },
    { e: '🍔', k: 'burger food' }, { e: '🍿', k: 'popcorn movie' },
    { e: '🎂', k: 'cake birthday' }, { e: '🍻', k: 'cheers drinks' },
    { e: '🌈', k: 'rainbow' }, { e: '🌙', k: 'moon night' }
  ];

  const state = {
    isOpen: false,
    activeTab: 'sticker', // 'emoji' | 'gif' | 'sticker'
    activeSection: 'recent', // 'recent' | 'favourites' | 'pack:<id>'
    searchOpen: false,
    searchQuery: '',
    manageMode: false,
    expanded: false,
    mobileHeightPx: null,
    desktopHeightPx: 440,
    targetInput: null,
    onSelect: null,
    container: null,
    resizeObserver: null,
    wasNearBottom: true,
    renderSeq: 0,
    inspectMeta: null,
    inspectTempUrls: [],
    inspectPackPickerOpen: false,
    addPackOpen: false
  };

  function getStore() {
    return window.nexStickerStore || null;
  }

  function isMobileViewport() {
    return window.innerWidth < 900;
  }

  function clamp(num, min, max) {
    return Math.min(Math.max(num, min), max);
  }

  function getMessagesArea() {
    return document.getElementById('messages-area');
  }

  function isNearBottom(el) {
    if (!el) return false;
    return (el.scrollHeight - el.scrollTop - el.clientHeight) <= 90;
  }

  function anchorMessagesToBottom() {
    const messagesArea = getMessagesArea();
    if (!messagesArea || !state.wasNearBottom) return;
    requestAnimationFrame(() => {
      try {
        messagesArea.scrollTop = Math.max(0, messagesArea.scrollHeight - messagesArea.clientHeight);
      } catch (_) {}
    });
  }

  function blurComposerKeyboard(inputEl) {
    const target = inputEl || document.getElementById('message-input');
    if (target && document.activeElement === target) {
      try { target.blur(); } catch (_) {}
    } else if (document.activeElement && /^(INPUT|TEXTAREA)$/i.test(document.activeElement.tagName)) {
      if (!document.activeElement.closest('#nexStickerHubDrawer') && !document.activeElement.closest('#stickerInspectSheet')) {
        try { document.activeElement.blur(); } catch (_) {}
      }
    }
  }

  function getRecentEmojis() {
    try {
      const raw = localStorage.getItem(LS_RECENT_EMOJIS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function recordRecentEmoji(emoji) {
    try {
      const list = getRecentEmojis().filter((e) => e !== emoji);
      list.unshift(emoji);
      localStorage.setItem(LS_RECENT_EMOJIS_KEY, JSON.stringify(list.slice(0, MAX_RECENT_EMOJIS)));
    } catch (_) {}
  }

  function insertEmojiIntoInput(emoji) {
    const input = state.targetInput || document.getElementById('message-input');
    if (!input) return;
    recordRecentEmoji(emoji);
    const start = typeof input.selectionStart === 'number' ? input.selectionStart : input.value.length;
    const end = typeof input.selectionEnd === 'number' ? input.selectionEnd : input.value.length;
    const val = input.value || '';
    input.value = val.slice(0, start) + emoji + val.slice(end);
    const nextPos = start + emoji.length;
    try {
      if (typeof input.setSelectionRange === 'function') {
        input.setSelectionRange(nextPos, nextPos);
      }
    } catch (_) {}
    try {
      input.dispatchEvent(new Event('input', { bubbles: true }));
    } catch (_) {}
    if (navigator.vibrate) navigator.vibrate(10);
  }

  function normalizeMeta(raw = {}) {
    const store = getStore();
    if (store && typeof store._normalizeStickerRecord === 'function') {
      return store._normalizeStickerRecord(raw);
    }
    const dataUrl = raw.dataUrl || raw.url || raw.downloadURL || raw.imageUrl || raw.src || '';
    const fType = String(raw.mimeType || raw.fileType || '').toLowerCase();
    const isVideoSticker = Boolean(
      raw.isVideoSticker ||
      fType.startsWith('video/') ||
      /\.(mp4|webm|mov|m4v)([?#].*)?$/i.test(dataUrl) ||
      /^data:video\//i.test(dataUrl)
    );
    const soundPreset = raw.soundPreset && raw.soundPreset !== 'none' ? raw.soundPreset : null;
    const audioUrl = raw.audioUrl || null;
    return {
      id: raw.id || ('stk_' + String(dataUrl).length),
      name: raw.name || raw.caption || raw.label || (isVideoSticker ? 'Video Sticker' : 'Sticker'),
      dataUrl,
      url: dataUrl,
      pack: raw.pack || 'my_stickers',
      packId: raw.packId || null,
      packName: raw.packName || 'NexChat',
      creator: raw.creator || raw.senderName || raw.author || 'Custom Sticker',
      source: raw.source || 'local',
      isVideoSticker,
      isGifSticker: Boolean(raw.isGifSticker || raw.isGif || fType === 'image/gif'),
      mimeType: raw.mimeType || (isVideoSticker ? 'video/mp4' : 'image/webp'),
      hasAudio: Boolean(raw.hasAudio || audioUrl || soundPreset || isVideoSticker),
      audioUrl,
      soundPreset
    };
  }

  function createMediaThumbNode(item, className) {
    const src = item.dataUrl || item.url || '';
    const isVideo = Boolean(
      item.isVideoSticker ||
      /^data:video\/|\.(mp4|webm|mov|m4v)([?#].*)?$/i.test(src)
    );
    if (isVideo) {
      const vid = document.createElement('video');
      vid.src = src;
      vid.autoplay = true;
      vid.loop = true;
      vid.muted = true;
      vid.playsInline = true;
      vid.setAttribute('playsinline', '');
      vid.setAttribute('webkit-playsinline', '');
      vid.preload = 'metadata';
      vid.className = className;
      vid.play().catch(() => {});
      return vid;
    }
    const img = document.createElement('img');
    img.src = src;
    img.alt = item.name || 'Sticker';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.draggable = false;
    img.className = className;
    return img;
  }

  function ensurePhysicsStyles() {
    if (document.getElementById('nexStickerHubPhysicsStyle')) return;
    const style = document.createElement('style');
    style.id = 'nexStickerHubPhysicsStyle';
    style.textContent = `
      .nex-sticker-hub-drawer {
        transition: transform 0.24s cubic-bezier(0.22, 1, 0.36, 1) !important;
      }
      html.nex-motion-reduced .nex-sticker-hub-drawer,
      body.nex-motion-reduced .nex-sticker-hub-drawer {
        transition: none !important;
      }
      .nex-sticker-hub-drawer.is-dragging {
        transition: none !important;
        will-change: transform;
      }
      .nex-sticker-hub-drawer.is-dragging:not(.is-desktop-popover) {
        box-shadow: 0 65vh 0 0 #0a0f0d;
      }
      .nex-sticker-hub-drawer.is-dragging .nex-hub-drag-handle {
        background: rgba(0, 230, 118, 0.75);
        transform: scaleX(1.12);
      }
      .nex-hub-drag-handle {
        transition: background-color 0.16s ease, transform 0.16s cubic-bezier(0.22, 1, 0.36, 1);
      }
      .nex-hub-drag-zone,
      .nex-hub-control-row,
      .nex-hub-segmented-pill {
        touch-action: none;
        user-select: none;
        -webkit-user-select: none;
      }
      .nex-hub-control-row {
        cursor: ns-resize;
        max-width: 100%;
        box-sizing: border-box;
      }
      .nex-hub-segmented-pill {
        max-width: 100%;
        min-width: 0;
        box-sizing: border-box;
        cursor: ns-resize;
      }
      @media (max-width: 768px) {
        .nex-sticker-hub-drawer,
        .sticker-inspect-card {
          backdrop-filter: none !important;
          -webkit-backdrop-filter: none !important;
          background: #0a0f0d !important;
        }
      }
      @media (max-width: 390px) {
        .nex-hub-control-row {
          grid-template-columns: 36px minmax(0, 1fr) auto;
          gap: 6px;
          padding: 2px 10px 8px;
        }
        .nex-hub-seg-btn {
          min-width: 44px;
          padding: 0 10px;
        }
        .nex-hub-manage-btn {
          font-size: 12.5px;
          padding: 6px 6px;
        }
      }
    `;
    document.head.appendChild(style);
  }

  function ensureDrawerElement() {
    ensurePhysicsStyles();
    let drawer = document.getElementById('nexStickerHubDrawer');
    if (drawer) return drawer;

    drawer = document.createElement('section');
    drawer.id = 'nexStickerHubDrawer';
    drawer.className = 'nex-sticker-hub-drawer';
    drawer.setAttribute('aria-label', 'Sticker, GIF and Emoji Hub');
    drawer.setAttribute('role', 'region');
    drawer.style.display = 'none';

    drawer.innerHTML = `
      <div class="nex-hub-drag-zone" id="nexHubDragZone" title="Drag up to expand or down to close">
        <div class="nex-hub-drag-handle" aria-hidden="true"></div>
        <button type="button" id="nexHubExpandBtn" class="nex-hub-expand-btn" title="Expand or collapse drawer" aria-label="Toggle expanded size">
          <i class="fa-solid fa-up-right-and-down-left-from-center"></i>
        </button>
      </div>

      <div class="nex-hub-control-row">
        <button type="button" id="nexHubSearchBtn" class="nex-hub-ctrl-icon-btn" title="Search" aria-label="Search">
          <i class="fa-solid fa-magnifying-glass"></i>
        </button>

        <div class="nex-hub-segmented-pill" role="tablist" aria-label="Media category">
          <button type="button" id="nexHubSegEmoji" class="nex-hub-seg-btn" role="tab" aria-selected="false" data-tab="emoji" title="Emojis">
            <i class="fa-regular fa-face-smile"></i>
          </button>
          <button type="button" id="nexHubSegGif" class="nex-hub-seg-btn" role="tab" aria-selected="false" data-tab="gif" title="GIFs">
            <span class="nex-hub-gif-word">GIF</span>
          </button>
          <button type="button" id="nexHubSegSticker" class="nex-hub-seg-btn active" role="tab" aria-selected="true" data-tab="sticker" title="Stickers">
            <i class="fa-regular fa-note-sticky"></i>
          </button>
        </div>

        <button type="button" id="nexHubManageBtn" class="nex-hub-manage-btn" title="Manage stickers and packs">Manage</button>
      </div>

      <div id="nexHubSearchWrap" class="nex-hub-search-wrap" style="display: none;">
        <i class="fa-solid fa-magnifying-glass nex-hub-search-icon"></i>
        <input type="search" id="nexHubSearchInput" class="nex-hub-search-input" placeholder="Search stickers..." autocomplete="off" aria-label="Filter items">
        <button type="button" id="nexHubSearchClearBtn" class="nex-hub-search-clear" title="Clear search" aria-label="Clear search" style="display:none;">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>

      <div id="nexHubManageBar" class="nex-hub-manage-bar" style="display: none;">
        <span class="nex-hub-manage-hint"><i class="fa-solid fa-sliders"></i> Manage Mode: tap a sticker to remove or import packs</span>
        <div class="nex-hub-manage-actions">
          <button type="button" id="nexHubManageImportBtn" class="nex-hub-manage-chip">
            <i class="fa-solid fa-file-import"></i> Import WA/TG
          </button>
          <button type="button" id="nexHubManageDoneBtn" class="nex-hub-manage-chip is-accent">Done</button>
        </div>
      </div>

      <div id="nexHubAddPackPanel" class="nex-hub-add-pack-panel" style="display: none;">
        <div class="nex-hub-add-pack-header">
          <span>Add Local Sticker Pack</span>
          <button type="button" id="nexHubAddPackCloseBtn" class="nex-hub-mini-close" aria-label="Close"><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div class="nex-hub-add-pack-form">
          <input type="text" id="nexHubNewPackNameInput" class="nex-hub-search-input" placeholder="New pack name (e.g. Reaction Squad)" maxlength="36" autocomplete="off">
          <button type="button" id="nexHubCreatePackConfirmBtn" class="nex-hub-manage-chip is-accent">Create Pack</button>
        </div>
        <div class="nex-hub-add-pack-footer">
          <button type="button" id="nexHubOpenImporterFromAddBtn" class="nex-hub-manage-chip">
            <i class="fa-solid fa-file-import"></i> Import WhatsApp / Telegram Pack
          </button>
        </div>
      </div>

      <div id="nexHubGridScroll" class="nex-hub-grid-scroll">
        <div id="nexHubGrid" class="nex-hub-grid"></div>
      </div>

      <div id="nexHubBottomStripWrap" class="nex-hub-bottom-strip-wrap">
        <div id="nexHubBottomStrip" class="nex-hub-bottom-strip" role="tablist" aria-label="Sticker sections and packs"></div>
        <button type="button" id="nexHubAddPackBtn" class="nex-hub-add-pack-btn" title="Create or import sticker pack" aria-label="Add sticker pack">
          <i class="fa-regular fa-square-plus"></i>
        </button>
      </div>
    `;

    bindDrawerEvents(drawer);
    return drawer;
  }

  function mountDrawerInWorkspace(drawer, customContainer) {
    const detailView = customContainer || document.getElementById('chatDetailView');
    if (detailView) {
      const inputArea = detailView.querySelector('#messageInputArea, .message-input-area');
      if (inputArea && inputArea.parentElement === detailView) {
        if (drawer.parentElement !== detailView || drawer.previousElementSibling !== inputArea) {
          inputArea.insertAdjacentElement('afterend', drawer);
        }
      } else if (drawer.parentElement !== detailView) {
        detailView.appendChild(drawer);
      }
      state.container = detailView;
    } else if (drawer.parentElement !== document.body) {
      document.body.appendChild(drawer);
      state.container = document.body;
    }
  }

  function updateDesktopPosition(drawer) {
    if (!drawer) return;
    if (isMobileViewport()) {
      drawer.style.bottom = '';
      drawer.classList.remove('is-desktop-popover');
      return;
    }
    drawer.classList.add('is-desktop-popover');
    const detailView = state.container || document.getElementById('chatDetailView');
    const inputArea = detailView ? detailView.querySelector('#messageInputArea, .message-input-area') : null;
    const composerH = inputArea ? Math.max(56, inputArea.offsetHeight) : 68;
    drawer.style.bottom = `${composerH + 8}px`;
  }

  function getViewportHeight() {
    const innerH = window.innerHeight || 844;
    const vvH = window.visualViewport && window.visualViewport.height;
    return Math.floor(vvH ? Math.min(innerH, vvH) : innerH);
  }

  function clampDrawerToViewport(drawer) {
    if (!drawer || !isMobileViewport()) return;
    const vpH = getViewportHeight();
    const rect = drawer.getBoundingClientRect();
    const overflow = Math.ceil(rect.bottom - vpH);
    if (overflow > 0 && rect.height > 0) {
      const clamped = Math.max(120, Math.floor(rect.height - overflow));
      drawer.style.height = `${clamped}px`;
      drawer.style.maxHeight = `${clamped}px`;
    }
  }

  function getHeightBounds(drawer) {
    const vh = getViewportHeight();
    const detailView = state.container || drawer?.parentElement || document.getElementById('chatDetailView');

    if (isMobileViewport()) {
      let containerTop = 0;
      let containerBottom = vh;
      let fixedSiblingsHeight = 0;

      if (detailView && detailView !== document.body) {
        const dvRect = detailView.getBoundingClientRect();
        if (dvRect.height > 0) {
          containerTop = Math.max(0, dvRect.top);
          containerBottom = Math.min(vh, dvRect.bottom);
        }
        Array.from(detailView.children).forEach((child) => {
          if (!child || child === drawer) return;
          const cs = window.getComputedStyle(child);
          if (cs.display === 'none' || cs.position === 'fixed' || cs.position === 'absolute') return;
          if (child.id === 'messages-area' || child.classList.contains('messages-area')) {
            const minFloor =
              (parseFloat(cs.paddingTop) || 0) +
              (parseFloat(cs.paddingBottom) || 0) +
              (parseFloat(cs.borderTopWidth) || 0) +
              (parseFloat(cs.borderBottomWidth) || 0) +
              (parseFloat(cs.minHeight) || 0);
            fixedSiblingsHeight += Math.ceil(minFloor);
            return;
          }
          const rect = child.getBoundingClientRect();
          if (rect.height > 0) {
            fixedSiblingsHeight += Math.ceil(rect.height);
          }
        });
      }

      const available = Math.max(180, Math.floor((containerBottom - containerTop) - fixedSiblingsHeight));
      const maxH = Math.min(Math.round(vh * 0.82), available);
      const minCompactH = Math.min(200, Math.round(vh * 0.25), maxH);
      const halfH = Math.min(clamp(Math.round(vh * 0.42), 260, 380), maxH);
      const closeThreshold = Math.min(130, Math.round(minCompactH * 0.65));
      return {
        vh,
        maxH,
        halfH,
        minCompactH,
        minDragH: Math.max(84, closeThreshold - 32),
        closeThreshold
      };
    }

    const header = detailView ? detailView.querySelector('.chat-detail-header, .active-chat-header') : null;
    const inputArea = detailView ? detailView.querySelector('#messageInputArea, .message-input-area') : null;
    const headerH = header ? header.getBoundingClientRect().height : 60;
    const composerH = inputArea ? Math.max(56, inputArea.getBoundingClientRect().height) : 68;
    const containerH = detailView && detailView !== document.body ? detailView.clientHeight : vh;
    const availableDesktop = Math.max(300, Math.floor(containerH - headerH - composerH - 16));
    const maxH = Math.min(Math.round(vh * 0.78), availableDesktop);
    const minCompactH = Math.min(240, maxH);
    const halfH = Math.min(440, maxH);
    const closeThreshold = 150;
    return {
      vh,
      maxH,
      halfH,
      minCompactH,
      minDragH: 110,
      closeThreshold
    };
  }

  function applyDrawerHeight(drawer) {
    if (!drawer) return;
    const { maxH, halfH, minCompactH } = getHeightBounds(drawer);
    drawer.style.maxHeight = `${maxH}px`;
    if (isMobileViewport()) {
      if (state.mobileHeightPx != null) {
        drawer.style.height = `${clamp(state.mobileHeightPx, minCompactH, maxH)}px`;
      } else if (state.expanded) {
        drawer.style.height = `${maxH}px`;
      } else {
        drawer.style.height = `${halfH}px`;
      }
      clampDrawerToViewport(drawer);
    } else {
      const targetH = state.expanded
        ? maxH
        : clamp(state.desktopHeightPx || halfH, Math.min(minCompactH, maxH), maxH);
      drawer.style.height = `${targetH}px`;
    }
    drawer.classList.toggle('is-expanded', Boolean(state.expanded));
    const expandBtn = drawer.querySelector('#nexHubExpandBtn i');
    if (expandBtn) {
      expandBtn.className = state.expanded
        ? 'fa-solid fa-down-left-and-up-right-to-center'
        : 'fa-solid fa-up-right-and-down-left-from-center';
    }
  }

  function setupDragResize(drawer) {
    const zone = drawer.querySelector('#nexHubDragZone');
    const controlRow = drawer.querySelector('.nex-hub-control-row');
    const segPill = drawer.querySelector('.nex-hub-segmented-pill');
    if (!zone || zone.dataset.dragBound) return;
    zone.dataset.dragBound = '1';
    if (controlRow) controlRow.dataset.dragBound = '1';
    if (segPill) segPill.dataset.dragBound = '1';

    let dragging = false;
    let pendingControlDrag = false;
    let activePointerId = null;
    let captureEl = null;
    let startX = 0;
    let startY = 0;
    let startHeight = 0;
    let currentTargetH = 0;
    let lastY = 0;
    let lastTime = 0;
    let velocityY = 0;
    let moved = false;
    let suppressNextControlClick = false;
    let suppressClickTimer = 0;
    let cachedBounds = null;
    let dragRafId = 0;
    let latestTranslateY = 0;
    let latestIsMobile = true;

    const clearSuppressClickSoon = () => {
      if (suppressClickTimer) {
        clearTimeout(suppressClickTimer);
        suppressClickTimer = 0;
      }
      if (suppressNextControlClick) {
        suppressClickTimer = setTimeout(() => {
          suppressNextControlClick = false;
          suppressClickTimer = 0;
        }, 120);
      }
    };

    const flushDragFrame = () => {
      dragRafId = 0;
      if (!dragging) return;
      if (latestIsMobile) {
        drawer.style.transform = `translate3d(0, ${Math.round(latestTranslateY)}px, 0)`;
      } else {
        drawer.style.height = `${Math.round(currentTargetH)}px`;
        drawer.style.transform = 'translate3d(0, 0, 0)';
      }
    };

    const cancelDragFrame = () => {
      if (dragRafId) {
        cancelAnimationFrame(dragRafId);
        dragRafId = 0;
      }
    };

    const releaseCaptureSafe = (el, pid) => {
      if (!el || pid === null || pid === undefined) return;
      try {
        if (typeof el.hasPointerCapture !== 'function' || el.hasPointerCapture(pid)) {
          el.releasePointerCapture(pid);
        }
      } catch (_) {}
    };

    const resetHubDrag = (e) => {
      const pid = e && typeof e.pointerId === 'number' ? e.pointerId : activePointerId;
      const el = captureEl || zone;
      const wasDragging = dragging || drawer.classList.contains('is-dragging');
      cancelDragFrame();
      dragging = false;
      pendingControlDrag = false;
      activePointerId = null;
      captureEl = null;
      cachedBounds = null;
      drawer.classList.remove('is-dragging');
      drawer.style.transform = '';
      releaseCaptureSafe(el, pid);
      if (el !== zone) releaseCaptureSafe(zone, pid);
      if (controlRow && el !== controlRow) releaseCaptureSafe(controlRow, pid);
      return wasDragging;
    };
    drawer._resetHubDrag = () => {
      resetHubDrag();
    };

    const beginActiveDrag = (targetEl, e) => {
      dragging = true;
      pendingControlDrag = false;
      activePointerId = e.pointerId;
      captureEl = targetEl;
      latestIsMobile = isMobileViewport();
      cachedBounds = getHeightBounds(drawer);
      drawer.style.maxHeight = `${cachedBounds.maxH}px`;
      currentTargetH = startHeight;
      drawer.classList.add('is-dragging');
      try { targetEl.setPointerCapture(e.pointerId); } catch (_) {}
    };

    const onHandlePointerDown = (e) => {
      if (e.target.closest('#nexHubExpandBtn')) return;
      if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
      moved = false;
      startX = e.clientX;
      startY = e.clientY;
      lastY = e.clientY;
      lastTime = performance.now();
      velocityY = 0;
      startHeight = drawer.getBoundingClientRect().height || 320;
      beginActiveDrag(zone, e);
    };

    const onControlPointerDown = (e) => {
      if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
      if (dragging) return;
      pendingControlDrag = true;
      moved = false;
      suppressNextControlClick = false;
      activePointerId = e.pointerId;
      captureEl = controlRow;
      startX = e.clientX;
      startY = e.clientY;
      lastY = e.clientY;
      lastTime = performance.now();
      velocityY = 0;
      startHeight = drawer.getBoundingClientRect().height || 320;
      latestIsMobile = isMobileViewport();
      cachedBounds = getHeightBounds(drawer);
    };

    const onPointerMove = (e) => {
      if (activePointerId !== null && e.pointerId !== activePointerId) return;
      const dy = startY - e.clientY;
      const dx = e.clientX - startX;

      if (pendingControlDrag && !dragging) {
        if (Math.abs(dy) <= 6) return;
        if (Math.abs(dx) > Math.abs(dy) * 1.15) {
          // Horizontal gesture — let normal tap/click proceed
          pendingControlDrag = false;
          activePointerId = null;
          captureEl = null;
          cachedBounds = null;
          return;
        }
        moved = true;
        suppressNextControlClick = true;
        beginActiveDrag(controlRow, e);
      }

      if (!dragging) return;
      if (Math.abs(dy) > 4) moved = true;

      const now = performance.now();
      const dt = Math.max(8, now - lastTime);
      const rp = window.NexRustPhysics;
      velocityY = rp && typeof rp.velocityEma === 'function'
        ? rp.velocityEma(velocityY, lastY - e.clientY, dt)
        : (velocityY * 0.35 + ((lastY - e.clientY) / dt) * 0.65);
      lastY = e.clientY;
      lastTime = now;

      const bounds = cachedBounds || getHeightBounds(drawer);
      const nextH = clamp(startHeight + dy, bounds.minDragH, bounds.maxH);
      currentTargetH = nextH;
      // Positive translateY moves bottom sheet down (shorter); negative moves it up (taller)
      latestTranslateY = startHeight - nextH;

      if (!dragRafId) {
        dragRafId = requestAnimationFrame(flushDragFrame);
      }
      if (e.cancelable) e.preventDefault();
    };

    const onPointerUp = (e) => {
      if (activePointerId !== null && e.pointerId !== activePointerId) return;
      const fromControl = pendingControlDrag || captureEl === controlRow;
      if (pendingControlDrag && !dragging) {
        pendingControlDrag = false;
        activePointerId = null;
        captureEl = null;
        cachedBounds = null;
        return;
      }
      if (!dragging) return;

      const bounds = cachedBounds || getHeightBounds(drawer);
      const finalH = moved ? currentTargetH : drawer.getBoundingClientRect().height;
      const dy = startY - e.clientY;
      const finalVel = velocityY;
      resetHubDrag(e);
      clearSuppressClickSoon();

      const { maxH, halfH, minCompactH, closeThreshold } = bounds;

      if (!moved && !fromControl) {
        // Quick tap on top drag handle toggles compact/expanded state
        state.expanded = !state.expanded;
        state.mobileHeightPx = null;
        if (!isMobileViewport()) state.desktopHeightPx = state.expanded ? maxH : halfH;
        applyDrawerHeight(drawer);
        anchorMessagesToBottom();
        return;
      }

      const rp = window.NexRustPhysics;
      const snapVal = rp && typeof rp.snapSheetTarget === 'function'
        ? rp.snapSheetTarget(finalH, minCompactH, maxH, closeThreshold, finalVel, dy)
        : ((finalH < closeThreshold || (finalVel < -0.95 && dy < -30)) ? -1 : ((finalVel > 0.95 && dy > 30) ? maxH : clamp(finalH, minCompactH, maxH)));

      if (snapVal < 0) {
        closeStickerHubDrawer();
        return;
      }

      const targetH = Math.round(snapVal);
      state.expanded = targetH >= maxH - 24;

      if (isMobileViewport()) state.mobileHeightPx = targetH;
      else state.desktopHeightPx = targetH;
      applyDrawerHeight(drawer);
      anchorMessagesToBottom();
    };

    const onDragInterrupted = (e) => {
      if (pendingControlDrag && !dragging) {
        pendingControlDrag = false;
        activePointerId = null;
        captureEl = null;
        cachedBounds = null;
        return;
      }
      if (!resetHubDrag(e)) return;
      clearSuppressClickSoon();
      if (state.isOpen) {
        applyDrawerHeight(drawer);
        anchorMessagesToBottom();
      }
    };

    zone.addEventListener('pointerdown', onHandlePointerDown);
    zone.addEventListener('pointermove', onPointerMove);
    zone.addEventListener('pointerup', onPointerUp);
    zone.addEventListener('pointercancel', onDragInterrupted);
    zone.addEventListener('lostpointercapture', onDragInterrupted);

    if (controlRow) {
      controlRow.addEventListener('pointerdown', onControlPointerDown);
      controlRow.addEventListener('pointermove', onPointerMove);
      controlRow.addEventListener('pointerup', onPointerUp);
      controlRow.addEventListener('pointercancel', onDragInterrupted);
      controlRow.addEventListener('lostpointercapture', onDragInterrupted);
      controlRow.addEventListener('click', (e) => {
        if (suppressNextControlClick) {
          suppressNextControlClick = false;
          e.preventDefault();
          e.stopPropagation();
        }
      }, true);
    }
  }

  function bindDrawerEvents(drawer) {
    setupDragResize(drawer);

    drawer.querySelector('#nexHubExpandBtn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      state.expanded = !state.expanded;
      state.mobileHeightPx = null;
      applyDrawerHeight(drawer);
      anchorMessagesToBottom();
    });

    drawer.querySelector('#nexHubSearchBtn')?.addEventListener('click', () => {
      state.searchOpen = !state.searchOpen;
      const wrap = drawer.querySelector('#nexHubSearchWrap');
      const input = drawer.querySelector('#nexHubSearchInput');
      if (wrap) wrap.style.display = state.searchOpen ? 'flex' : 'none';
      drawer.querySelector('#nexHubSearchBtn')?.classList.toggle('active', state.searchOpen);
      if (state.searchOpen && input) {
        updateSearchPlaceholder(input);
        setTimeout(() => input.focus(), 20);
      } else {
        state.searchQuery = '';
        if (input) input.value = '';
        const clr = drawer.querySelector('#nexHubSearchClearBtn');
        if (clr) clr.style.display = 'none';
        renderActiveGrid();
      }
    });

    const searchInput = drawer.querySelector('#nexHubSearchInput');
    const clearBtn = drawer.querySelector('#nexHubSearchClearBtn');
    searchInput?.addEventListener('input', () => {
      state.searchQuery = searchInput.value || '';
      if (clearBtn) clearBtn.style.display = state.searchQuery ? 'inline-flex' : 'none';
      renderActiveGrid();
    });
    clearBtn?.addEventListener('click', () => {
      state.searchQuery = '';
      if (searchInput) {
        searchInput.value = '';
        searchInput.focus();
      }
      clearBtn.style.display = 'none';
      renderActiveGrid();
    });

    drawer.querySelectorAll('.nex-hub-seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextTab = btn.getAttribute('data-tab') || 'sticker';
        setActiveTab(nextTab);
      });
    });

    drawer.querySelector('#nexHubManageBtn')?.addEventListener('click', () => {
      state.manageMode = !state.manageMode;
      syncManageUI();
      renderActiveGrid();
    });

    drawer.querySelector('#nexHubManageDoneBtn')?.addEventListener('click', () => {
      state.manageMode = false;
      syncManageUI();
      renderActiveGrid();
    });

    const openImporter = () => {
      closeStickerHubDrawer();
      const settingsBtn = document.getElementById('settingsBtn') || document.getElementById('openSettingsBtn') || document.getElementById('settings-btn-header');
      const settingsModal = document.getElementById('settingsModal');
      if (settingsModal && settingsModal.style.display !== 'flex') {
        if (settingsBtn) settingsBtn.click();
        else settingsModal.style.display = 'flex';
      }
      setTimeout(() => {
        const tabBtn = document.querySelector('#settingsModal .settings-nav-tab[data-tab="tab-stickers"]');
        if (tabBtn) tabBtn.click();
      }, 60);
    };

    drawer.querySelector('#nexHubManageImportBtn')?.addEventListener('click', openImporter);
    drawer.querySelector('#nexHubOpenImporterFromAddBtn')?.addEventListener('click', openImporter);

    drawer.querySelector('#nexHubAddPackBtn')?.addEventListener('click', () => {
      state.addPackOpen = !state.addPackOpen;
      const panel = drawer.querySelector('#nexHubAddPackPanel');
      if (panel) panel.style.display = state.addPackOpen ? 'flex' : 'none';
      if (state.addPackOpen) {
        setTimeout(() => drawer.querySelector('#nexHubNewPackNameInput')?.focus(), 25);
      }
    });

    drawer.querySelector('#nexHubAddPackCloseBtn')?.addEventListener('click', () => {
      state.addPackOpen = false;
      const panel = drawer.querySelector('#nexHubAddPackPanel');
      if (panel) panel.style.display = 'none';
    });

    const createPackSubmit = async () => {
      const inp = drawer.querySelector('#nexHubNewPackNameInput');
      const name = (inp?.value || '').trim();
      if (!name) {
        if (window.showNotif) window.showNotif('Enter a name for your sticker pack', 'warning', 1800);
        return;
      }
      const store = getStore();
      if (store && typeof store.createPack === 'function') {
        const created = await store.createPack(name);
        if (inp) inp.value = '';
        state.addPackOpen = false;
        const panel = drawer.querySelector('#nexHubAddPackPanel');
        if (panel) panel.style.display = 'none';
        state.activeTab = 'sticker';
        state.activeSection = `pack:${created.id}`;
        setActiveTab('sticker');
        if (window.showNotif) window.showNotif(`Pack "${created.name}" created`, 'success', 1600);
      }
    };

    drawer.querySelector('#nexHubCreatePackConfirmBtn')?.addEventListener('click', createPackSubmit);
    drawer.querySelector('#nexHubNewPackNameInput')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        createPackSubmit();
      }
    });
  }

  function updateSearchPlaceholder(inputEl) {
    const inp = inputEl || document.getElementById('nexHubSearchInput');
    if (!inp) return;
    if (state.activeTab === 'emoji') inp.placeholder = 'Search emojis...';
    else if (state.activeTab === 'gif') inp.placeholder = 'Search GIFs...';
    else inp.placeholder = 'Search stickers...';
  }

  function syncManageUI() {
    const drawer = document.getElementById('nexStickerHubDrawer');
    if (!drawer) return;
    const btn = drawer.querySelector('#nexHubManageBtn');
    const bar = drawer.querySelector('#nexHubManageBar');
    if (btn) {
      btn.classList.toggle('active', state.manageMode);
      btn.textContent = state.manageMode ? 'Done' : 'Manage';
    }
    if (bar) {
      bar.style.display = state.manageMode ? 'flex' : 'none';
    }
  }

  function setActiveTab(tab) {
    const valid = tab === 'emoji' || tab === 'gif' || tab === 'sticker' ? tab : 'sticker';
    state.activeTab = valid;
    const drawer = document.getElementById('nexStickerHubDrawer');
    if (!drawer) return;
    drawer.querySelectorAll('.nex-hub-seg-btn').forEach((b) => {
      const active = b.getAttribute('data-tab') === valid;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    const stripWrap = drawer.querySelector('#nexHubBottomStripWrap');
    if (stripWrap) {
      stripWrap.style.display = valid === 'sticker' ? 'flex' : 'none';
    }
    const manageBtn = drawer.querySelector('#nexHubManageBtn');
    if (manageBtn) {
      manageBtn.style.visibility = valid === 'emoji' ? 'hidden' : 'visible';
    }
    if (valid === 'emoji' && state.manageMode) {
      state.manageMode = false;
      syncManageUI();
    }
    updateSearchPlaceholder();
    renderActiveGrid();
    if (valid === 'sticker') renderBottomStrip();
  }

  async function renderBottomStrip() {
    const strip = document.getElementById('nexHubBottomStrip');
    if (!strip) return;
    const store = getStore();
    const packs = store && typeof store.getPacks === 'function'
      ? await store.getPacks().catch(() => [])
      : [];

    strip.innerHTML = '';

    const makeStripBtn = (sectionKey, title, innerNode) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'nex-hub-strip-item' + (state.activeSection === sectionKey ? ' active' : '');
      btn.setAttribute('data-section', sectionKey);
      btn.title = title;
      btn.setAttribute('aria-label', title);
      btn.appendChild(innerNode);
      btn.addEventListener('click', () => {
        state.activeSection = sectionKey;
        strip.querySelectorAll('.nex-hub-strip-item').forEach((el) => {
          el.classList.toggle('active', el.getAttribute('data-section') === sectionKey);
        });
        renderActiveGrid();
      });
      return btn;
    };

    const clockIcon = document.createElement('i');
    clockIcon.className = 'fa-regular fa-clock';
    strip.appendChild(makeStripBtn('recent', 'Recent stickers', clockIcon));

    const starIcon = document.createElement('i');
    starIcon.className = 'fa-regular fa-star';
    strip.appendChild(makeStripBtn('favourites', 'Favourites', starIcon));

    packs.forEach((pack) => {
      const firstSticker = Array.isArray(pack.stickers) && pack.stickers.length > 0 ? pack.stickers[0] : null;
      let thumbNode;
      if (firstSticker && (firstSticker.dataUrl || firstSticker.url)) {
        thumbNode = createMediaThumbNode(firstSticker, 'nex-hub-strip-thumb');
      } else {
        thumbNode = document.createElement('i');
        thumbNode.className = `fa-solid ${pack.icon || 'fa-layer-group'}`;
      }
      const btn = makeStripBtn(`pack:${pack.id}`, pack.name || 'Pack', thumbNode);
      if (pack.stickers && pack.stickers.length > 0) {
        const countDot = document.createElement('span');
        countDot.className = 'nex-hub-strip-count';
        countDot.textContent = String(pack.stickers.length > 99 ? '99+' : pack.stickers.length);
        btn.appendChild(countDot);
      }
      strip.appendChild(btn);
    });
  }

  function sendOrSelectSticker(meta) {
    const store = getStore();
    if (typeof state.onSelect === 'function') {
      const cb = state.onSelect;
      closeStickerHubDrawer();
      cb({
        id: meta.id,
        dataUrl: meta.dataUrl,
        label: meta.name || 'Sticker',
        name: meta.name || 'Sticker',
        mimeType: meta.mimeType || 'image/webp',
        isVideoSticker: Boolean(meta.isVideoSticker),
        isGif: Boolean(meta.isGifSticker),
        isGifSticker: Boolean(meta.isGifSticker),
        hasAudio: Boolean(meta.hasAudio),
        audioUrl: meta.audioUrl || null,
        soundPreset: meta.soundPreset || null
      });
      return;
    }

    if (store && typeof store.sendStickerToChat === 'function') {
      if (meta.hasAudio && !meta.isVideoSticker && typeof window.playNexStickerAudio === 'function') {
        window.playNexStickerAudio({ audioUrl: meta.audioUrl, soundPreset: meta.soundPreset });
      }
      store.sendStickerToChat(meta.dataUrl, meta.name || 'Sticker', {
        id: meta.id,
        isVideoSticker: Boolean(meta.isVideoSticker),
        isGifSticker: Boolean(meta.isGifSticker),
        mimeType: meta.mimeType,
        hasAudio: Boolean(meta.hasAudio),
        audioUrl: meta.audioUrl || null,
        soundPreset: meta.soundPreset || null,
        packName: meta.packName || 'NexChat',
        creator: meta.creator || 'Custom Sticker'
      });
    }
    closeStickerHubDrawer();
  }

  function attachLongPressInspect(tile, meta) {
    let timer = null;
    let startX = 0;
    let startY = 0;
    let triggered = false;

    tile.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openStickerInspectModal(meta);
    });

    tile.addEventListener('touchstart', (e) => {
      if (e.target.closest('.nex-hub-tile-del')) return;
      const t = e.touches && e.touches[0];
      if (!t) return;
      startX = t.clientX;
      startY = t.clientY;
      triggered = false;
      timer = setTimeout(() => {
        triggered = true;
        if (navigator.vibrate) navigator.vibrate(20);
        openStickerInspectModal(meta);
      }, 430);
    }, { passive: true });

    tile.addEventListener('touchmove', (e) => {
      if (!timer) return;
      const t = e.touches && e.touches[0];
      if (t && Math.hypot(t.clientX - startX, t.clientY - startY) > 10) {
        clearTimeout(timer);
        timer = null;
      }
    }, { passive: true });

    const cancel = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    };
    tile.addEventListener('touchend', cancel, { passive: true });
    tile.addEventListener('touchcancel', cancel, { passive: true });
    tile.addEventListener('click', (e) => {
      if (triggered) {
        triggered = false;
        e.stopImmediatePropagation();
        e.preventDefault();
      }
    }, true);
  }

  async function renderActiveGrid() {
    const grid = document.getElementById('nexHubGrid');
    if (!grid) return;
    const seq = ++state.renderSeq;
    const term = String(state.searchQuery || '').trim().toLowerCase();
    const store = getStore();

    if (state.activeTab === 'emoji') {
      grid.className = 'nex-hub-grid is-emoji-grid';
      grid.innerHTML = '';

      const recents = getRecentEmojis();
      const items = term
        ? EMOJI_CATALOG.filter((item) => item.k.includes(term) || item.e.includes(term))
        : [
            ...recents.map((e) => ({ e, k: 'recent', isRecent: true })),
            ...EMOJI_CATALOG.filter((item) => !recents.includes(item.e))
          ];

      if (!items.length) {
        const empty = document.createElement('div');
        empty.className = 'nex-hub-empty';
        empty.innerHTML = '<i class="fa-regular fa-face-smile"></i><span>No matching emojis</span>';
        grid.appendChild(empty);
        return;
      }

      items.forEach((item) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'nex-hub-emoji-tile';
        btn.textContent = item.e;
        btn.title = item.k;
        btn.addEventListener('click', () => insertEmojiIntoInput(item.e));
        grid.appendChild(btn);
      });
      return;
    }

    if (state.activeTab === 'gif') {
      grid.className = 'nex-hub-grid is-gif-grid';
      grid.innerHTML = '';

      const uploadTile = document.createElement('button');
      uploadTile.type = 'button';
      uploadTile.className = 'nex-hub-create-tile';
      uploadTile.innerHTML = `
        <span class="nex-hub-create-icon"><i class="fa-solid fa-plus"></i></span>
        <span>Upload GIF</span>
      `;
      const gifInput = document.createElement('input');
      gifInput.type = 'file';
      gifInput.accept = 'image/gif,.gif';
      gifInput.style.display = 'none';
      uploadTile.appendChild(gifInput);
      uploadTile.addEventListener('click', (e) => {
        if (e.target !== gifInput) gifInput.click();
      });
      gifInput.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        if (file.type !== 'image/gif' && !/\.gif$/i.test(file.name || '')) {
          if (window.showNotif) window.showNotif('Please choose a valid .gif file', 'warning', 2000);
          return;
        }
        if (file.size > 350 * 1024) {
          if (window.showNotif) window.showNotif('GIF must be 350KB or smaller to save locally', 'warning', 2400);
          return;
        }
        const reader = new FileReader();
        reader.onload = (ev) => {
          const dataUrl = ev.target?.result;
          if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/gif')) return;
          const cleanLabel = (file.name || 'Custom GIF').replace(/\.gif$/i, '').slice(0, 32) || 'Custom GIF';
          if (store && typeof store.saveCustomGif === 'function') {
            store.saveCustomGif({
              id: 'gif_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
              label: cleanLabel,
              keywords: cleanLabel.toLowerCase(),
              fileName: file.name || `${cleanLabel}.gif`,
              dataUrl,
              createdAt: Date.now()
            });
            renderActiveGrid();
          }
        };
        reader.readAsDataURL(file);
      });
      grid.appendChild(uploadTile);

      const customGifs = store && typeof store.getCustomGifs === 'function'
        ? store.getCustomGifs().map((g) => ({ ...g, isCustom: true }))
        : [];
      const builtInGifs = (typeof window.getOfflineCyberGifCatalog === 'function' ? window.getOfflineCyberGifCatalog() : [])
        .map((g) => ({ ...g, isCustom: false }));
      const allGifs = [...customGifs, ...builtInGifs];
      const filtered = term
        ? allGifs.filter((g) => {
            const lbl = String(g.label || g.name || '').toLowerCase();
            const kws = Array.isArray(g.keywords) ? g.keywords.join(' ').toLowerCase() : String(g.keywords || '').toLowerCase();
            return lbl.includes(term) || kws.includes(term);
          })
        : allGifs;

      if (!filtered.length) {
        const empty = document.createElement('div');
        empty.className = 'nex-hub-empty';
        empty.innerHTML = '<i class="fa-solid fa-film"></i><span>No matching GIFs — upload a local GIF above</span>';
        grid.appendChild(empty);
        return;
      }

      filtered.forEach((entry) => {
        const label = entry.label || entry.name || 'GIF';
        const tile = document.createElement('div');
        tile.className = 'nex-hub-sticker-tile is-gif-tile';
        tile.title = label;

        const img = document.createElement('img');
        img.src = entry.dataUrl;
        img.alt = label;
        img.loading = 'lazy';
        img.className = 'nex-hub-sticker-media';
        tile.appendChild(img);

        const gifPill = document.createElement('span');
        gifPill.className = 'nex-hub-type-badge';
        gifPill.textContent = 'GIF';
        tile.appendChild(gifPill);

        if (state.manageMode && entry.isCustom && store?.deleteCustomGif) {
          const del = document.createElement('button');
          del.type = 'button';
          del.className = 'nex-hub-tile-del';
          del.title = 'Delete GIF';
          del.innerHTML = '<i class="fa-solid fa-xmark"></i>';
          del.addEventListener('click', (ev) => {
            ev.stopPropagation();
            store.deleteCustomGif(entry.id);
            renderActiveGrid();
          });
          tile.appendChild(del);
        }

        tile.addEventListener('click', () => {
          sendOrSelectSticker({
            id: entry.id,
            name: label,
            dataUrl: entry.dataUrl,
            mimeType: 'image/gif',
            isGifSticker: true,
            isVideoSticker: false,
            hasAudio: false
          });
        });

        grid.appendChild(tile);
      });
      return;
    }

    // Sticker Tab
    grid.className = 'nex-hub-grid is-sticker-grid';
    let items = [];
    let activePackObj = null;

    if (store) {
      if (state.activeSection === 'recent') {
        items = await store.getRecentStickers().catch(() => []);
      } else if (state.activeSection === 'favourites') {
        items = await store.getFavouriteStickers().catch(() => []);
      } else if (state.activeSection.startsWith('pack:')) {
        const packId = state.activeSection.slice(5);
        const packs = await store.getPacks().catch(() => []);
        activePackObj = packs.find((p) => p.id === packId) || packs[0] || null;
        if (activePackObj) {
          items = activePackObj.stickers || [];
        }
      }
    }
    if (seq !== state.renderSeq) return;

    grid.innerHTML = '';

    // "+ Create sticker" MUST be the very first tile (Reference Image 1)
    const createTile = document.createElement('button');
    createTile.type = 'button';
    createTile.id = 'nexHubCreateStickerTile';
    createTile.className = 'nex-hub-create-tile';
    createTile.title = 'Create your own sticker';
    createTile.innerHTML = `
      <span class="nex-hub-create-icon"><i class="fa-solid fa-plus"></i></span>
      <span>Create<br>sticker</span>
    `;
    createTile.addEventListener('click', () => {
      if (store && typeof store.openStudioModal === 'function') {
        store.openStudioModal({ mode: 'create', returnTo: 'hub' });
      }
    });
    grid.appendChild(createTile);

    // If user is in Manage Mode on a custom pack (not default My Stickers), offer pack delete button
    if (state.manageMode && activePackObj && activePackObj.isCustomPack && !activePackObj.isDefaultMyStickers && !activePackObj.isImported) {
      const packHeader = document.createElement('div');
      packHeader.className = 'nex-hub-pack-manage-row';
      packHeader.innerHTML = `<span>Pack: <strong></strong></span>`;
      packHeader.querySelector('strong').textContent = activePackObj.name;
      const delPackBtn = document.createElement('button');
      delPackBtn.type = 'button';
      delPackBtn.className = 'nex-hub-manage-chip is-danger';
      delPackBtn.innerHTML = '<i class="fa-solid fa-trash-can"></i> Delete Pack';
      delPackBtn.addEventListener('click', async () => {
        await store.deletePack(activePackObj.id);
        state.activeSection = 'recent';
        renderBottomStrip();
        renderActiveGrid();
      });
      packHeader.appendChild(delPackBtn);
      grid.appendChild(packHeader);
    }

    const filtered = term
      ? items.filter((s) => {
          const n = String(s.name || '').toLowerCase();
          const p = String(s.packName || '').toLowerCase();
          return n.includes(term) || p.includes(term);
        })
      : items;

    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'nex-hub-empty';
      if (state.activeSection === 'recent') {
        empty.innerHTML = '<i class="fa-regular fa-clock"></i><span>No recent stickers yet — tap a pack below or Create sticker</span>';
      } else if (state.activeSection === 'favourites') {
        empty.innerHTML = '<i class="fa-regular fa-star"></i><span>No Favourites yet — tap any in-chat sticker and choose Add to Favourites</span>';
      } else {
        empty.innerHTML = '<i class="fa-regular fa-note-sticky"></i><span>No stickers in this pack yet</span>';
      }
      grid.appendChild(empty);
      return;
    }

    filtered.forEach((raw) => {
      const meta = normalizeMeta(raw);
      if (!meta.dataUrl) return;

      const tile = document.createElement('div');
      tile.className = 'nex-hub-sticker-tile';
      tile.title = meta.name || 'Sticker';

      const mediaNode = createMediaThumbNode(meta, 'nex-hub-sticker-media');
      tile.appendChild(mediaNode);

      if (meta.hasAudio || meta.audioUrl || meta.soundPreset) {
        const aBadge = document.createElement('span');
        aBadge.className = 'nex-hub-audio-badge';
        aBadge.innerHTML = '<i class="fa-solid fa-volume-high"></i>';
        tile.appendChild(aBadge);
      }

      if (state.manageMode) {
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'nex-hub-tile-del';
        del.title = state.activeSection === 'favourites' ? 'Remove from Favourites' : 'Delete sticker';
        del.innerHTML = '<i class="fa-solid fa-xmark"></i>';
        del.addEventListener('click', async (ev) => {
          ev.stopPropagation();
          if (!store) return;
          if (state.activeSection === 'favourites') {
            await store.toggleFavouriteSticker(meta);
          } else if (raw.id && !activePackObj?.isPreset) {
            await store.deleteCustomSticker(raw.id);
          }
          renderBottomStrip();
          renderActiveGrid();
        });
        if (state.activeSection === 'favourites' || (raw.id && !activePackObj?.isPreset && state.activeSection !== 'recent')) {
          tile.appendChild(del);
        }
      }

      attachLongPressInspect(tile, meta);

      tile.addEventListener('click', () => {
        if (state.manageMode) {
          openStickerInspectModal(meta);
          return;
        }
        sendOrSelectSticker(meta);
      });

      grid.appendChild(tile);
    });
  }

  function openStickerHubDrawer(opts = {}) {
    const drawer = ensureDrawerElement();
    const messagesArea = getMessagesArea();
    state.wasNearBottom = isNearBottom(messagesArea);

    state.targetInput = opts.targetInput || document.getElementById('message-input') || null;
    state.onSelect = typeof opts.onSelect === 'function' ? opts.onSelect : null;
    if (opts.tab) state.activeTab = opts.tab;
    if (opts.section) state.activeSection = opts.section;

    blurComposerKeyboard(state.targetInput);
    mountDrawerInWorkspace(drawer, opts.container || null);

    const reducedMotion = document.documentElement.classList.contains('nex-motion-reduced');
    if (!reducedMotion) {
      drawer.style.transform = 'translate3d(0, 24px, 0)';
    }
    drawer.style.display = 'flex';
    state.isOpen = true;
    document.documentElement.classList.add('nex-sticker-hub-open');

    updateDesktopPosition(drawer);
    applyDrawerHeight(drawer);
    syncManageUI();
    setActiveTab(state.activeTab);

    if (!state.resizeObserver && typeof ResizeObserver === 'function') {
      state.resizeObserver = new ResizeObserver(() => {
        if (state.isOpen) anchorMessagesToBottom();
      });
      state.resizeObserver.observe(drawer);
    }

    anchorMessagesToBottom();
    requestAnimationFrame(() => {
      if (state.isOpen) {
        drawer.style.transform = 'translate3d(0, 0, 0)';
        updateDesktopPosition(drawer);
        applyDrawerHeight(drawer);
        anchorMessagesToBottom();
      }
    });
    setTimeout(() => {
      if (state.isOpen) {
        updateDesktopPosition(drawer);
        applyDrawerHeight(drawer);
      }
      const strip = drawer.querySelector('#nexHubBottomStrip');
      if (strip && !strip.children.length && state.activeTab === 'sticker') {
        renderBottomStrip();
      }
    }, 60);
    return drawer;
  }

  function closeStickerHubDrawer() {
    const drawer = document.getElementById('nexStickerHubDrawer');
    const messagesArea = getMessagesArea();
    state.wasNearBottom = isNearBottom(messagesArea);
    if (drawer) {
      if (typeof drawer._resetHubDrag === 'function') {
        drawer._resetHubDrag();
      }
      drawer.style.display = 'none';
      drawer.classList.remove('is-dragging');
      drawer.querySelectorAll('video').forEach((v) => {
        try { v.pause(); } catch (_) {}
      });
    }
    state.isOpen = false;
    state.onSelect = null;
    state.addPackOpen = false;
    const addPanel = drawer?.querySelector('#nexHubAddPackPanel');
    if (addPanel) addPanel.style.display = 'none';
    document.documentElement.classList.remove('nex-sticker-hub-open');
    anchorMessagesToBottom();
  }

  function toggleStickerHubDrawer(opts = {}) {
    if (state.isOpen) {
      closeStickerHubDrawer();
      return false;
    }
    openStickerHubDrawer(opts);
    return true;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // REFERENCE IMAGE 2: TAP-ON-STICKER PREVIEW BOTTOM SHEET / MODAL
  // ═══════════════════════════════════════════════════════════════════════════

  function ensureInspectSheetElement() {
    let sheet = document.getElementById('stickerInspectSheet');
    if (sheet) return sheet;

    sheet = document.createElement('div');
    sheet.id = 'stickerInspectSheet';
    sheet.className = 'sticker-inspect-sheet-backdrop';
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-modal', 'true');
    sheet.setAttribute('aria-label', 'Sticker preview');
    sheet.style.display = 'none';

    sheet.innerHTML = `
      <div class="sticker-inspect-card" id="stickerInspectCard">
        <div class="sticker-inspect-drag-zone" id="stickerInspectDragZone">
          <div class="sticker-inspect-drag-handle" aria-hidden="true"></div>
        </div>

        <button type="button" id="stickerInspectCloseBtn" class="sticker-inspect-close-btn" title="Close" aria-label="Close sticker preview">
          <i class="fa-solid fa-xmark"></i>
        </button>

        <div class="sticker-inspect-stage-wrap">
          <div id="stickerInspectStage" class="sticker-inspect-stage">
            <button type="button" id="stickerInspectAudioBtn" class="sticker-inspect-audio-btn" style="display:none;" title="Toggle sound" aria-label="Toggle sticker sound">
              <i class="fa-solid fa-volume-xmark"></i>
            </button>
            <div id="stickerInspectMediaSlot" class="sticker-inspect-media-slot"></div>
          </div>
          <div id="stickerInspectCredit" class="sticker-inspect-credit">Custom Sticker • NexChat</div>
        </div>

        <div class="sticker-inspect-divider"></div>

        <div class="sticker-inspect-actions">
          <button type="button" id="stickerInspectFavBtn" class="sticker-inspect-action-row">
            <span class="sticker-inspect-row-icon"><i class="fa-regular fa-star"></i></span>
            <span class="sticker-inspect-row-label">Add to Favourites</span>
          </button>

          <button type="button" id="stickerInspectPackBtn" class="sticker-inspect-action-row">
            <span class="sticker-inspect-row-icon"><i class="fa-regular fa-images"></i></span>
            <span class="sticker-inspect-row-label">Add to sticker pack</span>
          </button>

          <div id="stickerInspectPackPicker" class="sticker-inspect-pack-picker" style="display: none;">
            <div id="stickerInspectPackList" class="sticker-inspect-pack-list"></div>
            <div class="sticker-inspect-pack-new-row">
              <input type="text" id="stickerInspectNewPackInput" class="nex-hub-search-input" placeholder="New local pack name..." maxlength="36" autocomplete="off">
              <button type="button" id="stickerInspectCreatePackBtn" class="nex-hub-manage-chip is-accent">Create &amp; Add</button>
            </div>
          </div>

          <button type="button" id="stickerInspectEditBtn" class="sticker-inspect-action-row">
            <span class="sticker-inspect-row-icon"><i class="fa-solid fa-pen"></i></span>
            <span class="sticker-inspect-row-label">Edit</span>
          </button>

          <button type="button" id="stickerInspectCreateBtn" class="sticker-inspect-action-row">
            <span class="sticker-inspect-row-icon"><i class="fa-regular fa-note-sticky"></i></span>
            <span class="sticker-inspect-row-label">Create your own</span>
          </button>
        </div>
      </div>
    `;

    document.body.appendChild(sheet);
    bindInspectSheetEvents(sheet);
    return sheet;
  }

  function bindInspectSheetEvents(sheet) {
    const card = sheet.querySelector('#stickerInspectCard');
    const closeBtn = sheet.querySelector('#stickerInspectCloseBtn');
    const audioBtn = sheet.querySelector('#stickerInspectAudioBtn');
    const favBtn = sheet.querySelector('#stickerInspectFavBtn');
    const packBtn = sheet.querySelector('#stickerInspectPackBtn');
    const createPackBtn = sheet.querySelector('#stickerInspectCreatePackBtn');
    const newPackInput = sheet.querySelector('#stickerInspectNewPackInput');
    const editBtn = sheet.querySelector('#stickerInspectEditBtn');
    const createBtn = sheet.querySelector('#stickerInspectCreateBtn');
    const dragZone = sheet.querySelector('#stickerInspectDragZone');

    sheet.addEventListener('click', (e) => {
      if (e.target === sheet) closeStickerInspectModal();
    });
    closeBtn?.addEventListener('click', () => closeStickerInspectModal());

    // Swipe down on drag handle to close on mobile
    if (dragZone && card) {
      let dragging = false;
      let startY = 0;
      let deltaY = 0;
      let activePointerId = null;

      const resetInspectDrag = (e) => {
        const pid = e && typeof e.pointerId === 'number' ? e.pointerId : activePointerId;
        const wasDragging = dragging;
        dragging = false;
        activePointerId = null;
        deltaY = 0;
        card.style.transition = '';
        card.style.transform = '';
        dragZone.classList.remove('is-dragging');
        sheet.classList.remove('is-dragging');
        if (pid !== null && pid !== undefined) {
          try {
            if (typeof dragZone.hasPointerCapture !== 'function' || dragZone.hasPointerCapture(pid)) {
              dragZone.releasePointerCapture(pid);
            }
          } catch (_) {}
        }
        return wasDragging;
      };
      sheet._resetInspectDrag = () => {
        resetInspectDrag();
      };

      dragZone.addEventListener('pointerdown', (e) => {
        dragging = true;
        startY = e.clientY;
        deltaY = 0;
        activePointerId = e.pointerId;
        card.style.transition = 'none';
        dragZone.classList.add('is-dragging');
        sheet.classList.add('is-dragging');
        try { dragZone.setPointerCapture(e.pointerId); } catch (_) {}
      });
      dragZone.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        deltaY = Math.max(0, e.clientY - startY);
        card.style.transform = `translate3d(0, ${deltaY}px, 0)`;
      });
      const endDrag = (e) => {
        const currentDelta = deltaY;
        if (!resetInspectDrag(e)) return;
        if (e?.type === 'pointerup' && currentDelta > 90) closeStickerInspectModal();
      };
      dragZone.addEventListener('pointerup', endDrag);
      dragZone.addEventListener('pointercancel', endDrag);
      dragZone.addEventListener('lostpointercapture', endDrag);
    }

    audioBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      const meta = state.inspectMeta;
      if (!meta) return;
      const vid = sheet.querySelector('#stickerInspectMediaSlot video');
      const icon = audioBtn.querySelector('i');
      if (vid) {
        vid.muted = !vid.muted;
        if (!vid.muted) vid.play().catch(() => {});
        if (icon) icon.className = vid.muted ? 'fa-solid fa-volume-xmark' : 'fa-solid fa-volume-high';
        audioBtn.classList.toggle('is-unmuted', !vid.muted);
      }
      if ((meta.audioUrl || meta.soundPreset) && typeof window.playNexStickerAudio === 'function') {
        window.playNexStickerAudio({ audioUrl: meta.audioUrl, soundPreset: meta.soundPreset });
        if (icon) icon.className = 'fa-solid fa-volume-high';
        audioBtn.classList.add('is-unmuted');
      }
    });

    favBtn?.addEventListener('click', async () => {
      const store = getStore();
      const meta = state.inspectMeta;
      if (!store || !meta || typeof store.toggleFavouriteSticker !== 'function') return;
      const res = await store.toggleFavouriteSticker(meta);
      updateInspectFavRow(Boolean(res?.added));
      if (window.showNotif) {
        window.showNotif(res?.added ? 'Added to Favourites' : 'Removed from Favourites', 'success', 1600);
      }
      if (state.isOpen && state.activeTab === 'sticker' && state.activeSection === 'favourites') {
        renderActiveGrid();
      }
    });

    packBtn?.addEventListener('click', async () => {
      state.inspectPackPickerOpen = !state.inspectPackPickerOpen;
      const picker = sheet.querySelector('#stickerInspectPackPicker');
      if (picker) picker.style.display = state.inspectPackPickerOpen ? 'flex' : 'none';
      if (state.inspectPackPickerOpen) {
        await renderInspectPackPicker();
      }
    });

    const handleCreateAndAdd = async () => {
      const store = getStore();
      const meta = state.inspectMeta;
      const name = (newPackInput?.value || '').trim();
      if (!store || !meta) return;
      if (!name) {
        if (window.showNotif) window.showNotif('Enter a pack name', 'warning', 1600);
        return;
      }
      const pack = await store.createPack(name);
      await store.addStickerToPack(pack.id, meta);
      if (newPackInput) newPackInput.value = '';
      state.inspectPackPickerOpen = false;
      const picker = sheet.querySelector('#stickerInspectPackPicker');
      if (picker) picker.style.display = 'none';
      if (window.showNotif) window.showNotif(`Added to "${pack.name}"`, 'success', 1800);
    };

    createPackBtn?.addEventListener('click', handleCreateAndAdd);
    newPackInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleCreateAndAdd();
      }
    });

    editBtn?.addEventListener('click', () => {
      const meta = state.inspectMeta;
      const store = getStore();
      closeStickerInspectModal();
      if (store && typeof store.openStudioModal === 'function') {
        store.openStudioModal({ mode: 'edit', sticker: meta, returnTo: state.isOpen ? 'hub' : null });
      }
    });

    createBtn?.addEventListener('click', () => {
      const store = getStore();
      closeStickerInspectModal();
      if (store && typeof store.openStudioModal === 'function') {
        store.openStudioModal({ mode: 'create', returnTo: state.isOpen ? 'hub' : null });
      }
    });
  }

  function updateInspectFavRow(isFav) {
    const btn = document.getElementById('stickerInspectFavBtn');
    if (!btn) return;
    const icon = btn.querySelector('.sticker-inspect-row-icon i');
    const label = btn.querySelector('.sticker-inspect-row-label');
    if (icon) {
      icon.className = isFav ? 'fa-solid fa-star' : 'fa-regular fa-star';
    }
    if (label) {
      label.textContent = isFav ? 'Remove from Favourites' : 'Add to Favourites';
    }
    btn.classList.toggle('is-favourited', Boolean(isFav));
  }

  async function renderInspectPackPicker() {
    const listEl = document.getElementById('stickerInspectPackList');
    if (!listEl) return;
    const store = getStore();
    const meta = state.inspectMeta;
    listEl.innerHTML = '';

    const packs = store && typeof store.getPacks === 'function'
      ? (await store.getPacks().catch(() => [])).filter((p) => p.isCustomPack && !p.isPreset)
      : [];

    if (!packs.length) {
      const empty = document.createElement('div');
      empty.className = 'sticker-inspect-pack-empty';
      empty.textContent = 'No local packs yet — create one below.';
      listEl.appendChild(empty);
      return;
    }

    packs.forEach((pack) => {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'sticker-inspect-pack-option';
      const count = Array.isArray(pack.stickers) ? pack.stickers.length : 0;
      const nameSpan = document.createElement('span');
      nameSpan.textContent = pack.name || 'Pack';
      const countSpan = document.createElement('small');
      countSpan.textContent = `${count} sticker${count === 1 ? '' : 's'}`;
      item.appendChild(nameSpan);
      item.appendChild(countSpan);
      item.addEventListener('click', async () => {
        if (!store || !meta) return;
        await store.addStickerToPack(pack.id, meta);
        state.inspectPackPickerOpen = false;
        const picker = document.getElementById('stickerInspectPackPicker');
        if (picker) picker.style.display = 'none';
        if (window.showNotif) window.showNotif(`Added to "${pack.name}"`, 'success', 1800);
      });
      listEl.appendChild(item);
    });
  }

  async function openStickerInspectModal(stickerMeta = {}) {
    const sheet = ensureInspectSheetElement();
    const meta = normalizeMeta(stickerMeta);
    state.inspectMeta = meta;
    state.inspectPackPickerOpen = false;

    const picker = sheet.querySelector('#stickerInspectPackPicker');
    if (picker) picker.style.display = 'none';

    const mediaSlot = sheet.querySelector('#stickerInspectMediaSlot');
    const audioBtn = sheet.querySelector('#stickerInspectAudioBtn');
    const creditEl = sheet.querySelector('#stickerInspectCredit');

    if (mediaSlot) {
      mediaSlot.innerHTML = '';
      if (meta.dataUrl) {
        if (meta.isVideoSticker) {
          const vid = document.createElement('video');
          vid.src = meta.dataUrl;
          vid.autoplay = true;
          vid.loop = true;
          vid.muted = true;
          vid.playsInline = true;
          vid.setAttribute('playsinline', '');
          vid.setAttribute('webkit-playsinline', '');
          vid.className = 'sticker-inspect-media';
          vid.play().catch(() => {});
          mediaSlot.appendChild(vid);
        } else {
          const img = document.createElement('img');
          img.src = meta.dataUrl;
          img.alt = meta.name || 'Sticker';
          img.draggable = false;
          img.className = 'sticker-inspect-media';
          mediaSlot.appendChild(img);
        }
      }
    }

    const hasAudio = Boolean(meta.hasAudio || meta.audioUrl || (meta.soundPreset && meta.soundPreset !== 'none') || meta.isVideoSticker);
    if (audioBtn) {
      audioBtn.style.display = hasAudio ? 'inline-flex' : 'none';
      audioBtn.classList.remove('is-unmuted');
      const icon = audioBtn.querySelector('i');
      if (icon) icon.className = 'fa-solid fa-volume-xmark';
    }

    if (creditEl) {
      const creator = meta.creator || 'Custom Sticker';
      const packName = meta.packName || 'NexChat';
      creditEl.textContent = `${creator} • ${packName}`;
    }

    const store = getStore();
    let isFav = false;
    if (store && typeof store.isFavouriteStickerSync === 'function') {
      isFav = store.isFavouriteStickerSync(meta);
    }
    updateInspectFavRow(isFav);

    sheet.style.display = 'flex';

    if (store && typeof store.isFavouriteSticker === 'function') {
      const asyncFav = await store.isFavouriteSticker(meta).catch(() => isFav);
      if (state.inspectMeta === meta) {
        updateInspectFavRow(Boolean(asyncFav));
      }
    }
  }

  function closeStickerInspectModal() {
    const sheet = document.getElementById('stickerInspectSheet');
    if (sheet) {
      if (typeof sheet._resetInspectDrag === 'function') {
        sheet._resetInspectDrag();
      }
      sheet.classList.remove('is-dragging');
      sheet.querySelectorAll('video').forEach((v) => {
        try { v.pause(); } catch (_) {}
        v.removeAttribute('src');
        try { v.load(); } catch (_) {}
      });
      const mediaSlot = sheet.querySelector('#stickerInspectMediaSlot');
      if (mediaSlot) mediaSlot.innerHTML = '';
      sheet.style.display = 'none';
    }
    if (Array.isArray(state.inspectTempUrls) && state.inspectTempUrls.length) {
      state.inspectTempUrls.forEach((u) => {
        try { URL.revokeObjectURL(u); } catch (_) {}
      });
      state.inspectTempUrls = [];
    }
    state.inspectMeta = null;
    state.inspectPackPickerOpen = false;
  }

  // Global lifecycle listeners
  window.addEventListener('nex:stickers-updated', () => {
    if (state.isOpen) {
      if (state.activeTab === 'sticker') renderBottomStrip();
      renderActiveGrid();
    }
  });

  window.addEventListener('nex:sticker-store-ready', () => {
    if (state.isOpen) {
      if (state.activeTab === 'sticker') renderBottomStrip();
      renderActiveGrid();
    }
  });

  const handleViewportResize = () => {
    const drawer = document.getElementById('nexStickerHubDrawer');
    if (state.isOpen && drawer) {
      updateDesktopPosition(drawer);
      applyDrawerHeight(drawer);
      anchorMessagesToBottom();
    }
  };
  window.addEventListener('resize', handleViewportResize);
  if (window.visualViewport && typeof window.visualViewport.addEventListener === 'function') {
    window.visualViewport.addEventListener('resize', handleViewportResize);
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const sheet = document.getElementById('stickerInspectSheet');
      if (sheet && sheet.style.display !== 'none') {
        closeStickerInspectModal();
        return;
      }
      if (state.isOpen) {
        closeStickerHubDrawer();
      }
    }
  });

  window.openStickerHubDrawer = openStickerHubDrawer;
  window.closeStickerHubDrawer = closeStickerHubDrawer;
  window.toggleStickerHubDrawer = toggleStickerHubDrawer;
  window.openStickerInspectModal = openStickerInspectModal;
  window.closeStickerInspectModal = closeStickerInspectModal;
})();

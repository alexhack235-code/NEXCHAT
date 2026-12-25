/**
 * Shared WhatsApp-Style Full Unicode Emoji Reaction Picker
 * Reusable by both Modular Group Chat and Direct Chat (chat.js).
 * Strictly localStorage-only for Recently Used (R5 Local-First compliant).
 */

const RECENT_STORAGE_KEY = 'nex_recent_reaction_emojis';
const MAX_RECENT_EMOJIS = 24;

export const EMOJI_REACTION_CATEGORIES = [
  {
    id: 'recent',
    label: 'Recently Used',
    icon: 'fa-regular fa-clock',
    items: []
  },
  {
    id: 'smileys',
    label: 'Smileys & People',
    icon: 'fa-regular fa-face-smile',
    items: [
      ['😀', 'grinning smile happy'],
      ['😃', 'smiley happy joy'],
      ['😄', 'smile laugh happy'],
      ['😁', 'grin teeth happy'],
      ['😆', 'laughing haha xd'],
      ['😅', 'sweat smile relief'],
      ['😂', 'joy tears laugh crying laughing lol'],
      ['🤣', 'rofl rolling laugh lol'],
      ['😊', 'blush smile warm'],
      ['😇', 'angel halo innocent'],
      ['🙂', 'slightly smiling'],
      ['🙃', 'upside down silly'],
      ['😉', 'wink flirt'],
      ['😌', 'relieved calm peaceful'],
      ['😍', 'heart eyes love crush'],
      ['🥰', 'smiling hearts adore love'],
      ['😘', 'kiss blow love'],
      ['😗', 'kissing'],
      ['😙', 'kissing smile'],
      ['😚', 'kissing closed eyes'],
      ['😋', 'yum delicious tongue'],
      ['😛', 'tongue playful'],
      ['😝', 'squinting tongue'],
      ['😜', 'wink tongue crazy'],
      ['🤪', 'zany goofy silly'],
      ['🤨', 'raised eyebrow skeptical'],
      ['🧐', 'monocle inspect curious'],
      ['🤓', 'nerd glasses geek'],
      ['😎', 'sunglasses cool shades'],
      ['🥸', 'disguise glasses'],
      ['🤩', 'star struck excited wow'],
      ['🥳', 'party celebrate birthday'],
      ['😏', 'smirk sly'],
      ['😒', 'unamused meh'],
      ['😞', 'disappointed sad'],
      ['😔', 'pensive sad'],
      ['😟', 'worried'],
      ['😕', 'confused'],
      ['🙁', 'frown'],
      ['☹️', 'frowning sad'],
      ['😣', 'persevere struggle'],
      ['😖', 'confounded'],
      ['😫', 'tired exhausted'],
      ['😩', 'weary'],
      ['🥺', 'pleading puppy eyes'],
      ['😢', 'cry tear sad'],
      ['😭', 'sob loudly crying tears'],
      ['😤', 'triumph huff'],
      ['😠', 'angry mad'],
      ['😡', 'rage furious'],
      ['🤬', 'cursing swear'],
      ['🤯', 'mind blown exploding head'],
      ['😳', 'flushed embarrassed'],
      ['🥵', 'hot sweating'],
      ['🥶', 'cold freezing'],
      ['😱', 'scream shocked omg'],
      ['😨', 'fearful'],
      ['😰', 'anxious sweat'],
      ['😥', 'sad relieved'],
      ['😓', 'downcast sweat'],
      ['🤗', 'hugging hug'],
      ['🤔', 'thinking hmm'],
      ['🤭', 'hand over mouth giggle'],
      ['🤫', 'shushing quiet secret'],
      ['🤥', 'lying pinocchio'],
      ['😶', 'no mouth silent'],
      ['😐', 'neutral'],
      ['😑', 'expressionless'],
      ['😬', 'grimacing awkward'],
      ['🙄', 'eye roll whatever'],
      ['😯', 'hushed surprised'],
      ['😦', 'frowning open'],
      ['😧', 'anguished'],
      ['😮', 'open mouth wow surprised'],
      ['😲', 'astonished'],
      ['🥱', 'yawn sleepy'],
      ['😴', 'sleeping zzz'],
      ['🤤', 'drooling'],
      ['😪', 'sleepy'],
      ['😵', 'dizzy'],
      ['🤐', 'zipper mouth'],
      ['🥴', 'woozy drunk'],
      ['🤢', 'nauseated sick'],
      ['🤮', 'vomit'],
      ['🤧', 'sneeze'],
      ['😷', 'mask sick'],
      ['🤒', 'thermometer fever'],
      ['🤕', 'bandage hurt'],
      ['🤑', 'money mouth rich'],
      ['🤠', 'cowboy hat'],
      ['😈', 'smiling devil horns'],
      ['👿', 'angry devil'],
      ['👻', 'ghost boo'],
      ['💀', 'skull dead'],
      ['☠️', 'skull crossbones'],
      ['👽', 'alien'],
      ['🤖', 'robot bot'],
      ['💩', 'poop']
    ]
  },
  {
    id: 'gestures',
    label: 'Gestures',
    icon: 'fa-regular fa-hand',
    items: [
      ['👍', 'thumbs up like yes ok approve'],
      ['👎', 'thumbs down dislike no'],
      ['👏', 'clap applause bravo'],
      ['🙌', 'raising hands hooray praise'],
      ['🫶', 'heart hands love'],
      ['🤝', 'handshake deal agree'],
      ['🙏', 'pray please thanks namaste high five'],
      ['✌️', 'peace victory two'],
      ['🤞', 'crossed fingers luck'],
      ['🤟', 'love you gesture'],
      ['🤘', 'rock on metal'],
      ['👌', 'ok perfect'],
      ['🤌', 'pinched fingers'],
      ['🤏', 'pinching small'],
      ['👋', 'wave hello bye'],
      ['🤚', 'raised back of hand'],
      ['🖐️', 'hand fingers'],
      ['✋', 'raised hand stop'],
      ['🖖', 'vulcan salute'],
      ['👊', 'fist bump punch'],
      ['✊', 'raised fist power'],
      ['🤛', 'left fist'],
      ['🤜', 'right fist'],
      ['🤙', 'call me shaka'],
      ['💪', 'flex muscle strong'],
      ['👈', 'point left'],
      ['👉', 'point right'],
      ['👆', 'point up'],
      ['👇', 'point down'],
      ['☝️', 'index up'],
      ['🫡', 'salute respect'],
      ['🫂', 'people hugging embrace'],
      ['👀', 'eyes look watching'],
      ['🧠', 'brain smart mind']
    ]
  },
  {
    id: 'hearts',
    label: 'Hearts & Symbols',
    icon: 'fa-regular fa-heart',
    items: [
      ['❤️', 'red heart love'],
      ['🧡', 'orange heart'],
      ['💛', 'yellow heart'],
      ['💚', 'green heart'],
      ['💙', 'blue heart'],
      ['💜', 'purple heart'],
      ['🖤', 'black heart'],
      ['🤍', 'white heart'],
      ['🤎', 'brown heart'],
      ['🩷', 'pink heart'],
      ['🩵', 'light blue heart'],
      ['🩶', 'grey heart'],
      ['💔', 'broken heart'],
      ['❤️‍🔥', 'heart on fire passion'],
      ['❤️‍🩹', 'mending heart'],
      ['💕', 'two hearts'],
      ['💞', 'revolving hearts'],
      ['💓', 'beating heart'],
      ['💗', 'growing heart'],
      ['💖', 'sparkling heart'],
      ['💘', 'arrow heart'],
      ['💝', 'ribbon heart'],
      ['💟', 'heart decoration'],
      ['🔥', 'fire flame lit hot'],
      ['⭐', 'star favorite'],
      ['🌟', 'glowing star'],
      ['✨', 'sparkles magic shine'],
      ['⚡', 'bolt lightning zap fast'],
      ['💥', 'boom collision'],
      ['💫', 'dizzy star'],
      ['✅', 'check mark yes done'],
      ['✔️', 'check'],
      ['❌', 'cross mark no wrong'],
      ['💯', '100 hundred perfect'],
      ['❗', 'exclamation alert'],
      ['❓', 'question'],
      ['💬', 'speech bubble chat'],
      ['💭', 'thought bubble'],
      ['💤', 'zzz sleep'],
      ['♾️', 'infinity forever'],
      ['🛡️', 'shield protect security'],
      ['🔒', 'lock secure private']
    ]
  },
  {
    id: 'celebration',
    label: 'Celebration & Objects',
    icon: 'fa-solid fa-wand-magic-sparkles',
    items: [
      ['🎉', 'party popper tada celebrate congrats'],
      ['🎊', 'confetti ball'],
      ['🎈', 'balloon'],
      ['🎁', 'gift present'],
      ['🎂', 'birthday cake'],
      ['🥂', 'cheers clink glasses'],
      ['🍾', 'champagne bottle'],
      ['🏆', 'trophy winner cup'],
      ['🥇', 'gold medal first'],
      ['🥈', 'silver medal'],
      ['🥉', 'bronze medal'],
      ['🎯', 'bullseye target'],
      ['🚀', 'rocket launch moon'],
      ['💎', 'gem diamond'],
      ['👑', 'crown king queen'],
      ['🔔', 'bell alert'],
      ['📌', 'pushpin pin'],
      ['🎵', 'music note'],
      ['🎶', 'music notes'],
      ['🎬', 'clapper board movie'],
      ['📸', 'camera photo'],
      ['🎮', 'video game controller'],
      ['🎲', 'dice game'],
      ['☕', 'coffee tea'],
      ['🍕', 'pizza'],
      ['🍔', 'burger'],
      ['🌮', 'taco'],
      ['🍩', 'donut'],
      ['🌈', 'rainbow'],
      ['☀️', 'sun'],
      ['🌙', 'moon'],
      ['🌸', 'cherry blossom flower'],
      ['🌹', 'rose flower'],
      ['🍀', 'four leaf clover luck']
    ]
  }
];

let _activeOverlay = null;
let _activeCleanup = null;

export function getRecentReactionEmojis() {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(RECENT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => typeof item === 'string' && item.trim().length > 0)
      .slice(0, MAX_RECENT_EMOJIS);
  } catch (_) {
    return [];
  }
}

export function recordRecentReactionEmoji(emoji) {
  if (!emoji || typeof emoji !== 'string') return;
  const clean = emoji.trim();
  if (!clean) return;
  if (typeof localStorage === 'undefined') return;
  try {
    const existing = getRecentReactionEmojis().filter((e) => e !== clean);
    const next = [clean, ...existing].slice(0, MAX_RECENT_EMOJIS);
    localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
  } catch (_) {}
}

export function closeEmojiReactionPicker() {
  if (_activeCleanup) {
    try { _activeCleanup(); } catch (_) {}
    _activeCleanup = null;
  }
  if (_activeOverlay) {
    const el = _activeOverlay;
    _activeOverlay = null;
    el.classList.remove('open');
    el.setAttribute('aria-hidden', 'true');
    el.style.pointerEvents = 'none';
    setTimeout(() => {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 140);
  }
}

function _positionDesktopPanel(panel, anchorEl) {
  if (!panel || typeof window === 'undefined') return;
  const isMobile = (window.innerWidth || 0) < 640;
  if (isMobile) {
    panel.style.left = '';
    panel.style.top = '';
    panel.style.right = '';
    panel.style.bottom = '';
    return;
  }
  const margin = 8;
  const vw = window.innerWidth || 1024;
  const vh = window.innerHeight || 768;
  const panelRect = panel.getBoundingClientRect();
  const pw = panelRect.width || 344;
  const ph = panelRect.height || 380;

  let left = Math.max(margin, (vw - pw) / 2);
  let top = Math.max(margin, (vh - ph) / 2);

  if (anchorEl && typeof anchorEl.getBoundingClientRect === 'function') {
    const aRect = anchorEl.getBoundingClientRect();
    if (aRect.width > 0 || aRect.height > 0) {
      left = aRect.left + (aRect.width - pw) / 2;
      if (aRect.top >= ph + margin * 2) {
        top = aRect.top - ph - 8;
      } else if (vh - aRect.bottom >= ph + margin * 2) {
        top = aRect.bottom + 8;
      } else {
        top = Math.max(margin, Math.min(vh - ph - margin, aRect.top - ph / 2));
      }
    }
  }

  left = Math.max(margin, Math.min(vw - pw - margin, left));
  top = Math.max(margin, Math.min(vh - ph - margin, top));

  panel.style.left = `${Math.round(left)}px`;
  panel.style.top = `${Math.round(top)}px`;
}

/**
 * Open the shared searchable full Unicode emoji reaction picker.
 * @param {Object} options
 * @param {HTMLElement} [options.anchorEl] - Optional trigger/message element to position near on desktop
 * @param {Function} options.onSelect - Called with selected Unicode emoji string
 * @param {string[]} [options.activeEmojis] - Optional list of emojis already reacted by current user
 * @param {Function} [options.onClose] - Optional close callback
 */
export function openEmojiReactionPicker(options = {}) {
  if (typeof document === 'undefined') return null;
  closeEmojiReactionPicker();

  const onSelect = typeof options.onSelect === 'function' ? options.onSelect : () => {};
  const activeSet = new Set(Array.isArray(options.activeEmojis) ? options.activeEmojis : []);

  const overlay = document.createElement('div');
  overlay.className = 'nex-emoji-picker-overlay open';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'Choose emoji reaction');
  overlay.removeAttribute('inert');
  overlay.removeAttribute('hidden');
  overlay.removeAttribute('aria-hidden');
  // Apply visible flex styling + .open synchronously so mobile-ux-audit-fixes.css
  // and nex-mobile-audit-runtime.js do not mark [role="dialog"]:not(.open) hidden/inert.
  overlay.style.display = 'flex';
  overlay.style.visibility = 'visible';
  overlay.style.pointerEvents = 'auto';

  const panel = document.createElement('div');
  panel.className = 'nex-emoji-picker-panel';

  const dragHandle = document.createElement('div');
  dragHandle.className = 'nex-emoji-picker-handle';
  panel.appendChild(dragHandle);

  const header = document.createElement('div');
  header.className = 'nex-emoji-picker-header';

  const searchWrap = document.createElement('div');
  searchWrap.className = 'nex-emoji-picker-search-wrap';

  const searchIcon = document.createElement('i');
  searchIcon.className = 'fa-solid fa-magnifying-glass nex-emoji-picker-search-icon';
  searchIcon.setAttribute('aria-hidden', 'true');

  const searchInput = document.createElement('input');
  searchInput.type = 'search';
  searchInput.className = 'nex-emoji-picker-search';
  searchInput.placeholder = 'Search reactions...';
  searchInput.autocomplete = 'off';
  searchInput.setAttribute('aria-label', 'Search emoji reactions');

  const clearBtn = document.createElement('button');
  clearBtn.type = 'button';
  clearBtn.className = 'nex-emoji-picker-clear';
  clearBtn.title = 'Clear search';
  clearBtn.setAttribute('aria-label', 'Clear search');
  clearBtn.style.display = 'none';
  clearBtn.innerHTML = '<i class="fa-solid fa-xmark"></i>';

  searchWrap.appendChild(searchIcon);
  searchWrap.appendChild(searchInput);
  searchWrap.appendChild(clearBtn);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'nex-emoji-picker-close';
  closeBtn.title = 'Close reaction picker';
  closeBtn.setAttribute('aria-label', 'Close reaction picker');
  closeBtn.innerHTML = '<i class="fa-solid fa-xmark"></i>';

  header.appendChild(searchWrap);
  header.appendChild(closeBtn);
  panel.appendChild(header);

  const tabsBar = document.createElement('div');
  tabsBar.className = 'nex-emoji-picker-tabs';
  tabsBar.setAttribute('role', 'tablist');
  panel.appendChild(tabsBar);

  const body = document.createElement('div');
  body.className = 'nex-emoji-picker-body';
  panel.appendChild(body);

  overlay.appendChild(panel);
  document.body.appendChild(overlay);
  _activeOverlay = overlay;

  const recentEmojis = getRecentReactionEmojis();
  const categories = EMOJI_REACTION_CATEGORIES.map((cat) => {
    if (cat.id === 'recent') {
      return {
        ...cat,
        items: recentEmojis.map((em) => [em, 'recent'])
      };
    }
    return cat;
  }).filter((cat) => cat.id !== 'recent' || cat.items.length > 0);

  let activeCatId = categories[0]?.id || 'smileys';
  const sectionRefs = new Map();
  const tabRefs = new Map();

  const handlePick = (emoji) => {
    recordRecentReactionEmoji(emoji);
    closeEmojiReactionPicker();
    onSelect(emoji);
  };

  const renderTabs = () => {
    tabsBar.innerHTML = '';
    tabRefs.clear();
    categories.forEach((cat) => {
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.className = 'nex-emoji-picker-tab' + (cat.id === activeCatId ? ' active' : '');
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', cat.id === activeCatId ? 'true' : 'false');
      tab.title = cat.label;
      tab.setAttribute('aria-label', cat.label);
      const ic = document.createElement('i');
      ic.className = cat.icon;
      tab.appendChild(ic);
      tab.addEventListener('click', (e) => {
        e.stopPropagation();
        activeCatId = cat.id;
        tabRefs.forEach((el, id) => {
          const sel = id === activeCatId;
          el.classList.toggle('active', sel);
          el.setAttribute('aria-selected', sel ? 'true' : 'false');
        });
        if (searchInput.value.trim()) {
          searchInput.value = '';
          clearBtn.style.display = 'none';
          renderCategories('');
        }
        const sec = sectionRefs.get(cat.id);
        if (sec) {
          sec.scrollIntoView({ block: 'start', behavior: 'smooth' });
        }
      });
      tabsBar.appendChild(tab);
      tabRefs.set(cat.id, tab);
    });
  };

  const createEmojiButton = (emoji, keywords = '') => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'nex-emoji-picker-item' + (activeSet.has(emoji) ? ' is-reacted' : '');
    btn.textContent = emoji;
    btn.setAttribute('aria-label', keywords ? `React with ${emoji} (${keywords.split(' ')[0]})` : `React with ${emoji}`);
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      handlePick(emoji);
    });
    return btn;
  };

  const renderCategories = (queryRaw = '') => {
    body.innerHTML = '';
    sectionRefs.clear();
    const q = String(queryRaw || '').trim().toLowerCase();

    if (q) {
      tabsBar.style.display = 'none';
      const seen = new Set();
      const matches = [];
      categories.forEach((cat) => {
        if (cat.id === 'recent') return;
        cat.items.forEach(([em, kw]) => {
          if (seen.has(em)) return;
          if (em.includes(q) || String(kw || '').toLowerCase().includes(q)) {
            seen.add(em);
            matches.push([em, kw]);
          }
        });
      });

      if (matches.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'nex-emoji-picker-empty';
        empty.textContent = `No emojis match "${queryRaw.trim()}"`;
        body.appendChild(empty);
        return;
      }

      const section = document.createElement('div');
      section.className = 'nex-emoji-picker-section';
      const title = document.createElement('div');
      title.className = 'nex-emoji-picker-section-title';
      title.textContent = `Search Results (${matches.length})`;
      section.appendChild(title);

      const grid = document.createElement('div');
      grid.className = 'nex-emoji-picker-grid';
      matches.forEach(([em, kw]) => grid.appendChild(createEmojiButton(em, kw)));
      section.appendChild(grid);
      body.appendChild(section);
      return;
    }

    tabsBar.style.display = 'flex';
    categories.forEach((cat) => {
      const section = document.createElement('div');
      section.className = 'nex-emoji-picker-section';
      section.dataset.catId = cat.id;

      const title = document.createElement('div');
      title.className = 'nex-emoji-picker-section-title';
      title.textContent = cat.label;
      section.appendChild(title);

      const grid = document.createElement('div');
      grid.className = 'nex-emoji-picker-grid';
      cat.items.forEach(([em, kw]) => grid.appendChild(createEmojiButton(em, kw)));
      section.appendChild(grid);

      body.appendChild(section);
      sectionRefs.set(cat.id, section);
    });
  };

  renderTabs();
  renderCategories('');

  searchInput.addEventListener('input', () => {
    const val = searchInput.value;
    clearBtn.style.display = val ? 'inline-flex' : 'none';
    renderCategories(val);
  });

  clearBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    searchInput.value = '';
    clearBtn.style.display = 'none';
    renderCategories('');
    searchInput.focus();
  });

  const dismiss = () => {
    closeEmojiReactionPicker();
    if (typeof options.onClose === 'function') {
      try { options.onClose(); } catch (_) {}
    }
  };

  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    dismiss();
  });

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) {
      dismiss();
    }
  });

  panel.addEventListener('click', (e) => {
    e.stopPropagation();
  });

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      dismiss();
    }
  };

  const onResize = () => {
    _positionDesktopPanel(panel, options.anchorEl);
  };

  document.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('resize', onResize, { passive: true });
  _activeCleanup = () => {
    document.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('resize', onResize);
  };

  _positionDesktopPanel(panel, options.anchorEl);
  if ((window.innerWidth || 0) >= 640) {
    try { searchInput.focus({ preventScroll: true }); } catch (_) {}
  }
  requestAnimationFrame(() => {
    if (_activeOverlay === overlay) {
      _positionDesktopPanel(panel, options.anchorEl);
      if ((window.innerWidth || 0) >= 640 && document.activeElement !== searchInput) {
        try { searchInput.focus({ preventScroll: true }); } catch (_) {}
      }
    }
  });

  return overlay;
}

if (typeof window !== 'undefined') {
  window.openEmojiReactionPicker = openEmojiReactionPicker;
  window.NexEmojiReactionPicker = {
    open: openEmojiReactionPicker,
    close: closeEmojiReactionPicker,
    categories: EMOJI_REACTION_CATEGORIES,
    getRecent: getRecentReactionEmojis,
    recordRecent: recordRecentReactionEmoji
  };
}

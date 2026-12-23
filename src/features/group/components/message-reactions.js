/**
 * MessageReactions - Shared WhatsApp-Style Multi-Emoji Reaction Engine
 * Normalizes legacy icon keys & Unicode emojis, supports independent (emoji, uid)
 * multi-emoji toggling, XSS-safe DOM rendering (textContent), and "+" full picker.
 */

import { openEmojiReactionPicker, closeEmojiReactionPicker, recordRecentReactionEmoji } from './emoji-reaction-picker.js';

const MAX_REACTIONS_PERSISTED = 100;

const LEGACY_REACTION_MAP = Object.freeze({
  heart: '❤️',
  like: '👍',
  thumbs_up: '👍',
  thumbsup: '👍',
  fire: '🔥',
  star: '⭐',
  check: '✅',
  bolt: '⚡'
});

export const QUICK_REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

export const QUICK_REACTION_ITEMS = [
  { key: '👍', emoji: '👍', label: 'Thumbs up' },
  { key: '❤️', emoji: '❤️', label: 'Red heart' },
  { key: '😂', emoji: '😂', label: 'Laughing' },
  { key: '😮', emoji: '😮', label: 'Surprised' },
  { key: '😢', emoji: '😢', label: 'Sad' },
  { key: '🙏', emoji: '🙏', label: 'Thank you' }
];
export const QUICK_REACTIONS = QUICK_REACTION_EMOJIS;

/**
 * Normalize legacy reaction keys ('heart', 'like', 'thumbs_up', 'fire', 'star', 'check', 'bolt')
 * to canonical Unicode emoji glyphs while preserving any valid Unicode emoji unchanged.
 * @param {*} raw
 * @returns {string}
 */
export function normalizeReactionEmoji(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  if (Object.prototype.hasOwnProperty.call(LEGACY_REACTION_MAP, lower)) {
    return LEGACY_REACTION_MAP[lower];
  }
  // Reject obvious markup/control characters defensively while preserving ZWJ/VS16 emoji sequences
  if (/[<>]/.test(trimmed) || trimmed.length > 32) {
    return '';
  }
  return trimmed;
}

function _comparePair(a, b) {
  if (a.emoji < b.emoji) return -1;
  if (a.emoji > b.emoji) return 1;
  if (a.uid < b.uid) return -1;
  if (a.uid > b.uid) return 1;
  return 0;
}

/**
 * Defensively parse canonical Array<{ emoji, uid }> or legacy { [emoji]: string[] } map
 * into a deduplicated, deterministically sorted Array<{ emoji: string, uid: string }>.
 * @param {Array|Object|null|undefined} reactions
 * @returns {Array<{ emoji: string, uid: string }>}
 */
export function normalizeReactionEntries(reactions) {
  if (!reactions) return [];

  const dedupe = new Map();
  const addEntry = (rawEmoji, rawUid) => {
    const emoji = normalizeReactionEmoji(rawEmoji);
    const uid = typeof rawUid === 'string' ? rawUid.trim() : String(rawUid || '').trim();
    if (!emoji || !uid) return;
    const compositeKey = `${emoji}\u0000${uid}`;
    if (!dedupe.has(compositeKey)) {
      dedupe.set(compositeKey, { emoji, uid });
    }
  };

  if (Array.isArray(reactions)) {
    for (let i = 0; i < reactions.length; i++) {
      const r = reactions[i];
      if (!r) continue;
      if (typeof r === 'string') continue;
      const rawEm = r.emoji || r.key || r.reaction;
      if (Array.isArray(r.uids)) {
        for (let j = 0; j < r.uids.length; j++) {
          addEntry(rawEm, r.uids[j]);
        }
      } else if (r.uid) {
        addEntry(rawEm, r.uid);
      }
    }
  } else if (typeof reactions === 'object') {
    Object.entries(reactions).forEach(([k, val]) => {
      if (Array.isArray(val)) {
        val.forEach((u) => addEntry(k, u));
      } else if (typeof val === 'string') {
        addEntry(val, k);
      }
    });
  }

  return Array.from(dedupe.values())
    .sort(_comparePair)
    .slice(0, MAX_REACTIONS_PERSISTED);
}

let currentPicker = null;
let currentOutsideHandler = null;
let currentKeydownHandler = null;

/**
 * Creates a floating WhatsApp-style quick reaction picker bar with '+' full picker trigger.
 * @param {Function} onSelect Callback when an emoji is selected
 * @param {Object} [options]
 * @param {HTMLElement} [options.anchorEl]
 * @param {Array|Object} [options.currentReactions]
 * @param {string} [options.currentUid]
 * @returns {HTMLElement}
 */
export function createReactionPicker(onSelect, options = {}) {
  const picker = document.createElement('div');
  picker.className = 'nex-reaction-picker visible';
  picker.setAttribute('role', 'toolbar');
  picker.setAttribute('aria-label', 'Quick reactions');

  const currentUid = options.currentUid || '';
  const activeEmojis = new Set();
  if (currentUid && options.currentReactions) {
    normalizeReactionEntries(options.currentReactions).forEach((entry) => {
      if (entry.uid === currentUid) activeEmojis.add(entry.emoji);
    });
  }

  QUICK_REACTION_ITEMS.forEach(({ emoji, label }) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'nex-reaction-btn' + (activeEmojis.has(emoji) ? ' is-reacted' : '');
    btn.title = label;
    btn.setAttribute('aria-label', label);
    btn.setAttribute('aria-pressed', activeEmojis.has(emoji) ? 'true' : 'false');
    btn.textContent = emoji;

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      recordRecentReactionEmoji(emoji);
      hideReactionPicker();
      if (typeof onSelect === 'function') onSelect(emoji);
    });
    picker.appendChild(btn);
  });

  const moreBtn = document.createElement('button');
  moreBtn.type = 'button';
  moreBtn.className = 'nex-reaction-btn nex-reaction-more-btn';
  moreBtn.title = 'More reactions';
  moreBtn.setAttribute('aria-label', 'More reactions');
  moreBtn.textContent = '+';

  moreBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const anchorEl = options.anchorEl || picker;
    hideReactionPicker();
    openEmojiReactionPicker({
      anchorEl,
      activeEmojis: Array.from(activeEmojis),
      onSelect: (selectedEmoji) => {
        const normalized = normalizeReactionEmoji(selectedEmoji);
        if (normalized && typeof onSelect === 'function') {
          onSelect(normalized);
        }
      }
    });
  });

  picker.appendChild(moreBtn);
  return picker;
}

/**
 * Renders the reactions row below a message using XSS-safe textContent.
 * @param {Array|Object} reactions Canonical Array<{ emoji, uid }> or legacy map
 * @param {string} currentUid Current user's UID
 * @param {Function} onReactionClick Callback when a pill is clicked -> (emoji)
 * @returns {HTMLElement}
 */
export function renderReactionsRow(reactions, currentUid, onReactionClick) {
  const row = document.createElement('div');
  row.className = 'nex-reactions-row';

  if (!reactions) return row;

  const summary = getReactionSummary(reactions);
  summary.forEach(({ emoji, count, uids }) => {
    if (count <= 0) return;

    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = 'nex-reaction-pill';

    const reactedByMe = Boolean(currentUid && Array.isArray(uids) && uids.includes(currentUid));
    if (reactedByMe) {
      pill.classList.add('user-reacted', 'mine', 'active');
    }
    pill.setAttribute('aria-pressed', reactedByMe ? 'true' : 'false');
    pill.setAttribute('aria-label', `${emoji} ${count} ${count === 1 ? 'reaction' : 'reactions'}`);

    const glyphSpan = document.createElement('span');
    glyphSpan.className = 'nex-reaction-emoji';
    glyphSpan.textContent = emoji;

    const countSpan = document.createElement('span');
    countSpan.className = 'reaction-count';
    countSpan.textContent = String(count);

    pill.appendChild(glyphSpan);
    pill.appendChild(countSpan);

    pill.addEventListener('click', (e) => {
      e.stopPropagation();
      if (typeof onReactionClick === 'function') {
        onReactionClick(emoji);
      }
    });

    row.appendChild(pill);
  });

  return row;
}

/**
 * Shows the quick reaction picker anchored cleanly relative to an element.
 * @param {HTMLElement} anchorElement
 * @param {Function} onSelect
 * @param {Object} [options]
 */
export function showReactionPicker(anchorElement, onSelect, options = {}) {
  hideReactionPicker();
  closeEmojiReactionPicker();
  if (!anchorElement || typeof document === 'undefined') return;

  currentPicker = createReactionPicker(onSelect, { ...options, anchorEl: anchorElement });
  document.body.appendChild(currentPicker);

  const margin = 8;
  const vw = window.innerWidth || document.documentElement?.clientWidth || 360;
  const vh = window.innerHeight || document.documentElement?.clientHeight || 640;
  const rect = anchorElement.getBoundingClientRect();
  const pickerRect = currentPicker.getBoundingClientRect();
  const pickerWidth = pickerRect.width || 276;
  const pickerHeight = pickerRect.height || 46;

  const centeredLeft = rect.left + (rect.width - pickerWidth) / 2;
  const left = Math.max(margin, Math.min(vw - pickerWidth - margin, centeredLeft));
  const top = rect.top > pickerHeight + 16
    ? rect.top - pickerHeight - 8
    : Math.min(vh - pickerHeight - margin, rect.bottom + 8);

  currentPicker.style.top = `${Math.round(top)}px`;
  currentPicker.style.left = `${Math.round(left)}px`;

  requestAnimationFrame(() => {
    if (currentPicker) currentPicker.style.transform = 'scale(1)';
  });

  currentOutsideHandler = (e) => {
    if (currentPicker && !currentPicker.contains(e.target)) {
      hideReactionPicker();
    }
  };
  currentKeydownHandler = (e) => {
    if (e.key === 'Escape') {
      hideReactionPicker();
    }
  };

  setTimeout(() => {
    if (currentOutsideHandler) {
      document.addEventListener('click', currentOutsideHandler, true);
    }
    if (currentKeydownHandler) {
      document.addEventListener('keydown', currentKeydownHandler, true);
    }
  }, 0);
}

/**
 * Hides the current quick reaction picker.
 */
export function hideReactionPicker() {
  if (currentOutsideHandler) {
    document.removeEventListener('click', currentOutsideHandler, true);
    currentOutsideHandler = null;
  }
  if (currentKeydownHandler) {
    document.removeEventListener('keydown', currentKeydownHandler, true);
    currentKeydownHandler = null;
  }
  if (currentPicker) {
    const picker = currentPicker;
    currentPicker = null;
    picker.style.opacity = '0';
    picker.style.transform = 'scale(0.85)';
    setTimeout(() => {
      if (picker.parentNode) {
        picker.parentNode.removeChild(picker);
      }
    }, 150);
  }
}

/**
 * Independently toggles a single (normalizedEmoji, uid) pair on a reactions collection.
 * Preserves all other distinct emojis (even from the same user), deduplicates,
 * caps at 100 entries (firestore.rules limit), and sorts deterministically by emoji then uid.
 *
 * @param {Array|Object|null|undefined} reactions
 * @param {string} rawEmoji
 * @param {string} uid
 * @returns {Array<{ emoji: string, uid: string }>}
 */
export function toggleReaction(reactions, rawEmoji, uid) {
  const normalizedEmoji = normalizeReactionEmoji(rawEmoji);
  const cleanUid = typeof uid === 'string' ? uid.trim() : String(uid || '').trim();
  const entries = normalizeReactionEntries(reactions);
  if (!normalizedEmoji || !cleanUid) return entries;

  const existingIdx = entries.findIndex(
    (entry) => entry.emoji === normalizedEmoji && entry.uid === cleanUid
  );

  let next;
  if (existingIdx >= 0) {
    next = entries.filter((_, idx) => idx !== existingIdx);
  } else {
    if (entries.length >= MAX_REACTIONS_PERSISTED) {
      // Respect firestore.rules max 100 reactions cap cleanly
      return entries;
    }
    next = [...entries, { emoji: normalizedEmoji, uid: cleanUid }];
  }

  return next.sort(_comparePair).slice(0, MAX_REACTIONS_PERSISTED);
}

/**
 * Gets a deterministic summary of reactions grouped by normalized Unicode emoji.
 * @param {Array|Object|null|undefined} reactions
 * @returns {Array<{ emoji: string, count: number, uids: string[] }>}
 */
export function getReactionSummary(reactions) {
  const entries = normalizeReactionEntries(reactions);
  if (entries.length === 0) return [];

  const groups = new Map();
  for (let i = 0; i < entries.length; i++) {
    const { emoji, uid } = entries[i];
    let uidList = groups.get(emoji);
    if (!uidList) {
      uidList = [];
      groups.set(emoji, uidList);
    }
    uidList.push(uid);
  }

  return Array.from(groups.entries())
    .map(([emoji, uids]) => ({
      emoji,
      count: uids.length,
      uids
    }))
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.emoji < b.emoji ? -1 : (a.emoji > b.emoji ? 1 : 0);
    });
}

if (typeof window !== 'undefined') {
  window.NexReactionUtils = {
    normalizeReactionEmoji,
    normalizeReactionEntries,
    toggleReaction,
    getReactionSummary,
    QUICK_REACTION_EMOJIS,
    QUICK_REACTIONS,
    createReactionPicker,
    renderReactionsRow,
    showReactionPicker,
    hideReactionPicker
  };
}

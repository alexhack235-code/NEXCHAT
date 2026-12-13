/**
 * MessageReactions - Emoji reaction picker and display
 * Double-tap for quick , long-press for picker tray.
 * Stacked pills below message showing emoji + count.
 */

export const QUICK_REACTION_ITEMS = [
  { key: 'heart', iconClass: 'fa-solid fa-heart', color: '#ef4444', label: 'Heart' },
  { key: 'thumbs_up', iconClass: 'fa-solid fa-thumbs-up', color: '#3b82f6', label: 'Like' },
  { key: 'fire', iconClass: 'fa-solid fa-fire', color: '#f97316', label: 'Fire' },
  { key: 'star', iconClass: 'fa-solid fa-star', color: '#eab308', label: 'Star' },
  { key: 'check', iconClass: 'fa-solid fa-circle-check', color: '#22c55e', label: 'Check' },
  { key: 'bolt', iconClass: 'fa-solid fa-bolt', color: '#a855f7', label: 'Bolt' }
];
export const QUICK_REACTIONS = QUICK_REACTION_ITEMS.map(item => item.key);

let currentPicker = null;
let currentOutsideHandler = null;

/**
 * Creates a floating picker tray DOM element.
 * @param {Function} onSelect Callback when a reaction key is selected
 * @returns {HTMLElement} The picker element
 */
export function createReactionPicker(onSelect) {
  const picker = document.createElement('div');
  picker.className = 'nex-reaction-picker visible';
  picker.style.position = 'fixed';
  picker.style.zIndex = '10080';
  picker.style.display = 'flex';
  picker.style.alignItems = 'center';
  picker.style.gap = '6px';
  picker.style.padding = '6px 10px';
  picker.style.background = '#111b21';
  picker.style.border = '1px solid rgba(0, 255, 102, 0.28)';
  picker.style.borderRadius = '999px';
  picker.style.boxShadow = '0 8px 24px rgba(0,0,0,0.55)';
  picker.style.opacity = '1';
  picker.style.pointerEvents = 'auto';
  picker.style.transform = 'scale(0.85)';
  picker.style.transition = 'transform 160ms cubic-bezier(0.22, 1.25, 0.36, 1), opacity 140ms ease';

  QUICK_REACTION_ITEMS.forEach(({ key, iconClass, color, label }) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'nex-reaction-btn';
    btn.title = label;
    btn.setAttribute('aria-label', label);
    btn.innerHTML = `<i class="${iconClass}" style="color:${color};"></i>`;
    btn.style.background = 'rgba(255,255,255,0.04)';
    btn.style.border = 'none';
    btn.style.borderRadius = '50%';
    btn.style.width = '32px';
    btn.style.height = '32px';
    btn.style.fontSize = '15px';
    btn.style.cursor = 'pointer';
    btn.style.display = 'flex';
    btn.style.alignItems = 'center';
    btn.style.justifyContent = 'center';
    btn.style.transition = 'transform 0.12s ease, background-color 0.12s ease';

    btn.onmouseover = () => { btn.style.transform = 'scale(1.18)'; btn.style.background = 'rgba(255,255,255,0.12)'; };
    btn.onmouseout = () => { btn.style.transform = 'scale(1)'; btn.style.background = 'rgba(255,255,255,0.04)'; };

    btn.onclick = (e) => {
      e.stopPropagation();
      onSelect(key);
      hideReactionPicker();
    };
    picker.appendChild(btn);
  });

  return picker;
}

/**
 * Renders the reactions row below a message.
 * @param {Object} reactions Map of emoji to array of UIDs
 * @param {string} currentUid Current user's UID
 * @param {Function} onReactionClick Callback when a pill is clicked
 * @returns {HTMLElement} The reactions row element
 */
export function renderReactionsRow(reactions, currentUid, onReactionClick) {
  const row = document.createElement('div');
  row.className = 'nex-reactions-row';
  row.style.display = 'flex';
  row.style.flexWrap = 'wrap';
  row.style.gap = '4px';
  row.style.marginTop = '4px';

  if (!reactions) return row;

  const summary = getReactionSummary(reactions);

  summary.forEach(({ emoji, count, uids }) => {
    if (count === 0) return;

    const pill = document.createElement('button');
    pill.className = 'nex-reaction-pill';
    pill.style.display = 'flex';
    pill.style.alignItems = 'center';
    pill.style.gap = '4px';
    pill.style.padding = '2px 8px';
    pill.style.borderRadius = '12px';
    pill.style.border = '1px solid rgba(255,255,255,0.1)';
    pill.style.background = 'rgba(255,255,255,0.05)';
    pill.style.color = '#fff';
    pill.style.fontSize = '12px';
    pill.style.cursor = 'pointer';

    if (uids.includes(currentUid)) {
      pill.classList.add('mine');
      pill.style.background = 'rgba(0, 255, 102, 0.1)';
      pill.style.border = '1px solid #00ff66';
    }

    pill.innerHTML = `<span>${emoji}</span><span>${count}</span>`;
    
    pill.onclick = (e) => {
      e.stopPropagation();
      onReactionClick(emoji);
    };

    row.appendChild(pill);
  });

  return row;
}

/**
 * Shows the reaction picker relative to an anchor element.
 * @param {HTMLElement} anchorElement The message element
 * @param {Function} onSelect Callback when selected
 */
export function showReactionPicker(anchorElement, onSelect) {
  hideReactionPicker();
  if (!anchorElement) return;

  currentPicker = createReactionPicker(onSelect);
  document.body.appendChild(currentPicker);

  const rect = anchorElement.getBoundingClientRect();
  const pickerWidth = 248;
  const left = Math.max(12, Math.min(window.innerWidth - pickerWidth - 12, rect.left));
  const top = rect.top > 64 ? rect.top - 52 : Math.min(window.innerHeight - 56, rect.bottom + 8);
  currentPicker.style.top = `${top}px`;
  currentPicker.style.left = `${left}px`;

  requestAnimationFrame(() => {
    if (currentPicker) currentPicker.style.transform = 'scale(1)';
  });

  currentOutsideHandler = (e) => {
    if (currentPicker && !currentPicker.contains(e.target)) {
      hideReactionPicker();
    }
  };

  setTimeout(() => {
    if (currentOutsideHandler) {
      document.addEventListener('click', currentOutsideHandler);
    }
  }, 0);
}

/**
 * Hides the current reaction picker.
 */
export function hideReactionPicker() {
  if (currentOutsideHandler) {
    document.removeEventListener('click', currentOutsideHandler);
    currentOutsideHandler = null;
  }
  if (currentPicker) {
    const picker = currentPicker;
    picker.style.opacity = '0';
    picker.style.transform = 'scale(0.85)';
    setTimeout(() => {
      if (picker.parentNode) {
        picker.parentNode.removeChild(picker);
      }
    }, 150);
    currentPicker = null;
  }
}

/**
 * Toggles a reaction for a user.
 * @param {Object} reactions Current reactions object
 * @param {string} emoji The emoji
 * @param {string} uid User ID
 * @returns {Object} New reactions object
 */
export function toggleReaction(reactions, emoji, uid) {
  // Strictly enforce 1 reaction per user
  const userMap = new Map();
  if (Array.isArray(reactions)) {
    reactions.forEach(r => {
      if (r && r.uid && (r.emoji || r.key)) userMap.set(r.uid, r.emoji || r.key);
    });
  } else if (reactions && typeof reactions === 'object') {
    Object.entries(reactions).forEach(([em, uids]) => {
      if (Array.isArray(uids)) {
        uids.forEach(u => { if (u) userMap.set(u, em); });
      }
    });
  }

  if (userMap.get(uid) === emoji) {
    userMap.delete(uid);
  } else {
    userMap.set(uid, emoji);
  }

  return Array.from(userMap.entries()).map(([u, em]) => ({ emoji: em, uid: u }));
}

/**
 * Gets a sorted summary of reactions (strictly deduplicated: 1 vote per UID).
 * @param {Array|Object} reactions Current reactions object or list
 * @returns {Array} Sorted array of reaction objects
 */
export function getReactionSummary(reactions) {
  if (!reactions) return [];

  const userMap = new Map();
  if (Array.isArray(reactions)) {
    reactions.forEach(r => {
      if (r && r.uid && (r.emoji || r.key)) userMap.set(r.uid, r.emoji || r.key);
    });
  } else if (typeof reactions === 'object') {
    Object.entries(reactions).forEach(([em, uids]) => {
      if (Array.isArray(uids)) {
        uids.forEach(u => { if (u) userMap.set(u, em); });
      }
    });
  }

  const counts = {};
  const uidsMap = {};
  userMap.forEach((em, u) => {
    counts[em] = (counts[em] || 0) + 1;
    if (!uidsMap[em]) uidsMap[em] = [];
    uidsMap[em].push(u);
  });

  return Object.keys(counts)
    .map(emoji => ({
      emoji,
      count: counts[emoji],
      uids: uidsMap[emoji] || []
    }))
    .sort((a, b) => b.count - a.count);
}

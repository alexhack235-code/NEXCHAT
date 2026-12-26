
import { doc, onSnapshot } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-firestore.js';
import { db, auth } from '../../../../firebase-config.js';
import { getReactionSummary, normalizeReactionEmoji } from './message-reactions.js';
import { renderPoll } from './poll-component.js';

const _activePollSubscriptions = new Set();
const _expiringCountdownEntries = new Set();
let _expiringSweeperId = null;

function _toDate(val) {
  if (!val) return null;
  if (val instanceof Date) return isNaN(val.getTime()) ? null : val;
  if (typeof val.toDate === 'function') {
    const d = val.toDate();
    return d instanceof Date && !isNaN(d.getTime()) ? d : null;
  }
  if (typeof val.toMillis === 'function') {
    const ms = val.toMillis();
    return Number.isFinite(ms) ? new Date(ms) : null;
  }
  if (typeof val === 'number' && Number.isFinite(val)) return new Date(val);
  if (typeof val === 'object') {
    const sec = typeof val.seconds === 'number' ? val.seconds : val._seconds;
    if (typeof sec === 'number' && Number.isFinite(sec)) {
      return new Date(sec * 1000);
    }
  }
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isFinite(parsed) ? new Date(parsed) : null;
  }
  return null;
}

function _formatCountdownRemaining(remainingMs) {
  const remSec = Math.floor(remainingMs / 1000);
  const remMin = Math.floor(remSec / 60);
  const remHours = Math.floor(remMin / 60);
  const remDays = Math.floor(remHours / 24);
  if (remDays > 0) return remDays + 'd ' + (remHours % 24) + 'h';
  if (remHours > 0) return remHours + 'h ' + (remMin % 60) + 'm';
  if (remMin > 0) {
    const s = remSec % 60;
    return remMin + 'm ' + (s < 10 ? '0' : '') + s + 's';
  }
  return remSec + 's';
}

function _tickExpiringCountdownEntry(entry, nowMs) {
  if (!entry || !entry.expireDiv) return false;
  if (entry.expireDiv.isConnected) {
    entry.wasConnected = true;
  } else if (entry.wasConnected) {
    return false;
  }

  const remainingMs = entry.expMs - nowMs;
  if (remainingMs <= 0) {
    entry.expireDiv.innerHTML = '<i class="fa-solid fa-fire-burner"></i> <span>Message expired</span>';
    entry.wrapper.classList.add('ephemeral-dissolve');
    setTimeout(() => {
      if (entry.wrapper.parentNode) entry.wrapper.parentNode.removeChild(entry.wrapper);
    }, 600);
    return false;
  }

  if (entry.timerVal) entry.timerVal.textContent = _formatCountdownRemaining(remainingMs);
  if (entry.progressFill) {
    const pct = Math.max(0, Math.min(100, (remainingMs / entry.totalDurationMs) * 100));
    entry.progressFill.style.width = pct + '%';
    if (pct < 20 || remainingMs < 60000) {
      entry.expireDiv.classList.add('critical-urgency');
    }
  }
  return true;
}

function _ensureExpiringSweeper() {
  if (_expiringSweeperId !== null || _expiringCountdownEntries.size === 0) return;
  _expiringSweeperId = setInterval(() => {
    if (_expiringCountdownEntries.size === 0) {
      clearInterval(_expiringSweeperId);
      _expiringSweeperId = null;
      return;
    }
    const nowMs = Date.now();
    for (const entry of Array.from(_expiringCountdownEntries)) {
      const keep = _tickExpiringCountdownEntry(entry, nowMs);
      if (!keep) _expiringCountdownEntries.delete(entry);
    }
    if (_expiringCountdownEntries.size === 0) {
      clearInterval(_expiringSweeperId);
      _expiringSweeperId = null;
    }
  }, 1000);
}

/**
 * Release expiring countdown timers nested inside rootEl.
 * @param {HTMLElement} rootEl
 */
export function cleanupExpiredMessageTimersInElement(rootEl) {
  if (!rootEl) return;
  for (const entry of Array.from(_expiringCountdownEntries)) {
    if (entry.wrapper === rootEl || entry.expireDiv === rootEl || rootEl.contains(entry.expireDiv)) {
      _expiringCountdownEntries.delete(entry);
    }
  }
  if (_expiringCountdownEntries.size === 0 && _expiringSweeperId !== null) {
    clearInterval(_expiringSweeperId);
    _expiringSweeperId = null;
  }
}

/**
 * Stop all active expiring countdown timers and clear the shared sweeper.
 */
export function cleanupAllExpiredMessageTimers() {
  _expiringCountdownEntries.clear();
  if (_expiringSweeperId !== null) {
    clearInterval(_expiringSweeperId);
    _expiringSweeperId = null;
  }
}

/**
 * Clear pending bubble interaction timers (such as long-press touchTimer) inside rootEl.
 * @param {HTMLElement} rootEl
 */
export function cleanupBubbleTimersInElement(rootEl) {
  if (!rootEl) return;
  if (typeof rootEl._nexClearTouchTimer === 'function') {
    rootEl._nexClearTouchTimer();
  }
  rootEl.querySelectorAll?.('.nex-msg-wrapper').forEach((wrapper) => {
    if (typeof wrapper._nexClearTouchTimer === 'function') {
      wrapper._nexClearTouchTimer();
    }
  });
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function isPollFallbackText(text) {
  if (!text) return true;
  return /^(?:\?\?\s*)?Poll\s*:/i.test(String(text).trim());
}

function normalizePollData(pollData, message = {}) {
  const data = pollData && typeof pollData === 'object' ? pollData : {};
  const rawOptions = Array.isArray(data.options) ? data.options : [];
  const options = rawOptions.map((opt) => {
    const voters = Array.isArray(opt?.voters) ? opt.voters : [];
    const votes = typeof opt?.votes === 'number' ? opt.votes : voters.length;
    return {
      text: opt?.text || '',
      voters,
      votes
    };
  });
  const computedTotal = options.reduce((sum, opt) => sum + opt.votes, 0);
  const fallbackQuestion = String(message.text || '').replace(/^(?:\?\?\s*)?Poll\s*:\s*/i, '').trim();
  return {
    ...data,
    question: data.question || fallbackQuestion || 'Poll',
    options,
    totalVotes: typeof data.totalVotes === 'number' ? data.totalVotes : computedTotal,
    creatorId: data.creatorId || data.createdBy || message.from || message.senderId || '',
    closed: !!data.closed
  };
}

/**
 * Unsubscribe and release any live poll listeners nested inside rootEl.
 * @param {HTMLElement} rootEl
 */
export function cleanupPollListenersInElement(rootEl) {
  if (!rootEl) return;
  for (const entry of Array.from(_activePollSubscriptions)) {
    if (entry.host === rootEl || rootEl.contains(entry.host)) {
      try { entry.unsub(); } catch (_) {}
      _activePollSubscriptions.delete(entry);
    }
  }
}

/**
 * Unsubscribe poll listeners whose host elements have detached from the DOM.
 */
export function cleanupDisconnectedPollListeners() {
  for (const entry of Array.from(_activePollSubscriptions)) {
    if (entry.host.isConnected) {
      entry.wasConnected = true;
    } else if (entry.wasConnected) {
      try { entry.unsub(); } catch (_) {}
      _activePollSubscriptions.delete(entry);
    }
  }
}

/**
 * Unsubscribe all active live poll listeners.
 */
export function cleanupAllPollListeners() {
  for (const entry of Array.from(_activePollSubscriptions)) {
    try { entry.unsub(); } catch (_) {}
    _activePollSubscriptions.delete(entry);
  }
}

/**
 * Mount a live interactive poll widget into host and keep it synced with Firestore groupPolls.
 * @param {HTMLElement} host
 * @param {Object} message
 * @param {string} [currentUid]
 */
export function mountLiveGroupPoll(host, message, currentUid) {
  if (!host || !message) return;
  cleanupPollListenersInElement(host);

  const uid = currentUid || auth?.currentUser?.uid || (typeof window !== 'undefined' ? window.myUID : '') || '';
  const pollId = message.pollId || message.poll?.pollId || message.poll?.id || '';
  const fallbackQuestion = String(message.poll?.question || message.text || '').replace(/^(?:\?\?\s*)?Poll\s*:\s*/i, '').trim();

  if (message.poll && typeof message.poll === 'object') {
    const initialEl = renderPoll(pollId || message.id || 'inline_poll', normalizePollData(message.poll, message), uid, db);
    host.replaceChildren(initialEl);
  } else {
    host.innerHTML = `
      <div class="nex-poll nex-poll-loading">
        <div class="nex-poll-header">
          <i class="fa-solid fa-chart-bar"></i>
          <span class="nex-poll-label">Poll</span>
        </div>
        <div class="nex-poll-question">${escapeHtml(fallbackQuestion || 'Loading poll...')}</div>
      </div>
    `;
  }

  if (!pollId || !db) return;

  const entry = { host, unsub: null, wasConnected: !!host.isConnected };
  let unsub = null;
  unsub = onSnapshot(
    doc(db, 'groupPolls', pollId),
    (snap) => {
      if (host.isConnected) {
        entry.wasConnected = true;
      } else if (entry.wasConnected) {
        try {
          if (typeof unsub === 'function') unsub();
          else if (typeof entry.unsub === 'function') entry.unsub();
        } catch (_) {}
        _activePollSubscriptions.delete(entry);
        return;
      }

      if (snap.exists()) {
        const pollEl = renderPoll(pollId, normalizePollData(snap.data(), message), uid, db);
        host.replaceChildren(pollEl);
      } else if (!message.poll) {
        host.innerHTML = `
          <div class="nex-poll nex-poll-unavailable">
            <div class="nex-poll-header">
              <i class="fa-solid fa-chart-bar"></i>
              <span class="nex-poll-label">Poll</span>
            </div>
            <div class="nex-poll-question">${escapeHtml(fallbackQuestion || 'Poll unavailable')}</div>
          </div>
        `;
      }
    },
    (err) => {
      console.warn('[Poll] Realtime listener warning:', err?.message || err);
    }
  );

  entry.unsub = unsub;
  host._pollUnsub = unsub;
  _activePollSubscriptions.add(entry);
}

/**
 * Upgrade a [POLL_DATA]:{...} text element into an interactive poll card immediately.
 * @param {HTMLElement} wrapper
 * @param {HTMLElement} textEl
 * @param {HTMLElement} bubble
 */
export function upgradePollDataMessage(wrapper, textEl, bubble) {
  if (!wrapper || !textEl || !textEl.textContent || !textEl.textContent.includes('[POLL_DATA]:')) return false;
  if (typeof window !== 'undefined' && window.NexChatProfessionalSuite && typeof window.NexChatProfessionalSuite.attachPollCard === 'function') {
    window.NexChatProfessionalSuite.attachPollCard(wrapper);
    if (wrapper.dataset.pollReady === 'true') return true;
  }

  if (wrapper.dataset.pollReady === 'true') return true;
  const targetBubble = bubble || wrapper.querySelector('.message-bubble, .nex-msg-bubble');
  if (!targetBubble) return false;

  try {
    const markerIdx = textEl.textContent.indexOf('[POLL_DATA]:');
    const rawJson = textEl.textContent.slice(markerIdx + '[POLL_DATA]:'.length).trim();
    const poll = JSON.parse(rawJson);
    if (!poll || !Array.isArray(poll.options)) return false;

    wrapper.dataset.pollReady = 'true';
    textEl.style.display = 'none';

    const pollCard = document.createElement('div');
    pollCard.className = 'nex-chat-poll-card';

    const renderCard = () => {
      const total = poll.options.reduce((sum, o) => sum + (o.votes || 0), 0);
      pollCard.innerHTML = `
        <div class="nex-poll-question">${escapeHtml(poll.question)}</div>
        <div class="nex-poll-meta-badge">${poll.isAnonymous ? 'ANONYMOUS POLL' : 'PUBLIC POLL'} • ${total} VOTE${total === 1 ? '' : 'S'}</div>
        <div style="display: flex; flex-direction: column; gap: 6px;">
          ${poll.options.map(opt => {
            const votes = opt.votes || 0;
            const pct = total === 0 ? 0 : Math.round((votes / total) * 100);
            return `
              <div class="nex-poll-option-row ${opt.userVoted ? 'voted' : ''}" data-opt-id="${escapeHtml(String(opt.id ?? ''))}">
                <div class="nex-poll-bar-fill" style="width: ${pct}%; --poll-fill: ${Math.max(0, Math.min(1, pct / 100))};"></div>
                <span class="nex-poll-option-text">${escapeHtml(opt.text)}</span>
                <span class="nex-poll-option-pct">${pct}%</span>
              </div>
            `;
          }).join('')}
        </div>
        <div class="nex-poll-footer">
          <span><i class="fa-solid fa-lock"></i> Zero-Knowledge Voting</span>
          <span>Tap option to vote</span>
        </div>
      `;

      pollCard.querySelectorAll('.nex-poll-option-row').forEach(row => {
        row.addEventListener('click', (e) => {
          e.stopPropagation();
          const optId = parseInt(row.dataset.optId, 10);
          const targetOpt = poll.options.find(o => o.id === optId);
          if (!targetOpt) return;
          if (!poll.allowMultiple) {
            const wasVoted = !!targetOpt.userVoted;
            poll.options.forEach(o => {
              if (o.userVoted) {
                o.votes = Math.max(0, (o.votes || 0) - 1);
                o.userVoted = false;
              }
            });
            if (!wasVoted) {
              targetOpt.votes = (targetOpt.votes || 0) + 1;
              targetOpt.userVoted = true;
            }
          } else {
            targetOpt.userVoted = !targetOpt.userVoted;
            targetOpt.votes = Math.max(0, (targetOpt.votes || 0) + (targetOpt.userVoted ? 1 : -1));
          }
          renderCard();
        });
      });
    };

    renderCard();
    textEl.insertAdjacentElement('afterend', pollCard);
    return true;
  } catch (_) {
    return false;
  }
}
/**
 * @fileoverview MessageBubble - Renders a single chat message bubble
 * 
 * Supports: text, attachments (image/video/audio/doc), replies (quoted),
 * reactions display, read receipt ticks, sender info with role badges,
 * context menu (long-press/right-click), and swipe-to-reply gesture.
 */

// Distinct vibrant WhatsApp-grade group sender colors
export const SENDER_COLORS = [
  '#00f0ff', // Electric Cyan
  '#ff8a00', // Vibrant Orange
  '#2ecc71', // Bright Lime
  '#c084fc', // Neon Purple
  '#ffd166', // Golden Yellow
  '#f43f5e', // Vibrant Rose
  '#38bdf8', // Sky Blue
  '#a3e635', // Lime Light
  '#fb7185', // Soft Coral
  '#e879f9', // Orchid
  '#34d399', // Emerald
  '#f59e0b'  // Amber
];

/**
 * Deterministically maps a user ID or display name to a vibrant sender color
 * @param {string} idOrName 
 * @returns {string} Hex color string
 */
export function getSenderColor(idOrName) {
  if (!idOrName) return SENDER_COLORS[0];
  let hash = 0;
  const str = String(idOrName);
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash |= 0;
  }
  const index = (Math.abs(hash) >>> 0) % SENDER_COLORS.length;
  return SENDER_COLORS[index];
}

/**
 * Formats a timestamp into a readable string (e.g., '12:34 PM' or 'Yesterday 12:34 PM')
 * @param {Object|Date|number} timestamp 
 * @returns {string}
 */
export function formatTimestamp(timestamp) {
  const date = _toDate(timestamp);
  if (!date) return '';

  const timeOptions = { hour: 'numeric', minute: '2-digit', hour12: true };
  return date.toLocaleTimeString([], timeOptions).toLowerCase();
}

let _activeBubbleContextMenu = null;
let _activeMenuCleanup = null;
let _suppressOutsideClickUntil = 0;

/**
 * Clamps a .nex-reaction-picker element inside viewport horizontal and vertical bounds (>= 8px margin).
 * @param {HTMLElement} pickerEl
 * @param {HTMLElement} [anchorEl]
 */
export function clampReactionPickerToViewport(pickerEl, anchorEl) {
  if (!pickerEl || typeof window === 'undefined') return;
  const margin = 8;
  const vw = window.innerWidth || document.documentElement?.clientWidth || 360;
  const vh = window.innerHeight || document.documentElement?.clientHeight || 640;

  pickerEl.style.maxWidth = `${Math.max(180, vw - margin * 2)}px`;
  pickerEl.style.boxSizing = 'border-box';
  if (pickerEl.style.transform && pickerEl.style.transform.includes('translateX')) {
    pickerEl.style.transform = 'scale(1)';
  }

  const pRect = pickerEl.getBoundingClientRect();
  if (pRect.width <= 0) return;

  let desiredLeft = pRect.left;
  const isFixed = typeof getComputedStyle === 'function' && getComputedStyle(pickerEl).position === 'fixed';
  if (isFixed && anchorEl && typeof anchorEl.getBoundingClientRect === 'function') {
    const aRect = anchorEl.getBoundingClientRect();
    desiredLeft = aRect.left + (aRect.width - pRect.width) / 2;
  }

  const maxLeft = Math.max(margin, vw - pRect.width - margin);
  const clampedLeft = Math.max(margin, Math.min(maxLeft, desiredLeft));
  const deltaX = clampedLeft - pRect.left;
  if (Math.abs(deltaX) > 0.5) {
    const parsedLeft = parseFloat(pickerEl.style.left);
    if (Number.isFinite(parsedLeft)) {
      pickerEl.style.left = `${parsedLeft + deltaX}px`;
    } else if (isFixed) {
      pickerEl.style.left = `${clampedLeft}px`;
    } else {
      const currentShift = parseFloat(pickerEl.dataset.nexShiftX || '0') || 0;
      const nextShift = currentShift + deltaX;
      pickerEl.dataset.nexShiftX = String(nextShift);
      pickerEl.style.marginLeft = `${nextShift}px`;
    }
  }

  const updatedRect = pickerEl.getBoundingClientRect();
  if (updatedRect.top < margin) {
    const curTop = parseFloat(pickerEl.style.top);
    if (Number.isFinite(curTop)) {
      pickerEl.style.top = `${curTop + (margin - updatedRect.top)}px`;
    }
  } else if (updatedRect.bottom > vh - margin) {
    const curTop = parseFloat(pickerEl.style.top);
    if (Number.isFinite(curTop)) {
      pickerEl.style.top = `${Math.max(margin, curTop - (updatedRect.bottom - (vh - margin)))}px`;
    }
  }
}

function _closeBubbleContextMenu() {
  if (_activeMenuCleanup) {
    try { _activeMenuCleanup(); } catch (_) {}
    _activeMenuCleanup = null;
  }
  if (_activeBubbleContextMenu) {
    try { _activeBubbleContextMenu.remove(); } catch (_) {}
    _activeBubbleContextMenu = null;
  }
}

function _openBubbleContextMenu(anchorEventOrEl, wrapper, message, options, openDeleteForThis, triggerMeta = {}) {
  _closeBubbleContextMenu();
  const currentMsg = wrapper._nexCurrentMsg || message;
  const menu = document.createElement('div');
  menu.className = 'nex-context-menu';
  menu.style.zIndex = '10075';

  const items = [];
  if (typeof options.onReact === 'function') {
    items.push({
      icon: 'fa-solid fa-heart',
      label: 'React',
      color: '#f43f5e',
      action: () => {
        options.onReact(currentMsg);
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => {
            const anchorBubble = wrapper.querySelector('.nex-msg-bubble') || wrapper;
            document.querySelectorAll('.nex-reaction-picker').forEach((pickerEl) => {
              clampReactionPickerToViewport(pickerEl, anchorBubble);
            });
          });
        }
      }
    });
  }
  if (typeof options.onReply === 'function') {
    items.push({ icon: 'fa-solid fa-reply', label: 'Reply', color: '#00ff66', action: () => options.onReply(currentMsg) });
  }
  if (currentMsg.text && typeof options.onCopy === 'function') {
    items.push({ icon: 'fa-regular fa-copy', label: 'Copy Text', color: '#cbd5e1', action: () => options.onCopy(currentMsg) });
  }
  if (options.canPin && typeof options.onPin === 'function') {
    items.push({
      icon: 'fa-solid fa-thumbtack',
      label: options.isPinned ? 'Unpin Message' : 'Pin Message',
      color: '#fbbf24',
      action: () => options.onPin(currentMsg)
    });
  }
  const readCount = Array.isArray(currentMsg.readBy) ? currentMsg.readBy.length : 0;
  if (readCount > 0 && typeof (wrapper._nexOnTickClick || options.onTickClick) === 'function') {
    items.push({
      icon: 'fa-solid fa-eye',
      label: `Read By (${readCount})`,
      color: '#38bdf8',
      action: () => (wrapper._nexOnTickClick || options.onTickClick)(currentMsg)
    });
  }
  const canDeleteEveryone = Boolean(options.isOwn || options.canDeleteAny);
  items.push({ divider: true });
  items.push({
    icon: 'fa-solid fa-trash-can',
    label: canDeleteEveryone ? 'Delete' : 'Delete for Me',
    color: '#f87171',
    action: () => openDeleteForThis()
  });

  if (items.length === 0) {
    openDeleteForThis();
    return;
  }

  items.forEach((it) => {
    if (it.divider) {
      const div = document.createElement('div');
      div.className = 'nex-context-menu-divider';
      menu.appendChild(div);
      return;
    }
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'nex-context-menu-item';
    row.style.cssText = 'width:100%;background:none;border:none;text-align:left;';
    row.innerHTML = `<i class="${it.icon}" style="color:${it.color};width:16px;text-align:center;"></i><span>${escapeHtml(it.label)}</span>`;
    row.addEventListener('click', (e) => {
      e.stopPropagation();
      _closeBubbleContextMenu();
      it.action();
    });
    menu.appendChild(row);
  });

  document.body.appendChild(menu);
  _activeBubbleContextMenu = menu;

  let clientX = 0;
  let clientY = 0;
  if (anchorEventOrEl && typeof anchorEventOrEl.clientX === 'number' && anchorEventOrEl.clientX > 0) {
    clientX = anchorEventOrEl.clientX;
    clientY = anchorEventOrEl.clientY;
  } else {
    const targetEl = anchorEventOrEl?.nodeType === 1 ? anchorEventOrEl : wrapper.querySelector('.nex-msg-bubble') || wrapper;
    const rect = targetEl.getBoundingClientRect();
    clientX = options.isOwn ? rect.left : rect.right - 165;
    clientY = rect.top + 8;
  }
  const maxLeft = Math.max(12, window.innerWidth - 190);
  const maxTop = Math.max(12, window.innerHeight - Math.min(280, menu.offsetHeight || 220) - 12);
  menu.style.left = `${Math.max(12, Math.min(maxLeft, clientX))}px`;
  menu.style.top = `${Math.max(12, Math.min(maxTop, clientY))}px`;

  if (triggerMeta.fromLongPress) {
    _suppressOutsideClickUntil = Date.now() + 800;
  } else {
    _suppressOutsideClickUntil = 0;
  }

  let awaitingLongPressRelease = Boolean(triggerMeta.fromLongPress);
  const onReleaseAfterLongPress = () => {
    if (!awaitingLongPressRelease) return;
    awaitingLongPressRelease = false;
    _suppressOutsideClickUntil = Date.now() + 450;
  };
  const onNewPointerStart = (e) => {
    if (!awaitingLongPressRelease && _suppressOutsideClickUntil > 0 && !menu.contains(e.target)) {
      _suppressOutsideClickUntil = 0;
    }
  };
  const cleanupListeners = () => {
    document.removeEventListener('click', onOutside, true);
    document.removeEventListener('keydown', onEsc, true);
    document.removeEventListener('touchend', onReleaseAfterLongPress, true);
    document.removeEventListener('pointerup', onReleaseAfterLongPress, true);
    document.removeEventListener('touchstart', onNewPointerStart, true);
    document.removeEventListener('pointerdown', onNewPointerStart, true);
  };
  _activeMenuCleanup = cleanupListeners;

  const onOutside = (e) => {
    if (Date.now() < _suppressOutsideClickUntil) {
      _suppressOutsideClickUntil = 0;
      return;
    }
    if (!menu.contains(e.target)) {
      _closeBubbleContextMenu();
    }
  };
  const onEsc = (e) => {
    if (e.key === 'Escape') {
      _closeBubbleContextMenu();
    }
  };

  if (triggerMeta.fromLongPress) {
    document.addEventListener('touchend', onReleaseAfterLongPress, true);
    document.addEventListener('pointerup', onReleaseAfterLongPress, true);
    document.addEventListener('touchstart', onNewPointerStart, true);
    document.addEventListener('pointerdown', onNewPointerStart, true);
  }
  setTimeout(() => {
    if (_activeBubbleContextMenu !== menu) return;
    document.addEventListener('click', onOutside, true);
    document.addEventListener('keydown', onEsc, true);
  }, 0);
}

const _FALLBACK_VERIFICATION_TIERS = {
  TIER_BEGINNER: { key: 'TIER_BEGINNER', title: 'Beginner Verified', icon: 'fa-circle-check', color: '#10b981', glow: 'rgba(16, 185, 129, 0.45)' },
  TIER_PRO: { key: 'TIER_PRO', title: 'Pro Creator (X Blue)', icon: 'fa-circle-check', color: '#1d9bf0', glow: 'rgba(29, 155, 240, 0.5)' },
  TIER_PRO_MAX: { key: 'TIER_PRO_MAX', title: 'Pro Master (Premium+ Ultra)', icon: 'fa-certificate', color: '#00f2ff', glow: 'rgba(0, 242, 255, 0.55)' },
  TIER_BUSINESS_GOLD: { key: 'TIER_BUSINESS_GOLD', title: 'Verified Business & Studio (X Gold)', icon: 'fa-certificate', color: '#ffd700', glow: 'rgba(255, 215, 0, 0.55)' },
  TIER_GOVERNMENT_GREY: { key: 'TIER_GOVERNMENT_GREY', title: 'Government & Sovereign Authority (X Grey)', icon: 'fa-circle-check', color: '#94a3b8', glow: 'rgba(148, 163, 184, 0.45)' },
  TIER_VIP_SOVEREIGN: { key: 'TIER_VIP_SOVEREIGN', title: 'VIP Sovereign Master Node', icon: 'fa-crown', color: '#c084fc', glow: 'rgba(192, 132, 252, 0.55)' },
  TIER_TOP_PATRON: { key: 'TIER_TOP_PATRON', title: 'Apex Patron & Investor', icon: 'fa-gem', color: '#f43f5e', glow: 'rgba(244, 63, 94, 0.55)' },
  TIER_C2PA_HARDWARE: { key: 'TIER_C2PA_HARDWARE', title: 'C2PA Hardware Sensor Provenance', icon: 'fa-shield-halved', color: '#00ff88', glow: 'rgba(0, 255, 136, 0.55)' }
};

function _resolveBubbleVerificationTier(isVerified, verificationBadge) {
  const key = (verificationBadge && verificationBadge !== 'NONE' && verificationBadge !== 'none')
    ? verificationBadge
    : (isVerified ? 'TIER_PRO' : null);
  if (!key) return null;
  if (typeof window !== 'undefined' && window.NexVerificationCatalog && typeof window.NexVerificationCatalog.getVerificationTier === 'function') {
    const tier = window.NexVerificationCatalog.getVerificationTier(key);
    if (tier) return tier;
  }
  const clean = String(key).trim().toUpperCase();
  return _FALLBACK_VERIFICATION_TIERS[clean] || _FALLBACK_VERIFICATION_TIERS.TIER_PRO;
}

function _openGroupUserProfile(targetUid, seed) {
  if (typeof window === 'undefined') return;
  if (typeof window.openUserProfileModal === 'function') {
    window.openUserProfileModal(targetUid, seed);
  } else if (typeof window.showUserProfile === 'function') {
    window.showUserProfile(targetUid, seed);
  } else if (typeof window.openChatInfoModal === 'function') {
    window.openChatInfoModal(targetUid, seed);
  }
}

/**
 * Highlights mentions in text by wrapping them in clickable spans
 * @param {string} text 
 * @param {string[]} mentionedUserIds 
 * @param {string} currentUid 
 * @param {Object} [options]
 * @returns {HTMLElement} 
 */
export function highlightMentions(text, mentionedUserIds, currentUid, options = {}) {
  const container = document.createElement('span');
  if (!text) return container;

  const mentionRegex = /(@[\w.-]+)/g;
  const parts = String(text).split(mentionRegex);
  if (parts.length <= 1) {
    container.textContent = text;
    return container;
  }

  parts.forEach((part) => {
    if (part && part.startsWith('@') && part.length > 1) {
      const cleanHandle = part.slice(1);
      if (cleanHandle.toLowerCase() === 'all' || cleanHandle.toLowerCase() === 'everyone') {
        const allSpan = document.createElement('span');
        allSpan.className = 'nex-mention nex-mention-self nex-mention-all';
        allSpan.style.cssText = 'color:#00f076;font-weight:800;background:rgba(0,240,118,0.14);padding:0 4px;border-radius:4px;';
        allSpan.dataset.mentionUsername = 'all';
        allSpan.textContent = part;
        allSpan.title = 'Tagged all group members';
        container.appendChild(allSpan);
        return;
      }
      const resolved = typeof options.resolveMember === 'function'
        ? options.resolveMember(cleanHandle, mentionedUserIds)
        : null;
      const span = document.createElement('span');
      span.className = 'nex-mention';
      if (resolved?.uid && currentUid && resolved.uid === currentUid) {
        span.classList.add('nex-mention-self');
      }
      span.dataset.mentionUsername = cleanHandle;
      if (resolved?.uid) span.dataset.mentionUid = resolved.uid;
      span.textContent = part;
      span.title = `View @${cleanHandle} profile`;
      span.addEventListener('click', (e) => {
        e.stopPropagation();
        if (typeof options.onMentionClick === 'function') {
          options.onMentionClick(cleanHandle, resolved);
          return;
        }
        const latestResolved = (typeof options.resolveMember === 'function'
          ? options.resolveMember(cleanHandle, mentionedUserIds)
          : resolved) || {};
        _openGroupUserProfile(latestResolved.uid || '', {
          uid: latestResolved.uid || '',
          displayName: latestResolved.displayName || cleanHandle,
          username: latestResolved.username || cleanHandle,
          avatar: latestResolved.avatar || '',
          role: latestResolved.role || 'member',
          isVerified: !!latestResolved.isVerified,
          verificationBadge: latestResolved.verificationBadge || null,
          bio: latestResolved.bio || '',
          streak: latestResolved.cyberStreak || 0,
          longestStreak: latestResolved.longestStreak || 0,
          xp: latestResolved.xp || 0,
          online: latestResolved.online === true,
          lastSeen: latestResolved.lastSeen || null,
          groupId: options.groupId || '',
          groupName: options.groupName || ''
        });
      });
      container.appendChild(span);
    } else if (part) {
      container.appendChild(document.createTextNode(part));
    }
  });

  return container;
}

function _computeBubbleTickState(message, totalMembers) {
  const readCount = Array.isArray(message?.readBy)
    ? message.readBy.length
    : (message?.readBy && typeof message.readBy === 'object' ? Object.keys(message.readBy).length : 0);
  if (readCount > 0) {
    if (readCount >= (totalMembers || 1) - 1) {
      return 'read-all';
    }
    return 'read';
  }
  return 'sent';
}

function _applyTickSpanState(tickSpan, tickState) {
  if (!tickSpan || tickSpan.dataset.tickState === tickState) return;
  tickSpan.classList.remove('sent', 'read', 'read-all');
  tickSpan.classList.add(tickState);
  tickSpan.dataset.tickState = tickState;
  if (tickState === 'read-all' || tickState === 'read') {
    tickSpan.innerHTML = '<i class="fa-solid fa-check-double"></i>';
  } else {
    tickSpan.innerHTML = '<i class="fa-solid fa-check"></i>';
  }
}

/**
 * In-place update for read receipt ticks and message reference without rebuilding DOM or re-binding listeners.
 * @param {HTMLElement} container
 * @param {Object} message
 * @param {Object} [options]
 * @returns {boolean} True if handled in place, false if a full re-render is required
 */
export function updateMessageBubbleTick(container, message, options = {}) {
  const wrapper = container?.querySelector?.('.nex-msg-wrapper');
  if (!wrapper || !message) return false;

  wrapper._nexCurrentMsg = message;
  if (typeof options.onTickClick === 'function') {
    wrapper._nexOnTickClick = options.onTickClick;
  }
  if (wrapper._nexSwipeData) {
    wrapper._nexSwipeData.msg = message;
  }

  if (!options.isOwn) return true;

  const tickSpan = wrapper.querySelector('.nex-msg-tick');
  if (!tickSpan) return false;

  const nextState = _computeBubbleTickState(message, options.totalMembers);
  _applyTickSpanState(tickSpan, nextState);
  return true;
}

/**
 * Renders a complete message bubble matching WhatsApp Group specifications
 * @param {Object} message 
 * @param {HTMLElement} container 
 * @param {Object} options 
 */
export function renderMessageBubble(message, container, options = {}) {
  try {
    if (!message) return;
    const isPollMessage = !!(message.isPoll || message.pollId || message.poll);
    const hasText = !!((message.text && String(message.text).trim()) || (message.message && String(message.message).trim()));
    const hasAttachment = !!(message.attachment && (
      message.attachment.url ||
      message.attachment.downloadURL ||
      message.attachment.fileType ||
      message.attachment.fileName ||
      message.attachment.isAudio ||
      message.attachment.isSticker ||
      message.attachment.isPredictionPoll ||
      message.attachment.pollData
    ));
    if (!hasText && !hasAttachment && !message.replyTo && !isPollMessage && !message.isDeleted && !message.deletedForEveryone) return;

    // Detect if this message is a die-cut sticker
    const isSticker = !!(
      message.type === 'sticker' ||
      message.isSticker ||
      (message.attachment && (
        message.attachment.isSticker ||
        message.attachment.isVideoSticker ||
        message.attachment.fileType === 'sticker' ||
        (message.attachment.fileName && String(message.attachment.fileName).toLowerCase().includes('sticker')) ||
        (message.attachment.fileType === 'image/webp' && !hasText)
      ))
    );

    const wrapper = document.createElement('div');
    wrapper.className = 'nex-msg-wrapper ' + (options.isOwn ? 'sent' : 'received');
    if (options.isConsecutive) {
      wrapper.classList.add('consecutive');
    }
    if (isSticker) {
      wrapper.classList.add('is-sticker-message');
    }
    const effectiveSenderId = message.senderId || message.from || options.senderId || '';
    wrapper.dataset.messageId = message.id;
    wrapper.dataset.senderId = effectiveSenderId;
    wrapper.id = 'msg-' + message.id;
    wrapper._nexCurrentMsg = message;
    wrapper._nexOnTickClick = options.onTickClick || null;

    // Context menu & Long-press handler to open Delete Modal
    const openDeleteForThis = () => {
      const currentMsg = wrapper._nexCurrentMsg || message;
      const modalMsg = {
        ...currentMsg,
        isGroup: true,
        groupId: currentMsg.groupId || options.groupId || ''
      };
      if (window.NexChatFileManager && typeof window.NexChatFileManager.openDeleteMessageModal === 'function') {
        window.NexChatFileManager.openDeleteMessageModal(modalMsg, options.isOwn, () => {
          const bubbleEl = document.getElementById('msg-' + currentMsg.id) || document.querySelector(`[data-message-id="${currentMsg.id}"]`);
          if (bubbleEl && bubbleEl.dataset.nexDeleting !== '1') {
            bubbleEl.style.transition = 'opacity 0.25s, transform 0.25s';
            bubbleEl.style.opacity = '0';
            bubbleEl.style.transform = 'scale(0.95)';
            setTimeout(() => bubbleEl.remove(), 260);
          }
        });
      } else if (typeof options.onDelete === 'function') {
        options.onDelete(modalMsg);
      }
    };
    wrapper.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      _openBubbleContextMenu(e, wrapper, message, options, openDeleteForThis);
    });
    let touchTimer = null;
    let touchMoved = false;
    const clearTouchTimer = () => {
      if (touchTimer !== null) {
        clearTimeout(touchTimer);
        touchTimer = null;
      }
    };
    wrapper._nexClearTouchTimer = clearTouchTimer;
    wrapper.addEventListener('touchstart', () => {
      clearTouchTimer();
      touchMoved = false;
      touchTimer = setTimeout(() => {
        touchTimer = null;
        if (!touchMoved && wrapper.isConnected) {
          _openBubbleContextMenu(bubble, wrapper, message, options, openDeleteForThis, { fromLongPress: true });
        }
      }, 420);
    }, { passive: true });
    wrapper.addEventListener('touchend', clearTouchTimer, { passive: true });
    wrapper.addEventListener('touchcancel', () => {
      touchMoved = true;
      clearTouchTimer();
    }, { passive: true });
    wrapper.addEventListener('touchmove', () => {
      touchMoved = true;
      clearTouchTimer();
    }, { passive: true });

    // Absolute overlay selection checkbox outside bubble
    const selectWrap = document.createElement('div');
    selectWrap.className = 'msg-selection-checkbox-wrap';
    const selectCb = document.createElement('input');
    selectCb.type = 'checkbox';
    selectCb.className = 'msg-select-checkbox';
    selectCb.dataset.messageId = message.id;
    selectCb.onclick = (e) => {
      e.stopPropagation();
      wrapper.classList.toggle('is-selected', selectCb.checked);
    };
    selectWrap.appendChild(selectCb);
    wrapper.appendChild(selectWrap);

    const senderColor = getSenderColor(message.from || message.senderId || options.senderName || 'user');
    const senderVerTier = _resolveBubbleVerificationTier(options.isVerified, options.verificationBadge);
    const buildSenderProfileSeed = () => ({
      uid: effectiveSenderId,
      displayName: options.senderName || 'Member',
      username: options.senderUsername || '',
      avatar: options.senderAvatar || '',
      role: options.senderRole || 'member',
      isVerified: Boolean(senderVerTier || options.isVerified),
      verificationBadge: senderVerTier?.key || options.verificationBadge || null,
      isDeveloper: !!options.isDeveloper,
      bio: options.senderBio || '',
      streak: options.senderStreak || 0,
      longestStreak: options.senderLongestStreak || 0,
      xp: options.senderXp || 0,
      online: options.senderOnline === true,
      lastSeen: options.senderLastSeen || null,
      groupId: options.groupId || '',
      groupName: options.groupName || ''
    });

    // 1. Mini circular sender avatar next to received message bubbles
    if (!options.isOwn) {
      const avatarWrap = document.createElement('div');
      avatarWrap.className = 'nex-msg-avatar-wrap';

      if (options.hideAvatar) {
        avatarWrap.style.width = '28px';
        avatarWrap.style.height = '0';
        avatarWrap.style.visibility = 'hidden';
        avatarWrap.style.pointerEvents = 'none';
        avatarWrap.style.minHeight = '0';
      } else {

      const initialChar = (options.senderName || 'U')
        .trim()
        .replace(/^~\s*/, '')
        .trim()
        .charAt(0)
        .toUpperCase() || 'U';

      const initialCircle = document.createElement('div');
      initialCircle.className = 'nex-msg-avatar nex-msg-avatar-fallback';
      initialCircle.style.backgroundColor = senderColor;
      if (senderVerTier) initialCircle.style.borderColor = senderVerTier.color;
      initialCircle.textContent = initialChar;

      const hasCustomPic = options.senderAvatar &&
        options.senderAvatar !== 'default-avatar.png' &&
        options.senderAvatar !== 'favicon.png' &&
        options.senderAvatar !== 'logo.jpg';

      if (hasCustomPic) {
        const avatarImg = document.createElement('img');
        avatarImg.className = 'nex-msg-avatar';
        avatarImg.loading = 'lazy';
        avatarImg.decoding = 'async';
        avatarImg.width = 30;
        avatarImg.height = 30;
        if (senderVerTier) avatarImg.style.borderColor = senderVerTier.color;
        avatarImg.src = options.senderAvatar;
        avatarImg.alt = options.senderName || 'User';
        avatarImg.onerror = function() {
          this.style.display = 'none';
          initialCircle.style.display = 'flex';
        };
        initialCircle.style.display = 'none';
        avatarWrap.appendChild(avatarImg);
        avatarWrap.appendChild(initialCircle);
      } else {
        avatarWrap.appendChild(initialCircle);
      }

      if (senderVerTier) {
        const avBadge = document.createElement('span');
        avBadge.className = 'nex-msg-avatar-verify-badge';
        avBadge.style.color = senderVerTier.color;
        avBadge.style.borderColor = senderVerTier.color;
        avBadge.title = senderVerTier.title;
        avBadge.innerHTML = `<i class="fa-solid ${senderVerTier.icon}"></i>`;
        avatarWrap.appendChild(avBadge);
      }

      avatarWrap.style.cursor = 'pointer';
      avatarWrap.addEventListener('click', (e) => {
        e.stopPropagation();
        if (touchMoved || !effectiveSenderId) return;
        _openGroupUserProfile(effectiveSenderId, buildSenderProfileSeed());
      });
      }

      wrapper.appendChild(avatarWrap);
    }

    const contentArea = document.createElement('div');
    contentArea.className = 'nex-msg-content-area';

    const bubble = document.createElement('div');
    bubble.className = 'nex-msg-bubble ' + (options.isOwn ? 'sent' : 'received');
    if (options.isConsecutive) {
      bubble.classList.add('consecutive');
    }
    if (isSticker) {
      bubble.classList.add('is-sticker-bubble');
    }
    if (typeof options.onReply === 'function') {
      bubble._nexSwipeData = { wrapper, msg: message, isOwn: !!options.isOwn, onReply: options.onReply };
    }

    // 2. WhatsApp Group Identity: 1 single row, Left = DisplayName (~ ALEXANDER), Right = Phone/Username in small grey
    const rawDispName = String(message.senderName || options.senderName || 'Member').trim().replace(/^~\s*/, '');
    let rawUsername = String(message.senderUsername || options.senderUsername || '').trim().replace(/^@/, '');
    const senderPhoneOrHandle = options.senderPhone || (rawUsername ? `@${rawUsername}` : '');

    const senderDiv = document.createElement('div');
    senderDiv.className = 'nex-msg-sender';

    const senderLeft = document.createElement('div');
    senderLeft.className = 'nex-msg-sender-left';

    const senderNameSpan = document.createElement('span');
    senderNameSpan.className = 'nex-msg-sender-name';
    senderNameSpan.style.color = senderColor;
    senderNameSpan.textContent = `~ ${rawDispName}`;
    senderLeft.appendChild(senderNameSpan);

    if (options.senderRole && options.senderRole !== 'member') {
      const badge = document.createElement('span');
      badge.className = 'nex-role-badge ' + options.senderRole;
      if (options.senderRole === 'creator' || options.senderRole === 'owner') {
        badge.innerHTML = '<i class="fa-solid fa-crown"></i> OWNER';
      } else if (options.senderRole === 'admin') {
        badge.innerHTML = '<i class="fa-solid fa-shield-halved"></i> ADMIN';
      } else if (options.senderRole === 'moderator' || options.senderRole === 'mod') {
        badge.innerHTML = '<i class="fa-solid fa-bolt"></i> MOD';
      } else {
        badge.textContent = options.senderRole.toUpperCase();
      }
      senderLeft.appendChild(badge);
    }
    if (senderVerTier) {
      const verBadge = document.createElement('span');
      verBadge.className = 'nex-msg-verify-icon';
      verBadge.title = senderVerTier.title || 'Verified NEX User';
      verBadge.style.color = senderVerTier.color;
      verBadge.innerHTML = `<i class="fa-solid ${senderVerTier.icon}"></i>`;
      senderLeft.appendChild(verBadge);
    }
    senderDiv.appendChild(senderLeft);

    if (senderPhoneOrHandle) {
      const senderPhoneSpan = document.createElement('span');
      senderPhoneSpan.className = 'nex-msg-sender-phone';
      senderPhoneSpan.textContent = senderPhoneOrHandle;
      senderDiv.appendChild(senderPhoneSpan);
    }

    // Tapping sender tag opens user profile
    senderDiv.style.cursor = 'pointer';
    senderDiv.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!effectiveSenderId) return;
      _openGroupUserProfile(effectiveSenderId, {
        ...buildSenderProfileSeed(),
        displayName: rawDispName,
        username: rawUsername
      });
    });

    if (!isSticker) {
      bubble.appendChild(senderDiv);
    }

    // 3. Quoted reply with left bar tinted to match quoted sender's assigned color (Replying to You / Replying to [Name])
    if (message.replyTo) {
      const quoteBlock = document.createElement('div');
      quoteBlock.className = 'nex-msg-quote';
      quoteBlock.style.cssText = 'background: rgba(0, 0, 0, 0.25); border-left: 3.5px solid; padding: 5px 8px; margin-bottom: 6px; border-radius: 4px;';

      const rawQuotedUid = message.replyTo.senderId || message.replyTo.from || '';
      const quotedSenderId = rawQuotedUid || message.replyTo.senderName || 'user';
      const quotedSenderColor = getSenderColor(quotedSenderId);
      quoteBlock.style.borderLeftColor = quotedSenderColor;

      const quoteSenderEl = document.createElement('div');
      quoteSenderEl.className = 'nex-msg-quote-sender';
      quoteSenderEl.style.cssText = `color: ${quotedSenderColor}; font-size: 11px; font-weight: 700; margin-bottom: 2px;`;
      const qRawName = String(message.replyTo.senderName || 'Member').trim().replace(/^~\s*/, '');
      const isQuotedOwn = (quotedSenderId === options.currentUid) || qRawName.toLowerCase() === 'you';
      quoteSenderEl.textContent = isQuotedOwn ? 'Replying to You' : `Replying to ${qRawName}`;
      if (rawQuotedUid || (qRawName && !isQuotedOwn)) {
        quoteSenderEl.style.cursor = 'pointer';
        quoteSenderEl.title = isQuotedOwn ? 'View your profile' : `View ${qRawName} profile`;
        quoteSenderEl.addEventListener('click', (e) => {
          e.stopPropagation();
          const resolvedQuoted = typeof options.resolveMember === 'function'
            ? options.resolveMember(qRawName, rawQuotedUid ? [rawQuotedUid] : [])
            : null;
          const targetQid = rawQuotedUid || resolvedQuoted?.uid || (isQuotedOwn ? options.currentUid : '');
          _openGroupUserProfile(targetQid, {
            uid: targetQid,
            displayName: resolvedQuoted?.displayName || (isQuotedOwn ? 'You' : qRawName),
            username: resolvedQuoted?.username || '',
            avatar: resolvedQuoted?.avatar || '',
            role: resolvedQuoted?.role || 'member',
            isVerified: !!resolvedQuoted?.isVerified,
            verificationBadge: resolvedQuoted?.verificationBadge || null,
            bio: resolvedQuoted?.bio || '',
            streak: resolvedQuoted?.cyberStreak || 0,
            longestStreak: resolvedQuoted?.longestStreak || 0,
            xp: resolvedQuoted?.xp || 0,
            online: resolvedQuoted?.online === true,
            lastSeen: resolvedQuoted?.lastSeen || null,
            groupId: options.groupId || '',
            groupName: options.groupName || ''
          });
        });
      }
      quoteBlock.appendChild(quoteSenderEl);

      const quoteTextEl = document.createElement('div');
      quoteTextEl.className = 'nex-msg-quote-text';
      quoteTextEl.style.cssText = 'font-size: 11.5px; line-height: 1.35; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display: block; max-width: 100%; opacity: 0.85;';
      quoteTextEl.textContent = message.replyTo.text || 'Attachment';
      quoteBlock.appendChild(quoteTextEl);

      if (options.onQuoteClick) {
        quoteBlock.style.cursor = 'pointer';
        quoteBlock.addEventListener('click', (e) => {
          e.stopPropagation();
          options.onQuoteClick(message.replyTo.messageId);
        });
      }
      bubble.appendChild(quoteBlock);
    }

    // 4. Attachments (image / video / audio / document / sticker)
    if (message.attachment || isSticker) {
      const attDiv = document.createElement('div');
      attDiv.className = 'nex-msg-attachment';
      const att = message.attachment || {};
      const type = att.fileType || att.mimeType || (isSticker ? 'sticker' : '');

      const attUrl = att.downloadURL || att.url || att.fileUrl || att.imageUrl || '';
      const isImageAtt = (type && type.startsWith('image/')) || /\.(jpg|jpeg|png|webp|gif|svg|avif|bmp|heic)([?#].*)?$/i.test(attUrl || att.fileName || '');
      const isGifAtt = type === 'image/gif' || /^data:image\/gif/i.test(attUrl) || /\.gif([?#].*)?$/i.test(att.fileName || attUrl || '') || !!att.isGif;

      if (isSticker) {
        const stickerSrc = attUrl || message.imageUrl || message.stickerUrl || '';
        const altText = att.fileName || 'Sticker';
        if (typeof window.createCyberStickerElement === 'function') {
          attDiv.appendChild(window.createCyberStickerElement(stickerSrc, altText, options.isOwn, att));
        } else {
          const stkWrap = document.createElement('div');
          stkWrap.className = 'message-sticker-wrap';
          stkWrap.style.cssText = 'position: relative; display: inline-block; width: 150px; height: 150px; user-select: none;';
          const stkImg = document.createElement('img');
          stkImg.src = stickerSrc;
          stkImg.alt = altText;
          stkImg.className = 'message-sticker-img';
          stkImg.style.cssText = 'width: 150px; height: 150px; max-width: 160px; max-height: 160px; object-fit: contain; background: transparent; display: block; border-radius: 8px;';
          stkImg.draggable = false;
          stkImg.width = 150;
          stkImg.height = 150;
          stkImg.loading = 'lazy';
          stkImg.decoding = 'async';
          stkWrap.appendChild(stkImg);
          attDiv.appendChild(stkWrap);
        }
      } else if (isImageAtt) {
        const altText = String(att.altText || att.alt || message.altText || '').trim().slice(0, 400);
        const mediaWrap = document.createElement('div');
        mediaWrap.className = 'nex-attachment-media-wrap' + (isGifAtt ? ' is-gif-wrap' : '');
        mediaWrap.style.cssText = 'position: relative; display: inline-block; max-width: 100%; border-radius: 10px; overflow: hidden; background: rgba(0, 0, 0, 0.25);';

        const img = document.createElement('img');
        img.src = attUrl;
        img.alt = altText || att.fileName || (isGifAtt ? 'Animated GIF' : 'Photo attachment');
        img.className = 'nex-attachment-img' + (isGifAtt ? ' is-gif-attachment' : '');
        img.style.cssText = isGifAtt
          ? 'max-width: 280px; width: 100%; max-height: 280px; object-fit: contain; border-radius: 10px; display: block; cursor: pointer;'
          : 'max-width: 100%; max-height: 320px; object-fit: cover; border-radius: 10px; display: block; cursor: pointer;';
        img.loading = 'lazy';
        img.decoding = 'async';
        const attW = Number(att.width || att.w || att.dimensions?.width || 0);
        const attH = Number(att.height || att.h || att.dimensions?.height || 0);
        if (attW > 0 && attH > 0) {
          img.width = attW;
          img.height = attH;
          img.style.height = 'auto';
        } else if (!img.complete) {
          img.style.minWidth = '160px';
          img.style.minHeight = '120px';
          img.addEventListener('load', () => {
            img.style.minWidth = '';
            img.style.minHeight = '';
          }, { once: true });
        }

        img.addEventListener('click', (e) => {
          e.stopPropagation();
          if (typeof window !== 'undefined' && typeof window.openMediaLightbox === 'function') {
            window.openMediaLightbox({
              type: 'image',
              url: attUrl,
              title: altText || att.fileName || (isGifAtt ? 'Animated GIF' : 'Photo Attachment'),
              altText
            });
          } else if (typeof window !== 'undefined' && window.GlobalDropLightbox && typeof window.GlobalDropLightbox.open === 'function') {
            window.GlobalDropLightbox.open([{ type: 'image', url: attUrl, alt: altText }], 0);
          }
        });

        img.onerror = () => {
          img.style.minWidth = '';
          img.style.minHeight = '';
          img.style.display = 'none';
          if (!mediaWrap.querySelector('.nex-img-fallback')) {
            const fb = document.createElement('div');
            fb.className = 'nex-img-fallback';
            fb.style.cssText = 'padding: 18px 14px; text-align: center; color: #94a3b8; font-size: 12px; display: flex; flex-direction: column; align-items: center; gap: 6px;';
            fb.innerHTML = '<i class="fa-solid fa-image" style="font-size: 20px; opacity: 0.65;"></i><span>Image unavailable</span>';
            mediaWrap.appendChild(fb);
          }
        };

        mediaWrap.appendChild(img);

        if (att.isUploading) {
          const uploadOverlay = document.createElement('div');
          uploadOverlay.className = 'nex-inline-upload-overlay';
          uploadOverlay.style.cssText = 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,0.42);backdrop-filter:blur(2px);z-index:4;pointer-events:none;border-radius:10px;';
          uploadOverlay.innerHTML = `<div style="position:relative;width:44px;height:44px;border-radius:50%;background:rgba(15,23,42,0.78);display:flex;align-items:center;justify-content:center;"><svg width="40" height="40" viewBox="0 0 40 40" style="transform:rotate(-90deg);"><circle cx="20" cy="20" r="16" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="3"></circle><circle cx="20" cy="20" r="16" fill="none" stroke="#00ff88" stroke-width="3" stroke-linecap="round" stroke-dasharray="100.53" stroke-dashoffset="42"></circle></svg></div>`;
          mediaWrap.appendChild(uploadOverlay);
        }

        if (isGifAtt) {
          const gifBadge = document.createElement('span');
          gifBadge.className = 'nex-msg-gif-badge';
          gifBadge.textContent = 'GIF';
          gifBadge.setAttribute('aria-label', 'Animated GIF');
          mediaWrap.appendChild(gifBadge);
        }

        if (altText) {
          const altBadge = document.createElement('button');
          altBadge.type = 'button';
          altBadge.className = 'nex-msg-alt-badge';
          altBadge.textContent = 'ALT';
          altBadge.title = altText;
          altBadge.setAttribute('aria-label', `Image description: ${altText}`);
          altBadge.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            let popover = mediaWrap.querySelector('.nex-msg-alt-popover');
            if (popover) {
              popover.remove();
              return;
            }
            popover = document.createElement('div');
            popover.className = 'nex-msg-alt-popover';
            popover.style.cssText = 'position: absolute; left: 8px; right: 8px; bottom: 34px; z-index: 6; background: rgba(11, 20, 26, 0.94); border: 1px solid rgba(0, 255, 102, 0.35); color: #e9edef; font-size: 11.5px; line-height: 1.35; padding: 7px 10px; border-radius: 8px; box-shadow: 0 4px 14px rgba(0,0,0,0.45);';
            popover.textContent = altText;
            popover.addEventListener('click', (ev) => {
              ev.stopPropagation();
              popover.remove();
            });
            mediaWrap.appendChild(popover);
          });
          mediaWrap.appendChild(altBadge);
        }

        attDiv.appendChild(mediaWrap);
      } else if (type && type.startsWith('video/')) {
        const vid = document.createElement('video');
        vid.src = (att.downloadURL || att.url || att.fileUrl || "");
        vid.controls = true;
        vid.preload = 'metadata';
        vid.className = 'nex-attachment-video';
        attDiv.appendChild(vid);
      } else if (type && (type.startsWith('audio/') || att.viewOnceType === 'audio' || (att.fileName && att.fileName.startsWith('voice_note_')))) {
        if (typeof window.renderUnifiedVoiceNotePlayer === 'function') {
          const unifiedPlayer = window.renderUnifiedVoiceNotePlayer(att, message, options.isOwn);
          attDiv.appendChild(unifiedPlayer);
        } else {
          const audioSrc = (att.downloadURL || att.url || att.fileUrl || "");
          const voiceWrap = document.createElement('div');
          voiceWrap.className = 'cached-voice-attachment nex-voice-card-wrapper';
          voiceWrap.style.cssText = 'display:flex; flex-direction:column; gap:6px; min-width:min(220px, 100%); max-width:100%;';

          const nativeAudio = document.createElement('audio');
          nativeAudio.src = audioSrc;
          nativeAudio.controls = true;
          nativeAudio.preload = 'metadata';
          nativeAudio.style.cssText = 'width: 100%; height: 36px; border-radius: 6px; margin-top: 4px;';
          voiceWrap.appendChild(nativeAudio);

          if (att.transcript) {
            const transBox = document.createElement('div');
            transBox.className = 'voice-note-transcript-card';
            transBox.innerHTML = `
              <div style="font-size:9.5px; font-weight:700; color:#00f2ff; text-transform:uppercase; margin-bottom:2px;"><i class="fa-solid fa-language"></i> Transcript</div>
              <div class="transcript-text">${escapeHtml(att.transcript)}</div>
            `;
            voiceWrap.appendChild(transBox);
          }
          attDiv.appendChild(voiceWrap);
        }
      } else if (att.isPredictionPoll || type === 'prediction_poll' || att.pollData) {
        if (typeof window !== 'undefined' && window.predictionPollEngine && typeof window.predictionPollEngine.renderPollBubble === 'function') {
          attDiv.appendChild(window.predictionPollEngine.renderPollBubble(att));
          attDiv.dataset.richHydrated = '1';
        } else if (typeof window !== 'undefined' && typeof window.renderMessageAttachment === 'function') {
          const rendered = window.renderMessageAttachment(att, message, options.isOwn);
          if (rendered) {
            attDiv.appendChild(rendered);
            attDiv.dataset.richHydrated = '1';
          }
        } else {
          const fallbackDiv = document.createElement('div');
          fallbackDiv.className = 'nex-poll nex-poll-loading';
          fallbackDiv.innerHTML = `<div class="nex-poll-header"><i class="fa-solid fa-chart-line"></i><span class="nex-poll-label">Prediction Poll</span></div><div class="nex-poll-question">${escapeHtml(att.pollData?.question || 'Loading prediction market...')}</div>`;
          attDiv.appendChild(fallbackDiv);
        }
      } else {
        const doc = document.createElement('div');
        doc.className = 'nex-attachment-doc';
        const docIcon = document.createElement('i');
        docIcon.className = 'fa-solid fa-file-lines';
        docIcon.style.marginRight = '6px';
        const docText = document.createElement('span');
        docText.textContent = att.fileName || 'Document';
        doc.appendChild(docIcon);
        doc.appendChild(docText);
        attDiv.appendChild(doc);
      }
      bubble.appendChild(attDiv);
    }

    // 4b. Interactive Group Poll (isPoll / pollId / poll)
    if (isPollMessage && !message.isDeleted && !message.deletedForEveryone) {
      const pollHost = document.createElement('div');
      pollHost.className = 'nex-msg-poll-host';
      bubble.appendChild(pollHost);
      mountLiveGroupPoll(pollHost, message, options.currentUid);
    }

    // 5. Message Text (suppress redundant plain poll fallback text when interactive poll renders)
    const shouldSuppressPollFallback = isPollMessage && !message.isDeleted && !message.deletedForEveryone && isPollFallbackText(message.text);
    if (message.text && !shouldSuppressPollFallback) {
      const textDiv = document.createElement('div');
      textDiv.className = 'nex-msg-text';
      try {
        const mentionResult = highlightMentions(String(message.text), message.mentionedUserIds, options.currentUid, {
          resolveMember: options.resolveMember,
          onMentionClick: options.onMentionClick,
          groupId: options.groupId,
          groupName: options.groupName
        });
        if (mentionResult instanceof Node) {
          textDiv.appendChild(mentionResult);
        } else {
          textDiv.innerHTML = String(mentionResult || escapeHtml(message.text));
        }
      } catch (_) {
        textDiv.textContent = String(message.text);
      }
      bubble.appendChild(textDiv);
      if (String(message.text).includes('[POLL_DATA]:')) {
        upgradePollDataMessage(wrapper, textDiv, bubble);
      }
    }

    // 6. Meta row (tiny E2EE lock + inline translate + relay TTL + timestamp + read receipt)
    const metaRow = document.createElement('div');
    metaRow.className = 'nex-msg-meta';

    // Tiny E2EE lock icon matching direct chat
    const e2eeBadge = document.createElement('span');
    e2eeBadge.className = 'e2ee-secure-badge nex-sealed-badge';
    e2eeBadge.style.cssText = 'display:inline-flex;align-items:center;opacity:0.9;margin-right:4px;cursor:pointer;';
    e2eeBadge.innerHTML = '<i class="fa-solid fa-lock" style="font-size:8px;color:#00FFC6;filter:drop-shadow(0 0 2px rgba(0,255,198,0.5));"></i>';
    e2eeBadge.title = 'AES-256-GCM Encrypted. Click to inspect.';
    e2eeBadge.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (typeof window !== 'undefined' && typeof window.openE2eeInspector === 'function') {
        window.openE2eeInspector(message.text, message.envelope);
      }
    });
    metaRow.appendChild(e2eeBadge);

    // Tiny inline translate icon for pure text messages in group chat
    const isDeletedMsg = Boolean(message.isDeleted || message.deletedForEveryone);
    const isPureTextGrp = !isDeletedMsg && !isSticker && !isPollMessage && hasText && !message.attachment?.fileType?.startsWith?.('image/');
    if (isPureTextGrp) {
      const trBtn = document.createElement('button');
      trBtn.type = 'button';
      trBtn.className = 'nex-msg-translate-btn';
      trBtn.title = 'Translate message';
      trBtn.setAttribute('aria-label', 'Translate message');
      trBtn.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;background:transparent;border:0;padding:0 3px;margin-right:2px;cursor:pointer;opacity:0.85;';
      trBtn.innerHTML = '<i class="fa-solid fa-language" style="font-size:9px;color:#00f2ff;"></i>';
      metaRow.appendChild(trBtn);
    }

    // Compact 7-day temporary relay countdown badge when helper is available
    if (typeof window !== 'undefined' && typeof window.formatServerRelayCountdownBadge === 'function') {
      const relayHtml = window.formatServerRelayCountdownBadge(message);
      if (relayHtml) {
        const relayWrap = document.createElement('span');
        relayWrap.style.cssText = 'display:inline-flex;align-items:center;margin-right:3px;';
        relayWrap.innerHTML = relayHtml;
        metaRow.appendChild(relayWrap);
      }
    }

    const timeSpan = document.createElement('span');
    timeSpan.className = 'nex-msg-time';
    timeSpan.textContent = formatTimestamp(message.timestamp);
    metaRow.appendChild(timeSpan);

    if (message.edited) {
      const editSpan = document.createElement('span');
      editSpan.className = 'nex-msg-edited';
      editSpan.textContent = ' (edited)';
      metaRow.appendChild(editSpan);
    }

    // Read receipt ticks (FontAwesome icons)
    if (options.isOwn) {
      const tickSpan = document.createElement('span');
      tickSpan.className = 'nex-msg-tick';
      _applyTickSpanState(tickSpan, _computeBubbleTickState(message, options.totalMembers));

      if (options.onTickClick) {
        tickSpan.style.cursor = 'pointer';
        tickSpan.addEventListener('click', (e) => {
          e.stopPropagation();
          const cb = wrapper._nexOnTickClick || options.onTickClick;
          cb(wrapper._nexCurrentMsg || message);
        });
      }
      metaRow.appendChild(tickSpan);
    }

    // Quick action trigger button inside meta row
    const moreBtn = document.createElement('button');
    moreBtn.type = 'button';
    moreBtn.className = 'nex-msg-more-btn';
    moreBtn.title = 'Message actions';
    moreBtn.setAttribute('aria-label', 'Message actions');
    moreBtn.innerHTML = '<i class="fa-solid fa-ellipsis-vertical"></i>';
    moreBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      _openBubbleContextMenu(moreBtn, wrapper, message, options, openDeleteForThis);
    });
    metaRow.appendChild(moreBtn);

    bubble.appendChild(metaRow);
    contentArea.appendChild(bubble);

    // Reactions (XSS-safe textContent rendering + exact multi-emoji count & highlight)
    if (message.reactions) {
      try {
        const summary = getReactionSummary(message.reactions);
        if (summary && summary.length > 0) {
          const reactionsRow = document.createElement('div');
          reactionsRow.className = 'nex-reactions-row';

          summary.forEach(({ emoji, count, uids }) => {
            if (count > 0) {
              const displayEmoji = normalizeReactionEmoji(emoji);
              if (!displayEmoji) return;

              const pill = document.createElement('button');
              pill.type = 'button';
              pill.className = 'nex-reaction-pill';

              const reactedByMe = Boolean(options.currentUid && Array.isArray(uids) && uids.includes(options.currentUid));
              if (reactedByMe) {
                pill.classList.add('user-reacted', 'mine', 'active');
              }
              pill.setAttribute('aria-pressed', reactedByMe ? 'true' : 'false');
              pill.setAttribute('aria-label', `${displayEmoji} ${count} ${count === 1 ? 'reaction' : 'reactions'}`);

              const emojiSpan = document.createElement('span');
              emojiSpan.className = 'nex-reaction-emoji';
              emojiSpan.textContent = displayEmoji;

              const countSpan = document.createElement('span');
              countSpan.className = 'reaction-count';
              countSpan.textContent = String(count);

              pill.appendChild(emojiSpan);
              pill.appendChild(countSpan);

              if (options.onReactionClick) {
                pill.addEventListener('click', (e) => {
                  e.stopPropagation();
                  options.onReactionClick(message.id, displayEmoji);
                });
              }
              reactionsRow.appendChild(pill);
            }
          });
          if (reactionsRow.childElementCount > 0) {
            contentArea.appendChild(reactionsRow);
          }
        }
      } catch (reactionErr) {
        console.warn('[MessageBubble] Reactions render notice:', reactionErr);
      }
    }

    // Disappearing / Ephemeral Countdown (managed by single shared sweeper)
    if (message.expiresAt) {
      const expDate = _toDate(message.expiresAt);
      if (expDate) {
        const expireDiv = document.createElement('div');
        expireDiv.className = 'nex-msg-expires disappearing-countdown-badge';
        expireDiv.innerHTML = `
          <div class="ghost-countdown-content">
            <i class="fa-solid fa-clock-rotate-left fa-spin-pulse"></i>
            <span class="ghost-countdown-label">Disappears in</span>
            <span class="ghost-timer-sec disappear-timer-val">Calculating...</span>
          </div>
          <div class="disappear-progress-bar">
            <div class="disappear-progress-fill"></div>
          </div>
        `;
        contentArea.appendChild(expireDiv);

        const timerVal = expireDiv.querySelector('.disappear-timer-val');
        const progressFill = expireDiv.querySelector('.disappear-progress-fill');
        const createdDate = _toDate(message.createdAt) || _toDate(message.time) || _toDate(message.timestamp);
        const createdAtMs = createdDate ? createdDate.getTime() : (Date.now() - 60000);
        const expMs = expDate.getTime();
        const totalDurationMs = Math.max(1000, expMs - createdAtMs);

        const entry = {
          wrapper,
          expireDiv,
          timerVal,
          progressFill,
          expMs,
          totalDurationMs,
          wasConnected: false
        };
        if (_tickExpiringCountdownEntry(entry, Date.now())) {
          _expiringCountdownEntries.add(entry);
          _ensureExpiringSweeper();
        }
      }
    }

    wrapper.appendChild(contentArea);
    wrapper.dataset.dateLabel = 'Today';
    container.appendChild(wrapper);
    if (typeof window !== 'undefined' && typeof window.initNexDelegatedSwipeReply === 'function') {
      const streamContainer = container.parentElement || document.getElementById('messages-area') || container;
      window.initNexDelegatedSwipeReply(streamContainer);
    }

    // ChronEX Universal Translator hook
    if (typeof window !== 'undefined' && window.ChronexBriefEngine && window.ChronexBriefEngine.isActive) {
      setTimeout(() => {
        if (wrapper.isConnected) window.ChronexBriefEngine.processMessageElement(wrapper);
      }, 15);
    }

  } catch (error) {
    console.error('Error rendering message bubble:', error);
  }
}

/**
 * Renders a system message / announcement centered in a subtle rounded pill badge
 * @param {string} text 
 * @param {HTMLElement} container 
 */
export function renderSystemMessage(text, container) {
  if (!text || !container) return;
  const wrapper = document.createElement('div');
  wrapper.className = 'nex-msg-wrapper system';

  const pill = document.createElement('div');
  pill.className = 'nex-system-pill';

  let iconClass = 'fa-solid fa-circle-info';
  const lower = String(text).toLowerCase();
  if (lower.includes('encrypt') || lower.includes('security') || lower.includes('lock')) {
    iconClass = 'fa-solid fa-lock';
  } else if (lower.includes('joined') || lower.includes('added') || lower.includes('welcome')) {
    iconClass = 'fa-solid fa-user-plus';
  } else if (lower.includes('left') || lower.includes('removed')) {
    iconClass = 'fa-solid fa-arrow-right-from-bracket';
  } else if (lower.includes('topic') || lower.includes('title') || lower.includes('pinned')) {
    iconClass = 'fa-solid fa-pen';
  }

  const icon = document.createElement('i');
  icon.className = iconClass;
  pill.appendChild(icon);

  const span = document.createElement('span');
  span.textContent = text;
  pill.appendChild(span);

  wrapper.appendChild(pill);
  container.appendChild(wrapper);
}

/**
 * Renders a date separator (legacy wrapper)
 * @param {Object|Date} date 
 * @param {HTMLElement} container 
 */
export function renderDateSeparator(date, container) {
  if (!date || !container) return;
  const sepDiv = document.createElement('div');
  sepDiv.className = 'nex-date-separator';
  sepDiv.textContent = typeof date === 'string' ? date : formatTimestamp(date).split(' ')[0];
  container.appendChild(sepDiv);
}

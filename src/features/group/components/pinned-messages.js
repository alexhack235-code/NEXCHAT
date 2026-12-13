/**
 * PinnedMessages - Collapsible banner showing pinned messages (up to 5)
 */

export const MAX_PINNED = 5;

/**
 * Creates the pinned bar element.
 * @param {Array} pinnedMessages Array of pinned message objects
 * @param {Function} onNavigate Callback to navigate to a message
 * @param {Function} onClose Callback when closed/unpinned
 * @returns {HTMLElement} The pinned bar element
 */
export function createPinnedBar(pinnedMessages, onNavigate, onClose, options = {}) {
  const bar = document.createElement('div');
  bar.className = 'nex-pin-bar';
  bar.style.position = 'relative';
  bar.style.zIndex = '45';
  bar.style.background = '#1a1d23';
  bar.style.borderBottom = '1px solid rgba(0, 255, 102, 0.16)';
  bar.style.padding = '8px 14px';
  bar.style.display = 'none';
  bar.style.alignItems = 'center';
  bar.style.justifyContent = 'space-between';
  bar.style.boxShadow = '0 2px 8px rgba(0,0,0,0.2)';
  bar.style.cursor = 'pointer';

  updatePinnedBar(bar, pinnedMessages, 0, onNavigate, onClose, options);

  return bar;
}

/**
 * Updates the pinned bar content.
 * @param {HTMLElement} element The bar element
 * @param {Array} pinnedMessages Array of pinned messages
 * @param {number} currentIndex The currently displayed index
 * @param {Function} onNavigate Callback to scroll
 * @param {Function} onClose Callback to dismiss
 * @param {Object} [options]
 */
export function updatePinnedBar(element, pinnedMessages, currentIndex = 0, onNavigate, onClose, options = {}) {
  if (!element || !pinnedMessages || pinnedMessages.length === 0) return;

  const safeIndex = (currentIndex % pinnedMessages.length + pinnedMessages.length) % pinnedMessages.length;
  const msg = pinnedMessages[safeIndex];

  element.innerHTML = '';
  element.dataset.index = safeIndex.toString();

  const iconContainer = document.createElement('div');
  iconContainer.innerHTML = '<i class="fa-solid fa-thumbtack" style="color: #00ff66;"></i>';
  iconContainer.style.marginRight = '10px';
  iconContainer.style.fontSize = '15px';

  const contentContainer = document.createElement('div');
  contentContainer.style.flex = '1';
  contentContainer.style.minWidth = '0';
  contentContainer.style.display = 'flex';
  contentContainer.style.flexDirection = 'column';
  contentContainer.style.overflow = 'hidden';

  const titleRow = document.createElement('div');
  titleRow.style.display = 'flex';
  titleRow.style.alignItems = 'center';
  titleRow.style.gap = '6px';

  const title = document.createElement('span');
  title.textContent = msg.senderName ? `Pinned · ${msg.senderName}` : 'Pinned Message';
  title.style.color = '#00ff66';
  title.style.fontWeight = '700';
  title.style.fontSize = '11.5px';

  const badge = document.createElement('span');
  badge.textContent = `${safeIndex + 1} / ${pinnedMessages.length}`;
  badge.style.color = 'rgba(255,255,255,0.6)';
  badge.style.fontSize = '10px';

  titleRow.appendChild(title);
  if (pinnedMessages.length > 1) {
    titleRow.appendChild(badge);
  }

  const text = document.createElement('div');
  const msgText = msg.text || (msg.type === 'image' ? 'Image' : 'Message');
  text.textContent = msgText.length > 72 ? msgText.substring(0, 69) + '...' : msgText;
  text.style.color = '#e9edef';
  text.style.fontSize = '13px';
  text.style.whiteSpace = 'nowrap';
  text.style.overflow = 'hidden';
  text.style.textOverflow = 'ellipsis';

  contentContainer.appendChild(titleRow);
  contentContainer.appendChild(text);

  contentContainer.onclick = () => {
    if (onNavigate) onNavigate(msg.id);
  };

  element.appendChild(iconContainer);
  element.appendChild(contentContainer);

  const controls = document.createElement('div');
  controls.style.display = 'flex';
  controls.style.alignItems = 'center';
  controls.style.gap = '6px';

  if (pinnedMessages.length > 1) {
    const navDiv = document.createElement('div');
    navDiv.style.display = 'flex';
    navDiv.style.flexDirection = 'column';
    navDiv.style.gap = '2px';

    const upBtn = document.createElement('button');
    upBtn.type = 'button';
    upBtn.title = 'Previous pinned message';
    upBtn.innerHTML = '<i class="fa-solid fa-chevron-up"></i>';
    upBtn.style.background = 'none';
    upBtn.style.border = 'none';
    upBtn.style.color = 'rgba(255,255,255,0.75)';
    upBtn.style.cursor = 'pointer';
    upBtn.style.fontSize = '10px';
    upBtn.style.padding = '1px 4px';
    upBtn.onclick = (e) => {
      e.stopPropagation();
      const nextIndex = cyclePinnedMessage(pinnedMessages, safeIndex, -1);
      updatePinnedBar(element, pinnedMessages, nextIndex, onNavigate, onClose, options);
      if (onNavigate) onNavigate(pinnedMessages[nextIndex].id);
    };

    const downBtn = document.createElement('button');
    downBtn.type = 'button';
    downBtn.title = 'Next pinned message';
    downBtn.innerHTML = '<i class="fa-solid fa-chevron-down"></i>';
    downBtn.style.background = 'none';
    downBtn.style.border = 'none';
    downBtn.style.color = 'rgba(255,255,255,0.75)';
    downBtn.style.cursor = 'pointer';
    downBtn.style.fontSize = '10px';
    downBtn.style.padding = '1px 4px';
    downBtn.onclick = (e) => {
      e.stopPropagation();
      const nextIndex = cyclePinnedMessage(pinnedMessages, safeIndex, 1);
      updatePinnedBar(element, pinnedMessages, nextIndex, onNavigate, onClose, options);
      if (onNavigate) onNavigate(pinnedMessages[nextIndex].id);
    };

    navDiv.appendChild(upBtn);
    navDiv.appendChild(downBtn);
    controls.appendChild(navDiv);
  }

  if (options.canUnpin && typeof options.onUnpin === 'function') {
    const unpinBtn = document.createElement('button');
    unpinBtn.type = 'button';
    unpinBtn.title = 'Unpin message';
    unpinBtn.innerHTML = '<i class="fa-solid fa-thumbtack-slash"></i>';
    unpinBtn.style.background = 'rgba(255,255,255,0.06)';
    unpinBtn.style.border = '1px solid rgba(255,255,255,0.14)';
    unpinBtn.style.borderRadius = '6px';
    unpinBtn.style.color = '#fca5a5';
    unpinBtn.style.fontSize = '11px';
    unpinBtn.style.cursor = 'pointer';
    unpinBtn.style.padding = '4px 7px';
    unpinBtn.onclick = (e) => {
      e.stopPropagation();
      options.onUnpin(msg.id);
    };
    controls.appendChild(unpinBtn);
  }

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.title = 'Hide pinned bar';
  closeBtn.innerHTML = '<i class="fa-solid fa-xmark"></i>';
  closeBtn.style.background = 'none';
  closeBtn.style.border = 'none';
  closeBtn.style.color = 'rgba(255,255,255,0.6)';
  closeBtn.style.fontSize = '16px';
  closeBtn.style.cursor = 'pointer';
  closeBtn.style.padding = '2px 5px';
  closeBtn.onclick = (e) => {
    e.stopPropagation();
    if (onClose) onClose(msg.id);
  };

  controls.appendChild(closeBtn);
  element.appendChild(controls);
}

/**
 * Shows the pinned bar without leaving hidden layout gaps.
 * @param {HTMLElement} element The pinned bar element
 */
export function showPinnedBar(element) {
  if (!element) return;
  element.style.display = 'flex';
  element.style.transform = 'translateY(0)';
}

/**
 * Hides the pinned bar and collapses its layout box cleanly.
 * @param {HTMLElement} element The pinned bar element
 */
export function hidePinnedBar(element) {
  if (!element) return;
  element.style.display = 'none';
}

/**
 * Checks if the limit of pinned messages has been reached.
 * @param {Array} pinnedMessages Current pinned messages
 * @returns {boolean}
 */
export function isPinLimitReached(pinnedMessages) {
  return pinnedMessages && pinnedMessages.length >= MAX_PINNED;
}

/**
 * Adds a message ID to the pinned list.
 * @param {Array} pinnedMessages Current list
 * @param {string} messageId The message ID to pin
 * @returns {Array} Updated array or throws error
 */
export function addPinnedMessage(pinnedMessages, messageId) {
  const current = pinnedMessages || [];
  if (current.includes(messageId)) return current;
  if (isPinLimitReached(current)) {
    throw new Error(`Maximum of ${MAX_PINNED} pinned messages reached.`);
  }
  return [...current, messageId];
}

/**
 * Removes a message ID from the pinned list.
 * @param {Array} pinnedMessages Current list
 * @param {string} messageId The message ID to unpin
 * @returns {Array} Updated array
 */
export function removePinnedMessage(pinnedMessages, messageId) {
  const current = pinnedMessages || [];
  return current.filter(id => id !== messageId);
}

/**
 * Cycles to the next/prev pinned message index.
 * @param {Array} pinnedMessages Array of messages
 * @param {number} currentIndex Current index
 * @param {number} direction 1 for next, -1 for prev
 * @returns {number} The new index
 */
export function cyclePinnedMessage(pinnedMessages, currentIndex, direction) {
  if (!pinnedMessages || pinnedMessages.length <= 1) return 0;
  const len = pinnedMessages.length;
  return (currentIndex + direction % len + len) % len;
}

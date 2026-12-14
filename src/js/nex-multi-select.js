/**
 * NEXCHAT WhatsApp-Style Multi-Selection Delete Engine
 * Supports live incrementing counters (1, 2, 3, ..., 5, 6, 7...) and batch deletion across:
 * 1. Direct & Group Chat Messages (#messages-area)
 * 2. Chat & Group Conversations (#contactList)
 * Cleanly resets selection state after every delete so sequential deletions never lock up.
 * Strictly zero Unicode emojis (FontAwesome icons only).
 */

const selectedMessageMap = new Map(); // docId -> { docId, senderUid, isOwn, isGroup }
const selectedChatMap = new Map();    // chatId -> { chatId, type, name }

function injectSelectionStylesOnce() {
  if (typeof document === 'undefined' || document.getElementById('nexMultiSelectStyles')) return;
  const style = document.createElement('style');
  style.id = 'nexMultiSelectStyles';
  style.textContent = `
    .nex-sel-action-bar {
      position: fixed;
      top: env(safe-area-inset-top, 0px);
      left: 0;
      right: 0;
      height: 58px;
      z-index: 100500;
      background: #075e54;
      color: #ffffff;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0 14px;
      gap: 10px;
      box-shadow: 0 4px 18px rgba(0, 0, 0, 0.45);
      font-family: Inter, system-ui, sans-serif;
    }
    .nex-sel-bar-left {
      display: flex;
      align-items: center;
      gap: 14px;
      font-size: 16px;
      font-weight: 700;
    }
    .nex-sel-bar-btn {
      background: rgba(255, 255, 255, 0.14);
      border: 1px solid rgba(255, 255, 255, 0.22);
      color: #ffffff;
      border-radius: 9px;
      padding: 7px 12px;
      font-size: 12.5px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .nex-sel-bar-btn.danger {
      background: #ef4444;
      border-color: #ef4444;
    }
    .nex-sel-bar-btn.icon-only {
      width: 36px;
      height: 36px;
      padding: 0;
      border-radius: 50%;
      justify-content: center;
      background: transparent;
      border: none;
      font-size: 17px;
    }
    #contactList.nex-list-selection-active li.chat-list-item,
    #contactList.nex-list-selection-active li.chat-item {
      cursor: pointer;
      position: relative;
      padding-left: 42px !important;
      transition: background-color 0.12s ease;
    }
    #contactList li .nex-chat-sel-dot {
      display: none;
      position: absolute;
      left: 11px;
      top: 50%;
      transform: translateY(-50%);
      width: 22px;
      height: 22px;
      border-radius: 50%;
      border: 2px solid #64748b;
      background: rgba(15, 23, 42, 0.85);
      color: #ffffff;
      font-size: 11px;
      align-items: center;
      justify-content: center;
      z-index: 5;
      pointer-events: none;
    }
    #contactList.nex-list-selection-active li .nex-chat-sel-dot {
      display: inline-flex;
    }
    #contactList.nex-list-selection-active li.nex-chat-selected {
      background: rgba(0, 229, 117, 0.15) !important;
    }
    #contactList.nex-list-selection-active li.nex-chat-selected .nex-chat-sel-dot {
      background: #00e575;
      border-color: #00e575;
      color: #03140c;
    }
  `;
  document.head.appendChild(style);
}

function getCurrentUidSafe() {
  return window.myUID || window.currentUser?.uid || window.auth?.currentUser?.uid || localStorage.getItem('myUID') || '';
}

function buildSelectionBar(barId, initialCount, onClose, onSelectAll, onDelete) {
  injectSelectionStylesOnce();
  let bar = document.getElementById(barId);
  if (bar) bar.remove();

  bar = document.createElement('div');
  bar.id = barId;
  bar.className = 'nex-sel-action-bar';
  bar.innerHTML = `
    <div class="nex-sel-bar-left">
      <button type="button" class="nex-sel-bar-btn icon-only" data-sel-close aria-label="Cancel selection"><i class="fa-solid fa-arrow-left"></i></button>
      <span><span data-sel-count>${initialCount}</span> selected</span>
    </div>
    <div style="display:flex;align-items:center;gap:8px;">
      <button type="button" class="nex-sel-bar-btn" data-sel-all><i class="fa-solid fa-check-double"></i> All</button>
      <button type="button" class="nex-sel-bar-btn danger" data-sel-delete><i class="fa-solid fa-trash-can"></i> Delete (<span data-sel-del-count>${initialCount}</span>)</button>
    </div>
  `;
  document.body.appendChild(bar);
  bar.querySelector('[data-sel-close]')?.addEventListener('click', (e) => { e.stopPropagation(); onClose(); });
  bar.querySelector('[data-sel-all]')?.addEventListener('click', (e) => { e.stopPropagation(); onSelectAll(); });
  bar.querySelector('[data-sel-delete]')?.addEventListener('click', (e) => { e.stopPropagation(); onDelete(); });
  return bar;
}

function updateBarCounts(barId, count) {
  const bar = document.getElementById(barId);
  if (!bar) return;
  const c1 = bar.querySelector('[data-sel-count]');
  const c2 = bar.querySelector('[data-sel-del-count]');
  if (c1) c1.textContent = String(count);
  if (c2) c2.textContent = String(count);
}

// ============================================================================
// 1. MESSAGE & GROUP MESSAGE MULTI-SELECT
// ============================================================================

export function isMessageSelectionActive() {
  return document.body?.classList?.contains('chat-selection-active') || false;
}

export function exitMessageSelection() {
  selectedMessageMap.clear();
  document.body?.classList?.remove('chat-selection-active');
  document.getElementById('messages-area')?.classList?.remove('chat-selection-active');
  document.querySelectorAll('#messages-area .message-wrapper.is-selected, #messages-area .nex-msg-wrapper.is-selected').forEach((w) => {
    w.classList.remove('is-selected');
    const cb = w.querySelector('.msg-select-checkbox');
    if (cb) cb.checked = false;
  });
  document.getElementById('nexMsgSelectionBar')?.remove();
}

function resolveWrapperInfo(wrapper) {
  if (!wrapper) return null;
  const docId = wrapper.dataset?.docId || wrapper.dataset?.messageId || (wrapper.id ? wrapper.id.replace(/^(?:msg-wrapper-|wrapper-)/, '') : '');
  if (!docId) return null;
  const myUid = getCurrentUidSafe();
  const senderUid = wrapper.dataset?.senderUid || '';
  const isOwn = wrapper.classList.contains('sent') || (myUid && senderUid === myUid);
  const isGroup = window.currentChatType === 'group' || Boolean(document.getElementById('chatDetailView')?.classList?.contains('group-chat'));
  return { docId, senderUid, isOwn, isGroup };
}

export function syncSelectionVisuals() {
  if (!isMessageSelectionActive()) return;
  document.querySelectorAll('#messages-area .message-wrapper[data-doc-id], #messages-area .nex-msg-wrapper[data-doc-id]').forEach((w) => {
    const id = w.dataset.docId;
    const picked = selectedMessageMap.has(id);
    w.classList.toggle('is-selected', picked);
    const cb = w.querySelector('.msg-select-checkbox');
    if (cb) cb.checked = picked;
  });
  updateBarCounts('nexMsgSelectionBar', selectedMessageMap.size);
}

export function toggleMessageSelection(docId, explicitInfo = null) {
  if (!docId) return;
  const key = String(docId);
  if (selectedMessageMap.has(key)) {
    selectedMessageMap.delete(key);
  } else {
    const wrapper = document.getElementById(`msg-wrapper-${key}`) || document.querySelector(`[data-doc-id="${CSS.escape(key)}"]`)?.closest('.message-wrapper, .nex-msg-wrapper');
    const info = explicitInfo || resolveWrapperInfo(wrapper) || { docId: key, isOwn: true, isGroup: window.currentChatType === 'group' };
    selectedMessageMap.set(key, info);
  }

  if (selectedMessageMap.size === 0) {
    exitMessageSelection();
    return;
  }
  syncSelectionVisuals();
}

export function enterMessageSelection(initialDocId = '', explicitInfo = null) {
  if (isChatListSelectionActive()) exitChatListSelection();
  selectedMessageMap.clear();
  document.body?.classList?.add('chat-selection-active');
  document.getElementById('messages-area')?.classList?.add('chat-selection-active');

  buildSelectionBar(
    'nexMsgSelectionBar',
    0,
    exitMessageSelection,
    selectAllVisibleMessages,
    deleteSelectedMessages
  );

  if (initialDocId) {
    toggleMessageSelection(initialDocId, explicitInfo);
  } else {
    updateBarCounts('nexMsgSelectionBar', 0);
  }
}

export function selectAllVisibleMessages() {
  const wrappers = Array.from(document.querySelectorAll('#messages-area .message-wrapper[data-doc-id], #messages-area .nex-msg-wrapper[data-doc-id]'));
  const valid = wrappers.filter((w) => !w.classList.contains('thread-synthesis-wrapper') && !w.dataset.nexDeleting);
  const allAlreadySelected = valid.length > 0 && valid.every((w) => selectedMessageMap.has(w.dataset.docId));
  if (allAlreadySelected) {
    exitMessageSelection();
    return;
  }
  valid.forEach((w) => {
    const info = resolveWrapperInfo(w);
    if (info && info.docId) selectedMessageMap.set(info.docId, info);
  });
  syncSelectionVisuals();
}

export async function deleteSelectedMessages() {
  const items = Array.from(selectedMessageMap.values());
  if (!items.length) return;

  if (window.NexChatFileManager && typeof window.NexChatFileManager.openBatchDeleteModal === 'function') {
    window.NexChatFileManager.openBatchDeleteModal(items, () => {
      exitMessageSelection();
    });
    return;
  }

  // Fallback direct batch delete
  const mgr = window.NexChatFileManager;
  for (const item of items) {
    if (mgr && typeof mgr.executeDeleteForMe === 'function') {
      await mgr.executeDeleteForMe(item);
    } else if (typeof window.deleteMessageFromFirestore === 'function') {
      await window.deleteMessageFromFirestore(item.isGroup ? 'groupMessages' : 'messages', item.docId, false).catch(() => {});
    }
  }
  exitMessageSelection();
}

// ============================================================================
// 2. CHAT LIST & GROUP LIST MULTI-SELECT (#contactList)
// ============================================================================

export function isChatListSelectionActive() {
  return document.getElementById('contactList')?.classList?.contains('nex-list-selection-active') || false;
}

export function exitChatListSelection() {
  selectedChatMap.clear();
  const list = document.getElementById('contactList');
  list?.classList?.remove('nex-list-selection-active');
  list?.querySelectorAll('li.nex-chat-selected').forEach((li) => li.classList.remove('nex-chat-selected'));
  document.getElementById('nexListSelectionBar')?.remove();
}

function ensureContactCheckDot(li) {
  if (!li || li.querySelector('.nex-chat-sel-dot')) return;
  const dot = document.createElement('span');
  dot.className = 'nex-chat-sel-dot';
  dot.innerHTML = '<i class="fa-solid fa-check"></i>';
  li.appendChild(dot);
}

export function syncChatListSelectionVisuals() {
  const list = document.getElementById('contactList');
  if (!list || !isChatListSelectionActive()) return;
  list.querySelectorAll('li[data-chat-id]').forEach((li) => {
    ensureContactCheckDot(li);
    const id = li.dataset.chatId;
    li.classList.toggle('nex-chat-selected', selectedChatMap.has(id));
  });
  updateBarCounts('nexListSelectionBar', selectedChatMap.size);
}

export function toggleChatListSelection(chatId) {
  if (!chatId) return;
  if (chatId === 'chronex-ai') {
    window.showNotif?.('Chronex AI assistant remains pinned.', 'info', 1800);
    return;
  }
  const key = String(chatId);
  if (selectedChatMap.has(key)) {
    selectedChatMap.delete(key);
  } else {
    const li = document.querySelector(`#contactList li[data-chat-id="${CSS.escape(key)}"]`);
    const isGroup = li?.dataset?.chatType === 'group' || Boolean(li?.querySelector('.group-avatar'));
    selectedChatMap.set(key, {
      chatId: key,
      type: isGroup ? 'group' : 'direct',
      name: li?.dataset?.name || 'Chat'
    });
  }
  if (selectedChatMap.size === 0) {
    exitChatListSelection();
    return;
  }
  syncChatListSelectionVisuals();
}

export function enterChatListSelection(initialChatId = '') {
  if (isMessageSelectionActive()) exitMessageSelection();
  selectedChatMap.clear();
  const list = document.getElementById('contactList');
  if (!list) return;
  list.classList.add('nex-list-selection-active');
  list.querySelectorAll('li[data-chat-id]').forEach(ensureContactCheckDot);

  buildSelectionBar(
    'nexListSelectionBar',
    0,
    exitChatListSelection,
    selectAllVisibleChats,
    deleteSelectedChats
  );

  if (initialChatId && initialChatId !== 'chronex-ai') {
    toggleChatListSelection(initialChatId);
  } else {
    syncChatListSelectionVisuals();
  }
}

export function selectAllVisibleChats() {
  const items = Array.from(document.querySelectorAll('#contactList li[data-chat-id]'))
    .filter((li) => li.dataset.chatId && li.dataset.chatId !== 'chronex-ai');
  const allPicked = items.length > 0 && items.every((li) => selectedChatMap.has(li.dataset.chatId));
  if (allPicked) {
    exitChatListSelection();
    return;
  }
  items.forEach((li) => {
    const id = li.dataset.chatId;
    const isGroup = li.dataset?.chatType === 'group' || Boolean(li.querySelector('.group-avatar'));
    selectedChatMap.set(id, { chatId: id, type: isGroup ? 'group' : 'direct', name: li.dataset?.name || 'Chat' });
  });
  syncChatListSelectionVisuals();
}

export async function deleteSelectedChats() {
  const items = Array.from(selectedChatMap.values());
  if (!items.length) return;
  const ok = window.confirm(`Delete ${items.length} selected conversation${items.length > 1 ? 's' : ''}? This removes them from your chat list.`);
  if (!ok) return;

  const uid = getCurrentUidSafe();
  for (const item of items) {
    try {
      if (uid) {
        const localChatsKey = `nex_local_chats_${uid}`;
        const existingLocal = JSON.parse(localStorage.getItem(localChatsKey) || '[]');
        if (Array.isArray(existingLocal)) {
          localStorage.setItem(localChatsKey, JSON.stringify(existingLocal.filter((c) => c?.uid !== item.chatId)));
        }
      }
    } catch (_) {}

    if (typeof window.deleteChat === 'function') {
      await window.deleteChat(item.chatId, item.type, true).catch(() => {});
    }
  }
  exitChatListSelection();
  window.showNotif?.(`Deleted ${items.length} selected conversation${items.length > 1 ? 's' : ''}.`, 'success', 2200);
}

export function exitAllSelections() {
  if (isMessageSelectionActive()) exitMessageSelection();
  if (isChatListSelectionActive()) exitChatListSelection();
}

export function initMultiSelectHandlers() {
  if (typeof document === 'undefined' || window.__nexMultiSelectBound) return;
  window.__nexMultiSelectBound = true;

  // Capture clicks inside #messages-area while selection mode is active
  document.addEventListener('click', (ev) => {
    if (!isMessageSelectionActive()) return;
    if (ev.target?.closest?.('#nexMsgSelectionBar, #nexDeleteMessageModal, .msg-select-checkbox')) return;
    const wrapper = ev.target?.closest?.('#messages-area .message-wrapper[data-doc-id], #messages-area .nex-msg-wrapper[data-doc-id]');
    if (!wrapper) return;
    ev.preventDefault();
    ev.stopPropagation();
    const info = resolveWrapperInfo(wrapper);
    if (info?.docId) toggleMessageSelection(info.docId, info);
  }, true);

  // Capture clicks inside #contactList while chat list selection mode is active
  document.addEventListener('click', (ev) => {
    if (!isChatListSelectionActive()) return;
    if (ev.target?.closest?.('#nexListSelectionBar')) return;
    const li = ev.target?.closest?.('#contactList li[data-chat-id]');
    if (!li) return;
    ev.preventDefault();
    ev.stopPropagation();
    toggleChatListSelection(li.dataset.chatId);
  }, true);

  // Mobile long-press on chat list rows enters chat-list multi-select cleanly
  let listTimer = null;
  let startX = 0;
  let startY = 0;
  document.addEventListener('touchstart', (ev) => {
    if (isChatListSelectionActive()) return;
    const li = ev.target?.closest?.('#contactList li[data-chat-id]');
    if (!li || ev.target?.closest?.('.chat-menu-btn, button')) return;
    const t = ev.touches?.[0];
    if (t) { startX = t.clientX; startY = t.clientY; }
    listTimer = setTimeout(() => {
      if (li.dataset.chatId && li.dataset.chatId !== 'chronex-ai') {
        enterChatListSelection(li.dataset.chatId);
      }
    }, 450);
  }, { passive: true });
  document.addEventListener('touchend', () => { if (listTimer) clearTimeout(listTimer); }, { passive: true });
  document.addEventListener('touchmove', (ev) => {
    const t = ev.touches?.[0];
    if (!t || !listTimer) return;
    if (Math.hypot(t.clientX - startX, t.clientY - startY) > 12) {
      clearTimeout(listTimer);
      listTimer = null;
    }
  }, { passive: true });

  window.NexMultiSelect = {
    enterMsgSelection: enterMessageSelection,
    toggleMsgSelection: toggleMessageSelection,
    exitMsgSelection: exitMessageSelection,
    isMsgSelectionActive: isMessageSelectionActive,
    syncMsgSelectionVisuals: syncSelectionVisuals,
    deleteSelectedMessages,
    enterChatListSelection,
    toggleChatListSelection,
    exitChatListSelection,
    isChatListSelectionActive,
    syncChatListSelectionVisuals,
    deleteSelectedChats,
    exitAll: exitAllSelections
  };
}

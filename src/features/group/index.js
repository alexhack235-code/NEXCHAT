/**
 * NEXCHAT Group Chat Module — Public API
 * 
 * This is the main entry point for the group chat system.
 * It provides a clean facade over the internal modules, wiring together
 * the store, services, components, and UI rendering.
 * 
 * Usage in chat.js:
 *   import { GroupChat } from './src/features/group/index.js';
 *   
 *   // Open a group chat (replaces loadGroupMessages)
 *   await GroupChat.open(groupId, messagesContainer);
 *   
 *   // Send a message (replaces sendGroupMessage)
 *   await GroupChat.send({ text: 'Hello!' });
 *   
 *   // Load older messages on scroll
 *   await GroupChat.loadOlder();
 *   
 *   // Close when switching chats
 *   GroupChat.close();
 * 
 * @module group-chat
 */

// ============ STORE ============
import { groupStore } from './group-store.js';

// ============ SERVICES ============
import {
  openGroupChat,
  closeGroupChat,
  loadOlderMessages,
  sendMessage,
  addReaction,
  deleteMessage,
  editMessage,
  getUserProfile
} from './group-message-service.js';

import { doc, getDoc, onSnapshot } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-firestore.js';

import {
  createGroup,
  getGroup,
  updateGroupInfo,
  setGroupAnnouncement,
  setGroupTopic,
  getGroupAnnouncementText,
  getGroupTopicText,
  deleteGroup,
  addMembers,
  removeMember,
  leaveGroup,
  getGroupMembers,
  promoteToModerator,
  promoteToAdmin,
  demoteToMember,
  setSlowMode,
  setDisappearingMessages,
  setGroupWhoCanSend,
  setGroupWhoCanAdd,
  setGroupWhoCanEdit,
  setGroupAntiSpam,
  setGroupContactPrivacy,
  setGroupAdvancedControls,
  muteMember,
  unmuteMember,
  isMemberMuted,
  submitJoinRequest,
  getPendingJoinRequests,
  acceptJoinRequest,
  declineJoinRequest,
  pinMessage,
  unpinMessage,
  regenerateInviteLink
} from './group-service.js';

// ============ CACHE ============
import { initCache, pruneOldMessages, cacheGroup } from './group-cache.js';

// ============ PERMISSIONS ============
import { getUserRole, hasPermission, PERMISSIONS, checkSlowMode, canSendMessage, getRoleLabel, getRoleBadgeColor } from './group-permissions.js';

// ============ COMPONENTS ============
import { VirtualScroller } from './components/virtual-scroller.js';
import {
  renderMessageBubble,
  updateMessageBubbleTick,
  renderSystemMessage,
  cleanupPollListenersInElement,
  cleanupDisconnectedPollListeners,
  cleanupAllPollListeners,
  cleanupExpiredMessageTimersInElement,
  cleanupAllExpiredMessageTimers,
  cleanupBubbleTimersInElement
} from './components/message-bubble.js';
import { insertDateSeparators, createDateSeparator } from './components/date-separator.js';
import { insertUnreadDivider, createUnreadDivider } from './components/unread-divider.js';
import { createReactionPicker, showReactionPicker, hideReactionPicker, renderReactionsRow } from './components/message-reactions.js';
import { showReplyPreview, hideReplyPreview, createQuotedBlock, getReplyPayload, isReplying, getCurrentReplyTarget } from './components/message-reply.js';
import { createTickElement, getTickState, createReadObserver, batchMarkAsRead, showReadByModal } from './components/read-receipts.js';
import { createPinnedBar, updatePinnedBar, showPinnedBar, hidePinnedBar } from './components/pinned-messages.js';
import { createPoll, votePoll, closePoll, renderPoll, showPollModal } from './components/poll-component.js';
import { createMentionAutocomplete, parseMentions, highlightMentions } from './components/mention-autocomplete.js';
import { createTypingIndicator, createTypingBroadcaster } from './components/typing-indicator.js';
import { showInviteModal, generateInviteLink } from './components/invite-qr.js';
import { createGroupCallButton, showGroupCallModal } from './components/group-call-button.js';
import { db, auth } from '../../../firebase-config.js';
import { broadcastTyping } from '../../js/presence.js';

// ============ INTERNAL STATE ============
let _scroller = null;
let _readObserver = null;
let _mentionAutocomplete = null;
let _typingIndicator = null;
let _typingBroadcaster = null;
let _pinnedBar = null;
let _container = null;
let _inputElement = null;
let _boundInputElement = null;
let _onInputTypingHandler = null;
let _groupMetaUnsubscribe = null;
let _groupOpenSeq = 0;
let _isOpen = false;
let _initialized = false;
let _storeUnsubs = [];
let _slowModePillInterval = null;
let _composerResizeObserver = null;
let _composerViewportResizeHandler = null;
let _composerUnreadCount = 0;
let _lastKnownMsgIds = new Set();
const _dismissedAnnouncements = new Set();
const _pinnedFallbackCache = new Map();
let _inGroupSearchQuery = '';
let _inGroupSearchMatches = [];
let _inGroupSearchIdx = -1;

function _reactionsSig(reactions) {
  if (!reactions) return '';
  if (Array.isArray(reactions)) {
    const len = reactions.length;
    if (len === 0) return '';
    let out = String(len);
    for (let i = 0; i < len; i++) {
      const r = reactions[i];
      if (!r) continue;
      if (typeof r === 'string') {
        out += '|' + r;
      } else {
        const em = r.emoji || r.key || r.reaction || '';
        if (Array.isArray(r.uids)) {
          out += '|' + em + ':' + r.uids.length;
          for (let j = 0; j < r.uids.length; j++) out += ':' + r.uids[j];
        } else {
          out += '|' + em + ':' + (r.uid || '');
        }
      }
    }
    return out;
  }
  if (typeof reactions === 'object') {
    const keys = Object.keys(reactions);
    if (keys.length === 0) return '';
    let out = String(keys.length);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const v = reactions[k];
      if (Array.isArray(v)) {
        out += '|' + k + ':' + v.length;
        for (let j = 0; j < v.length; j++) out += ':' + v[j];
      } else {
        out += '|' + k + ':' + String(v || '');
      }
    }
    return out;
  }
  return '';
}

function _attachmentSig(att) {
  if (!att) return '';
  if (typeof att !== 'object') return String(att);
  const pd = att.pollData;
  const pollPart = pd
    ? `${pd.question || ''}:${pd.totalVotes || 0}:${pd.closed ? 1 : 0}:${Array.isArray(pd.options) ? pd.options.length : 0}`
    : '';
  return `${att.downloadURL || att.url || att.fileUrl || att.imageUrl || ''}|${att.fileName || ''}|${att.fileType || att.mimeType || ''}|${att.fileSize || 0}|${att.isUploading ? 1 : 0}|${att.uploadProgress || 0}|${att.isSticker ? 1 : 0}|${att.isGif ? 1 : 0}|${att.altText || att.alt || ''}|${att.transcript || ''}|${att.viewOnceType || ''}|${att.viewOnceOpened ? 1 : 0}|${pollPart}`;
}

function _pollSig(item) {
  if (!item.isPoll && !item.pollId && !item.poll) return '';
  const p = item.poll;
  if (!p || typeof p !== 'object') return `${item.isPoll ? 1 : 0}|${item.pollId || ''}`;
  let optSig = '';
  if (Array.isArray(p.options)) {
    for (let i = 0; i < p.options.length; i++) {
      const o = p.options[i];
      const vc = typeof o?.votes === 'number' ? o.votes : (Array.isArray(o?.voters) ? o.voters.length : 0);
      optSig += `,${o?.text || ''}:${vc}`;
    }
  }
  return `${item.isPoll ? 1 : 0}|${item.pollId || ''}|${p.question || ''}|${p.totalVotes ?? ''}|${p.closed ? 1 : 0}|${optSig}`;
}

function _computeFeedSig(messages) {
  if (!Array.isArray(messages) || messages.length === 0) return 'empty';
  let sig = String(messages.length);
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (!m) continue;
    const reactions = _reactionsSig(m.reactions);
    const attachment = _attachmentSig(m.attachment);
    const poll = _pollSig(m);
    const readLen = Array.isArray(m.readBy)
      ? m.readBy.length
      : (m.readBy && typeof m.readBy === 'object' ? Object.keys(m.readBy).length : 0);
    sig += `;${m.id || m.clientMsgId || i}|${m.senderId || m.from || ''}|${m.text || ''}|${m.message || ''}|${m.edited ? 1 : 0}|${m.isDeleted ? 1 : 0}|${m.deletedForEveryone ? 1 : 0}|${m.status || ''}|${readLen}|${reactions}|${attachment}|${poll}`;
  }
  return sig;
}

/**
 * Initialize the group chat system
 * Call once on app startup.
 */
async function init() {
  if (_initialized) return;
  
  try {
    await initCache();
    // Prune old cached messages on startup
    pruneOldMessages(30).catch(() => {});
    _initialized = true;
    console.log('[GroupChat] Module initialized');
  } catch (err) {
    console.warn('[GroupChat] Init warning:', err);
    _initialized = true; // Continue even if cache fails
  }
}

/**
 * Open a group chat — the main entry point
 * Replaces loadGroupMessages() from chat.js.
 * 
 * @param {string} groupId - The Firestore group document ID
 * @param {HTMLElement} messagesContainer - The #messages-area element
 * @param {Object} [options]
 * @param {HTMLTextAreaElement} [options.inputElement] - The message input textarea
 * @param {HTMLElement} [options.pinnedBarContainer] - Container for pinned messages bar
 * @param {HTMLElement} [options.typingContainer] - Container for typing indicator
 * @param {string} [options.currentUid] - Current user's UID
 * @param {Function} [options.onNotify] - (message, type) => void — notification callback
 */
async function open(groupId, messagesContainer, options = {}) {
  const seq = ++_groupOpenSeq;
  if (!groupId || !messagesContainer) return;
  if (!_initialized) await init();
  if (seq !== _groupOpenSeq) return;

  // Clean up previous session without invalidating this open() sequence
  _cleanupActiveSession();
  _isOpen = true;

  _container = messagesContainer;
  _inputElement = options.inputElement;

  const currentUid = options.currentUid || (await _getCurrentUid());
  if (seq !== _groupOpenSeq) return;

  const onNotify = options.onNotify || ((msg, type) => {
    if (typeof window !== 'undefined' && typeof window.showNotif === 'function') {
      window.showNotif(msg, type);
    }
  });

  // Pre-seed store with cached messages for 0ms instant mount
  const rawInitialCached = (typeof window !== 'undefined' && typeof window.getCachedGroupChatMessages === 'function' ? window.getCachedGroupChatMessages(groupId) : null);
  const initialCached = Array.isArray(rawInitialCached) && rawInitialCached.length > 0 ? rawInitialCached : null;
  if (initialCached) {
    groupStore.setState({
      currentGroupId: groupId,
      messages: initialCached,
      isLoadingMessages: false
    });
  }

  let _lastFirstMsgId = initialCached?.[0]?.id || null;
  let _lastMsgCount = initialCached?.length || 0;
  let _lastRenderedFeedSig = null;
  let _isFetchingOlder = false;
  let _prependHandledInSub = false;

  // Initialize virtual scroller (reset any prior chat scroll offset before mounting)
  if (messagesContainer) {
    messagesContainer.scrollTop = 0;
  }
  _scroller = new VirtualScroller(messagesContainer, {
    estimatedItemHeight: 80,
    overscan: 5,
    renderItem: (item, element, index) => {
      _renderItem(item, element, currentUid, options);
    },
    onRemoveItem: (element) => {
      cleanupPollListenersInElement(element);
      cleanupExpiredMessageTimersInElement(element);
      cleanupBubbleTimersInElement(element);
      if (_readObserver && element) {
        try { _readObserver.unobserve(element); } catch (_) {}
      }
    },
    onLoadMore: async () => {
      const state = groupStore.getState();
      if (state.hasOlderMessages && !state.isLoadingOlder) {
        _isFetchingOlder = true;
        _prependHandledInSub = false;
        try {
          const older = await loadOlderMessages();
          if (seq !== _groupOpenSeq) return;
          if (older.length > 0 && !_prependHandledInSub && _scroller) {
            const currentMsgs = groupStore.getState().messages;
            _lastFirstMsgId = currentMsgs?.[0]?.id || null;
            _lastMsgCount = currentMsgs?.length || 0;
            _lastRenderedFeedSig = _computeFeedSig(currentMsgs);
            const processed = _processMessages(currentMsgs, currentUid);
            _scroller.prependItems(processed, { replace: true });
          }
        } finally {
          _isFetchingOlder = false;
          _prependHandledInSub = false;
          _scroller?.finishLoadMore();
        }
      } else {
        _scroller?.finishLoadMore();
      }
    },
    onBottomReached: () => {
      // Mark visible messages as read
    }
  });

  if (initialCached) {
    _lastKnownMsgIds = new Set(initialCached.map(m => m && m.id).filter(Boolean));
    const processed = _processMessages(initialCached, currentUid);
    _lastRenderedFeedSig = _computeFeedSig(initialCached);
    _scroller.setItems(processed);
  } else {
    _lastKnownMsgIds = new Set();
  }
  _composerUnreadCount = 0;
  _bindGroupScrollAnchoring(messagesContainer);

  _scroller._onBottomReached = () => {
    if (_composerUnreadCount !== 0) {
      _composerUnreadCount = 0;
      _syncGroupScrollFabBadge();
    }
  };

  // Initialize read receipt observer (debounced batched Firestore commits)
  _readObserver = createReadObserver(messagesContainer, async (messageIds) => {
    if (seq !== _groupOpenSeq) return;
    try {
      const ids = Array.isArray(messageIds) ? messageIds : [messageIds];
      if (ids.length > 0) await batchMarkAsRead(ids, currentUid, db);
    } catch (e) {
      // Silent fail for read receipts
    }
  });

  // Initialize mention autocomplete
  if (_inputElement) {
    _mentionAutocomplete = createMentionAutocomplete(_inputElement, {
      getMembers: () => {
        const members = groupStore.getState().members;
        if (!members) return [];
        return Array.from(members.values()).filter(m => m.uid !== currentUid);
      }
    });
  }

  // Initialize typing indicator
  if (options.typingContainer) {
    _typingIndicator = createTypingIndicator(options.typingContainer);
  }

  // Initialize typing broadcaster with tracked listener so close() cleanly removes it
  if (_inputElement) {
    _typingBroadcaster = createTypingBroadcaster(
      () => {
        try { broadcastTyping(true); } catch (e) {}
      },
      () => {
        try { broadcastTyping(false); } catch (e) {}
      }
    );

    _boundInputElement = _inputElement;
    _onInputTypingHandler = () => _typingBroadcaster?.handleInput();
    _boundInputElement.addEventListener('input', _onInputTypingHandler);
  }

  // Bind group header pills + announcement controls once
  _bindGroupHeaderControls(onNotify);

  // Subscribe to store changes
  const msgSub = groupStore.subscribe('messages', (messages) => {
    if (seq !== _groupOpenSeq) return;
    if (_scroller && messages) {
      const nextFeedSig = _computeFeedSig(messages);
      if (nextFeedSig === _lastRenderedFeedSig) {
        return;
      }
      _lastRenderedFeedSig = nextFeedSig;

      const nextFirstId = messages[0]?.id || null;
      const isPrependedBatch = Boolean(
        _lastFirstMsgId &&
        nextFirstId &&
        nextFirstId !== _lastFirstMsgId &&
        messages.length > _lastMsgCount &&
        messages.some((m, idx) => idx > 0 && m?.id === _lastFirstMsgId)
      );
      _lastFirstMsgId = nextFirstId;
      _lastMsgCount = messages.length;

      const processed = _processMessages(messages, currentUid);
      if (isPrependedBatch) {
        if (_isFetchingOlder) _prependHandledInSub = true;
        _scroller.prependItems(processed, { replace: true });
      } else {
        const wasAtBottom = _scroller.isNearBottom();
        let addedUnread = 0;
        if (!wasAtBottom && _lastKnownMsgIds.size > 0) {
          for (let i = 0; i < messages.length; i++) {
            const m = messages[i];
            if (!m || !m.id) continue;
            if (!_lastKnownMsgIds.has(m.id)) {
              const sId = m.senderId || m.from || '';
              const isMine = currentUid && (sId === currentUid || (typeof window !== 'undefined' && window.isSameSupabaseUid && window.isSameSupabaseUid(sId, currentUid)));
              if (!isMine && !m.isSystem && m.type !== 'system') {
                addedUnread++;
              }
            }
          }
        }
        _scroller.setItems(processed);
        if (wasAtBottom) {
          _composerUnreadCount = 0;
        } else if (addedUnread > 0) {
          _composerUnreadCount += addedUnread;
        }
        _syncGroupScrollFabBadge();
      }
      _lastKnownMsgIds = new Set(messages.map(m => m && m.id).filter(Boolean));
      requestAnimationFrame(() => cleanupDisconnectedPollListeners());
    }
    const pinned = groupStore.getState().pinnedMessages;
    if (pinned && pinned.length > 0) {
      _updatePinnedBar(pinned, options);
    }
  });
  _storeUnsubs.push(msgSub);

  _storeUnsubs.push(groupStore.subscribe('members', (members) => {
    if (seq !== _groupOpenSeq) return;
    if (!_scroller || !_scroller._rendered || !members || members.size === 0) return;
    _scroller._rendered.querySelectorAll('.nex-msg-wrapper[data-sender-id]').forEach((wrapper) => {
      const uid = wrapper.dataset.senderId;
      const profile = uid ? members.get(uid) : null;
      if (!profile) return;
      const name = profile.displayName || profile.username;
      const handle = profile.username ? `@${String(profile.username).replace(/^@/, '')}` : '';
      const nameEl = wrapper.querySelector('.nex-msg-sender-name');
      if (nameEl && name) {
        const desired = `~ ${String(name).trim().replace(/^~\s*/, '')}`;
        if (nameEl.textContent !== desired) nameEl.textContent = desired;
      }
      const phoneEl = wrapper.querySelector('.nex-msg-sender-phone');
      if (phoneEl && handle && phoneEl.textContent !== handle) {
        phoneEl.textContent = handle;
      }
      if (profile.avatar && profile.avatar !== 'favicon.png' && profile.avatar !== 'logo.jpg' && profile.avatar !== 'default-avatar.png') {
        const avatarWrap = wrapper.querySelector('.nex-msg-avatar-wrap');
        if (avatarWrap && avatarWrap.style.visibility !== 'hidden') {
          let img = avatarWrap.querySelector('img.nex-msg-avatar');
          const fallback = avatarWrap.querySelector('.nex-msg-avatar-fallback');
          if (img) {
            if (img.getAttribute('src') !== profile.avatar) img.src = profile.avatar;
            img.style.display = '';
            if (fallback) fallback.style.display = 'none';
          } else if (fallback) {
            img = document.createElement('img');
            img.className = 'nex-msg-avatar';
            img.loading = 'lazy';
            img.decoding = 'async';
            img.width = 30;
            img.height = 30;
            img.alt = name || 'User';
            img.src = profile.avatar;
            img.onerror = function() {
              this.style.display = 'none';
              fallback.style.display = 'flex';
            };
            fallback.style.display = 'none';
            avatarWrap.insertBefore(img, fallback);
          }
        }
      }
      if (profile.isVerified || profile.verificationBadge) {
        const verKey = profile.verificationBadge || 'TIER_PRO';
        const tier = (typeof window !== 'undefined' && window.NexVerificationCatalog?.getVerificationTier)
          ? window.NexVerificationCatalog.getVerificationTier(verKey)
          : { icon: 'fa-circle-check', color: '#1d9bf0', title: 'Verified' };
        if (tier) {
          const senderLeft = wrapper.querySelector('.nex-msg-sender-left');
          if (senderLeft && !senderLeft.querySelector('.nex-msg-verify-icon')) {
            const verBadge = document.createElement('span');
            verBadge.className = 'nex-msg-verify-icon';
            verBadge.title = tier.title || 'Verified NEX User';
            verBadge.style.color = tier.color;
            verBadge.innerHTML = `<i class="fa-solid ${tier.icon}"></i>`;
            senderLeft.appendChild(verBadge);
          }
          const avWrap = wrapper.querySelector('.nex-msg-avatar-wrap');
          if (avWrap && avWrap.style.visibility !== 'hidden' && !avWrap.querySelector('.nex-msg-avatar-verify-badge')) {
            const avBadge = document.createElement('span');
            avBadge.className = 'nex-msg-avatar-verify-badge';
            avBadge.style.color = tier.color;
            avBadge.style.borderColor = tier.color;
            avBadge.title = tier.title || 'Verified';
            avBadge.innerHTML = `<i class="fa-solid ${tier.icon}"></i>`;
            avWrap.appendChild(avBadge);
          }
        }
      }
    });
    const currentGroup = groupStore.getState().currentGroup;
    if (currentGroup) {
      _syncGroupMetaPills(currentGroup, currentUid);
    }
  }));

  _storeUnsubs.push(groupStore.subscribe('typingUsers', (typingUsers) => {
    if (seq !== _groupOpenSeq || !_typingIndicator || !typingUsers) return;
    const members = groupStore.getState().members;
    const typers = typingUsers
      .filter((uid) => {
        if (!uid) return false;
        if (uid === currentUid) return false;
        if (typeof window !== 'undefined' && window.isSameSupabaseUid && window.isSameSupabaseUid(uid, currentUid)) return false;
        return true;
      })
      .map((uid) => {
        const profile = members?.get(uid);
        return {
          uid,
          username: profile?.displayName || profile?.username || 'Someone',
          avatar: profile?.avatar || ''
        };
      });
    _typingIndicator.update(typers);
  }));

  _storeUnsubs.push(groupStore.subscribe('pinnedMessages', (pinned) => {
    if (seq !== _groupOpenSeq) return;
    if (pinned && pinned.length > 0) {
      _updatePinnedBar(pinned, options);
    } else {
      _hidePinnedMessageHost();
    }
  }));

  _storeUnsubs.push(groupStore.subscribe('currentGroup', (group) => {
    if (seq !== _groupOpenSeq || !group || group.id !== groupId) return;
    _syncGroupMetaPills(group, currentUid);
    _syncGroupAnnouncementBar(group, currentUid);
  }));

  _storeUnsubs.push(groupStore.subscribe('slowModeCooldownEnd', () => {
    if (seq !== _groupOpenSeq) return;
    const group = groupStore.getState().currentGroup;
    if (group) _syncGroupMetaPills(group, currentUid);
  }));

  // Bridge external multi-typer events (e.g. from presence.js / chat.js) cleanly into typing-indicator.js
  if (typeof window !== 'undefined') {
    const onExternalTyping = (ev) => {
      if (seq !== _groupOpenSeq || !_typingIndicator) return;
      const detail = ev?.detail || {};
      if (detail.groupId && detail.groupId !== groupId) return;
      const typers = Array.isArray(detail.typers) ? detail.typers : [];
      _typingIndicator.update(typers);
    };
    window.addEventListener('nex:group-typing-update', onExternalTyping);
    _storeUnsubs.push(() => window.removeEventListener('nex:group-typing-update', onExternalTyping));
  }

  // Load group chat messages and metadata concurrently
  try {
    const [, group] = await Promise.all([
      openGroupChat(groupId),
      getGroup(groupId)
    ]);
    if (seq !== _groupOpenSeq || groupStore.getState().currentGroupId !== groupId) return;

    if (group) {
      const normalizedGroup = { id: groupId, ...group };
      groupStore.setState({
        currentGroup: normalizedGroup,
        pinnedMessages: normalizedGroup.settings?.pinnedMessages || normalizedGroup.pinnedMessages || []
      });
      _syncGroupMetaPills(normalizedGroup, currentUid);
      _syncGroupAnnouncementBar(normalizedGroup, currentUid);
    }
  } catch (e) {
    if (seq !== _groupOpenSeq) return;
    console.warn('[GroupChat] Failed to load group metadata:', e);
  }

  if (seq !== _groupOpenSeq || groupStore.getState().currentGroupId !== groupId) return;

  // Ensure empty-group encryption notice still mounts once if initial fetch failed before setting messages
  if (_lastRenderedFeedSig === null && _scroller) {
    const curMsgs = groupStore.getState().messages || [];
    _lastRenderedFeedSig = _computeFeedSig(curMsgs);
    _scroller.setItems(_processMessages(curMsgs, currentUid));
  }

  // Live listener for group metadata (announcement, topic, slowmode, whoCanSend, pinnedMessages, member count)
  try {
    _groupMetaUnsubscribe = onSnapshot(doc(db, 'groups', groupId), (snap) => {
      if (seq !== _groupOpenSeq || groupStore.getState().currentGroupId !== groupId || !snap.exists()) return;
      const freshGroup = { id: snap.id, ...snap.data() };
      cacheGroup(freshGroup).catch(() => {});
      groupStore.setState({
        currentGroup: freshGroup,
        pinnedMessages: freshGroup.settings?.pinnedMessages || freshGroup.pinnedMessages || []
      });
      if (typeof window !== 'undefined') {
        window._currentGroupData = freshGroup;
        window._currentGroupId = groupId;
        if (typeof window.applyGroupChatRestrictions === 'function') {
          try { window.applyGroupChatRestrictions(freshGroup, groupId); } catch (_) {}
        }
        window.dispatchEvent(new CustomEvent('nex:group-meta-updated', { detail: { groupId, group: freshGroup } }));
      }
    }, (err) => {
      console.warn('[GroupChat] Group metadata listener notice:', err?.message || err);
    });
  } catch (_) {}

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('nex:group-chat-opened', { detail: { groupId } }));
    if (typeof window.syncComposerIconsState === 'function') {
      try { window.syncComposerIconsState(); } catch (_) {}
    }
  }

  // Ensure initial scroll restores lastReadMessageId / scrollOffset if user scrolled up previously, else settle at bottom
  const savedGrpScroll = (typeof window !== 'undefined' && typeof window.getChatScrollStateSync === 'function')
    ? window.getChatScrollStateSync(groupId)
    : null;
  if (_scroller) {
    requestAnimationFrame(() => {
      if (seq !== _groupOpenSeq || !_scroller) return;
      if (savedGrpScroll && !savedGrpScroll.atBottom && (savedGrpScroll.lastReadMessageId || savedGrpScroll.scrollOffset > 0)) {
        if (savedGrpScroll.lastReadMessageId) {
          _scroller.scrollToItem(savedGrpScroll.lastReadMessageId, 'auto');
        }
        if (savedGrpScroll.scrollOffset > 0 && messagesContainer) {
          messagesContainer.scrollTop = Math.min(savedGrpScroll.scrollOffset, Math.max(0, messagesContainer.scrollHeight - messagesContainer.clientHeight));
          _scroller._scrollTop = messagesContainer.scrollTop;
          _scroller._isNearBottom = false;
          _scroller._syncScrollToBottomButton?.();
        }
      } else if (!_scroller._hasInitialScroll && _scroller.isNearBottom()) {
        _scroller.scrollToBottom(false);
      }
    });
  }

  // Trigger Auto-Translate on load for Group Chat
  try {
    if (typeof window !== 'undefined' && window.CyberFeatures && window.CyberFeatures.translator) {
      window.CyberFeatures.translator.onChatLoaded(groupId, true);
    }
  } catch (_) {}
}

/**
 * Send a group message
 * Replaces sendGroupMessage() from chat.js.
 * 
 * @param {Object} params
 * @param {string} params.text
 * @param {Object} [params.attachment]
 * @returns {Promise<string>} Message ID
 */
async function send(params = {}) {
  // Include reply data if replying
  if (isReplying()) {
    const replyTarget = getCurrentReplyTarget();
    if (replyTarget) {
      params.replyTo = getReplyPayload(replyTarget);
    }
  }

  // Ensure groupId is passed
  if (!params.groupId) {
    params.groupId = groupStore.getState().currentGroupId;
  }

  const msgId = await sendMessage(params);
  hideReplyPreview();

  requestAnimationFrame(() => {
    _scroller?.scrollToBottom(true);
  });

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('nex:group-message-sent', {
      detail: { groupId: params.groupId, messageId: msgId }
    }));
  }

  return msgId;
}

/**
 * Create a quick poll in the active group (respecting whoCanSend / mute status).
 * @param {string} question
 * @param {string[]} options
 * @param {string|null} [targetGroupId=null]
 * @returns {Promise<{ pollId: string, messageId: string }>}
 */
async function createQuickPoll(question, options, targetGroupId = null) {
  const state = groupStore.getState();
  const groupId = targetGroupId || state.currentGroupId || (typeof window !== 'undefined' ? window.currentChatUser : null);
  const currentUid = auth.currentUser?.uid || (typeof window !== 'undefined' ? window.myUID : '') || '';

  if (!groupId || !currentUid) {
    throw new Error('Open a group chat to create a poll');
  }

  let groupData = state.currentGroup;
  if (!groupData || groupData.id !== groupId) {
    groupData = await getGroup(groupId);
  }
  if (groupData && !canSendMessage(groupData, currentUid)) {
    throw new Error('Only group admins can create polls here');
  }

  const res = await createPoll(db, groupId, currentUid, question, options);
  requestAnimationFrame(() => {
    _scroller?.scrollToBottom(true);
  });
  return res;
}

/**
 * Open the Quick Poll creation modal wired to createQuickPoll.
 * @param {Function} [onCreated]
 */
function openQuickPollModal(onCreated) {
  return showPollModal(async (question, options) => {
    const res = await createQuickPoll(question, options);
    if (typeof window !== 'undefined' && typeof window.showNotif === 'function') {
      window.showNotif('Poll created!', 'success', 1800);
    }
    if (typeof onCreated === 'function') onCreated(res);
    return res;
  });
}

/**
 * Load older messages (pagination)
 * @returns {Promise<Array>}
 */
async function loadOlder() {
  return loadOlderMessages();
}

function _cleanupActiveSession() {
  try {
    const activeGid = groupStore.getState()?.currentGroupId;
    if (activeGid && _container && typeof window !== 'undefined' && typeof window.saveChatScrollStateSync === 'function') {
      const distFromBottom = Math.max(0, _container.scrollHeight - _container.scrollTop - _container.clientHeight);
      const visibleEls = Array.from(_container.querySelectorAll('.nex-vs-item[data-vs-id]'));
      const cRect = _container.getBoundingClientRect();
      let lastVisibleId = '';
      for (let i = visibleEls.length - 1; i >= 0; i--) {
        const r = visibleEls[i].getBoundingClientRect();
        if (r.top <= cRect.bottom + 8) {
          lastVisibleId = visibleEls[i].dataset.vsId || '';
          break;
        }
      }
      window.saveChatScrollStateSync(activeGid, {
        lastReadMessageId: lastVisibleId,
        scrollOffset: _container.scrollTop || 0,
        distFromBottom,
        atBottom: distFromBottom <= 80
      });
    }
  } catch (_) {}
  _isOpen = false;
  cleanupAllPollListeners();
  cleanupAllExpiredMessageTimers();
  closeGroupChat();

  if (_slowModePillInterval) {
    clearInterval(_slowModePillInterval);
    _slowModePillInterval = null;
  }

  _unbindGroupScrollAnchoring();
  _composerUnreadCount = 0;
  _lastKnownMsgIds.clear();

  if (_groupMetaUnsubscribe) {
    try { _groupMetaUnsubscribe(); } catch (_) {}
    _groupMetaUnsubscribe = null;
  }

  if (_boundInputElement && _onInputTypingHandler) {
    try { _boundInputElement.removeEventListener('input', _onInputTypingHandler); } catch (_) {}
  }
  _boundInputElement = null;
  _onInputTypingHandler = null;

  if (_scroller) {
    _scroller.destroy();
    _scroller = null;
  }

  if (_readObserver) {
    _readObserver.disconnect();
    _readObserver = null;
  }

  if (_mentionAutocomplete) {
    _mentionAutocomplete.destroy();
    _mentionAutocomplete = null;
  }

  if (_typingIndicator) {
    _typingIndicator.destroy();
    _typingIndicator = null;
  }

  if (_typingBroadcaster) {
    _typingBroadcaster.destroy();
    _typingBroadcaster = null;
  }

  if (_pinnedBar) {
    hidePinnedBar(_pinnedBar);
    _pinnedBar.remove();
    _pinnedBar = null;
  }
  _hidePinnedMessageHost();
  _hideGroupHeaderBars();

  _container = null;
  _inputElement = null;

  if (Array.isArray(_storeUnsubs)) {
    _storeUnsubs.forEach(u => { try { u(); } catch (_) {} });
    _storeUnsubs = [];
  }

  groupStore.resetState();
}

/**
 * Close the group chat — clean up everything and invalidate in-flight opens
 */
function close() {
  _groupOpenSeq++;
  _cleanupActiveSession();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('nex:group-chat-closed'));
    if (typeof window.syncComposerIconsState === 'function') {
      try { window.syncComposerIconsState(); } catch (_) {}
    }
  }
}

// ============ INTERNAL HELPERS ============

/**
 * Process raw messages into renderable items with date separators and unread dividers
 * @param {Array} messages
 * @param {string} currentUid
 * @returns {Array}
 */
function _processMessages(messages, currentUid) {
  if (!messages || messages.length === 0) {
    return [{
      id: 'system_enc_notice',
      type: 'system',
      text: 'Security encryption verified: Messages and calls are end-to-end encrypted.'
    }];
  }

  // 1. Tag consecutive messages within 3-minute threshold (180,000ms)
  const CONSECUTIVE_THRESHOLD_MS = 180000;
  for (let i = 0; i < messages.length; i++) {
    const current = messages[i];
    const prev = i > 0 ? messages[i - 1] : null;

    const prevSender = prev ? (prev.senderId || prev.from || '') : '';
    const curSender = current ? (current.senderId || current.from || '') : '';
    if (
      prev &&
      !prev.type &&
      !prev.isSystem &&
      prevSender &&
      curSender &&
      prevSender === curSender
    ) {
      const curTime = current.timestamp?.toMillis ? current.timestamp.toMillis() : (current.timestamp?.toDate ? current.timestamp.toDate().getTime() : (current.timestamp instanceof Date ? current.timestamp.getTime() : (typeof current.timestamp === 'number' ? current.timestamp : 0)));
      const prevTime = prev.timestamp?.toMillis ? prev.timestamp.toMillis() : (prev.timestamp?.toDate ? prev.timestamp.toDate().getTime() : (prev.timestamp instanceof Date ? prev.timestamp.getTime() : (typeof prev.timestamp === 'number' ? prev.timestamp : 0)));
      const timeDiff = Math.abs(curTime - prevTime);

      if (timeDiff < CONSECUTIVE_THRESHOLD_MS) {
        current.isConsecutive = true;
        current.hideSenderHeader = true;
        current.hideAvatar = true;
      } else {
        current.isConsecutive = false;
        current.hideSenderHeader = false;
        current.hideAvatar = false;
      }
    } else {
      current.isConsecutive = false;
      current.hideSenderHeader = false;
      current.hideAvatar = false;
    }
  }

  // 2. Insert date separators
  let processed = insertDateSeparators(messages);

  // 3. Insert unread divider
  processed = insertUnreadDivider(processed, currentUid);

  // 4. Prepend security encryption verified banner if not already present
  if (!processed.some(p => p && (p.id === 'system_enc_notice' || (p.text && p.text.includes('Security encryption verified'))))) {
    processed.unshift({
      id: 'system_enc_notice',
      type: 'system',
      text: 'Security encryption verified: Messages and calls are end-to-end encrypted.'
    });
  }

  return processed;
}

function _computeRenderBaseSig(item) {
  if (!item) return '';
  if (item.type === 'date-separator') {
    const t = item.date?.getTime ? item.date.getTime() : String(item.date || '');
    return `date:${t}`;
  }
  if (item.type === 'unread-divider') {
    return `unread:${item.id || ''}:${item.count || 0}`;
  }
  if (item.type === 'system') {
    return `system:${item.id || ''}:${item.text || ''}`;
  }
  const reactions = _reactionsSig(item.reactions);
  const replyKey = item.replyTo ? (item.replyTo.messageId || item.replyTo.id || item.replyTo.text || '1') : '';
  const attachmentKey = _attachmentSig(item.attachment);
  const pollKey = _pollSig(item);
  return `${item.id || item.clientMsgId || ''}|${item.senderId || item.from || ''}|${item.text || ''}|${item.message || ''}|${item.edited ? '1' : '0'}|${item.isDeleted ? '1' : '0'}|${item.deletedForEveryone ? '1' : '0'}|${item.hideSenderHeader ? '1' : '0'}|${item.hideAvatar ? '1' : '0'}|${item.senderName || ''}|${item.senderAvatar || ''}|${reactions}|${replyKey}|${attachmentKey}|${pollKey}`;
}

/**
 * Render a single item (message, date separator, or unread divider)
 * @param {Object} item
 * @param {HTMLElement} element
 * @param {string} currentUid
 * @param {Object} options
 */
function _renderItem(item, element, currentUid, options = {}) {
  const baseSig = _computeRenderBaseSig(item);
  if (element._nexBaseSig === baseSig && element.firstElementChild) {
    if (item.type === 'date-separator' || item.type === 'unread-divider' || element._nexIsSystem) {
      return;
    }
    const group = groupStore.getState().currentGroup;
    const totalMembers = group?.members?.length || 1;
    if (updateMessageBubbleTick(element, item, { isOwn: !!element._nexIsOwn, totalMembers })) {
      return;
    }
  }

  cleanupPollListenersInElement(element);
  cleanupExpiredMessageTimersInElement(element);
  cleanupBubbleTimersInElement(element);
  element.innerHTML = '';
  element._nexBaseSig = baseSig;
  element._nexIsSystem = false;
  element._nexIsOwn = false;

  if (item.type === 'date-separator') {
    element.appendChild(createDateSeparator(item.date));
    return;
  }

  if (item.type === 'unread-divider') {
    element.appendChild(createUnreadDivider(item.count));
    return;
  }

  // Centered system announcements
  const isSystem = item.type === 'system' ||
    item.isSystem ||
    item.system ||
    item.from === 'system' ||
    item.from === 'GROUP_DEFENSE_BOT_ID' ||
    item.from === 'group_defense_bot' ||
    (item.text && (
      item.text.startsWith('Group Defense Bot:') ||
      item.text.includes('joined the group') ||
      item.text.includes('left the group') ||
      item.text.includes('Security encryption verified') ||
      item.text.includes('Topic updated')
    ));

  if (isSystem) {
    element._nexIsSystem = true;
    let cleanText = String(item.text || item.message || '').trim();
    cleanText = cleanText.replace(/^Group Defense Bot:\s*/i, '');
    renderSystemMessage(cleanText, element);
    return;
  }

  // Regular message
  const hasContent = !!((item.text && String(item.text).trim()) || (item.message && String(item.message).trim()) || item.attachment || item.replyTo || item.poll || item.isPoll || item.pollId || item.isDeleted || item.deletedForEveryone);
  if (!hasContent) return;
  const members = groupStore.getState().members;
  const group = groupStore.getState().currentGroup;
  const rawSenderId = item.senderId || item.from;
  let senderId = rawSenderId;
  if (senderId && members && !members.has(senderId)) {
    for (const [mUid] of members.entries()) {
      if (mUid && typeof window !== 'undefined' && window.isSameSupabaseUid && window.isSameSupabaseUid(senderId, mUid)) {
        senderId = mUid;
        break;
      }
    }
  }
  const isOwn = !!(currentUid && (
    senderId === currentUid ||
    item.from === currentUid ||
    (typeof window !== 'undefined' && window.isSameSupabaseUid && (window.isSameSupabaseUid(senderId, currentUid) || window.isSameSupabaseUid(item.from, currentUid)))
  ));
  element._nexIsOwn = isOwn;
  const senderProfile = (senderId ? members?.get(senderId) : null) || (item.from ? members?.get(item.from) : null) || { username: item.senderName || item.senderUsername || 'Member', avatar: item.senderAvatar || 'favicon.png' };
  const senderName = isOwn ? ((typeof window !== 'undefined' && window.myUsername) || item.senderName || senderProfile.displayName || senderProfile.username || 'You') : (item.senderName || senderProfile.displayName || senderProfile.username || 'Member');
  const senderUsername = item.senderUsername || senderProfile.username || senderName;
  const senderAvatar = item.senderAvatar || senderProfile.avatar || 'favicon.png';
  const senderRole = group ? getUserRole(group, senderId) : 'member';
  const totalMembers = group?.members?.length || 1;
  const resolveMember = (handleOrName, hintUids = []) => {
    const clean = String(handleOrName || '').trim().replace(/^@/, '').toLowerCase();
    const curMembers = groupStore.getState().members;
    const curGroup = groupStore.getState().currentGroup;
    if (Array.isArray(hintUids) && hintUids.length === 1 && curMembers?.has(hintUids[0])) {
      const p = curMembers.get(hintUids[0]);
      return { ...p, role: curGroup ? getUserRole(curGroup, p.uid) : 'member' };
    }
    if (curMembers && clean) {
      for (const [mUid, prof] of curMembers.entries()) {
        const h = String(prof?.username || '').replace(/^@/, '').toLowerCase();
        const d = String(prof?.displayName || '').replace(/\s+/g, '').toLowerCase();
        const dRaw = String(prof?.displayName || '').toLowerCase();
        if (h === clean || d === clean || dRaw === clean || mUid.toLowerCase() === clean) {
          return { ...prof, uid: mUid, role: curGroup ? getUserRole(curGroup, mUid) : 'member' };
        }
      }
    }
    if (typeof window !== 'undefined' && Array.isArray(window.loadedContactData) && clean) {
      const hit = window.loadedContactData.find(c => c && (String(c.username || '').replace(/^@/, '').toLowerCase() === clean || String(c.name || '').toLowerCase() === clean));
      if (hit) {
        const cUid = hit.uid || hit.id || '';
        return {
          uid: cUid,
          displayName: hit.name || hit.username || handleOrName,
          username: hit.username || handleOrName,
          avatar: hit.profilePic || hit.profilePicUrl || '',
          isVerified: !!hit.isVerified,
          verificationBadge: hit.verificationBadge || null,
          online: hit.online === true,
          lastSeen: hit.lastSeen || null,
          role: curGroup && cUid ? getUserRole(curGroup, cUid) : 'member'
        };
      }
    }
    return null;
  };

  const pinnedList = groupStore.getState().pinnedMessages || [];
  const canPinMsg = hasPermission(group, currentUid, PERMISSIONS.PIN_MESSAGE);
  const canDeleteAnyMsg = hasPermission(group, currentUid, PERMISSIONS.DELETE_ANY_MESSAGE);
  const isMsgPinned = Array.isArray(pinnedList) && pinnedList.includes(item.id);

  renderMessageBubble(item, element, {
    isOwn,
    senderId,
    senderName,
    senderUsername,
    senderAvatar,
    senderRole,
    canPin: canPinMsg,
    isPinned: isMsgPinned,
    canDeleteAny: canDeleteAnyMsg,
    isVerified: !!senderProfile.isVerified,
    verificationBadge: senderProfile.verificationBadge || null,
    isDeveloper: !!senderProfile.isDeveloper,
    senderBio: senderProfile.bio || '',
    senderStreak: senderProfile.cyberStreak || 0,
    senderLongestStreak: senderProfile.longestStreak || 0,
    senderXp: senderProfile.xp || 0,
    senderOnline: senderProfile.online === true,
    senderLastSeen: senderProfile.lastSeen || null,
    groupId: group?.id || groupStore.getState().currentGroupId || '',
    groupName: group?.name || '',
    resolveMember,
    currentUid,
    totalMembers,
    isConsecutive: !!item.isConsecutive,
    hideSenderHeader: !!item.hideSenderHeader,
    hideAvatar: !!item.hideAvatar,
    onReply: (msg) => {
      showReplyPreview(msg, senderProfile.username, () => hideReplyPreview());
      groupStore.setState({ replyingTo: msg });
      _inputElement?.focus();
    },
    onReact: (msg) => {
      const bubble = element.querySelector('.nex-msg-bubble');
      const liveMsg = element.querySelector('.nex-msg-wrapper')?._nexCurrentMsg || msg;
      const msgId = liveMsg?.id || msg?.id;
      const storeMsg = msgId ? (groupStore.getState().messages || []).find((m) => m && m.id === msgId) : null;
      const activeReactions = storeMsg?.reactions ?? liveMsg?.reactions ?? msg?.reactions ?? [];
      const myUid = currentUid || auth.currentUser?.uid || (typeof window !== 'undefined' ? window.myUID : '') || '';
      if (bubble) {
        showReactionPicker(bubble, async (emoji) => {
          try {
            await addReaction(msgId, emoji);
          } catch (e) {
            console.error('[GroupChat] Reaction failed:', e);
          }
          hideReactionPicker();
        }, {
          currentReactions: activeReactions,
          currentUid: myUid
        });
      }
    },
    onPin: async (msg) => {
      const gid = groupStore.getState().currentGroupId;
      const curPinned = groupStore.getState().pinnedMessages || [];
      const alreadyPinned = curPinned.includes(msg.id);
      try {
        if (alreadyPinned) {
          await unpinMessage(gid, msg.id);
          if (options.onNotify) options.onNotify('Message unpinned', 'info');
        } else {
          await pinMessage(gid, msg.id);
          if (options.onNotify) options.onNotify('Message pinned', 'success');
        }
      } catch (e) {
        if (options.onNotify) options.onNotify(e.message, 'error');
      }
    },
    onDelete: async (msg) => {
      const targetId = (msg && typeof msg === 'object') ? msg.id : msg;
      if (!targetId) return;
      try {
        await deleteMessage(targetId);
        if (options.onNotify) options.onNotify('Message deleted', 'success');
      } catch (e) {
        if (options.onNotify) options.onNotify(e.message, 'error');
      }
    },
    onCopy: (msg) => {
      navigator.clipboard.writeText(msg.text || '').catch(() => {});
      if (options.onNotify) options.onNotify(' Copied', 'success');
    },
    onQuoteClick: (messageId) => {
      _scroller?.scrollToItem(messageId);
    },
    onTickClick: async (msg) => {
      if (!msg.readBy || msg.readBy.length === 0) return;
      const readByList = msg.readBy.map(uid => {
        const profile = members?.get(uid);
        return {
          uid,
          username: profile?.username || 'Unknown',
          avatar: profile?.avatar || 'favicon.png',
          readAt: msg.readAt?.[uid] || null
        };
      });
      showReadByModal(readByList, () => {});
    },
    onReactionClick: async (arg1, arg2) => {
      try {
        const emoji = arg2 !== undefined ? arg2 : arg1;
        await addReaction(item.id, emoji);
      } catch (e) {
        console.error('[GroupChat] Reaction toggle failed:', e);
      }
    }
  });

  // Observe for read receipts
  if (!isOwn && _readObserver) {
    element.dataset.messageId = item.id;
    _readObserver.observe(element);
  }
}

function _hidePinnedMessageHost() {
  if (typeof document === 'undefined') return;
  const dedicatedHost = document.getElementById('groupPinnedMessageBar');
  if (dedicatedHost) {
    dedicatedHost.style.display = 'none';
  }
}

function _hideGroupHeaderBars() {
  if (typeof document === 'undefined') return;
  const pillsBar = document.getElementById('groupMetaPillsBar');
  if (pillsBar) pillsBar.style.display = 'none';
  const annBar = document.getElementById('groupAnnouncementBar');
  if (annBar) annBar.style.display = 'none';
  const annEditor = document.getElementById('groupAnnouncementEditor');
  if (annEditor) annEditor.style.display = 'none';
  _closeInGroupSearch();
}

function _ensureInGroupSearchBar() {
  if (typeof document === 'undefined') return null;
  let bar = document.getElementById('groupInChatSearchBar');
  if (bar) return bar;
  const hostAnchor = document.getElementById('groupMetaPillsBar') || document.getElementById('groupPinnedMessageBar');
  if (!hostAnchor || !hostAnchor.parentElement) return null;

  bar = document.createElement('div');
  bar.id = 'groupInChatSearchBar';
  bar.className = 'nex-group-search-bar';
  bar.style.display = 'none';
  bar.innerHTML = `
    <i class="fa-solid fa-magnifying-glass nex-group-search-icon"></i>
    <input type="text" id="groupInChatSearchInput" class="nex-group-search-input" placeholder="Search messages in this group..." autocomplete="off">
    <span id="groupInChatSearchCount" class="nex-group-search-count">0 / 0</span>
    <button type="button" id="groupInChatSearchPrev" class="nex-group-search-nav" title="Previous match"><i class="fa-solid fa-chevron-up"></i></button>
    <button type="button" id="groupInChatSearchNext" class="nex-group-search-nav" title="Next match"><i class="fa-solid fa-chevron-down"></i></button>
    <button type="button" id="groupInChatSearchClose" class="nex-group-search-close" title="Close search"><i class="fa-solid fa-xmark"></i></button>
  `;
  hostAnchor.insertAdjacentElement('afterend', bar);

  const input = bar.querySelector('#groupInChatSearchInput');
  const countEl = bar.querySelector('#groupInChatSearchCount');
  const prevBtn = bar.querySelector('#groupInChatSearchPrev');
  const nextBtn = bar.querySelector('#groupInChatSearchNext');
  const closeBtn = bar.querySelector('#groupInChatSearchClose');

  const jumpToMatch = (idx) => {
    if (_inGroupSearchMatches.length === 0) {
      if (countEl) countEl.textContent = _inGroupSearchQuery ? '0 / 0' : '';
      return;
    }
    const len = _inGroupSearchMatches.length;
    _inGroupSearchIdx = ((idx % len) + len) % len;
    if (countEl) countEl.textContent = `${_inGroupSearchIdx + 1} / ${len}`;
    const targetMsg = _inGroupSearchMatches[_inGroupSearchIdx];
    if (targetMsg?.id && _scroller) {
      _scroller.scrollToItem(targetMsg.id);
    }
  };

  const runFilter = () => {
    _inGroupSearchQuery = String(input?.value || '').trim().toLowerCase();
    if (!_inGroupSearchQuery) {
      _inGroupSearchMatches = [];
      _inGroupSearchIdx = -1;
      if (countEl) countEl.textContent = '';
      return;
    }
    const msgs = groupStore.getState().messages || [];
    const membersMap = groupStore.getState().members;
    _inGroupSearchMatches = msgs.filter((m) => {
      if (!m || m.isDeleted || m.deletedForEveryone) return false;
      const txt = String(m.text || m.message || '').toLowerCase();
      const attName = String(m.attachment?.fileName || '').toLowerCase();
      const sUid = m.senderId || m.from || '';
      const prof = sUid ? membersMap?.get(sUid) : null;
      const sName = String(m.senderName || prof?.displayName || prof?.username || '').toLowerCase();
      return txt.includes(_inGroupSearchQuery) || attName.includes(_inGroupSearchQuery) || sName.includes(_inGroupSearchQuery);
    });
    jumpToMatch(_inGroupSearchMatches.length - 1);
  };

  input?.addEventListener('input', runFilter);
  input?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      jumpToMatch(e.shiftKey ? _inGroupSearchIdx - 1 : _inGroupSearchIdx + 1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      _closeInGroupSearch();
    }
  });
  prevBtn?.addEventListener('click', () => jumpToMatch(_inGroupSearchIdx - 1));
  nextBtn?.addEventListener('click', () => jumpToMatch(_inGroupSearchIdx + 1));
  closeBtn?.addEventListener('click', _closeInGroupSearch);

  return bar;
}

function _openInGroupSearch() {
  const bar = _ensureInGroupSearchBar();
  if (!bar) return;
  bar.style.display = 'flex';
  const input = bar.querySelector('#groupInChatSearchInput');
  input?.focus();
  input?.select();
}

function _closeInGroupSearch() {
  _inGroupSearchQuery = '';
  _inGroupSearchMatches = [];
  _inGroupSearchIdx = -1;
  if (typeof document === 'undefined') return;
  const bar = document.getElementById('groupInChatSearchBar');
  if (bar) {
    bar.style.display = 'none';
    const input = bar.querySelector('#groupInChatSearchInput');
    if (input) input.value = '';
    const countEl = bar.querySelector('#groupInChatSearchCount');
    if (countEl) countEl.textContent = '';
  }
}

function _openAnnouncementEditorUI() {
  if (typeof document === 'undefined') return;
  const state = groupStore.getState();
  const group = state.currentGroup;
  if (!group) return;
  const annBar = document.getElementById('groupAnnouncementBar');
  const editor = document.getElementById('groupAnnouncementEditor');
  const input = document.getElementById('groupAnnouncementInput');
  if (annBar) annBar.style.display = 'flex';
  if (editor) editor.style.display = 'flex';
  if (input) {
    input.value = getGroupAnnouncementText(group);
    input.focus();
  }
}

function _syncGroupScrollFabBadge() {
  if (!_scroller || !_scroller._scrollToBottomBtn) return;
  const btn = _scroller._scrollToBottomBtn;
  let badge = btn.querySelector('.nex-scroll-unread-badge');
  if (_composerUnreadCount > 0 && !_scroller.isNearBottom()) {
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'nex-scroll-unread-badge';
      btn.appendChild(badge);
    }
    badge.textContent = _composerUnreadCount > 99 ? '99+' : String(_composerUnreadCount);
    badge.style.display = 'inline-flex';
    btn.classList.add('has-unread');
    btn.setAttribute('aria-label', `Scroll to bottom (${_composerUnreadCount} unread)`);
  } else {
    if (badge) {
      badge.style.display = 'none';
      badge.textContent = '';
    }
    btn.classList.remove('has-unread');
    btn.setAttribute('aria-label', 'Scroll to bottom');
  }
}

function _bindGroupScrollAnchoring(messagesContainer) {
  _unbindGroupScrollAnchoring();
  if (typeof window === 'undefined' || !messagesContainer) return;

  const anchorIfNearBottom = () => {
    if (!_isOpen || !_scroller || _scroller._destroyed) return;
    if (_scroller.isNearBottom() && (Date.now() - (_scroller._lastUserScrollUpAt || 0) >= 800)) {
      requestAnimationFrame(() => {
        if (!_isOpen || !_scroller || _scroller._destroyed) return;
        if (_scroller.isNearBottom()) {
          _scroller.scrollToBottom(false);
        }
      });
    } else {
      _syncGroupScrollFabBadge();
    }
  };

  if (typeof ResizeObserver !== 'undefined') {
    _composerResizeObserver = new ResizeObserver(() => {
      anchorIfNearBottom();
    });
    const inputArea = document.querySelector('.message-input-area') || document.getElementById('message-form')?.parentElement;
    const detailView = document.getElementById('chatDetailView');
    const stickerDrawer = document.getElementById('nexStickerHubDrawer');
    if (inputArea) _composerResizeObserver.observe(inputArea);
    if (detailView) _composerResizeObserver.observe(detailView);
    if (stickerDrawer) _composerResizeObserver.observe(stickerDrawer);
  }

  _composerViewportResizeHandler = () => anchorIfNearBottom();
  window.visualViewport?.addEventListener('resize', _composerViewportResizeHandler, { passive: true });
  window.addEventListener('resize', _composerViewportResizeHandler, { passive: true });
}

function _unbindGroupScrollAnchoring() {
  if (_composerResizeObserver) {
    try { _composerResizeObserver.disconnect(); } catch (_) {}
    _composerResizeObserver = null;
  }
  if (_composerViewportResizeHandler && typeof window !== 'undefined') {
    window.visualViewport?.removeEventListener('resize', _composerViewportResizeHandler);
    window.removeEventListener('resize', _composerViewportResizeHandler);
    _composerViewportResizeHandler = null;
  }
}

function _bindGroupHeaderControls(onNotify) {
  if (typeof document === 'undefined') return;

  const editBtn = document.getElementById('groupAnnouncementEditBtn');
  const closeBtn = document.getElementById('groupAnnouncementCloseBtn');
  const saveBtn = document.getElementById('groupAnnouncementSaveBtn');
  const cancelBtn = document.getElementById('groupAnnouncementCancelBtn');
  const editor = document.getElementById('groupAnnouncementEditor');
  const input = document.getElementById('groupAnnouncementInput');
  const annBar = document.getElementById('groupAnnouncementBar');

  const closeEditor = () => {
    if (editor) editor.style.display = 'none';
    const state = groupStore.getState();
    const uid = auth.currentUser?.uid || (typeof window !== 'undefined' ? window.myUID : '') || '';
    if (state.currentGroup) {
      _syncGroupAnnouncementBar(state.currentGroup, uid);
    }
  };

  if (editBtn && editBtn.dataset.groupAnnBound !== '1') {
    editBtn.dataset.groupAnnBound = '1';
    editBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      _openAnnouncementEditorUI();
    });
  }

  if (cancelBtn && cancelBtn.dataset.groupAnnBound !== '1') {
    cancelBtn.dataset.groupAnnBound = '1';
    cancelBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      closeEditor();
    });
  }

  if (saveBtn && saveBtn.dataset.groupAnnBound !== '1') {
    saveBtn.dataset.groupAnnBound = '1';
    saveBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const state = groupStore.getState();
      const groupId = state.currentGroupId;
      if (!groupId || !input) return;
      saveBtn.disabled = true;
      try {
        const nextText = await setGroupAnnouncement(groupId, input.value);
        if (nextText) {
          _dismissedAnnouncements.delete(`${groupId}:${nextText}`);
        }
        if (editor) editor.style.display = 'none';
        onNotify(nextText ? 'Group announcement updated' : 'Group announcement cleared', 'success');
      } catch (err) {
        onNotify(err?.message || 'Could not update announcement', 'error');
      } finally {
        saveBtn.disabled = false;
      }
    });
  }

  if (closeBtn && closeBtn.dataset.groupAnnBound !== '1') {
    closeBtn.dataset.groupAnnBound = '1';
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const state = groupStore.getState();
      const group = state.currentGroup;
      if (!group) return;
      const text = getGroupAnnouncementText(group).trim();
      if (text) {
        _dismissedAnnouncements.add(`${group.id}:${text}`);
      }
      if (editor) editor.style.display = 'none';
      if (annBar) annBar.style.display = 'none';
    });
  }

  const topicPill = document.getElementById('groupTopicPill');
  if (topicPill && topicPill.dataset.groupTopicBound !== '1') {
    topicPill.dataset.groupTopicBound = '1';
    topicPill.addEventListener('click', () => {
      const state = groupStore.getState();
      const group = state.currentGroup;
      const uid = auth.currentUser?.uid || (typeof window !== 'undefined' ? window.myUID : '') || '';
      if (!group || !uid) return;
      const role = getUserRole(group, uid);
      const isStaff = role === 'creator' || role === 'admin' || role === 'moderator';
      if (!isStaff) {
        const topic = getGroupTopicText(group);
        if (topic) onNotify(`Topic: ${topic}`, 'info');
        return;
      }
      // Toggle inline topic input inside #groupTopicPill without blocking prompt()
      if (topicPill.querySelector('.nex-inline-topic-input')) return;
      const topicTextEl = document.getElementById('groupTopicText');
      const currentTopic = getGroupTopicText(group);
      if (topicTextEl) topicTextEl.style.display = 'none';
      const inlineInput = document.createElement('input');
      inlineInput.type = 'text';
      inlineInput.className = 'nex-inline-topic-input';
      inlineInput.value = currentTopic;
      inlineInput.maxLength = 160;
      inlineInput.placeholder = 'Enter group topic...';
      inlineInput.style.cssText = 'background:rgba(0,0,0,0.45);border:1px solid rgba(0,255,102,0.45);color:#fff;border-radius:6px;padding:2px 6px;font-size:11px;min-width:130px;outline:none;';
      topicPill.appendChild(inlineInput);
      inlineInput.focus();
      inlineInput.select();

      let done = false;
      const commit = async (save) => {
        if (done) return;
        done = true;
        const val = inlineInput.value;
        inlineInput.remove();
        if (topicTextEl) topicTextEl.style.display = '';
        if (!save || val.trim() === currentTopic) return;
        try {
          await setGroupTopic(group.id, val);
          onNotify(val.trim() ? 'Group topic updated' : 'Group topic cleared', 'success');
        } catch (err) {
          onNotify(err?.message || 'Could not update topic', 'error');
        }
      };

      inlineInput.addEventListener('keydown', (ev) => {
        ev.stopPropagation();
        if (ev.key === 'Enter') { ev.preventDefault(); commit(true); }
        if (ev.key === 'Escape') { ev.preventDefault(); commit(false); }
      });
      inlineInput.addEventListener('blur', () => commit(true));
      inlineInput.addEventListener('click', (ev) => ev.stopPropagation());
    });
  }
}

function _syncGroupAnnouncementBar(group, currentUid) {
  if (typeof document === 'undefined' || !group) return;
  const bar = document.getElementById('groupAnnouncementBar');
  if (!bar) return;

  const textEl = document.getElementById('groupAnnouncementText');
  const metaEl = document.getElementById('groupAnnouncementMeta');
  const editBtn = document.getElementById('groupAnnouncementEditBtn');
  const editor = document.getElementById('groupAnnouncementEditor');

  const announcement = getGroupAnnouncementText(group).trim();
  const role = getUserRole(group, currentUid);
  const canEdit = role === 'creator' || role === 'admin' || role === 'moderator';
  const dismissed = announcement && _dismissedAnnouncements.has(`${group.id}:${announcement}`);
  const editorOpen = editor && editor.style.display !== 'none';

  if (editBtn) {
    editBtn.style.display = canEdit ? 'inline-flex' : 'none';
  }

  if (!announcement && !editorOpen) {
    bar.style.display = 'none';
    return;
  }
  if (dismissed && !editorOpen) {
    bar.style.display = 'none';
    return;
  }

  if (textEl) textEl.textContent = announcement || 'No announcement yet';
  if (metaEl) {
    const byUid = group.settings?.announcementBy || group.announcementBy || '';
    const members = groupStore.getState().members;
    const authorName = byUid ? (members?.get(byUid)?.username || '') : '';
    metaEl.textContent = authorName ? `Notice · ${authorName}` : 'Pinned Notice';
  }
  bar.style.display = 'flex';
}

function _syncGroupMetaPills(group, currentUid) {
  if (typeof document === 'undefined' || !group) return;
  const pillsBar = document.getElementById('groupMetaPillsBar');
  const role = getUserRole(group, currentUid);
  const isStaff = role === 'creator' || role === 'admin' || role === 'moderator';

  const topic = getGroupTopicText(group);
  const slowModeConfig = group.slowMode || (group.slowModeSeconds > 0 ? { enabled: true, cooldownSeconds: group.slowModeSeconds } : null) || group.settings?.slowMode;
  const slowSec = Number(slowModeConfig?.cooldownSeconds || group.slowModeSeconds || 0);
  const slowActive = !!(slowSec > 0 && (slowModeConfig?.enabled !== false));
  const whoCanSend = group.whoCanSend || group.settings?.whoCanSend || 'all';

  const memberIds = Array.isArray(group.members) ? Array.from(new Set(group.members.filter(Boolean))) : [];
  const totalCount = memberIds.length;
  const membersMap = groupStore.getState().members;
  let activeCount = 0;
  if (membersMap && membersMap.size > 0) {
    const now = Date.now();
    for (const uid of memberIds) {
      if (uid === currentUid) {
        activeCount++;
        continue;
      }
      const p = membersMap.get(uid);
      if (p && (p.online === true || p.isOnline === true || (typeof p.lastSeen === 'number' && now - p.lastSeen < 300000))) {
        activeCount++;
      }
    }
  }
  if (totalCount > 0 && activeCount === 0) activeCount = 1;

  if (pillsBar) {
    pillsBar.style.display = 'flex';

    const topicPill = document.getElementById('groupTopicPill');
    const topicText = document.getElementById('groupTopicText');
    if (topicPill && topicText) {
      if (topic) {
        topicText.textContent = topic;
        topicPill.title = isStaff ? `Topic: ${topic} (Tap to edit)` : `Topic: ${topic}`;
        topicPill.style.display = 'inline-flex';
      } else if (isStaff) {
        topicText.textContent = 'Add topic';
        topicPill.title = 'Tap to set group topic';
        topicPill.style.display = 'inline-flex';
      } else {
        topicPill.style.display = 'none';
      }
    }

    const slowPill = document.getElementById('groupSlowModePill');
    const slowText = document.getElementById('groupSlowModeText');
    if (slowPill && slowText) {
      if (slowActive) {
        const cooldownEnd = groupStore.getState().slowModeCooldownEnd;
        const remSec = (!isStaff && cooldownEnd && cooldownEnd > Date.now())
          ? Math.ceil((cooldownEnd - Date.now()) / 1000)
          : 0;
        slowText.textContent = remSec > 0 ? `Slowmode ${slowSec}s (${remSec}s)` : `Slowmode ${slowSec}s`;
        slowPill.style.display = 'inline-flex';
        if (remSec > 0 && !_slowModePillInterval) {
          _slowModePillInterval = setInterval(() => {
            const cur = groupStore.getState().currentGroup;
            const end = groupStore.getState().slowModeCooldownEnd;
            if (!cur || !end || end <= Date.now()) {
              clearInterval(_slowModePillInterval);
              _slowModePillInterval = null;
            }
            if (cur) _syncGroupMetaPills(cur, currentUid);
          }, 1000);
        }
      } else {
        slowPill.style.display = 'none';
        if (_slowModePillInterval) {
          clearInterval(_slowModePillInterval);
          _slowModePillInterval = null;
        }
      }
    }

    const whoPill = document.getElementById('groupWhoCanSendPill');
    const whoText = document.getElementById('groupWhoCanSendText');
    if (whoPill && whoText) {
      if (whoCanSend === 'admins') {
        whoText.textContent = 'Admins Only';
        whoPill.style.display = 'inline-flex';
      } else if (whoCanSend === 'verified') {
        whoText.textContent = 'Verified Only';
        whoPill.style.display = 'inline-flex';
      } else {
        whoPill.style.display = 'none';
      }
    }

    const activePill = document.getElementById('groupActiveMembersPill');
    const activeText = document.getElementById('groupActiveMembersCount');
    if (activePill && activeText) {
      activeText.textContent = `${totalCount} ${totalCount === 1 ? 'member' : 'members'} · ${activeCount} active`;
      activePill.style.display = 'inline-flex';
      if (activePill.dataset.groupInfoBound !== '1') {
        activePill.dataset.groupInfoBound = '1';
        activePill.style.cursor = 'pointer';
        activePill.title = 'View group members & info';
        activePill.addEventListener('click', () => {
          const gid = groupStore.getState().currentGroupId || group.id;
          if (gid && typeof window !== 'undefined' && typeof window.showGroupInfoPanel === 'function') {
            window.showGroupInfoPanel(gid);
          } else {
            document.getElementById('infoBtn')?.click();
          }
        });
      }
    }

    // Disappearing messages live pill
    const disCfg = group.disappearingMessages || group.settings?.disappearingMessages;
    let disPill = document.getElementById('groupDisappearingPill');
    if (!disPill && disCfg?.enabled) {
      disPill = document.createElement('span');
      disPill.id = 'groupDisappearingPill';
      disPill.className = 'nex-group-meta-pill is-disappearing';
      pillsBar.appendChild(disPill);
    }
    if (disPill) {
      if (disCfg?.enabled) {
        const mins = Number(disCfg.durationMinutes || 60);
        const label = mins >= 1440 ? `${Math.round(mins / 1440)}d` : (mins >= 60 ? `${Math.round(mins / 60)}h` : `${mins}m`);
        disPill.innerHTML = `<i class="fa-solid fa-clock-rotate-left"></i><span>Auto-delete ${label}</span>`;
        disPill.style.display = 'inline-flex';
      } else {
        disPill.style.display = 'none';
      }
    }

    // In-group quick message search pill
    let searchPill = document.getElementById('groupQuickSearchBtn');
    if (!searchPill) {
      searchPill = document.createElement('button');
      searchPill.type = 'button';
      searchPill.id = 'groupQuickSearchBtn';
      searchPill.className = 'nex-group-meta-pill is-action';
      searchPill.title = 'Search messages in this group';
      searchPill.innerHTML = '<i class="fa-solid fa-magnifying-glass"></i><span>Search</span>';
      searchPill.addEventListener('click', (e) => {
        e.stopPropagation();
        const bar = document.getElementById('groupInChatSearchBar');
        if (bar && bar.style.display !== 'none') _closeInGroupSearch();
        else _openInGroupSearch();
      });
      pillsBar.appendChild(searchPill);
    }
    searchPill.style.display = 'inline-flex';

    // Staff shortcut pill to pin/edit announcement even when none is set yet
    let noticeBtn = document.getElementById('groupQuickNoticeBtn');
    if (!noticeBtn && isStaff && document.getElementById('groupAnnouncementBar')) {
      noticeBtn = document.createElement('button');
      noticeBtn.type = 'button';
      noticeBtn.id = 'groupQuickNoticeBtn';
      noticeBtn.className = 'nex-group-meta-pill is-action';
      noticeBtn.title = 'Pin or edit group announcement';
      noticeBtn.innerHTML = '<i class="fa-solid fa-bullhorn"></i><span>Notice</span>';
      noticeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        _openAnnouncementEditorUI();
      });
      pillsBar.appendChild(noticeBtn);
    }
    if (noticeBtn) {
      noticeBtn.style.display = isStaff ? 'inline-flex' : 'none';
    }
  }

  // Keep header subtitle synced cleanly with active members count when inside this group
  if (typeof window !== 'undefined' && window.currentChatType === 'group' && window.currentChatUser === group.id) {
    const statusTextEl = document.getElementById('statusText');
    const activeChatStatusEl = document.getElementById('activeChatStatus');
    const subtitle = `${totalCount} ${totalCount === 1 ? 'member' : 'members'} · ${activeCount} active`;
    if (statusTextEl && statusTextEl.textContent !== subtitle) {
      statusTextEl.textContent = subtitle;
    }
    if (activeChatStatusEl && activeChatStatusEl.textContent !== subtitle) {
      activeChatStatusEl.textContent = subtitle;
    }
  }
}

/**
 * Update the pinned messages bar (never mounted inside NexPinboardMatrix's #pinnedMessagesBar)
 * @param {Array} pinnedMessageIds
 * @param {Object} options
 */
function _updatePinnedBar(pinnedMessageIds, options = {}) {
  if (typeof document === 'undefined') return;
  const dedicatedHost = document.getElementById('groupPinnedMessageBar');
  const messagesArea = _container || document.getElementById('messages-area');
  const fallbackParent = messagesArea?.parentElement || (options.pinnedBarContainer && options.pinnedBarContainer.id !== 'pinnedMessagesBar' ? options.pinnedBarContainer : null);
  if (!dedicatedHost && !fallbackParent) return;

  const state = groupStore.getState();
  const messages = state.messages || [];
  const membersMap = state.members;
  const group = state.currentGroup;
  const currentUid = auth.currentUser?.uid || (typeof window !== 'undefined' ? window.myUID : '') || '';
  const canUnpin = !!(group && currentUid && hasPermission(group, currentUid, PERMISSIONS.PIN_MESSAGE));

  const missingIds = [];
  const pinnedMessages = (pinnedMessageIds || [])
    .map((id) => {
      const found = messages.find(m => m.id === id) || _pinnedFallbackCache.get(id);
      if (!found) {
        if (id && !_pinnedFallbackCache.has(id)) missingIds.push(id);
        return null;
      }
      const sUid = found.senderId || found.from || '';
      const prof = (sUid ? membersMap?.get(sUid) : null) || getUserProfile(sUid);
      return {
        id: found.id,
        text: found.text || (found.attachment?.isGif ? 'GIF' : 'Attachment'),
        senderName: found.senderName || prof?.displayName || prof?.username || 'Member'
      };
    })
    .filter(Boolean);

  if (missingIds.length > 0 && db) {
    Promise.all(missingIds.slice(0, 5).map(async (pid) => {
      try {
        const snap = await getDoc(doc(db, 'groupMessages', pid));
        if (snap.exists()) {
          _pinnedFallbackCache.set(pid, { id: snap.id, ...snap.data() });
        } else {
          _pinnedFallbackCache.set(pid, null);
        }
      } catch (_) {}
    })).then(() => {
      if (groupStore.getState().currentGroupId === group?.id) {
        const latestPinned = groupStore.getState().pinnedMessages;
        if (Array.isArray(latestPinned) && latestPinned.length > 0) {
          _updatePinnedBar(latestPinned, options);
        }
      }
    });
  }

  if (pinnedMessages.length === 0) {
    if (_pinnedBar) hidePinnedBar(_pinnedBar);
    _hidePinnedMessageHost();
    return;
  }

  const onJump = (messageId) => {
    _scroller?.scrollToItem(messageId);
  };
  const onDismiss = () => {
    hidePinnedBar(_pinnedBar);
    _hidePinnedMessageHost();
  };
  const pinBarOpts = {
    canUnpin,
    onUnpin: async (messageId) => {
      try {
        const gid = groupStore.getState().currentGroupId;
        if (gid && messageId) {
          await unpinMessage(gid, messageId);
          if (options.onNotify) options.onNotify('Message unpinned', 'info');
        }
      } catch (err) {
        if (options.onNotify) options.onNotify(err?.message || 'Could not unpin message', 'error');
      }
    }
  };

  if (!_pinnedBar) {
    _pinnedBar = createPinnedBar(pinnedMessages, onJump, onDismiss, pinBarOpts);
    if (dedicatedHost) {
      dedicatedHost.replaceChildren(_pinnedBar);
    } else if (messagesArea && messagesArea.parentElement === fallbackParent) {
      fallbackParent.insertBefore(_pinnedBar, messagesArea);
    } else {
      fallbackParent.insertBefore(_pinnedBar, fallbackParent.firstChild);
    }
  } else {
    updatePinnedBar(_pinnedBar, pinnedMessages, 0, onJump, onDismiss, pinBarOpts);
  }

  if (dedicatedHost) dedicatedHost.style.display = 'block';
  showPinnedBar(_pinnedBar);
}

/**
 * Get current user UID
 * @returns {Promise<string>}
 */
async function _getCurrentUid() {
  return auth.currentUser?.uid || '';
}

// ============ PUBLIC API ============

/**
 * GroupChat — Public API facade
 * @namespace
 */
export { groupStore };

export const GroupChat = {
  // State
  get isOpen() {
    return Boolean(_isOpen && (_container || _scroller || groupStore.getState().currentGroupId));
  },

  // Lifecycle
  init,
  open,
  send,
  loadOlder,
  close,

  // Group management
  createGroup,
  getGroup,
  updateGroupInfo,
  setGroupAnnouncement,
  setGroupTopic,
  getGroupAnnouncementText,
  getGroupTopicText,
  openAnnouncementEditor: _openAnnouncementEditorUI,
  deleteGroup,

  // Member management
  addMembers,
  removeMember,
  leaveGroup,
  getGroupMembers,

  // Role management
  promoteToModerator,
  promoteToAdmin,
  demoteToMember,
  getUserRole,
  hasPermission,
  PERMISSIONS,
  getRoleLabel,
  getRoleBadgeColor,

  // Settings
  setSlowMode,
  setDisappearingMessages,
  setGroupWhoCanSend,
  setGroupWhoCanAdd,
  setGroupWhoCanEdit,
  setGroupAntiSpam,
  setGroupContactPrivacy,
  setGroupAdvancedControls,
  muteMember,
  unmuteMember,
  isMemberMuted,

  // Join requests
  submitJoinRequest,
  getPendingJoinRequests,
  acceptJoinRequest,
  declineJoinRequest,

  // Pinning
  pinMessage,
  unpinMessage,

  // Search
  openInGroupSearch: _openInGroupSearch,
  closeInGroupSearch: _closeInGroupSearch,

  // Messages
  addReaction,
  deleteMessage,
  editMessage,
  getUserProfile,

  // Invite
  showInviteModal,
  generateInviteLink,
  regenerateInviteLink,

  // Polls
  createPoll,
  createQuickPoll,
  openQuickPollModal,
  votePoll,
  closePoll,
  renderPoll,
  showPollModal,

  // UI components
  showGroupCallModal,
  showReadByModal,

  // Store access
  getStore: () => groupStore,
  getState: () => groupStore.getState(),
  subscribe: (key, cb) => groupStore.subscribe(key, cb)
};

export default GroupChat;

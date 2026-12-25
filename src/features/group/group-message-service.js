import {
  collection, doc, getDoc, getDocs, addDoc, updateDoc, deleteDoc,
  query, where, orderBy, limit, limitToLast, startAfter, onSnapshot,
  serverTimestamp, Timestamp, increment, arrayUnion, writeBatch
} from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-firestore.js';
import { db, auth } from '../../../firebase-config.js';
import { groupStore } from './group-store.js';
import { cacheMessages, getCachedMessages, cacheUserProfile, getCachedUserProfiles } from './group-cache.js';
import { hasPermission, PERMISSIONS, checkSlowMode } from './group-permissions.js';
import { parseMentions } from './components/mention-autocomplete.js';
import { normalizeReactionEmoji, normalizeReactionEntries, toggleReaction } from './components/message-reactions.js';

/**
 * GroupMessageService - Message sending, receiving, and pagination
 * 
 * Architecture:
 * 1. Initial load: Fetch last 40 messages (desc), reverse to asc, render
 * 2. Realtime tail: onSnapshot listener after the newest message for incoming
 * 3. Pagination: startAfter(oldestDoc) when scrolling to top
 * 4. Cache: IndexedDB write-through, instant render on revisit
 */

// Internal state
let _realtimeUnsubscribe = null;
let _openGeneration = 0;
let _userProfileCache = new Map();
const _explicitDeletedIds = new Set();
const PAGE_SIZE = 40;
const PROFILE_FETCH_BATCH_SIZE = 15;

function _markExplicitDeleted(msgId) {
  if (!msgId) return;
  const key = String(msgId);
  _explicitDeletedIds.add(key);
  if (_explicitDeletedIds.size > 500) {
    const oldest = _explicitDeletedIds.values().next().value;
    if (oldest !== undefined) _explicitDeletedIds.delete(oldest);
  }
}

function _isExplicitlyDeletedLocally(msgId) {
  if (!msgId) return false;
  const key = String(msgId);
  if (_explicitDeletedIds.has(key)) return true;
  return typeof window !== 'undefined' && window.deletedMessageIds instanceof Set && window.deletedMessageIds.has(key);
}

function _isDeletedTombstone(data) {
  return Boolean(data && (data.deletedForEveryone === true || (data.isDeleted && data.deletedForEveryone)));
}

function _areMessageListsEquivalent(a, b) {
  if (a === b) return true;
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const mA = a[i];
    const mB = b[i];
    if (!mA || !mB) return false;
    if ((mA.id || mA.clientMsgId) !== (mB.id || mB.clientMsgId)) return false;
    if ((mA.text || '') !== (mB.text || '')) return false;
    if (!!mA.edited !== !!mB.edited) return false;
    if (!!mA.isDeleted !== !!mB.isDeleted || !!mA.deletedForEveryone !== !!mB.deletedForEveryone) return false;
    if ((mA.status || '') !== (mB.status || '')) return false;
    if ((mA.pollId || '') !== (mB.pollId || '')) return false;
    if ((mA.readBy?.length || 0) !== (mB.readBy?.length || 0)) return false;
    if (JSON.stringify(normalizeReactionEntries(mA.reactions)) !== JSON.stringify(normalizeReactionEntries(mB.reactions))) return false;
    if (JSON.stringify(mA.attachment || null) !== JSON.stringify(mB.attachment || null)) return false;
  }
  return true;
}

/**
 * Open a group chat — performs initial message load
 * 1. Check IndexedDB cache for instant render
 * 2. Fetch last 40 messages from Firestore
 * 3. Attach realtime listener for new messages
 * 
 * @param {string} groupId
 * @returns {Promise<void>}
 */
export async function openGroupChat(groupId) {
  if (!groupId) return;
  // Clean up previous listeners and invalidate any in-flight openGroupChat
  closeGroupChat();
  const gen = ++_openGeneration;

  // Reset store with cached messages if available to prevent blank screen flicker
  const prevState = groupStore.getState();
  const engineCached = (typeof window !== 'undefined' && typeof window.loadMessagesFromCache === 'function')
    ? window.loadMessagesFromCache(groupId)
    : null;
  const rawInitialCached = (Array.isArray(engineCached) && engineCached.length > 0)
    ? engineCached
    : (typeof window !== 'undefined' && typeof window.getCachedGroupChatMessages === 'function' ? window.getCachedGroupChatMessages(groupId) : null);
  const initialCached = Array.isArray(rawInitialCached) && rawInitialCached.length > 0 ? rawInitialCached : null;
  const keepExistingCached = Boolean(
    initialCached &&
    prevState.currentGroupId === groupId &&
    _areMessageListsEquivalent(prevState.messages, initialCached)
  );
  const emptySeed = (!initialCached && Array.isArray(prevState.messages) && prevState.messages.length === 0)
    ? prevState.messages
    : [];

  groupStore.setState({
    currentGroupId: groupId,
    currentGroup: null,
    messages: initialCached ? (keepExistingCached ? prevState.messages : initialCached) : emptySeed,
    isLoadingMessages: !initialCached,
    isLoadingOlder: false,
    hasOlderMessages: true,
    pinnedMessages: [],
    replyingTo: null,
    oldestLoadedTimestamp: null,
    newestLoadedTimestamp: null
  });

  // 1. Try IndexedDB cache only if in-memory cache was empty
  let cachedMessagesList = initialCached || [];
  if (!initialCached) {
    try {
      let cached = await getCachedMessages(groupId, PAGE_SIZE);
      if ((!cached || cached.length === 0) && typeof window !== 'undefined' && typeof window.loadMessagesFromCacheStorage === 'function') {
        cached = await window.loadMessagesFromCacheStorage(groupId);
      }
      if (gen !== _openGeneration || groupStore.getState().currentGroupId !== groupId) return;
      if (cached && cached.length > 0) {
        cachedMessagesList = cached;
        groupStore.setState({ messages: cached, isLoadingMessages: false });
      }
    } catch (e) {
      console.warn('[GroupMsg] Cache read failed:', e);
    }
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    if (typeof window !== 'undefined') window.showChatCacheBanner?.('Offline - showing cached messages', 'warning');
    groupStore.setState({ isLoadingMessages: false });
    return;
  } else if (typeof window !== 'undefined') {
    window.hideChatCacheBanner?.();
  }

  // 2. Fetch ONLY delta messages from Firestore if cached history & lastSyncTime exist
  const lastGroupSync = (typeof window !== 'undefined' && typeof window.getLastSyncTime === 'function') ? window.getLastSyncTime(groupId) : 0;
  const isGroupDelta = cachedMessagesList.length > 0 && lastGroupSync > 0;
  try {
    let snapshot;
    let fallbackMode = false;
    try {
      const q = isGroupDelta
        ? query(
            collection(db, 'groupMessages'),
            where('groupId', '==', groupId),
            where('timestamp', '>', Timestamp.fromMillis(Math.max(0, lastGroupSync - 1000))),
            orderBy('timestamp', 'asc'),
            limit(PAGE_SIZE)
          )
        : query(
            collection(db, 'groupMessages'),
            where('groupId', '==', groupId),
            orderBy('timestamp', 'desc'),
            limit(PAGE_SIZE)
          );
      snapshot = await getDocs(q);
    } catch (indexErr) {
      if (gen !== _openGeneration || groupStore.getState().currentGroupId !== groupId) return;
      console.warn('[GroupMsg] Indexed query fallback triggered:', indexErr?.message);
      fallbackMode = true;
      const fallbackQ = query(
        collection(db, 'groupMessages'),
        where('groupId', '==', groupId),
        limit(isGroupDelta ? 20 : Math.max(PAGE_SIZE * 2, 80))
      );
      snapshot = await getDocs(fallbackQ);
    }

    if (gen !== _openGeneration || groupStore.getState().currentGroupId !== groupId) return;

    const fetchedMessages = [];

    const currentUid = auth.currentUser?.uid || (typeof window !== 'undefined' && window.myUID) || null;
    for (const docSnap of snapshot.docs) {
      const data = docSnap.data();
      if (_isDeletedTombstone(data) || _isExplicitlyDeletedLocally(docSnap.id)) {
        continue;
      }
      // Skip messages deleted for current user
      if (currentUid && Array.isArray(data.deletedFor) && data.deletedFor.includes(currentUid)) {
        continue;
      }
      // Skip expired disappearing messages
      if (data.expiresAt) {
        const expiresAt = data.expiresAt.toDate ? data.expiresAt.toDate() : new Date(data.expiresAt);
        if (expiresAt <= new Date()) {
          deleteDoc(doc(db, 'groupMessages', docSnap.id)).catch(() => {});
          continue;
        }
      }
      fetchedMessages.push({ id: docSnap.id, ...data, _docSnap: docSnap });
    }

    let messages = fetchedMessages;
    if (isGroupDelta) {
      const mergedMap = new Map();
      cachedMessagesList.forEach((m) => { if (m && m.id) mergedMap.set(m.id, m); });
      fetchedMessages.forEach((m) => { if (m && m.id) mergedMap.set(m.id, m); });
      messages = Array.from(mergedMap.values());
    }

    // Sort chronologically ascending
    _sortMessages(messages);

    // If fallbackMode was triggered, all messages for the group are already loaded in memory
    const hasOlder = !fallbackMode && (isGroupDelta ? cachedMessagesList.length >= PAGE_SIZE : snapshot.docs.length >= PAGE_SIZE);
    const oldest = messages.length > 0 ? messages[0] : null;
    const newest = messages.length > 0 ? messages[messages.length - 1] : null;

    const currentMessages = groupStore.getState().messages;
    const isUnchangedNonEmpty = messages.length > 0 && _areMessageListsEquivalent(currentMessages, messages);
    const nextStateUpdate = {
      isLoadingMessages: false,
      hasOlderMessages: hasOlder,
      oldestLoadedTimestamp: oldest?.timestamp || null,
      newestLoadedTimestamp: newest?.timestamp || null
    };
    if (!isUnchangedNonEmpty) {
      // Pass a fresh array when empty so initial empty-state subscribers render the encryption banner once
      nextStateUpdate.messages = messages.length === 0 ? [] : messages;
    }

    groupStore.setState(nextStateUpdate);

    // Resolve user profiles concurrently in the background (non-blocking)
    _resolveUserProfiles(messages).catch(console.warn);

    // Cache messages without non-cloneable _docSnap reference
    const sanitizedGroupMsgs = messages.map(({ _docSnap, ...clean }) => clean);
    cacheMessages(groupId, sanitizedGroupMsgs).catch(() => {});
    if (typeof window !== 'undefined') {
      window.cacheGroupChatMessages?.(groupId, sanitizedGroupMsgs);
      window.saveMessagesToCache?.(groupId, sanitizedGroupMsgs, sanitizedGroupMsgs.length);
      const newestMs = newest?.timestamp?.toMillis ? newest.timestamp.toMillis() : (typeof newest?.timestamp === 'number' ? newest.timestamp : Date.now());
      if (newestMs > 0) window.setLastSyncTime?.(groupId, newestMs);
    }

    // 3. Attach realtime listener for NEW messages (after the newest)
    _attachRealtimeListener(groupId, newest, gen);

  } catch (error) {
    if (gen !== _openGeneration || groupStore.getState().currentGroupId !== groupId) return;
    console.error('[GroupMsg] Initial load failed:', error);
    groupStore.setState({ isLoadingMessages: false });
    _attachRealtimeListener(groupId, null, gen);
  }
}

/**
 * Synchronize custom depth of group conversation history for newly joined or returning members
 * Supports: 500, 1000, 10000, 'all', or 0 (start fresh)
 */
export async function syncGroupHistoryDepth(groupId, historyChoice = 1000, onProgress = null) {
  if (!groupId) return { count: 0, choice: historyChoice };
  try {
    localStorage.setItem('nex_group_history_pref_' + groupId, String(historyChoice));
  } catch (_) {}

  if (String(historyChoice) === '0' || historyChoice === 0) {
    if (typeof window !== 'undefined') {
      window.setLastSyncTime?.(groupId, Date.now());
      window.saveMessagesToCache?.(groupId, [], 500);
    }
    if (typeof onProgress === 'function') onProgress({ fetched: 0, done: true });
    return { count: 0, choice: 0 };
  }

  const targetMax = String(historyChoice).toLowerCase() === 'all'
    ? 50000
    : Math.max(100, Number(historyChoice) || 1000);
  const BATCH_SIZE = 500;
  const collected = [];
  const currentUid = auth.currentUser?.uid || (typeof window !== 'undefined' && window.myUID) || null;
  let lastCursorDoc = null;
  let indexedSupported = true;

  while (collected.length < targetMax) {
    const remaining = targetMax - collected.length;
    const stepLimit = Math.min(BATCH_SIZE, remaining);
    let snap;
    if (indexedSupported) {
      try {
        const q = lastCursorDoc
          ? query(collection(db, 'groupMessages'), where('groupId', '==', groupId), orderBy('timestamp', 'desc'), startAfter(lastCursorDoc), limit(stepLimit))
          : query(collection(db, 'groupMessages'), where('groupId', '==', groupId), orderBy('timestamp', 'desc'), limit(stepLimit));
        snap = await getDocs(q);
      } catch (idxErr) {
        indexedSupported = false;
      }
    }
    if (!indexedSupported) {
      const fbQ = query(collection(db, 'groupMessages'), where('groupId', '==', groupId), limit(Math.min(targetMax, 1500)));
      snap = await getDocs(fbQ);
    }

    if (!snap || snap.empty) break;
    snap.docs.forEach((docSnap) => {
      const data = docSnap.data();
      if (_isDeletedTombstone(data) || _isExplicitlyDeletedLocally(docSnap.id)) return;
      if (currentUid && Array.isArray(data.deletedFor) && data.deletedFor.includes(currentUid)) return;
      collected.push({ id: docSnap.id, ...data, _docSnap: docSnap });
    });

    if (typeof onProgress === 'function') {
      onProgress({ fetched: collected.length, limit: historyChoice, done: false });
    }
    lastCursorDoc = snap.docs[snap.docs.length - 1];
    if (!indexedSupported || snap.docs.length < stepLimit) break;
  }

  _sortMessages(collected);
  const sanitized = collected.map(({ _docSnap, ...clean }) => clean);
  await cacheMessages(groupId, sanitized).catch(() => {});
  if (typeof window !== 'undefined') {
    window.cacheGroupChatMessages?.(groupId, sanitized);
    window.saveMessagesToCache?.(groupId, sanitized, historyChoice === 'all' ? 'all' : targetMax);
    const newest = collected[collected.length - 1];
    const newestMs = newest?.timestamp?.toMillis ? newest.timestamp.toMillis() : (typeof newest?.timestamp === 'number' ? newest.timestamp : Date.now());
    window.setLastSyncTime?.(groupId, Math.max(newestMs, Date.now()));
  }

  const state = groupStore.getState();
  if (state.currentGroupId === groupId) {
    const oldest = collected[0] || null;
    const newest = collected[collected.length - 1] || null;
    groupStore.setState({
      messages: collected,
      isLoadingMessages: false,
      hasOlderMessages: indexedSupported && collected.length >= targetMax,
      oldestLoadedTimestamp: oldest?.timestamp || null,
      newestLoadedTimestamp: newest?.timestamp || null
    });
  }

  _resolveUserProfiles(collected).catch(() => {});
  if (typeof onProgress === 'function') {
    onProgress({ fetched: collected.length, limit: historyChoice, done: true });
  }
  return { count: collected.length, choice: historyChoice };
}

if (typeof window !== 'undefined') {
  window.syncGroupHistoryDepth = syncGroupHistoryDepth;
}

/**
 * Load older messages (pagination — called when scrolling to top)
 * Uses cursor-based pagination with startAfter.
 * 
 * @returns {Promise<Array>} The older messages loaded
 */
export async function loadOlderMessages() {
  const state = groupStore.getState();
  if (!state.currentGroupId || state.isLoadingOlder || !state.hasOlderMessages) {
    return [];
  }

  const gen = _openGeneration;
  const groupId = state.currentGroupId;
  groupStore.setState({ isLoadingOlder: true });

  try {
    const oldestMessage = state.messages[0];
    
    if (!oldestMessage || !oldestMessage.timestamp) {
      if (gen === _openGeneration && groupStore.getState().currentGroupId === groupId) {
        groupStore.setState({ isLoadingOlder: false, hasOlderMessages: false });
      }
      return [];
    }

    // Convert timestamp for query
    let oldestTimestamp = oldestMessage.timestamp;
    if (oldestTimestamp.toDate) {
      // Already a Firestore Timestamp
    } else if (oldestTimestamp instanceof Date) {
      oldestTimestamp = Timestamp.fromDate(oldestTimestamp);
    } else if (typeof oldestTimestamp === 'number') {
      oldestTimestamp = Timestamp.fromMillis(oldestTimestamp);
    } else if (typeof oldestTimestamp === 'object' && typeof oldestTimestamp.seconds === 'number') {
      oldestTimestamp = new Timestamp(oldestTimestamp.seconds, oldestTimestamp.nanoseconds || 0);
    }

    let snapshot;
    try {
      const q = query(
        collection(db, 'groupMessages'),
        where('groupId', '==', groupId),
        orderBy('timestamp', 'desc'),
        startAfter(oldestTimestamp),
        limit(PAGE_SIZE)
      );
      snapshot = await getDocs(q);
    } catch (e) {
      console.warn('[GroupMsg] Pagination query unavailable without index:', e?.message);
      if (gen === _openGeneration && groupStore.getState().currentGroupId === groupId) {
        groupStore.setState({ isLoadingOlder: false, hasOlderMessages: false });
      }
      return [];
    }

    if (gen !== _openGeneration || groupStore.getState().currentGroupId !== groupId) {
      return [];
    }

    const olderMessages = [];
    const currentUid = auth.currentUser?.uid || (typeof window !== 'undefined' && window.myUID) || null;

    for (const docSnap of snapshot.docs) {
      const data = docSnap.data();
      if (_isDeletedTombstone(data) || _isExplicitlyDeletedLocally(docSnap.id)) {
        continue;
      }
      if (currentUid && Array.isArray(data.deletedFor) && data.deletedFor.includes(currentUid)) {
        continue;
      }
      if (data.expiresAt) {
        const expiresAt = data.expiresAt.toDate ? data.expiresAt.toDate() : new Date(data.expiresAt);
        if (expiresAt <= new Date()) {
          deleteDoc(doc(db, 'groupMessages', docSnap.id)).catch(() => {});
          continue;
        }
      }
      olderMessages.push({ id: docSnap.id, ...data });
    }

    // Reverse to chronological order
    olderMessages.reverse();

    const currentMessages = groupStore.getState().messages;
    const existingIds = new Set(currentMessages.map(m => m.id));
    const trulyOlder = olderMessages.filter(m => !existingIds.has(m.id));

    if (trulyOlder.length === 0) {
      groupStore.setState({ isLoadingOlder: false, hasOlderMessages: false });
      return [];
    }

    // Resolve user profiles
    await _resolveUserProfiles(trulyOlder);
    if (gen !== _openGeneration || groupStore.getState().currentGroupId !== groupId) {
      return [];
    }

    // Prepend to existing messages
    const latestMessages = groupStore.getState().messages;
    const newOldest = trulyOlder.length > 0 ? trulyOlder[0] : null;

    groupStore.setState({
      messages: [...trulyOlder, ...latestMessages],
      isLoadingOlder: false,
      hasOlderMessages: snapshot.docs.length >= PAGE_SIZE,
      oldestLoadedTimestamp: newOldest?.timestamp || state.oldestLoadedTimestamp
    });

    // Cache
    cacheMessages(groupId, trulyOlder).catch(() => {});

    return trulyOlder;

  } catch (error) {
    console.error('[GroupMsg] Load older failed:', error);
    if (gen === _openGeneration && groupStore.getState().currentGroupId === groupId) {
      groupStore.setState({ isLoadingOlder: false });
    }
    return [];
  }
}

/**
 * Send a group message
 * Supports: text, attachments, replies, mentions, disappearing messages, slow mode
 * 
 * @param {Object} params
 * @param {string} params.text - Message text
 * @param {Object} [params.attachment] - { downloadURL, fileName, fileType, fileSize }
 * @param {Object} [params.replyTo] - { messageId, text, senderId, senderName }
 * @returns {Promise<string>} Message document ID
 */
export async function sendMessage(params = {}) {
  const state = groupStore.getState();
  const groupId = params.groupId || state.currentGroupId;
  const currentUser = auth.currentUser;

  if (!groupId || !currentUser) {
    throw new Error('No active group chat or user not authenticated');
  }

  const { text, attachment, replyTo } = params;
  if ((!text || !text.trim()) && !attachment) {
    throw new Error('Message cannot be empty');
  }

  // [FORTRESS AI Cloud Defender: Group Service Ingress Guard]
  if (text && window.fortressGuard) {
    const inspection = window.fortressGuard(text, 'Group Service Dispatch');
    if (!inspection.safe) {
      throw new Error('Message contains prohibited content: ' + inspection.threats.join(', '));
    }
  }

  const uid = currentUser.uid;
  const currentSenderName = (typeof window !== 'undefined' && window.myUsername) || currentUser.displayName || 'Member';
  const currentSenderUsername = (typeof window !== 'undefined' && window.myUsername) || currentUser.displayName || 'user';
  const currentSenderAvatar = (typeof window !== 'undefined' && window.myProfilePic) || currentUser.photoURL || 'favicon.png';

  // 1. Apply active prank text transforms (e.g. /quack, /drama, /tiny, /echo) & parse mentions
  const preGroupData = state.currentGroup || (typeof window !== 'undefined' ? window._currentGroupData : null);
  let effectiveText = text || '';
  if (effectiveText && typeof window !== 'undefined' && window.NexGroupPrankFX?.transformOutgoingText) {
    effectiveText = window.NexGroupPrankFX.transformOutgoingText(effectiveText, preGroupData, uid);
  }
  const members = state.members ? Array.from(state.members.values()) : [];
  let mentionResult = parseMentions(effectiveText, members);

  // 2. Optimistic UI - add to store immediately (0ms instant render in container)
  const optimisticId = `optimistic_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  const isStickerAttachment = !!(attachment && (attachment.isSticker || attachment.fileType === 'sticker'));
  const optimisticMessage = {
    id: optimisticId,
    clientMsgId: optimisticId,
    groupId,
    from: uid,
    senderId: uid,
    senderName: currentSenderName,
    senderUsername: currentSenderUsername,
    senderAvatar: currentSenderAvatar,
    text: mentionResult.text || effectiveText.trim(),
    timestamp: new Date(),
    edited: false,
    readBy: [uid],
    readAt: {},
    reactions: [],
    mentionedUserIds: mentionResult.mentionedUserIds || [],
    ...(isStickerAttachment ? { type: 'sticker', isSticker: true } : {}),
    ...(attachment ? { attachment } : {}),
    ...(replyTo ? {
      replyTo: {
        messageId: replyTo.messageId,
        text: (replyTo.text || '').substring(0, 200),
        senderId: replyTo.senderId,
        senderName: replyTo.senderName
      }
    } : {}),
    _optimistic: true,
    _pending: true
  };

  const currentMessages = groupStore.getState().messages || [];
  groupStore.setState({
    messages: [...currentMessages, optimisticMessage],
    replyingTo: null // Clear reply state
  });

  // Fetch group data for permission & slow mode validation
  let groupData = state.currentGroup;
  if (!groupData || groupData.id !== groupId) {
    const groupDoc = await getDoc(doc(db, 'groups', groupId));
    if (!groupDoc.exists()) {
      const msgs = groupStore.getState().messages.filter(m => m.id !== optimisticId);
      groupStore.setState({ messages: msgs });
      throw new Error('Group not found');
    }
    groupData = groupDoc.data();
  }

  // Permission checks
  const isMember = (Array.isArray(groupData.members) && groupData.members.includes(uid)) || groupData.creatorId === uid;
  if (!isMember) {
    const msgs = groupStore.getState().messages.filter(m => m.id !== optimisticId);
    groupStore.setState({ messages: msgs });
    throw new Error('You are not a member of this group');
  }

  // Check suspension
  if (groupData.suspendedMembers && groupData.suspendedMembers.includes(uid)) {
    const msgs = groupStore.getState().messages.filter(m => m.id !== optimisticId);
    groupStore.setState({ messages: msgs });
    throw new Error('You are suspended from this group');
  }

  // Check mute status (/mute all or individual /mute @user) BEFORE any Firestore write
  const prankFx = typeof window !== 'undefined' ? window.NexGroupPrankFX : null;
  let muteStatus = null;
  if (prankFx && typeof prankFx.isUserGroupMuted === 'function') {
    muteStatus = prankFx.isUserGroupMuted(groupData, uid);
  } else {
    const fallbackStaff = (groupData.creatorId === uid || groupData.createdBy === uid || groupData.creator === uid || groupData.ownerId === uid) ||
      (Array.isArray(groupData.admins) && groupData.admins.includes(uid)) ||
      (Array.isArray(groupData.moderators) && groupData.moderators.includes(uid));
    if (groupData.settings?.muteAll === true && !fallbackStaff) {
      muteStatus = { muted: true, mode: 'all', isStaff: false, stickerTheme: groupData.settings?.muteStickerTheme || 'classic', reason: 'SHHH! Silence spell is active (/mute all)' };
    } else if (groupData.mutedMembers && groupData.mutedMembers[uid]) {
      const muteExpiry = groupData.mutedMembers[uid];
      const expiryDate = muteExpiry === -1 ? new Date(Date.now() + 86400000) : (muteExpiry.toDate ? muteExpiry.toDate() : new Date(muteExpiry));
      if (muteExpiry !== 0 && expiryDate > new Date()) {
        muteStatus = { muted: true, mode: 'user', isStaff: fallbackStaff, stickerTheme: 'classic', reason: 'SHHH! You are muted in this group!' };
      }
    }
  }
  if (muteStatus && muteStatus.muted === true) {
    const msgs = groupStore.getState().messages.filter(m => m.id !== optimisticId);
    groupStore.setState({ messages: msgs });
    if (prankFx && typeof prankFx.triggerFunnyStickerSwarm === 'function') {
      prankFx.triggerFunnyStickerSwarm({
        mode: 'mute',
        theme: muteStatus.stickerTheme || 'classic',
        reason: muteStatus.reason || 'You are muted in this group!'
      });
    }
    if (typeof window !== 'undefined' && typeof window.showNotif === 'function') {
      window.showNotif(muteStatus.reason || 'You are muted in this group', 'info', 2600);
    }
    throw new Error(muteStatus.reason || 'You are muted in this group');
  }

  // Re-apply prank transform if groupData was freshly fetched and had /quack enabled
  if (effectiveText && prankFx && typeof prankFx.transformOutgoingText === 'function') {
    const reTransformed = prankFx.transformOutgoingText(effectiveText, groupData, uid, { skipOneShot: true });
    if (reTransformed !== effectiveText) {
      effectiveText = reTransformed;
      mentionResult = parseMentions(effectiveText, members);
      const updatedMsgs = (groupStore.getState().messages || []).map((m) =>
        m.id === optimisticId ? { ...m, text: mentionResult.text || effectiveText.trim(), mentionedUserIds: mentionResult.mentionedUserIds || [] } : m
      );
      groupStore.setState({ messages: updatedMsgs });
    }
  }

  // User role determination for staff permissions
  const role = (groupData.creatorId === uid || groupData.createdBy === uid) ? 'creator' : (groupData.admins?.includes(uid) ? 'admin' : (groupData.moderators?.includes(uid) ? 'moderator' : 'member'));
  const isStaff = role === 'creator' || role === 'admin' || role === 'moderator';

  // Check whoCanSend permission
  const whoCanSend = groupData.whoCanSend || groupData.settings?.whoCanSend || 'all';
  if (whoCanSend === 'admins' && !isStaff) {
    const msgs = groupStore.getState().messages.filter(m => m.id !== optimisticId);
    groupStore.setState({ messages: msgs });
    throw new Error('Only admins can send messages in this group');
  }

  // Check Fortress Anti-Spam (block link spam for regular members)
  const antiSpamEnabled = groupData.antiSpam || groupData.settings?.antiSpam;
  if (antiSpamEnabled && !isStaff && mentionResult.text) {
    const urlPattern = /(https?:\/\/[^\s]+)|(www\.[^\s]+)|(t\.me\/[^\s]+)|(discord\.gg\/[^\s]+)/i;
    if (urlPattern.test(mentionResult.text)) {
      const msgs = groupStore.getState().messages.filter(m => m.id !== optimisticId);
      groupStore.setState({ messages: msgs });
      throw new Error('Links are restricted by Fortress Anti-Spam Shield');
    }
  }

  // Check slow mode (Admins & Creator bypass slow mode!)
  const slowModeConfig = groupData.slowMode || (groupData.slowModeSeconds > 0 ? { enabled: true, cooldownSeconds: groupData.slowModeSeconds } : null) || groupData.settings?.slowMode;
  const slowModeSeconds = Number(slowModeConfig?.cooldownSeconds || groupData.slowModeSeconds || 0);
  const slowModeActive = !!(slowModeConfig?.enabled && slowModeSeconds > 0);

  if (slowModeActive && !isStaff) {
    const cooldown = state.slowModeCooldownEnd;
    if (cooldown && Date.now() < cooldown) {
      const remaining = Math.ceil((cooldown - Date.now()) / 1000);
      const msgs = groupStore.getState().messages.filter(m => m.id !== optimisticId);
      groupStore.setState({ messages: msgs });
      throw new Error(`Slow mode: wait ${remaining}s before sending again`);
    }
  }

  // Build message data for Firestore
  const messageData = {
    groupId,
    clientMsgId: optimisticId,
    from: uid,
    senderId: uid,
    senderName: currentSenderName,
    senderUsername: currentSenderUsername,
    senderAvatar: currentSenderAvatar,
    text: mentionResult.text || '',
    timestamp: serverTimestamp(),
    gatewayExpiresAtMs: Date.now() + ((typeof window !== 'undefined' && window.NEX_EPHEMERAL_GATEWAY_TTL_MS) || (7 * 86400000)),
    ephemeralRelay: true,
    deliveredTo: [uid],
    edited: false,
    readBy: [uid],
    readAt: {},
    reactions: [],
    mentionedUserIds: mentionResult.mentionedUserIds || []
  };
  if (isStickerAttachment) {
    messageData.type = 'sticker';
    messageData.isSticker = true;
  }

  // Disappearing messages
  const disappearing = groupData.disappearingMessages || {};
  if (disappearing.enabled && disappearing.durationMinutes > 0) {
    messageData.expiresAt = Timestamp.fromDate(
      new Date(Date.now() + disappearing.durationMinutes * 60000)
    );
  }

  // Attachment
  if (attachment) {
    messageData.attachment = attachment;
  }

  // Reply
  if (replyTo) {
    messageData.replyTo = {
      messageId: replyTo.messageId,
      text: (replyTo.text || '').substring(0, 200),
      senderId: replyTo.senderId,
      senderName: replyTo.senderName
    };
  }

  // Set slow mode cooldown (Admins & Creator bypass)
  if (slowModeActive && !isStaff) {
    groupStore.setState({
      slowModeCooldownEnd: Date.now() + slowModeSeconds * 1000
    });
  }

  try {
    // Write to Firestore
    const msgRef = await addDoc(collection(db, 'groupMessages'), messageData);

    // Deduct token (non-blocking so a user doc error never rolls back a saved message)
    updateDoc(doc(db, 'users', uid), {
      tokens: increment(-1),
      lastMessageSentAt: serverTimestamp()
    }).catch(() => {});

    // Update group lastMessage
    const isGifAtt = !!(attachment && (attachment.isGif || attachment.isGifSticker || attachment.fileType === 'image/gif' || /\.gif([?#].*)?$/i.test(attachment.fileName || attachment.url || attachment.downloadURL || '')));
    const lastLabel = isStickerAttachment ? (isGifAtt ? 'GIF' : 'Sticker') : (isGifAtt ? 'GIF' : 'Attachment');
    updateDoc(doc(db, 'groups', groupId), {
      lastMessage: effectiveText || (attachment ? lastLabel : ''),
      lastMessageTime: serverTimestamp()
    }).catch((groupUpErr) => {
      console.warn('[GroupMsg] Group metadata update notice:', groupUpErr);
    });

    // Log activity (non-blocking)
    addDoc(collection(db, 'messageActivity'), {
      senderId: uid,
      type: 'group_message',
      groupId,
      messageLength: (effectiveText || '').length,
      cost: 1,
      timestamp: serverTimestamp()
    }).catch(() => {});

    return msgRef.id;

  } catch (error) {
    // Remove optimistic message on failure if still in the same group
    if (groupStore.getState().currentGroupId === groupId) {
      const msgs = groupStore.getState().messages.filter(m => m.id !== optimisticId);
      groupStore.setState({ messages: msgs });
    }
    throw error;
  }
}

function _isTemporaryGroupMessageId(messageId) {
  if (typeof messageId !== 'string' || !messageId) return false;
  return (
    messageId.startsWith('optimistic_') ||
    messageId.startsWith('supa_') ||
    messageId.startsWith('local_') ||
    messageId.startsWith('temp_')
  );
}

function _findConfirmedGroupMessageId(origId) {
  if (!origId) return null;
  const msgs = groupStore.getState().messages;
  if (!Array.isArray(msgs)) return null;
  const match = msgs.find((m) => m && (m.id === origId || m.clientMsgId === origId));
  if (match && match.id && !_isTemporaryGroupMessageId(match.id) && !match._optimistic && !match._pending) {
    return match.id;
  }
  return null;
}

/**
 * Resolve a group message reference across both top-level `groupMessages` and nested `groups/{groupId}/messages`.
 * Also supports resolving an `optimistic_...` clientMsgId once confirmed in Firestore.
 * @param {string} messageId
 * @param {string} [groupIdHint]
 * @returns {Promise<{ref: any, snap: any, collectionType: 'groupMessages'|'subgroup'}|null>}
 */
async function _resolveGroupMessageRef(messageId, groupIdHint = '') {
  if (!messageId || !db) return null;
  const confirmedId = _findConfirmedGroupMessageId(messageId);
  const lookupId = confirmedId || messageId;
  const gid = groupIdHint || groupStore.getState().currentGroupId || '';

  if (!_isTemporaryGroupMessageId(lookupId)) {
    const topRef = doc(db, 'groupMessages', lookupId);
    const topSnap = await getDoc(topRef);
    if (topSnap.exists()) {
      return { ref: topRef, snap: topSnap, collectionType: 'groupMessages' };
    }
    if (gid) {
      const subRef = doc(db, 'groups', gid, 'messages', lookupId);
      const subSnap = await getDoc(subRef);
      if (subSnap.exists()) {
        return { ref: subRef, snap: subSnap, collectionType: 'subgroup' };
      }
    }
  }

  if (gid && String(messageId).startsWith('optimistic_')) {
    try {
      const clientQ = query(
        collection(db, 'groupMessages'),
        where('groupId', '==', gid),
        where('clientMsgId', '==', messageId),
        limit(1)
      );
      const clientSnap = await getDocs(clientQ);
      if (clientSnap && !clientSnap.empty) {
        const docSnap = clientSnap.docs[0];
        return { ref: docSnap.ref, snap: docSnap, collectionType: 'groupMessages' };
      }
    } catch (_) {}
  }

  return null;
}

/**
 * Add or toggle a reaction on a group message (supports both `groupMessages` and `groups/{groupId}/messages`).
 * Performs optimistic UI toggle before Firestore resolution and gracefully handles temporary/offline messages.
 * @param {string} messageId
 * @param {string} rawEmoji
 * @returns {Promise<void>}
 */
export async function addReaction(messageId, rawEmoji) {
  const uid = auth.currentUser?.uid || (typeof window !== 'undefined' && window.myUID) || null;
  const normalizedEmoji = normalizeReactionEmoji(rawEmoji);
  if (!uid || !messageId || !normalizedEmoji) return;

  const state = groupStore.getState();
  const groupId = state.currentGroupId;
  const prevMessages = Array.isArray(state.messages) ? state.messages : [];
  const matchesTarget = (m) => Boolean(m && (m.id === messageId || m.clientMsgId === messageId));
  const targetMsg = prevMessages.find(matchesTarget) || null;
  const prevReactions = targetMsg ? (targetMsg.reactions || []) : [];
  const optimisticReactions = toggleReaction(prevReactions, normalizedEmoji, uid);

  // Optimistically sync groupStore BEFORE awaiting Firestore resolution so UI responds immediately
  if (targetMsg) {
    const nextMessages = prevMessages.map((m) =>
      matchesTarget(m) ? { ...m, reactions: optimisticReactions } : m
    );
    groupStore.setState({ messages: nextMessages });
    if (groupId) {
      const last40 = nextMessages.slice(-PAGE_SIZE);
      cacheMessages(groupId, last40.map(({ _docSnap, _optimistic, _pending, ...clean }) => clean)).catch(() => {});
    }
  }

  const isTemporary = _isTemporaryGroupMessageId(messageId) || Boolean(targetMsg && (targetMsg._optimistic || targetMsg._pending));
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    console.warn('[GroupMsg] Offline: kept local optimistic reaction for:', messageId);
    return;
  }

  const revertReaction = () => {
    if (!targetMsg) return;
    const latestState = groupStore.getState();
    if (latestState.currentGroupId !== groupId || !Array.isArray(latestState.messages)) return;
    const revertedMessages = latestState.messages.map((m) =>
      matchesTarget(m) ? { ...m, reactions: prevReactions } : m
    );
    groupStore.setState({ messages: revertedMessages });
  };

  try {
    let resolved = await _resolveGroupMessageRef(messageId, groupId);

    // Retry briefly if message is in-flight (optimistic send confirming into Firestore)
    if (!resolved && isTemporary) {
      const retryDelays = [350, 750];
      for (let i = 0; i < retryDelays.length && !resolved; i++) {
        await new Promise((r) => setTimeout(r, retryDelays[i]));
        if (groupStore.getState().currentGroupId !== groupId) return;
        resolved = await _resolveGroupMessageRef(messageId, groupId);
      }
    }

    if (!resolved) {
      console.warn('[GroupMsg] Message unpersisted or unindexed; kept local reaction for:', messageId);
      return;
    }

    const { ref: msgRef, snap: msgSnap } = resolved;
    const data = msgSnap.data() || {};
    const resolvedId = msgSnap.id || messageId;
    const updatedReactions = toggleReaction(data.reactions || prevReactions, normalizedEmoji, uid);

    const latestMessages = Array.isArray(groupStore.getState().messages) ? groupStore.getState().messages : [];
    const syncedMessages = latestMessages.map((m) =>
      (m && (m.id === resolvedId || m.id === messageId || m.clientMsgId === messageId))
        ? { ...m, reactions: updatedReactions }
        : m
    );
    groupStore.setState({ messages: syncedMessages });

    await updateDoc(msgRef, { reactions: updatedReactions });
    const targetGid = data.groupId || groupId;
    if (targetGid) {
      const last40 = syncedMessages.slice(-PAGE_SIZE);
      cacheMessages(targetGid, last40.map(({ _docSnap, _optimistic, _pending, ...clean }) => clean)).catch(() => {});
    }
  } catch (err) {
    if ((typeof navigator !== 'undefined' && navigator.onLine === false) || err?.code === 'unavailable') {
      console.warn('[GroupMsg] Network unavailable; kept local reaction for:', messageId);
      return;
    }
    revertReaction();
    throw err;
  }
}

/**
 * Delete a group message (for everyone if sender/mod/admin, or for me for any member)
 * @param {string} messageId
 * @param {Object} [options]
 * @param {boolean} [options.forEveryone=true]
 * @returns {Promise<void>}
 */
export async function deleteMessage(messageId, options = {}) {
  const uid = auth.currentUser?.uid || (typeof window !== 'undefined' && window.myUID) || null;
  if (!uid || !messageId) return;

  const forEveryone = options.forEveryone !== false;
  const state = groupStore.getState();
  const groupId = state.currentGroupId;

  const resolved = await _resolveGroupMessageRef(messageId, groupId);
  if (!resolved) return;

  const { ref: msgRef, snap: msgSnap } = resolved;
  const msgData = msgSnap.data() || {};
  const isOwn = msgData.from === uid || msgData.senderId === uid;
  const targetGroupId = msgData.groupId || groupId;

  if (forEveryone) {
    if (!isOwn) {
      const groupDoc = targetGroupId ? await getDoc(doc(db, 'groups', targetGroupId)) : null;
      if (!groupDoc || !groupDoc.exists()) return;
      if (!hasPermission(groupDoc.data(), uid, PERMISSIONS.DELETE_ANY_MESSAGE)) {
        throw new Error('You do not have permission to delete this message');
      }
    }

    _markExplicitDeleted(messageId);
    let tombstoned = false;
    try {
      await updateDoc(msgRef, {
        isDeleted: true,
        deletedForEveryone: true,
        text: 'This message was deleted',
        attachment: null,
        deletedAt: serverTimestamp()
      });
      tombstoned = true;
      setTimeout(() => {
        deleteDoc(msgRef).catch(() => {});
      }, 12000);
    } catch (_) {
      if (!tombstoned) {
        await deleteDoc(msgRef);
      }
    }
  } else {
    _markExplicitDeleted(messageId);
    await updateDoc(msgRef, {
      deletedFor: arrayUnion(uid)
    });
  }

  // Ensure store + cache remove the deleted message immediately
  const latestState = groupStore.getState();
  if ((!targetGroupId || latestState.currentGroupId === targetGroupId) && Array.isArray(latestState.messages)) {
    const filtered = latestState.messages.filter(m => m && m.id !== messageId);
    if (filtered.length !== latestState.messages.length) {
      groupStore.setState({ messages: filtered });
      const cacheGid = targetGroupId || latestState.currentGroupId;
      if (cacheGid) {
        const last40 = filtered.slice(-PAGE_SIZE);
        cacheMessages(cacheGid, last40.map(({ _docSnap, _optimistic, _pending, ...clean }) => clean)).catch(() => {});
      }
    }
  }
}

export async function deleteMessageForMe(messageId) {
  return deleteMessage(messageId, { forEveryone: false });
}

/**
 * Edit a message
 * @param {string} messageId
 * @param {string} newText
 * @returns {Promise<void>}
 */
export async function editMessage(messageId, newText) {
  const uid = auth.currentUser?.uid;
  if (!uid || !messageId) return;

  // [FORTRESS AI Cloud Defender: Edit Message Guard]
  if (newText && window.fortressGuard) {
    const inspection = window.fortressGuard(newText, 'Group Message Edit');
    if (!inspection.safe) {
      throw new Error('Message contains prohibited content: ' + inspection.threats.join(', '));
    }
  }

  const msgRef = doc(db, 'groupMessages', messageId);
  const msgSnap = await getDoc(msgRef);
  if (!msgSnap.exists()) return;

  const msgData = msgSnap.data() || {};
  if ((msgData.senderId || msgData.from) !== uid) {
    throw new Error('You can only edit your own messages');
  }

  await updateDoc(msgRef, {
    text: newText.trim(),
    edited: true,
    editedAt: serverTimestamp()
  });
}

/**
 * Close the group chat — clean up listeners and invalidate pending async loads
 */
export function closeGroupChat() {
  _openGeneration++;
  _userProfileCache.clear();
  if (_realtimeUnsubscribe) {
    _realtimeUnsubscribe();
    _realtimeUnsubscribe = null;
  }
}

// ============ INTERNAL HELPERS ============

/**
 * Attach realtime onSnapshot listener for new incoming messages
 * Listens only for messages AFTER the newest loaded message.
 * @param {string} groupId
 * @param {Object|null} newestMessage
 * @param {number} gen
 */
function _attachRealtimeListener(groupId, newestMessage, gen = _openGeneration) {
  if (_realtimeUnsubscribe) {
    _realtimeUnsubscribe();
    _realtimeUnsubscribe = null;
  }

  let didFallback = false;
  const attach = (useIndexedOrder) => {
    if (gen !== _openGeneration || groupStore.getState().currentGroupId !== groupId) return;
    const q = useIndexedOrder
      ? query(
          collection(db, 'groupMessages'),
          where('groupId', '==', groupId),
          orderBy('timestamp', 'desc'),
          limit(PAGE_SIZE)
        )
      : query(
          collection(db, 'groupMessages'),
          where('groupId', '==', groupId),
          limit(Math.max(PAGE_SIZE * 2, 80))
        );

    _realtimeUnsubscribe = onSnapshot(q, async (snapshot) => {
    const currentState = groupStore.getState();
    if (gen !== _openGeneration || currentState.currentGroupId !== groupId) return;

    const changes = snapshot.docChanges();
    if (!changes || changes.length === 0) return;

    let messages = [...currentState.messages];
    let changed = false;

    const currentUid = auth.currentUser?.uid || (typeof window !== 'undefined' && window.myUID) || null;
    const windowLimit = useIndexedOrder ? PAGE_SIZE : Math.max(PAGE_SIZE * 2, 80);
    const isWindowFull = snapshot.docs.length >= windowLimit;
    let oldestWindowTs = null;
    if (useIndexedOrder && snapshot.docs.length > 0) {
      const tailData = snapshot.docs[snapshot.docs.length - 1]?.data?.();
      if (tailData && tailData.timestamp != null) {
        oldestWindowTs = _getTimestampMs(tailData.timestamp);
      }
    }

    const triggerDomDeleteAndFilter = (list, targetId) => {
      if (typeof document !== 'undefined') {
        const target = document.getElementById('msg-' + targetId) || document.querySelector('[data-message-id="' + targetId + '"]');
        if (target && typeof window !== 'undefined') {
          if (typeof window.nexDeleteUnified === 'function') {
            window.nexDeleteUnified(target, targetId);
          } else if (typeof window.nexDeleteGroup === 'function') {
            window.nexDeleteGroup(target, targetId);
          } else if (typeof window.nexDeleteAdvanced === 'function') {
            window.nexDeleteAdvanced(target, targetId);
          }
        }
      }
      return list.filter(m => m.id !== targetId);
    };

    const verifyRemovedItems = [];

    for (const change of changes) {
      const data = change.doc.data() || {};
      const msgId = change.doc.id;

      // Skip messages deleted for current user
      if (currentUid && Array.isArray(data.deletedFor) && data.deletedFor.includes(currentUid)) {
        const filtered = messages.filter(m => m.id !== msgId);
        if (filtered.length !== messages.length) {
          messages = filtered;
          changed = true;
        }
        continue;
      }

      // Explicit delete-for-everyone tombstone (added, modified, or removed)
      if (_isDeletedTombstone(data)) {
        _markExplicitDeleted(msgId);
        const filtered = triggerDomDeleteAndFilter(messages, msgId);
        if (filtered.length !== messages.length) {
          messages = filtered;
          changed = true;
        }
        continue;
      }

      // Skip expired (avoid re-triggering deleteDoc on removal snapshots)
      if (change.type !== 'removed' && data.expiresAt) {
        const exp = data.expiresAt.toDate ? data.expiresAt.toDate() : new Date(data.expiresAt);
        if (exp <= new Date()) {
          deleteDoc(doc(db, 'groupMessages', msgId)).catch(() => {});
          const filtered = messages.filter(m => m.id !== msgId);
          if (filtered.length !== messages.length) {
            messages = filtered;
            changed = true;
          }
          continue;
        }
      }

      if (change.type === 'added') {
        if (_isExplicitlyDeletedLocally(msgId)) continue;

        // Check for duplicates and optimistic messages
        const isSameUid = (a, b) => !!(a && b && (a === b || (typeof window !== 'undefined' && window.isSameSupabaseUid && window.isSameSupabaseUid(a, b))));
        const existingIdx = messages.findIndex(m => m.id === msgId || (data.clientMsgId && (m.clientMsgId === data.clientMsgId || m.id === data.clientMsgId)));
        const optimisticIdx = messages.findIndex(m =>
          m._optimistic && (isSameUid(m.from, data.from) || isSameUid(m.senderId, data.senderId || data.from)) && m.text === data.text
        );
        // Also collapse any early Supabase echo row that matches this confirmed Firestore message
        const duplicateIdx = messages.findIndex(m =>
          !m._optimistic && (isSameUid(m.from, data.from) || isSameUid(m.senderId, data.senderId || data.from)) && m.text === data.text &&
          Math.abs(((m.timestamp?.toMillis ? m.timestamp.toMillis() : (m.timestamp instanceof Date ? m.timestamp.getTime() : 0)) || 0) - ((data.timestamp?.toMillis ? data.timestamp.toMillis() : 0) || Date.now())) < 10000
        );

        if (existingIdx >= 0) {
          // Check if message actually differs to avoid redundant re-renders on initial snapshot
          const oldMsg = messages[existingIdx];
          const carryOptimisticReactions = Boolean(
            oldMsg?._optimistic &&
            Array.isArray(oldMsg.reactions) &&
            oldMsg.reactions.length > 0 &&
            (!Array.isArray(data.reactions) || data.reactions.length === 0)
          );
          const mergedReactions = carryOptimisticReactions ? oldMsg.reactions : data.reactions;
          const hasDiff = oldMsg.id !== msgId ||
            oldMsg._optimistic !== undefined ||
            oldMsg.text !== data.text ||
            oldMsg.edited !== data.edited ||
            oldMsg.status !== data.status ||
            !!oldMsg.isDeleted !== !!data.isDeleted ||
            !!oldMsg.deletedForEveryone !== !!data.deletedForEveryone ||
            !!oldMsg.isPoll !== !!data.isPoll ||
            oldMsg.pollId !== data.pollId ||
            JSON.stringify(oldMsg.poll || null) !== JSON.stringify(data.poll || null) ||
            JSON.stringify(oldMsg.attachment || null) !== JSON.stringify(data.attachment || null) ||
            JSON.stringify(normalizeReactionEntries(oldMsg.reactions)) !== JSON.stringify(normalizeReactionEntries(mergedReactions)) ||
            (oldMsg.readBy?.length || 0) !== (data.readBy?.length || 0);

          if (hasDiff) {
            messages[existingIdx] = { id: msgId, ...data, reactions: mergedReactions || [] };
            changed = true;
            if (carryOptimisticReactions) {
              updateDoc(doc(db, 'groupMessages', msgId), { reactions: oldMsg.reactions }).catch(() => {});
            }
          }
        } else if (optimisticIdx >= 0) {
          // Replace optimistic with confirmed, preserving any queued optimistic reactions
          const optMsg = messages[optimisticIdx];
          const carryOptReactions = Boolean(
            Array.isArray(optMsg?.reactions) &&
            optMsg.reactions.length > 0 &&
            (!Array.isArray(data.reactions) || data.reactions.length === 0)
          );
          const mergedReactions = carryOptReactions ? optMsg.reactions : data.reactions;
          messages[optimisticIdx] = { id: msgId, ...data, reactions: mergedReactions || [] };
          changed = true;
          if (carryOptReactions) {
            updateDoc(doc(db, 'groupMessages', msgId), { reactions: optMsg.reactions }).catch(() => {});
          }
        } else if (duplicateIdx >= 0) {
          // Replace any early Supabase broadcast/CDC echo with authoritative Firestore document
          messages[duplicateIdx] = { id: msgId, ...data };
          changed = true;
        } else {
          // Truly a new message
          messages.push({ id: msgId, ...data });
          changed = true;
        }
      } else if (change.type === 'modified') {
        const idx = messages.findIndex(m =>
          m.id === msgId || (data.clientMsgId && (m.clientMsgId === data.clientMsgId || m.id === data.clientMsgId))
        );
        if (idx >= 0) {
          messages[idx] = { id: msgId, ...data };
          changed = true;
        }
      } else if (change.type === 'removed') {
        // Explicit local delete events can remove immediately
        if (_isExplicitlyDeletedLocally(msgId)) {
          _markExplicitDeleted(msgId);
          const filtered = triggerDomDeleteAndFilter(messages, msgId);
          if (filtered.length !== messages.length) {
            messages = filtered;
            changed = true;
          }
          continue;
        }

        // Ignore limit(40) sliding-window evictions so older paginated messages stay visible
        if (useIndexedOrder && isWindowFull && oldestWindowTs !== null && data.timestamp != null) {
          const removedTs = _getTimestampMs(data.timestamp);
          if (removedTs < oldestWindowTs) {
            continue;
          }
        }

        // Verify in-window or ambiguous removals via getDoc before deleting
        const isInWindow = !isWindowFull || (useIndexedOrder && oldestWindowTs !== null && data.timestamp != null && _getTimestampMs(data.timestamp) > oldestWindowTs);
        verifyRemovedItems.push({ msgId, isInWindow });
      }
    }

    if (changed) {
      // Sort chronologically ascending with optimistic/pending strictly at end
      _sortMessages(messages);

      // Instant 0ms visual render
      groupStore.setState({ messages });

      // Resolve new user profiles non-blocking in background
      _resolveUserProfiles(messages).catch(console.warn);

      // Cache
      const last40 = messages.slice(-PAGE_SIZE);
      cacheMessages(groupId, last40.map(({ _docSnap, _optimistic, _pending, ...clean }) => clean)).catch(() => {});
    }

    if (verifyRemovedItems.length > 0) {
      Promise.all(verifyRemovedItems.map(async ({ msgId, isInWindow }) => {
        try {
          const snap = await getDoc(doc(db, 'groupMessages', msgId));
          if (!snap.exists()) return msgId;
          const docData = snap.data() || {};
          if (_isDeletedTombstone(docData)) {
            _markExplicitDeleted(msgId);
            return msgId;
          }
          if (currentUid && Array.isArray(docData.deletedFor) && docData.deletedFor.includes(currentUid)) {
            return msgId;
          }
          return null;
        } catch (err) {
          if (err?.code === 'not-found' || (isInWindow && err?.code === 'permission-denied' && auth?.currentUser)) {
            return msgId;
          }
          return null;
        }
      })).then((confirmedIds) => {
        if (gen !== _openGeneration) return;
        const latestState = groupStore.getState();
        if (latestState.currentGroupId !== groupId) return;
        const toRemove = new Set(confirmedIds.filter(Boolean));
        if (toRemove.size === 0) return;

        let latestMessages = latestState.messages || [];
        const beforeLen = latestMessages.length;
        for (const targetId of toRemove) {
          latestMessages = triggerDomDeleteAndFilter(latestMessages, targetId);
        }
        if (latestMessages.length === beforeLen) return;

        _sortMessages(latestMessages);
        groupStore.setState({ messages: latestMessages });

        const last40 = latestMessages.slice(-PAGE_SIZE);
        cacheMessages(groupId, last40.map(({ _docSnap, _optimistic, _pending, ...clean }) => clean)).catch(() => {});
      }).catch(() => {});
    }
  }, (error) => {
    if (useIndexedOrder && !didFallback) {
      didFallback = true;
      console.warn('[GroupMsg] Indexed realtime listener unavailable, switching to bounded fallback:', error?.message);
      if (gen === _openGeneration && groupStore.getState().currentGroupId === groupId) {
        attach(false);
      }
      return;
    }
    console.error('[GroupMsg] Realtime listener error:', error);
  });
  };
  attach(true);
}

/**
 * Resolve user profiles for message senders
 * Uses in-memory cache + IndexedDB cache + batched Firestore fallback
 * @param {Array} messages
 */
async function _resolveUserProfiles(messages) {
  const unknownUids = new Set();

  for (const msg of messages) {
    const senderUid = msg?.from || msg?.senderId;
    if (senderUid && !_userProfileCache.has(senderUid)) {
      unknownUids.add(senderUid);
    }
  }

  if (unknownUids.size === 0) return;

  // Try IndexedDB cache first (getCachedUserProfiles returns a Map)
  const uidsArray = Array.from(unknownUids);
  try {
    const cached = await getCachedUserProfiles(uidsArray);
    const entries = cached instanceof Map ? cached.entries() : Object.entries(cached || {});
    for (const [uid, profile] of entries) {
      if (profile) {
        _userProfileCache.set(uid, profile);
        unknownUids.delete(uid);
      }
    }
  } catch (e) {
    // Ignore cache failures
  }

  // Fetch remaining from Firestore in bounded parallel batches with 2s timeout guard
  const remaining = Array.from(unknownUids);
  for (let i = 0; i < remaining.length; i += PROFILE_FETCH_BATCH_SIZE) {
    const batch = remaining.slice(i, i + PROFILE_FETCH_BATCH_SIZE);
    await Promise.all(batch.map(async (uid) => {
      if (uid === 'group_defense_bot') {
        _userProfileCache.set(uid, { uid, username: 'Group Defense Bot', avatar: 'favicon.png' });
        return;
      }
      try {
        const timeoutPromise = new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 2000));
        const userDoc = await Promise.race([getDoc(doc(db, 'users', uid)), timeoutPromise]);
        if (userDoc && userDoc.exists()) {
          const data = userDoc.data() || {};
          const verificationBadge = data.verificationBadge || data.verificationTier || data.verifiedTier || ((data.isVerified || data.verified || data.isNexVerified) ? 'TIER_PRO' : null);
          const isVerified = Boolean(data.isVerified || data.verified || data.isNexVerified || (verificationBadge && verificationBadge !== 'NONE'));
          const profile = {
            uid,
            username: data.username || data.name || data.email || 'Unknown',
            displayName: data.displayName || data.name || data.username || 'Unknown',
            avatar: data.profilePicUrl || data.profilePic || data.photoURL || 'favicon.png',
            email: data.email || '',
            bio: data.bio || data.about || data.statusText || '',
            isVerified,
            verificationBadge: (verificationBadge && verificationBadge !== 'NONE') ? verificationBadge : null,
            isDeveloper: !!data.isDeveloper,
            githubUsername: data.githubUsername || '',
            githubStats: data.githubStats || null,
            cyberStreak: Number(data.cyberStreak ?? data.streak ?? data.dailyStreak ?? data.streakDays ?? data.currentStreak ?? 0) || 0,
            longestStreak: Number(data.longestStreak ?? data.bestStreak ?? data.maxStreak ?? 0) || 0,
            xp: Number(data.xp ?? data.statusXp ?? data.synergyXp ?? 0) || 0,
            online: data.online === true,
            lastSeen: data.lastSeen || null,
            createdAtMs: Number(data.createdAtMs || (data.createdAt?.seconds ? data.createdAt.seconds * 1000 : 0)) || 0
          };
          _userProfileCache.set(uid, profile);
          cacheUserProfile(uid, profile).catch(() => {});
        } else {
          _userProfileCache.set(uid, { uid, username: 'Unknown User', avatar: 'favicon.png' });
        }
      } catch (_) {
        // Do not permanently poison cache on transient timeout
      }
    }));
  }

  if (_userProfileCache.size > 0) {
    // Update store members map only once after batch resolution
    groupStore.setState({ members: new Map(_userProfileCache) });
  }
}

/**
 * Get timestamp as milliseconds for sorting
 * @param {*} ts
 * @returns {number}
 */
function _getTimestampMs(ts) {
  if (!ts) return Date.now();
  try {
    if (typeof ts === 'number' && Number.isFinite(ts)) return ts;
    if (ts.toMillis && typeof ts.toMillis === 'function') return ts.toMillis();
    if (ts.toDate && typeof ts.toDate === 'function') return ts.toDate().getTime();
    if (ts instanceof Date) return ts.getTime();
    if (typeof ts === 'object') {
      const sec = typeof ts.seconds === 'number' ? ts.seconds : ts._seconds;
      const nsec = typeof ts.nanoseconds === 'number' ? ts.nanoseconds : (ts._nanoseconds || 0);
      if (typeof sec === 'number' && Number.isFinite(sec)) return Math.floor(sec * 1000 + nsec / 1e6);
    }
    if (typeof ts === 'string') {
      const parsed = Date.parse(ts);
      if (Number.isFinite(parsed)) return parsed;
    }
  } catch (_) {
    return Date.now();
  }
  return Date.now();
}

/**
 * Sort messages chronologically with optimistic or pending messages strictly at the end
 * @param {Array} messages
 * @returns {Array}
 */
function _sortMessages(messages) {
  if (!Array.isArray(messages)) return messages;
  messages.sort((a, b) => {
    const aOpt = Boolean(a && (a._optimistic || a._pending));
    const bOpt = Boolean(b && (b._optimistic || b._pending));
    if (aOpt !== bOpt) {
      return aOpt ? 1 : -1;
    }
    const tA = _getTimestampMs(a?.timestamp);
    const tB = _getTimestampMs(b?.timestamp);
    return tA - tB;
  });
  return messages;
}

/**
 * Get resolved user profile from cache
 * @param {string} uid
 * @returns {Object|null}
 */
export function getUserProfile(uid) {
  return _userProfileCache.get(uid) || null;
}

/**
 * Supabase Realtime Presence & Typing Indicator Service for NEXCHAT
 * Free tier, no credit card required.
 * Handles instant user typing indicators and online presence across direct chats.
 */

import {
  getMainClient,
  getOrCreateCanonicalSupabaseClient,
  isTestAuthOrMockId
} from './supabase-sharding-coordinator.js';
import { getActiveSupabaseSettings } from './supabase-config.js';

let supabaseClientPromise = null;
let currentChannel = null;
let activeChatId = null;
let activeChatType = 'direct';
let currentUserId = null;
let currentUserName = null;
let typingDebounceTimer = null;
let presenceSubscriptionGen = 0;

/**
 * Builds a deterministic bidirectional room name for two users or group
 */
export function buildPresenceChannelName(chatId, chatType, userId) {
  if (!chatId) return 'presence-global';
  if (chatType === 'group') {
    return `presence-group-${chatId}`;
  }
  const uids = [String(userId || ''), String(chatId || '')].sort().join('__');
  return `presence-direct-${uids}`;
}

/**
 * Reuses the canonical singleton Supabase client across presence, chat, and sharding.
 */
async function getSupabase() {
  if (supabaseClientPromise) return supabaseClientPromise;
  supabaseClientPromise = (async () => {
    try {
      const main = await getMainClient();
      if (main) return main;
      const config = getActiveSupabaseSettings();
      return await getOrCreateCanonicalSupabaseClient(config.url, config.anonKey, { eventsPerSecond: 10 });
    } catch (err) {
      console.warn('Could not load canonical Supabase client:', err);
      return null;
    } finally {
      supabaseClientPromise = null;
    }
  })();
  return supabaseClientPromise;
}

/**
 * Initializes chat presence and listens for typing state in a room
 * 
 * @param {object} params
 * @param {string} params.chatId - Unique chat room identifier (other user UID or group ID)
 * @param {string} [params.chatType='direct'] - 'direct' or 'group'
 * @param {string} params.userId - Current user UID (myUID)
 * @param {string} params.userName - Current user username (myUsername)
 * @param {function({isTyping: boolean, user: string, from: string}):void} params.onTypingUpdate - Typing callback
 */
export async function subscribeToChatPresence({ chatId, chatType = 'direct', userId, userName, onTypingUpdate }) {
  if (!chatId || isTestAuthOrMockId(chatId)) return;
  const resolvedChatType = chatType || 'direct';
  const myGen = ++presenceSubscriptionGen;

  // Leave previous channel if switching chats
  if (currentChannel && (activeChatId !== chatId || activeChatType !== resolvedChatType)) {
    await unsubscribeChatPresenceInternal(false);
    if (myGen !== presenceSubscriptionGen) return;
  }

  activeChatId = chatId;
  activeChatType = resolvedChatType;
  currentUserId = userId || window.myUID || (typeof myUID !== 'undefined' ? myUID : 'anon');
  currentUserName = userName || window.myUsername || (typeof myUsername !== 'undefined' ? myUsername : 'User');

  const client = await getSupabase();
  if (myGen !== presenceSubscriptionGen || activeChatId !== chatId || activeChatType !== resolvedChatType) {
    return;
  }
  if (!client) {
    console.log('Presence running in offline/local mode');
    return;
  }

  try {
    const channelName = buildPresenceChannelName(chatId, activeChatType, currentUserId);
    if (currentChannel) {
      const staleChannel = currentChannel;
      currentChannel = null;
      try { await staleChannel.unsubscribe(); } catch (_) {}
      try { client.removeChannel?.(staleChannel); } catch (_) {}
      if (myGen !== presenceSubscriptionGen || activeChatId !== chatId || activeChatType !== resolvedChatType) {
        return;
      }
    }
    const channel = client.channel(channelName);
    currentChannel = channel;

    // Listen to typing broadcast events - ONLY for other person in the active chat
    channel
      .on('broadcast', { event: 'typing' }, (payload) => {
        if (myGen !== presenceSubscriptionGen || currentChannel !== channel) return;
        const data = payload.payload;
        if (!data) return;

        const myId = currentUserId || window.myUID || (typeof myUID !== 'undefined' ? myUID : null) || localStorage.getItem('myUID');
        const senderId = data.from || data.userId;

        // RULE 1: STRICTLY IGNORE MY OWN TYPING EVENT (Prevents self typing on own screen)
        if (senderId && myId && String(senderId).toLowerCase() === String(myId).toLowerCase()) {
          return;
        }

        // RULE 2: If directed to someone else in direct chat, ignore
        if (data.to && myId && String(data.to).toLowerCase() !== String(myId).toLowerCase() && activeChatType === 'direct') {
          return;
        }

        // RULE 3: Deliver typing event only for the other person
        if (onTypingUpdate) {
          onTypingUpdate({
            isTyping: !!data.isTyping,
            action: data.action || (data.isTyping ? 'typing' : 'idle'),
            user: data.userName || data.user || 'User',
            from: senderId,
            timestamp: data.timestamp || Date.now()
          });
        }
      })
      .on('presence', { event: 'sync' }, () => {
        if (myGen !== presenceSubscriptionGen || currentChannel !== channel) return;
        const state = channel.presenceState();
        console.log('Presence state updated:', state);
      })
      .subscribe(async (status) => {
        if (myGen !== presenceSubscriptionGen || currentChannel !== channel) {
          if (status === 'SUBSCRIBED') {
            try { await channel.untrack(); } catch (_) {}
            try { await channel.unsubscribe(); } catch (_) {}
          }
          return;
        }
        if (status === 'SUBSCRIBED') {
          try {
            await channel.track({
              userId: currentUserId,
              userName: currentUserName,
              onlineAt: new Date().toISOString(),
            });
          } catch (_) {}
        }
      });
  } catch (err) {
    console.warn('Presence connection notice:', err.message);
  }
}

/**
 * Broadcasts typing status to other participants in the active chat
 * @param {boolean} isTyping
 * @param {string} [targetUid=null]
 */
export async function broadcastTyping(isTyping, targetUid = null, actionType = 'typing') {
  if (!currentChannel) return;

  const myId = currentUserId || window.myUID || (typeof myUID !== 'undefined' ? myUID : null) || localStorage.getItem('myUID') || 'anon';
  const myName = currentUserName || window.myUsername || (typeof myUsername !== 'undefined' ? myUsername : 'User');

  try {
    await currentChannel.send({
      type: 'broadcast',
      event: 'typing',
      payload: {
        from: myId,
        to: targetUid || activeChatId,
        userId: myId,
        userName: myName,
        isTyping: !!isTyping,
        action: actionType || (isTyping ? 'typing' : 'idle'),
        timestamp: Date.now(),
      },
    });
  } catch (err) {
    // Non-blocking fail-safe
  }
}

/**
 * Handles typing input event with automatic 2.5s debounce to stop typing indicator
 */
export function handleUserTypingInput() {
  broadcastTyping(true);

  if (typingDebounceTimer) {
    clearTimeout(typingDebounceTimer);
  }

  typingDebounceTimer = setTimeout(() => {
    broadcastTyping(false);
  }, 2500);
}

async function unsubscribeChatPresenceInternal(bumpGeneration = true) {
  if (bumpGeneration) {
    presenceSubscriptionGen++;
  }
  if (typingDebounceTimer) {
    clearTimeout(typingDebounceTimer);
    typingDebounceTimer = null;
  }

  const ch = currentChannel;
  currentChannel = null;
  activeChatId = null;

  if (ch) {
    try {
      try {
        const myId = currentUserId || window.myUID || (typeof myUID !== 'undefined' ? myUID : null) || localStorage.getItem('myUID') || 'anon';
        const myName = currentUserName || window.myUsername || (typeof myUsername !== 'undefined' ? myUsername : 'User');
        ch.send({
          type: 'broadcast',
          event: 'typing',
          payload: { from: myId, userId: myId, userName: myName, isTyping: false, action: 'idle', timestamp: Date.now() }
        }).catch(() => {});
      } catch (_) {}
      await ch.untrack();
      await ch.unsubscribe();
      try {
        const client = await getMainClient();
        client?.removeChannel?.(ch);
      } catch (_) {}
    } catch {}
  }
}

/**
 * Unsubscribes from active presence channel
 */
export async function unsubscribeChatPresence() {
  return unsubscribeChatPresenceInternal(true);
}

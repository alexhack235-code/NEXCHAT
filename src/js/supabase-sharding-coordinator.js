/**
 * NEXCHAT Supabase Multi-Account Distributed Sharding Coordinator
 * 
 * Architecture:
 * - 7 Accounts x 2 Projects = 14 Projects (2,800 Concurrent Realtime Connections)
 * - Account 1: Project 1 (nexchat-main: Auth, Profiles, Groups, Shard Registry, Group->Shard Router)
 *             Project 2 (nexchat-chat-1: Messages for shard 1, eu-central-1 Frankfurt)
 * - Account 2: Project 3 (nexchat-chat-2: eu-west-1 Ireland), Project 4 (nexchat-chat-3: eu-west-1 Ireland)
 * - Account 3: Project 5 (nexchat-chat-4: ap-northeast-1 Tokyo), Project 6 (nexchat-chat-5: ap-northeast-1 Tokyo)
 * - Account 4: Project 7 (nexchat-chat-6: us-west-2 Oregon), Project 8 (nexchat-chat-7: us-west-2 Oregon)
 * - Account 5: Project 9 (nexchat-chat-8: eu-west-1 Ireland), Project 10 (nexchat-chat-9: eu-west-1 Ireland)
 * - Account 6: Project 11 (nexchat-chat-10: us-east-1 N. Virginia), Project 12 (nexchat-chat-11: us-east-1 N. Virginia)
 * - Account 7: Project 13 (nexchat-chat-12: ap-northeast-2 Seoul), Project 14 (nexchat-chat-13: ap-northeast-2 Seoul)
 */

import { getActiveSupabaseSettings } from './supabase-config.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SYNTHETIC_MOCK_ID_REGEX = /^(grp_prof_|u_prof_|mock_|demo_|test_)/i;

function getCanonicalSupabaseRegistry() {
  const root = typeof globalThis !== 'undefined' ? globalThis : window;
  if (!root.__nexSupabaseRegistry) {
    root.__nexSupabaseRegistry = {
      sdkPromise: null,
      clientsByKey: new Map(),
      clientPromises: new Map(),
      shardClientsCache: new Map(),
      shardClientPromises: new Map(),
      mainClientKey: ''
    };
  }
  return root.__nexSupabaseRegistry;
}

export function isUuidString(val) {
  return typeof val === 'string' && UUID_REGEX.test(val.trim());
}

export function isTestAuthOrMockId(rawId = '') {
  if (typeof window !== 'undefined') {
    try {
      if (window.authRedirectDisabled) return true;
      const params = new URLSearchParams(window.location.search);
      if (params.get('test_auth') === 'true' || params.get('preview') === 'true') {
        return true;
      }
    } catch (_) {}
  }
  const clean = String(rawId || '').replace(/^(group_|direct_|presence-group-|presence-direct-|chat_room_)/, '').trim();
  if (!clean) return false;
  if (SYNTHETIC_MOCK_ID_REGEX.test(clean)) return true;
  if (/(?:^|_)(grp_prof_|u_prof_)/i.test(clean)) return true;
  return false;
}

// Cache of initialized Supabase client instances per shard (backed by canonical global registry)
const _registry = getCanonicalSupabaseRegistry();
const shardClientsCache = _registry.shardClientsCache;

// Local in-memory cache of group -> shard mappings to avoid redundant round-trips
const groupShardRouteCache = new Map();
const directShardRouteCache = new Map();
let cachedShardsList = null;

// Temporary cooldown map for unhealthy/unreachable shards (auto-expires)
const SHARD_UNHEALTHY_COOLDOWN_MS = 5 * 60 * 1000;
// Temporary blocklist for currently inactive/ENOTFOUND shards (remove a host here once resumed in Supabase)
const UNREACHABLE_SHARD_HOSTS = new Set([
  'qrmboientsnmiievwhqu.supabase.co', // nexchat-chat-5 (Account 3, ENOTFOUND)
  'lnlmvpylbhhevqrohhlk.supabase.co', // nexchat-chat-3 (Account 2, ENOTFOUND)
  'fsvqwiswkxsxqdonpigq.supabase.co', // nexchat-chat-10 (Account 6, ENOTFOUND)
  'ghrnwfkccvhxienkrqdn.supabase.co'  // nexchat-chat-11 (Account 6, ENOTFOUND)
]);
const unhealthyShardsMap = new Map();

function extractShardHost(url) {
  if (!url || typeof url !== 'string') return '';
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return url.replace(/^https?:\/\//i, '').split('/')[0].toLowerCase();
  }
}

/**
 * Marks a shard (by name, URL, or shard object) as temporarily unhealthy and evicts
 * any cached client or route entries pointing to it so traffic fails over immediately.
 *
 * @param {string|object} shardNameOrUrl
 * @param {string} [reason='Unreachable']
 * @param {number} [cooldownMs=SHARD_UNHEALTHY_COOLDOWN_MS]
 */
export function markShardUnhealthy(shardNameOrUrl, reason = 'Unreachable', cooldownMs = SHARD_UNHEALTHY_COOLDOWN_MS) {
  if (!shardNameOrUrl) return;
  const name = typeof shardNameOrUrl === 'string'
    ? (shardNameOrUrl.includes('://') ? '' : shardNameOrUrl)
    : (shardNameOrUrl.name || shardNameOrUrl.shardName || '');
  const url = typeof shardNameOrUrl === 'string'
    ? (shardNameOrUrl.includes('://') ? shardNameOrUrl : '')
    : (shardNameOrUrl.url || '');
  const host = extractShardHost(url);
  const until = Date.now() + cooldownMs;
  const entry = { until, reason };

  if (name) {
    unhealthyShardsMap.set(name, entry);
    const evicted = shardClientsCache.get(name);
    shardClientsCache.delete(name);
    if (evicted) {
      try { evicted.removeAllChannels?.(); } catch (_) {}
      try { evicted.realtime?.disconnect?.(); } catch (_) {}
    }
  }
  if (url) unhealthyShardsMap.set(url, entry);
  if (host) unhealthyShardsMap.set(host, entry);

  for (const [k, route] of groupShardRouteCache.entries()) {
    if ((name && route?.shardName === name) || (url && route?.url === url) || (host && extractShardHost(route?.url) === host)) {
      groupShardRouteCache.delete(k);
    }
  }
  for (const [k, route] of directShardRouteCache.entries()) {
    if ((name && route?.shardName === name) || (url && route?.url === url) || (host && extractShardHost(route?.url) === host)) {
      directShardRouteCache.delete(k);
    }
  }

  console.warn(`[SHARDING] Marked shard unhealthy (${name || host || url}) for ${Math.round(cooldownMs / 1000)}s: ${reason}`);
}

/**
 * Checks whether a shard (object, name, or URL) is currently healthy and not on cooldown
 * or pre-flagged as an unreachable DNS endpoint.
 *
 * @param {string|object} shard
 * @returns {boolean}
 */
export function isShardHealthy(shard) {
  if (!shard) return false;
  const name = typeof shard === 'string'
    ? (shard.includes('://') ? '' : shard)
    : (shard.name || shard.shardName || '');
  let url = typeof shard === 'string'
    ? (shard.includes('://') ? shard : '')
    : (shard.url || '');

  if (!url && name && Array.isArray(cachedShardsList)) {
    const match = cachedShardsList.find(s => s.name === name);
    if (match?.url) url = match.url;
  }

  const host = extractShardHost(url);
  if (host && UNREACHABLE_SHARD_HOSTS.has(host)) {
    return false;
  }
  if (name === 'nexchat-chat-5' && (!url || UNREACHABLE_SHARD_HOSTS.has(host))) {
    return false;
  }

  const now = Date.now();
  for (const key of [name, url, host]) {
    if (!key) continue;
    const entry = unhealthyShardsMap.get(key);
    if (entry) {
      if (now < entry.until) {
        return false;
      }
      unhealthyShardsMap.delete(key);
    }
  }

  return true;
}

async function loadSupabaseCreateClient() {
  const reg = getCanonicalSupabaseRegistry();
  if (!reg.sdkPromise) {
    reg.sdkPromise = import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm')
      .then((mod) => mod.createClient)
      .catch((err) => {
        reg.sdkPromise = null;
        throw err;
      });
  }
  return reg.sdkPromise;
}

/**
 * Returns a single canonical Supabase client per (url, anonKey) across the entire runtime.
 * Disables GoTrue session persistence / visibility listeners / refresh intervals because
 * NEXCHAT authenticates via Firebase Auth, preventing Multiple GoTrueClient leaks.
 */
export async function getOrCreateCanonicalSupabaseClient(url, anonKey, options = {}) {
  const cleanUrl = String(url || '').trim().replace(/\/+$/, '');
  const cleanKey = String(anonKey || '').trim();
  if (!cleanUrl || !cleanKey || cleanUrl.includes('demo-nexchat')) return null;

  const reg = getCanonicalSupabaseRegistry();
  const cacheKey = `${cleanUrl}::${cleanKey}`;
  if (reg.clientsByKey.has(cacheKey)) {
    return reg.clientsByKey.get(cacheKey);
  }
  if (reg.clientPromises.has(cacheKey)) {
    return reg.clientPromises.get(cacheKey);
  }

  const initPromise = (async () => {
    try {
      const createClient = await loadSupabaseCreateClient();
      const eventsPerSecond = Number(options.eventsPerSecond || 20);
      const client = createClient(cleanUrl, cleanKey, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
          storageKey: `nex_sb_${Math.abs(hashString(cleanUrl)).toString(36)}`
        },
        realtime: {
          params: { eventsPerSecond }
        }
      });
      reg.clientsByKey.set(cacheKey, client);
      return client;
    } finally {
      reg.clientPromises.delete(cacheKey);
    }
  })();

  reg.clientPromises.set(cacheKey, initPromise);
  return initPromise;
}

/**
 * Initializes and returns the canonical singleton Supabase client for the MAIN project (nexchat-main).
 * @returns {Promise<any>}
 */
export async function getMainClient() {
  try {
    const settings = getActiveSupabaseSettings();
    const client = await getOrCreateCanonicalSupabaseClient(settings.url, settings.anonKey, { eventsPerSecond: 20 });
    if (client) {
      getCanonicalSupabaseRegistry().mainClientKey = `${String(settings.url || '').trim().replace(/\/+$/, '')}::${String(settings.anonKey || '').trim()}`;
    }
    return client;
  } catch (err) {
    console.error('[SHARDING] Failed to initialize nexchat-main client:', err);
    return null;
  }
}

/**
 * Fetches and caches the active message shards registered in nexchat-main.
 * @param {boolean} [forceRefresh=false]
 * @returns {Promise<Array<object>>}
 */
export async function getAllShards(forceRefresh = false) {
  if (isTestAuthOrMockId()) return [];
  if (!forceRefresh && cachedShardsList && cachedShardsList.length > 0) {
    return cachedShardsList.filter(isShardHealthy);
  }

  const main = await getMainClient();
  if (!main) return [];

  try {
    const { data, error } = await main
      .from('shards')
      .select('name, account_label, url, anon_key, status, active_groups_count')
      .eq('status', 'active')
      .order('name', { ascending: true });

    if (!error && data && data.length > 0) {
      cachedShardsList = data;
      return cachedShardsList.filter(isShardHealthy);
    }
  } catch (err) {
    console.warn('[SHARDING] Notice loading shards list from main registry:', err.message);
  }

  return (cachedShardsList || []).filter(isShardHealthy);
}

/**
 * Resolves the shard configuration (name, url, anonKey) for a specific group.
 * Asks nexchat-main where this group's messages live, or auto-allocates to the least loaded shard.
 * 
 * @param {string} groupId 
 * @returns {Promise<{ shardName: string, accountLabel: string, url: string, anonKey: string } | null>}
 */
export async function getShardForGroup(groupId) {
  if (!groupId || isTestAuthOrMockId(groupId)) return null;

  // Check in-memory route cache first (skip & evict if shard became unhealthy)
  if (groupShardRouteCache.has(groupId)) {
    const cachedRoute = groupShardRouteCache.get(groupId);
    if (isShardHealthy(cachedRoute)) {
      return cachedRoute;
    }
    groupShardRouteCache.delete(groupId);
  }

  // Skip RPC / PostgREST queries for non-UUID group IDs to prevent HTTP 400 uuid syntax errors
  if (!isUuidString(groupId)) {
    const fallbackRoute = await getShardForDirectChat(`group_${groupId}`);
    if (fallbackRoute) {
      groupShardRouteCache.set(groupId, fallbackRoute);
    }
    return fallbackRoute;
  }

  const main = await getMainClient();
  if (!main) return null;

  try {
    // 1. Try fast RPC function
    const { data, error } = await main.rpc('get_group_shard', { p_group_id: groupId });
    if (!error && data && data.length > 0) {
      const route = {
        groupId: data[0].group_id,
        shardName: data[0].shard_name,
        accountLabel: data[0].account_label,
        url: data[0].url,
        anonKey: data[0].anon_key,
      };
      if (isShardHealthy(route)) {
        groupShardRouteCache.set(groupId, route);
        return route;
      }
      console.warn(`[SHARDING] Group ${groupId} mapped to unhealthy shard ${route.shardName}; failing over.`);
    }

    // 2. Direct fallback query on group_shards
    const { data: mapping, error: mapErr } = await main
      .from('group_shards')
      .select('shard_name, shards(name, account_label, url, anon_key)')
      .eq('group_id', groupId)
      .maybeSingle();

    if (!mapErr && mapping?.shards) {
      const route = {
        groupId,
        shardName: mapping.shard_name,
        accountLabel: mapping.shards.account_label,
        url: mapping.shards.url,
        anonKey: mapping.shards.anon_key,
      };
      if (isShardHealthy(route)) {
        groupShardRouteCache.set(groupId, route);
        return route;
      }
      console.warn(`[SHARDING] Group ${groupId} fallback mapped to unhealthy shard ${route.shardName}; failing over.`);
    }

    // 3. Auto-allocate shard if this group isn't routed yet
    const shards = await getAllShards();
    if (shards && shards.length > 0) {
      const sorted = [...shards].sort((a, b) => (a.active_groups_count || 0) - (b.active_groups_count || 0));
      const chosen = sorted[0];

      const route = {
        groupId,
        shardName: chosen.name,
        accountLabel: chosen.account_label,
        url: chosen.url,
        anonKey: chosen.anon_key,
      };
      groupShardRouteCache.set(groupId, route);

      // Persist allocation in background (safely wrapped in Promise.resolve for PostgREST builder compatibility)
      Promise.resolve(
        main.from('group_shards').upsert({
          group_id: groupId,
          shard_name: chosen.name,
          allocated_at: new Date().toISOString(),
          last_activity_at: new Date().toISOString()
        }, { onConflict: 'group_id' })
      ).catch(() => {});

      return route;
    }
  } catch (err) {
    console.error(`[SHARDING] Error resolving shard for group ${groupId}:`, err);
  }

  return null;
}

/**
 * Deterministic hash of string for O(1) direct chat load-balancing.
 * @param {string} str 
 * @returns {number}
 */
function hashString(str) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return hash;
}

/**
 * Resolves the shard configuration for a 1-on-1 direct chat room.
 * Uses deterministic hashing across all 7 shards for uniform load distribution.
 * 
 * @param {string} roomId 
 * @returns {Promise<{ shardName: string, accountLabel: string, url: string, anonKey: string } | null>}
 */
export async function getShardForDirectChat(roomId) {
  if (!roomId || isTestAuthOrMockId(roomId)) return null;

  if (directShardRouteCache.has(roomId)) {
    const cachedRoute = directShardRouteCache.get(roomId);
    if (isShardHealthy(cachedRoute)) {
      return cachedRoute;
    }
    directShardRouteCache.delete(roomId);
  }

  const shards = await getAllShards();
  if (!shards || shards.length === 0) return null;

  const index = Math.abs(hashString(roomId)) % shards.length;
  const chosen = shards[index];

  const route = {
    roomId,
    shardName: chosen.name,
    accountLabel: chosen.account_label,
    url: chosen.url,
    anonKey: chosen.anon_key,
  };

  directShardRouteCache.set(roomId, route);
  return route;
}

/**
 * Universal shard resolver for any room (group or direct).
 * 
 * @param {string} roomId 
 * @returns {Promise<{ shardName: string, accountLabel: string, url: string, anonKey: string } | null>}
 */
export async function getShardForRoom(roomId) {
  if (!roomId || isTestAuthOrMockId(roomId)) return null;
  if (roomId.startsWith('group_')) {
    return getShardForGroup(roomId.replace(/^group_/, ''));
  }
  return getShardForDirectChat(roomId);
}

/**
 * Gets or initializes a Supabase client for a specific shard (nexchat-chat-1 ... 7).
 * Reuses the existing client instance to stay well within the 200 Realtime connections cap.
 * 
 * @param {string} shardName 
 * @param {string} [shardUrl] 
 * @param {string} [shardAnonKey] 
 * @returns {Promise<any>}
 */
export async function getShardClient(shardName, shardUrl, shardAnonKey, _allowFailover = true) {
  if (!shardName) return null;

  if (!isShardHealthy({ name: shardName, url: shardUrl })) {
    shardClientsCache.delete(shardName);
    console.warn(`[SHARDING] Skipping unhealthy shard ${shardName}; selecting healthy failover shard.`);
    if (_allowFailover) {
      const healthyShards = await getAllShards();
      const fallback = healthyShards.find(s => s.name !== shardName && isShardHealthy(s));
      if (fallback) {
        return getShardClient(fallback.name, fallback.url, fallback.anon_key, false);
      }
    }
    return null;
  }

  if (shardClientsCache.has(shardName)) {
    return shardClientsCache.get(shardName);
  }

  // If URL/Key were not provided directly, look them up from cache or nexchat-main
  if (!shardUrl || !shardAnonKey) {
    const shards = await getAllShards();
    const found = shards.find(s => s.name === shardName);
    if (found) {
      shardUrl = found.url;
      shardAnonKey = found.anon_key;
    }
  }

  if (!shardUrl || !shardAnonKey) {
    console.error(`[SHARDING] Missing credentials for shard: ${shardName}`);
    return null;
  }

  if (!isShardHealthy({ name: shardName, url: shardUrl })) {
    markShardUnhealthy({ name: shardName, url: shardUrl }, 'Unreachable shard endpoint');
    if (_allowFailover) {
      const healthyShards = await getAllShards();
      const fallback = healthyShards.find(s => s.name !== shardName && isShardHealthy(s));
      if (fallback) {
        return getShardClient(fallback.name, fallback.url, fallback.anon_key, false);
      }
    }
    return null;
  }

  const reg = getCanonicalSupabaseRegistry();
  if (reg.shardClientPromises.has(shardName)) {
    return reg.shardClientPromises.get(shardName);
  }

  const shardPromise = (async () => {
    try {
      const client = await getOrCreateCanonicalSupabaseClient(shardUrl, shardAnonKey, { eventsPerSecond: 20 });
      if (!client) throw new Error('Failed to create canonical shard client');
      shardClientsCache.set(shardName, client);
      console.log(`[SHARDING] Connected to Shard: ${shardName} (${shardUrl})`);
      return client;
    } catch (err) {
      console.error(`[SHARDING] Could not connect to shard ${shardName}:`, err);
      markShardUnhealthy({ name: shardName, url: shardUrl }, err?.message || 'Connection failed');
      if (_allowFailover) {
        const healthyShards = await getAllShards();
        const fallback = healthyShards.find(s => s.name !== shardName && isShardHealthy(s));
        if (fallback) {
          return getShardClient(fallback.name, fallback.url, fallback.anon_key, false);
        }
      }
      return null;
    } finally {
      reg.shardClientPromises.delete(shardName);
    }
  })();

  reg.shardClientPromises.set(shardName, shardPromise);
  return shardPromise;
}

/**
 * Sends a message to a group by dynamically routing to its designated chat shard.
 * 
 * @param {string} groupId 
 * @param {object} messageData 
 * @returns {Promise<{ success: boolean, messageId?: string, shard?: string, error?: any }>}
 */
export async function sendShardedGroupMessage(groupId, messageData) {
  const route = await getShardForGroup(groupId);
  if (!route) {
    return { success: false, error: 'Could not resolve shard for group' };
  }

  const shardClient = await getShardClient(route.shardName, route.url, route.anonKey);
  if (!shardClient) {
    return { success: false, error: `Failed to connect to chat shard: ${route.shardName}` };
  }

  try {
    const payload = {
      room_id: `group_${groupId}`,
      group_id: groupId,
      sender_id: messageData.senderId || messageData.from,
      sender_name: messageData.senderName || '',
      sender_avatar: messageData.senderAvatar || 'logo.jpg',
      text: messageData.text || '',
      attachment: messageData.attachment || null,
      reply_to: messageData.replyTo || null,
      status: 'sent',
      reactions: [],
      read_by: [messageData.senderId || messageData.from],
      created_at: new Date().toISOString()
    };

    const { data, error } = await shardClient
      .from('messages')
      .insert([payload])
      .select('id')
      .single();

    if (error) throw error;

    return { success: true, messageId: data.id, shard: route.shardName };
  } catch (err) {
    const errMsg = String(err?.message || err || '');
    if (/failed to fetch|fetch failed|getaddrinfo|enotfound|err_name_not_resolved|networkerror|econnrefused|etimedout/i.test(errMsg)) {
      markShardUnhealthy({ name: route.shardName, url: route.url }, errMsg);
    }
    console.error(`[SHARDING] Error writing message to ${route.shardName}:`, err);
    return { success: false, error: err.message || err };
  }
}

/**
 * Subscribes to real-time messages for a group on its designated chat shard.
 * 
 * @param {string} groupId 
 * @param {function} onMessage 
 * @returns {Promise<{ unsubscribe: function } | null>}
 */
export async function subscribeToShardedGroup(groupId, onMessage) {
  const route = await getShardForGroup(groupId);
  if (!route) return null;

  const shardClient = await getShardClient(route.shardName, route.url, route.anonKey);
  if (!shardClient) return null;

  const channelName = `group_realtime_${groupId}`;
  const channel = shardClient
    .channel(channelName)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'messages',
        filter: `group_id=eq.${groupId}`
      },
      (payload) => {
        if (typeof onMessage === 'function') {
          onMessage(payload.new);
        }
      }
    )
    .subscribe();

  return {
    unsubscribe: () => {
      shardClient.removeChannel(channel);
    }
  };
}

/**
 * Returns current health and connection statistics across all distributed Supabase projects.
 * @returns {Promise<object>}
 */
export async function getShardStats() {
  const shards = await getAllShards();
  const totalProjects = shards.length + 1;
  const totalAccounts = Math.ceil(totalProjects / 2);
  const totalCapacity = totalProjects * 200;

  return {
    architecture: `${totalAccounts} Accounts x 2 Projects = ${totalProjects} Supabase Projects (${totalCapacity.toLocaleString()} Realtime Connections)`,
    mainProject: getActiveSupabaseSettings().url,
    totalShards: shards.length,
    activeShards: shards.map(s => ({
      name: s.name,
      account: s.account_label,
      url: s.url,
      connected: shardClientsCache.has(s.name)
    }))
  };
}

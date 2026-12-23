/**
 * =============================================================================
 * NEXCHAT - GROUP FARMING SYSTEM & GROUP LEADERBOARD
 * Module: src/js/nex-group-farming.js
 * Exposes: window.NexGroupFarming
 * =============================================================================
 * Storage & Sync:
 *   - Secondary Enterprise Firestore (`window.secondaryDb` + `window.ensureSecondaryAuth()`)
 *   - Instant local cache (`localStorage` key: `nex_group_farming_v1`)
 *   - Note: CDN Firebase v9.23.0 does not ship `firebase/firestore/pipelines`;
 *     real-time snapshots use standard modular queries (`doc`, `getDoc`, `setDoc`,
 *     `updateDoc`, `collection`, `query`, `orderBy`, `limit`, `onSnapshot`,
 *     `serverTimestamp`) via `window.nexSecondaryFirestore || window.nexFirestore`.
 * =============================================================================
 */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'nex_group_farming_v1';
  const CSS_HREF = './css/nex-group-farming.css';
  const CSS_LINK_ID = 'nexGroupFarmingStyles';
  const MODAL_ID = 'nexGroupFarmModal';
  const INFO_BTN_CARD_ID = 'nexGroupFarmInfoCard';
  const SIDEBAR_BTN_ID = 'nexSidebarGroupFarmBtn';
  const CURRENT_SEASON_ID = 's1';
  const MAX_FARM_LEVEL = 500;
  const XP_PER_LEVEL = 120;
  const MAX_XP_DELTA_PER_WRITE = 500;
  const MAX_HARVEST_DELTA_PER_WRITE = 1;
  const MAX_LEVEL_DELTA_PER_WRITE = 5;

  const CROP_TYPES = [
    {
      id: 'signal_seed',
      label: 'Signal Seed',
      minLevel: 1,
      icon: 'fa-seedling',
      color: '#00e676',
      glow: 'rgba(0, 230, 118, 0.34)'
    },
    {
      id: 'quantum_sprout',
      label: 'Quantum Sprout',
      minLevel: 3,
      icon: 'fa-spa',
      color: '#00f2fe',
      glow: 'rgba(0, 242, 254, 0.34)'
    },
    {
      id: 'neon_lotus',
      label: 'Neon Lotus',
      minLevel: 6,
      icon: 'fa-clover',
      color: '#c084fc',
      glow: 'rgba(192, 132, 252, 0.34)'
    },
    {
      id: 'hyper_orchard',
      label: 'Hyper Orchard',
      minLevel: 10,
      icon: 'fa-apple-whole',
      color: '#f59e0b',
      glow: 'rgba(245, 158, 11, 0.34)'
    },
    {
      id: 'apex_tree',
      label: 'Apex Tree',
      minLevel: 15,
      icon: 'fa-tree',
      color: '#facc15',
      glow: 'rgba(250, 204, 21, 0.36)'
    }
  ];

  const CROP_MAP = Object.create(null);
  for (let i = 0; i < CROP_TYPES.length; i++) {
    CROP_MAP[CROP_TYPES[i].id] = CROP_TYPES[i];
  }

  const STAGE_NAMES = [
    'Dormant Soil',
    'Germinating',
    'Sprouting',
    'Blooming',
    'Ready to Harvest'
  ];

  const DEFAULT_AVATAR =
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='16' fill='%23111c19'/%3E%3Ccircle cx='32' cy='26' r='11' fill='%2300e676' opacity='0.8'/%3E%3Cpath d='M16 52c0-8.8 7.2-16 16-16s16 7.2 16 16z' fill='%2300f2fe' opacity='0.65'/%3E%3C/svg%3E";

  let _activeGroupId = null;
  let _seasonFilter = 'all';
  let _unsubFarm = null;
  let _unsubContributors = null;
  let _unsubLeaderboard = null;
  let _lastFeedback = { text: '', warn: false };
  let _burstNextRender = false;
  let _domObserver = null;

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeAvatar(val) {
    if (typeof val !== 'string' || !val.trim() || val.length > 250000) return DEFAULT_AVATAR;
    return val;
  }

  function safeGroupName(val) {
    const s = String(val || 'Squad Greenhouse').trim().slice(0, 128);
    return s.length >= 1 ? s : 'Squad Greenhouse';
  }
  function clamp(num, min, max) {
    const n = Number(num);
    if (!Number.isFinite(n)) return min;
    return Math.min(max, Math.max(min, n));
  }

  function validCropType(cropType) {
    return CROP_MAP[cropType] ? cropType : 'signal_seed';
  }

  function computeLevelFromXp(xp) {
    return clamp(1 + Math.floor(Math.max(0, Number(xp) || 0) / XP_PER_LEVEL), 1, MAX_FARM_LEVEL);
  }

  function applyBoundedProgress(prevFarm, xpGain, harvestGain) {
    const safeXpGain = clamp(Math.round(Number(xpGain) || 0), 0, MAX_XP_DELTA_PER_WRITE);
    const safeHarvestGain = clamp(Math.round(Number(harvestGain) || 0), 0, MAX_HARVEST_DELTA_PER_WRITE);
    const prevXp = Math.max(0, Number(prevFarm.farmXp) || 0);
    const prevLevel = clamp(Number(prevFarm.farmLevel) || 1, 1, MAX_FARM_LEVEL);
    const prevHarvest = Math.max(0, Number(prevFarm.harvestCount) || 0);

    const nextXp = prevXp + safeXpGain;
    const rawNextLevel = computeLevelFromXp(nextXp);
    const boundedLevel = clamp(
      Math.min(prevLevel + MAX_LEVEL_DELTA_PER_WRITE, Math.max(prevLevel, rawNextLevel)),
      1,
      MAX_FARM_LEVEL
    );

    return {
      farmXp: nextXp,
      farmLevel: boundedLevel,
      harvestCount: prevHarvest + safeHarvestGain,
      xpDelta: safeXpGain,
      levelDelta: boundedLevel - prevLevel
    };
  }

  function injectStylesheet() {
    if (typeof document === 'undefined') return;
    const existing =
      document.getElementById(CSS_LINK_ID) ||
      document.querySelector('link[href*="nex-group-farming.css"]');
    if (existing) return;

    const target = document.head || document.documentElement;
    if (!target) return;
    const link = document.createElement('link');
    link.id = CSS_LINK_ID;
    link.rel = 'stylesheet';
    link.href = CSS_HREF;
    target.appendChild(link);
  }

  function getDefaultCache() {
    return {
      farms: {},
      contributors: {},
      leaderboard: {},
      animPaused: false
    };
  }

  function loadCache() {
    try {
      const raw = global.localStorage?.getItem(STORAGE_KEY);
      if (!raw) return getDefaultCache();
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return getDefaultCache();
      return {
        farms: parsed.farms && typeof parsed.farms === 'object' ? parsed.farms : {},
        contributors: parsed.contributors && typeof parsed.contributors === 'object' ? parsed.contributors : {},
        leaderboard: parsed.leaderboard && typeof parsed.leaderboard === 'object' ? parsed.leaderboard : {},
        animPaused: Boolean(parsed.animPaused)
      };
    } catch (_) {
      return getDefaultCache();
    }
  }

  function saveCache(cache) {
    try {
      global.localStorage?.setItem(STORAGE_KEY, JSON.stringify(cache));
    } catch (_) {}
  }

  function ensureDemoLeaderboardSeeded(cache) {
    if (Object.keys(cache.leaderboard).length > 0) return cache;
    const now = Date.now();
    const demoRows = [
      {
        groupId: 'nex_vanguard_alpha',
        groupName: 'Vanguard Alpha',
        groupAvatar: DEFAULT_AVATAR,
        cropType: 'apex_tree',
        seasonId: CURRENT_SEASON_ID,
        farmLevel: 16,
        farmXp: 1860,
        harvestCount: 14,
        memberCount: 18,
        topContributorName: 'Nova',
        lastActiveAtMs: now - 180000,
        updatedAtMs: now - 180000
      },
      {
        groupId: 'nex_quantum_grove',
        groupName: 'Quantum Grove',
        groupAvatar: DEFAULT_AVATAR,
        cropType: 'hyper_orchard',
        seasonId: CURRENT_SEASON_ID,
        farmLevel: 11,
        farmXp: 1240,
        harvestCount: 9,
        memberCount: 12,
        topContributorName: 'Cipher',
        lastActiveAtMs: now - 420000,
        updatedAtMs: now - 420000
      },
      {
        groupId: 'nex_neon_botanica',
        groupName: 'Neon Botanica',
        groupAvatar: DEFAULT_AVATAR,
        cropType: 'neon_lotus',
        seasonId: CURRENT_SEASON_ID,
        farmLevel: 7,
        farmXp: 760,
        harvestCount: 5,
        memberCount: 9,
        topContributorName: 'Kairo',
        lastActiveAtMs: now - 900000,
        updatedAtMs: now - 900000
      }
    ];
    for (let i = 0; i < demoRows.length; i++) {
      cache.leaderboard[demoRows[i].groupId] = demoRows[i];
    }
    saveCache(cache);
    return cache;
  }

  function getGroupContext(groupId) {
    const storeState = global.groupStore?.getState?.() || {};
    const storeGroup = storeState.currentGroup || global._currentGroupData || null;
    const resolvedId = String(
      groupId ||
      (global.currentChatType === 'group' ? global.currentChatUser : '') ||
      global._currentGroupId ||
      storeState.currentGroupId ||
      storeGroup?.id ||
      'nex_demo_squad'
    ).trim() || 'nex_demo_squad';

    const sameGroup =
      storeGroup &&
      (storeGroup.id === resolvedId || storeState.currentGroupId === resolvedId || global._currentGroupId === resolvedId);

    const domName =
      typeof document !== 'undefined'
        ? (document.getElementById('infoGroupName')?.textContent || document.getElementById('infoName')?.textContent || '').trim()
        : '';

    const groupName = String(
      (sameGroup && (storeGroup.name || storeGroup.groupName)) ||
      (global.currentChatType === 'group' && global.currentChatUser === resolvedId && global.currentChatName) ||
      (domName && domName !== 'Group Name' ? domName : '') ||
      'Squad Greenhouse'
    ).slice(0, 80);

    const groupAvatar = String(
      (sameGroup && (storeGroup.profilePic || storeGroup.groupPic || storeGroup.icon || storeGroup.photoURL)) ||
      DEFAULT_AVATAR
    );

    const storeMembersCount =
      storeState.members instanceof Map && storeState.members.size > 0
        ? storeState.members.size
        : 0;
    const arrCount = sameGroup && Array.isArray(storeGroup.members) ? storeGroup.members.length : 0;
    const memberCount = Math.max(1, storeMembersCount || arrCount || 1);

    return { groupId: resolvedId, groupName, groupAvatar, memberCount };
  }

  function getIdentity() {
    let stored = null;
    try {
      const raw = global.localStorage?.getItem('nexchat_user');
      if (raw) stored = JSON.parse(raw);
    } catch (_) {}

    const primaryUid = String(
      global.auth?.currentUser?.uid ||
      global.myUID ||
      stored?.uid ||
      global.localStorage?.getItem('myUID') ||
      'local_operative'
    );

    const isSecondaryDistinct = Boolean(
      global.isSecondaryProjectConfigured &&
      global.secondaryDb &&
      global.secondaryDb !== global.db
    );

    const secUid = isSecondaryDistinct
      ? (global.secondaryAuth?.currentUser?.uid || null)
      : (global.auth?.currentUser?.uid || global.secondaryAuth?.currentUser?.uid || null);

    const displayName = String(
      global.myUsername ||
      global.currentUsername ||
      global.currentUserName ||
      global.auth?.currentUser?.displayName ||
      stored?.username ||
      stored?.displayName ||
      'Operative'
    ).slice(0, 64);

    const avatar = String(
      global.myProfilePic ||
      global.auth?.currentUser?.photoURL ||
      stored?.profilePic ||
      DEFAULT_AVATAR
    );

    return {
      secUid: secUid ? String(secUid) : null,
      localContribId: String(secUid || primaryUid || 'local_operative'),
      primaryUid,
      displayName,
      avatar
    };
  }

  function getFirestoreHandles() {
    const nf = global.nexSecondaryFirestore || global.nexFirestore;
    const targetDb = global.secondaryDb || nf?.db || global.db || null;
    if (!nf || !targetDb) return null;
    const docFn = nf.doc || global.doc;
    const getDocFn = nf.getDoc || global.getDoc;
    const setDocFn = nf.setDoc || global.setDoc;
    const updateDocFn = nf.updateDoc || global.updateDoc;
    const collectionFn = nf.collection || global.collection;
    const queryFn = nf.query || global.query;
    const orderByFn = nf.orderBy || global.orderBy;
    const whereFn = nf.where || global.where;
    const limitFn = nf.limit || global.limit;
    const onSnapshotFn = nf.onSnapshot || global.onSnapshot;
    const serverTimestampFn = nf.serverTimestamp || global.serverTimestamp;

    if (!docFn || !getDocFn || !setDocFn || !updateDocFn || !collectionFn || !queryFn || !orderByFn || !limitFn || !onSnapshotFn) {
      return null;
    }

    return {
      db: targetDb,
      doc: docFn,
      getDoc: getDocFn,
      setDoc: setDocFn,
      updateDoc: updateDocFn,
      collection: collectionFn,
      query: queryFn,
      orderBy: orderByFn,
      where: whereFn,
      limit: limitFn,
      onSnapshot: onSnapshotFn,
      serverTimestamp: serverTimestampFn || (() => Date.now())
    };
  }

  function createDefaultFarm(ctx, actor) {
    const now = Date.now();
    return {
      groupId: ctx.groupId,
      groupName: ctx.groupName,
      groupAvatar: ctx.groupAvatar,
      cropType: 'signal_seed',
      cropStage: 2,
      seasonId: CURRENT_SEASON_ID,
      farmLevel: 1,
      farmXp: 0,
      waterLevel: 50,
      sunlightBoost: 40,
      energy: 100,
      harvestCount: 0,
      streakDays: 1,
      contributorsCount: 1,
      lastWateredBy: actor.localContribId,
      lastWateredByName: actor.displayName,
      lastWateredAtMs: 0,
      lastHarvestAtMs: 0,
      nextHarvestAtMs: 0,
      createdBy: actor.secUid || actor.localContribId,
      createdAtMs: now,
      updatedAtMs: now
    };
  }

  function normalizeFarm(raw, ctx, actor) {
    const base = createDefaultFarm(ctx, actor);
    const merged = Object.assign({}, base, raw || {});
    merged.groupId = ctx.groupId;
    merged.groupName = safeGroupName(merged.groupName || ctx.groupName);
    merged.groupAvatar = safeAvatar(merged.groupAvatar || ctx.groupAvatar);
    merged.cropType = validCropType(merged.cropType);
    merged.cropStage = clamp(Math.round(merged.cropStage), 0, 4);
    merged.seasonId = String(merged.seasonId || CURRENT_SEASON_ID).slice(0, 24);
    merged.farmLevel = clamp(Math.round(merged.farmLevel), 1, MAX_FARM_LEVEL);
    merged.farmXp = Math.max(0, Math.round(Number(merged.farmXp) || 0));
    merged.waterLevel = clamp(Math.round(merged.waterLevel), 0, 100);
    merged.sunlightBoost = clamp(Math.round(merged.sunlightBoost), 0, 100);
    merged.energy = clamp(Math.round(merged.energy), 0, 200);
    merged.harvestCount = Math.max(0, Math.round(Number(merged.harvestCount) || 0));
    merged.streakDays = Math.max(0, Math.round(Number(merged.streakDays) || 0));
    merged.contributorsCount = Math.max(1, Math.round(Number(merged.contributorsCount) || 1));
    return merged;
  }

  function getOrCreateLocalFarm(groupId) {
    const ctx = getGroupContext(groupId);
    const actor = getIdentity();
    const cache = ensureDemoLeaderboardSeeded(loadCache());
    const existing = cache.farms[ctx.groupId];
    const farm = normalizeFarm(existing, ctx, actor);
    if (!existing) {
      cache.farms[ctx.groupId] = farm;
      if (!cache.leaderboard[ctx.groupId]) {
        cache.leaderboard[ctx.groupId] = buildLeaderboardPayload(farm, ctx, actor.displayName, Date.now(), false);
      }
      saveCache(cache);
    }
    return { farm, ctx, actor, cache };
  }

  function buildLeaderboardPayload(farm, ctx, _topContributorName, nowMs, useServerTs) {
    const payload = {
      groupId: ctx.groupId,
      groupName: safeGroupName(farm.groupName || ctx.groupName),
      groupAvatar: safeAvatar(farm.groupAvatar || ctx.groupAvatar),
      cropType: validCropType(farm.cropType),
      cropStage: clamp(Math.round(farm.cropStage), 0, 4),
      seasonId: String(farm.seasonId || CURRENT_SEASON_ID).slice(0, 32),
      farmLevel: clamp(Math.round(farm.farmLevel), 1, MAX_FARM_LEVEL),
      farmXp: Math.max(0, Math.round(farm.farmXp || 0)),
      harvestCount: Math.max(0, Math.round(farm.harvestCount || 0)),
      streakDays: clamp(Math.round(farm.streakDays || 0), 0, 10000),
      contributorsCount: clamp(Math.round(farm.contributorsCount || ctx.memberCount || 1), 0, 10000),
      lastWateredAtMs: Math.max(0, Number(farm.lastWateredAtMs) || 0),
      lastHarvestAtMs: Math.max(0, Number(farm.lastHarvestAtMs) || 0),
      createdAtMs: Math.max(0, Number(farm.createdAtMs) || nowMs),
      updatedAtMs: nowMs
    };
    if (useServerTs) {
      const fh = getFirestoreHandles();
      payload.updatedAt = fh ? fh.serverTimestamp() : nowMs;
    }
    return payload;
  }

  function getTopContributorName(cache, groupId, fallbackName) {
    const map = cache.contributors?.[groupId];
    if (!map || typeof map !== 'object') return fallbackName;
    let best = null;
    const keys = Object.keys(map);
    for (let i = 0; i < keys.length; i++) {
      const c = map[keys[i]];
      if (!c) continue;
      if (!best || (Number(c.xpContributed) || 0) > (Number(best.xpContributed) || 0)) {
        best = c;
      }
    }
    return best?.displayName || fallbackName;
  }

  async function syncToSecondaryFirestore(groupId, farm, contributor, lbPayload) {
    const fh = getFirestoreHandles();
    if (!fh) return false;

    try {
      if (typeof global.ensureSecondaryAuth === 'function') {
        await global.ensureSecondaryAuth().catch(() => null);
      }
    } catch (_) {}

    const actor = getIdentity();
    const secUid = actor.secUid;
    if (!secUid) return false;

    const now = Date.now();
    const safeName = safeGroupName(farm.groupName);
    const safeAv = safeAvatar(farm.groupAvatar);
    const safeActorName = String(farm.lastWateredByName || actor.displayName || 'Operative').slice(0, 100);
    try {
      // 1. Sync group_farms/{groupId}
      const farmRef = fh.doc(fh.db, 'group_farms', groupId);
      const farmSnap = await fh.getDoc(farmRef);
      if (!farmSnap.exists()) {
        // firestore2.rules create caps: createdBy == auth.uid, farmXp <= 100, harvestCount == 0, farmLevel == 1
        const initXp = clamp(farm.farmXp, 0, 100);
        const createDoc = {
          groupId: farm.groupId,
          groupName: safeName,
          groupAvatar: safeAv,
          cropType: farm.cropType,
          cropStage: clamp(farm.cropStage, 0, 4),
          seasonId: String(farm.seasonId || CURRENT_SEASON_ID).slice(0, 32),
          farmLevel: 1,
          farmXp: initXp,
          waterLevel: clamp(farm.waterLevel, 0, 100),
          sunlightBoost: clamp(farm.sunlightBoost, 0, 100),
          energy: clamp(farm.energy, 0, 1000),
          harvestCount: 0,
          streakDays: clamp(farm.streakDays, 0, 10000),
          contributorsCount: clamp(farm.contributorsCount, 0, 10000),
          lastWateredBy: String(secUid).slice(0, 128),
          lastWateredByName: safeActorName,
          lastWateredAtMs: Math.max(0, Number(farm.lastWateredAtMs) || 0),
          lastHarvestAtMs: Math.max(0, Number(farm.lastHarvestAtMs) || 0),
          nextHarvestAtMs: Math.max(0, Number(farm.nextHarvestAtMs) || 0),
          createdBy: secUid,
          createdAt: fh.serverTimestamp(),
          createdAtMs: Math.max(0, Number(farm.createdAtMs) || now),
          updatedAt: fh.serverTimestamp(),
          updatedAtMs: now
        };
        await fh.setDoc(farmRef, createDoc);
        if (farm.farmXp > initXp || farm.harvestCount > 0 || farm.farmLevel > 1) {
          await fh.updateDoc(farmRef, {
            farmLevel: clamp(farm.farmLevel, 1, 1 + MAX_LEVEL_DELTA_PER_WRITE),
            farmXp: Math.min(farm.farmXp, initXp + MAX_XP_DELTA_PER_WRITE),
            harvestCount: Math.min(farm.harvestCount, MAX_HARVEST_DELTA_PER_WRITE),
            updatedAt: fh.serverTimestamp(),
            updatedAtMs: now
          });
        }
      } else {
        const remote = farmSnap.data() || {};
        const remoteXp = Number(remote.farmXp) || 0;
        const remoteLvl = clamp(Number(remote.farmLevel) || 1, 1, MAX_FARM_LEVEL);
        const remoteHarvest = Math.max(0, Number(remote.harvestCount) || 0);
        const remoteContribs = Math.max(0, Number(remote.contributorsCount) || 0);
        const safeFarmXp = Math.min(Math.max(remoteXp, farm.farmXp), remoteXp + MAX_XP_DELTA_PER_WRITE);
        const safeFarmLevel = clamp(
          Math.min(Math.max(remoteLvl, farm.farmLevel), remoteLvl + MAX_LEVEL_DELTA_PER_WRITE),
          1,
          MAX_FARM_LEVEL
        );
        const safeHarvestCount = Math.min(Math.max(remoteHarvest, farm.harvestCount), remoteHarvest + MAX_HARVEST_DELTA_PER_WRITE);
        const safeContribsCount = clamp(
          Math.min(Math.max(remoteContribs, farm.contributorsCount), remoteContribs + 1),
          0,
          10000
        );

        await fh.updateDoc(farmRef, {
          groupName: safeName,
          groupAvatar: safeAv,
          cropType: farm.cropType,
          cropStage: clamp(farm.cropStage, 0, 4),
          seasonId: String(farm.seasonId || CURRENT_SEASON_ID).slice(0, 32),
          farmLevel: safeFarmLevel,
          farmXp: safeFarmXp,
          waterLevel: clamp(farm.waterLevel, 0, 100),
          sunlightBoost: clamp(farm.sunlightBoost, 0, 100),
          energy: clamp(farm.energy, 0, 1000),
          harvestCount: safeHarvestCount,
          streakDays: clamp(farm.streakDays, 0, 10000),
          contributorsCount: safeContribsCount,
          lastWateredBy: String(secUid).slice(0, 128),
          lastWateredByName: safeActorName,
          lastWateredAtMs: Math.max(0, Number(farm.lastWateredAtMs) || 0),
          lastHarvestAtMs: Math.max(0, Number(farm.lastHarvestAtMs) || 0),
          nextHarvestAtMs: Math.max(0, Number(farm.nextHarvestAtMs) || 0),
          updatedAt: fh.serverTimestamp(),
          updatedAtMs: now
        });
      }

      // 2. Sync group_farms/{groupId}/contributors/{secUid}
      if (contributor) {
        const contribRef = fh.doc(fh.db, 'group_farms', groupId, 'contributors', secUid);
        const cSnap = await fh.getDoc(contribRef);
        const safeContribDisplay = String(contributor.displayName || actor.displayName || 'Operative').slice(0, 100);
        const safeContribAvatar = safeAvatar(contributor.avatar || actor.avatar);
        if (!cSnap.exists()) {
          await fh.setDoc(contribRef, {
            uid: secUid,
            primaryUid: String(actor.primaryUid || '').slice(0, 128),
            displayName: safeContribDisplay,
            avatar: safeContribAvatar,
            waterCount: clamp(contributor.waterCount, 0, 1),
            harvestAssists: clamp(contributor.harvestAssists, 0, 1),
            xpContributed: clamp(contributor.xpContributed, 0, MAX_XP_DELTA_PER_WRITE),
            lastActionAtMs: now,
            updatedAt: fh.serverTimestamp()
          });
        } else {
          const rC = cSnap.data() || {};
          const rW = Math.max(0, Number(rC.waterCount) || 0);
          const rH = Math.max(0, Number(rC.harvestAssists) || 0);
          const rX = Math.max(0, Number(rC.xpContributed) || 0);
          await fh.updateDoc(contribRef, {
            primaryUid: String(actor.primaryUid || '').slice(0, 128),
            displayName: safeContribDisplay,
            avatar: safeContribAvatar,
            waterCount: Math.min(Math.max(rW, contributor.waterCount), rW + 1),
            harvestAssists: Math.min(Math.max(rH, contributor.harvestAssists), rH + 1),
            xpContributed: Math.min(Math.max(rX, contributor.xpContributed), rX + MAX_XP_DELTA_PER_WRITE),
            lastActionAtMs: now,
            updatedAt: fh.serverTimestamp()
          });
        }
      }

      // 3. Sync group_leaderboard/{groupId}
      if (lbPayload) {
        const lbRef = fh.doc(fh.db, 'group_leaderboard', groupId);
        const lbSnap = await fh.getDoc(lbRef);
        if (!lbSnap.exists()) {
          const initLbXp = clamp(lbPayload.farmXp, 0, 100);
          await fh.setDoc(lbRef, {
            groupId: lbPayload.groupId,
            groupName: safeGroupName(lbPayload.groupName),
            groupAvatar: safeAvatar(lbPayload.groupAvatar),
            cropType: validCropType(lbPayload.cropType),
            cropStage: clamp(lbPayload.cropStage, 0, 4),
            seasonId: String(lbPayload.seasonId || CURRENT_SEASON_ID).slice(0, 32),
            farmLevel: 1,
            farmXp: initLbXp,
            harvestCount: 0,
            streakDays: clamp(lbPayload.streakDays, 0, 10000),
            contributorsCount: clamp(lbPayload.contributorsCount, 0, 10000),
            lastWateredAtMs: Math.max(0, Number(lbPayload.lastWateredAtMs) || 0),
            lastHarvestAtMs: Math.max(0, Number(lbPayload.lastHarvestAtMs) || 0),
            createdBy: secUid,
            createdAt: fh.serverTimestamp(),
            createdAtMs: Math.max(0, Number(lbPayload.createdAtMs) || now),
            updatedAt: fh.serverTimestamp(),
            updatedAtMs: now
          });
          if (lbPayload.farmXp > initLbXp || lbPayload.harvestCount > 0 || lbPayload.farmLevel > 1) {
            await fh.updateDoc(lbRef, {
              farmLevel: clamp(lbPayload.farmLevel, 1, 1 + MAX_LEVEL_DELTA_PER_WRITE),
              farmXp: Math.min(lbPayload.farmXp, initLbXp + MAX_XP_DELTA_PER_WRITE),
              harvestCount: Math.min(lbPayload.harvestCount, MAX_HARVEST_DELTA_PER_WRITE),
              updatedAt: fh.serverTimestamp(),
              updatedAtMs: now
            });
          }
        } else {
          const rLb = lbSnap.data() || {};
          const rXp = Number(rLb.farmXp) || 0;
          const rLvl = clamp(Number(rLb.farmLevel) || 1, 1, MAX_FARM_LEVEL);
          const rHarv = Math.max(0, Number(rLb.harvestCount) || 0);
          await fh.updateDoc(lbRef, {
            groupName: safeGroupName(lbPayload.groupName),
            groupAvatar: safeAvatar(lbPayload.groupAvatar),
            cropType: validCropType(lbPayload.cropType),
            cropStage: clamp(lbPayload.cropStage, 0, 4),
            seasonId: String(lbPayload.seasonId || CURRENT_SEASON_ID).slice(0, 32),
            farmLevel: clamp(Math.min(Math.max(rLvl, lbPayload.farmLevel), rLvl + MAX_LEVEL_DELTA_PER_WRITE), 1, MAX_FARM_LEVEL),
            farmXp: Math.min(Math.max(rXp, lbPayload.farmXp), rXp + MAX_XP_DELTA_PER_WRITE),
            harvestCount: Math.min(Math.max(rHarv, lbPayload.harvestCount), rHarv + MAX_HARVEST_DELTA_PER_WRITE),
            streakDays: clamp(lbPayload.streakDays, 0, 10000),
            contributorsCount: clamp(lbPayload.contributorsCount, 0, 10000),
            lastWateredAtMs: Math.max(0, Number(lbPayload.lastWateredAtMs) || 0),
            lastHarvestAtMs: Math.max(0, Number(lbPayload.lastHarvestAtMs) || 0),
            updatedAt: fh.serverTimestamp(),
            updatedAtMs: now
          });
        }
      }
      return true;
    } catch (err) {
      console.warn('[NexGroupFarming] Secondary Firestore sync fallback to local cache:', err?.code || err?.message || err);
      return false;
    }
  }

  function mutateFarm(groupId, actionType, extra) {
    const { farm, ctx, actor, cache } = getOrCreateLocalFarm(groupId);
    const now = Date.now();
    const contribMap = (cache.contributors[ctx.groupId] = cache.contributors[ctx.groupId] || {});
    const prevContrib = contribMap[actor.localContribId] || {
      uid: actor.localContribId,
      primaryUid: actor.primaryUid,
      displayName: actor.displayName,
      avatar: actor.avatar,
      waterCount: 0,
      harvestAssists: 0,
      xpContributed: 0,
      lastActionAtMs: 0
    };

    let xpGain = 0;
    let harvestGain = 0;
    let feedbackText = '';
    let feedbackWarn = false;

    if (actionType === 'water') {
      const stageGain = farm.waterLevel >= 55 && farm.sunlightBoost >= 35 ? 2 : 1;
      const nextWater = clamp(farm.waterLevel + 30, 0, 100);
      const nextStage = clamp(farm.cropStage + stageGain, 0, 4);
      const prevDay = farm.lastWateredAtMs ? Math.floor(farm.lastWateredAtMs / 86400000) : 0;
      const curDay = Math.floor(now / 86400000);
      const nextStreak = prevDay === 0 ? Math.max(1, farm.streakDays) : (curDay > prevDay ? farm.streakDays + 1 : farm.streakDays);
      xpGain = nextStage === 4 ? 55 : 40;

      farm.waterLevel = nextWater;
      farm.cropStage = nextStage;
      farm.energy = clamp(farm.energy + 10, 0, 200);
      farm.streakDays = nextStreak;
      farm.lastWateredBy = actor.localContribId;
      farm.lastWateredByName = actor.displayName;
      farm.lastWateredAtMs = now;
      prevContrib.waterCount += 1;
      feedbackText = nextStage === 4
        ? `Watered +30% (+${xpGain} XP) — Crop is Ready to Harvest!`
        : `Watered +30% (+${xpGain} XP) — Stage ${nextStage}/4 (${STAGE_NAMES[nextStage]})`;
    } else if (actionType === 'sunlight') {
      const nextSun = clamp(farm.sunlightBoost + 30, 0, 100);
      const nextStage = clamp(farm.cropStage + 1, 0, 4);
      xpGain = 45;

      farm.sunlightBoost = nextSun;
      farm.cropStage = nextStage;
      farm.energy = clamp(farm.energy + 12, 0, 200);
      prevContrib.waterCount += 0;
      feedbackText = nextStage === 4
        ? `Sunlight boosted to ${nextSun}% (+${xpGain} XP) — Ready to Harvest!`
        : `Sunlight boosted to ${nextSun}% (+${xpGain} XP) — Stage ${nextStage}/4`;
    } else if (actionType === 'harvest') {
      if (farm.cropStage < 4 && farm.waterLevel < 60 && farm.sunlightBoost < 60) {
        _lastFeedback = {
          text: 'Water or boost sunlight first until the crop reaches Ready to Harvest.',
          warn: true
        };
        renderModalIfOpen();
        return { ok: false, farm, reason: 'not_ready' };
      }
      harvestGain = 1;
      const sunBonus = Math.round(farm.sunlightBoost * 0.5);
      const streakBonus = Math.min(60, farm.streakDays * 10);
      xpGain = clamp(120 + sunBonus + streakBonus, 120, MAX_XP_DELTA_PER_WRITE);

      farm.cropStage = 1;
      farm.waterLevel = clamp(farm.waterLevel - 25, 20, 100);
      farm.sunlightBoost = clamp(farm.sunlightBoost - 20, 15, 100);
      farm.energy = clamp(farm.energy + 25, 0, 200);
      farm.lastHarvestAtMs = now;
      farm.nextHarvestAtMs = now + 60000;
      prevContrib.harvestAssists += 1;
      feedbackText = `Harvest complete! +${xpGain} XP & +1 Group Harvest`;
    } else if (actionType === 'crop') {
      const requested = validCropType(extra?.cropType);
      const spec = CROP_MAP[requested];
      if (farm.farmLevel < spec.minLevel) {
        _lastFeedback = {
          text: `${spec.label} unlocks at Farm Level ${spec.minLevel}.`,
          warn: true
        };
        renderModalIfOpen();
        return { ok: false, farm, reason: 'locked' };
      }
      farm.cropType = requested;
      feedbackText = `Active crop switched to ${spec.label}.`;
    }

    const progress = applyBoundedProgress(farm, xpGain, harvestGain);
    farm.farmXp = progress.farmXp;
    farm.farmLevel = progress.farmLevel;
    farm.harvestCount = progress.harvestCount;
    farm.updatedAtMs = now;

    // Auto-evolve crop tier when leveling up on default signal_seed unless user already picked higher
    if (actionType !== 'crop') {
      const curSpec = CROP_MAP[farm.cropType] || CROP_TYPES[0];
      let bestUnlocked = curSpec;
      for (let i = 0; i < CROP_TYPES.length; i++) {
        if (farm.farmLevel >= CROP_TYPES[i].minLevel && CROP_TYPES[i].minLevel > bestUnlocked.minLevel) {
          bestUnlocked = CROP_TYPES[i];
        }
      }
      if (bestUnlocked.id !== curSpec.id) {
        farm.cropType = bestUnlocked.id;
        feedbackText += ` · Evolved to ${bestUnlocked.label}!`;
      }
    }

    prevContrib.displayName = actor.displayName;
    prevContrib.avatar = actor.avatar;
    prevContrib.xpContributed = Math.max(0, Number(prevContrib.xpContributed) || 0) + progress.xpDelta;
    prevContrib.lastActionAtMs = now;
    contribMap[actor.localContribId] = prevContrib;

    farm.contributorsCount = Math.max(1, Object.keys(contribMap).length);
    cache.farms[ctx.groupId] = farm;

    const topName = getTopContributorName(cache, ctx.groupId, actor.displayName);
    const lbPayload = buildLeaderboardPayload(farm, ctx, topName, now, false);
    cache.leaderboard[ctx.groupId] = lbPayload;
    saveCache(cache);

    _burstNextRender = true;
    _lastFeedback = { text: feedbackText, warn: feedbackWarn };
    renderModalIfOpen();

    // Fire-and-forget secondary Firestore sync (safe when offline or unauthenticated)
    syncToSecondaryFirestore(ctx.groupId, farm, prevContrib, lbPayload);

    return { ok: true, farm, leaderboardEntry: lbPayload, xpDelta: progress.xpDelta };
  }

  function waterFarm(groupId) {
    return mutateFarm(groupId || _activeGroupId, 'water');
  }

  function boostSunlight(groupId) {
    return mutateFarm(groupId || _activeGroupId, 'sunlight');
  }

  function harvestFarm(groupId) {
    return mutateFarm(groupId || _activeGroupId, 'harvest');
  }

  function selectCropType(groupId, cropType) {
    return mutateFarm(groupId || _activeGroupId, 'crop', { cropType });
  }

  function getFarmState(groupId) {
    return getOrCreateLocalFarm(groupId || _activeGroupId).farm;
  }

  function getLeaderboardEntries(seasonFilter) {
    const cache = ensureDemoLeaderboardSeeded(loadCache());
    const activeFilter = seasonFilter || _seasonFilter || 'all';
    const list = Object.values(cache.leaderboard || {})
      .filter((item) => item && item.groupId)
      .filter((item) => activeFilter === 'all' || String(item.seasonId || CURRENT_SEASON_ID) === activeFilter)
      .sort((a, b) => {
        const xpDiff = (Number(b.farmXp) || 0) - (Number(a.farmXp) || 0);
        if (xpDiff !== 0) return xpDiff;
        return (Number(b.harvestCount) || 0) - (Number(a.harvestCount) || 0);
      });
    return list;
  }

  function renderLeaderboardTable(entries) {
    const rowsData = Array.isArray(entries) ? entries : getLeaderboardEntries(_seasonFilter);
    const bodyHtml = rowsData.length > 0
      ? rowsData.map((row, idx) => {
          const rank = idx + 1;
          const rankClass = rank <= 3 ? ` is-rank-${rank}` : '';
          const rankIcon = rank === 1 ? 'fa-crown' : (rank <= 3 ? 'fa-medal' : 'fa-hashtag');
          const crop = CROP_MAP[validCropType(row.cropType)] || CROP_TYPES[0];
          const isCurrent = _activeGroupId && row.groupId === _activeGroupId;
          const safeName = escapeHtml(row.groupName || row.groupId || 'Squad');
          const escapedAvatar = escapeHtml(safeAvatar(row.groupAvatar));
          const contribCount = Math.max(1, Number(row.contributorsCount || row.memberCount) || 1);
          const streak = Math.max(0, Number(row.streakDays) || 0);
          return `
            <tr class="${isCurrent ? 'is-current-group' : ''}" data-group-id="${escapeHtml(row.groupId)}">
              <td data-label="Rank">
                <span class="nex-farm-rank-badge${rankClass}">
                  <i class="fa-solid ${rankIcon}" aria-hidden="true"></i> ${rank}
                </span>
              </td>
              <td data-label="Group">
                <div class="nex-farm-group-cell">
                  <img class="nex-farm-group-avatar" src="${escapedAvatar}" alt="" loading="lazy" />
                  <div style="min-width:0;">
                    <div class="nex-farm-group-name">${safeName}${isCurrent ? ' (Yours)' : ''}</div>
                    <div class="nex-farm-group-sub">${contribCount} growers &bull; ${streak}d streak</div>
                  </div>
                </div>
              </td>
              <td data-label="Crop">
                <span class="nex-farm-crop-pill" style="color:${escapeHtml(crop.color)};">
                  <i class="fa-solid ${escapeHtml(crop.icon)}" aria-hidden="true"></i> ${escapeHtml(crop.label)}
                </span>
              </td>
              <td data-label="Level">Lvl ${clamp(row.farmLevel || 1, 1, MAX_FARM_LEVEL)}</td>
              <td data-label="Farm XP"><span class="nex-farm-xp-val">${Number(row.farmXp || 0).toLocaleString()} XP</span></td>
              <td data-label="Harvests">${Math.max(0, Number(row.harvestCount || 0)).toLocaleString()}</td>
            </tr>
          `;
        }).join('')
      : `
        <tr>
          <td colspan="6" data-label="Status" style="text-align:center;color:#94a3b8;padding:18px;">
            No group farms recorded for this season yet. Water your crop to claim #1!
          </td>
        </tr>
      `;

    const html = `
      <div tabindex="0" role="region" aria-labelledby="nexFarmLbTitle" class="nex-farm-table-wrap">
        <table class="nex-farm-table">
          <caption>Global Group Farming Rankings &bull; ${rowsData.length} Squads</caption>
          <thead>
            <tr>
              <th scope="col">Rank</th>
              <th scope="col">Group</th>
              <th scope="col">Crop</th>
              <th scope="col">Level</th>
              <th scope="col">Farm XP</th>
              <th scope="col">Harvests</th>
            </tr>
          </thead>
          <tbody>${bodyHtml}</tbody>
        </table>
      </div>
    `;

    if (typeof document !== 'undefined') {
      const host = document.getElementById('nexFarmLeaderboardHost');
      if (host) host.innerHTML = html;
    }
    return html;
  }

  function stopSubscriptions() {
    if (typeof _unsubFarm === 'function') { try { _unsubFarm(); } catch (_) {} }
    if (typeof _unsubContributors === 'function') { try { _unsubContributors(); } catch (_) {} }
    if (typeof _unsubLeaderboard === 'function') { try { _unsubLeaderboard(); } catch (_) {} }
    _unsubFarm = null;
    _unsubContributors = null;
    _unsubLeaderboard = null;
  }

  function startSecondarySubscriptions(groupId) {
    stopSubscriptions();
    const fh = getFirestoreHandles();
    if (!fh) return;

    Promise.resolve(global.ensureSecondaryAuth?.()).catch(() => null).finally(() => {
      if (!getIdentity().secUid) return;
      try {
        const farmRef = fh.doc(fh.db, 'group_farms', groupId);
        _unsubFarm = fh.onSnapshot(farmRef, (snap) => {
          if (!snap.exists()) return;
          const data = snap.data();
          if (!data) return;
          const ctx = getGroupContext(groupId);
          const actor = getIdentity();
          const cache = loadCache();
          const localFarm = cache.farms[groupId];
          const remoteFarm = normalizeFarm(data, ctx, actor);
          if (!localFarm || (remoteFarm.updatedAtMs || 0) >= (localFarm.updatedAtMs || 0)) {
            cache.farms[groupId] = remoteFarm;
            saveCache(cache);
            if (_activeGroupId === groupId) renderModalIfOpen();
          }
        }, () => {});
      } catch (_) {}

      try {
        const contribCol = fh.collection(fh.db, 'group_farms', groupId, 'contributors');
        const contribQuery = fh.query(contribCol, fh.orderBy('xpContributed', 'desc'), fh.limit(12));
        _unsubContributors = fh.onSnapshot(contribQuery, (snap) => {
          const cache = loadCache();
          cache.contributors[groupId] = cache.contributors[groupId] || {};
          snap.forEach((docSnap) => {
            const d = docSnap.data();
            if (d && docSnap.id) {
              cache.contributors[groupId][docSnap.id] = d;
            }
          });
          saveCache(cache);
          if (_activeGroupId === groupId) renderModalIfOpen();
        }, () => {});
      } catch (_) {}

      try {
        const lbCol = fh.collection(fh.db, 'group_leaderboard');
        const lbQuery = (_seasonFilter && _seasonFilter !== 'all' && fh.where)
          ? fh.query(lbCol, fh.where('seasonId', '==', _seasonFilter), fh.orderBy('farmXp', 'desc'), fh.limit(25))
          : fh.query(lbCol, fh.orderBy('farmXp', 'desc'), fh.limit(25));
        _unsubLeaderboard = fh.onSnapshot(lbQuery, (snap) => {
          const cache = loadCache();
          snap.forEach((docSnap) => {
            const d = docSnap.data();
            if (d && docSnap.id) {
              cache.leaderboard[docSnap.id] = Object.assign({ groupId: docSnap.id }, d);
            }
          });
          saveCache(cache);
          renderLeaderboardTable(getLeaderboardEntries(_seasonFilter));
        }, () => {});
      } catch (_) {}
    });
  }

  function ensureModalElement(initialOpen) {
    if (typeof document === 'undefined') return null;
    let modal = document.getElementById(MODAL_ID);
    if (modal) return modal;

    modal = document.createElement('div');
    modal.id = MODAL_ID;
    modal.className = initialOpen
      ? 'nex-farm-modal-backdrop is-open open'
      : 'nex-farm-modal-backdrop';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'nexFarmModalTitle');
    modal.setAttribute('aria-hidden', initialOpen ? 'false' : 'true');
    modal.style.display = initialOpen ? 'flex' : 'none';

    modal.innerHTML = `
      <div class="nex-farm-dialog">
        <div class="nex-farm-header">
          <div class="nex-farm-header-left">
            <div class="nex-farm-header-emblem"><i class="fa-solid fa-seedling" aria-hidden="true"></i></div>
            <div class="nex-farm-title-wrap">
              <h2 id="nexFarmModalTitle" class="nex-farm-title">Group Farm &amp; Leaderboard</h2>
              <div class="nex-farm-subtitle">
                <span id="nexFarmGroupBadge">Squad Greenhouse</span>
                <span id="nexFarmSyncPill" class="nex-farm-sync-pill"><i class="fa-solid fa-cloud" aria-hidden="true"></i> Secondary Cloud</span>
              </div>
            </div>
          </div>
          <div class="nex-farm-header-actions">
            <button type="button" id="nexFarmAnimToggleBtn" class="nex-farm-icon-btn" aria-pressed="false" title="Pause or resume animations">
              <i class="fa-solid fa-pause" aria-hidden="true"></i>
              <span class="nex-farm-btn-label">Pause Motion</span>
            </button>
            <button type="button" id="nexFarmCloseBtn" class="nex-farm-icon-btn nex-farm-close-btn" aria-label="Close Group Farm">
              <i class="fa-solid fa-xmark" aria-hidden="true"></i>
            </button>
          </div>
        </div>
        <div id="nexFarmBody" class="nex-farm-body"></div>
      </div>
    `;

    document.body.appendChild(modal);

    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal();
    });
    modal.querySelector('#nexFarmCloseBtn')?.addEventListener('click', closeModal);
    modal.querySelector('#nexFarmAnimToggleBtn')?.addEventListener('click', () => {
      toggleAnimations();
    });

    return modal;
  }

  function toggleAnimations(forcePaused) {
    const cache = loadCache();
    const nextPaused = typeof forcePaused === 'boolean' ? forcePaused : !cache.animPaused;
    cache.animPaused = nextPaused;
    saveCache(cache);
    applyAnimationPauseState(nextPaused);
    return nextPaused;
  }

  function applyAnimationPauseState(isPaused) {
    if (typeof document === 'undefined') return;
    const modal = document.getElementById(MODAL_ID);
    const btn = document.getElementById('nexFarmAnimToggleBtn');
    if (modal) modal.classList.toggle('is-anim-paused', Boolean(isPaused));
    if (btn) {
      btn.classList.toggle('is-paused', Boolean(isPaused));
      btn.setAttribute('aria-pressed', isPaused ? 'true' : 'false');
      btn.innerHTML = isPaused
        ? '<i class="fa-solid fa-play" aria-hidden="true"></i><span class="nex-farm-btn-label">Resume Motion</span>'
        : '<i class="fa-solid fa-pause" aria-hidden="true"></i><span class="nex-farm-btn-label">Pause Motion</span>';
    }
  }

  function renderModalIfOpen() {
    if (typeof document === 'undefined') return;
    const modal = document.getElementById(MODAL_ID);
    if (!modal || (!modal.classList.contains('is-open') && !modal.classList.contains('open'))) return;
    renderModalBody();
  }

  function renderModalBody() {
    const body = document.getElementById('nexFarmBody');
    if (!body) return;

    const { farm, ctx, cache } = getOrCreateLocalFarm(_activeGroupId);
    const cropSpec = CROP_MAP[validCropType(farm.cropType)] || CROP_TYPES[0];
    const stageName = STAGE_NAMES[farm.cropStage] || STAGE_NAMES[0];
    const xpInLevel = farm.farmXp % XP_PER_LEVEL;
    const xpScale = clamp(xpInLevel / XP_PER_LEVEL, 0.04, 1);
    const waterScale = clamp(farm.waterLevel / 100, 0.02, 1);
    const sunScale = clamp(farm.sunlightBoost / 100, 0.02, 1);
    const isReady = farm.cropStage >= 4;

    const titleBadge = document.getElementById('nexFarmGroupBadge');
    if (titleBadge) {
      titleBadge.textContent = `${farm.groupName || ctx.groupName} · Season ${String(farm.seasonId || 's1').toUpperCase()}`;
    }

    const syncPill = document.getElementById('nexFarmSyncPill');
    if (syncPill) {
      const fh = getFirestoreHandles();
      const online = Boolean(fh && getIdentity().secUid);
      syncPill.className = online ? 'nex-farm-sync-pill' : 'nex-farm-sync-pill is-local';
      syncPill.innerHTML = online
        ? '<i class="fa-solid fa-cloud" aria-hidden="true"></i> Secondary Cloud'
        : '<i class="fa-solid fa-hard-drive" aria-hidden="true"></i> Instant Local Cache';
    }

    applyAnimationPauseState(cache.animPaused);

    const stageDots = [0, 1, 2, 3, 4].map((idx) =>
      `<span class="nex-farm-stage-dot${idx <= farm.cropStage ? ' is-active' : ''}" title="${escapeHtml(STAGE_NAMES[idx])}"></span>`
    ).join('');

    const cropChips = CROP_TYPES.map((c) => {
      const unlocked = farm.farmLevel >= c.minLevel;
      const selected = farm.cropType === c.id;
      return `
        <button type="button"
          class="nex-farm-crop-chip${selected ? ' is-selected' : ''}${unlocked ? '' : ' is-locked'}"
          data-crop-id="${escapeHtml(c.id)}"
          ${unlocked ? '' : 'aria-disabled="true"'}
          title="${unlocked ? c.label : c.label + ' unlocks at Level ' + c.minLevel}">
          <i class="fa-solid ${escapeHtml(c.icon)}" style="color:${escapeHtml(c.color)};" aria-hidden="true"></i>
          <span>${escapeHtml(c.label)}</span>
          ${unlocked ? '' : `<small>(Lvl ${c.minLevel})</small>`}
        </button>
      `;
    }).join('');

    const contribObj = cache.contributors?.[ctx.groupId] || {};
    const contribList = Object.values(contribObj)
      .sort((a, b) => (Number(b.xpContributed) || 0) - (Number(a.xpContributed) || 0))
      .slice(0, 6);

    const contribHtml = contribList.length > 0
      ? contribList.map((c) => `
          <span class="nex-farm-contrib-pill">
            <i class="fa-solid fa-user-astronaut" aria-hidden="true"></i>
            <span>${escapeHtml(c.displayName || 'Operative')}</span>
            <strong>${Number(c.xpContributed || 0)} XP</strong>
          </span>
        `).join('')
      : '<span class="nex-farm-contrib-pill"><i class="fa-solid fa-seedling" aria-hidden="true"></i> Water or boost sunlight to record your squad contribution</span>';

    const burstClass = _burstNextRender ? ' is-burst' : '';
    _burstNextRender = false;

    const lbHtml = renderLeaderboardTable(getLeaderboardEntries(_seasonFilter));

    body.innerHTML = `
      <section class="nex-farm-stage-card" style="--nex-crop-color:${escapeHtml(cropSpec.color)};--nex-crop-glow:${escapeHtml(cropSpec.glow)};">
        <div class="nex-farm-plot">
          <div class="nex-farm-plot-aura" aria-hidden="true"></div>
          <div class="nex-farm-crop-orb${burstClass}" aria-hidden="true">
            <i class="fa-solid ${escapeHtml(cropSpec.icon)}"></i>
          </div>
          <div class="nex-farm-stage-badge${isReady ? ' is-ready' : ''}">
            ${escapeHtml(cropSpec.label)} &bull; ${escapeHtml(stageName)} (${farm.cropStage}/4)
          </div>
          <div class="nex-farm-stage-dots" aria-label="Growth stage ${farm.cropStage} of 4">${stageDots}</div>
          <div class="nex-farm-last-actor">
            Last watered by: <strong>${escapeHtml(farm.lastWateredByName || 'Squad')}</strong>
          </div>
        </div>

        <div class="nex-farm-controls-col">
          <div class="nex-farm-kpi-row">
            <div class="nex-farm-kpi">
              <div class="nex-farm-kpi-label"><i class="fa-solid fa-shield-halved" style="color:#00e676;" aria-hidden="true"></i> Level</div>
              <div class="nex-farm-kpi-val" id="nexFarmLevelVal">Lvl ${farm.farmLevel}</div>
            </div>
            <div class="nex-farm-kpi">
              <div class="nex-farm-kpi-label"><i class="fa-solid fa-bolt" style="color:#00f2fe;" aria-hidden="true"></i> Farm XP</div>
              <div class="nex-farm-kpi-val" id="nexFarmXpVal">${farm.farmXp.toLocaleString()}</div>
            </div>
            <div class="nex-farm-kpi">
              <div class="nex-farm-kpi-label"><i class="fa-solid fa-wheat-awn" style="color:#facc15;" aria-hidden="true"></i> Harvests</div>
              <div class="nex-farm-kpi-val" id="nexFarmHarvestVal">${farm.harvestCount.toLocaleString()}</div>
            </div>
            <div class="nex-farm-kpi">
              <div class="nex-farm-kpi-label"><i class="fa-solid fa-fire" style="color:#f97316;" aria-hidden="true"></i> Streak</div>
              <div class="nex-farm-kpi-val">${farm.streakDays}d</div>
            </div>
          </div>

          <div class="nex-farm-meters">
            <div class="nex-farm-meter-row">
              <div class="nex-farm-meter-head">
                <span><i class="fa-solid fa-droplet" style="color:#38bdf8;" aria-hidden="true"></i>Hydration</span>
                <span>${farm.waterLevel}%</span>
              </div>
              <div class="nex-farm-meter-track">
                <div class="nex-farm-meter-fill is-water" style="--meter-scale:${waterScale};"></div>
              </div>
            </div>
            <div class="nex-farm-meter-row">
              <div class="nex-farm-meter-head">
                <span><i class="fa-solid fa-sun" style="color:#facc15;" aria-hidden="true"></i>Sunlight Boost</span>
                <span>${farm.sunlightBoost}%</span>
              </div>
              <div class="nex-farm-meter-track">
                <div class="nex-farm-meter-fill is-sun" style="--meter-scale:${sunScale};"></div>
              </div>
            </div>
            <div class="nex-farm-meter-row">
              <div class="nex-farm-meter-head">
                <span><i class="fa-solid fa-angles-up" style="color:#00e676;" aria-hidden="true"></i>Next Level Progress</span>
                <span>${xpInLevel} / ${XP_PER_LEVEL} XP</span>
              </div>
              <div class="nex-farm-meter-track">
                <div class="nex-farm-meter-fill is-xp" style="--meter-scale:${xpScale};"></div>
              </div>
            </div>
          </div>

          <div class="nex-farm-crops-row" aria-label="Crop species selector">${cropChips}</div>

          <div class="nex-farm-actions">
            <button type="button" id="nexFarmWaterBtn" class="nex-farm-action-btn is-water">
              <i class="fa-solid fa-droplet" aria-hidden="true"></i> Water Crop
            </button>
            <button type="button" id="nexFarmSunlightBtn" class="nex-farm-action-btn is-sun">
              <i class="fa-solid fa-sun" aria-hidden="true"></i> Boost Sunlight
            </button>
            <button type="button" id="nexFarmHarvestBtn" class="nex-farm-action-btn is-harvest${isReady ? ' is-ready-pulse' : ''}">
              <i class="fa-solid fa-wheat-awn" aria-hidden="true"></i> Harvest Crop
            </button>
          </div>

          <div class="nex-farm-feedback${_lastFeedback.warn ? ' is-warn' : ''}" aria-live="polite">
            ${_lastFeedback.text ? `<i class="fa-solid ${_lastFeedback.warn ? 'fa-circle-exclamation' : 'fa-circle-check'}" aria-hidden="true"></i> <span>${escapeHtml(_lastFeedback.text)}</span>` : ''}
          </div>

          <div class="nex-farm-contributors" aria-label="Top squad contributors">${contribHtml}</div>
        </div>
      </section>

      <section class="nex-farm-lb-card">
        <div class="nex-farm-lb-header">
          <h3 id="nexFarmLbTitle" class="nex-farm-lb-title">
            <i class="fa-solid fa-trophy" aria-hidden="true"></i> Group Leaderboard
          </h3>
          <div class="nex-farm-lb-filters">
            <button type="button" class="nex-farm-filter-btn${_seasonFilter === 'all' ? ' is-active' : ''}" data-season-filter="all">All Seasons</button>
            <button type="button" class="nex-farm-filter-btn${_seasonFilter === CURRENT_SEASON_ID ? ' is-active' : ''}" data-season-filter="${CURRENT_SEASON_ID}">Season 1</button>
          </div>
        </div>
        <div id="nexFarmLeaderboardHost">${lbHtml}</div>
      </section>
    `;

    body.querySelector('#nexFarmWaterBtn')?.addEventListener('click', () => waterFarm(_activeGroupId));
    body.querySelector('#nexFarmSunlightBtn')?.addEventListener('click', () => boostSunlight(_activeGroupId));
    body.querySelector('#nexFarmHarvestBtn')?.addEventListener('click', () => harvestFarm(_activeGroupId));

    body.querySelectorAll('.nex-farm-crop-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const cid = chip.getAttribute('data-crop-id');
        if (cid) selectCropType(_activeGroupId, cid);
      });
    });

    body.querySelectorAll('.nex-farm-filter-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        _seasonFilter = btn.getAttribute('data-season-filter') || 'all';
        renderModalBody();
        if (_activeGroupId) startSecondarySubscriptions(_activeGroupId);
      });
    });
  }

  function openModal(groupId) {
    injectStylesheet();
    const ctx = getGroupContext(groupId);
    _activeGroupId = ctx.groupId;
    _lastFeedback = { text: '', warn: false };

    const modal = ensureModalElement(true);
    if (!modal) return;
    modal.classList.add('is-open', 'open');
    modal.style.display = 'flex';
    modal.inert = false;
    modal.hidden = false;
    modal.removeAttribute('inert');
    modal.removeAttribute('hidden');
    modal.removeAttribute('data-nex-modal-closed');
    modal.setAttribute('aria-hidden', 'false');
    renderModalBody();
    startSecondarySubscriptions(ctx.groupId);
  }

  function closeModal() {
    if (typeof document !== 'undefined') {
      const modal = document.getElementById(MODAL_ID);
      if (modal) {
        modal.classList.remove('is-open', 'open');
        modal.style.display = 'none';
        modal.setAttribute('aria-hidden', 'true');
      }
    }
    stopSubscriptions();
  }

  function injectGroupInfoButton() {
    if (typeof document === 'undefined') return;

    // 1. Self-inject into #groupInfoModal (required entry point)
    const groupInfoModal = document.getElementById('groupInfoModal');
    if (groupInfoModal && !document.getElementById(INFO_BTN_CARD_ID)) {
      const modalContent = groupInfoModal.querySelector('.modal-content') || groupInfoModal;
      const card = document.createElement('div');
      card.id = INFO_BTN_CARD_ID;
      card.className = 'nex-farm-entry-card';
      card.innerHTML = `
        <div class="nex-farm-entry-meta">
          <div class="nex-farm-entry-title">
            <i class="fa-solid fa-seedling" aria-hidden="true"></i>
            <span>Group Farm &amp; Leaderboard</span>
          </div>
          <div class="nex-farm-entry-sub">Grow your squad crop together and climb global ranks</div>
        </div>
        <button type="button" id="nexOpenGroupFarmBtn" class="nex-farm-entry-btn">
          <i class="fa-solid fa-trophy" aria-hidden="true"></i>
          <span>Group Farm &amp; Leaderboard</span>
        </button>
      `;
      const leaveBtn = modalContent.querySelector('#leaveGroupBtn');
      if (leaveBtn && leaveBtn.parentNode === modalContent) {
        modalContent.insertBefore(card, leaveBtn);
      } else {
        modalContent.appendChild(card);
      }
      card.querySelector('#nexOpenGroupFarmBtn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const gid = global.currentChatUser || global._currentGroupId || global.groupStore?.getState?.()?.currentGroupId || '';
        openModal(gid);
      });
    }

    // 2. Also inject into #infoGroupTopControls inside #infoSidebar if present
    const topControls = document.getElementById('infoGroupTopControls');
    if (topControls && !document.getElementById(SIDEBAR_BTN_ID)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = SIDEBAR_BTN_ID;
      btn.className = 'nex-farm-entry-btn nex-farm-sidebar-btn';
      btn.innerHTML = '<i class="fa-solid fa-seedling" aria-hidden="true"></i> <span>Group Farm &amp; Leaderboard</span>';
      topControls.insertBefore(btn, topControls.firstChild);
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const gid = global.currentChatUser || global._currentGroupId || global.groupStore?.getState?.()?.currentGroupId || '';
        openModal(gid);
      });
    }
  }

  function init() {
    injectStylesheet();
    if (typeof document === 'undefined') return;

    const boot = () => {
      injectGroupInfoButton();
      if (!_domObserver && document.body && typeof MutationObserver !== 'undefined') {
        _domObserver = new MutationObserver(() => {
          if (!document.getElementById(INFO_BTN_CARD_ID) || !document.getElementById(SIDEBAR_BTN_ID)) {
            injectGroupInfoButton();
          }
        });
        _domObserver.observe(document.body, { childList: true, subtree: true });
      }
    };

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', boot, { once: true });
    } else {
      boot();
    }
  }

  global.NexGroupFarming = {
    openModal,
    closeModal,
    waterFarm,
    boostSunlight,
    harvestFarm,
    renderLeaderboardTable,
    getFarmState,
    getLeaderboardEntries,
    selectCropType,
    toggleAnimations
  };

  init();
})(typeof window !== 'undefined' ? window : globalThis);

/**

 * NEXCHAT - Tactical Broadcast Channels & Verified Wire Feeds Engine

 * One-to-many broadcast publishing, channel creation, subscriber management,

 * verified wire feeds, read counters, and channel reaction metrics.

 * WhatsApp-Style Flow with Dark Obsidian Glassmorphism

 * STRICTLY NO EMOJIS: Clean cyberpunk typography and iconography.

 */

(function () {

  'use strict';

  function _getChannelFsRef(...segments) {
    const fs = window.nexFirestore || {};
    const db = fs.db || window.db;
    if (!db) return null;

    const docFn = fs.doc || window.doc;
    const setDocFn = fs.setDoc || window.setDoc;
    const deleteDocFn = fs.deleteDoc || window.deleteDoc;
    const serverTsFn = fs.serverTimestamp || window.serverTimestamp;

    if (typeof docFn === 'function' && typeof setDocFn === 'function') {
      const ref = docFn(db, ...segments);
      return {
        set: (data, opts) => (opts ? setDocFn(ref, data, opts) : setDocFn(ref, data)),
        delete: () => (typeof deleteDocFn === 'function' ? deleteDocFn(ref) : Promise.resolve()),
        timestamp: () => (typeof serverTsFn === 'function' ? serverTsFn() : new Date().toISOString())
      };
    }

    if (typeof db.collection === 'function') {
      let ref = db.collection(segments[0]);
      for (let i = 1; i < segments.length; i++) {
        ref = i % 2 === 1 ? ref.doc(segments[i]) : ref.collection(segments[i]);
      }
      return {
        set: (data, opts) => (opts ? ref.set(data, opts) : ref.set(data)),
        delete: () => ref.delete(),
        timestamp: () => window.firebase?.firestore?.FieldValue?.serverTimestamp?.() || new Date().toISOString()
      };
    }

    return null;
  }

  const FAKE_SEEDED_CHANNEL_IDS = new Set([
    'chan_camshot_official',
    'chan_localhost',
    'chan_nexchat_official',
    'chan_chronex_ai',
    'chan_cyber_defense'
  ]);

  // Keep default channels empty so real accounts only see real Firestore/user channels
  const DEFAULT_CHANNELS = [];

  class BroadcastChannelsEngine {

    constructor() {
      this.channels = [];
      this.followedChannelIds = new Set();
      this.vipUnlockedChannelIds = new Set();
      this.pendingMediaAttachment = null;
      this.activeFeedChannelId = null;
      this.currentTab = 'explore';
      this.profileTab = 'info';
      this.mutedChannelIds = new Set();
      this.hasMountedUI = false;
    }

    hasChannelVipAccess(channel) {
      if (!channel) return true;
      if (!channel.monetizationEnabled || !(Number(channel.subscriptionFeeTokens) > 0)) return true;
      if (this.isChannelAdmin(channel)) return true;
      const uid = this.getCurrentUser()?.uid || '';
      if (this.vipUnlockedChannelIds.has(channel.id)) return true;
      if (uid && Array.isArray(channel.vipMembers) && channel.vipMembers.includes(uid)) return true;
      return false;
    }

    async unlockVipChannel(channelId) {
      const channel = this.channels.find(c => c.id === channelId);
      if (!channel) return false;
      const fee = Math.max(10, parseInt(channel.subscriptionFeeTokens, 10) || 100);
      const user = this.getCurrentUser();
      const uid = user?.uid || '';
      const tm = window.nexTokenManager;
      const balance = tm && typeof tm.getBalance === 'function' ? tm.getBalance() : (Number(window.tokens) || 0);
      if (balance < fee) {
        if (window.showNotif) window.showNotif(`Need ${fee} Tokens to unlock VIP access (Balance: ${balance})`, 'error', 3200);
        return false;
      }
      if (tm && typeof tm.modifyTokens === 'function') {
        tm.modifyTokens(-fee, `VIP Channel Unlock: ${channel.name}`);
      }
      this.vipUnlockedChannelIds.add(channelId);
      this.followedChannelIds.add(channelId);
      if (!Array.isArray(channel.vipMembers)) channel.vipMembers = [];
      if (uid && !channel.vipMembers.includes(uid)) channel.vipMembers.push(uid);
      channel.totalRevenueTokens = (Number(channel.totalRevenueTokens) || 0) + fee;
      channel.followerCount = Math.max(1, (Number(channel.followerCount) || 0) + 1);
      this.saveChannels();
      this.saveFollowed();

      if (window.db && window.auth?.currentUser) {
        const subRef = _getChannelFsRef('channels', channelId, 'subscribers', window.auth.currentUser.uid);
        if (subRef) {
          subRef.set({ subscribedAt: subRef.timestamp(), vipUnlocked: true, paidTokens: fee }, { merge: true }).catch(() => {});
        }
        const fs = window.nexFirestore || {};
        const db = fs.db || window.db;
        const docFn = fs.doc || window.doc;
        const updateDocFn = fs.updateDoc || window.updateDoc;
        const arrayUnionFn = fs.arrayUnion || window.arrayUnion;
        const incFn = fs.increment || window.increment;
        if (db && typeof docFn === 'function' && typeof updateDocFn === 'function') {
          const payload = {};
          if (typeof arrayUnionFn === 'function') payload.vipMembers = arrayUnionFn(window.auth.currentUser.uid);
          if (typeof incFn === 'function') payload.totalRevenueTokens = incFn(fee);
          updateDocFn(docFn(db, 'channels', channelId), payload).catch(() => {});
        }
      }

      if (window.showNotif) window.showNotif(`VIP Access unlocked for ${channel.name} (-${fee} TOK)`, 'success', 2600);
      this.renderChannelsInUpdates();
      if (this.activeFeedChannelId === channelId) {
        this.updateFeedHeader(channelId);
        this.renderFeedPosts(channel);
      }
      return true;
    }

    async tipChannelCreator(channelId, postId = null, amount = 25) {
      const channel = this.channels.find(c => c.id === channelId);
      if (!channel) return false;
      const tipAmount = Math.max(5, parseInt(amount, 10) || 25);
      const tm = window.nexTokenManager;
      const balance = tm && typeof tm.getBalance === 'function' ? tm.getBalance() : (Number(window.tokens) || 0);
      if (balance < tipAmount) {
        if (window.showNotif) window.showNotif(`Need ${tipAmount} Tokens to send tip (Balance: ${balance})`, 'error', 2800);
        return false;
      }
      if (tm && typeof tm.modifyTokens === 'function') {
        tm.modifyTokens(-tipAmount, `Tip Creator: ${channel.name}`);
      }
      channel.totalRevenueTokens = (Number(channel.totalRevenueTokens) || 0) + tipAmount;
      if (postId && Array.isArray(channel.posts)) {
        const post = channel.posts.find(p => p.id === postId);
        if (post) post.tipsTotal = (Number(post.tipsTotal) || 0) + tipAmount;
      }
      this.saveChannels();

      if (window.db && window.auth?.currentUser) {
        const fs = window.nexFirestore || {};
        const db = fs.db || window.db;
        const docFn = fs.doc || window.doc;
        const updateDocFn = fs.updateDoc || window.updateDoc;
        const incFn = fs.increment || window.increment;
        if (db && typeof docFn === 'function' && typeof updateDocFn === 'function' && typeof incFn === 'function') {
          updateDocFn(docFn(db, 'channels', channelId), { totalRevenueTokens: incFn(tipAmount) }).catch(() => {});
          if (postId) {
            updateDocFn(docFn(db, 'channels', channelId, 'posts', postId), { tipsTotal: incFn(tipAmount) }).catch(() => {});
          }
        }
      }

      if (window.showNotif) window.showNotif(`Sent ${tipAmount} Tokens tip to ${channel.name}`, 'success', 2200);
      if (this.activeFeedChannelId === channelId) this.renderFeedPosts(channel);
      return true;
    }

    _getMutedStorageKey() {
      return `nexchat_muted_channels${this._getUidSuffix()}`;
    }

    loadMutedChannels() {
      try {
        const raw = localStorage.getItem(this._getMutedStorageKey());
        const arr = raw ? JSON.parse(raw) : [];
        this.mutedChannelIds = new Set(Array.isArray(arr) ? arr : []);
      } catch (_) {
        this.mutedChannelIds = new Set();
      }
    }

    saveMutedChannels() {
      try {
        localStorage.setItem(this._getMutedStorageKey(), JSON.stringify(Array.from(this.mutedChannelIds)));
      } catch (_) {}
    }

    isChannelMuted(channelId) {
      return Boolean(channelId && this.mutedChannelIds.has(channelId));
    }

    toggleChannelMute(channelId) {
      const targetId = channelId || this.activeFeedChannelId;
      if (!targetId) return false;
      const nowMuted = !this.mutedChannelIds.has(targetId);
      if (nowMuted) this.mutedChannelIds.add(targetId);
      else this.mutedChannelIds.delete(targetId);
      this.saveMutedChannels();
      this.syncChannelMuteUI(targetId);
      if (window.showNotif) {
        window.showNotif(nowMuted ? 'Channel notifications muted' : 'Channel notifications unmuted', 'info');
      }
      return nowMuted;
    }

    syncChannelMuteUI(channelId) {
      const muted = this.isChannelMuted(channelId || this.activeFeedChannelId);
      const menuBtn = document.getElementById('menuMuteBtn');
      if (menuBtn) {
        menuBtn.innerHTML = muted
          ? '<i class="fa-solid fa-bell"></i> Unmute'
          : '<i class="fa-solid fa-bell-slash"></i> Mute';
      }
      const profMuteBtn = document.getElementById('channelProfileMuteBtn');
      if (profMuteBtn) {
        profMuteBtn.classList.toggle('is-muted', muted);
        profMuteBtn.innerHTML = muted
          ? '<i class="fa-solid fa-bell"></i> <span>Unmuted? Enable</span>'.replace('Unmuted? Enable', 'Unmute')
          : '<i class="fa-solid fa-bell-slash"></i> <span>Mute</span>';
      }
      const settingsToggle = document.getElementById('channelSettingMuteToggle');
      if (settingsToggle) settingsToggle.checked = muted;
    }

    _getUidSuffix() {
      const uid = window.myUID || window.auth?.currentUser?.uid || localStorage.getItem('auth_uid') || localStorage.getItem('myUID') || '';
      return uid ? `_${uid}` : '';
    }

    init() {

      this.loadStorage();
      this.loadMutedChannels();

      this.injectStyles();

      this.mountModals();

      this.renderChannelsInUpdates();

      this.bindFabListeners();

      this.syncFromFirestore(false).catch(() => {});

      if (window.__NEX_DEBUG === true || localStorage.getItem('nex_debug_logs') === '1') {
        console.log('[ChannelsEngine] Initialized with', this.channels.length, 'channels');
      }

    }

    async syncFromFirestore(force = false) {
      if (this._syncPromise && !force) return this._syncPromise;
      const fs = window.nexFirestore || {};
      const db = fs.db || window.db;
      const colFn = fs.collection || window.collection;
      const getDocsFn = fs.getDocs || window.getDocs;
      const queryFn = fs.query || window.query;
      const whereFn = fs.where || window.where;
      const limitFn = fs.limit || window.limit;
      const docFn = fs.doc || window.doc;
      const getDocFn = fs.getDoc || window.getDoc;
      if (!db || typeof colFn !== 'function' || typeof getDocsFn !== 'function') return;

      const hasRealAuth = Boolean(window.auth?.currentUser);
      const uid = window.auth?.currentUser?.uid || (hasRealAuth ? (window.myUID || localStorage.getItem('auth_uid') || localStorage.getItem('myUID') || '') : '');

      this._syncPromise = (async () => {
        try {
          const queries = [];
          if (typeof queryFn === 'function' && typeof whereFn === 'function') {
            if (hasRealAuth && uid) {
              queries.push(getDocsFn(queryFn(colFn(db, 'channels'), whereFn('creatorId', '==', uid))));
            }
            if (typeof limitFn === 'function') {
              queries.push(getDocsFn(queryFn(colFn(db, 'channels'), whereFn('isPublic', '==', true), limitFn(100))));
            } else {
              queries.push(getDocsFn(queryFn(colFn(db, 'channels'), whereFn('isPublic', '==', true))));
            }
          } else if (hasRealAuth) {
            queries.push(getDocsFn(colFn(db, 'channels')));
          }

          const settled = await Promise.allSettled(queries);
          const byId = new Map();
          this.channels.forEach(c => {
            if (c && c.id && !FAKE_SEEDED_CHANNEL_IDS.has(c.id)) {
              byId.set(c.id, c);
            }
          });

          const remoteList = [];
          settled.forEach(res => {
            if (res.status !== 'fulfilled' || !res.value) return;
            res.value.forEach(docSnap => {
              const cid = docSnap.id;
              if (!cid || FAKE_SEEDED_CHANNEL_IDS.has(cid)) return;
              const d = docSnap.data ? (docSnap.data() || {}) : {};
              const prev = byId.get(cid);
              const createdAtMs = typeof d.createdAt?.toMillis === 'function'
                ? d.createdAt.toMillis()
                : (typeof d.createdAt === 'number' ? d.createdAt : (prev?.createdAt || Date.now()));
              const merged = {
                ...(prev || {}),
                ...d,
                id: cid,
                name: d.name || prev?.name || 'Channel',
                handle: d.handle || prev?.handle || '@' + cid,
                description: d.description || prev?.description || '',
                avatar: d.avatar || d.profilePic || d.icon || prev?.avatar || 'favicons/icon-192.png',
                profilePic: d.profilePic || d.avatar || prev?.profilePic || 'favicons/icon-192.png',
                icon: d.icon || d.avatar || prev?.icon || 'favicons/icon-192.png',
                creatorId: d.creatorId || d.createdBy || d.creator || prev?.creatorId || '',
                followerCount: Number(d.followerCount ?? d.subscriberCount ?? d.subscribersCount ?? prev?.followerCount ?? 1),
                createdAt: createdAtMs,
                lastPostTime: this.formatChannelTimestamp(d.lastPostTime || prev?.lastPostTime || 'Today'),
                posts: Array.isArray(prev?.posts) ? prev.posts : []
              };
              byId.set(cid, merged);
              remoteList.push(merged);

              const uidVip = (Array.isArray(d.vipMembers) && d.vipMembers.includes(uid)) || merged.creatorId === uid;
              if (uidVip) {
                this.vipUnlockedChannelIds.add(cid);
              }
              const isMineOrMember = merged.creatorId === uid
                || merged.createdBy === uid
                || merged.creator === uid
                || (Array.isArray(d.admins) && d.admins.includes(uid))
                || (Array.isArray(d.members) && d.members.includes(uid))
                || (Array.isArray(d.subscribers) && d.subscribers.includes(uid));
              if (isMineOrMember) {
                this.followedChannelIds.add(cid);
              }
            });
          });

          // Check per-channel subscriber docs for discoverable channels not yet marked followed
          if (typeof docFn === 'function' && typeof getDocFn === 'function') {
            const unfollowedToCheck = remoteList.filter(c => c && !this.followedChannelIds.has(c.id)).slice(0, 25);
            await Promise.allSettled(unfollowedToCheck.map(async (c) => {
              try {
                const subSnap = await getDocFn(docFn(db, 'channels', c.id, 'subscribers', uid));
                if (subSnap && subSnap.exists && subSnap.exists()) {
                  this.followedChannelIds.add(c.id);
                  const sData = subSnap.data ? (subSnap.data() || {}) : {};
                  if (sData.vipUnlocked) this.vipUnlockedChannelIds.add(c.id);
                }
              } catch (_) {}
            }));
          }

          this.channels = Array.from(byId.values()).sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
          this.saveChannels();
          this.saveFollowed();
          this.renderChannelsInUpdates();
          if (document.getElementById('channelsHubModal')?.classList.contains('open')) {
            this.renderModalList(document.getElementById('channelsModalSearch')?.value || '');
          }
        } catch (err) {
          console.warn('[ChannelsEngine] Firestore sync notice:', err?.message || err);
        } finally {
          this._syncPromise = null;
        }
      })();
      return this._syncPromise;
    }

    async syncChannelPostsFromFirestore(channelId) {
      if (!channelId) return;
      const fs = window.nexFirestore || {};
      const db = fs.db || window.db;
      const colFn = fs.collection || window.collection;
      const getDocsFn = fs.getDocs || window.getDocs;
      if (!db || typeof colFn !== 'function' || typeof getDocsFn !== 'function') return;
      try {
        const snap = await getDocsFn(colFn(db, 'channels', channelId, 'posts'));
        const ch = this.channels.find(c => c.id === channelId);
        if (!ch || !snap) return;
        const postMap = new Map();
        (ch.posts || []).forEach(p => { if (p && p.id) postMap.set(p.id, p); });
        snap.forEach(docSnap => {
          const p = docSnap.data ? (docSnap.data() || {}) : {};
          const rawTs = p.createdAt?.toMillis ? p.createdAt.toMillis() : (p.createdAt || Date.now());
          postMap.set(docSnap.id, {
            id: docSnap.id,
            authorName: p.authorName || ch.name || 'Admin',
            text: p.text || p.content || '',
            image: p.image || p.imageUrl || p.mediaUrl || null,
            timestamp: this.formatChannelTimestamp(rawTs),
            createdAtMs: Number(rawTs) || 0,
            views: String(p.views ?? 1),
            likes: Number(p.likes ?? 0)
          });
        });
        ch.posts = Array.from(postMap.values()).sort((a, b) => (a.createdAtMs || 0) - (b.createdAtMs || 0));
        this.saveChannels();
        if (this.activeFeedChannelId === channelId) {
          this.renderFeedPosts(ch);
        }
      } catch (err) {
        console.warn('[ChannelsEngine] Posts sync notice:', err?.message || err);
      }
    }

    loadStorage() {
      try {
        try {
          localStorage.removeItem('nexchat_channels_vault');
          localStorage.removeItem('nexchat_followed_channels');
        } catch (_) {}

        const suffix = this._getUidSuffix();
        const storedChannels = suffix ? localStorage.getItem('nexchat_channels_vault' + suffix) : null;
        if (storedChannels) {
          const parsed = JSON.parse(storedChannels);
          const cleaned = Array.isArray(parsed)
            ? parsed.filter(c => c && c.id && !FAKE_SEEDED_CHANNEL_IDS.has(c.id))
            : [];
          cleaned.forEach(ch => {
            if (ch.lastPostTime) ch.lastPostTime = this.formatChannelTimestamp(ch.lastPostTime);
            if (Array.isArray(ch.posts)) {
              ch.posts.forEach(p => {
                if (p && p.timestamp) p.timestamp = this.formatChannelTimestamp(p.timestamp);
              });
            }
          });
          this.channels = cleaned;
          this.saveChannels();
        } else {
          this.channels = [];
        }

        const storedFollowed = suffix ? localStorage.getItem('nexchat_followed_channels' + suffix) : null;
        if (storedFollowed) {
          const followedArr = JSON.parse(storedFollowed);
          this.followedChannelIds = new Set(
            (Array.isArray(followedArr) ? followedArr : []).filter(id => id && !FAKE_SEEDED_CHANNEL_IDS.has(id))
          );
          this.saveFollowed();
        } else {
          this.followedChannelIds = new Set();
        }
      } catch (err) {
        console.warn('[ChannelsEngine] Storage load fallback:', err);
        this.channels = [];
        this.followedChannelIds = new Set();
      }
    }

    saveChannels() {
      try {
        const suffix = this._getUidSuffix();
        if (suffix) {
          localStorage.setItem('nexchat_channels_vault' + suffix, JSON.stringify(this.channels));
        }
      } catch (e) { }
    }

    saveFollowed() {
      try {
        const suffix = this._getUidSuffix();
        if (suffix) {
          localStorage.setItem('nexchat_followed_channels' + suffix, JSON.stringify(Array.from(this.followedChannelIds)));
        }
      } catch (e) { }
    }

    getCurrentUser() {

      if (window.auth?.currentUser) {

        return window.auth.currentUser;

      }

      return {

        uid: 'user_' + (localStorage.getItem('nex_device_id') || 'local_node'),

        displayName: localStorage.getItem('nex_user_name') || 'Operator'

      };

    }

    isChannelAdmin(channel) {
      if (!channel) return false;
      const user = this.getCurrentUser();
      const uid = user?.uid || '';
      if (!uid) return false;
      if (channel.creatorId && channel.creatorId === uid) return true;
      if (Array.isArray(channel.admins) && channel.admins.includes(uid)) return true;
      if (Array.isArray(channel.adminIds) && channel.adminIds.includes(uid)) return true;
      return false;
    }

    formatCompactCount(value) {
      if (value === null || value === undefined || value === '') return '0';
      if (typeof value === 'string') {
        const trimmed = value.trim();
        if (/^\d+(\.\d+)?[KMB]$/i.test(trimmed)) {
          return trimmed.toUpperCase().replace(/\.0([KMB])$/, '$1');
        }
      }
      const num = Number(value);
      if (isNaN(num) || num < 0) return '0';
      if (num >= 1000000) return (num / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
      if (num >= 1000) return (num / 1000).toFixed(1).replace(/\.0$/, '') + 'K';
      return String(Math.round(num));
    }

    formatFollowerCount(count) {
      if (count === null || count === undefined || count === '') return '0 followers';
      const num = Number(count);
      const formatted = this.formatCompactCount(count);
      return `${formatted} ${num === 1 ? 'follower' : 'followers'}`;
    }

    formatChannelTimestamp(value) {
      if (!value) {
        return new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
      }
      if (value instanceof Date) {
        return value.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
      }
      let str = String(value).trim();
      if (!str) {
        return new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
      }
      str = str.replace(/\b(\d{1,2}:\d{2})\s*(a\.?m\.?|p\.?m\.?)\b/gi, (_, hm, mer) => {
        const normalizedMer = mer.toLowerCase().startsWith('p') ? 'PM' : 'AM';
        return `${hm} ${normalizedMer}`;
      });
      return str;
    }

    injectStyles() {

      if (document.getElementById('channels-engine-styles')) return;

      const style = document.createElement('style');

      style.id = 'channels-engine-styles';

      style.textContent = `

        /* Channels Engine Modal & Feed Styles */

        .channels-modal-overlay {
          position: fixed;
          top: 0;
          left: 0;
          right: 0;
          bottom: 0;
          background: rgba(11, 20, 26, 0.88);
          backdrop-filter: blur(8px);
          -webkit-backdrop-filter: blur(8px);
          z-index: 10005;
          display: none;
          visibility: hidden;
          align-items: center;
          justify-content: center;
          padding: 14px;
          opacity: 0;
          pointer-events: none;
          transition: opacity 0.22s ease;
          box-sizing: border-box;
        }
        .channels-modal-overlay.open {
          display: flex;
          visibility: visible;
          opacity: 1;
          pointer-events: auto;
        }

        .channels-modal-card {

          width: 100%;

          max-width: 520px;

          background: #111b21;

          border: 1px solid rgba(255, 255, 255, 0.08);

          border-radius: 18px;

          box-shadow: 0 16px 40px rgba(0, 0, 0, 0.7);

          overflow: hidden;

          display: flex;

          flex-direction: column;

          max-height: 88vh;

          transform: translateY(12px) scale(0.98);

          transition: transform 0.25s cubic-bezier(0.16, 1, 0.3, 1);

        }

        .channels-modal-overlay.open .channels-modal-card {

          transform: translateY(0) scale(1);

        }

        .channels-modal-header {

          display: flex;

          align-items: center;

          justify-content: space-between;

          padding: 14px 18px;

          background: #182229;

          border-bottom: 1px solid rgba(255, 255, 255, 0.06);

        }

        .channels-header-left {

          display: flex;

          align-items: center;

          gap: 10px;

        }

        .channels-header-icon {

          width: 34px;

          height: 34px;

          border-radius: 10px;

          background: rgba(0, 255, 102, 0.12);

          border: 1px solid rgba(0, 255, 102, 0.3);

          color: #00ff66;

          display: flex;

          align-items: center;

          justify-content: center;

          font-size: 15px;

        }

        .channels-header-title {

          font-size: 17px;

          font-weight: 700;

          color: #e9edef;

          margin: 0;

        }

        .channels-header-actions {

          display: flex;

          align-items: center;

          gap: 8px;

        }

        .btn-create-channel-pill {

          background: #00a884;

          color: #111b21;

          border: none;

          padding: 6px 14px;

          border-radius: 9999px;

          font-size: 12.5px;

          font-weight: 700;

          cursor: pointer;

          display: inline-flex;

          align-items: center;

          gap: 6px;

          transition: background 0.18s ease;

        }

        .btn-create-channel-pill:hover {

          background: #00c498;

        }

        .channels-close-btn {

          background: transparent;

          border: none;

          color: #8696a0;

          font-size: 18px;

          width: 32px;

          height: 32px;

          border-radius: 50%;

          cursor: pointer;

          display: flex;

          align-items: center;

          justify-content: center;

        }

        .channels-close-btn:hover {

          background: rgba(255, 255, 255, 0.08);

          color: #e9edef;

        }

        /* Tabs */

        .channels-modal-tabs {

          display: flex;

          background: #111b21;

          border-bottom: 1px solid rgba(255, 255, 255, 0.06);

          padding: 0 14px;

        }

        .channel-tab-btn {

          flex: 1;

          padding: 11px 8px;

          background: transparent;

          border: none;

          border-bottom: 2px solid transparent;

          color: #8696a0;

          font-size: 13.5px;

          font-weight: 600;

          cursor: pointer;

          text-align: center;

          transition: all 0.18s ease;

        }

        .channel-tab-btn.active {

          color: #00ff66;

          border-bottom-color: #00ff66;

        }

        /* Search in Modal */

        .channels-search-bar {

          padding: 10px 14px 6px 14px;

          background: #111b21;

        }

        .channels-search-input-box {

          display: flex;

          align-items: center;

          gap: 10px;

          background: #202c33;

          border-radius: 9999px;

          padding: 0 14px;

          height: 36px;

          border: 1px solid rgba(255, 255, 255, 0.06);

        }

        .channels-search-input {

          background: transparent;

          border: none;

          outline: none;

          color: #e9edef;

          font-size: 13.5px;

          width: 100%;

        }

        .channels-search-input::placeholder {

          color: #8696a0;

        }

        /* Channel Item List */

        .channels-modal-list {

          flex: 1 1 auto;

          overflow-y: auto;

          padding: 6px 0;

          max-height: 52vh;

        }

        .channel-card-row {

          display: flex;

          align-items: center;

          gap: 12px;

          padding: 10px 16px;

          cursor: pointer;

          transition: background 0.15s ease;

          border-bottom: 1px solid rgba(255, 255, 255, 0.03);

        }

        .channel-card-row:hover {

          background: rgba(255, 255, 255, 0.04);

        }

        .channel-card-avatar {

          width: 46px;

          height: 46px;

          border-radius: 50%;

          object-fit: cover;

          background: #202c33;

          flex-shrink: 0;

          border: 1.5px solid rgba(0, 255, 102, 0.3);

        }

        .channel-card-info {

          flex: 1 1 auto;

          min-width: 0;

        }

        .channel-card-title-row {

          display: flex;

          align-items: center;

          gap: 6px;

        }

        .channel-card-name {

          font-size: 15px;

          font-weight: 700;

          color: #e9edef;

          white-space: nowrap;

          overflow: hidden;

          text-overflow: ellipsis;

        }

        .channel-verified-badge {

          color: #00ff66;

          font-size: 13px;

          flex-shrink: 0;

        }

        .channel-card-followers {

          font-size: 12px;

          color: #8696a0;

          margin-top: 2px;

        }

        .channel-card-snippet {

          font-size: 12.5px;

          color: #64748b;

          white-space: nowrap;

          overflow: hidden;

          text-overflow: ellipsis;

          margin-top: 3px;

        }

        .btn-follow-toggle {

          padding: 6px 14px;

          border-radius: 9999px;

          font-size: 12px;

          font-weight: 700;

          cursor: pointer;

          flex-shrink: 0;

          transition: all 0.18s ease;

          border: 1px solid #00a884;

          background: transparent;

          color: #00a884;

        }

        .btn-follow-toggle:hover {

          background: rgba(0, 168, 132, 0.12);

        }

        .btn-follow-toggle.following {

          background: #202c33;

          border-color: rgba(255, 255, 255, 0.1);

          color: #8696a0;

        }

        .btn-follow-toggle.following:hover {

          background: rgba(239, 68, 68, 0.12);

          border-color: #ef4444;

          color: #ef4444;

        }

        /* Updates Tab Channel Card Rows - WhatsApp 16px Natural Alignment */

        .updates-channels-followed-list {

          display: flex;

          flex-direction: column;

          width: 100%;

          box-sizing: border-box;

        }

        .updates-channel-item {

          display: flex;

          align-items: center;

          gap: 14px;

          padding: 12px 16px;

          cursor: pointer;

          position: relative;

          transition: all 0.22s cubic-bezier(0.16, 1, 0.3, 1);

          border-bottom: 1px solid rgba(255, 255, 255, 0.04);

          box-sizing: border-box;

          background: transparent;

        }

        .updates-channel-item:hover {

          background: linear-gradient(90deg, rgba(0, 255, 136, 0.07) 0%, rgba(255, 255, 255, 0.03) 100%);

          transform: translateX(2px);

        }

        .updates-channel-avatar-wrap {

          position: relative;

          flex-shrink: 0;

          width: 52px;

          height: 52px;

        }

        .updates-channel-avatar {

          width: 52px;

          height: 52px;

          min-width: 52px;

          min-height: 52px;

          border-radius: 50%;

          object-fit: cover;

          background: #182229;

          border: 1.5px solid rgba(0, 255, 136, 0.35);

          box-shadow: 0 4px 14px rgba(0, 0, 0, 0.4), 0 0 10px rgba(0, 255, 136, 0.12);

          transition: transform 0.22s ease, border-color 0.22s ease, box-shadow 0.22s ease;

          display: block;

        }

        .updates-channel-item:hover .updates-channel-avatar {

          transform: scale(1.05);

          border-color: #00ff88;

          box-shadow: 0 0 16px rgba(0, 255, 136, 0.4);

        }

        .channel-avatar-unread-dot {

          position: absolute;

          bottom: 1px;

          right: 1px;

          width: 12px;

          height: 12px;

          background: #00ff88;

          border: 2px solid #111b21;

          border-radius: 50%;

          box-shadow: 0 0 8px #00ff88;

          animation: channelDotPulse 2s infinite ease-in-out;

        }

        @keyframes channelDotPulse {

          0%, 100% { transform: scale(1); box-shadow: 0 0 6px #00ff88; }

          50% { transform: scale(1.2); box-shadow: 0 0 12px #00ff88; }

        }

        .updates-channel-content {

          flex: 1 1 auto;

          min-width: 0;

          display: flex;

          flex-direction: column;

          gap: 4px;

        }

        .updates-channel-top {

          display: flex;

          align-items: center;

          justify-content: space-between;

          gap: 8px;

        }

        .updates-channel-name-wrap {

          display: flex;

          align-items: center;

          gap: 4px;

          min-width: 0;

          flex: 1;

        }

        .updates-channel-name {

          font-size: 15.5px;

          font-weight: 700;

          color: #f1f5f9;

          white-space: nowrap;

          overflow: hidden;

          text-overflow: ellipsis;

          letter-spacing: -0.2px;

        }

        .channel-verified-badge {

          display: inline-flex;

          align-items: center;

          justify-content: center;

          color: #00ff88;

          font-size: 13px;

          margin-left: 3px;

          flex-shrink: 0;

          filter: drop-shadow(0 0 6px rgba(0, 255, 136, 0.7));

          animation: verifiedBadgeShimmer 3s infinite ease-in-out;

        }

        @keyframes verifiedBadgeShimmer {

          0%, 100% { filter: drop-shadow(0 0 4px rgba(0, 255, 136, 0.5)); transform: scale(1); }

          50% { filter: drop-shadow(0 0 9px rgba(0, 255, 136, 0.9)); transform: scale(1.08); }

        }

        .updates-channel-followers-inline {

          font-size: 10.5px;

          font-family: 'JetBrains Mono', monospace;

          color: #64748b;

          background: rgba(255, 255, 255, 0.04);

          border: 1px solid rgba(255, 255, 255, 0.08);

          padding: 1px 7px;

          border-radius: 4px;

          margin-left: 6px;

          letter-spacing: 0.2px;

          white-space: nowrap;

        }

        .updates-channel-time {

          font-size: 11.5px;

          font-family: 'JetBrains Mono', monospace;

          color: #8696a0;

          flex-shrink: 0;

        }

        .updates-channel-time.unread {

          color: #00ff88;

          font-weight: 700;

        }

        .updates-channel-bottom {

          display: flex;

          align-items: center;

          justify-content: space-between;

          gap: 8px;

        }

        .updates-channel-snippet {

          font-size: 13.5px;

          color: #8696a0;

          white-space: nowrap;

          overflow: hidden;

          text-overflow: ellipsis;

          flex: 1;

          min-width: 0;

        }

        .updates-channel-actions {

          display: flex;

          align-items: center;

          gap: 8px;

          flex-shrink: 0;

        }

        .updates-channel-unread-pill {

          min-width: 20px;

          height: 20px;

          border-radius: 10px;

          background: #00ff88;

          color: #06100c;

          font-size: 11px;

          font-weight: 800;

          font-family: 'JetBrains Mono', monospace;

          display: inline-flex;

          align-items: center;

          justify-content: center;

          padding: 0 6px;

          box-shadow: 0 0 10px rgba(0, 255, 136, 0.6);

          animation: channelPillPulse 2s infinite ease-in-out;

        }

        @keyframes channelPillPulse {

          0%, 100% { box-shadow: 0 0 6px rgba(0, 255, 136, 0.4); transform: scale(1); }

          50% { box-shadow: 0 0 14px rgba(0, 255, 136, 0.85); transform: scale(1.06); }

        }

        .channel-list-follow-pill {

          border-radius: 9999px;

          font-size: 11px;

          font-weight: 700;

          padding: 3px 11px;

          cursor: pointer;

          border: 1px solid rgba(0, 255, 136, 0.35);

          background: rgba(0, 255, 136, 0.1);

          color: #00ff88;

          transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);

          display: inline-flex;

          align-items: center;

          gap: 4px;

          outline: none;

        }

        .channel-list-follow-pill:hover {

          background: #00ff88;

          color: #06100c;

          box-shadow: 0 0 14px rgba(0, 255, 136, 0.5);

          transform: translateY(-1px);

        }

        .channel-list-follow-pill.following {

          background: rgba(255, 255, 255, 0.06);

          border-color: rgba(255, 255, 255, 0.14);

          color: #94a3b8;

        }

        .channel-list-follow-pill.following:hover {

          background: rgba(239, 68, 68, 0.14);

          border-color: rgba(239, 68, 68, 0.4);

          color: #ef4444;

          box-shadow: 0 0 10px rgba(239, 68, 68, 0.3);

        }

        /* Discover More Channels Carousel */

        .channels-discover-strip {

          padding: 16px 16px 18px 16px;

          border-bottom: 1px solid rgba(255, 255, 255, 0.06);

          box-sizing: border-box;

        }

        .channels-discover-title {

          font-size: 13.5px;

          font-weight: 700;

          color: #94a3b8;

          margin-bottom: 12px;

          display: flex;

          align-items: center;

          justify-content: space-between;

        }

        .discover-title-left {

          display: flex;

          align-items: center;

          gap: 8px;

        }

        .discover-pill-count {

          font-size: 10.5px;

          font-family: 'JetBrains Mono', monospace;

          color: #00ff88;

          background: rgba(0, 255, 136, 0.1);

          border: 1px solid rgba(0, 255, 136, 0.25);

          padding: 2px 7px;

          border-radius: 9999px;

        }

        .channels-cards-scroll {

          display: flex;

          gap: 12px;

          overflow-x: auto;

          scrollbar-width: none;

          padding-bottom: 6px;

          box-sizing: border-box;

        }

        .channels-cards-scroll::-webkit-scrollbar {

          display: none;

        }

        .channel-spotlight-card {

          width: 148px;

          min-width: 148px;

          background: linear-gradient(145deg, rgba(17, 27, 33, 0.9) 0%, rgba(13, 20, 25, 0.95) 100%);

          border: 1px solid rgba(0, 255, 136, 0.16);

          border-radius: 16px;

          padding: 16px 12px 14px 12px;

          display: flex;

          flex-direction: column;

          align-items: center;

          text-align: center;

          position: relative;

          box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);

          transition: transform 0.22s cubic-bezier(0.22, 1.35, 0.36, 1), box-shadow 0.22s ease, border-color 0.22s ease;

          cursor: pointer;

          box-sizing: border-box;

          contain: layout style;

          touch-action: manipulation;

        }

        .channel-spotlight-card:hover {

          transform: translateY(-4px) scale(1.02);

          border-color: rgba(0, 255, 136, 0.45);

          box-shadow: 0 14px 34px rgba(0, 0, 0, 0.7), 0 0 22px rgba(0, 255, 136, 0.2);

        }

        .spotlight-avatar-wrap {

          position: relative;

          margin-bottom: 10px;

        }

        .spotlight-avatar {

          width: 52px;

          height: 52px;

          border-radius: 50%;

          object-fit: cover;

          border: 2px solid rgba(0, 255, 136, 0.35);

          box-shadow: 0 4px 12px rgba(0, 0, 0, 0.4), 0 0 10px rgba(0, 255, 136, 0.15);

          transition: transform 0.22s ease, border-color 0.22s ease, box-shadow 0.22s ease;

          display: block;

        }

        .channel-spotlight-card:hover .spotlight-avatar {

          transform: scale(1.06);

          border-color: #00ff88;

          box-shadow: 0 0 16px rgba(0, 255, 136, 0.45);

        }

        .spotlight-verified-corner {

          position: absolute;

          bottom: 0;

          right: -2px;

          color: #00ff88;

          background: #111b21;

          border-radius: 50%;

          font-size: 13px;

          filter: drop-shadow(0 0 6px rgba(0, 255, 136, 0.7));

        }

        .spotlight-name {

          font-size: 13.5px;

          font-weight: 700;

          color: #f1f5f9;

          white-space: nowrap;

          overflow: hidden;

          text-overflow: ellipsis;

          width: 100%;

          margin-bottom: 2px;

          letter-spacing: -0.2px;

        }

        .spotlight-followers {

          font-size: 11px;

          font-family: 'JetBrains Mono', monospace;

          color: #8696a0;

          margin-bottom: 10px;

        }

        .spotlight-btn-follow {

          margin-top: auto;

          width: 100%;

          padding: 6px 0;

          font-size: 12px;

          font-weight: 700;

          border-radius: 9999px;

          background: rgba(0, 255, 136, 0.12);

          color: #00ff88;

          border: 1px solid rgba(0, 255, 136, 0.4);

          cursor: pointer;

          transition: all 0.2s ease;

          display: inline-flex;

          align-items: center;

          justify-content: center;

          gap: 5px;

          outline: none;

        }

        .spotlight-btn-follow:hover {

          background: #00ff88;

          color: #06100c;

          box-shadow: 0 0 14px rgba(0, 255, 136, 0.5);

          transform: translateY(-1px);

        }

        .spotlight-btn-follow.following {

          background: rgba(255, 255, 255, 0.08);

          border-color: rgba(255, 255, 255, 0.16);

          color: #94a3b8;

        }

        .spotlight-btn-follow.following:hover {

          background: rgba(239, 68, 68, 0.14);

          border-color: rgba(239, 68, 68, 0.4);

          color: #ef4444;

          box-shadow: 0 0 10px rgba(239, 68, 68, 0.3);

        }

        .channels-empty-hub {

          padding: 32px 20px;

          text-align: center;

          color: #8696a0;

          box-sizing: border-box;

        }

        .channels-empty-icon-wrap {

          width: 56px;

          height: 56px;

          border-radius: 50%;

          background: rgba(0, 255, 136, 0.08);

          border: 1px solid rgba(0, 255, 136, 0.25);

          display: inline-flex;

          align-items: center;

          justify-content: center;

          color: #00ff88;

          font-size: 24px;

          margin-bottom: 14px;

          box-shadow: 0 0 16px rgba(0, 255, 136, 0.15);

        }

        .channels-empty-title {

          font-size: 15px;

          font-weight: 700;

          color: #f1f5f9;

          margin: 0 0 6px 0;

        }

        .channels-empty-subtitle {

          font-size: 12.5px;

          color: #64748b;

          line-height: 1.45;

          max-width: 300px;

          margin: 0 auto;

        }

        /* Channel Feed Modal */

        .channel-feed-card {

          max-width: 600px;

          height: 85vh;

        }

        .channel-feed-header {

          display: flex;

          align-items: center;

          justify-content: space-between;

          padding: 12px 16px;

          background: #182229;

          border-bottom: 1px solid rgba(255, 255, 255, 0.08);

        }

        .feed-header-contact {

          display: flex;

          align-items: center;

          gap: 10px;

        }

        .feed-header-avatar {

          width: 40px;

          height: 40px;

          border-radius: 50%;

          object-fit: cover;

          border: 1.5px solid rgba(0, 255, 102, 0.35);

        }

        .feed-header-name {

          font-size: 15.5px;

          font-weight: 700;

          color: #e9edef;

        }

        .feed-header-sub {

          font-size: 12px;

          color: #8696a0;

        }

        .channel-posts-timeline {

          flex: 1 1 auto;

          overflow-y: auto;

          padding: 16px;

          background: #0b141a;

          display: flex;

          flex-direction: column;

          gap: 14px;

        }

        .channel-post-card {

          background: #182229;

          border: 1px solid rgba(255, 255, 255, 0.06);

          border-radius: 14px;

          padding: 14px 16px;

          display: flex;

          flex-direction: column;

          gap: 8px;

          box-shadow: 0 4px 14px rgba(0, 0, 0, 0.3);

        }

        .channel-post-header {

          display: flex;

          align-items: center;

          justify-content: space-between;

        }

        .channel-post-author {

          font-size: 13.5px;

          font-weight: 700;

          color: #00ff66;

        }

        .channel-post-time {

          font-size: 11.5px;

          color: #8696a0;

        }

        .channel-post-text {

          font-size: 14px;

          color: #d1d7db;

          line-height: 1.45;

          margin: 0;

          white-space: pre-wrap;

          word-break: break-word;

        }

        .channel-post-reactions {

          display: flex;

          align-items: center;

          gap: 8px;

          margin-top: 4px;

        }

        .reaction-pill {

          background: #202c33;

          border: 1px solid rgba(255, 255, 255, 0.06);

          border-radius: 9999px;

          padding: 3px 10px;

          font-size: 11.5px;

          color: #8696a0;

          cursor: pointer;

          display: inline-flex;

          align-items: center;

          gap: 4px;

        }

        .reaction-pill:hover,

        .reaction-pill.reacted {

          color: #00ff66;

          border-color: rgba(0, 255, 102, 0.3);

          background: rgba(0, 255, 102, 0.08);

        }

        /* Broadcast Composer for Creators */

        .channel-composer-bar {

          display: flex;

          align-items: center;

          gap: 10px;

          padding: 10px 16px;

          background: #182229;

          border-top: 1px solid rgba(255, 255, 255, 0.08);

        }

        .channel-composer-input {

          flex: 1;

          background: #202c33;

          border: 1px solid rgba(255, 255, 255, 0.06);

          border-radius: 9999px;

          padding: 9px 16px;

          color: #e9edef;

          font-size: 13.5px;

          outline: none;

        }

        .channel-composer-send-btn {

          width: 40px;

          height: 40px;

          border-radius: 50%;

          background: #00a884;

          color: #111b21;

          border: none;

          font-size: 15px;

          display: flex;

          align-items: center;

          justify-content: center;

          cursor: pointer;

        }



      
        /* ==========================================================================
           WHATSAPP 1:1 CHANNEL FULL PAGE ROUTE (NEX NEON HYBRID)
           ========================================================================== */

        body.channel-route-active {
          overflow: hidden !important;
        }

        body.channel-route-active .bottom-nav,
        body.channel-route-active #statusContainer,
        body.channel-route-active .nex-status-container,
        body.channel-route-active .top-header,
        body.channel-route-active .chat-header,
        body.channel-route-active #mainHeader,
        body.channel-route-active .status-fab-container,
        body.channel-route-active .updates-fab-container,
        body.channel-route-active #chatContainer {
          display: none !important;
          visibility: hidden !important;
          pointer-events: none !important;
        }

        /* Fullscreen Channel Route Viewport - Width 100vw, Height 100dvh, inset 0 */
        .whatsapp-channel-route {
          position: fixed !important;
          top: 0 !important;
          left: 0 !important;
          right: 0 !important;
          bottom: 0 !important;
          width: 100% !important;
          max-width: 100% !important;
          height: 100vh !important;
          height: 100dvh !important;
          margin: 0 !important;
          padding: 0 !important;
          border-radius: 0 !important;
          border: none !important;
          background: #0b141a !important;
          background-color: #0b141a !important;
          background-image: radial-gradient(circle at 50% 50%, rgba(17, 27, 33, 0.7) 0%, #0b141a 100%) !important;
          z-index: 999999 !important;
          display: none !important;
          flex-direction: column !important;
          box-sizing: border-box !important;
          overflow: hidden !important;
        }

        .whatsapp-channel-route.open {
          display: flex !important;
        }

        /* WhatsApp Channel Header - Height 60px */
        .whatsapp-channel-header {
          height: 60px !important;
          min-height: 60px !important;
          max-height: 60px !important;
          width: 100% !important;
          background: #182229 !important;
          border-bottom: 1px solid rgba(255, 255, 255, 0.08) !important;
          display: flex !important;
          align-items: center !important;
          justify-content: space-between !important;
          padding: 0 10px !important;
          box-sizing: border-box !important;
          position: relative !important;
          z-index: 50 !important;
          flex-shrink: 0 !important;
        }

        .channel-header-left {
          display: flex !important;
          align-items: center !important;
          gap: 8px !important;
          min-width: 0 !important;
          flex: 1 !important;
        }

        .channel-header-btn {
          width: 38px !important;
          height: 38px !important;
          border-radius: 50% !important;
          border: none !important;
          background: transparent !important;
          color: #aebac1 !important;
          font-size: 17px !important;
          display: flex !important;
          align-items: center !important;
          justify-content: center !important;
          cursor: pointer !important;
          flex-shrink: 0 !important;
          transition: background 0.15s ease, color 0.15s ease !important;
        }

        .channel-header-btn:hover {
          background: rgba(255, 255, 255, 0.08) !important;
          color: #e9edef !important;
        }

        .channel-avatar-container {
          position: relative !important;
          width: 40px !important;
          height: 40px !important;
          flex-shrink: 0 !important;
          cursor: pointer !important;
        }

        .channel-header-avatar {
          width: 40px !important;
          height: 40px !important;
          border-radius: 50% !important;
          object-fit: cover !important;
          background: #202c33 !important;
          border: 1.5px solid rgba(0, 255, 102, 0.4) !important;
        }

        .channel-avatar-admin-badge {
          position: absolute !important;
          bottom: -2px !important;
          right: -2px !important;
          width: 16px !important;
          height: 16px !important;
          border-radius: 50% !important;
          background: #00ff66 !important;
          color: #0b141a !important;
          display: none !important;
          align-items: center !important;
          justify-content: center !important;
          font-size: 9px !important;
          font-weight: 800 !important;
          border: 2px solid #182229 !important;
        }
        .channel-avatar-admin-badge.active {
          display: flex !important;
        }

        .channel-header-meta {
          display: flex !important;
          flex-direction: column !important;
          justify-content: center !important;
          min-width: 0 !important;
          flex: 1 !important;
          cursor: pointer !important;
        }

        .channel-header-name-row {
          display: flex !important;
          align-items: center !important;
          gap: 5px !important;
        }

        .channel-header-name {
          font-size: 15px !important;
          font-weight: 700 !important;
          color: #e9edef !important;
          text-transform: uppercase !important;
          letter-spacing: 0.4px !important;
          white-space: nowrap !important;
          overflow: hidden !important;
          text-overflow: ellipsis !important;
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif !important;
        }

        .channel-verified-icon {
          color: #00ff66 !important;
          font-size: 13px !important;
          flex-shrink: 0 !important;
        }

        .channel-header-followers {
          font-size: 12px !important;
          color: #8696a0 !important;
          white-space: nowrap !important;
          overflow: hidden !important;
          text-overflow: ellipsis !important;
          margin-top: 1px !important;
        }

        .channel-header-right {
          display: flex !important;
          align-items: center !important;
          gap: 2px !important;
          position: relative !important;
        }

        
        /* Channel Header Expand Down Arrow */
        .channel-header-expand-btn {
          background: none !important;
          border: none !important;
          color: #8696a0 !important;
          font-size: 11px !important;
          cursor: pointer !important;
          padding: 2px 4px !important;
          display: inline-flex !important;
          align-items: center !important;
          transition: color 0.15s ease !important;
        }
        .channel-header-expand-btn:hover {
          color: #00ff66 !important;
        }
        #channelHeaderExpandIcon {
          transition: transform 200ms cubic-bezier(0.16, 1, 0.3, 1) !important;
        }

        /* Channel Info Dropdown Panel (200ms ease) */
        .whatsapp-channel-info-dropdown {
          position: absolute !important;
          top: 60px !important;
          left: 0 !important;
          right: 0 !important;
          background: #111b21 !important;
          border-bottom: 1px solid rgba(255, 255, 255, 0.12) !important;
          padding: 14px 16px !important;
          z-index: 45 !important;
          box-shadow: 0 8px 30px rgba(0, 0, 0, 0.6) !important;
          transform: translateY(-100%) !important;
          opacity: 0 !important;
          pointer-events: none !important;
          transition: transform 200ms cubic-bezier(0.16, 1, 0.3, 1), opacity 200ms ease !important;
        }
        .whatsapp-channel-info-dropdown.open {
          transform: translateY(0) !important;
          opacity: 1 !important;
          pointer-events: auto !important;
        }
        .channel-info-dropdown-content {
          display: flex !important;
          flex-direction: column !important;
          gap: 12px !important;
        }
        .channel-info-about-section {
          display: flex !important;
          flex-direction: column !important;
          gap: 4px !important;
        }
        .channel-info-about-label {
          font-size: 11px !important;
          font-weight: 700 !important;
          color: #8696a0 !important;
          text-transform: uppercase !important;
          letter-spacing: 0.4px !important;
        }
        .channel-info-about-text {
          font-size: 13.5px !important;
          color: #d1d7db !important;
          line-height: 1.45 !important;
          margin: 0 !important;
        }
        .channel-info-dropdown-actions {
          display: flex !important;
          align-items: center !important;
          gap: 10px !important;
        }
        .channel-dropdown-action-btn, .channel-dropdown-follow-btn {
          flex: 1 !important;
          padding: 8px 14px !important;
          border-radius: 8px !important;
          font-size: 13px !important;
          font-weight: 600 !important;
          display: flex !important;
          align-items: center !important;
          justify-content: center !important;
          gap: 8px !important;
          cursor: pointer !important;
          transition: all 0.15s ease !important;
        }
        .channel-dropdown-action-btn {
          background: rgba(255, 255, 255, 0.08) !important;
          border: 1px solid rgba(255, 255, 255, 0.14) !important;
          color: #e9edef !important;
        }
        .channel-dropdown-action-btn:hover {
          background: rgba(255, 255, 255, 0.14) !important;
        }
        .channel-dropdown-follow-btn {
          background: #00ff66 !important;
          border: none !important;
          color: #000 !important;
          font-weight: 700 !important;
        }
        .channel-dropdown-follow-btn:hover {
          background: #33ff88 !important;
        }

        /* Message Card Actions Dropdown (200ms ease) */
        .whatsapp-channel-dots-btn {
          background: none !important;
          border: none !important;
          color: #8696a0 !important;
          cursor: pointer !important;
          padding: 2px 6px !important;
          border-radius: 4px !important;
          font-size: 13px !important;
          transition: color 0.15s ease, background 0.15s ease !important;
          margin-left: auto !important;
        }
        .whatsapp-channel-dots-btn:hover {
          color: #e9edef !important;
          background: rgba(255, 255, 255, 0.08) !important;
        }
        .whatsapp-channel-card-actions-dropdown {
          display: flex !important;
          align-items: center !important;
          gap: 8px !important;
          margin-top: 4px !important;
          margin-left: 4px !important;
          transform: translateY(-8px) !important;
          opacity: 0 !important;
          transition: transform 200ms cubic-bezier(0.16, 1, 0.3, 1), opacity 200ms ease !important;
        }
        .whatsapp-channel-card-actions-dropdown.open {
          transform: translateY(0) !important;
          opacity: 1 !important;
        }
        .whatsapp-channel-action-chip {
          background: #202c33 !important;
          border: 1px solid rgba(255, 255, 255, 0.1) !important;
          color: #d1d7db !important;
          border-radius: 16px !important;
          padding: 5px 12px !important;
          font-size: 12px !important;
          font-weight: 600 !important;
          display: inline-flex !important;
          align-items: center !important;
          gap: 6px !important;
          cursor: pointer !important;
          transition: all 0.15s ease !important;
        }
        .whatsapp-channel-action-chip:hover {
          background: #2a3942 !important;
          color: #00ff66 !important;
        }
        .whatsapp-channel-action-chip.reacted {
          color: #00ff66 !important;
          border-color: #00ff66 !important;
          background: rgba(0, 255, 102, 0.15) !important;
        }

        /* Dropdown Menu */
        .whatsapp-channel-dropdown-menu {
          position: absolute !important;
          top: 48px !important;
          right: 0 !important;
          width: 190px !important;
          background: #233138 !important;
          border-radius: 10px !important;
          box-shadow: 0 8px 24px rgba(0, 0, 0, 0.6) !important;
          border: 1px solid rgba(255, 255, 255, 0.08) !important;
          padding: 6px 0 !important;
          z-index: 100 !important;
          animation: fadeInMenu 0.15s ease-out !important;
        }

        @keyframes fadeInMenu {
          from { opacity: 0; transform: translateY(-6px) scale(0.97); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }

        .channel-dropdown-item {
          width: 100% !important;
          padding: 10px 16px !important;
          background: transparent !important;
          border: none !important;
          color: #d1d7db !important;
          font-size: 13.5px !important;
          text-align: left !important;
          display: flex !important;
          align-items: center !important;
          gap: 12px !important;
          cursor: pointer !important;
          transition: background 0.12s ease !important;
        }

        .channel-dropdown-item:hover {
          background: rgba(255, 255, 255, 0.08) !important;
          color: #fff !important;
        }

        /* Timeline (Messages Middle) - padding 10px left/right, gap 10px */
        .whatsapp-channel-timeline {
          flex: 1 1 auto !important;
          overflow-y: auto !important;
          overflow-x: hidden !important;
          padding: 10px !important;
          display: flex !important;
          flex-direction: column !important;
          gap: 10px !important;
          box-sizing: border-box !important;
          -webkit-overflow-scrolling: touch !important;
          overscroll-behavior-y: contain !important;
          touch-action: pan-y !important;
        }

        /* Update Row */
        .whatsapp-channel-update-row {
          width: 100% !important;
          max-width: 100% !important;
          display: flex !important;
          flex-direction: column !important;
          align-items: flex-start !important;
          box-sizing: border-box !important;
          contain: layout style !important;
          touch-action: pan-y !important;
        }

        /* Update Card - Full Production Width & Crisp Specular Border */
        .whatsapp-channel-card {
          width: 100% !important;
          max-width: 100% !important;
          background: #1b2831 !important;
          border: 1px solid rgba(255, 255, 255, 0.08) !important;
          border-radius: 14px !important;
          padding: 13px 15px !important;
          box-sizing: border-box !important;
          box-shadow: 0 3px 10px rgba(0, 0, 0, 0.28) !important;
          position: relative !important;
          transition: transform 0.18s cubic-bezier(0.22, 1.35, 0.36, 1) !important;
        }

        .whatsapp-channel-action-chip:active {
          transform: scale(0.92) !important;
        }

        .whatsapp-channel-card-media {
          width: 100% !important;
          border-radius: 8px !important;
          overflow: hidden !important;
          margin-bottom: 8px !important;
          background: #111b21 !important;
        }

        .whatsapp-channel-card-img {
          width: 100% !important;
          height: auto !important;
          max-height: 380px !important;
          object-fit: cover !important;
          display: block !important;
          cursor: pointer !important;
        }

        .whatsapp-channel-card-text {
          font-size: 14.5px !important;
          line-height: 1.48 !important;
          color: #e9edef !important;
          word-break: break-word !important;
          white-space: pre-wrap !important;
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif !important;
        }

        .whatsapp-channel-card-meta {
          display: flex !important;
          justify-content: flex-end !important;
          align-items: center !important;
          margin-top: 6px !important;
        }

        .whatsapp-card-views-time {
          display: inline-flex !important;
          align-items: center !important;
          gap: 5px !important;
          font-size: 11px !important;
          color: #8696a0 !important;
          font-variant-numeric: tabular-nums !important;
        }

        .whatsapp-card-views-time i {
          font-size: 11px !important;
          color: #8696a0 !important;
        }

        /* Action Rail (Reaction / Share arrow bottom-left outside card) */
        .whatsapp-channel-card-actions {
          display: flex !important;
          align-items: center !important;
          gap: 8px !important;
          margin-top: 4px !important;
          padding-left: 2px !important;
        }

        .whatsapp-channel-react-btn {
          background: #182229 !important;
          border: 1px solid rgba(255, 255, 255, 0.08) !important;
          border-radius: 9999px !important;
          padding: 4px 10px !important;
          font-size: 12px !important;
          color: #8696a0 !important;
          cursor: pointer !important;
          display: inline-flex !important;
          align-items: center !important;
          gap: 5px !important;
          transition: all 0.15s ease !important;
        }

        .whatsapp-channel-react-btn:hover,
        .whatsapp-channel-react-btn.reacted {
          background: rgba(0, 255, 102, 0.12) !important;
          color: #00ff66 !important;
          border-color: rgba(0, 255, 102, 0.3) !important;
        }

        .whatsapp-channel-share-btn {
          background: #182229 !important;
          border: 1px solid rgba(255, 255, 255, 0.08) !important;
          border-radius: 50% !important;
          width: 28px !important;
          height: 28px !important;
          font-size: 11px !important;
          color: #8696a0 !important;
          cursor: pointer !important;
          display: inline-flex !important;
          align-items: center !important;
          justify-content: center !important;
          transition: all 0.15s ease !important;
        }

        .whatsapp-channel-share-btn:hover {
          background: rgba(255, 255, 255, 0.08) !important;
          color: #e9edef !important;
        }

        /* Input Bar - Stuck to bottom: position sticky bottom 0, width 100%, padding 8px */
        .whatsapp-channel-input-bar {
          position: sticky !important;
          bottom: 0 !important;
          left: 0 !important;
          width: 100% !important;
          box-sizing: border-box !important;
          background: #182229 !important;
          border-top: 1px solid rgba(255, 255, 255, 0.08) !important;
          padding: 8px 10px !important;
          display: flex !important;
          align-items: center !important;
          gap: 8px !important;
          z-index: 100 !important;
          margin: 0 !important;
          flex-shrink: 0 !important;
        }

        .channel-input-tool-btn {
          width: 38px !important;
          height: 38px !important;
          border-radius: 50% !important;
          border: none !important;
          background: transparent !important;
          color: #8696a0 !important;
          font-size: 18px !important;
          display: flex !important;
          align-items: center !important;
          justify-content: center !important;
          cursor: pointer !important;
          flex-shrink: 0 !important;
          transition: color 0.15s ease, background 0.15s ease !important;
        }

        .channel-input-tool-btn:hover {
          color: #e9edef !important;
          background: rgba(255, 255, 255, 0.06) !important;
        }

        .channel-input-field-wrapper {
          flex: 1 !important;
          min-width: 0 !important;
          display: flex !important;
          align-items: center !important;
          background: #202c33 !important;
          border-radius: 22px !important;
          padding: 4px 14px !important;
          border: 1px solid rgba(255, 255, 255, 0.06) !important;
          min-height: 42px !important;
          box-sizing: border-box !important;
        }

        .channel-input-field {
          width: 100% !important;
          border: none !important;
          outline: none !important;
          background: transparent !important;
          color: #e9edef !important;
          font-size: 14.5px !important;
          font-family: inherit !important;
        }

        .channel-input-field::placeholder {
          color: #8696a0 !important;
        }

        .channel-circle-action-btn {
          width: 42px !important;
          height: 42px !important;
          min-width: 42px !important;
          border-radius: 50% !important;
          border: none !important;
          background: #00a884 !important;
          color: #111b21 !important;
          font-size: 16px !important;
          display: flex !important;
          align-items: center !important;
          justify-content: center !important;
          cursor: pointer !important;
          flex-shrink: 0 !important;
          transition: transform 0.15s ease, background 0.18s ease !important;
          box-shadow: 0 0 10px rgba(0, 255, 102, 0.3) !important;
        }

        .channel-circle-action-btn:hover {
          background: #00c498 !important;
          transform: scale(1.05) !important;
          box-shadow: 0 0 14px rgba(0, 255, 102, 0.5) !important;
        }

        /* Channel Info Panel (Non-blocking In-App Sheet) */
        .channel-info-panel-head {
          display: flex !important;
          align-items: center !important;
          justify-content: space-between !important;
          gap: 12px !important;
          padding-bottom: 10px !important;
          border-bottom: 1px solid rgba(255, 255, 255, 0.08) !important;
        }
        .channel-info-panel-identity {
          display: flex !important;
          align-items: center !important;
          gap: 10px !important;
          min-width: 0 !important;
        }
        .channel-info-panel-avatar {
          width: 44px !important;
          height: 44px !important;
          border-radius: 50% !important;
          object-fit: cover !important;
          border: 1.5px solid rgba(0, 255, 102, 0.45) !important;
          flex-shrink: 0 !important;
        }
        .channel-info-panel-title-wrap {
          min-width: 0 !important;
        }
        .channel-info-panel-name {
          font-size: 15px !important;
          font-weight: 700 !important;
          color: #f8fafc !important;
          margin: 0 !important;
          word-break: break-word !important;
        }
        .channel-info-panel-sub {
          font-size: 12px !important;
          color: #94a3b8 !important;
          margin-top: 2px !important;
        }
        .channel-info-panel-close {
          min-width: 44px !important;
          min-height: 44px !important;
          border-radius: 50% !important;
          border: 1px solid rgba(255, 255, 255, 0.14) !important;
          background: rgba(255, 255, 255, 0.06) !important;
          color: #cbd5e1 !important;
          cursor: pointer !important;
          display: inline-flex !important;
          align-items: center !important;
          justify-content: center !important;
          flex-shrink: 0 !important;
        }
        .channel-info-panel-meta-grid {
          display: grid !important;
          grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)) !important;
          gap: 8px !important;
        }
        .channel-info-meta-chip {
          background: rgba(255, 255, 255, 0.04) !important;
          border: 1px solid rgba(255, 255, 255, 0.08) !important;
          border-radius: 10px !important;
          padding: 8px 10px !important;
        }
        .channel-info-meta-label {
          display: block !important;
          font-size: 11px !important;
          color: #94a3b8 !important;
          text-transform: uppercase !important;
          letter-spacing: 0.4px !important;
        }
        .channel-info-meta-value {
          display: block !important;
          font-size: 13px !important;
          font-weight: 700 !important;
          color: #f1f5f9 !important;
          margin-top: 2px !important;
        }

        /* Read-Only Follower Bar (replaces admin composer for non-creators) */
        .channel-follower-readonly-bar {
          position: sticky !important;
          bottom: 0 !important;
          left: 0 !important;
          width: 100% !important;
          box-sizing: border-box !important;
          background: #141e25 !important;
          border-top: 1px solid rgba(255, 255, 255, 0.08) !important;
          padding: 10px 14px !important;
          display: flex !important;
          align-items: center !important;
          justify-content: space-between !important;
          gap: 10px !important;
          flex-wrap: wrap !important;
          z-index: 100 !important;
          flex-shrink: 0 !important;
        }
        .channel-readonly-copy {
          display: flex !important;
          align-items: center !important;
          gap: 8px !important;
          font-size: 12.5px !important;
          color: #cbd5e1 !important;
          flex: 1 1 180px !important;
        }
        .channel-readonly-copy i {
          color: #00ff66 !important;
          flex-shrink: 0 !important;
        }
        .channel-readonly-actions {
          display: flex !important;
          align-items: center !important;
          flex-wrap: wrap !important;
          gap: 8px !important;
          max-width: 100% !important;
          flex-shrink: 1 !important;
        }
        .channel-readonly-info-btn,
        .channel-readonly-follow-btn {
          min-height: 40px !important;
          padding: 8px 14px !important;
          border-radius: 9999px !important;
          font-size: 12.5px !important;
          font-weight: 700 !important;
          cursor: pointer !important;
          display: inline-flex !important;
          align-items: center !important;
          gap: 6px !important;
        }
        .channel-readonly-info-btn {
          background: rgba(255, 255, 255, 0.08) !important;
          border: 1px solid rgba(255, 255, 255, 0.16) !important;
          color: #e2e8f0 !important;
        }
        .channel-readonly-follow-btn {
          background: #00a884 !important;
          border: none !important;
          color: #0b141a !important;
        }
        .channel-readonly-follow-btn.following {
          background: rgba(0, 255, 102, 0.14) !important;
          border: 1px solid rgba(0, 255, 102, 0.45) !important;
          color: #00ff66 !important;
        }
        /* Channel Full Profile & Control Modal */
        .channel-profile-card {
          max-width: 500px;
          background: #0b141a;
          border: 1px solid rgba(0, 255, 136, 0.22);
          border-radius: 20px;
          overflow: hidden;
          max-height: 90vh;
          display: flex;
          flex-direction: column;
        }
        .channel-profile-hero {
          position: relative;
          padding: 20px 18px 16px 18px;
          background: linear-gradient(160deg, rgba(0, 168, 132, 0.22), rgba(11, 20, 26, 0.96));
          border-bottom: 1px solid rgba(255, 255, 255, 0.08);
          display: flex;
          flex-direction: column;
          align-items: center;
          text-align: center;
          gap: 8px;
        }
        .channel-profile-close {
          position: absolute;
          top: 12px;
          right: 12px;
          width: 34px;
          height: 34px;
          border-radius: 50%;
          border: 1px solid rgba(255, 255, 255, 0.14);
          background: rgba(15, 23, 42, 0.7);
          color: #e2e8f0;
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .channel-profile-avatar-wrap {
          position: relative;
          width: 78px;
          height: 78px;
          border-radius: 50%;
          border: 2.5px solid #00ff66;
          overflow: hidden;
          background: #111b21;
        }
        .channel-profile-avatar-wrap img {
          width: 100%;
          height: 100%;
          object-fit: cover;
        }
        .channel-profile-title-row {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
          flex-wrap: wrap;
        }
        .channel-profile-name {
          margin: 0;
          font-size: 18px;
          font-weight: 800;
          color: #ffffff;
        }
        .channel-profile-sub {
          font-size: 12.5px;
          color: #94a3b8;
        }
        .channel-profile-actions {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 8px;
          padding: 10px 14px;
          border-bottom: 1px solid rgba(255, 255, 255, 0.08);
          background: rgba(255, 255, 255, 0.02);
        }
        .channel-profile-act-btn {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 5px;
          padding: 8px 4px;
          border-radius: 12px;
          border: 1px solid rgba(255, 255, 255, 0.1);
          background: rgba(255, 255, 255, 0.04);
          color: #e2e8f0;
          font-size: 11px;
          font-weight: 600;
          cursor: pointer;
        }
        .channel-profile-act-btn i {
          font-size: 14px;
          color: #00ff66;
        }
        .channel-profile-act-btn.following {
          background: rgba(0, 255, 102, 0.14);
          border-color: rgba(0, 255, 102, 0.45);
          color: #00ff66;
        }
        .channel-profile-act-btn.is-muted i {
          color: #f59e0b;
        }
        .channel-profile-tabs {
          display: flex;
          border-bottom: 1px solid rgba(255, 255, 255, 0.08);
          background: #111b21;
        }
        .channel-profile-tab-btn {
          flex: 1;
          padding: 11px 8px;
          background: transparent;
          border: none;
          border-bottom: 2px solid transparent;
          color: #94a3b8;
          font-size: 12.5px;
          font-weight: 700;
          cursor: pointer;
        }
        .channel-profile-tab-btn.active {
          color: #00ff66;
          border-bottom-color: #00ff66;
          background: rgba(0, 255, 102, 0.05);
        }
        .channel-profile-body {
          flex: 1;
          overflow-y: auto;
          padding: 14px 16px;
          display: flex;
          flex-direction: column;
          gap: 12px;
        }
        .channel-profile-info-card {
          background: rgba(255, 255, 255, 0.03);
          border: 1px solid rgba(255, 255, 255, 0.08);
          border-radius: 12px;
          padding: 12px;
        }
        .channel-profile-field-label {
          display: block;
          font-size: 10.5px;
          text-transform: uppercase;
          letter-spacing: 0.6px;
          color: #64748b;
          font-weight: 700;
          margin-bottom: 4px;
        }
        .channel-follower-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          padding: 8px 10px;
          border-radius: 10px;
          background: rgba(255, 255, 255, 0.03);
          border: 1px solid rgba(255, 255, 255, 0.06);
        }
        .channel-follower-left {
          display: flex;
          align-items: center;
          gap: 10px;
          min-width: 0;
        }
        .channel-follower-avatar {
          width: 36px;
          height: 36px;
          border-radius: 50%;
          object-fit: cover;
          border: 1px solid rgba(255, 255, 255, 0.14);
        }
        .channel-follower-role {
          font-size: 10px;
          font-weight: 700;
          padding: 2px 8px;
          border-radius: 999px;
          background: rgba(0, 255, 102, 0.12);
          color: #00ff66;
          border: 1px solid rgba(0, 255, 102, 0.3);
        }
        .channel-profile-input {
          width: 100%;
          box-sizing: border-box;
          background: rgba(255, 255, 255, 0.05);
          border: 1px solid rgba(255, 255, 255, 0.14);
          border-radius: 10px;
          padding: 9px 11px;
          color: #f8fafc;
          font-size: 13px;
          margin-bottom: 8px;
        }
        .channel-profile-toggle-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          padding: 8px 0;
          border-bottom: 1px solid rgba(255, 255, 255, 0.06);
          font-size: 13px;
          color: #e2e8f0;
        }
        .channel-profile-save-btn {
          width: 100%;
          padding: 10px 14px;
          border-radius: 10px;
          border: none;
          background: #00a884;
          color: #0b141a;
          font-weight: 800;
          font-size: 13px;
          cursor: pointer;
        }
        .channel-profile-danger-btn {
          width: 100%;
          padding: 9px 14px;
          border-radius: 10px;
          border: 1px solid rgba(248, 113, 113, 0.45);
          background: rgba(239, 68, 68, 0.14);
          color: #fca5a5;
          font-weight: 700;
          font-size: 12.5px;
          cursor: pointer;
        }
      `;

        document.head.appendChild(style);

    }

    mountModals() {

      if (document.getElementById('channelsExploreModal')) return;

      // 1. Explore & Manage Channels Modal

      const exploreModal = document.createElement('div');

      exploreModal.id = 'channelsExploreModal';

      exploreModal.className = 'channels-modal-overlay';
      exploreModal.hidden = true;
      exploreModal.inert = true;
      exploreModal.setAttribute('aria-hidden', 'true');

      exploreModal.innerHTML = `

        <div class="channels-modal-card">

          <div class="channels-modal-header">

            <div class="channels-header-left">

              <div class="channels-header-icon"><i class="fa-solid fa-tower-broadcast"></i></div>

              <h3 class="channels-header-title">Channels</h3>

            </div>

            <div class="channels-header-actions">

              <button type="button" class="btn-create-channel-pill" id="channelsOpenCreateBtn">

                <i class="fa-solid fa-plus"></i> New Channel

              </button>

              <button type="button" class="channels-close-btn" id="channelsCloseExploreBtn" title="Close">

                <i class="fa-solid fa-xmark"></i>

              </button>

            </div>

          </div>

          <div class="channels-modal-tabs">

            <button type="button" class="channel-tab-btn active" data-tab="explore">Explore</button>

            <button type="button" class="channel-tab-btn" data-tab="following">Following</button>

            <button type="button" class="channel-tab-btn" data-tab="my_channels">My Channels</button>

          </div>

          <div class="channels-search-bar">

            <div class="channels-search-input-box">

              <i class="fa-solid fa-magnifying-glass" style="color: #8696a0; font-size: 13px;"></i>

              <input type="text" id="channelsFilterInput" class="channels-search-input" placeholder="Search channels by name or topic...">

            </div>

          </div>

          <div class="channels-modal-list" id="channelsModalList">

            <!-- Dynamic channel cards populated here -->

          </div>

        </div>

      `;

      document.body.appendChild(exploreModal);

      // 2. Create Channel Modal

      const createModal = document.createElement('div');

      createModal.id = 'createChannelModal';

      createModal.className = 'channels-modal-overlay';
      createModal.hidden = true;
      createModal.inert = true;
      createModal.setAttribute('aria-hidden', 'true');

      createModal.innerHTML = `

        <div class="channels-modal-card" style="max-width: 460px;">

          <div class="channels-modal-header">

            <div class="channels-header-left">

              <div class="channels-header-icon"><i class="fa-solid fa-plus"></i></div>

              <h3 class="channels-header-title">Create Channel</h3>

            </div>

            <button type="button" class="channels-close-btn" id="closeCreateChannelBtn" title="Close">

              <i class="fa-solid fa-xmark"></i>

            </button>

          </div>

          <form id="createChannelForm" style="padding: 18px 20px; display: flex; flex-direction: column; gap: 14px;">

            <div style="text-align: center; margin-bottom: 4px;">

              <div style="position: relative; width: 72px; height: 72px; margin: 0 auto;">
                <img id="newChannelAvatarPreview" src="favicons/icon-192.png" alt="Channel Avatar" style="width: 72px; height: 72px; border-radius: 50%; object-fit: cover; border: 2px solid #00ff66; box-shadow: 0 0 16px rgba(0,255,102,0.3); margin: 0 auto; display: block;">
                <button type="button" id="uploadChannelAvatarBtn" onclick="document.getElementById('newChannelAvatarInput').click()" style="position: absolute; bottom: 0; right: 0; background: #00ff66; border: none; border-radius: 50%; width: 24px; height: 24px; display: flex; align-items: center; justify-content: center; cursor: pointer; color: #000;" title="Upload channel photo">
                  <i class="fa-solid fa-camera" style="font-size: 11px;"></i>
                </button>
              </div>
              <input type="file" id="newChannelAvatarInput" accept="image/*" style="display: none;">
              <p style="font-size: 11.5px; color: #8696a0; margin: 6px 0 0 0;">Upload Custom Picture or Keep Ribbon Avatar</p>

            </div>

            <div>

              <label style="font-size: 12.5px; font-weight: 600; color: #8696a0; display: block; margin-bottom: 6px;">Channel Name</label>

              <input type="text" id="newChannelName" required placeholder="e.g. Cyber Security Wire, Daily Alpha..." style="width: 100%; box-sizing: border-box; background: #202c33; border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 10px 14px; color: #e9edef; font-size: 14px; outline: none;">

            </div>

            <div>

              <label style="font-size: 12.5px; font-weight: 600; color: #8696a0; display: block; margin-bottom: 6px;">Handle / Username</label>

              <input type="text" id="newChannelHandle" placeholder="e.g. @cyber_security" style="width: 100%; box-sizing: border-box; background: #202c33; border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 10px 14px; color: #e9edef; font-size: 14px; outline: none;">

            </div>

            <div>

              <label style="font-size: 12.5px; font-weight: 600; color: #8696a0; display: block; margin-bottom: 6px;">Description</label>

              <textarea id="newChannelDescription" rows="3" placeholder="Describe what your broadcast channel covers for your subscribers..." style="width: 100%; box-sizing: border-box; background: #202c33; border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 10px 14px; color: #e9edef; font-size: 13.5px; outline: none; resize: none;"></textarea>

            </div>

            <div style="background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.09); border-radius: 12px; padding: 10px 12px; display: flex; flex-direction: column; gap: 8px;">
              <label style="display: flex; align-items: center; justify-content: space-between; font-size: 12.5px; font-weight: 600; color: #e9edef; cursor: pointer;">
                <span><i class="fa-solid fa-crown" style="color: #fbbf24; margin-right: 6px;"></i>Monetize (Paid VIP Access)</span>
                <input type="checkbox" id="newChannelMonetizationToggle">
              </label>
              <div id="newChannelMonetizeFields" style="display: none; grid-template-columns: 1fr 1fr; gap: 8px;">
                <input type="number" id="newChannelVipFeeInput" min="10" step="25" value="100" placeholder="Fee (Tokens)" style="width: 100%; box-sizing: border-box; background: #202c33; border: 1px solid rgba(255,255,255,0.08); border-radius: 8px; padding: 8px 10px; color: #e9edef; font-size: 12.5px; outline: none;">
                <input type="text" id="newChannelStorefrontUrl" placeholder="Store URL (optional)" style="width: 100%; box-sizing: border-box; background: #202c33; border: 1px solid rgba(255,255,255,0.08); border-radius: 8px; padding: 8px 10px; color: #e9edef; font-size: 12.5px; outline: none;">
              </div>
            </div>

            <div style="display: flex; gap: 10px; justify-content: flex-end; margin-top: 6px;">

              <button type="button" id="cancelCreateChannelBtn" style="background: transparent; border: 1px solid rgba(255,255,255,0.12); color: #8696a0; border-radius: 9999px; padding: 8px 18px; font-size: 13px; font-weight: 600; cursor: pointer;">Cancel</button>

              <button type="submit" style="background: #00a884; border: none; color: #111b21; border-radius: 9999px; padding: 8px 22px; font-size: 13px; font-weight: 700; cursor: pointer;">Create Channel</button>

            </div>

          </form>

        </div>

      `;

      document.body.appendChild(createModal);

      // 3. WhatsApp 1:1 Channel Full Page Route Viewport
      const feedModal = document.createElement('div');
      feedModal.id = 'channelFeedModal';
      feedModal.className = 'whatsapp-channel-route';
      feedModal.hidden = true;
      feedModal.inert = true;
      feedModal.setAttribute('aria-hidden', 'true');
      feedModal.style.display = 'none';
      feedModal.innerHTML = `
        <!-- 1. Header (Height 60px, WhatsApp Copy) -->
        <header class="whatsapp-channel-header">
          <div class="channel-header-left">
            <button type="button" class="channel-header-btn channel-back-btn" id="feedBackBtn" title="Back to Updates">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>
            </button>
            <div class="channel-avatar-container" id="feedAvatarContainer" title="Channel Info">
              <img id="feedChannelAvatar" src="assets/camshot_logo.svg" alt="Avatar" class="channel-header-avatar">
              <span class="channel-avatar-admin-badge" id="feedAdminBadge" title="Admin">
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
              </span>
            </div>
            <div class="channel-header-meta" id="feedMetaContainer" title="Channel Info">
              <div class="channel-header-name-row">
                <span id="feedChannelName" class="channel-header-name">CAMSHOT</span>
                <svg class="channel-verified-icon" id="feedChannelVerified" width="15" height="15" viewBox="0 0 24 24" fill="#00ff66"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/></svg>
                <button type="button" class="channel-header-expand-btn" id="channelHeaderExpandBtn" title="Toggle Channel Info">
                  <svg id="channelHeaderExpandIcon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
                </button>
              </div>
              <div id="feedChannelSubscribers" class="channel-header-followers">149 followers • @CamShot.nex</div>
            </div>
          </div>
          <div class="channel-header-right">
            <button type="button" class="channel-header-btn" id="feedShareLinkBtn" title="Copy Channel Link">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
            </button>
            <button type="button" class="channel-header-btn" id="feedMenuBtn" title="Channel Options">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>
            </button>
            <div class="whatsapp-channel-dropdown-menu" id="feedOptionsMenu" style="display: none;">
              <button type="button" class="channel-dropdown-item" id="menuChannelInfoBtn">
                <i class="fa-solid fa-circle-info"></i> Channel info
              </button>
              <button type="button" class="channel-dropdown-item" id="menuCopyLinkBtn">
                <i class="fa-solid fa-link"></i> Copy link
              </button>
              <button type="button" class="channel-dropdown-item" id="menuShareBtn">
                <i class="fa-solid fa-share-nodes"></i> Share
              </button>
              <button type="button" class="channel-dropdown-item" id="menuMuteBtn">
                <i class="fa-solid fa-bell-slash"></i> Mute
              </button>
              <button type="button" class="channel-dropdown-item" id="menuToggleFollowBtn">
                <i class="fa-solid fa-user-plus"></i> <span id="menuFollowBtnText">Follow</span>
              </button>
              <button type="button" class="channel-dropdown-item" id="menuTransferOwnershipBtn" style="display: none; color: #ffd700;">
                <i class="fa-solid fa-crown" style="color: #ffd700;"></i> Transfer ownership
              </button>
            </div>
          </div>
        </header>

        <!-- Dropdown Channel Info Panel (Non-Blocking In-App Drawer) -->
        <div id="channelInfoDropdownPanel" class="whatsapp-channel-info-dropdown" style="display: none;" aria-hidden="true" hidden inert>
          <div class="channel-info-dropdown-content">
            <div class="channel-info-panel-head">
              <div class="channel-info-panel-identity">
                <img id="channelInfoPanelAvatar" src="assets/camshot_logo.svg" alt="Channel Avatar" class="channel-info-panel-avatar">
                <div class="channel-info-panel-title-wrap">
                  <h4 id="channelInfoPanelName" class="channel-info-panel-name">Channel Info</h4>
                  <div id="channelInfoPanelHandle" class="channel-info-panel-sub">@channel.nex</div>
                </div>
              </div>
              <button type="button" class="channel-info-panel-close" id="channelInfoCloseBtn" aria-label="Close channel info" title="Close channel info">
                <i class="fa-solid fa-xmark"></i>
              </button>
            </div>
            <div class="channel-info-panel-meta-grid">
              <div class="channel-info-meta-chip">
                <span class="channel-info-meta-label">Followers</span>
                <span class="channel-info-meta-value" id="channelInfoPanelFollowers">0 followers</span>
              </div>
              <div class="channel-info-meta-chip">
                <span class="channel-info-meta-label">Created By</span>
                <span class="channel-info-meta-value" id="channelInfoPanelCreator">Official</span>
              </div>
            </div>
            <div class="channel-info-about-section">
              <span class="channel-info-about-label">About</span>
              <p class="channel-info-about-text" id="feedChannelAboutText"></p>
            </div>
            <div class="channel-info-dropdown-actions">
              <button type="button" class="channel-dropdown-action-btn" id="dropdownCopyLinkBtn">
                <i class="fa-solid fa-link"></i>
                <span>Copy Link</span>
              </button>
              <button type="button" class="channel-dropdown-follow-btn" id="dropdownFollowBtn">
                <i class="fa-solid fa-plus" id="dropdownFollowIcon"></i>
                <span id="dropdownFollowText">Follow</span>
              </button>
              <button type="button" class="channel-dropdown-action-btn" id="dropdownTransferOwnershipBtn" style="display: none; color: #ffd700; border-color: rgba(255,215,0,0.35);">
                <i class="fa-solid fa-crown" style="color: #ffd700;"></i>
                <span>Transfer Ownership</span>
              </button>
            </div>
          </div>
        </div>

        <!-- 2. Messages Timeline (WhatsApp Copy) -->
        <main class="whatsapp-channel-timeline" id="feedPostsTimeline">
          <!-- Populated dynamically with full width update cards -->
        </main>

        <!-- 3. WhatsApp Bottom Input Bar (Admins / Creators Only) -->
        <footer class="whatsapp-channel-input-bar" id="feedComposerBar" style="display: none;" aria-hidden="true" hidden inert>
          <button type="button" class="channel-input-tool-btn" id="feedEmojiBtn" title="Emoji">
            <i class="fa-regular fa-face-smile"></i>
          </button>
          <div class="channel-input-field-wrapper">
            <input
              type="text"
              id="feedComposerInput"
              class="channel-input-field"
              placeholder="Write an update"
              autocomplete="off"
            />
          </div>
          <button type="button" class="channel-input-tool-btn" id="feedAttachBtn" title="Attach media">
            <i class="fa-solid fa-paperclip"></i>
          </button>
          <button type="button" class="channel-input-tool-btn" id="feedCameraBtn" title="Camera">
            <i class="fa-solid fa-camera"></i>
          </button>
          <button type="button" class="channel-circle-action-btn" id="feedComposerSendBtn" title="Voice or Send">
            <i class="fa-solid fa-microphone" id="feedActionIcon"></i>
          </button>

          <!-- Hidden File Inputs -->
          <input type="file" id="feedMediaInput" accept="image/*,video/*" style="display: none;" />
          <input type="file" id="feedCameraInput" accept="image/*" capture="environment" style="display: none;" />
        </footer>

        <!-- 3b. Read-Only Follower Bar (Non-Admin Viewers) -->
        <footer class="channel-follower-readonly-bar" id="feedFollowerReadOnlyBar" style="display: none;" aria-hidden="true" hidden>
          <div class="channel-readonly-copy">
            <i class="fa-solid fa-tower-broadcast"></i>
            <span>Broadcast channel — only admins can post updates</span>
          </div>
          <div class="channel-readonly-actions">
            <button type="button" class="channel-readonly-info-btn" id="followerBarTipBtn" title="Tip Creator 25 Tokens" style="color: #fbbf24; border-color: rgba(251, 191, 36, 0.35);">
              <i class="fa-solid fa-coins"></i>
              <span>Tip</span>
            </button>
            <button type="button" class="channel-readonly-info-btn" id="followerBarShopBtn" style="display: none; color: #38bdf8; border-color: rgba(56, 189, 248, 0.35);" title="Open Channel Storefront">
              <i class="fa-solid fa-store"></i>
              <span>Shop</span>
            </button>
            <button type="button" class="channel-readonly-info-btn" id="followerBarInfoBtn">
              <i class="fa-solid fa-circle-info"></i>
              <span>Info</span>
            </button>
            <button type="button" class="channel-readonly-follow-btn" id="followerBarFollowBtn">
              <i class="fa-solid fa-plus" id="followerBarFollowIcon"></i>
              <span id="followerBarFollowText">Follow</span>
            </button>
          </div>
        </footer>
      `;

      document.body.appendChild(feedModal);

      // 4. Full Channel Profile & Settings Modal (Group-Info style)
      const profileModal = document.createElement('div');
      profileModal.id = 'channelProfileModal';
      profileModal.className = 'channels-modal-overlay';
      profileModal.hidden = true;
      profileModal.inert = true;
      profileModal.setAttribute('aria-hidden', 'true');
      profileModal.innerHTML = `
        <div class="channels-modal-card channel-profile-card" role="dialog" aria-modal="true" aria-label="Channel Profile">
          <div class="channel-profile-hero">
            <button type="button" class="channel-profile-close" id="closeChannelProfileBtn" title="Close">
              <i class="fa-solid fa-xmark"></i>
            </button>
            <div class="channel-profile-avatar-wrap">
              <img id="channelProfileAvatar" src="assets/camshot_logo.svg" alt="Channel Avatar">
            </div>
            <div class="channel-profile-title-row">
              <h3 id="channelProfileName" class="channel-profile-name">Channel</h3>
              <i id="channelProfileVerifiedBadge" class="fa-solid fa-circle-check" style="color:#00ff66;font-size:14px;display:none;" title="Verified Channel"></i>
            </div>
            <div id="channelProfileSub" class="channel-profile-sub">@channel.nex • 0 followers</div>
          </div>

          <div class="channel-profile-actions">
            <button type="button" class="channel-profile-act-btn" id="channelProfileFollowBtn">
              <i class="fa-solid fa-plus" id="channelProfileFollowIcon"></i>
              <span id="channelProfileFollowText">Follow</span>
            </button>
            <button type="button" class="channel-profile-act-btn" id="channelProfileMuteBtn">
              <i class="fa-solid fa-bell-slash"></i>
              <span>Mute</span>
            </button>
            <button type="button" class="channel-profile-act-btn" id="channelProfileCopyBtn">
              <i class="fa-solid fa-link"></i>
              <span>Copy Link</span>
            </button>
            <button type="button" class="channel-profile-act-btn" id="channelProfileShareBtn">
              <i class="fa-solid fa-share-nodes"></i>
              <span>Share</span>
            </button>
          </div>

          <div class="channel-profile-tabs" role="tablist">
            <button type="button" class="channel-profile-tab-btn active" data-channel-profile-tab="info">Info</button>
            <button type="button" class="channel-profile-tab-btn" data-channel-profile-tab="followers">Followers</button>
            <button type="button" class="channel-profile-tab-btn" data-channel-profile-tab="settings">Settings</button>
          </div>

          <div class="channel-profile-body">
            <div id="channelProfilePaneInfo">
              <div class="channel-profile-info-card" style="margin-bottom:10px;">
                <span class="channel-profile-field-label">Description</span>
                <p id="channelProfileAbout" style="margin:0;color:#e2e8f0;font-size:13px;line-height:1.45;">Broadcast updates.</p>
              </div>
              <div class="channel-profile-info-card" style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px;">
                <div>
                  <span class="channel-profile-field-label">Created By</span>
                  <div id="channelProfileCreator" style="color:#fff;font-size:13px;font-weight:700;">Official</div>
                </div>
                <div>
                  <span class="channel-profile-field-label">Privacy</span>
                  <div id="channelProfilePrivacyLabel" style="color:#00ff66;font-size:13px;font-weight:700;">Public Channel</div>
                </div>
              </div>
              <div class="channel-profile-info-card">
                <span class="channel-profile-field-label">Channel Invite Link</span>
                <div id="channelProfileLinkText" style="font-size:12px;color:#38bdf8;word-break:break-all;margin-top:2px;"></div>
              </div>
            </div>

            <div id="channelProfilePaneFollowers" style="display:none;">
              <input type="text" id="channelFollowersSearchInput" class="channel-profile-input" placeholder="Search followers...">
              <div id="channelProfileFollowersCountLabel" style="font-size:11.5px;color:#94a3b8;margin-bottom:8px;">Loading followers...</div>
              <div id="channelProfileFollowersList" style="display:flex;flex-direction:column;gap:8px;"></div>
            </div>

            <div id="channelProfilePaneSettings" style="display:none;">
              <div class="channel-profile-info-card" style="margin-bottom:10px;">
                <span class="channel-profile-field-label">Notifications &amp; Privacy</span>
                <label class="channel-profile-toggle-row">
                  <span>Mute Channel Notifications</span>
                  <input type="checkbox" id="channelSettingMuteToggle">
                </label>
                <label class="channel-profile-toggle-row" style="border-bottom:none;">
                  <span>Public Channel Directory</span>
                  <input type="checkbox" id="channelSettingPublicToggle">
                </label>
              </div>

              <div id="channelProfileOwnerControls" class="channel-profile-info-card" style="display:none;margin-bottom:10px;">
                <span class="channel-profile-field-label">Owner Studio</span>
                <label class="channel-profile-field-label" style="margin-top:6px;">Channel Name</label>
                <input type="text" id="channelEditNameInput" class="channel-profile-input" maxlength="60" placeholder="Channel name">
                <label class="channel-profile-field-label">Channel Handle</label>
                <input type="text" id="channelEditHandleInput" class="channel-profile-input" maxlength="40" placeholder="@handle.nex">
                <label class="channel-profile-field-label">Description</label>
                <textarea id="channelEditDescInput" rows="3" class="channel-profile-input" maxlength="400" placeholder="Channel bio or topic"></textarea>
                <label class="channel-profile-toggle-row" style="margin-bottom:10px;">
                  <span>Allow Follower Reactions</span>
                  <input type="checkbox" id="channelSettingReactionsToggle" checked>
                </label>
                <div style="margin: 10px 0; padding: 10px; border-radius: 10px; background: rgba(251, 191, 36, 0.06); border: 1px solid rgba(251, 191, 36, 0.22);">
                  <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px;">
                    <span class="channel-profile-field-label" style="margin:0; color:#fbbf24;"><i class="fa-solid fa-coins"></i> Creator Monetization</span>
                    <span id="channelOwnerEarningsReadout" style="font-size: 11.5px; font-weight: 700; color: #86efac;">0 TOK Earned</span>
                  </div>
                  <label class="channel-profile-toggle-row" style="margin-bottom: 8px;">
                    <span>Paid VIP Access Gate</span>
                    <input type="checkbox" id="channelSettingMonetizationToggle">
                  </label>
                  <label class="channel-profile-field-label">VIP Entry Fee (Tokens)</label>
                  <input type="number" id="channelSettingVipFeeInput" class="channel-profile-input" min="10" step="25" value="100" placeholder="100">
                  <label class="channel-profile-field-label">Storefront / Checkout Link</label>
                  <input type="text" id="channelSettingStorefrontInput" class="channel-profile-input" maxlength="300" placeholder="cart.html or https://...">
                </div>
                <button type="button" id="channelSaveSettingsBtn" class="channel-profile-save-btn">
                  <i class="fa-solid fa-floppy-disk"></i> Save Channel Settings
                </button>
                <button type="button" id="channelProfileTransferBtn" class="channel-profile-act-btn" style="width:100%;flex-direction:row;margin-top:8px;padding:9px;border-color:rgba(255,215,0,0.35);color:#ffd700;">
                  <i class="fa-solid fa-crown" style="color:#ffd700;"></i> <span>Transfer Ownership</span>
                </button>
                <button type="button" id="channelProfileDeleteBtn" class="channel-profile-danger-btn" style="margin-top:8px;">
                  <i class="fa-solid fa-trash"></i> Delete Channel
                </button>
              </div>

              <div id="channelProfileViewerNote" class="channel-profile-info-card" style="display:none;color:#94a3b8;font-size:12px;">
                Only channel owners and admins can edit channel metadata. You can manage notifications or leave anytime.
                <button type="button" id="channelProfileUnfollowExitBtn" class="channel-profile-danger-btn" style="margin-top:10px;">
                  <i class="fa-solid fa-right-from-bracket"></i> Unfollow Channel
                </button>
              </div>
            </div>
          </div>
        </div>
      `;
      document.body.appendChild(profileModal);

      this.bindModalEvents();

      this.hasMountedUI = true;

    }

    bindModalEvents() {

      // Explore modal close

      document.getElementById('channelsCloseExploreBtn')?.addEventListener('click', () => this.closeModal());

      document.getElementById('channelsExploreModal')?.addEventListener('click', (e) => {

        if (e.target.id === 'channelsExploreModal') this.closeModal();

      });

      // Tabs in explore modal

      const tabBtns = document.querySelectorAll('#channelsExploreModal .channel-tab-btn');

      tabBtns.forEach(btn => {

        btn.addEventListener('click', () => {

          tabBtns.forEach(b => b.classList.remove('active'));

          btn.classList.add('active');

          this.currentTab = btn.getAttribute('data-tab');

          this.renderModalList();

        });

      });

      // Search filter

      document.getElementById('channelsFilterInput')?.addEventListener('input', (e) => {

        this.renderModalList(e.target.value);

      });

      // Open Create Channel

      document.getElementById('channelsOpenCreateBtn')?.addEventListener('click', () => {

        this.closeModal();

        this.openCreateModal();

      });

      // Create Modal close

      document.getElementById('closeCreateChannelBtn')?.addEventListener('click', () => this.closeCreateModal());

      document.getElementById('cancelCreateChannelBtn')?.addEventListener('click', () => this.closeCreateModal());

      document.getElementById('createChannelModal')?.addEventListener('click', (e) => {

        if (e.target.id === 'createChannelModal') this.closeCreateModal();

      });

      // Create Form submit

      document.getElementById('createChannelForm')?.addEventListener('submit', (e) => {

        e.preventDefault();

        this.handleCreateChannel();

      });

      document.getElementById('newChannelMonetizationToggle')?.addEventListener('change', (e) => {
        const fields = document.getElementById('newChannelMonetizeFields');
        if (fields) fields.style.display = e.target.checked ? 'grid' : 'none';
      });

      document.getElementById('newChannelAvatarInput')?.addEventListener('change', (e) => {
        const file = e.target.files && e.target.files[0];
        if (file) {
          const reader = new FileReader();
          reader.onload = (evt) => {
            const preview = document.getElementById('newChannelAvatarPreview');
            if (preview) preview.src = evt.target.result;
          };
          reader.readAsDataURL(file);
        }
      });

      // Feed Modal close / back -> Returns directly to Updates list (popstate handled centrally in chat.js)
      document.getElementById('feedBackBtn')?.addEventListener('click', () => {
        this.closeFeedModal();
      });

      document.getElementById('feedPostsTimeline')?.addEventListener('click', (e) => {
        const internalLink = e.target.closest('a[data-nex-internal-url]');
        if (!internalLink) return;
        e.preventDefault();
        e.stopPropagation();
        const url = internalLink.getAttribute('data-nex-internal-url') || internalLink.getAttribute('href') || '';
        if (url) this.handleInAppUrl(url);
      });

      // 3-dots Menu Toggle
      document.getElementById('feedMenuBtn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const menu = document.getElementById('feedOptionsMenu');
        if (menu) menu.style.display = menu.style.display === 'block' ? 'none' : 'block';
      });

      // Close dropdown menu when clicking anywhere else
      document.addEventListener('click', (e) => {
        const menu = document.getElementById('feedOptionsMenu');
        if (menu && menu.style.display === 'block' && !e.target.closest('#feedOptionsMenu') && !e.target.closest('#feedMenuBtn')) {
          menu.style.display = 'none';
        }
      });

      // Copy Link Button
      document.getElementById('feedShareLinkBtn')?.addEventListener('click', () => {
        this.handleCopyChannelLink();
      });

      document.getElementById('menuCopyLinkBtn')?.addEventListener('click', () => {
        document.getElementById('feedOptionsMenu').style.display = 'none';
        this.handleCopyChannelLink();
      });

      document.getElementById('menuChannelInfoBtn')?.addEventListener('click', () => {
        const optMenu = document.getElementById('feedOptionsMenu');
        if (optMenu) optMenu.style.display = 'none';
        this.openChannelProfileModal(this.activeFeedChannelId);
      });

      document.getElementById('feedAvatarContainer')?.addEventListener('click', () => {
        this.openChannelProfileModal(this.activeFeedChannelId);
      });

      document.getElementById('feedMetaContainer')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.openChannelProfileModal(this.activeFeedChannelId);
      });

      document.getElementById('channelHeaderExpandBtn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.openChannelProfileModal(this.activeFeedChannelId);
      });

      document.getElementById('channelInfoCloseBtn')?.addEventListener('click', () => {
        this.toggleChannelInfoPanel(false);
      });

      document.getElementById('dropdownCopyLinkBtn')?.addEventListener('click', () => {
        this.handleCopyChannelLink();
      });

      const handleFollowFromPanel = () => {
        if (!this.activeFeedChannelId) return;
        this.toggleFollow(this.activeFeedChannelId);
        this.updateFeedHeader(this.activeFeedChannelId);
        this.syncChannelInfoPanelContent(this.activeFeedChannelId);
        this.syncChannelProfileModal(this.activeFeedChannelId);
      };

      document.getElementById('dropdownFollowBtn')?.addEventListener('click', handleFollowFromPanel);
      document.getElementById('followerBarFollowBtn')?.addEventListener('click', handleFollowFromPanel);
      document.getElementById('followerBarTipBtn')?.addEventListener('click', () => {
        if (this.activeFeedChannelId) this.tipChannelCreator(this.activeFeedChannelId, null, 25);
      });
      document.getElementById('followerBarShopBtn')?.addEventListener('click', () => {
        const ch = this.channels.find(c => c.id === this.activeFeedChannelId);
        const rawUrl = ch?.storefrontUrl || 'cart.html';
        if (/^https?:\/\//i.test(rawUrl) || /^(\/)?[a-zA-Z0-9._/?=&-]+$/i.test(rawUrl)) {
          if (this.isInternalNexUrl(rawUrl)) {
            this.handleInAppUrl(rawUrl);
          } else {
            window.open(rawUrl, '_blank', 'noopener,noreferrer');
          }
        }
      });
      document.getElementById('followerBarInfoBtn')?.addEventListener('click', () => {
        this.openChannelProfileModal(this.activeFeedChannelId);
      });

      document.getElementById('menuShareBtn')?.addEventListener('click', () => {
        document.getElementById('feedOptionsMenu').style.display = 'none';
        this.handleShareChannel();
      });

      document.getElementById('menuMuteBtn')?.addEventListener('click', () => {
        document.getElementById('feedOptionsMenu').style.display = 'none';
        this.toggleChannelMute(this.activeFeedChannelId);
      });

      // Channel Profile Modal Bindings
      document.getElementById('closeChannelProfileBtn')?.addEventListener('click', () => this.closeChannelProfileModal());
      document.getElementById('channelProfileModal')?.addEventListener('click', (e) => {
        if (e.target.id === 'channelProfileModal') this.closeChannelProfileModal();
      });
      document.getElementById('channelProfileFollowBtn')?.addEventListener('click', handleFollowFromPanel);
      document.getElementById('channelProfileMuteBtn')?.addEventListener('click', () => {
        this.toggleChannelMute(this.activeFeedChannelId);
      });
      document.getElementById('channelProfileCopyBtn')?.addEventListener('click', () => this.handleCopyChannelLink());
      document.getElementById('channelProfileShareBtn')?.addEventListener('click', () => this.handleShareChannel());
      document.querySelectorAll('[data-channel-profile-tab]').forEach((tabBtn) => {
        tabBtn.addEventListener('click', () => {
          const tab = tabBtn.getAttribute('data-channel-profile-tab') || 'info';
          this.switchChannelProfileTab(tab);
        });
      });
      document.getElementById('channelFollowersSearchInput')?.addEventListener('input', (e) => {
        this.filterChannelFollowersList(e.target.value);
      });
      document.getElementById('channelSettingMuteToggle')?.addEventListener('change', (e) => {
        const targetId = this.activeFeedChannelId;
        if (!targetId) return;
        const checked = Boolean(e.target.checked);
        if (checked) this.mutedChannelIds.add(targetId);
        else this.mutedChannelIds.delete(targetId);
        this.saveMutedChannels();
        this.syncChannelMuteUI(targetId);
      });
      document.getElementById('channelSaveSettingsBtn')?.addEventListener('click', () => {
        this.handleSaveChannelProfileSettings();
      });
      document.getElementById('channelProfileTransferBtn')?.addEventListener('click', () => {
        if (this.activeFeedChannelId && typeof window.openTransferOwnershipModal === 'function') {
          this.closeChannelProfileModal();
          window.openTransferOwnershipModal(this.activeFeedChannelId, 'channel');
        }
      });
      document.getElementById('channelProfileDeleteBtn')?.addEventListener('click', () => {
        this.handleDeleteActiveChannel();
      });
      document.getElementById('channelProfileUnfollowExitBtn')?.addEventListener('click', () => {
        if (!this.activeFeedChannelId) return;
        if (this.followedChannelIds.has(this.activeFeedChannelId)) {
          this.toggleFollow(this.activeFeedChannelId);
        }
        this.closeChannelProfileModal();
        this.updateFeedHeader(this.activeFeedChannelId);
      });

      document.getElementById('menuToggleFollowBtn')?.addEventListener('click', () => {
        document.getElementById('feedOptionsMenu').style.display = 'none';
        if (this.activeFeedChannelId) {
          this.toggleFollow(this.activeFeedChannelId);
          this.updateFeedHeader(this.activeFeedChannelId);
          this.syncChannelInfoPanelContent(this.activeFeedChannelId);
        }
      });

      // Attach & Camera Media Handlers
      document.getElementById('feedAttachBtn')?.addEventListener('click', () => {
        document.getElementById('feedMediaInput')?.click();
      });

      document.getElementById('feedCameraBtn')?.addEventListener('click', () => {
        document.getElementById('feedCameraInput')?.click();
      });

      const readChannelVideoDuration = (fileObj) => new Promise((resolve) => {
        if (window.NexVideoPipeline?.validateVideoDuration) {
          window.NexVideoPipeline.validateVideoDuration(fileObj, { maxSeconds: 300, label: 'Channel video' })
            .then(resolve)
            .catch(() => resolve({ ok: true, duration: 0 }));
          return;
        }
        const video = document.createElement('video');
        video.preload = 'metadata';
        let objUrl = '';
        let done = false;
        const finish = (res) => {
          if (done) return;
          done = true;
          try { if (objUrl) URL.revokeObjectURL(objUrl); } catch (_) {}
          try { video.removeAttribute('src'); video.load(); } catch (_) {}
          resolve(res);
        };
        const timer = setTimeout(() => finish({ ok: true, duration: 0 }), 6000);
        try {
          objUrl = URL.createObjectURL(fileObj);
          video.onloadedmetadata = () => {
            clearTimeout(timer);
            const dur = Number(video.duration);
            if (Number.isFinite(dur) && dur > 300.5) {
              const m = Math.floor(dur / 60);
              const s = Math.floor(dur % 60);
              finish({ ok: false, duration: dur, reason: `Channel video (${m}:${s < 10 ? '0' : ''}${s}) exceeds the 5:00 (300s) limit.` });
            } else {
              finish({ ok: true, duration: Number.isFinite(dur) ? dur : 0 });
            }
          };
          video.onerror = () => { clearTimeout(timer); finish({ ok: true, duration: 0 }); };
          video.src = objUrl;
        } catch (_) {
          clearTimeout(timer);
          finish({ ok: true, duration: 0 });
        }
      });

      const handleMediaSelect = async (inputEl) => {
        const rawFile = inputEl.files && inputEl.files[0];
        if (!rawFile) return;

        let workingFile = rawFile;
        let isVideo = Boolean(
          window.NexVideoPipeline?.isVideoCandidate?.(rawFile) ||
          (rawFile.type && rawFile.type.startsWith('video/')) ||
          /\.(mp4|webm|mov|m4v|mkv|3gp|3g2|avi|ogv|mpeg|mpg|mts|m2ts|ts|flv|wmv)$/i.test(rawFile.name || '')
        );

        if (window.NexVideoPipeline?.resolveNormalizedVideoFile) {
          try {
            const norm = await window.NexVideoPipeline.resolveNormalizedVideoFile(rawFile);
            if (norm?.isVideo && norm.file) {
              workingFile = norm.file;
              isVideo = true;
            }
          } catch (_) {}
        }

        if (isVideo) {
          const durCheck = await readChannelVideoDuration(workingFile);
          if (!durCheck.ok) {
            if (window.showNotif) window.showNotif(durCheck.reason || 'Channel video exceeds duration limit.', 'error');
            inputEl.value = '';
            return;
          }
          this.pendingMediaAttachment = {
            file: workingFile,
            mediaType: 'video',
            name: workingFile.name || 'channel_video.mp4',
            duration: durCheck.duration || 0
          };
          if (window.showNotif) window.showNotif('Video attached to broadcast update', 'success');
          const icon = document.getElementById('feedActionIcon');
          if (icon) icon.className = 'fa-solid fa-paper-plane';
          inputEl.value = '';
          return;
        }

        if (typeof window.uploadAnyMedia === 'function') {
          this.pendingMediaAttachment = {
            file: workingFile,
            mediaType: 'image',
            name: workingFile.name || 'channel_image.jpg',
            duration: 0
          };
          if (window.showNotif) window.showNotif('Media attached to broadcast update', 'success');
          const icon = document.getElementById('feedActionIcon');
          if (icon) icon.className = 'fa-solid fa-paper-plane';
          inputEl.value = '';
          return;
        }

        const reader = new FileReader();
        reader.onload = (evt) => {
          this.pendingMediaAttachment = evt.target.result;
          if (window.showNotif) window.showNotif('Media attached to broadcast update', 'success');
          const icon = document.getElementById('feedActionIcon');
          if (icon) icon.className = 'fa-solid fa-paper-plane';
        };
        reader.readAsDataURL(workingFile);
        inputEl.value = '';
      };

      document.getElementById('feedMediaInput')?.addEventListener('change', (e) => { handleMediaSelect(e.target); });
      document.getElementById('feedCameraInput')?.addEventListener('change', (e) => { handleMediaSelect(e.target); });

      // Dynamic Send / Mic Icon Switching
      const composerInput = document.getElementById('feedComposerInput');
      composerInput?.addEventListener('input', (e) => {
        const val = e.target.value.trim();
        const icon = document.getElementById('feedActionIcon');
        if (icon) {
          if (val.length > 0 || this.pendingMediaAttachment) {
            icon.className = 'fa-solid fa-paper-plane';
          } else {
            icon.className = 'fa-solid fa-microphone';
          }
        }
      });

      // Composer Broadcast
      document.getElementById('feedComposerSendBtn')?.addEventListener('click', () => this.handleBroadcastPost());
      composerInput?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          this.handleBroadcastPost();
        }
      });

      // Escape key to exit channel (popstate handled centrally in chat.js)
      window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && this.activeFeedChannelId) {
          this.closeFeedModal();
        }
      });

    }

    bindFabListeners() {

      document.getElementById('channelsExploreBtn')?.addEventListener('click', (e) => {

        e.preventDefault();

        this.openModal('explore');

      });

    }

    /**
     * Toggle accessible visibility and inertness for broadcast overlay modals.
     * @param {HTMLElement|null} modal
     * @param {boolean} isOpen
     */
    setChannelOverlayState(modal, isOpen) {
      if (!modal) return;
      if (isOpen) {
        modal.hidden = false;
        modal.removeAttribute('hidden');
        modal.inert = false;
        modal.removeAttribute('inert');
        modal.setAttribute('aria-hidden', 'false');
        modal.classList.add('open');
      } else {
        if (document.activeElement && modal.contains(document.activeElement)) {
          try { document.activeElement.blur(); } catch (_) { }
        }
        modal.classList.remove('open');
        modal.setAttribute('aria-hidden', 'true');
        modal.hidden = true;
        modal.setAttribute('hidden', '');
        modal.inert = true;
        modal.setAttribute('inert', '');
      }
    }

    openModal(tab = 'explore') {

      this.mountModals();

      const modal = document.getElementById('channelsExploreModal');

      if (!modal) return;

      this.currentTab = tab;

      const tabBtns = modal.querySelectorAll('.channel-tab-btn');

      tabBtns.forEach(b => {

        b.classList.toggle('active', b.getAttribute('data-tab') === tab);

      });

      const filterInput = document.getElementById('channelsFilterInput');

      if (filterInput) filterInput.value = '';

      this.renderModalList();

      this.setChannelOverlayState(modal, true);

    }

    closeModal() {

      const modal = document.getElementById('channelsExploreModal');

      this.setChannelOverlayState(modal, false);

    }

    openCreateModal() {

      this.mountModals();

      const modal = document.getElementById('createChannelModal');

      if (!modal) return;

      document.getElementById('createChannelForm')?.reset();

      this.setChannelOverlayState(modal, true);

    }

    closeCreateModal() {

      const modal = document.getElementById('createChannelModal');

      this.setChannelOverlayState(modal, false);

    }

    handleCreateChannel() {

      const nameInput = document.getElementById('newChannelName');

      const handleInput = document.getElementById('newChannelHandle');

      const descInput = document.getElementById('newChannelDescription');

      const name = nameInput?.value?.trim();

      if (!name) return;

      let handle = handleInput?.value?.trim() || ('@' + name.toLowerCase().replace(/[^a-z0-9_]/g, ''));

      if (!handle.startsWith('@')) handle = '@' + handle;

      const description = descInput?.value?.trim() || 'Welcome to ' + name + ' official broadcast.';

      // [FORTRESS AI Cloud Defender: Channel Creation Guard]
      if (window.fortressGuard) {
        const nameCheck = window.fortressGuard(name, 'Channel Creation - Name');
        if (!nameCheck.safe) return;
        if (descInput?.value) {
          const descCheck = window.fortressGuard(descInput.value, 'Channel Creation - Description');
          if (!descCheck.safe) return;
        }
      }

      const user = this.getCurrentUser();

      const avatarPreview = document.getElementById('newChannelAvatarPreview');
      let channelAvatar = 'favicons/icon-192.png';
      if (avatarPreview && avatarPreview.src && (avatarPreview.src.startsWith('data:image/') || avatarPreview.src.startsWith('http') || avatarPreview.src.includes('.'))) {
        channelAvatar = avatarPreview.src;
      }

      const monetizationEnabled = Boolean(document.getElementById('newChannelMonetizationToggle')?.checked);
      const vipFeeRaw = parseInt(document.getElementById('newChannelVipFeeInput')?.value || '100', 10);
      const subscriptionFeeTokens = monetizationEnabled ? Math.max(10, Number.isFinite(vipFeeRaw) ? vipFeeRaw : 100) : 0;
      const storefrontUrl = (document.getElementById('newChannelStorefrontUrl')?.value || '').trim();

      const newChannel = {

        id: 'chan_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),

        name: name,

        handle: handle,

        description: description,

        avatar: channelAvatar,

        profilePic: channelAvatar,

        icon: channelAvatar,

        creatorId: user.uid,

        creatorName: user.displayName || 'You',

        isVerified: false,

        monetizationEnabled,

        subscriptionFeeTokens,

        storefrontUrl,

        totalRevenueTokens: 0,

        vipMembers: [user.uid],

        followerCount: 1,

        createdAt: Date.now(),

        lastPostSnippet: 'Channel created by ' + (user.displayName || 'Creator') + '.',

        lastPostTime: this.formatChannelTimestamp(new Date()),

        posts: [

          {

            id: 'post_init_' + Date.now(),

            authorName: user.displayName || 'You',

            text: 'Welcome to ' + name + '! This broadcast wire is now online. Updates and dispatches will be broadcast directly here.',

            timestamp: this.formatChannelTimestamp(new Date()),

            views: '1',

            likes: 1

          }

        ]

      };

      this.channels.unshift(newChannel);

      this.followedChannelIds.add(newChannel.id);

      this.saveChannels();

      this.saveFollowed();

      if (window.db && window.auth?.currentUser) {

        try {

          const safeRemoteAvatar = (typeof channelAvatar === 'string' && channelAvatar.length <= 1400000) ? channelAvatar : 'favicons/icon-192.png';
          const chRef = _getChannelFsRef('channels', newChannel.id);

          if (chRef) {

            chRef.set({

              name: newChannel.name,

              handle: newChannel.handle,

              description: newChannel.description,

              avatar: safeRemoteAvatar,

              profilePic: safeRemoteAvatar,

              icon: safeRemoteAvatar,

              creatorId: user.uid,

              createdBy: user.uid,

              creatorName: user.displayName || 'You',

              admins: [user.uid],

              members: [user.uid],

              subscribers: [user.uid],

              isPublic: true,

              isVerified: false,

              monetizationEnabled: newChannel.monetizationEnabled,

              subscriptionFeeTokens: newChannel.subscriptionFeeTokens,

              storefrontUrl: newChannel.storefrontUrl || null,

              totalRevenueTokens: 0,

              vipMembers: [user.uid],

              subscriberCount: 1,

              followerCount: 1,

              postsCount: 0,

              createdAt: chRef.timestamp()

            }).then(() => {
              const initPost = newChannel.posts && newChannel.posts[0];
              if (initPost) {
                const postRef = _getChannelFsRef('channels', newChannel.id, 'posts', initPost.id);
                if (postRef) {
                  postRef.set({
                    text: initPost.text,
                    image: null,
                    authorId: user.uid,
                    authorName: initPost.authorName,
                    views: 1,
                    likes: 1,
                    channelId: newChannel.id,
                    createdAt: postRef.timestamp()
                  }).catch(() => {});
                }
              }
              const subRef = _getChannelFsRef('channels', newChannel.id, 'subscribers', user.uid);
              if (subRef) {
                subRef.set({ subscribedAt: subRef.timestamp() }).catch(() => {});
              }
            }).catch((err) => {
              console.warn('[ChannelsEngine] Firestore channel create notice:', err?.message || err);
            });

          }

        } catch (_) { }

      }

      this.closeCreateModal();

      this.renderChannelsInUpdates();

      if (window.showNotif) {

        window.showNotif('Channel "' + name + '" created successfully!', 'success');

      }

      this.openChannelFeed(newChannel.id);

    }

    toggleFollow(channelId, btnEl) {

      const channel = this.channels.find(c => c.id === channelId);

      if (!channel) return;

      const isFollowing = this.followedChannelIds.has(channelId);

      if (isFollowing) {

        this.followedChannelIds.delete(channelId);

        channel.followerCount = Math.max(0, channel.followerCount - 1);

      } else {

        this.followedChannelIds.add(channelId);

        channel.followerCount = (channel.followerCount || 0) + 1;

        if (navigator.vibrate) {

          try { navigator.vibrate(12); } catch (_) { }

        }

      }

      this.saveChannels();

      this.saveFollowed();

      if (btnEl) {

        const nowFollowing = this.followedChannelIds.has(channelId);

        btnEl.classList.toggle('following', nowFollowing);

        btnEl.textContent = nowFollowing ? 'Following' : 'Follow';

      }

      this.renderChannelsInUpdates();

      if (window.db && window.auth?.currentUser) {

        const uid = window.auth.currentUser.uid;

        const subRef = _getChannelFsRef('channels', channelId, 'subscribers', uid);

        if (subRef) {

          if (this.followedChannelIds.has(channelId)) {

            subRef.set({ subscribedAt: subRef.timestamp() }).catch(() => { });

          } else {

            subRef.delete().catch(() => { });

          }

        }

      }

    }

    renderModalList(query = '') {

      const listEl = document.getElementById('channelsModalList');

      if (!listEl) return;

      const user = this.getCurrentUser();

      const q = query.toLowerCase().trim();

      let filtered = this.channels.filter(c => {

        if (q && !c.name.toLowerCase().includes(q) && !c.description.toLowerCase().includes(q) && !c.handle.toLowerCase().includes(q)) {

          return false;

        }

        if (this.currentTab === 'following') {

          return this.followedChannelIds.has(c.id);

        } else if (this.currentTab === 'my_channels') {

          return c.creatorId === user.uid;

        }

        return true;

      });

      if (filtered.length === 0) {

        listEl.innerHTML = `

          <div style="padding: 36px 20px; text-align: center; color: #8696a0;">

            <i class="fa-solid fa-satellite-dish" style="font-size: 32px; color: #334155; margin-bottom: 12px; display: block;"></i>

            <p style="font-size: 14px; font-weight: 600; color: #cbd5e1; margin: 0 0 4px 0;">No channels found</p>

            <p style="font-size: 12px; color: #64748b; margin: 0;">${this.currentTab === 'my_channels' ? 'You have not created any channels yet.' : (this.currentTab === 'following' ? 'You are not following any channels yet.' : 'Try a different search term.')}</p>

          </div>

        `;

        return;

      }

      listEl.innerHTML = filtered.map(c => {

        const isFollowing = this.followedChannelIds.has(c.id);

        const followersText = this.formatFollowerCount(c.followerCount);

        return `

          <div class="channel-card-row" data-channel-id="${c.id}">

            <img src="${c.avatar || 'favicons/icon-192.png'}" alt="${c.name}" class="channel-card-avatar">

            <div class="channel-card-info">

              <div class="channel-card-title-row">

                <span class="channel-card-name">${c.name}</span>

                ${c.isVerified ? '<i class="fa-solid fa-circle-check channel-verified-badge" title="Verified Broadcast"></i>' : ''}

              </div>

              <div class="channel-card-followers">${followersText} • ${c.handle}</div>

              <div class="channel-card-snippet">${c.description}</div>

            </div>

            <button type="button" class="btn-follow-toggle ${isFollowing ? 'following' : ''}" data-follow-id="${c.id}">

              ${isFollowing ? 'Following' : 'Follow'}

            </button>

          </div>

        `;

      }).join('');

      listEl.querySelectorAll('.channel-card-row').forEach(row => {

        row.addEventListener('click', (e) => {

          if (e.target.closest('.btn-follow-toggle')) return;

          const chanId = row.getAttribute('data-channel-id');

          this.closeModal();

          this.openChannelFeed(chanId);

        });

      });

      listEl.querySelectorAll('.btn-follow-toggle').forEach(btn => {

        btn.addEventListener('click', (e) => {

          e.stopPropagation();

          const chanId = btn.getAttribute('data-follow-id');

          this.toggleFollow(chanId, btn);

        });

      });

    }

    renderChannelsInUpdates() {

      const container = document.getElementById('channelsList');

      if (!container) return;

      const followed = this.channels.filter(c => this.followedChannelIds.has(c.id));

      const unFollowed = this.channels.filter(c => !this.followedChannelIds.has(c.id));

      let html = '';

      if (followed.length > 0) {

        html += `<div class="updates-channels-followed-list">`;

        followed.forEach(c => {

          const formattedFollowers = this.formatFollowerCount(c.followerCount);
          const unreadCount = c.unreadCount || 0;

          html += `

            <div class="updates-channel-item" data-feed-id="${c.id}">

              <div class="updates-channel-avatar-wrap">
                <img src="${c.avatar || 'favicons/icon-192.png'}" alt="${c.name}" class="updates-channel-avatar" onerror="this.src='favicons/icon-192.png'">
                ${unreadCount > 0 ? '<span class="channel-avatar-unread-dot"></span>' : ''}
              </div>

              <div class="updates-channel-content">

                <div class="updates-channel-top">

                  <div class="updates-channel-name-wrap">

                    <span class="updates-channel-name">${c.name}</span>

                    ${c.isVerified ? '<span class="channel-verified-badge" title="Verified Channel"><i class="fa-solid fa-circle-check"></i></span>' : ''}

                    ${(c.monetizationEnabled && c.subscriptionFeeTokens > 0) ? `<span class="updates-channel-vip-pill" style="display:inline-flex;align-items:center;gap:3px;padding:1px 6px;border-radius:999px;font-size:10px;font-weight:700;background:rgba(251,191,36,0.16);color:#fbbf24;border:1px solid rgba(251,191,36,0.35);">${c.subscriptionFeeTokens} TOK</span>` : ''}

                    <span class="updates-channel-followers-inline">${formattedFollowers}</span>

                  </div>

                  <span class="updates-channel-time ${unreadCount > 0 ? 'unread' : ''}">${this.formatChannelTimestamp(c.lastPostTime || 'Today')}</span>

                </div>

                <div class="updates-channel-bottom">

                  <div class="updates-channel-snippet">${c.lastPostSnippet || c.description}</div>

                  <div class="updates-channel-actions">
                    ${unreadCount > 0 ? `<span class="updates-channel-unread-pill">${unreadCount}</span>` : ''}
                    <button type="button" class="channel-list-follow-pill following" data-channel-toggle-follow="${c.id}" title="Following channel">
                      <span>Following</span>
                    </button>
                  </div>

                </div>

              </div>

            </div>

          `;

        });

        html += `</div>`;

      } else {

        html += `
          <div class="channels-empty-hub">
            <div class="channels-empty-icon-wrap">
              <i class="fa-solid fa-tower-broadcast"></i>
            </div>
            <h4 class="channels-empty-title">Stay updated on topics you care about</h4>
            <p class="channels-empty-subtitle">Follow verified broadcast channels to receive real-time direct wire updates</p>
          </div>
        `;

      }

      const discoverCards = unFollowed.length > 0 ? unFollowed : this.channels;

      if (discoverCards.length > 0) {
        html += `

        <div class="channels-discover-strip">

          <div class="channels-discover-title">

            <div class="discover-title-left">
              <span>Find channels to follow</span>
              <span class="discover-pill-count">${unFollowed.length || this.channels.length} available</span>
            </div>

            <button type="button" class="channels-explore-pill-btn" onclick="window.broadcastChannelsEngine.openModal('explore')" style="background: transparent; color: #00ff88; border: none; font-size: 12.5px; cursor: pointer; padding: 0;" title="Explore all channels">

              <span>See all</span> <i class="fa-solid fa-chevron-right" style="font-size: 10px;"></i>

            </button>

          </div>

          <div class="channels-cards-scroll">

      `;

        discoverCards.slice(0, 8).forEach(c => {

          const isFollow = this.followedChannelIds.has(c.id);
          const formattedFollowers = this.formatFollowerCount(c.followerCount);

          html += `

          <div class="channel-spotlight-card" data-feed-id="${c.id}">

            <div class="spotlight-avatar-wrap">
              <img src="${c.avatar || 'favicons/icon-192.png'}" alt="${c.name}" class="spotlight-avatar" onerror="this.src='favicons/icon-192.png'">
              ${c.isVerified ? '<span class="spotlight-verified-corner" title="Verified Channel"><i class="fa-solid fa-circle-check"></i></span>' : ''}
            </div>

            <span class="spotlight-name" title="${c.name}">${c.name}</span>

            <span class="spotlight-followers">${formattedFollowers}</span>

            <button type="button" class="spotlight-btn-follow ${isFollow ? 'following' : ''}" data-spotlight-follow="${c.id}">

              ${isFollow ? '<i class="fa-solid fa-check"></i> <span>Following</span>' : '<i class="fa-solid fa-plus"></i> <span>Follow</span>'}

            </button>

          </div>

        `;

        });

        html += `

          </div>

        </div>

      `;
      }

      container.innerHTML = html;

      container.querySelectorAll('[data-feed-id]').forEach(el => {

        el.addEventListener('click', (e) => {

          if (e.target.closest('button')) return;

          const chanId = el.getAttribute('data-feed-id');

          this.openChannelFeed(chanId);

        });

      });

      container.querySelectorAll('[data-channel-toggle-follow]').forEach(btn => {

        btn.addEventListener('click', (e) => {

          e.stopPropagation();

          const chanId = btn.getAttribute('data-channel-toggle-follow');

          this.toggleFollow(chanId, btn);

        });

      });

      container.querySelectorAll('[data-spotlight-follow]').forEach(btn => {

        btn.addEventListener('click', (e) => {

          e.stopPropagation();

          const chanId = btn.getAttribute('data-spotlight-follow');

          this.toggleFollow(chanId, btn);

        });

      });

    }

    openChannelFeed(channelId) {
      this.mountModals();
      const channel = this.channels.find(c => c.id === channelId);
      if (!channel) return;

      this._preChannelSection = document.querySelector('.nav-item.active')?.getAttribute('data-nav')
        || document.querySelector('.nav-item.active')?.getAttribute('data-section')
        || (document.getElementById('statusContainer')?.style.display !== 'none' ? 'updates' : 'chats');
      this.activeFeedChannelId = channelId;
      const modal = document.getElementById('channelFeedModal');
      if (!modal) return;

      // Ensure info panel starts closed when entering a channel
      this.toggleChannelInfoPanel(false);

      // 1. FULL SCREEN ROUTE: Hide Updates list AND bottom nav completely
      document.body.classList.add('channel-route-active');
      const bottomNav = document.querySelector('.bottom-nav');
      if (bottomNav) bottomNav.style.setProperty('display', 'none', 'important');
      const statusContainer = document.getElementById('statusContainer');
      if (statusContainer) statusContainer.style.setProperty('display', 'none', 'important');
      const mainHeader = document.getElementById('mainHeader') || document.querySelector('.top-header') || document.querySelector('.chat-header');
      if (mainHeader) mainHeader.style.setProperty('display', 'none', 'important');

      // 2. Setup Header & Content
      this.updateFeedHeader(channelId);
      this.renderFeedPosts(channel);
      this.syncChannelPostsFromFirestore(channelId).catch(() => {});

      // 3. Enforce admin/creator check on channel composer vs read-only follower bar
      const isAdmin = this.isChannelAdmin(channel);
      const input = document.getElementById('feedComposerInput');
      const attachBtn = document.getElementById('feedAttachBtn');
      const cameraBtn = document.getElementById('feedCameraBtn');
      const emojiBtn = document.getElementById('feedEmojiBtn');
      const sendBtn = document.getElementById('feedComposerSendBtn');
      const mediaInput = document.getElementById('feedMediaInput');
      const cameraInput = document.getElementById('feedCameraInput');

      if (input) {
        input.value = '';
        input.placeholder = 'Write an update';
      }
      this.pendingMediaAttachment = null;
      const actionIcon = document.getElementById('feedActionIcon');
      if (actionIcon) actionIcon.className = 'fa-solid fa-microphone';

      const composer = document.getElementById('feedComposerBar');
      const followerBar = document.getElementById('feedFollowerReadOnlyBar');

      [input, attachBtn, cameraBtn, emojiBtn, sendBtn, mediaInput, cameraInput].forEach(ctrl => {
        if (ctrl) ctrl.disabled = !isAdmin;
      });

      if (composer) {
        if (isAdmin) {
          composer.hidden = false;
          composer.removeAttribute('hidden');
          composer.inert = false;
          composer.removeAttribute('inert');
          composer.setAttribute('aria-hidden', 'false');
          composer.style.setProperty('display', 'flex', 'important');
        } else {
          composer.hidden = true;
          composer.setAttribute('hidden', '');
          composer.inert = true;
          composer.setAttribute('inert', '');
          composer.setAttribute('aria-hidden', 'true');
          composer.style.setProperty('display', 'none', 'important');
        }
      }

      if (followerBar) {
        if (isAdmin) {
          followerBar.hidden = true;
          followerBar.setAttribute('hidden', '');
          followerBar.inert = true;
          followerBar.setAttribute('aria-hidden', 'true');
          followerBar.style.setProperty('display', 'none', 'important');
        } else {
          followerBar.hidden = false;
          followerBar.removeAttribute('hidden');
          followerBar.inert = false;
          followerBar.removeAttribute('inert');
          followerBar.setAttribute('aria-hidden', 'false');
          followerBar.style.setProperty('display', 'flex', 'important');
        }
      }

      // 4. Open full page route
      modal.hidden = false;
      modal.removeAttribute('hidden');
      modal.inert = false;
      modal.removeAttribute('inert');
      modal.setAttribute('aria-hidden', 'false');
      modal.classList.add('open');
      modal.style.setProperty('display', 'flex', 'important');

      // 5. Push history state for seamless Back button handling
      try {
        window.history.pushState({ channelRoute: true, channelId: channelId }, '');
      } catch (_) { }
    }

    updateFeedHeader(channelId) {
      const channel = this.channels.find(c => c.id === channelId);
      if (!channel) return;

      const nameEl = document.getElementById('feedChannelName');
      const avatarEl = document.getElementById('feedChannelAvatar');
      const verifiedEl = document.getElementById('feedChannelVerified');
      const subsEl = document.getElementById('feedChannelSubscribers');
      const adminBadge = document.getElementById('feedAdminBadge');
      const menuFollowText = document.getElementById('menuFollowBtnText');

      if (nameEl) {
        nameEl.textContent = channel.name.toUpperCase();
      }

      if (avatarEl) {
        avatarEl.src = channel.avatar || 'assets/camshot_logo.svg';
      }

      if (verifiedEl) {
        verifiedEl.style.display = channel.isVerified ? 'inline-block' : 'none';
      }

      const isAdmin = this.isChannelAdmin(channel);
      if (adminBadge) {
        if (isAdmin) {
          adminBadge.classList.add('active');
        } else {
          adminBadge.classList.remove('active');
        }
      }

      if (subsEl) {
        const countStr = this.formatFollowerCount(channel.followerCount);
        const handleStr = channel.handle ? ' • ' + channel.handle : '';
        const vipStr = (channel.monetizationEnabled && channel.subscriptionFeeTokens > 0) ? ` • VIP ${channel.subscriptionFeeTokens} TOK` : '';
        subsEl.textContent = countStr + handleStr + vipStr;
      }
      const shopBtn = document.getElementById('followerBarShopBtn');
      if (shopBtn) shopBtn.style.display = channel.storefrontUrl ? 'inline-flex' : 'none';

      const isFollowing = this.followedChannelIds.has(channelId);
      if (menuFollowText) {
        menuFollowText.textContent = isFollowing ? 'Unfollow' : 'Follow';
      }

      const fBtn = document.getElementById('followerBarFollowBtn');
      const fIcon = document.getElementById('followerBarFollowIcon');
      const fText = document.getElementById('followerBarFollowText');
      if (fBtn) fBtn.classList.toggle('following', isFollowing);
      if (fIcon) fIcon.className = isFollowing ? 'fa-solid fa-check' : 'fa-solid fa-plus';
      if (fText) fText.textContent = isFollowing ? 'Following' : 'Follow';
      this.syncChannelMuteUI(channelId);
    }

    isInternalNexUrl(rawUrl) {
      if (!rawUrl || typeof rawUrl !== 'string') return false;
      const trimmed = rawUrl.trim();
      if (trimmed.startsWith('?') || trimmed.startsWith('/') || /^(chat|share|reels|advertisement|cart|cyberhub|group-invite)\.html/i.test(trimmed)) {
        return true;
      }
      try {
        const parsed = new URL(trimmed, window.location.href);
        if (parsed.origin === window.location.origin) return true;
        if (/(^|\.)(nexchat|chitchat)[^.]*\.(web\.app|firebaseapp\.com|netlify\.app|vercel\.app|com|io|app|org)$/i.test(parsed.hostname)) {
          return true;
        }
        if (/(chat|share|reels|advertisement|cart|group-invite)\.html$/i.test(parsed.pathname) && (
          parsed.searchParams.has('channel') ||
          parsed.searchParams.has('drop') ||
          parsed.searchParams.has('post') ||
          parsed.searchParams.has('profile') ||
          parsed.searchParams.has('uid') ||
          parsed.searchParams.has('chat') ||
          parsed.searchParams.has('group') ||
          parsed.searchParams.has('joinGroup') ||
          (parsed.searchParams.has('t') && parsed.searchParams.has('id'))
        )) {
          return true;
        }
      } catch (_) {}
      return false;
    }

    handleInAppUrl(rawUrl) {
      if (!rawUrl) return;
      try {
        const parsed = new URL(rawUrl, window.location.href);
        const params = parsed.searchParams;
        const typeParam = (params.get('t') || '').trim().toLowerCase();
        const idParam = (params.get('id') || '').trim();

        const channelId = params.get('channel') || (typeParam === 'channel' ? idParam : '');
        if (channelId) {
          this.openChannelById(channelId);
          return;
        }

        const profileUid = params.get('profile') || params.get('uid') || params.get('user') || (typeParam === 'profile' ? idParam : '');
        if (profileUid) {
          this.closeFeedModal({ skipNav: true });
          if (typeof window.openUserProfileModal === 'function') {
            window.openUserProfileModal(profileUid);
          } else if (window.globalDropEngine && typeof window.globalDropEngine.openUserProfile === 'function') {
            if (typeof window.handleNavigation === 'function') window.handleNavigation('global-drop');
            window.globalDropEngine.openUserProfile(profileUid);
          } else if (typeof window.openChat === 'function') {
            window.openChat(profileUid);
          }
          return;
        }

        const chatUid = params.get('chat');
        if (chatUid) {
          this.closeFeedModal({ skipNav: true });
          if (typeof window.openChat === 'function') {
            window.openChat(chatUid);
          } else if (typeof window.handleNavigation === 'function') {
            window.handleNavigation('chats');
          }
          return;
        }

        const groupId = params.get('group') || params.get('joinGroup') || (typeParam === 'group' ? idParam : '');
        const joinCode = params.get('code') || '';
        if (groupId || joinCode) {
          this.closeFeedModal({ skipNav: true });
          if (typeof window.handleGroupJoinLink === 'function' && groupId) {
            window.handleGroupJoinLink(groupId, joinCode);
          } else if (typeof window.handleNavigation === 'function') {
            window.handleNavigation('groups');
          }
          return;
        }

        const dropId = params.get('drop') || params.get('post') || ((typeParam === 'drop' || typeParam === 'post') ? idParam : '');
        if (dropId) {
          this.closeFeedModal({ skipNav: true });
          if (typeof window.handleNavigation === 'function') window.handleNavigation('global-drop');
          setTimeout(async () => {
            const engine = window.globalDropEngine;
            if (engine && typeof engine.openRepliesDrawer === 'function' && window.db && window.nexFirestore?.getDoc && window.nexFirestore?.doc) {
              try {
                const snap = await window.nexFirestore.getDoc(window.nexFirestore.doc(window.db, 'global_drops', dropId));
                if (snap.exists()) {
                  engine.openRepliesDrawer({ id: snap.id, ...snap.data() });
                  return;
                }
              } catch (_) {}
            }
          }, 250);
          return;
        }

        if (/reels\.html$/i.test(parsed.pathname)) {
          this.closeFeedModal({ skipNav: true });
          if (typeof window.handleNavigation === 'function') window.handleNavigation('reels');
          return;
        }
        if (/advertisement\.html$/i.test(parsed.pathname)) {
          this.closeFeedModal({ skipNav: true });
          if (typeof window.handleNavigation === 'function') window.handleNavigation('marketplace');
          return;
        }
        if (/cart\.html$/i.test(parsed.pathname) && typeof window.handleNavigation === 'function') {
          this.closeFeedModal({ skipNav: true });
          window.handleNavigation('marketplace');
          return;
        }

        window.open(parsed.href, '_blank', 'noopener,noreferrer');
      } catch (err) {
        console.warn('[Channels] In-app link fallback:', err);
      }
    }

    escapeAndFormat(text) {
      if (!text) return '';
      const div = document.createElement('div');
      div.textContent = text;
      let escaped = div.innerHTML;
      // Auto linkify URLs: route internal NEXCHAT links in-app, external links in new tab
      escaped = escaped.replace(/(https?:\/\/[^\s<]+)/g, (rawUrl) => {
        const cleanUrl = rawUrl.replace(/[.,;!?)]+$/, '');
        const trailing = rawUrl.slice(cleanUrl.length);
        if (this.isInternalNexUrl(cleanUrl)) {
          return `<a href="${cleanUrl}" data-nex-internal-url="${cleanUrl}" style="color: #00ff66; text-decoration: underline;">${cleanUrl}</a>${trailing}`;
        }
        return `<a href="${cleanUrl}" target="_blank" rel="noopener noreferrer" style="color: #00ff66; text-decoration: underline;">${cleanUrl}</a>${trailing}`;
      });
      return escaped;
    }

    renderFeedPosts(channel) {
      const timeline = document.getElementById('feedPostsTimeline');
      if (!timeline) return;

      if (!this.hasChannelVipAccess(channel)) {
        const fee = Math.max(10, parseInt(channel.subscriptionFeeTokens, 10) || 100);
        const bal = window.nexTokenManager && typeof window.nexTokenManager.getBalance === 'function' ? window.nexTokenManager.getBalance() : (Number(window.tokens) || 0);
        timeline.innerHTML = `
          <div class="channel-vip-gate-card" style="margin:auto;max-width:360px;padding:24px 20px;border-radius:16px;background:rgba(15,23,42,0.88);border:1px solid rgba(251,191,36,0.38);text-align:center;">
            <div style="width:52px;height:52px;border-radius:50%;margin:0 auto 12px;background:rgba(251,191,36,0.16);border:1px solid rgba(251,191,36,0.4);display:flex;align-items:center;justify-content:center;color:#fbbf24;font-size:20px;">
              <i class="fa-solid fa-crown"></i>
            </div>
            <h4 style="margin:0 0 6px;color:#f8fafc;font-size:16px;font-weight:700;">VIP Monetized Channel</h4>
            <p style="margin:0 0 14px;color:#94a3b8;font-size:13px;line-height:1.45;">${this.escapeAndFormat(channel.description || 'Unlock full access to exclusive creator dispatches.')}</p>
            <div style="font-size:12px;color:#cbd5e1;margin-bottom:14px;">Entry Fee: <strong style="color:#fbbf24;">${fee} Tokens</strong> • Balance: <strong>${bal} TOK</strong></div>
            <button type="button" id="unlockChannelVipBtn" style="width:100%;padding:11px 16px;border-radius:9999px;border:none;background:linear-gradient(135deg,#f59e0b,#eab308);color:#0f172a;font-size:13.5px;font-weight:700;cursor:pointer;">
              <i class="fa-solid fa-unlock-keyhole"></i> Unlock VIP Access (${fee} TOK)
            </button>
          </div>
        `;
        document.getElementById('unlockChannelVipBtn')?.addEventListener('click', () => {
          this.unlockVipChannel(channel.id);
        });
        return;
      }

      const posts = channel.posts || [];
      if (posts.length === 0) {
        timeline.innerHTML = `
          <div style="padding: 40px 16px; text-align: center; color: #8696a0; margin: auto;">
            <i class="fa-solid fa-bullhorn" style="font-size: 34px; color: #334155; margin-bottom: 12px; display: block;"></i>
            <p style="font-size: 15px; font-weight: 600; color: #cbd5e1; margin: 0 0 6px 0;">No updates yet</p>
            <p style="font-size: 13px; color: #64748b; margin: 0;">Stay tuned for broadcasts from ${channel.name}.</p>
          </div>
        `;
        return;
      }

      timeline.innerHTML = posts.map(p => {
        const timeDisplay = this.formatChannelTimestamp(p.timestamp || '10:27 AM');
        const rawViews = p.views !== undefined && p.views !== null ? p.views : '1';
        const viewsDisplay = this.formatCompactCount(rawViews);
        const isReacted = p.userReacted ? 'reacted' : '';
        const likeCount = p.likes > 0 ? p.likes : '';
        const tipsTotal = Number(p.tipsTotal) || 0;

        return `
          <div class="whatsapp-channel-update-row">
            <div class="whatsapp-channel-card" data-post-id="${p.id}">
              ${(p.mediaUrl || p.image) ? (() => {
                const rawMedia = p.mediaUrl || p.image;
                const isVideoPost = p.mediaType === 'video' || /\.(mp4|webm|mov|m4v|mkv|3gp|avi|ogv|mpeg|mpg)(\?.*)?$/i.test(String(rawMedia || ''));
                return isVideoPost
                  ? `<div class="whatsapp-channel-card-media"><video src="${rawMedia}" controls playsinline preload="metadata" class="whatsapp-channel-card-img" style="max-height: 360px; background: #000; width: 100%; border-radius: 10px;"></video></div>`
                  : `<div class="whatsapp-channel-card-media"><img src="${rawMedia}" alt="Update media" class="whatsapp-channel-card-img" loading="lazy" decoding="async" /></div>`;
              })() : ''}
              <div class="whatsapp-channel-card-text">${this.escapeAndFormat(p.text || '')}</div>
              <div class="whatsapp-channel-card-meta">
                <span class="whatsapp-card-views-time" aria-label="${viewsDisplay} views, ${timeDisplay}">
                  <i class="fa-regular fa-eye"></i> <span>${viewsDisplay} views</span>${tipsTotal > 0 ? ` <span aria-hidden="true">·</span> <span style="color:#fbbf24;"><i class="fa-solid fa-coins"></i> ${tipsTotal} TOK</span>` : ''} <span aria-hidden="true">·</span> <span>${timeDisplay}</span>
                </span>
                <button type="button" class="whatsapp-channel-dots-btn" data-toggle-actions="${p.id}" title="Message Actions">
                  <i class="fa-solid fa-ellipsis"></i>
                </button>
              </div>
            </div>
            <!-- Message actions dropdown (React, Tip, Forward, Copy) with 200ms animation -->
            <div class="whatsapp-channel-card-actions-dropdown" id="actions_dropdown_${p.id}" style="display: none;">
              <button type="button" class="whatsapp-channel-action-chip ${isReacted}" data-post-react="${p.id}" title="React">
                <i class="fa-regular fa-face-smile"></i>
                <span class="react-count">${likeCount ? `(${likeCount})` : 'React'}</span>
              </button>
              <button type="button" class="whatsapp-channel-action-chip" data-post-tip="${p.id}" title="Tip Creator 25 Tokens" style="color:#fbbf24;">
                <i class="fa-solid fa-coins"></i>
                <span>Tip 25 TOK</span>
              </button>
              <button type="button" class="whatsapp-channel-action-chip" data-post-share="${p.id}" title="Forward update">
                <i class="fa-solid fa-share"></i>
                <span>Forward</span>
              </button>
              <button type="button" class="whatsapp-channel-action-chip" data-post-copy="${p.id}" title="Copy Text">
                <i class="fa-regular fa-copy"></i>
                <span>Copy</span>
              </button>
            </div>
          </div>
        `;
      }).join('');

      // Bind Actions Dropdown Toggle
      timeline.querySelectorAll('[data-toggle-actions]').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const postId = btn.getAttribute('data-toggle-actions');
          const dropdown = document.getElementById(`actions_dropdown_${postId}`);
          if (!dropdown) return;
          const isShowing = dropdown.classList.contains('open');

          // Close other open action dropdowns
          timeline.querySelectorAll('.whatsapp-channel-card-actions-dropdown.open').forEach(d => {
            if (d !== dropdown) {
              d.classList.remove('open');
              setTimeout(() => d.style.display = 'none', 200);
            }
          });

          if (isShowing) {
            dropdown.classList.remove('open');
            setTimeout(() => dropdown.style.display = 'none', 200);
          } else {
            dropdown.style.display = 'flex';
            requestAnimationFrame(() => dropdown.classList.add('open'));
          }
        });
      });

      // Bind Reaction Click
      timeline.querySelectorAll('[data-post-react]').forEach(btn => {
        btn.addEventListener('click', () => {
          const postId = btn.getAttribute('data-post-react');
          const post = posts.find(p => p.id === postId);
          if (!post) return;
          post.userReacted = !post.userReacted;
          post.likes = post.userReacted ? (post.likes || 0) + 1 : Math.max(0, (post.likes || 1) - 1);
          this.saveChannels();
          btn.classList.toggle('reacted', post.userReacted);
          const span = btn.querySelector('.react-count');
          if (span) span.textContent = post.likes > 0 ? `(${post.likes})` : 'React';
        });
      });

      // Bind Tip Creator Click
      timeline.querySelectorAll('[data-post-tip]').forEach(btn => {
        btn.addEventListener('click', () => {
          const postId = btn.getAttribute('data-post-tip');
          this.tipChannelCreator(channel.id, postId, 25);
        });
      });

      // Bind Share / Forward Click
      timeline.querySelectorAll('[data-post-share]').forEach(btn => {
        btn.addEventListener('click', () => {
          const postId = btn.getAttribute('data-post-share');
          const post = posts.find(p => p.id === postId);
          if (post) {
            const shareLink = this.getChannelShareLink(channel);
            const shareText = `Check out this update from ${channel.name} on NEXCHAT:\n\n"${post.text || 'Channel Media'}"\n\n${shareLink}`;
            if (navigator.clipboard) {
              navigator.clipboard.writeText(shareText);
              if (window.showNotif) window.showNotif('Update link copied to clipboard', 'success');
            }
          }
        });
      });

      // Bind Copy Text Click
      timeline.querySelectorAll('[data-post-copy]').forEach(btn => {
        btn.addEventListener('click', () => {
          const postId = btn.getAttribute('data-post-copy');
          const post = posts.find(p => p.id === postId);
          if (post && post.text) {
            if (navigator.clipboard) {
              navigator.clipboard.writeText(post.text);
              if (window.showNotif) window.showNotif('Update text copied to clipboard', 'success');
            }
          }
        });
      });

      timeline.scrollTop = timeline.scrollHeight;
    }

    async handleBroadcastPost() {
      if (!this.activeFeedChannelId) return;
      const channel = this.channels.find(c => c.id === this.activeFeedChannelId);
      if (!channel) return;

      if (!this.isChannelAdmin(channel)) {
        if (window.showNotif) window.showNotif('Only channel admins can broadcast updates', 'info');
        return;
      }

      const input = document.getElementById('feedComposerInput');
      const sendBtn = document.getElementById('feedComposerSendBtn');
      const text = input?.value?.trim() || '';
      const rawPendingMedia = this.pendingMediaAttachment || null;

      if (!text && !rawPendingMedia) {
        if (window.showNotif) window.showNotif('Tap & hold to record voice broadcast, or type an update', 'info');
        return;
      }

      if (text && window.fortressGuard) {
        const inspection = window.fortressGuard(text, 'Broadcast Channels');
        if (!inspection.safe) return;
      }

      const user = this.getCurrentUser();
      let media = typeof rawPendingMedia === 'string' ? rawPendingMedia : null;
      let resolvedMediaType = typeof rawPendingMedia === 'string' ? 'image' : null;

      if (sendBtn?.disabled) return;
      if (sendBtn) sendBtn.disabled = true;

      try {
        if (rawPendingMedia && typeof rawPendingMedia === 'object' && rawPendingMedia.file) {
          resolvedMediaType = rawPendingMedia.mediaType === 'video' ? 'video' : 'image';
          if (typeof window.uploadAnyMedia !== 'function') {
            if (resolvedMediaType === 'video') {
              throw new Error('Cloud video uploader is not ready yet. Please retry.');
            }
          } else {
            if (window.showNotif) {
              window.showNotif(resolvedMediaType === 'video' ? 'Uploading broadcast video to cloud...' : 'Uploading broadcast media...', 'info');
            }
            const upRes = await window.uploadAnyMedia(rawPendingMedia.file, {
              folder: 'attachments',
              uid: user?.uid || 'anon',
              timeoutMs: resolvedMediaType === 'video' ? 600000 : 35000
            });
            const uploadedUrl = upRes?.url || upRes?.downloadUrl || '';
            if (!uploadedUrl) {
              throw new Error('Cloud storage did not return a valid media URL.');
            }
            if (resolvedMediaType === 'video' && uploadedUrl.startsWith('data:')) {
              throw new Error('Broadcast video requires cloud storage upload. Please check your connection and retry.');
            }
            media = uploadedUrl;
          }
        }
      } catch (uploadErr) {
        if (window.showNotif) {
          window.showNotif(uploadErr?.message || 'Failed to upload broadcast media. Please retry.', 'error');
        }
        return;
      } finally {
        if (sendBtn) sendBtn.disabled = false;
      }

      const now = new Date();
      const timeStr = this.formatChannelTimestamp(now);

      const newPost = {
        id: 'post_' + Date.now().toString(36),
        authorName: channel.name,
        text: text,
        image: media,
        mediaUrl: media,
        mediaType: resolvedMediaType || (media ? 'image' : 'text'),
        timestamp: timeStr,
        views: '1',
        likes: 0
      };

      if (!channel.posts) channel.posts = [];
      channel.posts.push(newPost);
      channel.lastPostSnippet = text || (newPost.mediaType === 'video' ? 'Video update' : 'Photo update');
      channel.lastPostTime = timeStr;
      this.saveChannels();

      input.value = '';
      this.pendingMediaAttachment = null;
      const icon = document.getElementById('feedActionIcon');
      if (icon) icon.className = 'fa-solid fa-microphone';

      this.renderFeedPosts(channel);
      this.renderChannelsInUpdates();

      if (window.db && window.auth?.currentUser) {
        try {
          const postRef = _getChannelFsRef('channels', channel.id, 'posts', newPost.id);
          if (postRef) {
            postRef.set({
              channelId: channel.id,
              text: newPost.text,
              image: newPost.image || null,
              mediaUrl: newPost.mediaUrl || null,
              mediaType: newPost.mediaType || 'text',
              authorId: user.uid,
              authorName: newPost.authorName,
              views: 1,
              likes: 0,
              createdAt: postRef.timestamp()
            }).catch((err) => { console.warn('[Channels] Broadcast post Firestore write skipped:', err?.message || err); });
          }
        } catch (_) { }
      }
    }

    getChannelShareLink(channel) {
      if (!channel || !channel.id) return 'https://nexchat-47326.web.app/share';
      if (window.NexPublicLinks && typeof window.NexPublicLinks.buildNexPublicLink === 'function') {
        return window.NexPublicLinks.buildNexPublicLink({
          type: 'channel',
          id: channel.id,
          name: channel.name,
          handle: channel.handle,
          description: channel.description,
          privacy: channel.isPublic === false ? 'private' : 'public',
          verified: Boolean(channel.isVerified),
          count: Number(channel.followerCount || 0),
          avatar: channel.avatar || ''
        });
      }
      return `https://nexchat-47326.web.app/share?t=channel&id=${encodeURIComponent(channel.id)}`;
    }

    handleCopyChannelLink() {
      if (!this.activeFeedChannelId) return;
      const channel = this.channels.find(c => c.id === this.activeFeedChannelId);
      if (!channel) return;
      const link = this.getChannelShareLink(channel);
      if (navigator.clipboard) {
        navigator.clipboard.writeText(link).then(() => {
          if (window.showNotif) window.showNotif(`Channel link copied: ${channel.name}`, 'success');
        });
      } else {
        if (window.showNotif) window.showNotif(`Channel link: ${link}`, 'info');
      }
    }

    handleShareChannel() {
      if (!this.activeFeedChannelId) return;
      const channel = this.channels.find(c => c.id === this.activeFeedChannelId);
      if (!channel) return;
      const shareData = {
        title: `${channel.name} on NEXCHAT`,
        text: `Follow the official ${channel.name} broadcast channel for updates!`,
        url: this.getChannelShareLink(channel)
      };
      if (navigator.share) {
        navigator.share(shareData).catch(() => {});
      } else {
        this.handleCopyChannelLink();
      }
    }

    syncChannelInfoPanelContent(channelId) {
      const channel = this.channels.find(c => c.id === (channelId || this.activeFeedChannelId));
      if (!channel) return;

      const nameEl = document.getElementById('channelInfoPanelName');
      const handleEl = document.getElementById('channelInfoPanelHandle');
      const avatarEl = document.getElementById('channelInfoPanelAvatar');
      const followersEl = document.getElementById('channelInfoPanelFollowers');
      const creatorEl = document.getElementById('channelInfoPanelCreator');
      const aboutEl = document.getElementById('feedChannelAboutText');
      const followBtn = document.getElementById('dropdownFollowBtn');
      const followIcon = document.getElementById('dropdownFollowIcon');
      const followText = document.getElementById('dropdownFollowText');

      if (nameEl) nameEl.textContent = channel.name;
      if (handleEl) handleEl.textContent = channel.handle || '@channel.nex';
      if (avatarEl) avatarEl.src = channel.avatar || 'assets/camshot_logo.svg';
      if (followersEl) followersEl.textContent = this.formatFollowerCount(channel.followerCount);
      if (creatorEl) creatorEl.textContent = channel.creatorName || 'Official';
      if (aboutEl) aboutEl.textContent = channel.description || 'Broadcast updates and announcements.';

      const isFollowing = this.followedChannelIds.has(channel.id);
      if (followBtn) followBtn.classList.toggle('following', isFollowing);
      if (followIcon) followIcon.className = isFollowing ? 'fa-solid fa-check' : 'fa-solid fa-plus';
      if (followText) followText.textContent = isFollowing ? 'Following' : 'Follow';

      const user = this.getCurrentUser();
      const currentUid = user?.uid || window.myUID || (typeof auth !== 'undefined' && auth.currentUser ? auth.currentUser.uid : null);
      const isOwner = Boolean(currentUid && (channel.creatorId === currentUid || channel.createdBy === currentUid || channel.creator === currentUid));

      const dropdownTransferBtn = document.getElementById('dropdownTransferOwnershipBtn');
      if (dropdownTransferBtn) {
        dropdownTransferBtn.style.display = isOwner ? 'inline-flex' : 'none';
        dropdownTransferBtn.onclick = () => {
          if (typeof window.openTransferOwnershipModal === 'function') {
            window.openTransferOwnershipModal(channel.id, 'channel');
          }
        };
      }
      const menuTransferBtn = document.getElementById('menuTransferOwnershipBtn');
      if (menuTransferBtn) {
        menuTransferBtn.style.display = isOwner ? 'flex' : 'none';
        menuTransferBtn.onclick = () => {
          const menu = document.getElementById('channelDropdownMenu');
          if (menu) menu.classList.remove('open');
          if (typeof window.openTransferOwnershipModal === 'function') {
            window.openTransferOwnershipModal(channel.id, 'channel');
          }
        };
      }
    }

    toggleChannelInfoPanel(forceState) {
      const panel = document.getElementById('channelInfoDropdownPanel');
      const expandIcon = document.getElementById('channelHeaderExpandIcon');
      if (!panel) return;

      const isCurrentlyOpen = panel.classList.contains('open') && panel.style.display !== 'none';
      const shouldOpen = typeof forceState === 'boolean' ? forceState : !isCurrentlyOpen;

      if (shouldOpen) {
        if (!this.activeFeedChannelId) return;
        this.syncChannelInfoPanelContent(this.activeFeedChannelId);
        panel.hidden = false;
        panel.removeAttribute('hidden');
        panel.inert = false;
        panel.removeAttribute('inert');
        panel.setAttribute('aria-hidden', 'false');
        panel.style.display = 'block';
        requestAnimationFrame(() => panel.classList.add('open'));
        if (expandIcon) expandIcon.style.transform = 'rotate(180deg)';
      } else {
        // Release focus from any descendant inside panel before marking aria-hidden/inert
        try {
          if (document.activeElement && panel.contains(document.activeElement)) {
            document.activeElement.blur();
          }
        } catch (_) {}
        panel.classList.remove('open');
        panel.setAttribute('aria-hidden', 'true');
        panel.hidden = true;
        panel.inert = true;
        panel.setAttribute('inert', '');
        panel.style.display = 'none';
        if (expandIcon) expandIcon.style.transform = '';
      }
    }

    showChannelInfoModal() {
      if (!this.activeFeedChannelId) return;
      this.openChannelProfileModal(this.activeFeedChannelId);
    }

    openChannelProfileModal(channelId) {
      const targetId = channelId || this.activeFeedChannelId;
      if (!targetId) return;
      const modal = document.getElementById('channelProfileModal');
      if (!modal) {
        this.toggleChannelInfoPanel(true);
        return;
      }
      this.syncChannelProfileModal(targetId);
      this.switchChannelProfileTab('info');
      this.loadChannelFollowersDirectory(targetId);
      modal.hidden = false;
      modal.removeAttribute('hidden');
      modal.inert = false;
      modal.removeAttribute('inert');
      modal.setAttribute('aria-hidden', 'false');
      modal.classList.add('open');
      modal.style.setProperty('display', 'flex', 'important');
    }

    closeChannelProfileModal() {
      const modal = document.getElementById('channelProfileModal');
      if (!modal) return;
      try {
        if (document.activeElement && modal.contains(document.activeElement)) {
          document.activeElement.blur();
        }
      } catch (_) {}
      modal.classList.remove('open');
      modal.setAttribute('aria-hidden', 'true');
      modal.hidden = true;
      modal.inert = true;
      modal.setAttribute('inert', '');
      modal.style.display = 'none';
    }

    switchChannelProfileTab(tab = 'info') {
      this.profileTab = tab;
      document.querySelectorAll('[data-channel-profile-tab]').forEach((b) => {
        b.classList.toggle('active', b.getAttribute('data-channel-profile-tab') === tab);
      });
      const pInfo = document.getElementById('channelProfilePaneInfo');
      const pFollowers = document.getElementById('channelProfilePaneFollowers');
      const pSettings = document.getElementById('channelProfilePaneSettings');
      if (pInfo) pInfo.style.display = tab === 'info' ? 'block' : 'none';
      if (pFollowers) pFollowers.style.display = tab === 'followers' ? 'block' : 'none';
      if (pSettings) pSettings.style.display = tab === 'settings' ? 'block' : 'none';
    }

    syncChannelProfileModal(channelId) {
      const channel = this.channels.find(c => c.id === (channelId || this.activeFeedChannelId));
      if (!channel) return;
      const avatarEl = document.getElementById('channelProfileAvatar');
      const nameEl = document.getElementById('channelProfileName');
      const verifiedEl = document.getElementById('channelProfileVerifiedBadge');
      const subEl = document.getElementById('channelProfileSub');
      const aboutEl = document.getElementById('channelProfileAbout');
      const creatorEl = document.getElementById('channelProfileCreator');
      const privLabel = document.getElementById('channelProfilePrivacyLabel');
      const linkEl = document.getElementById('channelProfileLinkText');
      const fBtn = document.getElementById('channelProfileFollowBtn');
      const fIcon = document.getElementById('channelProfileFollowIcon');
      const fText = document.getElementById('channelProfileFollowText');

      if (avatarEl) avatarEl.src = channel.avatar || 'assets/camshot_logo.svg';
      if (nameEl) nameEl.textContent = channel.name || 'Channel';
      if (verifiedEl) verifiedEl.style.display = channel.isVerified ? 'inline-block' : 'none';
      if (subEl) subEl.textContent = `${channel.handle || '@channel.nex'} • ${this.formatFollowerCount(channel.followerCount)}`;
      if (aboutEl) aboutEl.textContent = channel.description || 'Broadcast updates and announcements.';
      if (creatorEl) creatorEl.textContent = channel.creatorName || 'Official';
      const isPublic = channel.isPublic !== false;
      if (privLabel) privLabel.textContent = isPublic ? 'Public Channel' : 'Private Invite-Only';
      if (linkEl) linkEl.textContent = this.getChannelShareLink(channel);

      const isFollowing = this.followedChannelIds.has(channel.id);
      if (fBtn) fBtn.classList.toggle('following', isFollowing);
      if (fIcon) fIcon.className = isFollowing ? 'fa-solid fa-check' : 'fa-solid fa-plus';
      if (fText) fText.textContent = isFollowing ? 'Following' : 'Follow';
      this.syncChannelMuteUI(channel.id);

      const user = this.getCurrentUser();
      const currentUid = user?.uid || window.myUID || (typeof auth !== 'undefined' && auth.currentUser ? auth.currentUser.uid : null);
      const isOwner = Boolean(currentUid && (channel.creatorId === currentUid || channel.createdBy === currentUid || channel.creator === currentUid));

      const ownerControls = document.getElementById('channelProfileOwnerControls');
      const viewerNote = document.getElementById('channelProfileViewerNote');
      const publicToggle = document.getElementById('channelSettingPublicToggle');
      const reactionsToggle = document.getElementById('channelSettingReactionsToggle');
      const nameInput = document.getElementById('channelEditNameInput');
      const handleInput = document.getElementById('channelEditHandleInput');
      const descInput = document.getElementById('channelEditDescInput');

      if (publicToggle) {
        publicToggle.checked = isPublic;
        publicToggle.disabled = !isOwner;
      }
      if (reactionsToggle) {
        reactionsToggle.checked = channel.allowReactions !== false;
      }
      if (ownerControls) ownerControls.style.display = isOwner ? 'block' : 'none';
      if (viewerNote) viewerNote.style.display = isOwner ? 'none' : 'block';
      if (nameInput) nameInput.value = channel.name || '';
      if (handleInput) handleInput.value = channel.handle || '';
      if (descInput) descInput.value = channel.description || '';
      const monToggle = document.getElementById('channelSettingMonetizationToggle');
      const feeInput = document.getElementById('channelSettingVipFeeInput');
      const storeInput = document.getElementById('channelSettingStorefrontInput');
      const earnReadout = document.getElementById('channelOwnerEarningsReadout');
      if (monToggle) monToggle.checked = Boolean(channel.monetizationEnabled);
      if (feeInput) feeInput.value = String(channel.subscriptionFeeTokens || 100);
      if (storeInput) storeInput.value = channel.storefrontUrl || '';
      if (earnReadout) earnReadout.textContent = `${Number(channel.totalRevenueTokens) || 0} TOK Earned`;
    }

    async loadChannelFollowersDirectory(channelId) {
      const channel = this.channels.find(c => c.id === channelId);
      const countLabel = document.getElementById('channelProfileFollowersCountLabel');
      const listEl = document.getElementById('channelProfileFollowersList');
      if (!channel || !listEl) return;

      const user = this.getCurrentUser();
      const followers = [];
      const seenUids = new Set();

      if (channel.creatorId) {
        seenUids.add(channel.creatorId);
        followers.push({
          uid: channel.creatorId,
          name: channel.creatorName || 'Channel Owner',
          avatar: channel.avatar || 'assets/camshot_logo.svg',
          role: 'Owner'
        });
      }

      if (user?.uid && !seenUids.has(user.uid) && this.followedChannelIds.has(channelId)) {
        seenUids.add(user.uid);
        followers.push({
          uid: user.uid,
          name: user.username || 'You',
          avatar: user.avatar || 'assets/camshot_logo.svg',
          role: 'Follower'
        });
      }

      const fs = window.nexFirestore || {};
      const db = fs.db || window.db;
      const colFn = fs.collection || window.collection;
      const getDocsFn = fs.getDocs || window.getDocs;
      if (db && typeof colFn === 'function' && typeof getDocsFn === 'function') {
        try {
          const snap = await getDocsFn(colFn(db, 'channels', channelId, 'subscribers'));
          snap.forEach((d) => {
            if (!seenUids.has(d.id)) {
              seenUids.add(d.id);
              const data = d.data() || {};
              followers.push({
                uid: d.id,
                name: data.username || data.displayName || `Follower ${d.id.slice(0, 6)}`,
                avatar: data.avatarUrl || data.photoURL || 'assets/camshot_logo.svg',
                role: 'Follower'
              });
            }
          });
        } catch (_) {}
      }

      this._activeFollowersDirectory = followers;
      if (countLabel) {
        countLabel.textContent = `${this.formatFollowerCount(Math.max(followers.length, Number(channel.followerCount) || 0))} • ${followers.length} listed`;
      }
      this.filterChannelFollowersList(document.getElementById('channelFollowersSearchInput')?.value || '');
    }

    filterChannelFollowersList(query = '') {
      const listEl = document.getElementById('channelProfileFollowersList');
      if (!listEl) return;
      const items = Array.isArray(this._activeFollowersDirectory) ? this._activeFollowersDirectory : [];
      const q = String(query || '').trim().toLowerCase();
      const filtered = q ? items.filter(f => (f.name || '').toLowerCase().includes(q) || (f.role || '').toLowerCase().includes(q)) : items;

      if (filtered.length === 0) {
        listEl.innerHTML = '<div style="padding:18px;text-align:center;color:#64748b;font-size:12.5px;">No matching followers found.</div>';
        return;
      }

      listEl.innerHTML = filtered.map((f) => {
        const div = document.createElement('div');
        div.textContent = f.name || 'Follower';
        const safeName = div.innerHTML;
        const safeAvatar = (f.avatar || 'assets/camshot_logo.svg').replace(/"/g, '&quot;');
        return `
          <div class="channel-follower-row">
            <div class="channel-follower-left">
              <img src="${safeAvatar}" alt="${safeName}" class="channel-follower-avatar" onerror="this.src='assets/camshot_logo.svg'">
              <div style="min-width:0;">
                <div style="color:#f8fafc;font-size:13px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${safeName}</div>
                <div style="color:#64748b;font-size:11px;">@${(f.uid || 'user').slice(0, 12)}</div>
              </div>
            </div>
            <span class="channel-follower-role">${f.role || 'Follower'}</span>
          </div>
        `;
      }).join('');
    }

    async handleSaveChannelProfileSettings() {
      const channelId = this.activeFeedChannelId;
      const channel = this.channels.find(c => c.id === channelId);
      if (!channel) return;

      const nextName = (document.getElementById('channelEditNameInput')?.value || '').trim();
      let nextHandle = (document.getElementById('channelEditHandleInput')?.value || '').trim();
      const nextDesc = (document.getElementById('channelEditDescInput')?.value || '').trim();
      const isPublic = Boolean(document.getElementById('channelSettingPublicToggle')?.checked);
      const allowReactions = Boolean(document.getElementById('channelSettingReactionsToggle')?.checked);

      if (!nextName) {
        if (window.showNotif) window.showNotif('Channel name cannot be empty', 'error');
        return;
      }
      if (nextHandle && !nextHandle.startsWith('@')) nextHandle = '@' + nextHandle;

      channel.name = nextName;
      channel.handle = nextHandle || channel.handle;
      channel.description = nextDesc;
      channel.isPublic = isPublic;
      channel.allowReactions = allowReactions;
      const monEnabled = Boolean(document.getElementById('channelSettingMonetizationToggle')?.checked);
      const feeParsed = parseInt(document.getElementById('channelSettingVipFeeInput')?.value || '100', 10);
      const nextFee = monEnabled ? Math.max(10, Number.isFinite(feeParsed) ? feeParsed : 100) : 0;
      const nextStoreUrl = (document.getElementById('channelSettingStorefrontInput')?.value || '').trim();
      channel.monetizationEnabled = monEnabled;
      channel.subscriptionFeeTokens = nextFee;
      channel.storefrontUrl = nextStoreUrl;
      this.saveChannels();

      const fsRef = _getChannelFsRef('channels', channel.id);
      if (fsRef) {
        try {
          await fsRef.set({
            name: channel.name,
            handle: channel.handle,
            description: channel.description,
            isPublic: channel.isPublic,
            allowReactions: channel.allowReactions,
            monetizationEnabled: channel.monetizationEnabled,
            subscriptionFeeTokens: channel.subscriptionFeeTokens,
            storefrontUrl: channel.storefrontUrl || null,
            updatedAt: fsRef.timestamp()
          }, { merge: true });
        } catch (_) {}
      }

      this.updateFeedHeader(channel.id);
      this.syncChannelInfoPanelContent(channel.id);
      this.syncChannelProfileModal(channel.id);
      this.renderChannelsInUpdates();
      if (window.showNotif) window.showNotif('Channel settings saved', 'success');
    }

    async handleDeleteActiveChannel() {
      const channelId = this.activeFeedChannelId;
      if (!channelId) return;
      const btn = document.getElementById('channelProfileDeleteBtn');
      if (btn && btn.dataset.confirmDelete !== 'true') {
        btn.dataset.confirmDelete = 'true';
        btn.innerHTML = '<i class="fa-solid fa-triangle-exclamation"></i> Tap Again to Confirm Delete';
        setTimeout(() => {
          if (btn.isConnected) {
            btn.dataset.confirmDelete = 'false';
            btn.innerHTML = '<i class="fa-solid fa-trash"></i> Delete Channel';
          }
        }, 4000);
        return;
      }

      const fsRef = _getChannelFsRef('channels', channelId);
      if (fsRef) {
        try { await fsRef.delete(); } catch (_) {}
      }
      this.channels = this.channels.filter(c => c.id !== channelId);
      this.followedChannelIds.delete(channelId);
      this.saveChannels();
      this.saveFollowed();
      this.closeChannelProfileModal();
      this.closeFeedModal();
      this.renderChannelsInUpdates();
      if (window.showNotif) window.showNotif('Channel deleted', 'info');
    }

    closeFeedModal(opts = {}) {
      this.closeChannelProfileModal();
      this.toggleChannelInfoPanel(false);
      const modal = document.getElementById('channelFeedModal');
      if (modal) {
        modal.classList.remove('open');
        modal.setAttribute('aria-hidden', 'true');
        modal.hidden = true;
        modal.inert = true;
        modal.setAttribute('inert', '');
        modal.style.setProperty('display', 'none', 'important');
      }

      // Restore Updates / previous section and bottom nav cleanly (prevent black screen)
      document.body.classList.remove('channel-route-active');
      const targetSection = this._preChannelSection || 'updates';
      this._preChannelSection = null;
      const bottomNav = document.querySelector('.bottom-nav');
      if (bottomNav) bottomNav.style.removeProperty('display');
      const statusContainer = document.getElementById('statusContainer');
      if (statusContainer) statusContainer.style.removeProperty('display');
      const mainHeader = document.getElementById('mainHeader') || document.querySelector('.top-header') || document.querySelector('.chat-header');
      if (mainHeader) mainHeader.style.removeProperty('display');

      if (opts && opts.skipNav) {
        return;
      }
      if (typeof window.handleNavigation === 'function') {
        try {
          window.handleNavigation(targetSection, { skipPushState: true });
        } catch (navErr) {
          console.warn('[Channels] handleNavigation restore fallback:', navErr);
        }
      } else if (statusContainer) {
        statusContainer.style.setProperty('display', 'flex', 'important');
      }

      const menu = document.getElementById('feedOptionsMenu');
      if (menu) menu.style.display = 'none';

      this.activeFeedChannelId = null;
      this.pendingMediaAttachment = null;

      if (window.history.state && window.history.state.channelRoute) {
        try {
          window.history.replaceState({ ...(window.history.state || {}), channelRoute: false }, '', window.location.pathname + window.location.search);
        } catch (_) {}
      }
    }

    async openChannelById(channelId) {
      if (!channelId) return false;
      let existing = this.channels.find(c => c.id === channelId);
      if (!existing) {
        try {
          const fs = window.nexFirestore || {};
          const db = fs.db || window.db;
          const docFn = fs.doc || window.doc;
          const getDocFn = fs.getDoc || window.getDoc;
          if (db && typeof docFn === 'function' && typeof getDocFn === 'function') {
            const snap = await getDocFn(docFn(db, 'channels', channelId));
            if (snap && snap.exists && snap.exists()) {
              existing = { id: snap.id, ...snap.data(), posts: [] };
              this.channels.push(existing);
            }
          }
        } catch (err) {
          console.warn('[Channels] Remote channel lookup notice:', err);
        }
      }
      if (!existing) {
        if (window.showNotif) window.showNotif('Channel not found or private', 'warning');
        return false;
      }
      this.openChannelFeed(existing.id);
      return true;
    }

  }

  const engine = new BroadcastChannelsEngine();

  window.broadcastChannelsEngine = engine;
  window.toggleChannelInfoPanel = (force) => engine.toggleChannelInfoPanel(force);

    const params = new URLSearchParams(window.location.search);

    const chanModal = params.get('channels_modal');

    if (chanModal === 'explore') {

      setTimeout(() => engine.openModal('explore'), 100);

    } else if (chanModal === 'create') {

      setTimeout(() => engine.openCreateModal(), 100);

    }

  if (document.readyState === 'loading') {

    document.addEventListener('DOMContentLoaded', () => engine.init());

  } else {

    engine.init();

  }

})();


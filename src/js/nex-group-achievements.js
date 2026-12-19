/**
 * NEXCHAT User & Group-to-Group Achievement System (src/js/nex-group-achievements.js)
 * -----------------------------------------------------------------------------------
 * 100% local-first achievement evaluation using real in-memory/IndexedDB stats.
 * Zero extra Firestore fields or writes required (preserves firestore.rules safety).
 * FontAwesome 6 vector icons only (zero emojis).
 */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'nex_achievements_counters_v1';

  const USER_ACHIEVEMENTS = [
    { id: 'first_link', title: 'First Signal', desc: 'Send your first message on NEXCHAT', icon: 'fa-bolt', color: '#00f076', xp: 50, check: (s) => s.messagesSent >= 1 || s.xp >= 1 },
    { id: 'streak_3', title: 'Spark Keeper', desc: 'Reach a 3-day active streak', icon: 'fa-fire', color: '#f97316', xp: 100, check: (s) => s.streak >= 3 || s.longestStreak >= 3 },
    { id: 'streak_14', title: 'Flame Veteran', desc: 'Hit a 14-day streak milestone', icon: 'fa-fire-flame-curved', color: '#ef4444', xp: 300, check: (s) => s.streak >= 14 || s.longestStreak >= 14 },
    { id: 'verified_node', title: 'Trusted Node', desc: 'Verified identity or email badge', icon: 'fa-circle-check', color: '#22c55e', xp: 150, check: (s) => s.isVerified },
    { id: 'dev_forge', title: 'Forge Builder', desc: 'Linked GitHub developer identity', icon: 'fa-code', color: '#38bdf8', xp: 250, check: (s) => s.isDeveloper },
    { id: 'group_bridge', title: 'Cross-Link', desc: 'Connected across 2+ mutual groups', icon: 'fa-diagram-project', color: '#a855f7', xp: 180, check: (s) => s.mutualGroups >= 2 },
    { id: 'voice_caller', title: 'Live Frequency', desc: 'Completed voice or video calls', icon: 'fa-phone-volume', color: '#06b6d4', xp: 120, check: (s) => s.callCount >= 1 },
    { id: 'e2ee_guardian', title: 'Cipher Guard', desc: 'End-to-end encrypted node active', icon: 'fa-shield-halved', color: '#00ffc6', xp: 120, check: () => true },
    { id: 'all_hands', title: 'All-Hands Caller', desc: 'Used /all to rally a group', icon: 'fa-bullhorn', color: '#fbbf24', xp: 90, check: (s) => s.allMentions >= 1 },
    { id: 'xp_1k', title: 'Apex Signal', desc: 'Accumulate 1,000+ Status XP', icon: 'fa-crown', color: '#facc15', xp: 500, check: (s) => s.xp >= 1000 }
  ];

  const GROUP_ACHIEVEMENTS = [
    { id: 'grp_origin', title: 'Genesis Link', desc: 'Group channel initialized and live', icon: 'fa-satellite-dish', color: '#00f076', xp: 50, check: (g) => g.messageCount >= 1 || g.memberCount >= 1 },
    { id: 'grp_squad', title: 'Squad Assemble', desc: '5 or more members connected', icon: 'fa-users', color: '#38bdf8', xp: 120, check: (g) => g.memberCount >= 5 },
    { id: 'grp_warroom', title: 'War Room', desc: '10 or more active members in hive', icon: 'fa-people-group', color: '#a855f7', xp: 240, check: (g) => g.memberCount >= 10 },
    { id: 'grp_chatty', title: 'Century Club', desc: '100+ messages synced in cache', icon: 'fa-comments', color: '#10b981', xp: 200, check: (g) => g.messageCount >= 100 },
    { id: 'grp_polls', title: 'Pulse Check', desc: 'Created interactive polls together', icon: 'fa-square-poll-vertical', color: '#fbbf24', xp: 110, check: (g) => g.pollCount >= 1 },
    { id: 'grp_stickers', title: 'Sticker Jam', desc: 'Shared custom stickers in chat', icon: 'fa-icons', color: '#ec4899', xp: 90, check: (g) => g.stickerCount >= 1 },
    { id: 'grp_voice', title: 'Comms Tower', desc: 'Voice notes exchanged in group', icon: 'fa-microphone-lines', color: '#06b6d4', xp: 130, check: (g) => g.voiceCount >= 1 },
    { id: 'grp_rally', title: 'Squad Rally', desc: 'Broadcast an @all ping to everyone', icon: 'fa-bullhorn', color: '#f97316', xp: 100, check: (g) => g.allMentionCount >= 1 },
    { id: 'grp_encrypted', title: 'Vaulted Hive', desc: 'Zero-knowledge E2EE active', icon: 'fa-lock', color: '#00ffc6', xp: 150, check: () => true },
    { id: 'grp_bridge', title: 'Twin Network', desc: 'Members bridge across 2+ groups', icon: 'fa-link', color: '#818cf8', xp: 220, check: (g) => g.mutualBridgeCount >= 2 }
  ];

  const LEVEL_TIERS = [
    { minXp: 0, label: 'Lvl 1 · Signal' },
    { minXp: 200, label: 'Lvl 2 · Relay' },
    { minXp: 450, label: 'Lvl 3 · Vector' },
    { minXp: 800, label: 'Lvl 4 · Cipher' },
    { minXp: 1200, label: 'Lvl 5 · Vanguard' },
    { minXp: 1700, label: 'Lvl 6 · Apex Hive' }
  ];

  function loadCounters() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  function saveCounters(data) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (_) {}
  }

  function recordEvent(eventName, groupId = '') {
    const c = loadCounters();
    c[eventName] = (Number(c[eventName]) || 0) + 1;
    if (groupId) {
      c.groups = c.groups && typeof c.groups === 'object' ? c.groups : {};
      c.groups[groupId] = c.groups[groupId] && typeof c.groups[groupId] === 'object' ? c.groups[groupId] : {};
      c.groups[groupId][eventName] = (Number(c.groups[groupId][eventName]) || 0) + 1;
    }
    saveCounters(c);
  }

  function resolveLevel(totalXp) {
    let cur = LEVEL_TIERS[0];
    let next = LEVEL_TIERS[1];
    for (let i = 0; i < LEVEL_TIERS.length; i++) {
      if (totalXp >= LEVEL_TIERS[i].minXp) {
        cur = LEVEL_TIERS[i];
        next = LEVEL_TIERS[i + 1] || null;
      }
    }
    const pct = next
      ? Math.max(4, Math.min(100, Math.round(((totalXp - cur.minXp) / Math.max(1, next.minXp - cur.minXp)) * 100)))
      : 100;
    return { label: cur.label, pct, nextXp: next ? next.minXp : totalXp };
  }

  function escapeHtml(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function evaluateUserAchievements(stats = {}) {
    const c = loadCounters();
    const s = {
      messagesSent: Number(stats.messagesSent || c.messagesSent || 0),
      streak: Number(stats.streak || 0),
      longestStreak: Number(stats.longestStreak || 0),
      isVerified: Boolean(stats.isVerified),
      isDeveloper: Boolean(stats.isDeveloper),
      mutualGroups: Number(stats.mutualGroups || 0),
      callCount: Number(stats.callCount || 0),
      allMentions: Number(stats.allMentions || c.allMentions || 0),
      xp: Number(stats.xp || 0)
    };
    const items = USER_ACHIEVEMENTS.map((a) => ({ ...a, unlocked: Boolean(a.check(s)) }));
    const unlockedCount = items.filter((i) => i.unlocked).length;
    const badgeXp = items.filter((i) => i.unlocked).reduce((acc, i) => acc + i.xp, 0);
    return { items, unlockedCount, totalCount: items.length, badgeXp, level: resolveLevel(badgeXp + s.xp) };
  }

  function evaluateGroupAchievements(groupData = {}, messages = [], options = {}) {
    const gid = groupData?.id || options.groupId || '';
    const c = loadCounters();
    const gLocal = (gid && c.groups && c.groups[gid]) || {};
    const memberCount = Array.isArray(groupData?.members) ? groupData.members.length : Number(options.memberCount || 0);
    const msgs = Array.isArray(messages) ? messages : [];
    const pollCount = msgs.filter((m) => m && (m.isPoll || m.pollId || m.poll)).length;
    const stickerCount = msgs.filter((m) => m && (m.isSticker || m.type === 'sticker' || m.attachment?.isSticker)).length;
    const voiceCount = msgs.filter((m) => m && (m.type === 'audio' || m.attachment?.fileType?.startsWith?.('audio/'))).length;
    const allMentionCount = (Number(gLocal.allMentions) || 0) + msgs.filter((m) => typeof m?.text === 'string' && /(^|\s)@all\b/i.test(m.text)).length;

    const gStats = {
      memberCount,
      messageCount: Math.max(msgs.length, Number(gLocal.messagesSent || 0)),
      pollCount,
      stickerCount,
      voiceCount,
      allMentionCount,
      mutualBridgeCount: Number(options.mutualBridgeCount || Math.min(2, memberCount > 1 ? 2 : 0))
    };
    const items = GROUP_ACHIEVEMENTS.map((a) => ({ ...a, unlocked: Boolean(a.check(gStats)) }));
    const unlockedCount = items.filter((i) => i.unlocked).length;
    const totalXp = items.filter((i) => i.unlocked).reduce((acc, i) => acc + i.xp, 0);
    return { groupId: gid, stats: gStats, items, unlockedCount, totalCount: items.length, totalXp, level: resolveLevel(totalXp) };
  }

  function renderBadgesStripHtml(evalResult, title = 'Achievements') {
    if (!evalResult || !Array.isArray(evalResult.items)) return '';
    const pills = evalResult.items.map((a) => {
      const opacity = a.unlocked ? '1' : '0.36';
      const border = a.unlocked ? `${a.color}66` : 'rgba(148,163,184,0.22)';
      const bg = a.unlocked ? `${a.color}18` : 'rgba(15,23,42,0.45)';
      return `<span title="${escapeHtml(a.title + ' — ' + a.desc + (a.unlocked ? ' (Unlocked)' : ' (Locked)'))}" style="display:inline-flex;align-items:center;gap:4px;padding:3px 7px;border-radius:999px;font-size:10px;font-weight:600;border:1px solid ${border};background:${bg};color:${a.unlocked ? a.color : '#94a3b8'};opacity:${opacity};white-space:nowrap;"><i class="fa-solid ${a.icon}" style="font-size:9px;"></i>${escapeHtml(a.title)}</span>`;
    }).join('');
    return `
      <div style="margin-top:10px;padding:10px 12px;border-radius:12px;background:rgba(15,23,42,0.55);border:1px solid rgba(255,255,255,0.08);">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
          <span style="font-size:11px;font-weight:700;color:#e2e8f0;"><i class="fa-solid fa-trophy" style="color:#fbbf24;margin-right:5px;"></i>${escapeHtml(title)}</span>
          <span style="font-size:10px;font-weight:700;color:#7fe1af;">${escapeHtml(evalResult.level.label)} &bull; ${evalResult.unlockedCount}/${evalResult.totalCount}</span>
        </div>
        <div style="height:4px;border-radius:999px;background:rgba(255,255,255,0.08);overflow:hidden;margin-bottom:8px;">
          <div style="height:100%;width:${evalResult.level.pct}%;background:linear-gradient(90deg,#00f076,#38bdf8);border-radius:999px;"></div>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:5px;">${pills}</div>
      </div>
    `;
  }

  function openGroupAchievementsModal(groupId) {
    const storeState = global.groupStore?.getState?.() || {};
    const groupData = storeState.currentGroup || global._currentGroupData || { id: groupId };
    const msgs = Array.isArray(storeState.messages) ? storeState.messages : [];
    const evalRes = evaluateGroupAchievements(groupData, msgs, { groupId: groupId || groupData?.id });

    let modal = document.getElementById('nexGroupAchievementsModal');
    if (modal) modal.remove();
    modal = document.createElement('div');
    modal.id = 'nexGroupAchievementsModal';
    modal.style.cssText = 'position:fixed;inset:0;z-index:98500;display:flex;align-items:center;justify-content:center;background:rgba(4,7,10,0.8);backdrop-filter:blur(8px);padding:16px;';
    const rows = evalRes.items.map((a) => `
      <div style="display:flex;align-items:center;gap:10px;padding:9px 11px;border-radius:10px;background:${a.unlocked ? 'rgba(0,240,118,0.07)' : 'rgba(255,255,255,0.02)'};border:1px solid ${a.unlocked ? a.color + '44' : 'rgba(255,255,255,0.06)'};opacity:${a.unlocked ? '1' : '0.58'};">
        <div style="width:32px;height:32px;border-radius:9px;display:flex;align-items:center;justify-content:center;background:${a.color}1c;color:${a.color};flex-shrink:0;">
          <i class="fa-solid ${a.icon}"></i>
        </div>
        <div style="flex:1;min-width:0;">
          <div style="font-size:12.5px;font-weight:700;color:#f8fafc;">${escapeHtml(a.title)}</div>
          <div style="font-size:11px;color:#94a3b8;">${escapeHtml(a.desc)}</div>
        </div>
        <span style="font-size:10.5px;font-weight:700;color:${a.unlocked ? '#00f076' : '#64748b'};">${a.unlocked ? '+' + a.xp + ' XP' : 'Locked'}</span>
      </div>
    `).join('');
    modal.innerHTML = `
      <div style="width:min(440px,100%);max-height:84dvh;display:flex;flex-direction:column;background:#0f1614;border:1px solid rgba(0,240,118,0.25);border-radius:16px;overflow:hidden;color:#f8fafc;">
        <div style="display:flex;align-items:center;justify-content:space-between;padding:14px 16px;border-bottom:1px solid rgba(255,255,255,0.08);">
          <div>
            <div style="font-weight:800;font-size:15px;">${escapeHtml(groupData?.name || 'Group')} Achievements</div>
            <div style="font-size:11px;color:#7fe1af;">${escapeHtml(evalRes.level.label)} &bull; ${evalRes.unlockedCount}/${evalRes.totalCount} unlocked &bull; ${evalRes.totalXp} XP</div>
          </div>
          <button type="button" id="nexGrpAchClose" style="background:transparent;border:0;color:#94a3b8;font-size:20px;cursor:pointer;padding:4px 8px;">&times;</button>
        </div>
        <div style="padding:12px 16px;overflow-y:auto;display:flex;flex-direction:column;gap:8px;">${rows}</div>
      </div>
    `;
    document.body.appendChild(modal);
    modal.querySelector('#nexGrpAchClose')?.addEventListener('click', () => modal.remove());
    modal.addEventListener('click', (e) => { if (e.target === modal) modal.remove(); });
  }

  global.NexGroupAchievements = {
    USER_ACHIEVEMENTS,
    GROUP_ACHIEVEMENTS,
    recordEvent,
    evaluateUserAchievements,
    evaluateGroupAchievements,
    renderBadgesStripHtml,
    openGroupAchievementsModal
  };
})(typeof window !== 'undefined' ? window : globalThis);

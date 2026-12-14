import { doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc, collection, query, where, serverTimestamp, arrayUnion, arrayRemove, deleteField } from 'https://www.gstatic.com/firebasejs/9.23.0/firebase-firestore.js';

function generateCryptographicInviteCode(len = 16) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  try {
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      const bytes = new Uint8Array(len);
      crypto.getRandomValues(bytes);
      for (let i = 0; i < len; i++) {
        out += chars[bytes[i] % chars.length];
      }
      return out;
    }
  } catch (_) {}
  for (let i = 0; i < len; i++) {
    out += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return out;
}
import { db, auth } from '../../../firebase-config.js';
import { getUserRole, hasPermission, PERMISSIONS } from './group-permissions.js';
import { cacheGroup, getCachedGroup, cacheUserProfile, getCachedUserProfiles } from './group-cache.js';
import { groupStore } from './group-store.js';

const MEMBER_FETCH_BATCH_SIZE = 15;

/**
 * Resolves a group object from in-memory store or Firestore for synchronous permission checks.
 * @param {string} groupId
 * @returns {Promise<Object|null>}
 */
async function resolveGroupForPermission(groupId) {
  if (!groupId) return null;
  const state = groupStore?.getState?.();
  if (state?.currentGroup && (state.currentGroup.id === groupId || state.currentGroupId === groupId)) {
    return state.currentGroup;
  }
  if (typeof window !== 'undefined' && window._currentGroupData && (window._currentGroupData.id === groupId || window._currentGroupId === groupId)) {
    return window._currentGroupData;
  }
  return getGroup(groupId);
}

/**
 * Normalizes a group announcement string across top-level & moderator-editable settings.announcement.
 * @param {Object|null} groupData
 * @returns {string}
 */
export function getGroupAnnouncementText(groupData) {
  if (!groupData || typeof groupData !== 'object') return '';
  if (groupData.settings && typeof groupData.settings.announcement === 'string') {
    return groupData.settings.announcement;
  }
  return typeof groupData.announcement === 'string' ? groupData.announcement : '';
}

/**
 * Normalizes a group topic string across top-level topic, settings.topic, and description.
 * @param {Object|null} groupData
 * @returns {string}
 */
export function getGroupTopicText(groupData) {
  if (!groupData || typeof groupData !== 'object') return '';
  if (groupData.settings && typeof groupData.settings.topic === 'string' && groupData.settings.topic.trim()) {
    return groupData.settings.topic.trim();
  }
  if (typeof groupData.topic === 'string' && groupData.topic.trim()) {
    return groupData.topic.trim();
  }
  return typeof groupData.description === 'string' ? groupData.description.trim() : '';
}

/**
 * Fetches user profiles in bounded parallel batches, consulting IDB cache first.
 * @param {string[]} uids
 * @returns {Promise<Map<string, Object>>}
 */
async function fetchUserProfilesBatched(uids) {
  const uniqueUids = Array.from(new Set((uids || []).filter(Boolean).map(String)));
  const profileMap = new Map();
  if (uniqueUids.length === 0) return profileMap;

  try {
    const cached = await getCachedUserProfiles(uniqueUids);
    if (cached instanceof Map) {
      for (const [uid, prof] of cached.entries()) {
        if (prof) profileMap.set(uid, prof);
      }
    }
  } catch (_) {}

  const missingUids = uniqueUids.filter((uid) => !profileMap.has(uid));
  for (let i = 0; i < missingUids.length; i += MEMBER_FETCH_BATCH_SIZE) {
    const batch = missingUids.slice(i, i + MEMBER_FETCH_BATCH_SIZE);
    await Promise.allSettled(
      batch.map(async (uid) => {
        try {
          const userSnap = await Promise.race([
            getDoc(doc(db, 'users', uid)),
            new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 4000))
          ]);
          if (userSnap && userSnap.exists()) {
            const udata = userSnap.data() || {};
            const verificationBadge = udata.verificationBadge || udata.verificationTier || udata.verifiedTier || ((udata.isVerified || udata.verified || udata.isNexVerified) ? 'TIER_PRO' : null);
            const isVerified = Boolean(udata.isVerified || udata.verified || udata.isNexVerified || (verificationBadge && verificationBadge !== 'NONE'));
            const profile = {
              uid,
              username: udata.username || udata.displayName || udata.name || 'Unknown User',
              displayName: udata.displayName || udata.name || udata.username || 'Unknown User',
              avatar: udata.profilePicUrl || udata.profilePic || udata.photoURL || null,
              bio: udata.bio || udata.about || udata.statusText || '',
              isVerified,
              verificationBadge: (verificationBadge && verificationBadge !== 'NONE') ? verificationBadge : null,
              isDeveloper: !!udata.isDeveloper,
              githubUsername: udata.githubUsername || '',
              githubStats: udata.githubStats || null,
              cyberStreak: Number(udata.cyberStreak ?? udata.streak ?? udata.dailyStreak ?? udata.streakDays ?? udata.currentStreak ?? 0) || 0,
              longestStreak: Number(udata.longestStreak ?? udata.bestStreak ?? udata.maxStreak ?? 0) || 0,
              xp: Number(udata.xp ?? udata.statusXp ?? udata.synergyXp ?? 0) || 0,
              online: udata.online === true,
              lastSeen: udata.lastSeen || null,
              createdAtMs: Number(udata.createdAtMs || (udata.createdAt?.seconds ? udata.createdAt.seconds * 1000 : 0)) || 0
            };
            profileMap.set(uid, profile);
            cacheUserProfile(uid, profile).catch(() => {});
          }
        } catch (_) {}
      })
    );
  }

  return profileMap;
}

/**
 * GroupService - Firestore CRUD operations for group management
 * Handles group creation, member management, role changes, and settings.
 */

// ============ GROUP CRUD ============

/**
 * Create a new group
 * @param {Object} params
 * @param {string} params.name - Group name (1-50 chars)
 * @param {string} params.description - Group description
 * @param {string} params.privacy - 'public' or 'private'
 * @param {string} params.approval - 'auto' or 'admin'
 * @param {string[]} params.memberUids - Initial member UIDs (creator auto-included)
 * @param {string} [params.profilePicUrl] - Group avatar URL
 * @returns {Promise<{ groupId: string, inviteLink: string }>}
 */
export async function createGroup(params) {
  try {
    const currentUser = auth.currentUser;
    if (!currentUser) throw new Error('User must be logged in to create a group');

    // [FORTRESS AI Cloud Defender: Group Service Creation Guard]
    if (window.fortressGuard) {
      if (params.name) {
        const check = window.fortressGuard(params.name, 'Group Service Name');
        if (!check.safe) throw new Error('Group name contains prohibited content: ' + check.threats.join(', '));
      }
      if (params.description) {
        const check = window.fortressGuard(params.description, 'Group Service Description');
        if (!check.safe) throw new Error('Group description contains prohibited content: ' + check.threats.join(', '));
      }
    }

    const uids = new Set(params.memberUids || []);
    uids.add(currentUser.uid); // Ensure creator is included
    const memberArray = Array.from(uids);

    const MAX_GROUP_MEMBERS = 100;
    if (memberArray.length > MAX_GROUP_MEMBERS) {
      throw new Error(`Group member limit exceeded: maximum allowed is ${MAX_GROUP_MEMBERS} members (provided ${memberArray.length})`);
    }

    const inviteCode = generateCryptographicInviteCode(16);

    const groupData = {
      name: params.name,
      description: params.description || '',
      privacy: params.privacy || 'public',
      approval: params.approval || 'auto',
      members: memberArray,
      admins: [currentUser.uid], // Legacy
      moderators: [], // Legacy
      roles: {
        [currentUser.uid]: 'creator'
      },
      creatorId: currentUser.uid,
      profilePic: params.profilePicUrl || null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      inviteCode,
      settings: {
        slowMode: { enabled: false, cooldownSeconds: 30 },
        disappearingMessages: { enabled: false, durationMinutes: 60 },
        pinnedMessages: []
      },
      mutedMembers: {}
    };

    const groupRef = await addDoc(collection(db, 'groups'), groupData);
    const pathname = window.location.pathname.replace(/\/[^/]*$/, '/');
    const isPublicOrigin = /^https?:\/\/(?!localhost\b|127\.0\.0\.1\b)/i.test(window.location.origin || '');
    const shareBase = isPublicOrigin ? `${window.location.origin}${pathname}` : 'https://nex-chat-nine.vercel.app/';
    const inviteLink = `${shareBase}chat.html?joinGroup=${encodeURIComponent(groupRef.id)}&code=${encodeURIComponent(inviteCode)}`;

    try {
      await setDoc(doc(db, 'groupInvites', inviteCode), {
        groupId: groupRef.id,
        inviteCode,
        name: String(params.name || 'Group').slice(0, 128),
        description: String(params.description || '').slice(0, 500),
        profilePic: params.profilePicUrl || null,
        privacy: params.privacy || 'public',
        approval: params.approval || 'auto',
        memberCount: memberArray.length,
        createdBy: currentUser.uid,
        updatedAt: serverTimestamp()
      });
    } catch (invErr) {
      console.warn('[GROUP SERVICE] Invite lookup doc notice:', invErr);
    }

    return { groupId: groupRef.id, inviteLink, inviteCode };
  } catch (error) {
    console.error('Error creating group:', error);
    throw error;
  }
}

/**
 * Get full group data from Firestore (with cache fallback)
 * @param {string} groupId
 * @returns {Promise<Object|null>}
 */
export async function getGroup(groupId) {
  try {
    const groupRef = doc(db, 'groups', groupId);
    const groupSnap = await getDoc(groupRef);

    if (groupSnap.exists()) {
      const groupData = { id: groupSnap.id, ...groupSnap.data() };
      cacheGroup(groupData).catch(() => {});
      return groupData;
    }

    const cached = await getCachedGroup(groupId);
    if (cached) return cached;

    return null;
  } catch (error) {
    console.error(`Error fetching group ${groupId}:`, error);
    const cached = await getCachedGroup(groupId);
    if (cached) return cached;
    throw error;
  }
}

/**
 * Update group metadata (name, description, icon)
 * Only admins can do this.
 * @param {string} groupId
 * @param {Object} updates - { name?, description?, profilePic?, privacy? }
 * @returns {Promise<void>}
 */
export async function updateGroupInfo(groupId, updates) {
  try {
    const currentUser = auth.currentUser;
    if (!currentUser) throw new Error('Not authenticated');

    const groupData = await resolveGroupForPermission(groupId);
    const hasPerm = hasPermission(groupData, currentUser.uid, PERMISSIONS.MANAGE_SETTINGS);
    if (!hasPerm) throw new Error('Insufficient permissions to update group info');

    // [FORTRESS AI Cloud Defender: Update Group Info Guard]
    if (window.fortressGuard) {
      if (updates.name) {
        const check = window.fortressGuard(updates.name, 'Group Update Name');
        if (!check.safe) throw new Error('Group name contains prohibited content: ' + check.threats.join(', '));
      }
      if (updates.description) {
        const check = window.fortressGuard(updates.description, 'Group Update Description');
        if (!check.safe) throw new Error('Group description contains prohibited content: ' + check.threats.join(', '));
      }
      if (updates.topic) {
        const check = window.fortressGuard(updates.topic, 'Group Update Topic');
        if (!check.safe) throw new Error('Group topic contains prohibited content: ' + check.threats.join(', '));
      }
    }

    const groupRef = doc(db, 'groups', groupId);
    await updateDoc(groupRef, {
      ...updates,
      updatedAt: serverTimestamp()
    });
  } catch (error) {
    console.error('Error updating group info:', error);
    throw error;
  }
}

/**
 * Update group pinned announcement (Creator, Admin, or Moderator).
 * Moderators write to settings.announcement per firestore.rules:1465-1467;
 * Creator/Admin write both announcement and settings.announcement.
 * @param {string} groupId
 * @param {string} announcementText
 * @returns {Promise<string>} Normalized announcement string
 */
export async function setGroupAnnouncement(groupId, announcementText = '') {
  const currentUser = auth.currentUser;
  if (!currentUser) throw new Error('Not authenticated');
  if (!groupId) throw new Error('Group ID is required');

  const groupData = await resolveGroupForPermission(groupId);
  if (!groupData) throw new Error('Group not found');

  const role = getUserRole(groupData, currentUser.uid);
  if (role !== 'creator' && role !== 'admin' && role !== 'moderator') {
    throw new Error('Only group creator, admins, or moderators can edit announcements');
  }

  const cleanText = String(announcementText || '').trim().slice(0, 500);
  if (cleanText && window.fortressGuard) {
    const check = window.fortressGuard(cleanText, 'Group Announcement');
    if (!check.safe) throw new Error('Announcement contains prohibited content: ' + check.threats.join(', '));
  }

  const nowMs = Date.now();
  const payload = {
    'settings.announcement': cleanText,
    'settings.announcementBy': currentUser.uid,
    'settings.announcementUpdatedAt': nowMs,
    updatedAt: serverTimestamp()
  };
  if (role === 'creator' || role === 'admin') {
    payload.announcement = cleanText;
    payload.announcementBy = currentUser.uid;
    payload.announcementUpdatedAt = serverTimestamp();
  }

  await updateDoc(doc(db, 'groups', groupId), payload);

  // Optimistic local store + cache sync
  const nextSettings = {
    ...(groupData.settings || {}),
    announcement: cleanText,
    announcementBy: currentUser.uid,
    announcementUpdatedAt: nowMs
  };
  const updatedGroup = {
    ...groupData,
    id: groupId,
    ...(role === 'creator' || role === 'admin' ? { announcement: cleanText, announcementBy: currentUser.uid, announcementUpdatedAt: nowMs } : {}),
    settings: nextSettings
  };
  cacheGroup(updatedGroup).catch(() => {});
  const state = groupStore?.getState?.();
  if (state && state.currentGroupId === groupId) {
    groupStore.setState({ currentGroup: updatedGroup });
  }
  return cleanText;
}

/**
 * Update group topic string (Creator, Admin, or Moderator).
 * @param {string} groupId
 * @param {string} topicText
 * @returns {Promise<string>}
 */
export async function setGroupTopic(groupId, topicText = '') {
  const currentUser = auth.currentUser;
  if (!currentUser) throw new Error('Not authenticated');
  if (!groupId) throw new Error('Group ID is required');

  const groupData = await resolveGroupForPermission(groupId);
  if (!groupData) throw new Error('Group not found');

  const role = getUserRole(groupData, currentUser.uid);
  if (role !== 'creator' && role !== 'admin' && role !== 'moderator') {
    throw new Error('Only group staff can update the topic');
  }

  const cleanTopic = String(topicText || '').trim().slice(0, 200);
  if (cleanTopic && window.fortressGuard) {
    const check = window.fortressGuard(cleanTopic, 'Group Topic');
    if (!check.safe) throw new Error('Group topic contains prohibited content: ' + check.threats.join(', '));
  }

  const payload = {
    'settings.topic': cleanTopic,
    updatedAt: serverTimestamp()
  };
  if (role === 'creator' || role === 'admin') {
    payload.topic = cleanTopic;
  }

  await updateDoc(doc(db, 'groups', groupId), payload);

  const updatedGroup = {
    ...groupData,
    id: groupId,
    ...(role === 'creator' || role === 'admin' ? { topic: cleanTopic } : {}),
    settings: { ...(groupData.settings || {}), topic: cleanTopic }
  };
  cacheGroup(updatedGroup).catch(() => {});
  const state = groupStore?.getState?.();
  if (state && state.currentGroupId === groupId) {
    groupStore.setState({ currentGroup: updatedGroup });
  }
  return cleanTopic;
}

/**
 * Delete a group and all its messages
 * Only creator or superAdmin can do this.
 * @param {string} groupId
 * @returns {Promise<void>}
 */
export async function deleteGroup(groupId) {
  try {
    const currentUser = auth.currentUser;
    if (!currentUser) throw new Error('Not authenticated');

    const groupData = await resolveGroupForPermission(groupId);
    const role = getUserRole(groupData, currentUser.uid);
    if (role !== 'creator' && role !== 'superAdmin') {
      throw new Error('Only the creator can delete the group');
    }

    // Delete group polls
    const pollsQuery = query(collection(db, 'groupPolls'), where('groupId', '==', groupId));
    const pollsSnap = await getDocs(pollsQuery);
    const deletePolls = pollsSnap.docs.map(d => deleteDoc(d.ref));
    await Promise.all(deletePolls);

    // Delete group messages
    const msgsQuery = query(collection(db, 'groupMessages'), where('groupId', '==', groupId));
    const msgsSnap = await getDocs(msgsQuery);
    const deleteMsgs = msgsSnap.docs.map(d => deleteDoc(d.ref));
    await Promise.all(deleteMsgs);

    // Delete join requests
    const reqQuery = query(collection(db, 'joinRequests'), where('groupId', '==', groupId));
    const reqSnap = await getDocs(reqQuery);
    const deleteReqs = reqSnap.docs.map(d => deleteDoc(d.ref));
    await Promise.all(deleteReqs);

    // Finally delete group
    await deleteDoc(doc(db, 'groups', groupId));
  } catch (error) {
    console.error('Error deleting group:', error);
    throw error;
  }
}

// ============ MEMBER MANAGEMENT ============

/**
 * Add members to a group
 * @param {string} groupId
 * @param {string[]} uids - UIDs to add
 * @returns {Promise<void>}
 */
export async function addMembers(groupId, uids) {
  try {
    const currentUser = auth.currentUser;
    if (!currentUser) throw new Error('Not authenticated');

    const groupCheck = await getGroup(groupId);
    const hasPerm = hasPermission(groupCheck, currentUser.uid, PERMISSIONS.MANAGE_MEMBERS);
    if (!hasPerm) throw new Error('Insufficient permissions to add members');

    const existingCount = (groupCheck?.members || []).length;
    const MAX_GROUP_MEMBERS = 100;
    if (existingCount + uids.length > MAX_GROUP_MEMBERS) {
      throw new Error(`Group capacity exceeded: maximum allowed is ${MAX_GROUP_MEMBERS} members (currently ${existingCount}, attempting to add ${uids.length})`);
    }

    const groupRef = doc(db, 'groups', groupId);
    const updates = {
      members: arrayUnion(...uids)
    };

    // Add default role 'member' to new users
    if (groupCheck) {
      for (const uid of uids) {
        if (!groupCheck.roles || !groupCheck.roles[uid]) {
          updates[`roles.${uid}`] = 'member';
        }
      }
    }

    await updateDoc(groupRef, updates);
  } catch (error) {
    console.error('Error adding members:', error);
    throw error;
  }
}

/**
 * Remove a member from a group
 * Moderators can only remove members (not other mods/admins).
 * Admins can remove anyone except creator.
 * @param {string} groupId
 * @param {string} uid - UID to remove
 * @returns {Promise<void>}
 */
export async function removeMember(groupId, uid) {
  try {
    const currentUser = auth.currentUser;
    if (!currentUser) throw new Error('Not authenticated');

    const groupData = await resolveGroupForPermission(groupId);
    const hasPerm = hasPermission(groupData, currentUser.uid, PERMISSIONS.MANAGE_MEMBERS);
    if (!hasPerm) throw new Error('Insufficient permissions to remove members');

    const targetRole = getUserRole(groupData, uid);
    const myRole = getUserRole(groupData, currentUser.uid);

    if (targetRole === 'creator') throw new Error('Cannot remove the creator');
    if (myRole === 'moderator' && (targetRole === 'admin' || targetRole === 'moderator')) {
      throw new Error('Moderators can only remove regular members');
    }

    const groupRef = doc(db, 'groups', groupId);
    const updates = {
      members: arrayRemove(uid),
      admins: arrayRemove(uid),
      moderators: arrayRemove(uid)
    };

    if (typeof deleteField === 'function') {
      try {
        updates[`roles.${uid}`] = deleteField();
        updates[`mutedMembers.${uid}`] = deleteField();
      } catch (err) {
        console.warn('deleteField warning:', err);
      }
    }

    await updateDoc(groupRef, updates);
  } catch (error) {
    console.error('Error removing member:', error);
    throw error;
  }
}

/**
 * Leave a group (self-remove)
 * @param {string} groupId
 * @returns {Promise<void>}
 */
export async function leaveGroup(groupId) {
  try {
    const currentUser = auth.currentUser;
    if (!currentUser) throw new Error('Not authenticated');

    const groupData = await resolveGroupForPermission(groupId);
    const role = getUserRole(groupData, currentUser.uid);
    if (role === 'creator') throw new Error('Creator cannot leave, must delete or transfer group');

    const groupRef = doc(db, 'groups', groupId);
    await updateDoc(groupRef, {
      members: arrayRemove(currentUser.uid),
      admins: arrayRemove(currentUser.uid),
      moderators: arrayRemove(currentUser.uid)
    });
  } catch (error) {
    console.error('Error leaving group:', error);
    throw error;
  }
}

/**
 * Get resolved member list with profiles and roles (batched parallel fetch + cache)
 * @param {string} groupId
 * @returns {Promise<Array<{ uid, username, avatar, role, roleLabel, roleBadgeColor }>>}
 */
export async function getGroupMembers(groupId) {
  try {
    const group = await getGroup(groupId);
    if (!group) throw new Error('Group not found');

    const memberIds = Array.from(new Set((group.members || []).filter(Boolean)));
    if (memberIds.length === 0) return [];

    const roleLabels = {
      creator: { label: 'Creator', color: '#ff4d4d' },
      admin: { label: 'Admin', color: '#ff9900' },
      moderator: { label: 'Moderator', color: '#3399ff' },
      member: { label: 'Member', color: '#888888' }
    };

    const profiles = await fetchUserProfilesBatched(memberIds);

    return memberIds.map((uid) => {
      const profile = profiles.get(String(uid));
      const role = getUserRole(group, uid);
      const rInfo = roleLabels[role] || roleLabels['member'];
      return {
        uid,
        username: profile?.username || profile?.displayName || 'Unknown User',
        avatar: profile?.avatar || null,
        role,
        roleLabel: rInfo.label,
        roleBadgeColor: rInfo.color
      };
    });
  } catch (error) {
    console.error('Error getting group members:', error);
    throw error;
  }
}

// ============ ROLE MANAGEMENT ============

/**
 * Promote a member to moderator
 * Only admins can do this.
 * @param {string} groupId
 * @param {string} uid
 * @returns {Promise<void>}
 */
export async function promoteToModerator(groupId, uid) {
  try {
    const currentUser = auth.currentUser;
    if (!currentUser) throw new Error('Not authenticated');

    const groupData = await resolveGroupForPermission(groupId);
    const hasPerm = hasPermission(groupData, currentUser.uid, PERMISSIONS.MANAGE_ROLES);
    if (!hasPerm) throw new Error('Insufficient permissions to manage roles');

    const groupRef = doc(db, 'groups', groupId);
    const updates = {
      moderators: arrayUnion(uid)
    };
    updates[`roles.${uid}`] = 'moderator';

    await updateDoc(groupRef, updates);
  } catch (error) {
    console.error('Error promoting to moderator:', error);
    throw error;
  }
}

/**
 * Promote a member/moderator to admin
 * Only creator can do this.
 * @param {string} groupId
 * @param {string} uid
 * @returns {Promise<void>}
 */
export async function promoteToAdmin(groupId, uid) {
  try {
    const currentUser = auth.currentUser;
    if (!currentUser) throw new Error('Not authenticated');

    const groupData = await resolveGroupForPermission(groupId);
    const role = getUserRole(groupData, currentUser.uid);
    if (role !== 'creator') throw new Error('Only the creator can promote to admin');

    const groupRef = doc(db, 'groups', groupId);
    const updates = {
      admins: arrayUnion(uid)
    };
    updates[`roles.${uid}`] = 'admin';

    await updateDoc(groupRef, updates);
  } catch (error) {
    console.error('Error promoting to admin:', error);
    throw error;
  }
}

/**
 * Demote an admin/moderator to member
 * Only creator can demote admins. Admins can demote moderators.
 * @param {string} groupId
 * @param {string} uid
 * @returns {Promise<void>}
 */
export async function demoteToMember(groupId, uid) {
  try {
    const currentUser = auth.currentUser;
    if (!currentUser) throw new Error('Not authenticated');

    const groupData = await resolveGroupForPermission(groupId);
    const myRole = getUserRole(groupData, currentUser.uid);
    const targetRole = getUserRole(groupData, uid);

    if (targetRole === 'creator') throw new Error('Cannot demote creator');
    if (targetRole === 'admin' && myRole !== 'creator') throw new Error('Only creator can demote admins');
    if (targetRole === 'moderator' && (myRole !== 'creator' && myRole !== 'admin')) {
      throw new Error('Only creator or admins can demote moderators');
    }

    const groupRef = doc(db, 'groups', groupId);
    const updates = {
      admins: arrayRemove(uid),
      moderators: arrayRemove(uid)
    };
    updates[`roles.${uid}`] = 'member';

    await updateDoc(groupRef, updates);
  } catch (error) {
    console.error('Error demoting to member:', error);
    throw error;
  }
}

// ============ SETTINGS ============

/**
 * Update slow mode settings
 * @param {string} groupId
 * @param {boolean} enabled
 * @param {number} cooldownSeconds - 10 to 300
 * @returns {Promise<void>}
 */
export async function setSlowMode(groupId, enabled, cooldownSeconds = 30) {
  try {
    const currentUser = auth.currentUser;
    if (!currentUser) throw new Error('Not authenticated');

    const groupRef = doc(db, 'groups', groupId);
    const groupDoc = await getDoc(groupRef);
    if (!groupDoc.exists()) throw new Error('Group not found');
    const groupData = groupDoc.data();

    const role = getUserRole(groupData, currentUser.uid);
    if (role !== 'admin' && role !== 'creator') {
      throw new Error('Insufficient permissions to adjust slow mode');
    }

    const sec = enabled ? Math.max(0, Math.min(300, parseInt(cooldownSeconds, 10) || 0)) : 0;

    await updateDoc(groupRef, {
      'settings.slowMode': { enabled: !!enabled && sec > 0, cooldownSeconds: sec },
      slowMode: { enabled: !!enabled && sec > 0, cooldownSeconds: sec },
      slowModeSeconds: sec
    });
  } catch (error) {
    console.error('Error setting slow mode:', error);
    throw error;
  }
}

/**
 * Update disappearing messages settings
 * @param {string} groupId
 * @param {boolean} enabled
 * @param {number} durationMinutes
 * @returns {Promise<void>}
 */
export async function setDisappearingMessages(groupId, enabled, durationMinutes = 60) {
  try {
    const currentUser = auth.currentUser;
    if (!currentUser) throw new Error('Not authenticated');

    const groupRef = doc(db, 'groups', groupId);
    const groupDoc = await getDoc(groupRef);
    if (!groupDoc.exists()) throw new Error('Group not found');
    const groupData = groupDoc.data();

    const role = getUserRole(groupData, currentUser.uid);
    if (role !== 'admin' && role !== 'creator') {
      throw new Error('Insufficient permissions to set disappearing messages');
    }

    const dur = parseInt(durationMinutes, 10) || 60;

    await updateDoc(groupRef, {
      'settings.disappearingMessages': { enabled: !!enabled, durationMinutes: dur },
      disappearingMessages: { enabled: !!enabled, durationMinutes: dur }
    });
  } catch (error) {
    console.error('Error setting disappearing messages:', error);
    throw error;
  }
}

/**
 * Verifies the caller is authenticated and holds admin or owner/creator privileges before privileged updates.
 * @param {string} groupId
 * @param {string} [actionLabel='update group settings']
 * @returns {Promise<{ currentUser: Object, groupData: Object, role: string }>}
 */
async function assertGroupAdminOrOwner(groupId, actionLabel = 'update group settings') {
  const currentUser = auth.currentUser;
  if (!currentUser) throw new Error('Not authenticated');
  if (!groupId) throw new Error('Group ID is required');

  const groupData = await resolveGroupForPermission(groupId);
  if (!groupData) throw new Error('Group not found');

  const role = getUserRole(groupData, currentUser.uid);
  const isCreatorField = groupData.creator === currentUser.uid;
  if (role !== 'admin' && role !== 'creator' && !isCreatorField) {
    throw new Error(`Insufficient permissions to ${actionLabel}`);
  }
  return { currentUser, groupData, role: isCreatorField ? 'creator' : role };
}

/**
 * Update who can send messages
 * @param {string} groupId
 * @param {'all'|'admins'|'verified'} whoCanSend
 */
export async function setGroupWhoCanSend(groupId, whoCanSend = 'all') {
  await assertGroupAdminOrOwner(groupId, 'update who can send messages');
  const groupRef = doc(db, 'groups', groupId);
  await updateDoc(groupRef, {
    whoCanSend: whoCanSend,
    'settings.whoCanSend': whoCanSend
  });
}

/**
 * Update who can add members
 * @param {string} groupId
 * @param {'all'|'admins'} whoCanAdd
 */
export async function setGroupWhoCanAdd(groupId, whoCanAdd = 'all') {
  await assertGroupAdminOrOwner(groupId, 'update who can add members');
  const groupRef = doc(db, 'groups', groupId);
  await updateDoc(groupRef, {
    whoCanAdd: whoCanAdd,
    'settings.whoCanAdd': whoCanAdd
  });
}

/**
 * Update who can edit group info
 * @param {string} groupId
 * @param {'all'|'admins'} whoCanEdit
 */
export async function setGroupWhoCanEdit(groupId, whoCanEdit = 'admins') {
  await assertGroupAdminOrOwner(groupId, 'update who can edit group info');
  const groupRef = doc(db, 'groups', groupId);
  await updateDoc(groupRef, {
    whoCanEdit: whoCanEdit,
    'settings.whoCanEdit': whoCanEdit
  });
}

/**
 * Update Fortress Anti-Spam & Link Shield
 * @param {string} groupId
 * @param {boolean} enabled
 */
export async function setGroupAntiSpam(groupId, enabled = true) {
  await assertGroupAdminOrOwner(groupId, 'update anti-spam settings');
  const groupRef = doc(db, 'groups', groupId);
  await updateDoc(groupRef, {
    antiSpam: !!enabled,
    'settings.antiSpam': !!enabled
  });
}

/**
 * Update member contact privacy (hide numbers)
 * @param {string} groupId
 * @param {boolean} enabled
 */
export async function setGroupContactPrivacy(groupId, enabled = true) {
  await assertGroupAdminOrOwner(groupId, 'update contact privacy settings');
  const groupRef = doc(db, 'groups', groupId);
  await updateDoc(groupRef, {
    hideMemberContacts: !!enabled,
    'settings.hideMemberContacts': !!enabled
  });
}

/**
 * Batch update all advanced group controls
 * @param {string} groupId
 * @param {Object} controls
 */
export async function setGroupAdvancedControls(groupId, controls = {}) {
  await assertGroupAdminOrOwner(groupId, 'update advanced group controls');
  const groupRef = doc(db, 'groups', groupId);
  const updatePayload = {};

  if (typeof controls.slowModeEnabled !== 'undefined' || typeof controls.slowModeSeconds !== 'undefined') {
    const enabled = !!controls.slowModeEnabled;
    const sec = enabled ? Math.max(0, Math.min(300, parseInt(controls.slowModeSeconds, 10) || 0)) : 0;
    updatePayload['settings.slowMode'] = { enabled: enabled && sec > 0, cooldownSeconds: sec };
    updatePayload.slowMode = { enabled: enabled && sec > 0, cooldownSeconds: sec };
    updatePayload.slowModeSeconds = sec;
  }
  if (controls.whoCanSend) {
    updatePayload.whoCanSend = controls.whoCanSend;
    updatePayload['settings.whoCanSend'] = controls.whoCanSend;
  }
  if (controls.whoCanAdd) {
    updatePayload.whoCanAdd = controls.whoCanAdd;
    updatePayload['settings.whoCanAdd'] = controls.whoCanAdd;
  }
  if (controls.whoCanEdit) {
    updatePayload.whoCanEdit = controls.whoCanEdit;
    updatePayload['settings.whoCanEdit'] = controls.whoCanEdit;
  }
  if (typeof controls.antiSpam !== 'undefined') {
    updatePayload.antiSpam = !!controls.antiSpam;
    updatePayload['settings.antiSpam'] = !!controls.antiSpam;
  }
  if (typeof controls.hideMemberContacts !== 'undefined') {
    updatePayload.hideMemberContacts = !!controls.hideMemberContacts;
    updatePayload['settings.hideMemberContacts'] = !!controls.hideMemberContacts;
  }

  if (Object.keys(updatePayload).length > 0) {
    await updateDoc(groupRef, updatePayload);
  }
}

/**
 * Mute a member
 * @param {string} groupId
 * @param {string} uid
 * @param {number} durationMinutes - How long to mute (0 = indefinite)
 * @returns {Promise<void>}
 */
export async function muteMember(groupId, uid, durationMinutes = 60) {
  try {
    const currentUser = auth.currentUser;
    if (!currentUser) throw new Error('Not authenticated');

    const groupData = await resolveGroupForPermission(groupId);
    const hasPerm = hasPermission(groupData, currentUser.uid, PERMISSIONS.MUTE_MEMBERS);
    if (!hasPerm) throw new Error('Insufficient permissions to mute');

    const targetRole = getUserRole(groupData, uid);
    if (targetRole === 'creator' || targetRole === 'admin') {
      throw new Error('Cannot mute admins or creators');
    }

    const groupRef = doc(db, 'groups', groupId);
    const muteUntil = durationMinutes === 0 ? -1 : Date.now() + (durationMinutes * 60000);
    
    const updates = {};
    updates[`mutedMembers.${uid}`] = muteUntil;
    
    await updateDoc(groupRef, updates);
  } catch (error) {
    console.error('Error muting member:', error);
    throw error;
  }
}

/**
 * Unmute a member
 * @param {string} groupId
 * @param {string} uid
 * @returns {Promise<void>}
 */
export async function unmuteMember(groupId, uid) {
  try {
    const currentUser = auth.currentUser;
    if (!currentUser) throw new Error('Not authenticated');

    const groupData = await resolveGroupForPermission(groupId);
    const hasPerm = hasPermission(groupData, currentUser.uid, PERMISSIONS.MUTE_MEMBERS);
    if (!hasPerm) throw new Error('Insufficient permissions to unmute');

    const groupRef = doc(db, 'groups', groupId);
    
    // Removing the mute field - simpler to set to 0 instead of using deleteField if we don't import it
    const updates = {};
    updates[`mutedMembers.${uid}`] = 0; // 0 means not muted
    
    await updateDoc(groupRef, updates);
  } catch (error) {
    console.error('Error unmuting member:', error);
    throw error;
  }
}

/**
 * Check if a member is currently muted
 * @param {string} groupId
 * @param {string} uid
 * @returns {Promise<boolean>}
 */
export async function isMemberMuted(groupId, uid) {
  try {
    const group = await getGroup(groupId);
    if (!group || !group.mutedMembers || group.mutedMembers[uid] === undefined) {
      return false;
    }
    
    const muteUntil = group.mutedMembers[uid];
    if (muteUntil === 0) return false;
    if (muteUntil === -1) return true; // Indefinite
    
    return Date.now() < muteUntil;
  } catch (error) {
    console.error('Error checking mute status:', error);
    return false;
  }
}

// ============ JOIN REQUESTS ============

/**
 * Submit a join request for a private group
 * @param {string} groupId
 * @returns {Promise<string>} Request document ID
 */
export async function submitJoinRequest(groupId) {
  try {
    const currentUser = auth.currentUser;
    if (!currentUser) throw new Error('Not authenticated');

    // Check if already requested
    const q = query(
      collection(db, 'joinRequests'), 
      where('groupId', '==', groupId),
      where('userId', '==', currentUser.uid)
    );
    const snap = await getDocs(q);
    if (!snap.empty) throw new Error('Join request already pending');

    const reqRef = await addDoc(collection(db, 'joinRequests'), {
      groupId,
      userId: currentUser.uid,
      requestedAt: serverTimestamp(),
      status: 'pending'
    });
    
    return reqRef.id;
  } catch (error) {
    console.error('Error submitting join request:', error);
    throw error;
  }
}

/**
 * Get pending join requests for a group (batched parallel user lookup)
 * @param {string} groupId
 * @returns {Promise<Array<{ id, userId, username, avatar, requestedAt }>>}
 */
export async function getPendingJoinRequests(groupId) {
  try {
    const currentUser = auth.currentUser;
    if (!currentUser) throw new Error('Not authenticated');

    const groupData = await resolveGroupForPermission(groupId);
    const hasPerm = hasPermission(groupData, currentUser.uid, PERMISSIONS.MANAGE_MEMBERS);
    if (!hasPerm) throw new Error('Insufficient permissions to view requests');

    const q = query(
      collection(db, 'joinRequests'),
      where('groupId', '==', groupId),
      where('status', '==', 'pending')
    );
    const snap = await getDocs(q);

    const requestDocs = snap.docs.map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }));
    const profiles = await fetchUserProfilesBatched(requestDocs.map((d) => d.userId));

    return requestDocs.map((data) => {
      const profile = profiles.get(String(data.userId));
      return {
        id: data.id,
        userId: data.userId,
        username: profile?.username || profile?.displayName || 'Unknown User',
        avatar: profile?.avatar || null,
        requestedAt: data.requestedAt
      };
    });
  } catch (error) {
    console.error('Error getting join requests:', error);
    throw error;
  }
}

/**
 * Accept a join request
 * @param {string} requestId
 * @param {string} groupId
 * @param {string} userId
 * @returns {Promise<void>}
 */
export async function acceptJoinRequest(requestId, groupId, userId) {
  try {
    const currentUser = auth.currentUser;
    if (!currentUser) throw new Error('Not authenticated');

    const groupData = await resolveGroupForPermission(groupId);
    const hasPerm = hasPermission(groupData, currentUser.uid, PERMISSIONS.MANAGE_MEMBERS);
    if (!hasPerm) throw new Error('Insufficient permissions');

    // Add to members
    await addMembers(groupId, [userId]);
    
    // Update request status
    const reqRef = doc(db, 'joinRequests', requestId);
    await updateDoc(reqRef, { status: 'accepted' });
  } catch (error) {
    console.error('Error accepting join request:', error);
    throw error;
  }
}

/**
 * Decline a join request
 * @param {string} requestId
 * @returns {Promise<void>}
 */
export async function declineJoinRequest(requestId) {
  try {
    const reqRef = doc(db, 'joinRequests', requestId);
    const reqSnap = await getDoc(reqRef);
    if (!reqSnap.exists()) throw new Error('Request not found');
    
    const data = reqSnap.data();
    const groupData = await resolveGroupForPermission(data.groupId);
    const hasPerm = hasPermission(groupData, auth.currentUser.uid, PERMISSIONS.MANAGE_MEMBERS);
    if (!hasPerm) throw new Error('Insufficient permissions');
    
    await updateDoc(reqRef, { status: 'declined' });
  } catch (error) {
    console.error('Error declining join request:', error);
    throw error;
  }
}

// ============ PINNED MESSAGES ============

/**
 * Pin a message (max 5)
 * @param {string} groupId
 * @param {string} messageId
 * @returns {Promise<void>}
 */
export async function pinMessage(groupId, messageId) {
  try {
    const currentUser = auth.currentUser;
    if (!currentUser) throw new Error('Not authenticated');

    const group = await getGroup(groupId);
    if (!group) throw new Error('Group not found');

    const hasPerm = hasPermission(group, currentUser.uid, PERMISSIONS.PIN_MESSAGE);
    if (!hasPerm) throw new Error('Insufficient permissions to pin messages');
    
    const pinned = group.settings?.pinnedMessages || [];
    if (pinned.includes(messageId)) return;
    if (pinned.length >= 5) {
      throw new Error('Maximum of 5 pinned messages allowed');
    }

    const groupRef = doc(db, 'groups', groupId);
    await updateDoc(groupRef, {
      'settings.pinnedMessages': arrayUnion(messageId)
    });
  } catch (error) {
    console.error('Error pinning message:', error);
    throw error;
  }
}

/**
 * Unpin a message
 * @param {string} groupId
 * @param {string} messageId
 * @returns {Promise<void>}
 */
export async function unpinMessage(groupId, messageId) {
  try {
    const currentUser = auth.currentUser;
    if (!currentUser) throw new Error('Not authenticated');

    const group = await resolveGroupForPermission(groupId);
    const hasPerm = hasPermission(group, currentUser.uid, PERMISSIONS.PIN_MESSAGE);
    if (!hasPerm) throw new Error('Insufficient permissions to unpin messages');

    const groupRef = doc(db, 'groups', groupId);
    await updateDoc(groupRef, {
      'settings.pinnedMessages': arrayRemove(messageId)
    });
  } catch (error) {
    console.error('Error unpinning message:', error);
    throw error;
  }
}

// ============ INVITE LINK ============

/**
 * Generate or regenerate an invite link for the group
 * Stores invite code on the group document.
 * @param {string} groupId
 * @returns {Promise<string>} The invite link URL
 */
export async function regenerateInviteLink(groupId) {
  try {
    const currentUser = auth.currentUser;
    if (!currentUser) throw new Error('Not authenticated');

    const groupData = await resolveGroupForPermission(groupId);
    const hasPerm = hasPermission(groupData, currentUser.uid, PERMISSIONS.MANAGE_SETTINGS);
    if (!hasPerm) throw new Error('Insufficient permissions to regenerate invite link');

    const oldCode = groupData && typeof groupData.inviteCode === 'string' ? groupData.inviteCode : '';
    const newCode = generateCryptographicInviteCode(16);
    const pathname = window.location.pathname.replace(/\/[^/]*$/, '/');
    const isPublicOrigin = /^https?:\/\/(?!localhost\b|127\.0\.0\.1\b)/i.test(window.location.origin || '');
    const shareBase = isPublicOrigin ? `${window.location.origin}${pathname}` : 'https://nex-chat-nine.vercel.app/';
    const inviteLink = `${shareBase}chat.html?joinGroup=${encodeURIComponent(groupId)}&code=${encodeURIComponent(newCode)}`;

    const groupRef = doc(db, 'groups', groupId);
    await updateDoc(groupRef, {
      inviteCode: newCode
    });

    try {
      if (oldCode && oldCode !== newCode) {
        await deleteDoc(doc(db, 'groupInvites', oldCode)).catch(() => {});
      }
      await setDoc(doc(db, 'groupInvites', newCode), {
        groupId,
        inviteCode: newCode,
        name: String(groupData?.name || 'Group').slice(0, 128),
        description: String(groupData?.description || '').slice(0, 500),
        profilePic: groupData?.profilePic || null,
        privacy: groupData?.privacy || 'public',
        approval: groupData?.approval || 'auto',
        memberCount: Array.isArray(groupData?.members) ? groupData.members.length : 1,
        createdBy: currentUser.uid,
        updatedAt: serverTimestamp()
      });
    } catch (invErr) {
      console.warn('[GROUP SERVICE] Invite lookup doc update notice:', invErr);
    }

    return inviteLink;
  } catch (error) {
    console.error('Error regenerating invite link:', error);
    throw error;
  }
}

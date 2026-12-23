import { auth, db, rtdb } from "./firebase-config.js";
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  onAuthStateChanged,
  signInWithRedirect,
  signInWithCredential,
  getRedirectResult,
  signOut,
  deleteUser,
  GoogleAuthProvider,
  GithubAuthProvider,
  setPersistence,
  indexedDBLocalPersistence,
  browserLocalPersistence,
  browserSessionPersistence
} from "https://www.gstatic.com/firebasejs/9.23.0/firebase-auth.js";

function isNativeCapacitorPlatform() {
  try {
    return typeof window !== 'undefined' && Boolean(window.Capacitor?.isNativePlatform?.());
  } catch (_) {
    return false;
  }
}

function getCapacitorPlugin(name) {
  try {
    return (typeof window !== 'undefined' && window.Capacitor?.Plugins?.[name]) || null;
  } catch (_) {
    return null;
  }
}

async function syncNativeSignOut() {
  try {
    const nativeAuth = getCapacitorPlugin('FirebaseAuthentication');
    if (nativeAuth && typeof nativeAuth.signOut === 'function') {
      await nativeAuth.signOut().catch(() => {});
    }
  } catch (_) {}
}

function isNativeAuthCancelled(error) {
  if (!error) return false;
  const code = String(error?.code || '').trim();
  const msg = String(error?.message || error || '').trim();
  const cancelCodes = new Set([
    'auth/popup-closed-by-user',
    'auth/cancelled-popup-request',
    'auth/user-cancelled',
    'auth/redirect-cancelled-by-user',
    '12501',
    '16',
    'CANCELED',
    'CANCELLED'
  ]);
  if (cancelCodes.has(code)) return true;
  return /\b(cancel(l)?ed|user[_\s-]*cancel(l)?ed|dismissed\s+by\s+user)\b/i.test(msg);
}

async function completeNativeGoogleCredential(nativeResult) {
  const idToken = nativeResult?.credential?.idToken || '';
  if (!idToken) {
    const err = new Error('Google sign-in did not return an ID token. Check Firebase SHA-1 and google-services.json.');
    err.code = 'auth/missing-id-token';
    throw err;
  }
  await setPersistence(auth, indexedDBLocalPersistence).catch(() =>
    setPersistence(auth, browserLocalPersistence).catch(() => {})
  );
  const credential = GoogleAuthProvider.credential(idToken);
  showLoginLoader('Signing you in...', 'Restoring your encrypted chats...');
  const jsCredResult = await signInWithCredential(auth, credential);
  await processGoogleUser(jsCredResult.user, jsCredResult);
  return jsCredResult;
}

async function completeNativeGitHubCredential(nativeResult) {
  const accessToken = nativeResult?.credential?.accessToken || '';
  const ghUsername = nativeResult?.additionalUserInfo?.username || '';
  if (!accessToken) {
    const err = new Error('GitHub sign-in did not return an OAuth access token.');
    err.code = 'auth/missing-oauth-credential';
    throw err;
  }
  await setPersistence(auth, indexedDBLocalPersistence).catch(() =>
    setPersistence(auth, browserLocalPersistence).catch(() => {})
  );
  const credential = GithubAuthProvider.credential(accessToken);
  showLoginLoader('Signing you in...', 'Verifying NEX//FORGE developer session...');
  const jsCredResult = await signInWithCredential(auth, credential);
  await processGitHubUser(jsCredResult.user, jsCredResult, {
    accessToken,
    username: ghUsername
  });
  return jsCredResult;
}

function syncAuthenticatedIdentityCache(uid, meta = {}) {
  if (!uid) return;
  try {
    const prevUid = localStorage.getItem('last_active_chat_uid') || localStorage.getItem('myUID') || localStorage.getItem('auth_uid') || '';
    const isDifferentAccount = Boolean(prevUid && prevUid !== uid);
    if (isDifferentAccount) {
      [
        'myUID', 'myUsername', 'myProfilePic', 'auth_profile_pic', 'auth_avatar',
        'auth_photo', 'profilePic', 'photoURL', 'nex_profile_pic', 'auth_name',
        'auth_username', 'username', 'nex_user_name', 'auth_email',
        'nex_global_drop_avatar', 'nex_global_drop_banner', 'nex_global_drop_banner_pos',
        'nex_global_drop_bio', 'nex_global_drop_location', 'nex_global_drop_links',
        'nex_display_name', 'nex_username', 'selected_chat_id', 'selected_chat_name',
        'selected_chat_pic', 'selected_chat_type', 'active_chat_user',
        'nex_deleted_chats', 'nexchat_linked_session', 'nex_last_uid',
        'user_tokens', 'nex_prev_user_tokens', 'nexchat_user_tokens', 'nex_user_tokens',
        'currentUser'
      ].filter(Boolean).forEach((k) => {
        try { localStorage.removeItem(k); } catch (_) {}
      });
    }
    const sessionObj = {
      uid,
      email: meta.email || localStorage.getItem('auth_email') || '',
      name: meta.name || localStorage.getItem('auth_name') || '',
      username: meta.username || localStorage.getItem('auth_username') || '',
      avatar: meta.avatar || localStorage.getItem('myProfilePic') || '',
      issuedAt: Date.now()
    };
    localStorage.setItem('nexchat_session', JSON.stringify(sessionObj));
    localStorage.setItem('auth_uid', uid);
    localStorage.setItem('myUID', uid);
    localStorage.setItem('last_active_chat_uid', uid);
    if (meta.email !== undefined) localStorage.setItem('auth_email', meta.email || '');
    if (meta.name) {
      localStorage.setItem('auth_name', meta.name);
      localStorage.setItem('myUsername', meta.name);
    }
    if (meta.username) {
      localStorage.setItem('auth_username', meta.username);
      localStorage.setItem('myUsername', meta.username);
    }
    if (meta.avatar) {
      localStorage.setItem('auth_avatar', meta.avatar);
      localStorage.setItem('myProfilePic', meta.avatar);
      localStorage.setItem('auth_profile_pic', meta.avatar);
    }
  } catch (_) {}
}

function rememberLoggedDeviceAccount(user, fallbackEmail = '') {
  if (!user || !user.uid) return;
  try {
    let devId = localStorage.getItem('nex_device_session_id');
    if (!devId) {
      devId = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem('nex_device_session_id', devId);
    }
    const email = user.email || fallbackEmail || '';
    if (email) localStorage.setItem('nex_last_login_email', email);
    const listRaw = localStorage.getItem('nex_remembered_accounts');
    const existing = listRaw ? JSON.parse(listRaw) : [];
    const filtered = Array.isArray(existing) ? existing.filter(a => a && a.uid !== user.uid) : [];
    const entry = {
      uid: user.uid,
      email,
      displayName: user.displayName || email.split('@')[0] || 'User',
      photoURL: user.photoURL || '',
      deviceSessionId: devId,
      lastLoginAt: Date.now()
    };
    localStorage.setItem('nex_remembered_accounts', JSON.stringify([entry, ...filtered].slice(0, 5)));
  } catch (_) {}
}

if (typeof document !== 'undefined') {
  const prefillSavedEmail = () => {
    try {
      const emailEl = document.getElementById('loginEmail');
      const rememberEl = document.getElementById('rememberMe');
      const lastEmail = localStorage.getItem('nex_last_login_email') || localStorage.getItem('auth_email') || '';
      if (emailEl && !emailEl.value && lastEmail && (!rememberEl || rememberEl.checked)) {
        emailEl.value = lastEmail;
      }
    } catch (_) {}
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', prefillSavedEmail);
  } else {
    prefillSavedEmail();
  }
}
import { setDoc, doc, getDoc, updateDoc, collection, query, where, getDocs, serverTimestamp } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-firestore.js";
import { ref, set } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-database.js";

const loginAttempts = new Map();
const registerAttempts = new Map();

function checkRateLimit(identifier, type = 'login', maxAttempts = 5, windowMs = 60000) {
  const now = Date.now();
  const record = (type === 'login' ? loginAttempts : registerAttempts).get(identifier);

  if (!record) {
    (type === 'login' ? loginAttempts : registerAttempts).set(identifier, { count: 1, timestamp: now });
    return { allowed: true };
  }

  if (now - record.timestamp > windowMs) {
    (type === 'login' ? loginAttempts : registerAttempts).set(identifier, { count: 1, timestamp: now });
    return { allowed: true };
  }

  if (record.count >= maxAttempts) {
    return {
      allowed: false,
      message: `Too many attempts. Please try again in ${Math.ceil((windowMs - (now - record.timestamp)) / 1000)} seconds.`
    };
  }

  record.count++;
  return { allowed: true };
}

function validatePassword(password) {
  const errors = [];

  if (!password || password.length < 6) {
    errors.push('at least 6 characters');
  }

  return {
    isValid: errors.length === 0,
    errors: errors
  };
}

const randomStickers = ['logo.jpg'];

function getRandomSticker() {
  return 'logo.jpg';
}

function sanitizeIpKey(ip) {
  if (!ip || ip === 'unknown') return 'unknown_ip';
  return String(ip).trim().replace(/[^a-zA-Z0-9_-]/g, '_');
}

const DISPOSABLE_EMAIL_DOMAINS = new Set([
  'mailinator.com', 'guerrillamail.com', 'guerrillamailblock.com', 'sharklasers.com',
  'tempmail.com', 'temp-mail.org', '10minutemail.com', '10minutemail.net',
  'yopmail.com', 'yopmail.fr', 'trashmail.com', 'throwawaymail.com',
  'dispostable.com', 'getnada.com', 'maildrop.cc', 'mohmal.com',
  'fakeinbox.com', 'mintemail.com', 'tempail.com', 'emailondeck.com'
]);

async function computeIpHash(ip) {
  const input = `nex_signup_v1:${String(ip || 'unknown').trim().toLowerCase()}`;
  try {
    if (globalThis.crypto?.subtle) {
      const buf = new TextEncoder().encode(input);
      const digest = await globalThis.crypto.subtle.digest('SHA-256', buf);
      return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
    }
  } catch (_) {}
  // Deterministic 64-hex fallback when crypto.subtle is unavailable on non-secure origins
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  const parts = [];
  for (let pass = 0; pass < 8; pass++) {
    let h = (h1 ^ (pass * 0x27d4eb2d)) >>> 0;
    for (let i = 0; i < input.length; i++) {
      h ^= input.charCodeAt(i) + ((pass + 1) * 17);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    h2 = (h2 ^ h) >>> 0;
    parts.push(((h ^ h2) >>> 0).toString(16).padStart(8, '0'));
  }
  return parts.join('');
}

function checkGlobalRegisterThrottle() {
  const now = Date.now();
  try {
    const raw = localStorage.getItem('nex_reg_attempt_times_v1');
    const list = Array.isArray(raw ? JSON.parse(raw) : null) ? JSON.parse(raw) : [];
    const recent15m = list.filter(t => typeof t === 'number' && now - t < 15 * 60 * 1000);
    if (recent15m.length > 0 && (now - recent15m[recent15m.length - 1]) < 45 * 1000) {
      const waitSec = Math.ceil((45 * 1000 - (now - recent15m[recent15m.length - 1])) / 1000);
      return { allowed: false, message: `Please wait ${waitSec}s before creating another account.` };
    }
    if (recent15m.length >= 4) {
      return { allowed: false, message: 'Too many registration attempts from this browser. Please wait 15 minutes.' };
    }
    recent15m.push(now);
    localStorage.setItem('nex_reg_attempt_times_v1', JSON.stringify(recent15m.slice(-10)));
  } catch (_) {}
  return { allowed: true };
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function withTimeout(promise, ms, timeoutMessage = 'Operation timed out') {
  let tid = null;
  const timeoutPromise = new Promise((_, reject) => {
    tid = setTimeout(() => reject(new Error(timeoutMessage)), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (tid) clearTimeout(tid);
  });
}

async function fetchJsonWithTimeout(url, timeoutMs = 2200) {
  const controller = new AbortController();
  const tid = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { signal: controller.signal });
    if (!resp.ok) return null;
    return await resp.json().catch(() => null);
  } finally {
    clearTimeout(tid);
  }
}

async function detectIPAndVPN() {
  let ipCandidate = null;
  // 1. Try ipify.org (ultra fast, CORS-safe, high availability worldwide)
  try {
    const d = await fetchJsonWithTimeout('https://api.ipify.org?format=json', 2000);
    if (d?.ip) ipCandidate = d.ip;
  } catch (_) {}

  // 2. Try ipapi.co for rich geolocation & ISP metadata
  try {
    const data = await fetchJsonWithTimeout('https://ipapi.co/json/', 2500);
    if (data && (data.ip || ipCandidate)) {
      return {
        ip: data.ip || ipCandidate || 'unknown',
        country: data.country_name || 'unknown',
        city: data.city || 'unknown',
        isp: data.org || 'unknown',
        isVPN: false,
        latitude: data.latitude || 0,
        longitude: data.longitude || 0,
        timezone: data.timezone || 'UTC'
      };
    }
  } catch (err) {
    console.warn('[AUTH] Geo IP telemetry note:', err.message);
  }

  // 3. Fallback to ipwho.is if ipapi was unavailable or rate-limited
  try {
    const data = await fetchJsonWithTimeout('https://ipwho.is/', 2000);
    if (data?.ip) {
      return {
        ip: data.ip,
        country: data.country || 'unknown',
        city: data.city || 'unknown',
        isp: (data.connection && data.connection.isp) || 'unknown',
        isVPN: false,
        latitude: data.latitude || 0,
        longitude: data.longitude || 0,
        timezone: (data.timezone && data.timezone.id) || 'UTC'
      };
    }
  } catch (_) {}

  // 4. Fallback to BigDataCloud client-ip if earlier IP services failed or returned 429
  if (!ipCandidate) {
    try {
      const bdc = await fetchJsonWithTimeout('https://api.bigdatacloud.net/data/client-ip', 2200);
      if (bdc?.ipString) ipCandidate = bdc.ipString;
    } catch (_) {}
  }

  if (ipCandidate) {
    return {
      ip: ipCandidate,
      country: 'unknown',
      city: 'unknown',
      isp: 'unknown',
      isVPN: false,
      latitude: 0,
      longitude: 0,
      timezone: 'UTC'
    };
  }

  return null;
}

async function resolveAuthoritativeIpAndHash(preFetchedIpInfo = null, email = '') {
  let serverIpHash = null;
  let serverData = null;
  const controller = new AbortController();
  const tid = setTimeout(() => controller.abort(), 2500);
  try {
    const guardResp = await fetch('/api/register-guard', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'preflight', email }),
      signal: controller.signal
    });
    const contentType = guardResp.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      serverData = await guardResp.json().catch(() => null);
      if (serverData?.ipHash && /^[a-f0-9]{64}$/.test(serverData.ipHash)) {
        serverIpHash = serverData.ipHash;
      }
      serverData = { ...(serverData || {}), _status: guardResp.status, _ok: guardResp.ok };
    }
  } catch (_) {
  } finally {
    clearTimeout(tid);
  }

  let ipInfo = preFetchedIpInfo;
  if (!serverIpHash && (!ipInfo || !ipInfo.ip || ipInfo.ip === 'unknown')) {
    try { ipInfo = await detectIPAndVPN(); } catch (_) {}
  }
  const ip = ipInfo?.ip && ipInfo.ip !== 'unknown' ? ipInfo.ip : null;
  const ipHash = serverIpHash || (ip ? await computeIpHash(ip) : null);
  return { ipHash, ipInfo, serverData };
}

function isStrictIpTrackingEnabled() {
  try {
    if (typeof window !== 'undefined' && window.NEX_STRICT_IP_TRACKING === true) return true;
    return localStorage.getItem('nex_strict_ip_tracking') === 'true';
  } catch (_) {
    return false;
  }
}
function getStrictIpMaxAccounts() {
  try {
    const raw = parseInt(localStorage.getItem('nex_strict_ip_max_accounts') || '3', 10);
    if (raw === 1 || raw === 2 || raw === 3) return raw;
  } catch (_) {}
  return 3;
}
if (typeof window !== 'undefined') {
  window.isStrictIpTrackingEnabled = isStrictIpTrackingEnabled;
  window.getStrictIpMaxAccounts = getStrictIpMaxAccounts;
  window.setStrictIpTrackingEnabled = (enabled) => {
    const val = Boolean(enabled);
    try { localStorage.setItem('nex_strict_ip_tracking', val ? 'true' : 'false'); } catch (_) {}
    window.NEX_STRICT_IP_TRACKING = val;
    return val;
  };
  window.setStrictIpMaxAccounts = (maxAccounts) => {
    const clamped = Math.max(1, Math.min(3, parseInt(maxAccounts, 10) || 3));
    try { localStorage.setItem('nex_strict_ip_max_accounts', String(clamped)); } catch (_) {}
    return clamped;
  };
}

async function checkIpRegistrationLimit(ip, email = '', currentUid = '') {
  const emailDomain = String(email || '').toLowerCase().trim().split('@')[1] || '';
  if (emailDomain && DISPOSABLE_EMAIL_DOMAINS.has(emailDomain)) {
    return {
      allowed: false,
      reason: 'Disposable or temporary email domains are blocked for security. Please use a permanent email address.',
      count: 0
    };
  }

  // IP tracking & quota limit are optional and OFF by default
  if (!isStrictIpTrackingEnabled()) {
    return { allowed: true, ipHash: null, count: 0, optionalOff: true };
  }

  // Device-level guard (up to 3 accounts per device/IP)
  const localCount = parseInt(localStorage.getItem('nex_reg_accounts_count') || '0', 10);
  const localUidsRaw = localStorage.getItem('nex_reg_uids') || '';
  const localUids = localUidsRaw ? localUidsRaw.split(',').filter(Boolean) : [];
  if (localCount >= 3 && (!currentUid || (localUids.length && !localUids.includes(currentUid)))) {
    return {
      allowed: false,
      reason: 'Registration limit reached: Maximum 3 accounts per IP/network are permitted on NEXCHAT.',
      count: localCount
    };
  }

  const { ipHash, serverData } = await resolveAuthoritativeIpAndHash(
    ip && ip !== 'unknown' ? { ip } : null,
    email
  );
  if (serverData && (serverData._status === 403 || serverData._status === 429 || serverData.allowed === false)) {
    return {
      allowed: false,
      ipHash,
      reason: serverData.reason || 'Maximum 3 accounts per IP/network are permitted on NEXCHAT.',
      count: Number(serverData.count || 3)
    };
  }

  if (!ipHash) {
    return {
      allowed: false,
      ipHash: null,
      reason: 'Unable to verify network IP address. Please check your connection and try again.',
      count: localCount
    };
  }

  try {
    const quotaRef = doc(db, 'signup_ip_quotas', ipHash);
    const snap = await withTimeout(getDoc(quotaRef), 4500, 'IP check timeout');

    if (snap && snap.exists()) {
      const data = snap.data() || {};
      if (data.blocked === true) {
        return {
          allowed: false,
          ipHash,
          reason: 'Network registration restricted by security policy.',
          count: data.count || 3
        };
      }
      if (data.exempt === true) {
        return { allowed: true, ipHash, count: data.count || 0, exempt: true };
      }
      const existingUids = Array.isArray(data.uids)
        ? data.uids.filter(Boolean)
        : [data.primaryUid, data.lastUid].filter(Boolean);
      const count = Math.max(Number(data.count || 0), existingUids.length);
      const maxAllowed = getStrictIpMaxAccounts();
      if (count >= maxAllowed && (!currentUid || !existingUids.includes(currentUid))) {
        return {
          allowed: false,
          ipHash,
          ownerUid: data.primaryUid || existingUids[0] || '',
          reason: `Duplicate IP Blocked: Maximum ${maxAllowed} account${maxAllowed === 1 ? '' : 's'} can be created per IP address.`,
          count
        };
      }
      return { allowed: true, ipHash, count };
    }
    return { allowed: true, ipHash, count: 0 };
  } catch (err) {
    console.warn('[AUTH] IP quota check failed:', err.message);
    return {
      allowed: false,
      ipHash,
      reason: 'Network IP verification timed out or failed. Please check your connection and try again.',
      count: localCount
    };
  }
}

async function enforceSingleAccountIpSession(user, userData = null) {
  if (!isStrictIpTrackingEnabled() && userData?.strictIpTracking !== true) {
    return { allowed: true, optionalOff: true };
  }
  if (!user || !user.uid) return { allowed: true };
  if (userData?.isSuperAdmin === true || userData?.ipExempt === true) return { allowed: true };
  try {
    const { ipHash } = await resolveAuthoritativeIpAndHash(null, user.email || '');
    if (!ipHash) return { allowed: true };
    const quotaRef = doc(db, 'signup_ip_quotas', ipHash);
    const snap = await withTimeout(getDoc(quotaRef), 3500, 'IP session check timeout').catch(() => null);
    if (snap && snap.exists()) {
      const data = snap.data() || {};
      if (data.exempt === true) return { allowed: true, ipHash };
      if (data.blocked === true) {
        return { allowed: false, ipHash, reason: 'This network/IP is blocked by security policy.' };
      }
      const existingUids = Array.isArray(data.uids)
        ? data.uids.filter(Boolean)
        : [data.primaryUid, data.lastUid].filter(Boolean);
      const count = Math.max(Number(data.count || 0), existingUids.length);
      const maxAllowed = getStrictIpMaxAccounts();
      if (!existingUids.includes(user.uid)) {
        if (count >= maxAllowed) {
          return {
            allowed: false,
            ipHash,
            ownerUid: data.primaryUid || existingUids[0] || '',
            reason: `Automatically logged out: Exceeded limit of ${maxAllowed} account${maxAllowed === 1 ? '' : 's'} per IP address.`
          };
        }
        const nextUids = [...existingUids, user.uid].slice(0, 3);
        await withTimeout(
          updateDoc(quotaRef, {
            count: nextUids.length,
            blocked: false,
            exempt: Boolean(data.exempt),
            uids: nextUids,
            lastUid: user.uid,
            updatedAt: serverTimestamp()
          }),
          3000,
          'IP slot claim timeout'
        ).catch(() => {});
      }
    } else {
      await withTimeout(
        setDoc(quotaRef, {
          count: 1,
          blocked: false,
          exempt: false,
          primaryUid: user.uid,
          lastUid: user.uid,
          uids: [user.uid],
          updatedAt: serverTimestamp()
        }),
        3000,
        'IP claim timeout'
      ).catch(() => {});
      if (userData && !userData.ipHash) {
        await updateDoc(doc(db, 'users', user.uid), { ipHash }).catch(() => {});
      }
    }
    return { allowed: true, ipHash };
  } catch (err) {
    console.warn('[AUTH] enforceSingleAccountIpSession notice:', err?.message || err);
    return { allowed: true };
  }
}

async function recordIpRegistration(ipInfo, uid, email, username, verifiedIpHash = null) {
  if (!isStrictIpTrackingEnabled()) {
    return { ok: true, skipped: true, optionalOff: true };
  }
  const prevLocalUids = (localStorage.getItem('nex_reg_uids') || '').split(',').filter(Boolean);
  if (uid && !prevLocalUids.includes(uid)) prevLocalUids.push(uid);
  localStorage.setItem('nex_reg_uids', prevLocalUids.join(','));
  localStorage.setItem('nex_reg_accounts_count', String(Math.max(1, prevLocalUids.length)));
  if (uid && !localStorage.getItem('nex_reg_primary_uid')) localStorage.setItem('nex_reg_primary_uid', uid);

  const ipHash = verifiedIpHash || (ipInfo?.ip && ipInfo.ip !== 'unknown' ? await computeIpHash(ipInfo.ip) : null);
  if (ipHash) {
    const quotaRef = doc(db, 'signup_ip_quotas', ipHash);
    let snap;
    try {
      snap = await withTimeout(getDoc(quotaRef), 3500, 'IP quota read timeout');
    } catch (firstErr) {
      snap = await withTimeout(getDoc(quotaRef), 3500, firstErr?.message || 'IP quota retry timeout');
    }

    if (snap && !snap.exists()) {
      await withTimeout(
        setDoc(quotaRef, {
          count: 1,
          blocked: false,
          exempt: false,
          primaryUid: uid,
          lastUid: uid,
          uids: uid ? [uid] : [],
          updatedAt: serverTimestamp()
        }),
        3500,
        'IP quota create timeout'
      );
    } else if (snap && snap.exists()) {
      const existing = snap.data() || {};
      const existingUids = Array.isArray(existing.uids)
        ? existing.uids.filter(Boolean)
        : [existing.primaryUid, existing.lastUid].filter(Boolean);
      const currentCount = Math.max(Number(existing.count || 0), existingUids.length);
      if (existing.exempt === true) {
        const nextUids = uid && !existingUids.includes(uid) ? [...existingUids, uid] : existingUids;
        await withTimeout(
          updateDoc(quotaRef, {
            count: currentCount + 1,
            blocked: Boolean(existing.blocked),
            exempt: true,
            uids: nextUids,
            lastUid: uid,
            updatedAt: serverTimestamp()
          }),
          3500,
          'IP quota update timeout'
        );
      } else if (uid && existingUids.includes(uid)) {
        await withTimeout(
          updateDoc(quotaRef, {
            count: Math.max(1, currentCount),
            blocked: Boolean(existing.blocked),
            exempt: false,
            uids: existingUids,
            lastUid: uid,
            updatedAt: serverTimestamp()
          }),
          3500,
          'IP quota refresh timeout'
        );
      } else if (currentCount < getStrictIpMaxAccounts()) {
        const nextUids = uid ? [...existingUids, uid].slice(0, 3) : existingUids;
        await withTimeout(
          updateDoc(quotaRef, {
            count: Math.max(currentCount + 1, nextUids.length),
            blocked: Boolean(existing.blocked),
            exempt: false,
            uids: nextUids,
            lastUid: uid,
            updatedAt: serverTimestamp()
          }),
          3500,
          'IP quota increment timeout'
        );
      } else {
        throw new Error('Duplicate IP Blocked: Maximum 3 accounts per IP address are allowed.');
      }
    }
  }

  // Write-once per-UID security log readable by SuperAdmin
  await setDoc(doc(db, 'ip_registration_logs', uid), {
    uid,
    ipHash: ipHash || '',
    country: ipInfo?.country || 'unknown',
    city: ipInfo?.city || 'unknown',
    isp: ipInfo?.isp || 'unknown',
    createdAt: serverTimestamp()
  }).catch(() => {});

  // Notify server-side guard cleanly if present
  try {
    const token = await auth.currentUser?.getIdToken?.();
    if (token) {
      await fetch('/api/register-guard', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ mode: 'commit', email })
      }).catch(() => {});
    }
  } catch (_) {}

  return { ok: true, ipHash };
}

function showResult(msg, isError = false, allowHtml = false) {
  const errConsole = document.getElementById('error-console');
  if (errConsole) {
    if (msg) {
      errConsole.className = `error-console-banner is-visible ${isError ? 'error' : 'success'}`;
      errConsole.innerHTML = `<i class="fa-solid ${isError ? 'fa-triangle-exclamation' : 'fa-circle-check'}"></i><div class="error-console-text"></div>`;
      const textWrap = errConsole.querySelector('.error-console-text');
      if (textWrap) {
        if (allowHtml) textWrap.innerHTML = msg;
        else textWrap.textContent = String(msg ?? '');
      }
    } else {
      errConsole.className = 'error-console-banner';
      errConsole.innerHTML = '';
    }
  }
  const el = document.getElementById('result');
  if (!el) return;
  if (errConsole) {
    el.style.display = 'none';
    return;
  }
  if (allowHtml) {
    el.innerHTML = msg;
  } else {
    el.textContent = String(msg ?? '');
  }
  el.classList.toggle('error', isError);
  el.classList.toggle('success', !isError);
  el.classList.toggle('result-box', Boolean(msg));
  el.style.display = msg ? 'block' : 'none';
  if (!msg) {
    el.classList.remove('error', 'success', 'result-box');
  }
}

function attachLoginHandler() {
  const loginForm = document.getElementById('loginForm');
  if (!loginForm) return;
  if (loginForm.dataset.authAttached === 'true') return;
  loginForm.dataset.authAttached = 'true';

  loginForm.addEventListener('submit', async e => {
    e.preventDefault();
    const emailInput = document.getElementById('loginEmail');
    const email = (emailInput?.value || '').trim().toLowerCase();
    const pass = document.getElementById('loginPassword')?.value || '';

    if (!email) {
      showResult('Please enter your email address.', true);
      emailInput?.focus();
      return;
    }

    if (!/^[^\s<>()[\]\\,;:"@]+@[^\s<>()[\]\\,;:"@]+\.[^\s<>()[\]\\,;:"@]+$/.test(email)) {
      showResult('Please enter a valid email address (e.g. name@example.com).', true);
      emailInput?.focus();
      return;
    }

    if (!pass) {
      showResult('Please enter your password.', true);
      return;
    }

    const loginRateLimit = checkRateLimit(email, 'login', 5, 900000);
    if (!loginRateLimit.allowed) {
      showResult(`${loginRateLimit.message}`, true);
      return;
    }

    showLoginLoader('Checking credentials...');

    try {
      window._nexRegistrationInProgress = true;
      const rememberEl = document.getElementById('rememberMe');
      const shouldRemember = !rememberEl || rememberEl.checked !== false;
      const targetPersistence = shouldRemember ? indexedDBLocalPersistence : browserSessionPersistence;
      await setPersistence(auth, targetPersistence).catch(() => setPersistence(auth, browserLocalPersistence).catch(() => {}));
      const cred = await signInWithEmailAndPassword(auth, email, pass);
      const userSnap = await getDoc(doc(db, 'users', cred.user.uid)).catch(() => null);
      const existingData = userSnap && userSnap.exists() ? (userSnap.data() || {}) : {};
      const ipSessionCheck = await enforceSingleAccountIpSession(cred.user, existingData);
      if (!ipSessionCheck.allowed) {
        await syncNativeSignOut();
        await signOut(auth).catch(() => {});
        window._nexRegistrationInProgress = false;
        hideLoginLoader();
        showResult(ipSessionCheck.reason || 'Logged out: Only 1 account per IP address is permitted.', true);
        return;
      }

      showResult('Successfully signed in!');

      // Cache session UID cleanly (purging previous account state if switching users)
      try {
        syncAuthenticatedIdentityCache(cred.user.uid, { email });
        if (shouldRemember) {
          rememberLoggedDeviceAccount(cred.user, email);
        }
      } catch (_) { }

      // Update online status in Firestore (with 2s race) and non-blocking RTDB
      try {
        const userRef = doc(db, 'users', cred.user.uid);
        Promise.race([
          setDoc(userRef, { online: true, lastLogin: new Date().toISOString(), ...(ipSessionCheck.ipHash && !existingData.ipHash ? { ipHash: ipSessionCheck.ipHash } : {}) }, { merge: true }),
          new Promise(res => setTimeout(res, 2000))
        ]).catch(() => { });

        // RTDB online update: NEVER AWAIT
        set(ref(rtdb, 'users/' + cred.user.uid + '/online'), true).catch(() => { });
      } catch (statusErr) {
        console.warn('Status update notice:', statusErr);
      }

      // Email ownership is verified natively by Firebase/OAuth providers (no custom OTP required).
      window._nexRegistrationInProgress = false;
      setTimeout(async () => {
        hideLoginLoader();
        await clearCacheAndRedirectToChat('chat.html', true);
      }, 250);
    } catch (err) {
      window._nexRegistrationInProgress = false;
      hideLoginLoader();
      let errorMsg = err.message || 'Login failed. Please verify your credentials.';
      if (err.code === 'auth/wrong-password' || err.code === 'auth/user-not-found' || err.code === 'auth/invalid-credential' || err.code === 'auth/invalid-login-credentials') {
        errorMsg = 'Wrong password or email. Please try again or reset your password.';
      } else if (err.code === 'auth/too-many-requests') {
        errorMsg = 'Too many failed login attempts. Please reset your password or try again later.';
      }
      showResult(`${errorMsg}`, true);
    }
  });
}

function attachRegisterHandler() {
  const registerForm = document.getElementById('registerForm');
  if (!registerForm) return;

  registerForm.addEventListener('submit', async e => {
    e.preventDefault();
    const name = document.getElementById('regName')?.value?.trim() || '';
    const username = document.getElementById('regUsername')?.value?.trim() || '';
    const email = (document.getElementById('regEmail')?.value || '').trim().toLowerCase();
    const pass = document.getElementById('regPassword')?.value || '';
    const passConfirm = document.getElementById('regPasswordConfirm')?.value || '';

    if (!email || !/^[^\s<>()[\]\\,;:"@]+@[^\s<>()[\]\\,;:"@]+\.[^\s<>()[\]\\,;:"@]+$/.test(email)) {
      showResult('Please enter a valid email address.', true);
      document.getElementById('regEmail')?.focus();
      return;
    }

    if (pass !== passConfirm) {
      showResult('Passwords do not match!', true);
      return;
    }

    const passwordValidation = validatePassword(pass);
    if (!passwordValidation.isValid) {
      const errorMsg = `Password must have ${passwordValidation.errors.join(', ')}`;
      showResult(errorMsg, true);
      return;
    }

    if (name.length < 2) {
      showResult('Name must be at least 2 characters!', true);
      return;
    }

    if (username.length < 3) {
      showResult('Username must be at least 3 characters!', true);
      return;
    }

    if (username.length > 20) {
      showResult('Username must be 20 characters or less!', true);
      return;
    }

    const registerRateLimit = checkRateLimit(email, 'register', 5, 3600000);
    if (!registerRateLimit.allowed) {
      showResult(`${registerRateLimit.message}`, true);
      return;
    }

    const globalThrottle = checkGlobalRegisterThrottle();
    if (!globalThrottle.allowed) {
      showResult(`${globalThrottle.message}`, true);
      return;
    }

    try {
      showLoginLoader('Verifying Security Quota...', 'Inspecting network authorization and IP registration limits.');

      // 1. Strict Single-Account-Per-IP Quota Guard
      let detectedIpData = null;
      try {
        detectedIpData = await detectIPAndVPN();
      } catch (_) { }

      const ipLimitCheck = await checkIpRegistrationLimit(detectedIpData ? detectedIpData.ip : null, email);
      if (!ipLimitCheck.allowed || (isStrictIpTrackingEnabled() && !ipLimitCheck.ipHash)) {
        hideLoginLoader();
        showResult(`
          <div style="display:flex; align-items:flex-start; gap:10px; text-align:left;">
            <i class="fa-solid fa-triangle-exclamation" style="color:#ff3366; font-size:18px; margin-top:2px;"></i>
            <div>
              <strong style="color:#ff3366; display:block; margin-bottom:4px;">Duplicate IP Registration Blocked (1 Account / IP)</strong>
              <span>${escapeHtml(ipLimitCheck.reason || 'Only 1 account per IP/network is allowed.')}</span>
            </div>
          </div>
        `, true, true);
        return;
      }

      showLoginLoader('Creating Account...', 'Registering credentials and locking single-IP slot.');
      showResult('Creating your secure NEXCHAT account...', false);

      // Non-blocking persistence initialization
      setPersistence(auth, browserLocalPersistence).catch(() => { });

      window._nexRegistrationInProgress = true;
      const cred = await createUserWithEmailAndPassword(auth, email, pass);
      syncAuthenticatedIdentityCache(cred.user.uid, { email, name, username, isFreshSignup: true });
      console.log('[AUTH] User created in Auth:', cred.user.uid);

      // Record IP registration quota strictly BEFORE writing profile
      try {
        await withTimeout(
          recordIpRegistration(detectedIpData, cred.user.uid, email, username, ipLimitCheck.ipHash),
          4500,
          'IP registration record timed out'
        );
      } catch (rErr) {
        await deleteUser(cred.user).catch(() => {});
        await syncNativeSignOut();
        await signOut(auth).catch(() => {});
        throw new Error(rErr?.message || 'Only 1 account per IP/network is permitted.');
      }

      const selectedAvatarInput = document.getElementById('selectedAvatarData');
      const customAvatar = selectedAvatarInput && selectedAvatarInput.value ? selectedAvatarInput.value : null;
      const randomSticker = getRandomSticker();
      const finalProfilePic = customAvatar || randomSticker;

      showLoginLoader('Configuring Profile...', 'Saving user profile and initializing wallet tokens.');
      showResult('Saving user profile...', false);

      const userData = {
        email,
        name,
        username,
        tokens: 2000,
        createdAt: new Date().toISOString(),
        online: true,
        profilePic: finalProfilePic,
        profilePicUrl: finalProfilePic,
        uid: cred.user.uid,
        emailVerified: false,
        emailVerificationSkipped: false,
        registrationTimestamp: new Date().toISOString(),
        registrationIP: detectedIpData?.ip || 'unknown',
        ipKey: sanitizeIpKey(detectedIpData?.ip),
        ipHash: ipLimitCheck.ipHash
      };

      // 1. Immediately store to localStorage for zero-latency session continuity
      try {
        syncAuthenticatedIdentityCache(cred.user.uid, { email, name, username, avatar: finalProfilePic, isFreshSignup: true });
        localStorage.setItem('currentUser', JSON.stringify(userData));
      } catch (_) { }

      // 2. Save user profile to Firestore with 2.5s safety timeout race (never hang on slow connections)
      try {
        await Promise.race([
          setDoc(doc(db, 'users', cred.user.uid), userData, { merge: true }),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Firestore write timeout')), 2500))
        ]);
        console.log('[AUTH] User profile saved to Firestore:', cred.user.uid);
      } catch (docErr) {
        console.warn('[AUTH] Firestore profile write continuing in background:', docErr.message);
      }

      // 3. Telemetry in background (completely non-blocking)
      (async () => {
        const ipInfo = detectedIpData || await detectIPAndVPN();
        if (!ipInfo) return;
        const securityData = {
          email,
          uid: cred.user.uid,
          registrationIP: ipInfo.ip || 'unknown',
          registrationCountry: ipInfo.country || 'unknown',
          registrationCity: ipInfo.city || 'unknown',
          registrationISP: ipInfo.isp || 'unknown',
          registrationTimestamp: new Date().toISOString(),
          lastLoginIP: ipInfo.ip || 'unknown',
          lastLoginTimestamp: new Date().toISOString(),
          loginAttempts: 0
        };
        try {
          await setDoc(doc(db, 'userSecurity', cred.user.uid), securityData, { merge: true });
        } catch (secErr) {
          console.warn('[AUTH] Security telemetry skipped:', secErr.message);
        }
      })().catch(() => { });

      // 4. Realtime Database sync - STRICTLY NON-BLOCKING! NEVER AWAIT!
      try {
        set(ref(rtdb, 'users/' + cred.user.uid), userData).catch(rtdbErr => {
          console.warn('[AUTH] RTDB sync skipped:', rtdbErr?.message);
        });
      } catch (rtdbErr) {
        console.warn('[AUTH] RTDB set skipped:', rtdbErr?.message);
      }

      // 5. Welcome email via nexchatlab@gmail.com for new registrations
      await dispatchNewUserWelcomeEmail(cred.user, { username, authMethod: 'Email & Password' });

      window._nexRegistrationInProgress = false;
      showLoginLoader('Registration Complete!', 'Redirecting to your workspace...');
      showResult('Successfully registered! Redirecting...', false);
      setTimeout(() => {
        hideLoginLoader();
        window.location.replace('profile-upload.html');
      }, 400);
    } catch (err) {
      window._nexRegistrationInProgress = false;
      hideLoginLoader();
      console.error('[ERROR] Registration error:', err);
      let userFriendlyMessage = err.message || 'Registration failed. Please try again.';
      let allowHtmlMessage = false;

      if (err.code === 'auth/email-already-in-use') {
        userFriendlyMessage = `This email is already registered. <a href="index.html" style="color: #00f3ff; text-decoration: underline; font-weight: 600;">Sign In here &rarr;</a>`;
        allowHtmlMessage = true;
      } else if (err.code === 'auth/invalid-email') {
        userFriendlyMessage = 'Invalid email address. Please check and try again.';
      } else if (err.code === 'auth/weak-password') {
        userFriendlyMessage = 'Password is too weak. Please use at least 6 characters.';
      } else if (err.code === 'auth/operation-not-allowed') {
        userFriendlyMessage = 'Email registration is currently unavailable. Try Google Sign-In.';
      } else if (err.message && err.message.includes('Permission denied')) {
        userFriendlyMessage = 'Account created in authentication, proceeding to profile setup...';
        setTimeout(() => { window.location.replace('profile-upload.html'); }, 1500);
      } else if (err.message && (err.message.includes('offline') || err.message.includes('timeout'))) {
        userFriendlyMessage = 'Network is slow, retrying your profile setup...';
        setTimeout(() => { window.location.replace('profile-upload.html'); }, 1500);
      }

      showResult(userFriendlyMessage, true, allowHtmlMessage);
    }
  });
}

function attachResetHandler() {
  const resetForm = document.getElementById('resetForm');
  if (!resetForm || window.__resetPageCustomHandler) return;

  resetForm.addEventListener('submit', async e => {
    e.preventDefault();
    const email = document.getElementById('resetEmail')?.value?.trim() || '';

    if (!email) {
      showResult('Please enter your email address!', true);
      return;
    }

    showLoginLoader('Sending Recovery Link...', 'Dispatching encrypted instructions to your email.');
    const startTime = Date.now();
    const MIN_PROCESSING_TIME_MS = 800; // Uniform constant-time window

    try {
      await sendPasswordResetEmail(auth, email);
    } catch (err) {
      // Suppress enumeration errors completely to prevent attacker reconnaissance
      console.warn('[AUTH] Password reset notice:', err.code);
    } finally {
      const elapsed = Date.now() - startTime;
      if (elapsed < MIN_PROCESSING_TIME_MS) {
        await new Promise((resolve) => setTimeout(resolve, MIN_PROCESSING_TIME_MS - elapsed));
      }
      hideLoginLoader();
      showResult('If that email exists, we sent a link. Please check your inbox and spam folder.', false);
      const emailField = document.getElementById('resetEmail');
      if (emailField) emailField.value = '';
    }
  });
}

function initializePasswordToggles() {
  const toggles = document.querySelectorAll('.password-toggle');
  toggles.forEach(button => {
    button.addEventListener('click', (e) => {
      e.preventDefault();
      const targetId = button.dataset.target;
      const input = document.getElementById(targetId);
      if (!input) return;
      const isPassword = input.type === 'password';
      input.type = isPassword ? 'text' : 'password';

      const icon = button.querySelector('i');
      if (icon) {
        if (isPassword) {
          icon.classList.remove('fa-eye');
          icon.classList.add('fa-eye-slash');
        } else {
          icon.classList.remove('fa-eye-slash');
          icon.classList.add('fa-eye');
        }
      } else {
        button.textContent = isPassword ? 'Hide' : 'Show';
      }
      button.setAttribute('aria-label', isPassword ? 'Hide password' : 'Show password');
    });
  });
}

function initializeFormHandlers() {
  attachLoginHandler();
  attachRegisterHandler();
  attachResetHandler();
  initializePasswordToggles();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initializeFormHandlers);
} else {
  initializeFormHandlers();
}

let loaderWatchdog = null;
  
const NEX_CINEMATIC_PHRASES = [
  "WHAT IF PRIVACY WAS NOT A PRIVILEGE, BUT ABSOLUTE POWER?",
  "IN A WORLD OF TOTAL SURVEILLANCE, TRUE FREEDOM LIES IN THE ENCLAVE.",
  "BEYOND THE HORIZON // ENTER THE ZERO-KNOWLEDGE FRONTIER.",
  "COMMUNICATION EVOLVED. ZERO TRACE. ABSOLUTE AUTONOMY."
];

let cinematicTypewriterTimer = null;
let currentPhraseIndex = 0;
let currentCharIndex = 0;
let isCinematicActive = false;

function startCinematicTypewriter() {
  const textEl = document.getElementById('quantumTypewriterText');
  if (!textEl) return;

  isCinematicActive = true;
  currentPhraseIndex = 0;
  currentCharIndex = 0;
  textEl.textContent = '';
  updatePhasePills(0);

  function typeNextChar() {
    if (!isCinematicActive) return;

    const phrase = NEX_CINEMATIC_PHRASES[currentPhraseIndex];
    if (currentCharIndex < phrase.length) {
      textEl.textContent += phrase.charAt(currentCharIndex);
      currentCharIndex++;
      cinematicTypewriterTimer = setTimeout(typeNextChar, 25);
    } else {
      updatePhasePills(currentPhraseIndex, true);
      cinematicTypewriterTimer = setTimeout(() => {
        if (!isCinematicActive) return;
        currentPhraseIndex = (currentPhraseIndex + 1) % NEX_CINEMATIC_PHRASES.length;
        currentCharIndex = 0;
        textEl.textContent = '';
        updatePhasePills(currentPhraseIndex);
        typeNextChar();
      }, 550);
    }
  }

  typeNextChar();
}

function updatePhasePills(activeIndex, markPreviousCompleted = false) {
  for (let i = 1; i <= 4; i++) {
    const pill = document.getElementById(`phasePill${i}`);
    if (!pill) continue;
    const pillIndex = i - 1;
    pill.classList.remove('active', 'completed');
    if (pillIndex === activeIndex) {
      pill.classList.add('active');
    } else if (pillIndex < activeIndex || (markPreviousCompleted && pillIndex <= activeIndex)) {
      pill.classList.add('completed');
    }
  }
}

function stopCinematicTypewriter(finalSeal = true) {
  isCinematicActive = false;
  if (cinematicTypewriterTimer) {
    clearTimeout(cinematicTypewriterTimer);
    cinematicTypewriterTimer = null;
  }
  const textEl = document.getElementById('quantumTypewriterText');
  if (textEl && finalSeal) {
    textEl.textContent = "QUANTUM CORE ENGAGED // ACCESS GRANTED";
    updatePhasePills(3, true);
  }
}

function isLightweightIntroMode() {
  try {
    const lowEnd = typeof window.NexLowEndPerf?.isLowEndMode === 'function'
      ? window.NexLowEndPerf.isLowEndMode()
      : (localStorage.getItem('nex_low_end_mode') !== 'false');
    return lowEnd && localStorage.getItem('nex_high_fx_intro') !== 'true';
  } catch (_) {
    return true;
  }
}

function showLoginLoader(message = 'Preparing secure login...', subtext = 'Authenticating your account and loading your workspace.') {
  if (loaderWatchdog) clearTimeout(loaderWatchdog);
  const lightweight = isLightweightIntroMode();
  const overlay = document.getElementById('loginLoaderOverlay');
  if (overlay) {
    overlay.classList.add('active');
    overlay.classList.toggle('lightweight-loader', lightweight);
    const titleEl = overlay.querySelector('.loader-title');
    const textEl = overlay.querySelector('.loader-text');
    if (titleEl) titleEl.textContent = message;
    if (textEl) textEl.textContent = subtext;
  }
  if (lightweight) {
    stopCinematicTypewriter(true);
  } else {
    startCinematicTypewriter();
  }
  document.body.classList.add('login-loading');
  const activeSubmitBtn = document.querySelector('form button[type="submit"]');
  if (activeSubmitBtn) {
    activeSubmitBtn.classList.add('loading');
    activeSubmitBtn.disabled = true;
  }

  // Safety watchdog: auto-hide after 8 seconds so the UI NEVER stays frozen
  loaderWatchdog = setTimeout(() => {
    console.warn('[AUTH] Loader watchdog triggered after 8s - auto-hiding loader');
    hideLoginLoader();
  }, 8000);
}

function hideLoginLoader() {
  stopCinematicTypewriter(false);
  if (loaderWatchdog) {
    clearTimeout(loaderWatchdog);
    loaderWatchdog = null;
  }
  const overlay = document.getElementById('loginLoaderOverlay');
  if (overlay) {
    overlay.classList.remove('active');
    overlay.setAttribute('aria-hidden', 'true');
  }
  document.body.classList.remove('login-loading');
  const submitBtns = document.querySelectorAll('form button[type="submit"]');
  submitBtns.forEach((btn) => {
    btn.classList.remove('loading');
    btn.disabled = false;
  });
}

let _authBackToastTimer = null;
function showAuthBackExitToast(message = 'Press back again to exit') {
  try {
    let toast = document.getElementById('nexAuthBackToast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'nexAuthBackToast';
      toast.setAttribute('role', 'status');
      toast.setAttribute('aria-live', 'polite');
      toast.style.cssText = [
        'position:fixed',
        'left:50%',
        'bottom:max(28px, env(safe-area-inset-bottom, 28px))',
        'transform:translate3d(-50%, 0, 0)',
        'background:rgba(10, 15, 13, 0.94)',
        'color:#f1f5f9',
        'border:1px solid rgba(0, 255, 136, 0.28)',
        'padding:10px 18px',
        'border-radius:999px',
        'font-family:Inter,-apple-system,BlinkMacSystemFont,sans-serif',
        'font-size:13px',
        'font-weight:500',
        'letter-spacing:0.01em',
        'box-shadow:0 8px 24px rgba(0, 0, 0, 0.45)',
        'z-index:2147483000',
        'pointer-events:none',
        'opacity:0',
        'transition:opacity 180ms ease'
      ].join(';');
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.style.opacity = '1';
    if (_authBackToastTimer) clearTimeout(_authBackToastTimer);
    _authBackToastTimer = setTimeout(() => {
      if (toast) toast.style.opacity = '0';
    }, 1800);
  } catch (_) {}
}

function isAuthPagePath() {
  const path = (window.location.pathname || '').toLowerCase();
  if (path.includes('chat.html') || path.endsWith('/chat')) return false;
  return (
    path === '' ||
    path === '/' ||
    path.endsWith('/') ||
    path.endsWith('index.html') ||
    path.includes('login.html') ||
    path.includes('register.html') ||
    path.includes('reset.html')
  );
}

function isRootAuthPagePath() {
  const path = (window.location.pathname || '').toLowerCase();
  return (
    path === '' ||
    path === '/' ||
    path.endsWith('/') ||
    path.endsWith('index.html') ||
    path.includes('login.html')
  );
}

function isLoginLoaderVisible() {
  const overlay = document.getElementById('loginLoaderOverlay');
  if (overlay) {
    if (overlay.classList.contains('active')) return true;
    try {
      const cs = window.getComputedStyle(overlay);
      if (
        cs.display !== 'none' &&
        cs.visibility !== 'hidden' &&
        cs.pointerEvents !== 'none' &&
        parseFloat(cs.opacity || '1') > 0.05
      ) {
        return true;
      }
    } catch (_) {}
  }
  if (document.body?.classList?.contains('login-loading')) return true;
  const docCls = document.documentElement?.classList;
  if (docCls && (docCls.contains('nex-fast-splash-active') || docCls.contains('nex-oauth-redirect-active'))) {
    return true;
  }
  return false;
}

function isFusionIntroVisible() {
  const overlay = document.getElementById('nexshotFusionOverlay');
  if (!overlay || overlay.classList.contains('fusion-completed')) return false;
  try {
    const cs = window.getComputedStyle(overlay);
    return cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity || '1') > 0.05;
  } catch (_) {
    return overlay.style.display !== 'none';
  }
}

let _lastAuthBackTs = 0;
let _lastAuthExitTapTs = 0;
function handleAuthBackButton(event) {
  const now = Date.now();
  if (now - _lastAuthBackTs < 150) return true;
  _lastAuthBackTs = now;

  // 1. Dismiss cinematic intro overlay cleanly if active
  if (isFusionIntroVisible()) {
    if (typeof window.__nexDismissFusionIntro === 'function') {
      window.__nexDismissFusionIntro();
    } else {
      const overlay = document.getElementById('nexshotFusionOverlay');
      if (overlay) {
        overlay.classList.add('fusion-completed');
        overlay.style.display = 'none';
      }
    }
    return true;
  }

  // 2. Cancel/hide active OAuth or form login loader cleanly
  if (isLoginLoaderVisible()) {
    try { localStorage.removeItem('nex_oauth_redirect_pending'); } catch (_) {}
    window._nexRegistrationInProgress = false;
    dismissLaunchSplash();
    hideLoginLoader();
    return true;
  }

  // 3. Navigate back on secondary auth pages (register.html, reset.html)
  const canGoBack = Boolean(event?.canGoBack) || window.history.length > 1;
  if (!isRootAuthPagePath() && canGoBack) {
    window.history.back();
    return true;
  }

  // 4. Double-tap Back within 2s exits smoothly at root auth page
  if (now - _lastAuthExitTapTs < 2000) {
    _lastAuthExitTapTs = 0;
    const appPlugin = getCapacitorPlugin('App');
    if (appPlugin && typeof appPlugin.exitApp === 'function') {
      try { appPlugin.exitApp(); } catch (_) {}
    }
    return true;
  }

  _lastAuthExitTapTs = now;
  showAuthBackExitToast('Press back again to exit');
  return true;
}

function initAuthBackButtonGuard() {
  if (typeof window === 'undefined' || !isAuthPagePath()) return false;
  if (window.__nexAuthBackGuardAttached) return true;
  const appPlugin = getCapacitorPlugin('App');
  if (!appPlugin || typeof appPlugin.addListener !== 'function') return false;

  try {
    appPlugin.addListener('backButton', handleAuthBackButton);
    window.__nexAuthBackGuardAttached = true;
    window.__nexHandleAuthBackButton = handleAuthBackButton;
    return true;
  } catch (err) {
    console.warn('[AUTH] Failed to attach Capacitor backButton listener:', err?.message || err);
    return false;
  }
}

if (typeof window !== 'undefined' && isAuthPagePath()) {
  if (!initAuthBackButtonGuard()) {
    document.addEventListener('deviceready', initAuthBackButtonGuard, { once: true });
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => {
        initAuthBackButtonGuard();
      }, { once: true });
    }
  }
}

// Allow user to dismiss login loader via backdrop click or Escape key
const loginOverlayEl = document.getElementById('loginLoaderOverlay');
if (loginOverlayEl) {
  loginOverlayEl.addEventListener('click', (e) => {
    if (e.target === loginOverlayEl) {
      hideLoginLoader();
    }
  });
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    hideLoginLoader();
  }
});

function buildChatRedirectTarget(baseTarget = 'chat.html') {
  try {
    const params = new URLSearchParams(window.location.search || '');
    const joinGroup = params.get('joinGroup');
    const code = params.get('code');
    if (joinGroup) {
      localStorage.setItem('nex_pending_join_group', JSON.stringify({ groupId: joinGroup, code: code || '', ts: Date.now() }));
      const qs = new URLSearchParams();
      qs.set('joinGroup', joinGroup);
      if (code) qs.set('code', code);
      const sep = baseTarget.includes('?') ? '&' : '?';
      return `${baseTarget}${sep}${qs.toString()}`;
    }
    const storedRaw = localStorage.getItem('nex_pending_join_group');
    if (storedRaw) {
      const stored = JSON.parse(storedRaw);
      if (stored && stored.groupId && (!stored.ts || Date.now() - stored.ts < 3600000)) {
        const qs = new URLSearchParams();
        qs.set('joinGroup', stored.groupId);
        if (stored.code) qs.set('code', stored.code);
        const sep = baseTarget.includes('?') ? '&' : '?';
        return `${baseTarget}${sep}${qs.toString()}`;
      }
    }
  } catch (_) {}
  return baseTarget;
}

async function clearCacheAndRedirectToChat(targetUrl = 'chat.html', forceOnce = false) {
  const resolvedTarget = buildChatRedirectTarget(targetUrl);
  // If already inside chat app page, hydrate in-place without reloading
  if (typeof window.loadChatsFromCache === 'function' && typeof window.loadChatsFromServer === 'function') {
    const activeUid = auth?.currentUser?.uid || localStorage.getItem('auth_uid') || localStorage.getItem('myUID') || '';
    try { await window.loadChatsFromCache(); } catch (_) {}
    if (activeUid) {
      try { window.loadChatsFromServer(activeUid); } catch (_) {}
    }
    return;
  }
  try {
    sessionStorage.setItem('nex_cache_purged_session', 'true');
  } catch (_) {}
  window.location.replace(resolvedTarget);
}

function dismissLaunchSplash() {
  try {
    if (window.__nexLaunchSplashRevealTimer) {
      clearTimeout(window.__nexLaunchSplashRevealTimer);
      window.__nexLaunchSplashRevealTimer = null;
    }
    document.documentElement.classList.remove('nex-fast-splash-active', 'nex-oauth-redirect-active');
  } catch (_) {}
}

function redirectIfOnAuthPage(user) {
  if (!user || !user.uid || window._nexRegistrationInProgress) return;
  try {
    const qs = new URLSearchParams(window.location.search || '');
    if (qs.has('logout') || qs.has('forceLogin') || qs.has('noRedirect') || qs.has('ipDuplicateLogout') || qs.has('sessionExpired')) {
      dismissLaunchSplash();
      return;
    }
  } catch (_) {}
  const path = (window.location.pathname || '').toLowerCase();
  const isAuthPage = path === '' || path === '/' || path.endsWith('/') || path.endsWith('index.html') || path.includes('login.html') || path.includes('register.html');
  if (isAuthPage && !path.includes('profile') && !path.includes('chat') && !path.includes('reset')) {
    try {
      syncAuthenticatedIdentityCache(user.uid, {
        email: user.email || undefined,
        name: user.displayName || undefined
      });
    } catch (_) { }

    const chatTarget = buildChatRedirectTarget('chat.html');
    sessionStorage.setItem('nex_cache_purged_session', 'true');
    window.location.replace(chatTarget);
  }
}

let _redirectHandlingCompleted = false;
let _redirectResultHandledUser = false;
const _redirectResultPromise = (async () => {
  const pendingRaw = (() => { try { return localStorage.getItem('nex_oauth_redirect_pending'); } catch (_) { return null; } })();
  let pendingInfo = null;
  if (pendingRaw) {
    try {
      pendingInfo = JSON.parse(pendingRaw);
      if (!pendingInfo?.ts || (Date.now() - pendingInfo.ts) > 5 * 60 * 1000) {
        pendingInfo = null;
        localStorage.removeItem('nex_oauth_redirect_pending');
      }
    } catch (_) {
      pendingInfo = null;
    }
  }
  const hasAuthReturnParams = (() => {
    try {
      const sp = new URLSearchParams(window.location.search || '');
      return sp.has('code') && sp.has('state');
    } catch (_) {
      return false;
    }
  })();

  if (pendingInfo || hasAuthReturnParams) {
    showLoginLoader('Signing you in...', 'Completing authentication and loading your workspace...');
  }

  try {
    if (isNativeCapacitorPlatform()) {
      const nativeAuth = getCapacitorPlugin('FirebaseAuthentication');
      if (nativeAuth && typeof nativeAuth.getPendingAuthResult === 'function') {
        const pendingNative = await nativeAuth.getPendingAuthResult().catch(() => null);
        if (pendingNative?.credential?.accessToken || pendingNative?.credential?.idToken) {
          _redirectResultHandledUser = true;
          try { localStorage.removeItem('nex_oauth_redirect_pending'); } catch (_) {}
          const nativeProviderId = pendingNative?.credential?.providerId || pendingInfo?.provider || '';
          if (nativeProviderId === 'github.com' || nativeProviderId === 'github') {
            await completeNativeGitHubCredential(pendingNative);
          } else {
            await completeNativeGoogleCredential(pendingNative);
          }
          return pendingNative;
        }
      }
    }

    const result = await getRedirectResult(auth);
    try { localStorage.removeItem('nex_oauth_redirect_pending'); } catch (_) {}
    if (result && result.user) {
      _redirectResultHandledUser = true;
      showLoginLoader('Signing you in...', 'Restoring your encrypted chats...');
      const providerId = result.providerId ||
        result?._tokenResponse?.providerId ||
        pendingInfo?.provider ||
        (result.user.providerData?.some(p => p?.providerId === 'github.com') ? 'github.com' : 'google.com');
      if (providerId === 'github.com' || providerId === 'github') {
        await processGitHubUser(result.user, result);
      } else {
        await processGoogleUser(result.user, result);
      }
      return result;
    }
  } catch (error) {
    try { localStorage.removeItem('nex_oauth_redirect_pending'); } catch (_) {}
    dismissLaunchSplash();
    hideLoginLoader();
    handleOAuthError(error, pendingInfo?.provider === 'github' ? 'GitHub' : 'Google');
    return null;
  } finally {
    _redirectHandlingCompleted = true;
  }

  // If redirect was cancelled cleanly (result === null), hide loader and stay quietly on login page
  if (pendingInfo) {
    dismissLaunchSplash();
    hideLoginLoader();
  }
  return null;
})();

onAuthStateChanged(auth, async (user) => {
  try { await _redirectResultPromise; } catch (_) {}
  if (_redirectResultHandledUser) return;
  if (user) {
    redirectIfOnAuthPage(user);
  } else {
    dismissLaunchSplash();
  }
});

if (auth.currentUser && _redirectHandlingCompleted && !_redirectResultHandledUser) {
  redirectIfOnAuthPage(auth.currentUser);
}

let googleSignInInitialized = false;

async function dispatchNewUserWelcomeEmail(user, { username = '', authMethod = 'Email' } = {}) {
  try {
    const email = String(user?.email || '').trim();
    if (!user?.uid || !email) return;
    const key = `nex_welcome_emailed_${user.uid}`;
    try {
      if (localStorage.getItem(key) === '1') return;
      localStorage.setItem(key, '1');
    } catch (_) {}
    const idToken = await user.getIdToken?.().catch(() => '');
    if (!idToken) return;
    await Promise.race([
      fetch('/api/send-email-alert', {
        method: 'POST',
        keepalive: true,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${idToken}`
        },
        body: JSON.stringify({
          type: 'welcome_account',
          toEmail: email,
          data: {
            username: username || user.displayName || email.split('@')[0],
            authMethod
          }
        })
      }).catch(() => null),
      new Promise((resolve) => setTimeout(resolve, 450))
    ]);
  } catch (_) {}
}

async function syncOAuthUserProfile(user, primaryUserData, extras = {}) {
  let isNewUser = false;
  const syncPromise = (async () => {
    try {
      const userRef = doc(db, 'users', user.uid);
      const userDoc = await getDoc(userRef).catch(() => null);
      const writeOps = [];

      if (!userDoc || !userDoc.exists()) {
        isNewUser = true;
        let detectedIp = null;
        try { detectedIp = await detectIPAndVPN(); } catch (_) {}
        const quota = await checkIpRegistrationLimit(detectedIp?.ip || null, user.email || '', user.uid);
        if (!quota.allowed || (isStrictIpTrackingEnabled() && !quota.ipHash)) {
          throw new Error(quota.reason || 'Duplicate IP Blocked: Only 1 account per IP/network is allowed.');
        }
        if (quota.ipHash) {
          await recordIpRegistration(detectedIp, user.uid, user.email || '', primaryUserData.username || 'User', quota.ipHash);
        }
        const docWithIp = quota.ipHash ? { ...primaryUserData, ipHash: quota.ipHash } : { ...primaryUserData };
        writeOps.push(setDoc(userRef, docWithIp, { merge: true }));
        try {
          writeOps.push(set(ref(rtdb, 'users/' + user.uid), docWithIp).catch(() => {}));
        } catch (_) {}
      } else {
        const existingData = userDoc.data() || {};
        const ipSessionCheck = await enforceSingleAccountIpSession(user, existingData);
        if (!ipSessionCheck.allowed) {
          throw new Error(ipSessionCheck.reason || 'Automatically logged out: Multiple accounts detected on this IP.');
        }
        const updateData = {
          online: true,
          lastLogin: new Date().toISOString(),
          ...(ipSessionCheck.ipHash && !existingData.ipHash ? { ipHash: ipSessionCheck.ipHash } : {}),
          ...(extras.firestoreFields || {})
        };
        writeOps.push(setDoc(userRef, updateData, { merge: true }).catch(() => {}));

        try {
          writeOps.push(set(ref(rtdb, 'users/' + user.uid + '/online'), true).catch(() => {}));
          writeOps.push(set(ref(rtdb, 'users/' + user.uid + '/lastLogin'), Date.now()).catch(() => {}));
          if (extras.rtdbPaths) {
            for (const [subPath, val] of Object.entries(extras.rtdbPaths)) {
              writeOps.push(set(ref(rtdb, `users/${user.uid}/${subPath}`), val).catch(() => {}));
            }
          }
        } catch (_) {}
      }

      await Promise.allSettled(writeOps);
    } catch (syncErr) {
      if (String(syncErr?.message || '').includes('IP') || String(syncErr?.message || '').includes('Duplicate')) {
        throw syncErr;
      }
      console.warn('[AUTH] OAuth cloud sync note:', syncErr);
    }
  })();

  await withTimeout(syncPromise, 6500, 'OAuth cloud sync timeout');
  return { isNewUser };
}

async function processGoogleUser(user, credentialResult) {
  window._nexRegistrationInProgress = true;
  showLoginLoader('Setting up workspace...');

  const baseName = (user.displayName || user.email?.split('@')[0] || 'User')
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(0, 12);
  const randomNum = Math.floor(100 + Math.random() * 900);
  const username = `${baseName || 'User'}${randomNum}`;
  const avatar = user.photoURL || getRandomSticker();

  const primaryUserData = {
    uid: user.uid,
    email: user.email || '',
    name: user.displayName || 'Google User',
    username: username,
    profilePic: avatar,
    profilePicUrl: avatar,
    tokens: 2000,
    emailVerified: Boolean(user.emailVerified),
    emailVerificationSkipped: false,
    createdAt: new Date().toISOString(),
    registrationTimestamp: new Date().toISOString(),
    online: true,
    lastLogin: new Date().toISOString()
  };

  let oauthSyncRes = { isNewUser: false };
  try {
    oauthSyncRes = (await syncOAuthUserProfile(user, primaryUserData)) || { isNewUser: false };
  } catch (ipErr) {
    await syncNativeSignOut();
    await signOut(auth).catch(() => {});
    window._nexRegistrationInProgress = false;
    hideLoginLoader();
    showResult(ipErr.message || 'Blocked: Only 1 account per IP is permitted.', true);
    return;
  }
  if (oauthSyncRes.isNewUser) {
    await dispatchNewUserWelcomeEmail(user, { username, authMethod: 'Google' });
  }

  try {
    syncAuthenticatedIdentityCache(user.uid, {
      email: user.email || '',
      name: user.displayName || 'Google User',
      username,
      avatar
    });
    localStorage.setItem('currentUser', JSON.stringify(primaryUserData));
    rememberLoggedDeviceAccount(user, user.email || '');
  } catch (storageErr) {
    console.warn('[AUTH] Local storage session notice:', storageErr);
  }

  try {
    const credential = GoogleAuthProvider.credentialFromResult(credentialResult);
    if (credential?.accessToken) {
      localStorage.setItem('driveAccessToken', credential.accessToken);
      localStorage.setItem('driveAccessTokenExpiry', String(Date.now() + 55 * 60 * 1000));
    }
  } catch (tokenErr) {
    console.warn('[AUTH] Credential token note:', tokenErr);
  }

  window._nexRegistrationInProgress = false;
  hideLoginLoader();
  showResult('Successfully signed in!', false);
  if (typeof window.loadChatsFromCache === 'function') {
    try { await window.loadChatsFromCache(); } catch (_) {}
  }
  if (typeof window.loadChatsFromServer === 'function') {
    try { window.loadChatsFromServer(user.uid); } catch (_) {}
  }
  await clearCacheAndRedirectToChat('chat.html', true);
}

function handleOAuthError(error, providerLabel = 'Google') {
  hideLoginLoader();
  dismissLaunchSplash();
  if (!error) return;
  const errCode = error?.code || '';
  if (isNativeAuthCancelled(error)) {
    // Stay on login page quietly when user cancels sign-in
    return;
  }

  console.error(`${providerLabel} Sign-in Error:`, error);
  let errorHtml = '';
  let allowHtmlError = true;

  if (errCode === 'auth/unauthorized-domain') {
    const currentHost = escapeHtml(location.hostname || 'this domain');
    errorHtml = `
      <div class="auth-error-detail">
        <strong><i class="fa-solid fa-triangle-exclamation"></i> Domain Unauthorized in Firebase</strong>
        <p style="margin: 6px 0 8px; font-size: 12px; line-height: 1.4;">
          Add <code>${currentHost}</code> (and <code>nexchat-47326.firebaseapp.com</code>) in <b>Firebase Console &gt; Authentication &gt; Settings &gt; Authorized domains</b>.
        </p>
        <div style="display: flex; gap: 8px; flex-wrap: wrap; margin-top: 8px;">
          <a href="https://console.firebase.google.com/project/nexchat-47326/authentication/settings" target="_blank" rel="noopener" class="quick-guest-btn" style="text-decoration: none; display: inline-flex; align-items: center; justify-content: center; background: rgba(0,243,255,0.15); border: 1px solid #00f3ff; color: #00f3ff; padding: 6px 12px; border-radius: 6px; font-size: 11px; font-weight: 700;">
            <i class="fa-solid fa-arrow-up-right-from-square"></i> Open Firebase Console Settings
          </a>
        </div>
      </div>
    `;
  } else if (errCode === 'auth/operation-not-allowed') {
    errorHtml = `
      <div class="auth-error-detail">
        <strong><i class="fa-solid fa-triangle-exclamation"></i> ${escapeHtml(providerLabel)} Sign-In Disabled</strong>
        <p style="margin: 6px 0 8px; font-size: 12px;">
          Enable ${escapeHtml(providerLabel)} in <b>Firebase Console &gt; Authentication &gt; Sign-in method</b>.
        </p>
      </div>
    `;
  } else if (errCode === 'auth/account-exists-with-different-credential') {
    errorHtml = 'An account already exists with this email address using another login method. Please sign in with that method first.';
    allowHtmlError = false;
  } else if (errCode === 'auth/network-request-failed') {
    errorHtml = 'Network connection failed. Please check your internet connection and try again.';
    allowHtmlError = false;
  } else {
    let rawMsg = error?.message || `${providerLabel} sign-in failed. Please try again.`;
    rawMsg = rawMsg.replace(/^Firebase:\s*Error\s*\(([^)]+)\)\.?/i, '$1:').trim();
    errorHtml = `
      <div class="auth-error-detail">
        <strong>${escapeHtml(providerLabel)} Auth Notice (${escapeHtml(errCode || 'Error')})</strong>
        <p style="margin: 4px 0 8px; font-size: 12px;">${escapeHtml(rawMsg)}</p>
      </div>
    `;
  }

  showResult(errorHtml, true, allowHtmlError);
}

async function handleGoogleSignIn() {
  showResult('', false);
  if (isNativeCapacitorPlatform()) {
    const nativeAuth = getCapacitorPlugin('FirebaseAuthentication');
    if (nativeAuth && typeof nativeAuth.signInWithGoogle === 'function') {
      showLoginLoader('Signing you in...', 'Opening Google account chooser...');
      try {
        await syncNativeSignOut();
        let nativeResult;
        try {
          nativeResult = await nativeAuth.signInWithGoogle({ skipNativeAuth: true });
        } catch (cmErr) {
          if (isNativeAuthCancelled(cmErr)) throw cmErr;
          console.warn('[AUTH] Credential Manager fallback to GoogleSignInClient:', cmErr?.message || cmErr);
          nativeResult = await nativeAuth.signInWithGoogle({
            skipNativeAuth: true,
            useCredentialManager: false
          });
        }
        await completeNativeGoogleCredential(nativeResult);
        return;
      } catch (error) {
        handleOAuthError(error, 'Google');
        return;
      }
    }
  }

  showLoginLoader('Signing you in...', 'Redirecting to Google authentication...');
  try {
    try {
      localStorage.setItem('nex_oauth_redirect_pending', JSON.stringify({ provider: 'google', ts: Date.now() }));
    } catch (_) {}
    await setPersistence(auth, indexedDBLocalPersistence).catch(() => setPersistence(auth, browserLocalPersistence).catch(() => {}));

    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });

    await signInWithRedirect(auth, provider);
  } catch (error) {
    try { localStorage.removeItem('nex_oauth_redirect_pending'); } catch (_) {}
    handleOAuthError(error, 'Google');
  }
}

async function fetchGitHubDeveloperStats(username, accessToken = '') {
  const cleanUser = String(username || '').trim();
  const headers = { Accept: 'application/vnd.github+json' };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  let profile = null;
  if (cleanUser) {
    const profileRes = await fetch(`https://api.github.com/users/${encodeURIComponent(cleanUser)}`, { headers });
    if (profileRes.ok) {
      profile = await profileRes.json();
    }
  } else if (accessToken) {
    const meRes = await fetch('https://api.github.com/user', { headers });
    if (meRes.ok) {
      profile = await meRes.json();
    }
  }

  const resolvedUsername = profile?.login || cleanUser;
  if (!resolvedUsername) return null;

  let allRepos = [];
  for (let page = 1; page <= 10; page++) {
    const reposRes = await fetch(
      `https://api.github.com/users/${encodeURIComponent(resolvedUsername)}/repos?per_page=100&page=${page}&sort=updated`,
      { headers }
    );
    if (!reposRes.ok) break;
    const pageRepos = await reposRes.json();
    if (!Array.isArray(pageRepos) || pageRepos.length === 0) break;
    allRepos = allRepos.concat(pageRepos);
    if (pageRepos.length < 100) break;
  }

  let totalStars = 0;
  let totalForks = 0;
  let totalOpenIssues = 0;
  const langCounts = new Map();
  const repositories = allRepos
    .map(repo => {
      const stars = Number(repo.stargazers_count || 0);
      const forks = Number(repo.forks_count || 0);
      const openIssues = Number(repo.open_issues_count || 0);
      totalStars += stars;
      totalForks += forks;
      totalOpenIssues += openIssues;
      if (repo.language) {
        langCounts.set(repo.language, (langCounts.get(repo.language) || 0) + 1);
      }
      return {
        name: repo.name || '',
        fullName: repo.full_name || `${resolvedUsername}/${repo.name || ''}`,
        description: String(repo.description || '').slice(0, 180),
        stars,
        forks,
        watchers: Number(repo.watchers_count || stars || 0),
        openIssues,
        isFork: Boolean(repo.fork),
        language: repo.language || '',
        defaultBranch: repo.default_branch || 'main',
        updatedAt: repo.updated_at || repo.pushed_at || '',
        createdAt: repo.created_at || '',
        url: repo.html_url || '',
        homepage: repo.homepage || ''
      };
    })
    .slice(0, 100);

  const topLanguages = Array.from(langCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([name, count]) => ({ name, count }));

  let totalContributions = null;
  let totalCommits = 0;
  if (accessToken) {
    try {
      const gqlRes = await fetch('https://api.github.com/graphql', {
        method: 'POST',
        headers: {
          ...headers,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          query: `query($login: String!) {
            user(login: $login) {
              contributionsCollection {
                totalCommitContributions
                contributionCalendar {
                  totalContributions
                }
              }
            }
          }`,
          variables: { login: resolvedUsername }
        })
      });
      if (gqlRes.ok) {
        const gqlData = await gqlRes.json();
        const cc = gqlData?.data?.user?.contributionsCollection;
        const count = cc?.contributionCalendar?.totalContributions;
        if (typeof count === 'number') {
          totalContributions = count;
        }
        if (typeof cc?.totalCommitContributions === 'number') {
          totalCommits = cc.totalCommitContributions;
        }
      }
    } catch (_) { }
  }

  let recentCommits = [];
  try {
    const evRes = await fetch(`https://api.github.com/users/${encodeURIComponent(resolvedUsername)}/events/public?per_page=100`, { headers });
    if (evRes.ok) {
      const events = await evRes.json();
      if (Array.isArray(events)) {
        if (totalContributions === null) totalContributions = events.length;
        events.forEach(ev => {
          if (ev && ev.type === 'PushEvent' && ev.payload && Array.isArray(ev.payload.commits)) {
            const repoName = ev.repo?.name || '';
            const branch = String(ev.payload.ref || '').replace(/^refs\/heads\//, '');
            ev.payload.commits.forEach(c => {
              if (recentCommits.length < 30) {
                const sha = c.sha || '';
                recentCommits.push({
                  sha,
                  shortSha: sha.slice(0, 7),
                  message: String(c.message || '').split('\n')[0].slice(0, 140),
                  repo: repoName,
                  branch,
                  author: c.author?.name || resolvedUsername,
                  timestamp: ev.created_at || '',
                  url: repoName && sha ? `https://github.com/${repoName}/commit/${sha}` : `https://github.com/${resolvedUsername}`
                });
              }
            });
          }
        });
      }
    }
  } catch (_) { }

  if (recentCommits.length < 4 && repositories.length > 0) {
    try {
      const topTwo = repositories.slice(0, 2);
      const batches = await Promise.all(topTwo.map(async (r) => {
        if (!r.fullName) return [];
        const cRes = await fetch(`https://api.github.com/repos/${r.fullName}/commits?per_page=5`, { headers });
        if (!cRes.ok) return [];
        const rows = await cRes.json();
        if (!Array.isArray(rows)) return [];
        return rows.map(c => ({
          sha: c.sha || '',
          shortSha: (c.sha || '').slice(0, 7),
          message: String(c.commit?.message || '').split('\n')[0].slice(0, 140),
          repo: r.fullName,
          branch: r.defaultBranch || 'main',
          author: c.commit?.author?.name || resolvedUsername,
          timestamp: c.commit?.author?.date || '',
          url: c.html_url || r.url || `https://github.com/${resolvedUsername}`
        }));
      }));
      const seen = new Set(recentCommits.map(c => c.sha).filter(Boolean));
      batches.flat().forEach(c => {
        if (c && (!c.sha || !seen.has(c.sha)) && recentCommits.length < 30) {
          if (c.sha) seen.add(c.sha);
          recentCommits.push(c);
        }
      });
    } catch (_) { }
  }

  const publicRepos = Number(profile?.public_repos ?? allRepos.length ?? 0);
  const followers = Number(profile?.followers || 0);
  const following = Number(profile?.following || 0);
  const publicGists = Number(profile?.public_gists || 0);
  let tier = 'Developer';
  if (totalStars >= 500) tier = 'Legend';
  else if (totalStars >= 50 || publicRepos >= 20) tier = 'Senior';
  else if (totalStars >= 5 || publicRepos >= 5) tier = 'Builder';

  return {
    username: resolvedUsername,
    profileUrl: profile?.html_url || `https://github.com/${resolvedUsername}`,
    bio: profile?.bio || '',
    company: profile?.company || '',
    location: profile?.location || '',
    blog: profile?.blog || '',
    joinedAt: profile?.created_at || '',
    publicRepos,
    publicGists,
    totalStars,
    totalForks,
    totalOpenIssues,
    totalCommits: Math.max(totalCommits, recentCommits.length),
    totalContributions: totalContributions ?? recentCommits.length,
    followers,
    following,
    tier,
    topLanguages,
    repositories,
    recentCommits,
    syncedAt: new Date().toISOString()
  };
}

async function processGitHubUser(user, credentialResult, options = {}) {
  window._nexRegistrationInProgress = true;
  showLoginLoader('Detecting Developer Profile...', 'Verifying NEX//FORGE GitHub repositories, stars & cryptographic crest.');

  const credential = GithubAuthProvider.credentialFromResult(credentialResult);
  const accessToken = options?.accessToken || credential?.accessToken || '';
  const ghScreenName =
    options?.username ||
    credentialResult?.additionalUserInfo?.username ||
    user?.reloadUserInfo?.screenName ||
    '';

  let githubStats = null;
  try {
    githubStats = await Promise.race([
      fetchGitHubDeveloperStats(ghScreenName, accessToken),
      new Promise(resolve => setTimeout(() => resolve(null), 7500))
    ]);
  } catch (ghErr) {
    console.warn('[AUTH] GitHub stats fetch notice:', ghErr);
  }

  const resolvedGhUser = githubStats?.username || ghScreenName || (user.email ? user.email.split('@')[0] : 'dev');
  const baseName = String(resolvedGhUser || user.displayName || 'Dev')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 16);
  const username = baseName || `dev${Math.floor(100 + Math.random() * 900)}`;
  const avatar = user.photoURL || getRandomSticker();

  const devFields = {
    isDeveloper: true,
    authProvider: 'github',
    githubVerified: true,
    devBadgeTier: 'DEV_GITHUB_FORGE',
    verificationBadge: 'DEV_GITHUB_FORGE',
    githubUsername: resolvedGhUser,
    githubProfileUrl: githubStats?.profileUrl || `https://github.com/${resolvedGhUser}`,
    githubStats: githubStats || {
      username: resolvedGhUser,
      profileUrl: `https://github.com/${resolvedGhUser}`,
      publicRepos: 0,
      totalStars: 0,
      totalContributions: 0,
      followers: 0,
      tier: 'Developer',
      repositories: [],
      syncedAt: new Date().toISOString()
    }
  };

    const providerVerifiedEmail = Boolean(user.emailVerified || user.email);
    const primaryUserData = {
      uid: user.uid,
      email: user.email || '',
      name: user.displayName || resolvedGhUser || 'GitHub Developer',
      username,
      profilePic: avatar,
      profilePicUrl: avatar,
      tokens: 2000,
      emailVerified: providerVerifiedEmail,
      createdAt: new Date().toISOString(),
      registrationTimestamp: new Date().toISOString(),
      online: true,
      lastLogin: new Date().toISOString(),
      ...devFields
    };

    let ghSyncRes = { isNewUser: false };
    try {
      ghSyncRes = (await syncOAuthUserProfile(user, primaryUserData, {
        firestoreFields: devFields,
        rtdbPaths: {
          isDeveloper: true,
          devBadgeTier: 'DEV_GITHUB_FORGE',
          githubStats: devFields.githubStats
        }
      })) || { isNewUser: false };
    } catch (ipErr) {
      await syncNativeSignOut();
      await signOut(auth).catch(() => {});
      window._nexRegistrationInProgress = false;
      hideLoginLoader();
      showResult(ipErr.message || 'Blocked: Only 1 account per IP is permitted.', true);
      return;
    }
    if (ghSyncRes.isNewUser) {
      await dispatchNewUserWelcomeEmail(user, { username, authMethod: 'GitHub' });
    }

    try {
      syncAuthenticatedIdentityCache(user.uid, {
        email: user.email || '',
        name: primaryUserData.name,
        username,
        avatar
      });
      localStorage.setItem('currentUser', JSON.stringify(primaryUserData));
      rememberLoggedDeviceAccount(user, user.email || '');
    } catch (storageErr) {
      console.warn('[AUTH] Local storage session notice:', storageErr);
    }

    window._nexRegistrationInProgress = false;
    hideLoginLoader();
    if (user.email) {
      try {
        const sentKey = `nex_gh_badge_emailed_${user.uid}`;
        if (!localStorage.getItem(sentKey)) {
          localStorage.setItem(sentKey, '1');
          const idToken = await user.getIdToken().catch(() => '');
          if (idToken) {
            fetch('/api/send-email-alert', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${idToken}`
              },
              body: JSON.stringify({
                type: 'badge_awarded',
                toEmail: user.email,
                data: {
                  username,
                  badgeName: 'NEX//FORGE GitHub Developer Badge',
                  badgeKey: 'DEV_GITHUB_FORGE',
                  certHash: 'sha256:github-oauth-verified',
                  issuedBy: 'NEXCHAT Developer Conduit'
                }
              })
            }).catch(() => {});
          }
        }
      } catch (_) {}
    }
    const starsTxt = githubStats ? ` (${githubStats.publicRepos} repos · ${githubStats.totalStars} stars)` : '';
    showResult(`NEX//FORGE GitHub Developer verified${starsTxt}! Redirecting...`, false);
    await clearCacheAndRedirectToChat('chat.html', true);
}

async function handleGitHubSignIn() {
  showResult('', false);
  if (isNativeCapacitorPlatform()) {
    const nativeAuth = getCapacitorPlugin('FirebaseAuthentication');
    if (nativeAuth && typeof nativeAuth.signInWithGithub === 'function') {
      showLoginLoader('Signing you in...', 'Opening GitHub authentication...');
      try {
        try {
          localStorage.setItem('nex_oauth_redirect_pending', JSON.stringify({ provider: 'github', ts: Date.now(), native: true }));
        } catch (_) {}
        await syncNativeSignOut();
        const nativeResult = await nativeAuth.signInWithGithub({
          scopes: ['read:user', 'user:email']
        });
        try { localStorage.removeItem('nex_oauth_redirect_pending'); } catch (_) {}
        await completeNativeGitHubCredential(nativeResult);
        return;
      } catch (error) {
        try { localStorage.removeItem('nex_oauth_redirect_pending'); } catch (_) {}
        handleOAuthError(error, 'GitHub');
        return;
      }
    }
  }

  showLoginLoader('Signing you in...', 'Redirecting to GitHub authentication...');
  try {
    try {
      localStorage.setItem('nex_oauth_redirect_pending', JSON.stringify({ provider: 'github', ts: Date.now() }));
    } catch (_) {}
    await setPersistence(auth, indexedDBLocalPersistence).catch(() => setPersistence(auth, browserLocalPersistence).catch(() => {}));

    const provider = new GithubAuthProvider();
    provider.addScope('read:user');
    provider.addScope('user:email');

    await signInWithRedirect(auth, provider);
  } catch (error) {
    try { localStorage.removeItem('nex_oauth_redirect_pending'); } catch (_) {}
    handleOAuthError(error, 'GitHub');
  }
}

function initializeGoogleSignIn() {
  if (googleSignInInitialized) return;
  googleSignInInitialized = true;
  if (typeof window !== 'undefined') {
    window.nexRedirectSignInGoogle = handleGoogleSignIn;
    window.nexRedirectSignInGitHub = handleGitHubSignIn;
  }

  const container = document.getElementById('googleSignInContainer');
  let btn = document.getElementById('googleLoginBtn');

  // If container exists but button is not yet inside (e.g. on register.html)
  if (!btn && container) {
    container.innerHTML = `
      <button type="button" id="googleLoginBtn" class="google-auth-btn">
        <svg class="google-icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z"/>
          <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.34 24 12 24z"/>
          <path fill="#FBBC05" d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.16 0 9.97 0 12s.45 3.84 1.25 5.42l4.03-3.15z"/>
          <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.34 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z"/>
        </svg>
        <span class="google-btn-text">Continue with Google</span>
      </button>
    `;
    btn = document.getElementById('googleLoginBtn');
  }

  if (btn) {
    btn.addEventListener('click', handleGoogleSignIn);
  }

  const githubBtn = document.getElementById('githubLoginBtn');
  if (githubBtn) {
    githubBtn.addEventListener('click', handleGitHubSignIn);
  }

  try {
    const uParams = new URLSearchParams(window.location.search);
    if (uParams.get('ipDuplicateLogout') === '1') {
      showResult('Automatically logged out: Multiple accounts detected from this IP address. Only 1 account per IP is allowed.', true);
    }
  } catch (_) {}

  const googleConnectLink = document.getElementById('googleConnectLink');
  if (googleConnectLink) {
    googleConnectLink.addEventListener('click', (e) => {
      e.preventDefault();
      handleGoogleSignIn();
    });
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    initializeGoogleSignIn();
    initNexshotFusionIntro();
  });
} else {
  initializeGoogleSignIn();
  initNexshotFusionIntro();
}

/* ============================================================
   NEXCHAT QUANTUM CINEMATIC INTRO CONTROLLER
   True 3D Rotating Cyber Cube + Quantum Decryption Typewriter
   ============================================================ */
function initNexshotFusionIntro() {
  const overlay = document.getElementById('nexshotFusionOverlay');
  if (!overlay) return;

  const canvas = document.getElementById('fusionCanvas');
  if (isLightweightIntroMode()) {
    overlay.classList.add('fusion-completed');
    overlay.style.display = 'none';
    if (canvas) canvas.style.display = 'none';
    return;
  }
  const skipBtn = document.getElementById('fusionSkipBtn');
  const audioBtn = document.getElementById('fusionAudioBtn');
  const replayBtn = document.getElementById('replayFusionBtn');
  const typewriterText = document.getElementById('introTypewriterText');
  const phaseBadge = document.getElementById('introConsolePhaseBadge');
  const progressBar = document.getElementById('introProgressBar');



  const CINEMATIC_PHRASES = [
    "HAVE YOU EVER FELT LIKE YOUR PRIVACY WAS NEVER TRULY YOURS?",
    "IN A WORLD OF TOTAL SURVEILLANCE, TRUE FREEDOM LIES IN THE ENCLAVE.",
    "BEYOND THE HORIZON // ENTER THE ZERO-KNOWLEDGE FRONTIER.",
    "COMMUNICATION EVOLVED. ZERO TRACE. ABSOLUTE AUTONOMY."
  ];

  let animationTimers = [];
  let isMuted = false;
  let audioCtx = null;
  let canvasAnimId = null;
  let canvasResizeHandler = null;
  let isIntroActive = false;
  let currentPhraseIdx = 0;
  let currentCharIdx = 0;

  function getAudio() {
    if (!audioCtx) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (AudioContext) audioCtx = new AudioContext();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => { });
    }
    return audioCtx;
  }

  function playSynthTone(freq, type = 'sine', duration = 0.5, gainVal = 0.15) {
    if (isMuted) return;
    try {
      const ctx = getAudio();
      if (!ctx) return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      gain.gain.setValueAtTime(gainVal, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + duration);
    } catch (_) { }
  }

  function playMajesticChord() {
    if (isMuted) return;
    // Harmonious quantum chord: C4, G4, C5, E5, G5
    const freqs = [261.63, 392.00, 523.25, 659.25, 783.99];
    freqs.forEach((f, idx) => {
      setTimeout(() => {
        playSynthTone(f, 'sine', 1.6, 0.12 - (idx * 0.015));
      }, idx * 60);
    });
  }

  // Particle Starfield Canvas Engine
  function initParticleCanvas() {
    if (!canvas) return;
    if (canvasAnimId) {
      cancelAnimationFrame(canvasAnimId);
      canvasAnimId = null;
    }
    const ctx = canvas.getContext('2d');
    let width = canvas.width = window.innerWidth;
    let height = canvas.height = window.innerHeight;

    if (!canvasResizeHandler) {
      canvasResizeHandler = () => {
        if (overlay.classList.contains('fusion-completed')) return;
        width = canvas.width = window.innerWidth;
        height = canvas.height = window.innerHeight;
      };
      window.addEventListener('resize', canvasResizeHandler);
    }

    const particles = [];
    const count = 75;
    for (let i = 0; i < count; i++) {
      particles.push({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 1.0,
        vy: (Math.random() - 0.5) * 1.0,
        size: Math.random() * 2 + 0.8,
        color: Math.random() > 0.5 ? '#00f0ff' : '#00ff66',
        alpha: Math.random() * 0.6 + 0.2
      });
    }

    function renderParticles() {
      if (overlay.classList.contains('fusion-completed')) {
        cancelAnimationFrame(canvasAnimId);
        return;
      }
      ctx.clearRect(0, 0, width, height);

      particles.forEach(p => {
        p.x += p.vx;
        p.y += p.vy;
        if (p.x < 0) p.x = width;
        if (p.x > width) p.x = 0;
        if (p.y < 0) p.y = height;
        if (p.y > height) p.y = 0;

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fillStyle = p.color;
        ctx.globalAlpha = p.alpha;
        ctx.shadowBlur = 10;
        ctx.shadowColor = p.color;
        ctx.fill();
      });
      ctx.globalAlpha = 1;

      canvasAnimId = requestAnimationFrame(renderParticles);
    }

    renderParticles();
  }

  function clearAllTimers() {
    animationTimers.forEach(t => clearTimeout(t));
    animationTimers = [];
  }



  function typeIntroCharacter() {
    if (!isIntroActive) return;

    const currentPhrase = CINEMATIC_PHRASES[currentPhraseIdx];
    if (currentCharIdx < currentPhrase.length) {
      if (typewriterText) {
        typewriterText.textContent = currentPhrase.slice(0, currentCharIdx + 1);
      }

      // Progress calculation across phrases
      if (progressBar) {
        const charRatio = (currentCharIdx + 1) / currentPhrase.length;
        const totalProgress = ((currentPhraseIdx + charRatio) / CINEMATIC_PHRASES.length) * 100;
        progressBar.style.width = `${totalProgress}%`;
      }

      // Soft cyber click every few characters
      if (currentCharIdx % 3 === 0) {
        playSynthTone(1300 + (currentCharIdx * 8) % 400, 'sine', 0.03, 0.015);
      }

      currentCharIdx++;
      const timer = setTimeout(typeIntroCharacter, 24);
      animationTimers.push(timer);
    } else {
      // Finished typing current phrase

      if (currentPhraseIdx < CINEMATIC_PHRASES.length - 1) {
        // Pause between phrases (~600ms)
        const pauseTimer = setTimeout(() => {
          if (!isIntroActive) return;
          currentPhraseIdx++;
          currentCharIdx = 0;
          if (typewriterText) typewriterText.textContent = '';
          if (phaseBadge) phaseBadge.textContent = `PHASE ${currentPhraseIdx + 1}/4`;
          typeIntroCharacter();
        }, 650);
        animationTimers.push(pauseTimer);
      } else {
        // All 4 phases finished! Access granted final seal
        if (progressBar) progressBar.style.width = '100%';
        const finalTimer = setTimeout(() => {
          if (!isIntroActive) return;
          if (typewriterText) {
            typewriterText.textContent = "[NEXCHAT QUANTUM CORE ENGAGED // ACCESS INITIATING........... AUTHORISATION COMPLETE..... ACCESS GRANTED]";
          }
          if (phaseBadge) phaseBadge.textContent = "CORE SEALED";
          playMajesticChord();

          // Auto-transition to login
          const exitTimer = setTimeout(() => {
            dismissOverlay();
          }, 1400);
          animationTimers.push(exitTimer);
        }, 400);
        animationTimers.push(finalTimer);
      }
    }
  }

  function startAnimation(forced = false) {
    clearAllTimers();
    overlay.style.display = 'flex';
    overlay.classList.remove('fusion-completed');

    isIntroActive = true;
    currentPhraseIdx = 0;
    currentCharIdx = 0;

    if (typewriterText) typewriterText.textContent = '';
    if (phaseBadge) phaseBadge.textContent = 'PHASE 1/4';
    if (progressBar) progressBar.style.width = '0%';

    initParticleCanvas();

    // Subtle initial chime
    playSynthTone(523.25, 'sine', 0.5, 0.08);

    // Start typing after brief 250ms warmup
    const startTimer = setTimeout(() => {
      typeIntroCharacter();
    }, 250);
    animationTimers.push(startTimer);
  }

  function dismissOverlay() {
    isIntroActive = false;
    clearAllTimers();
    overlay.classList.add('fusion-completed');
    try { sessionStorage.setItem('nexshot_fusion_seen', 'true'); } catch (_) { }
    setTimeout(() => {
      overlay.style.display = 'none';
      if (canvasAnimId) cancelAnimationFrame(canvasAnimId);
    }, 650);
  }
  window.__nexDismissFusionIntro = dismissOverlay;

  // Event Listeners
  if (skipBtn) {
    skipBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      dismissOverlay();
    });
  }

  if (audioBtn) {
    audioBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      isMuted = !isMuted;
      audioBtn.innerHTML = isMuted
        ? '<i class="fa-solid fa-volume-xmark" style="color: #ef4444;"></i>'
        : '<i class="fa-solid fa-volume-high" style="color: var(--accent-emerald);"></i>';
      if (!isMuted) getAudio();
    });
  }

  if (replayBtn) {
    replayBtn.addEventListener('click', (e) => {
      e.preventDefault();
      startAnimation(true);
    });
  }

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !overlay.classList.contains('fusion-completed')) {
      dismissOverlay();
    }
  });

  // Clicking on background overlay outside console/buttons allows instant pass-through
  overlay.addEventListener('click', (e) => {
    if (e.target.closest('#introTypewriterConsole') || e.target.closest('.fusion-topbar')) {
      return;
    }
    dismissOverlay();
  });

  // Check if previously seen in this session
  let alreadySeen = false;
  try {
    alreadySeen = sessionStorage.getItem('nexshot_fusion_seen') === 'true';
  } catch (_) { }

  if (!alreadySeen && window.location.search.includes('intro=true')) {
    startAnimation(false);
  } else {
    overlay.classList.add('fusion-completed');
    overlay.style.display = 'none';
  }
}

// Internal IP registration and Sybil shield scoped locally



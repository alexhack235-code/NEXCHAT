
import { initializeApp } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-app.js";
import { getAuth, initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, browserPopupRedirectResolver, onAuthStateChanged, signInAnonymously } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-auth.js";
import { getFirestore, disableNetwork, enableNetwork } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-firestore.js";
import { getDatabase } from "https://www.gstatic.com/firebasejs/9.23.0/firebase-database.js";
import { firebaseConfig } from './firebase-public-config.js';
import { secondaryFirebaseConfig } from './firebase-secondary-public-config.js';

export const app = initializeApp(firebaseConfig);

// Avoid sessionStorage-dependent state in storage-partitioned WebViews / browsers
let initializedAuth;
try {
  initializedAuth = initializeAuth(app, {
    persistence: [indexedDBLocalPersistence, browserLocalPersistence],
    popupRedirectResolver: browserPopupRedirectResolver
  });
} catch (_) {
  initializedAuth = getAuth(app);
}
export const auth = initializedAuth;
export const db = getFirestore(app);
export const rtdb = getDatabase(app);
// Firebase Storage buckets are intentionally disabled; all media routes through Storage APIs (ImageKit/Cloudinary/Blob).
export const storage = null;

export const isSecondaryProjectConfigured = Boolean(
  secondaryFirebaseConfig &&
  secondaryFirebaseConfig.projectId &&
  secondaryFirebaseConfig.apiKey
);

let resolvedSecondaryApp = app;
let resolvedSecondaryDb = db;
let resolvedSecondaryAuth = auth;

if (isSecondaryProjectConfigured) {
  resolvedSecondaryApp = initializeApp(secondaryFirebaseConfig, 'secondary');
  resolvedSecondaryDb = secondaryFirebaseConfig.databaseId
    ? getFirestore(resolvedSecondaryApp, secondaryFirebaseConfig.databaseId)
    : getFirestore(resolvedSecondaryApp);
  try {
    resolvedSecondaryAuth = initializeAuth(resolvedSecondaryApp, {
      persistence: [indexedDBLocalPersistence, browserLocalPersistence],
      popupRedirectResolver: browserPopupRedirectResolver
    });
  } catch (_) {
    resolvedSecondaryAuth = getAuth(resolvedSecondaryApp);
  }
  enableNetwork(resolvedSecondaryDb).catch((err) => {
    console.warn('[WARN] Failed to enable secondary Firestore network:', err);
  });
}

export const secondaryApp = resolvedSecondaryApp;
export const secondaryDb = resolvedSecondaryDb;
export const secondaryAuth = resolvedSecondaryAuth;

enableNetwork(db)
  .then(() => {
    if (typeof window !== 'undefined' && (window.__NEX_DEBUG === true || localStorage.getItem('nex_debug_logs') === '1')) {
      console.log('[OK] Firestore network enabled');
    }
  })
  .catch((err) => {
    if (typeof window !== 'undefined' && (window.__NEX_DEBUG === true || localStorage.getItem('nex_debug_logs') === '1')) {
      console.warn('[WARN] Failed to enable Firestore network:', err);
    }
  });

window.firebaseApp = app;
window.auth = auth;
window.db = db;
window.rtdb = rtdb;
window.secondaryAuth = secondaryAuth;
window.secondaryDb = secondaryDb;
window.isSecondaryProjectConfigured = isSecondaryProjectConfigured;

let _secondaryAuthPromise = null;
let _secondaryAuthCooldownUntil = 0;
/**
 * Silently establishes a Firebase Auth session on the secondary project (`nexo-tech-2402c`)
 * ONLY when a primary authenticated user exists so bots cannot farm anonymous secondary accounts.
 */
export async function ensureSecondaryAuth() {
  if (!isSecondaryProjectConfigured || resolvedSecondaryAuth === auth) {
    return auth.currentUser || null;
  }
  if (!auth.currentUser) {
    return null;
  }
  if (resolvedSecondaryAuth.currentUser) {
    return resolvedSecondaryAuth.currentUser;
  }
  if (Date.now() < _secondaryAuthCooldownUntil) {
    return null;
  }
  try {
    const calls = parseInt(sessionStorage.getItem('nex_sec_auth_calls') || '0', 10);
    if (calls >= 3) {
      return null;
    }
    sessionStorage.setItem('nex_sec_auth_calls', String(calls + 1));
  } catch (_) {}

  if (_secondaryAuthPromise) return _secondaryAuthPromise;
  _secondaryAuthPromise = signInAnonymously(resolvedSecondaryAuth)
    .then((cred) => cred?.user || resolvedSecondaryAuth.currentUser || null)
    .catch((err) => {
      _secondaryAuthCooldownUntil = Date.now() + 30000;
      console.warn('[WARN] Secondary anonymous auth unavailable:', err?.code || err?.message || err);
      return resolvedSecondaryAuth.currentUser || null;
    })
    .finally(() => {
      _secondaryAuthPromise = null;
    });
  return _secondaryAuthPromise;
}

if (isSecondaryProjectConfigured && resolvedSecondaryAuth !== auth) {
  try {
    onAuthStateChanged(auth, (primaryUser) => {
      if (primaryUser && !resolvedSecondaryAuth.currentUser) {
        ensureSecondaryAuth();
      }
    });
  } catch (_) {}
}

window.ensureSecondaryAuth = ensureSecondaryAuth;
window.getSecondaryAuthUid = () => (
  (isSecondaryProjectConfigured && resolvedSecondaryAuth !== auth && resolvedSecondaryAuth?.currentUser?.uid) ||
  auth?.currentUser?.uid ||
  window.myUID ||
  null
);

window.enableFirestoreNetwork = () => enableNetwork(db);
window.disableFirestoreNetwork = () => disableNetwork(db);









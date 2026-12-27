import { auth } from '../../firebase-config.js';

export function resolveNexApiEndpoint(path) {
  if (typeof path !== 'string' || !path.startsWith('/') || typeof window === 'undefined') {
    return path;
  }
  const host = String(window.location?.hostname || '').toLowerCase();
  const protocol = String(window.location?.protocol || '').toLowerCase();
  const rawPort = String(window.location?.port || '').trim();
  const portNum = Number(rawPort || 0);
  const isDesktopLocalHost = host === '127.0.0.1' && portNum >= 18492 && portNum <= 18549;
  const isFirebaseHosting = host.endsWith('.web.app') || host.endsWith('.firebaseapp.com');
  const capPlatform = typeof window.Capacitor?.getPlatform === 'function'
    ? String(window.Capacitor.getPlatform() || '').toLowerCase()
    : '';
  const isCapacitorHostNoPort = host === 'localhost' && !rawPort && (protocol === 'https:' || protocol === 'http:');
  const isNativeCap = Boolean(
    window.Capacitor?.isNativePlatform?.() ||
    (capPlatform && capPlatform !== 'web') ||
    protocol === 'capacitor:' ||
    protocol === 'ionic:' ||
    protocol === 'file:' ||
    isCapacitorHostNoPort
  );
  if (isDesktopLocalHost || isFirebaseHosting || isNativeCap) {
    return `https://nexchat-drab.vercel.app${path}`;
  }
  return path;
}

export async function getFirebaseAuthorizationHeaders(strict = false, options = {}) {
  const resolveAuthInstance = () => auth || (typeof window !== 'undefined' ? (window.auth || window.firebaseAuth) : null);
  let activeAuth = resolveAuthInstance();
  let user = activeAuth?.currentUser || null;
  if (!user && typeof activeAuth?.authStateReady === 'function') {
    try {
      await Promise.race([
        activeAuth.authStateReady().catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, 3000)),
      ]);
      activeAuth = resolveAuthInstance();
      user = activeAuth?.currentUser || null;
    } catch (_) {}
  }

  if (!user) {
    if (strict) {
      throw new Error('Sign in is required to upload files.');
    }
    return { Authorization: '' };
  }

  try {
    const token = await user.getIdToken(Boolean(options?.forceRefresh));
    return { Authorization: `Bearer ${token}` };
  } catch (err) {
    if (strict) throw err;
    return { Authorization: '' };
  }
}


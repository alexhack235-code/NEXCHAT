import { auth } from '../../firebase-config.js';

export function resolveNexApiEndpoint(path) {
  if (typeof path !== 'string' || !path.startsWith('/') || typeof window === 'undefined') {
    return path;
  }
  const host = String(window.location?.hostname || '').toLowerCase();
  const protocol = String(window.location?.protocol || '').toLowerCase();
  const portNum = Number(window.location?.port || 0);
  const isDesktopLocalHost = host === '127.0.0.1' && portNum >= 18492 && portNum <= 18549;
  const isFirebaseHosting = host.endsWith('.web.app') || host.endsWith('.firebaseapp.com');
  const isNativeCap = Boolean(
    window.Capacitor?.isNativePlatform?.() ||
    protocol === 'capacitor:' ||
    protocol === 'ionic:' ||
    protocol === 'file:'
  );
  if (isDesktopLocalHost || isFirebaseHosting || isNativeCap) {
    return `https://nexchat-drab.vercel.app${path}`;
  }
  return path;
}

export async function getFirebaseAuthorizationHeaders(strict = false) {
  let user = auth?.currentUser;
  if (!user && typeof auth?.authStateReady === 'function') {
    try {
      await auth.authStateReady();
      user = auth.currentUser;
    } catch (_) {}
  }

  if (!user) {
    if (strict) {
      throw new Error('Sign in is required to upload files.');
    }
    return { Authorization: '' };
  }

  try {
    const token = await user.getIdToken();
    return { Authorization: `Bearer ${token}` };
  } catch (err) {
    if (strict) throw err;
    return { Authorization: '' };
  }
}


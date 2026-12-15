/**
 * NEXCHAT Independent Public Link & Cryptographic Key Generator
 * Generates self-contained public preview links for Channels, Groups, Global Drops, and Profiles
 * hosted on NEXCHAT's own origin (defaulting to Firebase Hosting: nexchat-47326.web.app)
 * so external viewers can inspect content without hitting Vercel deployment auth walls or forced logins.
 *
 * STRICTLY NO EMOJIS.
 */

export const DEFAULT_NEX_PUBLIC_ORIGIN = 'https://nexchat-47326.web.app';

const SAFE_EXTERNAL_ORIGIN_RE = /^https?:\/\/(?!(?:localhost|127\.0\.0\.1)\b)(?![a-z0-9-]+\.vercel\.app\b)[^\s/]+$/i;

/**
 * Returns the canonical public base origin for shareable NEXCHAT links.
 * Bypasses Vercel preview/deployment auth walls and local/native schemes automatically.
 */
export function getNexPublicBaseOrigin() {
  try {
    const customOverride = (typeof localStorage !== 'undefined' && localStorage.getItem('nex_public_link_origin')) || '';
    const trimmedOverride = String(customOverride).trim().replace(/\/+$/, '');
    if (trimmedOverride && /^https?:\/\//i.test(trimmedOverride)) {
      return trimmedOverride;
    }
  } catch (_) {}

  try {
    const origin = (typeof window !== 'undefined' && window.location && window.location.origin) ? String(window.location.origin).trim().replace(/\/+$/, '') : '';
    if (origin && SAFE_EXTERNAL_ORIGIN_RE.test(origin)) {
      return origin;
    }
  } catch (_) {}

  return DEFAULT_NEX_PUBLIC_ORIGIN;
}

/**
 * Computes a deterministic compact key tag (FNV-1a 32-bit -> base36) for link verification & display.
 */
export function computeNexLinkKey(input) {
  const str = String(input || '');
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return 'NX' + (hash >>> 0).toString(36).toUpperCase().padStart(6, '0');
}

function sanitizePublicAvatar(url) {
  const raw = String(url || '').trim();
  if (!raw || raw.startsWith('data:') || raw.startsWith('blob:')) return '';
  if (raw.length > 260) return '';
  if (/^https:\/\//i.test(raw)) return raw;
  return '';
}

function toUrlSafeBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromUrlSafeBase64(token) {
  let b64 = String(token || '').trim().replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4 !== 0) b64 += '=';
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

/**
 * Encodes compact metadata snapshot into a URL-safe self-contained link key.
 */
export function encodeNexSharePayload(opts = {}) {
  const type = String(opts.type || 'channel').trim().toLowerCase();
  const id = String(opts.id || '').trim();
  const code = String(opts.code || '').trim();
  const compact = {
    t: type,
    id,
    ...(code ? { code } : {}),
    n: String(opts.name || '').trim().slice(0, 80),
    h: String(opts.handle || '').trim().replace(/^@/, '').slice(0, 48),
    d: String(opts.description || opts.text || '').trim().slice(0, 220),
    p: String(opts.privacy || 'public').trim().slice(0, 20),
    v: opts.verified ? 1 : 0,
    c: Number.isFinite(Number(opts.count)) ? Number(opts.count) : undefined,
    av: sanitizePublicAvatar(opts.avatar),
    ts: Date.now()
  };

  Object.keys(compact).forEach((k) => {
    if (compact[k] === undefined || compact[k] === '') {
      delete compact[k];
    }
  });

  compact.key = computeNexLinkKey(`${type}:${id}:${code}:${compact.n || ''}`);
  try {
    return toUrlSafeBase64(JSON.stringify(compact));
  } catch (_) {
    return '';
  }
}

/**
 * Decodes a self-contained share link key back into structured metadata.
 */
export function decodeNexSharePayload(token) {
  if (!token || typeof token !== 'string') return null;
  try {
    const json = fromUrlSafeBase64(token);
    const parsed = JSON.parse(json);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (_) {
    return null;
  }
}

/**
 * Generates an independent shareable link backed by NEXCHAT's public viewer (/share).
 * Works across Channels, Groups, Global Drops, and Profiles without requiring login to inspect.
 */
export function buildNexPublicLink(opts = {}) {
  const type = String(opts.type || 'channel').trim().toLowerCase();
  const id = String(opts.id || '').trim();
  if (!id) return `${getNexPublicBaseOrigin()}/share`;

  const base = String(opts.origin || getNexPublicBaseOrigin()).replace(/\/+$/, '');
  const code = String(opts.code || '').trim();
  const keyToken = encodeNexSharePayload({ ...opts, type, id, code });

  const params = new URLSearchParams();
  params.set('t', type);
  params.set('id', id);
  if (code) params.set('code', code);
  if (keyToken) params.set('k', keyToken);

  return `${base}/share?${params.toString()}`;
}

/**
 * Parses share parameters from query strings OR clean path routes (/channel/<id>, /join/<id>, /drop/<id>, /s/<type>/<id>).
 */
export function parseNexShareParams(loc = (typeof window !== 'undefined' ? window.location : null)) {
  if (!loc) return { type: 'channel', id: '', code: '', keyToken: '', snapshot: null };

  const params = new URLSearchParams(loc.search || '');
  let type = (params.get('t') || params.get('type') || '').trim().toLowerCase();
  let id = (params.get('id') || '').trim();
  let code = (params.get('code') || '').trim();
  const keyToken = (params.get('k') || params.get('key') || '').trim();

  if (!id) {
    if (params.get('channel')) {
      type = 'channel';
      id = params.get('channel').trim();
    } else if (params.get('joinGroup')) {
      type = 'group';
      id = params.get('joinGroup').trim();
    } else if (params.get('drop')) {
      type = 'drop';
      id = params.get('drop').trim();
    } else if (params.get('profile')) {
      type = 'profile';
      id = params.get('profile').trim();
    }
  }

  if (!id && loc.pathname) {
    const cleanPath = String(loc.pathname).replace(/^\/+|\/+$/g, '');
    const parts = cleanPath.split('/').filter(Boolean);
    if (parts[0] === 'channel' && parts[1]) {
      type = 'channel';
      id = decodeURIComponent(parts[1]);
    } else if (parts[0] === 'join' && parts[1]) {
      type = 'group';
      id = decodeURIComponent(parts[1]);
    } else if (parts[0] === 'drop' && parts[1]) {
      type = 'drop';
      id = decodeURIComponent(parts[1]);
    } else if (parts[0] === 's' && parts[1] && parts[2]) {
      type = decodeURIComponent(parts[1]).toLowerCase();
      id = decodeURIComponent(parts[2]);
    }
  }

  const snapshot = decodeNexSharePayload(keyToken);
  if (snapshot) {
    if (!type && snapshot.t) type = String(snapshot.t).toLowerCase();
    if (!id && snapshot.id) id = String(snapshot.id);
    if (!code && snapshot.code) code = String(snapshot.code);
  }

  return {
    type: type || 'channel',
    id,
    code,
    keyToken,
    snapshot
  };
}

if (typeof window !== 'undefined') {
  window.NexPublicLinks = {
    DEFAULT_NEX_PUBLIC_ORIGIN,
    getNexPublicBaseOrigin,
    computeNexLinkKey,
    encodeNexSharePayload,
    decodeNexSharePayload,
    buildNexPublicLink,
    parseNexShareParams
  };
}

import { put } from '@vercel/blob';
import { handleUpload } from '@vercel/blob/client';
import {
  DANGEROUS_EXTENSIONS,
  enforceRateLimit,
  applySecurityHeaders,
  validatePathname,
  verifyFirebaseIdToken,
  isOwnedBlobPath,
  createSignedBlobParams,
  handleCors
} from './_security.js';

// Dynamic Storage Token Pool Reader (supports runtime env & unit tests cleanly)
const readBlobToken = (name, fallback = '') => process.env[name] || fallback;
function getBlobTokenPools() {
  const TOKENS = {
    default: readBlobToken('BLOB_READ_WRITE_TOKEN', ''),
    media: readBlobToken('BLOB_READ_WRITE_TOKEN_MEDIA', ''),
    profile: readBlobToken('BLOB_READ_WRITE_TOKEN_PROFILE', ''),
    background: readBlobToken('BLOB_READ_WRITE_TOKEN_BACKGROUNDS', ''),
  };
  const PUBLIC_VAULTS = {
    1: { token: readBlobToken('BLOB_READ_WRITE_TOKEN_PUBLIC_1', ''), name: 'PUBLIC VAULT 1' },
    2: { token: readBlobToken('BLOB_READ_WRITE_TOKEN_PUBLIC_2', ''), name: 'PUBLIC VAULT 2' },
    3: { token: readBlobToken('BLOB_READ_WRITE_TOKEN_PUBLIC_3', ''), name: 'PUBLIC VAULT 3' },
    4: { token: readBlobToken('BLOB_READ_WRITE_TOKEN_PUBLIC_4', ''), name: 'PUBLIC VAULT 4' },
    5: { token: readBlobToken('BLOB_READ_WRITE_TOKEN_PUBLIC_5', ''), name: 'PUBLIC VAULT 5' },
  };
  const BACKUP_VAULTS = [
    readBlobToken('BLOB_READ_WRITE_TOKEN_BACKUP_1', ''),
    readBlobToken('BLOB_READ_WRITE_TOKEN_BACKUP_2', ''),
    readBlobToken('BLOB_READ_WRITE_TOKEN_BACKUP_3', ''),
    readBlobToken('BLOB_READ_WRITE_TOKEN_BACKUP_4', ''),
    readBlobToken('BLOB_READ_WRITE_TOKEN_BACKUP_5', ''),
    ...Object.values(PUBLIC_VAULTS).map(v => v.token),
  ].filter(Boolean);
  const PRIVATE_VAULTS = {
    1: { token: readBlobToken('BLOB_READ_WRITE_TOKEN_PRIVATE_1', ''), name: 'PRIVATE VAULT 1' },
    2: { token: readBlobToken('BLOB_READ_WRITE_TOKEN_PRIVATE_2', ''), name: 'PRIVATE VAULT 2' },
    3: { token: readBlobToken('BLOB_READ_WRITE_TOKEN_PRIVATE_3', ''), name: 'PRIVATE VAULT 3' },
    4: { token: readBlobToken('BLOB_READ_WRITE_TOKEN_PRIVATE_4', ''), name: 'PRIVATE VAULT 4' },
    5: { token: readBlobToken('BLOB_READ_WRITE_TOKEN_PRIVATE_5', ''), name: 'PRIVATE VAULT 5' },
  };
  const REELS_VAULTS = {
    0: { token: readBlobToken('BLOB_READ_WRITE_TOKEN_REELS_VAULT_0', readBlobToken('BLOB_READ_WRITE_TOKEN_PUBLIC_1', readBlobToken('BLOB_READ_WRITE_TOKEN'))), access: 'public', name: 'NEX-REELS VAULT 0' },
    1: { token: readBlobToken('BLOB_READ_WRITE_TOKEN_REELS_VAULT_1', readBlobToken('BLOB_READ_WRITE_TOKEN_PUBLIC_2', readBlobToken('BLOB_READ_WRITE_TOKEN_MEDIA'))), access: 'private', name: 'NEX-REELS VAULT 1' },
    2: { token: readBlobToken('BLOB_READ_WRITE_TOKEN_REELS_VAULT_2', readBlobToken('BLOB_READ_WRITE_TOKEN_PUBLIC_3', readBlobToken('BLOB_READ_WRITE_TOKEN'))), access: 'private', name: 'NEX-REELS VAULT 2' },
    3: { token: readBlobToken('BLOB_READ_WRITE_TOKEN_REELS_VAULT_3', readBlobToken('BLOB_READ_WRITE_TOKEN_PUBLIC_4', readBlobToken('BLOB_READ_WRITE_TOKEN'))), access: 'private', name: 'NEX-REELS VAULT 3' },
    4: { token: readBlobToken('BLOB_READ_WRITE_TOKEN_REELS_VAULT_4', readBlobToken('BLOB_READ_WRITE_TOKEN_PUBLIC_5', readBlobToken('BLOB_READ_WRITE_TOKEN'))), access: 'private', name: 'NEX-REELS VAULT 4' },
    5: { token: readBlobToken('BLOB_READ_WRITE_TOKEN_REELS_VAULT_5', readBlobToken('BLOB_READ_WRITE_TOKEN_PRIVATE_1', readBlobToken('BLOB_READ_WRITE_TOKEN'))), access: 'private', name: 'NEX-REELS VAULT 5' },
  };
  const STATUS_VAULTS = {
    1: { token: readBlobToken('BLOB_READ_WRITE_TOKEN_STATUS_VAULT_1', readBlobToken('BLOB_READ_WRITE_TOKEN_PRIVATE_1', readBlobToken('BLOB_READ_WRITE_TOKEN'))), access: 'public', name: 'NEX-STATUS VAULT 1' },
    2: { token: readBlobToken('BLOB_READ_WRITE_TOKEN_STATUS_VAULT_2', readBlobToken('BLOB_READ_WRITE_TOKEN_PRIVATE_2', readBlobToken('BLOB_READ_WRITE_TOKEN_MEDIA'))), access: 'public', name: 'NEX-STATUS VAULT 2' },
    3: { token: readBlobToken('BLOB_READ_WRITE_TOKEN_STATUS_VAULT_3', readBlobToken('BLOB_READ_WRITE_TOKEN_PRIVATE_3', readBlobToken('BLOB_READ_WRITE_TOKEN_PUBLIC_1'))), access: 'public', name: 'NEX-STATUS VAULT 3' },
    4: { token: readBlobToken('BLOB_READ_WRITE_TOKEN_STATUS_VAULT_4', readBlobToken('BLOB_READ_WRITE_TOKEN_PRIVATE_4', readBlobToken('BLOB_READ_WRITE_TOKEN_PUBLIC_2'))), access: 'public', name: 'NEX-STATUS VAULT 4' },
    5: { token: readBlobToken('BLOB_READ_WRITE_TOKEN_STATUS_VAULT_5', readBlobToken('BLOB_READ_WRITE_TOKEN_PRIVATE_5', readBlobToken('BLOB_READ_WRITE_TOKEN_PUBLIC_3'))), access: 'public', name: 'NEX-STATUS VAULT 5' },
  };
  return { TOKENS, PUBLIC_VAULTS, BACKUP_VAULTS, PRIVATE_VAULTS, REELS_VAULTS, STATUS_VAULTS };
}

// Security constants
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // 50MB binary serverless proxy limit
const MAX_CLIENT_TOKEN_JSON_BYTES = 64 * 1024; // 64KB cap for handleUpload JSON control requests
const CLIENT_UPLOAD_MAX_BYTES = 1024 * 1024 * 1024; // 1GB direct-to-Blob limit (videos gated by duration, not small MB caps)
const CLIENT_UPLOAD_ALLOWED_CONTENT_TYPES = [
  'image/*',
  'video/*',
  'audio/*',
  'application/pdf',
  'application/zip',
  'application/x-zip-compressed',
  'application/x-rar-compressed',
  'application/x-7z-compressed',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.ms-excel',
  'application/vnd.ms-powerpoint',
  'text/plain',
  'text/csv',
  'text/markdown',
  'text/vtt',
  'application/json',
  'application/octet-stream',
];
const BLOCKED_CONTENT_TYPES = new Set([
  'text/html',
  'image/svg+xml',
  'application/xhtml+xml',
  'text/javascript',
  'application/javascript',
  'application/x-javascript',
  'application/ecmascript',
  'text/ecmascript',
  'application/wasm',
  'text/xml',
  'application/xml'
]);
const ALLOWED_MIME_PREFIXES = [
  'image/',
  'video/',
  'audio/',
  'text/plain',
  'text/csv',
  'text/markdown',
  'text/vtt',
  'application/pdf',
  'application/octet-stream',
  'application/vnd.',
  'application/msword',
  'application/zip',
  'application/x-zip',
  'application/x-rar',
  'application/x-7z',
  'application/json'
];

const BLOB_EVENT_TYPES = new Set([
  'blob.generate-client-token',
  'blob.upload-completed',
]);

function hasUnsafeJsonObject(obj, depth = 0, stats = { keys: 0 }) {
  if (!obj || typeof obj !== 'object' || depth > 16) {
    return depth > 16;
  }
  for (const key of Object.getOwnPropertyNames(obj)) {
    stats.keys++;
    if (stats.keys > 128) return true;
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') return true;
    if (key.startsWith('$')) return true;
    const val = obj[key];
    if (val && typeof val === 'object' && hasUnsafeJsonObject(val, depth + 1, stats)) {
      return true;
    }
  }
  return false;
}

function decodePathnamePasses(raw, passes = 4) {
  let cur = String(raw || '');
  for (let i = 0; i < passes; i++) {
    try {
      const next = decodeURIComponent(cur);
      if (next === cur) break;
      cur = next;
    } catch (_) {
      break;
    }
  }
  return cur;
}

function uniqueTokens(list) {
  return [...new Set(list.filter((t) => typeof t === 'string' && t.trim().length > 0).map((t) => t.trim()))];
}

function resolveClientUploadTokenCandidates(uploadType, vaultParam, requestedAccess, pools = getBlobTokenPools()) {
  const { TOKENS, PUBLIC_VAULTS, BACKUP_VAULTS, PRIVATE_VAULTS, REELS_VAULTS, STATUS_VAULTS } = pools;
  const isPrivateRequested = uploadType === 'private' || requestedAccess === 'private';
  if (isPrivateRequested) {
    const vIdx = parseInt(vaultParam || '1', 10);
    const preferred =
      uploadType === 'status'
        ? STATUS_VAULTS[vIdx]?.token
        : uploadType === 'reels' || uploadType === 'reel'
          ? REELS_VAULTS[vIdx]?.token
          : PRIVATE_VAULTS[vIdx]?.token;
    return uniqueTokens([
      preferred,
      ...Object.values(PRIVATE_VAULTS).map((v) => v.token),
      ...Object.values(STATUS_VAULTS).map((v) => v.token),
      ...Object.values(REELS_VAULTS).slice(1).map((v) => v.token),
      TOKENS.default,
      TOKENS.media,
    ]);
  }

  let preferred = [];
  if (uploadType === 'profile') {
    preferred = [TOKENS.profile, PUBLIC_VAULTS[2].token, PUBLIC_VAULTS[1].token];
  } else if (uploadType === 'background' || uploadType === 'chat-background' || uploadType === 'wallpaper') {
    preferred = [TOKENS.background, PUBLIC_VAULTS[3].token, PUBLIC_VAULTS[1].token];
  } else if (uploadType === 'reels' || uploadType === 'reel') {
    preferred = [REELS_VAULTS[0].token, PUBLIC_VAULTS[1].token];
  } else {
    preferred = [PUBLIC_VAULTS[1].token, TOKENS.default, TOKENS.media];
  }

  return uniqueTokens([
    ...preferred,
    PUBLIC_VAULTS[1].token,
    TOKENS.default,
    TOKENS.media,
    TOKENS.profile,
    TOKENS.background,
    REELS_VAULTS[0].token,
    ...BACKUP_VAULTS,
  ]);
}

function getAllConfiguredBlobTokens(preferred = [], pools = getBlobTokenPools()) {
  const { TOKENS, PUBLIC_VAULTS, BACKUP_VAULTS, PRIVATE_VAULTS, REELS_VAULTS, STATUS_VAULTS } = pools;
  return uniqueTokens([
    ...preferred,
    PUBLIC_VAULTS[1].token,
    TOKENS.default,
    TOKENS.media,
    TOKENS.profile,
    TOKENS.background,
    ...Object.values(PUBLIC_VAULTS).map((v) => v.token),
    ...BACKUP_VAULTS,
    ...Object.values(REELS_VAULTS).map((v) => v.token),
    ...Object.values(STATUS_VAULTS).map((v) => v.token),
    ...Object.values(PRIVATE_VAULTS).map((v) => v.token),
  ]);
}

async function readUpToLimit(req, maxBytes) {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
      const buf = Buffer.from(JSON.stringify(req.body), 'utf8');
      return { exceeded: buf.length > maxBytes, buffer: buf, parsedObj: req.body, streamExhausted: true };
    }
    const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.from(String(req.body), 'utf8');
    return { exceeded: buf.length > maxBytes, buffer: buf, parsedObj: null, streamExhausted: true };
  }

  const contentLength = parseInt(req.headers['content-length'] || '0', 10);
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return { exceeded: true, buffer: Buffer.alloc(0), parsedObj: null, streamExhausted: false };
  }

  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    chunks.push(buf);
    if (total > maxBytes) {
      return { exceeded: true, buffer: Buffer.concat(chunks), parsedObj: null, streamExhausted: false };
    }
  }
  return { exceeded: false, buffer: Buffer.concat(chunks), parsedObj: null, streamExhausted: true };
}

async function handleClientTokenUpload(req, res, body, uploadType, vaultParam) {
  if (!body || typeof body !== 'object' || hasUnsafeJsonObject(body)) {
    return res.status(400).json({ error: 'Invalid upload control payload.', code: 'INVALID_JSON_PAYLOAD' });
  }

  const eventType = body.type;
  if (!BLOB_EVENT_TYPES.has(eventType)) {
    return res.status(400).json({ error: 'Unsupported Vercel Blob upload event type.', code: 'INVALID_BLOB_EVENT' });
  }

  const pools = getBlobTokenPools();
  const requestedAccessRaw = String(req.headers['x-access-mode'] || req.query?.access || '').trim().toLowerCase();
  const requestedAccess = requestedAccessRaw === 'private' ? 'private' : 'public';
  const candidateTokens = resolveClientUploadTokenCandidates(uploadType, vaultParam, requestedAccess, pools);

  if (eventType === 'blob.upload-completed') {
    const sig = req.headers['x-vercel-signature'];
    if (!sig || typeof sig !== 'string' || !sig.trim()) {
      return res.status(401).json({ error: 'Missing callback signature.', code: 'MISSING_CALLBACK_SIGNATURE' });
    }

    const allTokens = getAllConfiguredBlobTokens(candidateTokens, pools);
    if (!allTokens.length) {
      return res.status(503).json({
        error: 'Blob storage is not configured on the server.',
        code: 'BLOB_STORAGE_UNCONFIGURED',
      });
    }
    let lastSigErr = null;
    for (const token of allTokens) {
      try {
        const result = await handleUpload({
          body,
          request: req,
          token,
          onBeforeGenerateToken: async () => {
            throw new Error('Unexpected token generation during upload-completed callback.');
          },
          onUploadCompleted: async ({ blob }) => {
            if (blob?.pathname && DANGEROUS_EXTENSIONS.test(blob.pathname)) {
              console.warn('[BLOB UPLOAD COMPLETED] Prohibited extension detected:', blob.pathname);
            }
          },
        });
        return res.status(200).json(result);
      } catch (err) {
        if (err?.message && err.message.includes('Invalid callback signature')) {
          lastSigErr = err;
          continue;
        }
        if (err?.message && err.message.includes('Missing callback signature')) {
          return res.status(401).json({ error: 'Missing callback signature.', code: 'MISSING_CALLBACK_SIGNATURE' });
        }
        return res.status(400).json({ error: err?.message || 'Upload completion failed.', code: 'BLOB_CALLBACK_ERROR' });
      }
    }
    return res.status(401).json({
      error: lastSigErr?.message || 'Invalid callback signature.',
      code: 'INVALID_CALLBACK_SIGNATURE',
    });
  }

  // Event: blob.generate-client-token (originates from user browser)
  const payload = body.payload;
  const rawPathname = typeof payload?.pathname === 'string' ? payload.pathname : '';
  if (!rawPathname || rawPathname.length > 950 || rawPathname.includes('//') || rawPathname.startsWith('/') || /[\x00-\x1f\x7f\\]/.test(rawPathname)) {
    return res.status(400).json({ error: 'Invalid blob pathname.', code: 'INVALID_PATHNAME' });
  }

  const decodedPathname = decodePathnamePasses(rawPathname, 4);
  if (DANGEROUS_EXTENSIONS.test(rawPathname) || DANGEROUS_EXTENSIONS.test(decodedPathname)) {
    return res.status(403).json({
      error: 'Prohibited file extension. Executable and script uploads are strictly forbidden.',
      code: 'PROHIBITED_EXTENSION',
    });
  }

  let authenticatedUser = null;
  try {
    authenticatedUser = await verifyFirebaseIdToken(req);
  } catch (error) {
    console.warn('Firebase token verification notice:', error.message);
  }
  if (!authenticatedUser) {
    return res.status(401).json({
      error: 'Sign in is required to upload files. Anonymous uploads are blocked to protect storage quotas.',
      code: 'UNAUTHENTICATED',
    });
  }

  const pathCheck = validatePathname(rawPathname);
  if (!pathCheck.valid) {
    return res.status(400).json({ error: `Invalid pathname: ${pathCheck.error}`, code: 'PATH_TRAVERSAL_DETECTED' });
  }

  if (!isOwnedBlobPath(rawPathname, authenticatedUser.uid, { allowGroupAttachments: true })) {
    return res.status(403).json({
      error: 'Uploads must be stored under the signed-in user ID.',
      code: 'PATH_SPOOF_FORBIDDEN',
    });
  }

  // Optional content-type hint check (block dangerous active types)
  let hintedContentType = String(req.headers['x-content-type'] || req.query?.contentType || '').split(';')[0].trim().toLowerCase();
  if (!hintedContentType && typeof payload.clientPayload === 'string' && payload.clientPayload.trim().startsWith('{')) {
    try {
      const parsedCp = JSON.parse(payload.clientPayload);
      if (parsedCp && typeof parsedCp.contentType === 'string') {
        hintedContentType = parsedCp.contentType.split(';')[0].trim().toLowerCase();
      }
    } catch (_) {}
  }
  if (hintedContentType && BLOCKED_CONTENT_TYPES.has(hintedContentType)) {
    return res.status(415).json({
      error: `Unsupported Media Type: "${hintedContentType}".`,
      code: 'UNSUPPORTED_MEDIA_TYPE',
    });
  }

  if (!candidateTokens.length) {
    return res.status(503).json({
      error: 'Blob storage is not configured on the server.',
      code: 'BLOB_STORAGE_UNCONFIGURED',
    });
  }

  try {
    const selectedToken = candidateTokens[0];
    const resolvedAccess = uploadType === 'private' || requestedAccess === 'private' ? 'private' : 'public';
    const hasCallbackOrigin = Boolean(process.env.VERCEL === '1' || process.env.VERCEL_BLOB_CALLBACK_URL);
    const jsonResponse = await handleUpload({
      body,
      request: req,
      token: selectedToken,
      onBeforeGenerateToken: async (pathname, clientPayload, multipart) => {
        const decodedCb = decodePathnamePasses(pathname, 4);
        if (
          DANGEROUS_EXTENSIONS.test(pathname) ||
          DANGEROUS_EXTENSIONS.test(decodedCb) ||
          !validatePathname(pathname).valid ||
          !isOwnedBlobPath(pathname, authenticatedUser.uid, { allowGroupAttachments: true })
        ) {
          throw new Error('Forbidden blob upload pathname.');
        }

        const tokenMeta = {
          uid: authenticatedUser.uid,
          type: uploadType,
          access: resolvedAccess,
          multipart: Boolean(multipart),
        };
        if (typeof clientPayload === 'string' && clientPayload.length > 0) {
          tokenMeta.clientPayload = clientPayload.slice(0, 1024);
        }

        return {
          allowedContentTypes: CLIENT_UPLOAD_ALLOWED_CONTENT_TYPES,
          maximumSizeInBytes: CLIENT_UPLOAD_MAX_BYTES,
          addRandomSuffix: true,
          tokenPayload: JSON.stringify(tokenMeta),
        };
      },
      ...(hasCallbackOrigin
        ? {
            onUploadCompleted: async ({ blob }) => {
              if (blob?.pathname && DANGEROUS_EXTENSIONS.test(blob.pathname)) {
                console.warn('[BLOB UPLOAD COMPLETED] Prohibited extension detected:', blob.pathname);
              }
            },
          }
        : {}),
    });

    return res.status(200).json(jsonResponse);
  } catch (err) {
    console.error('Client upload token error:', err);
    return res.status(400).json({
      error: err?.message || 'Failed to generate client upload token.',
      code: err?.code || 'CLIENT_TOKEN_ERROR',
    });
  }
}

export default async function handler(req, res) {
  if (handleCors(req, res)) return;
  applySecurityHeaders(res);
  if (!enforceRateLimit(req, res)) return;

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed. Only POST is supported.' });
  }

  const uploadType = req.headers['x-upload-type'] || req.query?.type || 'media';
  const vaultParam = req.headers['x-vault-index'] !== undefined ? req.headers['x-vault-index'] : req.query?.vault;
  const reqContentType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  const isExplicitClientTokenMode = req.query?.mode === 'client-token';

  let preReadBuffer = null;
  let preReadExhausted = false;

  if (isExplicitClientTokenMode || reqContentType === 'application/json') {
    if (isExplicitClientTokenMode && reqContentType !== 'application/json') {
      return res.status(415).json({
        error: 'Unsupported Media Type: client-token mode requires application/json.',
        code: 'UNSUPPORTED_MEDIA_TYPE',
      });
    }

    const peek = await readUpToLimit(req, MAX_CLIENT_TOKEN_JSON_BYTES);
    if (!peek.exceeded) {
      let parsedBody = peek.parsedObj;
      if (!parsedBody && peek.buffer.length > 0) {
        try {
          parsedBody = JSON.parse(peek.buffer.toString('utf8'));
        } catch (_) {
          if (isExplicitClientTokenMode) {
            return res.status(400).json({ error: 'Malformed JSON body.', code: 'INVALID_JSON' });
          }
        }
      } else if (!parsedBody && isExplicitClientTokenMode) {
        return res.status(400).json({ error: 'Request body is empty.', code: 'EMPTY_JSON_BODY' });
      }

      if (parsedBody && (isExplicitClientTokenMode || BLOB_EVENT_TYPES.has(parsedBody.type))) {
        return handleClientTokenUpload(req, res, parsedBody, uploadType, vaultParam);
      }
    } else if (isExplicitClientTokenMode) {
      return res.status(413).json({ error: 'JSON body exceeds 64KB limit.', code: 'PAYLOAD_TOO_LARGE' });
    }

    // Not a Vercel Blob client-token event; forward buffered prefix into backward-compatible binary upload path
    preReadBuffer = peek.buffer;
    preReadExhausted = peek.streamExhausted;
  }

  let authenticatedUser = null;
  try {
    authenticatedUser = await verifyFirebaseIdToken(req);
  } catch (error) {
    console.warn('Firebase token verification notice:', error.message);
  }

  const rawFilename = req.headers['x-filename'] || req.query?.filename || `upload_${Date.now()}`;

  // Clean filename before security checks so sanitization cannot introduce unsafe patterns or bypass validation
  const sanitizedFilename = String(rawFilename).replace(/[^a-zA-Z0-9_\-\.\/]/g, '_');

  // Immediate Defense: Reject dangerous file extensions (raw and decoded) immediately
  let decodedFilename = sanitizedFilename;
  try {
    decodedFilename = decodeURIComponent(decodedFilename);
  } catch (_) {}
  if (DANGEROUS_EXTENSIONS.test(sanitizedFilename) || DANGEROUS_EXTENSIONS.test(decodedFilename)) {
    return res.status(403).json({
      error: 'Prohibited file extension. Executable and script uploads are strictly forbidden.',
      code: 'PROHIBITED_EXTENSION'
    });
  }

  // 1. Mandatory Authentication Guard: All uploads (media, reels, profiles, vaults) require valid Firebase Auth
  if (!authenticatedUser) {
    return res.status(401).json({ 
      error: 'Sign in is required to upload files. Anonymous uploads are blocked to protect storage quotas.',
      code: 'UNAUTHENTICATED'
    });
  }

  // 2. Prevent path / user spoofing: authenticated users must upload to their own UID path segment
  if (!isOwnedBlobPath(sanitizedFilename, authenticatedUser.uid, { allowGroupAttachments: true })) {
    return res.status(403).json({ error: 'Uploads must be stored under the signed-in user ID.' });
  }

  try {
    // 1. Security Check: Payload Size Guard
    const contentLength = req.headers['content-length'];
    if (contentLength && parseInt(contentLength, 10) > MAX_UPLOAD_BYTES) {
      return res.status(413).json({
        error: 'Payload Too Large. Max allowed upload is 50MB.',
        code: 'PAYLOAD_TOO_LARGE'
      });
    }

    // 2. Security Check: Path Traversal & Extension Sanitizer
    const pathCheck = validatePathname(sanitizedFilename);
    if (!pathCheck.valid) {
      return res.status(400).json({ error: `Invalid pathname: ${pathCheck.error}`, code: 'PATH_TRAVERSAL_DETECTED' });
    }

    // 3. Security Check: Content-Type MIME type inspection (block missing/text/html, SVG, JS, WASM)
    if (
      !reqContentType ||
      BLOCKED_CONTENT_TYPES.has(reqContentType) ||
      !ALLOWED_MIME_PREFIXES.some(prefix => reqContentType === prefix || (prefix.endsWith('/') && reqContentType.startsWith(prefix)) || (prefix.endsWith('.') && reqContentType.startsWith(prefix)))
    ) {
      return res.status(415).json({
        error: `Unsupported Media Type: "${reqContentType || 'missing'}". Only safe images, videos, audio, and documents are permitted.`,
        code: 'UNSUPPORTED_MEDIA_TYPE'
      });
    }

    const { TOKENS, PUBLIC_VAULTS, BACKUP_VAULTS, PRIVATE_VAULTS, REELS_VAULTS, STATUS_VAULTS } = getBlobTokenPools();
    let token = '';
    let accessMode = req.headers['x-access-mode'] || req.query?.access || 'public';
    let vaultInfo = null;

    if (uploadType === 'status') {
      const vIdx = parseInt(vaultParam || '1', 10);
      const vaultConfig = STATUS_VAULTS[vIdx];

      if (!vaultConfig) {
        return res.status(400).json({
          error: `Status Vault ${vIdx} is not configured.`,
          code: 'STATUS_VAULT_TOKEN_MISSING',
          vaultIndex: vIdx,
        });
      }

      token = vaultConfig.token || '';
      accessMode = 'private';
      vaultInfo = {
        name: vaultConfig.name,
        index: vIdx,
        access: 'private',
        category: 'status',
      };
    } else if (uploadType === 'private') {
      // Check explicit 'private' BEFORE generic vaultParam fallback so type=private&vault=0 cannot downgrade to public vault 0
      const pIdx = parseInt(vaultParam || '1', 10);
      const pConfig = PRIVATE_VAULTS[pIdx] || PRIVATE_VAULTS[1];
      token = pConfig.token;
      accessMode = 'private';
      vaultInfo = {
        name: pConfig.name,
        index: PRIVATE_VAULTS[pIdx] ? pIdx : 1,
        access: 'private',
        category: 'private',
      };
    } else if (uploadType === 'reels' || uploadType === 'reel' || (vaultParam !== undefined && uploadType !== 'profile' && uploadType !== 'background')) {
      const vIdx = parseInt(vaultParam || '0', 10);
      const vaultConfig = REELS_VAULTS[vIdx];

      if (!vaultConfig) {
        return res.status(400).json({
          error: `Reels Vault ${vIdx} is not configured.`,
          code: 'REELS_VAULT_TOKEN_MISSING',
          vaultIndex: vIdx,
        });
      }

      token = vaultConfig.token || '';
      accessMode = vaultConfig.access;
      vaultInfo = {
        name: vaultConfig.name,
        index: vIdx,
        access: vaultConfig.access,
        category: 'reels',
      };
    } else if (uploadType === 'background' || uploadType === 'chat-background' || uploadType === 'wallpaper') {
      token = process.env.BLOB_READ_WRITE_TOKEN_BACKGROUNDS || TOKENS.background;
      accessMode = 'public';
      vaultInfo = {
        name: 'NEXCHAT WALLPAPERS',
        access: 'public',
        category: 'background',
      };
    } else if (uploadType === 'profile') {
      token = process.env.BLOB_READ_WRITE_TOKEN_PROFILE || TOKENS.profile;
      accessMode = 'public';
    } else {
      token = process.env.BLOB_READ_WRITE_TOKEN_MEDIA || TOKENS.media;
    }

    if (!token) {
      token = accessMode === 'private' ? (PRIVATE_VAULTS[1].token || '') : (PUBLIC_VAULTS[1].token || TOKENS.default);
    }
    const tokensToTry = accessMode === 'private'
      ? [token, ...Object.values(PRIVATE_VAULTS).map(v => v.token).filter(t => t && t !== token)].filter(Boolean)
      : [token, ...BACKUP_VAULTS.filter(t => t && t !== token)].filter(Boolean);

    // Read the entire request body buffer to enable retry/failover across backup vaults (bounded stream)
    let totalBytes = preReadBuffer ? preReadBuffer.length : 0;
    const chunks = preReadBuffer && preReadBuffer.length ? [preReadBuffer] : [];
    if (totalBytes > MAX_UPLOAD_BYTES) {
      return res.status(413).json({
        error: 'Payload Too Large. Max allowed upload is 50MB.',
        code: 'PAYLOAD_TOO_LARGE'
      });
    }
    if (!preReadExhausted) {
      for await (const chunk of req) {
        totalBytes += chunk.length;
        if (totalBytes > MAX_UPLOAD_BYTES) {
          return res.status(413).json({
            error: 'Payload Too Large. Max allowed upload is 50MB.',
            code: 'PAYLOAD_TOO_LARGE'
          });
        }
        chunks.push(chunk);
      }
    }
    const bodyBuffer = Buffer.concat(chunks);

    // Primary attempt: Route to COLD-VAULT microservice (< 500ms) with automatic multi-vault failover
    const COLD_VAULT_BLOB_URL = process.env.COLD_VAULT_BLOB_URL || 'https://cold-vault-api.vercel.app/api/blob';
    const NEXCHAT_SECRET = process.env.NEXCHAT_SECRET || '';
    let successfulBlob = null;
    let lastError = null;

    try {
      const coldResp = await fetch(COLD_VAULT_BLOB_URL, {
        method: 'POST',
        signal: AbortSignal.timeout(6000),
        headers: {
          'Content-Type': reqContentType || 'application/octet-stream',
          'x-nexchat-secret': NEXCHAT_SECRET,
          'x-filename': sanitizedFilename,
          'x-access': accessMode,
          'x-upload-type': uploadType,
          'x-vault-index': String(vaultParam || 1)
        },
        body: bodyBuffer
      });

      if (coldResp.ok) {
        const coldData = await coldResp.json();
        if (coldData && coldData.success) {
          successfulBlob = {
            url: coldData.url,
            downloadUrl: coldData.downloadUrl,
            pathname: coldData.pathname,
            contentType: coldData.contentType
          };
          if (!vaultInfo) {
            vaultInfo = { name: coldData.vaultName || 'COLD-VAULT', index: 1, access: accessMode, category: uploadType };
          }
        }
      }
    } catch (coldErr) {
      console.warn('[COLD-VAULT WARNING] Fallback to secondary local tokens:', coldErr.message);
    }

    // Secondary attempt: Local fallback tokens if COLD-VAULT unreachable
    if (!successfulBlob) {
      if (!tokensToTry.length) {
        return res.status(503).json({ error: 'Blob storage is not configured on the server.' });
      }
      for (let idx = 0; idx < tokensToTry.length; idx++) {
        const candidateToken = tokensToTry[idx];
        try {
          successfulBlob = await put(sanitizedFilename, bodyBuffer, {
            access: accessMode,
            token: candidateToken,
            contentType: reqContentType || undefined,
          });
          if (successfulBlob) break;
        } catch (err) {
          console.warn(`[BLOB VAULT WARNING] Upload attempt #${idx + 1} failed:`, err.message);
          lastError = err;
        }
      }
    }

    if (!successfulBlob) {
      throw lastError || new Error('All storage vaults failed to accept upload.');
    }

    const blob = successfulBlob;

    // If private blob, route via secure HMAC-signed streaming proxy so <img>/<video>/<a> tags work without Bearer failures
    let playableUrl = blob.url;
    if (accessMode === 'private') {
      const proxyType = vaultInfo ? (vaultInfo.category || uploadType) : (uploadType === 'media' ? 'private' : uploadType);
      const ttlSec = uploadType === 'status' ? 90000 : 604800;
      const { uid: signedUid, exp, sig } = createSignedBlobParams(blob.pathname, authenticatedUser.uid, ttlSec);
      playableUrl = `/api/serve-blob?type=${proxyType}&vault=${vaultInfo ? vaultInfo.index : 1}&pathname=${encodeURIComponent(blob.pathname)}&uid=${encodeURIComponent(signedUid)}&exp=${exp}&sig=${sig}`;
    }

    return res.status(200).json({
      url: playableUrl,
      downloadUrl: blob.downloadUrl || playableUrl,
      rawBlobUrl: blob.url,
      pathname: blob.pathname,
      contentType: blob.contentType,
      type: uploadType,
      access: accessMode,
      vault: vaultInfo ? vaultInfo.name : 'PRIMARY',
      vaultIndex: vaultInfo ? vaultInfo.index : null,
    });
  } catch (error) {
    console.error('Blob upload error:', error);
    return res.status(500).json({
      error: error.message || 'Upload failed',
      code: error.code || 'BLOB_UPLOAD_ERROR',
    });
  }
}

export const config = {
  api: {
    bodyParser: false, // Stream binary data directly to Vercel Blob
  },
};

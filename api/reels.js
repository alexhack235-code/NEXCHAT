import { enforceRateLimit, applySecurityHeaders, verifyFirebaseIdToken, handleCors, validateSafeUrl } from './_security.js';
import { firebaseConfig } from '../firebase-public-config.js';

const CANONICAL_ADMIN_UIDS = new Set([
  'demonalexander526',
  'alexhack235',
  'ZhvqSK7NNtQUP1sqszYfo1kzXSb2',
]);

const CANONICAL_ADMIN_EMAILS = new Set([
  'demonalexander526@gmail.com',
  'alexhack235@gmail.com',
  'alexandergamedeveloper74@gmail.com',
]);

function parseCsvAllowlist(rawValue, lowercase = false) {
  if (!rawValue || typeof rawValue !== 'string') return [];
  return rawValue
    .split(',')
    .map((entry) => {
      const trimmed = entry.trim();
      return lowercase ? trimmed.toLowerCase() : trimmed;
    })
    .filter(Boolean);
}

function extractBearerToken(req) {
  const authorization = String(req?.headers?.authorization || '');
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const token = match[1].trim();
  return token && token.length >= 20 ? token : null;
}

async function fetchFirestoreDocument(collectionName, docId, idToken) {
  const projectId = firebaseConfig?.projectId || 'nexchat-47326';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/${collectionName}/${encodeURIComponent(docId)}`;
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
      signal: AbortSignal.timeout ? AbortSignal.timeout(5000) : undefined,
    });
    if (!response.ok) return null;
    return await response.json();
  } catch (_) {
    return null;
  }
}

async function hasFirestoreAdminPrivilege(uid, idToken) {
  if (!uid || !idToken) return false;
  const [adminDoc, userDoc] = await Promise.all([
    fetchFirestoreDocument('admins', uid, idToken),
    fetchFirestoreDocument('users', uid, idToken),
  ]);

  if (adminDoc && adminDoc.name) {
    return true;
  }

  const userRole = String(userDoc?.fields?.role?.stringValue || '').trim().toLowerCase();
  return userRole === 'admin' || userRole === 'superadmin';
}

/**
 * Unified Server-Verified Reels Admin Check (aligned with firestore.rules isSuperAdmin()).
 * Never trusts client-supplied UID/role/admin headers or body flags.
 */
export async function verifyReelsAdmin(req) {
  const idToken = extractBearerToken(req);
  if (!idToken) return null;

  const verifiedUser = await verifyFirebaseIdToken(req);
  if (!verifiedUser || !verifiedUser.uid) return null;

  const allowedUids = new Set([
    ...CANONICAL_ADMIN_UIDS,
    ...parseCsvAllowlist(process.env.SUPER_ADMIN_UIDS, false),
    ...parseCsvAllowlist(process.env.ADMIN_UIDS, false),
  ]);

  if (allowedUids.has(verifiedUser.uid)) {
    return verifiedUser;
  }

  const normalizedEmail = String(verifiedUser.email || '').trim().toLowerCase();
  const allowedEmails = new Set([
    ...CANONICAL_ADMIN_EMAILS,
    ...parseCsvAllowlist(process.env.ADMIN_EMAILS, true),
  ]);

  if (verifiedUser.emailVerified === true && normalizedEmail && allowedEmails.has(normalizedEmail)) {
    return verifiedUser;
  }

  const hasFirestoreRole = await hasFirestoreAdminPrivilege(verifiedUser.uid, idToken);
  if (hasFirestoreRole) {
    return verifiedUser;
  }

  return null;
}

/**
 * /api/reels - Server-Gated Reels Endpoint (Under Development Lock for Non-Admins)
 */
export default async function handler(req, res) {
  applySecurityHeaders(res);
  if (handleCors(req, res)) return;

  if (!enforceRateLimit(req, res)) {
    return;
  }

  const action = String(req.query?.action || '').trim().toLowerCase();

  if (req.method === 'GET') {
    const adminUser = await verifyReelsAdmin(req);

    if (action === 'admin-status') {
      if (!adminUser) {
        return res.status(403).json({
          authorized: false,
          underDevelopment: true,
        });
      }
      return res.status(200).json({
        authorized: true,
        uid: adminUser.uid,
        email: adminUser.email || null,
      });
    }

    if (!adminUser) {
      return res.status(403).json({
        authorized: false,
        underDevelopment: true,
        feed: [],
      });
    }

    const { id } = req.query || {};
    if (id) {
      return res.status(200).json({
        authorized: true,
        id,
        status: 'ready',
        message: 'Reel stream is optimized and ready for playback',
        streamUrl: `/api/serve-blob?type=reels&pathname=${encodeURIComponent(id)}`,
      });
    }

    return res.status(200).json({
      authorized: true,
      status: 'online',
      service: 'CamShot Stream Ingestion API',
      feed: [],
      timestamp: Date.now(),
    });
  }

  if (req.method === 'POST') {
    const adminUser = await verifyReelsAdmin(req);

    if (action === 'verify-admin') {
      if (!adminUser) {
        return res.status(403).json({
          authorized: false,
          underDevelopment: true,
        });
      }
      return res.status(200).json({
        authorized: true,
        uid: adminUser.uid,
        email: adminUser.email || null,
      });
    }

    if (!adminUser) {
      return res.status(403).json({
        authorized: false,
        underDevelopment: true,
        error: 'Reels is currently under development. Verified admin access required.',
        code: 'REELS_UNDER_DEVELOPMENT',
      });
    }

    try {
      const body = req.body || {};
      const {
        videoUrl,
        thumbnailUrl = '',
        rawBlobUrl = '',
        pathname = '',
        vault = 'Cloudinary Vault Pool',
        vaultIndex = 0,
        access = 'public',
        duration = 0,
        qualityMode = 'hd',
        caption = '',
        sound = 'Original Audio',
        audioUrl = '',
        authorName,
        authorPic = '',
        publishingIdentity = 'primary',
        sourceResolution = null,
      } = body;

      if (!videoUrl || typeof videoUrl !== 'string' || !validateSafeUrl(videoUrl.trim()).safe) {
        return res.status(400).json({
          error: !videoUrl ? 'Missing required field: videoUrl' : 'Invalid or unsafe videoUrl',
          code: !videoUrl ? 'MISSING_VIDEO_URL' : 'INVALID_VIDEO_URL',
        });
      }

      const optionalUrls = [
        ['thumbnailUrl', thumbnailUrl],
        ['audioUrl', audioUrl],
        ['rawBlobUrl', rawBlobUrl],
      ];
      for (const [field, val] of optionalUrls) {
        if (val !== undefined && val !== null && String(val).trim() !== '') {
          if (typeof val !== 'string' || !validateSafeUrl(val.trim()).safe) {
            return res.status(400).json({
              error: `Invalid or unsafe ${field}`,
              code: 'INVALID_MEDIA_URL',
            });
          }
        }
      }

      const trimmedAuthorPic = typeof authorPic === 'string' ? authorPic.trim() : '';
      if (trimmedAuthorPic && trimmedAuthorPic !== 'favicon.png' && !validateSafeUrl(trimmedAuthorPic).safe) {
        return res.status(400).json({
          error: 'Invalid or unsafe authorPic URL',
          code: 'INVALID_AUTHOR_PIC_URL',
        });
      }

      const safeVideoUrl = videoUrl.trim();
      const safeThumbnailUrl = typeof thumbnailUrl === 'string' ? thumbnailUrl.trim() : '';
      const safeRawBlobUrl = (typeof rawBlobUrl === 'string' && rawBlobUrl.trim()) ? rawBlobUrl.trim() : safeVideoUrl;
      const safeAudioUrl = typeof audioUrl === 'string' ? audioUrl.trim() : '';
      const safeAuthorPic = trimmedAuthorPic || 'favicon.png';

      const safePublishingIdentity = (publishingIdentity && ['primary', 'creator', 'general', 'custom'].includes(publishingIdentity))
        ? (publishingIdentity === 'creator' || publishingIdentity === 'custom' ? 'creator' : 'primary')
        : 'primary';

      const reelId = `reel_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
      const effectiveAuthorId = adminUser.uid;
      const effectiveAuthorName = (typeof authorName === 'string' && authorName.trim())
        ? authorName.trim().slice(0, 60)
        : (adminUser.email ? adminUser.email.split('@')[0] : 'Admin');

      const reelRecord = {
        id: reelId,
        videoUrl: safeVideoUrl,
        thumbnailUrl: safeThumbnailUrl,
        rawBlobUrl: safeRawBlobUrl,
        pathname: pathname || '',
        vault,
        vaultIndex: Number(vaultIndex) || 0,
        access,
        duration: Number(duration) || 0,
        qualityMode,
        caption: (caption || '').trim(),
        sound: sound || `Original Audio — @${effectiveAuthorName}`,
        audioUrl: safeAudioUrl,
        authorId: effectiveAuthorId,
        authorName: effectiveAuthorName,
        authorPic: safeAuthorPic,
        publishingIdentity: safePublishingIdentity,
        sourceResolution: sourceResolution ? {
          width: Number(sourceResolution.width) || 0,
          height: Number(sourceResolution.height) || 0,
        } : null,
        likesCount: 0,
        commentsCount: 0,
        sharesCount: 0,
        viewsCount: 1,
        status: 'published',
        createdAt: new Date().toISOString(),
      };

      return res.status(201).json({
        success: true,
        id: reelId,
        message: 'Reel published to CamShot stream successfully',
        reel: reelRecord,
      });
    } catch (err) {
      console.error('[REELS API ERROR]', err);
      return res.status(500).json({
        error: err.message || 'Internal server error while publishing reel',
        code: 'REEL_PUBLISH_FAILED',
      });
    }
  }

  res.setHeader('Allow', ['GET', 'POST']);
  return res.status(405).json({ error: `Method ${req.method} Not Allowed` });
}

import crypto from 'crypto';
import { applySecurityHeaders, handleCors, enforceRateLimit, authenticateRequest } from './_security.js';

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

/**
 * NEXCHAT /api/livekit-token (routed via /api/heal?mode=livekit-token to stay within Vercel function limits)
 * Issues signed HS256 LiveKit Access Tokens for authenticated users when LIVEKIT_API_KEY/SECRET are set.
 */
export default async function handleLivekitTokenRequest(req, res) {
  applySecurityHeaders(res);
  if (handleCors(req, res)) return;

  if (!enforceRateLimit(req, res, 30)) {
    return;
  }

  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { user, hasValidSecret } = await authenticateRequest(req);
  if (!user && !hasValidSecret) {
    return res.status(401).json({
      error: 'Unauthorized. Valid Firebase session token required for LiveKit room tokens.',
      code: 'AUTH_REQUIRED'
    });
  }

  const rawRoom = req.query?.room || req.body?.room || '';
  const room = String(rawRoom).trim();
  if (!/^[a-zA-Z0-9_.:-]{1,128}$/.test(room)) {
    return res.status(400).json({ error: 'Valid room parameter is required.' });
  }

  const rawIdentity = req.query?.identity || req.body?.identity || user?.uid || 'user';
  const cleanIdentity = String(rawIdentity).replace(/[^a-zA-Z0-9_.@-]/g, '_').slice(0, 128) || 'user';
  const subject = user?.uid ? `${user.uid}:${cleanIdentity}`.slice(0, 160) : cleanIdentity;

  const apiKey = String(process.env.LIVEKIT_API_KEY || '').trim();
  const apiSecret = String(process.env.LIVEKIT_API_SECRET || '').trim();
  const wsUrl = String(process.env.LIVEKIT_WS_URL || '').trim() || null;

  if (!apiKey || !apiSecret) {
    return res.status(200).json({
      ok: false,
      configured: false,
      token: null,
      wsUrl,
      message: 'LiveKit credentials not configured in environment.'
    });
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const ttlSec = 3600;
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(JSON.stringify({
    iss: apiKey,
    sub: subject,
    name: cleanIdentity,
    iat: nowSec,
    nbf: nowSec - 10,
    exp: nowSec + ttlSec,
    jti: crypto.randomUUID(),
    video: {
      room,
      roomJoin: true,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true
    }
  }));

  const signingInput = `${header}.${payload}`;
  const signature = base64UrlEncode(
    crypto.createHmac('sha256', apiSecret).update(signingInput).digest()
  );

  return res.status(200).json({
    ok: true,
    configured: true,
    token: `${signingInput}.${signature}`,
    wsUrl,
    expiresIn: ttlSec
  });
}

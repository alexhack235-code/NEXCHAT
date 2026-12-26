/**
 * NEXCHAT Fortress Internal Authentication & Origin Gatekeeper Middleware
 * Enforces zero-trust air-gap architecture: direct backend calls without valid
 * x-defender-origin-secret or x-internal-auth header from Fortress Cloud Defender
 * WAF proxy are rejected with 403 Forbidden.
 * 
 * STRICT COMPLIANCE:
 * - Strictly 0 Unicode emojis
 * - Pure Windows CRLF line endings
 */

const crypto = require('crypto');

const DEV_EPHEMERAL = process.env.NEXIUM_DEV_EPHEMERAL === '1';

function resolveSecret(envName) {
  const val = (process.env[envName] || '').trim();
  if (val) {
    return val;
  }
  if (DEV_EPHEMERAL) {
    const ephemeral = crypto.randomBytes(32).toString('hex');
    console.warn(`[SECURITY WARN] ${envName} is unset; using ephemeral CSPRNG secret (NEXIUM_DEV_EPHEMERAL=1).`);
    return ephemeral;
  }
  console.error(`[SECURITY ERROR] ${envName} is not configured. Direct backend auth will fail closed unless NEXIUM_DEV_EPHEMERAL=1.`);
  return null;
}

const DEFENDER_SECRET = resolveSecret('DEFENDER_ORIGIN_SECRET');
const INTERNAL_SECRET = resolveSecret('INTERNAL_SECRET');

function timingSafeStringEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) {
    return false;
  }
  const digestA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const digestB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

function internalAuth(req, res, next) {
  // Allow health check endpoint for Render/Kubernetes keep-alive
  if (req.path === '/health' || req.path === '/ping' || req.path === '/api/health') {
    return next();
  }

  // Allow preflight OPTIONS to negotiate headers if applicable
  if (req.method === 'OPTIONS') {
    return next();
  }

  // Incoming traffic MUST carry the Defender origin secret or internal auth
  const incomingSecret = req.headers['x-defender-origin-secret'] || req.headers['x-internal-auth'];
  const defenderOk = Boolean(DEFENDER_SECRET && timingSafeStringEqual(incomingSecret, DEFENDER_SECRET));
  const internalOk = Boolean(INTERNAL_SECRET && timingSafeStringEqual(incomingSecret, INTERNAL_SECRET));

  if (!defenderOk && !internalOk) {
    return res.status(403).json({
      error: 'ACCESS_DENIED_DIRECT_BACKEND_FORBIDDEN',
      message: 'Direct backend connection rejected. Traffic must route exclusively through Fortress Defender.'
    });
  }

  next();
}

module.exports = internalAuth;
module.exports.internalAuth = internalAuth;
module.exports.timingSafeStringEqual = timingSafeStringEqual;
module.exports.DEFENDER_SECRET = DEFENDER_SECRET;
module.exports.INTERNAL_SECRET = INTERNAL_SECRET;

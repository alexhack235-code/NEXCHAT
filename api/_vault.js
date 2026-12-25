import { enforceRateLimit, applySecurityHeaders, handleCors, authenticateRequest } from './_security.js';

/**
 * NEXCHAT /api/vault - Secure Media Storage Target Gateway
 * Routed via /api/imagekit-auth?mode=vault in production to stay within Vercel Hobby function limits.
 */

const COLD_VAULT_API_URL = process.env.COLD_VAULT_API_URL || 'https://cold-vault-api.vercel.app/api/vault';
const NEXCHAT_SECRET = process.env.NEXCHAT_SECRET || '';

export default async function handleVaultRequest(req, res) {
  applySecurityHeaders(res);
  if (handleCors(req, res)) return;

  if (!enforceRateLimit(req, res, 40)) return;

  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const { authenticated } = await authenticateRequest(req);
  if (!authenticated) {
    return res.status(401).json({
      error: 'Unauthorized. Valid Firebase session token or app signature required for vault gateway.',
      code: 'AUTH_REQUIRED'
    });
  }

  const parseUpstreamJson = async (resp) => {
    const raw = await resp.text();
    try {
      return JSON.parse(raw);
    } catch (_) {
      return { error: raw ? raw.slice(0, 300) : `Upstream HTTP ${resp.status}` };
    }
  };

  if (req.method === 'GET') {
    try {
      const resp = await fetch(COLD_VAULT_API_URL, {
        headers: { 'x-nexchat-secret': NEXCHAT_SECRET },
        signal: AbortSignal.timeout ? AbortSignal.timeout(5000) : undefined
      });
      const data = await parseUpstreamJson(resp);
      return res.status(resp.status).json(data);
    } catch (err) {
      return res.status(502).json({ error: 'Cold Vault unreachable', details: err.message });
    }
  }

  try {
    const forwardBody = typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {});
    const resp = await fetch(COLD_VAULT_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-nexchat-secret': NEXCHAT_SECRET
      },
      body: forwardBody,
      signal: AbortSignal.timeout ? AbortSignal.timeout(5000) : undefined
    });
    const data = await parseUpstreamJson(resp);
    return res.status(resp.status).json(data);
  } catch (err) {
    return res.status(500).json({ error: 'Vault dispatch error', details: err.message });
  }
}

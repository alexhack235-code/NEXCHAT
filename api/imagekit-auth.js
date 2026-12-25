import crypto from 'crypto';
import { applySecurityHeaders, handleCors, enforceRateLimit, authenticateRequest } from './_security.js';
import handleVaultRequest from './_vault.js';
import handleTelegramStickers from './_telegram-stickers.js';

/**
 * NEXCHAT Multi-Vault ImageKit Authentication & Token Gateway
 * Supports dynamic rotation and cascading failover across 1 to 30 ImageKit accounts.
 * Provides 20 GB to 600 GB/month of high-speed bandwidth with zero server egress costs.
 */

// Global in-memory rotation pointer for load balancing
let roundRobinIndex = 0;

/**
 * Discovers all active ImageKit vault configurations strictly from environment variables (1 to 30).
 */
function getActiveImageKitVaults() {
  const vaults = [];

  // Check indexed vaults: 1 through 30 in environment
  for (let i = 1; i <= 30; i++) {
    const pub = process.env[`IMAGEKIT_PUBLIC_KEY_${i}`];
    const priv = process.env[`IMAGEKIT_PRIVATE_KEY_${i}`];
    const url = process.env[`IMAGEKIT_URL_ENDPOINT_${i}`];

    if (pub && priv && url) {
      vaults.push({
        index: i,
        name: `ImageKit Vault ${i}`,
        publicKey: pub.trim(),
        privateKey: priv.trim(),
        urlEndpoint: url.trim().replace(/\/+$/, '')
      });
    }
  }

  // Fallback to primary unindexed keys if provided
  if (!vaults.length && process.env.IMAGEKIT_PRIVATE_KEY) {
    vaults.push({
      index: 1,
      name: 'ImageKit Vault 1 (Default)',
      publicKey: (process.env.IMAGEKIT_PUBLIC_KEY || '').trim(),
      privateKey: process.env.IMAGEKIT_PRIVATE_KEY.trim(),
      urlEndpoint: (process.env.IMAGEKIT_URL_ENDPOINT || '').trim().replace(/\/+$/, '')
    });
  }

  return vaults.sort((a, b) => a.index - b.index);
}

export default async function handler(req, res) {
  const pathname = (req.url || '').split('?')[0];
  if (req.query?.mode === 'vault' || pathname === '/api/vault') {
    return handleVaultRequest(req, res);
  }
  if (req.query?.mode === 'telegram-stickers' || pathname === '/api/telegram-stickers') {
    return handleTelegramStickers(req, res);
  }

  applySecurityHeaders(res);
  if (handleCors(req, res)) return;

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  if (!enforceRateLimit(req, res, 30)) return;

  const { authenticated } = await authenticateRequest(req);
  if (!authenticated) {
    return res.status(401).json({
      error: 'Unauthorized. Valid Firebase session token required for ImageKit authentication.',
      code: 'AUTH_REQUIRED'
    });
  }

  const vaults = getActiveImageKitVaults();

  if (!vaults.length) {
    return res.status(200).json({
      configured: false,
      totalActiveVaults: 0,
      availableVaultIndices: [],
      error: 'No active ImageKit vaults configured.'
    });
  }

  // Select vault: explicit request index (?vault=3) OR round-robin rotation
  let selectedVault = vaults[0];
  const requestedIdx = parseInt(req.query.vault, 10);

  if (!isNaN(requestedIdx)) {
    const found = vaults.find(v => v.index === requestedIdx);
    if (found) selectedVault = found;
  } else {
    selectedVault = vaults[roundRobinIndex % vaults.length];
    roundRobinIndex = (roundRobinIndex + 1) % vaults.length;
  }

  try {
    const rawToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
    const token = /^[a-zA-Z0-9_-]{8,128}$/.test(rawToken) ? rawToken : crypto.randomUUID();
    const nowSec = Math.floor(Date.now() / 1000);
    const reqExpire = parseInt(req.query.expire, 10);
    const expire = Number.isFinite(reqExpire)
      ? Math.max(nowSec + 60, Math.min(nowSec + 3600, reqExpire))
      : nowSec + 1800; // 30 minutes default, clamped to [60s, 3600s]

    const signature = crypto
      .createHmac('sha1', selectedVault.privateKey)
      .update(token + expire)
      .digest('hex');

    return res.status(200).json({
      vaultIndex: selectedVault.index,
      vaultName: selectedVault.name,
      totalActiveVaults: vaults.length,
      availableVaultIndices: vaults.map(v => v.index),
      token,
      expire: Number(expire),
      signature,
      publicKey: selectedVault.publicKey,
      urlEndpoint: selectedVault.urlEndpoint
    });
  } catch (err) {
    return res.status(500).json({ error: 'Signature generation failed', details: err.message });
  }
}

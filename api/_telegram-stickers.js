import { applySecurityHeaders, handleCors, enforceRateLimit, authenticateRequest } from './_security.js';

const TELEGRAM_API_BASE = 'https://api.telegram.org';
const SET_NAME_REGEX = /^[A-Za-z0-9_]{1,64}$/;
const FILE_ID_REGEX = /^[A-Za-z0-9_-]{8,180}$/;
const BOT_TOKEN_REGEX = /^\d{6,14}:[A-Za-z0-9_-]{25,80}$/;
const MAX_STICKERS_PER_SET = 80;
const MAX_STICKER_BYTES = 2 * 1024 * 1024; // 2MB hard cap

export function extractTelegramSetName(rawInput) {
  const text = String(rawInput || '').trim();
  if (!text) return '';

  // Support https://t.me/addstickers/<name>, t.me/addemoji/<name>, tg://addstickers?set=<name>
  const urlMatch = text.match(/(?:t\.me|telegram\.me)\/(?:addstickers|addemoji)\/([A-Za-z0-9_]{1,64})/i);
  if (urlMatch) return urlMatch[1];

  const tgSchemeMatch = text.match(/[?&]set=([A-Za-z0-9_]{1,64})/i);
  if (tgSchemeMatch) return tgSchemeMatch[1];

  const cleaned = text.replace(/^@/, '').trim();
  return SET_NAME_REGEX.test(cleaned) ? cleaned : '';
}

function resolveBotToken(req) {
  const envToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  if (envToken && BOT_TOKEN_REGEX.test(envToken)) {
    return envToken;
  }
  const hdrToken = String(req.headers['x-telegram-bot-token'] || '').trim();
  if (hdrToken && BOT_TOKEN_REGEX.test(hdrToken)) {
    return hdrToken;
  }
  return '';
}

async function fetchWithTimeout(url, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function guessMimeType(filePath, headerType, stickerMeta = {}) {
  const lower = String(filePath || '').toLowerCase();
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.tgs')) return 'application/x-tgsticker';
  if (headerType && /^(image\/(webp|png|gif|jpeg)|video\/(webm|mp4))/i.test(headerType)) {
    return headerType.split(';')[0].trim().toLowerCase();
  }
  return stickerMeta.is_video ? 'video/webm' : 'image/webp';
}

export default async function handleTelegramStickers(req, res) {
  applySecurityHeaders(res);
  if (handleCors(req, res)) return;

  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  if (!enforceRateLimit(req, res)) return;

  const { authenticated } = await authenticateRequest(req);
  if (!authenticated) {
    return res.status(401).json({
      ok: false,
      error: 'Unauthorized. Valid Firebase session token required to access Telegram sticker gateway.',
      code: 'AUTH_REQUIRED'
    });
  }

  const botToken = resolveBotToken(req);
  if (!botToken) {
    return res.status(200).json({
      ok: false,
      needsBotToken: true,
      error: 'Telegram Bot Token missing. Enter a @BotFather token or set TELEGRAM_BOT_TOKEN in Vercel.'
    });
  }

  const rawSet = req.query?.set || req.query?.pack || '';
  const rawFileId = req.query?.fileId || req.query?.file_id || '';

  // Route 1: Fetch sticker binary as DataURL cleanly (keeps bot token server-side)
  if (rawFileId) {
    const fileId = String(rawFileId).trim();
    if (!FILE_ID_REGEX.test(fileId)) {
      return res.status(400).json({ ok: false, error: 'Invalid Telegram fileId' });
    }

    try {
      const metaResp = await fetchWithTimeout(
        `${TELEGRAM_API_BASE}/bot${botToken}/getFile?file_id=${encodeURIComponent(fileId)}`,
        10000
      );
      const metaJson = await metaResp.json();
      if (!metaResp.ok || !metaJson?.ok || !metaJson?.result?.file_path) {
        return res.status(404).json({
          ok: false,
          error: metaJson?.description || 'Failed to resolve Telegram sticker file path'
        });
      }

      const filePath = String(metaJson.result.file_path).replace(/^\/+/, '');
      if (filePath.includes('..') || !/^[A-Za-z0-9_./-]+$/.test(filePath)) {
        return res.status(400).json({ ok: false, error: 'Unsafe Telegram file path rejected' });
      }

      const binResp = await fetchWithTimeout(
        `${TELEGRAM_API_BASE}/file/bot${botToken}/${filePath}`,
        15000
      );
      if (!binResp.ok) {
        return res.status(502).json({ ok: false, error: `Telegram CDN returned HTTP ${binResp.status}` });
      }

      const contentLen = Number(binResp.headers.get('content-length') || 0);
      if (contentLen > MAX_STICKER_BYTES) {
        return res.status(413).json({ ok: false, error: 'Sticker file exceeds 2MB safety cap' });
      }

      const buf = Buffer.from(await binResp.arrayBuffer());
      if (buf.byteLength > MAX_STICKER_BYTES) {
        return res.status(413).json({ ok: false, error: 'Sticker buffer exceeds 2MB safety cap' });
      }

      const mimeType = guessMimeType(filePath, binResp.headers.get('content-type'));
      if (mimeType === 'application/x-tgsticker') {
        return res.status(415).json({ ok: false, error: 'Raw TGS vector file requested without raster thumbnail' });
      }

      const dataUrl = `data:${mimeType};base64,${buf.toString('base64')}`;
      return res.status(200).json({
        ok: true,
        mimeType,
        size: buf.byteLength,
        isVideoSticker: mimeType.startsWith('video/'),
        dataUrl
      });
    } catch (err) {
      return res.status(502).json({ ok: false, error: err?.message || 'Telegram file fetch failed' });
    }
  }

  // Route 2: Fetch sticker pack manifest via getStickerSet
  const setName = extractTelegramSetName(rawSet);
  if (!setName) {
    return res.status(400).json({
      ok: false,
      error: 'Provide a valid Telegram sticker pack link (t.me/addstickers/...) or pack name.'
    });
  }

  try {
    const apiResp = await fetchWithTimeout(
      `${TELEGRAM_API_BASE}/bot${botToken}/getStickerSet?name=${encodeURIComponent(setName)}`,
      12000
    );
    const data = await apiResp.json();
    if (!apiResp.ok || !data?.ok || !data?.result) {
      return res.status(apiResp.status === 401 ? 401 : 404).json({
        ok: false,
        needsBotToken: apiResp.status === 401,
        error: data?.description || 'Sticker pack not found on Telegram'
      });
    }

    const pack = data.result;
    const rawStickers = Array.isArray(pack.stickers) ? pack.stickers.slice(0, MAX_STICKERS_PER_SET) : [];
    const stickers = rawStickers.map((st, idx) => {
      const thumbId = st?.thumbnail?.file_id || st?.thumb?.file_id || '';
      const isAnimatedTgs = Boolean(st?.is_animated);
      const isVideoWebm = Boolean(st?.is_video);
      // .tgs (gzipped Lottie) cannot render inside <img> directly; prefer Telegram's pre-rendered WebP/JPG thumbnail
      const fetchFileId = isAnimatedTgs ? (thumbId || '') : (st?.file_id || thumbId || '');
      return {
        index: idx,
        file_id: st?.file_id || '',
        fetch_file_id: fetchFileId,
        file_unique_id: st?.file_unique_id || `${setName}_${idx}`,
        emoji: st?.emoji || '',
        is_animated: isAnimatedTgs,
        is_video: !isAnimatedTgs && isVideoWebm,
        width: st?.width || 512,
        height: st?.height || 512
      };
    }).filter((item) => Boolean(item.fetch_file_id));

    return res.status(200).json({
      ok: true,
      name: pack.name || setName,
      title: pack.title || pack.name || setName,
      totalInPack: Array.isArray(pack.stickers) ? pack.stickers.length : stickers.length,
      stickers
    });
  } catch (err) {
    return res.status(502).json({ ok: false, error: err?.message || 'Telegram API unreachable' });
  }
}

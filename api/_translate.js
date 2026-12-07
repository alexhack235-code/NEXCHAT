import { translate } from '../lib/translator.js';
import { enforceRateLimit, applySecurityHeaders, handleCors, authenticateRequest } from './_security.js';

/**
 * NEXCHAT /api/translate (routed via /api/chat?mode=translate)
 * POST /api/translate accepts { text, targetLang, sourceLang }
 * Requires valid Firebase ID token or X-Nexchat-Secret header.
 * Returns ONLY { translatedText, detectedLang, targetLang }
 */

export default async function handleTranslateRequest(req, res) {
  applySecurityHeaders(res);
  if (handleCors(req, res)) return;

  if (!enforceRateLimit(req, res, 50)) {
    return;
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { authenticated } = await authenticateRequest(req);
  if (!authenticated) {
    return res.status(401).json({
      error: 'Unauthorized: authentication or valid secret required',
      code: 'AUTH_REQUIRED'
    });
  }

  try {
    const {
      text = '',
      message = '',
      targetLang = 'English',
      sourceLang = 'auto'
    } = req.body || {};

    const rawText = (text || message || '').trim();
    if (!rawText) {
      return res.status(200).json({
        translatedText: '',
        detectedLang: 'unknown',
        targetLang: targetLang || 'English',
        result: '',
        response: ''
      });
    }

    const outcome = await translate(rawText, targetLang, sourceLang);

    return res.status(200).json({
      translatedText: outcome.translatedText,
      detectedLang: outcome.detectedLang,
      targetLang: outcome.targetLang,
      result: outcome.translatedText,
      response: outcome.translatedText
    });
  } catch (error) {
    return res.status(500).json({
      error: 'Translation processing error',
      details: error.message
    });
  }
}

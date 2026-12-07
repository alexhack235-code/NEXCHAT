import { enforceRateLimit, applySecurityHeaders, handleCors, validateSafeUrl, authenticateRequest } from './_security.js';

/**
 * NEXCHAT /api/transcribe - Silent Cloud Function for Audio Speech-to-Text Transcription
 * 
 * Rules:
 * - Hidden system instruction: Dedicated speech transcriber.
 * - User data: audio inlineData.
 * - Zero conversational intro.
 * - If silent or inaudible: "No speech detected" (or "Audio is not clear enough to be translated.").
 * - ZERO database writes, ZERO notifications, ZERO chat messages.
 */

function getApiKeys() {
  const keys = [];
  if (process.env.GEMINI_BACKUP_KEY) keys.push(process.env.GEMINI_BACKUP_KEY.trim());
  if (process.env.GEMINI_API_KEY) keys.push(process.env.GEMINI_API_KEY.trim());
  if (process.env.GEMINI_API_KEY_1) keys.push(process.env.GEMINI_API_KEY_1.trim());
  if (process.env.GEMINI_API_KEY_2) keys.push(process.env.GEMINI_API_KEY_2.trim());
  if (process.env.GEMINI_API_KEYS) {
    process.env.GEMINI_API_KEYS.split(',').forEach(k => {
      const trimmed = k.trim();
      if (trimmed && !keys.includes(trimmed)) keys.push(trimmed);
    });
  }
  return keys;
}

let globalKeyCounter = 0;

const CANDIDATE_MODELS = [
  'gemini-2.0-flash',
  'gemini-1.5-flash'
];

export default async function handler(req, res) {
  applySecurityHeaders(res);
  if (handleCors(req, res)) return;

  if (!enforceRateLimit(req, res)) {
    return;
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { authenticated } = await authenticateRequest(req);
  if (!authenticated) {
    return res.status(401).json({
      error: 'Unauthorized. Valid Firebase session token or app signature required for transcription.',
      code: 'AUTH_REQUIRED'
    });
  }

  const {
    audio = null,
    audioUrl = null,
    audioMimeType = 'audio/webm',
    targetLang = 'en',
    messageId = null
  } = req.body || {};

  const rawAudio = audio || audioUrl;
  if (!rawAudio) {
    return res.status(200).json({ success: true, result: '', response: '', transcript: '' });
  }

  // Reject raw client blob: URLs
  if (typeof rawAudio === 'string' && rawAudio.startsWith('blob:')) {
    return res.status(400).json({ error: 'Cannot process blob: URLs on server. Provide base64 audio data.' });
  }

  let base64Audio = '';
  let aMime = (audioMimeType || 'audio/webm').split(';')[0].trim().toLowerCase();

  if (typeof rawAudio === 'string') {
    if (rawAudio.startsWith('http://') || rawAudio.startsWith('https://')) {
      const urlCheck = validateSafeUrl(rawAudio);
      if (!urlCheck.safe) {
        return res.status(403).json({
          error: urlCheck.reason || 'Blocked unsafe audio URL',
          code: 'SSRF_PROHIBITED'
        });
      }
      const audioController = new AbortController();
      const audioTimer = setTimeout(() => audioController.abort(), 5000);
      try {
        const fetchRes = await fetch(rawAudio, {
          redirect: 'manual',
          signal: audioController.signal
        });
        if (fetchRes.status >= 300 && fetchRes.status < 400) {
          return res.status(403).json({
            error: 'Audio URL redirects are blocked for security',
            code: 'SSRF_REDIRECT_BLOCKED'
          });
        }
        if (fetchRes.ok) {
          const contentLen = Number(fetchRes.headers.get('content-length') || 0);
          if (contentLen > 15 * 1024 * 1024) {
            return res.status(413).json({ error: 'Audio payload exceeds 15MB safety limit' });
          }
          const cType = fetchRes.headers.get('content-type');
          if (cType) aMime = cType.split(';')[0].trim().toLowerCase();
          const buffer = await fetchRes.arrayBuffer();
          if (buffer.byteLength > 15 * 1024 * 1024) {
            return res.status(413).json({ error: 'Audio payload exceeds 15MB safety limit' });
          }
          base64Audio = Buffer.from(buffer).toString('base64');
        }
      } catch (fetchErr) {
        console.warn('[Transcribe API] Failed to fetch audio URL:', fetchErr.message);
      } finally {
        clearTimeout(audioTimer);
      }
    } else if (rawAudio.startsWith('data:')) {
      const matches = rawAudio.match(/^data:([^;]+)(?:;[^,]*)?;base64,(.+)$/);
      if (matches) {
        aMime = matches[1].split(';')[0].trim().toLowerCase();
        base64Audio = matches[2];
      } else {
        base64Audio = rawAudio.split(',')[1] || rawAudio;
      }
    } else {
      base64Audio = rawAudio;
    }
  }

  const SUPPORTED_AUDIO_MIMES = ['audio/webm', 'audio/mp3', 'audio/mpeg', 'audio/ogg', 'audio/wav', 'audio/aac', 'audio/flac', 'audio/m4a'];
  if (!SUPPORTED_AUDIO_MIMES.includes(aMime)) {
    aMime = 'audio/webm';
  }

  if (!base64Audio) {
    return res.status(200).json({ success: true, result: '', response: '', transcript: '' });
  }

  const systemInstruction = `You are a dedicated, high-fidelity audio transcriber.
Your ONLY role is to listen to the provided audio and transcribe the spoken words accurately into ${targetLang || 'English'}.
STRICT OUTPUT RULES:
- Output ONLY the exact spoken transcript.
- If there is no speech, or if the audio is silent or unintelligible, output EXACTLY:
Audio is not clear enough to be translated.
- NEVER output code, markdown code fences, greetings, or conversational remarks.
- NEVER output preamble like "Here is the transcription:".`;

  const payload = {
    contents: [
      {
        role: 'user',
        parts: [
          {
            inlineData: {
              mimeType: aMime,
              data: base64Audio.trim().replace(/\r?\n|\r/g, '')
            }
          },
          {
            text: `Transcribe the spoken audio into ${targetLang || 'English'}. Return only the spoken words or "Audio is not clear enough to be translated."`
          }
        ]
      }
    ],
    systemInstruction: {
      parts: [{ text: systemInstruction }]
    },
    generationConfig: {
      temperature: 0.1,
      maxOutputTokens: 512
    }
  };

  const keys = getApiKeys();
  const startIdx = (globalKeyCounter++) % (keys.length || 1);

  for (let step = 0; step < keys.length; step++) {
    const kIdx = (startIdx + step) % keys.length;
    const key = keys[kIdx];

    for (const model of CANDIDATE_MODELS) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
        const geminiResp = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': key
          },
          body: JSON.stringify(payload),
          signal: controller.signal
        });

        if (geminiResp.ok) {
          const data = await geminiResp.json();
          let candidateText = (data.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();

          if (!candidateText || candidateText.includes('```')) {
            candidateText = "Audio is not clear enough to be translated.";
          } else {
            candidateText = candidateText
              .replace(/^(?:(?:sure,?\s*)?(?:here is (?:the|your) (?:audio )?(?:transcript|transcription|translation):?|transcript:?|transcription:?)\s*)/i, '')
              .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
              .trim();
          }

          return res.status(200).json({
            success: true,
            result: candidateText,
            response: candidateText,
            transcript: candidateText,
            messageId
          });
        }
      } catch (_) {
        break;
      } finally {
        clearTimeout(timer);
      }
    }
  }

  return res.status(200).json({
    success: true,
    result: "Audio is not clear enough to be translated.",
    response: "Audio is not clear enough to be translated.",
    transcript: "",
    messageId,
    fallback: true
  });
}

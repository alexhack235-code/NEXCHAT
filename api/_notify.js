import { applySecurityHeaders, handleCors, enforceRateLimit, authenticateRequest, validateSafeUrl } from './_security.js';

/**
 * NEXCHAT /api/notify (routed via /api/heal?mode=notify to stay within Vercel function limits)
 * Dispatches FCM Web Push notifications for authenticated users.
 */
export default async function handleNotifyRequest(req, res) {
  applySecurityHeaders(res);
  if (handleCors(req, res)) return;

  if (!enforceRateLimit(req, res, 40)) {
    return;
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed. Use POST.' });
  }

  const { user, hasValidSecret } = await authenticateRequest(req);
  if (!user && !hasValidSecret) {
    return res.status(401).json({
      error: 'Unauthorized. Valid Firebase session token required to dispatch notifications.',
      code: 'AUTH_REQUIRED'
    });
  }

  try {
    const body = req.body || {};
    const {
      recipientToken,
      recipientTokens,
      senderName,
      messagePreview,
      chatId,
      senderId,
      avatar
    } = body;

    const rawTokens = Array.isArray(recipientTokens)
      ? recipientTokens
      : (recipientToken ? [recipientToken] : []);
    const tokens = rawTokens
      .filter((t) => typeof t === 'string' && t.trim().length > 0 && t.length <= 512)
      .slice(0, 50);

    if (tokens.length === 0) {
      return res.status(200).json({
        success: true,
        message: 'No recipient webPushToken registered. Background notification queued.'
      });
    }

    const cleanSenderName = String(senderName || 'NEXCHAT').replace(/[\r\n\x00]/g, ' ').trim().slice(0, 80) || 'NEXCHAT';
    const cleanPreview = String(messagePreview || 'New message').replace(/[\r\n\x00]/g, ' ').trim().slice(0, 120) || 'New message';
    const cleanChatId = String(chatId || 'direct').replace(/[^a-zA-Z0-9_.:-]/g, '').slice(0, 128) || 'direct';
    const effectiveSenderId = user ? user.uid : String(senderId || '').slice(0, 128);

    let safeAvatar = '/nex-logo.png';
    if (typeof avatar === 'string' && avatar.trim()) {
      const trimmedAvatar = avatar.trim();
      if (trimmedAvatar.startsWith('/') && !trimmedAvatar.startsWith('//')) {
        safeAvatar = trimmedAvatar.slice(0, 256);
      } else if (validateSafeUrl(trimmedAvatar).safe) {
        safeAvatar = trimmedAvatar.slice(0, 512);
      }
    }

    const fcmServerKey = (process.env.FCM_SERVER_KEY || process.env.FIREBASE_SERVER_KEY || '').trim();
    if (!fcmServerKey) {
      return res.status(200).json({
        success: true,
        queued: true,
        note: 'FCM_SERVER_KEY pending in environment variables'
      });
    }

    const fcmPayload = {
      registration_ids: tokens,
      notification: {
        title: cleanSenderName,
        body: cleanPreview,
        icon: safeAvatar,
        badge: '/favicons/icon-192.png',
        tag: cleanChatId,
        click_action: `/chat.html?chatId=${encodeURIComponent(cleanChatId)}`
      },
      data: {
        chatId: cleanChatId,
        senderId: effectiveSenderId,
        senderName: cleanSenderName,
        body: cleanPreview,
        avatar: safeAvatar,
        type: 'message'
      },
      webpush: {
        notification: {
          tag: cleanChatId,
          renotify: true,
          requireInteraction: false
        }
      },
      priority: 'high'
    };

    const fcmResp = await fetch('https://fcm.googleapis.com/fcm/send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `key=${fcmServerKey}`
      },
      body: JSON.stringify(fcmPayload),
      signal: AbortSignal.timeout ? AbortSignal.timeout(5000) : undefined
    });

    const fcmResult = await fcmResp.json().catch(() => ({}));
    return res.status(200).json({
      success: fcmResp.ok,
      fcmResult
    });
  } catch (err) {
    console.error('[API /api/notify] Error sending notification:', err?.message || err);
    return res.status(500).json({
      error: 'Notification dispatch error'
    });
  }
}

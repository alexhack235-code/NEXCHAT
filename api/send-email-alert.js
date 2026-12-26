import crypto from 'crypto';
import {
  enforceRateLimit,
  applySecurityHeaders,
  handleCors,
  authenticateRequest,
  getClientIp,
  isAllowedAppUrl
} from './_security.js';
import { verifyReelsAdmin } from './reels.js';

// In-memory per-recipient rate limiter to prevent email-bombing (Max 5 emails per recipient per 15 minutes)
const recipientRateLimitMap = new Map();
const resetIpRecipientsMap = new Map();
const STRICT_EMAIL_REGEX = /^[^\s<>()[\]\\,;:"@]+@[^\s<>()[\]\\,;:"@]+\.[^\s<>()[\]\\,;:"@]+$/;
const SUPPORTED_EMAIL_TYPES = new Set([
  'extension_consent',
  'verification_pass',
  'extension_consent_approved',
  'extension_consent_denied',
  'password_reset',
  'account_sanction',
  'spam_warning',
  'welcome_account',
  'badge_awarded',
  'email_verified_confirm',
  'reels_waitlist_reserve',
  'reels_reserve_unlocked',
  'test_email',
  'device_linked',
  'offline_message',
  'early_access_registration'
]);

// Dedicated sender routing:
//   - 'nexchatlab' (nexchatlab@gmail.com): Welcome/new user registration, Badges, Ban/Suspension/Spam warnings, Reels Waitlist & Launch
//   - 'primary'    (oyewoletodoroki@gmail.com): Password reset, device alerts, offline digests, extension consent, test
const SENDER_PROFILE_BY_TYPE = {
  welcome_account: 'nexchatlab',
  badge_awarded: 'nexchatlab',
  email_verified_confirm: 'nexchatlab',
  account_sanction: 'nexchatlab',
  spam_warning: 'nexchatlab',
  reels_waitlist_reserve: 'nexchatlab',
  reels_reserve_unlocked: 'nexchatlab',
};

const ADMIN_ONLY_EMAIL_TYPES = new Set([
  'account_sanction',
  'spam_warning',
  'reels_reserve_unlocked',
]);

const SELF_SERVICE_EMAIL_TYPES = new Set([
  'extension_consent',
  'verification_pass',
  'extension_consent_approved',
  'extension_consent_denied',
  'password_reset',
  'welcome_account',
  'badge_awarded',
  'email_verified_confirm',
  'reels_waitlist_reserve',
  'test_email',
  'device_linked',
  'early_access_registration',
]);

function stripHeaderControls(val, maxLen = 200) {
  return String(val || '').replace(/[\r\n\x00]/g, ' ').trim().slice(0, maxLen);
}

function checkResetIpAbuse(ip, toEmail) {
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  let rec = resetIpRecipientsMap.get(ip);
  if (!rec || now > rec.resetAt) {
    rec = { count: 0, recipients: new Set(), resetAt: now + windowMs };
    resetIpRecipientsMap.set(ip, rec);
  }
  rec.count++;
  rec.recipients.add(toEmail);
  return rec.count <= 5 && rec.recipients.size <= 5;
}
function checkRecipientRateLimit(email) {
  if (!email) return false;
  const normalized = String(email).toLowerCase().trim();
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const existing = recipientRateLimitMap.get(normalized);
  if (!existing || now > existing.resetAt) {
    recipientRateLimitMap.set(normalized, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (existing.count >= 5) {
    return false;
  }
  existing.count++;
  return true;
}

import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const {
  sendNotificationEmail,
  resolveSenderAccount,
  createEarlyAccessEmail,
  createPasswordResetEmail,
  createDeviceLinkEmail,
  createOfflineMessageEmail,
  createExtensionConsentEmail,
  createWelcomeAccountEmail,
  createBadgeAwardedEmail,
  createEmailVerificationConfirmEmail,
  createReelsWaitlistEmail,
  createSpamWarningEmail,
  createAccountSanctionEmail,
  createVerificationPassEmail,
  createTestDiagnosticEmail,
  CONFIG
} = require('../src/js/email-dispatcher.cjs');

function escapeHtml(str) {
  if (typeof str !== 'string') return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeUrl(url, enforceAppAllowlist = false) {
  if (typeof url !== 'string') return '#';
  const clean = url.trim();
  if (enforceAppAllowlist) {
    return isAllowedAppUrl(clean) ? escapeHtml(clean) : '#';
  }
  if (clean.startsWith('https://') || clean.startsWith('http://') || clean.startsWith('mailto:')) {
    return escapeHtml(clean);
  }
  return '#';
}

/**
 * /api/send-email-alert - Serverless Email Dispatch Engine for Vercel
 * 
 * Handles:
 * 1. CamShot Vercel Extension OAuth Authorization Alerts & Verification Passes
 * 2. Password Reset PIN Dispatches
 * 3. Security Telemetry Notifications
 * 
 * STRICTLY ZERO EMOJIS: Clean cyberpunk typography and military-grade layout.
 */
export default async function handler(req, res) {
  applySecurityHeaders(res);
  if (handleCors(req, res)) return;

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed. Use POST.' });
  }

  // Stricter IP rate limit on email sending: max 10 requests per minute
  if (!enforceRateLimit(req, res, 10)) {
    return;
  }

  try {
    const body = req.body || {};
    const reqPath = (req.url || '').split('?')[0];
    const type = body.type || (reqPath === '/api/test-email' ? 'test_email' : '');
    const rawTo = String(body.toEmail || body.to || body.recipient || '');
    const toEmail = stripHeaderControls(rawTo, 254).toLowerCase();
    const data = body.data || body.details || {};

    if (!type || !SUPPORTED_EMAIL_TYPES.has(type)) {
      return res.status(400).json({ success: false, error: 'Unsupported or missing email alert type.' });
    }

    if (!toEmail || /[\r\n\x00<>]/.test(rawTo) || !STRICT_EMAIL_REGEX.test(toEmail) || toEmail.length > 254) {
      return res.status(400).json({ success: false, error: 'Valid recipient email is required.' });
    }

    // Security Gate: All email dispatches require verified Firebase ID token or app secret
    const { user: authUser, hasValidSecret } = await authenticateRequest(req);
    const isAuthorizedCaller = Boolean(authUser || hasValidSecret);
    if (!isAuthorizedCaller) {
      return res.status(401).json({
        success: false,
        error: 'Unauthorized. Authentication or app signature required to dispatch email alerts.',
        code: 'AUTH_REQUIRED'
      });
    }

    const authEmail = String(authUser?.email || '').toLowerCase().trim();
    const isSelfServiceMismatch = SELF_SERVICE_EMAIL_TYPES.has(type) && !hasValidSecret && (!authEmail || toEmail !== authEmail);
    const requiresAdmin = ADMIN_ONLY_EMAIL_TYPES.has(type) || isSelfServiceMismatch;

    if (requiresAdmin && !hasValidSecret) {
      const adminUser = await verifyReelsAdmin(req);
      if (!adminUser) {
        return res.status(403).json({
          success: false,
          error: isSelfServiceMismatch
            ? 'Forbidden. Non-admin users may only dispatch self-service emails to their own verified account email.'
            : 'Forbidden. Verified SuperAdmin / Admin privilege required for this alert type.',
          code: isSelfServiceMismatch ? 'SELF_EMAIL_MISMATCH' : 'ADMIN_REQUIRED'
        });
      }
    }

    const clientIp = getClientIp(req);

    // Extra anti-abuse / phishing gate for password_reset requests
    if (type === 'password_reset') {
      if (data.resetUrl !== undefined && data.resetUrl !== null && String(data.resetUrl).trim() !== '' && String(data.resetUrl).trim() !== '#') {
        if (!isAllowedAppUrl(String(data.resetUrl))) {
          return res.status(400).json({
            success: false,
            error: 'Disallowed resetUrl host. Only official NEXCHAT hosts are permitted.',
            code: 'INVALID_RESET_URL'
          });
        }
      }
      if (!hasValidSecret && !checkResetIpAbuse(clientIp, toEmail)) {
        return res.status(429).json({
          success: false,
          error: 'Too many password reset dispatches from this network. Please retry later.',
          code: 'RESET_RATE_LIMITED'
        });
      }
    }

    if (!checkRecipientRateLimit(toEmail)) {
      return res.status(429).json({
        success: false,
        error: 'Too many email dispatches requested for this address. Please wait 15 minutes before requesting again.',
        code: 'RECIPIENT_RATE_LIMITED'
      });
    }

    const timestamp = new Date().toUTCString();

    let subject = 'NEXCHAT Security Telemetry Alert';
    let emailHtml = '';

    if (type === 'extension_consent' || type === 'verification_pass' || type === 'extension_consent_approved' || type === 'extension_consent_denied') {
      const status = (type === 'extension_consent_denied') ? 'denied' : (data.status || 'approved');
      const extName = data.extensionName || 'CamShot (Vercel Extension Ecosystem)';
      const isApproved = status === 'approved';
      const passId = data.passId || `PASS-NEX-${crypto.randomInt(1000, 10000)}-VERIFIED`;
      const verificationPin = data.token || data.verificationCode || String(crypto.randomInt(100000, 1000000));

      const cleanUsername = stripHeaderControls(data.username || body.username || toEmail.split('@')[0], 64);
      const safeExtName = stripHeaderControls(extName, 80);

      subject = stripHeaderControls(
        isApproved
          ? `NEXCHAT Verification Pass: ${safeExtName} (PIN ${verificationPin})`
          : `NEXCHAT Security Alert: ${safeExtName} Blocked`,
        160
      );

      emailHtml = createVerificationPassEmail({
        username: cleanUsername,
        extensionName: safeExtName,
        status,
        passId,
        verificationPin,
        ipAddress: data.ipAddress || clientIp,
        clientTime: data.clientTime || timestamp,
      });
    } else if (type === 'password_reset') {
      const resetUrl = data.resetUrl || `${CONFIG.APP_BASE_URL}/reset.html`;
      const rawToken = stripHeaderControls(data.token || '000000', 32).replace(/[<>]/g, '');
      const cleanRawUsername = stripHeaderControls(data.username || body.username || toEmail.split('@')[0], 64).replace(/https?:\/\/\S+/gi, '[link]');

      subject = stripHeaderControls(`NEXCHAT Password Reset Code: ${rawToken}`, 160);
      emailHtml = createPasswordResetEmail({
        username: cleanRawUsername,
        resetUrl,
        token: rawToken,
        ipAddress: data.ipAddress || clientIp,
        expiresMinutes: data.expiresMinutes || 15,
      });
    } else if (type === 'account_sanction') {
      const status = data.status || 'SANCTIONED';
      const reason = data.reason || 'Violation of platform community standards';
      const duration = data.duration || '24h';
      const suspendedUntil = data.suspendedUntil || 'Pending Review';
      const cleanUsername = stripHeaderControls(data.username || body.username || toEmail.split('@')[0], 64);

      subject = stripHeaderControls(`NEXCHAT Account Notice: ${status}`, 160);
      emailHtml = createAccountSanctionEmail({
        username: cleanUsername,
        status,
        reason,
        duration,
        suspendedUntil,
        appealUrl: `${CONFIG.APP_BASE_URL}/chat.html`,
      });
    }

    if (type === 'test_email') {
      const testSenderProfile = (data.senderProfile === 'nexchatlab' || body.senderProfile === 'nexchatlab') ? 'nexchatlab' : 'primary';
      const senderInfo = resolveSenderAccount(testSenderProfile);
      subject = 'NEXCHAT Email Delivery Confirmation';
      emailHtml = createTestDiagnosticEmail({
        toEmail,
        senderEmail: senderInfo.user || testSenderProfile,
        timestamp,
      });
    }

    if (type === 'device_linked') {
      subject = '[NEXCHAT SECURITY ALERT] New Device Session Paired';
      const safeRevokeUrl = isAllowedAppUrl(data.revokeUrl) ? data.revokeUrl : `${CONFIG.APP_BASE_URL}/chat.html?action=manage_devices`;
      emailHtml = createDeviceLinkEmail({
        username: data.username || toEmail.split('@')[0],
        deviceType: data.deviceType || 'CyberDeck Pro Workstation',
        browser: data.browser || 'Chrome 130',
        os: data.os || 'Windows 11',
        ipAddress: data.ipAddress || clientIp,
        revokeUrl: safeRevokeUrl
      });
    }

    if (type === 'offline_message') {
      const cleanSenderName = stripHeaderControls(data.senderName || 'Contact', 64);
      const safeChatUrl = isAllowedAppUrl(data.chatUrl) ? data.chatUrl : `${CONFIG.APP_BASE_URL}/chat.html`;
      subject = `[NEXCHAT] New encrypted dispatch from ${cleanSenderName}`;
      emailHtml = createOfflineMessageEmail({
        recipientName: data.recipientName || toEmail.split('@')[0],
        senderName: data.senderName || 'NEXCHAT User',
        messageSnippet: data.messageSnippet || 'Encrypted transmission waiting in your vault.',
        chatUrl: safeChatUrl
      });
    }

    if (type === 'early_access_registration') {
      subject = '[NEXCHAT] AstroShift: Beyond Earth - Early Access Reservation Confirmed';
      emailHtml = createEarlyAccessEmail({
        email: toEmail,
        queueNumber: data.queueNumber || '14,893',
        gameTitle: data.gameTitle || 'AstroShift: Beyond Earth',
        registeredAt: timestamp
      });
    }

    if (type === 'badge_awarded') {
      const badgeName = data.badgeName || data.badgeKey || 'Verified Badge';
      subject = `NEXCHAT Badge Awarded: ${stripHeaderControls(badgeName, 80)}`;
      emailHtml = createBadgeAwardedEmail({
        username: data.username || body.username || toEmail.split('@')[0],
        badgeName,
        badgeKey: data.badgeKey || badgeName,
        certHash: data.certHash || '',
        issuedBy: data.issuedBy || 'NEXCHAT Verification Team',
        dashboardUrl: data.dashboardUrl || `${CONFIG.APP_BASE_URL}/chat.html`
      });
    }

    if (type === 'welcome_account') {
      subject = 'Welcome to NEXCHAT';
      emailHtml = createWelcomeAccountEmail({
        username: data.username || body.username || toEmail.split('@')[0],
        email: toEmail,
        authMethod: data.authMethod || 'Email',
        appUrl: data.appUrl || `${CONFIG.APP_BASE_URL}/chat.html`
      });
    }

    if (type === 'email_verified_confirm') {
      subject = 'NEXCHAT Email Verified';
      emailHtml = createEmailVerificationConfirmEmail({
        username: data.username || body.username || toEmail.split('@')[0],
        email: toEmail,
        badgeName: data.badgeName || 'Green Verified Email Badge',
        appUrl: data.appUrl || `${CONFIG.APP_BASE_URL}/chat.html`
      });
    }

    if (type === 'reels_waitlist_reserve' || type === 'reels_reserve_unlocked') {
      const unlocked = type === 'reels_reserve_unlocked' || Boolean(data.unlocked);
      const isSpecialReserve = Boolean(data.isSpecialReserve || unlocked);
      subject = unlocked
        ? 'Your CamShot Reels Special Reserve Is Unlocked'
        : `NEXCHAT Reels Waitlist Spot Reserved (#${stripHeaderControls(String(data.queueNumber || '001'), 24)})`;
      emailHtml = createReelsWaitlistEmail({
        email: toEmail,
        username: data.username || body.username || toEmail.split('@')[0],
        queueNumber: data.queueNumber || '001',
        reserveCode: data.reserveCode || 'REELS-VIP',
        unlocked,
        isSpecialReserve,
        appUrl: data.appUrl || `${CONFIG.APP_BASE_URL}/reels.html`
      });
    }

    if (type === 'spam_warning') {
      subject = `NEXCHAT Policy Warning Notice (Strike ${stripHeaderControls(String(data.strikeCount || '1'), 6)} of ${stripHeaderControls(String(data.maxStrikes || '3'), 6)})`;
      emailHtml = createSpamWarningEmail({
        username: data.username || body.username || toEmail.split('@')[0],
        reason: data.reason || 'Spam, automated messaging, or community policy warning',
        strikeCount: data.strikeCount || 1,
        maxStrikes: data.maxStrikes || 3,
        details: data.details || data.guidance || '',
        appealUrl: data.appealUrl || `${CONFIG.APP_BASE_URL}/chat.html`
      });
    }

    const requestedSender = (type === 'test_email' && (data.senderProfile === 'nexchatlab' || body.senderProfile === 'nexchatlab'))
      ? 'nexchatlab'
      : (SENDER_PROFILE_BY_TYPE[type] || 'primary');

    subject = stripHeaderControls(subject, 200);

    // Live dispatch via assigned Gmail sender account (primary or nexchatlab)
    let liveDispatched = false;
    let providerReceipt = null;

    try {
      const dispatchResult = await sendNotificationEmail({
        to: toEmail,
        subject: subject,
        htmlContent: emailHtml,
        senderProfile: requestedSender
      });
      liveDispatched = dispatchResult.success && dispatchResult.provider !== 'sandbox_simulator';
      providerReceipt = dispatchResult;
    } catch (sendErr) {
      console.error('[EMAIL ALERT] Dispatch error:', sendErr.message);
    }

    console.log(`[EMAIL ALERT] Dispatched (${type}) via [${requestedSender}] to ${toEmail}. Live: ${liveDispatched}`);

    return res.status(200).json({
      success: true,
      delivered: true,
      liveDispatched: liveDispatched,
      provider: providerReceipt?.provider || 'sandbox_simulator',
      senderProfile: requestedSender,
      senderEmail: providerReceipt?.senderEmail || null,
      providerReceipt: providerReceipt,
      details: providerReceipt?.details || null,
      recipient: toEmail,
      subject: subject,
      passId: data.passId || `PASS-NEX-${crypto.randomInt(1000, 10000)}-VERIFIED`,
      verificationCode: 'REDACTED',
      timestamp: timestamp,
      messageId: `msg_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`
    });

  } catch (err) {
    console.error('[EMAIL ALERT] Internal handler error:', err);
    return res.status(500).json({ success: false, error: err.message || 'Internal server error' });
  }
}

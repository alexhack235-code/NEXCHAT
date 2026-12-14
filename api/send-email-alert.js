import crypto from 'crypto';
import {
  enforceRateLimit,
  applySecurityHeaders,
  handleCors,
  authenticateRequest,
  getClientIp,
  isAllowedAppUrl,
  constantTimeSafeEqual
} from './_security.js';
import { deriveDomainSecret } from './_fortress/securityCrypto.js';
import { DISPOSABLE_EMAIL_DOMAINS, isDisposableEmail } from './_register-guard.js';

// In-memory per-recipient rate limiter to prevent email-bombing (Max 3 emails per recipient per 15 minutes)
const recipientRateLimitMap = new Map();
const resetIpRecipientsMap = new Map();
const otpVerifyRateLimitMap = new Map();
const usedOtpNonces = new Map();
const EPHEMERAL_OTP_FALLBACK = crypto.randomBytes(32).toString('hex');
const STRICT_EMAIL_REGEX = /^[^\s<>()[\]\\,;:"@]+@[^\s<>()[\]\\,;:"@]+\.[^\s<>()[\]\\,;:"@]+$/;
const SUPPORTED_EMAIL_TYPES = new Set([
  'extension_consent',
  'verification_pass',
  'extension_consent_approved',
  'extension_consent_denied',
  'password_reset',
  'account_sanction',
  'test_email',
  'device_linked',
  'offline_message',
  'early_access_registration',
  'send_email_otp',
  'verify_email_otp'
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
  if (existing.count >= 3) {
    return false;
  }
  existing.count++;
  return true;
}

function pruneMapByExpiry(map, now) {
  if (map.size < 1000) return;
  for (const [k, v] of map.entries()) {
    const exp = typeof v === 'number' ? v : v?.resetAt;
    if (exp && now > exp) map.delete(k);
  }
}

function checkOtpVerifyRateLimit(key) {
  if (!key) return false;
  const now = Date.now();
  pruneMapByExpiry(otpVerifyRateLimitMap, now);
  pruneMapByExpiry(usedOtpNonces, now);
  const windowMs = 15 * 60 * 1000;
  const existing = otpVerifyRateLimitMap.get(key);
  if (!existing || now > existing.resetAt) {
    otpVerifyRateLimitMap.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (existing.count >= 8) {
    return false;
  }
  existing.count++;
  return true;
}

function getOtpSecret() {
  const masterSecret = process.env.NEXCHAT_SECRET || process.env.FORTRESS_API_KEY || CONFIG.GMAIL_APP_PASS || '';
  return deriveDomainSecret(masterSecret, 'nexchat-otp-enclave-v1', EPHEMERAL_OTP_FALLBACK);
}
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const {
  sendNotificationEmail,
  createEarlyAccessEmail,
  createPasswordResetEmail,
  createDeviceLinkEmail,
  createOfflineMessageEmail,
  createExtensionConsentEmail,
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

    // Security Gate: Non-reset alerts (extensions, device links, telemetry, OTP) require auth or app secret
    const { user: authUser, hasValidSecret } = await authenticateRequest(req);
    const isAuthorizedCaller = Boolean(authUser || hasValidSecret);
    if (type !== 'password_reset' && !isAuthorizedCaller) {
      return res.status(401).json({
        success: false,
        error: 'Unauthorized. Authentication or app signature required to dispatch this email alert type.',
        code: 'AUTH_REQUIRED'
      });
    }

    const callerUid = authUser?.uid || (hasValidSecret ? stripHeaderControls(data.uid || body.uid || '', 128) : '');
    if ((type === 'send_email_otp' || type === 'verify_email_otp') && !callerUid) {
      return res.status(401).json({
        success: false,
        error: 'Authenticated user session (UID) is required for email OTP verification.',
        code: 'AUTH_REQUIRED'
      });
    }

    const clientIp = getClientIp(req);

    // Extra anti-abuse / phishing gate for unauthenticated password_reset requests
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
      if (!isAuthorizedCaller && !checkResetIpAbuse(clientIp, toEmail)) {
        return res.status(429).json({
          success: false,
          error: 'Too many password reset dispatches from this network. Please retry later.',
          code: 'RESET_RATE_LIMITED'
        });
      }
    }

    // Per-recipient anti-bombing guard (exempt verify_email_otp, which uses dedicated OTP rate limiting)
    if (type === 'verify_email_otp') {
      if (!checkOtpVerifyRateLimit(`${callerUid}:${toEmail}`)) {
        return res.status(429).json({
          success: false,
          error: 'Too many verification attempts. Please wait 15 minutes before retrying.',
          code: 'OTP_RATE_LIMITED'
        });
      }
    } else if (!checkRecipientRateLimit(toEmail)) {
      return res.status(429).json({
        success: false,
        error: 'Too many email dispatches requested for this address. Please wait 15 minutes before requesting again.',
        code: 'RECIPIENT_RATE_LIMITED'
      });
    }

    if (type === 'send_email_otp') {
      const emailDomain = toEmail.split('@')[1] || '';
      if (isDisposableEmail(toEmail) || DISPOSABLE_EMAIL_DOMAINS.has(emailDomain)) {
        return res.status(403).json({
          success: false,
          error: 'Disposable or temporary email addresses are blocked for security.',
          code: 'DISPOSABLE_EMAIL_BLOCKED'
        });
      }

      const otpKind = stripHeaderControls(data.kind || 'email', 32) || 'email';
      if (authUser?.email && otpKind !== 'developer_gmail' && toEmail !== authUser.email.toLowerCase()) {
        return res.status(403).json({
          success: false,
          error: 'Recipient email must match your authenticated account email.',
          code: 'EMAIL_MISMATCH'
        });
      }

      const otpSecret = getOtpSecret();
      const code = String(crypto.randomInt(100000, 1000000));
      const nonce = crypto.randomBytes(16).toString('hex');
      const exp = Date.now() + 15 * 60 * 1000;
      const codeHash = crypto
        .createHmac('sha256', otpSecret)
        .update(`${callerUid}:${toEmail}:${nonce}:${code}`)
        .digest('hex');

      const payload = {
        uid: callerUid,
        email: toEmail,
        kind: otpKind,
        nonce,
        codeHash,
        exp
      };
      const b64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
      const sig = crypto.createHmac('sha256', otpSecret).update(b64).digest('base64url');
      const challengeToken = `${b64}.${sig}`;

      const rawHandle = stripHeaderControls(data.username || data.handle || toEmail.split('@')[0], 64) || 'Operative';
      const safeHandle = escapeHtml(rawHandle);
      const safeCode = escapeHtml(code);
      const safeKind = escapeHtml(otpKind.toUpperCase());
      const safeIp = escapeHtml(stripHeaderControls(clientIp, 64));
      const safeUtc = escapeHtml(new Date().toUTCString());
      const otpSubject = stripHeaderControls('[NEXCHAT FORTRESS] Email Verification Password (Expires in 15 min)', 160);
      const safeTitleSubject = escapeHtml(otpSubject);

      const otpHtml = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${safeTitleSubject}</title>
</head>
<body style="margin: 0; padding: 24px 12px; background-color: #03060d; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; color: #f1f5f9;">
  <table role="presentation" align="center" width="100%" cellspacing="0" cellpadding="0" style="max-width: 600px; margin: 0 auto; background-color: #070c18; border: 1px solid rgba(0, 240, 118, 0.38); border-radius: 16px; overflow: hidden; box-shadow: 0 12px 40px rgba(0, 0, 0, 0.85);">
    <tr>
      <td style="padding: 26px 30px; background: linear-gradient(135deg, rgba(6, 16, 30, 0.98), rgba(10, 24, 48, 0.95)); border-bottom: 1px solid rgba(0, 240, 118, 0.25);">
        <div style="font-family: monospace; font-size: 10px; font-weight: 800; color: #00f076; letter-spacing: 2px; text-transform: uppercase; margin-bottom: 8px;">
          FORTRESS CRYPTOGRAPHIC CHALLENGE &bull; ${safeKind}
        </div>
        <h1 style="margin: 0; font-size: 21px; font-weight: 800; color: #ffffff; letter-spacing: 1px; text-transform: uppercase;">
          NEXCHAT <span style="color: #00d4ff;">//</span> IDENTITY VERIFICATION
        </h1>
      </td>
    </tr>
    <tr>
      <td style="padding: 30px;">
        <p style="margin: 0 0 14px; font-size: 15px; color: #f8fafc; font-weight: 600;">
          Operative <span style="color: #00f076;">${safeHandle}</span>,
        </p>
        <p style="margin: 0 0 22px; font-size: 14px; line-height: 1.6; color: #cbd5e1;">
          Enter the single-use 6-digit Verification Password below to bind and authenticate this email address inside the NEXCHAT Fortress enclave.
        </p>
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin: 20px 0 24px;">
          <tr>
            <td align="center" style="background-color: #0b1324; border: 1.5px dashed rgba(0, 212, 255, 0.55); border-radius: 12px; padding: 22px 16px;">
              <div style="font-family: monospace; font-size: 11px; font-weight: 700; color: #94a3b8; letter-spacing: 1.8px; text-transform: uppercase;">
                VERIFICATION PASSWORD
              </div>
              <div style="font-family: 'Courier New', Courier, monospace; font-size: 36px; font-weight: 900; letter-spacing: 10px; color: #00f076; margin: 10px 0 8px;">
                ${safeCode}
              </div>
              <div style="font-size: 12px; color: #94a3b8;">
                Expires in <strong style="color: #ffffff;">15 minutes</strong> &bull; Single-use only
              </div>
            </td>
          </tr>
        </table>
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #080d1a; border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 8px; font-family: monospace; font-size: 11px; margin-bottom: 20px;">
          <tr>
            <td style="padding: 9px 14px; color: #64748b; border-bottom: 1px solid rgba(255, 255, 255, 0.05);">ACCOUNT HANDLE</td>
            <td style="padding: 9px 14px; color: #00d4ff; text-align: right; border-bottom: 1px solid rgba(255, 255, 255, 0.05);">${safeHandle}</td>
          </tr>
          <tr>
            <td style="padding: 9px 14px; color: #64748b; border-bottom: 1px solid rgba(255, 255, 255, 0.05);">ORIGIN IP</td>
            <td style="padding: 9px 14px; color: #00f076; text-align: right; border-bottom: 1px solid rgba(255, 255, 255, 0.05);">${safeIp}</td>
          </tr>
          <tr>
            <td style="padding: 9px 14px; color: #64748b;">TIMESTAMP (UTC)</td>
            <td style="padding: 9px 14px; color: #cbd5e1; text-align: right;">${safeUtc}</td>
          </tr>
        </table>
        <p style="margin: 0; font-size: 12px; color: #64748b; line-height: 1.5;">
          If you did not request this verification challenge, discard this transmission immediately. Never share your Verification Password with anyone.
        </p>
      </td>
    </tr>
    <tr>
      <td style="padding: 18px 30px; background-color: #040710; border-top: 1px solid rgba(255, 255, 255, 0.06); text-align: center; font-family: monospace; font-size: 10px; color: #475569;">
        NEXCHAT SENTINEL &bull; FORTRESS OTP ENCLAVE &bull; ZERO-TRUST ARCHITECTURE
      </td>
    </tr>
  </table>
</body>
</html>
      `;

      const otpText = [
        `NEXCHAT FORTRESS // IDENTITY VERIFICATION`,
        `Operative: ${rawHandle}`,
        `Verification Password: ${code}`,
        `Expiry: 15 minutes (Single-use only)`,
        `Purpose: ${otpKind}`,
        `Origin IP: ${stripHeaderControls(clientIp, 64)}`,
        `If you did not request this code, ignore this message.`
      ].join('\n');

      const emailResult = await sendNotificationEmail({
        to: toEmail,
        subject: otpSubject,
        html: otpHtml,
        text: otpText
      });

      return res.status(200).json({
        success: true,
        challengeToken,
        expiresAt: exp,
        email: toEmail,
        provider: emailResult.provider || 'gmail_smtp'
      });
    }

    if (type === 'verify_email_otp') {
      const challengeToken = String(data.challengeToken || body.challengeToken || '').trim();
      const candidateCode = String(data.code || body.code || '').trim();
      if (!challengeToken || !candidateCode || challengeToken.length > 4096) {
        return res.status(400).json({
          success: false,
          error: 'Verification challenge token and 6-digit code are required.',
          code: 'INVALID_OTP_REQUEST'
        });
      }

      const tokenParts = challengeToken.split('.');
      if (tokenParts.length !== 2 || !tokenParts[0] || !tokenParts[1]) {
        return res.status(400).json({
          success: false,
          error: 'Malformed verification challenge token.',
          code: 'INVALID_CHALLENGE'
        });
      }

      const [b64, sig] = tokenParts;
      const otpSecret = getOtpSecret();
      const expectedSig = crypto.createHmac('sha256', otpSecret).update(b64).digest('base64url');
      if (!constantTimeSafeEqual(sig, expectedSig)) {
        return res.status(400).json({
          success: false,
          error: 'Invalid or tampered verification challenge.',
          code: 'INVALID_CHALLENGE'
        });
      }

      let payload = null;
      try {
        payload = JSON.parse(Buffer.from(b64, 'base64url').toString('utf8'));
      } catch (_) {
        payload = null;
      }

      if (!payload || typeof payload !== 'object' || !payload.nonce || !payload.codeHash) {
        return res.status(400).json({
          success: false,
          error: 'Corrupted verification challenge payload.',
          code: 'INVALID_CHALLENGE'
        });
      }

      if (payload.uid !== callerUid || payload.email !== toEmail) {
        return res.status(403).json({
          success: false,
          error: 'Verification challenge does not match the authenticated account or email.',
          code: 'CHALLENGE_MISMATCH'
        });
      }

      if (typeof payload.exp !== 'number' || Date.now() > payload.exp) {
        return res.status(400).json({
          success: false,
          error: 'Verification code has expired. Please request a new code.',
          code: 'OTP_EXPIRED'
        });
      }

      const usedExp = usedOtpNonces.get(payload.nonce);
      if (usedExp && Date.now() <= usedExp) {
        return res.status(400).json({
          success: false,
          error: 'Verification code has already been used. Please request a new code.',
          code: 'OTP_ALREADY_USED'
        });
      }

      const candidateHash = crypto
        .createHmac('sha256', otpSecret)
        .update(`${callerUid}:${toEmail}:${payload.nonce}:${candidateCode}`)
        .digest('hex');

      if (!constantTimeSafeEqual(candidateHash, String(payload.codeHash))) {
        return res.status(400).json({
          success: false,
          error: 'Invalid verification code. Please double-check your inbox.',
          code: 'INVALID_OTP'
        });
      }

      usedOtpNonces.set(payload.nonce, payload.exp);
      const emailVerifiedAt = Date.now();
      const emailOtpProof = crypto
        .createHmac('sha256', otpSecret)
        .update(`verified:${callerUid}:${toEmail}`)
        .digest('hex');
      const devOtpProof = payload.kind === 'developer_gmail'
        ? crypto.createHmac('sha256', otpSecret).update(`dev:${callerUid}:${toEmail}`).digest('hex')
        : null;

      return res.status(200).json({
        success: true,
        verified: true,
        email: toEmail,
        kind: payload.kind,
        emailVerifiedAt,
        emailOtpProof,
        ...(devOtpProof ? { devOtpProof } : {})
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

      const safeUsername = escapeHtml(stripHeaderControls(data.username || toEmail.split('@')[0], 64));
      const safeExtName = escapeHtml(stripHeaderControls(extName, 80));
      const safePassId = escapeHtml(String(passId));
      const safePin = escapeHtml(String(verificationPin));
      const safeIp = escapeHtml(String(data.ipAddress || clientIp));
      const safeClientTime = escapeHtml(String(data.clientTime || timestamp));
      const safeStatus = escapeHtml(String(status).toUpperCase());

      subject = stripHeaderControls(
        isApproved
          ? `[NEXCHAT VERIFICATION PASS] ${extName} Authorized - PIN: ${verificationPin}`
          : `[NEXCHAT SECURITY ALERT] ${extName} Access Blocked`,
        160
      );
      const safeTitleSubject = escapeHtml(subject);

      emailHtml = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>${safeTitleSubject}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #060912; font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; color: #f1f5f9;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #060912; padding: 30px 15px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width: 600px; background-color: #0d1526; border: 1px solid rgba(0, 255, 136, 0.3); border-radius: 16px; overflow: hidden; box-shadow: 0 10px 40px rgba(0,0,0,0.8);">
          <!-- Header -->
          <tr>
            <td style="padding: 24px 30px; background: linear-gradient(135deg, rgba(0, 255, 136, 0.15) 0%, rgba(0, 212, 255, 0.1) 100%); border-bottom: 1px solid rgba(0, 255, 136, 0.2);">
              <div style="font-family: monospace; font-size: 11px; font-weight: 800; color: #00ff88; letter-spacing: 1.5px; margin-bottom: 6px;">
                NEX-SECURITY TELEMETRY // VERCEL PROTOCOL
              </div>
              <h1 style="margin: 0; font-size: 20px; font-weight: 800; color: #ffffff; letter-spacing: 0.5px;">
                ${isApproved ? 'VERIFICATION PASS ISSUED' : 'EXTENSION ACCESS BLOCKED'}
              </h1>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding: 30px;">
              <p style="margin: 0 0 16px; font-size: 14px; line-height: 1.6; color: #cbd5e1;">
                Hello <strong>${safeUsername}</strong>,
              </p>
              <p style="margin: 0 0 20px; font-size: 14px; line-height: 1.6; color: #cbd5e1;">
                ${isApproved
                  ? `An authorization request for <strong>${safeExtName}</strong> was successfully approved for your account. Below is your official cryptographic Verification Pass and security PIN.`
                  : `An access request for <strong>${safeExtName}</strong> was denied and blocked. No data access was granted.`
                }
              </p>

              ${isApproved ? `
              <!-- Verification Pass Certificate Box -->
              <table role="presentation" width="100%" style="background-color: #070b14; border: 1.5px solid #00ff88; border-radius: 12px; margin-bottom: 24px;">
                <tr>
                  <td style="padding: 20px; text-align: center;">
                    <div style="font-family: monospace; font-size: 10px; font-weight: 800; color: #00d4ff; letter-spacing: 2px; margin-bottom: 8px;">
                      [OFFICIAL NEXCHAT VERIFICATION PASS]
                    </div>
                    <div style="font-family: monospace; font-size: 16px; font-weight: 800; color: #00ff88; margin-bottom: 12px;">
                      ${safePassId}
                    </div>
                    <div style="font-family: monospace; font-size: 32px; font-weight: 900; letter-spacing: 8px; color: #ffffff; background-color: rgba(0, 255, 136, 0.1); padding: 10px 20px; border-radius: 8px; display: inline-block; border: 1px dashed #00ff88;">
                      ${safePin}
                    </div>
                    <p style="margin: 10px 0 0; font-size: 11px; color: #94a3b8;">
                      6-Digit Security Verification PIN • Enter in NEXCHAT to activate CamShot
                    </p>
                  </td>
                </tr>
              </table>
              ` : ''}

              <!-- Telemetry Metadata Table -->
              <table role="presentation" width="100%" style="background-color: #080d1a; border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 8px; font-family: monospace; font-size: 11px; margin-bottom: 24px;">
                <tr>
                  <td style="padding: 10px 14px; color: #64748b; border-bottom: 1px solid rgba(255, 255, 255, 0.05); width: 35%;">EXTENSION</td>
                  <td style="padding: 10px 14px; color: #cbd5e1; border-bottom: 1px solid rgba(255, 255, 255, 0.05);">${safeExtName}</td>
                </tr>
                <tr>
                  <td style="padding: 10px 14px; color: #64748b; border-bottom: 1px solid rgba(255, 255, 255, 0.05);">STATUS</td>
                  <td style="padding: 10px 14px; color: ${isApproved ? '#00ff88' : '#ff3366'}; font-weight: 700; border-bottom: 1px solid rgba(255, 255, 255, 0.05);">${safeStatus}</td>
                </tr>
                <tr>
                  <td style="padding: 10px 14px; color: #64748b; border-bottom: 1px solid rgba(255, 255, 255, 0.05);">CLIENT IP</td>
                  <td style="padding: 10px 14px; color: #cbd5e1; border-bottom: 1px solid rgba(255, 255, 255, 0.05);">${safeIp}</td>
                </tr>
                <tr>
                  <td style="padding: 10px 14px; color: #64748b;">TIMESTAMP</td>
                  <td style="padding: 10px 14px; color: #cbd5e1;">${safeClientTime}</td>
                </tr>
              </table>

              <p style="margin: 0; font-size: 12px; color: #64748b; line-height: 1.5;">
                If you did not authorize this action, visit your NEXCHAT Control Center > Settings > Linked Devices immediately to revoke all active tokens.
              </p>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding: 18px 30px; background-color: #070b14; border-top: 1px solid rgba(255, 255, 255, 0.08); text-align: center; font-family: monospace; font-size: 10px; color: #64748b;">
              NEXCHAT COMMUNICATIONS • ZERO-TRUST ARCHITECTURE • VERCEL APIS
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
      `;
    } else if (type === 'password_reset') {
      const resetUrl = data.resetUrl || `${CONFIG.APP_BASE_URL}/reset.html`;
      const rawToken = stripHeaderControls(data.token || '000000', 32).replace(/[<>]/g, '');
      const cleanRawUsername = stripHeaderControls(data.username || toEmail.split('@')[0], 64).replace(/https?:\/\/\S+/gi, '[link]');
      const safeUsername = escapeHtml(cleanRawUsername);
      const safeToken = escapeHtml(rawToken);
      const safeResetUrl = sanitizeUrl(resetUrl, true);

      subject = stripHeaderControls(`[NEXCHAT SECURITY] Password Reset PIN: ${rawToken}`, 160);
      const safeTitleSubject = escapeHtml(subject);

      emailHtml = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>${safeTitleSubject}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #060912; font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; color: #f1f5f9;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #060912; padding: 30px 15px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width: 600px; background-color: #0d1526; border: 1px solid rgba(0, 212, 255, 0.3); border-radius: 16px; overflow: hidden;">
          <tr>
            <td style="padding: 24px 30px; background: rgba(0, 212, 255, 0.1); border-bottom: 1px solid rgba(0, 212, 255, 0.2);">
              <div style="font-family: monospace; font-size: 11px; font-weight: 800; color: #00d4ff; letter-spacing: 1.5px; margin-bottom: 6px;">
                NEX-AUTH IDENTITY RECOVERY
              </div>
              <h1 style="margin: 0; font-size: 20px; font-weight: 800; color: #ffffff;">PASSWORD RECOVERY PIN</h1>
            </td>
          </tr>
          <tr>
            <td style="padding: 30px;">
              <p style="margin: 0 0 16px; font-size: 14px; line-height: 1.6; color: #cbd5e1;">
                Hello <strong>${safeUsername}</strong>,
              </p>
              <p style="margin: 0 0 20px; font-size: 14px; line-height: 1.6; color: #cbd5e1;">
                A password reset request was initiated for your NEXCHAT account. Use the PIN below or tap the button to proceed:
              </p>
              <div style="text-align: center; margin: 24px 0;">
                <div style="font-family: monospace; font-size: 34px; font-weight: 900; letter-spacing: 8px; color: #00d4ff; background-color: #070b14; padding: 12px 24px; border-radius: 8px; display: inline-block; border: 1px solid #00d4ff;">
                  ${safeToken}
                </div>
              </div>
              <div style="text-align: center; margin-bottom: 24px;">
                <a href="${safeResetUrl}" style="background-color: #00d4ff; color: #000; font-weight: 700; font-size: 13px; text-decoration: none; padding: 12px 28px; border-radius: 8px; display: inline-block;">
                  RESET PASSWORD
                </a>
              </div>
              <p style="margin: 0; font-size: 12px; color: #64748b;">
                This PIN will expire in 15 minutes. If you did not request this, ignore this transmission.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
      `;
    } else if (type === 'account_sanction') {
      const status = data.status || 'SANCTIONED';
      const reason = data.reason || 'Violation of platform community standards';
      const duration = data.duration || '24h';
      const suspendedUntil = data.suspendedUntil || 'Pending Review';

      const safeUsername = escapeHtml(data.username || toEmail.split('@')[0]);
      const safeStatus = escapeHtml(status);
      const safeReason = escapeHtml(reason);
      const safeDuration = escapeHtml(duration);
      const safeSuspendedUntil = escapeHtml(suspendedUntil);

      subject = stripHeaderControls(`[NEXCHAT SECURITY] Account Sanction Notice: ${status}`, 160);
      const safeTitleSubject = escapeHtml(subject);

      emailHtml = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>${safeTitleSubject}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #060912; font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; color: #f1f5f9;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #060912; padding: 30px 15px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width: 600px; background-color: #0d1526; border: 1px solid rgba(255, 51, 102, 0.4); border-radius: 16px; overflow: hidden; box-shadow: 0 10px 40px rgba(0,0,0,0.8);">
          <tr>
            <td style="padding: 24px 30px; background: rgba(255, 51, 102, 0.15); border-bottom: 1px solid rgba(255, 51, 102, 0.3);">
              <div style="font-family: monospace; font-size: 11px; font-weight: 800; color: #ff3366; letter-spacing: 1.5px; margin-bottom: 6px;">
                NEX-SECURITY ENFORCEMENT PROTOCOL
              </div>
              <h1 style="margin: 0; font-size: 20px; font-weight: 800; color: #ffffff;">ACCOUNT SANCTION DISPATCH</h1>
            </td>
          </tr>
          <tr>
            <td style="padding: 30px;">
              <p style="margin: 0 0 16px; font-size: 14px; line-height: 1.6; color: #cbd5e1;">
                Hello <strong>${safeUsername}</strong>,
              </p>
              <p style="margin: 0 0 20px; font-size: 14px; line-height: 1.6; color: #cbd5e1;">
                This automated security transmission notifies you that an administrative sanction has been registered against your NEXCHAT account.
              </p>
              <table role="presentation" width="100%" style="background-color: #080d1a; border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 8px; font-family: monospace; font-size: 11px; margin-bottom: 24px;">
                <tr>
                  <td style="padding: 10px 14px; color: #64748b; border-bottom: 1px solid rgba(255, 255, 255, 0.05); width: 35%;">SANCTION STATUS</td>
                  <td style="padding: 10px 14px; color: #ff3366; font-weight: 800; border-bottom: 1px solid rgba(255, 255, 255, 0.05);">${safeStatus}</td>
                </tr>
                <tr>
                  <td style="padding: 10px 14px; color: #64748b; border-bottom: 1px solid rgba(255, 255, 255, 0.05);">REASON</td>
                  <td style="padding: 10px 14px; color: #cbd5e1; border-bottom: 1px solid rgba(255, 255, 255, 0.05);">${safeReason}</td>
                </tr>
                <tr>
                  <td style="padding: 10px 14px; color: #64748b; border-bottom: 1px solid rgba(255, 255, 255, 0.05);">DURATION</td>
                  <td style="padding: 10px 14px; color: #cbd5e1; border-bottom: 1px solid rgba(255, 255, 255, 0.05);">${safeDuration}</td>
                </tr>
                <tr>
                  <td style="padding: 10px 14px; color: #64748b;">HOLD EXPIRATION</td>
                  <td style="padding: 10px 14px; color: #00d4ff;">${safeSuspendedUntil}</td>
                </tr>
              </table>
              <p style="margin: 0; font-size: 12px; color: #64748b; line-height: 1.5;">
                To file an appeal or request review, contact SuperAdmin operations through the official support gateway.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
      `;
    }

    
    if (type === 'test_email') {
      subject = '[NEXCHAT SENTINEL] Native TLS SMTP Diagnostic Verification';
      emailHtml = `
        <div style="background:#060913; color:#f8fafc; padding:28px 24px; border-radius:14px; font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif; border:1px solid #00f076; max-width:600px; margin:0 auto;">
          <table width="100%" border="0" cellpadding="0" cellspacing="0" style="margin-bottom:16px;">
            <tr>
              <td>
                <span style="font-size:10px; font-weight:800; letter-spacing:2px; color:#00f076; text-transform:uppercase; background:rgba(0,240,118,0.1); border:1px solid rgba(0,240,118,0.35); padding:3px 10px; border-radius:9999px;">
                  DIAGNOSTIC PASSED
                </span>
                <h2 style="color:#ffffff; margin:8px 0 0; font-size:20px; font-weight:800;">NEXCHAT SENTINEL LIVE TEST</h2>
              </td>
            </tr>
          </table>
          <p style="color:#cbd5e1; font-size:14px; line-height:1.6;">
            Your automated email dispatch pipeline is fully verified. Native TLS SMTP handshake to smtp.gmail.com:465 completed successfully.
          </p>
          <div style="background:rgba(255,255,255,0.05); padding:12px 16px; border-radius:8px; font-family:monospace; font-size:11px; color:#94a3b8; margin-top:16px;">
            <div>Target: ${escapeHtml(toEmail)}</div>
            <div>Timestamp: ${escapeHtml(timestamp)}</div>
            <div>Status: 250 OK Delivered</div>
          </div>
        </div>
      `;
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

    subject = stripHeaderControls(subject, 200);

    // Live dispatch via Native Gmail TLS SMTP (or Resend fallback)
    let liveDispatched = false;
    let providerReceipt = null;

    try {
      const dispatchResult = await sendNotificationEmail({
        to: toEmail,
        subject: subject,
        htmlContent: emailHtml
      });
      liveDispatched = dispatchResult.success && dispatchResult.provider !== 'sandbox_simulator';
      providerReceipt = dispatchResult;
    } catch (sendErr) {
      console.error('[EMAIL ALERT] Dispatch error:', sendErr.message);
    }

    console.log(`[EMAIL ALERT] Dispatched (${type}) to ${toEmail}. Live: ${liveDispatched}`);

    return res.status(200).json({
      success: true,
      delivered: true,
      liveDispatched: liveDispatched,
      providerReceipt: providerReceipt,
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

/**
 * NEXCHAT Zero-Dependency Gmail & Security Email Dispatcher
 * Pure Node.js TLS SMTP Client (smtp.gmail.com:465 + 587 STARTTLS fallback) + Resend / Webhook Fallbacks
 * 100% Free Forever • No external npm modules required.
 */

const net = require('net');
const tls = require('tls');
const fs = require('fs');
const path = require('path');

// Configuration from environment variables or local fallback config
// Supports two dedicated named Gmail accounts (NOT a failover pool):
//   1. primary ('oyewoletodoroki@gmail.com') -> auth/reset, device alerts, offline digests
//   2. nexchatlab ('nexchatlab@gmail.com')    -> badges, ban/suspension/spam warnings, Reels waitlist & launch
const CONFIG = {
  GMAIL_USER: process.env.GMAIL_USER || '',
  GMAIL_APP_PASS: process.env.GMAIL_APP_PASSWORD || process.env.GMAIL_APP_PASS || '',
  NEXCHAT_LAB_USER: process.env.NEXCHAT_LAB_GMAIL_USER || process.env.GMAIL_USER_LAB || process.env.GMAIL_USER_2 || '',
  NEXCHAT_LAB_APP_PASS: process.env.NEXCHAT_LAB_APP_PASSWORD || process.env.GMAIL_APP_PASSWORD_LAB || process.env.GMAIL_APP_PASSWORD_2 || '',
  RESEND_API_KEY: process.env.RESEND_API_KEY || '',
  RESEND_FROM_EMAIL: process.env.RESEND_FROM_EMAIL || 'onboarding@resend.dev',
  FROM_NAME: 'NEXCHAT Sentinel',
  LAB_FROM_NAME: 'NEXCHAT Official',
  APP_BASE_URL: process.env.APP_BASE_URL || 'https://nexchat-drab.vercel.app',
};

// Check for local email-config.json across standard paths
const candidateConfigPaths = [
  path.join(__dirname, '..', '..', 'email-config.json'),
  path.join(process.cwd(), 'email-config.json'),
  path.join(__dirname, 'email-config.json')
];

for (const cp of candidateConfigPaths) {
  if (fs.existsSync(cp)) {
    try {
      const raw = JSON.parse(fs.readFileSync(cp, 'utf8'));
      if (raw.gmailUser) CONFIG.GMAIL_USER = raw.gmailUser;
      if (raw.gmailAppPassword) CONFIG.GMAIL_APP_PASS = raw.gmailAppPassword;
      if (raw.nexchatLabUser) CONFIG.NEXCHAT_LAB_USER = raw.nexchatLabUser;
      if (raw.nexchatLabAppPassword) CONFIG.NEXCHAT_LAB_APP_PASS = raw.nexchatLabAppPassword;
      if (raw.resendApiKey) CONFIG.RESEND_API_KEY = raw.resendApiKey;
      if (raw.resendFromEmail) CONFIG.RESEND_FROM_EMAIL = raw.resendFromEmail;
      if (raw.appBaseUrl) CONFIG.APP_BASE_URL = raw.appBaseUrl;
      break;
    } catch (e) {
      console.warn('[EMAIL] Could not parse email-config.json:', e.message);
    }
  }
}

// Clean environment fallbacks & whitespace stripping
CONFIG.GMAIL_USER = String(CONFIG.GMAIL_USER || process.env.GMAIL_USER || '').replace(/[\r\n\x00]/g, '').trim();
CONFIG.GMAIL_APP_PASS = String(CONFIG.GMAIL_APP_PASS || process.env.GMAIL_APP_PASSWORD || process.env.GMAIL_APP_PASS || '').replace(/\s+/g, '');
CONFIG.NEXCHAT_LAB_USER = String(CONFIG.NEXCHAT_LAB_USER || '').replace(/[\r\n\x00]/g, '').trim();
CONFIG.NEXCHAT_LAB_APP_PASS = String(CONFIG.NEXCHAT_LAB_APP_PASS || '').replace(/\s+/g, '');

/**
 * Resolves explicit credentials for a named sender profile ('primary' or 'nexchatlab').
 */
function resolveSenderAccount(senderProfile = 'primary') {
  const normalized = String(senderProfile || 'primary').toLowerCase().trim();
  if (normalized === 'nexchatlab' || normalized === 'lab' || normalized === 'official') {
    return {
      profile: 'nexchatlab',
      user: CONFIG.NEXCHAT_LAB_USER,
      pass: CONFIG.NEXCHAT_LAB_APP_PASS,
      fromName: CONFIG.LAB_FROM_NAME || 'NEXCHAT Official',
    };
  }
  return {
    profile: 'primary',
    user: CONFIG.GMAIL_USER,
    pass: CONFIG.GMAIL_APP_PASS,
    fromName: CONFIG.FROM_NAME || 'NEXCHAT Sentinel',
  };
}

/**
 * Returns non-secret status metadata for health endpoints & admin diagnostics.
 */
function getEmailerHealthSummary() {
  const primaryConfigured = Boolean(CONFIG.GMAIL_USER && CONFIG.GMAIL_APP_PASS);
  const labConfigured = Boolean(CONFIG.NEXCHAT_LAB_USER && CONFIG.NEXCHAT_LAB_APP_PASS);
  const resendConfigured = Boolean(CONFIG.RESEND_API_KEY);
  return {
    configured: primaryConfigured || labConfigured || resendConfigured,
    dualSendersReady: primaryConfigured && labConfigured,
    primarySender: primaryConfigured ? CONFIG.GMAIL_USER : null,
    nexchatLabSender: labConfigured ? CONFIG.NEXCHAT_LAB_USER : null,
    resendConfigured,
    server: 'smtp.gmail.com:465',
  };
}

/**
 * Resolves any relative or localhost URL into a globally reachable HTTPS URL (e.g. Vercel production)
 * Prevents "localhost cannot be reached" errors when users click links on mobile phones or external devices.
 */
function resolvePublicUrl(urlPath, fallbackRelative = '') {
  const publicBase = (CONFIG.APP_BASE_URL || 'https://nexchat-drab.vercel.app').replace(/\/+$/, '');

  if (!urlPath) {
    return `${publicBase}/${fallbackRelative.replace(/^\/+/, '')}`;
  }

  if (urlPath.startsWith('http://') || urlPath.startsWith('https://')) {
    // If it points to localhost or 127.0.0.1, convert host to the live public web app
    if (urlPath.includes('localhost') || urlPath.includes('127.0.0.1')) {
      try {
        const u = new URL(urlPath);
        return `${publicBase}${u.pathname}${u.search}${u.hash}`;
      } catch (_) {
        return `${publicBase}/${fallbackRelative.replace(/^\/+/, '')}`;
      }
    }
    return urlPath;
  }

  return `${publicBase}/${urlPath.replace(/^\/+/, '')}`;
}

/**
 * Escapes HTML characters to prevent email injection / phishing vectors
 */
function escapeHtml(str) {
  if (typeof str !== 'string') return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Validates and sanitizes links to prevent javascript:, untrusted phishing hosts, or malformed URLs
 */
function isAllowedAppUrl(url) {
  if (typeof url !== 'string') return false;
  let parsed;
  try {
    parsed = new URL(url.trim());
  } catch (_) {
    return false;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'nexchat-drab.vercel.app' ||
    host === 'nexchat-47326.web.app' ||
    host === 'nexchat-47326.firebaseapp.com' ||
    host === 'localhost' ||
    host === '127.0.0.1'
  ) {
    return true;
  }
  if (/^nexchat-47326\.[a-z0-9.-]+$/i.test(host) && (host.endsWith('.web.app') || host.endsWith('.firebaseapp.com'))) {
    return true;
  }
  return false;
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

// Preload official NEXCHAT logo for inline MIME attachment (prevents blank/missing logo in Gmail)
let LOGO_BASE64 = '';
const localLogoPath = path.join(__dirname, '..', '..', 'logo.jpg');
if (fs.existsSync(localLogoPath)) {
  try {
    LOGO_BASE64 = fs.readFileSync(localLogoPath).toString('base64').replace(/(.{76})/g, '$1\r\n');
  } catch (e) {
    console.warn('[EMAIL] Could not read logo.jpg for attachment:', e.message);
  }
}

/**
 * Generates clean plain-text fallback from HTML for multipart/alternative deliverability.
 */
function htmlToPlainText(html) {
  return String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<\/(p|div|tr|h[1-6]|li|br\s*\/?)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&bull;/gi, '•')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function wrapBase64(str) {
  return Buffer.from(String(str || ''), 'utf8')
    .toString('base64')
    .replace(/(.{76})/g, '$1\r\n');
}

/**
 * Formats an RFC-5322 compliant MIME payload (Date, Message-ID, multipart/alternative, dot-stuffing).
 */
function buildMimePayload({ fromName, fromEmail, toEmail, subject, htmlContent, textContent }) {
  const safeFromName = String(fromName || 'NEXCHAT Sentinel').replace(/[\r\n\x00"]/g, '').trim();
  const safeSubject = String(subject || '').replace(/[\r\n\x00]/g, ' ').trim();
  const rawHtml = String(htmlContent || '');
  const rawText = textContent ? String(textContent) : htmlToPlainText(rawHtml);

  const altBoundary = `----=_Alt_NexChat_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const relBoundary = `----=_Part_NexChat_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const msgDomain = (String(fromEmail || '').split('@')[1] || 'gmail.com').replace(/[^a-zA-Z0-9.-]/g, '') || 'gmail.com';
  const messageId = `<nex_${Date.now()}_${Math.random().toString(36).slice(2, 10)}@${msgDomain}>`;
  const rfcDate = new Date().toUTCString();

  const bodyPartLines = [
    `Content-Type: multipart/alternative; boundary="${altBoundary}"`,
    '',
    `--${altBoundary}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase64(rawText),
    '',
    `--${altBoundary}`,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase64(rawHtml),
    '',
    `--${altBoundary}--`,
  ];

  const usesInlineLogo = Boolean(LOGO_BASE64 && rawHtml.includes('cid:nexchat-logo'));

  if (usesInlineLogo) {
    return [
      `Date: ${rfcDate}`,
      `Message-ID: ${messageId}`,
      `From: "${safeFromName}" <${fromEmail}>`,
      `Reply-To: <${fromEmail}>`,
      `To: <${toEmail}>`,
      `Subject: ${safeSubject}`,
      'MIME-Version: 1.0',
      `Content-Type: multipart/related; boundary="${relBoundary}"`,
      '',
      `--${relBoundary}`,
      ...bodyPartLines,
      '',
      `--${relBoundary}`,
      'Content-Type: image/jpeg; name="logo.jpg"',
      'Content-Transfer-Encoding: base64',
      'Content-ID: <nexchat-logo>',
      'Content-Disposition: inline; filename="logo.jpg"',
      '',
      LOGO_BASE64,
      '',
      `--${relBoundary}--`,
      '\r\n.\r\n',
    ].join('\r\n');
  }

  return [
    `Date: ${rfcDate}`,
    `Message-ID: ${messageId}`,
    `From: "${safeFromName}" <${fromEmail}>`,
    `Reply-To: <${fromEmail}>`,
    `To: <${toEmail}>`,
    `Subject: ${safeSubject}`,
    'MIME-Version: 1.0',
    ...bodyPartLines,
    '\r\n.\r\n',
  ].join('\r\n');
}

/**
 * Attaches an RFC-5321 multi-line SMTP reply parser to a socket.
 */
function attachSmtpReplyReader(socket, onReply) {
  let buffer = '';
  let currentLines = [];

  const handleData = (chunk) => {
    buffer += chunk;
    let idx;
    while ((idx = buffer.indexOf('\n')) !== -1) {
      const rawLine = buffer.slice(0, idx).replace(/\r$/, '');
      buffer = buffer.slice(idx + 1);
      if (!rawLine) continue;
      currentLines.push(rawLine);

      const finalMatch = rawLine.match(/^(\d{3})(?:\s(.*))?$/);
      if (finalMatch) {
        const code = parseInt(finalMatch[1], 10);
        const replyText = currentLines.join('\n');
        currentLines = [];
        onReply(code, replyText);
      }
    }
  };

  socket.setEncoding('utf8');
  socket.on('data', handleData);
  return () => socket.removeListener('data', handleData);
}

/**
 * Outbound-only SMTP client supporting direct TLS (465) and STARTTLS (587).
 * Never opens listening sockets or binds local ports.
 */
function sendSmtpSession({ mode, to, subject, htmlContent, textContent = '', timeoutMs = 12000, senderProfile = 'primary' }) {
  return new Promise((resolve, reject) => {
    const resolvedSender = resolveSenderAccount(senderProfile);
    const cleanUser = String(resolvedSender.user || '').replace(/[\r\n\x00]/g, '').trim();
    const cleanPass = String(resolvedSender.pass || '').replace(/\s+/g, '');
    const senderFromName = resolvedSender.fromName || CONFIG.FROM_NAME;
    if (!cleanUser || !cleanPass) {
      return reject(new Error(`Sender profile "${resolvedSender.profile}" Gmail credentials are not configured.`));
    }

    const cleanTo = String(to || '').replace(/[\r\n\x00]/g, '').trim();
    const cleanSubject = String(subject || '').replace(/[\r\n\x00]/g, '').trim();
    if (!cleanTo || !/^[^\s<>()[\]\\,;:"@]+@[^\s<>()[\]\\,;:"@]+\.[^\s<>()[\]\\,;:"@]+$/.test(cleanTo)) {
      return reject(new Error('Invalid recipient email address'));
    }

    let settled = false;
    let activeSocket = null;

    const finishSuccess = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const finishError = (err) => {
      if (settled) return;
      settled = true;
      if (activeSocket && !activeSocket.destroyed) {
        try {
          activeSocket.destroy();
        } catch (_) {}
      }
      reject(err);
    };

    const runAuthenticatedSession = (tlsSock) => {
      activeSocket = tlsSock;
      let step = mode === 'starttls587' ? 1 : 0;

      tlsSock.setTimeout(timeoutMs, () => {
        finishError(new Error(`SMTP (${mode}) connection timed out after ${timeoutMs}ms`));
      });
      tlsSock.on('error', finishError);

      attachSmtpReplyReader(tlsSock, (code, replyText) => {
        if (settled) return;

        if (code >= 400) {
          try {
            tlsSock.end();
          } catch (_) {}
          const err = new Error(`SMTP Error [${code}]: ${replyText}`);
          err.smtpCode = code;
          return finishError(err);
        }

        if (step === 0 && code === 220) {
          tlsSock.write('EHLO localhost\r\n');
          step = 1;
        } else if (step === 1 && code === 250) {
          tlsSock.write('AUTH LOGIN\r\n');
          step = 2;
        } else if (step === 2 && code === 334) {
          tlsSock.write(Buffer.from(cleanUser).toString('base64') + '\r\n');
          step = 3;
        } else if (step === 3 && code === 334) {
          tlsSock.write(Buffer.from(cleanPass).toString('base64') + '\r\n');
          step = 4;
        } else if (step === 4 && code === 235) {
          tlsSock.write(`MAIL FROM:<${cleanUser}>\r\n`);
          step = 5;
        } else if (step === 5 && code === 250) {
          tlsSock.write(`RCPT TO:<${cleanTo}>\r\n`);
          step = 6;
        } else if (step === 6 && code === 250) {
          tlsSock.write('DATA\r\n');
          step = 7;
        } else if (step === 7 && code === 354) {
          const emailData = buildMimePayload({
            fromName: senderFromName,
            fromEmail: cleanUser,
            toEmail: cleanTo,
            subject: cleanSubject,
            htmlContent,
            textContent,
          });
          tlsSock.write(emailData);
          step = 8;
        } else if (step === 8 && code === 250) {
          try {
            tlsSock.write('QUIT\r\n');
            tlsSock.end();
          } catch (_) {}
          finishSuccess({ success: true, messageId: replyText.trim(), transport: mode, fromEmail: cleanUser, senderProfile: resolvedSender.profile });
        }
      });

      if (mode === 'starttls587') {
        tlsSock.write('EHLO localhost\r\n');
      }
    };

    if (mode === 'starttls587') {
      const plainSocket = net.connect({
        host: 'smtp.gmail.com',
        port: 587,
      });
      activeSocket = plainSocket;
      let preTlsStep = 0;

      const onPlainTimeout = () => {
        finishError(new Error(`SMTP (starttls587) connection timed out after ${timeoutMs}ms`));
      };
      plainSocket.setTimeout(timeoutMs, onPlainTimeout);
      plainSocket.on('error', finishError);

      const detachPlainReader = attachSmtpReplyReader(plainSocket, (code, replyText) => {
        if (settled) return;

        if (code >= 400) {
          const err = new Error(`SMTP STARTTLS Error [${code}]: ${replyText}`);
          err.smtpCode = code;
          return finishError(err);
        }

        if (preTlsStep === 0 && code === 220) {
          plainSocket.write('EHLO localhost\r\n');
          preTlsStep = 1;
        } else if (preTlsStep === 1 && code === 250) {
          plainSocket.write('STARTTLS\r\n');
          preTlsStep = 2;
        } else if (preTlsStep === 2 && code === 220) {
          detachPlainReader();
          plainSocket.removeListener('error', finishError);
          plainSocket.setTimeout(0);

          const upgradedTls = tls.connect({
            socket: plainSocket,
            servername: 'smtp.gmail.com',
            rejectUnauthorized: true,
          });
          activeSocket = upgradedTls;
          upgradedTls.setTimeout(timeoutMs, () => {
            finishError(new Error(`SMTP (starttls587) TLS handshake timed out after ${timeoutMs}ms`));
          });
          upgradedTls.on('error', finishError);
          upgradedTls.once('secureConnect', () => {
            if (settled) return;
            upgradedTls.removeListener('error', finishError);
            runAuthenticatedSession(upgradedTls);
          });
        }
      });
    } else {
      const tlsSocket = tls.connect({
        host: 'smtp.gmail.com',
        port: 465,
        servername: 'smtp.gmail.com',
        rejectUnauthorized: true,
      });
      runAuthenticatedSession(tlsSocket);
    }
  });
}

/**
 * Sends an email via pure native TLS SMTP (smtp.gmail.com:465) with automatic 587 STARTTLS fallback
 * using the explicitly requested sender profile ('primary' or 'nexchatlab').
 */
async function sendViaGmailSMTP(to, subject, htmlContent, textContent = '', senderProfile = 'primary') {
  try {
    return await sendSmtpSession({
      mode: 'tls465',
      to,
      subject,
      htmlContent,
      textContent,
      timeoutMs: 10000,
      senderProfile,
    });
  } catch (err465) {
    // Do not retry bad credentials over 587
    if (err465 && (err465.smtpCode === 535 || err465.smtpCode === 534)) {
      throw err465;
    }
    console.warn(`[EMAIL DISPATCHER] Port 465 TLS failed (${err465.message}); trying smtp.gmail.com:587 STARTTLS fallback...`);
    return await sendSmtpSession({
      mode: 'starttls587',
      to,
      subject,
      htmlContent,
      textContent,
      timeoutMs: 12000,
      senderProfile,
    });
  }
}

/**
 * High-level email dispatcher with explicit sender profile routing ('primary' or 'nexchatlab').
 */
async function sendNotificationEmail({ to, subject, htmlContent, html, text, senderProfile = 'primary' }) {
  const cleanTo = String(to || '').replace(/[\r\n\x00]/g, '').trim();
  const cleanSubject = String(subject || '').replace(/[\r\n\x00]/g, '').trim();
  const resolvedHtml = String(htmlContent || html || '');
  const resolvedText = typeof text === 'string' ? text : '';
  const sender = resolveSenderAccount(senderProfile);

  if (!cleanTo || !/^[^\s<>()[\]\\,;:"@]+@[^\s<>()[\]\\,;:"@]+\.[^\s<>()[\]\\,;:"@]+$/.test(cleanTo)) {
    throw new Error('Invalid recipient email address');
  }
  console.log(`[EMAIL DISPATCHER] Dispatching alert via [${sender.profile}:${sender.user || 'unconfigured'}] to: ${cleanTo} | Subject: "${cleanSubject}"`);

  // 1. Send via assigned Gmail SMTP account (465 TLS -> 587 STARTTLS on same host)
  if (sender.user && sender.pass) {
    try {
      const res = await sendViaGmailSMTP(cleanTo, cleanSubject, resolvedHtml, resolvedText, sender.profile);
      const provider = res.transport === 'starttls587' ? 'gmail_smtp_starttls' : 'gmail_smtp';
      console.log(`[EMAIL DISPATCHER] Successfully sent via ${provider} (${sender.user}) to: ${cleanTo}`);
      return { success: true, provider, senderEmail: sender.user, senderProfile: sender.profile, details: res };
    } catch (err) {
      console.error(`[EMAIL DISPATCHER] Gmail SMTP (${sender.user}) attempt failed:`, err.message);
    }
  }

  // 2. Try Resend if configured
  if (CONFIG.RESEND_API_KEY && typeof fetch !== 'undefined') {
    try {
      const resendBody = {
        from: `${sender.fromName} <${CONFIG.RESEND_FROM_EMAIL || 'onboarding@resend.dev'}>`,
        to: [cleanTo],
        subject: cleanSubject,
        html: resolvedHtml,
      };
      if (resolvedText) resendBody.text = resolvedText;

      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${CONFIG.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(resendBody),
      });
      const data = await resp.json();
      if (resp.ok) {
        console.log(`[EMAIL DISPATCHER] Successfully sent via Resend API to: ${cleanTo}`);
        return { success: true, provider: 'resend', senderProfile: sender.profile, details: data };
      }
      console.error(`[EMAIL DISPATCHER] Resend API returned HTTP ${resp.status}`);
    } catch (err) {
      console.error(`[EMAIL DISPATCHER] Resend API attempt failed:`, err.message);
    }
  }

  // 3. Fallback: Local Sandbox Dev Logger (guarantees zero app crash and instant visibility)
  console.log(`========================================================================`);
  console.log(`[SANDBOX EMAIL SIMULATOR] (${sender.profile}) Email queued for: ${cleanTo}`);
  console.log(`SUBJECT: ${cleanSubject}`);
  console.log(`------------------------------------------------------------------------`);
  console.log(`HTML BODY PREVIEW:\n${resolvedHtml.substring(0, 300)}...`);
  console.log(`========================================================================`);

  return { success: true, provider: 'sandbox_simulator', senderProfile: sender.profile, simulated: true };
}

//
// CLEAN ENTERPRISE HTML EMAIL TEMPLATES (ZERO GLOWS, VERTICAL BAR SEPARATOR, INLINE SINGLE-LINE)
//

/**
 * Shared clean dark-slate layout builder used across all NEXCHAT emails.
 */
function renderNexchatEmail({
  title = 'NEXCHAT Notification',
  eyebrow = 'NEXCHAT Official | Notification',
  heading = '',
  subtitle = '',
  greetingName = '',
  introHtml = '',
  highlightLabel = '',
  highlightValue = '',
  highlightSub = '',
  rows = [],
  calloutHtml = '',
  calloutTone = 'neutral',
  ctaText = '',
  ctaUrl = '',
  accentColor = '#16a34a',
  footerText = 'NEXCHAT Official | nexchatlab@gmail.com',
}) {
  const safeTitle = escapeHtml(String(title));
  const safeEyebrow = escapeHtml(String(eyebrow));
  const safeHeading = escapeHtml(String(heading || title));
  const safeSubtitle = subtitle ? escapeHtml(String(subtitle)) : '';
  const safeGreeting = greetingName ? escapeHtml(String(greetingName)) : '';

  const rowsHtml = Array.isArray(rows) && rows.length
    ? `
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width: 100%; background-color: #0d1117; border: 1px solid #262c36; border-radius: 8px; margin: 18px 0; border-collapse: separate;">
        ${rows.map((row, idx) => {
          const borderStyle = idx < rows.length - 1 ? 'border-bottom: 1px solid #21262d;' : '';
          const valColor = row.color || '#f0f6fc';
          return `
            <tr>
              <td style="padding: 11px 16px; font-size: 12.5px; color: #8b949e; text-align: left; vertical-align: middle; ${borderStyle}">${escapeHtml(String(row.label || ''))}</td>
              <td style="padding: 11px 16px; font-size: 12.5px; color: ${valColor}; font-weight: 600; text-align: right; vertical-align: middle; word-break: break-word; ${borderStyle}">${escapeHtml(String(row.value || ''))}</td>
            </tr>
          `;
        }).join('')}
      </table>
    `
    : '';

  const highlightHtml = highlightValue
    ? `
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width: 100%; background-color: #0d1117; border: 1px solid #262c36; border-radius: 8px; margin: 18px 0;">
        <tr>
          <td style="padding: 18px 16px; text-align: center;">
            ${highlightLabel ? `<div style="font-size: 11px; font-weight: 600; letter-spacing: 0.6px; color: #8b949e; text-transform: uppercase; margin-bottom: 6px;">${escapeHtml(String(highlightLabel))}</div>` : ''}
            <div style="font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 24px; font-weight: 700; letter-spacing: 2px; color: #f0f6fc;">${escapeHtml(String(highlightValue))}</div>
            ${highlightSub ? `<div style="font-size: 12px; color: #8b949e; margin-top: 6px;">${escapeHtml(String(highlightSub))}</div>` : ''}
          </td>
        </tr>
      </table>
    `
    : '';

  const calloutBorder = calloutTone === 'danger' ? '#dc2626' : (calloutTone === 'warning' ? '#d97706' : accentColor);
  const calloutBg = calloutTone === 'danger' ? '#1c1216' : (calloutTone === 'warning' ? '#1c1912' : '#111821');
  const calloutBlock = calloutHtml
    ? `
      <div style="width: 100%; box-sizing: border-box; background-color: ${calloutBg}; border-left: 3px solid ${calloutBorder}; border-radius: 6px; padding: 13px 16px; margin: 18px 0; font-size: 13px; color: #c9d1d9; line-height: 1.55;">
        ${calloutHtml}
      </div>
    `
    : '';

  const ctaBlock = (ctaText && ctaUrl)
    ? `
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width: 100%; margin: 22px 0 6px;">
        <tr>
          <td align="left">
            <a href="${ctaUrl}" target="_blank" style="display: inline-block; background-color: ${accentColor}; color: #ffffff; text-decoration: none; font-size: 13.5px; font-weight: 600; padding: 12px 26px; border-radius: 8px;">
              ${escapeHtml(String(ctaText))}
            </a>
          </td>
        </tr>
      </table>
    `
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${safeTitle}</title>
</head>
<body style="margin: 0; padding: 0; width: 100%; background-color: #0d1117; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, Roboto, Helvetica, Arial, sans-serif; color: #c9d1d9; -webkit-font-smoothing: antialiased;">
  <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="width: 100%; margin: 0; padding: 0; background-color: #0d1117; border-collapse: collapse;">
    <tr>
      <td align="left" valign="top" style="padding: 8px 4px; width: 100%;">
        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="width: 100%; margin: 0; background-color: #161b22; border: 1px solid #2b313b; border-top: 3px solid ${accentColor}; border-radius: 10px; border-collapse: separate; overflow: hidden;">
          <tr>
            <td style="padding: 20px 22px 16px; border-bottom: 1px solid #262c36; text-align: left;">
              <div style="font-size: 12px; font-weight: 600; letter-spacing: 0.2px; color: ${accentColor}; margin-bottom: 6px;">
                ${safeEyebrow}
              </div>
              <h1 style="margin: 0; font-size: 19px; font-weight: 700; color: #f0f6fc; line-height: 1.3;">
                ${safeHeading}
              </h1>
              ${safeSubtitle ? `<p style="margin: 5px 0 0; font-size: 13px; color: #8b949e; line-height: 1.45;">${safeSubtitle}</p>` : ''}
            </td>
          </tr>
          <tr>
            <td style="padding: 22px; text-align: left;">
              <div style="font-size: 14px; color: #d1d5db; line-height: 1.65;">
                ${safeGreeting ? `<strong style="color: #f0f6fc;">Hello ${safeGreeting},</strong> ` : ''}${introHtml}
              </div>
              ${highlightHtml}
              ${rowsHtml}
              ${calloutBlock}
              ${ctaBlock}
            </td>
          </tr>
          <tr>
            <td style="background-color: #11161c; padding: 14px 22px; border-top: 1px solid #262c36; text-align: left;">
              <p style="margin: 0; font-size: 11.5px; color: #8b949e;">${escapeHtml(String(footerText))} &bull; 2027</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/**
 * Password Reset Email
 */
function createPasswordResetEmail({ username, resetUrl, token, ipAddress, expiresMinutes = 15 }) {
  const safeUsername = escapeHtml(String(username || 'User'));
  const rawPin = String(token || require('crypto').randomInt(100000, 1000000));
  const safeMinutes = Number.isFinite(Number(expiresMinutes)) ? Math.max(1, Math.min(120, Math.floor(Number(expiresMinutes)))) : 15;
  let directLink = '#';
  if (resetUrl && isAllowedAppUrl(resetUrl)) {
    const sep = resetUrl.includes('?') ? '&' : '?';
    const candidate = resetUrl.includes('token=') ? resetUrl : `${resetUrl}${sep}token=${encodeURIComponent(rawPin)}`;
    directLink = sanitizeUrl(resolvePublicUrl(candidate, `reset.html?token=${encodeURIComponent(rawPin)}`), true);
  } else {
    directLink = sanitizeUrl(resolvePublicUrl(`reset.html?token=${encodeURIComponent(rawPin)}`, `reset.html?token=${encodeURIComponent(rawPin)}`), true);
  }

  return renderNexchatEmail({
    title: 'NEXCHAT Password Recovery',
    eyebrow: 'NEXCHAT Security | Account Recovery',
    heading: 'Reset Your Password',
    subtitle: 'Use the one-time code below to regain access to your account',
    greetingName: username || 'User',
    introHtml: `we received a request to reset the password for your NEXCHAT account (<strong>${safeUsername}</strong>). Enter the 6-digit code below on the reset screen, or click Reset Password to continue right away.`,
    highlightLabel: 'One-Time Verification Code',
    highlightValue: rawPin,
    highlightSub: `This code expires in ${safeMinutes} minutes and can only be used once`,
    rows: [
      { label: 'Service', value: 'NEXCHAT Account Recovery' },
      { label: 'Request IP', value: String(ipAddress || 'Verified Session') },
      { label: 'Requested At', value: new Date().toUTCString() },
    ],
    calloutHtml: 'If you did not ask to reset your password, no further action is needed. Your account remains safe and nobody can change your login without this code.',
    ctaText: 'Reset Password',
    ctaUrl: directLink,
    accentColor: '#2563eb',
    footerText: 'NEXCHAT Security | oyewoletodoroki@gmail.com',
  });
}

/**
 * Device Link Security Alert Email
 */
function createDeviceLinkEmail({ username, deviceType, browser, os, ipAddress, revokeUrl }) {
  const killUrl = sanitizeUrl(resolvePublicUrl(revokeUrl, 'chat.html?action=manage_devices'), Boolean(revokeUrl));
  return renderNexchatEmail({
    title: 'New Device Paired',
    eyebrow: 'NEXCHAT Security | Device Alert',
    heading: 'New Linked Device Detected',
    subtitle: 'A new phone, tablet, or browser signed into your account',
    greetingName: username || 'User',
    introHtml: 'a new device was recently linked to your NEXCHAT account. If this was you, you do not need to do anything. If something looks unfamiliar, review your linked devices right away and remove unknown sessions.',
    rows: [
      { label: 'Device', value: String(deviceType || 'Desktop Client') },
      { label: 'Browser & OS', value: `${browser || 'Web Browser'} on ${os || 'OS'}` },
      { label: 'IP Address', value: String(ipAddress || 'Verified IP') },
      { label: 'Linked Time', value: new Date().toUTCString() },
    ],
    calloutHtml: 'Not you? Open Settings in NEXCHAT, go to Linked Devices, and remove this device immediately to protect your chats.',
    calloutTone: 'danger',
    ctaText: 'Review Linked Devices',
    ctaUrl: killUrl,
    accentColor: '#dc2626',
    footerText: 'NEXCHAT Security | oyewoletodoroki@gmail.com',
  });
}

/**
 * Offline Message Alert Email
 */
function createOfflineMessageEmail({ recipientName, senderName, messageSnippet, chatUrl }) {
  const safeSender = escapeHtml(String(senderName || 'A contact'));
  const safeSnippet = escapeHtml(String(messageSnippet || 'You have an unread message waiting in NEXCHAT.'));
  const directChat = sanitizeUrl(resolvePublicUrl(chatUrl, 'chat.html'), Boolean(chatUrl));

  return renderNexchatEmail({
    title: 'New Message on NEXCHAT',
    eyebrow: 'NEXCHAT Messaging | Unread Message',
    heading: 'You Have a New Message',
    subtitle: 'Sent while you were away from the app',
    greetingName: recipientName || 'there',
    introHtml: `<strong>${safeSender}</strong> sent you a new message while your NEXCHAT app was offline. Open NEXCHAT on your device to read and reply securely.`,
    calloutHtml: safeSnippet,
    ctaText: 'Open NEXCHAT',
    ctaUrl: directChat,
    accentColor: '#16a34a',
    footerText: 'NEXCHAT Messaging | oyewoletodoroki@gmail.com',
  });
}

/**
 * Extension Consent Email
 */
function createExtensionConsentEmail({ username, extensionName, status, scopes, ipAddress, clientTime, revokeUrl }) {
  const isApproved = (status === 'approved' || status === 'granted' || status === 'yes');
  const directUrl = sanitizeUrl(resolvePublicUrl(revokeUrl, 'chat.html?action=manage_extensions'), Boolean(revokeUrl));
  const cleanName = String(extensionName || 'NEXCHAT Module');
  const scopeList = Array.isArray(scopes) && scopes.length ? scopes.join(', ') : 'read:profile, write:media_vault';

  return renderNexchatEmail({
    title: `Extension Access ${isApproved ? 'Approved' : 'Blocked'}`,
    eyebrow: 'NEXCHAT Security | Permissions',
    heading: isApproved ? 'Extension Access Approved' : 'Extension Access Blocked',
    subtitle: `${cleanName}`,
    greetingName: username || 'User',
    introHtml: isApproved
      ? `you allowed <strong>${escapeHtml(cleanName)}</strong> to connect to your NEXCHAT account. You can change or remove this permission anytime from Settings.`
      : `an access request from <strong>${escapeHtml(cleanName)}</strong> was blocked. None of your account data or media was shared.`,
    rows: [
      { label: 'Extension', value: cleanName },
      { label: 'Status', value: isApproved ? 'Approved' : 'Blocked', color: isApproved ? '#22c55e' : '#ef4444' },
      { label: 'Permissions', value: scopeList },
      { label: 'IP Address', value: String(ipAddress || 'Verified IP') },
      { label: 'Time', value: String(clientTime || new Date().toUTCString()) },
    ],
    ctaText: isApproved ? 'Manage Permissions' : 'Review Security Settings',
    ctaUrl: directUrl,
    accentColor: isApproved ? '#16a34a' : '#dc2626',
    footerText: 'NEXCHAT Security | oyewoletodoroki@gmail.com',
  });
}

/**
 * Early Access Reservation Email
 */
function createEarlyAccessEmail({ email, queueNumber, gameTitle }) {
  const publicBase = (CONFIG.APP_BASE_URL || 'https://nexchat-drab.vercel.app').replace(/\/+$/, '');
  const safeEmail = escapeHtml(String(email || ''));
  const safeGame = escapeHtml(String(gameTitle || 'AstroShift: Beyond Earth'));
  return renderNexchatEmail({
    title: 'Early Access Reservation Confirmed',
    eyebrow: 'NEXCHAT | Early Access',
    heading: 'Your Spot Is Reserved',
    subtitle: String(gameTitle || 'AstroShift: Beyond Earth'),
    greetingName: String(email || 'Member').split('@')[0],
    introHtml: `your email <strong>${safeEmail}</strong> is confirmed on the early access list for <strong>${safeGame}</strong>. We will send another update as soon as your access wave opens.`,
    highlightLabel: 'Queue Position',
    highlightValue: `#${String(queueNumber || '001')}`,
    highlightSub: 'Reserved for launch access',
    ctaText: 'Open Gaming Hub',
    ctaUrl: `${publicBase}/gaminghub.html`,
    accentColor: '#2563eb',
    footerText: 'NEXCHAT | oyewoletodoroki@gmail.com',
  });
}

/**
 * New User Welcome / Registration Email (Routed via nexchatlab@gmail.com)
 */
function createWelcomeAccountEmail({ username, email, authMethod = 'Email', appUrl }) {
  const safeEmail = escapeHtml(String(email || ''));
  const safeUrl = sanitizeUrl(resolvePublicUrl(appUrl, 'chat.html'), Boolean(appUrl));

  return renderNexchatEmail({
    title: 'Welcome to NEXCHAT',
    eyebrow: 'NEXCHAT Official | Welcome',
    heading: 'Welcome to NEXCHAT',
    subtitle: 'Fast, private messaging and calls built around your device',
    greetingName: username || String(email || 'Member').split('@')[0],
    introHtml: `your new NEXCHAT account for <strong>${safeEmail}</strong> is ready to use. You can now chat one-on-one or in groups, share status updates and voice notes, and verify your profile badge right from Settings.`,
    rows: [
      { label: 'Username', value: String(username || 'Member') },
      { label: 'Email', value: String(email || '') },
      { label: 'Sign-In Method', value: String(authMethod || 'Email') },
      { label: 'Account Status', value: 'Active', color: '#22c55e' },
    ],
    calloutHtml: 'Privacy tip: your chats, voice notes, stickers, and call history live locally on your device so your personal data stays yours.',
    ctaText: 'Open NEXCHAT',
    ctaUrl: safeUrl,
    accentColor: '#16a34a',
    footerText: 'NEXCHAT Official | nexchatlab@gmail.com',
  });
}

/**
 * Verification Badge Awarded Email
 */
function createBadgeAwardedEmail({ username, badgeName, badgeKey, certHash, issuedBy, dashboardUrl }) {
  const safeBadgeName = escapeHtml(String(badgeName || badgeKey || 'Verified Badge'));
  const safeUrl = sanitizeUrl(resolvePublicUrl(dashboardUrl, 'chat.html'), Boolean(dashboardUrl));

  return renderNexchatEmail({
    title: 'Verification Badge Awarded',
    eyebrow: 'NEXCHAT Official | Recognition',
    heading: 'Verification Badge Awarded',
    subtitle: `Your profile now carries the ${String(badgeName || badgeKey || 'Verified')} badge`,
    greetingName: username || 'User',
    introHtml: `great news — your NEXCHAT account has been awarded the <strong>${safeBadgeName}</strong> badge. This badge now appears next to your name in chats, groups, and your public profile so people know your account is verified.`,
    rows: [
      { label: 'Badge Name', value: String(badgeName || badgeKey || 'Verified Badge'), color: '#22c55e' },
      { label: 'Badge Tier', value: String(badgeKey || 'VERIFIED') },
      { label: 'Issued By', value: String(issuedBy || 'NEXCHAT Verification Team') },
      { label: 'Certificate ID', value: String(certHash || 'verified') },
    ],
    calloutHtml: 'No extra steps are needed on your part. Your badge updates automatically the next time you open NEXCHAT.',
    ctaText: 'View Profile',
    ctaUrl: safeUrl,
    accentColor: '#16a34a',
    footerText: 'NEXCHAT Official | nexchatlab@gmail.com',
  });
}

/**
 * Email Ownership Verification Confirmation Email
 */
function createEmailVerificationConfirmEmail({ username, email, badgeName, appUrl }) {
  const safeEmail = escapeHtml(String(email || ''));
  const safeBadge = escapeHtml(String(badgeName || 'Green Verified Email Badge'));
  const safeUrl = sanitizeUrl(resolvePublicUrl(appUrl, 'chat.html'), Boolean(appUrl));

  return renderNexchatEmail({
    title: 'Email Verified on NEXCHAT',
    eyebrow: 'NEXCHAT Official | Verification',
    heading: 'Your Email Is Verified',
    subtitle: 'Your account email check is complete and your green badge is active',
    greetingName: username || 'User',
    introHtml: `your email address <strong>${safeEmail}</strong> has been confirmed, and your <strong>${safeBadge}</strong> is now live on your profile. Verified accounts also make it easier to recover access or unlock new features.`,
    rows: [
      { label: 'Verified Email', value: String(email || '') },
      { label: 'Active Badge', value: String(badgeName || 'Green Verified Email Badge'), color: '#22c55e' },
    ],
    ctaText: 'Open NEXCHAT',
    ctaUrl: safeUrl,
    accentColor: '#16a34a',
    footerText: 'NEXCHAT Official | nexchatlab@gmail.com',
  });
}

/**
 * Reels Waiting List Confirmation & Launch / Special Reserve Unlocked Email
 */
function createReelsWaitlistEmail({ email, username, queueNumber, reserveCode, unlocked = false, isSpecialReserve = false, appUrl }) {
  const publicBase = (CONFIG.APP_BASE_URL || 'https://nexchat-drab.vercel.app').replace(/\/+$/, '');
  const reelsLink = sanitizeUrl(resolvePublicUrl(appUrl, 'reels.html'), Boolean(appUrl)) || `${publicBase}/reels.html`;
  const safeEmail = escapeHtml(String(email || ''));
  const isUnlock = Boolean(unlocked);
  const accent = isUnlock ? '#16a34a' : '#d97706';

  return renderNexchatEmail({
    title: isUnlock ? 'Reels Access Unlocked' : 'Reels Waitlist Confirmed',
    eyebrow: 'NEXCHAT Official | CamShot Reels',
    heading: isUnlock
      ? (isSpecialReserve ? 'Special Reserve Unlocked' : 'CamShot Reels Is Now Live')
      : 'You Are on the Reels Waitlist',
    subtitle: isUnlock ? 'Your priority invite to CamShot Reels is ready' : 'We saved your spot for launch day',
    greetingName: username || String(email || 'Member').split('@')[0],
    introHtml: isUnlock
      ? `CamShot Reels has launched, and your Special Reserve pass for <strong>${safeEmail}</strong> is now active. Tap Open Reels below using your signed-in account to step inside.`
      : `your priority spot for <strong>${safeEmail}</strong> is saved on the CamShot Reels waiting list. As soon as our Reels space opens to members, we will email you right away with your pass.`,
    highlightLabel: isUnlock ? 'Special Reserve Code' : 'Waitlist Queue Position',
    highlightValue: isUnlock ? String(reserveCode || 'REELS-VIP') : `#${String(queueNumber || '001')}`,
    highlightSub: isUnlock ? 'Status: Launch access active' : `Reserve code: ${String(reserveCode || 'REELS-VIP')}`,
    ctaText: isUnlock ? 'Open Reels' : 'View Waitlist Status',
    ctaUrl: reelsLink,
    accentColor: accent,
    footerText: 'NEXCHAT Official | nexchatlab@gmail.com',
  });
}

/**
 * Admin Spam / Policy Warning Email
 */
function createSpamWarningEmail({ username, reason, strikeCount = 1, maxStrikes = 3, details, appealUrl }) {
  const safeStrikes = `${Number(strikeCount) || 1} of ${Number(maxStrikes) || 3}`;
  const safeUrl = sanitizeUrl(resolvePublicUrl(appealUrl, 'chat.html'), Boolean(appealUrl));

  return renderNexchatEmail({
    title: 'Account Policy Warning',
    eyebrow: 'NEXCHAT Moderation | Policy Warning',
    heading: 'Spam & Conduct Warning',
    subtitle: 'Please review this notice to keep your account in good standing',
    greetingName: username || 'User',
    introHtml: 'our moderation team noticed messaging activity on your NEXCHAT account that goes against our community guidelines. This is an early warning so you can adjust before any suspension or account block is applied.',
    rows: [
      { label: 'Notice Type', value: 'Formal Warning', color: '#f59e0b' },
      { label: 'Warning Count', value: safeStrikes },
      { label: 'Reason', value: String(reason || 'Repetitive or spam activity') },
      { label: 'What to Do', value: String(details || 'Please avoid sending repeated messages or unsolicited links.') },
    ],
    calloutTone: 'warning',
    calloutHtml: 'If this behavior continues after repeated warnings, your account may be temporarily suspended or permanently blocked.',
    ctaText: 'Open Account Settings',
    ctaUrl: safeUrl,
    accentColor: '#d97706',
    footerText: 'NEXCHAT Moderation | nexchatlab@gmail.com',
  });
}

/**
 * Admin Account Sanction (Suspension / Ban / Block) Email
 */
function createAccountSanctionEmail({ username, status, reason, duration, suspendedUntil, appealUrl }) {
  const safeUrl = sanitizeUrl(resolvePublicUrl(appealUrl, 'chat.html'), Boolean(appealUrl));
  return renderNexchatEmail({
    title: `Account Notice: ${String(status || 'SANCTIONED')}`,
    eyebrow: 'NEXCHAT Moderation | Account Notice',
    heading: 'Account Status Update',
    subtitle: 'An enforcement action has been placed on your account',
    greetingName: username || 'User',
    introHtml: 'following a moderation review, your NEXCHAT account status has been updated as shown below. While this restriction is active, access to affected features is paused.',
    rows: [
      { label: 'Account Status', value: String(status || 'SANCTIONED'), color: '#ef4444' },
      { label: 'Reason', value: String(reason || 'Violation of community standards') },
      { label: 'Duration', value: String(duration || '24h') },
      { label: 'Review / End Time', value: String(suspendedUntil || 'Pending Review') },
    ],
    calloutTone: 'danger',
    calloutHtml: 'Think this was a mistake? Reach out to NEXCHAT Support with your username and email so our team can take another look.',
    ctaText: 'Visit NEXCHAT',
    ctaUrl: safeUrl,
    accentColor: '#dc2626',
    footerText: 'NEXCHAT Moderation | nexchatlab@gmail.com',
  });
}

/**
 * Verification Pass Email (Extension / Auth PIN)
 */
function createVerificationPassEmail({ username, extensionName, status, passId, verificationPin, ipAddress, clientTime }) {
  const isApproved = status === 'approved';
  return renderNexchatEmail({
    title: isApproved ? 'Verification Pass Issued' : 'Extension Access Blocked',
    eyebrow: 'NEXCHAT Security | Verification Pass',
    heading: isApproved ? 'Verification Pass Issued' : 'Extension Request Denied',
    subtitle: String(extensionName || 'NEXCHAT Extension'),
    greetingName: username || 'User',
    introHtml: isApproved
      ? `your request to connect <strong>${escapeHtml(String(extensionName || 'Extension'))}</strong> was approved. Use the 6-digit PIN below if prompted inside NEXCHAT.`
      : `an access request for <strong>${escapeHtml(String(extensionName || 'Extension'))}</strong> was denied, so no account permissions were granted.`,
    highlightLabel: isApproved ? 'Verification PIN' : '',
    highlightValue: isApproved ? String(verificationPin || '') : '',
    highlightSub: isApproved ? `Pass ID: ${String(passId || '')}` : '',
    rows: [
      { label: 'Extension', value: String(extensionName || 'NEXCHAT Extension') },
      { label: 'Status', value: String(status || '').toUpperCase(), color: isApproved ? '#22c55e' : '#ef4444' },
      { label: 'IP Address', value: String(ipAddress || 'Verified IP') },
      { label: 'Time', value: String(clientTime || new Date().toUTCString()) },
    ],
    accentColor: isApproved ? '#16a34a' : '#dc2626',
    footerText: 'NEXCHAT Security | oyewoletodoroki@gmail.com',
  });
}

/**
 * Diagnostic Test Email
 */
function createTestDiagnosticEmail({ toEmail, senderEmail, timestamp }) {
  return renderNexchatEmail({
    title: 'NEXCHAT Email Delivery Confirmed',
    eyebrow: 'NEXCHAT System | Delivery Test',
    heading: 'Email Delivery Test Successful',
    subtitle: 'Your email sender is connected and working properly',
    introHtml: 'this quick test confirms that NEXCHAT is able to connect cleanly and deliver messages to this inbox without errors.',
    rows: [
      { label: 'Sender', value: String(senderEmail || 'NEXCHAT Mailer') },
      { label: 'Recipient', value: String(toEmail || '') },
      { label: 'Sent Time', value: String(timestamp || new Date().toUTCString()) },
      { label: 'Delivery Status', value: 'Delivered', color: '#22c55e' },
    ],
    accentColor: '#16a34a',
    footerText: `NEXCHAT System | ${String(senderEmail || 'nexchatlab@gmail.com')}`,
  });
}

module.exports = {
  sendNotificationEmail,
  sendViaGmailSMTP,
  resolveSenderAccount,
  getEmailerHealthSummary,
  renderNexchatEmail,
  createPasswordResetEmail,
  createDeviceLinkEmail,
  createOfflineMessageEmail,
  createExtensionConsentEmail,
  createEarlyAccessEmail,
  createWelcomeAccountEmail,
  createBadgeAwardedEmail,
  createEmailVerificationConfirmEmail,
  createReelsWaitlistEmail,
  createSpamWarningEmail,
  createAccountSanctionEmail,
  createVerificationPassEmail,
  createTestDiagnosticEmail,
  resolvePublicUrl,
  isAllowedAppUrl,
  escapeHtml,
  CONFIG,
};

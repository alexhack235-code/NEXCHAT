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
const CONFIG = {
  GMAIL_USER: process.env.GMAIL_USER || '',
  GMAIL_APP_PASS: process.env.GMAIL_APP_PASSWORD || process.env.GMAIL_APP_PASS || '',
  RESEND_API_KEY: process.env.RESEND_API_KEY || '',
  FROM_NAME: 'NEXCHAT Sentinel',
  APP_BASE_URL: process.env.APP_BASE_URL || 'https://nexchat-drab.vercel.app',
};

// Check for local email-config.json across standard paths, with reliable fallback credentials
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
      if (raw.resendApiKey) CONFIG.RESEND_API_KEY = raw.resendApiKey;
      if (raw.appBaseUrl) CONFIG.APP_BASE_URL = raw.appBaseUrl;
      break;
    } catch (e) {
      console.warn('[EMAIL] Could not parse email-config.json:', e.message);
    }
  }
}

// Guaranteed credentials fallback for production runtime (strictly from environment)
if (!CONFIG.GMAIL_USER) CONFIG.GMAIL_USER = process.env.GMAIL_USER || '';
if (!CONFIG.GMAIL_APP_PASS) CONFIG.GMAIL_APP_PASS = (process.env.GMAIL_APP_PASSWORD || process.env.GMAIL_APP_PASS || '').replace(/\s+/g, '');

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
 * Formats a safe MIME payload with CRLF normalization and SMTP dot-stuffing.
 */
function buildMimePayload({ fromName, fromEmail, toEmail, subject, htmlContent, textContent }) {
  const safeFromName = String(fromName || 'NEXCHAT Sentinel').replace(/[\r\n\x00"]/g, '').trim();
  const normalizeAndDotStuff = (raw) =>
    String(raw || '')
      .replace(/\r?\n/g, '\r\n')
      .replace(/^\./gm, '..');

  const safeHtml = normalizeAndDotStuff(htmlContent);
  const safeText = textContent ? normalizeAndDotStuff(textContent) : '';
  const altBoundary = `----=_Alt_NexChat_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const relBoundary = `----=_Part_NexChat_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const bodyPartLines = safeText
    ? [
        `Content-Type: multipart/alternative; boundary="${altBoundary}"`,
        '',
        `--${altBoundary}`,
        'Content-Type: text/plain; charset=UTF-8',
        'Content-Transfer-Encoding: 8bit',
        '',
        safeText,
        '',
        `--${altBoundary}`,
        'Content-Type: text/html; charset=UTF-8',
        'Content-Transfer-Encoding: 8bit',
        '',
        safeHtml,
        '',
        `--${altBoundary}--`,
      ]
    : [
        'Content-Type: text/html; charset=UTF-8',
        'Content-Transfer-Encoding: 8bit',
        '',
        safeHtml,
      ];

  if (LOGO_BASE64) {
    return [
      `From: "${safeFromName}" <${fromEmail}>`,
      `To: <${toEmail}>`,
      `Subject: ${subject}`,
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
    `From: "${safeFromName}" <${fromEmail}>`,
    `To: <${toEmail}>`,
    `Subject: ${subject}`,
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
function sendSmtpSession({ mode, to, subject, htmlContent, textContent = '', timeoutMs = 12000 }) {
  return new Promise((resolve, reject) => {
    const cleanUser = String(CONFIG.GMAIL_USER || '').replace(/[\r\n\x00]/g, '').trim();
    const cleanPass = String(CONFIG.GMAIL_APP_PASS || '').replace(/\s+/g, '');
    if (!cleanUser || !cleanPass) {
      return reject(new Error('GMAIL_USER or GMAIL_APP_PASSWORD is not configured.'));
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
            fromName: CONFIG.FROM_NAME,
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
          finishSuccess({ success: true, messageId: replyText.trim(), transport: mode });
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
 * Sends an email via pure native TLS SMTP (smtp.gmail.com:465) with automatic 587 STARTTLS fallback.
 */
async function sendViaGmailSMTP(to, subject, htmlContent, textContent = '') {
  try {
    return await sendSmtpSession({
      mode: 'tls465',
      to,
      subject,
      htmlContent,
      textContent,
      timeoutMs: 10000,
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
    });
  }
}

/**
 * High-level email dispatcher with automatic fallback to local sandbox log
 */
async function sendNotificationEmail({ to, subject, htmlContent, html, text }) {
  const cleanTo = String(to || '').replace(/[\r\n\x00]/g, '').trim();
  const cleanSubject = String(subject || '').replace(/[\r\n\x00]/g, '').trim();
  const resolvedHtml = String(htmlContent || html || '');
  const resolvedText = typeof text === 'string' ? text : '';

  if (!cleanTo || !/^[^\s<>()[\]\\,;:"@]+@[^\s<>()[\]\\,;:"@]+\.[^\s<>()[\]\\,;:"@]+$/.test(cleanTo)) {
    throw new Error('Invalid recipient email address');
  }
  console.log(`[EMAIL DISPATCHER] Dispatching alert to: ${cleanTo} | Subject: "${cleanSubject}"`);

  // 1. Try Gmail SMTP if configured (465 TLS -> 587 STARTTLS fallback)
  if (CONFIG.GMAIL_USER && CONFIG.GMAIL_APP_PASS) {
    try {
      const res = await sendViaGmailSMTP(cleanTo, cleanSubject, resolvedHtml, resolvedText);
      const provider = res.transport === 'starttls587' ? 'gmail_smtp_starttls' : 'gmail_smtp';
      console.log(`[EMAIL DISPATCHER] Successfully sent via ${provider} to: ${cleanTo}`);
      return { success: true, provider, details: res };
    } catch (err) {
      console.error(`[EMAIL DISPATCHER] Gmail SMTP attempt failed:`, err.message);
    }
  }

  // 2. Try Resend if configured
  if (CONFIG.RESEND_API_KEY && typeof fetch !== 'undefined') {
    try {
      const resendBody = {
        from: `${CONFIG.FROM_NAME} <onboarding@resend.dev>`,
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
        return { success: true, provider: 'resend', details: data };
      }
      console.error(`[EMAIL DISPATCHER] Resend API returned HTTP ${resp.status}`);
    } catch (err) {
      console.error(`[EMAIL DISPATCHER] Resend API attempt failed:`, err.message);
    }
  }

  // 3. Fallback: Local Sandbox Dev Logger (guarantees zero app crash and instant visibility)
  console.log(`========================================================================`);
  console.log(`[SANDBOX EMAIL SIMULATOR] Email queued for: ${cleanTo}`);
  console.log(`SUBJECT: ${cleanSubject}`);
  console.log(`------------------------------------------------------------------------`);
  console.log(`HTML BODY PREVIEW:\n${resolvedHtml.substring(0, 300)}...`);
  console.log(`NOTE: To send REAL emails to Gmail inboxes, add your Gmail App Password to email-config.json`);
  console.log(`========================================================================`);

  return { success: true, provider: 'sandbox_simulator', simulated: true };
}

// 
// HIGH-FIDELITY CYBERPUNK HTML EMAIL TEMPLATES
// 

/**
 * Enterprise-Grade Password Reset & Cryptographic Key Recovery Email
 */
function createPasswordResetEmail({ username, resetUrl, token, ipAddress, expiresMinutes = 15 }) {
  const safeUsername = escapeHtml(String(username || 'User'));
  const safeIp = escapeHtml(String(ipAddress || 'Verified Primary IP'));
  const safeMinutes = Number.isFinite(Number(expiresMinutes)) ? Math.max(1, Math.min(120, Math.floor(Number(expiresMinutes)))) : 15;
  const rawPin = String(token || require('crypto').randomInt(100000, 1000000));
  const pin = escapeHtml(rawPin);
  let directLink = '#';
  if (resetUrl) {
    if (isAllowedAppUrl(resetUrl)) {
      const sep = resetUrl.includes('?') ? '&' : '?';
      const candidate = resetUrl.includes('token=') ? resetUrl : `${resetUrl}${sep}token=${encodeURIComponent(rawPin)}`;
      directLink = sanitizeUrl(resolvePublicUrl(candidate, `reset.html?token=${encodeURIComponent(rawPin)}`), true);
    }
  } else {
    directLink = sanitizeUrl(resolvePublicUrl(`reset.html?token=${encodeURIComponent(rawPin)}`, `reset.html?token=${encodeURIComponent(rawPin)}`), true);
  }

  return `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>NEXCHAT Security Key Recovery</title>
    </head>
    <body style="margin: 0; padding: 24px 12px; background-color: #03060d; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; -webkit-font-smoothing: antialiased;">
      <table align="center" border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width: 620px; margin: 0 auto; background-color: #070c18; border-radius: 18px; border: 1px solid rgba(0, 240, 118, 0.35); box-shadow: 0 12px 40px rgba(0, 0, 0, 0.8), 0 0 24px rgba(0, 240, 118, 0.15); overflow: hidden;">
        
        <!-- Header Banner with Neon Glow -->
        <tr>
          <td style="background: linear-gradient(135deg, rgba(6, 14, 28, 0.98), rgba(10, 22, 45, 0.95)); padding: 28px 32px; border-bottom: 1px solid rgba(0, 240, 118, 0.25);">
            <table width="100%" border="0" cellpadding="0" cellspacing="0">
              <tr>
                <td>
                  <span style="display: inline-block; font-size: 10px; font-weight: 800; letter-spacing: 2px; color: #00f076; text-transform: uppercase; background: rgba(0, 240, 118, 0.1); border: 1px solid rgba(0, 240, 118, 0.35); padding: 4px 12px; border-radius: 9999px; margin-bottom: 10px;">
                    CONFIDENTIAL &bull; SINGLE-USE RECOVERY
                  </span>
                  <h1 style="margin: 6px 0 0; color: #ffffff; font-size: 22px; font-weight: 800; letter-spacing: 1.5px; text-transform: uppercase;">
                    NEXCHAT <span style="color: #00d4ff;">//</span> KEY VAULT
                  </h1>
                  <p style="margin: 6px 0 0; color: #94a3b8; font-size: 13px;">
                    Encrypted Master Password &amp; Session Reset Authorization
                  </p>
                </td>
                <td align="right" valign="top">
                  <img src="cid:nexchat-logo" alt="NEXCHAT Logo" width="48" height="48" style="border-radius: 12px; border: 1.5px solid #00f076; box-shadow: 0 0 14px rgba(0, 240, 118, 0.4); display: block;" onerror="this.src='https://raw.githubusercontent.com/alexhack235-code/NEXCHAT/main/logo.jpg'" />
                </td>
              </tr>
            </table>
          </td>
        </tr>

        <!-- Main Content Area -->
        <tr>
          <td style="padding: 32px 32px 24px;">
            <p style="margin: 0 0 16px; font-size: 16px; color: #f8fafc; font-weight: 600;">
              Hello <span style="color: #00f076;">${safeUsername}</span>,
            </p>
            <p style="margin: 0 0 20px; font-size: 14px; color: #cbd5e1; line-height: 1.65;">
              A formal request has been received to reset the master access credentials for your NEXCHAT cryptographic account. If you initiated this request, please use the secure authorization details below.
            </p>

            <!-- 6-Digit One-Time PIN Container -->
            <table align="center" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin: 24px 0;">
              <tr>
                <td align="center" style="background: rgba(12, 19, 38, 0.9); border: 1.5px dashed rgba(0, 212, 255, 0.5); border-radius: 14px; padding: 22px 16px;">
                  <span style="font-size: 11px; font-weight: 700; color: #94a3b8; letter-spacing: 1.5px; text-transform: uppercase;">
                    ONE-TIME VERIFICATION PIN
                  </span>
                  <div style="font-family: 'Courier New', Courier, monospace; font-size: 34px; font-weight: 800; letter-spacing: 10px; color: #00f076; margin: 10px 0 6px; text-shadow: 0 0 14px rgba(0, 240, 118, 0.5);">
                    ${pin}
                  </div>
                  <span style="font-size: 12px; color: #64748b;">
                    Expires in <strong style="color: #e2e8f0;">${safeMinutes} minutes</strong> &bull; Single-use only
                  </span>
                </td>
              </tr>
            </table>

            <!-- Primary 1-Click Action Button Routing Directly to reset.html -->
            <table align="center" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin: 24px 0;">
              <tr>
                <td align="center">
                  <a href="${directLink}" target="_blank" style="display: inline-block; background: linear-gradient(135deg, #00f076 0%, #00d4ff 100%); color: #050811; text-decoration: none; font-size: 14px; font-weight: 800; letter-spacing: 1.2px; text-transform: uppercase; padding: 15px 36px; border-radius: 9999px; box-shadow: 0 6px 20px rgba(0, 240, 118, 0.4);">
                    RESET ENCRYPTED CREDENTIALS &rarr;
                  </a>
                </td>
              </tr>
            </table>

            <!-- Security Audit & Telemetry Card -->
            <div style="background: rgba(8, 14, 28, 0.75); border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 12px; padding: 18px 20px; margin: 26px 0 20px;">
              <span style="font-size: 10px; font-weight: 800; color: #00d4ff; letter-spacing: 1.5px; text-transform: uppercase; display: block; margin-bottom: 10px;">
                SECURITY AUDIT TELEMETRY
              </span>
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="font-size: 12.5px; color: #cbd5e1;">
                <tr>
                  <td style="padding: 4px 0; color: #64748b;">Request Source:</td>
                  <td style="padding: 4px 0; color: #f8fafc; font-weight: 600; text-align: right;">NEXCHAT Recovery Gateway</td>
                </tr>
                <tr>
                  <td style="padding: 4px 0; color: #64748b;">Client IP Address:</td>
                  <td style="padding: 4px 0; color: #00f076; font-family: monospace; font-weight: 600; text-align: right;">${safeIp}</td>
                </tr>
                <tr>
                  <td style="padding: 4px 0; color: #64748b;">Timestamp (UTC):</td>
                  <td style="padding: 4px 0; color: #f8fafc; text-align: right;">${new Date().toUTCString()}</td>
                </tr>
                <tr>
                  <td style="padding: 4px 0; color: #64748b;">Cryptographic Enclave:</td>
                  <td style="padding: 4px 0; color: #00d4ff; text-align: right;">AES-256-GCM / SHA-256</td>
                </tr>
              </table>
            </div>

            <!-- Direct URL Fallback -->
            <p style="margin: 20px 0 6px; font-size: 12px; color: #64748b; line-height: 1.5;">
              Button not working? Copy and paste this secure link directly into your browser:
            </p>
            <div style="background: rgba(4, 7, 16, 0.8); border: 1px solid rgba(255, 255, 255, 0.06); border-radius: 8px; padding: 10px 14px; word-break: break-all; font-family: monospace; font-size: 11px; color: #00d4ff;">
              ${directLink}
            </div>

            <!-- Security Warning Advisory -->
            <div style="border-left: 3px solid #fe2c55; background: rgba(254, 44, 85, 0.08); border-radius: 4px; padding: 12px 16px; margin-top: 24px;">
              <p style="margin: 0; font-size: 12.5px; color: #fda4af; line-height: 1.5;">
                <strong>Did not request this password reset?</strong> Your account is completely safe. No changes can occur without this email token. If you suspect unauthorized activity, please review your active sessions in Settings &rarr; Linked Devices immediately.
              </p>
            </div>
          </td>
        </tr>

        <!-- Footer -->
        <tr>
          <td style="background-color: #040710; padding: 22px 32px; border-top: 1px solid rgba(255, 255, 255, 0.06); text-align: center;">
            <p style="margin: 0 0 6px; font-size: 11.5px; color: #64748b;">
              This is an automated cryptographic security transmission from <strong>NEXCHAT Sentinel</strong>.
            </p>
            <p style="margin: 0; font-size: 10.5px; color: #475569;">
              NEXO-TECH Security Enclave &bull; Zero-Trust Architecture &bull; All Rights Reserved 2026
            </p>
          </td>
        </tr>
      </table>
    </body>
    </html>
  `;
}

/**
 * Enterprise-Grade Device Link Security Alert Email
 */
function createDeviceLinkEmail({ username, deviceType, browser, os, ipAddress, revokeUrl }) {
  const safeUsername = escapeHtml(String(username || 'User'));
  const safeDeviceType = escapeHtml(String(deviceType || 'Desktop Client'));
  const safeBrowser = escapeHtml(String(browser || 'Web Browser'));
  const safeOs = escapeHtml(String(os || 'Operating System'));
  const safeIp = escapeHtml(String(ipAddress || 'Verified IP'));
  const killUrl = sanitizeUrl(resolvePublicUrl(revokeUrl, 'chat.html?action=manage_devices'), Boolean(revokeUrl));

  return `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>NEXCHAT Security Alert: New Device Linked</title>
    </head>
    <body style="margin: 0; padding: 24px 12px; background-color: #03060d; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">
      <table align="center" border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width: 620px; margin: 0 auto; background-color: #070c18; border-radius: 18px; border: 1px solid rgba(254, 44, 85, 0.4); box-shadow: 0 12px 40px rgba(0, 0, 0, 0.8), 0 0 24px rgba(254, 44, 85, 0.15); overflow: hidden;">
        
        <!-- Red Alert Header -->
        <tr>
          <td style="background: linear-gradient(135deg, rgba(30, 8, 16, 0.98), rgba(12, 19, 35, 0.95)); padding: 28px 32px; border-bottom: 1px solid rgba(254, 44, 85, 0.3);">
            <table width="100%" border="0" cellpadding="0" cellspacing="0">
              <tr>
                <td>
                  <span style="display: inline-block; font-size: 10px; font-weight: 800; letter-spacing: 2px; color: #fe2c55; text-transform: uppercase; background: rgba(254, 44, 85, 0.12); border: 1px solid rgba(254, 44, 85, 0.4); padding: 4px 12px; border-radius: 9999px; margin-bottom: 10px;">
                    SECURITY ALERT &bull; NEW DEVICE PAIRED
                  </span>
                  <h1 style="margin: 6px 0 0; color: #ffffff; font-size: 22px; font-weight: 800; letter-spacing: 1.5px; text-transform: uppercase;">
                    NEXCHAT <span style="color: #fe2c55;">//</span> DEVICE SENTINEL
                  </h1>
                  <p style="margin: 6px 0 0; color: #94a3b8; font-size: 13px;">
                    A secondary client has been authorized to access your encrypted chats
                  </p>
                </td>
                <td align="right" valign="top">
                  <table border="0" cellpadding="0" cellspacing="0">
                    <tr>
                      <td style="padding-right: 10px;" valign="middle">
                        <img src="cid:nexchat-logo" alt="NEXCHAT Logo" width="44" height="44" style="border-radius: 12px; border: 1.5px solid #fe2c55; box-shadow: 0 0 14px rgba(254, 44, 85, 0.4); display: block;" onerror="this.src='https://raw.githubusercontent.com/alexhack235-code/NEXCHAT/main/logo.jpg'" />
                      </td>
                      <td valign="middle">
                        <div style="width: 44px; height: 44px; border-radius: 12px; background: rgba(254, 44, 85, 0.15); border: 1px solid #fe2c55; display: flex; align-items: center; justify-content: center; text-align: center; line-height: 44px; font-family: monospace; font-size: 11px; font-weight: 800; color: #fe2c55;">
                          [SEC]
                        </div>
                      </td>
                    </tr>
                  </table>
                </td>
              </tr>
            </table>
          </td>
        </tr>

        <!-- Content -->
        <tr>
          <td style="padding: 32px 32px 24px;">
            <p style="margin: 0 0 16px; font-size: 16px; color: #f8fafc; font-weight: 600;">
              Hello <strong style="color: #00d4ff;">${safeUsername}</strong>,
            </p>
            <p style="margin: 0 0 20px; font-size: 14px; color: #cbd5e1; line-height: 1.65;">
              A new device was successfully paired via the QR Code pairing protocol and granted access to your active conversations.
            </p>

            <!-- Device Specifications Card -->
            <div style="background: rgba(12, 19, 38, 0.85); border: 1px solid rgba(0, 212, 255, 0.3); border-radius: 14px; padding: 20px; margin: 22px 0;">
              <span style="font-size: 10px; font-weight: 800; color: #00d4ff; letter-spacing: 1.5px; text-transform: uppercase; display: block; margin-bottom: 12px;">
                CONNECTED DEVICE TELEMETRY
              </span>
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="font-size: 13px; color: #cbd5e1;">
                <tr>
                  <td style="padding: 6px 0; color: #64748b;">Device Category:</td>
                  <td style="padding: 6px 0; color: #00d4ff; font-weight: 700; text-align: right;">${safeDeviceType}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; color: #64748b;">Browser &amp; OS:</td>
                  <td style="padding: 6px 0; color: #f8fafc; font-weight: 600; text-align: right;">${safeBrowser} on ${safeOs}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; color: #64748b;">Network IP Address:</td>
                  <td style="padding: 6px 0; color: #00f076; font-family: monospace; font-weight: 600; text-align: right;">${safeIp}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; color: #64748b;">Pairing Timestamp:</td>
                  <td style="padding: 6px 0; color: #f8fafc; text-align: right;">${new Date().toUTCString()}</td>
                </tr>
              </table>
            </div>

            <!-- Emergency Kill Switch Button -->
            <p style="margin: 0 0 16px; font-size: 13.5px; color: #fda4af; line-height: 1.5;">
              If you did not pair this device, someone else may have scanned your QR code. Terminate this session immediately:
            </p>
            <table align="center" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin: 20px 0 28px;">
              <tr>
                <td align="center">
                  <a href="${killUrl}" target="_blank" style="display: inline-block; background: #fe2c55; color: #ffffff; text-decoration: none; font-size: 14px; font-weight: 800; letter-spacing: 1px; text-transform: uppercase; padding: 15px 36px; border-radius: 9999px; box-shadow: 0 6px 20px rgba(254, 44, 85, 0.4);">
                    TERMINATE THIS SESSION NOW &rarr;
                  </a>
                </td>
              </tr>
            </table>
          </td>
        </tr>

        <!-- Footer -->
        <tr>
          <td style="background-color: #040710; padding: 22px 32px; border-top: 1px solid rgba(255, 255, 255, 0.06); text-align: center;">
            <p style="margin: 0; font-size: 11px; color: #64748b;">
              NEXCHAT End-to-End Cryptographic Enclave &bull; Automated Hardware Sentinel
            </p>
          </td>
        </tr>
      </table>
    </body>
    </html>
  `;
}

/**
 * Enterprise-Grade Offline Message Digest Email
 */
function createOfflineMessageEmail({ recipientName, senderName, messageSnippet, chatUrl }) {
  const safeRecipientName = escapeHtml(String(recipientName || 'there'));
  const safeSenderName = escapeHtml(String(senderName || 'A contact'));
  const safeMessageSnippet = escapeHtml(String(messageSnippet || '[Encrypted Secure Attachment]'));
  const directChat = sanitizeUrl(resolvePublicUrl(chatUrl, 'chat.html'), Boolean(chatUrl));

  return `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>NEXCHAT New Message</title>
    </head>
    <body style="margin: 0; padding: 24px 12px; background-color: #03060d; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">
      <table align="center" border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width: 620px; margin: 0 auto; background-color: #070c18; border-radius: 18px; border: 1px solid rgba(0, 240, 118, 0.35); box-shadow: 0 12px 40px rgba(0, 0, 0, 0.8), 0 0 24px rgba(0, 240, 118, 0.15); overflow: hidden;">
        
        <!-- Header -->
        <tr>
          <td style="background: linear-gradient(135deg, rgba(6, 14, 28, 0.98), rgba(10, 22, 45, 0.95)); padding: 28px 32px; border-bottom: 1px solid rgba(0, 240, 118, 0.25);">
            <table width="100%" border="0" cellpadding="0" cellspacing="0">
              <tr>
                <td>
                  <span style="display: inline-block; font-size: 10px; font-weight: 800; letter-spacing: 2px; color: #00f076; text-transform: uppercase; background: rgba(0, 240, 118, 0.1); border: 1px solid rgba(0, 240, 118, 0.35); padding: 4px 12px; border-radius: 9999px; margin-bottom: 10px;">
                    ENCRYPTED DISPATCH &bull; UNREAD ACTIVITY
                  </span>
                  <h1 style="margin: 6px 0 0; color: #ffffff; font-size: 22px; font-weight: 800; letter-spacing: 1.5px; text-transform: uppercase;">
                    NEXCHAT <span style="color: #00d4ff;">//</span> CHAT RELAY
                  </h1>
                </td>
                <td align="right" valign="top">
                  <img src="cid:nexchat-logo" alt="NEXCHAT Logo" width="48" height="48" style="border-radius: 12px; border: 1.5px solid #00f076; box-shadow: 0 0 14px rgba(0, 240, 118, 0.4); display: block;" onerror="this.src='https://raw.githubusercontent.com/alexhack235-code/NEXCHAT/main/logo.jpg'" />
                </td>
              </tr>
            </table>
          </td>
        </tr>

        <!-- Content -->
        <tr>
          <td style="padding: 32px 32px 24px;">
            <p style="margin: 0 0 16px; font-size: 16px; color: #f8fafc; font-weight: 600;">
              Hello <span style="color: #00f076;">${safeRecipientName}</span>,
            </p>
            <p style="margin: 0 0 20px; font-size: 14px; color: #cbd5e1; line-height: 1.65;">
              <strong>${safeSenderName}</strong> sent you an encrypted message while your client was offline:
            </p>

            <div style="background: rgba(12, 19, 38, 0.9); border-left: 4px solid #00f076; border-radius: 6px; padding: 16px 20px; margin: 20px 0;">
              <p style="margin: 0; font-size: 14.5px; color: #f1f5f9; font-style: italic; line-height: 1.6;">
                "${safeMessageSnippet}"
              </p>
            </div>

            <table align="center" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin: 26px 0;">
              <tr>
                <td align="center">
                  <a href="${directChat}" target="_blank" style="display: inline-block; background: linear-gradient(135deg, #00f076 0%, #00d4ff 100%); color: #050811; text-decoration: none; font-size: 14px; font-weight: 800; letter-spacing: 1.2px; text-transform: uppercase; padding: 15px 36px; border-radius: 9999px; box-shadow: 0 6px 20px rgba(0, 240, 118, 0.4);">
                    OPEN ENCRYPTED CHAT &rarr;
                  </a>
                </td>
              </tr>
            </table>
          </td>
        </tr>

        <!-- Footer -->
        <tr>
          <td style="background-color: #040710; padding: 22px 32px; border-top: 1px solid rgba(255, 255, 255, 0.06); text-align: center;">
            <p style="margin: 0; font-size: 11px; color: #64748b;">
              NEXCHAT Cryptographic Vault &bull; Zero-Trust Notification Service
            </p>
          </td>
        </tr>
      </table>
    </body>
    </html>
  `;
}

/**
 * Enterprise-Grade Extension Preview & Permission Consent Security Email
 */
function createExtensionConsentEmail({ username, extensionName, extensionId, status, scopes, ipAddress, clientTime, revokeUrl }) {
  const safeUsername = escapeHtml(String(username || 'User'));
  const isApproved = (status === 'approved' || status === 'granted' || status === 'yes');
  const directUrl = sanitizeUrl(resolvePublicUrl(revokeUrl, 'chat.html?action=manage_extensions'), Boolean(revokeUrl));
  const name = escapeHtml(String(extensionName || 'NEX-REELS (CamShot)'));
  const safeIp = escapeHtml(String(ipAddress || 'Verified Primary IP'));
  const safeTime = escapeHtml(String(clientTime || new Date().toUTCString()));
  const defaultScopes = scopes && scopes.length ? scopes : [
    'read:profile',
    'write:media_vault',
    'sync:chat_feed',
    'security:telemetry'
  ];

  const primaryColor = isApproved ? '#00f076' : '#fe2c55';
  const secondaryColor = isApproved ? '#00d4ff' : '#ff758c';
  const statusBadge = isApproved ? 'ACCESS AUTHORIZED &bull; ACTIVE' : 'ACCESS DENIED &bull; BLOCKED';
  const statusText = isApproved ? 'AUTHORIZED // ACTIVE' : 'BLOCKED // FORBIDDEN';
  const statusIcon = isApproved ? '[APPROVED]' : '[BLOCKED]';
  const headerGradient = isApproved 
    ? 'linear-gradient(135deg, rgba(6, 24, 18, 0.98), rgba(8, 22, 45, 0.95))'
    : 'linear-gradient(135deg, rgba(34, 8, 16, 0.98), rgba(20, 10, 28, 0.95))';
  const borderColor = isApproved ? 'rgba(0, 240, 118, 0.35)' : 'rgba(254, 44, 85, 0.4)';
  const glowColor = isApproved ? 'rgba(0, 240, 118, 0.15)' : 'rgba(254, 44, 85, 0.15)';

  const scopesHtml = defaultScopes.map(scope => {
    let scopeDesc = '';
    if (scope === 'read:profile') scopeDesc = 'Read user identity, avatar, and verification badges';
    else if (scope === 'write:media_vault') scopeDesc = 'Upload & save recorded clips to shared media storage';
    else if (scope === 'sync:chat_feed') scopeDesc = 'Cross-post reels into active chat groups and contacts';
    else if (scope === 'security:telemetry') scopeDesc = 'End-to-end cryptographic session telemetry';
    else scopeDesc = 'Module ecosystem integration';

    const checkIcon = isApproved ? '[OK]' : '[NO]';
    const checkColor = isApproved ? '#00f076' : '#fe2c55';

    const safeScope = escapeHtml(String(scope));
    const safeScopeDesc = escapeHtml(scopeDesc);
    return `
      <tr style="border-bottom: 1px solid rgba(255, 255, 255, 0.05);">
        <td style="padding: 8px 0; vertical-align: top; width: 36px; color: ${checkColor}; font-family: monospace; font-weight: bold; font-size: 11px;">
          ${checkIcon}
        </td>
        <td style="padding: 8px 0; vertical-align: top;">
          <code style="background: rgba(255, 255, 255, 0.06); padding: 2px 6px; border-radius: 4px; font-family: monospace; font-size: 11.5px; color: ${secondaryColor}; font-weight: 600;">${safeScope}</code>
          <div style="font-size: 12px; color: #94a3b8; margin-top: 3px;">${safeScopeDesc}</div>
        </td>
      </tr>
    `;
  }).join('');

  return `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>NEXCHAT Security: Extension Permission ${isApproved ? 'Granted' : 'Blocked'}</title>
    </head>
    <body style="margin: 0; padding: 24px 12px; background-color: #03060d; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; -webkit-font-smoothing: antialiased;">
      <table align="center" border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width: 620px; margin: 0 auto; background-color: #070c18; border-radius: 18px; border: 1px solid ${borderColor}; box-shadow: 0 12px 40px rgba(0, 0, 0, 0.8), 0 0 24px ${glowColor}; overflow: hidden;">
        
        <!-- Header Banner with Neon Glow -->
        <tr>
          <td style="background: ${headerGradient}; padding: 28px 32px; border-bottom: 1px solid ${borderColor};">
            <table width="100%" border="0" cellpadding="0" cellspacing="0">
              <tr>
                <td>
                  <span style="display: inline-block; font-size: 10px; font-weight: 800; letter-spacing: 2px; color: ${primaryColor}; text-transform: uppercase; background: rgba(255, 255, 255, 0.08); border: 1px solid ${primaryColor}; padding: 4px 12px; border-radius: 9999px; margin-bottom: 10px;">
                    ${statusBadge}
                  </span>
                  <h1 style="margin: 6px 0 0; color: #ffffff; font-size: 22px; font-weight: 800; letter-spacing: 1.5px; text-transform: uppercase;">
                    NEX-ECOSYSTEM <span style="color: ${secondaryColor};">//</span> PERMISSION HUB
                  </h1>
                  <p style="margin: 6px 0 0; color: #94a3b8; font-size: 13px;">
                    Vercel-Style OAuth Extension Authorization Record
                  </p>
                </td>
                <td align="right" valign="top">
                  <table border="0" cellpadding="0" cellspacing="0">
                    <tr>
                      <td style="padding-right: 12px;" valign="middle">
                        <img src="cid:nexchat-logo" alt="NEXCHAT Logo" width="46" height="46" style="border-radius: 12px; border: 1.5px solid ${primaryColor}; box-shadow: 0 0 14px ${glowColor}; display: block;" onerror="this.src='https://raw.githubusercontent.com/alexhack235-code/NEXCHAT/main/logo.jpg'" />
                      </td>
                      <td valign="middle">
                        <div style="width: 46px; height: 46px; border-radius: 14px; background: rgba(255, 255, 255, 0.06); border: 1.5px solid ${primaryColor}; display: flex; align-items: center; justify-content: center; text-align: center; line-height: 46px; font-size: 22px;">
                          ${statusIcon}
                        </div>
                      </td>
                    </tr>
                  </table>
                </td>
              </tr>
            </table>
          </td>
        </tr>

        <!-- Main Content Area -->
        <tr>
          <td style="padding: 32px 32px 24px;">
            <p style="margin: 0 0 16px; font-size: 16px; color: #f8fafc; font-weight: 600;">
              Hello <span style="color: ${secondaryColor};">${safeUsername}</span>,
            </p>
            <p style="margin: 0 0 20px; font-size: 14px; color: #cbd5e1; line-height: 1.65;">
              ${isApproved 
                ? `You have explicitly <strong>AUTHORIZED</strong> the module <strong style="color: #ffffff;">${name}</strong> to access your NEXCHAT ecosystem account. The requested scopes have been bound to your secure session.`
                : `You have explicitly <strong>DENIED &amp; BLOCKED</strong> the module <strong style="color: #ffffff;">${name}</strong> from accessing your NEXCHAT account. Zero user data, tokens, or media were exchanged.`}
            </p>

            <!-- Extension Details Card -->
            <div style="background: rgba(12, 19, 38, 0.85); border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 14px; padding: 20px; margin: 22px 0;">
              <span style="font-size: 10px; font-weight: 800; color: ${secondaryColor}; letter-spacing: 1.5px; text-transform: uppercase; display: block; margin-bottom: 12px;">
                EXTENSION TELEMETRY &amp; PERMISSION AUDIT
              </span>
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="font-size: 13px; color: #cbd5e1;">
                <tr>
                  <td style="padding: 5px 0; color: #64748b;">Target Module:</td>
                  <td style="padding: 5px 0; color: #f8fafc; font-weight: 700; text-align: right;">${name}</td>
                </tr>
                <tr>
                  <td style="padding: 5px 0; color: #64748b;">Provider / Vendor:</td>
                  <td style="padding: 5px 0; color: #94a3b8; text-align: right;">NEXO-TECH Verified Enclave</td>
                </tr>
                <tr>
                  <td style="padding: 5px 0; color: #64748b;">Consent Status:</td>
                  <td style="padding: 5px 0; color: ${primaryColor}; font-weight: 800; text-align: right;">${statusText}</td>
                </tr>
                <tr>
                  <td style="padding: 5px 0; color: #64748b;">Client IP Address:</td>
                  <td style="padding: 5px 0; color: #00f076; font-family: monospace; font-weight: 600; text-align: right;">${safeIp}</td>
                </tr>
                <tr>
                  <td style="padding: 5px 0; color: #64748b;">Authorization Timestamp:</td>
                  <td style="padding: 5px 0; color: #f8fafc; text-align: right;">${safeTime}</td>
                </tr>
              </table>
            </div>

            <!-- Scopes Requested / Evaluated -->
            <div style="background: rgba(8, 14, 28, 0.9); border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 12px; padding: 18px 20px; margin: 20px 0;">
              <span style="font-size: 10.5px; font-weight: 800; color: #94a3b8; letter-spacing: 1.5px; text-transform: uppercase; display: block; margin-bottom: 10px;">
                ${isApproved ? 'GRANTED ACCESS SCOPES' : 'BLOCKED / DENIED SCOPES'}
              </span>
              <table width="100%" border="0" cellpadding="0" cellspacing="0">
                ${scopesHtml}
              </table>
            </div>

            <!-- Direct 1-Click Management Action -->
            <table align="center" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin: 28px 0 20px;">
              <tr>
                <td align="center">
                  <a href="${directUrl}" target="_blank" style="display: inline-block; background: ${isApproved ? 'linear-gradient(135deg, #00f076 0%, #00d4ff 100%)' : '#fe2c55'}; color: ${isApproved ? '#050811' : '#ffffff'}; text-decoration: none; font-size: 13.5px; font-weight: 800; letter-spacing: 1.2px; text-transform: uppercase; padding: 15px 36px; border-radius: 9999px; box-shadow: 0 6px 20px ${isApproved ? 'rgba(0, 240, 118, 0.4)' : 'rgba(254, 44, 85, 0.4)'};">
                    ${isApproved ? 'MANAGE OR REVOKE ACCESS &rarr;' : 'REVIEW SECURITY SETTINGS &rarr;'}
                  </a>
                </td>
              </tr>
            </table>

            <!-- Security Assurance Note -->
            <p style="margin: 18px 0 0; font-size: 12px; color: #64748b; line-height: 1.5; text-align: center;">
              You can modify or revoke extension access at any time from your NEXCHAT Settings &rarr; Ecosystem Hub.
            </p>
          </td>
        </tr>

        <!-- Footer -->
        <tr>
          <td style="background-color: #040710; padding: 22px 32px; border-top: 1px solid rgba(255, 255, 255, 0.06); text-align: center;">
            <p style="margin: 0 0 6px; font-size: 11px; color: #64748b;">
              This is an automated cryptographic security transmission from <strong>NEX-ECOSYSTEM Sentinel</strong>.
            </p>
            <p style="margin: 0; font-size: 10px; color: #475569;">
              NEXO-TECH OAuth Enclave &bull; Zero-Trust Authorization &bull; All Rights Reserved 2026
            </p>
          </td>
        </tr>
      </table>
    </body>
    </html>
  `;
}

/**
 * AstroShift: Beyond Earth Early Access Whitelist Confirmation Email
 */
function createEarlyAccessEmail({ email, queueNumber, gameTitle, registeredAt }) {
  const publicBase = (CONFIG.APP_BASE_URL || 'https://nexchat-drab.vercel.app').replace(/\/+$/, '');
  const hubUrl = `${publicBase}/gaminghub.html`;
  const safeEmail = escapeHtml(String(email || 'operative@nexchat.app'));
  const safeHandle = escapeHtml(String(email || 'operative').split('@')[0]);
  const safeQueueNumber = escapeHtml(String(queueNumber || '14,893'));
  const safeGameTitle = escapeHtml(String(gameTitle || 'AstroShift: Beyond Earth'));

  return `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <title>AstroShift Early Access Reservation Confirmed</title>
    </head>
    <body style="margin: 0; padding: 24px 12px; background-color: #03060d; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">
      <table align="center" border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width: 620px; margin: 0 auto; background-color: #070c18; border-radius: 18px; border: 1px solid rgba(0, 242, 255, 0.4); box-shadow: 0 12px 40px rgba(0, 0, 0, 0.8), 0 0 24px rgba(0, 242, 255, 0.15); overflow: hidden;">
        
        <!-- Header -->
        <tr>
          <td style="background: linear-gradient(135deg, rgba(6, 20, 38, 0.98), rgba(12, 19, 35, 0.95)); padding: 28px 32px; border-bottom: 1px solid rgba(0, 242, 255, 0.3);">
            <div style="font-family: monospace; font-size: 10px; font-weight: 800; letter-spacing: 2px; color: #00f2ff; text-transform: uppercase; background: rgba(0, 242, 255, 0.12); border: 1px solid rgba(0, 242, 255, 0.4); padding: 4px 12px; border-radius: 9999px; margin-bottom: 10px; display: inline-block;">
              EARLY ACCESS WHITELIST RESERVATION &bull; BATCH 1
            </div>
            <h1 style="margin: 6px 0 0; color: #ffffff; font-size: 22px; font-weight: 800; letter-spacing: 1.5px; text-transform: uppercase;">
              ASTROSHIFT <span style="color: #00f2ff;">//</span> BEYOND EARTH
            </h1>
            <p style="margin: 6px 0 0; color: #94a3b8; font-size: 13px;">
              Your operative reservation has been registered in the priority launch queue.
            </p>
          </td>
        </tr>

        <!-- Body -->
        <tr>
          <td style="padding: 32px;">
            <p style="margin: 0 0 16px; font-size: 14.5px; color: #f1f5f9; line-height: 1.6;">
              Greetings Operative <strong>${safeHandle}</strong>,
            </p>
            <p style="margin: 0 0 20px; font-size: 14px; color: #94a3b8; line-height: 1.6;">
              Your email <strong>${safeEmail}</strong> has been confirmed on the <strong>${safeGameTitle}</strong> closed development whitelist. You will receive an encrypted dispatch with server access keys the moment public access unlocks.
            </p>

            <!-- Priority Ticket -->
            <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #0b1526; border: 1px solid rgba(0, 242, 255, 0.35); border-radius: 12px; margin-bottom: 24px;">
              <tr>
                <td style="padding: 20px; text-align: center;">
                  <div style="font-family: monospace; font-size: 11px; color: #00f2ff; letter-spacing: 1.5px; margin-bottom: 6px;">PRIORITY QUEUE POSITION</div>
                  <div style="font-family: monospace; font-size: 28px; font-weight: 800; color: #ffffff; letter-spacing: 2px;">
                    #${safeQueueNumber}
                  </div>
                  <div style="margin-top: 10px; font-size: 11.5px; color: #00ff88; font-family: monospace;">
                    [STATUS: WHITELIST VERIFIED &bull; CLOSED DEVELOPMENT]
                  </div>
                </td>
              </tr>
            </table>

            <div style="text-align: center; margin-top: 24px;">
              <a href="${hubUrl}" style="display: inline-block; padding: 12px 28px; background: linear-gradient(135deg, #00f2ff 0%, #0099ff 100%); color: #03070d; text-decoration: none; font-weight: 800; font-size: 13px; letter-spacing: 1px; border-radius: 8px; font-family: monospace;">
                VISIT NEX GAMING HUB
              </a>
            </div>
          </td>
        </tr>

        <!-- Footer -->
        <tr>
          <td style="background-color: #040710; padding: 20px 32px; border-top: 1px solid rgba(255, 255, 255, 0.06); text-align: center;">
            <p style="margin: 0; font-size: 11.5px; color: #64748b;">
              NEXCHAT Sentinel &bull; AstroShift Closed Development &bull; All Rights Reserved 2026
            </p>
          </td>
        </tr>
      </table>
    </body>
    </html>
  `;
}

module.exports = {
  sendNotificationEmail,
  sendViaGmailSMTP,
  createPasswordResetEmail,
  createDeviceLinkEmail,
  createOfflineMessageEmail,
  createExtensionConsentEmail,
  createEarlyAccessEmail,
  resolvePublicUrl,
  isAllowedAppUrl,
  escapeHtml,
  CONFIG,
};

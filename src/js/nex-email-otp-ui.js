/**
 * NEXCHAT Email Ownership Verification & Developer Gmail Conduit UI
 * Single shared module used by auth.js (sign-up/sign-in) and chat.js (Settings "Verify Now").
 * Strictly zero Unicode emojis (FontAwesome icons + vector SVG only).
 */

const EMAIL_OTP_REGEX = /^\d{6}$/;

function escapeHtmlSafe(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getApiBaseUrl() {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  if (origin && !/^(capacitor:|ionic:|file:)|\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(origin)) {
    return origin;
  }
  return 'https://nexchat-drab.vercel.app';
}

export async function requestEmailOtpDispatch(user, targetEmail, username = '', kind = 'email') {
  if (!user || typeof user.getIdToken !== 'function') {
    throw new Error('Authentication session required to request a verification code.');
  }
  const cleanEmail = String(targetEmail || user.email || '').trim().toLowerCase();
  if (!cleanEmail || !/^[^\s<>()[\]\\,;:"@]+@[^\s<>()[\]\\,;:"@]+\.[^\s<>()[\]\\,;:"@]+$/.test(cleanEmail)) {
    throw new Error('Please provide a valid email address.');
  }

  const token = await user.getIdToken(true);
  const endpoint = `${getApiBaseUrl()}/api/send-email-alert`;
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    },
    body: JSON.stringify({
      type: 'send_email_otp',
      toEmail: cleanEmail,
      data: {
        username: username || user.displayName || cleanEmail.split('@')[0],
        kind
      }
    })
  });

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.success || !data?.challengeToken) {
    throw new Error(data?.error || `Failed to send verification code (${resp.status}).`);
  }
  return data;
}

export async function verifyEmailOtpChallenge(user, targetEmail, challengeToken, code) {
  if (!user || typeof user.getIdToken !== 'function') {
    throw new Error('Authentication session required.');
  }
  const cleanEmail = String(targetEmail || user.email || '').trim().toLowerCase();
  const cleanCode = String(code || '').replace(/\s+/g, '').trim();
  if (!EMAIL_OTP_REGEX.test(cleanCode)) {
    throw new Error('Please enter the 6-digit numeric verification password from your email.');
  }
  if (!challengeToken) {
    throw new Error('Please click Send Code first to receive a fresh verification password.');
  }

  const token = await user.getIdToken(true);
  const endpoint = `${getApiBaseUrl()}/api/send-email-alert`;
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    },
    body: JSON.stringify({
      type: 'verify_email_otp',
      toEmail: cleanEmail,
      data: {
        challengeToken,
        code: cleanCode
      }
    })
  });

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.success || !data?.verified || !data?.emailOtpProof) {
    throw new Error(data?.error || 'Incorrect or expired verification code.');
  }
  return data;
}

export function openEmailVerificationOtpDialog({
  user,
  email = '',
  username = '',
  mode = 'auth', // 'auth' | 'settings' | 'developer_gmail'
  allowEmailInput = false,
  onVerified,
  onSkipped
} = {}) {
  return new Promise((resolve) => {
    const existing = document.getElementById('nexEmailOtpModal');
    if (existing) existing.remove();

    const isDevGmail = mode === 'developer_gmail';
    const isSettings = mode === 'settings';
    let currentEmail = String(email || user?.email || '').trim().toLowerCase();
    let activeChallengeToken = '';
    let resendCooldown = 0;
    let resendTimer = null;
    let settled = false;

    const finish = (outcome) => {
      if (settled) return;
      settled = true;
      if (resendTimer) clearInterval(resendTimer);
      modal.remove();
      resolve(outcome);
    };

    const modal = document.createElement('div');
    modal.id = 'nexEmailOtpModal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'nexEmailOtpTitle');
    modal.style.cssText = [
      'position:fixed;inset:0;z-index:100500;',
      'background:rgba(4,8,18,0.86);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);',
      'display:flex;align-items:center;justify-content:center;padding:16px;font-family:Inter,system-ui,sans-serif;'
    ].join('');

    const badgeHintHtml = isDevGmail
      ? 'Link your GitHub identity with a verified Gmail address to unlock the <strong>NEX//FORGE Developer Crest</strong>.'
      : 'Confirm you own this email to unlock your <strong>Green Verification Tick</strong>. Accounts that skip show a caution notice to new contacts.';

    modal.innerHTML = `
      <div style="width:100%;max-width:430px;background:linear-gradient(160deg,#0c1324 0%,#070b15 100%);border:1px solid ${isDevGmail ? 'rgba(0,255,213,0.45)' : 'rgba(16,185,129,0.4)'};border-radius:18px;box-shadow:0 24px 60px rgba(0,0,0,0.75);padding:22px;color:#f1f5f9;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px;">
          <div style="display:flex;align-items:center;gap:10px;">
            <span style="width:38px;height:38px;border-radius:10px;display:inline-flex;align-items:center;justify-content:center;background:${isDevGmail ? 'rgba(0,255,213,0.14)' : 'rgba(16,185,129,0.16)'};border:1px solid ${isDevGmail ? 'rgba(0,255,213,0.4)' : 'rgba(16,185,129,0.45)'};color:${isDevGmail ? '#00ffd5' : '#10b981'};font-size:17px;">
              <i class="fa-solid ${isDevGmail ? 'fa-code-branch' : 'fa-shield-check fa-circle-check'}"></i>
            </span>
            <div>
              <div style="font-size:10px;font-weight:800;letter-spacing:1.4px;color:${isDevGmail ? '#00ffd5' : '#10b981'};text-transform:uppercase;">
                ${isDevGmail ? 'DEVELOPER GMAIL CONDUIT' : 'NEXCHAT EMAIL OWNERSHIP'}
              </div>
              <h2 id="nexEmailOtpTitle" style="margin:2px 0 0;font-size:16.5px;font-weight:700;color:#ffffff;">
                ${isDevGmail ? 'Verify Developer Email' : 'Verify Your Email Address'}
              </h2>
            </div>
          </div>
        </div>

        <p style="margin:0 0 14px;font-size:12.5px;line-height:1.5;color:#cbd5e1;">
          ${badgeHintHtml}
        </p>

        <form id="nexEmailOtpForm" method="POST" novalidate style="display:flex;flex-direction:column;gap:12px;">
          ${allowEmailInput || !currentEmail ? `
            <div>
              <label for="nexOtpTargetEmail" style="display:block;font-size:11.5px;font-weight:600;color:#94a3b8;margin-bottom:5px;">
                ${isDevGmail ? 'Developer Gmail Address' : 'Account Email Address'}
              </label>
              <input
                type="email"
                id="nexOtpTargetEmail"
                name="targetEmail"
                autocomplete="email"
                value="${escapeHtmlSafe(currentEmail)}"
                placeholder="developer@gmail.com"
                required
                style="width:100%;box-sizing:border-box;min-height:44px;padding:10px 12px;border-radius:10px;border:1px solid rgba(148,163,184,0.3);background:#050811;color:#ffffff;font-size:14px;">
            </div>
          ` : `
            <div style="padding:10px 12px;border-radius:10px;background:rgba(15,23,42,0.75);border:1px solid rgba(148,163,184,0.2);font-size:12.5px;color:#e2e8f0;display:flex;align-items:center;justify-content:space-between;gap:8px;">
              <span><i class="fa-solid fa-envelope" style="color:${isDevGmail ? '#00ffd5' : '#10b981'};margin-right:7px;"></i><strong>${escapeHtmlSafe(currentEmail)}</strong></span>
            </div>
          `}

          <div>
            <label for="nexOtpCodeInput" style="display:block;font-size:12px;font-weight:600;color:#e2e8f0;margin-bottom:4px;">
              Verification Password (6 Digits)
            </label>
            <p id="nexOtpCodeHint" style="margin:0 0 6px;font-size:11.5px;color:#94a3b8;">
              Enter the 6-digit password sent by NEXCHAT to your inbox (check spam if not visible).
            </p>
            <input
              type="text"
              id="nexOtpCodeInput"
              name="otp"
              inputmode="numeric"
              autocomplete="one-time-code"
              pattern="\\d{6}"
              maxlength="6"
              aria-describedby="nexOtpCodeHint"
              placeholder="000000"
              required
              style="width:100%;box-sizing:border-box;min-height:48px;padding:10px 14px;border-radius:10px;border:1px solid rgba(16,185,129,0.45);background:#04070f;color:#ffffff;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:1.25rem;letter-spacing:0.35em;text-align:center;">
          </div>

          <div id="nexOtpStatusMsg" role="status" aria-live="polite" style="min-height:18px;font-size:12px;color:#94a3b8;"></div>

          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="submit" id="nexOtpSubmitBtn" style="flex:1 1 160px;min-height:44px;border:none;border-radius:10px;background:linear-gradient(135deg,${isDevGmail ? '#00ffd5,#0ea5e9' : '#10b981,#059669'});color:#03120e;font-weight:800;font-size:13px;cursor:pointer;">
              <i class="fa-solid fa-circle-check"></i> Verify Code
            </button>
            <button type="button" id="nexOtpResendBtn" style="flex:0 0 auto;min-height:44px;padding:0 14px;border-radius:10px;border:1px solid rgba(148,163,184,0.3);background:rgba(15,23,42,0.8);color:#e2e8f0;font-weight:600;font-size:12.5px;cursor:pointer;">
              Send Code
            </button>
          </div>

          <button type="button" id="nexOtpSkipBtn" style="width:100%;min-height:40px;border-radius:10px;border:1px solid rgba(148,163,184,0.22);background:transparent;color:#94a3b8;font-size:12.5px;font-weight:600;cursor:pointer;">
            ${isSettings ? 'Close (Keep Unverified)' : 'Skip for now (Verify later in Settings)'}
          </button>
        </form>
      </div>
    `;

    document.body.appendChild(modal);

    const emailInput = modal.querySelector('#nexOtpTargetEmail');
    const codeInput = modal.querySelector('#nexOtpCodeInput');
    const statusEl = modal.querySelector('#nexOtpStatusMsg');
    const submitBtn = modal.querySelector('#nexOtpSubmitBtn');
    const resendBtn = modal.querySelector('#nexOtpResendBtn');
    const skipBtn = modal.querySelector('#nexOtpSkipBtn');
    const form = modal.querySelector('#nexEmailOtpForm');

    const setStatus = (msg, tone = 'info') => {
      if (!statusEl) return;
      const colorMap = { info: '#38bdf8', success: '#10b981', error: '#fb7185' };
      statusEl.style.color = colorMap[tone] || '#94a3b8';
      statusEl.textContent = msg;
    };

    const startCooldown = (secs = 45) => {
      resendCooldown = secs;
      if (resendTimer) clearInterval(resendTimer);
      resendBtn.disabled = true;
      resendBtn.textContent = `Resend (${resendCooldown}s)`;
      resendTimer = setInterval(() => {
        resendCooldown -= 1;
        if (resendCooldown <= 0) {
          clearInterval(resendTimer);
          resendTimer = null;
          resendBtn.disabled = false;
          resendBtn.textContent = 'Resend Code';
        } else {
          resendBtn.textContent = `Resend (${resendCooldown}s)`;
        }
      }, 1000);
    };

    const triggerSendOtp = async () => {
      const resolvedEmail = String(emailInput ? emailInput.value : currentEmail).trim().toLowerCase();
      if (!resolvedEmail) {
        setStatus('Please enter a valid email address first.', 'error');
        return;
      }
      currentEmail = resolvedEmail;
      resendBtn.disabled = true;
      resendBtn.textContent = 'Sending...';
      setStatus('Dispatching verification password to your email...', 'info');
      try {
        const res = await requestEmailOtpDispatch(user, currentEmail, username, isDevGmail ? 'developer_gmail' : 'email');
        activeChallengeToken = res.challengeToken;
        setStatus(`Verification password sent to ${currentEmail}.`, 'success');
        startCooldown(45);
        codeInput?.focus();
      } catch (err) {
        resendBtn.disabled = false;
        resendBtn.textContent = activeChallengeToken ? 'Resend Code' : 'Send Code';
        setStatus(err.message || 'Could not send verification email.', 'error');
      }
    };

    resendBtn.addEventListener('click', () => {
      if (resendCooldown > 0) return;
      triggerSendOtp();
    });

    skipBtn.addEventListener('click', async () => {
      if (typeof onSkipped === 'function') {
        try { await onSkipped(); } catch (_) {}
      }
      finish({ verified: false, skipped: true });
    });

    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const targetEmail = String(emailInput ? emailInput.value : currentEmail).trim().toLowerCase();
      const code = String(codeInput?.value || '').trim();
      if (!EMAIL_OTP_REGEX.test(code)) {
        setStatus('Enter the 6-digit verification code sent to your email.', 'error');
        codeInput?.focus();
        return;
      }
      submitBtn.disabled = true;
      submitBtn.textContent = 'Verifying...';
      setStatus('Verifying Fortress OTP proof...', 'info');
      try {
        const result = await verifyEmailOtpChallenge(user, targetEmail, activeChallengeToken, code);
        setStatus('Email verified! Activating verification badge...', 'success');
        if (typeof onVerified === 'function') {
          await onVerified(result);
        }
        finish({ verified: true, skipped: false, result });
      } catch (err) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = '<i class="fa-solid fa-circle-check"></i> Verify Code';
        setStatus(err.message || 'Verification failed. Check code and try again.', 'error');
      }
    });

    // Auto-dispatch immediately if we already know their email
    if (currentEmail && (!allowEmailInput || !isDevGmail)) {
      triggerSendOtp();
    } else if (emailInput) {
      setStatus('Enter your Gmail above and click Send Code.', 'info');
      emailInput.focus();
    }
  });
}

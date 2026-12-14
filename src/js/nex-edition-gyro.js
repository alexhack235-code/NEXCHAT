/**
 * NEXCHAT Multi-Edition Runtime, Hardware Gyroscope & Everyday Accountability Suite
 * - MAIN (Level 1): Standard NEXCHAT communication core.
 * - ULTRA (Level 2): Gyroscope Depth & Face-Down Privacy Shield + Focus Break Timer + Trusted Emergency SOS Ping.
 * - SUPER (Level 3): All ULTRA features + Accountable Commitments Tracker + Offline Emergency ICE Card.
 * Strictly zero Unicode emojis (FontAwesome icons + SVG only).
 */

function escHtml(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function detectNexEditionProfile() {
  const bridge = typeof window !== 'undefined' ? window.NexAndroidEdition : null;
  let edition = 'MAIN';
  let level = 1;
  let gyroEnabled = false;
  let superPrivileges = false;

  if (bridge && typeof bridge.getEdition === 'function') {
    try {
      edition = String(bridge.getEdition() || 'MAIN').toUpperCase();
      level = Number(bridge.getEditionLevel?.() || 1);
      gyroEnabled = Boolean(bridge.isGyroEnabled?.());
      superPrivileges = Boolean(bridge.isSuperEnabled?.());
    } catch (_) {}
  } else if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const paramEd = (params.get('edition') || localStorage.getItem('nex_edition_override') || '').toUpperCase();
    if (paramEd === 'SUPER' || paramEd === 'ULTRA' || paramEd === 'MAIN') {
      edition = paramEd;
      level = paramEd === 'SUPER' ? 3 : (paramEd === 'ULTRA' ? 2 : 1);
      gyroEnabled = level >= 2;
      superPrivileges = level >= 3;
    }
  }

  const profile = { edition, level, gyroEnabled, superPrivileges };
  if (typeof window !== 'undefined') {
    window.__NEXCHAT_EDITION_PROFILE__ = profile;
  }
  return profile;
}

const COMMITMENTS_KEY = 'nex_super_commitments_v1';
const ICE_CARD_KEY = 'nex_super_ice_card_v1';
const FOCUS_LIMIT_MIN_KEY = 'nex_ultra_focus_limit_min';

function loadJsonStore(key, fallback) {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || 'null');
    return parsed ?? fallback;
  } catch (_) {
    return fallback;
  }
}

function saveJsonStore(key, val) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch (_) {}
}

export function openEditionEverydayHub(profile) {
  if (!profile || profile.level < 2) return;
  const existing = document.getElementById('nexEditionHubModal');
  if (existing) existing.remove();

  const isSuper = profile.level >= 3;
  const commitments = loadJsonStore(COMMITMENTS_KEY, []);
  const iceData = loadJsonStore(ICE_CARD_KEY, { contact: '', bloodGroup: '', notes: '' });
  const focusLimit = Number(localStorage.getItem(FOCUS_LIMIT_MIN_KEY) || 45) || 45;
  const sessionMins = Math.max(1, Math.round((Date.now() - (window.__nexSessionStartMs || Date.now())) / 60000));

  const modal = document.createElement('div');
  modal.id = 'nexEditionHubModal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.style.cssText = 'position:fixed;inset:0;z-index:100600;background:rgba(4,8,18,0.86);backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;padding:16px;font-family:Inter,system-ui,sans-serif;';

  modal.innerHTML = `
    <div style="width:100%;max-width:480px;max-height:88vh;overflow-y:auto;background:linear-gradient(160deg,#0c1324 0%,#060a14 100%);border:1px solid ${isSuper ? 'rgba(168,85,247,0.55)' : 'rgba(16,185,129,0.5)'};border-radius:18px;padding:20px;color:#f1f5f9;box-shadow:0 24px 60px rgba(0,0,0,0.75);">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:14px;">
        <div>
          <div style="font-family:ui-monospace,monospace;font-size:10px;font-weight:800;letter-spacing:1.4px;color:${isSuper ? '#c084fc' : '#10b981'};">
            ${isSuper ? 'NEXCHAT SUPER // LEVEL 3 SUITE' : 'NEXCHAT ULTRA // LEVEL 2 SUITE'}
          </div>
          <h2 style="margin:2px 0 0;font-size:17px;font-weight:800;color:#ffffff;">
            Everyday Safety & Accountability Hub
          </h2>
        </div>
        <button type="button" id="closeNexEditionHub" aria-label="Close" style="background:rgba(255,255,255,0.08);border:none;border-radius:50%;width:32px;height:32px;color:#cbd5e1;cursor:pointer;">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>

      <!-- ULTRA FEATURE 1: Gyroscope Privacy & Focus Break Monitor -->
      <div style="padding:12px;border-radius:12px;background:rgba(15,23,42,0.75);border:1px solid rgba(16,185,129,0.28);margin-bottom:12px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
          <strong style="font-size:13px;color:#34d399;"><i class="fa-solid fa-compass"></i> Gyroscope Shield & Wellness Timer</strong>
          <span style="font-size:11px;color:#94a3b8;">Active: ${sessionMins}m / ${focusLimit}m</span>
        </div>
        <p style="margin:0 0 8px;font-size:12px;color:#cbd5e1;">
          Flipping your phone face-down automatically blurs active chats. Configure your mindful break reminder interval:
        </p>
        <div style="display:flex;gap:8px;align-items:center;">
          <input type="number" id="nexFocusLimitInput" min="10" max="240" value="${focusLimit}" style="width:90px;padding:7px 10px;border-radius:8px;border:1px solid rgba(148,163,184,0.3);background:#050811;color:#fff;font-size:13px;">
          <button type="button" id="btnSaveFocusLimit" style="padding:8px 12px;border-radius:8px;border:none;background:#10b981;color:#03120e;font-weight:700;font-size:12px;cursor:pointer;">Save Break Limit (min)</button>
        </div>
      </div>

      ${isSuper ? `
      <!-- SUPER FEATURE 2: Accountable Commitments Log -->
      <div style="padding:12px;border-radius:12px;background:rgba(15,23,42,0.75);border:1px solid rgba(168,85,247,0.38);margin-bottom:12px;">
        <strong style="display:block;font-size:13px;color:#c084fc;margin-bottom:6px;"><i class="fa-solid fa-list-check"></i> Super Accountable Commitments</strong>
        <p style="margin:0 0 8px;font-size:12px;color:#cbd5e1;">Track real daily promises and deadlines (stored locally with timestamped completion accountability).</p>
        <div style="display:flex;gap:6px;margin-bottom:8px;">
          <input type="text" id="nexNewCommitmentText" placeholder="e.g. Send rent receipt by 6 PM" maxlength="100" style="flex:1;padding:8px 10px;border-radius:8px;border:1px solid rgba(148,163,184,0.3);background:#050811;color:#fff;font-size:12.5px;">
          <button type="button" id="btnAddCommitment" style="padding:8px 12px;border-radius:8px;border:none;background:linear-gradient(135deg,#00ffd5,#a855f7);color:#040814;font-weight:800;font-size:12px;cursor:pointer;">Log</button>
        </div>
        <div id="nexCommitmentsList" style="display:flex;flex-direction:column;gap:6px;max-height:140px;overflow-y:auto;"></div>
      </div>

      <!-- SUPER FEATURE 3: Offline Emergency ICE Card -->
      <div style="padding:12px;border-radius:12px;background:rgba(15,23,42,0.75);border:1px solid rgba(244,63,94,0.35);">
        <strong style="display:block;font-size:13px;color:#fda4af;margin-bottom:6px;"><i class="fa-solid fa-kit-medical"></i> Offline Emergency ICE Card</strong>
        <div style="display:grid;grid-template-columns:1fr 90px;gap:6px;margin-bottom:6px;">
          <input type="text" id="nexIceContact" placeholder="Trusted ICE phone / name" value="${escHtml(iceData.contact)}" style="padding:7px 9px;border-radius:8px;border:1px solid rgba(148,163,184,0.3);background:#050811;color:#fff;font-size:12px;">
          <input type="text" id="nexIceBlood" placeholder="Blood e.g. O+" value="${escHtml(iceData.bloodGroup)}" style="padding:7px 9px;border-radius:8px;border:1px solid rgba(148,163,184,0.3);background:#050811;color:#fff;font-size:12px;">
        </div>
        <input type="text" id="nexIceNotes" placeholder="Allergies / medical notes (saved offline on device)" value="${escHtml(iceData.notes)}" style="width:100%;box-sizing:border-box;padding:7px 9px;border-radius:8px;border:1px solid rgba(148,163,184,0.3);background:#050811;color:#fff;font-size:12px;margin-bottom:8px;">
        <button type="button" id="btnSaveIceCard" style="width:100%;padding:8px;border-radius:8px;border:none;background:#e11d48;color:#fff;font-weight:700;font-size:12px;cursor:pointer;">Save Offline ICE Card</button>
      </div>
      ` : `
      <div style="padding:10px 12px;border-radius:10px;background:rgba(168,85,247,0.1);border:1px dashed rgba(168,85,247,0.35);font-size:12px;color:#d8b4fe;">
        <strong>Want Everyday Commitments &amp; Offline ICE Medical Card?</strong> Upgrade to <strong>NEXCHAT Super</strong> (Level 3) for full daily accountability tools on top of Gyro.
      </div>
      `}
    </div>
  `;

  document.body.appendChild(modal);
  modal.querySelector('#closeNexEditionHub')?.addEventListener('click', () => modal.remove());
  modal.addEventListener('click', (e) => { if (e.target === modal) modal.remove(); });

  modal.querySelector('#btnSaveFocusLimit')?.addEventListener('click', () => {
    const val = Math.max(10, Math.min(240, Number(modal.querySelector('#nexFocusLimitInput')?.value || 45)));
    localStorage.setItem(FOCUS_LIMIT_MIN_KEY, String(val));
    window.showNotif?.(`Focus break reminder set to ${val} minutes`, 'success', 2200);
  });

  if (isSuper) {
    const listEl = modal.querySelector('#nexCommitmentsList');
    const renderCommitments = () => {
      if (!listEl) return;
      const items = loadJsonStore(COMMITMENTS_KEY, []);
      if (!items.length) {
        listEl.innerHTML = '<div style="font-size:11.5px;color:#64748b;">No logged commitments yet.</div>';
        return;
      }
      listEl.innerHTML = items.map((c, idx) => `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 9px;border-radius:8px;background:rgba(2,6,23,0.75);border:1px solid rgba(148,163,184,0.18);">
          <label style="display:flex;align-items:center;gap:7px;font-size:12px;color:${c.done ? '#64748b' : '#f1f5f9'};text-decoration:${c.done ? 'line-through' : 'none'};cursor:pointer;flex:1;">
            <input type="checkbox" data-cidx="${idx}" ${c.done ? 'checked' : ''}>
            <span>${escHtml(c.text)}</span>
          </label>
          <span style="font-size:10px;color:#64748b;">${new Date(c.createdAt || Date.now()).toLocaleDateString()}</span>
        </div>
      `).join('');
      listEl.querySelectorAll('input[data-cidx]').forEach((cb) => {
        cb.addEventListener('change', () => {
          const arr = loadJsonStore(COMMITMENTS_KEY, []);
          const i = Number(cb.dataset.cidx);
          if (arr[i]) {
            arr[i].done = cb.checked;
            arr[i].completedAt = cb.checked ? Date.now() : null;
            saveJsonStore(COMMITMENTS_KEY, arr);
            renderCommitments();
          }
        });
      });
    };
    renderCommitments();

    modal.querySelector('#btnAddCommitment')?.addEventListener('click', () => {
      const inp = modal.querySelector('#nexNewCommitmentText');
      const txt = String(inp?.value || '').trim();
      if (!txt) return;
      const arr = loadJsonStore(COMMITMENTS_KEY, []);
      arr.unshift({ text: txt, done: false, createdAt: Date.now() });
      saveJsonStore(COMMITMENTS_KEY, arr.slice(0, 40));
      inp.value = '';
      renderCommitments();
    });

    modal.querySelector('#btnSaveIceCard')?.addEventListener('click', () => {
      const payload = {
        contact: String(modal.querySelector('#nexIceContact')?.value || '').trim(),
        bloodGroup: String(modal.querySelector('#nexIceBlood')?.value || '').trim(),
        notes: String(modal.querySelector('#nexIceNotes')?.value || '').trim(),
        updatedAt: Date.now()
      };
      saveJsonStore(ICE_CARD_KEY, payload);
      window.showNotif?.('Offline Emergency ICE Card saved safely to device.', 'success', 2500);
    });
  }
}

export function initNexEditionGyroEngine() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  if (!window.__nexSessionStartMs) window.__nexSessionStartMs = Date.now();

  const profile = detectNexEditionProfile();
  const root = document.documentElement;
  root.dataset.nexEdition = profile.edition;
  root.dataset.nexEditionLevel = String(profile.level);

  const badgeHost = document.querySelector('.sidebar-header .header-title, .brand-logo-text, #nexEditionBadgeSlot');
  if (badgeHost && profile.level >= 2 && !document.getElementById('nexEditionRuntimePill')) {
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.id = 'nexEditionRuntimePill';
    const isSuper = profile.level >= 3;
    pill.textContent = isSuper ? 'SUPER HUB' : 'ULTRA HUB';
    pill.title = isSuper
      ? 'Open NEXCHAT Super Everyday Accountability, ICE Card & Gyro Hub'
      : 'Open NEXCHAT Ultra Gyro Shield & Wellness Hub';
    pill.style.cssText = [
      'display:inline-flex;align-items:center;margin-left:6px;padding:3px 8px;border-radius:999px;border:none;cursor:pointer;',
      'font-family:ui-monospace,monospace;font-size:9.5px;font-weight:800;letter-spacing:0.8px;',
      isSuper
        ? 'background:linear-gradient(135deg,#00ffd5,#a855f7);color:#040814;box-shadow:0 0 10px rgba(168,85,247,0.45);'
        : 'background:linear-gradient(135deg,#10b981,#06b6d4);color:#04120e;box-shadow:0 0 10px rgba(16,185,129,0.4);'
    ].join('');
    pill.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openEditionEverydayHub(profile);
    });
    badgeHost.appendChild(pill);
  }
  window.openNexEditionHub = () => openEditionEverydayHub(profile);

  if (!profile.gyroEnabled) return profile;

  // Mindful screen-break nudge every 60s check for Ultra & Super everyday wellbeing
  if (!window.__nexFocusBreakInterval) {
    let nudgedThisLimit = false;
    window.__nexFocusBreakInterval = setInterval(() => {
      const limitMins = Number(localStorage.getItem(FOCUS_LIMIT_MIN_KEY) || 45) || 45;
      const elapsedMins = (Date.now() - window.__nexSessionStartMs) / 60000;
      if (elapsedMins >= limitMins && !nudgedThisLimit) {
        nudgedThisLimit = true;
        window.showNotif?.(`Wellness Break (${limitMins}m reached): Rest your eyes & stretch.`, 'info', 5000);
      }
    }, 60000);
  }

  let smoothBeta = 0;
  let smoothGamma = 0;
  let rafId = 0;

  const applyParallaxVars = () => {
    rafId = 0;
    const maxShift = profile.superPrivileges ? 14 : 8;
    const x = Math.max(-1, Math.min(1, smoothGamma / 35)) * maxShift;
    const y = Math.max(-1, Math.min(1, (smoothBeta - 30) / 35)) * maxShift;
    root.style.setProperty('--nex-gyro-x', `${x.toFixed(2)}px`);
    root.style.setProperty('--nex-gyro-y', `${y.toFixed(2)}px`);
    root.style.setProperty('--nex-gyro-tilt', `${(x * 0.45).toFixed(2)}deg`);

    const activeBubbleArea = document.getElementById('chatDetailView') || document.getElementById('main-app');
    if (activeBubbleArea) {
      activeBubbleArea.style.setProperty('--nex-gyro-x', `${x.toFixed(2)}px`);
      activeBubbleArea.style.setProperty('--nex-gyro-y', `${y.toFixed(2)}px`);
    }
  };

  const handleOrientation = (ev) => {
    if (typeof ev.beta !== 'number' || typeof ev.gamma !== 'number') return;
    smoothBeta = smoothBeta * 0.8 + ev.beta * 0.2;
    smoothGamma = smoothGamma * 0.8 + ev.gamma * 0.2;

    if (ev.beta < -125 || ev.beta > 145) {
      document.body.classList.add('nex-gyro-privacy-shield');
    } else {
      document.body.classList.remove('nex-gyro-privacy-shield');
    }

    if (!rafId) {
      rafId = window.requestAnimationFrame(applyParallaxVars);
    }
  };

  const attachGyro = () => {
    if (window.__nexGyroListenerBound) return;
    window.__nexGyroListenerBound = true;
    window.addEventListener('deviceorientation', handleOrientation, { passive: true });
  };

  if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
    const unlockOnce = () => {
      DeviceOrientationEvent.requestPermission()
        .then((res) => { if (res === 'granted') attachGyro(); })
        .catch(() => {});
    };
    window.addEventListener('pointerdown', unlockOnce, { once: true, passive: true });
  } else if ('DeviceOrientationEvent' in window) {
    attachGyro();
  }

  return profile;
}

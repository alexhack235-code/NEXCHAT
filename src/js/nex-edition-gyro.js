/**
 * NEXCHAT Multi-Edition Runtime, Zero-Lag Hardware Gyroscope & Everyday Accountability Suite
 * - MAIN (Level 1): Standard NEXCHAT communication core.
 * - ULTRA (Level 2): Zero-Lag Gyro Privacy Shield + Wellness Break Monitor + 1-Tap SOS Distress Ping.
 * - SUPER (Level 3): All ULTRA features + Accountable Commitments Log + Offline ICE Medical Card
 *                    + Quick Expense Splitter + Offline Daily Vault Notes.
 * Performance: Lazy modal rendering (0ms overhead when closed) and direct GPU transform with deadband
 * hysteresis (no root :root CSS variable cascade recalculation).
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
const QUICK_NOTES_KEY = 'nex_super_daily_notes_v1';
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
  const iceData = loadJsonStore(ICE_CARD_KEY, { contact: '', bloodGroup: '', notes: '' });
  const dailyNotes = String(localStorage.getItem(QUICK_NOTES_KEY) || '');
  const focusLimit = Number(localStorage.getItem(FOCUS_LIMIT_MIN_KEY) || 45) || 45;
  const sessionMins = Math.max(1, Math.round((Date.now() - (window.__nexSessionStartMs || Date.now())) / 60000));

  const modal = document.createElement('div');
  modal.id = 'nexEditionHubModal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.style.cssText = 'position:fixed;inset:0;z-index:100600;background:rgba(4,8,18,0.88);display:flex;align-items:center;justify-content:center;padding:16px;font-family:Inter,system-ui,sans-serif;';

  modal.innerHTML = `
    <div style="width:100%;max-width:490px;max-height:88vh;overflow-y:auto;background:linear-gradient(160deg,#0c1324 0%,#060a14 100%);border:1px solid ${isSuper ? 'rgba(168,85,247,0.55)' : 'rgba(16,185,129,0.5)'};border-radius:18px;padding:20px;color:#f1f5f9;box-shadow:0 24px 60px rgba(0,0,0,0.75);">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:14px;">
        <div>
          <div style="font-family:ui-monospace,monospace;font-size:10px;font-weight:800;letter-spacing:1.4px;color:${isSuper ? '#c084fc' : '#10b981'};">
            ${isSuper ? 'NEXCHAT SUPER // LEVEL 3 SUITE' : 'NEXCHAT ULTRA // LEVEL 2 SUITE'}
          </div>
          <h2 style="margin:2px 0 0;font-size:17px;font-weight:800;color:#ffffff;">
            Everyday Safety &amp; Accountability Hub
          </h2>
        </div>
        <button type="button" id="closeNexEditionHub" aria-label="Close" style="background:rgba(255,255,255,0.08);border:none;border-radius:50%;width:32px;height:32px;color:#cbd5e1;cursor:pointer;">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>

      <!-- ULTRA FEATURE 1: Gyroscope Privacy, Break Monitor & 1-Tap SOS -->
      <div style="padding:12px;border-radius:12px;background:rgba(15,23,42,0.75);border:1px solid rgba(16,185,129,0.28);margin-bottom:12px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
          <strong style="font-size:13px;color:#34d399;"><i class="fa-solid fa-compass"></i> Zero-Lag Gyro Shield &amp; Break Timer</strong>
          <span style="font-size:11px;color:#94a3b8;">Active: ${sessionMins}m / ${focusLimit}m</span>
        </div>
        <p style="margin:0 0 8px;font-size:12px;color:#cbd5e1;">
          Flipping your phone face-down automatically blurs open chats. Set your screen-break reminder or copy an urgent SOS alert:
        </p>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
          <input type="number" id="nexFocusLimitInput" min="10" max="240" value="${focusLimit}" style="width:82px;padding:7px 10px;border-radius:8px;border:1px solid rgba(148,163,184,0.3);background:#050811;color:#fff;font-size:13px;">
          <button type="button" id="btnSaveFocusLimit" style="padding:8px 12px;border-radius:8px;border:none;background:#10b981;color:#03120e;font-weight:700;font-size:12px;cursor:pointer;">Save Break Limit</button>
          <button type="button" id="btnCopySosAlert" style="padding:8px 12px;border-radius:8px;border:1px solid rgba(244,63,94,0.5);background:rgba(244,63,94,0.16);color:#fda4af;font-weight:700;font-size:12px;cursor:pointer;"><i class="fa-solid fa-bell"></i> Copy SOS Ping</button>
        </div>
      </div>

      ${isSuper ? `
      <!-- SUPER FEATURE 2: Accountable Commitments Log -->
      <div style="padding:12px;border-radius:12px;background:rgba(15,23,42,0.75);border:1px solid rgba(168,85,247,0.38);margin-bottom:12px;">
        <strong style="display:block;font-size:13px;color:#c084fc;margin-bottom:6px;"><i class="fa-solid fa-list-check"></i> Super Accountable Commitments</strong>
        <div style="display:flex;gap:6px;margin-bottom:8px;">
          <input type="text" id="nexNewCommitmentText" placeholder="e.g. Send rent receipt by 6 PM" maxlength="100" style="flex:1;padding:8px 10px;border-radius:8px;border:1px solid rgba(148,163,184,0.3);background:#050811;color:#fff;font-size:12.5px;">
          <button type="button" id="btnAddCommitment" style="padding:8px 12px;border-radius:8px;border:none;background:linear-gradient(135deg,#00ffd5,#a855f7);color:#040814;font-weight:800;font-size:12px;cursor:pointer;">Log</button>
        </div>
        <div id="nexCommitmentsList" style="display:flex;flex-direction:column;gap:6px;max-height:130px;overflow-y:auto;"></div>
      </div>

      <!-- SUPER FEATURE 3: Quick Bill / Expense Split Calculator -->
      <div style="padding:12px;border-radius:12px;background:rgba(15,23,42,0.75);border:1px solid rgba(56,189,248,0.35);margin-bottom:12px;">
        <strong style="display:block;font-size:13px;color:#38bdf8;margin-bottom:6px;"><i class="fa-solid fa-calculator"></i> Everyday Bill &amp; Expense Splitter</strong>
        <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
          <input type="number" id="nexSplitTotal" min="0" step="0.01" placeholder="Total amount" style="flex:1 1 110px;padding:7px 9px;border-radius:8px;border:1px solid rgba(148,163,184,0.3);background:#050811;color:#fff;font-size:12.5px;">
          <input type="number" id="nexSplitPeople" min="1" max="100" value="2" placeholder="People" style="width:74px;padding:7px 9px;border-radius:8px;border:1px solid rgba(148,163,184,0.3);background:#050811;color:#fff;font-size:12.5px;">
          <button type="button" id="btnCalcSplit" style="padding:7px 11px;border-radius:8px;border:none;background:#0284c7;color:#fff;font-weight:700;font-size:12px;cursor:pointer;">Split</button>
        </div>
        <div id="nexSplitOutput" style="margin-top:6px;font-size:12px;color:#bae6fd;"></div>
      </div>

      <!-- SUPER FEATURE 4: Offline Daily Vault Notes -->
      <div style="padding:12px;border-radius:12px;background:rgba(15,23,42,0.75);border:1px solid rgba(250,204,21,0.3);margin-bottom:12px;">
        <strong style="display:block;font-size:13px;color:#fde047;margin-bottom:6px;"><i class="fa-solid fa-note-sticky"></i> Offline Daily Errands &amp; Receipt Notes</strong>
        <textarea id="nexSuperNotesInput" rows="2" placeholder="Gate codes, shopping items, or quick offline notes..." style="width:100%;box-sizing:border-box;padding:7px 9px;border-radius:8px;border:1px solid rgba(148,163,184,0.3);background:#050811;color:#fff;font-size:12px;resize:vertical;">${escHtml(dailyNotes)}</textarea>
        <button type="button" id="btnSaveSuperNotes" style="margin-top:6px;padding:6px 12px;border-radius:8px;border:none;background:#eab308;color:#090d16;font-weight:700;font-size:12px;cursor:pointer;">Save Offline Note</button>
      </div>

      <!-- SUPER FEATURE 5: Offline Emergency ICE Card -->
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
        <strong>Want Commitments, Expense Splitter, Daily Notes &amp; Offline ICE Medical Card?</strong> Use <strong>NEXCHAT Super</strong> (Level 3) for full daily accountability tools on top of Gyro.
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

  modal.querySelector('#btnCopySosAlert')?.addEventListener('click', async () => {
    const msg = iceData.contact
      ? `URGENT NEXCHAT SOS: Please contact me immediately. Emergency Contact: ${iceData.contact}`
      : 'URGENT NEXCHAT SOS: Need immediate assistance — please check in with me right now.';
    try {
      await navigator.clipboard?.writeText(msg);
      window.showNotif?.('SOS alert copied to clipboard — ready to send.', 'success', 2500);
    } catch (_) {
      window.showNotif?.(msg, 'warning', 4500);
    }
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

    modal.querySelector('#btnCalcSplit')?.addEventListener('click', () => {
      const total = Number(modal.querySelector('#nexSplitTotal')?.value || 0);
      const people = Math.max(1, Math.round(Number(modal.querySelector('#nexSplitPeople')?.value || 2)));
      const outEl = modal.querySelector('#nexSplitOutput');
      if (!outEl) return;
      if (!(total > 0)) {
        outEl.textContent = 'Enter a positive total amount.';
        return;
      }
      const perPerson = (total / people).toFixed(2);
      const summary = `Each person (${people}): ${perPerson} (Total: ${total.toFixed(2)})`;
      outEl.textContent = summary;
      navigator.clipboard?.writeText(summary).catch(() => {});
    });

    modal.querySelector('#btnSaveSuperNotes')?.addEventListener('click', () => {
      const txt = String(modal.querySelector('#nexSuperNotesInput')?.value || '');
      try { localStorage.setItem(QUICK_NOTES_KEY, txt); } catch (_) {}
      window.showNotif?.('Offline note saved on device.', 'success', 2000);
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
      ? 'Open NEXCHAT Super Everyday Accountability, Splitter, Notes, ICE & Gyro Hub'
      : 'Open NEXCHAT Ultra Gyro Shield, Break Timer & SOS Hub';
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
  let lastAppliedX = 0;
  let lastAppliedY = 0;
  let lastShielded = false;
  let rafId = 0;

  // Cache lightweight header refs once to avoid querySelector/root CSS variable cascade lag
  const sidebarHeader = document.querySelector('.sidebar-header');
  const detailHeader = document.querySelector('.chat-detail-header');
  const prefersReduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const applyParallaxDirect = () => {
    rafId = 0;
    if (document.hidden || prefersReduced || document.body.classList.contains('nex-low-end')) return;
    const maxShift = profile.superPrivileges ? 6 : 4;
    const x = Math.max(-1, Math.min(1, smoothGamma / 35)) * maxShift;
    const y = Math.max(-1, Math.min(1, (smoothBeta - 30) / 35)) * maxShift;
    if (Math.abs(x - lastAppliedX) < 0.35 && Math.abs(y - lastAppliedY) < 0.35) return;
    lastAppliedX = x;
    lastAppliedY = y;
    const tx = `translate3d(${(x * 0.35).toFixed(1)}px, ${(y * 0.25).toFixed(1)}px, 0)`;
    if (sidebarHeader) sidebarHeader.style.transform = tx;
    if (detailHeader) detailHeader.style.transform = tx;
  };

  const handleOrientation = (ev) => {
    if (document.hidden || typeof ev.beta !== 'number' || typeof ev.gamma !== 'number') return;
    smoothBeta = smoothBeta * 0.82 + ev.beta * 0.18;
    smoothGamma = smoothGamma * 0.82 + ev.gamma * 0.18;

    const shouldShield = ev.beta < -125 || ev.beta > 145;
    if (shouldShield !== lastShielded) {
      lastShielded = shouldShield;
      document.body.classList.toggle('nex-gyro-privacy-shield', shouldShield);
    }

    if (!rafId && !prefersReduced) {
      rafId = window.requestAnimationFrame(applyParallaxDirect);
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

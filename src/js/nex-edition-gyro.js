/**
 * NEXCHAT Multi-Edition Runtime, Zero-Lag Hardware Gyroscope & Everyday Accountability Suite
 * - MAIN (Level 1): Standard NEXCHAT communication core.
 * - ULTRA (Level 2): Zero-Lag Gyro Shield (4px), Privacy Screen Curtain (Ctrl+Shift+L), Focus/DND,
 *                    Hydration/Stretch/Sprint Habits, Break Monitor, SOS Ping, Safe-Walk Countdown,
 *                    Personalized Analysis & Ultra Pack Generator.
 * - SUPER (Level 3): All ULTRA features + Gyro Overdrive (6px-8px), Super Accountable Commitments,
 *                    Daily Recurring Reminders, Personal Expense Ledger + Splitter, Offline Daily Notes,
 *                    Zero-Trace 45s Scratchpad, 1-Tap Quick Replies & Scannable Offline ICE QR Card.
 * Performance: Lazy modal rendering (0ms idle overhead), single passive 60s check, direct GPU transforms.
 * Strictly zero Unicode emojis (FontAwesome icons + SVG only).
 */

import {
  COMMITMENTS_KEY,
  ICE_CARD_KEY,
  QUICK_NOTES_KEY,
  FOCUS_LIMIT_MIN_KEY,
  CUSTOM_CONFIG_KEY,
  CHECKIN_STATE_KEY,
  ULTRA_DND_KEY,
  escHtmlSafe as escHtml,
  loadJsonLocal as loadJsonStore,
  saveJsonLocal as saveJsonStore,
  getTodayIsoDate,
  getEditionTierComparison,
  getTodayUltraHabits,
  incrementUltraHabit,
  loadSuperExpenses,
  addSuperExpense,
  removeSuperExpense,
  loadSuperReminders,
  addSuperReminder,
  toggleSuperReminderToday,
  removeSuperReminder,
  loadSuperQuickReplies,
  addSuperQuickReply,
  injectTextIntoActiveChatOrClipboard,
  generateIceQrDataUrl,
  computePersonalizedAnalysis,
  requestAiPersonalizedAnalysis,
  generateDynamicEditionPack,
  getSavedGeneratedPacks,
  saveEditionRuntimeOverrides,
  triggerJsonDownload
} from './nex-personalized-suite.js';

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

export function activatePrivacyCurtain() {
  if (typeof document === 'undefined') return;
  const existing = document.getElementById('nexPrivacyCurtain');
  if (existing) {
    existing.remove();
    return;
  }
  const curtain = document.createElement('div');
  curtain.id = 'nexPrivacyCurtain';
  curtain.setAttribute('role', 'dialog');
  curtain.setAttribute('aria-modal', 'true');
  curtain.style.cssText = 'position:fixed;inset:0;z-index:100999;background:#03060f;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;text-align:center;color:#e2e8f0;font-family:Inter,system-ui,sans-serif;';
  curtain.innerHTML = `
    <div style="max-width:340px;padding:24px;border-radius:18px;background:rgba(15,23,42,0.85);border:1px solid rgba(16,185,129,0.45);">
      <div style="font-size:28px;color:#10b981;margin-bottom:10px;"><i class="fa-solid fa-user-shield"></i></div>
      <div style="font-family:ui-monospace,monospace;font-size:11px;font-weight:800;letter-spacing:1.2px;color:#34d399;margin-bottom:6px;">PRIVACY CURTAIN ACTIVE</div>
      <p style="margin:0 0 16px;font-size:13px;color:#94a3b8;">Chats are masked locally from onlookers. Tap below or press Ctrl+Shift+L to resume.</p>
      <button type="button" id="btnUnlockPrivacyCurtain" style="width:100%;padding:10px 14px;border-radius:10px;border:none;background:#10b981;color:#03120e;font-weight:800;font-size:13px;cursor:pointer;">Resume NEXCHAT</button>
    </div>
  `;
  document.body.appendChild(curtain);
  curtain.querySelector('#btnUnlockPrivacyCurtain')?.addEventListener('click', () => curtain.remove());
}

function updatePillDndAppearance(pill, isDnd) {
  if (!pill) return;
  pill.dataset.dnd = isDnd ? '1' : '0';
  const baseText = pill.dataset.baseLabel || pill.textContent;
  pill.dataset.baseLabel = baseText;
  pill.textContent = isDnd ? `${baseText} DND` : baseText;
}

export function openEditionEverydayHub(profile, initialTab = 'tools') {
  const activeProfile = profile || detectNexEditionProfile();
  if (!activeProfile || (activeProfile.level < 2 && initialTab === 'tools')) return;

  const existing = document.getElementById('nexEditionHubModal');
  if (existing) existing.remove();

  const isSuper = activeProfile.level >= 3;
  const iceData = loadJsonStore(ICE_CARD_KEY, { contact: '', bloodGroup: '', notes: '' });
  const dailyNotes = String(localStorage.getItem(QUICK_NOTES_KEY) || '');
  const focusLimit = Number(localStorage.getItem(FOCUS_LIMIT_MIN_KEY) || 45) || 45;
  const customCfg = loadJsonStore(CUSTOM_CONFIG_KEY, { gyroParallaxStrength: isSuper ? 6 : 4 });
  const currentGyroStrength = Number(customCfg?.gyroParallaxStrength ?? (isSuper ? 6 : 4));
  const checkIn = loadJsonStore(CHECKIN_STATE_KEY, { active: false, deadlineMs: 0, label: '' });
  const isDndOn = localStorage.getItem(ULTRA_DND_KEY) === '1';
  const sessionMins = Math.max(1, Math.round((Date.now() - (window.__nexSessionStartMs || Date.now())) / 60000));
  const accent = isSuper ? '#c084fc' : '#10b981';

  const modal = document.createElement('div');
  modal.id = 'nexEditionHubModal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.style.cssText = 'position:fixed;inset:0;z-index:100600;background:rgba(4,8,18,0.88);display:flex;align-items:center;justify-content:center;padding:14px;font-family:Inter,system-ui,sans-serif;';

  const tabBtnStyle = (active) =>
    `flex:1;padding:8px 6px;border-radius:10px;border:1px solid ${active ? accent : 'rgba(148,163,184,0.22)'};background:${active ? (isSuper ? 'rgba(168,85,247,0.22)' : 'rgba(16,185,129,0.2)') : 'rgba(15,23,42,0.75)'};color:${active ? '#ffffff' : '#94a3b8'};font-size:11px;font-weight:700;cursor:pointer;white-space:nowrap;`;

  const remainingMin = checkIn?.active && checkIn.deadlineMs > Date.now()
    ? Math.max(1, Math.ceil((checkIn.deadlineMs - Date.now()) / 60000))
    : 0;

  const tierCardsHtml = getEditionTierComparison().map((t) => {
    const isCurrent = t.tier === activeProfile.edition;
    const borderCol = isCurrent ? accent : 'rgba(148,163,184,0.2)';
    return `
      <div style="padding:8px 10px;border-radius:9px;background:rgba(2,6,23,0.75);border:1px solid ${borderCol};margin-bottom:6px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
          <strong style="font-size:11.5px;color:${t.level === 3 ? '#c084fc' : (t.level === 2 ? '#34d399' : '#94a3b8')};">${escHtml(t.tier)} (L${t.level}) — ${escHtml(t.subtitle)}</strong>
          ${isCurrent ? `<span style="font-size:9.5px;padding:2px 6px;border-radius:999px;background:${accent};color:#040814;font-weight:800;">ACTIVE</span>` : ''}
        </div>
        <ul style="margin:0 0 0 15px;padding:0;font-size:11px;color:#cbd5e1;line-height:1.45;">
          ${t.features.map((f) => `<li>${escHtml(f)}</li>`).join('')}
        </ul>
      </div>
    `;
  }).join('');

  modal.innerHTML = `
    <div style="width:100%;max-width:560px;max-height:91vh;overflow-y:auto;background:linear-gradient(160deg,#0c1324 0%,#060a14 100%);border:1px solid ${isSuper ? 'rgba(168,85,247,0.55)' : 'rgba(16,185,129,0.5)'};border-radius:18px;padding:18px;color:#f1f5f9;box-shadow:0 24px 60px rgba(0,0,0,0.75);">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px;">
        <div>
          <div style="font-family:ui-monospace,monospace;font-size:10px;font-weight:800;letter-spacing:1.4px;color:${accent};">
            ${isSuper ? 'NEXCHAT SUPER // LEVEL 3 COMMAND VAULT' : (activeProfile.level >= 2 ? 'NEXCHAT ULTRA // LEVEL 2 SUITE' : 'NEXCHAT EDITION STUDIO')}
          </div>
          <h2 style="margin:2px 0 0;font-size:16.5px;font-weight:800;color:#ffffff;">
            Everyday Safety, Vault &amp; Personalization
          </h2>
        </div>
        <button type="button" id="closeNexEditionHub" aria-label="Close" style="background:rgba(255,255,255,0.08);border:none;border-radius:50%;width:32px;height:32px;color:#cbd5e1;cursor:pointer;">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>

      <div style="display:flex;gap:5px;margin-bottom:14px;">
        <button type="button" data-nex-tab="tools" style="${tabBtnStyle(initialTab === 'tools')}"><i class="fa-solid fa-shield-halved"></i> Ultra Tools</button>
        <button type="button" data-nex-tab="vault" style="${tabBtnStyle(initialTab === 'vault')}"><i class="fa-solid fa-crown"></i> Super Vault</button>
        <button type="button" data-nex-tab="analysis" style="${tabBtnStyle(initialTab === 'analysis')}"><i class="fa-solid fa-chart-line"></i> Analysis</button>
        <button type="button" data-nex-tab="generator" style="${tabBtnStyle(initialTab === 'generator')}"><i class="fa-solid fa-wand-magic-sparkles"></i> Generate</button>
      </div>

      <!-- TAB 1: ULTRA SAFETY & EVERYDAY TOOLS (LEVEL 2+) -->
      <div id="nexTabTools" style="display:${initialTab === 'tools' ? 'block' : 'none'};">
        <div style="padding:12px;border-radius:12px;background:rgba(15,23,42,0.75);border:1px solid rgba(16,185,129,0.3);margin-bottom:10px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;flex-wrap:wrap;">
            <strong style="font-size:13px;color:#34d399;"><i class="fa-solid fa-compass"></i> Gyro Shield, Screen Lock &amp; Focus DND</strong>
            <span style="font-size:11px;color:#94a3b8;">Session: ${sessionMins}m / ${focusLimit}m</span>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
            <button type="button" id="btnTriggerPrivacyCurtain" style="padding:7px 11px;border-radius:8px;border:1px solid rgba(16,185,129,0.5);background:rgba(16,185,129,0.14);color:#6ee7b7;font-weight:700;font-size:11.5px;cursor:pointer;"><i class="fa-solid fa-eye-slash"></i> Lock Screen Veil (Ctrl+Shift+L)</button>
            <button type="button" id="btnToggleUltraDnd" style="padding:7px 11px;border-radius:8px;border:1px solid ${isDndOn ? '#f59e0b' : 'rgba(148,163,184,0.35)'};background:${isDndOn ? 'rgba(245,158,11,0.2)' : 'transparent'};color:${isDndOn ? '#fcd34d' : '#cbd5e1'};font-weight:700;font-size:11.5px;cursor:pointer;"><i class="fa-solid fa-moon"></i> Focus DND: ${isDndOn ? 'ON' : 'OFF'}</button>
          </div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <input type="number" id="nexFocusLimitInput" min="10" max="240" value="${focusLimit}" style="width:76px;padding:7px 9px;border-radius:8px;border:1px solid rgba(148,163,184,0.3);background:#050811;color:#fff;font-size:12.5px;">
            <button type="button" id="btnSaveFocusLimit" style="padding:8px 11px;border-radius:8px;border:none;background:#10b981;color:#03120e;font-weight:700;font-size:12px;cursor:pointer;">Save Break Limit</button>
            <button type="button" id="btnCopySosAlert" style="padding:8px 11px;border-radius:8px;border:1px solid rgba(244,63,94,0.5);background:rgba(244,63,94,0.16);color:#fda4af;font-weight:700;font-size:12px;cursor:pointer;"><i class="fa-solid fa-bell"></i> Copy SOS Ping</button>
          </div>
        </div>

        <div style="padding:12px;border-radius:12px;background:rgba(15,23,42,0.75);border:1px solid rgba(56,189,248,0.3);margin-bottom:10px;">
          <strong style="display:block;font-size:13px;color:#38bdf8;margin-bottom:6px;"><i class="fa-solid fa-droplet"></i> Daily Wellness Habits Counter</strong>
          <div id="nexUltraHabitsRow" style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;"></div>
        </div>

        <div style="padding:12px;border-radius:12px;background:rgba(15,23,42,0.75);border:1px solid rgba(20,184,166,0.3);margin-bottom:10px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
            <strong style="font-size:13px;color:#2dd4bf;"><i class="fa-solid fa-person-walking"></i> Safe-Walk Check-In Countdown</strong>
            <span id="nexCheckinStatusBadge" style="font-size:11px;color:${remainingMin ? '#5eead4' : '#94a3b8'};">
              ${remainingMin ? `${remainingMin}m left (${escHtml(checkIn.label || 'Safe Walk')})` : 'Inactive'}
            </span>
          </div>
          <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
            <input type="text" id="nexCheckinLabel" placeholder="Trip note (e.g. Walk home)" value="${escHtml(checkIn.label || '')}" maxlength="60" style="flex:1 1 130px;padding:7px 9px;border-radius:8px;border:1px solid rgba(148,163,184,0.3);background:#050811;color:#fff;font-size:12px;">
            <select id="nexCheckinMins" style="padding:7px 9px;border-radius:8px;border:1px solid rgba(148,163,184,0.3);background:#050811;color:#fff;font-size:12px;">
              <option value="15">15m</option>
              <option value="30" selected>30m</option>
              <option value="60">60m</option>
            </select>
            <button type="button" id="btnStartCheckin" style="padding:7px 11px;border-radius:8px;border:none;background:#0d9488;color:#fff;font-weight:700;font-size:12px;cursor:pointer;">Start</button>
            <button type="button" id="btnDismissCheckin" style="padding:7px 11px;border-radius:8px;border:1px solid rgba(148,163,184,0.3);background:transparent;color:#cbd5e1;font-weight:700;font-size:12px;cursor:pointer;">I'm Safe</button>
          </div>
        </div>

        <details style="padding:10px 12px;border-radius:12px;background:rgba(15,23,42,0.65);border:1px solid rgba(148,163,184,0.22);">
          <summary style="cursor:pointer;font-size:12.5px;font-weight:700;color:#e2e8f0;"><i class="fa-solid fa-layer-group"></i> Compare Main vs Ultra vs Super Capabilities</summary>
          <div style="margin-top:8px;">${tierCardsHtml}</div>
        </details>
      </div>

      <!-- TAB 2: SUPER COMMAND VAULT (LEVEL 3 EXCLUSIVE) -->
      <div id="nexTabVault" style="display:${initialTab === 'vault' ? 'block' : 'none'};">
        ${isSuper ? `
        <div style="padding:12px;border-radius:12px;background:rgba(15,23,42,0.75);border:1px solid rgba(168,85,247,0.38);margin-bottom:10px;">
          <strong style="display:block;font-size:13px;color:#c084fc;margin-bottom:6px;"><i class="fa-solid fa-list-check"></i> Super Accountable Commitments</strong>
          <div style="display:flex;gap:6px;margin-bottom:8px;">
            <input type="text" id="nexNewCommitmentText" placeholder="e.g. Send rent receipt by 6 PM" maxlength="100" style="flex:1;padding:8px 10px;border-radius:8px;border:1px solid rgba(148,163,184,0.3);background:#050811;color:#fff;font-size:12.5px;">
            <button type="button" id="btnAddCommitment" style="padding:8px 12px;border-radius:8px;border:none;background:linear-gradient(135deg,#00ffd5,#a855f7);color:#040814;font-weight:800;font-size:12px;cursor:pointer;">Log</button>
          </div>
          <div id="nexCommitmentsList" style="display:flex;flex-direction:column;gap:5px;max-height:115px;overflow-y:auto;"></div>
        </div>

        <div style="padding:12px;border-radius:12px;background:rgba(15,23,42,0.75);border:1px solid rgba(20,184,166,0.35);margin-bottom:10px;">
          <strong style="display:block;font-size:13px;color:#5eead4;margin-bottom:6px;"><i class="fa-solid fa-pills"></i> Daily Recurring Reminders (Meds / Bills / Calls)</strong>
          <div style="display:flex;gap:6px;margin-bottom:8px;">
            <input type="text" id="nexRemTitle" placeholder="Reminder (e.g. Take Vitamin D)" maxlength="80" style="flex:1;padding:7px 9px;border-radius:8px;border:1px solid rgba(148,163,184,0.3);background:#050811;color:#fff;font-size:12px;">
            <input type="time" id="nexRemTime" value="09:00" style="padding:7px 8px;border-radius:8px;border:1px solid rgba(148,163,184,0.3);background:#050811;color:#fff;font-size:12px;">
            <button type="button" id="btnAddReminder" style="padding:7px 11px;border-radius:8px;border:none;background:#14b8a6;color:#03120e;font-weight:800;font-size:12px;cursor:pointer;">Add</button>
          </div>
          <div id="nexRemindersList" style="display:flex;flex-direction:column;gap:5px;max-height:110px;overflow-y:auto;"></div>
        </div>

        <div style="padding:12px;border-radius:12px;background:rgba(15,23,42,0.75);border:1px solid rgba(56,189,248,0.35);margin-bottom:10px;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
            <strong style="font-size:13px;color:#38bdf8;"><i class="fa-solid fa-wallet"></i> Personal Expense Ledger &amp; Bill Splitter</strong>
            <button type="button" id="btnExportExpensesCsv" style="padding:4px 8px;border-radius:6px;border:1px solid rgba(56,189,248,0.4);background:transparent;color:#bae6fd;font-size:10.5px;cursor:pointer;">Export CSV</button>
          </div>
          <div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:6px;">
            <input type="text" id="nexExpTitle" placeholder="Item (e.g. Fuel, Lunch)" maxlength="50" style="flex:1 1 110px;padding:6px 8px;border-radius:7px;border:1px solid rgba(148,163,184,0.3);background:#050811;color:#fff;font-size:12px;">
            <input type="number" id="nexExpAmt" min="0" step="0.01" placeholder="Amount" style="width:82px;padding:6px 8px;border-radius:7px;border:1px solid rgba(148,163,184,0.3);background:#050811;color:#fff;font-size:12px;">
            <select id="nexExpCat" style="padding:6px 7px;border-radius:7px;border:1px solid rgba(148,163,184,0.3);background:#050811;color:#fff;font-size:12px;">
              <option value="Food">Food</option>
              <option value="Transport">Transport</option>
              <option value="Bills">Bills</option>
              <option value="General">General</option>
            </select>
            <button type="button" id="btnAddExpense" style="padding:6px 10px;border-radius:7px;border:none;background:#0284c7;color:#fff;font-weight:700;font-size:12px;cursor:pointer;">Log</button>
          </div>
          <div id="nexExpensesSummary" style="font-size:11.5px;color:#bae6fd;margin-bottom:5px;"></div>
          <div id="nexExpensesList" style="display:flex;flex-direction:column;gap:4px;max-height:95px;overflow-y:auto;margin-bottom:8px;"></div>
          <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;border-top:1px solid rgba(148,163,184,0.16);padding-top:7px;">
            <input type="number" id="nexSplitTotal" min="0" step="0.01" placeholder="Split total" style="flex:1 1 100px;padding:6px 8px;border-radius:7px;border:1px solid rgba(148,163,184,0.3);background:#050811;color:#fff;font-size:12px;">
            <input type="number" id="nexSplitPeople" min="1" max="100" value="2" style="width:66px;padding:6px 8px;border-radius:7px;border:1px solid rgba(148,163,184,0.3);background:#050811;color:#fff;font-size:12px;">
            <button type="button" id="btnCalcSplit" style="padding:6px 10px;border-radius:7px;border:none;background:#38bdf8;color:#04121e;font-weight:700;font-size:12px;cursor:pointer;">Split</button>
            <span id="nexSplitOutput" style="font-size:11.5px;color:#bae6fd;"></span>
          </div>
        </div>

        <div style="padding:12px;border-radius:12px;background:rgba(15,23,42,0.75);border:1px solid rgba(99,102,241,0.35);margin-bottom:10px;">
          <strong style="display:block;font-size:13px;color:#a5b4fc;margin-bottom:6px;"><i class="fa-solid fa-bolt"></i> 1-Tap Chat Quick Replies &amp; Zero-Trace 45s Scratchpad</strong>
          <div id="nexQuickRepliesRow" style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:7px;"></div>
          <div style="display:flex;gap:6px;margin-bottom:8px;">
            <input type="text" id="nexNewQuickReply" placeholder="Save custom quick-reply phrase..." maxlength="120" style="flex:1;padding:6px 8px;border-radius:7px;border:1px solid rgba(148,163,184,0.3);background:#050811;color:#fff;font-size:11.5px;">
            <button type="button" id="btnAddQuickReply" style="padding:6px 10px;border-radius:7px;border:none;background:#6366f1;color:#fff;font-weight:700;font-size:11.5px;cursor:pointer;">Save</button>
          </div>
          <div style="display:flex;gap:6px;align-items:center;">
            <input type="password" id="nexEphemeralScratchInput" placeholder="Zero-trace scratchpad (wipes in 45s)..." autocomplete="off" style="flex:1;padding:6px 8px;border-radius:7px;border:1px solid rgba(244,63,94,0.35);background:#050811;color:#fff;font-size:11.5px;">
            <button type="button" id="btnCopyScratch45s" style="padding:6px 10px;border-radius:7px;border:1px solid rgba(244,63,94,0.5);background:rgba(244,63,94,0.16);color:#fda4af;font-weight:700;font-size:11.5px;cursor:pointer;">Copy &amp; Arm 45s Wipe</button>
          </div>
        </div>

        <div style="padding:12px;border-radius:12px;background:rgba(15,23,42,0.75);border:1px solid rgba(250,204,21,0.3);margin-bottom:10px;">
          <strong style="display:block;font-size:13px;color:#fde047;margin-bottom:6px;"><i class="fa-solid fa-note-sticky"></i> Offline Daily Errands &amp; Receipt Notes</strong>
          <textarea id="nexSuperNotesInput" rows="2" placeholder="Gate codes, shopping items, or quick offline notes..." style="width:100%;box-sizing:border-box;padding:7px 9px;border-radius:8px;border:1px solid rgba(148,163,184,0.3);background:#050811;color:#fff;font-size:12px;resize:vertical;">${escHtml(dailyNotes)}</textarea>
          <button type="button" id="btnSaveSuperNotes" style="margin-top:6px;padding:6px 12px;border-radius:8px;border:none;background:#eab308;color:#090d16;font-weight:700;font-size:12px;cursor:pointer;">Save Offline Note</button>
        </div>

        <div style="padding:12px;border-radius:12px;background:rgba(15,23,42,0.75);border:1px solid rgba(244,63,94,0.35);">
          <strong style="display:block;font-size:13px;color:#fda4af;margin-bottom:6px;"><i class="fa-solid fa-kit-medical"></i> Offline Emergency ICE Card &amp; Scannable QR Pass</strong>
          <div style="display:grid;grid-template-columns:1fr 90px;gap:6px;margin-bottom:6px;">
            <input type="text" id="nexIceContact" placeholder="Trusted ICE phone / name" value="${escHtml(iceData.contact)}" style="padding:7px 9px;border-radius:8px;border:1px solid rgba(148,163,184,0.3);background:#050811;color:#fff;font-size:12px;">
            <input type="text" id="nexIceBlood" placeholder="Blood e.g. O+" value="${escHtml(iceData.bloodGroup)}" style="padding:7px 9px;border-radius:8px;border:1px solid rgba(148,163,184,0.3);background:#050811;color:#fff;font-size:12px;">
          </div>
          <input type="text" id="nexIceNotes" placeholder="Allergies / medical notes (saved offline on device)" value="${escHtml(iceData.notes)}" style="width:100%;box-sizing:border-box;padding:7px 9px;border-radius:8px;border:1px solid rgba(148,163,184,0.3);background:#050811;color:#fff;font-size:12px;margin-bottom:8px;">
          <div style="display:flex;gap:6px;">
            <button type="button" id="btnSaveIceCard" style="flex:1;padding:8px;border-radius:8px;border:none;background:#e11d48;color:#fff;font-weight:700;font-size:12px;cursor:pointer;">Save Offline ICE Card</button>
            <button type="button" id="btnRenderIceQr" style="padding:8px 12px;border-radius:8px;border:1px solid rgba(244,63,94,0.5);background:rgba(244,63,94,0.16);color:#fda4af;font-weight:700;font-size:12px;cursor:pointer;"><i class="fa-solid fa-qrcode"></i> Offline QR Pass</button>
          </div>
          <div id="nexIceQrContainer" style="margin-top:8px;text-align:center;"></div>
        </div>
        ` : `
        <div style="padding:16px;border-radius:14px;background:rgba(168,85,247,0.12);border:1px dashed rgba(168,85,247,0.5);font-size:12.5px;color:#e9d5ff;">
          <strong style="display:block;font-size:14px;color:#c084fc;margin-bottom:6px;"><i class="fa-solid fa-crown"></i> NEXCHAT Super Exclusive Vault (Level 3)</strong>
          <p style="margin:0 0 10px;line-height:1.5;color:#cbd5e1;">
            You are running <strong>${escHtml(activeProfile.edition)} (Level ${activeProfile.level})</strong>. Upgrade to <strong>NEXCHAT Super</strong> (<code>NEXCHAT-Super-debug.apk</code> / <code>NEXCHAT_Super.exe</code>) to unlock:
          </p>
          <ul style="margin:0 0 12px 18px;padding:0;line-height:1.5;">
            <li>Accountable Commitments Log &amp; Daily Meds/Bills Reminders</li>
            <li>Personal Expense Ledger with CSV Export &amp; Bill Splitter</li>
            <li>Offline Emergency ICE Medical Card + Scannable QR Pass</li>
            <li>1-Tap Chat Quick-Reply Composer &amp; Zero-Trace 45s Scratchpad</li>
          </ul>
          <button type="button" id="btnJumpToSuperGenerator" style="padding:8px 14px;border-radius:9px;border:none;background:linear-gradient(135deg,#00ffd5,#a855f7);color:#040814;font-weight:800;font-size:12px;cursor:pointer;">Open Super Blueprint Generator</button>
        </div>
        `}
      </div>

      <!-- TAB 3: PERSONALIZED ANALYSIS -->
      <div id="nexTabAnalysis" style="display:${initialTab === 'analysis' ? 'block' : 'none'};">
        <div id="nexAnalysisSnapshotBox" style="padding:12px;border-radius:12px;background:rgba(15,23,42,0.8);border:1px solid rgba(56,189,248,0.35);margin-bottom:10px;"></div>

        <div style="padding:12px;border-radius:12px;background:rgba(15,23,42,0.8);border:1px solid rgba(168,85,247,0.35);">
          <strong style="display:block;font-size:13px;color:#e2e8f0;margin-bottom:6px;"><i class="fa-solid fa-brain"></i> Request Personalized Deep Brief</strong>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
            <select id="nexAnalysisTopic" style="flex:1 1 180px;padding:7px 9px;border-radius:8px;border:1px solid rgba(148,163,184,0.3);background:#050811;color:#fff;font-size:12px;">
              <option value="Productivity & Accountability">Productivity &amp; Accountability</option>
              <option value="Wellness & Screen Balance">Wellness &amp; Screen Balance</option>
              <option value="Safety & Privacy Audit">Safety &amp; Privacy Audit</option>
              <option value="Social & Group Habits">Social &amp; Group Habits</option>
            </select>
            <input type="text" id="nexAnalysisGoalInput" placeholder="Optional personal focus note..." maxlength="100" style="flex:1 1 180px;padding:7px 9px;border-radius:8px;border:1px solid rgba(148,163,184,0.3);background:#050811;color:#fff;font-size:12px;">
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
            <button type="button" id="btnRunAiPersonalAnalysis" style="padding:8px 12px;border-radius:8px;border:none;background:linear-gradient(135deg,#38bdf8,#a855f7);color:#040814;font-weight:800;font-size:12px;cursor:pointer;">Request Personalized Analysis</button>
            <button type="button" id="btnExportPersonalReport" style="padding:8px 11px;border-radius:8px;border:1px solid rgba(148,163,184,0.3);background:transparent;color:#e2e8f0;font-weight:700;font-size:12px;cursor:pointer;">Download Brief</button>
            ${isSuper ? '<button type="button" id="btnApplyInsightsToCommitments" style="padding:8px 11px;border-radius:8px;border:none;background:#10b981;color:#03120e;font-weight:700;font-size:12px;cursor:pointer;">Push Advice to Log</button>' : ''}
          </div>
          <pre id="nexPersonalBriefOutput" style="margin:0;white-space:pre-wrap;font-family:ui-monospace,monospace;font-size:11.5px;line-height:1.45;color:#cbd5e1;background:#050811;padding:10px;border-radius:8px;border:1px solid rgba(148,163,184,0.18);max-height:200px;overflow-y:auto;">Click "Request Personalized Analysis" to generate your tailored on-device + ChronEX brief.</pre>
        </div>
      </div>

      <!-- TAB 4: DYNAMIC ULTRA / SUPER GENERATOR -->
      <div id="nexTabGenerator" style="display:${initialTab === 'generator' ? 'block' : 'none'};">
        <div style="padding:12px;border-radius:12px;background:rgba(15,23,42,0.8);border:1px solid rgba(168,85,247,0.4);margin-bottom:10px;">
          <strong style="display:block;font-size:13px;color:#c084fc;margin-bottom:6px;"><i class="fa-solid fa-cubes"></i> Request &amp; Generate Ultra / Super Pack</strong>
          <p style="margin:0 0 8px;font-size:12px;color:#cbd5e1;">
            Dynamically generate a tailored Ultra or Super assistant pack, live runtime settings, and ready-to-build edition manifest.
          </p>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:8px;">
            <select id="nexGenTargetTier" style="padding:7px 9px;border-radius:8px;border:1px solid rgba(148,163,184,0.3);background:#050811;color:#fff;font-size:12px;">
              <option value="ULTRA" ${!isSuper ? 'selected' : ''}>NEXCHAT ULTRA (Level 2)</option>
              <option value="SUPER" ${isSuper ? 'selected' : ''}>NEXCHAT SUPER (Level 3)</option>
            </select>
            <select id="nexGenGoalCategory" style="padding:7px 9px;border-radius:8px;border:1px solid rgba(148,163,184,0.3);background:#050811;color:#fff;font-size:12px;">
              <option value="Productivity & Accountability">Productivity &amp; Accountability</option>
              <option value="Study & Deep Work Sprint">Study &amp; Deep Work Sprint</option>
              <option value="Shared Expenses & Receipts">Shared Expenses &amp; Receipts</option>
              <option value="Family Safety & Check-In">Family Safety &amp; Check-In</option>
            </select>
          </div>
          <input type="text" id="nexGenCustomGoal" placeholder="Your personal goal (e.g. Finish thesis draft, Track monthly budget)" maxlength="110" style="width:100%;box-sizing:border-box;padding:7px 9px;border-radius:8px;border:1px solid rgba(148,163,184,0.3);background:#050811;color:#fff;font-size:12px;margin-bottom:8px;">
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px;">
            <label style="font-size:11.5px;color:#cbd5e1;">Break (m): <input type="number" id="nexGenFocusMin" min="10" max="240" value="${focusLimit}" style="width:62px;padding:5px 7px;border-radius:6px;border:1px solid rgba(148,163,184,0.3);background:#050811;color:#fff;font-size:12px;"></label>
            <label style="font-size:11.5px;color:#cbd5e1;">Gyro Shift (px): <input type="number" id="nexGenGyroPx" min="0" max="8" value="${currentGyroStrength}" style="width:52px;padding:5px 7px;border-radius:6px;border:1px solid rgba(148,163,184,0.3);background:#050811;color:#fff;font-size:12px;"></label>
            <button type="button" id="btnGenerateEditionPack" style="margin-left:auto;padding:8px 13px;border-radius:8px;border:none;background:linear-gradient(135deg,#00ffd5,#a855f7);color:#040814;font-weight:800;font-size:12px;cursor:pointer;">Generate Now</button>
          </div>
          <div id="nexGeneratedPackPreview" style="font-size:12px;color:#e2e8f0;"></div>
        </div>

        <div style="padding:12px;border-radius:12px;background:rgba(15,23,42,0.8);border:1px solid rgba(148,163,184,0.22);">
          <strong style="display:block;font-size:12.5px;color:#94a3b8;margin-bottom:6px;"><i class="fa-solid fa-layer-group"></i> Saved Generated Packs</strong>
          <div id="nexSavedPacksList" style="display:flex;flex-direction:column;gap:6px;max-height:135px;overflow-y:auto;"></div>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(modal);
  modal.querySelector('#closeNexEditionHub')?.addEventListener('click', () => modal.remove());
  modal.addEventListener('click', (e) => { if (e.target === modal) modal.remove(); });

  const switchTab = (tabName) => {
    const panels = {
      tools: modal.querySelector('#nexTabTools'),
      vault: modal.querySelector('#nexTabVault'),
      analysis: modal.querySelector('#nexTabAnalysis'),
      generator: modal.querySelector('#nexTabGenerator')
    };
    Object.entries(panels).forEach(([k, el]) => {
      if (el) el.style.display = k === tabName ? 'block' : 'none';
    });
    modal.querySelectorAll('[data-nex-tab]').forEach((btn) => {
      const on = btn.dataset.nexTab === tabName;
      btn.style.borderColor = on ? accent : 'rgba(148,163,184,0.22)';
      btn.style.background = on ? (isSuper ? 'rgba(168,85,247,0.22)' : 'rgba(16,185,129,0.2)') : 'rgba(15,23,42,0.75)';
      btn.style.color = on ? '#ffffff' : '#94a3b8';
    });
    if (tabName === 'analysis') renderAnalysisSnapshot();
    if (tabName === 'generator') renderSavedPacks();
  };

  modal.querySelectorAll('[data-nex-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.nexTab));
  });

  // Tab 1 bindings (Ultra+)
  const renderHabits = () => {
    const row = modal.querySelector('#nexUltraHabitsRow');
    if (!row) return;
    const h = getTodayUltraHabits();
    const btns = [
      { key: 'water', label: 'Water', val: h.water, icon: 'fa-glass-water', color: '#38bdf8' },
      { key: 'stretch', label: 'Stretch', val: h.stretch, icon: 'fa-person-walking', color: '#34d399' },
      { key: 'sprint', label: 'Focus', val: h.sprint, icon: 'fa-bolt', color: '#c084fc' }
    ];
    row.innerHTML = btns.map((b) => `
      <button type="button" data-habit="${b.key}" style="padding:7px 8px;border-radius:9px;border:1px solid rgba(148,163,184,0.22);background:#050811;color:#f1f5f9;cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:2px;">
        <span style="font-size:13px;font-weight:800;color:${b.color};"><i class="fa-solid ${b.icon}"></i> ${b.val}</span>
        <span style="font-size:10px;color:#94a3b8;">+1 ${b.label}</span>
      </button>
    `).join('');
    row.querySelectorAll('[data-habit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        incrementUltraHabit(btn.dataset.habit);
        renderHabits();
      });
    });
  };
  renderHabits();

  modal.querySelector('#btnTriggerPrivacyCurtain')?.addEventListener('click', () => {
    modal.remove();
    activatePrivacyCurtain();
  });

  modal.querySelector('#btnToggleUltraDnd')?.addEventListener('click', (e) => {
    const next = localStorage.getItem(ULTRA_DND_KEY) === '1' ? '0' : '1';
    try { localStorage.setItem(ULTRA_DND_KEY, next); } catch (_) {}
    const on = next === '1';
    const btn = e.currentTarget;
    btn.textContent = `Focus DND: ${on ? 'ON' : 'OFF'}`;
    btn.style.borderColor = on ? '#f59e0b' : 'rgba(148,163,184,0.35)';
    btn.style.color = on ? '#fcd34d' : '#cbd5e1';
    updatePillDndAppearance(document.getElementById('nexEditionRuntimePill'), on);
    window.showNotif?.(on ? 'Focus DND active — batching alerts mentally.' : 'Focus DND disabled.', 'info', 2000);
  });

  modal.querySelector('#btnSaveFocusLimit')?.addEventListener('click', () => {
    const val = Math.max(10, Math.min(240, Number(modal.querySelector('#nexFocusLimitInput')?.value || 45)));
    localStorage.setItem(FOCUS_LIMIT_MIN_KEY, String(val));
    window.showNotif?.(`Focus break reminder set to ${val} minutes`, 'success', 2200);
  });

  modal.querySelector('#btnCopySosAlert')?.addEventListener('click', async () => {
    const liveIce = loadJsonStore(ICE_CARD_KEY, iceData);
    const msg = liveIce.contact
      ? `URGENT NEXCHAT SOS: Please contact me immediately. Emergency Contact: ${liveIce.contact}`
      : 'URGENT NEXCHAT SOS: Need immediate assistance — please check in with me right now.';
    try {
      await navigator.clipboard?.writeText(msg);
      window.showNotif?.('SOS alert copied to clipboard — ready to send.', 'success', 2500);
    } catch (_) {
      window.showNotif?.(msg, 'warning', 4500);
    }
  });

  modal.querySelector('#btnStartCheckin')?.addEventListener('click', () => {
    const mins = Math.max(5, Math.min(240, Number(modal.querySelector('#nexCheckinMins')?.value || 30)));
    const label = String(modal.querySelector('#nexCheckinLabel')?.value || 'Safe Walk').trim();
    saveJsonStore(CHECKIN_STATE_KEY, { active: true, deadlineMs: Date.now() + mins * 60000, label, notified: false });
    const badge = modal.querySelector('#nexCheckinStatusBadge');
    if (badge) {
      badge.textContent = `${mins}m left (${label})`;
      badge.style.color = '#5eead4';
    }
    window.showNotif?.(`Safe-Walk check-in armed for ${mins} minutes`, 'success', 2400);
  });

  modal.querySelector('#btnDismissCheckin')?.addEventListener('click', () => {
    saveJsonStore(CHECKIN_STATE_KEY, { active: false, deadlineMs: 0, label: '', notified: false });
    const badge = modal.querySelector('#nexCheckinStatusBadge');
    if (badge) {
      badge.textContent = 'Inactive';
      badge.style.color = '#94a3b8';
    }
    window.showNotif?.('Safe-Walk check-in confirmed safe & cleared.', 'info', 2000);
  });

  // Tab 2 bindings: Super Vault (Level 3)
  if (!isSuper) {
    modal.querySelector('#btnJumpToSuperGenerator')?.addEventListener('click', () => {
      const sel = modal.querySelector('#nexGenTargetTier');
      if (sel) sel.value = 'SUPER';
      switchTab('generator');
    });
  } else {
    const listEl = modal.querySelector('#nexCommitmentsList');
    const renderCommitments = () => {
      if (!listEl) return;
      const items = loadJsonStore(COMMITMENTS_KEY, []);
      if (!items.length) {
        listEl.innerHTML = '<div style="font-size:11.5px;color:#64748b;">No logged commitments yet.</div>';
        return;
      }
      listEl.innerHTML = items.map((c, idx) => `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 8px;border-radius:8px;background:rgba(2,6,23,0.75);border:1px solid rgba(148,163,184,0.18);">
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

    const renderReminders = () => {
      const remEl = modal.querySelector('#nexRemindersList');
      if (!remEl) return;
      const today = getTodayIsoDate();
      const rems = loadSuperReminders();
      if (!rems.length) {
        remEl.innerHTML = '<div style="font-size:11.5px;color:#64748b;">No daily reminders yet.</div>';
        return;
      }
      remEl.innerHTML = rems.map((r) => {
        const done = r.doneDate === today;
        return `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;padding:5px 8px;border-radius:7px;background:rgba(2,6,23,0.75);font-size:11.5px;">
            <label style="display:flex;align-items:center;gap:6px;flex:1;color:${done ? '#64748b' : '#f1f5f9'};text-decoration:${done ? 'line-through' : 'none'};cursor:pointer;">
              <input type="checkbox" data-rem-toggle="${escHtml(r.id)}" ${done ? 'checked' : ''}>
              <span><strong>${escHtml(r.timeHHMM)}</strong> — ${escHtml(r.title)}</span>
            </label>
            <button type="button" data-rem-del="${escHtml(r.id)}" aria-label="Delete" style="background:none;border:none;color:#64748b;cursor:pointer;font-size:11px;"><i class="fa-solid fa-trash"></i></button>
          </div>
        `;
      }).join('');
      remEl.querySelectorAll('[data-rem-toggle]').forEach((cb) => {
        cb.addEventListener('change', () => { toggleSuperReminderToday(cb.dataset.remToggle); renderReminders(); });
      });
      remEl.querySelectorAll('[data-rem-del]').forEach((btn) => {
        btn.addEventListener('click', () => { removeSuperReminder(btn.dataset.remDel); renderReminders(); });
      });
    };
    renderReminders();

    modal.querySelector('#btnAddReminder')?.addEventListener('click', () => {
      const tInp = modal.querySelector('#nexRemTitle');
      const timeInp = modal.querySelector('#nexRemTime');
      if (addSuperReminder({ title: tInp?.value, timeHHMM: timeInp?.value })) {
        tInp.value = '';
        renderReminders();
      }
    });

    const renderExpenses = () => {
      const listBox = modal.querySelector('#nexExpensesList');
      const sumBox = modal.querySelector('#nexExpensesSummary');
      const today = getTodayIsoDate();
      const exps = loadSuperExpenses();
      let todaySum = 0;
      let totalSum = 0;
      for (const e of exps) {
        totalSum += Number(e.amount || 0);
        if (e.date === today) todaySum += Number(e.amount || 0);
      }
      if (sumBox) sumBox.textContent = `Today: ${todaySum.toFixed(2)} | Logged Total (${exps.length}): ${totalSum.toFixed(2)}`;
      if (!listBox) return;
      if (!exps.length) {
        listBox.innerHTML = '<div style="font-size:11px;color:#64748b;">No expenses logged yet.</div>';
        return;
      }
      listBox.innerHTML = exps.slice(0, 12).map((e) => `
        <div style="display:flex;justify-content:space-between;align-items:center;padding:4px 7px;border-radius:6px;background:rgba(2,6,23,0.75);font-size:11px;">
          <span><strong>${escHtml(e.title)}</strong> <span style="color:#64748b;">[${escHtml(e.category)}]</span></span>
          <span>
            <strong style="color:#38bdf8;margin-right:6px;">${Number(e.amount).toFixed(2)}</strong>
            <button type="button" data-exp-del="${escHtml(e.id)}" style="background:none;border:none;color:#64748b;cursor:pointer;"><i class="fa-solid fa-xmark"></i></button>
          </span>
        </div>
      `).join('');
      listBox.querySelectorAll('[data-exp-del]').forEach((b) => {
        b.addEventListener('click', () => { removeSuperExpense(b.dataset.expDel); renderExpenses(); });
      });
    };
    renderExpenses();

    modal.querySelector('#btnAddExpense')?.addEventListener('click', () => {
      const t = modal.querySelector('#nexExpTitle');
      const a = modal.querySelector('#nexExpAmt');
      const c = modal.querySelector('#nexExpCat');
      if (addSuperExpense({ title: t?.value, amount: a?.value, category: c?.value })) {
        t.value = '';
        a.value = '';
        renderExpenses();
      }
    });

    modal.querySelector('#btnExportExpensesCsv')?.addEventListener('click', () => {
      const rows = ['Date,Category,Item,Amount'];
      for (const e of loadSuperExpenses()) {
        rows.push(`${e.date},"${String(e.category).replace(/"/g, '""')}","${String(e.title).replace(/"/g, '""')}",${Number(e.amount).toFixed(2)}`);
      }
      triggerJsonDownload('nexchat-super-expenses.csv', rows.join('\n'));
      window.showNotif?.('Expense ledger CSV exported.', 'success', 2000);
    });

    modal.querySelector('#btnCalcSplit')?.addEventListener('click', () => {
      const total = Number(modal.querySelector('#nexSplitTotal')?.value || 0);
      const people = Math.max(1, Math.round(Number(modal.querySelector('#nexSplitPeople')?.value || 2)));
      const outEl = modal.querySelector('#nexSplitOutput');
      if (!outEl) return;
      if (!(total > 0)) {
        outEl.textContent = 'Enter a positive total.';
        return;
      }
      const perPerson = (total / people).toFixed(2);
      const summary = `Each (${people}): ${perPerson} / Total ${total.toFixed(2)}`;
      outEl.textContent = summary;
      navigator.clipboard?.writeText(summary).catch(() => {});
    });

    const renderQuickReplies = () => {
      const row = modal.querySelector('#nexQuickRepliesRow');
      if (!row) return;
      const items = loadSuperQuickReplies();
      row.innerHTML = items.map((txt, idx) => `
        <button type="button" data-qr-idx="${idx}" style="padding:5px 8px;border-radius:999px;border:1px solid rgba(99,102,241,0.45);background:rgba(99,102,241,0.14);color:#e0e7ff;font-size:11px;cursor:pointer;">${escHtml(txt.slice(0, 34))}${txt.length > 34 ? '...' : ''}</button>
      `).join('');
      row.querySelectorAll('[data-qr-idx]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const phrase = items[Number(btn.dataset.qrIdx)];
          const dest = injectTextIntoActiveChatOrClipboard(phrase);
          window.showNotif?.(dest === 'composer' ? 'Inserted into active chat composer.' : 'Copied quick reply to clipboard.', 'success', 1800);
        });
      });
    };
    renderQuickReplies();

    modal.querySelector('#btnAddQuickReply')?.addEventListener('click', () => {
      const inp = modal.querySelector('#nexNewQuickReply');
      if (!inp?.value?.trim()) return;
      addSuperQuickReply(inp.value);
      inp.value = '';
      renderQuickReplies();
    });

    modal.querySelector('#btnCopyScratch45s')?.addEventListener('click', async () => {
      const inp = modal.querySelector('#nexEphemeralScratchInput');
      const secretText = String(inp?.value || '');
      if (!secretText) return;
      try { await navigator.clipboard?.writeText(secretText); } catch (_) {}
      if (window.__nexScratchWipeTimer) clearTimeout(window.__nexScratchWipeTimer);
      window.__nexScratchWipeTimer = setTimeout(() => {
        const el = document.getElementById('nexEphemeralScratchInput');
        if (el) el.value = '';
        try { navigator.clipboard?.writeText('').catch(() => {}); } catch (_) {}
      }, 45000);
      inp.value = '';
      window.showNotif?.('Copied & input cleared. Clipboard overwrite scheduled in 45s.', 'info', 2500);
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

    modal.querySelector('#btnRenderIceQr')?.addEventListener('click', async () => {
      const qrBox = modal.querySelector('#nexIceQrContainer');
      if (!qrBox) return;
      const liveIce = {
        contact: String(modal.querySelector('#nexIceContact')?.value || iceData.contact || '').trim(),
        bloodGroup: String(modal.querySelector('#nexIceBlood')?.value || iceData.bloodGroup || '').trim(),
        notes: String(modal.querySelector('#nexIceNotes')?.value || iceData.notes || '').trim()
      };
      saveJsonStore(ICE_CARD_KEY, { ...liveIce, updatedAt: Date.now() });
      try {
        const url = await generateIceQrDataUrl(liveIce);
        qrBox.innerHTML = `<img src="${url}" alt="Offline ICE QR" style="border-radius:10px;border:4px solid #fff;"><div style="font-size:10.5px;color:#94a3b8;margin-top:4px;">Scannable offline emergency ICE medical pass</div>`;
      } catch (_) {
        qrBox.textContent = 'Unable to render QR card.';
      }
    });
  }

  // Tab 3 bindings: Personalized Analysis
  let latestSnapshot = computePersonalizedAnalysis(activeProfile);
  const renderAnalysisSnapshot = () => {
    latestSnapshot = computePersonalizedAnalysis(activeProfile);
    const box = modal.querySelector('#nexAnalysisSnapshotBox');
    if (!box) return;
    const m = latestSnapshot.metrics;
    const scoreColor = latestSnapshot.score >= 80 ? '#34d399' : (latestSnapshot.score >= 60 ? '#38bdf8' : '#fbbf24');
    box.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px;">
        <div>
          <div style="font-size:11px;color:#94a3b8;text-transform:uppercase;letter-spacing:0.8px;">Detected Persona</div>
          <strong style="font-size:14px;color:#ffffff;">${escHtml(latestSnapshot.persona)}</strong>
        </div>
        <div style="text-align:right;">
          <div style="font-size:11px;color:#94a3b8;">Accountability Score</div>
          <strong style="font-size:18px;color:${scoreColor};">${latestSnapshot.score}/100</strong>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:8px;text-align:center;">
        <div style="padding:6px;border-radius:8px;background:#050811;"><div style="font-size:12.5px;font-weight:800;color:#fff;">${m.directCount}/${m.groupCount}</div><div style="font-size:10px;color:#94a3b8;">Direct/Grp</div></div>
        <div style="padding:6px;border-radius:8px;background:#050811;"><div style="font-size:12.5px;font-weight:800;color:#c084fc;">${m.completionPct}%</div><div style="font-size:10px;color:#94a3b8;">Tasks (${m.doneCommitments}/${m.totalCommitments})</div></div>
        <div style="padding:6px;border-radius:8px;background:#050811;"><div style="font-size:12.5px;font-weight:800;color:#34d399;">${m.todaySpend.toFixed(0)}</div><div style="font-size:10px;color:#94a3b8;">Spend Today</div></div>
        <div style="padding:6px;border-radius:8px;background:#050811;"><div style="font-size:12.5px;font-weight:800;color:${m.emailVerified && m.iceReady ? '#34d399' : '#fbbf24'};">${m.habitsCount} / ${m.iceReady ? 'ICE' : 'NO'}</div><div style="font-size:10px;color:#94a3b8;">Habits/ICE</div></div>
      </div>
      <div style="display:flex;flex-direction:column;gap:5px;">
        ${latestSnapshot.insights.map((ins) => `
          <div style="padding:6px 8px;border-radius:7px;background:rgba(2,6,23,0.75);border-left:3px solid ${ins.severity === 'warn' ? '#f59e0b' : (ins.severity === 'ok' ? '#10b981' : '#38bdf8')};font-size:11.5px;">
            <strong style="color:#f8fafc;">${escHtml(ins.title)}:</strong> <span style="color:#cbd5e1;">${escHtml(ins.detail)}</span>
          </div>
        `).join('')}
      </div>
    `;
  };

  modal.querySelector('#btnRunAiPersonalAnalysis')?.addEventListener('click', async () => {
    const out = modal.querySelector('#nexPersonalBriefOutput');
    const topic = String(modal.querySelector('#nexAnalysisTopic')?.value || 'Productivity & Accountability');
    const goal = String(modal.querySelector('#nexAnalysisGoalInput')?.value || '').trim();
    if (out) out.textContent = 'Running personalized analysis...';
    renderAnalysisSnapshot();
    const res = await requestAiPersonalizedAnalysis(latestSnapshot, topic, goal);
    if (out) out.textContent = `[Source: ${res.source}]\n\n${res.text}`;
  });

  modal.querySelector('#btnExportPersonalReport')?.addEventListener('click', () => {
    const outText = String(modal.querySelector('#nexPersonalBriefOutput')?.textContent || '');
    const report = [
      `NEXCHAT PERSONALIZED REPORT (${latestSnapshot.edition})`,
      `Generated: ${new Date().toISOString()}`,
      `Persona: ${latestSnapshot.persona} | Score: ${latestSnapshot.score}/100`,
      '',
      outText
    ].join('\n');
    triggerJsonDownload(`nexchat-${latestSnapshot.edition.toLowerCase()}-analysis.txt`, report);
    window.showNotif?.('Personalized report downloaded.', 'success', 2000);
  });

  modal.querySelector('#btnApplyInsightsToCommitments')?.addEventListener('click', () => {
    const arr = loadJsonStore(COMMITMENTS_KEY, []);
    const existingSet = new Set(arr.map((x) => x.text));
    let added = 0;
    for (const ins of latestSnapshot.insights) {
      if (ins.actionText && !existingSet.has(ins.actionText)) {
        arr.unshift({ text: ins.actionText, done: false, createdAt: Date.now() });
        added++;
      }
    }
    saveJsonStore(COMMITMENTS_KEY, arr.slice(0, 40));
    window.showNotif?.(added ? `Added ${added} personalized action(s) to Super Commitments.` : 'Recommendations already logged.', 'info', 2300);
  });

  // Tab 4 bindings: Dynamic Ultra / Super Pack Generator
  const renderSavedPacks = () => {
    const listEl = modal.querySelector('#nexSavedPacksList');
    if (!listEl) return;
    const packs = getSavedGeneratedPacks();
    if (!packs.length) {
      listEl.innerHTML = '<div style="font-size:11.5px;color:#64748b;">No generated Ultra/Super packs yet.</div>';
      return;
    }
    listEl.innerHTML = packs.slice(0, 6).map((p) => `
      <div style="padding:7px 9px;border-radius:8px;background:rgba(2,6,23,0.75);border:1px solid rgba(148,163,184,0.18);font-size:11.5px;">
        <div style="display:flex;justify-content:space-between;gap:6px;">
          <strong style="color:${p.targetTier === 'SUPER' ? '#c084fc' : '#34d399'};">${escHtml(p.botName)} [${escHtml(p.targetTier)}]</strong>
          <span style="color:#64748b;font-size:10px;">${new Date(p.createdAt || Date.now()).toLocaleDateString()}</span>
        </div>
        <div style="color:#cbd5e1;margin-top:2px;">Goal: ${escHtml(p.goal)}</div>
      </div>
    `).join('');
  };

  modal.querySelector('#btnGenerateEditionPack')?.addEventListener('click', () => {
    const targetTier = String(modal.querySelector('#nexGenTargetTier')?.value || 'SUPER');
    const goalCategory = String(modal.querySelector('#nexGenGoalCategory')?.value || 'Productivity & Accountability');
    const customGoal = String(modal.querySelector('#nexGenCustomGoal')?.value || '').trim();
    const focusMinutes = Number(modal.querySelector('#nexGenFocusMin')?.value || 45);
    const gyroStrength = Number(modal.querySelector('#nexGenGyroPx')?.value ?? 5);

    const pack = generateDynamicEditionPack({ targetTier, goalCategory, customGoal, focusMinutes, gyroStrength });
    saveEditionRuntimeOverrides(pack.runtimeConfig);

    const previewEl = modal.querySelector('#nexGeneratedPackPreview');
    if (previewEl) {
      previewEl.innerHTML = `
        <div style="padding:10px;border-radius:10px;background:#050811;border:1px solid ${pack.targetTier === 'SUPER' ? 'rgba(168,85,247,0.45)' : 'rgba(16,185,129,0.45)'};">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
            <strong style="color:${pack.targetTier === 'SUPER' ? '#c084fc' : '#34d399'};">${escHtml(pack.botName)} Generated</strong>
            <span style="font-size:10.5px;color:#94a3b8;">${escHtml(pack.buildTarget.apkName)}</span>
          </div>
          <div style="font-size:11.5px;color:#cbd5e1;margin-bottom:6px;"><strong>Status Draft:</strong> ${escHtml(pack.recommendedStatus)}</div>
          <ul style="margin:0 0 8px 16px;padding:0;font-size:11.5px;color:#e2e8f0;">
            ${pack.checklist.map((item) => `<li>${escHtml(item)}</li>`).join('')}
          </ul>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" id="btnDownloadPackJson" style="padding:6px 10px;border-radius:7px;border:none;background:#0284c7;color:#fff;font-weight:700;font-size:11px;cursor:pointer;">Download ${escHtml(pack.targetTier)} Manifest</button>
            <button type="button" id="btnApplyPackChecklist" style="padding:6px 10px;border-radius:7px;border:none;background:#10b981;color:#03120e;font-weight:700;font-size:11px;cursor:pointer;">Add Checklist to Commitments</button>
          </div>
        </div>
      `;
      previewEl.querySelector('#btnDownloadPackJson')?.addEventListener('click', () => {
        triggerJsonDownload(`nexchat-${pack.targetTier.toLowerCase()}-manifest.json`, pack);
      });
      previewEl.querySelector('#btnApplyPackChecklist')?.addEventListener('click', () => {
        const arr = loadJsonStore(COMMITMENTS_KEY, []);
        const existingSet = new Set(arr.map((x) => x.text));
        let count = 0;
        for (const step of pack.checklist) {
          if (!existingSet.has(step)) {
            arr.unshift({ text: step, done: false, createdAt: Date.now() });
            count++;
          }
        }
        saveJsonStore(COMMITMENTS_KEY, arr.slice(0, 40));
        window.showNotif?.(count ? `Logged ${count} generated task(s) cleanly.` : 'Tasks already present in Commitments.', 'success', 2200);
      });
    }
    renderSavedPacks();
    window.showNotif?.(`Generated ${pack.targetTier} pack & applied runtime tuning (${focusMinutes}m / ${gyroStrength}px).`, 'success', 2500);
  });

  if (initialTab === 'analysis') renderAnalysisSnapshot();
  if (initialTab === 'generator') renderSavedPacks();
}

export function initNexEditionGyroEngine() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  if (!window.__nexSessionStartMs) window.__nexSessionStartMs = Date.now();

  const profile = detectNexEditionProfile();
  const root = document.documentElement;
  root.dataset.nexEdition = profile.edition;
  root.dataset.nexEditionLevel = String(profile.level);

  const customCfg = loadJsonStore(CUSTOM_CONFIG_KEY, null);
  if (customCfg && typeof customCfg.gyroParallaxStrength === 'number') {
    window.__NEX_GYRO_MAX_SHIFT__ = customCfg.gyroParallaxStrength;
  }

  const badgeHost = document.querySelector('.sidebar-header .header-title, .brand-logo-text, #nexEditionBadgeSlot');
  if (badgeHost && profile.level >= 2 && !document.getElementById('nexEditionRuntimePill')) {
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.id = 'nexEditionRuntimePill';
    const isSuper = profile.level >= 3;
    const baseLabel = isSuper ? 'SUPER HUB' : 'ULTRA HUB';
    pill.dataset.baseLabel = baseLabel;
    pill.textContent = baseLabel;
    updatePillDndAppearance(pill, localStorage.getItem(ULTRA_DND_KEY) === '1');
    pill.title = isSuper
      ? 'Open NEXCHAT Super Vault, Reminders, Expenses, ICE QR, Analysis & Generator'
      : 'Open NEXCHAT Ultra Safety, Habits, Privacy Curtain, Analysis & Generator';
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
      openEditionEverydayHub(profile, 'tools');
    });
    badgeHost.appendChild(pill);
  }

  window.openNexEditionHub = (initialTab = 'tools') => openEditionEverydayHub(profile, initialTab);
  window.requestNexPersonalizedAnalysis = () => openEditionEverydayHub(profile, 'analysis');
  window.generateNexEditionPack = () => openEditionEverydayHub(profile, 'generator');
  window.getNexEditionComparison = getEditionTierComparison;
  window.toggleNexPrivacyCurtain = activatePrivacyCurtain;

  if (!profile.gyroEnabled) return profile;

  if (!window.__nexPrivacyHotkeyBound) {
    window.__nexPrivacyHotkeyBound = true;
    window.addEventListener('keydown', (ev) => {
      if (ev.ctrlKey && ev.shiftKey && String(ev.key).toLowerCase() === 'l') {
        ev.preventDefault();
        activatePrivacyCurtain();
      }
    });
  }

  if (!window.__nexFocusBreakInterval) {
    let nudgedThisLimit = false;
    window.__nexFocusBreakInterval = setInterval(() => {
      if (document.hidden) return;
      const limitMins = Number(localStorage.getItem(FOCUS_LIMIT_MIN_KEY) || 45) || 45;
      const elapsedMins = (Date.now() - window.__nexSessionStartMs) / 60000;
      if (elapsedMins >= limitMins && !nudgedThisLimit) {
        nudgedThisLimit = true;
        window.showNotif?.(`Wellness Break (${limitMins}m reached): Rest your eyes & stretch.`, 'info', 5000);
      }
      const checkIn = loadJsonStore(CHECKIN_STATE_KEY, null);
      if (checkIn && checkIn.active && !checkIn.notified && Date.now() >= Number(checkIn.deadlineMs || 0)) {
        checkIn.notified = true;
        saveJsonStore(CHECKIN_STATE_KEY, checkIn);
        window.showNotif?.(`Safe-Walk Check-In due (${checkIn.label || 'Trip'}): Confirm I'm Safe or send SOS.`, 'warning', 7000);
      }
      if (profile.superPrivileges) {
        const now = new Date();
        const today = getTodayIsoDate();
        const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
        const rems = loadSuperReminders();
        let touched = false;
        for (const r of rems) {
          if (r.doneDate !== today && r.notifiedDate !== today && r.timeHHMM <= hhmm) {
            r.notifiedDate = today;
            touched = true;
            window.showNotif?.(`Super Daily Reminder (${r.timeHHMM}): ${r.title}`, 'info', 5500);
          }
        }
        if (touched) saveJsonStore('nex_super_reminders_v1', rems);
      }
    }, 60000);
  }

  let smoothBeta = 0;
  let smoothGamma = 0;
  let lastAppliedX = 0;
  let lastAppliedY = 0;
  let lastShielded = false;
  let rafId = 0;

  const sidebarHeader = document.querySelector('.sidebar-header');
  const detailHeader = document.querySelector('.chat-detail-header');
  const prefersReduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const applyParallaxDirect = () => {
    rafId = 0;
    if (document.hidden || prefersReduced || document.body.classList.contains('nex-low-end')) return;
    const fallbackMax = profile.superPrivileges ? 6 : 4;
    const maxShift = typeof window.__NEX_GYRO_MAX_SHIFT__ === 'number'
      ? Math.max(0, Math.min(8, window.__NEX_GYRO_MAX_SHIFT__))
      : fallbackMax;
    if (maxShift === 0) return;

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

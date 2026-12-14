/**
 * NEXCHAT Personalized Analytics, Everyday Accountability & Dynamic Edition Generator
 * - Computes zero-lag (<5ms) on-device behavioral, security, habit, and accountability analysis.
 * - Supports optional AI Deep Personalized Briefs via /api/chat with deterministic offline fallback.
 * - Provides Ultra (Habits, Privacy Curtain, Break/SOS, Safe-Walk) and Super-exclusive stores
 *   (Daily Expense Ledger, Recurring Reminders, Quick Reply Injector, Ephemeral Scratchpad,
 *    Offline Emergency ICE QR Code).
 * - Zero idle timers, zero background polling, strictly zero Unicode emojis.
 */

export const COMMITMENTS_KEY = 'nex_super_commitments_v1';
export const ICE_CARD_KEY = 'nex_super_ice_card_v1';
export const QUICK_NOTES_KEY = 'nex_super_daily_notes_v1';
export const FOCUS_LIMIT_MIN_KEY = 'nex_ultra_focus_limit_min';
export const GENERATED_PACKS_KEY = 'nex_generated_edition_packs_v1';
export const CUSTOM_CONFIG_KEY = 'nex_edition_custom_config_v1';
export const CHECKIN_STATE_KEY = 'nex_ultra_checkin_v1';
export const ULTRA_HABITS_KEY = 'nex_ultra_habits_v1';
export const ULTRA_DND_KEY = 'nex_ultra_dnd_mode_v1';
export const SUPER_EXPENSES_KEY = 'nex_super_expenses_v1';
export const SUPER_REMINDERS_KEY = 'nex_super_reminders_v1';
export const SUPER_TEMPLATES_KEY = 'nex_super_quick_templates_v1';

const DEFAULT_QUICK_REPLIES = [
  'On my way now — ETA 10 minutes.',
  'Received with thanks, reviewing shortly.',
  'In a focus sprint right now; urgent calls only.',
  'Running 5 minutes behind schedule — will update soon.'
];

export function escHtmlSafe(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function loadJsonLocal(key, fallback) {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || 'null');
    return parsed ?? fallback;
  } catch (_) {
    return fallback;
  }
}

export function saveJsonLocal(key, val) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch (_) {}
}

export function getTodayIsoDate() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function resolveCurrentUid() {
  try {
    return (
      window.myUID ||
      window.auth?.currentUser?.uid ||
      window.currentUser?.uid ||
      localStorage.getItem('myUID') ||
      ''
    );
  } catch (_) {
    return '';
  }
}

/**
 * Tier differentiation catalog shared cleanly across UI and manifests.
 */
export function getEditionTierComparison() {
  return [
    {
      tier: 'MAIN',
      level: 1,
      subtitle: 'Core Encrypted Messaging',
      features: [
        'E2EE chats, groups, Global Drop, ChronEX AI',
        'Email OTP badge verification & GitHub Forge developer badge',
        'Strict 1-account-per-IP signup guard & Firestore security rules'
      ]
    },
    {
      tier: 'ULTRA',
      level: 2,
      subtitle: 'Safety, Focus & Gyro Shield',
      features: [
        'Zero-lag GPU hardware gyroscope parallax (4px) + face-down flip privacy lock',
        'Instant Privacy Screen Curtain (Ctrl+Shift+L) & Focus/DND mode badge',
        'Wellness Break Timer, Hydration/Stretch/Sprint tracker, 1-Tap SOS & Safe-Walk countdown',
        'On-device Personalized Analysis + Ultra Routine Pack Generator'
      ]
    },
    {
      tier: 'SUPER',
      level: 3,
      subtitle: 'Flagship Daily Command Vault',
      features: [
        'All Main & Ultra features + 3D Gyro Overdrive (6px–8px)',
        'Accountable Commitments Log & Daily Recurring Meds/Bills/Call Reminders',
        'Personal Daily Expense Ledger + Bill Splitter + CSV Export',
        'Offline Emergency ICE Medical Card with Scannable Offline QR Pass',
        '1-Tap Chat Quick-Reply Composer + Zero-Trace 45s Ephemeral Scratchpad',
        'Full 3-step Super Assistant, Checklist & Edition Manifest Generator'
      ]
    }
  ];
}

// ============================================================================
// ULTRA HABITS (Level 2+)
// ============================================================================
export function getTodayUltraHabits() {
  const today = getTodayIsoDate();
  const stored = loadJsonLocal(ULTRA_HABITS_KEY, null);
  if (stored && stored.date === today) {
    return {
      date: today,
      water: Number(stored.water || 0),
      stretch: Number(stored.stretch || 0),
      sprint: Number(stored.sprint || 0)
    };
  }
  const fresh = { date: today, water: 0, stretch: 0, sprint: 0 };
  saveJsonLocal(ULTRA_HABITS_KEY, fresh);
  return fresh;
}

export function incrementUltraHabit(field) {
  if (!['water', 'stretch', 'sprint'].includes(field)) return getTodayUltraHabits();
  const current = getTodayUltraHabits();
  current[field] = Math.min(99, Number(current[field] || 0) + 1);
  saveJsonLocal(ULTRA_HABITS_KEY, current);
  return current;
}

// ============================================================================
// SUPER EXPENSE LEDGER (Level 3)
// ============================================================================
export function loadSuperExpenses() {
  const arr = loadJsonLocal(SUPER_EXPENSES_KEY, []);
  return Array.isArray(arr) ? arr : [];
}

export function addSuperExpense({ title, amount, category }) {
  const cleanTitle = String(title || '').trim().slice(0, 60);
  const val = Number(amount);
  if (!cleanTitle || !(val > 0)) return null;
  const entry = {
    id: `exp_${Date.now().toString(36)}`,
    title: cleanTitle,
    amount: Math.round(val * 100) / 100,
    category: String(category || 'General'),
    date: getTodayIsoDate(),
    createdAt: Date.now()
  };
  const next = [entry, ...loadSuperExpenses()].slice(0, 80);
  saveJsonLocal(SUPER_EXPENSES_KEY, next);
  return next;
}

export function removeSuperExpense(id) {
  const next = loadSuperExpenses().filter((e) => e.id !== id);
  saveJsonLocal(SUPER_EXPENSES_KEY, next);
  return next;
}

// ============================================================================
// SUPER DAILY RECURRING REMINDERS (Level 3)
// ============================================================================
export function loadSuperReminders() {
  const arr = loadJsonLocal(SUPER_REMINDERS_KEY, []);
  return Array.isArray(arr) ? arr : [];
}

export function addSuperReminder({ title, timeHHMM }) {
  const cleanTitle = String(title || '').trim().slice(0, 80);
  if (!cleanTitle) return null;
  const cleanTime = /^\d{2}:\d{2}$/.test(String(timeHHMM || '')) ? String(timeHHMM) : '09:00';
  const entry = {
    id: `rem_${Date.now().toString(36)}`,
    title: cleanTitle,
    timeHHMM: cleanTime,
    doneDate: '',
    notifiedDate: '',
    createdAt: Date.now()
  };
  const next = [entry, ...loadSuperReminders()].slice(0, 30);
  saveJsonLocal(SUPER_REMINDERS_KEY, next);
  return next;
}

export function toggleSuperReminderToday(id) {
  const today = getTodayIsoDate();
  const next = loadSuperReminders().map((r) => {
    if (r.id !== id) return r;
    return { ...r, doneDate: r.doneDate === today ? '' : today };
  });
  saveJsonLocal(SUPER_REMINDERS_KEY, next);
  return next;
}

export function removeSuperReminder(id) {
  const next = loadSuperReminders().filter((r) => r.id !== id);
  saveJsonLocal(SUPER_REMINDERS_KEY, next);
  return next;
}

// ============================================================================
// SUPER QUICK REPLY TEMPLATES & COMPOSER INJECTOR (Level 3)
// ============================================================================
export function loadSuperQuickReplies() {
  const arr = loadJsonLocal(SUPER_TEMPLATES_KEY, null);
  return Array.isArray(arr) && arr.length ? arr : DEFAULT_QUICK_REPLIES.slice();
}

export function addSuperQuickReply(text) {
  const clean = String(text || '').trim().slice(0, 140);
  if (!clean) return loadSuperQuickReplies();
  const existing = loadSuperQuickReplies().filter((t) => t !== clean);
  const next = [clean, ...existing].slice(0, 12);
  saveJsonLocal(SUPER_TEMPLATES_KEY, next);
  return next;
}

export function injectTextIntoActiveChatOrClipboard(text) {
  const clean = String(text || '');
  if (!clean) return 'empty';
  try {
    const input = document.getElementById('message-input');
    if (input) {
      input.value = clean;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
      return 'composer';
    }
  } catch (_) {}
  try {
    navigator.clipboard?.writeText(clean).catch(() => {});
  } catch (_) {}
  return 'clipboard';
}

// ============================================================================
// OFFLINE EMERGENCY ICE QR PASS GENERATOR (Level 3)
// ============================================================================
export async function generateIceQrDataUrl(iceData) {
  const safe = iceData || {};
  const payload = [
    'NEXCHAT EMERGENCY ICE PASS',
    `Contact: ${String(safe.contact || 'Not set').trim()}`,
    `Blood Type: ${String(safe.bloodGroup || 'Unknown').trim()}`,
    `Notes: ${String(safe.notes || 'None').trim()}`
  ].join('\n');
  const qrMod = await import('qrcode/lib/browser.js');
  const QRCode = qrMod.default || qrMod;
  const svg = await QRCode.toString(payload, {
    type: 'svg',
    width: 196,
    margin: 1,
    color: { dark: '#0f172a', light: '#ffffff' }
  });
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/**
 * Compute personalized on-device snapshot in <5ms with zero DOM side-effects.
 */
export function computePersonalizedAnalysis(profile) {
  const uid = resolveCurrentUid();
  const today = getTodayIsoDate();
  const chats = uid ? loadJsonLocal(`nex_local_chats_${uid}`, []) : [];
  const streaks = loadJsonLocal('nex_streaks_data', {});
  const commitments = loadJsonLocal(COMMITMENTS_KEY, []);
  const expenses = loadSuperExpenses();
  const reminders = loadSuperReminders();
  const habits = getTodayUltraHabits();
  const iceData = loadJsonLocal(ICE_CARD_KEY, { contact: '', bloodGroup: '', notes: '' });
  const dailyNotes = String(localStorage.getItem(QUICK_NOTES_KEY) || '');
  const focusLimit = Math.max(10, Math.min(240, Number(localStorage.getItem(FOCUS_LIMIT_MIN_KEY) || 45) || 45));
  const sessionMins = Math.max(1, Math.round((Date.now() - (window.__nexSessionStartMs || Date.now())) / 60000));

  let groupCount = 0;
  let directCount = 0;
  let unreadCount = 0;
  for (const chat of Array.isArray(chats) ? chats : []) {
    if (!chat) continue;
    if (chat.type === 'group' || chat.isGroup) groupCount++;
    else if (chat.uid !== 'chronex-ai') directCount++;
    if (Number(chat.unreadCount || 0) > 0) unreadCount += Number(chat.unreadCount || 0);
  }

  let activeStreakPeak = 0;
  for (const k of Object.keys(streaks || {})) {
    const sc = Number(streaks[k]?.count || 0);
    if (sc > activeStreakPeak) activeStreakPeak = sc;
  }

  const totalCommitments = Array.isArray(commitments) ? commitments.length : 0;
  let doneCommitments = 0;
  let overdueCommitments = 0;
  const cutoffMs = Date.now() - 24 * 60 * 60 * 1000;
  for (const c of Array.isArray(commitments) ? commitments : []) {
    if (c?.done) doneCommitments++;
    else if (c?.createdAt && Number(c.createdAt) < cutoffMs) overdueCommitments++;
  }
  const openCommitments = Math.max(0, totalCommitments - doneCommitments);
  const completionPct = totalCommitments > 0 ? Math.round((doneCommitments / totalCommitments) * 100) : 100;

  let todaySpend = 0;
  for (const exp of expenses) {
    if (exp?.date === today) todaySpend += Number(exp.amount || 0);
  }
  const dueRemindersOpen = reminders.filter((r) => r.doneDate !== today).length;

  const userData = window.currentUserData || {};
  const emailVerified = Boolean(userData.emailVerified || window.auth?.currentUser?.emailVerified);
  const devForgeVerified = String(userData.badgeType || userData.badge || '').includes('DEV') || Boolean(userData.devForgeVerified);
  const iceReady = Boolean(iceData.contact && iceData.contact.trim());
  const checkInState = loadJsonLocal(CHECKIN_STATE_KEY, { active: false, deadlineMs: 0, label: '' });

  let score = 40;
  if (emailVerified) score += 15;
  if (devForgeVerified) score += 5;
  if (iceReady) score += 10;
  if (sessionMins <= focusLimit) score += 8;
  if (habits.water + habits.stretch + habits.sprint >= 2) score += 7;
  if (totalCommitments > 0) score += Math.round((completionPct / 100) * 15);
  else if (dailyNotes.trim().length > 0) score += 8;
  score = Math.max(10, Math.min(100, score));

  let persona = 'Balanced Communicator';
  if (devForgeVerified && totalCommitments > 0) {
    persona = 'Accountable Builder';
  } else if (groupCount >= 3 && directCount >= 3) {
    persona = 'Active Community Coordinator';
  } else if (!emailVerified) {
    persona = 'Unverified Guest Profile';
  } else if (iceReady && sessionMins <= focusLimit) {
    persona = 'Mindful Safety Operator';
  }

  const insights = [];
  if (!emailVerified) {
    insights.push({
      severity: 'warn',
      title: 'Complete Email Verification',
      detail: 'Unverified profiles trigger newcomer caution banners. Verify in Settings for your green badge.',
      actionText: 'Verify email ownership in NEXCHAT Settings'
    });
  }
  if (!iceReady) {
    insights.push({
      severity: 'warn',
      title: 'Offline Emergency ICE Card Empty',
      detail: 'Add a trusted contact so SOS alerts and scannable Offline QR medical cards work immediately.',
      actionText: 'Configure Emergency ICE contact in Super Vault'
    });
  }
  if (overdueCommitments > 0) {
    insights.push({
      severity: 'info',
      title: `${overdueCommitments} Commitment(s) Over 24h Open`,
      detail: `Completion rate is ${completionPct}% (${doneCommitments}/${totalCommitments}). Close or reschedule aging tasks.`,
      actionText: 'Review open commitments older than 24 hours'
    });
  }
  if (dueRemindersOpen > 0) {
    insights.push({
      severity: 'info',
      title: `${dueRemindersOpen} Daily Reminder(s) Pending Today`,
      detail: 'Mark your daily medications, bills, or family check-ins done in Super Vault.',
      actionText: `Complete ${dueRemindersOpen} pending daily reminder(s)`
    });
  }
  if (sessionMins >= focusLimit) {
    insights.push({
      severity: 'info',
      title: 'Wellness Break Threshold Reached',
      detail: `Current session is ${sessionMins}m against your ${focusLimit}m target. Log a stretch or water break.`,
      actionText: 'Step away for a 2-minute hydration and eye rest break'
    });
  }
  if (insights.length === 0) {
    insights.push({
      severity: 'ok',
      title: 'All Accountability & Safety Signals Healthy',
      detail: `Email verified, pacing healthy (${sessionMins}m/${focusLimit}m), and safety readiness active.`,
      actionText: 'Maintain current daily cadence and review active chats'
    });
  }

  return {
    generatedAt: Date.now(),
    edition: profile?.edition || 'MAIN',
    level: Number(profile?.level || 1),
    uid: uid || 'guest',
    persona,
    score,
    metrics: {
      totalChats: chats.length,
      directCount,
      groupCount,
      unreadCount,
      activeStreakPeak,
      totalCommitments,
      doneCommitments,
      openCommitments,
      overdueCommitments,
      completionPct,
      todaySpend: Math.round(todaySpend * 100) / 100,
      expenseCount: expenses.length,
      dueRemindersOpen,
      habitsCount: habits.water + habits.stretch + habits.sprint,
      sessionMins,
      focusLimit,
      emailVerified,
      devForgeVerified,
      iceReady,
      notesChars: dailyNotes.trim().length,
      checkInActive: Boolean(checkInState?.active && checkInState.deadlineMs > Date.now())
    },
    insights
  };
}

function buildDeterministicDeepBrief(snapshot, focusTopic, customPrompt) {
  const m = snapshot.metrics;
  const header = `Personalized ${snapshot.edition} Analysis (${snapshot.persona} — Score ${snapshot.score}/100)`;
  const lines = [
    header,
    `Focus Area: ${focusTopic}${customPrompt ? ` | Goal: ${customPrompt}` : ''}`,
    '',
    'Live Posture:',
    `- Conversations: ${m.directCount} direct, ${m.groupCount} groups (${m.unreadCount} unread), peak streak ${m.activeStreakPeak}d.`,
    `- Commitments & Daily Vault: ${m.doneCommitments}/${m.totalCommitments} done (${m.completionPct}%), ${m.dueRemindersOpen} reminders left today, today spend ${m.todaySpend.toFixed(2)}.`,
    `- Wellness & Trust: ${m.sessionMins}m/${m.focusLimit}m pacing, ${m.habitsCount} wellness actions today | Email ${m.emailVerified ? 'Verified' : 'Unverified'} | ICE ${m.iceReady ? 'Ready' : 'Missing'}.`,
    '',
    'Recommended Next Steps:'
  ];

  snapshot.insights.slice(0, 3).forEach((item, idx) => {
    lines.push(`${idx + 1}. ${item.title}: ${item.detail}`);
  });

  if (focusTopic.includes('Productivity')) {
    lines.push('4. Sprint Rule: Cap open commitments to 3 high-impact items before opening new group threads.');
  } else if (focusTopic.includes('Wellness')) {
    lines.push('4. Pacing Rule: Keep face-down Gyro Shield armed and log water/stretch actions after breaks.');
  } else if (focusTopic.includes('Safety')) {
    lines.push('4. Safety Rule: Generate your Offline Emergency ICE QR Card and arm Safe-Walk Check-In when traveling.');
  } else {
    lines.push('4. Cadence Rule: Use Super Quick Replies to batch responses and avoid constant context switching.');
  }
  return lines.join('\n');
}

async function getApiAuthHeaders() {
  const headers = { 'Content-Type': 'application/json' };
  try {
    const user = window.auth?.currentUser || window.currentUser || null;
    const token = await user?.getIdToken?.();
    if (token) headers.Authorization = `Bearer ${token}`;
  } catch (_) {}
  return headers;
}

export async function requestAiPersonalizedAnalysis(snapshot, focusTopic, customGoal) {
  const m = snapshot.metrics;
  const sanitizedPrompt =
    `Act as NEXCHAT Personal Analyst. Analyze this anonymized profile and return 4 concise, practical, bulleted recommendations with zero Unicode emojis:\n` +
    `- Edition: ${snapshot.edition} (Level ${snapshot.level})\n` +
    `- Persona: ${snapshot.persona}, Accountability Score: ${snapshot.score}/100\n` +
    `- Focus Topic: ${focusTopic}\n` +
    `- User Goal: ${customGoal || 'Balanced daily execution and safety'}\n` +
    `- Metrics: ${m.directCount} direct chats, ${m.groupCount} groups, ${m.doneCommitments}/${m.totalCommitments} tasks done (${m.overdueCommitments} overdue), ${m.dueRemindersOpen} open reminders, spend today ${m.todaySpend}, session ${m.sessionMins}m/${m.focusLimit}m, emailVerified=${m.emailVerified}, iceReady=${m.iceReady}.`;

  try {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { source: 'offline-engine', text: buildDeterministicDeepBrief(snapshot, focusTopic, customGoal) };
    }
    const headers = await getApiAuthHeaders();
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const tid = ctrl ? setTimeout(() => ctrl.abort(), 9000) : null;
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers,
      signal: ctrl?.signal,
      body: JSON.stringify({ prompt: sanitizedPrompt, message: sanitizedPrompt })
    });
    if (tid) clearTimeout(tid);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const text = String(data?.reply || data?.response || '').trim();
    if (!text || /Service Notice|unavailable/i.test(text)) {
      return { source: 'local-fallback', text: buildDeterministicDeepBrief(snapshot, focusTopic, customGoal) };
    }
    return { source: 'chronex-ai', text };
  } catch (_) {
    return { source: 'local-fallback', text: buildDeterministicDeepBrief(snapshot, focusTopic, customGoal) };
  }
}

export function generateDynamicEditionPack({ targetTier, goalCategory, customGoal, focusMinutes, gyroStrength }) {
  const tier = String(targetTier || 'SUPER').toUpperCase() === 'ULTRA' ? 'ULTRA' : 'SUPER';
  const cleanGoal = String(customGoal || '').trim() || goalCategory || 'Daily Accountability & Focus';
  const limitMin = Math.max(10, Math.min(240, Number(focusMinutes || 45) || 45));
  const gyro = Math.max(0, Math.min(8, Number(gyroStrength ?? (tier === 'SUPER' ? 6 : 4))));

  const templates = {
    'Productivity & Accountability': {
      botName: `${tier} Execution Coach`,
      statusLine: `Focused Sprint (${limitMin}m blocks) — replies batched after deep work.`,
      checklist: [
        `Lock distraction-free ${limitMin}m sprint with Gyro Shield armed`,
        `Clear top priority commitment for: ${cleanGoal}`,
        'Audit unread chats using Quick Reply templates in one batch'
      ]
    },
    'Study & Deep Work Sprint': {
      botName: `${tier} Study Mentor`,
      statusLine: `Deep Study Mode (${limitMin}m) — urgent pings only.`,
      checklist: [
        `Complete 1 uninterrupted ${limitMin}m study block on ${cleanGoal}`,
        'Capture key revision notes into Offline Daily Vault',
        'Log stretch + hydration check when wellness alert fires'
      ]
    },
    'Shared Expenses & Receipts': {
      botName: `${tier} Ledger Steward`,
      statusLine: 'Reconciling daily expenses and shared bills cleanly.',
      checklist: [
        `Log shared expenses and receipts in Ledger for: ${cleanGoal}`,
        'Split multi-person group bills with zero-rounding drift',
        'Export CSV ledger summary and post confirmation in thread'
      ]
    },
    'Family Safety & Check-In': {
      botName: `${tier} Guardian Sentinel`,
      statusLine: 'Safe-Walk & Family Check-In Monitor enabled.',
      checklist: [
        'Generate Offline Emergency ICE QR Pass and verify contact phone',
        `Arm Safe-Walk Check-In countdown for: ${cleanGoal}`,
        'Verify daily recurring safety & medication reminders'
      ]
    }
  };

  const base = templates[goalCategory] || templates['Productivity & Accountability'];
  const buildTarget = tier === 'SUPER'
    ? {
        flavor: 'superEdition',
        applicationId: 'com.nexchat.app.super',
        androidGradleTask: 'assembleSuperEditionDebug',
        apkName: 'NEXCHAT-Super-debug.apk',
        windowsExe: 'NEXCHAT_Super.exe'
      }
    : {
        flavor: 'ultra',
        applicationId: 'com.nexchat.app.ultra',
        androidGradleTask: 'assembleUltraDebug',
        apkName: 'NEXCHAT-Ultra-debug.apk',
        windowsExe: 'NEXCHAT_Ultra.exe'
      };

  const pack = {
    id: `pack_${Date.now().toString(36)}`,
    createdAt: Date.now(),
    targetTier: tier,
    level: tier === 'SUPER' ? 3 : 2,
    goalCategory: goalCategory || 'Productivity & Accountability',
    goal: cleanGoal,
    botName: base.botName,
    recommendedStatus: base.statusLine,
    checklist: tier === 'SUPER' ? base.checklist : base.checklist.slice(0, 2),
    runtimeConfig: {
      focusLimitMinutes: limitMin,
      gyroParallaxStrength: gyro,
      faceDownShieldEnabled: true,
      deadbandPx: 0.35
    },
    buildTarget,
    systemPrompt: `You are ${base.botName} running on NEXCHAT ${tier}. Keep advice practical, concise, accountable, and tailored to: ${cleanGoal}.`
  };

  const existing = loadJsonLocal(GENERATED_PACKS_KEY, []);
  const next = [pack, ...(Array.isArray(existing) ? existing : [])].slice(0, 12);
  saveJsonLocal(GENERATED_PACKS_KEY, next);
  return pack;
}

export function getSavedGeneratedPacks() {
  const list = loadJsonLocal(GENERATED_PACKS_KEY, []);
  return Array.isArray(list) ? list : [];
}

export function saveEditionRuntimeOverrides(cfg) {
  const safe = {
    focusLimitMinutes: Math.max(10, Math.min(240, Number(cfg?.focusLimitMinutes || 45) || 45)),
    gyroParallaxStrength: Math.max(0, Math.min(8, Number(cfg?.gyroParallaxStrength ?? 5))),
    updatedAt: Date.now()
  };
  localStorage.setItem(FOCUS_LIMIT_MIN_KEY, String(safe.focusLimitMinutes));
  saveJsonLocal(CUSTOM_CONFIG_KEY, safe);
  window.__NEX_GYRO_MAX_SHIFT__ = safe.gyroParallaxStrength;
  return safe;
}

export function triggerJsonDownload(filename, payloadObj) {
  try {
    const text = typeof payloadObj === 'string' ? payloadObj : JSON.stringify(payloadObj, null, 2);
    const blob = new Blob([text], { type: typeof payloadObj === 'string' ? 'text/plain;charset=utf-8' : 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch (_) {
    return false;
  }
}

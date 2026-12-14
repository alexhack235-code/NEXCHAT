/**
 * NEXCHAT Personalized Analytics & Dynamic Edition Generator
 * - Computes zero-lag (<5ms) on-device behavioral, security, and accountability analysis
 *   from UID-scoped local chat lists, streaks, focus limits, commitments, and safety cards.
 * - Supports optional AI Deep Personalized Briefs via /api/chat with offline deterministic fallback.
 * - Dynamically generates Ultra (Focus & Safety) and Super (Autonomous Assistant, Checklist,
 *   Manifest & Workflow) personalized packs with 1-click commit & export actions.
 * - Zero idle timers, zero background polling, strictly zero Unicode emojis.
 */

const COMMITMENTS_KEY = 'nex_super_commitments_v1';
const ICE_CARD_KEY = 'nex_super_ice_card_v1';
const QUICK_NOTES_KEY = 'nex_super_daily_notes_v1';
const FOCUS_LIMIT_MIN_KEY = 'nex_ultra_focus_limit_min';
const GENERATED_PACKS_KEY = 'nex_generated_edition_packs_v1';
const CUSTOM_CONFIG_KEY = 'nex_edition_custom_config_v1';
const CHECKIN_STATE_KEY = 'nex_ultra_checkin_v1';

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
 * Compute personalized on-device snapshot in <5ms with zero DOM side-effects.
 */
export function computePersonalizedAnalysis(profile) {
  const uid = resolveCurrentUid();
  const chats = uid ? loadJsonLocal(`nex_local_chats_${uid}`, []) : [];
  const streaks = loadJsonLocal('nex_streaks_data', {});
  const commitments = loadJsonLocal(COMMITMENTS_KEY, []);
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
    if (c?.done) {
      doneCommitments++;
    } else if (c?.createdAt && Number(c.createdAt) < cutoffMs) {
      overdueCommitments++;
    }
  }
  const openCommitments = Math.max(0, totalCommitments - doneCommitments);
  const completionPct = totalCommitments > 0 ? Math.round((doneCommitments / totalCommitments) * 100) : 100;

  const userData = window.currentUserData || {};
  const emailVerified = Boolean(userData.emailVerified || window.auth?.currentUser?.emailVerified);
  const devForgeVerified = String(userData.badgeType || userData.badge || '').includes('DEV') || Boolean(userData.devForgeVerified);
  const iceReady = Boolean(iceData.contact && iceData.contact.trim());
  const checkInState = loadJsonLocal(CHECKIN_STATE_KEY, { active: false, deadlineMs: 0, label: '' });

  // Compute balanced score (0-100)
  let score = 45;
  if (emailVerified) score += 15;
  if (devForgeVerified) score += 5;
  if (iceReady) score += 10;
  if (sessionMins <= focusLimit) score += 10;
  if (totalCommitments > 0) score += Math.round((completionPct / 100) * 15);
  else if (dailyNotes.trim().length > 0) score += 8;
  score = Math.max(10, Math.min(100, score));

  // Derive personalized persona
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
      detail: 'Add at least one trusted contact so SOS alerts and offline lock lookups work instantly.',
      actionText: 'Configure Emergency ICE contact in Safety & Tools'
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
  if (sessionMins >= focusLimit) {
    insights.push({
      severity: 'info',
      title: 'Wellness Break Threshold Reached',
      detail: `Current session is ${sessionMins}m against your ${focusLimit}m target. Take a 2-minute eye break.`,
      actionText: 'Step away for a 2-minute hydration and eye rest break'
    });
  }
  if (insights.length === 0) {
    insights.push({
      severity: 'ok',
      title: 'All Accountability & Safety Signals Healthy',
      detail: `Email verified, break limit balanced (${sessionMins}m/${focusLimit}m), and safety readiness configured.`,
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

/**
 * Builds deterministic personalized AI fallback if cloud LLM keys are unavailable or offline.
 */
function buildDeterministicDeepBrief(snapshot, focusTopic, customPrompt) {
  const m = snapshot.metrics;
  const header = `Personalized ${snapshot.edition} Analysis (${snapshot.persona} — Score ${snapshot.score}/100)`;
  const lines = [
    header,
    `Focus Area: ${focusTopic}${customPrompt ? ` | Goal: ${customPrompt}` : ''}`,
    '',
    'Live Posture:',
    `- Conversations: ${m.directCount} direct, ${m.groupCount} groups (${m.unreadCount} unread), peak streak ${m.activeStreakPeak}d.`,
    `- Commitments: ${m.doneCommitments}/${m.totalCommitments} completed (${m.completionPct}%), ${m.overdueCommitments} open >24h.`,
    `- Wellness & Trust: ${m.sessionMins}m/${m.focusLimit}m screen pacing | Email ${m.emailVerified ? 'Verified' : 'Unverified'} | ICE ${m.iceReady ? 'Ready' : 'Missing'}.`,
    '',
    'Recommended Next Steps:'
  ];

  snapshot.insights.slice(0, 3).forEach((item, idx) => {
    lines.push(`${idx + 1}. ${item.title}: ${item.detail}`);
  });

  if (focusTopic.includes('Productivity')) {
    lines.push('4. Sprint Rule: Cap open commitments to 3 high-impact items before opening new group threads.');
  } else if (focusTopic.includes('Wellness')) {
    lines.push('4. Pacing Rule: Keep face-down Gyro Shield active during deep-work blocks and honor break alerts.');
  } else if (focusTopic.includes('Safety')) {
    lines.push('4. Safety Rule: Verify your email badge and keep an active Safe-Walk Check-In when traveling.');
  } else {
    lines.push('4. Cadence Rule: Batch replies for unread threads twice per day instead of constant context-switching.');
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

/**
 * Requests an AI-personalized analysis using ONLY anonymized aggregated metrics + focus topic.
 */
export async function requestAiPersonalizedAnalysis(snapshot, focusTopic, customGoal) {
  const m = snapshot.metrics;
  const sanitizedPrompt =
    `Act as NEXCHAT Personal Analyst. Analyze this anonymized profile and return 4 concise, practical, bulleted recommendations with zero Unicode emojis:\n` +
    `- Edition: ${snapshot.edition} (Level ${snapshot.level})\n` +
    `- Persona: ${snapshot.persona}, Accountability Score: ${snapshot.score}/100\n` +
    `- Focus Topic: ${focusTopic}\n` +
    `- User Goal: ${customGoal || 'Balanced daily execution and safety'}\n` +
    `- Metrics: ${m.directCount} direct chats, ${m.groupCount} groups, ${m.doneCommitments}/${m.totalCommitments} commitments done (${m.overdueCommitments} overdue), session ${m.sessionMins}m vs ${m.focusLimit}m limit, emailVerified=${m.emailVerified}, iceReady=${m.iceReady}.`;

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

/**
 * Generates tailored Ultra or Super personalized bot / routine / edition configuration pack.
 */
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
        'Audit unread chats in one 10-minute batch window'
      ]
    },
    'Study & Deep Work Sprint': {
      botName: `${tier} Study Mentor`,
      statusLine: `Deep Study Mode (${limitMin}m) — urgent pings only.`,
      checklist: [
        `Complete 1 uninterrupted ${limitMin}m study block on ${cleanGoal}`,
        'Capture key revision notes into Offline Daily Vault',
        'Review break hydration check when wellness alert fires'
      ]
    },
    'Shared Expenses & Receipts': {
      botName: `${tier} Ledger Steward`,
      statusLine: 'Reconciling daily expenses and shared bills cleanly.',
      checklist: [
        `Log shared expenses and receipts for: ${cleanGoal}`,
        'Split multi-person group bills with zero-rounding drift',
        'Send accountability confirmation in group thread'
      ]
    },
    'Family Safety & Check-In': {
      botName: `${tier} Guardian Sentinel`,
      statusLine: 'Safe-Walk & Family Check-In Monitor enabled.',
      checklist: [
        'Verify trusted ICE contact and medical notes on Offline Card',
        `Arm Safe-Walk Check-In countdown for: ${cleanGoal}`,
        'Test 1-Tap SOS alert draft copy readiness'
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

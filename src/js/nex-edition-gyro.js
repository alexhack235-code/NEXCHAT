/**
 * NEXCHAT Multi-Edition Razor-Thin Runtime Engine & Zero-Lag Hardware Gyroscope
 * - Zero cold-start bloat: the Edition Hub modal, Personalized Analytics engine, and
 *   QR Code generator are code-split and dynamically imported ONLY when tapped.
 * - Low-End Guarantee: listens to `nex:low-end:change`, clears GPU parallax transforms,
 *   skips requestAnimationFrame scheduling, and throttles flip-shield checks to 220ms.
 * Strictly zero Unicode emojis.
 */

import { isLowEndMode } from './low-end-perf.js';

const CUSTOM_CONFIG_KEY = 'nex_edition_custom_config_v1';
const FOCUS_LIMIT_MIN_KEY = 'nex_ultra_focus_limit_min';
const CHECKIN_STATE_KEY = 'nex_ultra_checkin_v1';
const ULTRA_DND_KEY = 'nex_ultra_dnd_mode_v1';
const SUPER_REMINDERS_KEY = 'nex_super_reminders_v1';

function safeLoadJson(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || 'null');
    return v ?? fallback;
  } catch (_) {
    return fallback;
  }
}

function safeSaveJson(key, val) {
  try { localStorage.setItem(key, JSON.stringify(val)); } catch (_) {}
}

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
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

export async function openEditionEverydayHub(profile, initialTab = 'tools') {
  const activeProfile = profile || detectNexEditionProfile();
  if (!activeProfile || (activeProfile.level < 2 && initialTab === 'tools')) return;
  const mod = await import('./nex-edition-hub-modal.js');
  mod.renderEditionHubModal(activeProfile, initialTab);
}

export async function activatePrivacyCurtain() {
  const mod = await import('./nex-edition-hub-modal.js');
  mod.activatePrivacyCurtainModal();
}

export function initNexEditionGyroEngine() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  if (!window.__nexSessionStartMs) window.__nexSessionStartMs = Date.now();

  const profile = detectNexEditionProfile();
  const root = document.documentElement;
  root.dataset.nexEdition = profile.edition;
  root.dataset.nexEditionLevel = String(profile.level);

  const customCfg = safeLoadJson(CUSTOM_CONFIG_KEY, null);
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
    pill.textContent = localStorage.getItem(ULTRA_DND_KEY) === '1' ? `${baseLabel} DND` : baseLabel;
    pill.title = isSuper
      ? 'Open NEXCHAT Super Vault, Reminders, Expenses, ICE QR, Analysis & Generator'
      : 'Open NEXCHAT Ultra Safety, Habits, Privacy Curtain, Analysis & Generator';
    pill.style.cssText = [
      'display:inline-flex;align-items:center;margin-left:6px;padding:3px 8px;border-radius:999px;border:none;cursor:pointer;',
      'font-family:ui-monospace,monospace;font-size:9.5px;font-weight:800;letter-spacing:0.8px;',
      isSuper
        ? 'background:linear-gradient(135deg,#00ffd5,#a855f7);color:#040814;'
        : 'background:linear-gradient(135deg,#10b981,#06b6d4);color:#04120e;'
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
      const checkIn = safeLoadJson(CHECKIN_STATE_KEY, null);
      if (checkIn && checkIn.active && !checkIn.notified && Date.now() >= Number(checkIn.deadlineMs || 0)) {
        checkIn.notified = true;
        safeSaveJson(CHECKIN_STATE_KEY, checkIn);
        window.showNotif?.(`Safe-Walk Check-In due (${checkIn.label || 'Trip'}): Confirm I'm Safe or send SOS.`, 'warning', 7000);
      }
      if (profile.superPrivileges) {
        const now = new Date();
        const today = todayIso();
        const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
        const rems = safeLoadJson(SUPER_REMINDERS_KEY, []);
        let touched = false;
        for (const r of Array.isArray(rems) ? rems : []) {
          if (r.doneDate !== today && r.notifiedDate !== today && r.timeHHMM <= hhmm) {
            r.notifiedDate = today;
            touched = true;
            window.showNotif?.(`Super Daily Reminder (${r.timeHHMM}): ${r.title}`, 'info', 5500);
          }
        }
        if (touched) safeSaveJson(SUPER_REMINDERS_KEY, rems);
      }
    }, 60000);
  }

  let smoothBeta = 0;
  let smoothGamma = 0;
  let lastAppliedX = 0;
  let lastAppliedY = 0;
  let lastShielded = false;
  let lastLowEndTick = 0;
  let rafId = 0;
  let cachedLowEnd = isLowEndMode();

  const sidebarHeader = document.querySelector('.sidebar-header');
  const detailHeader = document.querySelector('.chat-detail-header');
  const prefersReduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const clearParallax = () => {
    if (rafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (sidebarHeader) sidebarHeader.style.transform = '';
    if (detailHeader) detailHeader.style.transform = '';
    lastAppliedX = 0;
    lastAppliedY = 0;
  };

  window.addEventListener('nex:low-end:change', (ev) => {
    cachedLowEnd = Boolean(ev?.detail?.active ?? isLowEndMode());
    if (cachedLowEnd) clearParallax();
  });

  const applyParallaxDirect = () => {
    rafId = 0;
    if (document.hidden || prefersReduced || cachedLowEnd) return;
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
    if (document.hidden || typeof ev.beta !== 'number') return;

    // On low-end devices: throttle sensor checks to 220ms, keep only flip privacy lock, zero rAF parallax
    if (cachedLowEnd || prefersReduced) {
      const now = Date.now();
      if (now - lastLowEndTick < 220) return;
      lastLowEndTick = now;
      const shouldShieldLow = ev.beta < -125 || ev.beta > 145;
      if (shouldShieldLow !== lastShielded) {
        lastShielded = shouldShieldLow;
        document.body.classList.toggle('nex-gyro-privacy-shield', shouldShieldLow);
      }
      return;
    }

    if (typeof ev.gamma !== 'number') return;
    smoothBeta = smoothBeta * 0.82 + ev.beta * 0.18;
    smoothGamma = smoothGamma * 0.82 + ev.gamma * 0.18;

    const shouldShield = ev.beta < -125 || ev.beta > 145;
    if (shouldShield !== lastShielded) {
      lastShielded = shouldShield;
      document.body.classList.toggle('nex-gyro-privacy-shield', shouldShield);
    }

    if (!rafId) {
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

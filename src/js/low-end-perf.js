/**
 * NEXCHAT Low-End Hardware Detection & Frame-Budget Runtime Helper
 * Detects budget 8-core Androids, Safari/WebKit (undefined deviceMemory),
 * <=4GB RAM devices, and sustained slow frames via rAF probe, toggling
 * `nex-low-end` on documentElement & body before first render.
 */

const STORAGE_LOW_END = 'nex_low_end_mode';
const STORAGE_LIQUID_GLASS = 'nex_liquid_glass_fx';
const STORAGE_GLASS_PRESET = 'nex_glass_preset';
const SESSION_PROBE_KEY = 'nex_low_end_probe_hit';

let _probeStarted = false;
let _lastTierState = { active: false, reason: 'init', glassActive: true, glassPreset: 'material' };

function safeGetLocal(key) {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch (_) {
    return null;
  }
}

function safeSetLocal(key, val) {
  try {
    if (typeof localStorage === 'undefined') return;
    if (val === null || val === undefined) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, String(val));
    }
  } catch (_) {}
}

function safeGetSession(key) {
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(key) : null;
  } catch (_) {
    return null;
  }
}

function safeSetSession(key, val) {
  try {
    if (typeof sessionStorage === 'undefined') return;
    if (val === null || val === undefined) {
      sessionStorage.removeItem(key);
    } else {
      sessionStorage.setItem(key, String(val));
    }
  } catch (_) {}
}

export function detectLowHardware(options = {}) {
  const ignoreUserPref = Boolean(options && options.ignoreUserPref);
  if (!ignoreUserPref) {
    const savedPref = safeGetLocal(STORAGE_LOW_END);
    if (savedPref === 'true') return { active: true, reason: 'user-pref' };
    if (savedPref === 'false') return { active: false, reason: 'user-pref' };
  }

  if (safeGetSession(SESSION_PROBE_KEY) === 'true') {
    return { active: true, reason: 'slow-frame-probe' };
  }

  if (typeof navigator === 'undefined') {
    return { active: false, reason: 'non-browser' };
  }

  const ua = String(navigator.userAgent || '');
  const mem = typeof navigator.deviceMemory === 'number' ? navigator.deviceMemory : null;
  const cores = typeof navigator.hardwareConcurrency === 'number' ? navigator.hardwareConcurrency : null;

  if (mem !== null && mem <= 4) {
    return { active: true, reason: 'low-memory' };
  }
  if (cores !== null && cores <= 4) {
    return { active: true, reason: 'low-cores' };
  }

  const isAndroid = /\bAndroid\b/i.test(ua);
  const isAppleTouch = /\b(iPhone|iPad|iPod)\b/i.test(ua);
  const isSafari = /\bSafari\b/i.test(ua) && !/\b(Chrome|Chromium|CriOS|FxiOS|Edg|OPR|Android)\b/i.test(ua);

  // Safari / iOS WebKit exposes no deviceMemory and has expensive backdrop-filter compositing
  if ((isSafari || isAppleTouch) && mem === null) {
    return { active: true, reason: 'safari-webkit' };
  }

  if (isAndroid) {
    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection || null;
    const eff = String(conn?.effectiveType || '').toLowerCase();
    if (conn?.saveData === true || eff === 'slow-2g' || eff === '2g' || eff === '3g') {
      return { active: true, reason: 'android-low-bandwidth' };
    }
    // 8-core budget Android WebViews / browsers where deviceMemory is hidden
    if (mem === null && (cores === null || cores <= 8)) {
      return { active: true, reason: 'android-budget-8core' };
    }
    const minDim = typeof screen !== 'undefined' ? Math.min(screen.width || 999, screen.height || 999) : 999;
    const dpr = typeof window !== 'undefined' ? (Number(window.devicePixelRatio) || 1) : 1;
    if ((cores === null || cores <= 8) && minDim <= 420 && dpr <= 2) {
      return { active: true, reason: 'android-budget-screen' };
    }
  }

  return { active: false, reason: 'high-end' };
}

export function applyLowEndTierClasses() {
  const detection = detectLowHardware();
  const savedGlass = safeGetLocal(STORAGE_LIQUID_GLASS);
  const glassPreset = safeGetLocal(STORAGE_GLASS_PRESET) || 'material';
  const lowEndActive = Boolean(detection.active);
  const glassActive = !lowEndActive && (savedGlass !== 'false');

  if (typeof document !== 'undefined') {
    if (document.documentElement) {
      document.documentElement.classList.toggle('nex-low-end', lowEndActive);
      document.documentElement.dataset.lowEndReason = detection.reason;
    }
    if (document.body) {
      document.body.classList.toggle('nex-low-end', lowEndActive);
      document.body.classList.toggle('nex-liquid-glass', glassActive);
      document.body.dataset.glassPreset = glassPreset;
      document.body.dataset.lowEndReason = detection.reason;
    }
  }

  const changed = _lastTierState.active !== lowEndActive || _lastTierState.reason !== detection.reason || _lastTierState.glassActive !== glassActive;
  _lastTierState = {
    active: lowEndActive,
    reason: detection.reason,
    glassActive,
    glassPreset
  };

  if (changed && typeof window !== 'undefined' && typeof CustomEvent === 'function') {
    try {
      window.dispatchEvent(new CustomEvent('nex:low-end:change', { detail: { ..._lastTierState } }));
    } catch (_) {}
  }

  return { ..._lastTierState, lowEndActive };
}

export function setLowEndPreference(enabled) {
  if (enabled === null || enabled === 'auto') {
    safeSetLocal(STORAGE_LOW_END, null);
    safeSetSession(SESSION_PROBE_KEY, null);
  } else {
    const flag = Boolean(enabled);
    safeSetLocal(STORAGE_LOW_END, flag ? 'true' : 'false');
    if (flag) {
      safeSetLocal(STORAGE_LIQUID_GLASS, 'false');
    } else {
      safeSetSession(SESSION_PROBE_KEY, null);
    }
  }
  return applyLowEndTierClasses();
}

export function isLowEndMode() {
  if (typeof document !== 'undefined') {
    if (document.body?.classList.contains('nex-low-end')) return true;
    if (document.documentElement?.classList.contains('nex-low-end')) return true;
  }
  return Boolean(_lastTierState.active);
}

export function rafThrottle(fn) {
  if (typeof fn !== 'function') return () => {};
  let rafId = 0;
  let lastArgs = null;
  let lastThis = null;

  const throttled = function (...args) {
    lastArgs = args;
    lastThis = this;
    if (rafId) return;
    if (typeof requestAnimationFrame !== 'function') {
      rafId = setTimeout(() => {
        rafId = 0;
        fn.apply(lastThis, lastArgs);
      }, 16);
      return;
    }
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      fn.apply(lastThis, lastArgs);
    });
  };

  throttled.cancel = () => {
    if (!rafId) return;
    if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
    else clearTimeout(rafId);
    rafId = 0;
  };

  return throttled;
}

export function debounceRaf(fn, waitMs = 40) {
  if (typeof fn !== 'function') return () => {};
  let timer = 0;
  let rafId = 0;
  let lastArgs = null;
  let lastThis = null;

  const run = () => {
    if (typeof requestAnimationFrame === 'function') {
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        fn.apply(lastThis, lastArgs);
      });
    } else {
      fn.apply(lastThis, lastArgs);
    }
  };

  const debounced = function (...args) {
    lastArgs = args;
    lastThis = this;
    if (timer) clearTimeout(timer);
    if (rafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    timer = setTimeout(() => {
      timer = 0;
      run();
    }, waitMs);
  };

  debounced.cancel = () => {
    if (timer) {
      clearTimeout(timer);
      timer = 0;
    }
    if (rafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };

  return debounced;
}

export function startSlowFrameProbe() {
  if (_probeStarted || typeof window === 'undefined' || typeof requestAnimationFrame !== 'function') return;
  if (safeGetLocal(STORAGE_LOW_END) !== null) return;
  if (isLowEndMode()) return;

  _probeStarted = true;
  const perfNow = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());

  const runProbe = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (safeGetLocal(STORAGE_LOW_END) !== null || isLowEndMode()) return;

    const deltas = [];
    let lastTs = 0;
    let frames = 0;
    const maxFrames = 14;

    const step = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const now = perfNow();
      if (lastTs > 0) {
        const dt = now - lastTs;
        // Ignore tab-switch or debugger pauses (>250ms)
        if (dt > 0 && dt < 250) {
          deltas.push(dt);
        }
      }
      lastTs = now;
      frames++;
      if (frames < maxFrames) {
        requestAnimationFrame(step);
        return;
      }
      if (deltas.length < 6) return;
      const sorted = [...deltas].sort((a, b) => a - b);
      const median = sorted[Math.floor(sorted.length / 2)];
      const slowCount = deltas.filter((d) => d > 42).length;
      if (median > 38 || slowCount >= 5) {
        safeSetSession(SESSION_PROBE_KEY, 'true');
        applyLowEndTierClasses();
      }
    };

    requestAnimationFrame(step);
  };

  setTimeout(runProbe, 1400);
}

// Apply synchronously on load (before first paint / before DOM renders)
const initialState = applyLowEndTierClasses();
if (typeof document !== 'undefined') {
  if (!document.body) {
    document.addEventListener('DOMContentLoaded', () => {
      applyLowEndTierClasses();
      startSlowFrameProbe();
    }, { once: true });
  } else {
    startSlowFrameProbe();
  }
}

const NexLowEndPerf = {
  detectLowHardware,
  applyLowEndTierClasses,
  setLowEndPreference,
  isLowEndMode,
  rafThrottle,
  debounceRaf,
  startSlowFrameProbe,
  getState: () => ({ ..._lastTierState }),
  initialState
};

if (typeof window !== 'undefined') {
  window.NexLowEndPerf = NexLowEndPerf;
}

export default NexLowEndPerf;

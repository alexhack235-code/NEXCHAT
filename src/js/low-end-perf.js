/**
 * NEXCHAT Low-End Hardware Detection & Centralized Default-Lightweight Runtime Helper
 * Defaults to lightweight performance mode (`nex-low-end`) out of the box when
 * `nex_low_end_mode` is unset (`null`), while supporting explicit user opt-out
 * (`nex_low_end_mode === 'false'`) and opt-in visual/heavy feature flags.
 */

const STORAGE_LOW_END = 'nex_low_end_mode';
const STORAGE_LIQUID_GLASS = 'nex_liquid_glass_fx';
const STORAGE_GLASS_PRESET = 'nex_glass_preset';
const STORAGE_MOTION_120HZ = 'nex_120hz_motion';
const STORAGE_ZERO_ANIMATIONS = 'nex_zero_animations';
const STORAGE_REDUCED_MOTION = 'nex_reduced_motion';
const STORAGE_SNOW = 'nex_christmas_snow_enabled';
const STORAGE_AUTOCORRECT = 'nex_autocorrect_enabled';
const STORAGE_HEAVY_SUITES = 'nex_heavy_suites_enabled';
const STORAGE_HEAVY_TELEMETRY = 'nex_heavy_telemetry_enabled';
const SESSION_PROBE_KEY = 'nex_low_end_probe_hit';

let _lastTierState = {
  active: true,
  fxLiteActive: true,
  motionReducedActive: false,
  cpuTier: 'low',
  reason: 'default-lightweight',
  glassActive: false,
  motion120Active: false,
  glassPreset: 'material'
};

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
    if (savedPref === 'false') return { active: false, reason: 'manual-off' };
    if (savedPref === 'true') return { active: true, reason: 'manual-on' };
  }

  // Centralized Default-Lightweight Contract: unset (`null`) => default-lightweight
  return { active: true, reason: 'default-lightweight' };
}

export function detectMotionReduced() {
  try {
    if (safeGetLocal(STORAGE_ZERO_ANIMATIONS) === 'true' || safeGetLocal(STORAGE_REDUCED_MOTION) === 'true') {
      return true;
    }
    if (typeof document !== 'undefined' && document.getElementById('chkZeroAnimations')?.checked) {
      return true;
    }
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return Boolean(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    }
  } catch (_) {}
  return false;
}

export function isFeatureOptedIn(storageKey) {
  return safeGetLocal(storageKey) === 'true';
}

export function syncPerformanceCheckboxes(state) {
  if (typeof document === 'undefined' || !state) return;
  try {
    const chkLow = document.getElementById('chkLowEndFastMode');
    if (chkLow && chkLow.checked !== Boolean(state.active)) {
      chkLow.checked = Boolean(state.active);
    }
    const chkGlass = document.getElementById('chkLiquidGlassFx');
    if (chkGlass && chkGlass.checked !== Boolean(state.glassActive)) {
      chkGlass.checked = Boolean(state.glassActive);
    }
    const chk120 = document.getElementById('chk120HzProMotion');
    if (chk120 && chk120.checked !== Boolean(state.motion120Active)) {
      chk120.checked = Boolean(state.motion120Active);
    }
    const chkZeroAnim = document.getElementById('chkZeroAnimations');
    if (chkZeroAnim && chkZeroAnim.checked !== Boolean(state.motionReducedActive)) {
      chkZeroAnim.checked = Boolean(state.motionReducedActive);
    }
    const selGlassPreset = document.getElementById('selLiquidGlassPreset');
    if (selGlassPreset && state.glassPreset && selGlassPreset.value !== state.glassPreset) {
      selGlassPreset.value = state.glassPreset;
    }
  } catch (_) {}
}

function bindSettingsCheckboxesFallback() {
  if (typeof document === 'undefined') return;
  const chkLow = document.getElementById('chkLowEndFastMode');
  if (chkLow && !chkLow.dataset.bound && !chkLow.dataset.perfFallbackBound) {
    chkLow.dataset.perfFallbackBound = 'true';
    chkLow.addEventListener('change', () => {
      if (chkLow.dataset.bound) return;
      setLowEndPreference(chkLow.checked);
    });
  }
  const chkGlass = document.getElementById('chkLiquidGlassFx');
  if (chkGlass && !chkGlass.dataset.bound && !chkGlass.dataset.perfFallbackBound) {
    chkGlass.dataset.perfFallbackBound = 'true';
    chkGlass.addEventListener('change', () => {
      if (chkGlass.dataset.bound) return;
      const enabled = Boolean(chkGlass.checked);
      safeSetLocal(STORAGE_LIQUID_GLASS, enabled ? 'true' : 'false');
      if (enabled) {
        setLowEndPreference(false);
      } else {
        applyLowEndTierClasses();
      }
    });
  }
  const chk120 = document.getElementById('chk120HzProMotion');
  if (chk120 && !chk120.dataset.bound && !chk120.dataset.perfFallbackBound) {
    chk120.dataset.perfFallbackBound = 'true';
    chk120.addEventListener('change', () => {
      if (chk120.dataset.bound) return;
      const enabled = Boolean(chk120.checked);
      safeSetLocal(STORAGE_MOTION_120HZ, enabled ? 'true' : 'false');
      if (enabled) {
        setLowEndPreference(false);
      } else {
        applyLowEndTierClasses();
      }
    });
  }
  const chkZeroAnim = document.getElementById('chkZeroAnimations');
  if (chkZeroAnim && !chkZeroAnim.dataset.bound && !chkZeroAnim.dataset.perfFallbackBound) {
    chkZeroAnim.dataset.perfFallbackBound = 'true';
    chkZeroAnim.addEventListener('change', () => {
      if (chkZeroAnim.dataset.bound) return;
      setZeroAnimationsPreference(chkZeroAnim.checked);
    });
  }
}

export function applyLowEndTierClasses() {
  const detection = detectLowHardware();
  const glassPreset = safeGetLocal(STORAGE_GLASS_PRESET) || 'material';
  const lowEndActive = Boolean(detection.active);
  const fxLiteActive = lowEndActive;
  const motionReducedActive = detectMotionReduced();
  const cpuProfileTier = (typeof window !== 'undefined' && window.__NEX_CPU_PROFILE?.tier) || null;
  const cpuTier = cpuProfileTier || (lowEndActive ? 'low' : 'flagship');
  // Opt-in only: require explicit 'true' AND !lowEndActive
  const glassActive = !lowEndActive && (safeGetLocal(STORAGE_LIQUID_GLASS) === 'true');
  const motion120Active = !lowEndActive && !motionReducedActive && (safeGetLocal(STORAGE_MOTION_120HZ) === 'true');

  if (typeof document !== 'undefined') {
    if (document.documentElement) {
      document.documentElement.classList.toggle('nex-low-end', lowEndActive);
      document.documentElement.classList.toggle('nex-fx-lite', fxLiteActive);
      document.documentElement.classList.toggle('nex-motion-reduced', motionReducedActive);
      document.documentElement.dataset.lowEndReason = detection.reason;
    }
    if (document.body) {
      document.body.classList.toggle('nex-low-end', lowEndActive);
      document.body.classList.toggle('nex-fx-lite', fxLiteActive);
      document.body.classList.toggle('nex-motion-reduced', motionReducedActive);
      document.body.classList.toggle('nex-liquid-glass', glassActive);
      document.body.classList.toggle('motion-120hz', motion120Active);
      document.body.dataset.glassPreset = glassPreset;
      document.body.dataset.lowEndReason = detection.reason;
    }
  }

  const changed =
    _lastTierState.active !== lowEndActive ||
    _lastTierState.fxLiteActive !== fxLiteActive ||
    _lastTierState.motionReducedActive !== motionReducedActive ||
    _lastTierState.cpuTier !== cpuTier ||
    _lastTierState.reason !== detection.reason ||
    _lastTierState.glassActive !== glassActive ||
    _lastTierState.motion120Active !== motion120Active;

  _lastTierState = {
    active: lowEndActive,
    fxLiteActive,
    motionReducedActive,
    cpuTier,
    reason: detection.reason,
    glassActive,
    motion120Active,
    glassPreset
  };

  if (typeof window !== 'undefined') {
    if (!window.__NEX_PREPAINT_STATE__ || typeof window.__NEX_PREPAINT_STATE__ !== 'object') {
      window.__NEX_PREPAINT_STATE__ = {};
    }
    window.__NEX_PREPAINT_STATE__.isLowEnd = lowEndActive;
    window.__NEX_PREPAINT_STATE__.fxLiteActive = fxLiteActive;
    window.__NEX_PREPAINT_STATE__.motionReducedActive = motionReducedActive;
    window.__NEX_PREPAINT_STATE__.cpuTier = cpuTier;
    window.__NEX_PREPAINT_STATE__.lowEndReason = detection.reason;
    window.__NEX_PREPAINT_STATE__.glassActive = glassActive;
    window.__NEX_PREPAINT_STATE__.motion120Active = motion120Active;
    window.__NEX_PREPAINT_STATE__.glassPreset = glassPreset;
  }

  syncPerformanceCheckboxes(_lastTierState);

  if (changed && typeof window !== 'undefined' && typeof CustomEvent === 'function') {
    try {
      window.dispatchEvent(new CustomEvent('nex:low-end:change', { detail: { ..._lastTierState } }));
    } catch (_) {}
  }

  return { ..._lastTierState, lowEndActive };
}

export function setZeroAnimationsPreference(enabled) {
  if (enabled === null || enabled === 'auto') {
    safeSetLocal(STORAGE_ZERO_ANIMATIONS, null);
    safeSetLocal(STORAGE_REDUCED_MOTION, null);
  } else {
    const flag = (enabled === 'off' || enabled === 'false') ? false : Boolean(enabled);
    safeSetLocal(STORAGE_ZERO_ANIMATIONS, flag ? 'true' : 'false');
    if (flag) {
      safeSetLocal(STORAGE_MOTION_120HZ, 'false');
    } else {
      safeSetLocal(STORAGE_REDUCED_MOTION, null);
    }
  }
  return applyLowEndTierClasses();
}

export function setLowEndPreference(enabled) {
  if (enabled === null || enabled === 'auto') {
    safeSetLocal(STORAGE_LOW_END, null);
    safeSetSession(SESSION_PROBE_KEY, null);
  } else {
    const flag = (enabled === 'off' || enabled === 'false') ? false : Boolean(enabled);
    safeSetLocal(STORAGE_LOW_END, flag ? 'true' : 'false');
    if (flag) {
      safeSetLocal(STORAGE_LIQUID_GLASS, 'false');
      safeSetLocal(STORAGE_MOTION_120HZ, 'false');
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

export function isFxLite() {
  if (typeof document !== 'undefined') {
    if (document.body?.classList.contains('nex-fx-lite')) return true;
    if (document.documentElement?.classList.contains('nex-fx-lite')) return true;
  }
  return Boolean(_lastTierState.fxLiteActive);
}

export function isMotionReduced() {
  if (typeof document !== 'undefined') {
    if (document.body?.classList.contains('nex-motion-reduced')) return true;
    if (document.documentElement?.classList.contains('nex-motion-reduced')) return true;
  }
  return Boolean(_lastTierState.motionReducedActive);
}

export function isSnowEnabled() {
  return !isLowEndMode() && safeGetLocal(STORAGE_SNOW) === 'true';
}

export function isAutocorrectEnabled() {
  return safeGetLocal(STORAGE_AUTOCORRECT) === 'true';
}

export function isHeavySuitesEnabled() {
  return safeGetLocal(STORAGE_HEAVY_SUITES) === 'true';
}

export function isHeavyTelemetryEnabled() {
  return safeGetLocal(STORAGE_HEAVY_TELEMETRY) === 'true';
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
  // No-op when lightweight mode is active (default) or user explicitly selected a tier.
  // Avoids boot rAF overhead and prevents mutating inconsistent flags.
  return false;
}

// Apply synchronously on load (before first paint / before DOM renders)
const initialState = applyLowEndTierClasses();
if (typeof window !== 'undefined') {
  try {
    const mq = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    if (mq) {
      const onMotionChange = () => applyLowEndTierClasses();
      if (typeof mq.addEventListener === 'function') mq.addEventListener('change', onMotionChange);
      else if (typeof mq.addListener === 'function') mq.addListener(onMotionChange);
    }
    window.addEventListener('nex:cpu-profile', () => applyLowEndTierClasses());
  } catch (_) {}
}
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading' || !document.body) {
    document.addEventListener('DOMContentLoaded', () => {
      applyLowEndTierClasses();
      bindSettingsCheckboxesFallback();
    }, { once: true });
  } else {
    bindSettingsCheckboxesFallback();
  }
}

const NexLowEndPerf = {
  detectLowHardware,
  detectMotionReduced,
  applyLowEndTierClasses,
  setLowEndPreference,
  setZeroAnimationsPreference,
  isLowEndMode,
  isFxLite,
  isMotionReduced,
  isFeatureOptedIn,
  isSnowEnabled,
  isAutocorrectEnabled,
  isHeavySuitesEnabled,
  isHeavyTelemetryEnabled,
  syncPerformanceCheckboxes,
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

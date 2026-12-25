/**
 * NEXCHAT Battery & Lifecycle Coordinator
 * Module: src/js/nex-battery-lifecycle.js
 *
 * Centralizes background sleep / foreground resume transitions across:
 *  - Capacitor @capacitor/app `appStateChange`
 *  - Standard Web `visibilitychange` / `pagehide`
 *  - Network `online` / `offline` transitions
 *  - GSAP / Lenis / idle AudioContext pause & resume
 *  - Shared IntersectionObserver for lazy voice-note waveform/metadata activation
 *
 * Zero external dependencies. Safe in both browser and Capacitor Android WebView.
 */

const _pauseCallbacks = new Set();
const _resumeCallbacks = new Set();
const _onlineCallbacks = new Set();
const _offlineCallbacks = new Set();
const _pausableIntervals = new Map();

let _initialized = false;
let _isBackgrounded = false;
let _backgroundedAt = 0;
let _pausedGsap = false;
let _pausedLenis = false;
let _voiceObserver = null;
const _voiceCallbackMap = new WeakMap();
let _capListenerBound = false;

function _hasActiveMediaPlayback() {
  try {
    const mediaEls = document.querySelectorAll('audio, video');
    for (let i = 0; i < mediaEls.length; i++) {
      const m = mediaEls[i];
      if (!m.paused && !m.ended && m.readyState > 0) return true;
    }
  } catch (_) {}
  return false;
}

function _pauseAnimationDrivers() {
  try {
    if (window.gsap && window.gsap.globalTimeline && typeof window.gsap.globalTimeline.paused === 'function') {
      if (!window.gsap.globalTimeline.paused()) {
        window.gsap.globalTimeline.pause();
        _pausedGsap = true;
      }
    }
  } catch (_) {}

  try {
    const lenisInst = window.lenis || window.__nexLenis || null;
    if (lenisInst && typeof lenisInst.stop === 'function') {
      lenisInst.stop();
      _pausedLenis = true;
    }
  } catch (_) {}

  try {
    if (!_hasActiveMediaPlayback() && typeof window.getAudioContext === 'function') {
      const ctx = window.getAudioContext();
      if (ctx && ctx.state === 'running' && typeof ctx.suspend === 'function') {
        ctx.suspend().catch(() => {});
      }
    }
  } catch (_) {}
}

function _resumeAnimationDrivers() {
  if (_pausedGsap) {
    _pausedGsap = false;
    try {
      window.gsap?.globalTimeline?.resume?.();
    } catch (_) {}
  }
  if (_pausedLenis) {
    _pausedLenis = false;
    try {
      const lenisInst = window.lenis || window.__nexLenis || null;
      if (lenisInst && typeof lenisInst.start === 'function') {
        lenisInst.start();
      }
    } catch (_) {}
  }
}

function _enterBackground(source) {
  if (_isBackgrounded) return;
  _isBackgrounded = true;
  _backgroundedAt = Date.now();

  try {
    document.documentElement?.classList.add('nex-app-backgrounded');
  } catch (_) {}

  _pauseAnimationDrivers();

  _pauseCallbacks.forEach((fn) => {
    try { fn({ source, at: _backgroundedAt }); } catch (_) {}
  });

  try {
    window.dispatchEvent(new CustomEvent('nex:app-background', {
      detail: { source, at: _backgroundedAt }
    }));
  } catch (_) {}
}

function _enterForeground(source) {
  if (!_isBackgrounded) return;
  const hiddenDurationMs = _backgroundedAt > 0 ? Math.max(0, Date.now() - _backgroundedAt) : 0;
  _isBackgrounded = false;
  _backgroundedAt = 0;

  try {
    document.documentElement?.classList.remove('nex-app-backgrounded');
  } catch (_) {}

  _resumeAnimationDrivers();

  const detail = {
    source,
    hiddenDurationMs,
    online: isOnline()
  };

  _resumeCallbacks.forEach((fn) => {
    try { fn(detail); } catch (_) {}
  });

  try {
    window.dispatchEvent(new CustomEvent('nex:app-foreground', { detail }));
  } catch (_) {}
}

function _bindCapacitorAppState() {
  if (_capListenerBound) return;
  const capApp = typeof window !== 'undefined' ? window.Capacitor?.Plugins?.App : null;
  if (!capApp || typeof capApp.addListener !== 'function') return;
  _capListenerBound = true;
  try {
    capApp.addListener('appStateChange', (state) => {
      if (state && state.isActive === false) {
        _enterBackground('capacitor');
      } else {
        _enterForeground('capacitor');
      }
    });
  } catch (_) {
    _capListenerBound = false;
  }
}

export function initNexBatteryLifecycle() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  if (_initialized) {
    _bindCapacitorAppState();
    return api;
  }
  _initialized = true;
  _isBackgrounded = Boolean(document.hidden || document.visibilityState === 'hidden');
  if (_isBackgrounded) {
    _backgroundedAt = Date.now();
    document.documentElement?.classList.add('nex-app-backgrounded');
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden || document.visibilityState === 'hidden') {
      _enterBackground('visibilitychange');
    } else {
      _enterForeground('visibilitychange');
    }
  }, { passive: true });

  window.addEventListener('pagehide', () => {
    _enterBackground('pagehide');
  }, { passive: true });

  window.addEventListener('pageshow', () => {
    if (!document.hidden && document.visibilityState !== 'hidden') {
      _enterForeground('pageshow');
    }
  }, { passive: true });

  window.addEventListener('online', () => {
    _onlineCallbacks.forEach((fn) => {
      try { fn(); } catch (_) {}
    });
  }, { passive: true });

  window.addEventListener('offline', () => {
    _offlineCallbacks.forEach((fn) => {
      try { fn(); } catch (_) {}
    });
  }, { passive: true });

  window.addEventListener('nex:power-policy', (ev) => {
    if (ev?.detail?.coolChargeMode) _pauseAnimationDrivers();
    else if (!_isBackgrounded) _resumeAnimationDrivers();
  }, { passive: true });

  _bindCapacitorAppState();
  // Retry once on DOMContentLoaded / load in case Capacitor bridge injects late
  if (!_capListenerBound) {
    window.addEventListener('DOMContentLoaded', _bindCapacitorAppState, { once: true });
    window.addEventListener('load', _bindCapacitorAppState, { once: true });
  }

  window.NexBatteryLifecycle = api;
  return api;
}

export function isBackgrounded() {
  if (typeof document !== 'undefined' && (document.hidden || document.visibilityState === 'hidden')) {
    return true;
  }
  return _isBackgrounded;
}

export function isOnline() {
  if (typeof navigator === 'undefined') return true;
  return navigator.onLine !== false;
}

export function onPause(fn) {
  if (typeof fn !== 'function') return () => {};
  _pauseCallbacks.add(fn);
  return () => _pauseCallbacks.delete(fn);
}

export function onResume(fn) {
  if (typeof fn !== 'function') return () => {};
  _resumeCallbacks.add(fn);
  return () => _resumeCallbacks.delete(fn);
}

export function onOnline(fn) {
  if (typeof fn !== 'function') return () => {};
  _onlineCallbacks.add(fn);
  return () => _onlineCallbacks.delete(fn);
}

export function onOffline(fn) {
  if (typeof fn !== 'function') return () => {};
  _offlineCallbacks.add(fn);
  return () => _offlineCallbacks.delete(fn);
}

export function registerPausableInterval(key, fn, intervalMs, opts = {}) {
  clearPausableInterval(key);
  const requiresOnline = Boolean(opts.requiresOnline);
  const handle = setInterval(() => {
    if (isBackgrounded()) return;
    if (requiresOnline && !isOnline()) return;
    try { fn(); } catch (_) {}
  }, intervalMs);
  _pausableIntervals.set(key, handle);
  return handle;
}

export function clearPausableInterval(key) {
  const existing = _pausableIntervals.get(key);
  if (existing != null) {
    clearInterval(existing);
    _pausableIntervals.delete(key);
  }
}

export function observeLazyVoiceCard(cardEl, onVisible) {
  if (!cardEl || typeof onVisible !== 'function') return;
  if (typeof IntersectionObserver !== 'function') {
    onVisible(cardEl);
    return;
  }
  if (!_voiceObserver) {
    _voiceObserver = new IntersectionObserver((entries) => {
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        if (!entry.isIntersecting) continue;
        const target = entry.target;
        _voiceObserver.unobserve(target);
        const cb = _voiceCallbackMap.get(target);
        if (cb) {
          _voiceCallbackMap.delete(target);
          try { cb(target); } catch (_) {}
        }
      }
    }, {
      rootMargin: '180px 0px 180px 0px',
      threshold: 0.01
    });
  }
  _voiceCallbackMap.set(cardEl, onVisible);
  _voiceObserver.observe(cardEl);
}

const api = {
  init: initNexBatteryLifecycle,
  isBackgrounded,
  isOnline,
  onPause,
  onResume,
  onOnline,
  onOffline,
  registerPausableInterval,
  clearPausableInterval,
  observeLazyVoiceCard
};

if (typeof window !== 'undefined') {
  window.NexBatteryLifecycle = api;
}

export default api;

/**
 * NEXIUM Engine FPS & Low-End Frame Pacer Plugin (`nexium-fps-boost`)
 * Attached via src/features/registry.js + NexPluginHost without adding code to chat.js/chat2.js.
 *
 * Optimizes perceived smoothness on budget devices by:
 *   1. Pre-warming nexium_physics.wasm after first paint so springs & virtual slicing run native WASM.
 *   2. Locking pointer hover/transitions + deferring passive MutationObserver sweeps during active fling scroll.
 *   3. Throttled native CPU priority boosts (-6) on Android/Desktop during active touch/scroll bursts.
 *   4. Idle-batching async image decode + lazy hints on dynamic list thumbnails.
 *   5. Measuring live rAF frame pacing and thermal adaptation via window.NexFpsEngine.
 */

import { ensureRustPhysicsReady, getEngineMode } from '../../js/nex-rust-physics.js';
import { boostNativeThreadPriority, getCpuHardwareProfile } from '../../js/nex-native-core.js';

const SCROLL_TARGETS = [
  '#contactList',
  '#messages-area',
  '#status-list',
  '#calls-list',
  '#globalDropContainer',
  '#globalDropThreadScrollable'
];

let _installed = false;
let _scrollReleaseTimer = 0;
let _lastNativeBoostAt = 0;
let _boostCalls = 0;
let _activeScrollEvents = 0;
let _imgHydrateScheduled = false;
let _droppedFrames = 0;
let _totalSamples = 0;
let _lastFps = 60;
let _probeRunning = false;
let _lastCpuTier = 'low';

function markActiveScroll() {
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  _activeScrollEvents++;
  if (typeof window !== 'undefined') {
    window.__nexActiveScrollUntil = now + 170;
  }
  if (typeof document !== 'undefined' && document.documentElement) {
    if (!document.documentElement.classList.contains('nex-active-scroll')) {
      document.documentElement.classList.add('nex-active-scroll');
    }
  }
  if (_scrollReleaseTimer) clearTimeout(_scrollReleaseTimer);
  _scrollReleaseTimer = setTimeout(() => {
    _scrollReleaseTimer = 0;
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.classList.remove('nex-active-scroll');
    }
    scheduleImageDecodePass();
  }, 150);

  if (now - _lastNativeBoostAt > 2000) {
    _lastNativeBoostAt = now;
    _boostCalls++;
    Promise.resolve(boostNativeThreadPriority(-6)).catch(() => {});
  }
}

function hydrateImagesForSmoothDecode() {
  _imgHydrateScheduled = false;
  if (typeof document === 'undefined') return;
  if (typeof window !== 'undefined' && typeof performance !== 'undefined' && window.__nexActiveScrollUntil > performance.now()) {
    return;
  }
  const imgs = document.querySelectorAll('#contactList img, #messages-area img, #status-list img, #calls-list img');
  for (let i = 0; i < imgs.length; i++) {
    const img = imgs[i];
    if (!img) continue;
    if (!img.decoding || img.decoding === 'auto') img.decoding = 'async';
    if (!img.getAttribute('loading')) img.setAttribute('loading', 'lazy');
  }
}

function scheduleImageDecodePass() {
  if (_imgHydrateScheduled || typeof window === 'undefined') return;
  _imgHydrateScheduled = true;
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(hydrateImagesForSmoothDecode, { timeout: 1200 });
  } else {
    setTimeout(hydrateImagesForSmoothDecode, 220);
  }
}

function bindScrollTargets() {
  if (typeof document === 'undefined') return 0;
  let bound = 0;
  for (let i = 0; i < SCROLL_TARGETS.length; i++) {
    const el = document.querySelector(SCROLL_TARGETS[i]);
    if (!el || el.dataset.nexFpsBound === 'true') continue;
    el.dataset.nexFpsBound = 'true';
    el.addEventListener('scroll', markActiveScroll, { passive: true });
    el.addEventListener('touchstart', markActiveScroll, { passive: true });
    el.addEventListener('wheel', markActiveScroll, { passive: true });
    bound++;
  }
  return bound;
}

export function sampleFrameWindow(sampleMs = 350) {
  if (typeof requestAnimationFrame !== 'function') {
    return Promise.resolve({ fps: 60, dropped: 0, samples: 0 });
  }
  if (_probeRunning) {
    return Promise.resolve({ fps: _lastFps, dropped: _droppedFrames, samples: _totalSamples });
  }
  _probeRunning = true;
  return new Promise((resolve) => {
    const start = performance.now();
    let prev = start;
    let frames = 0;
    let localDrops = 0;
    const step = (now) => {
      const dt = now - prev;
      prev = now;
      frames++;
      if (dt > 24 && frames > 1) {
        localDrops += Math.max(1, Math.round(dt / 16.67) - 1);
      }
      if (now - start >= sampleMs) {
        const elapsed = Math.max(1, now - start);
        _lastFps = Math.round(((frames * 1000) / elapsed) * 10) / 10;
        _droppedFrames += localDrops;
        _totalSamples += frames;
        _probeRunning = false;
        resolve({ fps: _lastFps, dropped: localDrops, samples: frames });
        return;
      }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

export async function init(host) {
  if (_installed) return;
  _installed = true;

  const bound = bindScrollTargets();
  scheduleImageDecodePass();

  await ensureRustPhysicsReady().catch(() => null);
  const cpu = await getCpuHardwareProfile().catch(() => null);
  if (cpu && cpu.tier) _lastCpuTier = cpu.tier;

  if (host && typeof host.on === 'function') {
    host.on('nav:change', () => {
      bindScrollTargets();
      scheduleImageDecodePass();
    });
    host.on('chat:open', () => {
      bindScrollTargets();
      markActiveScroll();
    });
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        Promise.resolve(boostNativeThreadPriority(0)).catch(() => {});
      } else {
        Promise.resolve(boostNativeThreadPriority(-4)).catch(() => {});
      }
    }, { passive: true });
  }

  if (typeof window !== 'undefined') {
    window.NexFpsEngine = {
      version: 1,
      markActiveScroll,
      bindScrollTargets,
      sampleFrameWindow,
      getMetrics() {
        return {
          installed: _installed,
          wasmEngine: getEngineMode(),
          cpuTier: _lastCpuTier,
          lowEndActive: Boolean(document.documentElement?.classList.contains('nex-low-end')),
          activeScroll: Boolean(document.documentElement?.classList.contains('nex-active-scroll')),
          activeScrollEvents: _activeScrollEvents,
          nativeBoostCalls: _boostCalls,
          lastFps: _lastFps,
          droppedFrames: _droppedFrames,
          boundTargets: bound
        };
      }
    };
  }
}

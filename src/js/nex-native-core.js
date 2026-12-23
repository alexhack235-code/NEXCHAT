/**
 * NEXCHAT Native Android Core & Web Fallback Bridge
 * Module: src/js/nex-native-core.js
 *
 * Bridges JavaScript to Android NDK JNI libraries:
 *   - libnexium_c_core.so (C + ARM64 NEON SIMD waveform peaks, /proc/self/statm telemetry, onTrimMemory)
 *   - libnexium_rust_android.so (Rust RFC 8439 ChaCha20-Poly1305 AEAD, SHA-256, native binary TTL journal)
 * Falls back transparently to Rust WASM (`NexRustPhysics`) + Web APIs when running in browsers.
 */

let _trimListenerBound = false;
let _capabilitiesPromise = null;

function getNativePlugin() {
  try {
    if (typeof window === 'undefined') return null;
    if (!window.Capacitor?.isNativePlatform?.()) return null;
    return window.Capacitor?.Plugins?.NexNativeCore || null;
  } catch (_) {
    return null;
  }
}

export async function getNativeCoreCapabilities() {
  if (_capabilitiesPromise) return _capabilitiesPromise;
  _capabilitiesPromise = (async () => {
    const plugin = getNativePlugin();
    if (!plugin || typeof plugin.getCapabilities !== 'function') {
      return {
        ready: false,
        platform: 'web',
        wasmEngine: typeof window !== 'undefined' ? (window.__NEX_RUST_PHYSICS_ENGINE || 'js-fallback') : 'node'
      };
    }
    try {
      return await plugin.getCapabilities();
    } catch (err) {
      return { ready: false, error: err?.message || 'Unknown error' };
    }
  })();
  return _capabilitiesPromise;
}

export async function getCpuHardwareProfile() {
  const plugin = getNativePlugin();
  if (!plugin || typeof plugin.getCpuProfile !== 'function') return null;
  try {
    return await plugin.getCpuProfile();
  } catch (_) {
    return null;
  }
}

export async function boostNativeThreadPriority(nice = -4) {
  const plugin = getNativePlugin();
  if (!plugin || typeof plugin.boostThreadPriority !== 'function') return null;
  try {
    return await plugin.boostThreadPriority({ nice });
  } catch (_) {
    return null;
  }
}

export async function getKernelTelemetry() {
  const plugin = getNativePlugin();
  if (!plugin || typeof plugin.getKernelTelemetry !== 'function') return null;
  try {
    return await plugin.getKernelTelemetry();
  } catch (_) {
    return null;
  }
}

export async function computeWaveformPeaksNativeOrWasm(samples, barCount = 40) {
  const plugin = getNativePlugin();
  if (plugin && typeof plugin.computeWaveformPeaksNeon === 'function') {
    try {
      const arr = Array.isArray(samples) ? samples : Array.from(samples || []);
      const res = await plugin.computeWaveformPeaksNeon({ samples: arr, barCount });
      if (Array.isArray(res?.bars) && res.bars.length) return res.bars;
    } catch (_) {}
  }
  if (typeof window !== 'undefined' && typeof window.NexRustPhysics?.downsamplePeaks === 'function') {
    return window.NexRustPhysics.downsamplePeaks(samples, barCount);
  }
  return new Array(Math.max(1, barCount)).fill(16);
}

export async function sealLocalEnvelope(plaintext, keyHex, aad = 'nexchat-v1') {
  const plugin = getNativePlugin();
  if (!plugin || typeof plugin.sealLocalEnvelope !== 'function') return null;
  const res = await plugin.sealLocalEnvelope({ plaintext, keyHex, aad });
  return res?.packetHex || null;
}

export async function openLocalEnvelope(packetHex, keyHex, aad = 'nexchat-v1') {
  const plugin = getNativePlugin();
  if (!plugin || typeof plugin.openLocalEnvelope !== 'function') return null;
  const res = await plugin.openLocalEnvelope({ packetHex, keyHex, aad });
  return res?.plaintext ?? null;
}

export async function journalAppend(chatId, msgId, payloadObj, ttlMs = 7 * 24 * 3600 * 1000) {
  const plugin = getNativePlugin();
  if (!plugin || typeof plugin.journalAppend !== 'function') return false;
  try {
    const payloadJson = typeof payloadObj === 'string' ? payloadObj : JSON.stringify(payloadObj || {});
    await plugin.journalAppend({ chatId, msgId, payloadJson, ttlMs });
    return true;
  } catch (_) {
    return false;
  }
}

export async function journalReadWindow(chatId, limit = 50) {
  const plugin = getNativePlugin();
  if (!plugin || typeof plugin.journalReadWindow !== 'function') return null;
  try {
    const res = await plugin.journalReadWindow({ chatId, limit });
    return Array.isArray(res?.items) ? res.items : [];
  } catch (_) {
    return null;
  }
}

export async function journalDeleteMessage(chatId, msgId) {
  const plugin = getNativePlugin();
  if (!plugin || typeof plugin.journalDeleteMessage !== 'function') return 0;
  try {
    const res = await plugin.journalDeleteMessage({ chatId, msgId });
    return Number(res?.removed || 0);
  } catch (_) {
    return 0;
  }
}

export async function journalPurgeExpired() {
  const plugin = getNativePlugin();
  if (!plugin || typeof plugin.journalPurgeExpired !== 'function') return 0;
  try {
    const res = await plugin.journalPurgeExpired();
    return Number(res?.purged || 0);
  } catch (_) {
    return 0;
  }
}

export async function journalWipeAll() {
  const plugin = getNativePlugin();
  if (!plugin || typeof plugin.journalWipeAll !== 'function') return false;
  try {
    const res = await plugin.journalWipeAll();
    return Boolean(res?.wiped);
  } catch (_) {
    return false;
  }
}

export function initNativeTrimMemoryBridge(onCriticalTrim) {
  if (_trimListenerBound) return;
  const plugin = getNativePlugin();
  if (!plugin || typeof plugin.addListener !== 'function') return;
  _trimListenerBound = true;
  boostNativeThreadPriority(-4).catch(() => {});
  getCpuHardwareProfile().then((profile) => {
    if (!profile || typeof window === 'undefined') return;
    window.__NEX_CPU_PROFILE = profile;
    try {
      if (localStorage.getItem('nex_low_end_fast_mode') === null && profile.recommendedLowEnd === false && profile.tier === 'flagship') {
        document.documentElement?.setAttribute('data-nex-cpu-tier', 'flagship');
      } else if (profile.tier) {
        document.documentElement?.setAttribute('data-nex-cpu-tier', String(profile.tier));
      }
    } catch (_) {}
  }).catch(() => {});
  try {
    plugin.addListener('trimMemory', (info) => {
      try {
        window.dispatchEvent(new CustomEvent('nex:native-trim-memory', { detail: info }));
        if (info?.critical && typeof onCriticalTrim === 'function') {
          onCriticalTrim(info);
        }
      } catch (_) {}
    });
  } catch (_) {}
}

export const nexNativeCore = {
  getCapabilities: getNativeCoreCapabilities,
  getCpuHardwareProfile,
  boostNativeThreadPriority,
  getKernelTelemetry,
  computeWaveformPeaksNativeOrWasm,
  sealLocalEnvelope,
  openLocalEnvelope,
  journalAppend,
  journalReadWindow,
  journalDeleteMessage,
  journalPurgeExpired,
  journalWipeAll,
  initNativeTrimMemoryBridge
};

if (typeof window !== 'undefined') {
  window.NexNativeCore = nexNativeCore;
}

/**
 * NEXCHAT Native Core & Web Fallback Bridge
 * Module: src/js/nex-native-core.js
 *
 * Bridges JavaScript to:
 *   1. Android NDK JNI libraries (`libnexium_c_core.so`, `libnexium_rust_android.so`) via Capacitor.
 *   2. Windows & Linux Native Desktop Hosts (`NEXCHAT_Desktop` — Rust + Win32/POSIX + x86_64/ARM64 ASM) over `/__nex_native/*` loopback IPC.
 *   3. Rust WASM (`NexRustPhysics`) + Web APIs when running in standard browsers.
 */

let _trimListenerBound = false;
let _capabilitiesPromise = null;
let _desktopProbePromise = null;
let _desktopHostAvailable = false;

function getNativePlugin() {
  try {
    if (typeof window === 'undefined') return null;
    if (!window.Capacitor?.isNativePlatform?.()) return null;
    return window.Capacitor?.Plugins?.NexNativeCore || null;
  } catch (_) {
    return null;
  }
}

function canProbeDesktopHost() {
  try {
    if (typeof window === 'undefined' || getNativePlugin()) return false;
    if (window.__NEX_DESKTOP_HOST__ === true) return true;
    const { protocol, hostname, port, search } = window.location || {};
    if (protocol !== 'http:') return false;
    if (hostname !== '127.0.0.1' && hostname !== 'localhost') return false;
    const p = String(port || '');
    if ((p === '5173' || p === '4173') && !String(search || '').includes('nexDesktop=1')) {
      return false;
    }
    return true;
  } catch (_) {
    return false;
  }
}

function getNativeToken() {
  try {
    if (typeof document === 'undefined') return '';
    return document.querySelector('meta[name="nex-native-token"]')?.getAttribute('content') || '';
  } catch (_) {
    return '';
  }
}

async function desktopRpc(path, body = null) {
  const token = getNativeToken();
  const hdrs = token ? { 'X-Nex-Native-Token': token } : {};
  const init = body !== null
    ? {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...hdrs },
        body: JSON.stringify(body),
        cache: 'no-store'
      }
    : { method: 'GET', headers: hdrs, cache: 'no-store' };
  const res = await fetch(`/__nex_native/${path}`, init);
  if (!res.ok) throw new Error(`Desktop IPC HTTP ${res.status}`);
  const ctype = res.headers?.get?.('content-type') || '';
  if (!ctype.includes('application/json')) {
    throw new Error('Unexpected desktop IPC response type');
  }
  return await res.json();
}

async function probeDesktopHost() {
  if (_desktopHostAvailable) return true;
  if (_desktopProbePromise) return _desktopProbePromise;
  if (!canProbeDesktopHost()) return false;
  _desktopProbePromise = (async () => {
    try {
      const caps = await desktopRpc('capabilities');
      if (caps && caps.ready && (caps.platform === 'windows-native' || caps.platform === 'linux-native')) {
        _desktopHostAvailable = true;
        window.__NEX_DESKTOP_HOST__ = true;
        window.__NEX_DESKTOP_CAPS__ = caps;
        return true;
      }
    } catch (_) {}
    return false;
  })();
  return _desktopProbePromise;
}

export async function getNativeCoreCapabilities() {
  if (_capabilitiesPromise) return _capabilitiesPromise;
  _capabilitiesPromise = (async () => {
    const plugin = getNativePlugin();
    if (plugin && typeof plugin.getCapabilities === 'function') {
      try {
        return await plugin.getCapabilities();
      } catch (err) {
        return { ready: false, error: err?.message || 'Unknown error' };
      }
    }
    if (await probeDesktopHost()) {
      try {
        return await desktopRpc('capabilities');
      } catch (err) {
        return { ready: false, platform: 'desktop-native', error: err?.message || 'Desktop IPC error' };
      }
    }
    return {
      ready: false,
      platform: 'web',
      wasmEngine: typeof window !== 'undefined' ? (window.__NEX_RUST_PHYSICS_ENGINE || 'js-fallback') : 'node'
    };
  })();
  return _capabilitiesPromise;
}

export async function getCpuHardwareProfile() {
  const plugin = getNativePlugin();
  if (plugin && typeof plugin.getCpuProfile === 'function') {
    try {
      return await plugin.getCpuProfile();
    } catch (_) {
      return null;
    }
  }
  if (await probeDesktopHost()) {
    try {
      return await desktopRpc('cpu-profile');
    } catch (_) {
      return null;
    }
  }
  return null;
}

export async function boostNativeThreadPriority(nice = -4) {
  const plugin = getNativePlugin();
  if (plugin && typeof plugin.boostThreadPriority === 'function') {
    try {
      return await plugin.boostThreadPriority({ nice });
    } catch (_) {
      return null;
    }
  }
  if (await probeDesktopHost()) {
    try {
      return await desktopRpc('boost-priority', { active: nice <= 0 });
    } catch (_) {
      return null;
    }
  }
  return null;
}

export async function getKernelTelemetry() {
  const plugin = getNativePlugin();
  if (plugin && typeof plugin.getKernelTelemetry === 'function') {
    try {
      return await plugin.getKernelTelemetry();
    } catch (_) {
      return null;
    }
  }
  if (await probeDesktopHost()) {
    try {
      return await desktopRpc('telemetry');
    } catch (_) {
      return null;
    }
  }
  return null;
}

export async function computeWaveformPeaksNativeOrWasm(samples, barCount = 40) {
  const arr = Array.isArray(samples) ? samples : Array.from(samples || []);
  const plugin = getNativePlugin();
  if (plugin && typeof plugin.computeWaveformPeaksNeon === 'function') {
    try {
      const res = await plugin.computeWaveformPeaksNeon({ samples: arr, barCount });
      if (Array.isArray(res?.bars) && res.bars.length) return res.bars;
    } catch (_) {}
  } else if (await probeDesktopHost()) {
    try {
      const res = await desktopRpc('waveform-peaks', { samples: arr, barCount });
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
  if (plugin && typeof plugin.sealLocalEnvelope === 'function') {
    const res = await plugin.sealLocalEnvelope({ plaintext, keyHex, aad });
    return res?.packetHex || null;
  }
  if (await probeDesktopHost()) {
    try {
      const res = await desktopRpc('seal', { plaintext, keyHex, aad });
      return res?.packetHex || null;
    } catch (_) {
      return null;
    }
  }
  return null;
}

export async function openLocalEnvelope(packetHex, keyHex, aad = 'nexchat-v1') {
  const plugin = getNativePlugin();
  if (plugin && typeof plugin.openLocalEnvelope === 'function') {
    const res = await plugin.openLocalEnvelope({ packetHex, keyHex, aad });
    return res?.plaintext ?? null;
  }
  if (await probeDesktopHost()) {
    try {
      const res = await desktopRpc('open', { packetHex, keyHex, aad });
      return res?.plaintext ?? null;
    } catch (_) {
      return null;
    }
  }
  return null;
}

export async function journalAppend(chatId, msgId, payloadObj, ttlMs = 7 * 24 * 3600 * 1000) {
  const payloadJson = typeof payloadObj === 'string' ? payloadObj : JSON.stringify(payloadObj || {});
  const plugin = getNativePlugin();
  if (plugin && typeof plugin.journalAppend === 'function') {
    try {
      await plugin.journalAppend({ chatId, msgId, payloadJson, ttlMs });
      return true;
    } catch (_) {
      return false;
    }
  }
  if (await probeDesktopHost()) {
    try {
      const res = await desktopRpc('journal/append', { chatId, msgId, payloadJson, ttlMs });
      return Boolean(res?.ok);
    } catch (_) {
      return false;
    }
  }
  return false;
}

export async function journalReadWindow(chatId, limit = 50) {
  const plugin = getNativePlugin();
  if (plugin && typeof plugin.journalReadWindow === 'function') {
    try {
      const res = await plugin.journalReadWindow({ chatId, limit });
      return Array.isArray(res?.items) ? res.items : [];
    } catch (_) {
      return null;
    }
  }
  if (await probeDesktopHost()) {
    try {
      const res = await desktopRpc('journal/read', { chatId, limit });
      return Array.isArray(res?.items) ? res.items : [];
    } catch (_) {
      return null;
    }
  }
  return null;
}

export async function journalDeleteMessage(chatId, msgId) {
  const plugin = getNativePlugin();
  if (plugin && typeof plugin.journalDeleteMessage === 'function') {
    try {
      const res = await plugin.journalDeleteMessage({ chatId, msgId });
      return Number(res?.removed || 0);
    } catch (_) {
      return 0;
    }
  }
  if (await probeDesktopHost()) {
    try {
      const res = await desktopRpc('journal/delete', { chatId, msgId });
      return Number(res?.removed || 0);
    } catch (_) {
      return 0;
    }
  }
  return 0;
}

export async function journalPurgeExpired() {
  const plugin = getNativePlugin();
  if (plugin && typeof plugin.journalPurgeExpired === 'function') {
    try {
      const res = await plugin.journalPurgeExpired();
      return Number(res?.purged || 0);
    } catch (_) {
      return 0;
    }
  }
  if (await probeDesktopHost()) {
    try {
      const res = await desktopRpc('journal/purge', {});
      return Number(res?.purged || 0);
    } catch (_) {
      return 0;
    }
  }
  return 0;
}

export async function journalWipeAll() {
  const plugin = getNativePlugin();
  if (plugin && typeof plugin.journalWipeAll === 'function') {
    try {
      const res = await plugin.journalWipeAll();
      return Boolean(res?.wiped);
    } catch (_) {
      return false;
    }
  }
  if (await probeDesktopHost()) {
    try {
      const res = await desktopRpc('journal/wipe', {});
      return Boolean(res?.wiped);
    } catch (_) {
      return false;
    }
  }
  return false;
}

export async function trimNativeMemory() {
  if (await probeDesktopHost()) {
    try {
      return await desktopRpc('trim-memory', {});
    } catch (_) {
      return null;
    }
  }
  return null;
}

export async function getNativePowerPolicy() {
  const plugin = getNativePlugin();
  if (plugin && typeof plugin.getPowerPolicy === 'function') {
    try {
      return await plugin.getPowerPolicy();
    } catch (_) {
      return null;
    }
  }
  if (await probeDesktopHost()) {
    try {
      return await desktopRpc('power-status');
    } catch (_) {
      return null;
    }
  }
  return null;
}

export async function stickerTrieClear() {
  const plugin = getNativePlugin();
  if (plugin && typeof plugin.stickerTrieClear === 'function') {
    try {
      const res = await plugin.stickerTrieClear();
      return Boolean(res?.ok);
    } catch (_) {
      return false;
    }
  }
  if (await probeDesktopHost()) {
    try {
      const res = await desktopRpc('sticker-trie/clear', {});
      return Boolean(res?.ok);
    } catch (_) {
      return false;
    }
  }
  return false;
}

export async function stickerTrieInsert(id, tagsCsv, isFav = false, recentScore = 0) {
  const plugin = getNativePlugin();
  if (plugin && typeof plugin.stickerTrieInsert === 'function') {
    try {
      const res = await plugin.stickerTrieInsert({ id, tagsCsv, isFav, recentScore });
      return Boolean(res?.ok);
    } catch (_) {
      return false;
    }
  }
  if (await probeDesktopHost()) {
    try {
      const res = await desktopRpc('sticker-trie/insert', { id, tagsCsv, isFav, recentScore });
      return Boolean(res?.ok);
    } catch (_) {
      return false;
    }
  }
  return false;
}

export async function stickerTrieInsertBatch(items) {
  if (!Array.isArray(items) || !items.length) return false;
  if (await probeDesktopHost()) {
    try {
      const lines = [];
      for (let i = 0; i < items.length && i < 400; i++) {
        const it = items[i];
        if (!it?.id) continue;
        const cleanId = String(it.id).replace(/[\t\r\n]/g, '_');
        const cleanTags = String(it.tags || it.tagsCsv || '').replace(/[\t\r\n]/g, ' ');
        const favFlag = it.isFav ? '1' : '0';
        const score = Math.max(0, Number(it.recentScore || 0) | 0);
        lines.push(`${cleanId}\t${favFlag}\t${score}\t${cleanTags}`);
      }
      if (!lines.length) return true;
      const res = await desktopRpc('sticker-trie/insert-batch', { tsv: lines.join('\n') });
      return Boolean(res?.ok);
    } catch (_) {
      return false;
    }
  }
  return false;
}

export async function stickerTrieQuery(prefix, offset = 0, limit = 30) {
  const plugin = getNativePlugin();
  if (plugin && typeof plugin.stickerTrieQuery === 'function') {
    try {
      const res = await plugin.stickerTrieQuery({ prefix, offset, limit });
      return Array.isArray(res?.ids) ? res.ids : null;
    } catch (_) {
      return null;
    }
  }
  if (await probeDesktopHost()) {
    try {
      const res = await desktopRpc('sticker-trie/query', { prefix, offset, limit });
      return Array.isArray(res?.ids) ? res.ids : null;
    } catch (_) {
      return null;
    }
  }
  return null;
}

function applyCpuProfileAttrs(profile) {
  if (!profile || typeof window === 'undefined') return;
  window.__NEX_CPU_PROFILE = profile;
  const tier = (profile.tier === 'low' || profile.tier === 'mid' || profile.tier === 'flagship')
    ? profile.tier
    : (profile.recommendedLowEnd === false ? 'mid' : 'low');
  try {
    if (localStorage.getItem('nex_low_end_mode') === null && profile.recommendedLowEnd === false && tier === 'flagship') {
      document.documentElement?.setAttribute('data-nex-cpu-tier', 'flagship');
    } else if (tier) {
      document.documentElement?.setAttribute('data-nex-cpu-tier', String(tier));
    }
    window.dispatchEvent(new CustomEvent('nex:cpu-profile', { detail: { ...profile, tier } }));
  } catch (_) {}
}

function applyNativePowerPolicyUi(policy) {
  if (!policy || typeof document === 'undefined') return;
  try {
    document.documentElement?.classList.toggle('nex-cool-charge-mode', Boolean(policy.coolChargeMode));
    document.documentElement?.setAttribute('data-nex-thermal', String(policy.thermalState || 'nominal'));
    window.__NEX_POWER_POLICY = policy;
    window.dispatchEvent(new CustomEvent('nex:power-policy', { detail: policy }));
  } catch (_) {}
}

export function initNativeTrimMemoryBridge(onCriticalTrim) {
  if (_trimListenerBound) return;
  const plugin = getNativePlugin();
  if (plugin && typeof plugin.addListener === 'function') {
    _trimListenerBound = true;
    boostNativeThreadPriority(-4).catch(() => {});
    getCpuHardwareProfile().then(applyCpuProfileAttrs).catch(() => {});
    getNativePowerPolicy().then(applyNativePowerPolicyUi).catch(() => {});
    try {
      plugin.addListener('powerPolicyChange', applyNativePowerPolicyUi);
    } catch (_) {}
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
    return;
  }

  probeDesktopHost().then((available) => {
    if (!available || _trimListenerBound || typeof document === 'undefined') return;
    _trimListenerBound = true;
    boostNativeThreadPriority(-4).catch(() => {});
    getCpuHardwareProfile().then(applyCpuProfileAttrs).catch(() => {});
    getNativePowerPolicy().then(applyNativePowerPolicyUi).catch(() => {});
    document.addEventListener('visibilitychange', () => {
      const hidden = document.visibilityState === 'hidden';
      boostNativeThreadPriority(hidden ? 4 : -4).catch(() => {});
      if (!hidden) {
        getNativePowerPolicy().then(applyNativePowerPolicyUi).catch(() => {});
      }
      if (hidden) {
        trimNativeMemory().then((info) => {
          if (!info) return;
          try {
            window.dispatchEvent(new CustomEvent('nex:native-trim-memory', { detail: info }));
          } catch (_) {}
        }).catch(() => {});
      }
    }, { passive: true });
  }).catch(() => {});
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
  trimNativeMemory,
  getNativePowerPolicy,
  stickerTrieClear,
  stickerTrieInsert,
  stickerTrieInsertBatch,
  stickerTrieQuery,
  initNativeTrimMemoryBridge
};

if (typeof window !== 'undefined') {
  window.NexNativeCore = nexNativeCore;
}

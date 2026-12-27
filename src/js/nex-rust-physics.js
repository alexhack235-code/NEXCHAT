/**
 * NEXCHAT Rust WebAssembly Spring Physics & Windowing Bridge
 * Module: src/js/nex-rust-physics.js
 *
 * Loads ./wasm/nexium_physics.wasm (compiled from backend/rust_physics_wasm)
 * and provides zero-GC damped harmonic spring motion, rubber-band damping,
 * flick velocity estimation, and bidirectional chat windowing.
 * Falls back transparently to identical JS math before WASM resolves.
 */

let _wasmExports = null;
let _initPromise = null;
let _engineMode = 'js-fallback';
const _activeSprings = new Map();
const WASM_ARTIFACT_AVAILABLE = true;
const _utf8Encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

function _clamp(v, minV, maxV) {
  return Math.min(maxV, Math.max(minV, v));
}

function _jsRubberBand(dx, maxPull, knee = 54) {
  if (dx <= 0 || maxPull <= 0) return 0;
  const k = knee > 1 ? knee : 54;
  return _clamp((maxPull * dx) / (dx + k), 0, maxPull);
}

function _jsVelocityEma(prevVel, deltaPx, dtMs) {
  const dt = dtMs > 4 ? dtMs : 4;
  return prevVel * 0.35 + (deltaPx / dt) * 0.65;
}

function _jsSnapSheetTarget(currentH, minH, maxH, closeThreshold, velY, dy) {
  if (currentH < closeThreshold || (velY < -0.95 && dy < -30)) return -1;
  if (velY > 0.95 && dy > 30) return maxH;
  return _clamp(currentH, minH, maxH);
}

function _jsWindowBounds(total, windowSize, anchorIdx, atBottom, extraBefore, extraAfter) {
  if (total <= 0) return { start: 0, end: 0 };
  const w = windowSize > 1 ? windowSize : 50;
  const eb = extraBefore > 0 ? extraBefore : 0;
  const ea = extraAfter > 0 ? extraAfter : 0;
  if (total <= w + eb + ea) return { start: 0, end: total };
  if (atBottom || anchorIdx < 0 || anchorIdx >= total) {
    return { start: Math.max(0, total - (w + eb)), end: total };
  }
  const halfBefore = Math.floor(w * 0.6);
  const halfAfter = w - halfBefore;
  let start = Math.max(0, anchorIdx - halfBefore - eb);
  let end = Math.min(total, anchorIdx + halfAfter + ea);
  if (end - start < w) {
    if (start === 0) end = Math.min(total, w + ea);
    else start = Math.max(0, end - (w + eb));
  }
  return { start, end };
}

export async function ensureRustPhysicsReady() {
  if (_wasmExports) return _wasmExports;
  if (!WASM_ARTIFACT_AVAILABLE && !(typeof window !== 'undefined' && window.__NEX_FORCE_WASM_PHYSICS)) return null;
  if (_initPromise) return _initPromise;

  _initPromise = (async () => {
    try {
      if (typeof WebAssembly !== 'object' || typeof fetch !== 'function') return null;
      const wasmUrl = './wasm/nexium_physics.wasm';
      let instance = null;
      if (typeof WebAssembly.instantiateStreaming === 'function') {
        try {
          const res = await fetch(wasmUrl, { credentials: 'same-origin' });
          if (res.ok) {
            const ct = res.headers.get('content-type') || '';
            if (ct.includes('application/wasm')) {
              const out = await WebAssembly.instantiateStreaming(res, {});
              instance = out.instance;
            } else {
              const buf = await res.arrayBuffer();
              const out = await WebAssembly.instantiate(buf, {});
              instance = out.instance;
            }
          }
        } catch (_) {
          instance = null;
        }
      }
      if (!instance) {
        const res = await fetch(wasmUrl, { credentials: 'same-origin' });
        if (!res.ok) return null;
        const buf = await res.arrayBuffer();
        const out = await WebAssembly.instantiate(buf, {});
        instance = out.instance;
      }
      const ex = instance?.exports || null;
      if (ex && typeof ex.nex_physics_abi_version === 'function' && ex.nex_physics_abi_version() >= 100) {
        _wasmExports = ex;
        _engineMode = 'rust-wasm';
        if (typeof window !== 'undefined') {
          window.__NEX_RUST_PHYSICS_ENGINE = 'rust-wasm';
        }
        return _wasmExports;
      }
    } catch (_) {
      // Non-fatal: keep exact JS math parity
    }
    return null;
  })();

  return _initPromise;
}

export function getEngineMode() {
  return _engineMode;
}

export function rubberBandOffset(dx, maxPull = 72, knee = 54) {
  if (_wasmExports?.rubber_band_offset) {
    return _wasmExports.rubber_band_offset(dx, maxPull, knee);
  }
  return _jsRubberBand(dx, maxPull, knee);
}

export function rubberBandSlope(dx, maxPull = 72, knee = 54) {
  if (maxPull <= 0) return 0;
  const x = dx > 0 ? dx : 0;
  const k = knee > 1 ? knee : 54;
  const denom = x + k;
  return (maxPull * k) / (denom * denom);
}

export function velocityEma(prevVel, deltaPx, dtMs) {
  if (_wasmExports?.velocity_ema) {
    return _wasmExports.velocity_ema(prevVel, deltaPx, dtMs);
  }
  return _jsVelocityEma(prevVel, deltaPx, dtMs);
}

export function snapSheetTarget(currentH, minH, maxH, closeThreshold, velY, dy) {
  if (_wasmExports?.snap_sheet_target) {
    return _wasmExports.snap_sheet_target(currentH, minH, maxH, closeThreshold, velY, dy);
  }
  return _jsSnapSheetTarget(currentH, minH, maxH, closeThreshold, velY, dy);
}

export function computeWindowBounds(total, windowSize, anchorIdx, atBottom, extraBefore = 0, extraAfter = 0) {
  if (_wasmExports?.compute_window_start && _wasmExports?.compute_window_end) {
    const ab = atBottom ? 1 : 0;
    return {
      start: _wasmExports.compute_window_start(total, windowSize, anchorIdx, ab, extraBefore, extraAfter),
      end: _wasmExports.compute_window_end(total, windowSize, anchorIdx, ab, extraBefore, extraAfter)
    };
  }
  return _jsWindowBounds(total, windowSize, anchorIdx, atBottom, extraBefore, extraAfter);
}

export function cancelSpring(slot = 0) {
  const active = _activeSprings.get(slot);
  if (active) {
    if (active.rafId) cancelAnimationFrame(active.rafId);
    _activeSprings.delete(slot);
  }
}

/**
 * Runs a 60/120fps harmonic spring animation on `slot` (0..7) backed by Rust WASM
 * (`spring_slot_set` / `spring_slot_step` / `spring_slot_is_settled`) or JS fallback.
 */
export function runSpringAnimation({
  slot = 0,
  from = 0,
  vel = 0,
  to = 0,
  stiffness = 380,
  damping = 30,
  posEps = 0.25,
  velEps = 2.0,
  onUpdate,
  onComplete
} = {}) {
  cancelSpring(slot);
  if (Math.abs(to - from) <= posEps && Math.abs(vel) <= velEps) {
    onUpdate?.(to);
    onComplete?.(to);
    return () => {};
  }
  if (typeof requestAnimationFrame !== 'function' || document.hidden) {
    onUpdate?.(to);
    onComplete?.(to);
    return () => {};
  }

  const useWasm = Boolean(
    _wasmExports?.spring_slot_set &&
    _wasmExports?.spring_slot_step &&
    _wasmExports?.spring_slot_is_settled
  );

  let jsPos = from;
  let jsVel = vel;
  if (useWasm) {
    _wasmExports.spring_slot_set(slot, from, vel, to, stiffness, damping);
  }

  let lastTs = performance.now();
  const stateObj = { rafId: 0, cancelled: false };
  _activeSprings.set(slot, stateObj);

  const tick = (now) => {
    if (stateObj.cancelled) return;
    if (document.hidden) {
      _activeSprings.delete(slot);
      onUpdate?.(to);
      onComplete?.(to);
      return;
    }

    const dtSec = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
    lastTs = now;

    let nextPos;
    let settled;
    if (useWasm) {
      nextPos = _wasmExports.spring_slot_step(slot, dtSec);
      settled = _wasmExports.spring_slot_is_settled(slot, posEps, velEps) === 1;
    } else {
      const subDt = dtSec * 0.25;
      for (let i = 0; i < 4; i++) {
        const force = (to - jsPos) * stiffness;
        const drag = jsVel * damping;
        jsVel += (force - drag) * subDt;
        jsPos += jsVel * subDt;
      }
      nextPos = jsPos;
      settled = Math.abs(to - jsPos) <= posEps && Math.abs(jsVel) <= velEps;
    }

    if (settled) {
      _activeSprings.delete(slot);
      onUpdate?.(to);
      onComplete?.(to);
      return;
    }

    onUpdate?.(nextPos);
    stateObj.rafId = requestAnimationFrame(tick);
  };

  stateObj.rafId = requestAnimationFrame(tick);
  return () => {
    stateObj.cancelled = true;
    cancelSpring(slot);
  };
}

export function fastHash32(str) {
  const input = String(str || '');
  if (_wasmExports?.memory && _wasmExports?.wasm_scratch_ptr && _wasmExports?.fnv1a_hash32 && _utf8Encoder) {
    const ptr = _wasmExports.wasm_scratch_ptr();
    const mem = new Uint8Array(_wasmExports.memory.buffer, ptr, 16384);
    const { written } = _utf8Encoder.encodeInto(input, mem);
    return _wasmExports.fnv1a_hash32(written) >>> 0;
  }
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i) & 0xff;
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function scoreQueryMatch(haystack, needle) {
  const hay = String(haystack || '');
  const nd = String(needle || '').trim();
  if (!nd) return 100;
  if (_wasmExports?.memory && _wasmExports?.wasm_scratch_ptr && _wasmExports?.score_query_match_utf8 && _utf8Encoder) {
    const ptr = _wasmExports.wasm_scratch_ptr();
    const memA = new Uint8Array(_wasmExports.memory.buffer, ptr, 16384);
    const memB = new Uint8Array(_wasmExports.memory.buffer, ptr + 16384, 16384);
    const rA = _utf8Encoder.encodeInto(hay, memA);
    const rB = _utf8Encoder.encodeInto(nd, memB);
    return _wasmExports.score_query_match_utf8(rA.written, rB.written);
  }
  const hl = hay.toLowerCase();
  const nl = nd.toLowerCase();
  if (hl === nl) return 100;
  if (hl.startsWith(nl)) return 85;
  if (hl.includes(nl)) return 60;
  let ni = 0;
  for (let i = 0; i < hl.length && ni < nl.length; i++) {
    if (hl[i] === nl[ni]) ni++;
  }
  return ni === nl.length ? 30 : 0;
}

export function downsamplePeaks(samples, barCount = 40) {
  const bc = Math.max(1, Math.min(256, barCount | 0));
  const len = samples?.length || 0;
  if (_wasmExports?.memory && _wasmExports?.wasm_scratch_ptr && _wasmExports?.downsample_waveform_peaks && len > 0) {
    const ptr = _wasmExports.wasm_scratch_ptr();
    const maxS = Math.min(len, 4096);
    const inView = new Float32Array(_wasmExports.memory.buffer, ptr, maxS);
    for (let i = 0; i < maxS; i++) inView[i] = samples[i];
    const writtenBars = _wasmExports.downsample_waveform_peaks(maxS, bc);
    const outView = new Uint8Array(_wasmExports.memory.buffer, ptr + 16384, writtenBars);
    return Array.from(outView);
  }
  const out = new Array(bc);
  if (!len) {
    out.fill(16);
    return out;
  }
  for (let b = 0; b < bc; b++) {
    const s0 = Math.floor((b * len) / bc);
    const s1 = Math.max(s0 + 1, Math.floor(((b + 1) * len) / bc));
    let peak = 0;
    for (let i = s0; i < s1; i++) {
      const v = Math.abs(samples[i] || 0);
      if (v > peak) peak = v;
    }
    out[b] = Math.round(_clamp(peak, 0, 1) * 88 + 12);
  }
  return out;
}

const _jsPrefixBuckets = new Map();
let _jsPrefixEntries = [];

function _jsPackKey(prefixLower) {
  return prefixLower.slice(0, 8);
}

function _encodeStickerSlotToWasm(ex, mem, slot, item) {
  const tags = String(item?.tags || '');
  if (tags.length < 2) return;
  const { written } = _utf8Encoder.encodeInto(tags, mem);
  ex.sticker_index_add(slot, item?.isFav ? 1 : 0, Math.max(0, item?.recentScore | 0), written);
}

function _indexStickerItemToJsBucket(item, slot) {
  const tags = String(item?.tags || '').toLowerCase();
  const tokens = tags.split(/[^a-z0-9_-]+/);
  const seen = new Set();
  for (let t = 0; t < tokens.length; t++) {
    const tok = tokens[t];
    if (!tok || tok.length < 2) continue;
    const maxEnd = Math.min(tok.length, 8);
    for (let end = 2; end <= maxEnd; end++) {
      const key = tok.slice(0, end);
      if (seen.has(key)) continue;
      seen.add(key);
      let bucket = _jsPrefixBuckets.get(key);
      if (!bucket) {
        bucket = [];
        _jsPrefixBuckets.set(key, bucket);
      }
      const rank = (item?.isFav ? (1 << 28) : 0) + (Math.min(4095, Math.max(0, item?.recentScore | 0)) << 16) + (end === tok.length ? 40 : end * 3);
      bucket.push({ slot, rank });
    }
  }
}

async function _yieldBetweenStickerChunks() {
  await new Promise((r) => setTimeout(r, 0));
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const lastTap = (typeof window !== 'undefined' && window.__nexLastTapAt) ? window.__nexLastTapAt : 0;
  if (lastTap && (now - lastTap) < 650) {
    await new Promise((r) => setTimeout(r, 650 - Math.max(0, now - lastTap) + 40));
  }
}

export function syncStickerPrefixIndex(items) {
  const list = Array.isArray(items) ? items : [];
  const ex = _wasmExports;
  if (ex?.memory && ex?.wasm_scratch_ptr && ex?.sticker_index_reset && ex?.sticker_index_add && ex?.sticker_index_commit && _utf8Encoder) {
    ex.sticker_index_reset();
    const ptr = ex.wasm_scratch_ptr();
    const mem = new Uint8Array(ex.memory.buffer, ptr, 16384);
    for (let slot = 0; slot < list.length && slot < 65000; slot++) {
      _encodeStickerSlotToWasm(ex, mem, slot, list[slot]);
    }
    return ex.sticker_index_commit() >>> 0;
  }

  _jsPrefixBuckets.clear();
  _jsPrefixEntries = list;
  for (let slot = 0; slot < list.length; slot++) {
    _indexStickerItemToJsBucket(list[slot], slot);
  }
  _jsPrefixBuckets.forEach((bucket) => {
    bucket.sort((a, b) => b.rank - a.rank || a.slot - b.slot);
  });
  return list.length;
}

export async function syncStickerPrefixIndexAsync(items, { chunkSize = 250 } = {}) {
  const list = Array.isArray(items) ? items : [];
  const safeChunk = Math.max(25, chunkSize | 0);
  const ex = _wasmExports;
  if (ex?.memory && ex?.wasm_scratch_ptr && ex?.sticker_index_reset && ex?.sticker_index_add && ex?.sticker_index_commit && _utf8Encoder) {
    ex.sticker_index_reset();
    const ptr = ex.wasm_scratch_ptr();
    const limit = Math.min(list.length, 65000);
    for (let start = 0; start < limit; start += safeChunk) {
      const mem = new Uint8Array(ex.memory.buffer, ptr, 16384);
      const end = Math.min(limit, start + safeChunk);
      for (let slot = start; slot < end; slot++) {
        _encodeStickerSlotToWasm(ex, mem, slot, list[slot]);
      }
      if (end < limit) {
        await _yieldBetweenStickerChunks();
      }
    }
    await new Promise((r) => setTimeout(r, 0));
    return ex.sticker_index_commit() >>> 0;
  }

  _jsPrefixBuckets.clear();
  _jsPrefixEntries = list;
  for (let start = 0; start < list.length; start += safeChunk) {
    const end = Math.min(list.length, start + safeChunk);
    for (let slot = start; slot < end; slot++) {
      _indexStickerItemToJsBucket(list[slot], slot);
    }
    if (end < list.length) {
      await _yieldBetweenStickerChunks();
    }
  }
  let sortedCount = 0;
  for (const bucket of _jsPrefixBuckets.values()) {
    bucket.sort((a, b) => b.rank - a.rank || a.slot - b.slot);
    sortedCount++;
    if (sortedCount % 200 === 0) {
      await _yieldBetweenStickerChunks();
    }
  }
  return list.length;
}

export function queryStickerPrefixSlots(prefixRaw, offset = 0, limit = 20) {
  const clean = String(prefixRaw || '').trim().toLowerCase();
  if (clean.length < 2) return [];
  const off = Math.max(0, offset | 0);
  const lim = Math.max(1, Math.min(30, limit | 0));
  const ex = _wasmExports;
  if (ex?.memory && ex?.wasm_scratch_ptr && ex?.sticker_index_query && _utf8Encoder) {
    const ptr = ex.wasm_scratch_ptr();
    const mem = new Uint8Array(ex.memory.buffer, ptr, 16384);
    const { written } = _utf8Encoder.encodeInto(clean.slice(0, 16), mem);
    const count = ex.sticker_index_query(written, off, lim) >>> 0;
    if (!count) return [];
    const outView = new Uint16Array(ex.memory.buffer, ptr + 16384, count);
    return Array.from(outView);
  }

  const bucket = _jsPrefixBuckets.get(_jsPackKey(clean));
  if (!bucket || off >= bucket.length) return [];
  const slice = bucket.slice(off, off + lim);
  const out = new Array(slice.length);
  for (let i = 0; i < slice.length; i++) out[i] = slice[i].slot;
  return out;
}

export function stepInertialScroll(vel, dtSec = 0.016, friction = 4.2) {
  if (_wasmExports?.step_scroll_inertial_frame) {
    return _wasmExports.step_scroll_inertial_frame(vel, dtSec, friction);
  }
  const dt = _clamp(dtSec, 0.001, 0.05);
  const next = vel * _clamp(1 - friction * dt, 0, 0.999);
  return Math.abs(next) < 0.02 ? 0 : next;
}

export function computeVirtualSlicePx(scrollTop, viewportH, itemH, totalItems, overscan = 4) {
  const tot = Math.max(0, totalItems | 0);
  const ex = _wasmExports;
  if (ex?.memory && ex?.wasm_scratch_ptr && ex?.compute_virtual_slice_px) {
    ex.compute_virtual_slice_px(scrollTop, viewportH, itemH, tot, Math.max(0, overscan | 0));
    const ptr = ex.wasm_scratch_ptr();
    const view = new Uint32Array(ex.memory.buffer, ptr + 16384, 4);
    return { start: view[0], end: view[1], topPx: view[2], bottomPx: view[3] };
  }
  if (!tot || itemH <= 1 || viewportH <= 0) return { start: 0, end: 0, topPx: 0, bottomPx: 0 };
  const st = Math.max(0, scrollTop);
  const first = Math.floor(st / itemH);
  const vis = Math.floor(viewportH / itemH) + 2;
  const start = Math.min(tot, Math.max(0, first - Math.max(0, overscan | 0)));
  const end = Math.min(tot, first + vis + Math.max(0, overscan | 0));
  const ih = Math.floor(itemH);
  return { start, end, topPx: start * ih, bottomPx: Math.max(0, tot - end) * ih };
}

export const nexRustPhysics = {
  ensureReady: ensureRustPhysicsReady,
  getEngineMode,
  rubberBandOffset,
  rubberBandSlope,
  velocityEma,
  snapSheetTarget,
  computeWindowBounds,
  stepInertialScroll,
  computeVirtualSlicePx,
  fastHash32,
  scoreQueryMatch,
  downsamplePeaks,
  syncStickerPrefixIndex,
  syncStickerPrefixIndexAsync,
  queryStickerPrefixSlots,
  runSpringAnimation,
  cancelSpring
};

if (typeof window !== 'undefined') {
  window.NexRustPhysics = nexRustPhysics;
  window.__NEX_RUST_PHYSICS_ENGINE = _engineMode;
  // Defer WASM download & compilation strictly to post-load browser idle time (never compete with first tap/swipe)
  const _scheduleWasmWarmup = () => {
    const start = () => { ensureRustPhysicsReady(); };
    if ('requestIdleCallback' in window) {
      window.requestIdleCallback(start, { timeout: 3000 });
    } else {
      setTimeout(start, 1200);
    }
  };
  if (document.readyState === 'complete') {
    _scheduleWasmWarmup();
  } else {
    window.addEventListener('load', _scheduleWasmWarmup, { once: true });
  }
}

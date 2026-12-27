/**
 * NEXIUM Engine FPS, Offscreen Row Culler & Low-End Frame Pacer Plugin (`nexium-fps-boost`)
 * Attached via src/features/registry.js + NexPluginHost without adding code to chat.js/chat2.js.
 *
 * Optimizes perceived smoothness on 60/90/120Hz & budget devices by:
 *   1. Pre-warming nexium_physics.wasm after first paint so springs & virtual slicing run native WASM.
 *   2. Locking pointer hover/transitions during active fling scroll across ALL interactive modules
 *      (Chats, Groups, Message Thread, Channels, Status, Mood Ripple, Global Drop, Calls, Stickers, Settings).
 *   3. Culling offscreen DOM rows (`content-visibility: hidden; contain: strict`) & pausing offscreen `<video>` items
 *      via batched IntersectionObserver (`entry.boundingClientRect`, zero layout reads, zero hidden-tab thrash).
 *   4. Throttled native CPU priority boosts (-6) on Android/Desktop during active touch/scroll bursts.
 *   5. Idle-batching async image decode + lazy hints on dynamic list thumbnails across all sections.
 *   6. Measuring live rAF frame pacing and cull/boost telemetry via window.NexFpsEngine (zero artificial FPS caps).
 */

import { ensureRustPhysicsReady, getEngineMode } from '../../js/nex-rust-physics.js';
import { boostNativeThreadPriority, getCpuHardwareProfile } from '../../js/nex-native-core.js';

const SCROLL_TARGETS = [
  '#contactList',
  '.chats-section',
  '#groupsList',
  '#archivedList',
  '#messages-area',
  '.updates-scroll-viewport',
  '#statusHorizontalList',
  '#nexMoodRippleStrip',
  '#statusRecentList',
  '#statusViewedList',
  '#status-list',
  '#channelsList',
  '.channels-cards-scroll',
  '#channelsModalList',
  '#callHistoryContainer',
  '#callHistoryFeed',
  '#calls-list',
  '#globalDropContainer',
  '#globalDropStreamList',
  '#globalDropThreadScrollable',
  '#globalDropProfileScrollable',
  '#nexHubGridScroll',
  '#nexHubBottomStrip',
  '#stickerDrawerOverlay',
  '#stickerGridContainer',
  '#settingsMainListView',
  '#settingsPaneContainer',
  '#settingsSearchResultsPanel'
];

const CULL_CONTAINERS = [
  { rootSel: '#contactList', rowSel: 'li.chat-list-item, li.group-item, li.contact-item, li.chat-item', useViewportRoot: true },
  { rootSel: '#groupsList', rowSel: 'li.chat-list-item, li.group-item, li.chat-item', useViewportRoot: true },
  { rootSel: '#archivedList', rowSel: 'li.chat-list-item, li.contact-item, li.chat-item', useViewportRoot: true },
  { rootSel: '#messages-area', rowSel: '.message-wrapper, .nex-msg-wrapper', useViewportRoot: false },
  { rootSel: '.nex-virtual-scroller-rendered', rowSel: '.nex-msg-wrapper, .message-wrapper', useViewportRoot: false, scrollRootSel: '#messages-area' },
  { rootSel: '#callHistoryFeed', rowSel: '.call-history-item, .call-log-item, .call-log-card', useViewportRoot: true },
  { rootSel: '#calls-list', rowSel: '.call-history-item, .call-log-item, .call-log-card', useViewportRoot: true },
  { rootSel: '#statusHorizontalFeed', rowSel: '.status-story-card, .status-circle-item', useViewportRoot: false, scrollRootSel: '#statusHorizontalList', rootMargin: '0px 420px', preserveWidth: true },
  { rootSel: '#nexMoodRippleStrip', rowSel: '.nex-mood-strip-item, .nex-mood-card, .status-story-card', useViewportRoot: false, rootMargin: '0px 420px', preserveWidth: true },
  { rootSel: '#statusRecentList', rowSel: '.status-row-item, .status-story-card', useViewportRoot: true },
  { rootSel: '#statusViewedList', rowSel: '.status-row-item, .status-story-card', useViewportRoot: true },
  { rootSel: '#status-list', rowSel: '.status-row-item, .status-story-card', useViewportRoot: true },
  { rootSel: '#channelsList', rowSel: '.updates-channel-item, .channel-list-item', useViewportRoot: true },
  { rootSel: '.channels-cards-scroll', rowSel: '.channel-spotlight-card', useViewportRoot: false, rootMargin: '0px 360px', preserveWidth: true },
  { rootSel: '#channelsModalList', rowSel: '.updates-channel-item, .channel-list-item, .channel-modal-item', useViewportRoot: false },
  { rootSel: '#nexHubGrid', rowSel: '.nex-hub-sticker-tile, .nex-hub-emoji-tile', useViewportRoot: false, scrollRootSel: '#nexHubGridScroll', rootMargin: '420px 0px', preserveWidth: true },
  { rootSel: '#stickerGridContainer', rowSel: '.sticker-tile-item', useViewportRoot: false, rootMargin: '420px 0px', preserveWidth: true }
];

const IMAGE_HYDRATE_SELECTOR = [
  '#contactList img',
  '#groupsList img',
  '#archivedList img',
  '#messages-area img',
  '#statusHorizontalList img',
  '#nexMoodRippleStrip img',
  '#statusRecentList img',
  '#statusViewedList img',
  '#status-list img',
  '#channelsList img',
  '#channelsModalList img',
  '#callHistoryFeed img',
  '#calls-list img',
  '#globalDropStreamList img',
  '#globalDropThreadScrollable img',
  '#nexHubGrid img',
  '#stickerGridContainer img',
  '#settingsMainListView img'
].join(', ');

let _installed = false;
let _scrollReleaseTimer = 0;
let _lastNativeBoostAt = 0;
let _boostCalls = 0;
let _activeScrollEvents = 0;
let _imgHydrateScheduled = false;
let _rebindScheduled = false;
let _droppedFrames = 0;
let _totalSamples = 0;
let _lastFps = 60;
let _probeRunning = false;
let _lastCpuTier = 'low';
let _pausedVideoCount = 0;
let _boundTargetsCount = 0;
const _cullObservers = new Map();
const _observedRows = new WeakSet();
const _culledRows = new Set();
let _bodyMountObserver = null;
let _detailMountObserver = null;

function boostPriorityBurst() {
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (now - _lastNativeBoostAt > 2000) {
    _lastNativeBoostAt = now;
    _boostCalls++;
    Promise.resolve(boostNativeThreadPriority(-6)).catch(() => {});
  }
}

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

  boostPriorityBurst();
}

function hydrateImagesForSmoothDecode() {
  _imgHydrateScheduled = false;
  if (typeof document === 'undefined' || document.hidden) return;
  if (typeof window !== 'undefined' && typeof performance !== 'undefined' && window.__nexActiveScrollUntil > performance.now()) {
    return;
  }
  const imgs = document.querySelectorAll(IMAGE_HYDRATE_SELECTOR);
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

function scheduleDynamicRebind() {
  if (_rebindScheduled || typeof window === 'undefined') return;
  _rebindScheduled = true;
  setTimeout(() => {
    _rebindScheduled = false;
    bindScrollTargets();
    scheduleImageDecodePass();
  }, 90);
}

function _toggleRowVideos(row, visible) {
  const vids = row.querySelectorAll?.('video');
  if (!vids || !vids.length) return;
  for (let i = 0; i < vids.length; i++) {
    const v = vids[i];
    if (!v) continue;
    if (!visible) {
      if (!v.paused) {
        try { v.pause(); } catch (_) {}
        v.dataset.nexFpsPaused = '1';
        _pausedVideoCount++;
      }
    } else if (v.dataset.nexFpsPaused === '1') {
      delete v.dataset.nexFpsPaused;
      _pausedVideoCount = Math.max(0, _pausedVideoCount - 1);
      if (v.autoplay || v.classList.contains('message-sticker-video') || v.classList.contains('nex-hub-sticker-media')) {
        try { v.play().catch(() => {}); } catch (_) {}
      }
    }
  }
}

function _pruneDisconnectedCulledRows() {
  if (!_culledRows.size) return;
  _culledRows.forEach((el) => {
    if (!el || !el.isConnected) _culledRows.delete(el);
  });
}

function _ensureCullObserverFor(spec) {
  if (typeof document === 'undefined' || typeof IntersectionObserver !== 'function') return 0;
  const root = document.querySelector(spec.rootSel);
  if (!root) return 0;

  const scrollRoot = spec.useViewportRoot
    ? null
    : (spec.scrollRootSel ? (document.querySelector(spec.scrollRootSel) || root) : root);

  let entry = _cullObservers.get(spec.rootSel);
  if (!entry || entry.root !== root || entry.scrollRoot !== scrollRoot) {
    if (entry?.io) {
      try { entry.io.disconnect(); } catch (_) {}
    }
    if (entry?.mo) {
      try { entry.mo.disconnect(); } catch (_) {}
    }

    const pendingWrites = [];
    let flushId = 0;
    let flushScheduled = false;
    const flushCullWrites = () => {
      flushScheduled = false;
      flushId = 0;
      for (let i = 0; i < pendingWrites.length; i++) {
        const job = pendingWrites[i];
        const el = job.el;
        if (!el || !el.isConnected) {
          _culledRows.delete(el);
          continue;
        }
        if (job.visible) {
          if (el.classList.contains('nex-row-culled')) {
            el.classList.remove('nex-row-culled');
            el.style.removeProperty('--nex-row-h');
            if (el.dataset.nexCulledW) {
              delete el.dataset.nexCulledW;
              el.style.removeProperty('--nex-row-w');
            }
            _culledRows.delete(el);
          }
          _toggleRowVideos(el, true);
        } else {
          if (job.h > 20 && job.w > 20 && !el.classList.contains('nex-row-culled')) {
            el.style.setProperty('--nex-row-h', `${Math.round(job.h)}px`);
            if (spec.preserveWidth) {
              el.style.setProperty('--nex-row-w', `${Math.round(job.w)}px`);
              el.dataset.nexCulledW = '1';
            }
            el.classList.add('nex-row-culled');
            _culledRows.add(el);
          }
          _toggleRowVideos(el, false);
        }
      }
      pendingWrites.length = 0;
    };

    const io = new IntersectionObserver((obsEntries) => {
      if (!root.isConnected) return;
      for (let i = 0; i < obsEntries.length; i++) {
        const item = obsEntries[i];
        const el = item.target;
        if (!el || !el.isConnected) continue;
        // Skip hidden/collapsed tabs (`display: none` reports 0x0 rootBounds & 0x0 boundingClientRect)
        if (!item.isIntersecting) {
          const rb = item.rootBounds;
          if (rb && rb.height <= 0 && rb.width <= 0) continue;
          const rect = item.boundingClientRect;
          if (!rect || rect.height <= 20 || rect.width <= 20) continue;
          pendingWrites.push({ el, visible: false, h: rect.height, w: rect.width });
        } else {
          pendingWrites.push({ el, visible: true, h: 0, w: 0 });
        }
      }
      if (pendingWrites.length && !flushScheduled && typeof requestAnimationFrame === 'function') {
        flushScheduled = true;
        flushId = requestAnimationFrame(flushCullWrites);
      }
    }, {
      root: scrollRoot,
      rootMargin: spec.rootMargin || '750px 0px',
      threshold: 0
    });

    const observeNode = (node) => {
      if (!node || node.nodeType !== 1) return;
      if (node.matches && node.matches(spec.rowSel) && !_observedRows.has(node)) {
        _observedRows.add(node);
        io.observe(node);
      }
      if (node.children && node.children.length > 0 && node.querySelectorAll) {
        const nested = node.querySelectorAll(spec.rowSel);
        for (let k = 0; k < nested.length; k++) {
          const child = nested[k];
          if (!_observedRows.has(child)) {
            _observedRows.add(child);
            io.observe(child);
          }
        }
      }
    };

    let moTimer = 0;
    const queuedAdds = [];
    const drainQueuedAdds = () => {
      moTimer = 0;
      for (let i = 0; i < queuedAdds.length; i++) observeNode(queuedAdds[i]);
      queuedAdds.length = 0;
      _pruneDisconnectedCulledRows();
    };
    const mo = new MutationObserver((muts) => {
      for (let i = 0; i < muts.length; i++) {
        const added = muts[i].addedNodes;
        for (let j = 0; j < added.length; j++) queuedAdds.push(added[j]);
        const removed = muts[i].removedNodes;
        for (let j = 0; j < removed.length; j++) _culledRows.delete(removed[j]);
      }
      if (queuedAdds.length && !moTimer) {
        moTimer = setTimeout(drainQueuedAdds, 48);
      }
    });
    mo.observe(root, { childList: true });
    entry = { root, scrollRoot, io, mo };
    _cullObservers.set(spec.rootSel, entry);
  }

  let observedNow = 0;
  const rows = root.querySelectorAll(spec.rowSel);
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (!_observedRows.has(r)) {
      _observedRows.add(r);
      entry.io.observe(r);
      observedNow++;
    }
  }
  return observedNow;
}

function bindScrollTargets() {
  if (typeof document === 'undefined') return 0;
  let bound = 0;
  for (let i = 0; i < SCROLL_TARGETS.length; i++) {
    const el = document.querySelector(SCROLL_TARGETS[i]);
    if (!el || el.dataset.nexFpsBound === 'true') continue;
    el.dataset.nexFpsBound = 'true';
    el.addEventListener('scroll', markActiveScroll, { passive: true });
    el.addEventListener('wheel', markActiveScroll, { passive: true });
    el.addEventListener('touchstart', boostPriorityBurst, { passive: true });
    bound++;
    _boundTargetsCount++;
  }
  for (let i = 0; i < CULL_CONTAINERS.length; i++) {
    _ensureCullObserverFor(CULL_CONTAINERS[i]);
  }
  if (!_detailMountObserver && typeof MutationObserver === 'function') {
    const detailView = document.getElementById('chatDetailView');
    if (detailView) {
      _detailMountObserver = new MutationObserver((muts) => {
        for (let i = 0; i < muts.length; i++) {
          if (muts[i].addedNodes && muts[i].addedNodes.length) {
            scheduleDynamicRebind();
            break;
          }
        }
      });
      _detailMountObserver.observe(detailView, { childList: true });
    }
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

  bindScrollTargets();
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
      scheduleImageDecodePass();
    });
    host.on('plugin:loaded', () => {
      scheduleDynamicRebind();
    });
  }

  if (typeof window !== 'undefined') {
    ['nex:group-chat-opened', 'nex:mood-ripple-updated', 'nex:settings-opened'].forEach((evt) => {
      window.addEventListener(evt, scheduleDynamicRebind, { passive: true });
    });
  }

  if (typeof document !== 'undefined') {
    if (document.body && typeof MutationObserver === 'function' && !_bodyMountObserver) {
      _bodyMountObserver = new MutationObserver((muts) => {
        for (let i = 0; i < muts.length; i++) {
          if (muts[i].addedNodes && muts[i].addedNodes.length) {
            scheduleDynamicRebind();
            break;
          }
        }
      });
      _bodyMountObserver.observe(document.body, { childList: true });
    }
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (_scrollReleaseTimer) {
          clearTimeout(_scrollReleaseTimer);
          _scrollReleaseTimer = 0;
        }
        document.documentElement?.classList.remove('nex-active-scroll');
        Promise.resolve(boostNativeThreadPriority(0)).catch(() => {});
      } else {
        Promise.resolve(boostNativeThreadPriority(-4)).catch(() => {});
      }
    }, { passive: true });
  }

  if (typeof window !== 'undefined') {
    window.NexFpsEngine = {
      version: 3,
      markActiveScroll,
      bindScrollTargets,
      sampleFrameWindow,
      getMetrics() {
        _pruneDisconnectedCulledRows();
        return {
          installed: _installed,
          wasmEngine: getEngineMode(),
          cpuTier: _lastCpuTier,
          lowEndActive: Boolean(document.documentElement?.classList.contains('nex-low-end')),
          activeScroll: Boolean(document.documentElement?.classList.contains('nex-active-scroll')),
          activeScrollEvents: _activeScrollEvents,
          nativeBoostCalls: _boostCalls,
          culledRows: _culledRows.size,
          pausedVideos: _pausedVideoCount,
          lastFps: _lastFps,
          droppedFrames: _droppedFrames,
          boundTargets: _boundTargetsCount
        };
      }
    };
  }
}

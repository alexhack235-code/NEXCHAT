/**
 * NEXCHAT Two-Tier WhatsApp+ Media Engine
 * - Layer 1: Chat list text metadata (names, previews, timestamps, unread counts) stays eager (0ms).
 * - Layer 2: Chat list avatars lazy-load only visible rows (~10-15) with scroll-velocity predictive warmup & decode queue.
 * - Layer 3: Opened chat / group threads keep only 5-10 visible photos/GIFs hydrated at once with locked aspect placeholders.
 */

const SAFE_AVATAR_PROTOCOLS = /^(https?:\/\/|blob:|data:image\/)/i;
const WARM_AVATAR_LIMIT = 120;
const INITIAL_ABOVE_FOLD_COUNT = 12;
const HIGH_PRIORITY_AVATAR_COUNT = 5;
const MESSAGE_MEDIA_ACTIVE_LIMIT = 8; // Strict 5-10 active image window inside threads

const warmAvatarUrlCache = new Set();

function recordWarmAvatar(url) {
  if (!url) return;
  if (warmAvatarUrlCache.has(url)) {
    warmAvatarUrlCache.delete(url);
    warmAvatarUrlCache.add(url);
    return;
  }
  if (warmAvatarUrlCache.size >= WARM_AVATAR_LIMIT) {
    const oldest = warmAvatarUrlCache.values().next().value;
    if (oldest) warmAvatarUrlCache.delete(oldest);
  }
  warmAvatarUrlCache.add(url);
}

function getEffectiveNetworkConcurrency() {
  try {
    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (conn) {
      if (conn.saveData) return 2;
      if (conn.effectiveType === 'slow-2g' || conn.effectiveType === '2g' || conn.effectiveType === '3g') return 2;
    }
  } catch (_) {}
  return 4;
}

class NexAvatarWindowManager {
  constructor() {
    this.observedLists = new WeakMap();
    this.inFlightCount = 0;
    this.pendingQueue = [];
    this.pendingSet = new WeakSet();
    this.fastScrollCooldownTimer = null;
  }

  _revealPlaceholderOnly(img) {
    if (!img) return;
    img.style.setProperty('display', 'none', 'important');
    const ph = img.parentElement?.querySelector('.avatar-placeholder');
    if (ph) {
      ph.style.setProperty('display', 'flex', 'important');
      ph.classList.remove('hidden');
    }
  }

  _revealAvatarImage(img) {
    if (!img) return;
    img.style.setProperty('display', 'block', 'important');
    const ph = img.parentElement?.querySelector('.avatar-placeholder');
    if (ph) {
      ph.style.setProperty('display', 'none', 'important');
      ph.classList.add('hidden');
    }
  }

  _activateAvatarImmediately(img, priorityHigh = false) {
    if (!img || !img.isConnected) return false;
    const targetSrc = img.getAttribute('data-nex-avatar-src') || '';
    if (!SAFE_AVATAR_PROTOCOLS.test(targetSrc)) {
      this._revealPlaceholderOnly(img);
      return false;
    }
    if (img.dataset.nexAvatarState === 'loaded' && img.getAttribute('src') === targetSrc) {
      this._revealAvatarImage(img);
      return true;
    }
    if (img.dataset.nexAvatarState === 'loading' && img.getAttribute('src') === targetSrc) {
      return true;
    }

    img.dataset.nexAvatarState = 'loading';
    img.decoding = 'async';
    try {
      img.fetchPriority = priorityHigh ? 'high' : 'auto';
    } catch (_) {}

    const handleLoaded = () => {
      if (img.getAttribute('data-nex-avatar-src') !== targetSrc) return;
      img.dataset.nexAvatarState = 'loaded';
      recordWarmAvatar(targetSrc);
      const reveal = () => this._revealAvatarImage(img);
      if (typeof img.decode === 'function') {
        img.decode().then(reveal, reveal);
      } else {
        reveal();
      }
    };

    const handleError = () => {
      if (img.getAttribute('data-nex-avatar-src') !== targetSrc) return;
      img.dataset.nexAvatarState = 'error';
      this._revealPlaceholderOnly(img);
    };

    img.addEventListener('load', handleLoaded, { once: true });
    img.addEventListener('error', handleError, { once: true });
    img.src = targetSrc;

    if (img.complete && img.naturalWidth > 0) {
      handleLoaded();
    }
    return true;
  }

  _enqueueAvatar(img, highPriority = false) {
    if (!img || !img.isConnected) return;
    const targetSrc = img.getAttribute('data-nex-avatar-src') || '';
    if (!SAFE_AVATAR_PROTOCOLS.test(targetSrc)) return;
    if (img.dataset.nexAvatarState === 'loaded' && img.getAttribute('src') === targetSrc) return;

    // Warm hit: restore instantaneously without queue wait
    if (warmAvatarUrlCache.has(targetSrc) || targetSrc.startsWith('data:') || targetSrc.startsWith('blob:')) {
      this._activateAvatarImmediately(img, highPriority);
      return;
    }

    if (this.pendingSet.has(img)) return;
    this.pendingSet.add(img);
    if (highPriority) {
      this.pendingQueue.unshift(img);
    } else {
      this.pendingQueue.push(img);
    }
    this._drainQueue();
  }

  _drainQueue(state = null) {
    const budget = getEffectiveNetworkConcurrency();
    while (this.inFlightCount < budget && this.pendingQueue.length > 0) {
      const nextImg = this.pendingQueue.shift();
      if (!nextImg) continue;
      this.pendingSet.delete(nextImg);
      if (!nextImg.isConnected) continue;
      const targetSrc = nextImg.getAttribute('data-nex-avatar-src') || '';
      if (!targetSrc || nextImg.dataset.nexAvatarState === 'loaded') continue;

      this.inFlightCount++;
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        this.inFlightCount = Math.max(0, this.inFlightCount - 1);
        if (this.pendingQueue.length > 0) {
          queueMicrotask(() => this._drainQueue(state));
        }
      };

      nextImg.addEventListener('load', release, { once: true });
      nextImg.addEventListener('error', release, { once: true });
      setTimeout(release, 4500);
      this._activateAvatarImmediately(nextImg, false);
    }
  }

  _predictiveWarmAhead(listEl, state) {
    if (!listEl || !listEl.isConnected) return;
    const imgs = listEl.querySelectorAll('img.nex-lazy-avatar[data-nex-avatar-src]');
    if (!imgs.length) return;

    const listRect = listEl.getBoundingClientRect();
    const viewTop = listRect.height > 20 ? listRect.top : 0;
    const viewBottom = listRect.height > 20 ? listRect.bottom : (window.innerHeight || 800);
    const dir = state.scrollDir >= 0 ? 1 : -1;
    const aheadTop = dir > 0 ? viewTop - 120 : viewTop - 360;
    const aheadBottom = dir > 0 ? viewBottom + 360 : viewBottom + 120;

    let warmed = 0;
    for (let i = 0; i < imgs.length && warmed < 10; i++) {
      const img = imgs[i];
      if (img.dataset.nexAvatarState === 'loaded' || img.dataset.nexAvatarState === 'loading') continue;
      const r = img.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      if (r.bottom >= aheadTop && r.top <= aheadBottom) {
        const isDirectlyVisible = r.bottom >= viewTop && r.top <= viewBottom;
        this._enqueueAvatar(img, isDirectlyVisible);
        warmed++;
      }
    }
  }

  sync(listEl) {
    if (!listEl) return;
    let state = this.observedLists.get(listEl);
    if (!state) {
      state = {
        lastScrollTop: listEl.scrollTop || 0,
        lastScrollTs: performance.now(),
        scrollDir: 1,
        fastScrolling: false,
        settleTimer: null,
        io: null
      };

      const rootEl = listEl.scrollHeight > listEl.clientHeight + 8 ? listEl : null;
      if (typeof IntersectionObserver !== 'undefined') {
        state.io = new IntersectionObserver((entries) => {
          for (let i = 0; i < entries.length; i++) {
            const entry = entries[i];
            if (!entry.isIntersecting) continue;
            const img = entry.target;
            if (state.fastScrolling) {
              // Wait briefly for fling deceleration before decoding off-screen row
              continue;
            }
            this._enqueueAvatar(img, entry.intersectionRatio > 0.2);
          }
        }, {
          root: rootEl,
          rootMargin: '220px 0px 220px 0px',
          threshold: 0.01
        });
      }

      listEl.addEventListener('scroll', () => {
        const now = performance.now();
        const curTop = listEl.scrollTop || 0;
        const dy = curTop - state.lastScrollTop;
        const dt = Math.max(8, now - state.lastScrollTs);
        if (Math.abs(dy) > 2) {
          state.scrollDir = dy >= 0 ? 1 : -1;
        }
        const velocity = Math.abs(dy) / dt; // px/ms
        state.fastScrolling = velocity > 2.0;
        state.lastScrollTop = curTop;
        state.lastScrollTs = now;

        clearTimeout(state.settleTimer);
        state.settleTimer = setTimeout(() => {
          state.fastScrolling = false;
          this._predictiveWarmAhead(listEl, state);
        }, state.fastScrolling ? 95 : 40);
      }, { passive: true });

      this.observedLists.set(listEl, state);
    }

    const avatars = listEl.querySelectorAll('img.nex-lazy-avatar[data-nex-avatar-src]');
    for (let i = 0; i < avatars.length; i++) {
      const img = avatars[i];
      const targetSrc = img.getAttribute('data-nex-avatar-src') || '';
      if (!SAFE_AVATAR_PROTOCOLS.test(targetSrc)) continue;

      if (i < INITIAL_ABOVE_FOLD_COUNT || warmAvatarUrlCache.has(targetSrc)) {
        this._activateAvatarImmediately(img, i < HIGH_PRIORITY_AVATAR_COUNT);
      } else if (state.io) {
        if (img.dataset.nexAvatarObserved !== '1') {
          img.dataset.nexAvatarObserved = '1';
          state.io.observe(img);
        }
      } else {
        this._enqueueAvatar(img, false);
      }
    }
  }
}

class NexMessageMediaWindow {
  constructor(maxActive = MESSAGE_MEDIA_ACTIVE_LIMIT) {
    this.maxActive = Math.max(5, Math.min(10, maxActive));
    this.activeImages = new Map(); // img -> { url, wrap, lastSeenAt }
    this.io = null;
    this.currentRoot = null;
    this.prunedSinceLastIdle = false;
  }

  _ensureObserver(rootEl) {
    const resolvedRoot = rootEl && rootEl.scrollHeight > 0 ? rootEl : null;
    if (this.io && this.currentRoot === resolvedRoot) return this.io;
    if (this.io) {
      try { this.io.disconnect(); } catch (_) {}
    }
    this.currentRoot = resolvedRoot;
    if (typeof IntersectionObserver === 'undefined') return null;

    this.io = new IntersectionObserver((entries) => {
      const now = Date.now();
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        const img = entry.target;
        const wrap = img.closest('.nex-attachment-media-wrap, .message-media-wrap') || img.parentElement;
        const url = img.getAttribute('data-nex-media-src') || img.getAttribute('src') || '';
        if (!url) continue;

        if (entry.isIntersecting) {
          img.dataset.nexMediaVisible = '1';
          this.hydrate(img, wrap, url, now);
        } else {
          img.dataset.nexMediaVisible = '0';
        }
      }
      this.trimWindow();
    }, {
      root: resolvedRoot,
      rootMargin: '280px 0px 280px 0px',
      threshold: 0.01
    });

    return this.io;
  }

  hydrate(img, wrap, url, now = Date.now()) {
    if (!img || !url) return;
    if (wrap && !wrap.style.minHeight && img.naturalHeight > 0) {
      wrap.style.minHeight = `${Math.min(320, Math.max(120, Math.round(img.getBoundingClientRect().height || 180)))}px`;
    }
    if (img.getAttribute('src') !== url) {
      img.decoding = 'async';
      img.loading = 'lazy';
      img.src = url;
    }
    img.style.opacity = '1';
    this.activeImages.set(img, { url, wrap, lastSeenAt: now });
    this.trimWindow();
  }

  trimWindow() {
    if (this.activeImages.size <= this.maxActive) return;

    const candidates = [];
    for (const [img, info] of this.activeImages.entries()) {
      if (!img.isConnected) {
        this.activeImages.delete(img);
        continue;
      }
      if (img.dataset.nexMediaVisible === '1') continue;
      // Never unload local data:/blob: unsent uploads or failed images
      if (!/^https?:\/\//i.test(info.url)) continue;
      candidates.push([img, info.lastSeenAt]);
    }

    if (this.activeImages.size <= this.maxActive || candidates.length === 0) return;
    candidates.sort((a, b) => a[1] - b[1]);

    for (let i = 0; i < candidates.length && this.activeImages.size > this.maxActive; i++) {
      const [img] = candidates[i];
      const info = this.activeImages.get(img);
      if (!info) continue;
      if (info.wrap && !info.wrap.style.minHeight) {
        const h = Math.round(img.getBoundingClientRect().height || 180);
        if (h > 40) info.wrap.style.minHeight = `${Math.min(320, h)}px`;
      }
      img.setAttribute('data-nex-media-src', info.url);
      img.style.opacity = '0.15';
      img.removeAttribute('src');
      this.activeImages.delete(img);
    }
  }

  register(wrap, img, url, rootEl = null) {
    if (!img || !url) return;
    img.setAttribute('data-nex-media-src', url);
    img.loading = 'lazy';
    img.decoding = 'async';
    img.style.transition = img.style.transition || 'opacity 0.16s ease';
    if (wrap && !wrap.style.minHeight && !img.classList.contains('is-gif-attachment')) {
      wrap.style.minHeight = '140px';
    }
    const feedRoot = rootEl || document.getElementById('messagesArea');
    const io = this._ensureObserver(feedRoot);

    // Activate immediately if near bottom or already within active window budget
    if (this.activeImages.size < this.maxActive || !/^https?:\/\//i.test(url)) {
      this.hydrate(img, wrap, url);
    }
    if (io) {
      io.observe(img);
    } else {
      this.hydrate(img, wrap, url);
    }
  }
}

export const avatarWindow = new NexAvatarWindowManager();
export const messageMediaWindow = new NexMessageMediaWindow(MESSAGE_MEDIA_ACTIVE_LIMIT);

export function isWarmAvatarUrl(url) {
  return Boolean(url && warmAvatarUrlCache.has(url));
}

export function attachAvatarLazyWindow(listEl) {
  avatarWindow.sync(listEl);
}

export function registerChatMediaLazy(wrap, img, url, rootEl = null) {
  messageMediaWindow.register(wrap, img, url, rootEl);
}

if (typeof window !== 'undefined') {
  window.NexLazyMediaWindow = {
    avatarWindow,
    messageMediaWindow,
    isWarmAvatarUrl,
    attachAvatarLazyWindow,
    registerChatMediaLazy
  };
}

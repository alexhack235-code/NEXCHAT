/**
 * =============================================================================
 * NEXCHAT GLOBAL DROP VIRTUALIZATION & SINGLE-VIDEO OBSERVER
 * (src/js/global-drop-virtual.js)
 * Windowed feed rendering with height cache spacers (.x-virtual-spacer),
 * scrollTop restoration, X-style skeletons, and single active muted feed video.
 * Strictly 0 Unicode Emojis | Windows CRLF safe ES module
 * =============================================================================
 */

export class GlobalDropVirtualList {
  constructor(options = {}) {
    this.container = options.container || null;
    this.scrollContainer = options.scrollContainer || null;
    this.buildCard = typeof options.buildCard === 'function' ? options.buildCard : null;
    this.patchCard = typeof options.patchCard === 'function' ? options.patchCard : null;
    this.onWindowRendered = typeof options.onWindowRendered === 'function' ? options.onWindowRendered : null;
    this.overscan = Math.max(2, Number(options.overscan) || 5);
    this.defaultHeight = Math.max(120, Number(options.defaultHeight) || 240);
    this.items = [];
    this.heightCache = new Map();
    this.mountedCards = new Map();
    this.topSpacer = null;
    this.bottomSpacer = null;
    this.range = { start: 0, end: -1 };
    this._rafId = null;
    this._resizeObserver = null;
    this._savedScrollTop = 0;
    this._scrollBoundEl = null;
    this._onScroll = () => this.scheduleUpdate();
    this._onResize = () => this.scheduleUpdate();
    this._initObservers();
  }

  _initObservers() {
    if (typeof ResizeObserver === 'function') {
      this._resizeObserver = new ResizeObserver((entries) => {
        let changed = false;
        for (const entry of entries) {
          const el = entry.target;
          const id = el?.dataset?.dropId;
          if (!id) continue;
          const h = Math.round(entry.contentRect?.height || el.offsetHeight || 0);
          if (h > 40 && this.heightCache.get(id) !== h) {
            this.heightCache.set(id, h);
            changed = true;
          }
        }
        if (changed) {
          this._updateSpacerHeightsOnly();
        }
      });
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', this._onResize, { passive: true });
    }
  }

  setTargets(container, scrollContainer = null) {
    if (container && container !== this.container) {
      this.container = container;
    }
    const nextScrollEl = scrollContainer || this._resolveScrollParent(this.container);
    if (nextScrollEl !== this._scrollBoundEl) {
      if (this._scrollBoundEl) {
        this._scrollBoundEl.removeEventListener('scroll', this._onScroll);
      }
      this._scrollBoundEl = nextScrollEl;
      this.scrollContainer = nextScrollEl;
      if (nextScrollEl) {
        nextScrollEl.addEventListener('scroll', this._onScroll, { passive: true });
      }
    }
  }

  _resolveScrollParent(el) {
    if (!el) return typeof window !== 'undefined' ? window : null;
    const gd = document.getElementById('globalDropContainer');
    if (gd && (el === gd || gd.contains(el))) return gd;
    return typeof window !== 'undefined' ? window : null;
  }

  saveScrollPosition() {
    const sc = this.scrollContainer || this._resolveScrollParent(this.container);
    if (!sc) return 0;
    const y = sc === window
      ? (window.scrollY || document.documentElement.scrollTop || 0)
      : (sc.scrollTop || 0);
    this._savedScrollTop = Math.max(0, y);
    return this._savedScrollTop;
  }

  restoreScrollPosition(targetScrollTop = null) {
    const y = targetScrollTop != null ? Math.max(0, Number(targetScrollTop) || 0) : this._savedScrollTop;
    const sc = this.scrollContainer || this._resolveScrollParent(this.container);
    if (!sc) return;
    requestAnimationFrame(() => {
      if (sc === window) {
        window.scrollTo(0, y);
      } else {
        sc.scrollTop = y;
      }
      this.update(true);
    });
  }

  _ensureSpacers() {
    if (!this.container) return;
    if (!this.topSpacer || !this.topSpacer.isConnected) {
      this.topSpacer = this.container.querySelector(':scope > .x-virtual-spacer.is-top') || document.createElement('div');
      this.topSpacer.className = 'x-virtual-spacer is-top';
      this.topSpacer.removeAttribute('aria-hidden');
      this.topSpacer.setAttribute('role', 'presentation');
    }
    if (!this.bottomSpacer || !this.bottomSpacer.isConnected) {
      this.bottomSpacer = this.container.querySelector(':scope > .x-virtual-spacer.is-bottom') || document.createElement('div');
      this.bottomSpacer.className = 'x-virtual-spacer is-bottom';
      this.bottomSpacer.removeAttribute('aria-hidden');
      this.bottomSpacer.setAttribute('role', 'presentation');
    }
  }

  _getItemHeight(item) {
    const id = item?.id;
    if (id && this.heightCache.has(id)) {
      return this.heightCache.get(id);
    }
    return this.defaultHeight;
  }

  _getViewportBounds() {
    if (!this.container) return { top: 0, bottom: 900 };
    const sc = this.scrollContainer || this._resolveScrollParent(this.container);
    const containerRect = this.container.getBoundingClientRect();
    let viewTop;
    let viewBottom;
    if (sc && sc !== window && typeof sc.getBoundingClientRect === 'function') {
      const scRect = sc.getBoundingClientRect();
      viewTop = scRect.top - containerRect.top;
      viewBottom = scRect.bottom - containerRect.top;
    } else {
      const vh = typeof window !== 'undefined' ? (window.innerHeight || 800) : 800;
      viewTop = -containerRect.top;
      viewBottom = vh - containerRect.top;
    }
    return {
      top: Math.max(0, viewTop),
      bottom: Math.max(0, viewBottom)
    };
  }

  _computeRange() {
    const len = this.items.length;
    if (!len) return { start: 0, end: -1, topHeight: 0, bottomHeight: 0 };
    if (len <= this.overscan * 2 + 4) {
      return { start: 0, end: len - 1, topHeight: 0, bottomHeight: 0 };
    }

    const { top, bottom } = this._getViewportBounds();
    const offsets = new Array(len + 1);
    offsets[0] = 0;
    for (let i = 0; i < len; i++) {
      offsets[i + 1] = offsets[i] + this._getItemHeight(this.items[i]);
    }

    let firstVisible = 0;
    while (firstVisible < len - 1 && offsets[firstVisible + 1] < top) {
      firstVisible++;
    }
    let lastVisible = firstVisible;
    while (lastVisible < len - 1 && offsets[lastVisible] < bottom) {
      lastVisible++;
    }

    const start = Math.max(0, firstVisible - this.overscan);
    const end = Math.min(len - 1, lastVisible + this.overscan);
    const topHeight = offsets[start];
    const bottomHeight = Math.max(0, offsets[len] - offsets[end + 1]);
    return { start, end, topHeight, bottomHeight };
  }

  _updateSpacerHeightsOnly() {
    if (!this.container || !this.items.length) return;
    const len = this.items.length;
    const start = Math.max(0, Math.min(this.range.start, len - 1));
    const end = Math.max(start, Math.min(this.range.end, len - 1));
    let topHeight = 0;
    for (let i = 0; i < start; i++) topHeight += this._getItemHeight(this.items[i]);
    let bottomHeight = 0;
    for (let i = end + 1; i < len; i++) bottomHeight += this._getItemHeight(this.items[i]);
    if (this.topSpacer) this.topSpacer.style.height = `${Math.round(topHeight)}px`;
    if (this.bottomSpacer) this.bottomSpacer.style.height = `${Math.round(bottomHeight)}px`;
  }

  setItems(items, options = {}) {
    this.items = Array.isArray(items) ? items : [];
    if (options.container || options.scrollContainer) {
      this.setTargets(options.container, options.scrollContainer);
    }
    this.update(true, Boolean(options.patchExisting));
  }

  scheduleUpdate() {
    if (this._rafId !== null) return;
    this._rafId = requestAnimationFrame(() => {
      this._rafId = null;
      this.update(false, false);
    });
  }

  update(forceReconcile = false, patchExisting = false) {
    if (!this.container) return;
    if (!this.items.length) {
      this.clear();
      return;
    }

    this._ensureSpacers();
    const next = this._computeRange();
    if (!forceReconcile && next.start === this.range.start && next.end === this.range.end) {
      return;
    }
    this.range = { start: next.start, end: next.end };

    // Anchor geo banner at top if present
    const geoBanner = this.container.querySelector(':scope > .x-geo-filter-banner');
    if (geoBanner) {
      if (geoBanner.nextElementSibling !== this.topSpacer) {
        this.container.insertBefore(this.topSpacer, geoBanner.nextElementSibling);
      }
    } else if (this.container.firstElementChild !== this.topSpacer) {
      this.container.prepend(this.topSpacer);
    }

    const loadMoreSentinel = this.container.querySelector(':scope > .x-stream-load-more-wrap');
    if (loadMoreSentinel) {
      if (this.bottomSpacer.nextElementSibling !== loadMoreSentinel) {
        this.container.insertBefore(this.bottomSpacer, loadMoreSentinel);
      }
    } else if (this.container.lastElementChild !== this.bottomSpacer) {
      this.container.appendChild(this.bottomSpacer);
    }

    this.topSpacer.style.height = `${Math.round(next.topHeight)}px`;
    this.bottomSpacer.style.height = `${Math.round(next.bottomHeight)}px`;

    const visibleItems = this.items.slice(next.start, next.end + 1);
    const visibleIds = new Set(visibleItems.map((d) => d.id));

    // Measure & unmount cards outside window
    this.container.querySelectorAll(':scope > .global-drop-card').forEach((cardEl) => {
      const id = cardEl.dataset.dropId;
      if (!id || !visibleIds.has(id)) {
        const measured = Math.round(cardEl.offsetHeight || 0);
        if (id && measured > 40) this.heightCache.set(id, measured);
        if (this._resizeObserver) {
          try { this._resizeObserver.unobserve(cardEl); } catch (_) {}
        }
        cardEl.querySelectorAll('video').forEach((v) => {
          try { if (!v.paused) v.pause(); } catch (_) {}
        });
        cardEl.remove();
        if (id) this.mountedCards.delete(id);
      } else {
        this.mountedCards.set(id, cardEl);
      }
    });

    // Reverse pass insertion between topSpacer and bottomSpacer
    let nextRefNode = this.bottomSpacer;
    for (let i = visibleItems.length - 1; i >= 0; i--) {
      const item = visibleItems[i];
      let card = this.mountedCards.get(item.id);
      if (card) {
        if (patchExisting && this.patchCard) {
          this.patchCard(card, item);
        }
        if (card.nextElementSibling !== nextRefNode) {
          this.container.insertBefore(card, nextRefNode);
        }
      } else if (this.buildCard) {
        card = this.buildCard(item);
        if (card) {
          this.mountedCards.set(item.id, card);
          this.container.insertBefore(card, nextRefNode);
          if (this._resizeObserver) {
            try { this._resizeObserver.observe(card); } catch (_) {}
          }
          const h = Math.round(card.offsetHeight || 0);
          if (h > 40) this.heightCache.set(item.id, h);
        }
      }
      if (card) nextRefNode = card;
    }

    if (this.onWindowRendered) {
      this.onWindowRendered(visibleItems, this.range);
    }
  }

  clear() {
    this.items = [];
    this.range = { start: 0, end: -1 };
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
    this.mountedCards.forEach((card) => {
      if (this._resizeObserver) {
        try { this._resizeObserver.unobserve(card); } catch (_) {}
      }
      card.remove();
    });
    this.mountedCards.clear();
    if (this.topSpacer && this.topSpacer.parentNode) this.topSpacer.remove();
    if (this.bottomSpacer && this.bottomSpacer.parentNode) this.bottomSpacer.remove();
  }

  destroy() {
    this.clear();
    if (this._scrollBoundEl) {
      this._scrollBoundEl.removeEventListener('scroll', this._onScroll);
      this._scrollBoundEl = null;
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('resize', this._onResize);
    }
    if (this._resizeObserver) {
      try { this._resizeObserver.disconnect(); } catch (_) {}
      this._resizeObserver = null;
    }
  }
}

export class GlobalDropFeedVideoController {
  constructor(options = {}) {
    this.rootSelector = options.rootSelector || '#globalDropStreamList';
    this.scrollRoot = options.scrollRoot || null;
    this.ratios = new Map();
    this.activeVideo = null;
    this.userPausedVideos = new WeakSet();
    this.observer = null;
    this._evalRaf = null;
    this._ensureObserver();
  }

  _ensureObserver() {
    if (typeof IntersectionObserver !== 'function') return;
    if (this.observer) {
      try { this.observer.disconnect(); } catch (_) {}
    }
    const rootEl = this.scrollRoot || document.getElementById('globalDropContainer') || null;
    this.observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const video = entry.target;
        if (!video || !video.isConnected) {
          this.ratios.delete(video);
          continue;
        }
        if (entry.isIntersecting && entry.intersectionRatio > 0) {
          this.ratios.set(video, entry.intersectionRatio);
        } else {
          this.ratios.set(video, 0);
          if (!video.paused) {
            try { video.pause(); } catch (_) {}
          }
          if (this.activeVideo === video) {
            this.activeVideo = null;
          }
        }
      }
      this.scheduleEvaluate();
    }, {
      root: rootEl,
      threshold: [0, 0.25, 0.5, 0.65, 0.85, 1]
    });
  }

  setScrollRoot(scrollRoot) {
    if (scrollRoot === this.scrollRoot) return;
    this.scrollRoot = scrollRoot;
    this._ensureObserver();
    this.refresh(document.querySelector(this.rootSelector));
  }

  observeVideo(video) {
    if (!video || !this.observer) return;
    if (video.dataset.gdFeedVideoObserved === 'true') return;
    video.dataset.gdFeedVideoObserved = 'true';
    this.ratios.set(video, 0);
    this.observer.observe(video);
  }

  unobserveVideo(video) {
    if (!video) return;
    this.ratios.delete(video);
    if (this.observer) {
      try { this.observer.unobserve(video); } catch (_) {}
    }
    if (this.activeVideo === video) {
      this.activeVideo = null;
    }
  }

  refresh(container = document.querySelector(this.rootSelector)) {
    if (!container) return;
    const liveVideos = new Set(container.querySelectorAll('video.x-feed-video-player'));
    for (const v of Array.from(this.ratios.keys())) {
      if (!liveVideos.has(v) || !v.isConnected) {
        this.unobserveVideo(v);
      }
    }
    liveVideos.forEach((v) => this.observeVideo(v));
    this.scheduleEvaluate();
  }

  pauseAll(exceptVideo = null) {
    document.querySelectorAll('#globalDropStreamList video, #globalDropProfileStream video').forEach((v) => {
      if (v && v !== exceptVideo && !v.paused) {
        try { v.pause(); } catch (_) {}
      }
    });
    if (!exceptVideo) {
      this.activeVideo = null;
    }
  }

  markUserPaused(video, paused) {
    if (!video) return;
    if (paused) {
      this.userPausedVideos.add(video);
    } else {
      this.userPausedVideos.delete(video);
    }
  }

  scheduleEvaluate() {
    if (this._evalRaf !== null) return;
    this._evalRaf = requestAnimationFrame(() => {
      this._evalRaf = null;
      this.evaluate();
    });
  }

  evaluate() {
    const app = document.querySelector('.app');
    const activeSection = app?.dataset?.activeSection || document.body?.dataset?.activeSection;
    if (activeSection && activeSection !== 'global-drop') {
      this.pauseAll(null);
      return;
    }

    const repliesDrawer = document.getElementById('globalDropRepliesDrawer');
    if (repliesDrawer && repliesDrawer.style.display && repliesDrawer.style.display !== 'none') {
      this.pauseAll(null);
      return;
    }

    let bestVideo = null;
    let bestRatio = 0.45;
    for (const [video, ratio] of this.ratios.entries()) {
      if (!video || !video.isConnected) {
        this.ratios.delete(video);
        continue;
      }
      if (this.userPausedVideos.has(video)) continue;
      if (ratio > bestRatio) {
        bestRatio = ratio;
        bestVideo = video;
      }
    }

    for (const video of this.ratios.keys()) {
      if (video !== bestVideo && video.isConnected && !video.paused) {
        try { video.pause(); } catch (_) {}
      }
    }

    if (bestVideo && bestVideo !== this.activeVideo) {
      this.activeVideo = bestVideo;
    } else if (!bestVideo) {
      this.activeVideo = null;
    }

    if (bestVideo && bestVideo.paused) {
      bestVideo.muted = true;
      bestVideo.loop = true;
      bestVideo.playsInline = true;
      const p = bestVideo.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {});
      }
    }
  }
}

export function buildFeedSkeletonHtml(count = 4) {
  const safeCount = Math.max(1, Math.min(8, Number(count) || 4));
  let html = '';
  for (let i = 0; i < safeCount; i++) {
    const withMedia = i % 2 === 0;
    html += `
      <div class="x-drop-skeleton-row" role="presentation">
        <div class="x-skeleton-avatar"></div>
        <div class="x-skeleton-body">
          <div class="x-skeleton-line short"></div>
          <div class="x-skeleton-line long"></div>
          <div class="x-skeleton-line medium"></div>
          ${withMedia ? '<div class="x-skeleton-media"></div>' : ''}
        </div>
      </div>
    `;
  }
  return html;
}

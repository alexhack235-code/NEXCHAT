/**
 * VirtualScroller - High-performance resilient scroller engine for chat messages
 * 
 * Flow-based DOM engine with key-based element reconciliation, native GPU scrolling,
 * and auto-scroll-to-bottom. Solves message overlapping, ghost text, floating stickers,
 * and layout desynchronization.
 */

const SCROLL_TO_BOTTOM_THRESHOLD = 150;
const LOAD_MORE_THRESHOLD = 200;
const ITEM_GAP_PX = 4;

export class VirtualScroller {
  /**
   * @param {HTMLElement} container - The scroll container element
   * @param {Object} options
   * @param {number} [options.estimatedItemHeight=72]
   * @param {number} [options.overscan=8]
   * @param {Function} options.renderItem - (item, element, index) => void
   * @param {Function} [options.onRemoveItem] - Called when an item DOM node is recycled/removed/destroyed
   * @param {Function} [options.onLoadMore] - Called when scrolled near top
   * @param {Function} [options.onBottomReached] - Called when scrolled to bottom
   * @param {Function} [options.onVisibleRangeChange]
   */
  constructor(container, options = {}) {
    this._container = container;
    this._estimatedItemHeight = Math.max(24, Number(options.estimatedItemHeight) || 72);
    const rawOverscan = Number(options.overscan);
    this._overscan = Number.isFinite(rawOverscan) && rawOverscan > 0
      ? Math.min(16, Math.max(2, Math.floor(rawOverscan)))
      : 8;
    this._renderItem = options.renderItem;
    this._onRemoveItem = typeof options.onRemoveItem === 'function'
      ? options.onRemoveItem
      : (typeof options.cleanupItem === 'function' ? options.cleanupItem : null);
    this._onLoadMore = options.onLoadMore;
    this._onBottomReached = options.onBottomReached;
    this._onVisibleRangeChange = options.onVisibleRangeChange;

    /** @type {Array<Object>} All items */
    this._items = [];

    /** @type {Map<string, HTMLElement>} Active windowed DOM node pool keyed by item ID */
    this._nodePool = new Map();

    /** @type {Map<string, number>} Measured heights keyed by item ID */
    this._heightCache = new Map();

    /** @type {Set<string>} Tracks previously seen IDs so scroll-windowing does not replay enter animations */
    this._seenIds = new Set();

    /** @type {number} Current visible window start index */
    this._visibleStart = 0;

    /** @type {number} Current visible window end index */
    this._visibleEnd = -1;

    /** @type {number} Cached container clientHeight */
    this._clientHeight = 0;

    /** @type {number} Current scroll offset */
    this._scrollTop = 0;

    /** @type {boolean} Whether auto-scroll to bottom is active */
    this._isNearBottom = true;

    /** @type {boolean} Loading more (pagination) */
    this._isLoadingMore = false;

    /** @type {boolean} Suppresses auto-scroll during prepend anchor restoration */
    this._isPrepending = false;

    /** @type {boolean} Tracks active smooth scroll-to-bottom animation */
    this._isScrollingToBottom = false;

    /** @type {number|null} Safety timer for smooth scroll-to-bottom completion */
    this._scrollToBottomTimer = null;

    /** @type {boolean} Tracks whether initial scrollToBottom has run */
    this._hasInitialScroll = false;

    /** @type {number} Timestamp of last explicit user scroll-up/gesture */
    this._lastUserScrollUpAt = 0;

    /** @type {number|null} RAF handle */
    this._rafHandle = null;

    /** @type {number|null} Scroll rAF throttle handle */
    this._scrollRafId = null;

    /** @type {number|null} ResizeObserver rAF throttle handle */
    this._resizeRafId = null;

    /** @type {number|null} Auto-scroll rAF handle */
    this._autoScrollRafId = null;

    /** @type {number|null} Prepend anchor settle rAF handle */
    this._prependRafId = null;

    /** @type {number} Last observed contentRect height */
    this._lastObservedHeight = 0;

    /** @type {number|null} Last measured container clientHeight for resize anchoring */
    this._lastClientHeight = 0;

    /** @type {number|null} Touch gesture start Y for cumulative upward scroll detection */
    this._touchStartY = null;

    /** @type {number|null} Touch gesture last Y */
    this._touchLastY = null;

    /** @type {Object|null} Saved container inline styles restored on destroy() */
    this._savedContainerStyles = null;

    /** @type {boolean} Destroyed */
    this._destroyed = false;

    // Build internal DOM structure
    this._setupDOM();
    this._bindEvents();
  }

  /**
   * Build the internal DOM structure:
   * container > natural flow content wrapper
   */
  _setupDOM() {
    this._savedContainerStyles = {
      overflowY: this._container.style.overflowY,
      overflowX: this._container.style.overflowX,
      position: this._container.style.position,
      minHeight: this._container.style.minHeight,
      overscrollBehaviorY: this._container.style.overscrollBehaviorY,
      scrollBehavior: this._container.style.scrollBehavior,
      touchAction: this._container.style.touchAction,
      webkitOverflowScrolling: this._container.style.webkitOverflowScrolling,
      contain: this._container.style.contain,
      overflowAnchor: this._container.style.overflowAnchor
    };

    this._container.classList.add('nex-virtual-scroller');
    this._container.style.overflowY = 'auto';
    this._container.style.overflowX = 'hidden';
    this._container.style.position = 'relative';
    this._container.style.minHeight = '0';
    this._container.style.overscrollBehaviorY = 'contain';
    this._container.style.setProperty('scroll-behavior', 'auto', 'important');
    this._container.style.setProperty('overflow-anchor', 'none', 'important');
    this._container.style.touchAction = 'pan-y';
    this._container.style.webkitOverflowScrolling = 'touch';
    this._container.style.contain = 'layout style';

    // Content wrapper in natural document flow (flex: 1 0 auto prevents column-flex shrink while keeping short threads bottom-aligned)
    this._content = document.createElement('div');
    this._content.classList.add('nex-virtual-scroller-content');
    this._content.style.position = 'relative';
    this._content.style.width = '100%';
    this._content.style.minHeight = '100%';
    this._content.style.flex = '1 0 auto';
    this._content.style.touchAction = 'pan-y';
    this._content.style.display = 'flex';
    this._content.style.flexDirection = 'column';
    this._content.style.justifyContent = 'flex-start';
    this._content.style.boxSizing = 'border-box';
    this._content.style.padding = '8px 12px 24px 12px';
    this._content.style.gap = '6px';

    // Rendered items container (flex column, pushed down by margin-top:auto so upward overflow always scrolls)
    this._rendered = document.createElement('div');
    this._rendered.className = 'nex-virtual-scroller-rendered';
    this._rendered.style.display = 'flex';
    this._rendered.style.flexDirection = 'column';
    this._rendered.style.flexShrink = '0';
    this._rendered.style.width = '100%';
    this._rendered.style.marginTop = 'auto';
    this._rendered.style.position = 'relative';
    this._rendered.style.boxSizing = 'border-box';
    this._rendered.style.gap = '4px';
    this._rendered.style.contain = 'layout style';

    this._content.appendChild(this._rendered);

    // Mount into container and reset any stale scroll offset from a previous chat
    this._container.innerHTML = '';
    this._container.appendChild(this._content);
    this._container.scrollTop = 0;
    this._scrollTop = 0;

    // Scroll-to-bottom FAB
    this._scrollToBottomBtn = document.createElement('button');
    this._scrollToBottomBtn.classList.add('nex-scroll-to-bottom');
    this._scrollToBottomBtn.innerHTML = '<i class="fa-solid fa-chevron-down"></i>';
    this._scrollToBottomBtn.style.display = 'none';
    this._onScrollToBottomClick = () => this.scrollToBottom(true);
    this._scrollToBottomBtn.addEventListener('click', this._onScrollToBottomClick);
    this._container.parentElement?.appendChild(this._scrollToBottomBtn);
  }

  /**
   * Bind scroll and resize events
   */
  _bindEvents() {
    this._onScroll = this._handleScroll.bind(this);
    this._onWheel = (e) => {
      if (e && e.deltaY < 0) {
        this._isScrollingToBottom = false;
        this._lastUserScrollUpAt = Date.now();
        if (this._isNearBottom) {
          this._isNearBottom = false;
          this._syncScrollToBottomButton();
        }
      }
    };
    this._touchStartY = null;
    this._touchLastY = null;
    this._onTouchStart = (e) => {
      const y = e?.touches?.[0]?.clientY ?? null;
      this._touchStartY = y;
      this._touchLastY = y;
    };
    this._onTouchMove = (e) => {
      const y = e?.touches?.[0]?.clientY;
      if (typeof y === 'number') {
        const stepUp = typeof this._touchLastY === 'number' && (y - this._touchLastY > 4);
        const cumulativeUp = typeof this._touchStartY === 'number' && (y - this._touchStartY > 8);
        if (stepUp || cumulativeUp) {
          this._isScrollingToBottom = false;
          this._lastUserScrollUpAt = Date.now();
          if (this._isNearBottom) {
            this._isNearBottom = false;
            this._syncScrollToBottomButton();
          }
        }
        this._touchLastY = y;
      }
    };
    this._onTouchEnd = () => {
      this._touchStartY = null;
      this._touchLastY = null;
    };
    this._container.addEventListener('scroll', this._onScroll, { passive: true });
    this._container.addEventListener('wheel', this._onWheel, { passive: true });
    this._container.addEventListener('touchstart', this._onTouchStart, { passive: true });
    this._container.addEventListener('touchmove', this._onTouchMove, { passive: true });
    this._container.addEventListener('touchend', this._onTouchEnd, { passive: true });
    this._container.addEventListener('touchcancel', this._onTouchEnd, { passive: true });

    this._resizeObserver = new ResizeObserver((entries) => {
      if (this._destroyed) return;
      const prevClientHeight = this._lastClientHeight || this._clientHeight;
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        if (entry.target === this._container) {
          const obsHeight = entry.contentRect ? entry.contentRect.height : 0;
          this._lastObservedHeight = obsHeight;
          if (obsHeight > 0) {
            this._clientHeight = obsHeight;
          }
        }
      }
      if (this._resizeRafId != null) return;
      this._resizeRafId = requestAnimationFrame(() => {
        this._resizeRafId = null;
        if (this._destroyed || this._isPrepending || this._isScrollingToBottom || !this._container || !this._container.isConnected) return;
        const curClientHeight = this._container.clientHeight || this._lastObservedHeight;
        if (curClientHeight <= 0) return;
        this._clientHeight = curClientHeight;
        this._lastClientHeight = curClientHeight;
        if (!this._isNearBottom) {
          this._updateVisibleWindowIfNeeded();
          return;
        }
        if (Date.now() - this._lastUserScrollUpAt < 1200) return;
        const distFromBottom = this._container.scrollHeight - this._container.scrollTop - curClientHeight;
        const shrunkWhileAnchored = prevClientHeight > 0 && curClientHeight < prevClientHeight;
        if (!this._hasInitialScroll || distFromBottom < SCROLL_TO_BOTTOM_THRESHOLD || shrunkWhileAnchored) {
          this.scrollToBottom(false);
        } else {
          this._isNearBottom = false;
          this._syncScrollToBottomButton();
        }
      });
    });
    this._resizeObserver.observe(this._container);
    if (this._rendered) {
      this._resizeObserver.observe(this._rendered);
    }

    this._itemResizeObserver = typeof ResizeObserver === 'function'
      ? new ResizeObserver((entries) => {
          if (this._destroyed) return;
          for (let i = 0; i < entries.length; i++) {
            const entry = entries[i];
            const target = entry.target;
            const id = target?.dataset?.vsId;
            if (!id) continue;
            const h = Math.round(
              (entry.borderBoxSize && entry.borderBoxSize[0] && entry.borderBoxSize[0].blockSize) ||
              (entry.contentRect ? entry.contentRect.height : 0)
            );
            if (h > 0) {
              this._heightCache.set(id, h);
            }
          }
        })
      : null;
  }

  _syncScrollToBottomButton() {
    if (!this._scrollToBottomBtn) return;
    this._scrollToBottomBtn.style.display = this._isNearBottom ? 'none' : 'flex';
    this._scrollToBottomBtn.classList.toggle('visible', !this._isNearBottom);
  }

  /**
   * Check whether the scroller is currently anchored near the bottom.
   * @returns {boolean}
   */
  isNearBottom() {
    if (this._destroyed || !this._container || !this._isNearBottom) return false;
    if (!this._hasInitialScroll || this._items.length === 0) return true;
    const distFromBottom = this._container.scrollHeight - this._container.scrollTop - this._container.clientHeight;
    return distFromBottom < SCROLL_TO_BOTTOM_THRESHOLD;
  }

  /**
   * Handle scroll events throttled via requestAnimationFrame to prevent layout thrashing.
   * Strictly zero synchronous layout reads here; all scrollTop/scrollHeight/clientHeight reads occur in _processScrollFrame.
   */
  _handleScroll() {
    if (this._destroyed || this._scrollRafId != null) return;
    this._scrollRafId = requestAnimationFrame(() => {
      this._scrollRafId = null;
      this._processScrollFrame();
    });
  }

  _measureMountedHeights(force = false) {
    if (!this._rendered) return;
    const children = this._rendered.children;
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      const id = child?.dataset?.vsId;
      if (!id) continue;
      if (!force && this._heightCache.has(id)) continue;
      const h = child.offsetHeight;
      if (h > 0) {
        this._heightCache.set(id, h);
      }
    }
  }

  _processScrollFrame() {
    if (this._destroyed || !this._container || this._isPrepending) return;

    // READ phase: gather container scroll metrics before any DOM writes
    const prevTop = this._scrollTop;
    const curTop = this._container.scrollTop;
    const scrollHeight = this._container.scrollHeight;
    const clientHeight = this._container.clientHeight;

    if (curTop < prevTop - 1) {
      this._isScrollingToBottom = false;
      this._lastUserScrollUpAt = Date.now();
    }
    this._scrollTop = curTop;
    if (clientHeight > 0) {
      this._clientHeight = clientHeight;
    }

    // While smooth-scrolling to bottom, keep bottom window mounted so mid-flight window shifts never abort scrollTo()
    if (this._isScrollingToBottom) {
      this._isNearBottom = true;
      if (scrollHeight - curTop - clientHeight <= 2) {
        this._isScrollingToBottom = false;
        if (this._scrollToBottomTimer) {
          clearTimeout(this._scrollToBottomTimer);
          this._scrollToBottomTimer = null;
        }
      }
      return;
    }

    // Check if near bottom
    const wasNearBottom = this._isNearBottom;
    this._isNearBottom = (scrollHeight - curTop - clientHeight) < SCROLL_TO_BOTTOM_THRESHOLD;

    // WRITE phase: update FAB & virtual window (only when hysteresis thresholds cross)
    if (wasNearBottom !== this._isNearBottom) {
      this._syncScrollToBottomButton();
    }

    this._updateVisibleWindowIfNeeded();

    // Trigger load-more when near top ONLY if there is actual scrollable overflow
    const hasScrollOverflow = scrollHeight > clientHeight + 60;
    if (hasScrollOverflow && curTop < LOAD_MORE_THRESHOLD && !this._isLoadingMore && this._onLoadMore && this._items.length > 0) {
      this._isLoadingMore = true;
      this._onLoadMore();
    }

    // Trigger bottom-reached callback
    if (this._isNearBottom && this._onBottomReached) {
      this._onBottomReached();
    }
  }

  /**
   * Schedule a render on the next animation frame
   */
  _scheduleRender() {
    if (this._rafHandle != null) return;
    this._rafHandle = requestAnimationFrame(() => {
      this._rafHandle = null;
      this._render();
    });
  }

  _reactionsSig(reactions) {
    if (!reactions) return '';
    if (Array.isArray(reactions)) {
      const len = reactions.length;
      if (len === 0) return '';
      let out = String(len);
      for (let i = 0; i < len; i++) {
        const r = reactions[i];
        if (!r) continue;
        if (typeof r === 'string') {
          out += '|' + r;
        } else {
          const em = r.emoji || r.key || r.reaction || '';
          if (Array.isArray(r.uids)) {
            out += '|' + em + ':' + r.uids.length;
            for (let j = 0; j < r.uids.length; j++) out += ':' + r.uids[j];
          } else {
            out += '|' + em + ':' + (r.uid || '');
          }
        }
      }
      return out;
    }
    if (typeof reactions === 'object') {
      const keys = Object.keys(reactions);
      if (keys.length === 0) return '';
      let out = String(keys.length);
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        const v = reactions[k];
        if (Array.isArray(v)) {
          out += '|' + k + ':' + v.length;
          for (let j = 0; j < v.length; j++) out += ':' + v[j];
        } else {
          out += '|' + k + ':' + String(v || '');
        }
      }
      return out;
    }
    return '';
  }

  _attachmentSig(att) {
    if (!att) return '';
    if (typeof att !== 'object') return String(att);
    const pd = att.pollData;
    const pollPart = pd
      ? `${pd.question || ''}:${pd.totalVotes || 0}:${pd.closed ? 1 : 0}:${Array.isArray(pd.options) ? pd.options.length : 0}`
      : '';
    return `${att.downloadURL || att.url || att.fileUrl || att.imageUrl || ''}|${att.fileName || ''}|${att.fileType || att.mimeType || ''}|${att.fileSize || 0}|${att.isUploading ? 1 : 0}|${att.uploadProgress || 0}|${att.isSticker ? 1 : 0}|${att.isGif ? 1 : 0}|${att.altText || att.alt || ''}|${att.transcript || ''}|${att.viewOnceType || ''}|${att.viewOnceOpened ? 1 : 0}|${pollPart}`;
  }

  _pollSig(item) {
    if (!item.isPoll && !item.pollId && !item.poll) return '';
    const p = item.poll;
    if (!p || typeof p !== 'object') return `${item.isPoll ? 1 : 0}|${item.pollId || ''}`;
    let optSig = '';
    if (Array.isArray(p.options)) {
      for (let i = 0; i < p.options.length; i++) {
        const o = p.options[i];
        const vc = typeof o?.votes === 'number' ? o.votes : (Array.isArray(o?.voters) ? o.voters.length : 0);
        optSig += `,${o?.text || ''}:${vc}`;
      }
    }
    return `${item.isPoll ? 1 : 0}|${item.pollId || ''}|${p.question || ''}|${p.totalVotes ?? ''}|${p.closed ? 1 : 0}|${optSig}`;
  }

  /**
   * Core render — renders items into clean, natural document flow.
   * Completely avoids position:absolute, eliminate message overlapping,
   * sticker collisions, and scroll tear.
   */
  _computeItemSig(item) {
    if (!item) return '';
    if (item.type === 'date-separator') {
      const t = item.date?.getTime ? item.date.getTime() : String(item.date || '');
      return `date:${t}`;
    }
    if (item.type === 'unread-divider') {
      return `unread:${item.id || ''}:${item.count || 0}`;
    }
    if (item.type === 'system') {
      return `system:${item.id || ''}:${item.text || ''}`;
    }
    const reactions = this._reactionsSig(item.reactions);
    const replyKey = item.replyTo ? (item.replyTo.messageId || item.replyTo.id || item.replyTo.text || '1') : '';
    const readByKey = Array.isArray(item.readBy)
      ? `${item.readBy.length}:${item.readBy[0] || ''}:${item.readBy[item.readBy.length - 1] || ''}`
      : (item.readBy && typeof item.readBy === 'object' ? Object.keys(item.readBy).length : '');
    const attachmentKey = this._attachmentSig(item.attachment);
    const pollKey = this._pollSig(item);
    return `${item.id || item.clientMsgId || ''}|${item.text || ''}|${item.edited ? '1' : '0'}|${item.isDeleted ? '1' : '0'}|${item.deletedForEveryone ? '1' : '0'}|${item.status || ''}|${item.hideSenderHeader ? '1' : '0'}|${item.hideAvatar ? '1' : '0'}|${item.senderName || ''}|${item.senderAvatar || ''}|${reactions}|${replyKey}|${readByKey}|${attachmentKey}|${pollKey}`;
  }

  _getItemId(item, index) {
    return String(item?.id || item?.clientMsgId || `idx-${index}`);
  }

  _getItemHeight(item, index) {
    if (!item) return this._estimatedItemHeight;
    const id = this._getItemId(item, index);
    const cached = this._heightCache.get(id);
    if (cached && cached > 0) return cached;
    if (item.type === 'date-separator') return 36;
    if (item.type === 'unread-divider') return 34;
    if (item.type === 'system') return 40;
    return this._estimatedItemHeight;
  }

  _buildOffsets(items) {
    const n = items.length;
    const offsets = new Float64Array(n + 1);
    let acc = 0;
    for (let i = 0; i < n; i++) {
      offsets[i] = acc;
      acc += this._getItemHeight(items[i], i) + ITEM_GAP_PX;
    }
    offsets[n] = acc;
    return offsets;
  }

  _computeWindow(offsets) {
    const n = this._items.length;
    if (n === 0) {
      return { start: 0, end: -1, topPad: 0, bottomPad: 0, firstVisible: 0, lastVisible: -1, totalHeight: 0 };
    }

    const totalOffsets = offsets || this._buildOffsets(this._items);
    const totalHeight = Math.max(0, totalOffsets[n] - ITEM_GAP_PX);
    const smallListLimit = this._overscan * 2 + 12;

    if (n <= smallListLimit) {
      return {
        start: 0,
        end: n - 1,
        topPad: 0,
        bottomPad: 0,
        firstVisible: 0,
        lastVisible: n - 1,
        totalHeight
      };
    }

    const vpHeight = this._clientHeight > 0 ? this._clientHeight : 700;
    const targetTop = (!this._hasInitialScroll || this._isNearBottom)
      ? Math.max(0, totalHeight - vpHeight)
      : Math.max(0, this._scrollTop);
    const targetBottom = targetTop + vpHeight;

    // Binary search for first item whose bottom edge > targetTop
    let lo = 0;
    let hi = n - 1;
    let firstVisible = n - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const itemBottom = totalOffsets[mid + 1] - ITEM_GAP_PX;
      if (itemBottom > targetTop) {
        firstVisible = mid;
        hi = mid - 1;
      } else {
        lo = mid + 1;
      }
    }

    // Scan forward for last item whose top edge < targetBottom
    let lastVisible = firstVisible;
    while (lastVisible + 1 < n && totalOffsets[lastVisible + 1] < targetBottom) {
      lastVisible++;
    }

    const start = Math.max(0, firstVisible - this._overscan);
    const end = Math.min(n - 1, lastVisible + this._overscan);
    const topPad = start > 0 ? Math.round(totalOffsets[start]) : 0;
    const lastBottom = totalOffsets[end] + this._getItemHeight(this._items[end], end);
    const bottomPad = end < n - 1 ? Math.max(0, Math.round(totalHeight - lastBottom)) : 0;

    return { start, end, topPad, bottomPad, firstVisible, lastVisible, totalHeight };
  }

  _updateVisibleWindowIfNeeded() {
    const n = this._items.length;
    if (n === 0 || this._destroyed) return;
    let win = this._computeWindow();
    const renderedStart = this._visibleStart;
    const renderedEnd = this._visibleEnd;
    const nextStart = win.firstVisible;
    const nextEnd = win.lastVisible;

    const hysteresis = Math.min(4, Math.max(1, Math.floor(this._overscan / 2)));
    const needsWindowUpdate =
      renderedEnd < 0 ||
      renderedEnd >= n ||
      (renderedStart > 0 && nextStart < renderedStart + hysteresis) ||
      (renderedEnd < n - 1 && nextEnd > renderedEnd - hysteresis) ||
      (this._isNearBottom && renderedEnd < n - 1) ||
      (win.start > renderedStart + this._overscan + hysteresis) ||
      (win.end < renderedEnd - this._overscan - hysteresis);

    if (needsWindowUpdate) {
      // Batch any uncached height reads BEFORE mutating DOM
      this._measureMountedHeights(false);
      win = this._computeWindow();

      let anchorEl = null;
      let anchorBeforeTop = null;
      let needsPostWriteCheck = false;
      if (!this._isNearBottom && this._visibleEnd >= 0 && this._container && this._rendered?.children?.length) {
        const anchorIdx = Math.max(this._visibleStart, Math.min(this._visibleEnd, win.firstVisible));
        const anchorItem = this._items[anchorIdx];
        const anchorId = anchorItem ? this._getItemId(anchorItem, anchorIdx) : null;
        anchorEl = anchorId ? this._nodePool.get(anchorId) : null;
        if (!anchorEl) {
          anchorEl = this._rendered.firstElementChild;
        }
        // Only measure getBoundingClientRect around DOM writes when newly mounted uncached items appear above anchor
        if (anchorEl && win.start < renderedStart) {
          for (let i = win.start; i < renderedStart; i++) {
            const it = this._items[i];
            if (it && !this._heightCache.has(this._getItemId(it, i))) {
              needsPostWriteCheck = true;
              break;
            }
          }
        }
        if (anchorEl && needsPostWriteCheck) {
          anchorBeforeTop = anchorEl.getBoundingClientRect().top;
        }
      }

      this._renderWindow(win, { animateNew: false });

      if (needsPostWriteCheck && anchorEl && anchorBeforeTop !== null && anchorEl.isConnected && this._container) {
        const anchorAfterTop = anchorEl.getBoundingClientRect().top;
        const delta = anchorAfterTop - anchorBeforeTop;
        if (Math.abs(delta) >= 0.5) {
          this._container.scrollTop += delta;
          this._scrollTop = this._container.scrollTop;
        }
      }
    }
  }

  _cleanupNode(node) {
    if (!node) return;
    if (this._itemResizeObserver) {
      try { this._itemResizeObserver.unobserve(node); } catch (_) {}
    }
    if (this._onRemoveItem) {
      try { this._onRemoveItem(node); } catch (_) {}
    }
    if (node.parentNode) node.remove();
  }

  _renderWindow(win, { animateNew = false } = {}) {
    if (this._destroyed) return;

    const { start, end, topPad, bottomPad } = win;
    const prevTopPad = this._rendered.style.paddingTop;
    const prevBottomPad = this._rendered.style.paddingBottom;
    const nextTopPad = `${topPad}px`;
    const nextBottomPad = `${bottomPad}px`;
    if (prevTopPad !== nextTopPad) this._rendered.style.paddingTop = nextTopPad;
    if (prevBottomPad !== nextBottomPad) this._rendered.style.paddingBottom = nextBottomPad;

    const desiredNodes = [];
    const activeIds = new Set();

    for (let i = start; i <= end; i++) {
      const item = this._items[i];
      if (!item) continue;

      const itemId = this._getItemId(item, i);
      activeIds.add(itemId);
      const itemSig = this._computeItemSig(item);
      const wasSeen = this._seenIds.has(itemId);
      this._seenIds.add(itemId);

      let node = this._nodePool.get(itemId);
      if (!node) {
        node = document.createElement('div');
        node.classList.add('nex-vs-item');
        if (animateNew && !wasSeen && item.type !== 'date-separator' && item.type !== 'system') {
          node.classList.add('nex-msg-enter');
          setTimeout(() => {
            if (node.isConnected) node.classList.remove('nex-msg-enter');
          }, 280);
        }
        node.dataset.vsId = itemId;
        node.dataset.vsIndex = String(i);
        node.style.position = 'relative';
        node.style.display = 'flex';
        node.style.flexDirection = 'column';
        node.style.width = '100%';
        node.style.boxSizing = 'border-box';
        node.style.contain = 'layout style';
        node.style.touchAction = 'pan-y';
        node._lastRenderedItem = item;
        node._lastRenderedSig = itemSig;

        this._nodePool.set(itemId, node);
        if (this._itemResizeObserver) {
          this._itemResizeObserver.observe(node);
        }

        if (this._renderItem) {
          this._renderItem(item, node, i);
        }
      } else {
        node.classList.remove('nex-msg-enter');
        node.dataset.vsIndex = String(i);
        if (node._lastRenderedSig !== itemSig && this._renderItem) {
          node._lastRenderedItem = item;
          node._lastRenderedSig = itemSig;
          this._renderItem(item, node, i);
        }
      }

      desiredNodes.push(node);
    }

    // Remove out-of-window or deleted nodes from pool & DOM to keep DOM node count bounded
    for (const [id, node] of this._nodePool.entries()) {
      if (!activeIds.has(id)) {
        this._cleanupNode(node);
        this._nodePool.delete(id);
      }
    }

    // Keyed in-place reconciliation: NEVER clear _rendered.innerHTML so existing bubbles stay intact with zero flicker
    if (this._rendered.childElementCount === 0) {
      const fragment = document.createDocumentFragment();
      for (let i = 0; i < desiredNodes.length; i++) {
        fragment.appendChild(desiredNodes[i]);
      }
      this._rendered.appendChild(fragment);
    } else {
      const desiredSet = new Set(desiredNodes);
      for (let i = this._rendered.children.length - 1; i >= 0; i--) {
        const child = this._rendered.children[i];
        if (!desiredSet.has(child)) child.remove();
      }

      const firstExisting = this._rendered.firstElementChild;
      if (firstExisting) {
        const firstExistingIdx = desiredNodes.indexOf(firstExisting);
        if (firstExistingIdx > 0) {
          const leadingFrag = document.createDocumentFragment();
          for (let i = 0; i < firstExistingIdx; i++) {
            leadingFrag.appendChild(desiredNodes[i]);
          }
          this._rendered.insertBefore(leadingFrag, firstExisting);
        }
      }

      const lastExisting = this._rendered.lastElementChild;
      if (lastExisting) {
        const lastExistingIdx = desiredNodes.indexOf(lastExisting);
        if (lastExistingIdx !== -1 && lastExistingIdx < desiredNodes.length - 1) {
          const trailingFrag = document.createDocumentFragment();
          for (let i = lastExistingIdx + 1; i < desiredNodes.length; i++) {
            trailingFrag.appendChild(desiredNodes[i]);
          }
          this._rendered.appendChild(trailingFrag);
        }
      }

      if (this._rendered.children.length !== desiredNodes.length) {
        for (let i = 0; i < desiredNodes.length; i++) {
          const node = desiredNodes[i];
          const currentAtIdx = this._rendered.children[i];
          if (currentAtIdx !== node) {
            this._rendered.insertBefore(node, currentAtIdx || null);
          }
        }
      }
    }

    this._visibleStart = start;
    this._visibleEnd = end;

    if (this._onVisibleRangeChange) {
      this._onVisibleRangeChange({ start, end, total: this._items.length });
    }
  }

  _render() {
    if (this._destroyed) return;

    if (this._items.length === 0) {
      for (const node of this._nodePool.values()) {
        this._cleanupNode(node);
      }
      if (this._rendered.childElementCount > 0) {
        this._rendered.innerHTML = '';
      }
      this._rendered.style.paddingTop = '0px';
      this._rendered.style.paddingBottom = '0px';
      this._nodePool.clear();
      this._visibleStart = 0;
      this._visibleEnd = -1;
      return;
    }

    if (this._clientHeight <= 0 && this._container) {
      const ch = this._container.clientHeight;
      if (ch > 0) this._clientHeight = ch;
    }

    const hadMountedItems = this._nodePool.size > 0;
    const isInitialMount = !hadMountedItems && !this._hasInitialScroll;
    const distBefore = this._container
      ? (this._container.scrollHeight - this._container.scrollTop - this._container.clientHeight)
      : 0;
    const wasNearBottomBeforeRender = this._isNearBottom
      && (!hadMountedItems || !this._hasInitialScroll || distBefore < SCROLL_TO_BOTTOM_THRESHOLD);
    const win = this._computeWindow();

    this._renderWindow(win, { animateNew: hadMountedItems && !this._isPrepending });

    // Mark all items as seen after initial mount so scrolling up through history never replays enter animations
    if (isInitialMount) {
      for (let i = 0; i < this._items.length; i++) {
        if (this._items[i]) this._seenIds.add(this._getItemId(this._items[i], i));
      }
    }

    // Auto-scroll synchronously right after DOM mutation before browser paint to eliminate 1-frame jump/flicker.
    if (wasNearBottomBeforeRender && !this._isPrepending && (Date.now() - this._lastUserScrollUpAt >= 1200)) {
      if (this._autoScrollRafId != null) {
        cancelAnimationFrame(this._autoScrollRafId);
        this._autoScrollRafId = null;
      }
      this.scrollToBottom(false);
    } else if (!wasNearBottomBeforeRender && this._isNearBottom) {
      this._isNearBottom = false;
      this._syncScrollToBottomButton();
    }
    if (this._rendered && !this._rendered.classList.contains('nex-vs-ready')) {
      this._rendered.classList.add('nex-vs-ready');
    }
  }

  /**
   * Set the full items array (replaces all items)
   * @param {Array<Object>} items
   */
  setItems(items) {
    this._items = items || [];
    this._scheduleRender();
  }

  _findAnchorItem(items) {
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (!it) continue;
      if (it.id === 'system_enc_notice' || it.type === 'date-separator' || it.type === 'unread-divider' || it.type === 'system') continue;
      const id = this._getItemId(it, i);
      if (id) return { id, index: i };
    }
    return null;
  }

  /**
   * Prepend older messages (pagination) with zero-forced-reflow scroll anchor restoration.
   * @param {Array<Object>} olderItems
   * @param {Object} [options]
   * @param {boolean} [options.replace=false] - When true, olderItems is the full recomputed array
   */
  prependItems(olderItems, options = {}) {
    if (!olderItems || olderItems.length === 0) {
      this._isPrepending = false;
      this._isLoadingMore = false;
      return;
    }

    if (this._rafHandle != null) {
      cancelAnimationFrame(this._rafHandle);
      this._rafHandle = null;
    }

    this._isPrepending = true;

    // Single upfront READ phase before mutating DOM
    const prevScrollHeight = this._container.scrollHeight;
    const prevScrollTop = this._container.scrollTop;
    const clientHeight = this._container.clientHeight;
    if (clientHeight > 0) this._clientHeight = clientHeight;
    this._measureMountedHeights();

    const prevItems = this._items;
    const prevAnchor = this._findAnchorItem(prevItems);
    const prevOffsets = prevAnchor ? this._buildOffsets(prevItems) : null;

    const nextItems = options.replace ? olderItems : [...olderItems, ...prevItems];
    this._items = nextItems;

    // Mark prepended items as seen so they do not animate while scrolling up
    for (let i = 0; i < nextItems.length; i++) {
      if (nextItems[i]) this._seenIds.add(this._getItemId(nextItems[i], i));
    }

    const nextOffsets = this._buildOffsets(nextItems);
    let estimatedShift = 0;
    if (prevAnchor && prevOffsets) {
      let newAnchorIdx = -1;
      for (let i = 0; i < nextItems.length; i++) {
        if (this._getItemId(nextItems[i], i) === prevAnchor.id) {
          newAnchorIdx = i;
          break;
        }
      }
      if (newAnchorIdx !== -1) {
        estimatedShift = Math.max(0, nextOffsets[newAnchorIdx] - prevOffsets[prevAnchor.index]);
      }
    }
    if (estimatedShift === 0 && !prevAnchor) {
      const addedCount = options.replace ? Math.max(0, nextItems.length - prevItems.length) : olderItems.length;
      estimatedShift = addedCount * (this._estimatedItemHeight + ITEM_GAP_PX);
    }

    // Update scrollTop target BEFORE _renderWindow so the window mounts around the anchored position
    this._scrollTop = prevScrollTop + estimatedShift;
    this._isNearBottom = (prevScrollHeight - prevScrollTop - clientHeight) < SCROLL_TO_BOTTOM_THRESHOLD;

    const win = this._computeWindow(nextOffsets);
    this._renderWindow(win, { animateNew: false });

    // WRITE scrollTop without reading scrollHeight synchronously after DOM mutation (eliminates double forced reflow)
    if (estimatedShift !== 0) {
      this._container.scrollTop = this._scrollTop;
    }
    this._syncScrollToBottomButton();

    if (this._prependRafId != null) cancelAnimationFrame(this._prependRafId);
    this._prependRafId = requestAnimationFrame(() => {
      this._prependRafId = null;
      if (!this._destroyed && this._container) {
        const settledHeightDiff = this._container.scrollHeight - prevScrollHeight;
        const delta = settledHeightDiff - estimatedShift;
        if (delta !== 0) {
          this._container.scrollTop += delta;
          this._scrollTop = this._container.scrollTop;
        }
      }
      this._isPrepending = false;
      this._isLoadingMore = false;
    });
  }

  /**
   * Append new messages (realtime incoming)
   * @param {Array<Object>} newItems
   */
  appendItems(newItems) {
    if (!newItems || newItems.length === 0) return;

    const distFromBottom = this._container.scrollHeight - this._container.scrollTop - this._container.clientHeight;
    const wasNearBottom = this._isNearBottom
      && (Date.now() - this._lastUserScrollUpAt >= 1200)
      && (!this._hasInitialScroll || this._items.length === 0 || distFromBottom < SCROLL_TO_BOTTOM_THRESHOLD);
    if (!wasNearBottom && this._isNearBottom) {
      this._isNearBottom = false;
      this._syncScrollToBottomButton();
    }
    this._items = [...this._items, ...newItems];

    this._render();

    if (wasNearBottom) {
      if (this._autoScrollRafId != null) cancelAnimationFrame(this._autoScrollRafId);
      this._autoScrollRafId = requestAnimationFrame(() => {
        this._autoScrollRafId = null;
        if (this._destroyed || this._isPrepending || !this._isNearBottom) return;
        if (Date.now() - this._lastUserScrollUpAt < 1200) return;
        this.scrollToBottom(true);
      });
    }
  }

  /**
   * Update a single item in place (reactions, edit, read status)
   * @param {string} itemId
   * @param {Object} updatedItem
   */
  updateItem(itemId, updatedItem) {
    const key = String(itemId);
    const index = this._items.findIndex((item, idx) => this._getItemId(item, idx) === key);
    if (index === -1) return;

    this._items[index] = updatedItem;
    this._heightCache.delete(key);

    const node = this._nodePool.get(key);
    if (node && this._renderItem) {
      node._lastRenderedItem = updatedItem;
      node._lastRenderedSig = this._computeItemSig(updatedItem);
      this._renderItem(updatedItem, node, index);
    } else if (this._visibleEnd < 0) {
      this._scheduleRender();
    }
  }

  /**
   * Remove an item (message deleted)
   * @param {string} itemId
   */
  removeItem(itemId) {
    const key = String(itemId);
    const index = this._items.findIndex((item, idx) => this._getItemId(item, idx) === key);
    if (index === -1) return;

    this._items.splice(index, 1);
    this._heightCache.delete(key);
    this._seenIds.delete(key);
    const node = this._nodePool.get(key);
    if (node) {
      this._cleanupNode(node);
      this._nodePool.delete(key);
    }
    if (this._items.length === 0) {
      this._visibleStart = 0;
      this._visibleEnd = -1;
      this._rendered.style.paddingTop = '0px';
      this._rendered.style.paddingBottom = '0px';
    } else {
      this._scheduleRender();
    }
  }

  /**
   * Scroll to the bottom of the list
   * @param {boolean} [smooth=false]
   */
  scrollToBottom(smooth = false) {
    if (this._destroyed || !this._container) return;
    this._hasInitialScroll = true;
    this._isNearBottom = true;
    if (this._scrollToBottomTimer) {
      clearTimeout(this._scrollToBottomTimer);
      this._scrollToBottomTimer = null;
    }
    if (this._items.length > 0 && this._visibleEnd < this._items.length - 1) {
      this._renderWindow(this._computeWindow(), { animateNew: false });
    }
    const maxScroll = Math.max(0, this._container.scrollHeight - this._container.clientHeight);
    if (smooth) {
      this._isScrollingToBottom = true;
      this._container.scrollTo({
        top: maxScroll,
        behavior: 'smooth'
      });
      this._scrollToBottomTimer = setTimeout(() => {
        this._scrollToBottomTimer = null;
        if (this._destroyed || !this._container || !this._isScrollingToBottom) return;
        this._isScrollingToBottom = false;
        const settledMax = Math.max(0, this._container.scrollHeight - this._container.clientHeight);
        if (Math.abs(settledMax - this._container.scrollTop) > 2) {
          this._container.scrollTop = settledMax;
          this._scrollTop = this._container.scrollTop;
        }
      }, 650);
    } else {
      this._isScrollingToBottom = false;
      this._container.scrollTop = maxScroll;
      this._scrollTop = this._container.scrollTop;
    }
    this._syncScrollToBottomButton();
  }

  /**
   * Scroll to a specific item by its ID
   * @param {string} itemId
   * @param {string} [behavior='smooth']
   */
  scrollToItem(itemId, behavior = 'smooth') {
    const key = String(itemId);
    let node = this._nodePool.get(key);
    if (!node) {
      const index = this._items.findIndex((item, idx) => this._getItemId(item, idx) === key);
      if (index !== -1) {
        const offsets = this._buildOffsets(this._items);
        const vpHeight = this._clientHeight > 0 ? this._clientHeight : (this._container?.clientHeight || 500);
        this._isNearBottom = false;
        this._scrollTop = Math.max(0, offsets[index] - vpHeight / 2);
        this._renderWindow(this._computeWindow(offsets), { animateNew: false });
        if (this._container) this._container.scrollTop = this._scrollTop;
        this._syncScrollToBottomButton();
        node = this._nodePool.get(key);
      }
    }
    if (node) {
      node.scrollIntoView({ behavior, block: 'center' });
      node.classList.add('nex-vs-item-highlight');
      setTimeout(() => node.classList.remove('nex-vs-item-highlight'), 2000);
    }
  }

  /**
   * Finish loading more (resets loading lock)
   */
  finishLoadMore() {
    this._isLoadingMore = false;
  }

  /**
   * Destroy the scroller instance and remove event listeners
   */
  destroy() {
    this._destroyed = true;
    this._isScrollingToBottom = false;
    if (this._scrollToBottomTimer) {
      clearTimeout(this._scrollToBottomTimer);
      this._scrollToBottomTimer = null;
    }
    if (this._rafHandle != null) {
      cancelAnimationFrame(this._rafHandle);
      this._rafHandle = null;
    }
    if (this._scrollRafId != null) {
      cancelAnimationFrame(this._scrollRafId);
      this._scrollRafId = null;
    }
    if (this._resizeRafId != null) {
      cancelAnimationFrame(this._resizeRafId);
      this._resizeRafId = null;
    }
    if (this._autoScrollRafId != null) {
      cancelAnimationFrame(this._autoScrollRafId);
      this._autoScrollRafId = null;
    }
    if (this._prependRafId != null) {
      cancelAnimationFrame(this._prependRafId);
      this._prependRafId = null;
    }
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
    if (this._itemResizeObserver) {
      this._itemResizeObserver.disconnect();
      this._itemResizeObserver = null;
    }
    this._container?.removeEventListener('scroll', this._onScroll);
    this._container?.removeEventListener('wheel', this._onWheel);
    this._container?.removeEventListener('touchstart', this._onTouchStart);
    this._container?.removeEventListener('touchmove', this._onTouchMove);
    this._container?.removeEventListener('touchend', this._onTouchEnd);
    this._container?.removeEventListener('touchcancel', this._onTouchEnd);
    if (this._scrollToBottomBtn && this._onScrollToBottomClick) {
      this._scrollToBottomBtn.removeEventListener('click', this._onScrollToBottomClick);
      this._onScrollToBottomClick = null;
    }
    for (const node of this._nodePool.values()) {
      this._cleanupNode(node);
    }
    this._nodePool.clear();
    if (this._rendered) {
      this._rendered.innerHTML = '';
    }
    if (this._container) {
      this._container.classList.remove('nex-virtual-scroller');
      if (this._savedContainerStyles) {
        const s = this._savedContainerStyles;
        this._container.style.overflowY = s.overflowY;
        this._container.style.overflowX = s.overflowX;
        this._container.style.position = s.position;
        this._container.style.minHeight = s.minHeight;
        this._container.style.overscrollBehaviorY = s.overscrollBehaviorY;
        this._container.style.scrollBehavior = s.scrollBehavior;
        this._container.style.touchAction = s.touchAction;
        this._container.style.webkitOverflowScrolling = s.webkitOverflowScrolling;
        this._container.style.contain = s.contain;
        this._container.style.overflowAnchor = s.overflowAnchor;
        this._savedContainerStyles = null;
      }
    }
    this._scrollToBottomBtn?.remove();
    this._heightCache.clear();
    this._seenIds.clear();
    this._items = [];
  }
}

/**
 * VirtualScroller - High-performance resilient scroller engine for chat messages
 * 
 * Flow-based DOM engine with key-based element reconciliation, native GPU scrolling,
 * and auto-scroll-to-bottom. Solves message overlapping, ghost text, floating stickers,
 * and layout desynchronization.
 */

const SCROLL_TO_BOTTOM_THRESHOLD = 150;
const LOAD_MORE_THRESHOLD = 200;

export class VirtualScroller {
  /**
   * @param {HTMLElement} container - The scroll container element
   * @param {Object} options
   * @param {number} [options.estimatedItemHeight=72]
   * @param {number} [options.overscan=5]
   * @param {Function} options.renderItem - (item, element, index) => void
   * @param {Function} [options.onLoadMore] - Called when scrolled near top
   * @param {Function} [options.onBottomReached] - Called when scrolled to bottom
   * @param {Function} [options.onVisibleRangeChange]
   */
  constructor(container, options = {}) {
    this._container = container;
    this._renderItem = options.renderItem;
    this._onLoadMore = options.onLoadMore;
    this._onBottomReached = options.onBottomReached;
    this._onVisibleRangeChange = options.onVisibleRangeChange;

    /** @type {Array<Object>} All items */
    this._items = [];

    /** @type {Map<string, HTMLElement>} DOM node pool keyed by item ID */
    this._nodePool = new Map();

    /** @type {number} Current scroll offset */
    this._scrollTop = 0;

    /** @type {boolean} Whether auto-scroll to bottom is active */
    this._isNearBottom = true;

    /** @type {boolean} Loading more (pagination) */
    this._isLoadingMore = false;

    /** @type {boolean} Suppresses auto-scroll during prepend anchor restoration */
    this._isPrepending = false;

    /** @type {boolean} Tracks whether initial scrollToBottom has run */
    this._hasInitialScroll = false;

    /** @type {number} Timestamp of last explicit user scroll-up/gesture */
    this._lastUserScrollUpAt = 0;

    /** @type {number|null} RAF handle */
    this._rafHandle = null;

    /** @type {number|null} Scroll rAF throttle handle */
    this._scrollRafId = null;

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
    this._container.classList.add('nex-virtual-scroller');
    this._container.style.overflowY = 'auto';
    this._container.style.overflowX = 'hidden';
    this._container.style.position = 'relative';
    this._container.style.minHeight = '0';
    this._container.style.overscrollBehaviorY = 'contain';
    this._container.style.setProperty('scroll-behavior', 'auto', 'important');
    this._container.style.touchAction = 'pan-y';
    this._container.style.webkitOverflowScrolling = 'touch';

    // Content wrapper in natural document flow
    this._content = document.createElement('div');
    this._content.classList.add('nex-virtual-scroller-content');
    this._content.style.position = 'relative';
    this._content.style.width = '100%';
    this._content.style.minHeight = '100%';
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
    this._rendered.style.width = '100%';
    this._rendered.style.marginTop = 'auto';
    this._rendered.style.position = 'relative';
    this._rendered.style.boxSizing = 'border-box';
    this._rendered.style.gap = '4px';

    this._content.appendChild(this._rendered);

    // Mount into container
    this._container.innerHTML = '';
    this._container.appendChild(this._content);

    // Scroll-to-bottom FAB
    this._scrollToBottomBtn = document.createElement('button');
    this._scrollToBottomBtn.classList.add('nex-scroll-to-bottom');
    this._scrollToBottomBtn.innerHTML = '<i class="fa-solid fa-chevron-down"></i>';
    this._scrollToBottomBtn.style.display = 'none';
    this._scrollToBottomBtn.addEventListener('click', () => this.scrollToBottom(true));
    this._container.parentElement?.appendChild(this._scrollToBottomBtn);
  }

  /**
   * Bind scroll and resize events
   */
  _bindEvents() {
    this._onScroll = this._handleScroll.bind(this);
    this._onWheel = (e) => {
      if (e && e.deltaY < 0) {
        this._lastUserScrollUpAt = Date.now();
        this._isNearBottom = false;
        this._syncScrollToBottomButton();
      }
    };
    this._touchLastY = null;
    this._onTouchStart = (e) => {
      this._touchLastY = e?.touches?.[0]?.clientY ?? null;
    };
    this._onTouchMove = (e) => {
      const y = e?.touches?.[0]?.clientY;
      if (typeof y === 'number' && typeof this._touchLastY === 'number') {
        if (y - this._touchLastY > 4) {
          this._lastUserScrollUpAt = Date.now();
          this._isNearBottom = false;
          this._syncScrollToBottomButton();
        }
      }
      if (typeof y === 'number') this._touchLastY = y;
    };
    this._container.addEventListener('scroll', this._onScroll, { passive: true });
    this._container.addEventListener('wheel', this._onWheel, { passive: true });
    this._container.addEventListener('touchstart', this._onTouchStart, { passive: true });
    this._container.addEventListener('touchmove', this._onTouchMove, { passive: true });

    this._resizeObserver = new ResizeObserver(() => {
      if (this._destroyed || this._isPrepending || !this._isNearBottom) return;
      if (Date.now() - this._lastUserScrollUpAt < 1200) return;
      const distFromBottom = this._container.scrollHeight - this._container.scrollTop - this._container.clientHeight;
      if (!this._hasInitialScroll || distFromBottom < 48) {
        this.scrollToBottom(false);
      } else {
        this._isNearBottom = false;
        this._syncScrollToBottomButton();
      }
    });
    this._resizeObserver.observe(this._container);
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
    if (!this._hasInitialScroll || this._nodePool.size === 0) return true;
    const distFromBottom = this._container.scrollHeight - this._container.scrollTop - this._container.clientHeight;
    return distFromBottom < SCROLL_TO_BOTTOM_THRESHOLD;
  }

  /**
   * Handle scroll events throttled via requestAnimationFrame to prevent layout thrashing.
   */
  _handleScroll() {
    if (this._destroyed) return;
    const prevTop = this._scrollTop;
    const curTop = this._container.scrollTop;
    if (curTop < prevTop - 1) {
      this._lastUserScrollUpAt = Date.now();
    }
    this._scrollTop = curTop;
    const distFromBottom = this._container.scrollHeight - curTop - this._container.clientHeight;
    if (distFromBottom >= SCROLL_TO_BOTTOM_THRESHOLD) {
      this._isNearBottom = false;
    }
    if (this._scrollRafId != null) return;
    this._scrollRafId = requestAnimationFrame(() => {
      this._scrollRafId = null;
      this._processScrollFrame();
    });
  }

  _processScrollFrame() {
    if (this._destroyed || !this._container || this._isPrepending) return;

    this._scrollTop = this._container.scrollTop;
    const scrollHeight = this._container.scrollHeight;
    const clientHeight = this._container.clientHeight;

    // Check if near bottom
    const wasNearBottom = this._isNearBottom;
    this._isNearBottom = (scrollHeight - this._scrollTop - clientHeight) < SCROLL_TO_BOTTOM_THRESHOLD;

    // Show/hide scroll-to-bottom button only when state changes
    if (wasNearBottom !== this._isNearBottom) {
      this._syncScrollToBottomButton();
    }

    // Trigger load-more when near top ONLY if there is actual scrollable overflow
    const hasScrollOverflow = scrollHeight > clientHeight + 60;
    if (hasScrollOverflow && this._scrollTop < LOAD_MORE_THRESHOLD && !this._isLoadingMore && this._onLoadMore && this._items.length > 0) {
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
    const reactions = item.reactions ? JSON.stringify(item.reactions) : '';
    const replyKey = item.replyTo ? (item.replyTo.messageId || item.replyTo.id || item.replyTo.text || '1') : '';
    const readByKey = Array.isArray(item.readBy)
      ? item.readBy.join(',')
      : (item.readBy && typeof item.readBy === 'object' ? Object.keys(item.readBy).join(',') : '');
    const attachmentKey = item.attachment ? JSON.stringify(item.attachment) : '';
    const pollKey = `${item.isPoll ? '1' : '0'}|${item.pollId || ''}|${item.poll ? JSON.stringify(item.poll) : ''}`;
    return `${item.id || item.clientMsgId || ''}|${item.text || ''}|${item.edited ? '1' : '0'}|${item.isDeleted ? '1' : '0'}|${item.deletedForEveryone ? '1' : '0'}|${item.status || ''}|${item.hideSenderHeader ? '1' : '0'}|${item.hideAvatar ? '1' : '0'}|${item.senderName || ''}|${item.senderAvatar || ''}|${reactions}|${replyKey}|${readByKey}|${attachmentKey}|${pollKey}`;
  }

  _render() {
    if (this._destroyed) return;

    if (this._items.length === 0) {
      if (this._rendered.childElementCount > 0) {
        this._rendered.innerHTML = '';
      }
      this._nodePool.clear();
      return;
    }

    const hadMountedItems = this._nodePool.size > 0;
    const desiredNodes = [];
    const activeIds = new Set();

    for (let i = 0; i < this._items.length; i++) {
      const item = this._items[i];
      if (!item) continue;

      const itemId = String(item.id || item.clientMsgId || `idx-${i}`);
      activeIds.add(itemId);
      const itemSig = this._computeItemSig(item);

      let node = this._nodePool.get(itemId);
      if (!node) {
        node = document.createElement('div');
        node.classList.add('nex-vs-item');
        if (hadMountedItems && item.type !== 'date-separator' && item.type !== 'system') {
          node.classList.add('nex-msg-enter');
        }
        node.dataset.vsId = itemId;
        node.dataset.vsIndex = String(i);
        node.style.position = 'relative';
        node.style.display = 'flex';
        node.style.flexDirection = 'column';
        node.style.width = '100%';
        node.style.boxSizing = 'border-box';
        node._lastRenderedItem = item;
        node._lastRenderedSig = itemSig;

        this._nodePool.set(itemId, node);

        if (this._renderItem) {
          this._renderItem(item, node, i);
        }
      } else {
        node.dataset.vsIndex = String(i);
        if (node._lastRenderedSig !== itemSig && this._renderItem) {
          node._lastRenderedItem = item;
          node._lastRenderedSig = itemSig;
          this._renderItem(item, node, i);
        }
      }

      desiredNodes.push(node);
    }

    // Garbage collect unmounted nodes from pool & remove from DOM
    for (const [id, node] of this._nodePool.entries()) {
      if (!activeIds.has(id)) {
        if (node.parentNode) node.remove();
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
      for (let i = 0; i < desiredNodes.length; i++) {
        const node = desiredNodes[i];
        const currentAtIdx = this._rendered.children[i];
        if (currentAtIdx !== node) {
          this._rendered.insertBefore(node, currentAtIdx || null);
        }
      }
    }

    // Auto-scroll down ONLY if user was at bottom, did not just scroll up, and not prepending
    if (this._isNearBottom && !this._isPrepending && (Date.now() - this._lastUserScrollUpAt >= 1200)) {
      const distFromBottom = this._container.scrollHeight - this._container.scrollTop - this._container.clientHeight;
      if (!hadMountedItems || !this._hasInitialScroll || distFromBottom < 48) {
        requestAnimationFrame(() => {
          if (this._destroyed || this._isPrepending || !this._isNearBottom) return;
          if (Date.now() - this._lastUserScrollUpAt < 1200) return;
          this.scrollToBottom(false);
        });
      } else {
        this._isNearBottom = false;
        this._syncScrollToBottomButton();
      }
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

  /**
   * Prepend older messages (pagination) with synchronous + rAF scroll anchor restoration.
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
    const prevScrollHeight = this._container.scrollHeight;
    const prevScrollTop = this._container.scrollTop;

    this._items = options.replace ? olderItems : [...olderItems, ...this._items];
    this._render();

    const newScrollHeight = this._container.scrollHeight;
    const heightDiff = newScrollHeight - prevScrollHeight;
    if (heightDiff !== 0) {
      this._container.scrollTop = prevScrollTop + heightDiff;
    }
    this._scrollTop = this._container.scrollTop;
    this._isNearBottom = (this._container.scrollHeight - this._scrollTop - this._container.clientHeight) < SCROLL_TO_BOTTOM_THRESHOLD;
    this._syncScrollToBottomButton();

    requestAnimationFrame(() => {
      if (!this._destroyed && this._container) {
        const settledHeightDiff = this._container.scrollHeight - prevScrollHeight;
        const delta = settledHeightDiff - heightDiff;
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
      && (!this._hasInitialScroll || this._nodePool.size === 0 || distFromBottom < SCROLL_TO_BOTTOM_THRESHOLD);
    if (!wasNearBottom && this._isNearBottom) {
      this._isNearBottom = false;
      this._syncScrollToBottomButton();
    }
    this._items = [...this._items, ...newItems];

    this._render();

    if (wasNearBottom) {
      requestAnimationFrame(() => {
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
    const index = this._items.findIndex(item => String(item.id || item.clientMsgId) === String(itemId));
    if (index === -1) return;

    this._items[index] = updatedItem;

    const node = this._nodePool.get(String(itemId));
    if (node && this._renderItem) {
      node._lastRenderedItem = updatedItem;
      node._lastRenderedSig = this._computeItemSig(updatedItem);
      this._renderItem(updatedItem, node, index);
    } else {
      this._scheduleRender();
    }
  }

  /**
   * Remove an item (message deleted)
   * @param {string} itemId
   */
  removeItem(itemId) {
    const index = this._items.findIndex(item => String(item.id || item.clientMsgId) === String(itemId));
    if (index === -1) return;

    this._items.splice(index, 1);
    const node = this._nodePool.get(String(itemId));
    if (node) {
      node.remove();
      this._nodePool.delete(String(itemId));
    }
  }

  /**
   * Scroll to the bottom of the list
   * @param {boolean} [smooth=false]
   */
  scrollToBottom(smooth = false) {
    if (this._destroyed || !this._container) return;
    this._hasInitialScroll = true;
    this._container.scrollTo({
      top: this._container.scrollHeight + 10000,
      behavior: smooth ? 'smooth' : 'auto'
    });
    this._isNearBottom = true;
    this._syncScrollToBottomButton();
  }

  /**
   * Scroll to a specific item by its ID
   * @param {string} itemId
   * @param {string} [behavior='smooth']
   */
  scrollToItem(itemId, behavior = 'smooth') {
    const node = this._nodePool.get(String(itemId));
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
    if (this._rafHandle != null) {
      cancelAnimationFrame(this._rafHandle);
      this._rafHandle = null;
    }
    if (this._scrollRafId != null) {
      cancelAnimationFrame(this._scrollRafId);
      this._scrollRafId = null;
    }
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
    this._container?.removeEventListener('scroll', this._onScroll);
    this._container?.removeEventListener('wheel', this._onWheel);
    this._container?.removeEventListener('touchstart', this._onTouchStart);
    this._container?.removeEventListener('touchmove', this._onTouchMove);
    this._scrollToBottomBtn?.remove();
    this._nodePool.clear();
    this._items = [];
  }
}

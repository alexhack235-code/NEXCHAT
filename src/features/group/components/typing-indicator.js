/**
 * TypingIndicator - Displays typing status for group members
 * Shows animated bouncing dots with "User is typing..." text.
 * Integrates with both Supabase Realtime and Firestore for dual-layer presence.
 * 
 * @module typing-indicator
 */

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Create the typing indicator DOM element
 * @param {HTMLElement} container - Parent element to append to
 * @returns {{ element: HTMLElement, show: Function, hide: Function, update: Function, destroy: Function }}
 */
export function createTypingIndicator(container) {
  const element = document.createElement('div');
  element.classList.add('nex-typing-indicator', 'nex-typing-multi-pill');
  element.style.display = 'none';

  element.innerHTML = `
    <div class="nex-typing-avatars-stack" aria-hidden="true"></div>
    <div class="nex-typing-wave-bars" aria-hidden="true">
      <span></span><span></span><span></span><span></span>
    </div>
    <span class="nex-typing-text nex-typing-name-shimmer"></span>
  `;

  const stackEl = element.querySelector('.nex-typing-avatars-stack');
  const textEl = element.querySelector('.nex-typing-text');
  let hideTimeout = null;

  const ensureMounted = () => {
    if (container && !container.contains(element)) {
      container.innerHTML = '';
      container.appendChild(element);
    }
  };

  const collapseContainer = (resetInlineOverrides = false) => {
    clearTimeout(hideTimeout);
    hideTimeout = null;
    element.classList.remove('visible');
    element.style.display = 'none';
    element.style.visibility = 'hidden';

    if (container && (resetInlineOverrides || container.contains(element))) {
      container.classList.remove('visible', 'is-multi-typer');
      container.style.display = 'none';
      container.style.visibility = 'hidden';
      if (resetInlineOverrides) {
        container.style.height = '';
        container.style.minHeight = '';
        container.style.padding = '';
        container.style.margin = '';
        container.style.overflow = '';
      } else {
        container.style.height = '0';
        container.style.minHeight = '0';
        container.style.padding = '0';
        container.style.margin = '0';
        container.style.overflow = 'hidden';
      }
    }
  };

  if (container) {
    ensureMounted();
  }
  collapseContainer(false);

  return {
    element,

    /**
     * Show the typing indicator with user names or { username, avatar } objects
     * @param {Array<string|{username:string, avatar?:string}>} typers
     */
    show(typers) {
      if (!typers || typers.length === 0) {
        this.hide();
        return;
      }

      clearTimeout(hideTimeout);
      hideTimeout = null;
      ensureMounted();

      const normalized = typers
        .map((t) => typeof t === 'string' ? { username: t, avatar: '' } : { username: t?.username || t?.name || 'Member', avatar: t?.avatar || '' })
        .filter((t) => t.username);

      if (normalized.length === 0) {
        this.hide();
        return;
      }

      if (stackEl) {
        stackEl.innerHTML = normalized.slice(0, 3).map((u) => {
          const ch = escapeHtml(String(u.username || 'M').trim().charAt(0).toUpperCase() || 'M');
          const hasImg = u.avatar && u.avatar !== 'favicon.png' && u.avatar !== 'logo.jpg' && u.avatar !== 'default-avatar.png';
          if (hasImg) {
            return `<span class="nex-typing-mini-avatar has-img"><img src="${escapeHtml(u.avatar)}" alt="${escapeHtml(u.username)}" style="width:100%;height:100%;border-radius:50%;object-fit:cover;"></span>`;
          }
          return `<span class="nex-typing-mini-avatar">${ch}</span>`;
        }).join('');
      }

      let text;
      if (normalized.length === 1) {
        text = `${normalized[0].username} typing...`;
      } else if (normalized.length === 2) {
        text = `${normalized[0].username} & ${normalized[1].username} typing...`;
      } else {
        text = `${normalized[0].username}, ${normalized[1].username} + ${normalized.length - 2} typing...`;
      }

      textEl.textContent = text;
      element.style.display = 'inline-flex';
      element.style.visibility = 'visible';
      element.classList.add('visible');

      if (container) {
        container.style.display = 'inline-flex';
        container.style.visibility = 'visible';
        container.style.height = 'auto';
        container.style.minHeight = '';
        container.style.padding = '';
        container.style.margin = '';
        container.style.overflow = 'visible';
        container.classList.add('visible', 'is-multi-typer');
      }
    },

    /**
     * Hide and collapse the typing indicator so it reserves zero vertical height
     */
    hide() {
      collapseContainer(false);
    },

    /**
     * Clear and immediately collapse the typing indicator
     */
    clear() {
      collapseContainer(false);
    },

    /**
     * Update typing users and auto-hide after timeout
     * @param {Array<string|{username:string, avatar?:string}>} typers
     * @param {number} [autoHideMs=5000]
     */
    update(typers, autoHideMs = 5000) {
      if (!typers || typers.length === 0) {
        this.hide();
        return;
      }

      this.show(typers);

      clearTimeout(hideTimeout);
      hideTimeout = setTimeout(() => {
        this.hide();
      }, autoHideMs);
    },

    /**
     * Clean up
     */
    destroy() {
      collapseContainer(true);
      element.remove();
    }
  };
}

/**
 * Debounced typing broadcaster
 * Throttles typing status updates to prevent Firestore spam.
 * 
 * @param {Function} onTypingStart - Called when user starts typing
 * @param {Function} onTypingStop - Called when user stops typing
 * @param {number} [debounceMs=2000] - Debounce delay in ms
 * @returns {{ handleInput: Function, destroy: Function }}
 */
export function createTypingBroadcaster(onTypingStart, onTypingStop, debounceMs = 2000) {
  let isTyping = false;
  let timeout = null;

  function handleInput() {
    if (!isTyping) {
      isTyping = true;
      onTypingStart();
    }

    clearTimeout(timeout);
    timeout = setTimeout(() => {
      isTyping = false;
      onTypingStop();
    }, debounceMs);
  }

  function destroy() {
    clearTimeout(timeout);
    if (isTyping) {
      isTyping = false;
      onTypingStop();
    }
  }

  return { handleInput, destroy };
}

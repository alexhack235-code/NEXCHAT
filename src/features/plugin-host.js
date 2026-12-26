/**
 * NEXCHAT Feature Plugin Host (window.NexPluginHost)
 * Decouples new features from chat.js and chat2.js via lazy ESM registration,
 * lifecycle events, declarative UI slots, and a safe bridge API.
 */

const _bridge = () =>
  (typeof window !== 'undefined' && window.__nexChat2Bridge ? window.__nexChat2Bridge : {});

function createSafeHostApi() {
  return {
    getMyUID() {
      const b = _bridge();
      return b.myUID || (typeof window !== 'undefined' ? window.myUID : '') || '';
    },
    getMyUsername() {
      const b = _bridge();
      return b.myUsername || (typeof window !== 'undefined' ? window.myUsername : '') || '';
    },
    getMyProfilePic() {
      const b = _bridge();
      return b.myProfilePic || (typeof window !== 'undefined' ? window.myProfilePic : '') || '';
    },
    getCurrentChat() {
      const b = _bridge();
      return {
        id: b.currentChatUser || (typeof window !== 'undefined' ? window.currentChatUser : null) || null,
        name: b.currentChatName || (typeof window !== 'undefined' ? window.currentChatName : null) || null,
        type: b.currentChatType || (typeof window !== 'undefined' ? window.currentChatType : 'direct') || 'direct',
        avatar: typeof window !== 'undefined' ? window.currentChatAvatar || null : null
      };
    },
    showNotif(message, type = 'info') {
      const b = _bridge();
      const fn = typeof b.showNotif === 'function'
        ? b.showNotif
        : (typeof window !== 'undefined' && typeof window.showNotif === 'function' ? window.showNotif : null);
      return fn ? fn(message, type) : undefined;
    },
    loadLazyFeature(key) {
      const b = _bridge();
      const fn = typeof b._loadLazyFeature === 'function'
        ? b._loadLazyFeature
        : (typeof window !== 'undefined' && typeof window._loadLazyFeature === 'function' ? window._loadLazyFeature : null);
      return fn ? fn(key) : Promise.resolve(null);
    },
    openChat(uid, username, profilePic, chatType = 'direct') {
      const b = _bridge();
      const fn = typeof b.openChat === 'function'
        ? b.openChat
        : (typeof window !== 'undefined' && typeof window.openChat === 'function' ? window.openChat : null);
      return fn ? fn(uid, username, profilePic, chatType) : undefined;
    },
    navigate(section, options) {
      const b = _bridge();
      const fn = typeof b.handleNavigation === 'function'
        ? b.handleNavigation
        : (typeof window !== 'undefined' && typeof window.handleNavigation === 'function' ? window.handleNavigation : null);
      return fn ? fn(section, options) : undefined;
    }
  };
}

function createNexPluginHost() {
  const listeners = new Map();
  const manifests = new Map();
  const loadingPromises = new Map();
  const loadedModules = new Map();
  const initializedIds = new Set();
  const slotRenderers = new Map();
  const api = createSafeHostApi();

  function on(event, handler) {
    if (!event || typeof handler !== 'function') return () => {};
    let set = listeners.get(event);
    if (!set) {
      set = new Set();
      listeners.set(event, set);
    }
    set.add(handler);
    return () => off(event, handler);
  }

  function once(event, handler) {
    if (typeof handler !== 'function') return () => {};
    const wrap = (payload) => {
      off(event, wrap);
      handler(payload);
    };
    return on(event, wrap);
  }

  function off(event, handler) {
    const set = listeners.get(event);
    if (!set) return;
    set.delete(handler);
    if (set.size === 0) listeners.delete(event);
  }

  function emit(event, payload = {}) {
    const set = listeners.get(event);
    if (!set || set.size === 0) return;
    for (const handler of [...set]) {
      try {
        handler(payload, host);
      } catch (err) {
        if (typeof console !== 'undefined' && console.warn) {
          console.warn(`[NexPluginHost] listener error on "${event}":`, err);
        }
      }
    }
  }

  function register(manifest) {
    if (!manifest || !manifest.id || typeof manifest.load !== 'function') {
      throw new TypeError('[NexPluginHost] manifest requires non-empty `id` and `load()`');
    }
    const entry = {
      slot: null,
      label: manifest.id,
      icon: '',
      order: 100,
      ...manifest
    };
    manifests.set(entry.id, entry);
    emit('plugin:registered', { id: entry.id, slot: entry.slot });
    return entry;
  }

  function getPlugins(slot = null) {
    const items = [...manifests.values()];
    const filtered = slot ? items.filter((p) => p.slot === slot) : items;
    return filtered.sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
  }

  async function load(id, context = {}) {
    if (loadedModules.has(id)) {
      const cachedMod = loadedModules.get(id);
      if (context && context.activate && typeof cachedMod?.open === 'function') {
        await cachedMod.open(host, context);
      }
      return cachedMod;
    }
    if (loadingPromises.has(id)) return loadingPromises.get(id);
    const manifest = manifests.get(id);
    if (!manifest) return null;

    const task = Promise.resolve()
      .then(() => manifest.load())
      .then(async (mod) => {
        loadedModules.set(id, mod);
        if (!initializedIds.has(id)) {
          initializedIds.add(id);
          const initFn = typeof mod?.init === 'function' ? mod.init : (typeof mod?.default === 'function' ? mod.default : null);
          if (initFn) await initFn(host, context);
          emit('plugin:loaded', { id, manifest });
        }
        if (context && context.activate && typeof mod?.open === 'function') {
          await mod.open(host, context);
        }
        return mod;
      })
      .catch((err) => {
        loadingPromises.delete(id);
        throw err;
      });

    loadingPromises.set(id, task);
    return task;
  }

  function registerSlotRenderer(slot, renderer) {
    if (!slot || typeof renderer !== 'function') return () => {};
    slotRenderers.set(slot, renderer);
    return () => {
      if (slotRenderers.get(slot) === renderer) slotRenderers.delete(slot);
    };
  }

  function mountSlot(slot, container, context = {}) {
    const plugins = getPlugins(slot);
    const customRenderer = slotRenderers.get(slot);
    if (customRenderer) return customRenderer(plugins, container, host, context);
    return plugins;
  }

  const host = {
    version: 1,
    api,
    on,
    once,
    off,
    emit,
    register,
    getPlugins,
    load,
    registerSlotRenderer,
    mountSlot,
    isLoaded: (id) => loadedModules.has(id)
  };
  return host;
}

export const NexPluginHost =
  (typeof window !== 'undefined' && window.NexPluginHost) || createNexPluginHost();

if (typeof window !== 'undefined' && !window.NexPluginHost) {
  window.NexPluginHost = NexPluginHost;
}

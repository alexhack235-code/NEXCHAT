/**
 * NEXCHAT Ambient UI Glow Manager
 * Classic synchronous IIFE helper (safe for <head> before first paint in chat.html & reels.html).
 * Canonical storage: localStorage.nexchat_settings.uiGlowEnabled (default: false).
 */
(function (global) {
  'use strict';

  var SETTINGS_KEY = 'nexchat_settings';
  var ROOT_CLASS = 'nex-glow-enabled';
  var MESSAGE_TYPE = 'nex:glow-setting';
  var EVENT_NAME = 'nex:glow-changed';
  var listenerBound = false;

  function readSettings() {
    try {
      var raw = global.localStorage && global.localStorage.getItem(SETTINGS_KEY);
      if (!raw) return {};
      var parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  function writeGlowSetting(enabled) {
    try {
      if (!global.localStorage) return;
      var settings = readSettings();
      settings.uiGlowEnabled = Boolean(enabled);
      global.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch (_) {}
  }

  function isEnabled() {
    var settings = readSettings();
    return settings.uiGlowEnabled === true;
  }

  function apply(enabled) {
    var flag = Boolean(enabled);
    var doc = global.document;
    if (doc && doc.documentElement) {
      doc.documentElement.classList.toggle(ROOT_CLASS, flag);
      doc.documentElement.dataset.nexGlow = flag ? 'on' : 'off';
    }
    if (doc && doc.body) {
      doc.body.classList.toggle(ROOT_CLASS, flag);
    }
    return flag;
  }

  function dispatchGlowEvent(enabled) {
    try {
      if (typeof global.CustomEvent === 'function') {
        global.dispatchEvent(new global.CustomEvent(EVENT_NAME, { detail: { enabled: Boolean(enabled) } }));
      }
    } catch (_) {}
  }

  function notifyFrames(enabled) {
    var doc = global.document;
    var loc = global.location;
    if (!doc || !loc || !loc.origin) return;
    var flag = Boolean(enabled);
    try {
      var frames = doc.querySelectorAll('iframe');
      for (var i = 0; i < frames.length; i++) {
        var frame = frames[i];
        if (!frame || !frame.contentWindow) continue;
        try {
          var src = frame.getAttribute('src') || '';
          if (src && !src.startsWith('/') && !src.startsWith('./') && !src.startsWith('reels') && !src.startsWith('advertisement')) {
            var parsed = new URL(src, loc.href);
            if (parsed.origin !== loc.origin) continue;
          }
          frame.contentWindow.postMessage({ type: MESSAGE_TYPE, enabled: flag }, loc.origin);
        } catch (_) {}
      }
    } catch (_) {}
  }

  function syncFromStorage() {
    var enabled = isEnabled();
    apply(enabled);
    return enabled;
  }

  function setEnabled(bool) {
    var enabled = Boolean(bool);
    writeGlowSetting(enabled);
    apply(enabled);
    dispatchGlowEvent(enabled);
    notifyFrames(enabled);
    return enabled;
  }

  function initListener() {
    if (listenerBound || typeof global.addEventListener !== 'function') return;
    listenerBound = true;

    global.addEventListener('message', function (event) {
      try {
        var loc = global.location;
        if (!loc || event.origin !== loc.origin) return;
        if (!event.data || event.data.type !== MESSAGE_TYPE) return;
        var enabled = Boolean(event.data.enabled);
        apply(enabled);
        dispatchGlowEvent(enabled);
        notifyFrames(enabled);
      } catch (_) {}
    });

    global.addEventListener('storage', function (event) {
      if (!event || event.key === SETTINGS_KEY || event.key === null) {
        var enabled = syncFromStorage();
        dispatchGlowEvent(enabled);
        notifyFrames(enabled);
      }
    });

    if (global.document && global.document.readyState === 'loading') {
      global.document.addEventListener('DOMContentLoaded', function () {
        apply(isEnabled());
      }, { once: true });
    }
  }

  // Apply synchronously before first paint
  apply(isEnabled());
  initListener();

  global.NexGlowManager = {
    isEnabled: isEnabled,
    apply: apply,
    setEnabled: setEnabled,
    syncFromStorage: syncFromStorage,
    notifyFrames: notifyFrames,
    initListener: initListener
  };
})(typeof window !== 'undefined' ? window : globalThis);

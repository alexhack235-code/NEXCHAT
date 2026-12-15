/**
 * NEXCHAT Permanent Translation Cache & DOM Re-Hydrator
 * Persists manual & auto-translated message outputs in localStorage so navigating
 * between sections, chats, groups, or reloading preserves translations immediately.
 * Strictly zero Unicode emojis (FontAwesome icons only).
 */

const STORAGE_KEY = 'nex_permanent_translations_v1';
const MAX_TEXT_ENTRIES = 350;
const MAX_MSG_ENTRIES = 250;

function safeReadStore() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { byText: {}, byMsg: {} };
    const parsed = JSON.parse(raw);
    return {
      byText: parsed && typeof parsed.byText === 'object' ? parsed.byText : {},
      byMsg: parsed && typeof parsed.byMsg === 'object' ? parsed.byMsg : {}
    };
  } catch (_) {
    return { byText: {}, byMsg: {} };
  }
}

function safeWriteStore(store) {
  try {
    const prune = (obj, max) => {
      const keys = Object.keys(obj);
      if (keys.length <= max) return obj;
      keys.sort((a, b) => (obj[a]?.ts || 0) - (obj[b]?.ts || 0));
      const trimmed = {};
      for (const k of keys.slice(keys.length - max)) trimmed[k] = obj[k];
      return trimmed;
    };
    store.byText = prune(store.byText, MAX_TEXT_ENTRIES);
    store.byMsg = prune(store.byMsg, MAX_MSG_ENTRIES);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch (_) {}
}

let _memStore = null;
function getStore() {
  if (!_memStore) _memStore = safeReadStore();
  return _memStore;
}

export function normalizeTextKey(rawText, targetLang) {
  const normLang = String(targetLang || 'en').trim().toLowerCase();
  const cleanText = String(rawText || '').trim().toLowerCase().slice(0, 500);
  return cleanText ? `${normLang}:${cleanText}` : '';
}

export function savePersistentTranslation({ docId = '', rawText = '', translated = '', detected = 'Auto', target = 'en', auto = false } = {}) {
  const cleanTrans = String(translated || '').trim();
  if (!cleanTrans) return;
  const store = getStore();
  const ts = Date.now();
  const textKey = normalizeTextKey(rawText, target);
  if (textKey) {
    store.byText[textKey] = { translated: cleanTrans, detected, target, ts };
  }
  if (docId) {
    store.byMsg[String(docId)] = {
      docId: String(docId),
      rawText: String(rawText || '').slice(0, 500),
      translated: cleanTrans,
      detected,
      target,
      auto: Boolean(auto),
      ts
    };
  }
  safeWriteStore(store);
}

export function getSavedTranslation(docId, rawText, targetLang) {
  const store = getStore();
  if (docId && store.byMsg[String(docId)]) {
    const entry = store.byMsg[String(docId)];
    if (!targetLang || String(entry.target || '').toLowerCase() === String(targetLang).toLowerCase()) {
      return entry;
    }
  }
  const textKey = normalizeTextKey(rawText, targetLang);
  if (textKey && store.byText[textKey]) {
    return store.byText[textKey];
  }
  return null;
}

export function removePersistentMessageTranslation(docId) {
  if (!docId) return;
  const store = getStore();
  if (store.byMsg[String(docId)]) {
    delete store.byMsg[String(docId)];
    safeWriteStore(store);
  }
}

function escapeHtmlSafe(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Synchronously re-hydrates persisted translations onto freshly rendered bubbles
 * inside `#messages-area` so translations stay permanent when switching sections.
 */
export function restorePersistedTranslationsInDom(scopeEl) {
  const root = scopeEl || (typeof document !== 'undefined' ? document.getElementById('messages-area') : null);
  if (!root || !root.querySelectorAll) return;
  const store = getStore();
  const byMsg = store.byMsg;
  if (!byMsg || !Object.keys(byMsg).length) return;

  const bubbles = root.querySelectorAll('.message-bubble, .nex-msg-bubble');
  bubbles.forEach((bubble) => {
    const wrapper = bubble.closest('.message-wrapper, .nex-msg-wrapper');
    const docId = bubble.dataset?.docId || wrapper?.dataset?.docId || wrapper?.dataset?.messageId || '';
    if (!docId) return;
    const saved = byMsg[String(docId)];
    if (!saved || !saved.translated) return;

    if (bubble.querySelector('.inline-msg-translation-card, .auto-translated-card, .nex-translated-box')) return;

    const card = document.createElement('div');
    if (saved.auto) {
      const showOrig = localStorage.getItem('nex_auto_translate_show_original') !== 'false';
      card.className = 'auto-translated-card';
      card.style.cssText = 'margin-top:2px;padding:2px 5px;background:rgba(0,242,255,0.06);border-left:1.5px solid #00f2ff;border-radius:4px;font-size:7.5px;line-height:1.2;color:#e2e8f0;max-width:100%;box-sizing:border-box;';
      card.innerHTML = `
        <div class="auto-trans-badge" style="font-size:6.5px;padding:0;margin-bottom:1px;line-height:1.1;color:#00f2ff;font-weight:700;display:inline-flex;align-items:center;gap:3px;">
          <i class="fa-solid fa-language" style="font-size:7px;"></i> ${escapeHtmlSafe(String(saved.target || 'EN').toUpperCase())}
        </div>
        <div class="auto-trans-text" style="color:#f8fafc;font-size:8px;line-height:1.2;">${escapeHtmlSafe(saved.translated)}</div>
        ${saved.rawText ? `<div class="auto-trans-original" style="display:${showOrig ? 'block' : 'none'};font-size:6.5px;line-height:1.15;opacity:0.7;">"${escapeHtmlSafe(saved.rawText)}"</div>` : ''}
      `;
      bubble.dataset.autoTranslated = 'true';
      bubble.dataset.isTranslated = 'true';
    } else {
      card.className = 'inline-msg-translation-card';
      card.style.cssText = 'margin-top:2px;padding:2px 5px;background:rgba(0,242,255,0.06);border-left:1.5px solid #00f2ff;border-radius:4px;font-size:7.5px;line-height:1.2;color:#e2e8f0;max-width:100%;box-sizing:border-box;';
      card.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:4px;margin-bottom:1px;font-size:6.5px;line-height:1.1;font-weight:700;color:#00f2ff;text-transform:uppercase;">
          <div style="display:flex;align-items:center;gap:2px;">
            <i class="fa-solid fa-language" style="font-size:7px;"></i>
            <span class="inline-trans-label">${escapeHtmlSafe(String(saved.target || 'EN').toUpperCase())}</span>
          </div>
          <button type="button" class="inline-trans-close-btn" title="Dismiss" style="background:transparent;border:none;color:#94a3b8;cursor:pointer;padding:0 2px;min-width:12px;min-height:12px;line-height:1;display:inline-flex;align-items:center;justify-content:center;font-size:7px;">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>
        <div class="inline-trans-content" style="font-size:8px;line-height:1.2;color:#f8fafc;word-break:normal;">${escapeHtmlSafe(saved.translated)}</div>
      `;
      card.querySelector('.inline-trans-close-btn')?.addEventListener('click', (ev) => {
        ev.stopPropagation();
        removePersistentMessageTranslation(docId);
        card.remove();
      });
    }

    const insertBeforeEl = bubble.querySelector('.message-hover-actions, .message-time-row, .time-span, .nex-msg-meta');
    if (insertBeforeEl && insertBeforeEl.parentNode === bubble) {
      bubble.insertBefore(card, insertBeforeEl);
    } else {
      bubble.appendChild(card);
    }
  });
}

if (typeof window !== 'undefined') {
  window.NexPersistentTranslations = {
    normalizeTextKey,
    saveMessageTranslation: savePersistentTranslation,
    getSavedTranslation,
    removeMessageTranslation: removePersistentMessageTranslation,
    restoreMessageTranslations: restorePersistedTranslationsInDom
  };
}

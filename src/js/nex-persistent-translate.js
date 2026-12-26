/**
 * NEXCHAT Permanent Translation Cache & DOM Re-Hydrator
 * Persists manual & auto-translated message outputs in localStorage so navigating
 * between sections, chats, groups, or reloading preserves translations immediately.
 * Strictly zero Unicode emojis (FontAwesome icons only).
 */

const STORAGE_KEY = 'nex_permanent_translations_v1';
const MAX_TEXT_ENTRIES = 350;
const MAX_MSG_ENTRIES = 250;

const QUICK_PILLS = [
  { lang: 'en', label: 'EN' },
  { lang: 'es', label: 'ES' },
  { lang: 'pidgin', label: 'PID' },
  { lang: 'fr', label: 'FR' },
  { lang: 'de', label: 'DE' },
  { lang: 'zh', label: 'ZH' },
  { lang: 'ar', label: 'AR' },
  { lang: 'ru', label: 'RU' }
];

function isIdenticalText(a, b) {
  const sa = String(a || '').trim().toLowerCase();
  const sb = String(b || '').trim().toLowerCase();
  return Boolean(sa && sb && sa === sb);
}

function safeReadStore() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { byText: {}, byMsg: {} };
    const parsed = JSON.parse(raw);
    return {
      byText: parsed && typeof parsed.byText === 'object' && parsed.byText ? parsed.byText : {},
      byMsg: parsed && typeof parsed.byMsg === 'object' && parsed.byMsg ? parsed.byMsg : {}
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
  const cleanRaw = String(rawText || '').trim();
  const cleanTrans = String(translated || '').trim();
  if (!cleanTrans) return false;
  if (cleanRaw && isIdenticalText(cleanRaw, cleanTrans)) return false;

  const store = getStore();
  const ts = Date.now();
  const textKey = normalizeTextKey(cleanRaw, target);
  if (textKey) {
    store.byText[textKey] = { translated: cleanTrans, detected, target, ts };
  }
  if (docId) {
    store.byMsg[String(docId)] = {
      docId: String(docId),
      rawText: cleanRaw.slice(0, 500),
      translated: cleanTrans,
      detected,
      target,
      auto: Boolean(auto),
      ts
    };
  }
  safeWriteStore(store);
  return true;
}

export function getSavedTranslation(docId, rawText, targetLang) {
  const store = getStore();
  const normReqTarget = targetLang ? String(targetLang).trim().toLowerCase() : '';
  if (docId && store.byMsg[String(docId)]) {
    const entry = store.byMsg[String(docId)];
    const entryTarget = String(entry.target || '').trim().toLowerCase();
    const matchesTarget = !normReqTarget || entryTarget === normReqTarget;
    if (matchesTarget && entry.translated && !isIdenticalText(entry.rawText || rawText, entry.translated)) {
      return entry;
    }
  }
  const textKey = normalizeTextKey(rawText, targetLang);
  if (textKey && store.byText[textKey]) {
    const textEntry = store.byText[textKey];
    if (textEntry.translated && !isIdenticalText(rawText, textEntry.translated)) {
      return textEntry;
    }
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

function speakTextFallback(text, lang) {
  if (!text) return;
  if (typeof window !== 'undefined' && window.CyberFeatures?.translator?.speakText) {
    window.CyberFeatures.translator.speakText(text, lang);
    return;
  }
  if (typeof window !== 'undefined' && window.speechSynthesis) {
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = lang === 'pidgin' || lang === 'pcm' ? 'en-NG' : (lang || 'en');
      window.speechSynthesis.speak(u);
    } catch (_) {}
  }
}

function copyTextFallback(text) {
  if (!text) return;
  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    navigator.clipboard.writeText(text).then(() => {
      if (typeof window !== 'undefined' && typeof window.showNotif === 'function') {
        window.showNotif('Translated text copied to clipboard.', 'success', 1500);
      }
    }).catch(() => {});
    return;
  }
  if (typeof document !== 'undefined') {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none;';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      if (typeof window !== 'undefined' && typeof window.showNotif === 'function') {
        window.showNotif('Translated text copied to clipboard.', 'success', 1500);
      }
    } catch (_) {}
  }
}

async function resolveInlinePillTranslation(rawText, targetLang) {
  if (!rawText) return '';
  if (typeof window !== 'undefined' && typeof window.fastTranslateSync === 'function') {
    const syncHit = window.fastTranslateSync(rawText, targetLang);
    if (syncHit && !isIdenticalText(rawText, syncHit)) return syncHit;
  }
  if (typeof window !== 'undefined' && typeof window.fastTranslateAsync === 'function') {
    try {
      const asyncHit = await window.fastTranslateAsync(rawText, targetLang);
      if (asyncHit && !isIdenticalText(rawText, asyncHit)) return asyncHit;
    } catch (_) {}
  }
  if (typeof window !== 'undefined' && window.CyberFeatures?.translator?.translateText) {
    try {
      const suiteHit = await window.CyberFeatures.translator.translateText(rawText, targetLang);
      if (suiteHit && !isIdenticalText(rawText, suiteHit)) return suiteHit;
    } catch (_) {}
  }
  return '';
}

function getBubbleDocId(bubble) {
  if (!bubble) return '';
  const wrapper = bubble.closest?.('.message-wrapper, .nex-msg-wrapper');
  return (
    bubble.dataset?.docId ||
    bubble.dataset?.messageId ||
    bubble.dataset?.msgId ||
    wrapper?.dataset?.docId ||
    wrapper?.dataset?.messageId ||
    wrapper?.dataset?.msgId ||
    ''
  );
}

export function hasTranslationCard(bubble) {
  return Boolean(bubble && bubble.querySelector?.('.inline-msg-translation-card, .auto-translated-card, .nex-translated-box'));
}

export function clearBubbleTranslationCards(bubble) {
  if (!bubble || !bubble.querySelectorAll) return;
  bubble.querySelectorAll('.inline-msg-translation-card, .auto-translated-card, .nex-translated-box').forEach((el) => el.remove());
  if (bubble.dataset) {
    delete bubble.dataset.autoTranslated;
    delete bubble.dataset.isTranslated;
  }
}

export function createInlineTranslationCard({ docId = '', rawText = '', translated = '', target = 'en', bubble = null } = {}) {
  let activeLang = String(target || 'en').trim().toLowerCase();
  let currentText = String(translated || '').trim();
  let reqSeq = 0;

  const card = document.createElement('div');
  card.className = 'inline-msg-translation-card';
  card.style.cssText = 'margin-top:2px;padding:2px 5px;background:rgba(0,242,255,0.06);border-left:1.5px solid #00f2ff;border-radius:4px;font-size:7.5px;line-height:1.2;color:#e2e8f0;max-width:100%;box-sizing:border-box;';

  const pillHtml = QUICK_PILLS.map((p) => {
    const isActive = p.lang === activeLang || (p.lang === 'pidgin' && activeLang === 'pcm');
    return `<button type="button" class="trans-pill${isActive ? ' active' : ''}" data-lang="${p.lang}" style="background:rgba(255,255,255,0.06);border:1px solid ${isActive ? '#00f2ff' : 'rgba(255,255,255,0.12)'};color:${isActive ? '#00f2ff' : '#cbd5e1'};min-height:12px;min-width:14px;padding:0 3px;font-size:6.5px;line-height:1.1;font-weight:700;border-radius:3px;cursor:pointer;touch-action:manipulation;">${p.label}</button>`;
  }).join('');

  card.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:4px;margin-bottom:1px;font-size:6.5px;line-height:1.1;font-weight:700;color:#00f2ff;text-transform:uppercase;">
      <div style="display:flex;align-items:center;gap:2px;">
        <i class="fa-solid fa-language" style="font-size:7px;"></i>
        <span class="inline-trans-label">NEX Engine (${escapeHtmlSafe(activeLang.toUpperCase())})</span>
      </div>
      <div style="display:flex;align-items:center;gap:2px;">
        <button type="button" class="inline-trans-speak-btn" title="Speak translation" style="background:rgba(0,242,255,0.08);border:1px solid rgba(0,242,255,0.2);color:#00f2ff;cursor:pointer;min-width:13px;min-height:12px;padding:0 2px;border-radius:3px;display:inline-flex;align-items:center;justify-content:center;font-size:6.5px;line-height:1;touch-action:manipulation;">
          <i class="fa-solid fa-volume-high"></i>
        </button>
        <button type="button" class="inline-trans-copy-btn" title="Copy translated text" style="background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.12);color:#cbd5e1;cursor:pointer;min-width:13px;min-height:12px;padding:0 2px;border-radius:3px;display:inline-flex;align-items:center;justify-content:center;font-size:6.5px;line-height:1;touch-action:manipulation;">
          <i class="fa-solid fa-copy"></i>
        </button>
        <button type="button" class="inline-trans-close-btn" title="Dismiss" style="background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.12);color:#94a3b8;cursor:pointer;min-width:13px;min-height:12px;padding:0 2px;border-radius:3px;display:inline-flex;align-items:center;justify-content:center;font-size:6.5px;line-height:1;touch-action:manipulation;">
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>
    </div>
    <div class="inline-trans-content" style="font-size:8px;line-height:1.2;color:#f8fafc;word-break:normal;">${escapeHtmlSafe(currentText)}</div>
    <div class="inline-trans-pills" style="margin-top:2px;display:flex;gap:2px;flex-wrap:wrap;">${pillHtml}</div>
  `;

  card.querySelector('.inline-trans-speak-btn')?.addEventListener('click', (ev) => {
    ev.stopPropagation();
    if (currentText) speakTextFallback(currentText, activeLang);
  });

  card.querySelector('.inline-trans-copy-btn')?.addEventListener('click', (ev) => {
    ev.stopPropagation();
    if (currentText) copyTextFallback(currentText);
  });

  card.querySelector('.inline-trans-close-btn')?.addEventListener('click', (ev) => {
    ev.stopPropagation();
    removePersistentMessageTranslation(docId);
    if (bubble && bubble.dataset) {
      delete bubble.dataset.isTranslated;
    }
    card.remove();
  });

  card.querySelectorAll('.trans-pill').forEach((pill) => {
    pill.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      const nextLang = pill.dataset.lang;
      if (!nextLang) return;
      const mySeq = ++reqSeq;
      activeLang = nextLang;

      card.querySelectorAll('.trans-pill').forEach((p) => {
        const match = p === pill;
        p.classList.toggle('active', match);
        p.style.borderColor = match ? '#00f2ff' : 'rgba(255,255,255,0.12)';
        p.style.color = match ? '#00f2ff' : '#cbd5e1';
      });

      const contentEl = card.querySelector('.inline-trans-content');
      const labelEl = card.querySelector('.inline-trans-label');
      if (labelEl) labelEl.textContent = `NEX Engine (${nextLang.toUpperCase()})`;

      const sourceText = String(rawText || '').trim();
      const cached = getSavedTranslation(docId, sourceText, nextLang);
      if (cached && cached.translated && !isIdenticalText(sourceText, cached.translated)) {
        if (mySeq !== reqSeq) return;
        currentText = cached.translated;
        if (contentEl) contentEl.textContent = currentText;
        savePersistentTranslation({ docId, rawText: sourceText, translated: currentText, detected: 'NEX', target: nextLang, auto: false });
        return;
      }

      if (!sourceText) return;
      if (contentEl) contentEl.innerHTML = '<i class="fa-solid fa-spinner fa-spin" style="font-size:7px;"></i> NEX Engine...';
      const nextTrans = await resolveInlinePillTranslation(sourceText, nextLang);
      if (mySeq !== reqSeq) return;
      if (nextTrans && !isIdenticalText(sourceText, nextTrans)) {
        currentText = nextTrans;
        if (contentEl) contentEl.textContent = currentText;
        savePersistentTranslation({ docId, rawText: sourceText, translated: currentText, detected: 'NEX', target: nextLang, auto: false });
      } else if (contentEl) {
        contentEl.textContent = currentText || sourceText;
      }
    });
  });

  return card;
}

export function createAutoTranslationCard({ rawText = '', translated = '', target = 'en', showOriginal = null } = {}) {
  const showOrig = showOriginal !== null
    ? Boolean(showOriginal)
    : (typeof localStorage !== 'undefined' ? localStorage.getItem('nex_auto_translate_show_original') !== 'false' : true);
  const cleanTrans = String(translated || '').trim();
  const cleanRaw = String(rawText || '').trim();
  const card = document.createElement('div');
  card.className = 'auto-translated-card';
  card.style.cssText = 'margin-top:2px;padding:2px 5px;background:rgba(0,242,255,0.06);border-left:1.5px solid #00f2ff;border-radius:4px;font-size:7.5px;line-height:1.2;color:#e2e8f0;max-width:100%;box-sizing:border-box;';
  card.innerHTML = `
    <div class="auto-trans-badge" style="font-size:6.5px;padding:0;margin-bottom:1px;line-height:1.1;color:#00f2ff;font-weight:700;display:inline-flex;align-items:center;gap:3px;">
      <i class="fa-solid fa-language" style="font-size:7px;"></i> ${escapeHtmlSafe(String(target || 'EN').toUpperCase())}
      <button type="button" class="auto-trans-speak-btn" title="Pronounce" style="background:none;border:none;color:#00f3ff;cursor:pointer;margin-left:3px;padding:0;font-size:7px;line-height:1;">
        <i class="fa-solid fa-volume-high"></i>
      </button>
    </div>
    <div class="auto-trans-text" style="color:#f8fafc;font-size:8px;line-height:1.2;">${escapeHtmlSafe(cleanTrans)}</div>
    ${cleanRaw ? `<div class="auto-trans-original" style="display:${showOrig ? 'block' : 'none'};font-size:6.5px;line-height:1.15;opacity:0.7;">"${escapeHtmlSafe(cleanRaw)}"</div>` : ''}
  `;
  card.querySelector('.auto-trans-speak-btn')?.addEventListener('click', (ev) => {
    ev.stopPropagation();
    speakTextFallback(cleanTrans, target);
  });
  return card;
}

export function hydrateBubbleTranslation(bubble, entry = null) {
  if (!bubble || hasTranslationCard(bubble)) return false;
  const docId = entry?.docId || getBubbleDocId(bubble);
  if (!docId && !entry) return false;
  const saved = entry || getStore().byMsg[String(docId)];
  if (!saved || !saved.translated) return false;
  if (isIdenticalText(saved.rawText, saved.translated)) return false;

  const card = saved.auto
    ? createAutoTranslationCard({
        rawText: saved.rawText,
        translated: saved.translated,
        target: saved.target
      })
    : createInlineTranslationCard({
        docId,
        rawText: saved.rawText,
        translated: saved.translated,
        target: saved.target,
        bubble
      });

  if (saved.auto && bubble.dataset) {
    bubble.dataset.autoTranslated = 'true';
  }
  if (bubble.dataset) {
    bubble.dataset.isTranslated = 'true';
  }

  const insertBeforeEl = bubble.querySelector('.message-hover-actions, .message-time-row, .time-span, .nex-msg-meta');
  if (insertBeforeEl && insertBeforeEl.parentNode === bubble) {
    bubble.insertBefore(card, insertBeforeEl);
  } else {
    bubble.appendChild(card);
  }
  return true;
}

/**
 * Synchronously re-hydrates persisted translations onto freshly rendered bubbles
 * inside `#messages-area` (or a single VirtualScroller item/bubble) without duplicates.
 */
export function restorePersistedTranslationsInDom(scopeEl) {
  const root = scopeEl || (typeof document !== 'undefined' ? document.getElementById('messages-area') : null);
  if (!root) return 0;
  const store = getStore();
  const byMsg = store.byMsg;
  if (!byMsg || !Object.keys(byMsg).length) return 0;

  let bubbles = [];
  if (root.matches && root.matches('.message-bubble, .nex-msg-bubble')) {
    bubbles = [root];
  } else if (root.querySelectorAll) {
    bubbles = Array.from(root.querySelectorAll('.message-bubble, .nex-msg-bubble'));
  }

  let hydratedCount = 0;
  bubbles.forEach((bubble) => {
    const docId = getBubbleDocId(bubble);
    if (!docId) return;
    const saved = byMsg[String(docId)];
    if (!saved || !saved.translated) return;
    if (hydrateBubbleTranslation(bubble, { ...saved, docId })) {
      hydratedCount++;
    }
  });
  return hydratedCount;
}

if (typeof window !== 'undefined') {
  window.NexPersistentTranslations = {
    normalizeTextKey,
    savePersistentTranslation,
    saveMessageTranslation: savePersistentTranslation,
    getSavedTranslation,
    removePersistentMessageTranslation,
    removeMessageTranslation: removePersistentMessageTranslation,
    restorePersistedTranslationsInDom,
    restoreMessageTranslations: restorePersistedTranslationsInDom,
    hydrateBubbleTranslation,
    createInlineTranslationCard,
    createAutoTranslationCard,
    clearBubbleTranslationCards,
    hasTranslationCard
  };
}

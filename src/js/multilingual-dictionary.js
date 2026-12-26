/**
 * NEXCHAT Multilingual Lexicon & Master Aggregator
 * Re-exports modular per-country dictionaries from src/js/languages/
 * Covers all 195 sovereign nations on Earth.
 * Sub-0.0001s in-memory O(1) hash map lookup with lazy per-language dynamic chunks.
 */
import {
  ALL_LANGUAGE_MODULES,
  LANGUAGE_REGISTRY,
  WORLD_COUNTRIES_DATABASE,
  resolveCountryToLanguage,
  EN_REVERSE_DICTIONARY,
  LANGUAGE_LOADERS,
  loadLanguageDictionary,
  loadAllLanguageModules
} from './languages/index.js';

export const EXPANDED_MULTILINGUAL_DICTIONARY = ALL_LANGUAGE_MODULES;
export {
  LANGUAGE_REGISTRY,
  WORLD_COUNTRIES_DATABASE,
  resolveCountryToLanguage,
  EN_REVERSE_DICTIONARY,
  LANGUAGE_LOADERS,
  loadLanguageDictionary,
  loadAllLanguageModules
};
export const loadMultilingualDictionary = loadAllLanguageModules;

function resolveActiveTargetLangCode() {
  try {
    if (typeof localStorage === 'undefined') return 'en';
    const raw = (
      localStorage.getItem('nex_auto_translate_target_lang') ||
      localStorage.getItem('nexchat_preferred_language') ||
      localStorage.getItem('nex_preferred_lang') ||
      localStorage.getItem('userLang') ||
      'en'
    ).trim().toLowerCase();
    if (!raw || raw === 'en') return 'en';
    if (raw === 'pidgin') return 'pcm';
    if (LANGUAGE_LOADERS[raw]) return raw;
    const base = raw.split(/[-_]/)[0];
    if (LANGUAGE_LOADERS[base]) return base;
    const resolved = resolveCountryToLanguage(raw);
    return resolved && LANGUAGE_LOADERS[resolved] ? resolved : 'en';
  } catch (_) {
    return 'en';
  }
}

export function prewarmPreferredLanguages() {
  const target = resolveActiveTargetLangCode();
  const tasks = [loadLanguageDictionary('en').catch(() => null)];
  if (target && target !== 'en') {
    tasks.unshift(loadLanguageDictionary(target).catch(() => null));
  }
  return Promise.all(tasks);
}

if (typeof window !== 'undefined') {
  const scheduleIdle = (cb) => {
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(cb, { timeout: 2500 });
    } else {
      setTimeout(cb, 250);
    }
  };
  const afterPaint = () => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => scheduleIdle(() => { prewarmPreferredLanguages(); }));
    } else {
      scheduleIdle(() => { prewarmPreferredLanguages(); });
    }
  };
  if (typeof document !== 'undefined' && document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', afterPaint, { once: true });
  } else {
    afterPaint();
  }
}

export default EXPANDED_MULTILINGUAL_DICTIONARY;

/**
 * NEXCHAT Fast Translator Core & Acceleration Matrix
 * Provides 0ms in-memory LRU caching, per-language lazy dynamic dictionary chunks,
 * progressive non-blocking Map indexing, offline short-circuiting, and speculative racing.
 * Strictly 0 Unicode emojis.
 */
import { WORLD_COUNTRIES_DATABASE, resolveCountryToLanguage } from './languages/world-countries-registry.js';

// ---------------------------------------------------------------------------
// TIER 0: HIGH-SPEED IN-MEMORY LRU CACHE & SESSION BACKING
// ---------------------------------------------------------------------------
class FastTranslationLRUCache {
  constructor(maxSize = 5000) {
    this.maxSize = maxSize;
    this.cache = new Map();
    this._saveTimer = null;
    this.loadSessionEntries();
  }

  loadSessionEntries() {
    try {
      if (typeof localStorage !== 'undefined') {
        const local = localStorage.getItem('nex_learned_lexicon');
        if (local) {
          const parsed = JSON.parse(local);
          for (const [k, v] of Object.entries(parsed)) {
            if (typeof v === 'string' && v.trim()) {
              this.cache.set(k, v);
            }
          }
        }
      }
      if (typeof sessionStorage !== 'undefined') {
        const stored = sessionStorage.getItem('nex_fast_trans_cache');
        if (stored) {
          const parsed = JSON.parse(stored);
          for (const [k, v] of Object.entries(parsed)) {
            if (typeof v === 'string' && v.trim()) {
              this.cache.set(k, v);
            }
          }
        }
      }
    } catch (_) {}
  }

  saveSessionEntries() {
    try {
      const obj = {};
      let count = 0;
      for (const [k, v] of this.cache.entries()) {
        obj[k] = v;
        count++;
        if (count > 2500) break;
      }
      const serialized = JSON.stringify(obj);
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('nex_learned_lexicon', serialized);
      }
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem('nex_fast_trans_cache', serialized);
      }
    } catch (_) {}
  }

  scheduleSessionSave() {
    if (this._saveTimer) return;
    this._saveTimer = setTimeout(() => {
      this._saveTimer = null;
      this.saveSessionEntries();
    }, 1500);
  }

  get(key) {
    if (!this.cache.has(key)) return null;
    const value = this.cache.get(key);
    this.cache.delete(key);
    this.cache.set(key, value);
    return value;
  }

  set(key, value) {
    if (!value || typeof value !== 'string') return;
    if (this.cache.has(key)) {
      this.cache.delete(key);
    } else if (this.cache.size >= this.maxSize) {
      const firstKey = this.cache.keys().next().value;
      this.cache.delete(firstKey);
    }
    this.cache.set(key, value);
    this.scheduleSessionSave();
  }
}

export const translationLRU = new FastTranslationLRUCache(5000);
export { WORLD_COUNTRIES_DATABASE, resolveCountryToLanguage };

// ---------------------------------------------------------------------------
// TIER 1: PER-LANGUAGE LAZY DYNAMIC CHUNKS (NO MONOLITHIC BOOT PARSE)
// ---------------------------------------------------------------------------
const LANGUAGE_CHUNK_LOADERS = {
  ro: () => import('./languages/romania.js').then((m) => m.RO_DICTIONARY || m.default || {}),
  de: () => import('./languages/germany.js').then((m) => m.DE_DICTIONARY || m.default || {}),
  es: () => import('./languages/spain.js').then((m) => m.ES_DICTIONARY || m.default || {}),
  fr: () => import('./languages/france.js').then((m) => m.FR_DICTIONARY || m.default || {}),
  id: () => import('./languages/indonesia.js').then((m) => m.ID_DICTIONARY || m.default || {}),
  ms: () => import('./languages/malaysia.js').then((m) => m.MS_DICTIONARY || m.default || {}),
  ur: () => import('./languages/pakistan-urdu.js').then((m) => m.UR_DICTIONARY || m.default || {}),
  hi: () => import('./languages/india-hindi.js').then((m) => m.HI_DICTIONARY || m.default || {}),
  ar: () => import('./languages/arabia.js').then((m) => m.AR_DICTIONARY || m.default || {}),
  ru: () => import('./languages/russia.js').then((m) => m.RU_DICTIONARY || m.default || {}),
  pt: () => import('./languages/portugal-brazil.js').then((m) => m.PT_DICTIONARY || m.default || {}),
  it: () => import('./languages/italy.js').then((m) => m.IT_DICTIONARY || m.default || {}),
  tr: () => import('./languages/turkey.js').then((m) => m.TR_DICTIONARY || m.default || {}),
  ja: () => import('./languages/japan.js').then((m) => m.JA_DICTIONARY || m.default || {}),
  zh: () => import('./languages/china.js').then((m) => m.ZH_DICTIONARY || m.default || {}),
  ko: () => import('./languages/korea.js').then((m) => m.KO_DICTIONARY || m.default || {}),
  sw: () => import('./languages/swahili.js').then((m) => m.SW_DICTIONARY || m.default || {}),
  tl: () => import('./languages/philippines-tagalog.js').then((m) => m.TL_DICTIONARY || m.default || {}),
  nl: () => import('./languages/netherlands.js').then((m) => m.NL_DICTIONARY || m.default || {}),
  pl: () => import('./languages/poland.js').then((m) => m.PL_DICTIONARY || m.default || {}),
  vi: () => import('./languages/vietnam.js').then((m) => m.VI_DICTIONARY || m.default || {}),
  th: () => import('./languages/thailand.js').then((m) => m.TH_DICTIONARY || m.default || {}),
  pcm: () => import('./languages/nigeria-pidgin.js').then((m) => m.PCM_DICTIONARY || m.default || {}),
  yo: () => import('./languages/nigeria-yoruba.js').then((m) => m.YO_DICTIONARY || m.default || {}),
  ig: () => import('./languages/nigeria-igbo.js').then((m) => m.IG_DICTIONARY || m.default || {}),
  ha: () => import('./languages/nigeria-hausa.js').then((m) => m.HA_DICTIONARY || m.default || {}),
  en: () => import('./languages/index.js').then((m) => m.EN_REVERSE_DICTIONARY || {})
};

export let EXPANDED_MULTILINGUAL_DICTIONARY = {};
let _loadedDict = EXPANDED_MULTILINGUAL_DICTIONARY;
const _inFlightLangLoads = new Map();
let _fullDictLoadPromise = null;
const dictMapCache = new Map();
const reverseDictMapCache = new Map();
const dictIndexingPromises = new Map();

function syncGlobalDictRef() {
  if (typeof window !== 'undefined') {
    window.EXPANDED_MULTILINGUAL_DICTIONARY = EXPANDED_MULTILINGUAL_DICTIONARY;
  }
}

function yieldIdleFrame() {
  return new Promise((resolve) => {
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(() => resolve(), { timeout: 60 });
    } else {
      setTimeout(resolve, 0);
    }
  });
}

const punctStripRegex = /[¡!¿?.,;:()[\]"'«»]/g;

/**
 * Progressively indexes a language dictionary into a normalized Map in small chunks
 * so large dictionaries (like EN reverse ~19.7k entries) never drop UI frames.
 */
function buildLangDictMapChunked(langKey, dict, chunkSize = 600) {
  if (dictMapCache.has(langKey)) return Promise.resolve(dictMapCache.get(langKey));
  if (dictIndexingPromises.has(langKey)) return dictIndexingPromises.get(langKey);

  const p = (async () => {
    const map = new Map();
    const keys = Object.keys(dict);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const v = dict[k];
      if (typeof v !== 'string') continue;
      const lk = k.toLowerCase();
      if (!map.has(lk)) map.set(lk, v);
      const sk = lk.replace(punctStripRegex, '').trim();
      if (sk && !map.has(sk)) map.set(sk, v);
      if (i > 0 && i % chunkSize === 0 && typeof window !== 'undefined') {
        await yieldIdleFrame();
      }
    }
    dictMapCache.set(langKey, map);
    return map;
  })().finally(() => {
    dictIndexingPromises.delete(langKey);
  });

  dictIndexingPromises.set(langKey, p);
  return p;
}

function getLangDictMapSync(langKey, dict) {
  const cached = dictMapCache.get(langKey);
  if (cached) return cached;
  const keys = Object.keys(dict);
  // Small single-language modules (~917 entries) index in <1ms synchronously;
  // large reverse dictionaries (>1500 entries) trigger async chunked indexing and use direct lookup until ready.
  if (keys.length > 1500) {
    buildLangDictMapChunked(langKey, dict, 600).catch(() => {});
    return null;
  }
  const map = new Map();
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const v = dict[k];
    if (typeof v !== 'string') continue;
    const lk = k.toLowerCase();
    if (!map.has(lk)) map.set(lk, v);
    const sk = lk.replace(punctStripRegex, '').trim();
    if (sk && !map.has(sk)) map.set(sk, v);
  }
  dictMapCache.set(langKey, map);
  return map;
}

function getReverseDictMapSync(langKey, dict) {
  if (!dict || langKey === 'en') return null;
  const existing = reverseDictMapCache.get(langKey);
  if (existing) return existing;
  const keys = Object.keys(dict);
  if (keys.length > 1500) return null;
  const rev = new Map();
  for (let i = 0; i < keys.length; i++) {
    const enPhrase = keys[i];
    const foreign = dict[enPhrase];
    if (typeof foreign !== 'string') continue;
    const lf = foreign.toLowerCase().trim();
    if (lf && !rev.has(lf)) rev.set(lf, enPhrase);
    const sf = lf.replace(punctStripRegex, '').trim();
    if (sf && !rev.has(sf)) rev.set(sf, enPhrase);
  }
  reverseDictMapCache.set(langKey, rev);
  return rev;
}

/**
 * Loads ONLY a single language dictionary chunk on demand (millisecond-scale).
 */
export async function loadLanguageDictionary(langCode) {
  const norm = normalizeLangCode(langCode);
  if (!norm) return null;
  if (_loadedDict[norm]) return _loadedDict[norm];

  const loader = LANGUAGE_CHUNK_LOADERS[norm];
  if (!loader) return null;

  if (!_inFlightLangLoads.has(norm)) {
    const loadPromise = loader()
      .then(async (dict) => {
        if (dict && typeof dict === 'object') {
          _loadedDict[norm] = dict;
          EXPANDED_MULTILINGUAL_DICTIONARY[norm] = dict;
          syncGlobalDictRef();
          await buildLangDictMapChunked(norm, dict, 600);
          return dict;
        }
        return null;
      })
      .catch(() => null)
      .finally(() => {
        _inFlightLangLoads.delete(norm);
      });
    _inFlightLangLoads.set(norm, loadPromise);
  }

  return _inFlightLangLoads.get(norm);
}

/**
 * Lazy full-dictionary load for callers explicitly requesting all 27 modules.
 */
export async function loadMultilingualDictionary() {
  if (_fullDictLoadPromise) return _fullDictLoadPromise;
  _fullDictLoadPromise = import('./multilingual-dictionary.js')
    .then(async (mod) => {
      const full = typeof mod.loadMultilingualDictionary === 'function'
        ? await mod.loadMultilingualDictionary()
        : (mod.EXPANDED_MULTILINGUAL_DICTIONARY || mod.default || {});
      if (full && typeof full === 'object') {
        Object.assign(_loadedDict, full);
        EXPANDED_MULTILINGUAL_DICTIONARY = _loadedDict;
        syncGlobalDictRef();
      }
      return _loadedDict;
    })
    .catch(() => {
      _fullDictLoadPromise = null;
      return _loadedDict;
    });
  return _fullDictLoadPromise;
}

// ---------------------------------------------------------------------------
// LANGUAGE CODE NORMALIZER (< 0.001ms) - RESOLVES ALL 195 WORLD COUNTRIES
// ---------------------------------------------------------------------------
export function normalizeLangCode(lang) {
  if (!lang || typeof lang !== 'string') return 'es';
  const l = lang.trim().toLowerCase();
  const map = {
    'spanish': 'es', 'es': 'es', 'español': 'es', 'espanol': 'es',
    'french': 'fr', 'fr': 'fr', 'français': 'fr', 'francais': 'fr',
    'german': 'de', 'de': 'de', 'deutsch': 'de',
    'italian': 'it', 'it': 'it', 'italiano': 'it',
    'portuguese': 'pt', 'pt': 'pt', 'português': 'pt', 'portugues': 'pt',
    'english': 'en', 'en': 'en',
    'russian': 'ru', 'ru': 'ru',
    'arabic': 'ar', 'ar': 'ar',
    'hindi': 'hi', 'hi': 'hi',
    'chinese': 'zh', 'zh': 'zh', 'zh-cn': 'zh', 'zh-tw': 'zh', 'chinese (mandarin)': 'zh',
    'japanese': 'ja', 'ja': 'ja',
    'nigerian pidgin': 'pcm', 'pidgin': 'pcm', 'pcm': 'pcm', 'naija pidgin': 'pcm',
    'yoruba': 'yo', 'yo': 'yo',
    'hausa': 'ha', 'ha': 'ha',
    'igbo': 'ig', 'ig': 'ig',
    'swahili': 'sw', 'sw': 'sw',
    'tagalog': 'tl', 'tl': 'tl', 'fil': 'tl', 'filipino': 'tl',
    'pakistan': 'ur', 'urdu': 'ur', 'pk': 'ur', 'ur': 'ur',
    'indonesia': 'id', 'indonesian': 'id', 'bahasa': 'id', 'id': 'id',
    'malaysia': 'ms', 'malay': 'ms', 'ms': 'ms', 'my': 'ms',
    'germany': 'de',
    'romania': 'ro', 'romanian': 'ro', 'ro': 'ro',
    'turkey': 'tr', 'turkish': 'tr', 'tr': 'tr',
    'korea': 'ko', 'korean': 'ko', 'ko': 'ko',
    'netherlands': 'nl', 'dutch': 'nl', 'nl': 'nl',
    'poland': 'pl', 'polish': 'pl', 'pl': 'pl',
    'vietnam': 'vi', 'vietnamese': 'vi', 'vi': 'vi',
    'thailand': 'th', 'thai': 'th', 'th': 'th'
  };
  if (map[l]) return map[l];
  if (l.includes('-') || l.includes('_')) {
    const base = l.split(/[-_]/)[0];
    if (map[base]) return map[base];
  }
  if (typeof resolveCountryToLanguage === 'function') {
    const fromCountry = resolveCountryToLanguage(l);
    if (fromCountry && fromCountry !== l) return fromCountry;
  }
  return l;
}

// ---------------------------------------------------------------------------
// SOURCE LANGUAGE DETECTOR (< 0.01ms) - SCRIPTS & COMMON LANGUAGE PATTERNS
// ---------------------------------------------------------------------------
export function detectSourceLangCode(text) {
  if (!text || typeof text !== 'string') return null;
  const clean = text.trim();
  if (!clean) return null;

  // 1. Unicode script detection
  if (/[\u0400-\u04FF]/.test(clean)) return 'ru';
  if (/[\u0600-\u06FF]/.test(clean)) return 'ar';
  if (/[\u4E00-\u9FFF]/.test(clean)) return 'zh-CN';
  if (/[\u3040-\u30FF]/.test(clean)) return 'ja';
  if (/[\uAC00-\uD7AF]/.test(clean)) return 'ko';
  if (/[\u0900-\u097F]/.test(clean)) return 'hi';
  if (/[\u0E00-\u0E7F]/.test(clean)) return 'th';

  const lower = clean.toLowerCase();

  // 2. Nigerian Pidgin patterns
  if (/\b(wetin|dey|abi|sef|kwanu|how far|no wahala|una|abeg|commot|chop|pikin|wahala)\b/i.test(lower)) {
    return 'pcm';
  }

  // 3. French word patterns & diacritics
  if (/\b(bonjour|merci|s'il vous plaît|s'il|au revoir|bienvenue|je suis|c'est|comment allez)\b/i.test(lower) ||
      (/\b(le|la|les|un|une|des|est|sont|ce|cette|pour|avec|dans|mais|ou|et|donc)\b/i.test(lower) && /[éàèùâêîôûëïüç]/.test(lower))) {
    return 'fr';
  }

  // 4. Spanish word patterns & diacritics
  if (/\b(hola|gracias|por favor|buenos días|buenos dias|buenas noches|buenas tardes|amigos|cómo estás|como estas|adiós|adios)\b/i.test(lower) ||
      (/\b(el|la|los|las|un|una|unos|unas|es|son|está|están|por|para|con|pero)\b/i.test(lower) && /[ñáéíóú¿¡]/.test(lower))) {
    return 'es';
  }

  // 5. German word patterns & diacritics
  if (/\b(hallo|guten morgen|guten tag|guten abend|danke|bitte|tschüss|auf wiedersehen|wie geht)\b/i.test(lower) ||
      (/\b(der|die|das|den|dem|des|ein|eine|einen|einer|ist|sind|nicht|und|oder|aber)\b/i.test(lower) && /[äöüß]/.test(lower))) {
    return 'de';
  }

  // 6. Portuguese word patterns & diacritics
  if (/\b(olá|obrigado|obrigada|bom dia|boa tarde|boa noite|tudo bem)\b/i.test(lower) ||
      (/\b(o|a|os|as|um|uma|é|são|com|para|não|você|nós)\b/i.test(lower) && /[ãõáéíóúâêôç]/.test(lower))) {
    return 'pt';
  }

  // 7. Italian / Romanian / Turkish / Swahili / Indonesian / Yoruba / Hausa / Igbo / Tagalog quick cues
  if (/\b(ciao|grazie|buongiorno|buonasera|per favore|arrivederci)\b/i.test(lower)) return 'it';
  if (/\b(buna ziua|buna dimineata|multumesc|mulțumesc|la revedere|ce mai faci)\b/i.test(lower)) return 'ro';
  if (/\b(merhaba|teşekkürler|tesekkurler|günaydın|nasılsınız|hoş geldiniz)\b/i.test(lower)) return 'tr';
  if (/\b(habari|asante|karibu|jambo|kwaheri)\b/i.test(lower)) return 'sw';
  if (/\b(terima kasih|apa kabar|selamat pagi|selamat datang)\b/i.test(lower)) return 'id';
  if (/\b(kumusta|kamusta|salamat|mabuhay|magandang umaga)\b/i.test(lower)) return 'tl';
  if (/\b(e kaaro|o dabo|bawo ni|e se)\b/i.test(lower)) return 'yo';
  if (/\b(sannu|ina kwana|nagode)\b/i.test(lower)) return 'ha';
  if (/\b(ndewo|kedu|daalu)\b/i.test(lower)) return 'ig';

  return null;
}

// ---------------------------------------------------------------------------
// OFFLINE & CAPACITOR RUNTIME GUARDS
// ---------------------------------------------------------------------------
function isOfflineRuntime() {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function isCapacitorOrLocalNoApiRuntime() {
  if (typeof window === 'undefined') return true;
  if (window.NEX_TRANSLATE_API_ORIGIN || window.NEX_API_ORIGIN) return false;
  const cap = window.Capacitor;
  if (cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform()) return true;
  const loc = window.location;
  if (!loc) return true;
  const proto = String(loc.protocol || '').toLowerCase();
  if (proto === 'capacitor:' || proto === 'ionic:' || proto === 'file:') return true;
  const host = String(loc.hostname || '').toLowerCase();
  const port = String(loc.port || '');
  if ((host === 'localhost' || host === '127.0.0.1') && port !== '5173' && port !== '4173') {
    return true;
  }
  if (host.endsWith('.web.app') || host.endsWith('.firebaseapp.com')) return true;
  return false;
}

function resolveApiTranslateUrl() {
  if (typeof window !== 'undefined') {
    const customOrigin = window.NEX_TRANSLATE_API_ORIGIN || window.NEX_API_ORIGIN;
    if (customOrigin) {
      return `${String(customOrigin).replace(/\/+$/, '')}/api/translate`;
    }
  }
  return '/api/translate';
}

// ---------------------------------------------------------------------------
// TIER 1 FAST DIRECT TRANSLATE (0ms SYNCHRONOUS BEST-EFFORT RESOLUTION)
// ---------------------------------------------------------------------------
const tokenRegexSplit = /\s+/;
const edgePunctRegex = /^([¡¿"'([{«]*)(.*?)([!?,.;:)"\]}»]*)$/;

const CONTRACTIONS = [
  [/\bi'm\b/g, 'i am'],
  [/\byou're\b/g, 'you are'],
  [/\bwe're\b/g, 'we are'],
  [/\bthey're\b/g, 'they are'],
  [/\bit's\b/g, 'it is'],
  [/\bthat's\b/g, 'that is'],
  [/\bwhat's\b/g, 'what is'],
  [/\bwhere's\b/g, 'where is'],
  [/\bwho's\b/g, 'who is'],
  [/\blet's\b/g, 'let us'],
  [/\bdon't\b/g, 'do not'],
  [/\bdoesn't\b/g, 'does not'],
  [/\bdidn't\b/g, 'did not'],
  [/\bcan't\b/g, 'cannot'],
  [/\bwon't\b/g, 'will not'],
  [/\bisn't\b/g, 'is not'],
  [/\baren't\b/g, 'are not'],
  [/\bi'll\b/g, 'i will'],
  [/\byou'll\b/g, 'you will'],
  [/\bi've\b/g, 'i have'],
  [/\byou've\b/g, 'you have']
];

function expandContractions(text) {
  let out = text;
  for (let i = 0; i < CONTRACTIONS.length; i++) {
    out = out.replace(CONTRACTIONS[i][0], CONTRACTIONS[i][1]);
  }
  return out;
}

function lookupDictEntry(dict, dictMap, key) {
  if (!key) return undefined;
  if (dictMap) return dictMap.get(key);
  const direct = dict[key];
  return typeof direct === 'string' ? direct : undefined;
}

function assembleBestEffortTokens(clean, normLang, dict, dictMap) {
  const lowerClean = clean.toLowerCase();
  const expanded = expandContractions(lowerClean);
  const expandedStripped = expanded.replace(punctStripRegex, ' ').replace(/\s+/g, ' ').trim();

  // Direct hit after contraction expansion
  if (expanded !== lowerClean) {
    const expDirect = lookupDictEntry(dict, dictMap, expanded) ||
      (expandedStripped ? lookupDictEntry(dict, dictMap, expandedStripped) : undefined);
    if (expDirect && expDirect.toLowerCase() !== lowerClean) {
      return expDirect;
    }
  }

  // Split by whitespace preserving outer punctuation and original casing for unknown tokens; supports up to 64 tokens
  const origRawTokens = clean.split(tokenRegexSplit).filter(Boolean);
  const rawTokens = expanded === lowerClean ? origRawTokens : expanded.split(tokenRegexSplit).filter(Boolean);
  if (rawTokens.length === 0 || rawTokens.length > 64) return null;

  const parsed = rawTokens.map((tok, idx) => {
    const m = tok.match(edgePunctRegex);
    const lead = m ? m[1] : '';
    const core = (m ? m[2] : tok).toLowerCase();
    const trail = m ? m[3] : '';
    const origRaw = expanded === lowerClean && origRawTokens[idx] ? origRawTokens[idx] : tok;
    return { raw: origRaw, lead, core, trail };
  });

  const outParts = [];
  let matchedCount = 0;

  for (let i = 0; i < parsed.length;) {
    let matchedLen = 0;
    let matchedVal = null;

    // Greedy 4-gram -> 3-gram -> 2-gram match across core tokens
    const maxSpan = Math.min(4, parsed.length - i);
    for (let span = maxSpan; span >= 2; span--) {
      // Only collapse across span if intermediate tokens don't carry sentence-ending punctuation
      let crossesBoundary = false;
      for (let j = i; j < i + span - 1; j++) {
        if (/[.!?;:]/.test(parsed[j].trail)) {
          crossesBoundary = true;
          break;
        }
      }
      if (crossesBoundary) continue;

      let phrase = '';
      for (let j = 0; j < span; j++) {
        phrase += (j > 0 ? ' ' : '') + parsed[i + j].core;
      }
      const hit = lookupDictEntry(dict, dictMap, phrase);
      if (hit) {
        matchedLen = span;
        matchedVal = `${parsed[i].lead}${hit}${parsed[i + span - 1].trail}`;
        break;
      }
    }

    if (matchedLen >= 2 && matchedVal) {
      outParts.push(matchedVal);
      matchedCount += matchedLen;
      i += matchedLen;
      continue;
    }

    // Single-token lookup
    const item = parsed[i];
    if (item.core) {
      const uniHit = lookupDictEntry(dict, dictMap, item.core);
      if (uniHit) {
        outParts.push(`${item.lead}${uniHit}${item.trail}`);
        if (uniHit.toLowerCase() !== item.core.toLowerCase()) {
          matchedCount += 1;
        }
        i += 1;
        continue;
      }
    }

    // Unknown token (proper noun, handle, number, etc.): preserve in place without aborting
    outParts.push(item.raw);
    i += 1;
  }

  if (matchedCount === 0) return null;
  const assembled = outParts.join(' ').trim();
  if (!assembled || assembled.toLowerCase() === clean.toLowerCase()) return null;
  return assembled;
}

export function fastTranslateSync(rawText, targetLang = 'es') {
  if (!rawText || typeof rawText !== 'string') return null;
  const clean = rawText.trim();
  if (!clean) return '';

  const normLang = normalizeLangCode(targetLang);
  const lower = clean.toLowerCase();
  const cacheKey = `${normLang}:${lower}`;
  const cached = translationLRU.get(cacheKey) || translationLRU.get(`${targetLang}:${lower}`);
  if (cached && cached.trim().toLowerCase() !== lower) {
    return cached;
  }

  const dict = _loadedDict[normLang] || _loadedDict[targetLang];
  if (dict) {
    const dictMap = getLangDictMapSync(normLang, dict);
    const stripped = lower.replace(punctStripRegex, '').trim();

    // 1. Direct O(1) whole-phrase or sentence match
    const directHit = lookupDictEntry(dict, dictMap, lower) ||
      (stripped ? lookupDictEntry(dict, dictMap, stripped) : undefined);
    if (directHit && directHit.trim().toLowerCase() !== lower) {
      translationLRU.set(cacheKey, directHit);
      return directHit;
    }

    // 2. Best-effort contraction, clause & greedy n-gram assembly (never drops entire sentence on one unknown word)
    const assembled = assembleBestEffortTokens(clean, normLang, dict, dictMap);
    if (assembled && assembled.trim().toLowerCase() !== lower) {
      translationLRU.set(cacheKey, assembled);
      return assembled;
    }
  } else {
    // Trigger background single-language chunk load for subsequent sync calls without loading all 27 languages
    loadLanguageDictionary(normLang).catch(() => {});
  }

  // 3. If translating TO English and EN_REVERSE_DICTIONARY missed or isn't loaded yet, check reverse map of detected source language
  if (normLang === 'en') {
    const detected = normalizeLangCode(detectSourceLangCode(clean) || '');
    const srcDict = detected && detected !== 'en' ? _loadedDict[detected] : null;
    if (srcDict) {
      const revMap = getReverseDictMapSync(detected, srcDict);
      if (revMap) {
        const stripped = lower.replace(punctStripRegex, '').trim();
        const revHit = revMap.get(lower) || (stripped ? revMap.get(stripped) : undefined);
        if (revHit && revHit.trim().toLowerCase() !== lower) {
          translationLRU.set(cacheKey, revHit);
          return revHit;
        }
      }
    }
  }

  return null;
}

// ---------------------------------------------------------------------------
// TIER 2: SPECULATIVE PARALLEL RACING & OFFLINE SHORT-CIRCUIT
// ---------------------------------------------------------------------------
const inFlightTranslations = new Map();

export async function fastTranslateAsync(rawText, targetLang = 'es') {
  if (!rawText || !rawText.trim()) return '';
  const clean = rawText.trim();
  const normLang = normalizeLangCode(targetLang);
  const lower = clean.toLowerCase();

  // Step 1: 0ms Instant Cache & Loaded Single-Language Lexicon
  let syncMatch = fastTranslateSync(clean, normLang);
  if (syncMatch && syncMatch.trim().toLowerCase() !== lower) return syncMatch;

  // Step 2: Load ONLY the requested single language chunk (~24 KB) on demand
  if (!_loadedDict[normLang]) {
    await loadLanguageDictionary(normLang);
    syncMatch = fastTranslateSync(clean, normLang);
    if (syncMatch && syncMatch.trim().toLowerCase() !== lower) return syncMatch;
  }

  // If targeting English offline and a foreign source language is detected, also load that single ~24 KB module
  if (normLang === 'en') {
    const detected = normalizeLangCode(detectSourceLangCode(clean) || '');
    if (detected && detected !== 'en' && LANGUAGE_CHUNK_LOADERS[detected] && !_loadedDict[detected]) {
      await loadLanguageDictionary(detected);
      syncMatch = fastTranslateSync(clean, normLang);
      if (syncMatch && syncMatch.trim().toLowerCase() !== lower) return syncMatch;
    }
  }

  // Step 3: Offline Short-Circuit (<1ms local completion, zero network timeout waits)
  if (isOfflineRuntime()) {
    return clean;
  }

  const cacheKey = `${normLang}:${lower}`;
  const existingInFlight = inFlightTranslations.get(cacheKey);
  if (existingInFlight) return existingInFlight;

  const translationPromise = (async () => {
    const cached = translationLRU.get(cacheKey) || translationLRU.get(`${targetLang}:${lower}`);
    if (cached && cached.trim().toLowerCase() !== lower) return cached;

    const langNameMap = {
      'en': 'English', 'es': 'Spanish', 'fr': 'French', 'de': 'German',
      'it': 'Italian', 'pt': 'Portuguese', 'ru': 'Russian', 'ar': 'Arabic',
      'hi': 'Hindi', 'zh': 'Chinese', 'ja': 'Japanese', 'ko': 'Korean',
      'ro': 'Romanian', 'nl': 'Dutch', 'pl': 'Polish', 'vi': 'Vietnamese',
      'th': 'Thai', 'id': 'Indonesian', 'ms': 'Malay', 'ur': 'Urdu',
      'pidgin': 'Nigerian Pidgin', 'pcm': 'Nigerian Pidgin',
      'tl': 'Tagalog', 'sw': 'Swahili', 'yo': 'Yoruba', 'ha': 'Hausa', 'ig': 'Igbo', 'tr': 'Turkish'
    };
    const langName = langNameMap[normLang] || langNameMap[targetLang] || targetLang;

    // Fast Concurrent Race: Google GTX vs MyMemory (strict <= 2400ms timeout)
    if (typeof fetch === 'function' && normLang !== 'pcm' && normLang !== 'pidgin') {
      const apiTarget = normLang === 'en' ? 'en' : (normLang === 'zh' ? 'zh-CN' : normLang);
      const detectedSrc = detectSourceLangCode(clean);

      const raceGtx = async () => {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), 2400) : null;
        try {
          const res = await fetch(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(apiTarget)}&dt=t&q=${encodeURIComponent(clean)}`, {
            signal: controller?.signal
          });
          if (!res.ok) throw new Error('GTX HTTP ' + res.status);
          const data = await res.json();
          const trans = Array.isArray(data?.[0]) ? data[0].map((item) => item?.[0] || '').filter(Boolean).join('').trim() : '';
          if (trans && trans.toLowerCase() !== lower) return trans;
          throw new Error('GTX unchanged');
        } finally {
          if (timer) clearTimeout(timer);
        }
      };

      const raceMyMemory = async () => {
        const fallbackAsciiSrc = (!detectedSrc && apiTarget !== 'en' && /^[\x20-\x7E]+$/.test(clean)) ? 'en' : null;
        const srcLang = detectedSrc || fallbackAsciiSrc;
        if (!srcLang || srcLang === 'auto' || srcLang === apiTarget) {
          throw new Error('MM skipped: identical or unknown langpair');
        }
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), 2400) : null;
        try {
          const res = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(clean)}&langpair=${encodeURIComponent(srcLang)}|${encodeURIComponent(apiTarget)}`, {
            signal: controller?.signal
          });
          if (!res.ok) throw new Error('MM HTTP ' + res.status);
          const data = await res.json();
          const trans = data?.responseData?.translatedText?.trim() || '';
          const upper = trans.toUpperCase();
          if (
            trans &&
            !upper.includes('MYMEMORY WARNING') &&
            !upper.includes('PLEASE SELECT TWO DISTINCT') &&
            !upper.includes('INVALID LANGPAIR') &&
            trans.toLowerCase() !== lower
          ) {
            return trans;
          }
          throw new Error('MM invalid');
        } finally {
          if (timer) clearTimeout(timer);
        }
      };

      try {
        const fastest = await Promise.any([raceGtx(), raceMyMemory()]);
        if (fastest && fastest.trim().toLowerCase() !== lower) {
          translationLRU.set(cacheKey, fastest);
          return fastest;
        }
      } catch (_) {}
    }

    // Fast Runner 3: Silent Machine Translation Endpoint (/api/translate when available, skipped on Capacitor/static/offline)
    if (typeof window !== 'undefined' && !isOfflineRuntime()) {
      try {
        let cleanAi = '';
        const detectedSrc = detectSourceLangCode(clean);
        if (typeof fetch === 'function' && !isCapacitorOrLocalNoApiRuntime()) {
          const headers = { 'Content-Type': 'application/json' };
          try {
            const authObj = window.auth || window.firebaseAuth;
            if (authObj && !authObj.currentUser && typeof authObj.authStateReady === 'function') {
              await Promise.race([
                authObj.authStateReady().catch(() => {}),
                new Promise((resolve) => setTimeout(resolve, 600))
              ]);
            }
            const token = await authObj?.currentUser?.getIdToken?.();
            if (token) headers['Authorization'] = `Bearer ${token}`;
          } catch (_) {}
          const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
          const timer = controller ? setTimeout(() => controller.abort(), 2400) : null;
          try {
            const transResp = await fetch(resolveApiTranslateUrl(), {
              method: 'POST',
              headers,
              body: JSON.stringify({ text: clean, targetLang: langName, sourceLang: detectedSrc || 'auto' }),
              signal: controller?.signal
            });
            if (transResp.ok) {
              const data = await transResp.json();
              cleanAi = (data.translatedText || data.result || data.response || '').trim();
            }
          } finally {
            if (timer) clearTimeout(timer);
          }
        }
        if (!cleanAi && window.chronexAI && typeof window.chronexAI.translateText === 'function') {
          cleanAi = await Promise.race([
            window.chronexAI.translateText(clean, langName),
            new Promise((resolve) => setTimeout(() => resolve(''), 2400))
          ]);
        }
        if (cleanAi && cleanAi.toLowerCase() !== lower) {
          translationLRU.set(cacheKey, cleanAi);
          return cleanAi;
        }
      } catch (_) {}
    }

    // Clean graceful fallback - return original text without caching failure
    return clean;
  })();

  inFlightTranslations.set(cacheKey, translationPromise);
  try {
    return await translationPromise;
  } finally {
    inFlightTranslations.delete(cacheKey);
  }
}

// ---------------------------------------------------------------------------
// SILENT IDLE PRE-WARMING (ACTIVE TARGET LANGUAGE + EN ONLY, POST-PAINT)
// ---------------------------------------------------------------------------
function getActiveTargetLanguage() {
  try {
    if (typeof localStorage === 'undefined') return 'en';
    const raw =
      localStorage.getItem('nex_auto_translate_target_lang') ||
      localStorage.getItem('nexchat_preferred_language') ||
      localStorage.getItem('nex_preferred_lang') ||
      localStorage.getItem('userLang') ||
      'en';
    return normalizeLangCode(raw);
  } catch (_) {
    return 'en';
  }
}

let _prewarmPromise = null;
export function prewarmActiveLanguages() {
  if (_prewarmPromise) return _prewarmPromise;
  const active = getActiveTargetLanguage();
  _prewarmPromise = (async () => {
    if (active && active !== 'en' && LANGUAGE_CHUNK_LOADERS[active]) {
      await loadLanguageDictionary(active);
    }
    await loadLanguageDictionary('en');
  })().catch(() => null);
  return _prewarmPromise;
}

if (typeof window !== 'undefined') {
  window.fastTranslateSync = fastTranslateSync;
  window.fastTranslateAsync = fastTranslateAsync;
  window.normalizeLangCode = normalizeLangCode;
  window.detectSourceLangCode = detectSourceLangCode;
  window.translationLRU = translationLRU;
  window.loadLanguageDictionary = loadLanguageDictionary;
  window.loadMultilingualDictionary = loadMultilingualDictionary;
  window.EXPANDED_MULTILINGUAL_DICTIONARY = EXPANDED_MULTILINGUAL_DICTIONARY;
  window.NexFastTranslator = {
    translateText: fastTranslateAsync,
    fastTranslateSync,
    fastTranslateAsync,
    loadLanguageDictionary,
    loadMultilingualDictionary,
    prewarmActiveLanguages,
    normalizeLangCode,
    detectSourceLangCode
  };

  const scheduleIdle = (cb) => {
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(cb, { timeout: 2500 });
    } else {
      setTimeout(cb, 250);
    }
  };
  const scheduleAfterPaint = () => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => scheduleIdle(() => { prewarmActiveLanguages(); }));
    } else {
      scheduleIdle(() => { prewarmActiveLanguages(); });
    }
  };
  if (typeof document !== 'undefined' && document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', scheduleAfterPaint, { once: true });
  } else {
    scheduleAfterPaint();
  }
}
